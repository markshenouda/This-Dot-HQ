import { lazy, Suspense, useEffect, useRef, useState, type FormEvent } from "react";
import { ACCESSORIES, BOTTOM_COLORS, BOTTOM_STYLES, colorHex, HAIR_COLORS, HAIR_STYLES,
  OUTFIT_COLORS, OUTFIT_STYLES, readAppearance, SHOE_COLORS, SKIN_TONES, type AvatarAppearance } from "@shared/avatar";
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
    outfitStyle: randomKey(OUTFIT_STYLES),
    bottoms: randomKey(BOTTOM_STYLES),
    bottomColor: randomKey(BOTTOM_COLORS),
    shoes: randomKey(SHOE_COLORS),
    accessory: Math.random() < 0.5 ? "none" : randomKey(ACCESSORIES),
    earrings: Math.random() < 0.3,
    mustache: Math.random() < 0.2,
  };
}

function savedAvatar(): AvatarAppearance | null {
  try {
    return readAppearance(JSON.parse(localStorage.getItem("clockedIn.appearance") ?? "null"));
  } catch {
    return null;
  }
}

function StyleChoice<Key extends string>({ label, options, value, onChange }: {
  label: string; options: Record<Key, string>; value: Key; onChange: (value: Key) => void;
}) {
  return <label className="avatar-field"><span>{label}</span>
    <select value={value} onChange={(event) => onChange(event.target.value as Key)}>
      {Object.entries<string>(options).map(([key, name]) => <option value={key} key={key}>{name}</option>)}
    </select>
  </label>;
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

  const [appearance, setAppearance] = useState<AvatarAppearance | null>(savedAvatar);
  const [category, setCategory] = useState<"look" | "wardrobe">("look");
  const [editing, setEditing] = useState(false);
  const [powerRequested, setPowerRequested] = useState(false);
  const [name, setName] = useState(() => localStorage.getItem("clockedIn.name") ?? "");
  const [localError, setLocalError] = useState<string | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (editing) heading.current?.focus({ preventScroll: true });
  }, [editing]);

  useEffect(() => {
    if (!appearance) return;
    try { localStorage.setItem("clockedIn.appearance", JSON.stringify(appearance)); } catch { /* Customization still works without storage. */ }
  }, [appearance]);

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

  const joinLabel = "Enter the office";

  return (
    <div className={`lobby ${editing ? "is-avatar-editor" : "is-office-entry"}`}>
      {editing && <div className="lobby-shade" aria-hidden="true" />}
      {editing && appearance ? (
        <main className="avatar-setup">
          <header className="avatar-titlebar">
            <img src="/assets/branding/this-dot-hq-sign.svg" width="900" height="300" alt="This Dot HQ" />
            <span>Employee record</span>
          </header>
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
            <fieldset className="avatar-customization" disabled={connecting}>
              <legend className="visually-hidden">Appearance</legend>
              <div className="avatar-tabs" role="tablist" aria-label="Avatar customization">
                {(["look", "wardrobe"] as const).map((tab) => <button type="button" role="tab"
                  key={tab} id={`avatar-tab-${tab}`} aria-controls={`avatar-panel-${tab}`}
                  aria-selected={category === tab} tabIndex={category === tab ? 0 : -1}
                  className="secondary-button" onClick={() => setCategory(tab)} onKeyDown={(event) => {
                    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
                    event.preventDefault();
                    const next = event.key === "Home" ? "look" : event.key === "End" ? "wardrobe" : tab === "look" ? "wardrobe" : "look";
                    setCategory(next);
                    document.getElementById(`avatar-tab-${next}`)?.focus();
                  }}>{tab === "look" ? "Look" : "Wardrobe"}</button>)}
              </div>
              <div className="avatar-options" id="avatar-panel-look" role="tabpanel" aria-labelledby="avatar-tab-look" hidden={category !== "look"}>
                <ColorChoices label="Skin tone" options={SKIN_TONES} value={appearance.skin} onChange={(value) => choose("skin", value)} />
                <StyleChoice label="Hair style" options={HAIR_STYLES} value={appearance.hairStyle} onChange={(value) => choose("hairStyle", value)} />
                <ColorChoices label="Hair color" options={HAIR_COLORS} value={appearance.hairColor} onChange={(value) => choose("hairColor", value)} />
                <div className="avatar-details">
                  {(["glasses", "earrings", "mustache"] as const).map((key) => <label key={key} className="avatar-glasses">
                    <input type="checkbox" checked={appearance[key]} onChange={(event) => choose(key, event.target.checked)} />
                    {{ glasses: "Glasses", earrings: "Earrings", mustache: "Mustache" }[key]}
                  </label>)}
                </div>
              </div>
              <div className="avatar-options" id="avatar-panel-wardrobe" role="tabpanel" aria-labelledby="avatar-tab-wardrobe" hidden={category !== "wardrobe"}>
                <StyleChoice label="Top style" options={OUTFIT_STYLES} value={appearance.outfitStyle} onChange={(value) => choose("outfitStyle", value)} />
                <StyleChoice label="Bottoms" options={BOTTOM_STYLES} value={appearance.bottoms} onChange={(value) => choose("bottoms", value)} />
                <ColorChoices label="Outfit color" options={OUTFIT_COLORS} value={appearance.outfit} onChange={(value) => choose("outfit", value)} />
                <ColorChoices label="Bottoms color" options={BOTTOM_COLORS} value={appearance.bottomColor} onChange={(value) => choose("bottomColor", value)} />
                <ColorChoices label="Shoe color" options={SHOE_COLORS} value={appearance.shoes} onChange={(value) => choose("shoes", value)} />
                <StyleChoice label="Accessory" options={ACCESSORIES} value={appearance.accessory} onChange={(value) => choose("accessory", value)} />
              </div>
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
