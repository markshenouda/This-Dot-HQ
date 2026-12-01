import { useEffect, useRef, useState, type FormEvent } from "react";
import { PRESETS, formatClock } from "@shared/constants";
import { useGame } from "../store";
import { ChatIcon, CloseIcon, SendIcon } from "./icons";

function authorColor(preset: string): string {
  return PRESETS.find((item) => item.id === preset)?.color ?? "#d8b46a";
}

function isTextInput(element: Element | null): boolean {
  if (!element) return false;
  const tag = element.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || tag === "BUTTON";
}

export function ChatPanel() {
  const messages = useGame((state) => state.chat);
  const open = useGame((state) => state.chatOpen);
  const setOpen = useGame((state) => state.setChatOpen);
  const sendChat = useGame((state) => state.sendChat);
  const setTyping = useGame((state) => state.setTyping);
  const typing = useGame((state) => state.typing);
  const touch = useGame((state) => state.touchMode);
  const payday = useGame((state) => state.payday);
  const inviteOpen = useGame((state) => state.inviteOpen);
  const emoteWheel = useGame((state) => state.emoteWheel);
  const selfId = useGame((state) => state.selfId);
  const roomId = useGame((state) => state.roomId);

  const [text, setText] = useState("");
  const [unread, setUnread] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const lastCount = useRef(messages.length);
  const wasOpen = useRef(open);

  useEffect(() => {
    if (open) {
      if (listRef.current) listRef.current.scrollTop = listRef.current.scrollHeight;
      setUnread(0);
    } else if (messages.length > lastCount.current) {
      setUnread((value) => value + (messages.length - lastCount.current));
    }
    lastCount.current = messages.length;
  }, [messages, open]);

  useEffect(() => {
    if (open && !wasOpen.current && !touch) {
      window.setTimeout(() => inputRef.current?.focus(), 20);
    }
    wasOpen.current = open;
  }, [open, touch]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && document.activeElement === inputRef.current) {
        inputRef.current?.blur();
        setTyping(false);
        return;
      }
      if (event.key !== "Enter") return;
      if (isTextInput(document.activeElement)) return;
      if (typing || payday || inviteOpen || emoteWheel) return;
      event.preventDefault();
      setOpen(true);
      window.setTimeout(() => inputRef.current?.focus(), 20);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [typing, payday, inviteOpen, emoteWheel, setOpen, setTyping]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const value = text.trim();
    if (value) sendChat(value);
    setText("");
    setTyping(false);
    inputRef.current?.blur();
  };

  return (
    <aside
      className={`chat-panel ${open ? "is-open" : "is-closed"} ${touch ? "is-touch" : ""}`}
      aria-label="Office chat"
    >
      <header className="chat-head">
        <div className="chat-title">
          <ChatIcon size={16} />
          <span>Office chat</span>
          <span className="chat-room">#{roomId ?? "-----"}</span>
        </div>
        <button
          type="button"
          className="icon-button ghost"
          aria-label="Close chat"
          onClick={() => {
            setOpen(false);
            setTyping(false);
            inputRef.current?.blur();
          }}
        >
          <CloseIcon size={16} />
        </button>
      </header>

      <div className="chat-list" ref={listRef}>
        {messages.length === 0 && (
          <p className="chat-empty">The office is quiet. Suspicious.</p>
        )}
        {messages.map((message) => {
          if (message.system) {
            return (
              <div key={message.id} className="chat-system">
                <span>{message.text}</span>
              </div>
            );
          }
          const isSelf = message.sessionId === selfId;
          return (
            <div key={message.id} className={`chat-message${isSelf ? " is-self" : ""}`}>
              <div className="chat-message-top">
                <span
                  className="chat-author"
                  style={{ color: authorColor(message.preset) }}
                >
                  {message.name}
                </span>
                <time className="chat-time">
                  {formatClock(message.officeMinutes ?? 540)}
                </time>
              </div>
              <span className="chat-text">{message.text}</span>
            </div>
          );
        })}
      </div>

      <form className="chat-form" onSubmit={submit}>
        <input
          ref={inputRef}
          value={text}
          maxLength={160}
          placeholder="Message the office…"
          aria-label="Chat message"
          enterKeyHint="send"
          autoComplete="off"
          onChange={(event) => setText(event.target.value)}
          onFocus={() => {
            setTyping(true);
            setOpen(true);
          }}
          onBlur={() => setTyping(false)}
        />
        <button
          type="submit"
          className="chat-send"
          aria-label="Send message"
          disabled={!text.trim()}
        >
          <SendIcon size={17} />
        </button>
      </form>

      {unread > 0 && open === false && (
        <span className="chat-unread" aria-label={`${unread} unread messages`}>
          {unread > 9 ? "9+" : unread}
        </span>
      )}
    </aside>
  );
}
