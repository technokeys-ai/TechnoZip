pub mod benchmark;
pub mod compress;
pub mod extract;
pub mod hash;
pub mod inspect;
pub mod sevenzip_fallback;

use std::path::Path;
use walkdir::WalkDir;

/// Extensions that are already heavily compressed; storing them saves CPU time.
const INCOMPRESSIBLE_EXTS: &[&str] = &[
    "jpg", "jpeg", "png", "webp", "avif", "heic", "gif",
    "mp4", "mkv", "mov", "avi", "webm", "m4v",
    "mp3", "aac", "ogg", "opus", "flac", "m4a",
    "zip", "7z", "rar", "gz", "zst", "xz", "bz2", "lz4", "br",
    "pdf", "woff2",
];

pub fn is_incompressible(path: &Path) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .map(|ext| INCOMPRESSIBLE_EXTS.contains(&ext.to_ascii_lowercase().as_str()))
        .unwrap_or(false)
}

pub fn calculate_total_size(inputs: &[String]) -> u64 {
    let mut total = 0u64;
    for inp in inputs {
        let p = Path::new(inp);
        if p.is_file() {
            if let Ok(m) = p.metadata() {
                total += m.len();
            }
        } else if p.is_dir() {
            for entry in WalkDir::new(p).into_iter().flatten() {
                if entry.file_type().is_file() {
                    if let Ok(m) = entry.metadata() {
                        total += m.len();
                    }
                }
            }
        }
    }
    total
}

pub fn detect_archive_format(path: &Path) -> String {
    let lower = path
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();

    if lower.ends_with(".tar.zst") || lower.ends_with(".tzst") {
        "tar.zst".to_string()
    } else if lower.ends_with(".tar.br") {
        "tar.br".to_string()
    } else if lower.ends_with(".tar.gz") || lower.ends_with(".tgz") {
        "tar.gz".to_string()
    } else if lower.ends_with(".tar.xz") || lower.ends_with(".txz") {
        "tar.xz".to_string()
    } else if lower.ends_with(".tar.bz2") || lower.ends_with(".tbz2") || lower.ends_with(".tbz") {
        "tar.bz2".to_string()
    } else if lower.ends_with(".tar.lz4") {
        "tar.lz4".to_string()
    } else if lower.ends_with(".zst") {
        "zst".to_string()
    } else if lower.ends_with(".lz4") {
        "lz4".to_string()
    } else if lower.ends_with(".br") {
        "br".to_string()
    } else if lower.ends_with(".zip") || lower.ends_with(".jar") || lower.ends_with(".apk") || lower.ends_with(".docx") || lower.ends_with(".xlsx") {
        "zip".to_string()
    } else if lower.ends_with(".7z") {
        "7z".to_string()
    } else if lower.ends_with(".tar") {
        "tar".to_string()
    } else if lower.ends_with(".gz") {
        "gz".to_string()
    } else if lower.ends_with(".xz") {
        "xz".to_string()
    } else if lower.ends_with(".bz2") {
        "bz2".to_string()
    } else if lower.ends_with(".rar") {
        "rar".to_string()
    } else if lower.ends_with(".iso") {
        "iso".to_string()
    } else if lower.ends_with(".cab") {
        "cab".to_string()
    } else if lower.ends_with(".wim") || lower.ends_with(".esd") {
        "wim".to_string()
    } else {
        path.extension()
            .and_then(|e| e.to_str())
            .unwrap_or("unknown")
            .to_ascii_lowercase()
    }
}

pub fn effective_threads(threads: u32) -> u32 {
    if threads == 0 {
        std::thread::available_parallelism()
            .map(|n| n.get() as u32)
            .unwrap_or(4)
    } else {
        threads
    }
}

/// Generates a non-conflicting path like `Archive (1).tar.zst` or `Folder (1)`.
pub fn unique_path(path: &Path) -> std::path::PathBuf {
    if !path.exists() {
        return path.to_path_buf();
    }
    let parent = path.parent().unwrap_or_else(|| Path::new(""));
    let file_name = path.file_name().and_then(|s| s.to_str()).unwrap_or("archive");

    let (stem, ext) = {
        let lower = file_name.to_ascii_lowercase();
        let compound = [".tar.zst", ".tar.gz", ".tar.xz", ".tar.bz2", ".tar.lz4", ".tar.br"]
            .into_iter()
            .find(|s| lower.ends_with(s));
        if let Some(suf) = compound {
            (&file_name[..file_name.len() - suf.len()], &file_name[file_name.len() - suf.len()..])
        } else if path.is_dir() {
            (file_name, "")
        } else if let Some(dot) = file_name.rfind('.') {
            (&file_name[..dot], &file_name[dot..])
        } else {
            (file_name, "")
        }
    };

    for n in 1..10000u32 {
        let candidate = parent.join(format!("{stem} ({n}){ext}"));
        if !candidate.exists() {
            return candidate;
        }
    }
    parent.join(format!("{stem}_new{ext}"))
}
