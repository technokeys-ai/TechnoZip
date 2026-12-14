import { getCurrentWindow } from "@tauri-apps/api/window";
import { motion } from "framer-motion";
import { FolderArchive, Globe, Minus, Moon, Sun, X } from "lucide-react";
import { useEffect, useState } from "react";
import { LANGUAGES } from "../i18n";
import type { LangCode, ThemeMode } from "../types";

interface TitleBarProps {
  theme: ThemeMode;
  onToggleTheme: () => void;
  lang: LangCode;
  onChangeLang: (l: LangCode) => void;
  t: (k: string) => string;
}

export function TitleBar({ theme, onToggleTheme, lang, onChangeLang, t }: TitleBarProps) {
  const [langOpen, setLangOpen] = useState(false);
  const [isMaximized, setIsMaximized] = useState(false);

  useEffect(() => {
    let unlisten: (() => void) | null = null;
    try {
      const win = getCurrentWindow();
      win.isMaximized().then(setIsMaximized).catch(() => {});
      win
        .onResized(() => {
          win.isMaximized().then(setIsMaximized).catch(() => {});
        })
        .then((fn) => {
          unlisten = fn;
        })
        .catch(() => {});
    } catch {}
    return () => {
      if (unlisten) unlisten();
    };
  }, []);

  const handleMin = () => {
    try {
      getCurrentWindow().minimize();
    } catch {}
  };
  const handleMax = async () => {
    try {
      const win = getCurrentWindow();
      await win.toggleMaximize();
      setIsMaximized(await win.isMaximized());
    } catch {}
  };
  const handleClose = () => {
    try {
      getCurrentWindow().close();
    } catch {}
  };

  return (
    <header
      data-tauri-drag-region
      onDoubleClick={handleMax}
      style={{
        backgroundColor: "var(--bg-surface)",
        borderColor: "var(--border-subtle)",
      }}
      className="h-12 px-4 flex items-center justify-between select-none border-b z-30 shrink-0"
    >
      {/* Brand — Clear Archive Folder Emblem */}
      <div data-tauri-drag-region className="flex items-center gap-2.5 pointer-events-none">
        <div
          className="w-7 h-7 rounded-lg tz-accent-bg flex items-center justify-center shadow-md"
          style={{ boxShadow: "0 2px 10px var(--accent-soft)" }}
        >
          <FolderArchive className="w-4 h-4 text-white" strokeWidth={2.2} />
        </div>
        <div className="flex items-baseline gap-2">
          <span className="font-bold tracking-tight text-sm">{t("app.name")}</span>
          <span className="text-[11px] font-semibold px-1.5 py-0.5 rounded tz-accent-soft">
            by TechnoKeys
          </span>
        </div>
      </div>

      {/* Controls */}
      <div className="flex items-center gap-1" onDoubleClick={(e) => e.stopPropagation()}>
        {/* Language selector */}
        <div className="relative">
          <button
            onClick={() => setLangOpen((v) => !v)}
            className="h-8 px-2.5 rounded-lg flex items-center gap-1.5 text-xs font-semibold hover:bg-black/5 dark:hover:bg-white/10 transition-colors cursor-pointer"
            title={t("settings.language")}
          >
            <Globe className="w-3.5 h-3.5" style={{ color: "var(--accent)" }} />
            <span className="uppercase">{lang}</span>
          </button>
          {langOpen && (
            <motion.div
              initial={{ opacity: 0, y: -6, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              className="absolute end-0 mt-1.5 w-44 rounded-xl glass-panel shadow-2xl py-1.5 z-50"
            >
              {LANGUAGES.map((l) => (
                <button
                  key={l.code}
                  onClick={() => {
                    onChangeLang(l.code);
                    setLangOpen(false);
                  }}
                  className={`w-full px-3 py-1.5 text-xs flex items-center justify-between hover:bg-black/5 dark:hover:bg-white/10 transition-colors cursor-pointer ${
                    lang === l.code ? "font-bold tz-accent-soft" : ""
                  }`}
                >
                  <span>{l.native}</span>
                  <span className="text-[10px] opacity-70 uppercase">{l.code}</span>
                </button>
              ))}
            </motion.div>
          )}
        </div>

        {/* Theme toggle */}
        <motion.button
          whileTap={{ scale: 0.9, rotate: 18 }}
          onClick={onToggleTheme}
          className="w-8 h-8 rounded-lg flex items-center justify-center hover:bg-black/5 dark:hover:bg-white/10 transition-colors cursor-pointer"
          title={theme === "dark" ? t("settings.light") : t("settings.dark")}
        >
          {theme === "dark" ? (
            <Sun className="w-4 h-4 text-amber-400" />
          ) : (
            <Moon className="w-4 h-4" style={{ color: "var(--accent)" }} />
          )}
        </motion.button>

        <div className="w-px h-4 bg-slate-400/30 mx-1" />

        {/* Window buttons */}
        <button
          onClick={handleMin}
          title="Minimize"
          className="w-8 h-8 rounded-lg flex items-center justify-center hover:bg-black/5 dark:hover:bg-white/10 transition-colors cursor-pointer"
        >
          <Minus className="w-4 h-4" />
        </button>

        {/* Dynamic Maximize / Restore Down button */}
        <button
          onClick={handleMax}
          title={isMaximized ? "Restore Down" : "Maximize"}
          className="w-8 h-8 rounded-lg flex items-center justify-center hover:bg-black/5 dark:hover:bg-white/10 transition-colors cursor-pointer"
        >
          {isMaximized ? (
            <svg width="13" height="13" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.4">
              <rect x="2" y="4" width="8" height="8" rx="1.4" />
              <path d="M4.5 4V2.8A1.3 1.3 0 0 1 5.8 1.5H11.2A1.3 1.3 0 0 1 12.5 2.8V8.2A1.3 1.3 0 0 1 11.2 9.5H10" />
            </svg>
          ) : (
            <svg width="13" height="13" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.4">
              <rect x="2" y="2" width="10" height="10" rx="1.6" />
            </svg>
          )}
        </button>

        <button
          onClick={handleClose}
          title="Close"
          className="w-8 h-8 rounded-lg flex items-center justify-center hover:bg-rose-500 hover:text-white transition-colors cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </header>
  );
}
