import { useCallback, useEffect, useState, type FormEvent } from "react";
import type { EventStats } from "@shared/event";
import { floorLabel } from "@shared/constants";
import {
  OFFSITE_GAMES,
  OFFSITE_GAME_IDS,
  type OffsiteCommand,
} from "@shared/offsite";
import "./admin.css";

export default function AdminDashboard() {
  const [authenticated, setAuthenticated] = useState<boolean | null>(null);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [stats, setStats] = useState<EventStats | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");

  const refresh = useCallback(async (signal?: AbortSignal) => {
    try {
      const response = await fetch("/api/admin/state", { signal });
      if (response.status === 401) {
        setAuthenticated(false);
        setStats(null);
        return;
      }
      if (!response.ok)
        throw new Error("The event server is unavailable. Retrying…");
      const next = (await response.json()) as EventStats;
      setStats(next);
      setAuthenticated(true);
      setError(null);
    } catch (cause) {
      if (!signal?.aborted)
        setError(
          cause instanceof Error
            ? cause.message
            : "Could not refresh the event.",
        );
    }
  }, []);

  useEffect(() => {
    document.title = "Event dashboard · This Dot HQ";
    const controller = new AbortController();
    let timer: number;
    const poll = async () => {
      await refresh(controller.signal);
      if (!controller.signal.aborted) timer = window.setTimeout(poll, 2000);
    };
    void poll();
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [refresh]);

  const login = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/admin/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Could not sign in.");
      setPassword("");
      await refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not sign in.");
    } finally {
      setBusy(false);
    }
  };
  const logout = async () => {
    setBusy(true);
    try {
      const response = await fetch("/api/admin/logout", { method: "POST" });
      if (!response.ok && response.status !== 401)
        throw new Error("Could not sign out. Please try again.");
      setAuthenticated(false);
      setStats(null);
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not sign out.");
    } finally {
      setBusy(false);
    }
  };
  const command = async (payload: OffsiteCommand) => {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/admin/command", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const result = await response.json();
      if (response.status === 401) {
        setAuthenticated(false);
        setStats(null);
        return;
      }
      if (!response.ok)
        throw new Error(result.error ?? "Could not update the game.");
      setStats(result);
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not update the game.",
      );
    } finally {
      setBusy(false);
    }
  };

  if (authenticated !== true || !stats)
    return (
      <main className="admin-shell admin-gate">
        <section className="admin-login" aria-labelledby="admin-title">
          <div className="admin-brand-mark" aria-hidden="true">
            ●
          </div>
          <span className="admin-eyebrow">THIS DOT HQ · EVENT DESK</span>
          <h1 id="admin-title">Your event, at a glance.</h1>
          <p>Sign in to see who’s here and manage the team games.</p>
          {authenticated === null ? (
            <p role="status">Connecting to the event…</p>
          ) : (
            <form onSubmit={login}>
              <label htmlFor="admin-password">Admin password</label>
              <input
                id="admin-password"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                required
                autoFocus
              />
              <button type="submit" disabled={busy}>
                {busy ? "Signing in…" : "Sign in"}
              </button>
            </form>
          )}
          {error && (
            <p className="admin-error" role="alert">
              {error}
            </p>
          )}
          {authenticated === null && error && (
            <button type="button" onClick={() => void refresh()}>
              Try again
            </button>
          )}
          <a href="/">Back to the event</a>
        </section>
      </main>
    );

  const players = stats.players
    .filter(
      (player) =>
        player.name.toLowerCase().includes(search.toLowerCase()) &&
        (filter === "all" ||
          (filter === "online"
            ? player.status !== "reconnecting"
            : player.status === filter)),
    )
    .sort((a, b) => a.name.localeCompare(b.name));
  const activeGame = stats.game.endsAt > 0;
  const cards = [
    {
      label: "Online now",
      value: stats.online,
      note: `of ${stats.capacity} available places`,
    },
    {
      label: "Actively playing",
      value: stats.active,
      note: "Input in the last 60 seconds",
    },
    {
      label: "Reconnecting",
      value: stats.reconnecting,
      note: "Place held for 20 seconds",
    },
    {
      label: "Peak online",
      value: stats.peak,
      note: "Highest attendance this event",
    },
  ];
  return (
    <div className="admin-shell admin-dashboard">
      <aside className="admin-sidebar">
        <a className="admin-brand" href="/">
          <span className="admin-brand-mark" aria-hidden="true">
            ●
          </span>
          This Dot <strong>HQ</strong>
        </a>
        <div className="admin-sidebar-event">
          <span className="admin-eyebrow">SINGLE EVENT</span>
          <strong>Event desk</strong>
          <p>Everyone in one office.</p>
        </div>
        <nav aria-label="Dashboard">
          <a href="#overview">Overview</a>
          <a href="#players">Players</a>
          <a href="#games">Team games</a>
        </nav>
        <div className="admin-sidebar-foot">
          <a href="/" target="_blank" rel="noreferrer">
            Open game
          </a>
          <button type="button" disabled={busy} onClick={() => void logout()}>
            Sign out
          </button>
        </div>
      </aside>
      <main className="admin-main" id="overview">
        <header className="admin-header">
          <div>
            <span className="admin-eyebrow">THIS DOT HQ</span>
            <h1>Event overview</h1>
            <p>A little office. Your whole team.</p>
          </div>
          <div className={`admin-live${error ? " is-stale" : ""}`}>
            <span aria-hidden="true" />
            {error ? "Reconnecting" : "Live · updates every 2s"}
          </div>
        </header>
        {error && (
          <p className="admin-error" role="alert">
            {error}
          </p>
        )}
        <section className="admin-metrics" aria-label="Event attendance">
          {cards.map((card) => (
            <article className="admin-metric" key={card.label}>
              <h2>{card.label}</h2>
              <strong aria-label={card.label}>{card.value}</strong>
              <p>{card.note}</p>
            </article>
          ))}
        </section>
        <section
          className="admin-panel"
          id="players"
          aria-labelledby="players-title"
        >
          <div className="admin-panel-head">
            <div>
              <h2 id="players-title">People in the office</h2>
              <p>Live presence across every floor.</p>
            </div>
            <div className="admin-filters">
              <label className="admin-sr-only" htmlFor="player-search">
                Search players
              </label>
              <input
                id="player-search"
                type="search"
                placeholder="Search players…"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
              <label className="admin-sr-only" htmlFor="player-status">
                Player status
              </label>
              <select
                id="player-status"
                value={filter}
                onChange={(event) => setFilter(event.target.value)}
              >
                <option value="all">All players</option>
                <option value="online">Online</option>
                <option value="active">Active</option>
                <option value="idle">Idle</option>
                <option value="reconnecting">Reconnecting</option>
              </select>
            </div>
          </div>
          <div className="admin-table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Player</th>
                  <th>Status</th>
                  <th>Location</th>
                  <th>Activity</th>
                  <th>Joined</th>
                </tr>
              </thead>
              <tbody>
                {players.map((player) => (
                  <tr key={player.id}>
                    <td>
                      <span className="admin-initial" aria-hidden="true">
                        {player.name[0].toUpperCase()}
                      </span>
                      <strong>{player.name}</strong>
                    </td>
                    <td>
                      <span
                        className={`admin-player-status is-${player.status}`}
                      >
                        {player.status === "active"
                          ? "Active"
                          : player.status === "idle"
                            ? "Idle"
                            : "Reconnecting"}
                      </span>
                    </td>
                    <td>{floorLabel(player.floor)}</td>
                    <td>{player.activity}</td>
                    <td>
                      {new Date(player.joinedAt).toLocaleTimeString([], {
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </td>
                  </tr>
                ))}
                {!players.length && (
                  <tr>
                    <td colSpan={5} className="admin-empty">
                      {stats.players.length
                        ? "No players match your filters."
                        : "The office is ready. Players will appear here when they join."}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <footer className="admin-table-foot">
            {players.length} {players.length === 1 ? "player" : "players"} shown
            <span>
              Updated {new Date(stats.updatedAt).toLocaleTimeString()}
            </span>
          </footer>
        </section>
        <section
          className="admin-panel admin-games"
          id="games"
          aria-labelledby="games-title"
        >
          <div className="admin-panel-head">
            <div>
              <h2 id="games-title">Team games</h2>
              <p>
                {activeGame
                  ? `${stats.game.game ? OFFSITE_GAMES[stats.game.game].name : "Game"} · ${stats.game.progress?.label ?? "In progress"}`
                  : "Start a shared game when at least two players are online."}
              </p>
            </div>
            {activeGame && (
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void command({
                    action: "advance",
                    stageId: stats.game.stageId,
                  })
                }
              >
                End stage early
              </button>
            )}
          </div>
          <div className="admin-game-grid">
            {OFFSITE_GAME_IDS.map((game) => (
              <article key={game}>
                <h3>{OFFSITE_GAMES[game].name}</h3>
                <p>{OFFSITE_GAMES[game].summary}</p>
                <button
                  type="button"
                  disabled={busy || activeGame || stats.online < 2}
                  onClick={() =>
                    void command({
                      action: "start",
                      game,
                      stageId: stats.game.stageId,
                    })
                  }
                >
                  Start {OFFSITE_GAMES[game].name}
                </button>
              </article>
            ))}
          </div>
        </section>
      </main>
    </div>
  );
}
