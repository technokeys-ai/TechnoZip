import {
  CheckCircle2,
  Cpu,
  Globe,
  History,
  Keyboard,
  Monitor,
  Moon,
  Palette,
  RotateCcw,
  Sliders,
  Sun,
  Trash2,
} from "lucide-react";
import { useEffect, useState } from "react";
import { CustomSlider } from "../CustomSlider";
import { LANGUAGES } from "../../i18n";
import {
  DEFAULT_PREFS,
  DEFAULT_SHORTCUTS,
  eventToShortcutString,
  formatBytes,
  type AppPreferences,
  type HistoryItem,
  type LangCode,
  type ShortcutAction,
  type ShortcutMap,
  type SystemCapabilities,
  type ThemeMode,
  type ThemePalette,
} from "../../types";

interface SettingsViewProps {
  theme: ThemeMode;
  onSetTheme: (m: ThemeMode) => void;
  palette: ThemePalette;
  onSetPalette: (p: ThemePalette) => void;
  lang: LangCode;
  onSetLang: (l: LangCode) => void;
  prefs: AppPreferences;
  onSetPrefs: (p: AppPreferences) => void;
  shortcuts: ShortcutMap;
  onSetShortcuts: (s: ShortcutMap) => void;
  caps: SystemCapabilities | null;
  history: HistoryItem[];
  onClearHistory: () => void;
  onNotify: (msg: string, kind?: "success" | "error") => void;
  t: (k: string) => string;
}

const PALETTES: { id: ThemePalette; name: string; swatch: string }[] = [
  { id: "indigo", name: "Indigo Pulse", swatch: "linear-gradient(135deg,#6366f1,#06b6d4)" },
  { id: "emerald", name: "Emerald Cyber", swatch: "linear-gradient(135deg,#10b981,#14b8a6)" },
  { id: "ocean", name: "Ocean Slate", swatch: "linear-gradient(135deg,#0284c7,#3b82f6)" },
  { id: "amber", name: "Sunset Amber", swatch: "linear-gradient(135deg,#f59e0b,#f97316)" },
  { id: "rose", name: "Crimson Rose", swatch: "linear-gradient(135deg,#e11d48,#a855f7)" },
  { id: "oled", name: "OLED / Paper", swatch: "linear-gradient(135deg,#09090b,#71717a)" },
];

const SHORTCUT_LABELS: { id: ShortcutAction; label: string }[] = [
  { id: "tabCompress", label: "Open Compress View" },
  { id: "tabExplorer", label: "Open Archive Explorer" },
  { id: "tabConvert", label: "Open Archive Converter" },
  { id: "tabHash", label: "Open Checksum / Hash" },
  { id: "tabBenchmark", label: "Open Live Benchmark" },
  { id: "tabSettings", label: "Open Settings" },
  { id: "toggleTheme", label: "Toggle Dark / Light Mode" },
  { id: "toggleFullscreen", label: "Toggle Fullscreen" },
];

export function SettingsView({
  theme,
  onSetTheme,
  palette,
  onSetPalette,
  lang,
  onSetLang,
  prefs,
  onSetPrefs,
  shortcuts,
  onSetShortcuts,
  caps,
  history,
  onClearHistory,
  onNotify,
  t,
}: SettingsViewProps) {
  const [recordingKey, setRecordingKey] = useState<ShortcutAction | null>(null);

  useEffect(() => {
    if (!recordingKey) return;
    const onKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === "Escape") {
        setRecordingKey(null);
        return;
      }
      const combo = eventToShortcutString(e);
      if (!combo) return;
      onSetShortcuts({ ...shortcuts, [recordingKey]: combo });
      setRecordingKey(null);
      onNotify(`Shortcut updated to ${combo}`, "success");
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [recordingKey, shortcuts, onSetShortcuts, onNotify]);

  return (
    <div className="space-y-5 w-full max-w-[1440px] mx-auto pb-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">{t("settings.title")}</h1>
          <p className="text-sm" style={{ color: "var(--text-muted)" }}>
            {t("settings.subtitle")}
          </p>
        </div>
        <button
          onClick={() => {
            onSetPrefs(DEFAULT_PREFS);
            onSetPalette("indigo");
            onNotify("Settings reset to defaults.", "success");
          }}
          className="px-3 py-2 rounded-xl glass-panel text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          Reset Defaults
        </button>
      </div>

      {/* Mode + 6 Dual-Mode Palettes */}
      <div className="p-5 rounded-2xl glass-panel space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="text-sm font-bold flex items-center gap-2">
            <Palette className="w-4 h-4" style={{ color: "var(--accent)" }} />
            {t("settings.appearance")} (6 Dual-Mode Themes)
          </div>
          <div className="flex gap-2">
            <button
              onClick={() => onSetTheme("dark")}
              className={`px-3.5 py-1.5 rounded-xl border text-xs font-semibold flex items-center gap-1.5 cursor-pointer ${
                theme === "dark" ? "tz-accent-bg border-transparent" : "glass-panel"
              }`}
            >
              <Moon className="w-3.5 h-3.5" />
              {t("settings.dark")}
            </button>
            <button
              onClick={() => onSetTheme("light")}
              className={`px-3.5 py-1.5 rounded-xl border text-xs font-semibold flex items-center gap-1.5 cursor-pointer ${
                theme === "light" ? "tz-accent-bg border-transparent" : "glass-panel"
              }`}
            >
              <Sun className="w-3.5 h-3.5" />
              {t("settings.light")}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
          {PALETTES.map((p) => {
            const active = palette === p.id;
            return (
              <button
                key={p.id}
                onClick={() => onSetPalette(p.id)}
                className={`p-3 rounded-xl border text-xs font-semibold flex items-center gap-2.5 transition-all cursor-pointer ${
                  active ? "tz-accent-soft ring-2 ring-[var(--accent)]" : "glass-panel"
                }`}
              >
                <span
                  className="w-5 h-5 rounded-full shrink-0 shadow-sm border border-white/20"
                  style={{ background: p.swatch }}
                />
                <span className="truncate">{p.name}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Language + Window & Post-Action Behavior */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="p-5 rounded-2xl glass-panel space-y-3">
          <div className="text-sm font-bold flex items-center gap-2">
            <Globe className="w-4 h-4" style={{ color: "var(--accent)" }} />
            {t("settings.language")}
          </div>
          <div className="grid grid-cols-2 gap-2">
            {LANGUAGES.map((l) => (
              <button
                key={l.code}
                onClick={() => onSetLang(l.code)}
                className={`px-3 py-2 rounded-xl border text-xs font-medium flex items-center justify-between transition-all cursor-pointer ${
                  lang === l.code ? "tz-accent-soft font-bold border-transparent ring-1 ring-[var(--accent)]" : "glass-panel"
                }`}
              >
                <span>{l.native}</span>
                <span className="text-[10px] uppercase opacity-70">{l.code}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="p-5 rounded-2xl glass-panel space-y-3">
          <div className="text-sm font-bold flex items-center gap-2">
            <Monitor className="w-4 h-4" style={{ color: "var(--accent)" }} />
            Window & Behavior
          </div>
          <div className="space-y-3 text-xs">
            <label className="flex items-start gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={prefs.alwaysCenterOnStartup}
                onChange={(e) => onSetPrefs({ ...prefs, alwaysCenterOnStartup: e.target.checked })}
                style={{ accentColor: "var(--accent)" }}
                className="mt-0.5"
              />
              <div>
                <div className="font-semibold">Always open centered on screen</div>
                <div style={{ color: "var(--text-muted)" }}>
                  Off = restores exact position, monitor & maximized/fullscreen state
                </div>
              </div>
            </label>
            <label className="flex items-start gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={prefs.openFolderAfterFinish}
                onChange={(e) => onSetPrefs({ ...prefs, openFolderAfterFinish: e.target.checked })}
                style={{ accentColor: "var(--accent)" }}
                className="mt-0.5"
              />
              <div>
                <div className="font-semibold">Open output folder after extraction</div>
                <div style={{ color: "var(--text-muted)" }}>Automatically reveal extracted files</div>
              </div>
            </label>
            <label className="flex items-start gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={prefs.soundOnComplete}
                onChange={(e) => onSetPrefs({ ...prefs, soundOnComplete: e.target.checked })}
                style={{ accentColor: "var(--accent)" }}
                className="mt-0.5"
              />
              <div>
                <div className="font-semibold">Subtle chime on task completion</div>
                <div style={{ color: "var(--text-muted)" }}>Audio feedback for long archives</div>
              </div>
            </label>
          </div>
        </div>
      </div>

      {/* Default Compression Prefs */}
      <div className="p-5 rounded-2xl glass-panel space-y-3">
        <div className="text-sm font-bold flex items-center gap-2">
          <Sliders className="w-4 h-4" style={{ color: "var(--accent)" }} />
          Default Compression Profile
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <div className="space-y-1">
            <label style={{ color: "var(--text-muted)" }}>Default Format</label>
            <select
              value={prefs.defaultFormat}
              onChange={(e) => onSetPrefs({ ...prefs, defaultFormat: e.target.value })}
              className="w-full h-9 px-2.5 rounded-xl tz-input outline-none"
            >
              <option value="tar.zst">.tar.zst (Zstd)</option>
              <option value="7z">.7z</option>
              <option value="zip">.zip</option>
              <option value="tar.br">.tar.br (Brotli)</option>
              <option value="tar.lz4">.tar.lz4</option>
            </select>
          </div>
          <div className="space-y-1">
            <label style={{ color: "var(--text-muted)" }}>Default Level (L{prefs.defaultLevel})</label>
            <CustomSlider
              min={1}
              max={19}
              value={prefs.defaultLevel}
              onChange={(v) => onSetPrefs({ ...prefs, defaultLevel: v })}
            />
          </div>
          <div className="space-y-1">
            <label style={{ color: "var(--text-muted)" }}>
              Default Threads ({prefs.defaultThreads === 0 ? "Auto" : prefs.defaultThreads})
            </label>
            <CustomSlider
              min={0}
              max={caps?.cpuCores || 8}
              value={prefs.defaultThreads}
              onChange={(v) => onSetPrefs({ ...prefs, defaultThreads: v })}
            />
          </div>
        </div>
      </div>

      {/* Customizable Keyboard Shortcuts */}
      <div className="p-5 rounded-2xl glass-panel space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="text-sm font-bold flex items-center gap-2">
            <Keyboard className="w-4 h-4" style={{ color: "var(--accent)" }} />
            Keyboard Shortcuts (Click any shortcut to customize)
          </div>
          <button
            onClick={() => {
              onSetShortcuts(DEFAULT_SHORTCUTS);
              onNotify("Shortcuts reset to defaults.", "success");
            }}
            className="text-xs font-semibold hover:underline cursor-pointer"
            style={{ color: "var(--accent-text)" }}
          >
            Reset Shortcuts
          </button>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {SHORTCUT_LABELS.map((item) => {
            const isRec = recordingKey === item.id;
            return (
              <div
                key={item.id}
                className="px-3.5 py-2.5 rounded-xl tz-input flex items-center justify-between gap-2 text-xs"
              >
                <span className="font-medium">{item.label}</span>
                <button
                  onClick={() => setRecordingKey(isRec ? null : item.id)}
                  className={`px-2.5 py-1 rounded-lg font-mono text-[11px] font-bold transition-all cursor-pointer shrink-0 ${
                    isRec
                      ? "bg-amber-500 text-white animate-pulse"
                      : "tz-accent-soft hover:brightness-110"
                  }`}
                >
                  {isRec ? "Press keys..." : shortcuts[item.id]}
                </button>
              </div>
            );
          })}
        </div>
      </div>

      {/* Detected Engines */}
      {caps && (
        <div className="p-5 rounded-2xl glass-panel space-y-3">
          <div className="text-sm font-bold flex items-center gap-2">
            <Cpu className="w-4 h-4" style={{ color: "var(--accent)" }} />
            {t("settings.engines")}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <div className="p-3 rounded-xl tz-input">
              <div style={{ color: "var(--text-muted)" }} className="mb-1">OS & Hardware</div>
              <div className="font-mono font-bold uppercase">
                {caps.os} • {caps.cpuCores}T
              </div>
            </div>
            <div className="p-3 rounded-xl tz-input">
              <div style={{ color: "var(--text-muted)" }} className="mb-1">Native Rust Core</div>
              <div className="font-semibold text-emerald-500 flex items-center gap-1">
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" /> Zstd 1.6 + LZ4 + Brotli
              </div>
            </div>
            <div className="p-3 rounded-xl tz-input">
              <div style={{ color: "var(--text-muted)" }} className="mb-1">Embedded UnRAR</div>
              <div className="font-semibold text-emerald-500 flex items-center gap-1">
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" /> Built-in RAR/RAR5
              </div>
            </div>
            <div className="p-3 rounded-xl tz-input">
              <div style={{ color: "var(--text-muted)" }} className="mb-1">Hybrid Engines</div>
              <div className="font-mono truncate">
                {caps.sevenZipPath ? "7z" : "—"} {caps.sevenZipHasZstd ? "(+ZSTD)" : ""}{" "}
                {caps.rarCliPath ? "• RAR CLI" : ""}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Recent History */}
      {history.length > 0 && (
        <div className="p-5 rounded-2xl glass-panel space-y-3">
          <div className="flex items-center justify-between">
            <div className="text-sm font-bold flex items-center gap-2">
              <History className="w-4 h-4 text-amber-500" />
              {t("settings.recentHistory")}
            </div>
            <button
              onClick={onClearHistory}
              className="text-xs text-rose-500 hover:underline flex items-center gap-1 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              {t("common.clear")}
            </button>
          </div>
          <div className="space-y-1.5">
            {history.slice(0, 8).map((h) => (
              <div
                key={h.id}
                className="px-3 py-2 rounded-xl tz-input flex items-center justify-between text-xs font-mono"
              >
                <span className="truncate max-w-md">{h.name}</span>
                <span className="font-semibold shrink-0" style={{ color: "var(--accent-text)" }}>
                  {h.speedMbps.toFixed(1)} MB/s •{" "}
                  {h.savedBytes > 0 ? `${t("common.saved")} ${formatBytes(h.savedBytes)}` : h.type}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
