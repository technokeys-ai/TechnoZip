import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { open } from "@tauri-apps/plugin-dialog";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import { AnimatePresence, motion } from "framer-motion";
import { AlertCircle, CheckCircle2, UploadCloud } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ConflictModal, type ConflictDialogState } from "./components/ConflictModal";
import { PreviewModal } from "./components/PreviewModal";
import { ProgressDrawer } from "./components/ProgressDrawer";
import { QuickCompressModal, type QuickCompressRequest } from "./components/QuickCompressModal";
import { Sidebar } from "./components/Sidebar";
import { TitleBar } from "./components/TitleBar";
import { BenchmarkView } from "./components/views/BenchmarkView";
import { CompressView } from "./components/views/CompressView";
import { ConvertView } from "./components/views/ConvertView";
import { ExplorerView } from "./components/views/ExplorerView";
import { HashView } from "./components/views/HashView";
import { SettingsView } from "./components/views/SettingsView";
import { createTranslator, isRtl } from "./i18n";
import {
  DEFAULT_PREFS,
  DEFAULT_SHORTCUTS,
  eventToShortcutString,
  type AppPreferences,
  type ConflictCheckResult,
  type HistoryItem,
  type LangCode,
  type LaunchAction,
  type NavTab,
  type OperationResult,
  type PreviewResult,
  type ProgressEvent,
  type ShortcutMap,
  type SystemCapabilities,
  type ThemeMode,
  type ThemePalette,
} from "./types";

const ARCHIVE_REGEX = /\.(zst|tzst|7z|zip|rar|tar|gz|tgz|xz|txz|bz2|tbz2|lz4|br|iso|cab|wim)$/i;

function playChime() {
  try {
    const ctx = new AudioContext();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(660, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(990, ctx.currentTime + 0.12);
    gain.gain.setValueAtTime(0.06, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.22);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.23);
  } catch {}
}

export default function App() {
  const [theme, setTheme] = useState<ThemeMode>(
    () => (localStorage.getItem("tz_theme") as ThemeMode) || "dark"
  );
  const [palette, setPalette] = useState<ThemePalette>(
    () => (localStorage.getItem("tz_palette") as ThemePalette) || "indigo"
  );
  const [lang, setLang] = useState<LangCode>(
    () => (localStorage.getItem("tz_lang") as LangCode) || "en"
  );

  // If user has never manually chosen a language inside the app, adopt the installer's chosen language
  useEffect(() => {
    if (!localStorage.getItem("tz_lang")) {
      invoke<string | null>("get_install_language")
        .then((installLang) => {
          const valid: LangCode[] = ["en", "ar", "zh", "es", "fr", "de", "tr", "ru"];
          if (installLang && valid.includes(installLang as LangCode)) {
            setLang(installLang as LangCode);
          }
        })
        .catch(() => {});
    }
  }, []);

  const handleUserChangeLang = useCallback((l: LangCode) => {
    setLang(l);
    localStorage.setItem("tz_lang", l);
  }, []);
  const [prefs, setPrefs] = useState<AppPreferences>(() => {
    try {
      return { ...DEFAULT_PREFS, ...JSON.parse(localStorage.getItem("tz_prefs") || "{}") };
    } catch {
      return DEFAULT_PREFS;
    }
  });
  const [shortcuts, setShortcuts] = useState<ShortcutMap>(() => {
    try {
      return { ...DEFAULT_SHORTCUTS, ...JSON.parse(localStorage.getItem("tz_shortcuts") || "{}") };
    } catch {
      return DEFAULT_SHORTCUTS;
    }
  });
  const [activeTab, setActiveTab] = useState<NavTab>("compress");
  const [caps, setCaps] = useState<SystemCapabilities | null>(null);
  const [progress, setProgress] = useState<ProgressEvent | null>(null);
  const [preview, setPreview] = useState<PreviewResult | null>(null);
  const [toast, setToast] = useState<{ msg: string; kind: "success" | "error" } | null>(null);
  const [dragging, setDragging] = useState(false);

  const [compressInputs, setCompressInputs] = useState<string[]>([]);
  const [compressPreset, setCompressPreset] = useState<"vault" | null>(null);
  const [explorerArchive, setExplorerArchive] = useState<string | null>(null);
  const [hashPath, setHashPath] = useState<string | null>(null);
  const [benchPath, setBenchPath] = useState<string | null>(null);
  const [quickRequest, setQuickRequest] = useState<QuickCompressRequest | null>(null);
  const [conflictDialog, setConflictDialog] = useState<ConflictDialogState | null>(null);

  // Batch buffer for multi-file Windows right-click invocations via single-instance
  const batchRef = useRef<{ action: string; paths: string[]; timer: number | null }>({
    action: "",
    paths: [],
    timer: null,
  });

  const [history, setHistory] = useState<HistoryItem[]>(() => {
    try {
      return JSON.parse(localStorage.getItem("tz_history") || "[]");
    } catch {
      return [];
    }
  });

  const t = useMemo(() => createTranslator(lang), [lang]);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", theme === "dark");
    localStorage.setItem("tz_theme", theme);
  }, [theme]);

  useEffect(() => {
    document.documentElement.setAttribute("data-palette", palette);
    localStorage.setItem("tz_palette", palette);
  }, [palette]);

  useEffect(() => {
    document.documentElement.dir = isRtl(lang) ? "rtl" : "ltr";
    document.documentElement.lang = lang;
  }, [lang]);

  useEffect(() => {
    localStorage.setItem("tz_prefs", JSON.stringify(prefs));
  }, [prefs]);

  useEffect(() => {
    localStorage.setItem("tz_shortcuts", JSON.stringify(shortcuts));
  }, [shortcuts]);

  // Global customizable keyboard shortcuts
  useEffect(() => {
    const onKeyDown = async (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setPreview(null);
        setQuickRequest(null);
        return;
      }
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") {
        if (e.key !== "F11") return;
      }
      const combo = eventToShortcutString(e);
      if (!combo) return;

      if (combo === shortcuts.tabCompress) {
        e.preventDefault();
        setActiveTab("compress");
      } else if (combo === shortcuts.tabExplorer) {
        e.preventDefault();
        setActiveTab("explorer");
      } else if (combo === shortcuts.tabConvert) {
        e.preventDefault();
        setActiveTab("convert");
      } else if (combo === shortcuts.tabHash) {
        e.preventDefault();
        setActiveTab("hash");
      } else if (combo === shortcuts.tabBenchmark) {
        e.preventDefault();
        setActiveTab("benchmark");
      } else if (combo === shortcuts.tabSettings) {
        e.preventDefault();
        setActiveTab("settings");
      } else if (combo === shortcuts.toggleTheme) {
        e.preventDefault();
        setTheme((m) => (m === "dark" ? "light" : "dark"));
      } else if (combo === shortcuts.toggleFullscreen) {
        e.preventDefault();
        try {
          const win = getCurrentWindow();
          await win.setFullscreen(!(await win.isFullscreen()));
        } catch {}
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [shortcuts]);

  // Zero-white-flash window reveal + optional center on startup
  useEffect(() => {
    (async () => {
      try {
        const win = getCurrentWindow();
        if (prefs.alwaysCenterOnStartup) {
          await win.center();
        }
        await win.show();
        await win.setFocus();
      } catch {}
    })();
  }, []);

  const notify = useCallback((msg: string, kind: "success" | "error" = "success") => {
    setToast({ msg, kind });
    setTimeout(() => {
      setToast((cur) => (cur?.msg === msg ? null : cur));
    }, 4500);
  }, []);

  const recordResult = useCallback(
    (type: "compress" | "extract" | "convert", res: OperationResult) => {
      if (prefs.soundOnComplete) playChime();
      if (type === "extract" && prefs.openFolderAfterFinish) {
        revealItemInDir(res.outputPath).catch(() => {});
      }
      const saved =
        type === "compress" || type === "convert"
          ? Math.max(0, res.inputBytes - res.outputBytes)
          : 0;
      const item: HistoryItem = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        type,
        name: res.outputPath.split(/[\\/]/).pop() || res.outputPath,
        outputPath: res.outputPath,
        savedBytes: saved,
        speedMbps: res.speedMbps,
        timestamp: Date.now(),
      };
      setHistory((prev) => {
        const next = [item, ...prev].slice(0, 30);
        localStorage.setItem("tz_history", JSON.stringify(next));
        return next;
      });
    },
    [prefs.openFolderAfterFinish, prefs.soundOnComplete]
  );

  const executeLaunchBatch = useCallback(
    async (action: string, paths: string[]) => {
      if (paths.length === 0) return;
      const first = paths[0];
      if (action === "compress" || action === "vault") {
        setCompressInputs((prev) => Array.from(new Set([...prev, ...paths])));
        setCompressPreset(action === "vault" ? "vault" : null);
        setActiveTab("compress");
      } else if (action === "open") {
        setExplorerArchive(first);
        setActiveTab("explorer");
      } else if (action === "hash") {
        setHashPath(first);
        setActiveTab("hash");
      } else if (action === "benchmark") {
        setBenchPath(first);
        setActiveTab("benchmark");
      } else if (action === "test") {
        setExplorerArchive(first);
        setActiveTab("explorer");
        try {
          const msg = await invoke<string>("test_archive", { archivePath: first, password: null });
          notify(msg, "success");
        } catch (e) {
          notify(String(e), "error");
        }
      } else if (action === "convert-zst") {
        const base = first.replace(/\.(tar\.(zst|gz|xz|bz2|lz4|br)|zip|7z|rar|zst|gz|xz|bz2|lz4|br)$/i, "");
        try {
          const res = await invoke<OperationResult>("convert_archive", {
            options: {
              sourceArchive: first,
              outputPath: `${base}.tar.zst`,
              targetFormat: "tar.zst",
              targetMethod: "zstd",
              level: 6,
              threads: 0,
              sourcePassword: null,
              targetPassword: null,
            },
          });
          recordResult("convert", res);
          notify(res.message, "success");
        } catch (e) {
          notify(String(e), "error");
        }
      } else if (action === "smart-extract" || action === "extract-here" || action === "extract-to") {
        setActiveTab("explorer");
        setExplorerArchive(first);
        let outDir = ".";
        if (action === "extract-to") {
          const chosen = await open({ directory: true, multiple: false });
          if (!chosen || Array.isArray(chosen)) return;
          outDir = chosen;
        } else {
          const idx = Math.max(first.lastIndexOf("\\"), first.lastIndexOf("/"));
          outDir = idx > 0 ? first.slice(0, idx) : ".";
        }
        const doExtract = async (conflictMode: "overwrite" | "skip" | "rename") => {
          try {
            const res = await invoke<OperationResult>("extract_items", {
              options: {
                archivePath: first,
                outputDir: outDir,
                password: null,
                smartExtract: action === "smart-extract",
                selectedEntries: [],
                conflictMode,
              },
            });
            recordResult("extract", res);
            notify(res.message, "success");
          } catch (e) {
            notify(String(e), "error");
          }
        };
        try {
          const check = await invoke<ConflictCheckResult>("check_extract_conflicts", {
            archivePath: first,
            outputDir: outDir,
            smartExtract: action === "smart-extract",
            selectedEntries: [],
          });
          if (check.hasConflicts) {
            setConflictDialog({
              mode: "extract",
              info: check,
              onResolve: (choice) => {
                setConflictDialog(null);
                if (choice !== "cancel") doExtract(choice);
              },
            });
            return;
          }
        } catch {}
        doExtract("overwrite");
      } else if (
        action === "compress-each" ||
        action === "quick-zst" ||
        action === "quick-7z" ||
        action === "quick-zip"
      ) {
        setActiveTab("compress");
        setCompressInputs(paths);
        const fmt =
          action === "quick-7z" ? "7z" : action === "quick-zip" ? "zip" : "tar.zst";
        const parentIdx = Math.max(first.lastIndexOf("\\"), first.lastIndexOf("/"));
        const parentDir = parentIdx > 0 ? first.slice(0, parentIdx) : ".";
        const previewOut =
          action === "compress-each"
            ? `${parentDir}\\<each_item>.tar.zst`
            : paths.length > 1
              ? `${parentDir}\\TechnoZip_Archive.${fmt}`
              : `${first.replace(/[\\/]+$/, "")}.${fmt}`;
        setQuickRequest({
          action,
          paths,
          sameFolderPreview: previewOut,
        });
      }
    },
    [notify, recordResult]
  );

  const runQuickCompressToDir = useCallback(
    async (req: QuickCompressRequest, customDir: string | null) => {
      setQuickRequest(null);
      const first = req.paths[0];
      const fmt =
        req.action === "quick-7z" ? "7z" : req.action === "quick-zip" ? "zip" : "tar.zst";
      const method =
        req.action === "quick-zst" || req.action === "compress-each"
          ? "zstd"
          : req.action === "quick-7z"
            ? "zstd"
            : "deflate";
      const sep = first.includes("\\") ? "\\" : "/";

      try {
        if (req.action === "compress-each") {
          for (const p of req.paths) {
            const clean = p.replace(/[\\/]+$/, "");
            const baseName = clean.split(/[\\/]/).pop() || "archive";
            const outPath = customDir
              ? `${customDir}${sep}${baseName}.tar.zst`
              : `${clean}.tar.zst`;
            const res = await invoke<OperationResult>("compress_items", {
              options: {
                inputs: [p],
                outputPath: outPath,
                format: "tar.zst",
                method: "zstd",
                level: 3,
                threads: 0,
                password: null,
                encryptHeaders: false,
                smartSkipIncompressible: true,
                splitMb: 0,
                excludePatterns: [],
              },
            });
            recordResult("compress", res);
          }
          notify(`Compressed ${req.paths.length} item(s) separately!`, "success");
        } else {
          const cleanFirst = first.replace(/[\\/]+$/, "");
          const baseName =
            req.paths.length > 1 ? "TechnoZip_Archive" : cleanFirst.split(/[\\/]/).pop() || "archive";
          const parentIdx = Math.max(cleanFirst.lastIndexOf("\\"), cleanFirst.lastIndexOf("/"));
          const targetDir = customDir || (parentIdx > 0 ? cleanFirst.slice(0, parentIdx) : ".");
          const outPath = `${targetDir}${sep}${baseName}.${fmt}`;
          const doQuick = async (finalPath: string) => {
            try {
              const res = await invoke<OperationResult>("compress_items", {
                options: {
                  inputs: req.paths,
                  outputPath: finalPath,
                  format: fmt,
                  method,
                  level: fmt === "tar.zst" ? 3 : 5,
                  threads: 0,
                  password: null,
                  encryptHeaders: false,
                  smartSkipIncompressible: true,
                  splitMb: 0,
                  excludePatterns: [],
                },
              });
              recordResult("compress", res);
              notify(res.message, "success");
            } catch (e) {
              notify(String(e), "error");
            }
          };
          const check = await invoke<ConflictCheckResult>("check_compress_conflict", {
            outputPath: outPath,
          });
          if (check.hasConflicts) {
            setConflictDialog({
              mode: "compress",
              info: check,
              onResolve: (choice) => {
                setConflictDialog(null);
                if (choice === "overwrite") doQuick(outPath);
                else if (choice === "rename") doQuick(check.suggestedPath);
              },
            });
            return;
          }
          await doQuick(outPath);
        }
      } catch (e) {
        notify(String(e), "error");
      }
    },
    [notify, recordResult]
  );

  const enqueueAction = useCallback(
    (la: LaunchAction) => {
      const b = batchRef.current;
      if (b.timer) window.clearTimeout(b.timer);
      if (b.action && b.action !== la.action) {
        executeLaunchBatch(b.action, b.paths);
        b.paths = [];
      }
      b.action = la.action;
      b.paths = Array.from(new Set([...b.paths, ...la.paths]));
      b.timer = window.setTimeout(() => {
        const act = b.action;
        const pts = [...b.paths];
        b.action = "";
        b.paths = [];
        b.timer = null;
        executeLaunchBatch(act, pts);
      }, 280);
    },
    [executeLaunchBatch]
  );

  const refreshCaps = useCallback(async () => {
    try {
      const c = await invoke<SystemCapabilities>("get_system_capabilities");
      setCaps(c);
    } catch {}
  }, []);

  useEffect(() => {
    refreshCaps();

    const drainQueued = () => {
      invoke<LaunchAction[]>("drain_launch_actions")
        .then((actions) => {
          for (const la of actions) {
            if (la.paths.length > 0) enqueueAction(la);
          }
        })
        .catch(() => {});
    };

    const unlistenProgress = listen<ProgressEvent>("technozip://progress", (event) => {
      setProgress(event.payload);
    });

    const unlistenReady = listen("technozip://actions-ready", () => {
      drainQueued();
    });

    let unlistenDrop: (() => void) | null = null;
    try {
      getCurrentWebview()
        .onDragDropEvent((event) => {
          if (event.payload.type === "over") setDragging(true);
          else if (event.payload.type === "leave") setDragging(false);
          else if (event.payload.type === "drop") {
            setDragging(false);
            const paths = event.payload.paths;
            if (paths.length === 1 && ARCHIVE_REGEX.test(paths[0])) {
              setExplorerArchive(paths[0]);
              setActiveTab("explorer");
            } else if (paths.length > 0) {
              setCompressInputs((prev) => Array.from(new Set([...prev, ...paths])));
              setActiveTab("compress");
            }
          }
        })
        .then((fn) => {
          unlistenDrop = fn;
        });
    } catch {}

    // Drain any actions already queued before React mounted (including multi-file Windows right-click)
    drainQueued();

    return () => {
      unlistenProgress.then((fn) => fn());
      unlistenReady.then((fn) => fn());
      if (unlistenDrop) unlistenDrop();
    };
  }, [enqueueAction, refreshCaps]);

  const totalSavedBytes = useMemo(
    () => history.reduce((sum, h) => sum + (h.savedBytes || 0), 0),
    [history]
  );

  return (
    <div className="h-screen w-screen flex flex-col overflow-hidden bg-[var(--bg-canvas)] text-[var(--text-primary)] transition-colors duration-200">
      <TitleBar
        theme={theme}
        onToggleTheme={() => setTheme((m) => (m === "dark" ? "light" : "dark"))}
        lang={lang}
        onChangeLang={handleUserChangeLang}
        t={t}
      />

      <div className="flex-1 flex min-h-0 relative">
        <Sidebar
          active={activeTab}
          onSelect={setActiveTab}
          totalSavedBytes={totalSavedBytes}
          cpuCores={caps?.cpuCores || 8}
          t={t}
        />

        <main className="flex-1 overflow-auto p-6">
          <AnimatePresence mode="wait">
            <motion.div
              key={activeTab}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.18, ease: "easeOut" }}
              className="h-full"
            >
              {activeTab === "compress" && (
                <CompressView
                  initialInputs={compressInputs}
                  initialPreset={compressPreset}
                  caps={caps}
                  prefs={prefs}
                  onSuccess={(r) => recordResult("compress", r)}
                  onNotify={notify}
                  t={t}
                />
              )}
              {activeTab === "explorer" && (
                <ExplorerView
                  initialArchive={explorerArchive}
                  onPreview={setPreview}
                  onSuccess={(r) => recordResult("extract", r)}
                  onNotify={notify}
                  t={t}
                />
              )}
              {activeTab === "convert" && (
                <ConvertView
                  cpuCores={caps?.cpuCores || 8}
                  onSuccess={(r) => recordResult("convert", r)}
                  onNotify={notify}
                  t={t}
                />
              )}
              {activeTab === "hash" && (
                <HashView initialPath={hashPath} onNotify={notify} t={t} />
              )}
              {activeTab === "benchmark" && (
                <BenchmarkView initialPath={benchPath} onNotify={notify} t={t} />
              )}
              {activeTab === "settings" && (
                <SettingsView
                  theme={theme}
                  onSetTheme={setTheme}
                  palette={palette}
                  onSetPalette={setPalette}
                  lang={lang}
                  onSetLang={handleUserChangeLang}
                  prefs={prefs}
                  onSetPrefs={setPrefs}
                  shortcuts={shortcuts}
                  onSetShortcuts={setShortcuts}
                  caps={caps}
                  history={history}
                  onClearHistory={() => {
                    setHistory([]);
                    localStorage.removeItem("tz_history");
                  }}
                  onNotify={notify}
                  t={t}
                />
              )}
            </motion.div>
          </AnimatePresence>
        </main>

        {/* Full-window Drag Overlay */}
        <AnimatePresence>
          {dragging && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="absolute inset-0 z-50 backdrop-blur-md border-2 border-dashed m-3 rounded-3xl flex flex-col items-center justify-center gap-3 pointer-events-none"
              style={{
                backgroundColor: "var(--accent-soft)",
                borderColor: "var(--accent)",
              }}
            >
              <UploadCloud className="w-14 h-14 animate-bounce" style={{ color: "var(--accent)" }} />
              <div className="text-lg font-bold">{t("common.dropHere")}</div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      <ProgressDrawer
        progress={progress}
        onCancel={() => invoke("cancel_current_task").catch(() => {})}
        t={t}
      />
      <PreviewModal preview={preview} onClose={() => setPreview(null)} t={t} />
      <ConflictModal dialog={conflictDialog} />
      <QuickCompressModal
        request={quickRequest}
        onSameFolder={() => quickRequest && runQuickCompressToDir(quickRequest, null)}
        onChooseFolder={async () => {
          if (!quickRequest) return;
          const dir = await open({ directory: true, multiple: false });
          if (dir && !Array.isArray(dir)) {
            runQuickCompressToDir(quickRequest, dir);
          }
        }}
        onClose={() => setQuickRequest(null)}
      />

      <AnimatePresence>
        {toast && (
          <motion.div
            initial={{ opacity: 0, y: -20, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -20, scale: 0.95 }}
            className={`fixed top-16 end-5 z-50 max-w-md px-4 py-3 rounded-2xl shadow-xl border flex items-center gap-2.5 text-xs font-semibold backdrop-blur-xl ${
              toast.kind === "success"
                ? "bg-emerald-500/15 border-emerald-500/35 text-emerald-600 dark:text-emerald-300"
                : "bg-rose-500/15 border-rose-500/35 text-rose-600 dark:text-rose-300"
            }`}
          >
            {toast.kind === "success" ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            <span className="break-words">{toast.msg}</span>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
