export type NavTab =
  | "compress"
  | "explorer"
  | "convert"
  | "hash"
  | "benchmark"
  | "settings";

export type ThemeMode = "dark" | "light";

export type ThemePalette = "indigo" | "emerald" | "ocean" | "amber" | "rose" | "oled";

export type LangCode = "en" | "ar" | "zh" | "es" | "fr" | "de" | "tr" | "ru";

export type ShortcutAction =
  | "tabCompress"
  | "tabExplorer"
  | "tabConvert"
  | "tabHash"
  | "tabBenchmark"
  | "tabSettings"
  | "toggleTheme"
  | "toggleFullscreen";

export type ShortcutMap = Record<ShortcutAction, string>;

export const DEFAULT_SHORTCUTS: ShortcutMap = {
  tabCompress: "Ctrl+1",
  tabExplorer: "Ctrl+2",
  tabConvert: "Ctrl+3",
  tabHash: "Ctrl+4",
  tabBenchmark: "Ctrl+5",
  tabSettings: "Ctrl+,",
  toggleTheme: "Ctrl+Shift+T",
  toggleFullscreen: "F11",
};

export function eventToShortcutString(e: KeyboardEvent): string | null {
  if (["Control", "Shift", "Alt", "Meta"].includes(e.key)) return null;
  const parts: string[] = [];
  if (e.ctrlKey) parts.push("Ctrl");
  if (e.altKey) parts.push("Alt");
  if (e.shiftKey) parts.push("Shift");
  const key = e.key.length === 1 ? e.key.toUpperCase() : e.key;
  parts.push(key);
  return parts.join("+");
}

export interface AppPreferences {
  defaultFormat: string;
  defaultMethod: string;
  defaultLevel: number;
  defaultThreads: number;
  alwaysCenterOnStartup: boolean;
  openFolderAfterFinish: boolean;
  soundOnComplete: boolean;
}

export const DEFAULT_PREFS: AppPreferences = {
  defaultFormat: "tar.zst",
  defaultMethod: "zstd",
  defaultLevel: 6,
  defaultThreads: 0,
  alwaysCenterOnStartup: false,
  openFolderAfterFinish: false,
  soundOnComplete: true,
};

export interface CompressOptions {
  inputs: string[];
  outputPath: string;
  format: string;
  method: string;
  level: number;
  threads: number;
  password: string | null;
  encryptHeaders: boolean;
  smartSkipIncompressible: boolean;
  splitMb: number;
  excludePatterns: string[];
}

export interface ConflictCheckResult {
  hasConflicts: boolean;
  conflictCount: number;
  sampleNames: string[];
  suggestedPath: string;
}

export interface ExtractOptions {
  archivePath: string;
  outputDir: string;
  password: string | null;
  smartExtract: boolean;
  selectedEntries: string[];
  conflictMode?: "overwrite" | "skip" | "rename";
}

export interface ConvertOptions {
  sourceArchive: string;
  outputPath: string;
  targetFormat: string;
  targetMethod: string;
  level: number;
  threads: number;
  sourcePassword: string | null;
  targetPassword: string | null;
}

export interface ArchiveEntry {
  path: string;
  name: string;
  isDir: boolean;
  size: number;
  compressedSize: number;
  modified: string;
  method: string;
  encrypted: boolean;
}

export interface ArchiveInfo {
  archivePath: string;
  format: string;
  fileSize: number;
  totalUncompressed: number;
  entryCount: number;
  entries: ArchiveEntry[];
  engineUsed: string;
}

export interface OperationResult {
  success: boolean;
  message: string;
  outputPath: string;
  inputBytes: number;
  outputBytes: number;
  elapsedMs: number;
  speedMbps: number;
  ratioPercent: number;
  engineUsed: string;
}

export interface ProgressEvent {
  taskId: string;
  operation: string;
  currentFile: string;
  bytesProcessed: number;
  totalBytes: number;
  percent: number;
  speedMbps: number;
  etaSeconds: number;
  done: boolean;
  cancelled: boolean;
}

export interface FileHashResult {
  path: string;
  fileName: string;
  size: number;
  elapsedMs: number;
  speedMbps: number;
  blake3: string;
  sha256: string;
  sha1: string;
  md5: string;
  crc32: string;
}

export interface CompareFilesResult {
  identical: boolean;
  fileA: string;
  fileB: string;
  sizeA: number;
  sizeB: number;
  blake3A: string;
  blake3B: string;
  elapsedMs: number;
}

export interface BenchmarkItem {
  name: string;
  algorithm: string;
  level: number;
  inputBytes: number;
  compressedBytes: number;
  ratio: number;
  savedPercent: number;
  compressMs: number;
  decompressMs: number;
  compressMbps: number;
  decompressMbps: number;
}

export interface PreviewResult {
  entryPath: string;
  kind: "text" | "image" | "pdf" | "audio" | "video" | "binary";
  mime: string;
  content: string;
  size: number;
  truncated: boolean;
}

export interface SystemCapabilities {
  os: string;
  cpuCores: number;
  sevenZipPath: string | null;
  sevenZipHasZstd: boolean;
  zstdCliPath: string | null;
  rarCliPath: string | null;
  nativeUnrar: boolean;
  contextMenuInstalled: boolean;
}

export interface LaunchAction {
  action: string;
  paths: string[];
}

export interface HistoryItem {
  id: string;
  type: "compress" | "extract" | "convert";
  name: string;
  outputPath: string;
  savedBytes: number;
  speedMbps: number;
  timestamp: number;
}

export function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const val = bytes / Math.pow(1024, i);
  return `${val >= 100 ? val.toFixed(0) : val >= 10 ? val.toFixed(1) : val.toFixed(2)} ${units[i]}`;
}
