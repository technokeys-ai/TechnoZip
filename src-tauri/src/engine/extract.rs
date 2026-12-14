use std::collections::HashSet;
use std::fs::File;
use std::io::{BufReader, Read, Write};
use std::path::{Path, PathBuf};
use std::time::Instant;

use crate::engine::{detect_archive_format, inspect, sevenzip_fallback};
use crate::models::{ExtractOptions, OperationResult};
use crate::progress::{CancelToken, ProgressReporter};

pub fn resolve_smart_output_dir(opts: &ExtractOptions) -> PathBuf {
    let base = PathBuf::from(&opts.output_dir);
    if !opts.smart_extract || !opts.selected_entries.is_empty() {
        return base;
    }

    // Inspect root entries: if there are > 1 distinct top-level entries, create a dedicated subfolder
    if let Ok(info) = inspect::inspect_archive(Path::new(&opts.archive_path)) {
        let mut roots = HashSet::new();
        for e in &info.entries {
            let trimmed = e.path.trim_start_matches("./").trim_start_matches('/');
            if let Some(first) = trimmed.split('/').next() {
                if !first.is_empty() {
                    roots.insert(first.to_string());
                }
            }
        }
        if roots.len() > 1 {
            let stem = strip_archive_extensions(Path::new(&opts.archive_path));
            return base.join(stem);
        }
    }
    base
}

pub fn strip_archive_extensions(path: &Path) -> String {
    let name = path
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("extracted");
    for suffix in [".tar.zst", ".tar.gz", ".tar.xz", ".tar.bz2", ".tar.lz4", ".tar.br"] {
        if name.to_ascii_lowercase().ends_with(suffix) {
            return name[..name.len() - suffix.len()].to_string();
        }
    }
    path.file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("extracted")
        .to_string()
}

fn extract_tar_reader<R: Read>(
    reader: R,
    dest_dir: &Path,
    selected: &[String],
    skip_existing: bool,
    reporter: &mut ProgressReporter,
    cancel: &CancelToken,
) -> Result<u64, String> {
    std::fs::create_dir_all(dest_dir).map_err(|e| e.to_string())?;
    let mut archive = tar::Archive::new(reader);
    let mut extracted_bytes = 0u64;
    let selected_set: HashSet<String> = selected
        .iter()
        .map(|s| s.replace('\\', "/").trim_start_matches("./").to_string())
        .collect();

    let entries = archive.entries().map_err(|e| format!("TAR read failed: {e}"))?;
    for entry_res in entries {
        if cancel.is_cancelled() {
            return Err("Extraction cancelled by user".to_string());
        }
        let mut entry = entry_res.map_err(|e| format!("TAR entry error: {e}"))?;
        let rel_path = entry
            .path()
            .map_err(|e| e.to_string())?
            .to_string_lossy()
            .replace('\\', "/");
        let norm = rel_path.trim_start_matches("./").to_string();

        if !selected_set.is_empty() && !selected_set.contains(&norm) {
            continue;
        }
        if norm.contains("..") {
            continue;
        }
        let target_path = dest_dir.join(&norm);
        if skip_existing && !entry.header().entry_type().is_dir() && target_path.exists() {
            continue;
        }

        let size = entry.size();
        reporter.update(extracted_bytes, &norm, false);
        entry
            .unpack_in(dest_dir)
            .map_err(|e| format!("Failed to unpack {norm}: {e}"))?;
        extracted_bytes += size;
    }
    Ok(extracted_bytes)
}

fn copy_stream_to_file<R: Read>(
    mut reader: R,
    out_file_path: &Path,
    name: &str,
    skip_existing: bool,
    reporter: &mut ProgressReporter,
    cancel: &CancelToken,
) -> Result<u64, String> {
    if skip_existing && out_file_path.exists() {
        return Ok(0);
    }
    if let Some(parent) = out_file_path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let mut out = File::create(out_file_path).map_err(|e| e.to_string())?;
    let mut buf = vec![0u8; 512 * 1024];
    let mut total = 0u64;
    loop {
        if cancel.is_cancelled() {
            return Err("Extraction cancelled by user".to_string());
        }
        let n = reader.read(&mut buf).map_err(|e| format!("Decompress error: {e}"))?;
        if n == 0 {
            break;
        }
        out.write_all(&buf[..n]).map_err(|e| e.to_string())?;
        total += n as u64;
        reporter.update(total, name, false);
    }
    Ok(total)
}

pub fn extract_archive(
    opts: &ExtractOptions,
    reporter: &mut ProgressReporter,
    cancel: &CancelToken,
) -> Result<OperationResult, String> {
    let started = Instant::now();
    let archive_path = Path::new(&opts.archive_path);
    if !archive_path.exists() {
        return Err(format!("Archive not found: {}", opts.archive_path));
    }

    let input_bytes = archive_path.metadata().map(|m| m.len()).unwrap_or(0);
    let mode = opts.conflict_mode.to_ascii_lowercase();
    let skip_existing = mode == "skip";
    let mut dest_dir = resolve_smart_output_dir(opts);
    if mode == "rename" {
        let stem = strip_archive_extensions(archive_path);
        let candidate = PathBuf::from(&opts.output_dir).join(&stem);
        dest_dir = crate::engine::unique_path(&candidate);
    }
    std::fs::create_dir_all(&dest_dir).map_err(|e| e.to_string())?;

    let fmt = detect_archive_format(archive_path);
    let engine_used;

    let output_bytes = match fmt.as_str() {
        "tar.zst" => {
            let f = BufReader::with_capacity(512 * 1024, File::open(archive_path).map_err(|e| e.to_string())?);
            let dec = zstd::stream::read::Decoder::new(f).map_err(|e| format!("Zstd decode error: {e}"))?;
            engine_used = "Native Rust Zstandard".to_string();
            extract_tar_reader(dec, &dest_dir, &opts.selected_entries, skip_existing, reporter, cancel)?
        }
        "zst" => {
            let f = BufReader::with_capacity(512 * 1024, File::open(archive_path).map_err(|e| e.to_string())?);
            let dec = zstd::stream::read::Decoder::new(f).map_err(|e| format!("Zstd decode error: {e}"))?;
            let out_name = strip_archive_extensions(archive_path);
            let out_file = dest_dir.join(&out_name);
            engine_used = "Native Rust Zstandard".to_string();
            copy_stream_to_file(dec, &out_file, &out_name, skip_existing, reporter, cancel)?
        }
        "tar.lz4" => {
            let f = BufReader::with_capacity(512 * 1024, File::open(archive_path).map_err(|e| e.to_string())?);
            let dec = lz4_flex::frame::FrameDecoder::new(f);
            engine_used = "Native Rust LZ4".to_string();
            extract_tar_reader(dec, &dest_dir, &opts.selected_entries, skip_existing, reporter, cancel)?
        }
        "lz4" => {
            let f = BufReader::with_capacity(512 * 1024, File::open(archive_path).map_err(|e| e.to_string())?);
            let dec = lz4_flex::frame::FrameDecoder::new(f);
            let out_name = strip_archive_extensions(archive_path);
            let out_file = dest_dir.join(&out_name);
            engine_used = "Native Rust LZ4".to_string();
            copy_stream_to_file(dec, &out_file, &out_name, skip_existing, reporter, cancel)?
        }
        "tar.br" => {
            let f = BufReader::with_capacity(256 * 1024, File::open(archive_path).map_err(|e| e.to_string())?);
            let dec = brotli::Decompressor::new(f, 64 * 1024);
            engine_used = "Native Rust TAR+Brotli".to_string();
            extract_tar_reader(dec, &dest_dir, &opts.selected_entries, skip_existing, reporter, cancel)?
        }
        #[cfg(not(target_arch = "x86"))]
        "rar" => {
            // Embedded native UnRAR engine (works without WinRAR or 7-Zip installed!)
            let selected_set: HashSet<String> = opts
                .selected_entries
                .iter()
                .map(|s| s.replace('\\', "/"))
                .collect();
            let mut archive = if let Some(ref pw) = opts.password {
                if !pw.is_empty() {
                    unrar::Archive::with_password(archive_path, pw)
                        .open_for_processing()
                        .map_err(|e| format!("UnRAR open failed: {e}"))?
                } else {
                    unrar::Archive::new(archive_path)
                        .open_for_processing()
                        .map_err(|e| format!("UnRAR open failed: {e}"))?
                }
            } else {
                unrar::Archive::new(archive_path)
                    .open_for_processing()
                    .map_err(|e| format!("UnRAR open failed: {e}"))?
            };
            let mut extracted = 0u64;
            while let Some(header) = archive.read_header().map_err(|e| format!("UnRAR header error: {e}"))? {
                if cancel.is_cancelled() {
                    return Err("Extraction cancelled by user".to_string());
                }
                let entry_name = header.entry().filename.to_string_lossy().replace('\\', "/");
                let size = header.entry().unpacked_size;
                if !selected_set.is_empty() && !selected_set.contains(&entry_name) {
                    archive = header.skip().map_err(|e| format!("UnRAR skip error: {e}"))?;
                    continue;
                }
                reporter.update(extracted, &entry_name, false);
                archive = header
                    .extract_with_base(&dest_dir)
                    .map_err(|e| format!("UnRAR extract error on {entry_name}: {e}"))?;
                extracted += size;
            }
            engine_used = "Embedded Native UnRAR Engine".to_string();
            extracted.max(input_bytes)
        }
        "br" => {
            let f = BufReader::with_capacity(256 * 1024, File::open(archive_path).map_err(|e| e.to_string())?);
            let dec = brotli::Decompressor::new(f, 64 * 1024);
            let out_name = strip_archive_extensions(archive_path);
            let out_file = dest_dir.join(&out_name);
            engine_used = "Native Rust Brotli".to_string();
            copy_stream_to_file(dec, &out_file, &out_name, skip_existing, reporter, cancel)?
        }
        "tar.gz" => {
            let f = BufReader::with_capacity(256 * 1024, File::open(archive_path).map_err(|e| e.to_string())?);
            let dec = flate2::read::GzDecoder::new(f);
            engine_used = "Native Rust Gzip".to_string();
            extract_tar_reader(dec, &dest_dir, &opts.selected_entries, skip_existing, reporter, cancel)?
        }
        "gz" => {
            let f = BufReader::with_capacity(256 * 1024, File::open(archive_path).map_err(|e| e.to_string())?);
            let dec = flate2::read::GzDecoder::new(f);
            let out_name = strip_archive_extensions(archive_path);
            let out_file = dest_dir.join(&out_name);
            engine_used = "Native Rust Gzip".to_string();
            copy_stream_to_file(dec, &out_file, &out_name, skip_existing, reporter, cancel)?
        }
        "tar.bz2" => {
            let f = BufReader::with_capacity(256 * 1024, File::open(archive_path).map_err(|e| e.to_string())?);
            let dec = bzip2::read::BzDecoder::new(f);
            engine_used = "Native Rust Bzip2".to_string();
            extract_tar_reader(dec, &dest_dir, &opts.selected_entries, skip_existing, reporter, cancel)?
        }
        "bz2" => {
            let f = BufReader::with_capacity(256 * 1024, File::open(archive_path).map_err(|e| e.to_string())?);
            let dec = bzip2::read::BzDecoder::new(f);
            let out_name = strip_archive_extensions(archive_path);
            let out_file = dest_dir.join(&out_name);
            engine_used = "Native Rust Bzip2".to_string();
            copy_stream_to_file(dec, &out_file, &out_name, skip_existing, reporter, cancel)?
        }
        "tar.xz" => {
            let f = BufReader::with_capacity(256 * 1024, File::open(archive_path).map_err(|e| e.to_string())?);
            let dec = xz2::read::XzDecoder::new(f);
            engine_used = "Native Rust XZ".to_string();
            extract_tar_reader(dec, &dest_dir, &opts.selected_entries, skip_existing, reporter, cancel)?
        }
        "xz" => {
            let f = BufReader::with_capacity(256 * 1024, File::open(archive_path).map_err(|e| e.to_string())?);
            let dec = xz2::read::XzDecoder::new(f);
            let out_name = strip_archive_extensions(archive_path);
            let out_file = dest_dir.join(&out_name);
            engine_used = "Native Rust XZ".to_string();
            copy_stream_to_file(dec, &out_file, &out_name, skip_existing, reporter, cancel)?
        }
        "tar" => {
            let f = BufReader::with_capacity(512 * 1024, File::open(archive_path).map_err(|e| e.to_string())?);
            engine_used = "Native Rust TAR".to_string();
            extract_tar_reader(f, &dest_dir, &opts.selected_entries, skip_existing, reporter, cancel)?
        }
        "zip" => {
            let f = File::open(archive_path).map_err(|e| e.to_string())?;
            let mut archive = zip::ZipArchive::new(f).map_err(|e| format!("ZIP open failed: {e}"))?;
            let selected_set: HashSet<String> = opts
                .selected_entries
                .iter()
                .map(|s| s.replace('\\', "/"))
                .collect();
            let mut total = 0u64;
            let mut buf = vec![0u8; 256 * 1024];

            for i in 0..archive.len() {
                if cancel.is_cancelled() {
                    return Err("Extraction cancelled by user".to_string());
                }
                let mut file = if let Some(ref pw) = opts.password {
                    if !pw.is_empty() {
                        archive
                            .by_index_decrypt(i, pw.as_bytes())
                            .map_err(|e| format!("Invalid password or ZIP decrypt error: {e}"))?
                    } else {
                        archive.by_index(i).map_err(|e| e.to_string())?
                    }
                } else {
                    archive.by_index(i).map_err(|e| e.to_string())?
                };

                let entry_name = file.name().replace('\\', "/");
                if !selected_set.is_empty() && !selected_set.contains(&entry_name) {
                    continue;
                }
                let Some(enclosed) = file.enclosed_name().map(|p| p.to_path_buf()) else {
                    continue;
                };
                let out_path = dest_dir.join(enclosed);
                if file.is_dir() {
                    std::fs::create_dir_all(&out_path).map_err(|e| e.to_string())?;
                    continue;
                }
                if skip_existing && out_path.exists() {
                    continue;
                }
                if let Some(p) = out_path.parent() {
                    std::fs::create_dir_all(p).map_err(|e| e.to_string())?;
                }
                let mut out = File::create(&out_path).map_err(|e| e.to_string())?;
                loop {
                    if cancel.is_cancelled() {
                        return Err("Extraction cancelled by user".to_string());
                    }
                    let n = file.read(&mut buf).map_err(|e| e.to_string())?;
                    if n == 0 {
                        break;
                    }
                    out.write_all(&buf[..n]).map_err(|e| e.to_string())?;
                    total += n as u64;
                    reporter.update(total, &entry_name, false);
                }
            }
            engine_used = "Native Rust ZIP".to_string();
            total
        }
        "7z" => {
            // 100% Built-in Native Rust 7-Zip extraction with live progress, selective extract & instant cancel!
            let pw = opts
                .password
                .as_deref()
                .filter(|p| !p.is_empty())
                .map(sevenz_rust::Password::from)
                .unwrap_or_else(sevenz_rust::Password::empty);
            let selected_set: HashSet<String> = opts
                .selected_entries
                .iter()
                .map(|s| s.replace('\\', "/"))
                .collect();

            let mut reader = sevenz_rust::SevenZReader::open(archive_path, pw)
                .map_err(|e| format!("7z open failed: {e}"))?;
            let mut extracted = 0u64;
            let mut buf = vec![0u8; 256 * 1024];

            reader
                .for_each_entries(|entry, r| {
                    if cancel.is_cancelled() {
                        return Err(sevenz_rust::Error::other("Cancelled by user"));
                    }
                    let norm = entry.name().replace('\\', "/");
                    if !selected_set.is_empty() && !selected_set.contains(&norm) {
                        return Ok(true);
                    }
                    if norm.contains("..") {
                        return Ok(true);
                    }
                    let out_path = dest_dir.join(&norm);
                    if entry.is_directory() {
                        let _ = std::fs::create_dir_all(&out_path);
                        return Ok(true);
                    }
                    if skip_existing && out_path.exists() {
                        return Ok(true);
                    }
                    if let Some(p) = out_path.parent() {
                        let _ = std::fs::create_dir_all(p);
                    }
                    let mut out = File::create(&out_path).map_err(|e| sevenz_rust::Error::other(e.to_string()))?;
                    loop {
                        if cancel.is_cancelled() {
                            return Err(sevenz_rust::Error::other("Cancelled by user"));
                        }
                        let n = r.read(&mut buf).map_err(|e| sevenz_rust::Error::other(e.to_string()))?;
                        if n == 0 {
                            break;
                        }
                        out.write_all(&buf[..n]).map_err(|e| sevenz_rust::Error::other(e.to_string()))?;
                        extracted += n as u64;
                        reporter.update(extracted, &norm, false);
                    }
                    Ok(true)
                })
                .map_err(|e| format!("7z extraction failed: {e}"))?;

            engine_used = "Built-in Rust 7-Zip Engine".to_string();
            extracted.max(input_bytes)
        }
        _ => {
            // RAR, RAR5, ISO, CAB, WIM, DMG, etc. via system 7z
            reporter.update(input_bytes / 3, "Extracting via 7-Zip System Engine...", true);
            sevenzip_fallback::extract_with_7z(
                archive_path,
                &dest_dir,
                opts.password.as_deref(),
                &opts.selected_entries,
            )?;
            engine_used = "7-Zip System Engine".to_string();
            input_bytes
        }
    };

    let elapsed_ms = started.elapsed().as_millis().max(1) as u64;
    let speed_mbps = (output_bytes.max(input_bytes) as f64 / (1024.0 * 1024.0)) / (elapsed_ms as f64 / 1000.0);

    reporter.finish(output_bytes.max(input_bytes), false);

    Ok(OperationResult {
        success: true,
        message: format!("Extracted to {}", dest_dir.to_string_lossy()),
        output_path: dest_dir.to_string_lossy().to_string(),
        input_bytes,
        output_bytes,
        elapsed_ms,
        speed_mbps,
        ratio_percent: 100.0,
        engine_used,
    })
}
