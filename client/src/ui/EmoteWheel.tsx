import { EMOTES } from "@shared/constants";
import { EMOTE_EMOJI, EMOTE_LABELS } from "../game/emotes";
import { useGame } from "../store";
import { CloseIcon } from "./icons";

export function EmoteWheel() {
  const open = useGame((state) => state.emoteWheel);
  const sendEmote = useGame((state) => state.sendEmote);
  const toggle = useGame((state) => state.toggleEmoteWheel);
  if (!open) return null;

  return (
    <div
      className="modal-backdrop emote-backdrop"
      role="presentation"
      onClick={() => toggle(false)}
    >
      <section
        className="emote-panel"
        role="dialog"
        aria-modal="true"
        aria-label="Office emotes"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="emote-head">
          <div>
            <span className="eyebrow">OFFICE EXPRESSION</span>
            <h2>Say it without talking.</h2>
          </div>
          <button
            type="button"
            className="icon-button ghost"
            aria-label="Close emotes"
            onClick={() => toggle(false)}
          >
            <CloseIcon size={18} />
          </button>
        </header>
        <div className="emote-grid">
          {EMOTES.map((emote) => (
            <button
              key={emote}
              type="button"
              className="emote-button"
              onClick={() => sendEmote(emote)}
            >
              <span className="emote-glyph" aria-hidden="true">
                {EMOTE_EMOJI[emote]}
              </span>
              <span>{EMOTE_LABELS[emote]}</span>
            </button>
          ))}
        </div>
        <p className="emote-foot">
          Press <kbd>Q</kbd> to close. Your coworkers will absolutely see this.
        </p>
      </section>
    </div>
  );
}
