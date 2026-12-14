use std::fs::File;
use std::io::{Read, Write};
use std::path::Path;
use std::time::Instant;

use crate::models::BenchmarkItem;

const MAX_BENCH_BYTES: usize = 32 * 1024 * 1024; // Cap sample at 32 MB for snappy benchmarks

pub fn run_file_benchmark(path_str: &str) -> Result<Vec<BenchmarkItem>, String> {
    let path = Path::new(path_str);
    if !path.is_file() {
        return Err(format!("Please select a valid file to benchmark: {path_str}"));
    }

    let mut data = Vec::new();
    File::open(path)
        .map_err(|e| e.to_string())?
        .take(MAX_BENCH_BYTES as u64)
        .read_to_end(&mut data)
        .map_err(|e| e.to_string())?;

    if data.is_empty() {
        return Err("Cannot benchmark an empty file.".to_string());
    }

    let input_bytes = data.len() as u64;
    let mut results = Vec::new();

    // 1. Zstd Fast (-1)
    results.push(bench_zstd(&data, 1, "Zstd Fast (L1)")?);
    // 2. Zstd Balanced (-6)
    results.push(bench_zstd(&data, 6, "Zstd Balanced (L6)")?);
    // 3. Zstd Strong (-12)
    results.push(bench_zstd(&data, 12, "Zstd Strong (L12)")?);
    // 4. LZ4 Frame
    results.push(bench_lz4(&data)?);
    // 5. Gzip (-6)
    results.push(bench_gzip(&data, 6)?);
    // 6. Brotli (Q4)
    results.push(bench_brotli(&data, 4)?);

    let _ = input_bytes;
    Ok(results)
}

fn make_item(
    name: &str,
    algorithm: &str,
    level: i32,
    input_bytes: u64,
    compressed_bytes: u64,
    compress_ms: u64,
    decompress_ms: u64,
) -> BenchmarkItem {
    let mb = input_bytes as f64 / (1024.0 * 1024.0);
    let ratio = if compressed_bytes > 0 {
        input_bytes as f64 / compressed_bytes as f64
    } else {
        1.0
    };
    let saved_percent = if input_bytes > 0 {
        (1.0 - (compressed_bytes as f64 / input_bytes as f64)) * 100.0
    } else {
        0.0
    };
    BenchmarkItem {
        name: name.to_string(),
        algorithm: algorithm.to_string(),
        level,
        input_bytes,
        compressed_bytes,
        ratio,
        saved_percent,
        compress_ms,
        decompress_ms,
        compress_mbps: mb / (compress_ms.max(1) as f64 / 1000.0),
        decompress_mbps: mb / (decompress_ms.max(1) as f64 / 1000.0),
    }
}

fn bench_zstd(data: &[u8], level: i32, label: &str) -> Result<BenchmarkItem, String> {
    let t0 = Instant::now();
    let compressed = zstd::bulk::compress(data, level).map_err(|e| e.to_string())?;
    let c_ms = t0.elapsed().as_millis().max(1) as u64;

    let t1 = Instant::now();
    let _decompressed = zstd::bulk::decompress(&compressed, data.len() + 1024).map_err(|e| e.to_string())?;
    let d_ms = t1.elapsed().as_millis().max(1) as u64;

    Ok(make_item(label, "ZSTD", level, data.len() as u64, compressed.len() as u64, c_ms, d_ms))
}

fn bench_lz4(data: &[u8]) -> Result<BenchmarkItem, String> {
    let t0 = Instant::now();
    let compressed = lz4_flex::compress_prepend_size(data);
    let c_ms = t0.elapsed().as_millis().max(1) as u64;

    let t1 = Instant::now();
    let _decompressed = lz4_flex::decompress_size_prepended(&compressed).map_err(|e| e.to_string())?;
    let d_ms = t1.elapsed().as_millis().max(1) as u64;

    Ok(make_item("LZ4 Ultra-Fast", "LZ4", 1, data.len() as u64, compressed.len() as u64, c_ms, d_ms))
}

fn bench_gzip(data: &[u8], level: u32) -> Result<BenchmarkItem, String> {
    let t0 = Instant::now();
    let mut enc = flate2::write::GzEncoder::new(Vec::new(), flate2::Compression::new(level));
    enc.write_all(data).map_err(|e| e.to_string())?;
    let compressed = enc.finish().map_err(|e| e.to_string())?;
    let c_ms = t0.elapsed().as_millis().max(1) as u64;

    let t1 = Instant::now();
    let mut dec = flate2::read::GzDecoder::new(&compressed[..]);
    let mut out = Vec::with_capacity(data.len());
    dec.read_to_end(&mut out).map_err(|e| e.to_string())?;
    let d_ms = t1.elapsed().as_millis().max(1) as u64;

    Ok(make_item("Gzip Standard (L6)", "GZIP", level as i32, data.len() as u64, compressed.len() as u64, c_ms, d_ms))
}

fn bench_brotli(data: &[u8], quality: u32) -> Result<BenchmarkItem, String> {
    let t0 = Instant::now();
    let mut compressed = Vec::new();
    {
        let mut writer = brotli::CompressorWriter::new(&mut compressed, 64 * 1024, quality, 22);
        writer.write_all(data).map_err(|e| e.to_string())?;
    }
    let c_ms = t0.elapsed().as_millis().max(1) as u64;

    let t1 = Instant::now();
    let mut dec = brotli::Decompressor::new(&compressed[..], 64 * 1024);
    let mut out = Vec::with_capacity(data.len());
    dec.read_to_end(&mut out).map_err(|e| e.to_string())?;
    let d_ms = t1.elapsed().as_millis().max(1) as u64;

    Ok(make_item("Brotli Web (Q4)", "BROTLI", quality as i32, data.len() as u64, compressed.len() as u64, c_ms, d_ms))
}
