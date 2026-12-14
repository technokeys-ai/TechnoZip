import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import { motion } from "framer-motion";
import { BarChart3, Check, Copy, FileUp, Gauge, Play } from "lucide-react";
import { useEffect, useState } from "react";
import { formatBytes, type BenchmarkItem } from "../../types";

interface BenchmarkViewProps {
  initialPath: string | null;
  onNotify: (msg: string, kind?: "success" | "error") => void;
  t: (k: string) => string;
}

export function BenchmarkView({ initialPath, onNotify, t }: BenchmarkViewProps) {
  const [filePath, setFilePath] = useState(initialPath || "");
  const [items, setItems] = useState<BenchmarkItem[]>([]);
  const [running, setRunning] = useState(false);
  const [copiedMd, setCopiedMd] = useState(false);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const runOnPath = async (p: string) => {
    if (!p) return;
    setFilePath(p);
    setRunning(true);
    try {
      const res = await invoke<BenchmarkItem[]>("run_benchmark", { path: p });
      setItems(res);
    } catch (err) {
      onNotify(String(err), "error");
    } finally {
      setRunning(false);
    }
  };

  useEffect(() => {
    if (initialPath) runOnPath(initialPath);
  }, [initialPath]);

  const pickFile = async () => {
    const file = await open({ multiple: false, directory: false });
    if (file && !Array.isArray(file)) setFilePath(file);
  };

  const copyMarkdown = () => {
    if (items.length === 0) return;
    const header =
      "| Algorithm | Ratio | Saved | Compress (MB/s) | Decompress (MB/s) | Output |\n| :--- | :---: | :---: | :---: | :---: | :---: |";
    const rows = items.map(
      (i) =>
        `| ${i.name} | ${i.ratio.toFixed(2)}x | ${i.savedPercent.toFixed(1)}% | ${i.compressMbps.toFixed(1)} | ${i.decompressMbps.toFixed(1)} | ${formatBytes(i.compressedBytes)} |`
    );
    navigator.clipboard.writeText(`${header}\n${rows.join("\n")}`);
    setCopiedMd(true);
    setTimeout(() => setCopiedMd(false), 1800);
    onNotify("Benchmark Markdown table copied!", "success");
  };

  const maxSpeed = Math.max(...items.map((i) => Math.max(i.compressMbps, i.decompressMbps)), 1);

  return (
    <div className="space-y-5 w-full max-w-[1440px] mx-auto pb-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">{t("bench.title")}</h1>
          <p className="text-sm" style={{ color: "var(--text-muted)" }}>
            {t("bench.subtitle")}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={pickFile}
            className="px-3.5 py-2 rounded-xl glass-panel text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <FileUp className="w-4 h-4" style={{ color: "var(--accent)" }} />
            {t("bench.pickFile")}
          </button>
          <button
            onClick={() => runOnPath(filePath)}
            disabled={!filePath || running}
            className="px-4 py-2 rounded-xl tz-accent-bg text-xs font-bold flex items-center gap-1.5 disabled:opacity-40 cursor-pointer"
          >
            <Play className="w-3.5 h-3.5 fill-white" />
            {running ? t("common.running") : t("bench.run")}
          </button>
          {items.length > 0 && (
            <button
              onClick={copyMarkdown}
              className="px-3 py-2 rounded-xl glass-panel text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              {copiedMd ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
              Markdown
            </button>
          )}
        </div>
      </div>

      {filePath && (
        <div className="px-4 py-2.5 rounded-xl glass-panel text-xs font-mono truncate">
          {filePath}
        </div>
      )}

      {items.length === 0 ? (
        <div className="py-16 rounded-2xl glass-panel flex flex-col items-center justify-center text-center gap-2">
          <Gauge className="w-10 h-10 opacity-75" style={{ color: "var(--accent)" }} />
          <p className="text-sm font-semibold">{t("bench.pickFile")}</p>
          <p className="text-xs" style={{ color: "var(--text-muted)" }}>
            Tests Zstd (L1 / L6 / L12), LZ4, Gzip (L6) & Brotli (Q4) in memory (up to 32 MB sample)
          </p>
        </div>
      ) : (
        <>
          {/* Interactive SVG Grouped Bar & Space-Saved Chart */}
          <div className="p-5 rounded-2xl glass-panel space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-sm font-bold flex items-center gap-2">
                <BarChart3 className="w-4 h-4" style={{ color: "var(--accent)" }} />
                Interactive Speed & Space-Saved Comparison
              </div>
              <div className="flex items-center gap-4 text-[11px] font-semibold">
                <span className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm" style={{ backgroundColor: "var(--accent)" }} />
                  {t("bench.compressSpeed")}
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm" style={{ backgroundColor: "var(--accent-2)" }} />
                  {t("bench.decompressSpeed")}
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-400" />
                  Saved %
                </span>
              </div>
            </div>

            <div className="w-full overflow-x-auto">
              <svg viewBox="0 0 760 220" className="w-full min-w-[560px] h-56">
                <defs>
                  <linearGradient id="benchCompGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="var(--accent)" stopOpacity="0.95" />
                    <stop offset="100%" stopColor="var(--accent)" stopOpacity="0.35" />
                  </linearGradient>
                  <linearGradient id="benchDecGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="var(--accent-2)" stopOpacity="0.95" />
                    <stop offset="100%" stopColor="var(--accent-2)" stopOpacity="0.35" />
                  </linearGradient>
                </defs>

                {/* Horizontal grid lines */}
                {[0.25, 0.5, 0.75, 1].map((g) => {
                  const y = 180 - g * 150;
                  return (
                    <g key={g}>
                      <line x1="42" y1={y} x2="745" y2={y} stroke="currentColor" strokeOpacity="0.08" strokeDasharray="4 4" />
                      <text x="36" y={y + 3} textAnchor="end" fontSize="9" fill="currentColor" opacity="0.5">
                        {Math.round(maxSpeed * g)}
                      </text>
                    </g>
                  );
                })}

                {/* Grouped bars per algorithm */}
                {items.map((item, i) => {
                  const slotW = 700 / items.length;
                  const cx = 45 + i * slotW + slotW / 2;
                  const cH = Math.max(4, (item.compressMbps / maxSpeed) * 150);
                  const dH = Math.max(4, (item.decompressMbps / maxSpeed) * 150);
                  const isHov = hoveredIdx === i;
                  return (
                    <g
                      key={item.name}
                      onMouseEnter={() => setHoveredIdx(i)}
                      onMouseLeave={() => setHoveredIdx(null)}
                      className="cursor-pointer"
                    >
                      {isHov && (
                        <rect
                          x={cx - slotW * 0.44}
                          y={16}
                          width={slotW * 0.88}
                          height={170}
                          rx="10"
                          fill="var(--accent-soft)"
                        />
                      )}
                      <rect
                        x={cx - 24}
                        y={180 - cH}
                        width="20"
                        height={cH}
                        rx="5"
                        fill="url(#benchCompGrad)"
                      />
                      <rect
                        x={cx + 4}
                        y={180 - dH}
                        width="20"
                        height={dH}
                        rx="5"
                        fill="url(#benchDecGrad)"
                      />
                      <text x={cx} y="202" textAnchor="middle" fontSize="10" fontWeight="600" fill="currentColor" opacity={isHov ? 1 : 0.75}>
                        {item.name.replace(" (L", " L").replace(")", "")}
                      </text>
                    </g>
                  );
                })}

                {/* Space-saved % trend line */}
                {items.length > 1 && (
                  <path
                    d={items
                      .map((item, i) => {
                        const slotW = 700 / items.length;
                        const cx = 45 + i * slotW + slotW / 2;
                        const pct = Math.max(0, Math.min(100, item.savedPercent));
                        const y = 180 - (pct / 100) * 150;
                        return `${i === 0 ? "M" : "L"}${cx.toFixed(1)},${y.toFixed(1)}`;
                      })
                      .join(" ")}
                    fill="none"
                    stroke="#34d399"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                  />
                )}
                {items.map((item, i) => {
                  const slotW = 700 / items.length;
                  const cx = 45 + i * slotW + slotW / 2;
                  const pct = Math.max(0, Math.min(100, item.savedPercent));
                  const y = 180 - (pct / 100) * 150;
                  return <circle key={`pt-${item.name}`} cx={cx} cy={y} r={hoveredIdx === i ? 5 : 3.5} fill="#34d399" />;
                })}
              </svg>
            </div>

            {hoveredIdx !== null && items[hoveredIdx] && (
              <div className="px-3.5 py-2 rounded-xl tz-input flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
                <span className="font-bold">{items[hoveredIdx].name}</span>
                <span>
                  Compress: <strong style={{ color: "var(--accent-text)" }}>{items[hoveredIdx].compressMbps.toFixed(1)} MB/s</strong> ·
                  Decompress: <strong className="text-cyan-400">{items[hoveredIdx].decompressMbps.toFixed(1)} MB/s</strong> ·
                  Saved: <strong className="text-emerald-400">{items[hoveredIdx].savedPercent.toFixed(1)}%</strong> ({items[hoveredIdx].ratio.toFixed(2)}x)
                </span>
              </div>
            )}
          </div>

          {/* Detailed Cards */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            {items.map((item, idx) => (
              <motion.div
                key={item.name}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: idx * 0.04 }}
                className="p-4 rounded-2xl glass-panel space-y-2.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-sm">{item.name}</span>
                    <span className="px-2 py-0.5 rounded-md tz-accent-soft text-[11px] font-mono font-bold">
                      {item.ratio.toFixed(2)}x ({item.savedPercent.toFixed(1)}%)
                    </span>
                  </div>
                  <div className="text-xs font-mono" style={{ color: "var(--text-muted)" }}>
                    {formatBytes(item.inputBytes)} → {formatBytes(item.compressedBytes)}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3 text-xs">
                  <div>
                    <div className="flex justify-between mb-1">
                      <span style={{ color: "var(--text-muted)" }}>{t("bench.compressSpeed")}</span>
                      <span className="font-mono font-bold" style={{ color: "var(--accent-text)" }}>
                        {item.compressMbps.toFixed(1)} MB/s
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-slate-500/20 overflow-hidden">
                      <motion.div
                        initial={{ width: 0 }}
                        animate={{ width: `${Math.min(100, (item.compressMbps / maxSpeed) * 100)}%` }}
                        transition={{ duration: 0.45 }}
                        className="h-full rounded-full tz-accent-bg"
                      />
                    </div>
                  </div>
                  <div>
                    <div className="flex justify-between mb-1">
                      <span style={{ color: "var(--text-muted)" }}>{t("bench.decompressSpeed")}</span>
                      <span className="font-mono font-bold text-emerald-500">
                        {item.decompressMbps.toFixed(1)} MB/s
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-slate-500/20 overflow-hidden">
                      <motion.div
                        initial={{ width: 0 }}
                        animate={{ width: `${Math.min(100, (item.decompressMbps / maxSpeed) * 100)}%` }}
                        transition={{ duration: 0.45 }}
                        className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-cyan-500"
                      />
                    </div>
                  </div>
                </div>
              </motion.div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
