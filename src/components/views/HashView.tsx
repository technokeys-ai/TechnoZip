import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import { motion } from "framer-motion";
import { Check, Copy, FileDiff, FileSearch, ShieldAlert, ShieldCheck } from "lucide-react";
import { useEffect, useState } from "react";
import { formatBytes, type CompareFilesResult, type FileHashResult } from "../../types";

interface HashViewProps {
  initialPath: string | null;
  onNotify: (msg: string, kind?: "success" | "error") => void;
  t: (k: string) => string;
}

export function HashView({ initialPath, onNotify, t }: HashViewProps) {
  const [result, setResult] = useState<FileHashResult | null>(null);
  const [expected, setExpected] = useState("");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [running, setRunning] = useState(false);

  // Compare two files state
  const [fileA, setFileA] = useState("");
  const [fileB, setFileB] = useState("");
  const [cmpResult, setCmpResult] = useState<CompareFilesResult | null>(null);

  const compute = async (path: string) => {
    setRunning(true);
    try {
      const res = await invoke<FileHashResult>("compute_hashes", { path });
      setResult(res);
    } catch (err) {
      onNotify(String(err), "error");
    } finally {
      setRunning(false);
    }
  };

  useEffect(() => {
    if (initialPath) compute(initialPath);
  }, [initialPath]);

  const pickFile = async () => {
    const file = await open({ multiple: false, directory: false });
    if (file && !Array.isArray(file)) compute(file);
  };

  const pickCompareFile = async (which: "a" | "b") => {
    const file = await open({ multiple: false, directory: false });
    if (!file || Array.isArray(file)) return;
    if (which === "a") setFileA(file);
    else setFileB(file);
    setCmpResult(null);
  };

  const runCompare = async () => {
    if (!fileA || !fileB) return;
    try {
      const res = await invoke<CompareFilesResult>("compare_files", { pathA: fileA, pathB: fileB });
      setCmpResult(res);
    } catch (err) {
      onNotify(String(err), "error");
    }
  };

  const copyVal = (key: string, val: string) => {
    navigator.clipboard.writeText(val);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1500);
  };

  const normalizedExpected = expected.trim().toLowerCase();
  const isMatch =
    result &&
    normalizedExpected.length > 0 &&
    [result.blake3, result.sha256, result.sha1, result.md5, result.crc32].some(
      (h) => h.toLowerCase() === normalizedExpected
    );

  return (
    <div className="space-y-5 w-full max-w-[1440px] mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">{t("hash.title")}</h1>
          <p className="text-sm" style={{ color: "var(--text-muted)" }}>
            {t("hash.subtitle")}
          </p>
        </div>
        <button
          onClick={pickFile}
          disabled={running}
          className="px-4 py-2.5 rounded-xl tz-accent-bg text-xs font-semibold flex items-center gap-2 shadow-md cursor-pointer"
        >
          <FileSearch className="w-4 h-4" />
          {running ? t("common.running") : t("hash.pickFile")}
        </button>
      </div>

      {result && (
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          className="space-y-3"
        >
          <div className="p-4 rounded-2xl glass-panel flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="font-mono font-bold truncate">{result.fileName}</div>
            <div className="flex items-center gap-3 font-mono" style={{ color: "var(--text-muted)" }}>
              <span>{formatBytes(result.size)}</span>
              <span className="font-bold" style={{ color: "var(--accent-text)" }}>
                {result.speedMbps.toFixed(0)} MB/s
              </span>
              <span>{result.elapsedMs} ms</span>
            </div>
          </div>

          <div className="space-y-2">
            {[
              { label: "BLAKE3 (Fastest)", value: result.blake3 },
              { label: "SHA-256", value: result.sha256 },
              { label: "SHA-1", value: result.sha1 },
              { label: "MD5", value: result.md5 },
              { label: "CRC32", value: result.crc32 },
            ].map((row) => (
              <div key={row.label} className="p-3.5 rounded-2xl glass-panel flex items-center justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="text-[11px] font-bold uppercase mb-1" style={{ color: "var(--accent-text)" }}>
                    {row.label}
                  </div>
                  <div className="text-xs font-mono break-all">{row.value}</div>
                </div>
                <button
                  onClick={() => copyVal(row.label, row.value)}
                  className="px-3 py-1.5 rounded-lg tz-input hover:opacity-90 text-xs font-semibold flex items-center gap-1.5 cursor-pointer shrink-0"
                >
                  {copiedKey === row.label ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-500" />
                      {t("common.copied")}
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      {t("common.copy")}
                    </>
                  )}
                </button>
              </div>
            ))}
          </div>

          <div className="p-4 rounded-2xl glass-panel space-y-2">
            <input
              type="text"
              value={expected}
              onChange={(e) => setExpected(e.target.value)}
              placeholder={t("hash.verifyInput")}
              className="w-full h-10 px-3 rounded-xl tz-input text-xs font-mono outline-none"
            />
            {normalizedExpected.length > 0 && (
              <div className={`flex items-center gap-2 text-xs font-bold ${isMatch ? "text-emerald-500" : "text-rose-500"}`}>
                {isMatch ? <ShieldCheck className="w-4 h-4" /> : <ShieldAlert className="w-4 h-4" />}
                {isMatch ? t("hash.match") : t("hash.mismatch")}
              </div>
            )}
          </div>
        </motion.div>
      )}

      {/* Compare Two Files */}
      <div className="p-5 rounded-2xl glass-panel space-y-3">
        <div className="text-sm font-bold flex items-center gap-2">
          <FileDiff className="w-4 h-4" style={{ color: "var(--accent)" }} />
          Compare Two Files (Byte-for-Byte BLAKE3)
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className="flex gap-2">
            <input
              readOnly
              value={fileA}
              placeholder="File A..."
              className="flex-1 h-9 px-3 rounded-xl tz-input text-xs font-mono outline-none"
            />
            <button onClick={() => pickCompareFile("a")} className="px-3 h-9 rounded-xl glass-panel text-xs font-semibold cursor-pointer">
              {t("common.browse")}
            </button>
          </div>
          <div className="flex gap-2">
            <input
              readOnly
              value={fileB}
              placeholder="File B..."
              className="flex-1 h-9 px-3 rounded-xl tz-input text-xs font-mono outline-none"
            />
            <button onClick={() => pickCompareFile("b")} className="px-3 h-9 rounded-xl glass-panel text-xs font-semibold cursor-pointer">
              {t("common.browse")}
            </button>
          </div>
        </div>
        <div className="flex items-center justify-between gap-3">
          {cmpResult ? (
            <div className={`text-xs font-bold flex items-center gap-2 ${cmpResult.identical ? "text-emerald-500" : "text-rose-500"}`}>
              {cmpResult.identical ? <ShieldCheck className="w-4 h-4" /> : <ShieldAlert className="w-4 h-4" />}
              {cmpResult.identical
                ? `Files are 100% IDENTICAL (${formatBytes(cmpResult.sizeA)}, ${cmpResult.elapsedMs} ms)`
                : `Files DIFFER (${formatBytes(cmpResult.sizeA)} vs ${formatBytes(cmpResult.sizeB)})`}
            </div>
          ) : (
            <span className="text-xs" style={{ color: "var(--text-muted)" }}>
              Pick two files to verify exact binary equality
            </span>
          )}
          <button
            disabled={!fileA || !fileB}
            onClick={runCompare}
            className="px-4 py-2 rounded-xl tz-accent-bg disabled:opacity-40 text-xs font-bold cursor-pointer"
          >
            Compare Now
          </button>
        </div>
      </div>
    </div>
  );
}
