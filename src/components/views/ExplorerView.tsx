import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import { motion } from "framer-motion";
import {
  ArrowUpDown,
  CheckSquare,
  ChevronRight,
  Eye,
  File,
  Folder,
  FolderOpen,
  FolderOutput,
  Home,
  Loader2,
  Lock,
  Search,
  ShieldCheck,
  Sparkles,
  Square,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { ConflictModal, type ConflictDialogState } from "../ConflictModal";
import {
  formatBytes,
  type ArchiveEntry,
  type ArchiveInfo,
  type ConflictCheckResult,
  type OperationResult,
  type PreviewResult,
} from "../../types";

interface ExplorerViewProps {
  initialArchive: string | null;
  onPreview: (p: PreviewResult) => void;
  onSuccess: (res: OperationResult) => void;
  onNotify: (msg: string, kind?: "success" | "error") => void;
  t: (k: string) => string;
}

type SortKey = "name" | "size" | "packed";

export function ExplorerView({
  initialArchive,
  onPreview,
  onSuccess,
  onNotify,
  t,
}: ExplorerViewProps) {
  const [archiveInfo, setArchiveInfo] = useState<ArchiveInfo | null>(null);
  const [search, setSearch] = useState("");
  const [currentDir, setCurrentDir] = useState("");
  const [sortBy, setSortBy] = useState<SortKey>("name");
  const [sortAsc, setSortAsc] = useState(true);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [previewLoadingPath, setPreviewLoadingPath] = useState<string | null>(null);
  const [visibleLimit, setVisibleLimit] = useState(200);
  const [conflictDialog, setConflictDialog] = useState<ConflictDialogState | null>(null);
  const busyRef = useRef(false);

  const loadArchive = async (path: string) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setLoading(true);
    setSelected(new Set());
    setCurrentDir("");
    setVisibleLimit(200);
    try {
      const info = await invoke<ArchiveInfo>("inspect_archive", { archivePath: path });
      setArchiveInfo(info);
    } catch (err) {
      onNotify(String(err), "error");
    } finally {
      setLoading(false);
      busyRef.current = false;
    }
  };

  useEffect(() => {
    if (initialArchive) loadArchive(initialArchive);
  }, [initialArchive]);

  const pickArchive = async () => {
    const file = await open({
      multiple: false,
      directory: false,
      filters: [
        {
          name: "Archives",
          extensions: [
            "zst", "tzst", "7z", "zip", "rar", "tar", "gz", "tgz", "xz", "bz2", "lz4", "br", "iso", "cab", "wim",
          ],
        },
      ],
    });
    if (file && !Array.isArray(file)) loadArchive(file);
  };

  // Build folder-aware list when not searching, or flat filtered list when searching
  const visibleRows = useMemo(() => {
    if (!archiveInfo) return [];
    const q = search.trim().toLowerCase();

    let rows: ArchiveEntry[];
    if (q) {
      rows = archiveInfo.entries.filter((e) => e.path.toLowerCase().includes(q));
    } else {
      const prefix = currentDir ? `${currentDir}/` : "";
      const folderMap = new Map<string, ArchiveEntry>();
      const files: ArchiveEntry[] = [];

      for (const e of archiveInfo.entries) {
        const clean = e.path.replace(/^\/+/, "").replace(/\/+$/, "");
        if (!clean) continue;
        if (prefix && !clean.startsWith(prefix)) continue;
        const rest = prefix ? clean.slice(prefix.length) : clean;
        if (!rest) continue;

        const slashIdx = rest.indexOf("/");
        if (slashIdx !== -1) {
          const folderName = rest.slice(0, slashIdx);
          const folderPath = prefix ? `${prefix}${folderName}` : folderName;
          if (!folderMap.has(folderPath)) {
            folderMap.set(folderPath, {
              path: folderPath,
              name: folderName,
              isDir: true,
              size: 0,
              compressedSize: 0,
              modified: "",
              method: "DIR",
              encrypted: false,
            });
          }
        } else if (e.isDir) {
          if (!folderMap.has(clean)) {
            folderMap.set(clean, { ...e, path: clean, name: rest, isDir: true });
          }
        } else {
          files.push({ ...e, name: rest });
        }
      }
      rows = [...Array.from(folderMap.values()), ...files];
    }

    return [...rows].sort((a, b) => {
      if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
      let cmp = 0;
      if (sortBy === "name") cmp = a.name.localeCompare(b.name);
      else if (sortBy === "size") cmp = a.size - b.size;
      else cmp = a.compressedSize - b.compressedSize;
      return sortAsc ? cmp : -cmp;
    });
  }, [archiveInfo, search, currentDir, sortBy, sortAsc]);

  const toggleSort = (key: SortKey) => {
    if (sortBy === key) setSortAsc((v) => !v);
    else {
      setSortBy(key);
      setSortAsc(key === "name");
    }
  };

  const toggleSelect = (p: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(p)) next.delete(p);
      else next.add(p);
      return next;
    });
  };

  const executeExtract = async (
    outDir: string,
    smartExtract: boolean,
    selectedEntries: string[],
    conflictMode: "overwrite" | "skip" | "rename"
  ) => {
    if (!archiveInfo) return;
    try {
      const res = await invoke<OperationResult>("extract_items", {
        options: {
          archivePath: archiveInfo.archivePath,
          outputDir: outDir,
          password: password.trim() || null,
          smartExtract,
          selectedEntries,
          conflictMode,
        },
      });
      onSuccess(res);
      onNotify(`${res.message} (${res.speedMbps.toFixed(1)} MB/s)`, "success");
    } catch (err) {
      onNotify(String(err), "error");
    }
  };

  const runExtract = async (mode: "smart" | "here" | "choose", onlySelected: boolean) => {
    if (!archiveInfo) return;
    let outDir: string;
    if (mode === "smart" || mode === "here") {
      const idx = Math.max(
        archiveInfo.archivePath.lastIndexOf("\\"),
        archiveInfo.archivePath.lastIndexOf("/")
      );
      outDir = idx > 0 ? archiveInfo.archivePath.slice(0, idx) : ".";
    } else {
      const chosen = await open({ directory: true, multiple: false });
      if (!chosen || Array.isArray(chosen)) return;
      outDir = chosen;
    }

    const sel = onlySelected ? Array.from(selected) : [];
    const smart = mode === "smart";
    try {
      const check = await invoke<ConflictCheckResult>("check_extract_conflicts", {
        archivePath: archiveInfo.archivePath,
        outputDir: outDir,
        smartExtract: smart,
        selectedEntries: sel,
      });
      if (check.hasConflicts) {
        setConflictDialog({
          mode: "extract",
          info: check,
          onResolve: (choice) => {
            setConflictDialog(null);
            if (choice !== "cancel") executeExtract(outDir, smart, sel, choice);
          },
        });
        return;
      }
    } catch {}
    executeExtract(outDir, smart, sel, "overwrite");
  };

  const runVerify = async () => {
    if (!archiveInfo) return;
    try {
      const msg = await invoke<string>("test_archive", {
        archivePath: archiveInfo.archivePath,
        password: password.trim() || null,
      });
      onNotify(msg, "success");
    } catch (err) {
      onNotify(String(err), "error");
    }
  };

  const handlePreview = async (entryPath: string) => {
    if (!archiveInfo || busyRef.current) return;
    busyRef.current = true;
    setPreviewLoadingPath(entryPath);
    try {
      const res = await invoke<PreviewResult>("preview_entry", {
        archivePath: archiveInfo.archivePath,
        entryPath,
        password: password.trim() || null,
      });
      onPreview(res);
    } catch (err) {
      onNotify(String(err), "error");
    } finally {
      setPreviewLoadingPath(null);
      busyRef.current = false;
    }
  };

  const breadcrumbs = currentDir ? currentDir.split("/") : [];

  return (
    <div className="space-y-4 h-full flex flex-col">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">{t("explorer.title")}</h1>
          <p className="text-sm" style={{ color: "var(--text-muted)" }}>
            {t("explorer.subtitle")}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={pickArchive}
            className="px-3.5 py-2 rounded-xl tz-accent-bg text-xs font-semibold flex items-center gap-1.5 shadow-md cursor-pointer"
          >
            <FolderOpen className="w-4 h-4" />
            {t("explorer.openArchive")}
          </button>
          {archiveInfo && (
            <>
              <button
                onClick={() => runExtract("smart", false)}
                className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:brightness-110 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                {t("explorer.smartExtract")}
              </button>
              <button
                onClick={() => runExtract("here", false)}
                className="px-3 py-2 rounded-xl glass-panel text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                {t("explorer.extractHere")}
              </button>
              <button
                onClick={() => runExtract("choose", false)}
                className="px-3 py-2 rounded-xl glass-panel text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <FolderOutput className="w-3.5 h-3.5" style={{ color: "var(--accent)" }} />
                Extract to...
              </button>
              {selected.size > 0 && (
                <button
                  onClick={() => runExtract("choose", true)}
                  className="px-3.5 py-2 rounded-xl tz-accent-bg text-xs font-semibold cursor-pointer"
                >
                  {t("explorer.extractSelected")} ({selected.size})
                </button>
              )}
              <button
                onClick={runVerify}
                className="px-3 py-2 rounded-xl glass-panel text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
                {t("explorer.verify")}
              </button>
            </>
          )}
        </div>
      </div>

      {!archiveInfo ? (
        <div
          onClick={pickArchive}
          className="flex-1 min-h-[340px] rounded-2xl glass-panel border-2 border-dashed flex flex-col items-center justify-center text-center p-8 cursor-pointer transition-colors"
          style={{ borderColor: "var(--border-subtle)" }}
        >
          <div className="w-16 h-16 rounded-2xl tz-accent-soft flex items-center justify-center mb-3">
            <FolderOpen className="w-8 h-8" />
          </div>
          <p className="text-base font-semibold mb-1">
            {loading ? t("common.running") : t("explorer.noArchive")}
          </p>
          <p className="text-xs max-w-md" style={{ color: "var(--text-muted)" }}>
            {t("explorer.supports")}
          </p>
        </div>
      ) : (
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          className="flex-1 flex flex-col min-h-0 gap-3"
        >
          {/* Meta, Breadcrumbs & Search */}
          <div className="p-3.5 rounded-2xl glass-panel space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2.5 text-xs">
                <span className="px-2.5 py-1 rounded-lg tz-accent-soft font-bold uppercase">
                  {archiveInfo.format}
                </span>
                <span className="font-mono font-semibold truncate max-w-xs" title={archiveInfo.archivePath}>
                  {archiveInfo.archivePath.split(/[\\/]/).pop()}
                </span>
                <span style={{ color: "var(--text-muted)" }}>
                  {archiveInfo.entryCount} items • {formatBytes(archiveInfo.fileSize)} →{" "}
                  {formatBytes(archiveInfo.totalUncompressed)} • {archiveInfo.engineUsed}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 opacity-60 absolute start-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder={t("explorer.search")}
                    className="h-8 ps-8 pe-3 rounded-lg tz-input text-xs outline-none w-48"
                  />
                </div>
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={t("common.password")}
                  className="h-8 px-2.5 rounded-lg tz-input text-xs outline-none w-36"
                />
              </div>
            </div>

            {/* Breadcrumbs */}
            {!search && (
              <div className="flex items-center gap-1 text-xs font-mono pt-1 border-t overflow-x-auto" style={{ borderColor: "var(--border-subtle)" }}>
                <button
                  onClick={() => setCurrentDir("")}
                  className="px-2 py-0.5 rounded-md hover:bg-black/5 dark:hover:bg-white/10 flex items-center gap-1 cursor-pointer font-semibold"
                >
                  <Home className="w-3.5 h-3.5" style={{ color: "var(--accent)" }} />
                  Root
                </button>
                {breadcrumbs.map((seg, idx) => {
                  const target = breadcrumbs.slice(0, idx + 1).join("/");
                  return (
                    <div key={target} className="flex items-center gap-1">
                      <ChevronRight className="w-3.5 h-3.5 opacity-50" />
                      <button
                        onClick={() => setCurrentDir(target)}
                        className="px-2 py-0.5 rounded-md hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                      >
                        {seg}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* File Table */}
          <div className="flex-1 min-h-0 rounded-2xl glass-panel overflow-auto">
            <table className="w-full text-xs text-start">
              <thead
                className="sticky top-0 border-b z-10"
                style={{
                  backgroundColor: "var(--bg-elevated)",
                  borderColor: "var(--border-subtle)",
                  color: "var(--text-muted)",
                }}
              >
                <tr>
                  <th className="py-2.5 px-3 w-8"></th>
                  <th className="py-2.5 px-3 text-start">
                    <button onClick={() => toggleSort("name")} className="inline-flex items-center gap-1 cursor-pointer font-semibold">
                      {t("explorer.name")} <ArrowUpDown className="w-3 h-3 opacity-60" />
                    </button>
                  </th>
                  <th className="py-2.5 px-3 text-end">
                    <button onClick={() => toggleSort("size")} className="inline-flex items-center gap-1 cursor-pointer font-semibold">
                      {t("explorer.size")} <ArrowUpDown className="w-3 h-3 opacity-60" />
                    </button>
                  </th>
                  <th className="py-2.5 px-3 text-end">
                    <button onClick={() => toggleSort("packed")} className="inline-flex items-center gap-1 cursor-pointer font-semibold">
                      {t("explorer.packed")} <ArrowUpDown className="w-3 h-3 opacity-60" />
                    </button>
                  </th>
                  <th className="py-2.5 px-3 text-center">{t("explorer.method")}</th>
                  <th className="py-2.5 px-3 text-end">{t("explorer.preview")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-500/10">
                {visibleRows.slice(0, visibleLimit).map((entry) => {
                  const isChecked = selected.has(entry.path);
                  const isPreviewing = previewLoadingPath === entry.path;
                  return (
                    <tr
                      key={entry.path}
                      onDoubleClick={() => {
                        if (entry.isDir && !search) {
                          setCurrentDir(entry.path);
                          setVisibleLimit(200);
                        } else if (!entry.isDir) {
                          handlePreview(entry.path);
                        }
                      }}
                      className="hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
                    >
                      <td className="py-2 px-3">
                        {!entry.isDir && (
                          <button
                            onClick={() => toggleSelect(entry.path)}
                            className="cursor-pointer opacity-75 hover:opacity-100"
                          >
                            {isChecked ? (
                              <CheckSquare className="w-4 h-4" style={{ color: "var(--accent)" }} />
                            ) : (
                              <Square className="w-4 h-4" />
                            )}
                          </button>
                        )}
                      </td>
                      <td className="py-2 px-3 font-mono">
                        <div className="flex items-center gap-2">
                          {entry.isDir ? (
                            <button
                              onClick={() => {
                                if (!search) {
                                  setCurrentDir(entry.path);
                                  setVisibleLimit(200);
                                }
                              }}
                              className="flex items-center gap-2 font-semibold hover:underline cursor-pointer"
                            >
                              <Folder className="w-4 h-4 text-amber-500 shrink-0" />
                              <span className="truncate max-w-md">{search ? entry.path : entry.name}</span>
                            </button>
                          ) : (
                            <>
                              <File className="w-4 h-4 opacity-60 shrink-0" />
                              <span className="truncate max-w-md">{search ? entry.path : entry.name}</span>
                              {entry.encrypted && <Lock className="w-3 h-3 text-rose-500 shrink-0" />}
                            </>
                          )}
                        </div>
                      </td>
                      <td className="py-2 px-3 text-end font-mono" style={{ color: "var(--text-secondary)" }}>
                        {entry.isDir ? "—" : formatBytes(entry.size)}
                      </td>
                      <td className="py-2 px-3 text-end font-mono" style={{ color: "var(--text-muted)" }}>
                        {entry.compressedSize > 0 ? formatBytes(entry.compressedSize) : "—"}
                      </td>
                      <td className="py-2 px-3 text-center">
                        <span className="px-1.5 py-0.5 rounded tz-input text-[10px] font-mono">
                          {entry.method || archiveInfo.format}
                        </span>
                      </td>
                      <td className="py-2 px-3 text-end">
                        {!entry.isDir && (
                          <button
                            disabled={Boolean(previewLoadingPath)}
                            onClick={() => handlePreview(entry.path)}
                            className="px-2 py-1 rounded-lg tz-accent-soft text-xs font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                          >
                            {isPreviewing ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              <Eye className="w-3 h-3" />
                            )}
                            <span>{t("explorer.preview")}</span>
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {visibleRows.length > visibleLimit && (
              <div className="p-3 flex justify-center border-t" style={{ borderColor: "var(--border-subtle)" }}>
                <button
                  onClick={() => setVisibleLimit((n) => n + 300)}
                  className="px-4 py-1.5 rounded-xl tz-accent-soft text-xs font-semibold cursor-pointer"
                >
                  Load more ({visibleRows.length - visibleLimit} remaining)
                </button>
              </div>
            )}
          </div>
        </motion.div>
      )}
      <ConflictModal dialog={conflictDialog} />
    </div>
  );
}
