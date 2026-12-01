import { useState } from "react";
import { PRESETS, type PresetId } from "@shared/constants";

export function presetInitial(preset: PresetId): string {
  return (PRESETS.find((item) => item.id === preset)?.name ?? "?").slice(0, 1);
}

export function PresetPortrait({
  preset,
  className = "",
  alt = "",
}: {
  preset: PresetId;
  className?: string;
  alt?: string;
}) {
  const [failed, setFailed] = useState(false);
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
      src={`/assets/characters/player-${preset}/portrait.png`}
      alt={alt}
      draggable={false}
      onError={() => setFailed(true)}
    />
  );
}
