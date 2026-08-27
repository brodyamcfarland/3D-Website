import { useEffect } from "react";
import { TbAdjustmentsHorizontal, TbRotate, TbX } from "react-icons/tb";
import { player } from "../lib/player";
import { DEFAULT_SETTINGS, FOV_MAX, FOV_MIN, resetSettings, SENS_MAX, SENS_MIN, setSettings, useSettings } from "../lib/settings";

/**
 * View settings: field of view and mouse sensitivity. Desktop only — both are mouse-look concerns,
 * and the touch camera has its own tuned values (see Scene.tsx).
 *
 * Deliberately light: two sliders and a reset, applied live so you can see the change behind the
 * modal as you drag. Values persist per device and never reach the server.
 */

const Slider = ({
  label,
  value,
  min,
  max,
  step,
  format,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  format: (n: number) => string;
  onChange: (n: number) => void;
}) => (
  <label className="mb-4 block">
    <span className="mb-1.5 flex items-center justify-between">
      <span className="text-[10px] font-semibold uppercase tracking-widest text-gray-400">{label}</span>
      <span className="text-xs tabular-nums text-[#4ec2e2]">{format(value)}</span>
    </span>
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      onChange={(e) => onChange(Number(e.target.value))}
      onKeyDown={(e) => e.stopPropagation()}
      className="h-1.5 w-full cursor-pointer appearance-none rounded-full bg-white/15 accent-[#4ec2e2]"
    />
  </label>
);

const SettingsPanel = ({ onClose }: { onClose: () => void }) => {
  const settings = useSettings();

  // the panel owns the keyboard while it's open, same flag chat uses
  useEffect(() => {
    player.typing = true;
    document.exitPointerLock?.();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      player.typing = false;
      window.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  return (
    <div className="pointer-events-auto absolute inset-0 z-40 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm" onClick={onClose}>
      <div
        className="w-full max-w-xs rounded-2xl border border-white/10 bg-black/80 p-5 shadow-lg shadow-black/40 backdrop-blur-md"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between">
          <h2 className="flex items-center gap-2 font-semibold tracking-wide text-white">
            <TbAdjustmentsHorizontal className="text-[#4ec2e2]" size={18} /> Settings
          </h2>
          <button aria-label="Close" onClick={onClose} className="rounded-xl p-1.5 text-gray-300 hover:bg-white/10">
            <TbX size={18} />
          </button>
        </div>

        <Slider
          label="Field of View"
          value={settings.fov}
          min={FOV_MIN}
          max={FOV_MAX}
          step={1}
          format={(n) => `${Math.round(n)}°`}
          onChange={(fov) => setSettings({ fov })}
        />
        <Slider
          label="Mouse Sensitivity"
          value={settings.sensitivity}
          min={SENS_MIN}
          max={SENS_MAX}
          step={0.05}
          format={(n) => `${n.toFixed(2)}×`}
          onChange={(sensitivity) => setSettings({ sensitivity })}
        />

        <button
          onClick={resetSettings}
          disabled={settings.fov === DEFAULT_SETTINGS.fov && settings.sensitivity === DEFAULT_SETTINGS.sensitivity}
          className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-white/15 py-2 text-xs text-gray-300 transition enabled:hover:bg-white/10 disabled:opacity-30"
        >
          <TbRotate size={14} /> Reset to defaults
        </button>
        <p className="mt-2 text-center text-[10px] text-gray-500">Saved on this device · Esc to close</p>
      </div>
    </div>
  );
};

export default SettingsPanel;
