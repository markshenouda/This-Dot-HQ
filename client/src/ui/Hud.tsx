import { useEffect, useState } from "react";
import {
  DAILY_QUOTA,
  GROUND_FLOOR,
  MAX_ENERGY,
  MAX_PLAYERS,
  PRESETS,
  formatClock,
  money,
} from "@shared/constants";
import { OFFICE_LEVELS } from "@shared/world";
import { useGame } from "../store";
import { ChatPanel } from "./ChatPanel";
import { Elevator } from "./Elevator";
import { EmoteWheel } from "./EmoteWheel";
import { InviteModal } from "./InviteModal";
import { Joystick, TouchControls } from "./Joystick";
import { LoadingOverlay } from "./LoadingOverlay";
import { PaydayModal } from "./PaydayModal";
import { PresetPortrait } from "./Portrait";
import { RosterPanel } from "./RosterPanel";
import { TaskPanel } from "./TaskPanel";
import { Toasts } from "./Toasts";
import {
  ChatIcon,
  ClipboardIcon,
  CoffeeIcon,
  CoinIcon,
  DoorIcon,
  LinkIcon,
  LogoutIcon,
  PROMPT_ICONS,
  UsersIcon,
} from "./icons";

const DAY_START = 9 * 60;
const DAY_END = 17 * 60;

export function Hud() {
  const view = useGame((state) => state.view);
  const selfId = useGame((state) => state.selfId);
  const isPrivate = useGame((state) => state.isPrivate);
  const prompt = useGame((state) => state.prompt);
  const working = useGame((state) => state.working);
  const payday = useGame((state) => state.payday);
  const touch = useGame((state) => state.touchMode);
  const chatOpen = useGame((state) => state.chatOpen);
  const setChatOpen = useGame((state) => state.setChatOpen);
  const setTyping = useGame((state) => state.setTyping);
  const emoteWheel = useGame((state) => state.emoteWheel);
  const inviteOpen = useGame((state) => state.inviteOpen);
  const rosterOpen = useGame((state) => state.rosterOpen);
  const elevatorOpen = useGame((state) => state.elevatorOpen);
  const setElevatorOpen = useGame((state) => state.setElevatorOpen);
  const toggleEmoteWheel = useGame((state) => state.toggleEmoteWheel);
  const toggleInvite = useGame((state) => state.toggleInvite);
  const toggleRoster = useGame((state) => state.toggleRoster);
  const interact = useGame((state) => state.interact);
  const leave = useGame((state) => state.leave);
  const [leaveOpen, setLeaveOpen] = useState(false);

  const self = view?.players.find((player) => player.id === selfId) ?? null;
  const floor = self?.floor ?? GROUND_FLOOR;
  const online = view?.players.filter((player) => player.connected).length ?? 0;
  const minutes = view?.minutes ?? DAY_START;
  const day = view?.day ?? 1;
  const quota = view?.quota ?? 0;
  const quotaGoal = view?.quotaGoal ?? DAILY_QUOTA;
  const phase = view?.phase ?? "work";
  const energy = Math.max(0, Math.min(MAX_ENERGY, self?.energy ?? MAX_ENERGY));
  const earned = self?.earned ?? 0;
  const tasksDone = self?.tasksDone ?? 0;
  const role = PRESETS.find((item) => item.id === self?.preset)?.name ?? "New Hire";
  const dayProgress = Math.max(0, Math.min(1, (minutes - DAY_START) / (DAY_END - DAY_START)));
  const modalOpen = Boolean(payday || inviteOpen || emoteWheel || rosterOpen || elevatorOpen || leaveOpen);
  const promptVisible = Boolean(prompt) && !working && !modalOpen && !touch;
  const hintVisible = !touch && !working;

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)) return;

      if (event.key === "Escape") {
        if (elevatorOpen) {
          event.preventDefault();
          setElevatorOpen(false);
          return;
        }
        if (leaveOpen) {
          setLeaveOpen(false);
          return;
        }
        if (emoteWheel) {
          toggleEmoteWheel(false);
          return;
        }
        if (inviteOpen) {
          toggleInvite(false);
          return;
        }
        if (rosterOpen) {
          toggleRoster(false);
          return;
        }
        if (chatOpen) {
          (document.activeElement as HTMLElement | null)?.blur();
          setTyping(false);
          setChatOpen(false);
        }
        return;
      }

      if (
        event.key.toLowerCase() === "q" &&
        !payday &&
        !inviteOpen &&
        !rosterOpen &&
        !elevatorOpen &&
        !leaveOpen
      ) {
        event.preventDefault();
        toggleEmoteWheel();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [
    leaveOpen,
    emoteWheel,
    inviteOpen,
    rosterOpen,
    elevatorOpen,
    setElevatorOpen,
    chatOpen,
    payday,
    toggleEmoteWheel,
    toggleInvite,
    toggleRoster,
    setChatOpen,
    setTyping,
  ]);

  const clockOut = async () => {
    setLeaveOpen(false);
    await leave();
  };

  return (
    <div className={`hud${touch ? " is-touch" : ""}`}>
      <div className="hud-top">
        <section className="hud-left" aria-label="Office clock and status">
          <div className="hud-card timecard">
            <div className="timecard-top">
              <div>
                <span className="eyebrow">
                  DAY {day} · {isPrivate ? "PRIVATE OFFICE" : "SCRANTON BRANCH"}
                </span>
                <strong className="clock-display">{formatClock(minutes)}</strong>
              </div>
              <span className={`clock-state ${phase === "payday" ? "is-off" : ""}`}>
                <span className="status-dot" />
                {phase === "payday" ? "CLOCKED OUT" : "ON THE CLOCK"}
              </span>
            </div>

            <div className="day-track" aria-hidden="true">
              <span style={{ width: `${dayProgress * 100}%` }} />
              <i style={{ left: "37.5%" }} title="Noon" />
            </div>

            <div className="floor-status" role="status">Floor {floor} · {OFFICE_LEVELS[floor].name}</div>

            <div className="quota-row">
              <span className="quota-label">
                <ClipboardIcon size={14} /> DAILY QUOTA
              </span>
              <span className="quota-pips" aria-label={`${quota} of ${quotaGoal} jobs done`}>
                {Array.from({ length: Math.min(12, quotaGoal) }).map((_, index) => (
                  <i key={index} className={index < quota ? "is-filled" : ""} />
                ))}
              </span>
              <em>
                {quota}/{quotaGoal}
              </em>
            </div>
          </div>

          <div className="hud-card stats-card">
            <div className="hud-identity">
              <PresetPortrait
                preset={self?.preset ?? "manager"}
                className="hud-avatar"
                alt=""
              />
              <div className="hud-identity-copy">
                <strong>{self?.name ?? "New Hire"}</strong>
                <span>{role}</span>
              </div>
              <span className="hud-jobs" title="Jobs completed today">
                <ClipboardIcon size={12} /> {tasksDone}
              </span>
            </div>

            <div className="stat-row">
              <span className="stat-icon">
                <CoffeeIcon size={16} />
              </span>
              <div className="stat-copy">
                <div className="stat-label-row">
                  <span>Energy</span>
                  <strong>{Math.round(energy)}</strong>
                </div>
                <div className="stat-track energy-track">
                  <span style={{ width: `${energy}%` }} />
                </div>
              </div>
            </div>

            <div className="stat-row money-row">
              <span className="stat-icon">
                <CoinIcon size={16} />
              </span>
              <span className="stat-label">Commission</span>
              <strong className="money-value">{money(earned)}</strong>
            </div>
          </div>
        </section>

        <div className="hud-right">
          <button
            type="button"
            className="hud-chip"
            onClick={() => toggleRoster(true)}
            title="Employee directory"
            aria-label={`Employee directory, ${online} in the office`}
          >
            <UsersIcon size={17} />
            <span>{online}</span>
            <em>/{MAX_PLAYERS}</em>
          </button>
          <button
            type="button"
            className={`icon-button ${chatOpen ? "is-on" : ""}`}
            onClick={() => {
              setChatOpen(!chatOpen);
              if (chatOpen) {
                setTyping(false);
                (document.activeElement as HTMLElement | null)?.blur();
              }
            }}
            title="Office chat"
            aria-label="Toggle office chat"
          >
            <ChatIcon size={18} />
          </button>
          <button
            type="button"
            className="icon-button"
            onClick={() => toggleInvite(true)}
            title="Invite a coworker"
            aria-label="Invite a coworker"
          >
            <LinkIcon size={18} />
          </button>
          <button
            type="button"
            className="icon-button"
            onClick={() => setLeaveOpen(true)}
            title="Clock out"
            aria-label="Clock out"
          >
            <LogoutIcon size={18} />
          </button>
        </div>
      </div>

      <ChatPanel />

      <div className="hud-bottom">
        {promptVisible && prompt && (
          <button type="button" className="prompt-pill" onClick={interact}>
            <kbd>E</kbd>
            <span className="prompt-emoji" aria-hidden="true">
              {PROMPT_ICONS[prompt.icon] ?? "✋"}
            </span>
            <span>{prompt.label}</span>
          </button>
        )}
        {hintVisible && (
          <div className="controls-hint" aria-label="Controls">
            <span>
              <kbd>WASD</kbd> walk
            </span>
            <span>
              <kbd>E</kbd> use
            </span>
            <span>
              <kbd>Enter</kbd> chat
            </span>
            <span>
              <kbd>Q</kbd> emotes
            </span>
          </div>
        )}
      </div>

      <TaskPanel />
      <Toasts />
      <Joystick />
      <TouchControls />
      <RosterPanel />
      <InviteModal />
      <Elevator currentFloor={floor} />
      <EmoteWheel />
      <PaydayModal />

      {leaveOpen && (
        <div
          className="modal-backdrop"
          role="presentation"
          onClick={() => setLeaveOpen(false)}
        >
          <section
            className="confirm-card"
            role="dialog"
            aria-modal="true"
            aria-label="Clock out of the office"
            onClick={(event) => event.stopPropagation()}
          >
            <span className="confirm-icon">
              <DoorIcon size={26} />
            </span>
            <span className="eyebrow">END OF SHIFT</span>
            <h2>Clock out?</h2>
            <p>
              The copier will miss you. Your coworkers will probably notice eventually.
            </p>
            <div className="confirm-actions">
              <button
                type="button"
                className="secondary-button"
                onClick={() => setLeaveOpen(false)}
              >
                Stay
              </button>
              <button type="button" className="primary-button" onClick={clockOut}>
                Clock out
              </button>
            </div>
          </section>
        </div>
      )}

      {touch && (
        <div className="rotate-hint" role="dialog" aria-label="Rotate your device">
          <span className="rotate-phone" aria-hidden="true">
            ⟳
          </span>
          <h2>Turn the office sideways.</h2>
          <p>Clocked In plays best in landscape. Your coworkers can wait.</p>
        </div>
      )}

      <LoadingOverlay />
    </div>
  );
}
