import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import { motion } from "framer-motion";
import { ArrowRight, FilePlus2, RefreshCw, Trash2 } from "lucide-react";
import { useState } from "react";
import { CustomSlider } from "../CustomSlider";
import { formatBytes, type OperationResult } from "../../types";

interface ConvertViewProps {
  cpuCores: number;
  onSuccess: (res: OperationResult) => void;
  onNotify: (msg: string, kind?: "success" | "error") => void;
  t: (k: string) => string;
}

export function ConvertView({ cpuCores, onSuccess, onNotify, t }: ConvertViewProps) {
  const [sources, setSources] = useState<string[]>([]);
  const [targetFormat, setTargetFormat] = useState("tar.zst");
  const [targetMethod, setTargetMethod] = useState("zstd");
  const [level, setLevel] = useState(6);
  const [sourcePassword, setSourcePassword] = useState("");
  const [targetPassword, setTargetPassword] = useState("");
  const [running, setRunning] = useState(false);
  const [results, setResults] = useState<OperationResult[]>([]);

  const pickSources = async () => {
    const selected = await open({ multiple: true, directory: false });
    if (!selected) return;
    const list = Array.isArray(selected) ? selected : [selected];
    setSources((prev) => Array.from(new Set([...prev, ...list])));
  };

  const runConvert = async () => {
    if (sources.length === 0) return;
    setRunning(true);
    setResults([]);
    const outList: OperationResult[] = [];
    try {
      for (const src of sources) {
        const base = src.replace(/\.(tar\.(zst|gz|xz|bz2|lz4|br)|zip|7z|rar|zst|gz|xz|bz2|lz4|br)$/i, "");
        const outputPath = `${base}.converted.${targetFormat}`;
        const res = await invoke<OperationResult>("convert_archive", {
          options: {
            sourceArchive: src,
            outputPath,
            targetFormat,
            targetMethod,
            level,
            threads: cpuCores,
            sourcePassword: sourcePassword.trim() || null,
            targetPassword: targetPassword.trim() || null,
          },
        });
        outList.push(res);
        onSuccess(res);
      }
      setResults(outList);
      onNotify(`Converted ${outList.length} archive(s) to ${targetFormat}!`, "success");
    } catch (err) {
      onNotify(String(err), "error");
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="space-y-5 w-full max-w-[1440px] mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">{t("convert.title")}</h1>
          <p className="text-sm" style={{ color: "var(--text-muted)" }}>
            {t("convert.subtitle")} (Batch Convert supported)
          </p>
        </div>
        <button
          onClick={pickSources}
          className="px-4 py-2 rounded-xl tz-accent-bg text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
        >
          <FilePlus2 className="w-4 h-4" />
          Add Archive(s)
        </button>
      </div>

      <div className="rounded-2xl glass-panel p-5 space-y-4">
        {sources.length > 0 && (
          <div className="space-y-1.5 max-h-36 overflow-auto">
            {sources.map((s) => (
              <div key={s} className="px-3 py-2 rounded-xl tz-input flex items-center justify-between text-xs font-mono">
                <span className="truncate">{s}</span>
                <button
                  onClick={() => setSources((prev) => prev.filter((x) => x !== s))}
                  className="hover:text-rose-500 cursor-pointer shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label className="text-xs font-semibold" style={{ color: "var(--text-muted)" }}>
              {t("convert.targetFormat")}
            </label>
            <select
              value={targetFormat}
              onChange={(e) => {
                const f = e.target.value;
                setTargetFormat(f);
                setTargetMethod(
                  f === "zip" ? "deflate" : f === "tar.lz4" ? "lz4" : f === "tar.br" ? "brotli" : "zstd"
                );
              }}
              className="w-full h-10 px-3 rounded-xl tz-input text-sm outline-none"
            >
              <option value="tar.zst">.tar.zst (Zstd Multi-Core)</option>
              <option value="7z">.7z (Zstd / FLZMA2)</option>
              <option value="zip">.zip (Universal)</option>
              <option value="tar.br">.tar.br (Brotli Code/Text)</option>
              <option value="tar.lz4">.tar.lz4 (Ultra-Fast LZ4)</option>
              <option value="tar.xz">.tar.xz (Max Ratio)</option>
            </select>
          </div>

          <div className="space-y-1.5">
            <div className="flex justify-between text-xs font-semibold" style={{ color: "var(--text-muted)" }}>
              <span>{t("common.level")}</span>
              <span className="font-mono font-bold" style={{ color: "var(--accent-text)" }}>
                L{level}
              </span>
            </div>
            <CustomSlider
              min={1}
              max={targetFormat === "tar.zst" ? 19 : 9}
              value={level}
              onChange={setLevel}
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold" style={{ color: "var(--text-muted)" }}>
              Source Password (if encrypted)
            </label>
            <input
              type="password"
              value={sourcePassword}
              onChange={(e) => setSourcePassword(e.target.value)}
              className="w-full h-9 px-3 rounded-xl tz-input text-xs outline-none"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold" style={{ color: "var(--text-muted)" }}>
              Target Password (for ZIP / 7z)
            </label>
            <input
              type="password"
              value={targetPassword}
              onChange={(e) => setTargetPassword(e.target.value)}
              className="w-full h-9 px-3 rounded-xl tz-input text-xs outline-none"
            />
          </div>
        </div>

        <div className="pt-2 flex justify-end">
          <motion.button
            whileHover={{ scale: 1.02 }}
            whileTap={{ scale: 0.98 }}
            disabled={sources.length === 0 || running}
            onClick={runConvert}
            className="px-6 py-2.5 rounded-xl tz-accent-bg text-sm font-bold flex items-center gap-2 disabled:opacity-40 cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${running ? "animate-spin" : ""}`} />
            {running ? t("common.running") : `${t("convert.start")} (${sources.length})`}
          </motion.button>
        </div>
      </div>

      {results.length > 0 && (
        <div className="space-y-2">
          {results.map((r) => (
            <motion.div
              key={r.outputPath}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              className="p-3.5 rounded-2xl bg-emerald-500/12 border border-emerald-500/30 flex items-center justify-between text-xs font-mono"
            >
              <span className="truncate">{r.outputPath}</span>
              <span className="flex items-center gap-2 shrink-0 font-bold text-emerald-600 dark:text-emerald-400">
                {formatBytes(r.inputBytes)} <ArrowRight className="w-3.5 h-3.5" />{" "}
                {formatBytes(r.outputBytes)}
              </span>
            </motion.div>
          ))}
        </div>
      )}
    </div>
  );
}
