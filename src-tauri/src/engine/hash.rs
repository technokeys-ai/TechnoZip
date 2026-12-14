use md5::Digest;
use std::fs::File;
use std::io::{BufReader, Read};
use std::path::Path;
use std::time::Instant;

use crate::models::FileHashResult;
use crate::progress::{CancelToken, ProgressReporter};

pub fn compute_file_hashes(
    path_str: &str,
    reporter: &mut ProgressReporter,
    cancel: &CancelToken,
) -> Result<FileHashResult, String> {
    let path = Path::new(path_str);
    if !path.is_file() {
        return Err(format!("Not a readable file: {path_str}"));
    }
    let size = path.metadata().map_err(|e| e.to_string())?.len();
    let file_name = path
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("file")
        .to_string();

    let started = Instant::now();
    let mut reader = BufReader::with_capacity(1024 * 1024, File::open(path).map_err(|e| e.to_string())?);

    let mut blake3_hasher = blake3::Hasher::new();
    let mut sha256_hasher = sha2::Sha256::new();
    let mut sha1_hasher = sha1::Sha1::new();
    let mut md5_hasher = md5::Md5::new();
    let mut crc32_hasher = crc32fast::Hasher::new();

    let mut buf = vec![0u8; 512 * 1024];
    let mut processed = 0u64;

    loop {
        if cancel.is_cancelled() {
            reporter.finish(processed, true);
            return Err("Hash calculation cancelled".to_string());
        }
        let n = reader.read(&mut buf).map_err(|e| e.to_string())?;
        if n == 0 {
            break;
        }
        let chunk = &buf[..n];
        blake3_hasher.update(chunk);
        sha256_hasher.update(chunk);
        sha1_hasher.update(chunk);
        md5_hasher.update(chunk);
        crc32_hasher.update(chunk);

        processed += n as u64;
        reporter.update(processed, &file_name, false);
    }

    let elapsed_ms = started.elapsed().as_millis().max(1) as u64;
    let speed_mbps = (size as f64 / (1024.0 * 1024.0)) / (elapsed_ms as f64 / 1000.0);
    reporter.finish(processed, false);

    Ok(FileHashResult {
        path: path_str.to_string(),
        file_name,
        size,
        elapsed_ms,
        speed_mbps,
        blake3: blake3_hasher.finalize().to_hex().to_string(),
        sha256: hex::encode(sha256_hasher.finalize()),
        sha1: hex::encode(sha1_hasher.finalize()),
        md5: hex::encode(md5_hasher.finalize()),
        crc32: format!("{:08x}", crc32_hasher.finalize()),
    })
}

pub fn compare_two_files(path_a: &str, path_b: &str) -> Result<crate::models::CompareFilesResult, String> {
    let pa = Path::new(path_a);
    let pb = Path::new(path_b);
    if !pa.is_file() || !pb.is_file() {
        return Err("Both paths must be valid readable files.".to_string());
    }
    let started = Instant::now();
    let size_a = pa.metadata().map_err(|e| e.to_string())?.len();
    let size_b = pb.metadata().map_err(|e| e.to_string())?.len();

    let hash_file = |p: &Path| -> Result<String, String> {
        let mut r = BufReader::with_capacity(1024 * 1024, File::open(p).map_err(|e| e.to_string())?);
        let mut hasher = blake3::Hasher::new();
        let mut buf = vec![0u8; 512 * 1024];
        loop {
            let n = r.read(&mut buf).map_err(|e| e.to_string())?;
            if n == 0 {
                break;
            }
            hasher.update(&buf[..n]);
        }
        Ok(hasher.finalize().to_hex().to_string())
    };

    let blake3_a = hash_file(pa)?;
    let blake3_b = hash_file(pb)?;
    let elapsed_ms = started.elapsed().as_millis().max(1) as u64;

    Ok(crate::models::CompareFilesResult {
        identical: size_a == size_b && blake3_a == blake3_b,
        file_a: path_a.to_string(),
        file_b: path_b.to_string(),
        size_a,
        size_b,
        blake3_a,
        blake3_b,
        elapsed_ms,
    })
}
