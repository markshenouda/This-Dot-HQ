import { lazy, Suspense, useEffect, useRef, useState, type FormEvent } from "react";
import { colorHex, HAIR_COLORS, HAIR_STYLES, OUTFIT_COLORS, SKIN_TONES, type AvatarAppearance } from "@shared/avatar";
import type { JoinMode } from "../game/net";
import { useGame } from "../store";

const AvatarPreview = lazy(() =>
  import("./AvatarPreview").then((module) => ({ default: module.AvatarPreview })),
);

const ROOM_OPTIONS = {
  public: "Public office",
  private: "Private office",
  offsite: "Host an offsite",
  code: "Join with an invite code",
} as const satisfies Record<JoinMode, string>;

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

  const query = new URLSearchParams(window.location.search);
  const linkedRoom = query.get("room") ?? "";
  const offsiteInvite = Boolean(linkedRoom) && query.has("offsite");
  const [appearance, setAppearance] = useState<AvatarAppearance | null>(null);
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(() => localStorage.getItem("clockedIn.name") ?? "");
  const [mode, setMode] = useState<JoinMode>(linkedRoom ? "code" : "public");
  const [code, setCode] = useState(linkedRoom);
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

  const openOffsite = () => {
    setMode("offsite");
    setLocalError(null);
    dismissError();
    openEditor();
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!appearance || connecting) return;
    const displayName = name.trim();
    if (displayName.length < 2) {
      setLocalError("Enter a name with at least two characters.");
      return;
    }
    const inviteCode = code.trim();
    if (mode === "code" && !inviteCode) {
      setLocalError("Enter an invite code.");
      return;
    }
    setLocalError(null);
    localStorage.setItem("clockedIn.name", displayName);
    await join(mode, { name: displayName, preset: "custom", appearance }, inviteCode);
  };

  const joinLabel = mode === "offsite" ? "Host offsite"
    : mode === "private" ? "Start private office"
    : mode === "code" && offsiteInvite && code.trim() === linkedRoom ? "Join offsite" : "Join office";

  return (
    <div className={`lobby${editing ? " is-avatar-editor" : ""}`}>
      <div className="lobby-shade" aria-hidden="true" />
      {editing && appearance ? (
        <main className="avatar-setup">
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
            <label className="avatar-field room-field">
              <span>Room</span>
              <select value={mode} onChange={(event) => { setMode(event.target.value as JoinMode); setLocalError(null); dismissError(); }} disabled={connecting}>
                {Object.entries(ROOM_OPTIONS).map(([value, label]) => <option value={value} key={value}>{label}</option>)}
              </select>
            </label>
            {mode === "offsite" && (
              <p className="avatar-room-note">A 15-minute slot: teams of six play three hosted games while everyone follows along in the office.</p>
            )}
            {mode === "private" && (
              <p className="avatar-room-note">Your own office for up to 12 coworkers. Share the invite link from the game menu.</p>
            )}
            {mode === "code" && (
              <label className="avatar-field">
                <span>Invite code</span>
                <input value={code} onChange={(event) => { setCode(event.target.value); setLocalError(null); }}
                  placeholder="Paste an invite code" maxLength={48} spellCheck={false} autoCapitalize="none" disabled={connecting} />
              </label>
            )}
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
        <main className="welcome-screen">
          <h1>This Dot <span>HQ</span></h1>
          <div className="welcome-actions">
            <button className="primary-button welcome-join" type="button" onClick={openEditor}>Join</button>
            <a className="welcome-offsite" href="#host-offsite" onClick={(event) => {
              event.preventDefault();
              openOffsite();
            }}>
              Host a team offsite <span aria-hidden="true">→</span>
            </a>
            <p className="welcome-note">15-minute team games for up to 30 coworkers.</p>
          </div>
        </main>
      )}
    </div>
  );
}
