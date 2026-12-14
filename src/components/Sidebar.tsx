import { motion } from "framer-motion";
import {
  Archive,
  FolderOpen,
  Gauge,
  HardDrive,
  RefreshCw,
  Settings,
  ShieldCheck,
} from "lucide-react";
import { formatBytes, type NavTab } from "../types";

interface SidebarProps {
  active: NavTab;
  onSelect: (tab: NavTab) => void;
  totalSavedBytes: number;
  cpuCores: number;
  t: (k: string) => string;
}

const ITEMS: { id: NavTab; key: string; icon: typeof Archive }[] = [
  { id: "compress", key: "nav.compress", icon: Archive },
  { id: "explorer", key: "nav.explorer", icon: FolderOpen },
  { id: "convert", key: "nav.convert", icon: RefreshCw },
  { id: "hash", key: "nav.hash", icon: ShieldCheck },
  { id: "benchmark", key: "nav.benchmark", icon: Gauge },
  { id: "settings", key: "nav.settings", icon: Settings },
];

export function Sidebar({ active, onSelect, totalSavedBytes, cpuCores, t }: SidebarProps) {
  return (
    <aside
      style={{
        backgroundColor: "var(--bg-surface)",
        borderColor: "var(--border-subtle)",
      }}
      className="w-60 shrink-0 border-e flex flex-col justify-between p-3 select-none"
    >
      <nav className="space-y-1">
        {ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = active === item.id;
          return (
            <button
              key={item.id}
              onClick={() => onSelect(item.id)}
              className={`relative w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors cursor-pointer ${
                isActive
                  ? "text-white"
                  : "hover:bg-black/5 dark:hover:bg-white/10"
              }`}
              style={!isActive ? { color: "var(--text-secondary)" } : undefined}
            >
              {isActive && (
                <motion.div
                  layoutId="sidebar-active-pill"
                  transition={{ type: "spring", stiffness: 380, damping: 32 }}
                  className="absolute inset-0 rounded-xl tz-accent-bg shadow-lg"
                />
              )}
              <Icon className="w-4 h-4 relative z-10 shrink-0" />
              <span className="relative z-10 truncate">{t(item.key)}</span>
            </button>
          );
        })}
      </nav>

      {/* Bottom stats card */}
      <div
        className="p-3.5 rounded-2xl space-y-2 border"
        style={{
          backgroundColor: "var(--accent-soft)",
          borderColor: "var(--border-subtle)",
        }}
      >
        <div
          className="flex items-center gap-2 text-xs font-bold"
          style={{ color: "var(--accent-text)" }}
        >
          <HardDrive className="w-3.5 h-3.5" />
          <span>{t("settings.totalSaved")}</span>
        </div>
        <div className="text-xl font-bold tracking-tight">{formatBytes(totalSavedBytes)}</div>
        <div
          className="flex items-center justify-between text-[11px] pt-1.5 border-t"
          style={{ borderColor: "var(--border-subtle)", color: "var(--text-muted)" }}
        >
          <span>Rust Zstd + UnRAR</span>
          <span className="font-mono font-bold" style={{ color: "var(--accent-text)" }}>
            {cpuCores}T
          </span>
        </div>
      </div>
    </aside>
  );
}
