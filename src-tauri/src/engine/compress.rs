use std::fs::File;
use std::io::{self, BufReader, BufWriter, Read, Write};
use std::path::{Path, PathBuf};
use std::time::Instant;
use walkdir::WalkDir;
use zip::write::SimpleFileOptions;
use zip::CompressionMethod;

use crate::engine::{calculate_total_size, effective_threads, is_incompressible, sevenzip_fallback};
use crate::models::{CompressOptions, OperationResult};
use crate::progress::{CancelToken, ProgressReporter};

struct FileItem {
    disk_path: PathBuf,
    archive_name: String,
    is_dir: bool,
}

fn matches_exclude(path_str: &str, patterns: &[String]) -> bool {
    if patterns.is_empty() {
        return false;
    }
    let norm = path_str.replace('\\', "/").to_ascii_lowercase();
    let segments: Vec<&str> = norm.split('/').collect();
    let file_name = segments.last().copied().unwrap_or("");
    for raw in patterns {
        let p = raw.trim().to_ascii_lowercase();
        if p.is_empty() {
            continue;
        }
        if let Some(ext) = p.strip_prefix("*.") {
            if file_name.ends_with(&format!(".{ext}")) {
                return true;
            }
        } else if segments.iter().any(|seg| *seg == p) || norm.contains(&p) {
            return true;
        }
    }
    false
}

fn collect_items(inputs: &[String], exclude_patterns: &[String]) -> Result<Vec<FileItem>, String> {
    let mut items = Vec::new();
    for inp in inputs {
        let p = Path::new(inp);
        if !p.exists() {
            return Err(format!("Input path does not exist: {inp}"));
        }
        let base_name = p
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or("file")
            .to_string();

        if p.is_file() {
            if !matches_exclude(&base_name, exclude_patterns) {
                items.push(FileItem {
                    disk_path: p.to_path_buf(),
                    archive_name: base_name,
                    is_dir: false,
                });
            }
        } else if p.is_dir() {
            for entry in WalkDir::new(p).into_iter().filter_map(|e| e.ok()) {
                let rel = entry
                    .path()
                    .strip_prefix(p)
                    .unwrap_or(entry.path())
                    .to_string_lossy()
                    .replace('\\', "/");
                let archive_name = if rel.is_empty() {
                    base_name.clone()
                } else {
                    format!("{base_name}/{rel}")
                };
                if matches_exclude(&archive_name, exclude_patterns) {
                    continue;
                }
                items.push(FileItem {
                    disk_path: entry.path().to_path_buf(),
                    archive_name,
                    is_dir: entry.file_type().is_dir(),
                });
            }
        }
    }
    Ok(items)
}

fn write_tar_stream<W: Write>(
    writer: W,
    items: &[FileItem],
    reporter: &mut ProgressReporter,
    cancel: &CancelToken,
) -> Result<(W, u64), String> {
    let mut builder = tar::Builder::new(writer);
    let mut processed = 0u64;
    let mut buf = vec![0u8; 256 * 1024];

    for item in items {
        if cancel.is_cancelled() {
            return Err("Operation cancelled by user".to_string());
        }
        if item.is_dir {
            let _ = builder.append_dir(&item.archive_name, &item.disk_path);
            continue;
        }
        reporter.update(processed, &item.archive_name, false);
        let mut f = File::open(&item.disk_path).map_err(|e| format!("Open failed: {e}"))?;
        let meta = f.metadata().map_err(|e| format!("Metadata failed: {e}"))?;
        let mut header = tar::Header::new_gnu();
        header.set_metadata(&meta);
        header.set_size(meta.len());
        header.set_cksum();

        // Stream in chunks while tracking progress
        struct TrackingReader<'a, R: Read> {
            inner: R,
            processed: &'a mut u64,
            reporter: &'a mut ProgressReporter,
            cancel: &'a CancelToken,
            name: &'a str,
        }
        impl<'a, R: Read> Read for TrackingReader<'a, R> {
            fn read(&mut self, out: &mut [u8]) -> io::Result<usize> {
                if self.cancel.is_cancelled() {
                    return Err(io::Error::new(io::ErrorKind::Interrupted, "Cancelled"));
                }
                let n = self.inner.read(out)?;
                *self.processed += n as u64;
                self.reporter.update(*self.processed, self.name, false);
                Ok(n)
            }
        }

        let _ = &mut buf; // kept for parity
        let mut tr = TrackingReader {
            inner: BufReader::with_capacity(256 * 1024, &mut f),
            processed: &mut processed,
            reporter,
            cancel,
            name: &item.archive_name,
        };
        builder
            .append_data(&mut header, &item.archive_name, &mut tr)
            .map_err(|e| format!("Tar write failed: {e}"))?;
    }

    let inner = builder
        .into_inner()
        .map_err(|e| format!("Tar finalize failed: {e}"))?;
    Ok((inner, processed))
}

fn copy_with_progress<R: Read, W: Write>(
    mut reader: R,
    mut writer: W,
    name: &str,
    reporter: &mut ProgressReporter,
    cancel: &CancelToken,
) -> Result<u64, String> {
    let mut buf = vec![0u8; 512 * 1024];
    let mut total = 0u64;
    loop {
        if cancel.is_cancelled() {
            return Err("Operation cancelled by user".to_string());
        }
        let n = reader.read(&mut buf).map_err(|e| format!("Read error: {e}"))?;
        if n == 0 {
            break;
        }
        writer
            .write_all(&buf[..n])
            .map_err(|e| format!("Write error: {e}"))?;
        total += n as u64;
        reporter.update(total, name, false);
    }
    Ok(total)
}

pub fn compress_files(
    opts: &CompressOptions,
    reporter: &mut ProgressReporter,
    cancel: &CancelToken,
) -> Result<OperationResult, String> {
    let started = Instant::now();
    let total_input = calculate_total_size(&opts.inputs);
    let out_path = Path::new(&opts.output_path);
    if let Some(parent) = out_path.parent() {
        if !parent.as_os_str().is_empty() {
            std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
    }

    let threads = effective_threads(opts.threads);
    let fmt = opts.format.to_ascii_lowercase();
    let engine_used;

    let processed_bytes = match fmt.as_str() {
        "tar.zst" | "tzst" => {
            let items = collect_items(&opts.inputs, &opts.exclude_patterns)?;
            let out_file = File::create(out_path).map_err(|e| e.to_string())?;
            let level = opts.level.clamp(1, 22);
            let mut encoder = zstd::stream::write::Encoder::new(BufWriter::with_capacity(512 * 1024, out_file), level)
                .map_err(|e| format!("Zstd init failed: {e}"))?;
            let _ = encoder.multithread(threads);
            let (enc, processed) = write_tar_stream(encoder, &items, reporter, cancel)?;
            enc.finish().map_err(|e| format!("Zstd finish failed: {e}"))?;
            engine_used = format!("Native Rust Zstandard ({threads} threads, L{level})");
            processed
        }
        "zst" => {
            if opts.inputs.len() != 1 || Path::new(&opts.inputs[0]).is_dir() {
                return Err("Single .zst format requires a single file. Use .tar.zst for folders or multiple files.".to_string());
            }
            let inp = Path::new(&opts.inputs[0]);
            let name = inp.file_name().and_then(|s| s.to_str()).unwrap_or("file");
            let in_file = BufReader::with_capacity(512 * 1024, File::open(inp).map_err(|e| e.to_string())?);
            let out_file = BufWriter::with_capacity(512 * 1024, File::create(out_path).map_err(|e| e.to_string())?);
            let level = opts.level.clamp(1, 22);
            let mut encoder = zstd::stream::write::Encoder::new(out_file, level)
                .map_err(|e| format!("Zstd init failed: {e}"))?;
            let _ = encoder.multithread(threads);
            let processed = copy_with_progress(in_file, &mut encoder, name, reporter, cancel)?;
            encoder.finish().map_err(|e| format!("Zstd finish failed: {e}"))?;
            engine_used = format!("Native Rust Zstandard ({threads} threads, L{level})");
            processed
        }
        "tar.lz4" => {
            let items = collect_items(&opts.inputs, &opts.exclude_patterns)?;
            let out_file = BufWriter::with_capacity(512 * 1024, File::create(out_path).map_err(|e| e.to_string())?);
            let encoder = lz4_flex::frame::FrameEncoder::new(out_file);
            let (enc, processed) = write_tar_stream(encoder, &items, reporter, cancel)?;
            enc.finish().map_err(|e| format!("LZ4 finish failed: {e}"))?;
            engine_used = "Native Rust LZ4 Frame".to_string();
            processed
        }
        "lz4" => {
            if opts.inputs.len() != 1 || Path::new(&opts.inputs[0]).is_dir() {
                return Err("Single .lz4 format requires a single file. Use .tar.lz4 for folders.".to_string());
            }
            let inp = Path::new(&opts.inputs[0]);
            let name = inp.file_name().and_then(|s| s.to_str()).unwrap_or("file");
            let in_file = BufReader::with_capacity(512 * 1024, File::open(inp).map_err(|e| e.to_string())?);
            let out_file = BufWriter::with_capacity(512 * 1024, File::create(out_path).map_err(|e| e.to_string())?);
            let mut encoder = lz4_flex::frame::FrameEncoder::new(out_file);
            let processed = copy_with_progress(in_file, &mut encoder, name, reporter, cancel)?;
            encoder.finish().map_err(|e| format!("LZ4 finish failed: {e}"))?;
            engine_used = "Native Rust LZ4 Frame".to_string();
            processed
        }
        "tar.br" => {
            let items = collect_items(&opts.inputs, &opts.exclude_patterns)?;
            let out_file = BufWriter::with_capacity(256 * 1024, File::create(out_path).map_err(|e| e.to_string())?);
            let q = opts.level.clamp(1, 11) as u32;
            let encoder = brotli::CompressorWriter::new(out_file, 64 * 1024, q, 22);
            let (mut enc, processed) = write_tar_stream(encoder, &items, reporter, cancel)?;
            enc.flush().map_err(|e| format!("Brotli finish failed: {e}"))?;
            engine_used = format!("Native Rust TAR+Brotli (Q{q})");
            processed
        }
        "wim" => {
            reporter.update(total_input / 4, "Creating deduplicated WIM archive...", true);
            sevenzip_fallback::compress_wim_with_7z(&opts.inputs, out_path)?;
            engine_used = "7-Zip WIM Deduplicating Engine".to_string();
            total_input
        }
        "rar" => {
            reporter.update(total_input / 4, "Compressing with RAR engine...", true);
            sevenzip_fallback::compress_with_rar(
                &opts.inputs,
                out_path,
                opts.level,
                threads,
                opts.password.as_deref(),
                opts.encrypt_headers,
                opts.split_mb,
            )?;
            engine_used = "WinRAR CLI Engine".to_string();
            total_input
        }
        "br" => {
            if opts.inputs.len() != 1 || Path::new(&opts.inputs[0]).is_dir() {
                return Err("Single .br (Brotli) format requires a single file.".to_string());
            }
            let inp = Path::new(&opts.inputs[0]);
            let name = inp.file_name().and_then(|s| s.to_str()).unwrap_or("file");
            let in_file = BufReader::with_capacity(256 * 1024, File::open(inp).map_err(|e| e.to_string())?);
            let out_file = BufWriter::with_capacity(256 * 1024, File::create(out_path).map_err(|e| e.to_string())?);
            let q = opts.level.clamp(1, 11) as u32;
            let mut encoder = brotli::CompressorWriter::new(out_file, 64 * 1024, q, 22);
            let processed = copy_with_progress(in_file, &mut encoder, name, reporter, cancel)?;
            encoder.flush().map_err(|e| e.to_string())?;
            engine_used = format!("Native Rust Brotli (Q{q})");
            processed
        }
        "tar.gz" | "tgz" => {
            let items = collect_items(&opts.inputs, &opts.exclude_patterns)?;
            let out_file = BufWriter::with_capacity(256 * 1024, File::create(out_path).map_err(|e| e.to_string())?);
            let lvl = flate2::Compression::new(opts.level.clamp(0, 9) as u32);
            let encoder = flate2::write::GzEncoder::new(out_file, lvl);
            let (enc, processed) = write_tar_stream(encoder, &items, reporter, cancel)?;
            enc.finish().map_err(|e| format!("Gzip finish failed: {e}"))?;
            engine_used = "Native Rust Gzip".to_string();
            processed
        }
        "tar.bz2" | "tbz2" => {
            let items = collect_items(&opts.inputs, &opts.exclude_patterns)?;
            let out_file = BufWriter::with_capacity(256 * 1024, File::create(out_path).map_err(|e| e.to_string())?);
            let lvl = bzip2::Compression::new(opts.level.clamp(1, 9) as u32);
            let encoder = bzip2::write::BzEncoder::new(out_file, lvl);
            let (enc, processed) = write_tar_stream(encoder, &items, reporter, cancel)?;
            enc.finish().map_err(|e| format!("Bzip2 finish failed: {e}"))?;
            engine_used = "Native Rust Bzip2".to_string();
            processed
        }
        "tar.xz" | "txz" => {
            let items = collect_items(&opts.inputs, &opts.exclude_patterns)?;
            let out_file = BufWriter::with_capacity(256 * 1024, File::create(out_path).map_err(|e| e.to_string())?);
            let lvl = opts.level.clamp(0, 9) as u32;
            let encoder = xz2::write::XzEncoder::new(out_file, lvl);
            let (enc, processed) = write_tar_stream(encoder, &items, reporter, cancel)?;
            enc.finish().map_err(|e| format!("XZ finish failed: {e}"))?;
            engine_used = "Native Rust XZ (LZMA2)".to_string();
            processed
        }
        "tar" => {
            let items = collect_items(&opts.inputs, &opts.exclude_patterns)?;
            let out_file = BufWriter::with_capacity(512 * 1024, File::create(out_path).map_err(|e| e.to_string())?);
            let (mut out, processed) = write_tar_stream(out_file, &items, reporter, cancel)?;
            out.flush().map_err(|e| e.to_string())?;
            engine_used = "Native Rust TAR (Uncompressed)".to_string();
            processed
        }
        "zip" => {
            let items = collect_items(&opts.inputs, &opts.exclude_patterns)?;
            let out_file = File::create(out_path).map_err(|e| e.to_string())?;
            let mut zip_writer = zip::ZipWriter::new(BufWriter::with_capacity(512 * 1024, out_file));
            let base_method = match opts.method.to_ascii_lowercase().as_str() {
                "zstd" => CompressionMethod::Zstd,
                "bzip2" => CompressionMethod::Bzip2,
                "store" => CompressionMethod::Stored,
                _ => CompressionMethod::Deflated,
            };
            let mut processed = 0u64;
            let mut buf = vec![0u8; 256 * 1024];

            for item in &items {
                if cancel.is_cancelled() {
                    return Err("Operation cancelled by user".to_string());
                }
                if item.is_dir {
                    let dir_opts = SimpleFileOptions::default().compression_method(CompressionMethod::Stored);
                    let _ = zip_writer.add_directory(&item.archive_name, dir_opts);
                    continue;
                }
                let method = if opts.smart_skip_incompressible && is_incompressible(&item.disk_path) {
                    CompressionMethod::Stored
                } else {
                    base_method
                };
                let mut file_opts = SimpleFileOptions::default()
                    .compression_method(method)
                    .large_file(true);
                if method != CompressionMethod::Stored {
                    let lvl = match method {
                        CompressionMethod::Zstd => opts.level.clamp(1, 22) as i64,
                        _ => opts.level.clamp(0, 9) as i64,
                    };
                    file_opts = file_opts.compression_level(Some(lvl));
                }
                if let Some(ref pw) = opts.password {
                    if !pw.is_empty() {
                        file_opts = file_opts.with_aes_encryption(zip::AesMode::Aes256, pw);
                    }
                }
                zip_writer
                    .start_file(&item.archive_name, file_opts)
                    .map_err(|e| format!("ZIP start_file failed: {e}"))?;

                let mut f = File::open(&item.disk_path).map_err(|e| e.to_string())?;
                loop {
                    if cancel.is_cancelled() {
                        return Err("Operation cancelled by user".to_string());
                    }
                    let n = f.read(&mut buf).map_err(|e| e.to_string())?;
                    if n == 0 {
                        break;
                    }
                    zip_writer.write_all(&buf[..n]).map_err(|e| e.to_string())?;
                    processed += n as u64;
                    reporter.update(processed, &item.archive_name, false);
                }
            }
            zip_writer.finish().map_err(|e| format!("ZIP finish failed: {e}"))?;
            engine_used = format!("Native Rust ZIP ({:?})", base_method);
            processed
        }
        "7z" => {
            // 100% Built-in Native Rust 7-Zip Engine (works on Windows, Linux & macOS with zero external 7-Zip required!)
            let items = collect_items(&opts.inputs, &opts.exclude_patterns)?;
            let mut sz = sevenz_rust::SevenZWriter::create(out_path)
                .map_err(|e| format!("Failed to create 7z archive: {e}"))?;

            let m = opts.method.to_ascii_lowercase();
            let base_method = match m.as_str() {
                "lzma" => sevenz_rust::SevenZMethod::LZMA,
                "bzip2" => sevenz_rust::SevenZMethod::BZIP2,
                "deflate" => sevenz_rust::SevenZMethod::DEFLATE,
                "store" | "copy" => sevenz_rust::SevenZMethod::COPY,
                _ => sevenz_rust::SevenZMethod::LZMA2,
            };

            let mut methods: Vec<sevenz_rust::SevenZMethodConfiguration> =
                vec![sevenz_rust::SevenZMethodConfiguration::new(base_method)];

            if let Some(ref pw) = opts.password {
                if !pw.is_empty() {
                    methods.push(sevenz_rust::SevenZMethodConfiguration::from(
                        sevenz_rust::AesEncoderOptions::new(pw.as_str().into()),
                    ));
                }
            }
            sz.set_content_methods(methods);

            struct SzTrackReader<'a, R: Read> {
                inner: R,
                processed: &'a mut u64,
                reporter: &'a mut ProgressReporter,
                cancel: &'a CancelToken,
                name: &'a str,
            }
            impl<'a, R: Read> Read for SzTrackReader<'a, R> {
                fn read(&mut self, out: &mut [u8]) -> io::Result<usize> {
                    if self.cancel.is_cancelled() {
                        return Err(io::Error::new(io::ErrorKind::Interrupted, "Cancelled by user"));
                    }
                    let n = self.inner.read(out)?;
                    *self.processed += n as u64;
                    self.reporter.update(*self.processed, self.name, false);
                    Ok(n)
                }
            }

            let mut processed = 0u64;
            for item in &items {
                if cancel.is_cancelled() {
                    drop(sz);
                    let _ = std::fs::remove_file(out_path);
                    return Err("Operation cancelled by user".to_string());
                }
                let entry = sevenz_rust::SevenZArchiveEntry::from_path(
                    &item.disk_path,
                    item.archive_name.clone(),
                );
                if item.is_dir {
                    sz.push_archive_entry::<std::io::Empty>(entry, None)
                        .map_err(|e| format!("7z add dir failed: {e}"))?;
                    continue;
                }
                reporter.update(processed, &item.archive_name, false);
                let f = File::open(&item.disk_path).map_err(|e| e.to_string())?;
                let tr = SzTrackReader {
                    inner: BufReader::with_capacity(256 * 1024, f),
                    processed: &mut processed,
                    reporter,
                    cancel,
                    name: &item.archive_name,
                };
                if let Err(e) = sz.push_archive_entry(entry, Some(tr)) {
                    drop(sz);
                    if cancel.is_cancelled() {
                        let _ = std::fs::remove_file(out_path);
                        return Err("Operation cancelled by user".to_string());
                    }
                    return Err(format!("7z compress failed on {}: {e}", item.archive_name));
                }
            }

            sz.finish().map_err(|e| format!("7z finish failed: {e}"))?;
            engine_used = format!("Built-in Rust 7-Zip Engine ({})", base_method.name());
            processed
        }
        _ => return Err(format!("Unsupported compression format: {fmt}")),
    };

    let elapsed_ms = started.elapsed().as_millis().max(1) as u64;
    let output_bytes = out_path.metadata().map(|m| m.len()).unwrap_or(0);
    let speed_mbps = (processed_bytes as f64 / (1024.0 * 1024.0)) / (elapsed_ms as f64 / 1000.0);
    let ratio_percent = if total_input > 0 {
        (output_bytes as f64 / total_input as f64) * 100.0
    } else {
        100.0
    };

    reporter.finish(processed_bytes, false);

    Ok(OperationResult {
        success: true,
        message: format!("Compressed successfully using {engine_used}"),
        output_path: opts.output_path.clone(),
        input_bytes: total_input,
        output_bytes,
        elapsed_ms,
        speed_mbps,
        ratio_percent,
        engine_used,
    })
}
