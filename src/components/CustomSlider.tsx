interface CustomSliderProps {
  min: number;
  max: number;
  value: number;
  onChange: (val: number) => void;
  disabled?: boolean;
}

export function CustomSlider({ min, max, value, onChange, disabled }: CustomSliderProps) {
  const clamped = Math.max(min, Math.min(max, value));
  const pct = max > min ? ((clamped - min) / (max - min)) * 100 : 0;

  return (
    <div className="relative h-7 flex items-center select-none group">
      {/* Background track */}
      <div
        className="w-full h-2 rounded-full overflow-hidden"
        style={{ backgroundColor: "var(--bg-elevated)", border: "1px solid var(--border-subtle)" }}
      >
        {/* Filled gradient bar */}
        <div
          className="h-full rounded-full transition-all duration-100"
          style={{
            width: `${pct}%`,
            background: "linear-gradient(90deg, var(--accent) 0%, var(--accent-2) 100%)",
            boxShadow: "0 0 12px var(--accent-soft)",
          }}
        />
      </div>

      {/* Glowing circular thumb */}
      <div
        className="pointer-events-none absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-4 h-4 rounded-full border-2 border-white shadow-md transition-transform duration-100 group-hover:scale-115"
        style={{
          left: `${pct}%`,
          background: "linear-gradient(135deg, var(--accent) 0%, var(--accent-2) 100%)",
          boxShadow: "0 0 0 3px var(--accent-soft)",
        }}
      />

      {/* Native invisible range input for full keyboard & pointer accessibility */}
      <input
        type="range"
        min={min}
        max={max}
        value={clamped}
        disabled={disabled}
        onChange={(e) => onChange(Number(e.target.value))}
        className="absolute inset-0 w-full h-full opacity-0 cursor-pointer disabled:cursor-not-allowed"
      />
    </div>
  );
}
