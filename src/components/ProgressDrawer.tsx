import { AnimatePresence, motion } from "framer-motion";
import { Loader2, OctagonX } from "lucide-react";
import { useEffect, useState } from "react";
import { formatBytes, type ProgressEvent } from "../types";

interface ProgressDrawerProps {
  progress: ProgressEvent | null;
  onCancel: () => void;
  t: (k: string) => string;
}

export function ProgressDrawer({ progress, onCancel, t }: ProgressDrawerProps) {
  const visible = Boolean(progress && !progress.done);
  const [samples, setSamples] = useState<number[]>([]);

  useEffect(() => {
    if (!progress || progress.done) {
      setSamples([]);
      return;
    }
    const spd = Number.isFinite(progress.speedMbps) ? Math.max(0, progress.speedMbps) : 0;
    setSamples((prev) => [...prev.slice(-35), spd]);
  }, [progress]);

  // Build smooth SVG Live Speed Area Chart
  const chartW = 320;
  const chartH = 44;
  const maxSpd = Math.max(...samples, 10);
  const points = samples.map((v, i) => {
    const x = samples.length > 1 ? (i / (samples.length - 1)) * chartW : chartW;
    const y = chartH - Math.max(3, (v / maxSpd) * (chartH - 8));
    return { x, y };
  });
  const linePath =
    points.length > 1
      ? points.map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ")
      : `M0,${chartH - 4} L${chartW},${chartH - 4}`;
  const areaPath = `${linePath} L${chartW},${chartH} L0,${chartH} Z`;
  const lastPt = points[points.length - 1] || { x: chartW, y: chartH - 4 };

  return (
    <AnimatePresence>
      {visible && progress && (
        <motion.div
          initial={{ y: 110, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: 110, opacity: 0 }}
          transition={{ type: "spring", stiffness: 320, damping: 28 }}
          className="fixed bottom-4 inset-x-4 max-w-3xl mx-auto z-40 rounded-2xl glass-panel shadow-2xl p-4 backdrop-blur-xl"
          style={{
            boxShadow: "0 16px 48px rgba(0,0,0,0.45), 0 0 0 1px var(--border-subtle)",
          }}
        >
          <div className="flex flex-wrap items-center justify-between gap-3 mb-2.5">
            <div className="flex items-baseline gap-3 min-w-0">
              <span
                className="text-xl font-extrabold font-mono tracking-tight"
                style={{
                  background: "linear-gradient(90deg, var(--accent) 0%, var(--accent-2) 100%)",
                  WebkitBackgroundClip: "text",
                  WebkitTextFillColor: "transparent",
                }}
              >
                {progress.speedMbps.toFixed(1)} MB/s · {progress.percent.toFixed(0)}%
              </span>
              <div className="flex items-center gap-1.5 text-xs min-w-0" style={{ color: "var(--text-muted)" }}>
                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" style={{ color: "var(--accent)" }} />
                <span className="truncate max-w-xs">{progress.currentFile || t("common.running")}</span>
              </div>
            </div>

            <button
              onClick={onCancel}
              className="px-3 py-1.5 rounded-xl bg-rose-500/15 text-rose-500 hover:bg-rose-500 hover:text-white text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
            >
              <OctagonX className="w-3.5 h-3.5" />
              {t("common.cancel")}
            </button>
          </div>

          {/* Live Speed Area Chart */}
          <div
            className="w-full h-12 rounded-xl overflow-hidden mb-2.5 relative px-1 pt-1"
            style={{ backgroundColor: "var(--bg-canvas)", border: "1px solid var(--border-subtle)" }}
          >
            <svg viewBox={`0 0 ${chartW} ${chartH}`} preserveAspectRatio="none" className="w-full h-full">
              <defs>
                <linearGradient id="tzSpeedArea" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="var(--accent-2)" stopOpacity="0.45" />
                  <stop offset="100%" stopColor="var(--accent)" stopOpacity="0.02" />
                </linearGradient>
                <linearGradient id="tzSpeedLine" x1="0" y1="0" x2="1" y2="0">
                  <stop offset="0%" stopColor="var(--accent)" />
                  <stop offset="100%" stopColor="var(--accent-2)" />
                </linearGradient>
              </defs>
              <path d={areaPath} fill="url(#tzSpeedArea)" />
              <path d={linePath} fill="none" stroke="url(#tzSpeedLine)" strokeWidth="2" strokeLinecap="round" />
              <circle cx={lastPt.x} cy={lastPt.y} r="3.2" fill="var(--accent-2)" />
            </svg>
            <span
              className="absolute top-1 end-2 text-[10px] font-mono opacity-75"
              style={{ color: "var(--text-muted)" }}
            >
              Peak {maxSpd.toFixed(0)} MB/s
            </span>
          </div>

          {/* Gradient Progress Bar */}
          <div
            className="h-2 rounded-full overflow-hidden mb-2"
            style={{ backgroundColor: "var(--bg-elevated)" }}
          >
            <motion.div
              className="h-full rounded-full"
              style={{
                background: "linear-gradient(90deg, var(--accent) 0%, var(--accent-2) 100%)",
              }}
              initial={{ width: 0 }}
              animate={{ width: `${Math.max(2, progress.percent)}%` }}
              transition={{ duration: 0.12 }}
            />
          </div>

          <div
            className="flex items-center justify-between text-[11px] font-mono"
            style={{ color: "var(--text-muted)" }}
          >
            <span>
              {formatBytes(progress.bytesProcessed)} / {formatBytes(progress.totalBytes)}
            </span>
            <span>
              {progress.etaSeconds > 0 ? `ETA ${Math.ceil(progress.etaSeconds)}s` : progress.operation.toUpperCase()}
            </span>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
