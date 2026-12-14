<div align="center">

![TechnoZip Hero Banner](assets/hero-banner.jpg)

# ⚡ TechnoZip

**Rust-Powered High-Speed Cross-Platform Archive & Compression Studio**

[![License: Source-Available](https://img.shields.io/badge/License-Source--Available-f59e0b.svg?style=for-the-badge)](LICENSE)
[![Built with Rust](https://img.shields.io/badge/Rust-1.80+-f97316.svg?style=for-the-badge&logo=rust&logoColor=white)](https://www.rust-lang.org/)
[![Tauri v2](https://img.shields.io/badge/Tauri-v2-06b6d4.svg?style=for-the-badge&logo=tauri&logoColor=white)](https://tauri.app/)
[![Sponsor](https://img.shields.io/badge/Sponsor-❤-ea4aaa?style=for-the-badge&logo=githubsponsors&logoColor=white)](https://github.com/sponsors/technokeys-ai)
[![Product Hunt](https://img.shields.io/badge/Product%20Hunt-TechnoZip-DA552F?style=for-the-badge&logo=producthunt&logoColor=white)](https://www.producthunt.com/products/technozip)

[![Download Windows](https://img.shields.io/badge/Windows-Download%20x64-0078D4?style=for-the-badge&logo=windows&logoColor=white)](https://github.com/technokeys-ai/TechnoZip/releases/latest/download/TechnoZip_1.0.0_x64-setup.exe)
[![Download macOS](https://img.shields.io/badge/macOS-Download%20Universal-18181b?style=for-the-badge&logo=apple&logoColor=white)](https://github.com/technokeys-ai/TechnoZip/releases/latest/download/TechnoZip_1.0.0_universal.dmg)
[![Download Linux](https://img.shields.io/badge/Linux-Download%20AppImage-10b981?style=for-the-badge&logo=linux&logoColor=white)](https://github.com/technokeys-ai/TechnoZip/releases/latest/download/TechnoZip_1.0.0_amd64.AppImage)

*Built by **[TechnoKeys](https://github.com/technokeys-ai)** — combining Meta's multi-threaded Zstandard 1.6.0, embedded UnRAR, LZ4, Brotli, 7z, ZIP, and BLAKE3 inside a sleek ~8 MB animated desktop studio.*

</div>

---

## ✨ Real Interface Showcase

### Dark Mode — Compression Studio
<div align="center">
  <img src="assets/ui-dark-mode.png" alt="TechnoZip Dark Mode — Compression Studio" width="100%" />
</div>

### Light Mode — Crisp High-Contrast UI
<div align="center">
  <img src="assets/ui-light-mode.png" alt="TechnoZip Light Mode — Compression Studio" width="100%" />
</div>

### 6 Dual-Mode Themes, 8 Languages & Customizable Shortcuts
<div align="center">
  <img src="assets/ui-settings-themes.png" alt="TechnoZip Settings — 6 Themes, 8 Languages & Keyboard Shortcuts" width="100%" />
</div>

---

## 🚀 Why TechnoZip?

### Core Capabilities
- **Blazing-Fast Native Rust Core:** Multi-threaded **Zstandard 1.6.0** (`.tar.zst`, `.zst`), **LZ4** (`.tar.lz4`, `.lz4`), **Brotli** (`.tar.br`, `.br`), **ZIP** (Deflate / Zstd / Bzip2 / AES-256), **7z**, **TAR / GZIP / BZIP2 / XZ**.
- **Embedded Native UnRAR:** Inspect, preview, and extract `.rar` / `.rar5` archives out of the box (on x64 / Linux / macOS) without installing WinRAR or 7-Zip.
- **Hybrid 7-Zip & RAR Support:** Automatically leverages system 7-Zip (when available) for `FLZMA2`, `PPMd`, `Lizard`, `LZ5`, `WIM` deduplication, `ISO`, `CAB`, and optional `rar.exe` for `.rar` creation.
- **7 Smart Compression Presets:** `Ultra Fast (Zstd L1)`, `Balanced (Zstd L6)`, `Max Storage (7z FLZMA2)`, `Universal (ZIP)`, `Code & Text (7z PPMd)`, `Vault AES-256`, and `Cloud Split (25MB)`.
- **Developer-Friendly Controls:** Exclude patterns (`node_modules, .git, *.tmp`), Smart Skip for already-compressed media (`mp4, jpg, zip`), strong password generator, and split volumes.
- **Archive Explorer & Quick Preview:** Browse folders with breadcrumbs & sorting, verify integrity, **Smart Extract** (creates a subfolder only when an archive has multiple root items), and **preview Images (up to 20 MB), PDFs, Audio, Video, Code & Text without extracting**.
- **Power Tools Included:**
  - **Batch Archive Converter:** Convert `.zip`, `.rar`, `.tar.gz`, or `.7z` directly to fast `.tar.zst` or `.7z`.
  - **Single-Pass Hash Inspector:** Compute `BLAKE3`, `SHA-256`, `SHA-1`, `MD5`, & `CRC32` in one pass + **Byte-for-Byte File Comparison**.
  - **Live Compression Benchmark:** Benchmark `Zstd (L1/L6/L12)`, `LZ4`, `Gzip`, & `Brotli` on your own files and copy results as a Markdown table.
- **6 Dual-Mode Themes (Dark & Light):** `Indigo Pulse`, `Emerald Cyber`, `Ocean Slate`, `Sunset Amber`, `Crimson Rose`, and `OLED Pitch / Pure Paper` — WCAG-verified contrast in both modes.
- **8 Languages (RTL Support):** English *(default)*, العربية *(RTL)*, 简体中文, Español, Français, Deutsch, Türkçe, Русский — synced automatically with the Windows installer language!
- **Smart Windows Explorer Context Menu:** Installed automatically by the setup wizard and cleanly removed on uninstall, with **Single-Instance Multi-File Batching** and **Quick Destination Picker**.
- **Customizable Keyboard Shortcuts & Multi-Monitor State:** Remap any shortcut in Settings, and restore exact window position, monitor, and maximized/fullscreen state across sessions.

---

## 📊 Speed Reference (Zstandard vs Traditional)

| Algorithm | Compression Ratio | Compression Speed | Decompression Speed |
| :--- | :---: | :---: | :---: |
| **Zstd 1.6 (`-1` Fast)** | `2.90x` | **~510 MB/s** | **~1,550 MB/s** |
| **Zstd 1.6 (`--fast=4`)** | `2.15x` | **~665 MB/s** | **~2,050 MB/s** |
| **LZ4 Frame** | `2.10x` | **~675 MB/s** | **~3,850 MB/s** |
| **Gzip / zlib (`-1`)** | `2.74x` | ~105 MB/s | ~390 MB/s |
| **Brotli (`-1`)** | `2.88x` | ~290 MB/s | ~425 MB/s |

*Multi-threaded Zstd scales linearly across your CPU cores in TechnoZip.*

---

## 📦 Installation (Direct Downloads — Latest Release)

### Windows (10 / 11)
- [**TechnoZip_1.0.0_x64-setup.exe**](https://github.com/technokeys-ai/TechnoZip/releases/latest/download/TechnoZip_1.0.0_x64-setup.exe) — 64-bit Windows *(Recommended)*
- [**TechnoZip_1.0.0_x86-setup.exe**](https://github.com/technokeys-ai/TechnoZip/releases/latest/download/TechnoZip_1.0.0_x86-setup.exe) — 32-bit Windows

The installer lets you choose your preferred language (auto-synced on first launch), registers the cascading Windows Explorer right-click menu automatically, and removes everything cleanly on uninstall.

### macOS (Apple Silicon & Intel Universal)
- [**TechnoZip_1.0.0_universal.dmg**](https://github.com/technokeys-ai/TechnoZip/releases/latest/download/TechnoZip_1.0.0_universal.dmg) — Universal macOS image (M1/M2/M3/M4 & Intel)

### Linux (x86_64)
- [**TechnoZip_1.0.0_amd64.AppImage**](https://github.com/technokeys-ai/TechnoZip/releases/latest/download/TechnoZip_1.0.0_amd64.AppImage) — Portable AppImage (works on most distros)
- [**TechnoZip_1.0.0_amd64.deb**](https://github.com/technokeys-ai/TechnoZip/releases/latest/download/TechnoZip_1.0.0_amd64.deb) — Debian / Ubuntu package

*(Browse all release assets and checksums on [**GitHub Releases**](https://github.com/technokeys-ai/TechnoZip/releases).)*

---

## 🛠️ Building From Source

### Prerequisites
- [Rust](https://rustup.rs/) (1.80+)
- [Node.js](https://nodejs.org/) (20+)
- Platform Tauri v2 prerequisites ([Tauri Setup Guide](https://v2.tauri.app/start/prerequisites/))

### Commands
```bash
# 1. Clone the repository
git clone https://github.com/technokeys-ai/TechnoZip.git
cd TechnoZip

# 2. Install frontend dependencies
npm install

# 3. Run in development mode
npm run tauri dev

# 4. Build optimized production installer
npm run tauri build
```

---

## 🌍 Translations & Contributing

Want to add your language or contribute a feature? Check out [CONTRIBUTING.md](CONTRIBUTING.md) — adding a language is as simple as adding a single JSON file under `src/i18n/`!

---

## ❤️ Support & Sponsorship

If **TechnoZip** saves you time or improves your daily workflow, consider supporting ongoing open-source development:

[![Sponsor TechnoKeys on GitHub](https://img.shields.io/badge/Sponsor%20TechnoKeys-❤-ea4aaa?style=for-the-badge&logo=githubsponsors&logoColor=white)](https://github.com/sponsors/technokeys-ai)

---

## 📄 License

Distributed under the **TechnoZip Source-Available License**. See [LICENSE](LICENSE) for full terms:
- Free for personal & non-commercial use.
- **Personal modifications / derivative works** require notifying **TechnoKeys** and retaining attribution.
- **Commercial use, resale, or monetization** is strictly prohibited without prior written permission and a commercial / revenue-share agreement with **TechnoKeys**.

<div align="center">
  <sub>Made with ❤️ and Rust by <strong>TechnoKeys</strong></sub>
</div>
