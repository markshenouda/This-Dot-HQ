import { useEffect, useState } from "react";
import { MAX_PLAYERS } from "@shared/constants";
import { OFFSITE_CAPACITY } from "@shared/offsite";
import { useGame } from "../store";
import { CheckIcon, CloseIcon, CopyIcon, LinkIcon } from "./icons";

async function copyToClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const area = document.createElement("textarea");
      area.value = text;
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.appendChild(area);
      area.select();
      const ok = document.execCommand("copy");
      document.body.removeChild(area);
      return ok;
    } catch {
      return false;
    }
  }
}

export function InviteModal() {
  const open = useGame((state) => state.inviteOpen);
  const roomId = useGame((state) => state.roomId);
  const isPrivate = useGame((state) => state.isPrivate);
  const isOffsite = useGame((state) => state.isOffsite);
  const view = useGame((state) => state.view);
  const close = useGame((state) => state.toggleInvite);
  const [copied, setCopied] = useState<"link" | "code" | null>(null);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(null), 2200);
    return () => window.clearTimeout(timer);
  }, [copied]);

  if (!open || !roomId) return null;

  const link = `${window.location.origin}${window.location.pathname}?room=${roomId}${isOffsite ? "&offsite=1" : ""}`;
  const online = view?.players.filter((player) => player.connected).length ?? 1;

  const copy = async (kind: "link" | "code", value: string) => {
    const ok = await copyToClipboard(value);
    if (ok) setCopied(kind);
  };

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onClick={() => close(false)}
    >
      <section
        className="invite-card"
        role="dialog"
        aria-modal="true"
        aria-label="Invite a coworker"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="invite-head">
          <div className="invite-icon">
            <LinkIcon size={24} />
          </div>
          <div>
            <span className="eyebrow">
              {isOffsite ? "THIS DOT OFFSITE" : isPrivate ? "PRIVATE OFFICE" : "PUBLIC OFFICE"}
            </span>
            <h2>Bring a coworker.</h2>
            <p>They'll spawn at reception. Tell them to bring coffee.</p>
          </div>
          <button
            type="button"
            className="icon-button ghost"
            aria-label="Close invite"
            onClick={() => close(false)}
          >
            <CloseIcon size={18} />
          </button>
        </header>

        <div className="invite-body">
          <div className="invite-code-block">
            <span className="field-label">Office code</span>
            <div className="invite-code-row">
              <code>{roomId}</code>
              <button
                type="button"
                className="mini-button"
                onClick={() => copy("code", roomId)}
              >
                {copied === "code" ? <CheckIcon size={15} /> : <CopyIcon size={15} />}
                {copied === "code" ? "Copied" : "Copy"}
              </button>
            </div>
          </div>

          <label className="invite-link-block">
            <span className="field-label">Invite link</span>
            <div className="invite-link-row">
              <input
                readOnly
                value={link}
                onFocus={(event) => event.currentTarget.select()}
                aria-label="Invite link"
              />
              <button
                type="button"
                className="primary-button compact"
                onClick={() => copy("link", link)}
              >
                {copied === "link" ? <CheckIcon size={16} /> : <CopyIcon size={16} />}
                {copied === "link" ? "Copied" : "Copy link"}
              </button>
            </div>
          </label>

          <p className="invite-note">
            Up to {isOffsite ? OFFSITE_CAPACITY : MAX_PLAYERS} coworkers per office. {online} already here.
            {isPrivate
              ? " This is a private room — only people with this link or code can join."
              : " This link points at your current public office; if it fills up, coworkers can start a fresh one."}
          </p>
        </div>

        <footer className="invite-foot">
          <button type="button" className="secondary-button" onClick={() => close(false)}>
            Done
          </button>
        </footer>
      </section>
    </div>
  );
}
