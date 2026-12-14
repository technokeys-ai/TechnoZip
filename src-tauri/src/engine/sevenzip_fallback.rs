use std::path::{Path, PathBuf};
use std::process::Command;

use crate::models::{ArchiveEntry, ArchiveInfo};

#[cfg(windows)]
use std::os::windows::process::CommandExt;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x08000000;

fn new_hidden_cmd(program: &Path) -> Command {
    #[allow(unused_mut)]
    let mut cmd = Command::new(program);
    #[cfg(windows)]
    {
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    cmd
}

pub fn find_seven_zip() -> Option<PathBuf> {
    let candidates: Vec<PathBuf> = if cfg!(windows) {
        vec![
            PathBuf::from(r"C:\Program Files\7-Zip\7z.exe"),
            PathBuf::from(r"C:\Program Files (x86)\7-Zip\7z.exe"),
            PathBuf::from(r"C:\Program Files\7-Zip-Zstandard\7z.exe"),
        ]
    } else {
        vec![
            PathBuf::from("/usr/bin/7z"),
            PathBuf::from("/usr/local/bin/7z"),
            PathBuf::from("/opt/homebrew/bin/7z"),
            PathBuf::from("/usr/bin/7zz"),
        ]
    };

    for c in candidates {
        if c.exists() {
            return Some(c);
        }
    }

    // Fallback to PATH lookup (always hidden — zero console flash!)
    let bin = if cfg!(windows) { "7z.exe" } else { "7z" };
    if new_hidden_cmd(Path::new(bin)).arg("i").output().is_ok() {
        return Some(PathBuf::from(bin));
    }
    None
}

pub fn seven_zip_has_zstd(seven_zip: &Path) -> bool {
    if let Ok(out) = new_hidden_cmd(seven_zip).arg("i").output() {
        let text = String::from_utf8_lossy(&out.stdout);
        return text.contains("ZSTD") || text.contains("zstd.dll");
    }
    false
}

pub fn find_zstd_cli() -> Option<PathBuf> {
    let bin = if cfg!(windows) { "zstd.exe" } else { "zstd" };
    if new_hidden_cmd(Path::new(bin)).arg("--version").output().is_ok() {
        return Some(PathBuf::from(bin));
    }
    None
}

pub fn find_rar_cli() -> Option<PathBuf> {
    let candidates: Vec<PathBuf> = if cfg!(windows) {
        vec![
            PathBuf::from(r"C:\Program Files\WinRAR\Rar.exe"),
            PathBuf::from(r"C:\Program Files (x86)\WinRAR\Rar.exe"),
        ]
    } else {
        vec![
            PathBuf::from("/usr/bin/rar"),
            PathBuf::from("/usr/local/bin/rar"),
            PathBuf::from("/opt/homebrew/bin/rar"),
        ]
    };
    for c in candidates {
        if c.exists() {
            return Some(c);
        }
    }
    let bin = if cfg!(windows) { "rar.exe" } else { "rar" };
    if new_hidden_cmd(Path::new(bin)).output().is_ok() {
        return Some(PathBuf::from(bin));
    }
    None
}

pub fn compress_with_rar(
    inputs: &[String],
    output_path: &Path,
    level: i32,
    threads: u32,
    password: Option<&str>,
    encrypt_headers: bool,
    split_mb: u64,
) -> Result<(), String> {
    let rar = find_rar_cli().ok_or_else(|| {
        "Creating .rar archives requires rar.exe (WinRAR CLI) on the system. For fully built-in high-ratio archives, use .tar.zst or .7z.".to_string()
    })?;
    let mut cmd = new_hidden_cmd(&rar);
    cmd.arg("a").arg("-r").arg("-ep1").arg("-y");
    let rar_level = (level.clamp(0, 9) * 5) / 9;
    cmd.arg(format!("-m{rar_level}"));
    if threads > 0 {
        cmd.arg(format!("-mt{threads}"));
    }
    if let Some(pw) = password {
        if !pw.is_empty() {
            if encrypt_headers {
                cmd.arg(format!("-hp{pw}"));
            } else {
                cmd.arg(format!("-p{pw}"));
            }
        }
    }
    if split_mb > 0 {
        cmd.arg(format!("-v{split_mb}m"));
    }
    cmd.arg(output_path);
    for inp in inputs {
        cmd.arg(inp);
    }
    let output = cmd.output().map_err(|e| format!("Failed to invoke rar: {e}"))?;
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        let stdout = String::from_utf8_lossy(&output.stdout);
        return Err(format!("RAR compression failed: {} {}", stderr.trim(), stdout.trim()));
    }
    Ok(())
}

pub fn compress_wim_with_7z(inputs: &[String], output_path: &Path) -> Result<(), String> {
    let seven_zip = find_seven_zip()
        .ok_or_else(|| "Creating .wim archives requires 7-Zip installed on the system.".to_string())?;
    let mut cmd = new_hidden_cmd(&seven_zip);
    cmd.arg("a").arg("-twim").arg("-y").arg(output_path);
    for inp in inputs {
        cmd.arg(inp);
    }
    let output = cmd.output().map_err(|e| format!("Failed to run 7z for WIM: {e}"))?;
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(format!("WIM creation failed: {}", stderr.trim()));
    }
    Ok(())
}

pub fn list_with_7z(archive_path: &Path) -> Result<ArchiveInfo, String> {
    let seven_zip = find_seven_zip().ok_or_else(|| {
        "Format requires 7-Zip (not found on system). Install 7-Zip or p7zip to open RAR/ISO/CAB/WIM archives.".to_string()
    })?;

    let output = new_hidden_cmd(&seven_zip)
        .args(["l", "-slt", "-ba"])
        .arg(archive_path)
        .output()
        .map_err(|e| format!("Failed to invoke 7z: {e}"))?;

    if !output.status.success() {
        let err = String::from_utf8_lossy(&output.stderr);
        return Err(format!("7z list failed: {}", err.trim()));
    }

    let stdout = String::from_utf8_lossy(&output.stdout);
    let mut entries = Vec::new();
    let mut total_uncompressed = 0u64;

    let mut cur_path = String::new();
    let mut cur_size = 0u64;
    let mut cur_packed = 0u64;
    let mut cur_modified = String::new();
    let mut cur_method = String::new();
    let mut cur_is_dir = false;
    let mut cur_encrypted = false;

    let flush = |entries: &mut Vec<ArchiveEntry>,
                 total_uncompressed: &mut u64,
                 cur_path: &mut String,
                 cur_size: &mut u64,
                 cur_packed: &mut u64,
                 cur_modified: &mut String,
                 cur_method: &mut String,
                 cur_is_dir: &mut bool,
                 cur_encrypted: &mut bool| {
        if !cur_path.is_empty() {
            let normalized = cur_path.replace('\\', "/");
            let name = normalized
                .trim_end_matches('/')
                .rsplit('/')
                .next()
                .unwrap_or(&normalized)
                .to_string();
            *total_uncompressed += *cur_size;
            entries.push(ArchiveEntry {
                path: normalized,
                name,
                is_dir: *cur_is_dir,
                size: *cur_size,
                compressed_size: *cur_packed,
                modified: cur_modified.clone(),
                method: cur_method.clone(),
                encrypted: *cur_encrypted,
            });
            cur_path.clear();
            *cur_size = 0;
            *cur_packed = 0;
            cur_modified.clear();
            cur_method.clear();
            *cur_is_dir = false;
            *cur_encrypted = false;
        }
    };

    for line in stdout.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            flush(
                &mut entries,
                &mut total_uncompressed,
                &mut cur_path,
                &mut cur_size,
                &mut cur_packed,
                &mut cur_modified,
                &mut cur_method,
                &mut cur_is_dir,
                &mut cur_encrypted,
            );
            continue;
        }
        if let Some((k, v)) = trimmed.split_once(" = ") {
            match k {
                "Path" => cur_path = v.to_string(),
                "Size" => cur_size = v.parse().unwrap_or(0),
                "Packed Size" => cur_packed = v.parse().unwrap_or(0),
                "Modified" => cur_modified = v.to_string(),
                "Method" => cur_method = v.to_string(),
                "Folder" => cur_is_dir = v == "+",
                "Attributes" => {
                    if v.contains('D') {
                        cur_is_dir = true;
                    }
                }
                "Encrypted" => cur_encrypted = v == "+",
                _ => {}
            }
        }
    }
    flush(
        &mut entries,
        &mut total_uncompressed,
        &mut cur_path,
        &mut cur_size,
        &mut cur_packed,
        &mut cur_modified,
        &mut cur_method,
        &mut cur_is_dir,
        &mut cur_encrypted,
    );

    let file_size = archive_path.metadata().map(|m| m.len()).unwrap_or(0);
    let format = super::detect_archive_format(archive_path);
    Ok(ArchiveInfo {
        archive_path: archive_path.to_string_lossy().to_string(),
        format,
        file_size,
        total_uncompressed,
        entry_count: entries.len(),
        entries,
        engine_used: "7-Zip System Engine".to_string(),
    })
}

pub fn extract_with_7z(
    archive_path: &Path,
    output_dir: &Path,
    password: Option<&str>,
    selected_entries: &[String],
) -> Result<(), String> {
    let seven_zip = find_seven_zip()
        .ok_or_else(|| "7-Zip not found on system for extracting this archive format.".to_string())?;

    std::fs::create_dir_all(output_dir).map_err(|e| e.to_string())?;
    let mut cmd = new_hidden_cmd(&seven_zip);
    cmd.arg("x").arg("-y");
    cmd.arg(format!("-o{}", output_dir.to_string_lossy()));
    if let Some(pw) = password {
        if !pw.is_empty() {
            cmd.arg(format!("-p{pw}"));
        }
    }
    cmd.arg(archive_path);
    for entry in selected_entries {
        cmd.arg(entry);
    }

    let output = cmd.output().map_err(|e| format!("Failed to run 7z: {e}"))?;
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        let stdout = String::from_utf8_lossy(&output.stdout);
        return Err(format!("7z extraction failed: {} {}", stderr.trim(), stdout.trim()));
    }
    Ok(())
}

pub fn test_with_7z(archive_path: &Path, password: Option<&str>) -> Result<String, String> {
    let seven_zip = find_seven_zip()
        .ok_or_else(|| "7-Zip not found on system.".to_string())?;

    let mut cmd = new_hidden_cmd(&seven_zip);
    cmd.arg("t").arg("-y");
    if let Some(pw) = password {
        if !pw.is_empty() {
            cmd.arg(format!("-p{pw}"));
        }
    }
    cmd.arg(archive_path);
    let output = cmd.output().map_err(|e| format!("Failed to run 7z test: {e}"))?;
    if output.status.success() {
        Ok("Archive integrity verified (OK)".to_string())
    } else {
        let stderr = String::from_utf8_lossy(&output.stderr);
        Err(format!("Archive test failed: {}", stderr.trim()))
    }
}

pub fn extract_entry_bytes_with_7z(
    archive_path: &Path,
    entry_path: &str,
    password: Option<&str>,
) -> Result<Vec<u8>, String> {
    let seven_zip = find_seven_zip()
        .ok_or_else(|| "7-Zip not found on system.".to_string())?;

    let mut cmd = new_hidden_cmd(&seven_zip);
    cmd.arg("x").arg("-so").arg("-y");
    if let Some(pw) = password {
        if !pw.is_empty() {
            cmd.arg(format!("-p{pw}"));
        }
    }
    cmd.arg(archive_path).arg(entry_path);

    let output = cmd.output().map_err(|e| format!("Failed to preview entry via 7z: {e}"))?;
    if !output.status.success() {
        return Err(format!("7z preview failed: {}", String::from_utf8_lossy(&output.stderr)));
    }
    Ok(output.stdout)
}
