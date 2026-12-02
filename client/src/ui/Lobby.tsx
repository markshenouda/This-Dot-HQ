import { useMemo, useState, type FormEvent } from "react";
import { PRESETS, type PresetId } from "@shared/constants";
import { useGame } from "../store";
import { CheckIcon, ChatIcon, SparklesIcon } from "./icons";
import { PresetPortrait } from "./Portrait";

function roomFromUrl(): string {
  if (typeof window === "undefined") return "";
  return new URLSearchParams(window.location.search).get("room") ?? "";
}

export function Lobby() {
  const join = useGame((state) => state.join);
  const connecting = useGame((state) => state.connecting);
  const error = useGame((state) => state.error);
  const dismissError = useGame((state) => state.dismissError);

  const linkedRoom = useMemo(roomFromUrl, []);
  const [name, setName] = useState(
    () => localStorage.getItem("clockedIn.name") ?? "",
  );
  const [preset, setPreset] = useState<PresetId>("manager");
  const [code, setCode] = useState(linkedRoom);
  const [codeOpen, setCodeOpen] = useState(Boolean(linkedRoom));
  const [localError, setLocalError] = useState<string | null>(null);

  const busy = connecting;

  const validate = (): boolean => {
    if (name.trim().length < 2) {
      setLocalError("Give the office a name with at least two characters.");
      return false;
    }
    setLocalError(null);
    return true;
  };

  const remember = () => {
    localStorage.setItem("clockedIn.name", name.trim());
  };

  const clockIn = async (event?: FormEvent) => {
    event?.preventDefault();
    if (!validate()) return;
    remember();
    const trimmed = code.trim();
    if (trimmed) {
      await join("code", name.trim(), preset, trimmed);
    } else {
      await join("public", name.trim(), preset);
    }
  };

  const startPrivate = async () => {
    if (!validate()) return;
    remember();
    await join("private", name.trim(), preset);
  };

  const joinMainOffice = () => {
    const url = new URL(window.location.href);
    url.searchParams.delete("room");
    window.history.replaceState({}, "", `${url.pathname}${url.search}${url.hash}`);
    setCode("");
    setCodeOpen(false);
    dismissError();
  };

  const toggleCode = () => {
    setCodeOpen((open) => !open);
    setLocalError(null);
  };

  return (
    <div className="lobby">
      <div className="lobby-shade" />
      <div className="lobby-grain" />

      <header className="lobby-topbar">
        <div className="brand-lockup">
          <span className="brand-dot" />
          <span>CLOCKED IN</span>
        </div>
        <span className="lobby-meta">SCRANTON, PA · 9 TO 5, TOGETHER</span>
      </header>

      <main className="lobby-main">
        <section className="lobby-copy">
          <div className="dm-plate" aria-label="Dunder Mifflin, Scranton">
            <span className="dm-name">DUNDER MIFFLIN</span>
            <span className="dm-place">SCRANTON · PENNSYLVANIA</span>
          </div>
          <h1 className="game-title">
            <span>Clocked</span>
            <span>In</span>
          </h1>
          <p className="game-sub">A Dunder Mifflin story</p>
          <p className="game-pitch">
            A co-op office life sim for 2–12 coworkers. Clock in, take the long way to
            the copier, and try to look busy until five.
          </p>
          <div className="lobby-controls" aria-label="Controls">
            <span>
              <kbd>WASD</kbd> walk
            </span>
            <span>
              <kbd>E</kbd> interact
            </span>
            <span>
              <kbd>Enter</kbd> chat
            </span>
            <span>
              <kbd>Q</kbd> emotes
            </span>
          </div>
          <p className="lobby-note">
            <SparklesIcon size={15} /> No downloads. Share a link. Bring coffee.
          </p>
        </section>

        <section className="lobby-card" aria-label="Clock in to the office">
          <div className="lobby-card-head">
            <span className="eyebrow">SCRANTON BRANCH · NEW HIRE</span>
            <h2>You're hired.</h2>
            <p>Pick a name and an avatar. HR will pretend to review it.</p>
          </div>

          {linkedRoom && code === linkedRoom && (
            <div className="invite-banner">
              <span>
                Invited to office <strong>{linkedRoom}</strong>
              </span>
              <button type="button" onClick={joinMainOffice}>
                Join main office
              </button>
            </div>
          )}

          <form className="lobby-form" onSubmit={clockIn}>
            <label className="field">
              <span className="field-label">Your name</span>
              <input
                value={name}
                onChange={(event) => {
                  setName(event.target.value);
                  setLocalError(null);
                }}
                placeholder="e.g. Sam from accounting"
                maxLength={18}
                autoComplete="nickname"
                autoFocus
                disabled={busy}
              />
            </label>

            <fieldset className="role-fieldset" disabled={busy}>
              <legend className="field-label">Pick an avatar</legend>
              <div className="preset-grid">
                {PRESETS.map((item) => {
                  const selected = preset === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      className={`preset-card${item.id === "custom" ? " preset-card-wide" : ""}${selected ? " is-selected" : ""}`}
                      aria-pressed={selected}
                      onClick={() => setPreset(item.id)}
                    >
                      <span className="preset-art">
                        <PresetPortrait preset={item.id} className="preset-bust" />
                      </span>
                      <span className="preset-copy">
                        <strong>{item.name}</strong>
                        <em>{item.tagline}</em>
                      </span>
                      {selected && (
                        <span className="preset-check">
                          <CheckIcon size={14} />
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </fieldset>

            {codeOpen && (
              <label className="field field-code">
                <span className="field-label">Office code</span>
                <div className="code-row">
                  <input
                    value={code}
                    onChange={(event) => {
                      setCode(event.target.value.trim());
                      setLocalError(null);
                    }}
                    placeholder="Paste an invite code"
                    maxLength={48}
                    spellCheck={false}
                    autoCapitalize="none"
                    disabled={busy}
                  />
                  {linkedRoom && (
                    <button type="button" className="mini-button" onClick={joinMainOffice}>
                      Clear
                    </button>
                  )}
                </div>
              </label>
            )}

            {(localError || error) && (
              <div className="form-error" role="alert">
                {localError ?? error}
                {error && (
                  <button type="button" aria-label="Dismiss error" onClick={dismissError}>
                    ×
                  </button>
                )}
              </div>
            )}

            <button className="primary-button" type="submit" disabled={busy}>
              {busy ? (
                <>
                  <span className="spinner" aria-hidden="true" /> Clocking in…
                </>
              ) : code.trim() ? (
                "Join this office"
              ) : (
                "Clock in"
              )}
            </button>

            <div className="secondary-actions">
              <button
                type="button"
                className="text-button"
                onClick={startPrivate}
                disabled={busy}
              >
                Start a private office
              </button>
              <span className="dot-sep">·</span>
              <button type="button" className="text-button" onClick={toggleCode} disabled={busy}>
                {codeOpen ? "Hide invite code" : "Have an invite code?"}
              </button>
            </div>
          </form>

          <div className="lobby-card-foot">
            <ChatIcon size={15} />
            <span>Proximity chat bubbles included. Coffee is not.</span>
          </div>
          <p className="fineprint">
            A private fan project. Not affiliated with NBCUniversal. Please don't tell
            corporate.
          </p>
        </section>
      </main>
    </div>
  );
}
