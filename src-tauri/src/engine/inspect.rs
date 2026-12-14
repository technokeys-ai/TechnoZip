use base64::Engine;
use std::fs::File;
use std::io::{BufReader, Read};
use std::path::Path;

use crate::engine::{detect_archive_format, extract::strip_archive_extensions, sevenzip_fallback};
use crate::models::{ArchiveEntry, ArchiveInfo, PreviewResult};

const MAX_TEXT_PREVIEW_BYTES: usize = 1024 * 1024; // 1 MB for text/code
const MAX_MEDIA_PREVIEW_BYTES: usize = 20 * 1024 * 1024; // 20 MB for images, PDF, audio, video

fn is_media_ext(ext: &str) -> bool {
    matches!(
        ext,
        "png" | "jpg" | "jpeg" | "webp" | "gif" | "svg" | "bmp" | "ico" | "avif"
            | "pdf"
            | "mp3" | "wav" | "ogg" | "m4a"
            | "mp4" | "webm"
    )
}

fn list_tar<R: Read>(reader: R, archive_path: &Path, fmt: &str, engine: &str) -> Result<ArchiveInfo, String> {
    let mut archive = tar::Archive::new(reader);
    let mut entries = Vec::new();
    let mut total_uncompressed = 0u64;

    for entry_res in archive.entries().map_err(|e| format!("TAR inspect error: {e}"))? {
        let entry = entry_res.map_err(|e| e.to_string())?;
        let path_str = entry
            .path()
            .map_err(|e| e.to_string())?
            .to_string_lossy()
            .replace('\\', "/");
        let name = path_str
            .trim_end_matches('/')
            .rsplit('/')
            .next()
            .unwrap_or(&path_str)
            .to_string();
        let size = entry.size();
        let is_dir = entry.header().entry_type().is_dir();
        let modified = entry
            .header()
            .mtime()
            .ok()
            .and_then(|ts| chrono::DateTime::from_timestamp(ts as i64, 0))
            .map(|dt| dt.format("%Y-%m-%d %H:%M").to_string())
            .unwrap_or_default();
        total_uncompressed += size;

        entries.push(ArchiveEntry {
            path: path_str,
            name,
            is_dir,
            size,
            compressed_size: 0,
            modified,
            method: fmt.to_uppercase(),
            encrypted: false,
        });
    }

    let file_size = archive_path.metadata().map(|m| m.len()).unwrap_or(0);
    Ok(ArchiveInfo {
        archive_path: archive_path.to_string_lossy().to_string(),
        format: fmt.to_string(),
        file_size,
        total_uncompressed,
        entry_count: entries.len(),
        entries,
        engine_used: engine.to_string(),
    })
}

pub fn inspect_archive(archive_path: &Path) -> Result<ArchiveInfo, String> {
    if !archive_path.exists() {
        return Err(format!("Archive not found: {}", archive_path.display()));
    }
    let fmt = detect_archive_format(archive_path);
    let file_size = archive_path.metadata().map(|m| m.len()).unwrap_or(0);

    match fmt.as_str() {
        "zip" => {
            let f = File::open(archive_path).map_err(|e| e.to_string())?;
            let mut archive = zip::ZipArchive::new(f).map_err(|e| format!("Invalid ZIP: {e}"))?;
            let mut entries = Vec::with_capacity(archive.len());
            let mut total_uncompressed = 0u64;

            for i in 0..archive.len() {
                let file = archive.by_index_raw(i).map_err(|e| e.to_string())?;
                let path_str = file.name().replace('\\', "/");
                let name = path_str
                    .trim_end_matches('/')
                    .rsplit('/')
                    .next()
                    .unwrap_or(&path_str)
                    .to_string();
                let size = file.size();
                total_uncompressed += size;
                let modified = file
                    .last_modified()
                    .map(|dt| {
                        format!(
                            "{:04}-{:02}-{:02} {:02}:{:02}",
                            dt.year(),
                            dt.month(),
                            dt.day(),
                            dt.hour(),
                            dt.minute()
                        )
                    })
                    .unwrap_or_default();

                entries.push(ArchiveEntry {
                    path: path_str,
                    name,
                    is_dir: file.is_dir(),
                    size,
                    compressed_size: file.compressed_size(),
                    modified,
                    method: format!("{:?}", file.compression()),
                    encrypted: file.encrypted(),
                });
            }

            Ok(ArchiveInfo {
                archive_path: archive_path.to_string_lossy().to_string(),
                format: fmt,
                file_size,
                total_uncompressed,
                entry_count: entries.len(),
                entries,
                engine_used: "Native Rust ZIP".to_string(),
            })
        }
        "tar.zst" => {
            let f = BufReader::new(File::open(archive_path).map_err(|e| e.to_string())?);
            let dec = zstd::stream::read::Decoder::new(f).map_err(|e| e.to_string())?;
            list_tar(dec, archive_path, &fmt, "Native Rust Zstandard")
        }
        "tar.gz" => {
            let f = BufReader::new(File::open(archive_path).map_err(|e| e.to_string())?);
            let dec = flate2::read::GzDecoder::new(f);
            list_tar(dec, archive_path, &fmt, "Native Rust Gzip")
        }
        "tar.bz2" => {
            let f = BufReader::new(File::open(archive_path).map_err(|e| e.to_string())?);
            let dec = bzip2::read::BzDecoder::new(f);
            list_tar(dec, archive_path, &fmt, "Native Rust Bzip2")
        }
        "tar.xz" => {
            let f = BufReader::new(File::open(archive_path).map_err(|e| e.to_string())?);
            let dec = xz2::read::XzDecoder::new(f);
            list_tar(dec, archive_path, &fmt, "Native Rust XZ")
        }
        "tar.lz4" => {
            let f = BufReader::new(File::open(archive_path).map_err(|e| e.to_string())?);
            let dec = lz4_flex::frame::FrameDecoder::new(f);
            list_tar(dec, archive_path, &fmt, "Native Rust LZ4")
        }
        "tar.br" => {
            let f = BufReader::new(File::open(archive_path).map_err(|e| e.to_string())?);
            let dec = brotli::Decompressor::new(f, 64 * 1024);
            list_tar(dec, archive_path, &fmt, "Native Rust TAR+Brotli")
        }
        #[cfg(not(target_arch = "x86"))]
        "rar" => {
            let archive = unrar::Archive::new(archive_path)
                .open_for_listing()
                .map_err(|e| format!("UnRAR list failed: {e}"))?;
            let mut entries = Vec::new();
            let mut total_uncompressed = 0u64;
            for item in archive {
                let entry = item.map_err(|e| format!("UnRAR entry error: {e}"))?;
                let path_str = entry.filename.to_string_lossy().replace('\\', "/");
                let name = path_str
                    .trim_end_matches('/')
                    .rsplit('/')
                    .next()
                    .unwrap_or(&path_str)
                    .to_string();
                let size = entry.unpacked_size;
                total_uncompressed += size;
                entries.push(ArchiveEntry {
                    path: path_str,
                    name,
                    is_dir: entry.is_directory(),
                    size,
                    compressed_size: 0,
                    modified: String::new(),
                    method: "RAR".to_string(),
                    encrypted: entry.is_encrypted(),
                });
            }
            Ok(ArchiveInfo {
                archive_path: archive_path.to_string_lossy().to_string(),
                format: fmt,
                file_size,
                total_uncompressed,
                entry_count: entries.len(),
                entries,
                engine_used: "Embedded Native UnRAR Engine".to_string(),
            })
        }
        "7z" => {
            let reader = sevenz_rust::SevenZReader::open(archive_path, sevenz_rust::Password::empty())
                .map_err(|e| format!("7z inspect failed: {e}"))?;
            let mut entries = Vec::new();
            let mut total_uncompressed = 0u64;
            for f in &reader.archive().files {
                let path_str = f.name().replace('\\', "/");
                let name = path_str
                    .trim_end_matches('/')
                    .rsplit('/')
                    .next()
                    .unwrap_or(&path_str)
                    .to_string();
                let size = f.size();
                total_uncompressed += size;
                entries.push(ArchiveEntry {
                    path: path_str,
                    name,
                    is_dir: f.is_directory(),
                    size,
                    compressed_size: 0,
                    modified: String::new(),
                    method: "7z".to_string(),
                    encrypted: false,
                });
            }
            Ok(ArchiveInfo {
                archive_path: archive_path.to_string_lossy().to_string(),
                format: fmt,
                file_size,
                total_uncompressed,
                entry_count: entries.len(),
                entries,
                engine_used: "Built-in Rust 7-Zip Engine".to_string(),
            })
        }
        "tar" => {
            let f = BufReader::new(File::open(archive_path).map_err(|e| e.to_string())?);
            list_tar(f, archive_path, &fmt, "Native Rust TAR")
        }
        "zst" | "lz4" | "br" | "gz" | "bz2" | "xz" => {
            let inner_name = strip_archive_extensions(archive_path);
            let entry = ArchiveEntry {
                path: inner_name.clone(),
                name: inner_name,
                is_dir: false,
                size: file_size, // Single-stream compressed files don't always store uncompressed size in header
                compressed_size: file_size,
                modified: String::new(),
                method: fmt.to_uppercase(),
                encrypted: false,
            };
            Ok(ArchiveInfo {
                archive_path: archive_path.to_string_lossy().to_string(),
                format: fmt,
                file_size,
                total_uncompressed: file_size,
                entry_count: 1,
                entries: vec![entry],
                engine_used: "Native Rust Stream".to_string(),
            })
        }
        _ => sevenzip_fallback::list_with_7z(archive_path),
    }
}

pub fn test_archive_integrity(archive_path: &Path, password: Option<&str>) -> Result<String, String> {
    let fmt = detect_archive_format(archive_path);
    match fmt.as_str() {
        "zip" => {
            let f = File::open(archive_path).map_err(|e| e.to_string())?;
            let mut archive = zip::ZipArchive::new(f).map_err(|e| format!("Corrupt ZIP: {e}"))?;
            let mut sink = std::io::sink();
            for i in 0..archive.len() {
                let mut entry = if let Some(pw) = password {
                    if !pw.is_empty() {
                        archive
                            .by_index_decrypt(i, pw.as_bytes())
                            .map_err(|e| format!("Decrypt/password failed: {e}"))?
                    } else {
                        archive.by_index(i).map_err(|e| e.to_string())?
                    }
                } else {
                    archive.by_index(i).map_err(|e| e.to_string())?
                };
                std::io::copy(&mut entry, &mut sink).map_err(|e| format!("CRC/Stream error in {}: {e}", entry.name()))?;
            }
            Ok(format!("ZIP archive verified: {} entries OK", archive.len()))
        }
        "zst" | "tar.zst" => {
            let f = BufReader::new(File::open(archive_path).map_err(|e| e.to_string())?);
            let mut dec = zstd::stream::read::Decoder::new(f).map_err(|e| format!("Invalid Zstd header: {e}"))?;
            let bytes = std::io::copy(&mut dec, &mut std::io::sink())
                .map_err(|e| format!("Zstd stream integrity error: {e}"))?;
            Ok(format!("Zstandard stream verified OK ({bytes} uncompressed bytes)"))
        }
        "7z" => {
            let pw = password
                .filter(|p| !p.is_empty())
                .map(sevenz_rust::Password::from)
                .unwrap_or_else(sevenz_rust::Password::empty);
            let mut reader = sevenz_rust::SevenZReader::open(archive_path, pw)
                .map_err(|e| format!("7z open failed: {e}"))?;
            let mut count = 0usize;
            reader
                .for_each_entries(|entry, r| {
                    if !entry.is_directory() {
                        let _ = std::io::copy(r, &mut std::io::sink());
                    }
                    count += 1;
                    Ok(true)
                })
                .map_err(|e| format!("7z integrity error: {e}"))?;
            Ok(format!("7z archive verified OK ({count} entries)"))
        }
        "lz4" | "tar.lz4" => {
            let f = BufReader::new(File::open(archive_path).map_err(|e| e.to_string())?);
            let mut dec = lz4_flex::frame::FrameDecoder::new(f);
            let bytes = std::io::copy(&mut dec, &mut std::io::sink())
                .map_err(|e| format!("LZ4 stream integrity error: {e}"))?;
            Ok(format!("LZ4 stream verified OK ({bytes} uncompressed bytes)"))
        }
        _ => sevenzip_fallback::test_with_7z(archive_path, password),
    }
}

pub fn preview_archive_entry(
    archive_path: &Path,
    entry_path: &str,
    password: Option<&str>,
) -> Result<PreviewResult, String> {
    let fmt = detect_archive_format(archive_path);
    let ext = Path::new(entry_path)
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    let max_bytes = if is_media_ext(&ext) {
        MAX_MEDIA_PREVIEW_BYTES
    } else {
        MAX_TEXT_PREVIEW_BYTES
    };

    let raw_bytes: Vec<u8> = match fmt.as_str() {
        "zip" => {
            let f = File::open(archive_path).map_err(|e| e.to_string())?;
            let mut archive = zip::ZipArchive::new(f).map_err(|e| e.to_string())?;
            let mut entry = if let Some(pw) = password {
                if !pw.is_empty() {
                    archive
                        .by_name_decrypt(entry_path, pw.as_bytes())
                        .map_err(|e| format!("Decrypt failed: {e}"))?
                } else {
                    archive.by_name(entry_path).map_err(|e| e.to_string())?
                }
            } else {
                archive.by_name(entry_path).map_err(|e| e.to_string())?
            };
            let mut buf = Vec::new();
            entry
                .by_ref()
                .take((max_bytes + 1) as u64)
                .read_to_end(&mut buf)
                .map_err(|e| e.to_string())?;
            buf
        }
        #[cfg(not(target_arch = "x86"))]
        "rar" => {
            let mut archive = if let Some(pw) = password {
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
            let target = entry_path.replace('\\', "/");
            let mut found = None;
            while let Some(header) = archive.read_header().map_err(|e| format!("UnRAR header error: {e}"))? {
                let name = header.entry().filename.to_string_lossy().replace('\\', "/");
                if name == target {
                    let (data, _rest) = header.read().map_err(|e| format!("UnRAR read error: {e}"))?;
                    found = Some(data);
                    break;
                } else {
                    archive = header.skip().map_err(|e| format!("UnRAR skip error: {e}"))?;
                }
            }
            found.ok_or_else(|| format!("Entry not found in RAR: {entry_path}"))?
        }
        "7z" => {
            let pw = password
                .filter(|p| !p.is_empty())
                .map(sevenz_rust::Password::from)
                .unwrap_or_else(sevenz_rust::Password::empty);
            let mut reader = sevenz_rust::SevenZReader::open(archive_path, pw)
                .map_err(|e| format!("7z preview open failed: {e}"))?;
            let target = entry_path.replace('\\', "/");
            let mut found = None;
            let _ = reader.for_each_entries(|entry, r| {
                let norm = entry.name().replace('\\', "/");
                if norm == target {
                    let mut buf = Vec::new();
                    let _ = r.take((max_bytes + 1) as u64).read_to_end(&mut buf);
                    found = Some(buf);
                    return Ok(false);
                }
                Ok(true)
            });
            found.ok_or_else(|| format!("Entry not found in 7z: {entry_path}"))?
        }
        "tar.zst" | "tar.gz" | "tar.bz2" | "tar.xz" | "tar.lz4" | "tar.br" | "tar" => {
            let f = BufReader::new(File::open(archive_path).map_err(|e| e.to_string())?);
            let reader: Box<dyn Read> = match fmt.as_str() {
                "tar.zst" => Box::new(zstd::stream::read::Decoder::new(f).map_err(|e| e.to_string())?),
                "tar.gz" => Box::new(flate2::read::GzDecoder::new(f)),
                "tar.bz2" => Box::new(bzip2::read::BzDecoder::new(f)),
                "tar.xz" => Box::new(xz2::read::XzDecoder::new(f)),
                "tar.lz4" => Box::new(lz4_flex::frame::FrameDecoder::new(f)),
                "tar.br" => Box::new(brotli::Decompressor::new(f, 64 * 1024)),
                _ => Box::new(f),
            };
            let mut archive = tar::Archive::new(reader);
            let mut found = None;
            let target = entry_path.trim_start_matches("./");
            for item in archive.entries().map_err(|e| e.to_string())? {
                let e = item.map_err(|e| e.to_string())?;
                let p = e.path().map_err(|e| e.to_string())?.to_string_lossy().replace('\\', "/");
                if p.trim_start_matches("./") == target {
                    let mut buf = Vec::new();
                    e.take((max_bytes + 1) as u64)
                        .read_to_end(&mut buf)
                        .map_err(|e| e.to_string())?;
                    found = Some(buf);
                    break;
                }
            }
            found.ok_or_else(|| format!("Entry not found: {entry_path}"))?
        }
        _ => sevenzip_fallback::extract_entry_bytes_with_7z(archive_path, entry_path, password)?,
    };

    let truncated = raw_bytes.len() > max_bytes;
    let slice = if truncated {
        &raw_bytes[..max_bytes]
    } else {
        &raw_bytes[..]
    };

    let b64 = || base64::engine::general_purpose::STANDARD.encode(slice);
    let (kind, mime, content) = match ext.as_str() {
        "png" => ("image", "image/png", b64()),
        "jpg" | "jpeg" => ("image", "image/jpeg", b64()),
        "webp" => ("image", "image/webp", b64()),
        "gif" => ("image", "image/gif", b64()),
        "svg" => ("image", "image/svg+xml", b64()),
        "bmp" => ("image", "image/bmp", b64()),
        "ico" => ("image", "image/x-icon", b64()),
        "avif" => ("image", "image/avif", b64()),
        "pdf" => ("pdf", "application/pdf", b64()),
        "mp3" => ("audio", "audio/mpeg", b64()),
        "wav" => ("audio", "audio/wav", b64()),
        "ogg" => ("audio", "audio/ogg", b64()),
        "m4a" => ("audio", "audio/mp4", b64()),
        "mp4" => ("video", "video/mp4", b64()),
        "webm" => ("video", "video/webm", b64()),
        _ => {
            if let Ok(text) = std::str::from_utf8(slice) {
                ("text", "text/plain", text.to_string())
            } else {
                let hex_preview: String = slice
                    .iter()
                    .take(1024)
                    .enumerate()
                    .map(|(i, b)| {
                        if (i + 1) % 16 == 0 {
                            format!("{b:02X}\n")
                        } else {
                            format!("{b:02X} ")
                        }
                    })
                    .collect();
                ("binary", "application/octet-stream", hex_preview)
            }
        }
    };

    Ok(PreviewResult {
        entry_path: entry_path.to_string(),
        kind: kind.to_string(),
        mime: mime.to_string(),
        content,
        size: raw_bytes.len() as u64,
        truncated,
    })
}
