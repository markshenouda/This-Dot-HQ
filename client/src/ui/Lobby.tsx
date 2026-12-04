import { lazy, Suspense, useEffect, useRef, useState, type FormEvent } from "react";
import { colorHex, HAIR_COLORS, HAIR_STYLES, OUTFIT_COLORS, SKIN_TONES, type AvatarAppearance } from "@shared/avatar";
import { useGame } from "../store";
import { SystemLogin } from "./SystemLogin";

const AvatarPreview = lazy(() =>
  import("./AvatarPreview").then((module) => ({ default: module.AvatarPreview })),
);

function randomKey<Key extends string>(choices: Record<Key, unknown>): Key {
  const keys = Object.keys(choices) as Key[];
  return keys[Math.floor(Math.random() * keys.length)];
}

function randomAvatar(): AvatarAppearance {
  return {
    skin: randomKey(SKIN_TONES),
    hairColor: randomKey(HAIR_COLORS),
    hairStyle: randomKey(HAIR_STYLES),
    outfit: randomKey(OUTFIT_COLORS),
    glasses: Math.random() < 0.35,
  };
}

function ColorChoices<Key extends string>({ label, options, value, onChange }: {
  label: string;
  options: Record<Key, { label: string; color: number }>;
  value: Key;
  onChange: (choice: Key) => void;
}) {
  return (
    <fieldset className="avatar-colors">
      <legend>{label}</legend>
      <div className="avatar-swatches">
        {(Object.keys(options) as Key[]).map((key) => (
          <button
            type="button"
            className="avatar-swatch"
            key={key}
            style={{ backgroundColor: colorHex(options[key].color) }}
            aria-label={options[key].label}
            aria-pressed={key === value}
            title={options[key].label}
            onClick={() => onChange(key)}
          />
        ))}
      </div>
    </fieldset>
  );
}

export function Lobby() {
  const join = useGame((state) => state.join);
  const connecting = useGame((state) => state.connecting);
  const error = useGame((state) => state.error);
  const dismissError = useGame((state) => state.dismissError);
  const bootPhase = useGame((state) => state.bootPhase);
  const powerOn = useGame((state) => state.powerOn);

  const [appearance, setAppearance] = useState<AvatarAppearance | null>(null);
  const [editing, setEditing] = useState(false);
  const [powerRequested, setPowerRequested] = useState(false);
  const [name, setName] = useState(() => localStorage.getItem("clockedIn.name") ?? "");
  const [localError, setLocalError] = useState<string | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (editing) heading.current?.focus({ preventScroll: true });
  }, [editing]);

  const choose = <Key extends keyof AvatarAppearance>(key: Key, value: AvatarAppearance[Key]) => {
    setAppearance((avatar) => avatar ? { ...avatar, [key]: value } : avatar);
  };

  const openEditor = () => {
    setAppearance((avatar) => avatar ?? randomAvatar());
    setEditing(true);
  };

  useEffect(() => {
    if (!powerRequested || bootPhase !== "ready") return;
    setAppearance((avatar) => avatar ?? randomAvatar());
    setEditing(true);
    setPowerRequested(false);
  }, [bootPhase, powerRequested]);

  const start = () => {
    if (bootPhase === "ready") openEditor();
    else {
      setPowerRequested(true);
      powerOn();
    }
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!appearance || connecting) return;
    const displayName = name.trim();
    if (displayName.length < 2) {
      setLocalError("Enter a name with at least two characters.");
      return;
    }
    setLocalError(null);
    localStorage.setItem("clockedIn.name", displayName);
    await join({ name: displayName, preset: "custom", appearance });
  };

  const joinLabel = "Join event";

  return (
    <div className={`lobby ${editing ? "is-avatar-editor" : "is-system-login"}`}>
      {editing && <div className="lobby-shade" aria-hidden="true" />}
      {editing && appearance ? (
        <main className="avatar-setup">
          <div className="retro-titlebar avatar-titlebar" aria-hidden="true">
            This Dot HQ — New participant
          </div>
          <section className="avatar-stage">
            <button className="secondary-button avatar-back" type="button" disabled={connecting} onClick={() => {
              setEditing(false);
              setLocalError(null);
              dismissError();
            }}>
              <span aria-hidden="true">←</span> Back
            </button>
            <Suspense fallback={<div className="avatar-preview" />}>
              <AvatarPreview appearance={appearance} />
            </Suspense>
            <button className="secondary-button avatar-randomize" type="button" disabled={connecting} onClick={() => setAppearance(randomAvatar())}>
              Randomize
            </button>
          </section>

          <form className="avatar-editor" onSubmit={submit}>
            <h1 ref={heading} tabIndex={-1}>Your avatar</h1>
            <label className="avatar-field">
              <span>Your name</span>
              <input
                value={name} onChange={(event) => { setName(event.target.value); setLocalError(null); }}
                placeholder="Enter your name" maxLength={18} autoComplete="nickname" disabled={connecting}
              />
            </label>
            <fieldset className="avatar-options" disabled={connecting}>
              <legend className="visually-hidden">Appearance</legend>
              <ColorChoices label="Skin tone" options={SKIN_TONES} value={appearance.skin} onChange={(value) => choose("skin", value)} />
              <label className="avatar-field">
                <span>Hair style</span>
                <select value={appearance.hairStyle} onChange={(event) => choose("hairStyle", event.target.value as AvatarAppearance["hairStyle"])}>
                  {Object.entries(HAIR_STYLES).map(([value, label]) => <option value={value} key={value}>{label}</option>)}
                </select>
              </label>
              <ColorChoices label="Hair color" options={HAIR_COLORS} value={appearance.hairColor} onChange={(value) => choose("hairColor", value)} />
              <ColorChoices label="Outfit color" options={OUTFIT_COLORS} value={appearance.outfit} onChange={(value) => choose("outfit", value)} />
              <label className="avatar-glasses"><input type="checkbox" checked={appearance.glasses} onChange={(event) => choose("glasses", event.target.checked)} /> Glasses</label>
            </fieldset>
            {(localError || error) && (
              <div className="form-error" role="alert">
                {localError ?? error}
                {error && <button type="button" aria-label="Dismiss error" onClick={dismissError}>×</button>}
              </div>
            )}
            <button className="primary-button avatar-submit" type="submit" disabled={connecting}>
              {connecting ? <><span className="spinner" aria-hidden="true" /> Joining…</> : joinLabel}
            </button>
          </form>
        </main>
      ) : (
        <SystemLogin onPower={start} />
      )}
    </div>
  );
}
