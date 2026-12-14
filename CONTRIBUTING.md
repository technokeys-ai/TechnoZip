# Contributing to TechnoZip

Thank you for your interest in contributing to **TechnoZip**!

## Development Setup
1. Install [Rust](https://rustup.rs/) (1.80+) and [Node.js](https://nodejs.org/) (20+).
2. Install dependencies:
   ```bash
   npm install
   ```
3. Run the desktop app in dev mode:
   ```bash
   npm run tauri dev
   ```

## Adding a New Language
TechnoZip uses clean JSON translation files in `src/i18n/`:
1. Copy `src/i18n/en.json` to `src/i18n/<lang_code>.json`.
2. Translate all string values.
3. Register the language in `src/i18n/index.ts` and `src/types.ts` (`LangCode`).
4. Open a Pull Request!

## Submitting Pull Requests
- Keep commits focused and descriptive.
- Verify both `npm run build` and `cargo check` pass with zero warnings before submitting.
