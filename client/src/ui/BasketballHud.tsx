import { useEffect, useRef } from "react";
import { BASKETBALL } from "@shared/basketball";
import { bus } from "../game/bus";
import { useGame } from "../store";

export function BasketballHud({ touch }: { touch: boolean }) {
  const round = useGame((state) => state.basketballRound);
  const setWorldPanel = useGame((state) => state.setWorldPanel);
  const hud = useRef<HTMLElement>(null);
  useEffect(() => hud.current?.focus({ preventScroll: true }), []);

  const results = round?.results ?? [];
  const attempts = BASKETBALL.shots.length;
  const made = results.filter(Boolean).length;
  const finished = results.length === attempts;
  const lastShot = results.at(-1);
  const feedback = round?.inFlight || lastShot === undefined ? "" : lastShot ? "Basket!" : "Miss";

  return (
    <section ref={hud} tabIndex={-1} className="hud basketball-hud" aria-labelledby="basketball-title">
      <div className="basketball-top">
        <div className="basketball-score">
          <h2 id="basketball-title">Basketball</h2>
          <output aria-label="Baskets">{made}<span> / {attempts}</span></output>
          <div className="basketball-shots" role="img" aria-label={`${results.length} of ${attempts} shots taken`}>
            {BASKETBALL.shots.map((offset, index) =>
              <i key={offset} className={results[index] === true ? "is-made" : results[index] === false ? "is-missed" : ""} />,
            )}
          </div>
        </div>
        <button type="button" className="basketball-exit" onClick={() => setWorldPanel(null)}>
          Exit {!touch && <kbd className="basketball-key" aria-hidden="true">Esc</kbd>}
        </button>
      </div>
      {!finished && <span className="basketball-reticle" aria-hidden="true" />}
      <div className="basketball-actions">
        <span className="basketball-feedback" role="status" data-made={lastShot === true}>
          {feedback}
        </span>
        {finished ? (
          <button type="button" className="basketball-shoot" onClick={() => bus.emit("basketball", "replay")}>
            Play again
          </button>
        ) : (
          <>
            <button type="button" className="basketball-shoot" disabled={!round || round.inFlight}
              onClick={() => bus.emit("basketball", "shoot")}>
              Shoot {!touch && <kbd className="basketball-key" aria-hidden="true">Space</kbd>}
            </button>
            <small>{touch ? "Drag to aim" : "Drag or use arrow keys to aim"}</small>
          </>
        )}
      </div>
    </section>
  );
}
