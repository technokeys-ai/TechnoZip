mod context_menu;
mod engine;
mod models;
mod progress;

use std::path::Path;
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager, State};

use crate::engine::{benchmark, compress, extract, hash, inspect, sevenzip_fallback};
use crate::models::{
    ArchiveInfo, BenchmarkItem, CompareFilesResult, CompressOptions, ConflictCheckResult,
    ConvertOptions, ExtractOptions, FileHashResult, LaunchAction, OperationResult, PreviewResult,
    SystemCapabilities,
};
use crate::progress::{CancelToken, ProgressReporter};

pub struct AppState {
    pub cancel_token: CancelToken,
    pub pending_actions: Mutex<Vec<LaunchAction>>,
}

fn parse_args_slice(args: &[String]) -> Option<LaunchAction> {
    if args.is_empty() {
        return None;
    }
    let first = args[0].as_str();
    let (action, paths) = match first {
        "--compress" => ("compress", args[1..].to_vec()),
        "--quick-zst" => ("quick-zst", args[1..].to_vec()),
        "--quick-7z" => ("quick-7z", args[1..].to_vec()),
        "--quick-zip" => ("quick-zip", args[1..].to_vec()),
        "--vault" => ("vault", args[1..].to_vec()),
        "--compress-each" => ("compress-each", args[1..].to_vec()),
        "--benchmark" => ("benchmark", args[1..].to_vec()),
        "--open" => ("open", args[1..].to_vec()),
        "--extract-here" => ("extract-here", args[1..].to_vec()),
        "--smart-extract" => ("smart-extract", args[1..].to_vec()),
        "--extract-to" => ("extract-to", args[1..].to_vec()),
        "--convert-zst" => ("convert-zst", args[1..].to_vec()),
        "--hash" => ("hash", args[1..].to_vec()),
        "--test" => ("test", args[1..].to_vec()),
        _ => ("open", args.to_vec()),
    };
    if paths.is_empty() {
        return None;
    }
    Some(LaunchAction {
        action: action.to_string(),
        paths,
    })
}

fn parse_launch_args() -> Vec<LaunchAction> {
    let args: Vec<String> = std::env::args().skip(1).collect();
    parse_args_slice(&args).into_iter().collect()
}

#[tauri::command]
fn check_compress_conflict(output_path: String) -> ConflictCheckResult {
    let p = Path::new(&output_path);
    if p.exists() {
        let name = p
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or(&output_path)
            .to_string();
        let suggested = engine::unique_path(p).to_string_lossy().to_string();
        ConflictCheckResult {
            has_conflicts: true,
            conflict_count: 1,
            sample_names: vec![name],
            suggested_path: suggested,
        }
    } else {
        ConflictCheckResult {
            has_conflicts: false,
            conflict_count: 0,
            sample_names: vec![],
            suggested_path: output_path,
        }
    }
}

#[tauri::command]
async fn check_extract_conflicts(
    archive_path: String,
    output_dir: String,
    smart_extract: bool,
    selected_entries: Vec<String>,
) -> ConflictCheckResult {
    tokio::task::spawn_blocking(move || {
        let opts = ExtractOptions {
            archive_path: archive_path.clone(),
            output_dir: output_dir.clone(),
            password: None,
            smart_extract,
            selected_entries: selected_entries.clone(),
            conflict_mode: "overwrite".to_string(),
        };
        let dest_dir = extract::resolve_smart_output_dir(&opts);
        let arch = Path::new(&archive_path);
        let stem = extract::strip_archive_extensions(arch);
        let suggested = engine::unique_path(&Path::new(&output_dir).join(&stem))
            .to_string_lossy()
            .to_string();

        let mut conflicts = Vec::new();
        if let Ok(info) = inspect::inspect_archive(arch) {
            let selected_set: std::collections::HashSet<String> = selected_entries
                .iter()
                .map(|s| s.replace('\\', "/").trim_start_matches("./").to_string())
                .collect();
            for e in &info.entries {
                if e.is_dir {
                    continue;
                }
                let norm = e.path.replace('\\', "/").trim_start_matches("./").to_string();
                if !selected_set.is_empty() && !selected_set.contains(&norm) {
                    continue;
                }
                if dest_dir.join(&norm).exists() {
                    conflicts.push(norm);
                }
            }
        }
        ConflictCheckResult {
            has_conflicts: !conflicts.is_empty(),
            conflict_count: conflicts.len(),
            sample_names: conflicts.into_iter().take(5).collect(),
            suggested_path: suggested,
        }
    })
    .await
    .unwrap_or(ConflictCheckResult {
        has_conflicts: false,
        conflict_count: 0,
        sample_names: vec![],
        suggested_path: String::new(),
    })
}

#[tauri::command]
fn get_install_language() -> Option<String> {
    context_menu::get_install_language()
}

#[tauri::command]
fn drain_launch_actions(state: State<AppState>) -> Vec<LaunchAction> {
    if let Ok(mut guard) = state.pending_actions.lock() {
        std::mem::take(&mut *guard)
    } else {
        vec![]
    }
}

#[tauri::command]
async fn calculate_inputs_size(inputs: Vec<String>) -> u64 {
    tokio::task::spawn_blocking(move || engine::calculate_total_size(&inputs))
        .await
        .unwrap_or(0)
}

#[tauri::command]
async fn get_system_capabilities() -> SystemCapabilities {
    tokio::task::spawn_blocking(|| {
        let seven_zip = sevenzip_fallback::find_seven_zip();
        let has_zstd = seven_zip
            .as_deref()
            .map(sevenzip_fallback::seven_zip_has_zstd)
            .unwrap_or(false);
        let zstd_cli = sevenzip_fallback::find_zstd_cli();
        let rar_cli = sevenzip_fallback::find_rar_cli();

        SystemCapabilities {
            os: std::env::consts::OS.to_string(),
            cpu_cores: std::thread::available_parallelism()
                .map(|n| n.get())
                .unwrap_or(4),
            seven_zip_path: seven_zip.map(|p| p.to_string_lossy().to_string()),
            seven_zip_has_zstd: has_zstd,
            zstd_cli_path: zstd_cli.map(|p| p.to_string_lossy().to_string()),
            rar_cli_path: rar_cli.map(|p| p.to_string_lossy().to_string()),
            native_unrar: cfg!(not(target_arch = "x86")),
            context_menu_installed: context_menu::is_context_menu_installed(),
        }
    })
    .await
    .unwrap_or(SystemCapabilities {
        os: std::env::consts::OS.to_string(),
        cpu_cores: 4,
        seven_zip_path: None,
        seven_zip_has_zstd: false,
        zstd_cli_path: None,
        rar_cli_path: None,
        native_unrar: true,
        context_menu_installed: false,
    })
}

#[tauri::command]
fn cancel_current_task(state: State<AppState>) {
    state.cancel_token.cancel();
}

#[tauri::command]
async fn compress_items(
    app: AppHandle,
    state: State<'_, AppState>,
    options: CompressOptions,
) -> Result<OperationResult, String> {
    state.cancel_token.reset();
    let cancel = state.cancel_token.clone();

    tokio::task::spawn_blocking(move || {
        let total = engine::calculate_total_size(&options.inputs);
        let mut reporter = ProgressReporter::new(app, "compress".to_string(), "compress", total);
        let res = compress::compress_files(&options, &mut reporter, &cancel);
        if res.is_err() && cancel.is_cancelled() {
            reporter.finish(0, true);
        }
        res
    })
    .await
    .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
async fn extract_items(
    app: AppHandle,
    state: State<'_, AppState>,
    options: ExtractOptions,
) -> Result<OperationResult, String> {
    state.cancel_token.reset();
    let cancel = state.cancel_token.clone();

    tokio::task::spawn_blocking(move || {
        let total = Path::new(&options.archive_path)
            .metadata()
            .map(|m| m.len())
            .unwrap_or(0);
        let mut reporter = ProgressReporter::new(app, "extract".to_string(), "extract", total);
        let res = extract::extract_archive(&options, &mut reporter, &cancel);
        if res.is_err() && cancel.is_cancelled() {
            reporter.finish(0, true);
        }
        res
    })
    .await
    .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
async fn convert_archive(
    app: AppHandle,
    state: State<'_, AppState>,
    options: ConvertOptions,
) -> Result<OperationResult, String> {
    state.cancel_token.reset();
    let cancel = state.cancel_token.clone();

    tokio::task::spawn_blocking(move || {
        let tmp_dir = std::env::temp_dir().join(format!(
            "technozip_conv_{}",
            chrono::Utc::now().timestamp_millis()
        ));
        std::fs::create_dir_all(&tmp_dir).map_err(|e| e.to_string())?;

        let extract_opts = ExtractOptions {
            archive_path: options.source_archive.clone(),
            output_dir: tmp_dir.to_string_lossy().to_string(),
            password: options.source_password.clone(),
            smart_extract: false,
            selected_entries: vec![],
            conflict_mode: "overwrite".to_string(),
        };

        let src_size = Path::new(&options.source_archive)
            .metadata()
            .map(|m| m.len())
            .unwrap_or(0);
        let mut ext_rep =
            ProgressReporter::new(app.clone(), "convert-extract".to_string(), "extract", src_size);
        let ext_res = extract::extract_archive(&extract_opts, &mut ext_rep, &cancel);
        if let Err(e) = ext_res {
            let _ = std::fs::remove_dir_all(&tmp_dir);
            return Err(e);
        }

        let mut inputs = Vec::new();
        if let Ok(rd) = std::fs::read_dir(&tmp_dir) {
            for entry in rd.flatten() {
                inputs.push(entry.path().to_string_lossy().to_string());
            }
        }
        if inputs.is_empty() {
            let _ = std::fs::remove_dir_all(&tmp_dir);
            return Err("Source archive extracted no files to convert.".to_string());
        }

        let comp_opts = CompressOptions {
            inputs,
            output_path: options.output_path.clone(),
            format: options.target_format.clone(),
            method: options.target_method.clone(),
            level: options.level,
            threads: options.threads,
            password: options.target_password.clone(),
            encrypt_headers: false,
            smart_skip_incompressible: true,
            split_mb: 0,
            exclude_patterns: vec![],
        };
        let total = engine::calculate_total_size(&comp_opts.inputs);
        let mut comp_rep = ProgressReporter::new(app, "convert-compress".to_string(), "compress", total);
        let res = compress::compress_files(&comp_opts, &mut comp_rep, &cancel);
        let _ = std::fs::remove_dir_all(&tmp_dir);
        res
    })
    .await
    .map_err(|e| format!("Convert task error: {e}"))?
}

#[tauri::command]
async fn inspect_archive(archive_path: String) -> Result<ArchiveInfo, String> {
    tokio::task::spawn_blocking(move || inspect::inspect_archive(Path::new(&archive_path)))
        .await
        .map_err(|e| format!("Inspect task error: {e}"))?
}

#[tauri::command]
async fn test_archive(archive_path: String, password: Option<String>) -> Result<String, String> {
    tokio::task::spawn_blocking(move || {
        inspect::test_archive_integrity(Path::new(&archive_path), password.as_deref())
    })
    .await
    .map_err(|e| format!("Test task error: {e}"))?
}

#[tauri::command]
async fn preview_entry(
    archive_path: String,
    entry_path: String,
    password: Option<String>,
) -> Result<PreviewResult, String> {
    tokio::task::spawn_blocking(move || {
        inspect::preview_archive_entry(Path::new(&archive_path), &entry_path, password.as_deref())
    })
    .await
    .map_err(|e| format!("Preview task error: {e}"))?
}

#[tauri::command]
async fn compute_hashes(
    app: AppHandle,
    state: State<'_, AppState>,
    path: String,
) -> Result<FileHashResult, String> {
    state.cancel_token.reset();
    let cancel = state.cancel_token.clone();

    tokio::task::spawn_blocking(move || {
        let total = Path::new(&path).metadata().map(|m| m.len()).unwrap_or(0);
        let mut reporter = ProgressReporter::new(app, "hash".to_string(), "hash", total);
        hash::compute_file_hashes(&path, &mut reporter, &cancel)
    })
    .await
    .map_err(|e| format!("Hash task error: {e}"))?
}

#[tauri::command]
async fn compare_files(path_a: String, path_b: String) -> Result<CompareFilesResult, String> {
    tokio::task::spawn_blocking(move || hash::compare_two_files(&path_a, &path_b))
        .await
        .map_err(|e| format!("Compare task error: {e}"))?
}

#[tauri::command]
async fn run_benchmark(path: String) -> Result<Vec<BenchmarkItem>, String> {
    tokio::task::spawn_blocking(move || benchmark::run_file_benchmark(&path))
        .await
        .map_err(|e| format!("Benchmark task error: {e}"))?
}

#[tauri::command]
async fn install_windows_context_menu() -> Result<String, String> {
    tokio::task::spawn_blocking(context_menu::install_context_menu)
        .await
        .map_err(|e| format!("Task error: {e}"))?
}

#[tauri::command]
async fn uninstall_windows_context_menu() -> Result<String, String> {
    tokio::task::spawn_blocking(context_menu::uninstall_context_menu)
        .await
        .map_err(|e| format!("Task error: {e}"))?
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // Silent installer/uninstaller hooks (no GUI window created)
    let raw_args: Vec<String> = std::env::args().skip(1).collect();
    if raw_args.iter().any(|a| a == "--install-context-menu") {
        let _ = context_menu::install_context_menu();
        return;
    }
    if raw_args.iter().any(|a| a == "--uninstall-context-menu") {
        let _ = context_menu::uninstall_context_menu();
        return;
    }

    let initial_actions = parse_launch_args();

    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
            let incoming: Vec<String> = argv.into_iter().skip(1).collect();
            if let Some(la) = parse_args_slice(&incoming) {
                // ALWAYS queue into AppState first so events arriving before React mounts are NEVER lost!
                if let Some(state) = app.try_state::<AppState>() {
                    if let Ok(mut guard) = state.pending_actions.lock() {
                        guard.push(la);
                    }
                }
                let _ = app.emit("technozip://actions-ready", ());
            }
            if let Some(win) = app.get_webview_window("main") {
                let _ = win.unminimize();
                let _ = win.show();
                let _ = win.set_focus();
            }
        }))
        .plugin(
            tauri_plugin_window_state::Builder::default()
                .with_state_flags(
                    tauri_plugin_window_state::StateFlags::all()
                        - tauri_plugin_window_state::StateFlags::VISIBLE,
                )
                .build(),
        )
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            // Explicitly set the window/taskbar icon so Windows never falls back to a blank icon
            if let Some(win) = app.get_webview_window("main") {
                if let Ok(icon) = tauri::image::Image::from_bytes(include_bytes!("../icons/128x128.png")) {
                    let _ = win.set_icon(icon);
                }
            }
            Ok(())
        })
        .manage(AppState {
            cancel_token: CancelToken::new(),
            pending_actions: Mutex::new(initial_actions),
        })
        .invoke_handler(tauri::generate_handler![
            check_compress_conflict,
            check_extract_conflicts,
            get_install_language,
            drain_launch_actions,
            calculate_inputs_size,
            get_system_capabilities,
            cancel_current_task,
            compress_items,
            extract_items,
            convert_archive,
            inspect_archive,
            test_archive,
            preview_entry,
            compute_hashes,
            compare_files,
            run_benchmark,
            install_windows_context_menu,
            uninstall_windows_context_menu,
        ])
        .run(tauri::generate_context!())
        .expect("error while running TechnoZip");
}
