use std::env;
use std::fs::{self, File};
use std::io::Write;
use std::path::PathBuf;

fn main() {
    println!("cargo:rerun-if-changed=../src-tauri/icons/icon.ico");
    println!("cargo:rerun-if-changed=ui/index.html");
    println!("cargo:rerun-if-changed=app.manifest");

    println!("cargo:rerun-if-env-changed=TECHNOZIP_PAYLOAD");
    let payload_src = env::var("TECHNOZIP_PAYLOAD")
        .map(PathBuf::from)
        .unwrap_or_else(|_| PathBuf::from("../src-tauri/target/release/technozip.exe"));
    println!("cargo:rerun-if-changed={}", payload_src.display());

    let out_dir = PathBuf::from(env::var("OUT_DIR").expect("OUT_DIR not set"));
    let payload_dst = out_dir.join("technozip.exe.zst");

    if !payload_src.exists() {
        panic!(
            "Missing compiled payload at {}. Build TechnoZip release binary first!",
            payload_src.display()
        );
    }

    let raw_bytes = fs::read(&payload_src).expect("Failed to read technozip.exe");
    let raw_len = raw_bytes.len();
    let compressed = zstd::stream::encode_all(&raw_bytes[..], 19)
        .expect("Failed to compress technozip.exe with Zstd L19");

    let mut out_file = File::create(&payload_dst).expect("Failed to create payload file");
    out_file
        .write_all(&compressed)
        .expect("Failed to write compressed payload");

    println!("cargo:rustc-env=PAYLOAD_RAW_SIZE={}", raw_len);

    let windows = tauri_build::WindowsAttributes::new()
        .app_manifest(include_str!("app.manifest"));
    tauri_build::try_build(tauri_build::Attributes::new().windows_attributes(windows))
        .expect("failed to run tauri-build");
}
