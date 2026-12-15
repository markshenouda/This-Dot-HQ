import { lazy, Suspense, useEffect, useRef, useState, type FormEvent } from "react";
import { ACCESSORIES, BODY_SHAPES, BOTTOM_COLORS, BOTTOM_STYLES, CHRISTMAS_SWEATERS, colorHex, FACIAL_HAIR_STYLES, HAIR_COLORS, HAIR_STYLES,
  HALLOWEEN_HATS, HALLOWEEN_TOPS, isHolidayTop, OUTFIT_COLORS, OUTFIT_STYLES, randomAppearance, readAppearance,
  SHOE_COLORS, SHOE_STYLES, SKIN_TONES, type AvatarAppearance, type BodyShape, type HolidayTop } from "@shared/avatar";
import type { EmployeeActivationProfile } from "@shared/protocol";
import { net } from "../game/net";
import { useGame } from "../store";
import { SystemLogin } from "./SystemLogin";

const AvatarPreview = lazy(() =>
  import("./AvatarPreview").then((module) => ({ default: module.AvatarPreview })),
);

const HOLIDAY_TOP_COLORS: Record<HolidayTop, AvatarAppearance["outfit"]> = {
  snowflakeSweater: "navy",
  reindeerSweater: "forest",
  candyCaneSweater: "burgundy",
  snowmanSweater: "teal",
  gingerbreadSweater: "plum",
  giftSweater: "blue",
  pumpkinSweater: "forest",
  skeletonShirt: "black",
  ghostHoodie: "plum",
  batSweater: "navy",
  spiderwebTee: "burgundy",
};

const HALLOWEEN_HAT_COLORS: Partial<Record<AvatarAppearance["accessory"], AvatarAppearance["outfit"]>> = {
  witchHat: "black",
  pumpkinBeanie: "rust",
  batCap: "navy",
};

const AVATAR_TABS = [
  { id: "look", label: "Look" },
  { id: "tops", label: "Tops" },
  { id: "bottoms", label: "Bottoms" },
  { id: "accessories", label: "Accessories" },
] as const;

const SHAPE_ICONS: Record<BodyShape, string> = {
  a: "M9 2Q12 5 15 2L21 4Q22 5 21 8L18 18V22H6V18L3 8Q2 5 3 4Z",
  b: "M9 2Q12 5 15 2L18 3Q20 4 20 6V20Q20 22 18 22H6Q4 22 4 20V6Q4 4 6 3Z",
  c: "M9 2Q12 5 15 2L21 3Q24 4 23 8L21 16V21Q21 22 20 22H4Q3 22 3 21V16L1 8Q0 4 3 3Z",
};

const firstNameOnly = (value: string) => value.trim().split(/\s+/)[0].slice(0, 18);

function migrateSavedNames(): void {
  const prefix = "clockedIn.employee.";
  for (const key of Object.keys(localStorage)) {
    if (!key.startsWith(prefix)) continue;
    try {
      const saved = JSON.parse(localStorage.getItem(key) ?? "null");
      if (!saved || typeof saved !== "object") continue;
      if (typeof saved.name === "string") saved.name = firstNameOnly(saved.name);
      const id = key.slice(prefix.length);
      const currentKey = prefix + (id.startsWith("guest-") ? id : id.split("-")[0]);
      if (currentKey === key || !localStorage.getItem(currentKey)) {
        localStorage.setItem(currentKey, JSON.stringify(saved));
      }
      if (currentKey !== key) localStorage.removeItem(key);
    } catch { /* Keep unreadable drafts untouched. */ }
  }
}

function savedEmployee(employee: EmployeeActivationProfile): { name: string; appearance: AvatarAppearance } {
  const currentPreset = readAppearance(employee.appearance) ?? employee.appearance;
  try {
    migrateSavedNames();
    const saved = JSON.parse(localStorage.getItem(`clockedIn.employee.${employee.id}`) ?? "null");
    const appearance = readAppearance(saved?.appearance);
    if (appearance) {
      // Refresh untouched defaults while retaining the employee's own choices.
      // Older saves predate the baseline, so use the prior published defaults.
      const previousPreset = readAppearance(saved.presetAppearance) ?? readAppearance({
        ...currentPreset,
        ...employee.previousAppearance,
      }) ?? currentPreset;
      const refreshed = { ...appearance };
      const refreshField = <Key extends keyof AvatarAppearance>(key: Key) => {
        if (appearance[key] === previousPreset[key]) refreshed[key] = currentPreset[key];
      };
      (Object.keys(currentPreset) as (keyof AvatarAppearance)[]).forEach(refreshField);
      return {
        name: typeof saved.name === "string" && firstNameOnly(saved.name).length >= 2
          ? firstNameOnly(saved.name) : employee.isGuest ? "" : employee.firstName,
        appearance: readAppearance(refreshed) ?? appearance,
      };
    }
  } catch { /* The prepared look remains available when storage is unavailable. */ }
  return { name: employee.isGuest ? "" : employee.firstName, appearance: { ...currentPreset } };
}

function StyleChoice<Key extends string>({ label, options, value, onChange, groups = [], wide }: {
  label: string; options: Record<Key, string>; value: Key; onChange: (value: Key) => void;
  groups?: readonly { label: string; options: Partial<Record<Key, string>> }[];
  wide?: boolean;
}) {
  const entries = Object.entries<string>(options);
  const option = ([key, name]: [string, string]) => <option value={key} key={key}>{name}</option>;
  return <label className={wide ? "avatar-field avatar-field-wide" : "avatar-field"}><span>{label}</span>
    <select value={value} onChange={(event) => onChange(event.target.value as Key)}>
      {entries.filter(([key]) => !groups.some((group) => Object.hasOwn(group.options, key))).map(option)}
      {groups.map((group) => <optgroup label={group.label} key={group.label}>
        {entries.filter(([key]) => Object.hasOwn(group.options, key)).map(option)}
      </optgroup>)}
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

export function Lobby({ restoringSession }: { restoringSession: boolean }) {
  const join = useGame((state) => state.join);
  const connecting = useGame((state) => state.connecting);
  const error = useGame((state) => state.error);
  const dismissError = useGame((state) => state.dismissError);
  const bootPhase = useGame((state) => state.bootPhase);
  const powerOn = useGame((state) => state.powerOn);
  const powerOff = useGame((state) => state.powerOff);

  const [employee, setEmployee] = useState<EmployeeActivationProfile | null>(null);
  const [appearance, setAppearance] = useState<AvatarAppearance | null>(null);
  const [category, setCategory] = useState<typeof AVATAR_TABS[number]["id"]>("look");
  const [editing, setEditing] = useState(false);
  const [powerRequested, setPowerRequested] = useState(false);
  const [name, setName] = useState("");
  const [activating, setActivating] = useState(false);
  const [activationError, setActivationError] = useState<string | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const nameInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (editing) heading.current?.focus({ preventScroll: true });
  }, [editing]);

  useEffect(() => {
    if (localError && category === "look") nameInput.current?.focus();
  }, [localError, category]);

  useEffect(() => {
    if (!employee || !appearance) return;
    try {
      localStorage.setItem(`clockedIn.employee.${employee.id}`, JSON.stringify({
        name: firstNameOnly(name), appearance, presetAppearance: employee.appearance,
      }));
    } catch { /* Customization still works without storage. */ }
  }, [employee, appearance, name]);

  const choose = <Key extends keyof AvatarAppearance>(key: Key, value: AvatarAppearance[Key]) => {
    setAppearance((avatar) => avatar ? { ...avatar, [key]: value } : avatar);
  };

  const chooseTop = (style: AvatarAppearance["outfitStyle"]) => {
    if (isHolidayTop(style)) {
      setAppearance((avatar) => avatar && {
        ...avatar, outfitStyle: style, outfit: HOLIDAY_TOP_COLORS[style], detailColor: style === "pumpkinSweater" ? "gold" : "cream",
      });
    } else {
      choose("outfitStyle", style);
    }
  };

  const chooseAccessory = (accessory: AvatarAppearance["accessory"]) => {
    const color = HALLOWEEN_HAT_COLORS[accessory];
    if (color) setAppearance((avatar) => avatar && { ...avatar, accessory, accessoryColor: color });
    else choose("accessory", accessory);
  };

  useEffect(() => {
    if (!powerRequested || !employee || bootPhase !== "ready") return;
    setEditing(true);
    setPowerRequested(false);
  }, [bootPhase, powerRequested, employee]);

  const start = async (activationCode: string) => {
    if (activating || connecting) return;
    setActivationError(null);
    dismissError();
    if (!activationCode.trim()) {
      setActivationError("Enter your access code.");
      return;
    }
    setActivating(true);
    try {
      const profile = await net.activate(activationCode);
      const saved = savedEmployee(profile);
      setEmployee(profile);
      setAppearance(saved.appearance);
      setName(saved.name);
      setLocalError(null);
      setCategory("look");
      if (bootPhase === "ready") setEditing(true);
      else {
        setPowerRequested(true);
        powerOn();
      }
    } catch (error) {
      setActivationError(error instanceof Error ? error.message : "Couldn’t check your access code. Please try again.");
    } finally {
      setActivating(false);
    }
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!employee || !appearance || connecting) return;
    const displayName = firstNameOnly(name);
    if (displayName.length < 2) {
      setCategory("look");
      setLocalError("Enter a first name with at least two characters.");
      return;
    }
    setLocalError(null);
    setName(displayName);
    await join({ employeeId: employee.id, name: displayName, preset: "custom", appearance });
  };

  const joinLabel = "Enter the office";

  return (
    <div className={`lobby ${editing ? "is-avatar-editor" : "is-office-entry"}`}>
      {editing && <div className="lobby-shade" aria-hidden="true" />}
      {editing && employee && appearance ? (
        <main className="avatar-setup">
          <header className="avatar-titlebar">
            <img src="/assets/branding/this-dot-hq-sign.svg" width="900" height="300" alt="This Dot HQ" />
            <span>{employee.isGuest ? "Welcome aboard" : "Employee record"}</span>
          </header>
          <section className="avatar-stage">
            <button className="secondary-button avatar-back" type="button" disabled={connecting} onClick={() => {
              setEditing(false);
              setPowerRequested(false);
              setLocalError(null);
              setActivationError(null);
              dismissError();
              powerOff();
            }}>
              <span aria-hidden="true">←</span> Back
            </button>
            <Suspense fallback={<div className="avatar-preview" />}>
              <AvatarPreview appearance={appearance} />
            </Suspense>
            <button className="secondary-button avatar-randomize" type="button" disabled={connecting}
              onClick={() => setAppearance(employee.isGuest ? randomAppearance() : { ...employee.appearance })}>
              {employee.isGuest ? "Randomize" : "Reset my look"}
            </button>
          </section>

          <form className="avatar-editor" onSubmit={submit}>
            <h1 ref={heading} tabIndex={-1}>Your avatar</h1>
            <div className="avatar-tabs" role="tablist" aria-label="Avatar customization">
              {AVATAR_TABS.map(({ id, label }, index) => <button type="button" role="tab"
                key={id} id={`avatar-tab-${id}`} aria-controls={`avatar-panel-${id}`}
                aria-selected={category === id} tabIndex={category === id ? 0 : -1} disabled={connecting}
                className="secondary-button" onClick={() => setCategory(id)} onKeyDown={(event) => {
                  if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
                  event.preventDefault();
                  const count = AVATAR_TABS.length;
                  const step = event.key === "ArrowRight" ? 1 : -1;
                  const nextIndex = event.key === "Home" ? 0 : event.key === "End" ? count - 1 : (index + step + count) % count;
                  const next = AVATAR_TABS[nextIndex].id;
                  setCategory(next);
                  document.getElementById(`avatar-tab-${next}`)?.focus();
                }}>{label}</button>)}
            </div>
            <fieldset className="avatar-customization" disabled={connecting}>
              <legend className="visually-hidden">Appearance</legend>
              <div className="avatar-options" id="avatar-panel-look" role="tabpanel" aria-labelledby="avatar-tab-look" hidden={category !== "look"}>
                <div className="avatar-basics avatar-field-wide">
                  <label className="avatar-field">
                    <span>Your first name</span>
                    <input ref={nameInput} value={name} onChange={(event) => { setName(event.target.value); setLocalError(null); }}
                      onBlur={() => setName((value) => firstNameOnly(value))} aria-invalid={localError ? true : undefined}
                      aria-describedby={localError ? "avatar-error" : undefined}
                      placeholder="First name" maxLength={18} autoComplete="given-name" />
                  </label>
                  <fieldset className="avatar-shapes">
                    <legend>Body shape</legend>
                    <div>
                      {(Object.keys(BODY_SHAPES) as BodyShape[]).map((shape) => (
                        <label key={shape}>
                          <input type="radio" name="bodyShape" value={shape} checked={appearance.bodyShape === shape}
                            onChange={() => choose("bodyShape", shape)} />
                          <svg viewBox="0 0 24 24" width="23" height="23" fill="currentColor" aria-hidden="true">
                            <path d={SHAPE_ICONS[shape]} />
                          </svg>
                          {BODY_SHAPES[shape]}
                        </label>
                      ))}
                    </div>
                  </fieldset>
                </div>
                <StyleChoice label="Hair style" options={HAIR_STYLES} value={appearance.hairStyle} onChange={(value) => choose("hairStyle", value)} />
                <StyleChoice label="Facial hair" options={FACIAL_HAIR_STYLES} value={appearance.facialHair ?? (appearance.mustache ? "mustache" : "none")} onChange={(value) => setAppearance((avatar) => avatar ? { ...avatar, facialHair: value, mustache: value === "mustache" } : avatar)} />
                <ColorChoices label="Skin tone" options={SKIN_TONES} value={appearance.skin} onChange={(value) => choose("skin", value)} />
                <ColorChoices label="Hair color" options={HAIR_COLORS} value={appearance.hairColor} onChange={(value) => choose("hairColor", value)} />
                <div className="avatar-details">
                  {(["glasses", "earrings"] as const).map((key) => <label key={key} className="avatar-glasses">
                    <input type="checkbox" checked={appearance[key]} onChange={(event) => choose(key, event.target.checked)} />
                    {{ glasses: "Glasses", earrings: "Earrings" }[key]}
                  </label>)}
                </div>
              </div>
              <div className="avatar-options" id="avatar-panel-tops" role="tabpanel" aria-labelledby="avatar-tab-tops" hidden={category !== "tops"}>
                <StyleChoice label="Top style" options={OUTFIT_STYLES} wide
                  groups={[{ label: "Christmas sweaters", options: CHRISTMAS_SWEATERS }, { label: "Halloween tops", options: HALLOWEEN_TOPS }]}
                  value={appearance.outfitStyle} onChange={chooseTop} />
                <ColorChoices label="Outfit color" options={OUTFIT_COLORS} value={appearance.outfit} onChange={(value) => choose("outfit", value)} />
                {appearance.outfitStyle !== "tee" && appearance.outfitStyle !== "sweater" && <ColorChoices
                  label={["jacket", "overshirt", "bomber"].includes(appearance.outfitStyle) ? "Inner layer color"
                    : isHolidayTop(appearance.outfitStyle) ? "Pattern color"
                    : ["graphicTee", "stripedTee"].includes(appearance.outfitStyle) ? "Print color" : "Detail color"}
                  options={OUTFIT_COLORS} value={appearance.detailColor ?? "cream"}
                  onChange={(value) => choose("detailColor", value)}
                />}
              </div>
              <div className="avatar-options" id="avatar-panel-bottoms" role="tabpanel" aria-labelledby="avatar-tab-bottoms" hidden={category !== "bottoms"}>
                <StyleChoice label="Bottoms" options={BOTTOM_STYLES} value={appearance.bottoms} onChange={(value) => choose("bottoms", value)} />
                <StyleChoice label="Footwear" options={SHOE_STYLES} value={appearance.shoeStyle ?? "loafers"} onChange={(value) => choose("shoeStyle", value)} />
                <ColorChoices label="Bottoms color" options={BOTTOM_COLORS} value={appearance.bottomColor} onChange={(value) => choose("bottomColor", value)} />
                <ColorChoices label="Shoe color" options={SHOE_COLORS} value={appearance.shoes} onChange={(value) => choose("shoes", value)} />
              </div>
              <div className="avatar-options" id="avatar-panel-accessories" role="tabpanel" aria-labelledby="avatar-tab-accessories" hidden={category !== "accessories"}>
                <StyleChoice label="Accessory" options={ACCESSORIES} value={appearance.accessory} onChange={chooseAccessory} wide
                  groups={[{ label: "Halloween hats", options: HALLOWEEN_HATS }]} />
                {appearance.accessory !== "none" && appearance.accessory !== "santaHat" && <ColorChoices label="Accessory color" options={OUTFIT_COLORS} value={appearance.accessoryColor ?? appearance.outfit} onChange={(value) => choose("accessoryColor", value)} />}
              </div>
            </fieldset>
            {(localError || error) && (
              <div className="form-error" id="avatar-error" role="alert">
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
        <SystemLogin onPower={start} checking={activating || connecting} restoringSession={restoringSession} activationError={activationError} />
      )}
    </div>
  );
}
