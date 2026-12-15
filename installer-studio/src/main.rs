#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use serde::{Deserialize, Serialize};
use std::env;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_dialog::DialogExt;

#[cfg(windows)]
use std::os::windows::process::CommandExt;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

const APP_VERSION: &str = "1.0.0";
const PAYLOAD_ZST: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/technozip.exe.zst"));
const PAYLOAD_RAW_SIZE_STR: &str = env!("PAYLOAD_RAW_SIZE");

#[cfg(windows)]
#[link(name = "shell32")]
extern "system" {
    fn SHChangeNotify(
        w_event_id: i32,
        u_flags: u32,
        dw_item1: *const core::ffi::c_void,
        dw_item2: *const core::ffi::c_void,
    );
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct InstallerState {
    default_dir: String,
    existing_dir: Option<String>,
    existing_version: Option<String>,
    saved_lang: Option<String>,
    uninstall_mode: bool,
    space_mb: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct InstallOptions {
    install_dir: String,
    language: String,
    context_menu: bool,
    desktop_shortcut: bool,
}

#[derive(Clone, Serialize)]
struct ProgressEvent {
    percent: u8,
    message: String,
}

fn emit_progress(app: &AppHandle, percent: u8, message: &str) {
    let _ = app.emit(
        "installer-progress",
        ProgressEvent {
            percent,
            message: message.to_string(),
        },
    );
}

fn notify_shell_change() {
    #[cfg(windows)]
    unsafe {
        SHChangeNotify(0x0800_0000, 0, core::ptr::null(), core::ptr::null());
    }
}

fn hidden_cmd(program: &str) -> Command {
    #[cfg(windows)]
    {
        let mut cmd = Command::new(program);
        cmd.creation_flags(CREATE_NO_WINDOW);
        cmd
    }
    #[cfg(not(windows))]
    {
        Command::new(program)
    }
}

fn detect_existing_install() -> (Option<String>, Option<String>, Option<String>) {
    #[cfg(windows)]
    {
        use winreg::enums::*;
        use winreg::RegKey;

        let hkcu = RegKey::predef(HKEY_CURRENT_USER);
        let hklm = RegKey::predef(HKEY_LOCAL_MACHINE);

        let saved_lang = hkcu
            .open_subkey("Software\\TechnoKeys\\TechnoZip")
            .ok()
            .and_then(|k| k.get_value::<String, _>("InstallLang").ok());

        let uninst_path = "Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\TechnoZip";
        for root in [&hkcu, &hklm] {
            if let Ok(key) = root.open_subkey(uninst_path) {
                let loc = key.get_value::<String, _>("InstallLocation").ok();
                let ver = key.get_value::<String, _>("DisplayVersion").ok();
                if let Some(ref dir) = loc {
                    if !dir.trim().is_empty() && Path::new(dir).exists() {
                        return (loc, ver, saved_lang);
                    }
                }
            }
        }

        // Also check default Program Files & %LOCALAPPDATA%\TechnoZip
        if let Ok(pf) = env::var("ProgramFiles") {
            let candidate = PathBuf::from(pf).join("TechnoZip");
            if candidate.join("technozip.exe").exists() {
                return (
                    Some(candidate.to_string_lossy().to_string()),
                    Some(APP_VERSION.to_string()),
                    saved_lang,
                );
            }
        }
        if let Ok(local) = env::var("LOCALAPPDATA") {
            let candidate = PathBuf::from(local).join("TechnoZip");
            if candidate.join("technozip.exe").exists() {
                return (
                    Some(candidate.to_string_lossy().to_string()),
                    Some(APP_VERSION.to_string()),
                    saved_lang,
                );
            }
        }

        (None, None, saved_lang)
    }
    #[cfg(not(windows))]
    {
        (None, None, None)
    }
}

fn default_install_dir() -> String {
    if let Ok(pf) = env::var("ProgramFiles") {
        PathBuf::from(pf)
            .join("TechnoZip")
            .to_string_lossy()
            .to_string()
    } else {
        "C:\\Program Files\\TechnoZip".to_string()
    }
}

#[tauri::command]
fn get_installer_state() -> InstallerState {
    let uninstall_mode = env::args().any(|a| a.eq_ignore_ascii_case("--uninstall"));
    let (existing_dir, existing_version, saved_lang) = detect_existing_install();
    let default_dir = existing_dir.clone().unwrap_or_else(default_install_dir);

    let raw_bytes: u64 = PAYLOAD_RAW_SIZE_STR.parse().unwrap_or(9_000_000);
    // Include uninstaller copy overhead (~5 MB)
    let total_mb = (raw_bytes as f64 + 5_000_000.0) / (1024.0 * 1024.0);

    InstallerState {
        default_dir,
        existing_dir,
        existing_version,
        saved_lang,
        uninstall_mode,
        space_mb: format!("{:.1}", total_mb),
    }
}

#[tauri::command]
async fn pick_install_dir(app: AppHandle, current_dir: String) -> Result<Option<String>, String> {
    let picked = tauri::async_runtime::spawn_blocking(move || {
        let mut builder = app.dialog().file();
        let cur = PathBuf::from(&current_dir);
        if cur.exists() {
            builder = builder.set_directory(cur);
        } else if let Some(parent) = cur.parent() {
            if parent.exists() {
                builder = builder.set_directory(parent);
            }
        }
        builder.blocking_pick_folder()
    })
    .await
    .map_err(|e| e.to_string())?;

    if let Some(folder) = picked {
        let mut path = folder
            .into_path()
            .map_err(|e| format!("Invalid folder path: {}", e))?;
        let ends_with_tz = path
            .file_name()
            .and_then(|n| n.to_str())
            .map(|n| n.eq_ignore_ascii_case("TechnoZip"))
            .unwrap_or(false);
        if !ends_with_tz {
            path = path.join("TechnoZip");
        }
        Ok(Some(path.to_string_lossy().to_string()))
    } else {
        Ok(None)
    }
}

fn create_shortcut(shortcut_path: &Path, target_exe: &Path, work_dir: &Path) {
    let ps_script = format!(
        "$ws = New-Object -ComObject WScript.Shell; \
         $s = $ws.CreateShortcut('{}'); \
         $s.TargetPath = '{}'; \
         $s.WorkingDirectory = '{}'; \
         $s.IconLocation = '{},0'; \
         $s.Description = 'TechnoZip Archive Studio'; \
         $s.Save()",
        shortcut_path.to_string_lossy().replace('\'', "''"),
        target_exe.to_string_lossy().replace('\'', "''"),
        work_dir.to_string_lossy().replace('\'', "''"),
        target_exe.to_string_lossy().replace('\'', "''"),
    );

    let _ = hidden_cmd("powershell")
        .args(["-NoProfile", "-WindowStyle", "Hidden", "-Command", &ps_script])
        .status();
}

fn remove_shortcuts() {
    if let Ok(profile) = env::var("USERPROFILE") {
        let desk = PathBuf::from(profile)
            .join("Desktop")
            .join("TechnoZip.lnk");
        let _ = fs::remove_file(desk);
    }
    if let Ok(appdata) = env::var("APPDATA") {
        let start_lnk = PathBuf::from(&appdata)
            .join("Microsoft\\Windows\\Start Menu\\Programs\\TechnoZip.lnk");
        let _ = fs::remove_file(start_lnk);
        let start_dir = PathBuf::from(&appdata)
            .join("Microsoft\\Windows\\Start Menu\\Programs\\TechnoZip");
        let _ = fs::remove_dir_all(start_dir);
    }
}

fn stop_running_technozip() {
    let _ = hidden_cmd("taskkill")
        .args(["/F", "/IM", "technozip.exe"])
        .status();
    std::thread::sleep(std::time::Duration::from_millis(250));
}

#[tauri::command]
async fn run_install(app: AppHandle, options: InstallOptions) -> Result<String, String> {
    let app_clone = app.clone();
    tauri::async_runtime::spawn_blocking(move || -> Result<String, String> {
        let target_dir = PathBuf::from(options.install_dir.trim());
        if target_dir.as_os_str().is_empty() {
            return Err("Install directory cannot be empty.".to_string());
        }

        emit_progress(&app_clone, 14, "Checking running processes...");
        stop_running_technozip();

        // Clean previous installation completely if present
        emit_progress(&app_clone, 28, "Cleaning previous installation...");
        let (existing_dir, _, _) = detect_existing_install();
        let mut dirs_to_clean = vec![target_dir.clone()];
        if let Some(old) = existing_dir {
            let old_path = PathBuf::from(old);
            if old_path != target_dir {
                dirs_to_clean.push(old_path);
            }
        }

        for dir in &dirs_to_clean {
            let old_exe = dir.join("technozip.exe");
            if old_exe.exists() {
                let _ = hidden_cmd(&old_exe.to_string_lossy())
                    .arg("--uninstall-context-menu")
                    .status();
            }
            if dir != &target_dir && dir.exists() {
                let _ = fs::remove_dir_all(dir);
            } else {
                let _ = fs::remove_file(&old_exe);
                let _ = fs::remove_file(dir.join("uninstall.exe"));
            }
        }

        fs::create_dir_all(&target_dir)
            .map_err(|e| format!("Failed to create install folder: {}", e))?;

        // Decompress embedded Zstd payload
        emit_progress(&app_clone, 54, "Extracting TechnoZip Studio Core...");
        let exe_bytes = zstd::stream::decode_all(PAYLOAD_ZST)
            .map_err(|e| format!("Failed to decompress installer payload: {}", e))?;

        let dest_exe = target_dir.join("technozip.exe");
        fs::write(&dest_exe, &exe_bytes)
            .map_err(|e| format!("Failed to write technozip.exe: {}", e))?;

        // Copy self as uninstall.exe so Windows Add/Remove Programs uses our Studio UI
        emit_progress(&app_clone, 68, "Creating uninstaller...");
        if let Ok(current_exe) = env::current_exe() {
            let dest_uninst = target_dir.join("uninstall.exe");
            if current_exe != dest_uninst {
                let _ = fs::copy(&current_exe, &dest_uninst);
            }
        }

        // Write Windows Registry entries (HKLM for machine-wide install + HKCU for language)
        emit_progress(&app_clone, 78, "Registering application & language...");
        #[cfg(windows)]
        {
            use winreg::enums::*;
            use winreg::RegKey;

            let hkcu = RegKey::predef(HKEY_CURRENT_USER);
            let hklm = RegKey::predef(HKEY_LOCAL_MACHINE);

            if let Ok((lang_key, _)) = hkcu.create_subkey("Software\\TechnoKeys\\TechnoZip") {
                let _ = lang_key.set_value("InstallLang", &options.language);
            }

            let uninst_sub = "Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\TechnoZip";
            // Clean any older per-user Uninstall key so there are no duplicate entries in Installed Apps
            let _ = hkcu.delete_subkey_all(uninst_sub);

            let reg_target = hklm
                .create_subkey(uninst_sub)
                .or_else(|_| hkcu.create_subkey(uninst_sub));

            if let Ok((key, _)) = reg_target {
                let exe_str = dest_exe.to_string_lossy().to_string();
                let dir_str = target_dir.to_string_lossy().to_string();
                let uninst_cmd = format!(
                    "\"{}\" --uninstall",
                    target_dir.join("uninstall.exe").to_string_lossy()
                );
                let est_kb = ((exe_bytes.len() as u32) / 1024) + 5000;

                let _ = key.set_value("DisplayName", &"TechnoZip");
                let _ = key.set_value("DisplayVersion", &APP_VERSION);
                let _ = key.set_value("Publisher", &"TechnoKeys");
                let _ = key.set_value("InstallLocation", &dir_str);
                let _ = key.set_value("DisplayIcon", &format!("{},0", exe_str));
                let _ = key.set_value("UninstallString", &uninst_cmd);
                let _ = key.set_value("EstimatedSize", &est_kb);
                let _ = key.set_value("NoModify", &1u32);
                let _ = key.set_value("NoRepair", &1u32);
            }
        }

        // Context Menu registration
        emit_progress(&app_clone, 88, "Configuring Windows Explorer menu...");
        let ctx_arg = if options.context_menu {
            "--install-context-menu"
        } else {
            "--uninstall-context-menu"
        };
        let _ = hidden_cmd(&dest_exe.to_string_lossy())
            .arg(ctx_arg)
            .status();

        // Shortcuts
        emit_progress(&app_clone, 94, "Creating shortcuts...");
        if let Ok(appdata) = env::var("APPDATA") {
            let start_lnk = PathBuf::from(appdata)
                .join("Microsoft\\Windows\\Start Menu\\Programs\\TechnoZip.lnk");
            create_shortcut(&start_lnk, &dest_exe, &target_dir);
        }

        if options.desktop_shortcut {
            if let Ok(profile) = env::var("USERPROFILE") {
                let desk_lnk = PathBuf::from(profile)
                    .join("Desktop")
                    .join("TechnoZip.lnk");
                create_shortcut(&desk_lnk, &dest_exe, &target_dir);
            }
        }

        notify_shell_change();
        emit_progress(&app_clone, 100, "Installation Complete!");

        Ok(dest_exe.to_string_lossy().to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn run_uninstall(app: AppHandle, target_dir: String) -> Result<(), String> {
    let app_clone = app.clone();
    tauri::async_runtime::spawn_blocking(move || -> Result<(), String> {
        let dir = PathBuf::from(target_dir.trim());

        emit_progress(&app_clone, 20, "Closing TechnoZip...");
        stop_running_technozip();

        emit_progress(&app_clone, 45, "Removing Explorer context menu...");
        let exe_path = dir.join("technozip.exe");
        if exe_path.exists() {
            let _ = hidden_cmd(&exe_path.to_string_lossy())
                .arg("--uninstall-context-menu")
                .status();
        }

        emit_progress(&app_clone, 65, "Removing shortcuts & registry entries...");
        remove_shortcuts();

        #[cfg(windows)]
        {
            use winreg::enums::*;
            use winreg::RegKey;
            let hkcu = RegKey::predef(HKEY_CURRENT_USER);
            let hklm = RegKey::predef(HKEY_LOCAL_MACHINE);
            let _ = hkcu.delete_subkey_all("Software\\TechnoKeys\\TechnoZip");
            let _ = hkcu.delete_subkey_all(
                "Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\TechnoZip",
            );
            let _ = hklm.delete_subkey_all(
                "Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\TechnoZip",
            );
        }

        emit_progress(&app_clone, 85, "Removing application files...");
        let _ = fs::remove_file(&exe_path);
        let _ = fs::remove_file(dir.join("uninstall.exe"));

        // Try immediate full directory removal first (succeeds immediately when run from external setup.exe)
        if dir.exists() {
            let _ = fs::remove_dir_all(&dir);
        }

        // Also clean any leftover secondary install folder (e.g., AppData\Local\TechnoZip or Program Files\TechnoZip)
        if let Ok(local) = env::var("LOCALAPPDATA") {
            let appdata_tz = PathBuf::from(&local).join("TechnoZip");
            if appdata_tz != dir && appdata_tz.exists() {
                let _ = fs::remove_dir_all(&appdata_tz);
            }
            let webview_cache = PathBuf::from(&local).join("com.technokeys.technozip");
            if webview_cache.exists() {
                let _ = fs::remove_dir_all(&webview_cache);
            }
        }
        if let Ok(pf) = env::var("ProgramFiles") {
            let pf_tz = PathBuf::from(&pf).join("TechnoZip");
            if pf_tz != dir && pf_tz.exists() {
                let _ = fs::remove_dir_all(&pf_tz);
            }
        }

        // If the folder still exists (because uninstall.exe is running from inside it),
        // retry every 1s in the background until the user closes the uninstaller, then wipe it completely.
        if dir.exists() {
            let dir_str = dir.to_string_lossy().to_string();
            let cleanup_cmd = format!(
                "for /L %i in (1,1,180) do (rd /s /q \"{}\" 2>nul & if not exist \"{}\" exit & ping -n 2 127.0.0.1 >nul)",
                dir_str, dir_str
            );
            let _ = hidden_cmd("cmd").args(["/C", &cleanup_cmd]).spawn();
        }

        notify_shell_change();
        emit_progress(&app_clone, 100, "Uninstall Complete!");
        Ok(())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
fn launch_installed_app(app: AppHandle, exe_path: String) -> Result<(), String> {
    if !exe_path.is_empty() && Path::new(&exe_path).exists() {
        // Launch via explorer.exe so TechnoZip starts de-elevated (ensures Explorer Drag & Drop works!)
        Command::new("explorer.exe")
            .arg(&exe_path)
            .spawn()
            .map_err(|e| format!("Failed to launch TechnoZip: {}", e))?;
    }
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.close();
    }
    Ok(())
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            get_installer_state,
            pick_install_dir,
            run_install,
            run_uninstall,
            launch_installed_app
        ])
        .run(tauri::generate_context!())
        .expect("error while running TechnoZip Setup");
}
