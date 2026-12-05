import { useEffect, useState } from "react";

interface Plant { name: string; planted: number; watered: number; drinks: number; pot: string; }
const POTS: Record<string, string> = { clay: "#b37455", sage: "#749779", blue: "#7294a7" };
const DRINK_INTERVAL = 10 * 60_000;
export function DeskPlant({ playerName }: { playerName: string }) {
  const key = `clocked-in:branch-os:plant:${playerName.toLowerCase()}`;
  const [plant, setPlant] = useState<Plant>(() => {
    try { const saved = JSON.parse(localStorage.getItem(key) ?? "null"); if (saved && typeof saved.name === "string" && Number.isFinite(saved.planted) && Number.isFinite(saved.watered) && Number.isFinite(saved.drinks) && saved.drinks >= 0 && Object.hasOwn(POTS, saved.pot)) return saved; } catch { /* A new plant is always welcome. */ }
    return { name: "Fernanda", planted: Date.now(), watered: 0, drinks: 0, pot: "clay" };
  });
  const [now, setNow] = useState(Date.now()), [saved, setSaved] = useState(true);
  useEffect(() => { try { localStorage.setItem(key, JSON.stringify(plant)); setSaved(true); } catch { setSaved(false); } }, [plant, key]);
  useEffect(() => { const timer = window.setInterval(() => setNow(Date.now()), 15_000); return () => window.clearInterval(timer); }, []);
  const age = Math.max(0, Math.floor((now - plant.planted) / 86_400_000));
  const growth = Math.min(3, Math.floor((plant.drinks + Math.min(age, 3)) / 2));
  const ready = now - plant.watered >= DRINK_INTERVAL;
  const stages = ["Little sprout", "Finding its feet", "Happy & leafy", "In full bloom"];
  return <div className="os-app plant-app"><div className="os-app-heading"><span>A LITTLE COMPANY FOR YOUR DESK</span><h3>{plant.name || "Your plant"}</h3><p>{stages[growth]} · {age === 0 ? "Planted today" : `${age} day${age === 1 ? "" : "s"} together`}</p></div>
    <svg className="desk-plant-art" viewBox="0 0 320 285" role="img" aria-label={`${plant.name || "Your plant"}, ${stages[growth]}`}><ellipse cx="160" cy="263" rx="78" ry="9" fill="#b4bda240" /><path d="M160 213Q151 164 162 111" fill="none" stroke="#527b46" strokeWidth="6" strokeLinecap="round" />
      <path d="M158 176Q95 181 101 140Q140 133 158 176M159 154Q209 162 218 123Q174 117 159 154" fill="#7eac60" stroke="#527b46" strokeWidth="2" />
      {growth >= 1 && <path d="M160 130Q119 131 120 96Q151 94 160 130M161 115Q198 119 204 83Q169 83 161 115" fill="#8bb96b" stroke="#527b46" strokeWidth="2" />}
      {growth >= 2 && <><path d="M160 115Q157 85 167 61" fill="none" stroke="#527b46" strokeWidth="5" /><path d="M166 87Q133 79 139 53Q166 54 166 87M165 76Q196 78 205 53Q174 48 165 76" fill="#a4c783" stroke="#527b46" strokeWidth="2" /></>}
      {growth >= 3 && <g fill="#e0b774" stroke="#bd8953" strokeWidth="1"><ellipse cx="170" cy="42" rx="12" ry="20" /><ellipse cx="170" cy="42" rx="12" ry="20" transform="rotate(60 170 42)" /><ellipse cx="170" cy="42" rx="12" ry="20" transform="rotate(120 170 42)" /><circle cx="170" cy="42" r="8" fill="#8b6946" /></g>}
      <path d="M110 212H210L198 258H122Z" fill={POTS[plant.pot]} stroke="#596b5450" strokeWidth="2" /><rect x="105" y="201" width="110" height="17" rx="3" fill={POTS[plant.pot]} /><ellipse cx="160" cy="203" rx="47" ry="5" fill="#584932" /><path d="M135 223V246" stroke="#fff5d733" strokeWidth="6" strokeLinecap="round" /></svg>
    <div className="plant-controls"><label>Plant name<input aria-label="Plant name" value={plant.name} maxLength={30} onChange={(event) => setPlant({ ...plant, name: event.target.value })} /></label><div className="plant-pots" role="group" aria-label="Plant pots">{Object.entries(POTS).map(([name, color]) => <button type="button" key={name} style={{ borderBottomColor: color }} aria-pressed={plant.pot === name} onClick={() => setPlant({ ...plant, pot: name })}>{name}</button>)}</div><button type="button" className="os-primary" disabled={!ready} onClick={() => { const time = Date.now(); setNow(time); setPlant({ ...plant, watered: time, drinks: plant.drinks + 1 }); }}>Water plant</button></div>
    <p className="os-status" role="status">{!saved ? "Plant progress isn’t saved · browser storage is unavailable." : ready ? "Ready for a little water. No rush—your plant won’t wilt while you’re away." : `Happy for now · water again in ${Math.max(1, Math.ceil((DRINK_INTERVAL - (now - plant.watered)) / 60_000))} min. ${plant.drinks} watering${plant.drinks === 1 ? "" : "s"} so far.`}</p>
  </div>;
}
