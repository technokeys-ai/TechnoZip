import { AnimatePresence, motion } from "framer-motion";
import { FileCode2, FileText, Film, Image as ImageIcon, Music, X } from "lucide-react";
import { formatBytes, type PreviewResult } from "../types";

interface PreviewModalProps {
  preview: PreviewResult | null;
  onClose: () => void;
  t: (k: string) => string;
}

export function PreviewModal({ preview, onClose, t }: PreviewModalProps) {
  const dataUrl = preview ? `data:${preview.mime};base64,${preview.content}` : "";

  return (
    <AnimatePresence>
      {preview && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-6"
        >
          <motion.div
            initial={{ scale: 0.94, opacity: 0, y: 12 }}
            animate={{ scale: 1, opacity: 1, y: 0 }}
            exit={{ scale: 0.94, opacity: 0, y: 12 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-5xl max-h-[88vh] rounded-2xl glass-panel shadow-2xl flex flex-col overflow-hidden"
          >
            <div
              className="px-5 py-3.5 border-b flex items-center justify-between"
              style={{ borderColor: "var(--border-subtle)" }}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                {preview.kind === "image" ? (
                  <ImageIcon className="w-4 h-4 text-cyan-500 shrink-0" />
                ) : preview.kind === "pdf" ? (
                  <FileText className="w-4 h-4 text-rose-500 shrink-0" />
                ) : preview.kind === "audio" ? (
                  <Music className="w-4 h-4 text-emerald-500 shrink-0" />
                ) : preview.kind === "video" ? (
                  <Film className="w-4 h-4 text-amber-500 shrink-0" />
                ) : (
                  <FileCode2 className="w-4 h-4 shrink-0" style={{ color: "var(--accent)" }} />
                )}
                <span className="text-sm font-semibold truncate">{preview.entryPath}</span>
                <span className="text-xs px-2 py-0.5 rounded tz-input shrink-0 font-mono">
                  {formatBytes(preview.size)}
                </span>
                {preview.truncated && (
                  <span className="text-[11px] text-amber-500 shrink-0">(truncated preview)</span>
                )}
              </div>
              <button
                onClick={onClose}
                className="w-8 h-8 rounded-lg flex items-center justify-center hover:bg-black/10 dark:hover:bg-white/10 transition-colors cursor-pointer"
                title={t("common.close")}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-auto flex-1" style={{ backgroundColor: "var(--bg-canvas)" }}>
              {preview.kind === "image" ? (
                <div className="flex items-center justify-center min-h-[300px]">
                  <img
                    src={dataUrl}
                    alt={preview.entryPath}
                    className="max-w-full max-h-[72vh] rounded-xl shadow-lg object-contain"
                  />
                </div>
              ) : preview.kind === "pdf" ? (
                <iframe
                  src={dataUrl}
                  title={preview.entryPath}
                  className="w-full h-[72vh] rounded-xl border-0 bg-white"
                />
              ) : preview.kind === "audio" ? (
                <div className="flex items-center justify-center py-16">
                  <audio controls src={dataUrl} className="w-full max-w-lg" />
                </div>
              ) : preview.kind === "video" ? (
                <div className="flex items-center justify-center">
                  <video controls src={dataUrl} className="max-w-full max-h-[70vh] rounded-xl shadow-lg" />
                </div>
              ) : (
                <pre className="text-xs font-mono leading-relaxed whitespace-pre-wrap break-all">
                  {preview.content}
                </pre>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
