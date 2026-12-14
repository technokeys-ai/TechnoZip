import { invoke } from "@tauri-apps/api/core";
import { open, save } from "@tauri-apps/plugin-dialog";
import { motion } from "framer-motion";
import {
  Archive,
  CheckCircle2,
  Cloud,
  Code2,
  Eye,
  EyeOff,
  FilePlus2,
  Filter,
  FolderPlus,
  Globe,
  HardDrive,
  KeyRound,
  Lock,
  Play,
  Scale,
  Shield,
  Sparkles,
  Trash2,
  Zap,
} from "lucide-react";
import { useEffect, useState } from "react";
import { ConflictModal, type ConflictDialogState } from "../ConflictModal";
import { CustomSlider } from "../CustomSlider";
import {
  formatBytes,
  type AppPreferences,
  type ConflictCheckResult,
  type OperationResult,
  type SystemCapabilities,
} from "../../types";

interface CompressViewProps {
  initialInputs: string[];
  initialPreset?: "vault" | null;
  caps: SystemCapabilities | null;
  prefs: AppPreferences;
  onSuccess: (res: OperationResult) => void;
  onNotify: (msg: string, kind?: "success" | "error") => void;
  t: (k: string) => string;
}

const FORMATS = [
  { id: "tar.zst", label: ".tar.zst (Zstd Multi-Core)" },
  { id: "7z", label: ".7z (Built-in Rust 7-Zip / AES-256)" },
  { id: "zip", label: ".zip (Universal / AES-256)" },
  { id: "tar.br", label: ".tar.br (Brotli Text/Code)" },
  { id: "tar.lz4", label: ".tar.lz4 (Ultra-Fast LZ4)" },
  { id: "tar.gz", label: ".tar.gz (Gzip)" },
  { id: "tar.xz", label: ".tar.xz (Max XZ)" },
  { id: "tar.bz2", label: ".tar.bz2 (Bzip2)" },
  { id: "wim", label: ".wim (Deduplicating Image)" },
  { id: "rar", label: ".rar (WinRAR Engine)" },
  { id: "zst", label: ".zst (Single File Zstd)" },
  { id: "br", label: ".br (Single File Brotli)" },
  { id: "tar", label: ".tar (Uncompressed)" },
];

const METHODS_BY_FORMAT: Record<string, string[]> = {
  "tar.zst": ["zstd"],
  zst: ["zstd"],
  "tar.br": ["brotli"],
  br: ["brotli"],
  "tar.lz4": ["lz4"],
  "tar.gz": ["deflate"],
  "tar.xz": ["lzma2"],
  "tar.bz2": ["bzip2"],
  wim: ["store"],
  rar: ["rar5"],
  tar: ["store"],
  zip: ["deflate", "zstd", "bzip2", "store"],
  "7z": ["lzma2", "lzma", "bzip2", "deflate", "store"],
};

export function CompressView({
  initialInputs,
  initialPreset,
  caps,
  prefs,
  onSuccess,
  onNotify,
  t,
}: CompressViewProps) {
  const [inputs, setInputs] = useState<string[]>(initialInputs);
  const [totalInputSize, setTotalInputSize] = useState<number>(0);
  const [outputPath, setOutputPath] = useState("");
  const [format, setFormat] = useState(prefs.defaultFormat || "tar.zst");
  const [method, setMethod] = useState(prefs.defaultMethod || "zstd");
  const [level, setLevel] = useState(prefs.defaultLevel || 6);
  const [threads, setThreads] = useState(prefs.defaultThreads || 0);
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [encryptHeaders, setEncryptHeaders] = useState(false);
  const [smartSkip, setSmartSkip] = useState(true);
  const [splitMb, setSplitMb] = useState(0);
  const [excludeText, setExcludeText] = useState("");
  const [running, setRunning] = useState(false);
  const [lastResult, setLastResult] = useState<OperationResult | null>(null);
  const [conflictDialog, setConflictDialog] = useState<ConflictDialogState | null>(null);

  const cpuCores = caps?.cpuCores || 8;

  const replaceArchiveExtension = (currentPath: string, newFmt: string) => {
    const trimmed = currentPath.trim();
    if (!trimmed) return "";
    const stripped = trimmed.replace(
      /\.(tar\.(zst|gz|xz|bz2|lz4|br)|tzst|tgz|txz|tbz2|7z|zip|rar|wim|zst|br|tar)$/i,
      ""
    );
    return `${stripped}.${newFmt}`;
  };

  useEffect(() => {
    if (initialInputs.length > 0) {
      setInputs(initialInputs);
      setOutputPath((prev) =>
        prev.trim() ? prev : `${initialInputs[0].replace(/[\\/]+$/, "")}.${format}`
      );
    }
  }, [initialInputs]);

  useEffect(() => {
    if (initialPreset === "vault") {
      applyPreset("vault");
    }
  }, [initialPreset]);

  useEffect(() => {
    if (inputs.length === 0) {
      setTotalInputSize(0);
      return;
    }
    invoke<number>("calculate_inputs_size", { inputs })
      .then(setTotalInputSize)
      .catch(() => {});
  }, [inputs]);

  const autoFillOutput = (firstPath: string, fmt: string) => {
    const clean = firstPath.replace(/[\\/]+$/, "");
    setOutputPath(`${clean}.${fmt}`);
  };

  const handleFormatChange = (newFmt: string) => {
    setFormat(newFmt);
    const allowed = METHODS_BY_FORMAT[newFmt] || ["zstd"];
    setMethod(allowed[0]);
    if (newFmt === "tar.zst" || newFmt === "zst") {
      setLevel(6);
    } else if (level > 9) {
      setLevel(6);
    }
    setOutputPath((prev) => {
      if (prev.trim()) return replaceArchiveExtension(prev, newFmt);
      if (inputs.length > 0) return `${inputs[0].replace(/[\\/]+$/, "")}.${newFmt}`;
      return "";
    });
  };

  const generatePassword = () => {
    const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%^&*";
    let pw = "";
    const arr = new Uint32Array(18);
    crypto.getRandomValues(arr);
    for (let i = 0; i < arr.length; i++) pw += chars[arr[i] % chars.length];
    setPassword(pw);
    setShowPassword(true);
    navigator.clipboard.writeText(pw).catch(() => {});
    onNotify("Strong 18-char password generated & copied!", "success");
  };

  const applyPreset = (
    preset: "ultraFast" | "balanced" | "max" | "universal" | "code" | "vault" | "cloud"
  ) => {
    setSplitMb(0);
    setEncryptHeaders(false);
    if (preset === "ultraFast") {
      handleFormatChange("tar.zst");
      setMethod("zstd");
      setLevel(1);
    } else if (preset === "balanced") {
      handleFormatChange("tar.zst");
      setMethod("zstd");
      setLevel(6);
    } else if (preset === "max") {
      handleFormatChange("7z");
      setMethod("lzma2");
      setLevel(9);
    } else if (preset === "universal") {
      handleFormatChange("zip");
      setMethod("deflate");
      setLevel(6);
    } else if (preset === "code") {
      handleFormatChange("tar.br");
      setMethod("brotli");
      setLevel(9);
      setExcludeText("node_modules, .git, target, dist, *.tmp");
    } else if (preset === "vault") {
      handleFormatChange("7z");
      setMethod("lzma2");
      setLevel(9);
      setEncryptHeaders(true);
      if (!password) generatePassword();
    } else if (preset === "cloud") {
      handleFormatChange("7z");
      setMethod("lzma2");
      setLevel(6);
      setSplitMb(25);
    }
  };

  const pickFiles = async () => {
    const selected = await open({ multiple: true, directory: false });
    if (!selected) return;
    const list = Array.isArray(selected) ? selected : [selected];
    const merged = Array.from(new Set([...inputs, ...list]));
    setInputs(merged);
    if (!outputPath && merged.length > 0) autoFillOutput(merged[0], format);
  };

  const pickFolder = async () => {
    const selected = await open({ multiple: false, directory: true });
    if (!selected || Array.isArray(selected)) return;
    const merged = Array.from(new Set([...inputs, selected]));
    setInputs(merged);
    if (!outputPath) autoFillOutput(selected, format);
  };

  const pickOutput = async () => {
    const chosen = await save({ defaultPath: outputPath || `archive.${format}` });
    if (chosen) setOutputPath(chosen);
  };

  const executeCompress = async (finalOutputPath: string) => {
    setOutputPath(finalOutputPath);
    setRunning(true);
    setLastResult(null);
    const excludePatterns = excludeText
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    try {
      const res = await invoke<OperationResult>("compress_items", {
        options: {
          inputs,
          outputPath: finalOutputPath,
          format,
          method,
          level,
          threads,
          password: password.trim() || null,
          encryptHeaders,
          smartSkipIncompressible: smartSkip,
          splitMb,
          excludePatterns,
        },
      });
      setLastResult(res);
      onSuccess(res);
      onNotify(res.message, "success");
    } catch (err) {
      onNotify(String(err), "error");
    } finally {
      setRunning(false);
    }
  };

  const startCompress = async () => {
    if (inputs.length === 0) {
      onNotify("Add at least one file or folder first.", "error");
      return;
    }
    const targetOut = outputPath.trim() || `${inputs[0]}.${format}`;
    try {
      const check = await invoke<ConflictCheckResult>("check_compress_conflict", {
        outputPath: targetOut,
      });
      if (check.hasConflicts) {
        setConflictDialog({
          mode: "compress",
          info: check,
          onResolve: (choice) => {
            setConflictDialog(null);
            if (choice === "overwrite") executeCompress(targetOut);
            else if (choice === "rename") executeCompress(check.suggestedPath);
          },
        });
        return;
      }
    } catch {}
    executeCompress(targetOut);
  };

  const maxLevel =
    format === "tar.zst" || format === "zst" || method === "zstd"
      ? 22
      : format === "br" || format === "tar.br"
        ? 11
        : 9;

  const availableFormats = FORMATS.filter((f) => (f.id === "rar" ? Boolean(caps?.rarCliPath) : true));

  return (
    <div className="space-y-4 w-full max-w-[1440px] mx-auto">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">{t("compress.title")}</h1>
          <p className="text-sm" style={{ color: "var(--text-muted)" }}>
            {t("compress.subtitle")}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={pickFiles}
            className="px-3.5 py-2 rounded-xl tz-accent-bg text-xs font-semibold flex items-center gap-1.5 shadow-md transition-all cursor-pointer"
          >
            <FilePlus2 className="w-4 h-4" />
            {t("common.addFiles")}
          </button>
          <button
            onClick={pickFolder}
            className="px-3.5 py-2 rounded-xl glass-panel text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer"
          >
            <FolderPlus className="w-4 h-4" style={{ color: "var(--accent)" }} />
            {t("common.addFolder")}
          </button>
          {inputs.length > 0 && (
            <button
              onClick={() => {
                setInputs([]);
                setOutputPath("");
                setLastResult(null);
              }}
              className="px-3 py-2 rounded-xl text-xs font-semibold text-rose-500 hover:bg-rose-500/10 flex items-center gap-1 transition-colors cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              {t("common.clear")}
            </button>
          )}
        </div>
      </div>

      {/* 7 Smart Presets — auto-fit prevents any text truncation at any window width */}
      <div className="grid grid-cols-[repeat(auto-fit,minmax(148px,1fr))] gap-2.5">
        {[
          { id: "ultraFast" as const, icon: Zap, color: "from-amber-500 to-orange-500", title: t("preset.ultraFast"), sub: "Zstd L1" },
          { id: "balanced" as const, icon: Scale, color: "from-indigo-500 to-violet-500", title: t("preset.balanced"), sub: "Zstd L6" },
          { id: "max" as const, icon: HardDrive, color: "from-emerald-500 to-teal-500", title: t("preset.max"), sub: "7z LZMA2" },
          { id: "universal" as const, icon: Globe, color: "from-cyan-500 to-blue-500", title: t("preset.universal"), sub: "ZIP" },
          { id: "code" as const, icon: Code2, color: "from-fuchsia-500 to-purple-600", title: "Code & Text", sub: "TAR+Brotli" },
          { id: "vault" as const, icon: Shield, color: "from-rose-500 to-red-600", title: "Vault AES", sub: "Encrypted" },
          { id: "cloud" as const, icon: Cloud, color: "from-sky-500 to-indigo-500", title: "Cloud Split", sub: "25MB Parts" },
        ].map((p) => {
          const Icon = p.icon;
          return (
            <motion.button
              key={p.id}
              whileHover={{ y: -2 }}
              whileTap={{ scale: 0.97 }}
              onClick={() => applyPreset(p.id)}
              className="p-2.5 rounded-xl glass-panel text-start transition-all cursor-pointer flex flex-col gap-1 min-w-0"
            >
              <div className="flex items-center gap-2">
                <div className={`w-6 h-6 rounded-lg bg-gradient-to-br ${p.color} flex items-center justify-center text-white shrink-0`}>
                  <Icon className="w-3.5 h-3.5" />
                </div>
                <span className="font-bold text-xs whitespace-nowrap">{p.title}</span>
              </div>
              <span className="text-[10px] font-mono" style={{ color: "var(--text-muted)" }}>
                {p.sub}
              </span>
            </motion.button>
          );
        })}
      </div>

      {/* Dropzone / Selected Files */}
      <div className="rounded-2xl glass-panel p-4">
        {inputs.length === 0 ? (
          <div
            className="py-8 border-2 border-dashed rounded-xl flex flex-col items-center justify-center text-center gap-2"
            style={{ borderColor: "var(--border-subtle)" }}
          >
            <div className="w-11 h-11 rounded-2xl tz-accent-soft flex items-center justify-center mb-1">
              <Archive className="w-5 h-5" />
            </div>
            <p className="text-sm font-semibold">{t("common.dropHere")}</p>
            <p className="text-xs" style={{ color: "var(--text-muted)" }}>
              {t("common.dropHint")}
            </p>
          </div>
        ) : (
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs font-semibold px-1" style={{ color: "var(--text-muted)" }}>
              <span>
                {t("compress.selectedItems")} ({inputs.length})
              </span>
              <span className="font-mono font-bold tz-accent-soft px-2 py-0.5 rounded-md">
                Total: {formatBytes(totalInputSize)}
              </span>
            </div>
            <div className="max-h-32 overflow-auto space-y-1.5 pe-1">
              {inputs.map((item) => (
                <div
                  key={item}
                  className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl tz-input text-xs"
                >
                  <span className="truncate font-mono">{item}</span>
                  <button
                    onClick={() => setInputs((prev) => prev.filter((x) => x !== item))}
                    className="hover:text-rose-500 cursor-pointer shrink-0 opacity-70 hover:opacity-100"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Options Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 rounded-2xl glass-panel p-5">
        <div className="space-y-1.5">
          <label className="text-xs font-semibold" style={{ color: "var(--text-muted)" }}>
            {t("common.format")}
          </label>
          <select
            value={format}
            onChange={(e) => handleFormatChange(e.target.value)}
            className="w-full h-10 px-3 rounded-xl tz-input text-sm outline-none"
          >
            {availableFormats.map((f) => (
              <option key={f.id} value={f.id}>
                {f.label}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-semibold" style={{ color: "var(--text-muted)" }}>
            {t("common.method")}
          </label>
          <select
            value={method}
            onChange={(e) => setMethod(e.target.value)}
            className="w-full h-10 px-3 rounded-xl tz-input text-sm uppercase outline-none"
          >
            {(METHODS_BY_FORMAT[format] || ["zstd"]).map((m) => (
              <option key={m} value={m}>
                {m.toUpperCase()}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1.5">
          <div className="flex justify-between text-xs font-semibold" style={{ color: "var(--text-muted)" }}>
            <span>{t("common.level")}</span>
            <span className="font-mono font-bold" style={{ color: "var(--accent-text)" }}>
              L{level} / {maxLevel}
            </span>
          </div>
          <CustomSlider
            min={1}
            max={maxLevel}
            value={Math.min(level, maxLevel)}
            onChange={setLevel}
          />
        </div>

        <div className="space-y-1.5">
          <div className="flex justify-between text-xs font-semibold" style={{ color: "var(--text-muted)" }}>
            <span>{t("common.threads")}</span>
            <span className="font-mono font-bold" style={{ color: "var(--accent-text)" }}>
              {threads === 0 ? `${t("common.auto")} (${cpuCores})` : threads}
            </span>
          </div>
          <CustomSlider
            min={0}
            max={cpuCores}
            value={threads}
            onChange={setThreads}
          />
        </div>

        <div className="space-y-1.5 md:col-span-2">
          <label className="text-xs font-semibold" style={{ color: "var(--text-muted)" }}>
            {t("common.output")}
          </label>
          <div className="flex gap-2">
            <input
              type="text"
              value={outputPath}
              onChange={(e) => setOutputPath(e.target.value)}
              placeholder={`C:\\path\\archive.${format}`}
              className="flex-1 h-10 px-3 rounded-xl tz-input text-xs font-mono outline-none"
            />
            <button
              onClick={pickOutput}
              className="px-4 h-10 rounded-xl glass-panel text-xs font-semibold cursor-pointer"
            >
              {t("common.browse")}
            </button>
          </div>
        </div>

        {/* Exclude Patterns */}
        <div className="space-y-1.5 md:col-span-2">
          <label className="text-xs font-semibold flex items-center gap-1.5" style={{ color: "var(--text-muted)" }}>
            <Filter className="w-3.5 h-3.5" style={{ color: "var(--accent)" }} />
            Exclude Patterns (comma-separated, e.g. node_modules, .git, *.tmp)
          </label>
          <input
            type="text"
            value={excludeText}
            onChange={(e) => setExcludeText(e.target.value)}
            placeholder="node_modules, .git, *.log, *.tmp"
            className="w-full h-9 px-3 rounded-xl tz-input text-xs font-mono outline-none"
          />
        </div>

        {(format === "zip" || format === "7z" || format === "rar") && (
          <div className="space-y-1.5">
            <label className="text-xs font-semibold flex items-center gap-1.5" style={{ color: "var(--text-muted)" }}>
              <Lock className="w-3.5 h-3.5" style={{ color: "var(--accent)" }} />
              {t("common.password")}
            </label>
            <div className="flex gap-1.5">
              <div className="relative flex-1">
                <input
                  type={showPassword ? "text" : "password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="AES-256..."
                  className="w-full h-10 ps-3 pe-9 rounded-xl tz-input text-sm outline-none font-mono"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute end-2.5 top-1/2 -translate-y-1/2 opacity-60 hover:opacity-100 cursor-pointer"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              <button
                type="button"
                onClick={generatePassword}
                title="Generate Strong Password"
                className="px-3 h-10 rounded-xl tz-accent-soft text-xs font-semibold flex items-center gap-1 cursor-pointer shrink-0"
              >
                <KeyRound className="w-3.5 h-3.5" />
                Gen
              </button>
            </div>
          </div>
        )}

        {(format === "7z" || format === "rar") && (
          <div className="space-y-1.5">
            <label className="text-xs font-semibold" style={{ color: "var(--text-muted)" }}>
              {t("compress.splitMb")}
            </label>
            <input
              type="number"
              min={0}
              value={splitMb}
              onChange={(e) => setSplitMb(Math.max(0, Number(e.target.value)))}
              className="w-full h-10 px-3 rounded-xl tz-input text-sm outline-none"
            />
          </div>
        )}

        <div className="md:col-span-2 flex flex-wrap items-center gap-5 pt-1">
          <label className="flex items-center gap-2 text-xs cursor-pointer" style={{ color: "var(--text-secondary)" }}>
            <input
              type="checkbox"
              checked={smartSkip}
              onChange={(e) => setSmartSkip(e.target.checked)}
              style={{ accentColor: "var(--accent)" }}
            />
            <Sparkles className="w-3.5 h-3.5 text-amber-500" />
            {t("compress.smartSkip")}
          </label>
          {(format === "7z" || format === "rar") && (
            <label className="flex items-center gap-2 text-xs cursor-pointer" style={{ color: "var(--text-secondary)" }}>
              <input
                type="checkbox"
                checked={encryptHeaders}
                onChange={(e) => setEncryptHeaders(e.target.checked)}
                style={{ accentColor: "var(--accent)" }}
              />
              {t("compress.encryptHeaders")}
            </label>
          )}
        </div>
      </div>

      {/* Action button */}
      <div className="flex items-center justify-end gap-3">
        <motion.button
          whileHover={{ scale: 1.02 }}
          whileTap={{ scale: 0.98 }}
          disabled={running || inputs.length === 0}
          onClick={startCompress}
          className="px-6 py-3 rounded-2xl tz-accent-bg hover:brightness-110 disabled:opacity-40 text-sm font-bold flex items-center gap-2 shadow-lg transition-all cursor-pointer"
        >
          <Play className="w-4 h-4 fill-white" />
          {running ? t("common.running") : t("compress.start")}
        </motion.button>
      </div>

      {/* Result Banner */}
      {lastResult && (
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          className="p-4 rounded-2xl bg-emerald-500/12 border border-emerald-500/30 flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex items-center gap-3">
            <CheckCircle2 className="w-5 h-5 text-emerald-500 shrink-0" />
            <div>
              <div className="text-sm font-semibold text-emerald-600 dark:text-emerald-300">
                {lastResult.engineUsed}
              </div>
              <div className="text-xs font-mono" style={{ color: "var(--text-secondary)" }}>
                {formatBytes(lastResult.inputBytes)} → {formatBytes(lastResult.outputBytes)} (
                {lastResult.ratioPercent.toFixed(1)}%)
              </div>
            </div>
          </div>
          <div className="flex items-center gap-4 text-xs font-mono">
            <span className="px-2.5 py-1 rounded-lg bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 font-bold">
              {lastResult.speedMbps.toFixed(1)} MB/s
            </span>
            <span style={{ color: "var(--text-muted)" }}>{lastResult.elapsedMs} ms</span>
          </div>
        </motion.div>
      )}
      <ConflictModal dialog={conflictDialog} />
    </div>
  );
}
