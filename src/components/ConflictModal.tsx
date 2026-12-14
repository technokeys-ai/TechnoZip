import { AnimatePresence, motion } from "framer-motion";
import { AlertTriangle, CopyPlus, Replace, SkipForward, X } from "lucide-react";
import type { ConflictCheckResult } from "../types";

export interface ConflictDialogState {
  mode: "compress" | "extract";
  info: ConflictCheckResult;
  onResolve: (choice: "overwrite" | "skip" | "rename" | "cancel") => void;
}

interface ConflictModalProps {
  dialog: ConflictDialogState | null;
}

export function ConflictModal({ dialog }: ConflictModalProps) {
  return (
    <AnimatePresence>
      {dialog && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={() => dialog.onResolve("cancel")}
          className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-6"
        >
          <motion.div
            initial={{ scale: 0.94, opacity: 0, y: 12 }}
            animate={{ scale: 1, opacity: 1, y: 0 }}
            exit={{ scale: 0.94, opacity: 0, y: 12 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl glass-panel shadow-2xl p-5 space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-amber-500/15 text-amber-500 flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-sm font-bold">
                    {dialog.mode === "compress"
                      ? "Archive Already Exists"
                      : `${dialog.info.conflictCount} File(s) Already Exist`}
                  </h2>
                  <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                    {dialog.mode === "compress"
                      ? "Choose whether to overwrite or save with a new name:"
                      : "Existing files were found in the destination folder:"}
                  </p>
                </div>
              </div>
              <button
                onClick={() => dialog.onResolve("cancel")}
                className="w-8 h-8 rounded-lg flex items-center justify-center hover:bg-black/10 dark:hover:bg-white/10 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {dialog.info.sampleNames.length > 0 && (
              <div className="p-3 rounded-xl tz-input text-[11px] font-mono space-y-1 max-h-28 overflow-auto">
                {dialog.info.sampleNames.map((n) => (
                  <div key={n} className="truncate">
                    • {n}
                  </div>
                ))}
                {dialog.info.conflictCount > dialog.info.sampleNames.length && (
                  <div style={{ color: "var(--text-muted)" }}>
                    + {dialog.info.conflictCount - dialog.info.sampleNames.length} more...
                  </div>
                )}
              </div>
            )}

            <div className="grid grid-cols-1 gap-2">
              <button
                onClick={() => dialog.onResolve("overwrite")}
                className="w-full px-4 py-2.5 rounded-xl bg-rose-500/15 text-rose-500 hover:bg-rose-500 hover:text-white text-xs font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <Replace className="w-4 h-4" />
                {dialog.mode === "compress" ? "Overwrite Existing File" : "Overwrite All"}
              </button>

              {dialog.mode === "extract" && (
                <button
                  onClick={() => dialog.onResolve("skip")}
                  className="w-full px-4 py-2.5 rounded-xl glass-panel hover:opacity-90 text-xs font-bold flex items-center justify-center gap-2 cursor-pointer"
                >
                  <SkipForward className="w-4 h-4" style={{ color: "var(--accent)" }} />
                  Skip Existing Files
                </button>
              )}

              <button
                onClick={() => dialog.onResolve("rename")}
                className="w-full px-4 py-2.5 rounded-xl tz-accent-bg text-xs font-bold flex items-center justify-center gap-2 hover:brightness-110 cursor-pointer"
              >
                <CopyPlus className="w-4 h-4" />
                <span className="truncate">
                  Auto-Rename ({dialog.info.suggestedPath.split(/[\\/]/).pop()})
                </span>
              </button>

              <button
                onClick={() => dialog.onResolve("cancel")}
                className="w-full py-2 rounded-xl text-xs font-semibold opacity-75 hover:opacity-100 cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
