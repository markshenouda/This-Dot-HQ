import { useState, type CSSProperties } from "react";
import { PRESETS, type PresetId } from "@shared/constants";
import { colorHex, OUTFIT_COLORS, type AvatarAppearance } from "@shared/avatar";

export function presetInitial(preset: PresetId): string {
  return (PRESETS.find((item) => item.id === preset)?.name ?? "?").slice(0, 1);
}

export function PresetPortrait({
  preset,
  className = "",
  alt = "",
  appearance,
  name,
}: {
  preset: PresetId;
  className?: string;
  alt?: string;
  appearance?: AvatarAppearance | null;
  name?: string;
}) {
  const [failed, setFailed] = useState(false);
  if (appearance) {
    return (
      <span className={`avatar-initial ${className}`} aria-hidden="true"
        style={{ "--avatar-color": colorHex(OUTFIT_COLORS[appearance.outfit].color) } as CSSProperties}>
        {name?.trim().slice(0, 1).toUpperCase() || "?"}
      </span>
    );
  }
  if (failed) {
    return (
      <span
        className={`portrait-fallback preset-${preset} ${className}`}
        aria-hidden="true"
      >
        {presetInitial(preset)}
      </span>
    );
  }
  return (
    <img
      className={`preset-portrait ${className}`}
      src={`/assets/portraits/player-${preset}.webp`}
      alt={alt}
      draggable={false}
      onError={() => setFailed(true)}
    />
  );
}
