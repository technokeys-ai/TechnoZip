#[cfg(windows)]
use winreg::enums::*;
#[cfg(windows)]
use winreg::RegKey;

#[cfg(windows)]
const ARCHIVE_EXTS: &[&str] = &[
    ".zip", ".7z", ".rar", ".zst", ".tzst", ".tar", ".gz", ".tgz", ".xz", ".txz", ".bz2", ".tbz2",
    ".lz4", ".br", ".iso", ".cab", ".wim",
];

#[cfg(windows)]
fn set_subcommand(
    shell_key: &RegKey,
    key_name: &str,
    label: &str,
    exe_path: &str,
    args: &str,
    separator_before: bool,
) -> Result<(), String> {
    let (item_key, _) = shell_key
        .create_subkey(key_name)
        .map_err(|e| format!("Registry error creating {key_name}: {e}"))?;
    item_key.set_value("MUIVerb", &label).map_err(|e| e.to_string())?;
    item_key
        .set_value("Icon", &format!("{exe_path},0"))
        .map_err(|e| e.to_string())?;
    if separator_before {
        // ECF_SEPARATORBEFORE = 0x20
        item_key.set_value("CommandFlags", &0x20u32).map_err(|e| e.to_string())?;
    }
    let (cmd_key, _) = item_key.create_subkey("command").map_err(|e| e.to_string())?;
    cmd_key
        .set_value("", &format!("\"{exe_path}\" {args}"))
        .map_err(|e| e.to_string())?;
    Ok(())
}

#[cfg(windows)]
pub fn install_context_menu() -> Result<String, String> {
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    let exe_str = exe.to_string_lossy().to_string();
    let hkcu = RegKey::predef(HKEY_CURRENT_USER);

    // Clean old keys first so upgraded menu items appear cleanly
    let _ = uninstall_context_menu();

    // 1. Files (*) and Folders (Directory) -> Upgraded Smart Compress & Power Tools menu
    for base in [
        r"Software\Classes\*\shell\TechnoZip",
        r"Software\Classes\Directory\shell\TechnoZip",
    ] {
        let (menu_key, _) = hkcu.create_subkey(base).map_err(|e| e.to_string())?;
        menu_key.set_value("MUIVerb", &"TechnoZip").map_err(|e| e.to_string())?;
        menu_key
            .set_value("Icon", &format!("{exe_str},0"))
            .map_err(|e| e.to_string())?;
        menu_key.set_value("SubCommands", &"").map_err(|e| e.to_string())?;

        let (shell_key, _) = menu_key.create_subkey("shell").map_err(|e| e.to_string())?;
        set_subcommand(&shell_key, "01_compress", "Compress with TechnoZip...", &exe_str, "--compress \"%1\"", false)?;
        set_subcommand(&shell_key, "02_quick_zst", "Quick Compress (.tar.zst — Ultra Fast Zstd)", &exe_str, "--quick-zst \"%1\"", false)?;
        set_subcommand(&shell_key, "03_quick_7z", "Quick Compress (.7z — High Ratio)", &exe_str, "--quick-7z \"%1\"", false)?;
        set_subcommand(&shell_key, "04_quick_zip", "Quick Compress (.zip — Universal)", &exe_str, "--quick-zip \"%1\"", false)?;
        set_subcommand(&shell_key, "05_vault", "Encrypt to Vault (.7z AES-256)...", &exe_str, "--vault \"%1\"", false)?;
        set_subcommand(&shell_key, "06_separate", "Compress Each Item Separately (.tar.zst)", &exe_str, "--compress-each \"%1\"", false)?;
        set_subcommand(&shell_key, "07_benchmark", "Live Benchmark (Zstd vs LZ4 vs Gzip)", &exe_str, "--benchmark \"%1\"", true)?;
        set_subcommand(&shell_key, "08_hash", "Compute Hash (BLAKE3 / SHA-256 / MD5)", &exe_str, "--hash \"%1\"", false)?;
    }

    // 2. Archive extensions -> Smart Extract + Open + Convert + Verify
    for ext in ARCHIVE_EXTS {
        let base = format!(r"Software\Classes\SystemFileAssociations\{ext}\shell\TechnoZipArchive");
        let (menu_key, _) = hkcu.create_subkey(&base).map_err(|e| e.to_string())?;
        menu_key
            .set_value("MUIVerb", &"TechnoZip Extract")
            .map_err(|e| e.to_string())?;
        menu_key
            .set_value("Icon", &format!("{exe_str},0"))
            .map_err(|e| e.to_string())?;
        menu_key.set_value("SubCommands", &"").map_err(|e| e.to_string())?;

        let (shell_key, _) = menu_key.create_subkey("shell").map_err(|e| e.to_string())?;
        set_subcommand(&shell_key, "01_smart_extract", "Smart Extract (Auto Folder)", &exe_str, "--smart-extract \"%1\"", false)?;
        set_subcommand(&shell_key, "02_extract_here", "Extract Here", &exe_str, "--extract-here \"%1\"", false)?;
        set_subcommand(&shell_key, "03_extract_to", "Extract to...", &exe_str, "--extract-to \"%1\"", false)?;
        set_subcommand(&shell_key, "04_open", "Open & Quick Preview in TechnoZip", &exe_str, "--open \"%1\"", true)?;
        set_subcommand(&shell_key, "05_convert_zst", "Convert to Fast Zstd (.tar.zst)", &exe_str, "--convert-zst \"%1\"", false)?;
        set_subcommand(&shell_key, "06_test", "Verify Archive Integrity", &exe_str, "--test \"%1\"", false)?;
    }

    Ok("Windows upgraded smart context menu installed!".to_string())
}

#[cfg(windows)]
pub fn uninstall_context_menu() -> Result<String, String> {
    let hkcu = RegKey::predef(HKEY_CURRENT_USER);
    let _ = hkcu.delete_subkey_all(r"Software\Classes\*\shell\TechnoZip");
    let _ = hkcu.delete_subkey_all(r"Software\Classes\Directory\shell\TechnoZip");
    for ext in ARCHIVE_EXTS {
        let base = format!(r"Software\Classes\SystemFileAssociations\{ext}\shell\TechnoZipArchive");
        let _ = hkcu.delete_subkey_all(&base);
    }
    Ok("Windows context menu removed.".to_string())
}

#[cfg(windows)]
pub fn is_context_menu_installed() -> bool {
    let hkcu = RegKey::predef(HKEY_CURRENT_USER);
    hkcu.open_subkey(r"Software\Classes\*\shell\TechnoZip").is_ok()
}

#[cfg(windows)]
pub fn get_install_language() -> Option<String> {
    let hkcu = RegKey::predef(HKEY_CURRENT_USER);
    let key = hkcu.open_subkey(r"Software\TechnoKeys\TechnoZip").ok()?;
    key.get_value::<String, _>("InstallLang").ok()
}

#[cfg(not(windows))]
pub fn get_install_language() -> Option<String> {
    None
}

#[cfg(not(windows))]
pub fn install_context_menu() -> Result<String, String> {
    Ok("On Linux/macOS, use the included .desktop / Quick Action templates.".to_string())
}

#[cfg(not(windows))]
pub fn uninstall_context_menu() -> Result<String, String> {
    Ok("Context menu integration is Windows-specific.".to_string())
}

#[cfg(not(windows))]
pub fn is_context_menu_installed() -> bool {
    false
}
