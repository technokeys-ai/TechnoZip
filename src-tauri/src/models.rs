use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CompressOptions {
    pub inputs: Vec<String>,
    pub output_path: String,
    /// Format: "tar.zst", "zst", "zip", "7z", "tar.gz", "tar.xz", "tar.bz2", "tar.lz4", "tar.br", "wim", "rar", "tar", "br"
    pub format: String,
    /// Method: "zstd", "lzma2", "flzma2", "ppmd", "lizard", "lz5", "lz4", "brotli", "deflate", "bzip2", "store"
    pub method: String,
    /// 1..=22 for zstd, 0..=9 for zip/7z/gzip/xz/brotli
    pub level: i32,
    /// 0 = auto (all CPU cores)
    pub threads: u32,
    pub password: Option<String>,
    pub encrypt_headers: bool,
    pub smart_skip_incompressible: bool,
    /// Split volume size in MB (0 = no split)
    pub split_mb: u64,
    /// Optional exclude glob patterns like "node_modules", ".git", "*.tmp"
    #[serde(default)]
    pub exclude_patterns: Vec<String>,
}

fn default_conflict_mode() -> String {
    "overwrite".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExtractOptions {
    pub archive_path: String,
    pub output_dir: String,
    pub password: Option<String>,
    /// If true, creates a subfolder only when archive has >1 root entries
    pub smart_extract: bool,
    /// Optional subset of entry paths to extract (empty = extract all)
    pub selected_entries: Vec<String>,
    /// "overwrite" | "skip" | "rename"
    #[serde(default = "default_conflict_mode")]
    pub conflict_mode: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConflictCheckResult {
    pub has_conflicts: bool,
    pub conflict_count: usize,
    pub sample_names: Vec<String>,
    pub suggested_path: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConvertOptions {
    pub source_archive: String,
    pub output_path: String,
    pub target_format: String,
    pub target_method: String,
    pub level: i32,
    pub threads: u32,
    pub source_password: Option<String>,
    pub target_password: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ArchiveEntry {
    pub path: String,
    pub name: String,
    pub is_dir: bool,
    pub size: u64,
    pub compressed_size: u64,
    pub modified: String,
    pub method: String,
    pub encrypted: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ArchiveInfo {
    pub archive_path: String,
    pub format: String,
    pub file_size: u64,
    pub total_uncompressed: u64,
    pub entry_count: usize,
    pub entries: Vec<ArchiveEntry>,
    pub engine_used: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OperationResult {
    pub success: bool,
    pub message: String,
    pub output_path: String,
    pub input_bytes: u64,
    pub output_bytes: u64,
    pub elapsed_ms: u64,
    pub speed_mbps: f64,
    pub ratio_percent: f64,
    pub engine_used: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProgressEvent {
    pub task_id: String,
    pub operation: String,
    pub current_file: String,
    pub bytes_processed: u64,
    pub total_bytes: u64,
    pub percent: f64,
    pub speed_mbps: f64,
    pub eta_seconds: f64,
    pub done: bool,
    pub cancelled: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FileHashResult {
    pub path: String,
    pub file_name: String,
    pub size: u64,
    pub elapsed_ms: u64,
    pub speed_mbps: f64,
    pub blake3: String,
    pub sha256: String,
    pub sha1: String,
    pub md5: String,
    pub crc32: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CompareFilesResult {
    pub identical: bool,
    pub file_a: String,
    pub file_b: String,
    pub size_a: u64,
    pub size_b: u64,
    pub blake3_a: String,
    pub blake3_b: String,
    pub elapsed_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BenchmarkItem {
    pub name: String,
    pub algorithm: String,
    pub level: i32,
    pub input_bytes: u64,
    pub compressed_bytes: u64,
    pub ratio: f64,
    pub saved_percent: f64,
    pub compress_ms: u64,
    pub decompress_ms: u64,
    pub compress_mbps: f64,
    pub decompress_mbps: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PreviewResult {
    pub entry_path: String,
    pub kind: String, // "text" | "image" | "binary"
    pub mime: String,
    pub content: String, // UTF-8 text or base64 data
    pub size: u64,
    pub truncated: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemCapabilities {
    pub os: String,
    pub cpu_cores: usize,
    pub seven_zip_path: Option<String>,
    pub seven_zip_has_zstd: bool,
    pub zstd_cli_path: Option<String>,
    pub rar_cli_path: Option<String>,
    pub native_unrar: bool,
    pub context_menu_installed: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LaunchAction {
    pub action: String,
    pub paths: Vec<String>,
}
