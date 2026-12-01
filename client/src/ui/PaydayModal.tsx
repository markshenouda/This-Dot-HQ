import { money } from "@shared/constants";
import { useGame } from "../store";
import { PresetPortrait } from "./Portrait";

export function PaydayModal() {
  const payday = useGame((state) => state.payday);
  const selfId = useGame((state) => state.selfId);
  const dismiss = useGame((state) => state.dismissPayday);
  if (!payday) return null;

  return (
    <div className="modal-backdrop payday-backdrop" role="presentation">
      <article
        className="payday-card"
        role="dialog"
        aria-modal="true"
        aria-label={`Payday for day ${payday.day}`}
      >
        <div className="payday-stamp" aria-hidden="true">
          PAID
        </div>
        <header className="payday-head">
          <span className="eyebrow">DUNDER MIFFLIN · SCRANTON BRANCH</span>
          <h2>Five o'clock.</h2>
          <p>Day {payday.day} · commission and productivity report</p>
        </header>

        <div className="payday-table">
          <div className="payday-table-head">
            <span>Employee</span>
            <span>Jobs</span>
            <span>Commission</span>
          </div>
          {payday.rows.length === 0 && (
            <p className="payday-empty">Nobody did anything today. Very Scranton.</p>
          )}
          {payday.rows.map((row, index) => (
            <div
              key={row.id}
              className={`payday-row${row.top ? " is-top" : ""}${
                row.id === selfId ? " is-self" : ""
              }`}
            >
              <span className="payday-rank">{index + 1}</span>
              <span className="payday-person">
                <PresetPortrait preset={row.preset} className="payday-avatar" />
                <span className="payday-name">
                  {row.name}
                  {row.id === selfId && <em>you</em>}
                </span>
              </span>
              <span className="payday-jobs">{row.tasks}</span>
              <span className="payday-amount">{money(row.earned)}</span>
            </div>
          ))}
        </div>

        <div className="payday-total">
          <span>Office total</span>
          <strong>{money(payday.total)}</strong>
        </div>

        <p className="payday-callout">
          {payday.topName ? (
            <>
              The Dundie goes to <strong>{payday.topName}</strong>. A deeply meaningful
              award with a deeply questionable budget.
            </>
          ) : (
            "No Dundie today. Try actually working tomorrow."
          )}
        </p>

        <button type="button" className="primary-button" onClick={dismiss}>
          Back to the floor
        </button>
        <p className="payday-foot">A new morning starts automatically in a few seconds.</p>
      </article>
    </div>
  );
}
