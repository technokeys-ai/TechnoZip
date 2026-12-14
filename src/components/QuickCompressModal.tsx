import { AnimatePresence, motion } from "framer-motion";
import { FolderCheck, FolderInput, X, Zap } from "lucide-react";

export interface QuickCompressRequest {
  action: "quick-zst" | "quick-7z" | "quick-zip" | "compress-each";
  paths: string[];
  sameFolderPreview: string;
}

interface QuickCompressModalProps {
  request: QuickCompressRequest | null;
  onSameFolder: () => void;
  onChooseFolder: () => void;
  onClose: () => void;
}

export function QuickCompressModal({
  request,
  onSameFolder,
  onChooseFolder,
  onClose,
}: QuickCompressModalProps) {
  const fmtLabel =
    request?.action === "quick-zst"
      ? ".tar.zst (Zstd Fast)"
      : request?.action === "quick-7z"
        ? ".7z (High Ratio)"
        : request?.action === "quick-zip"
          ? ".zip (Universal)"
          : "Each Item Separately (.tar.zst)";

  return (
    <AnimatePresence>
      {request && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-6"
        >
          <motion.div
            initial={{ scale: 0.94, opacity: 0, y: 12 }}
            animate={{ scale: 1, opacity: 1, y: 0 }}
            exit={{ scale: 0.94, opacity: 0, y: 12 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl glass-panel shadow-2xl p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl tz-accent-bg flex items-center justify-center">
                  <Zap className="w-4 h-4 text-white" />
                </div>
                <div>
                  <h2 className="text-sm font-bold">Choose Output Destination</h2>
                  <p className="text-[11px]" style={{ color: "var(--text-muted)" }}>
                    {request.paths.length} item(s) • {fmtLabel}
                  </p>
                </div>
              </div>
              <button
                onClick={onClose}
                className="w-8 h-8 rounded-lg flex items-center justify-center hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 rounded-xl tz-input text-[11px] font-mono break-all">
              {request.sameFolderPreview}
            </div>

            <div className="grid grid-cols-1 gap-2.5">
              <button
                onClick={onSameFolder}
                className="w-full p-3.5 rounded-xl tz-accent-bg text-sm font-bold flex items-center justify-center gap-2 shadow-md hover:brightness-110 transition-all cursor-pointer"
              >
                <FolderCheck className="w-4 h-4" />
                Save in Same Folder
              </button>
              <button
                onClick={onChooseFolder}
                className="w-full p-3 rounded-xl glass-panel hover:opacity-90 text-sm font-semibold flex items-center justify-center gap-2 transition-all cursor-pointer"
              >
                <FolderInput className="w-4 h-4" style={{ color: "var(--accent)" }} />
                Choose Another Folder...
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
