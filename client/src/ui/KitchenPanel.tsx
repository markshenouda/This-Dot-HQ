import { useEffect, useState } from "react";
import { canEat, FOOD, foodName, HEAT_MS, LUNCHES, SNACKS, type FoodId, type FoodPayload, type KitchenStation } from "@shared/food";
import { GROUND_FLOOR } from "@shared/constants";
import { stationById } from "@shared/world";
import { net } from "../game/net";
import { unlockKitchenAudio } from "../game/kitchenAudio";
import { useGame } from "../store";
import "./kitchen.css";

function FoodIllustration({ id }: { id: FoodId }) {
  const food = FOOD[id];
  return <svg className="food-illustration" viewBox="0 0 80 72" aria-hidden="true">
    <ellipse cx="40" cy="65" rx="27" ry="4" fill="currentColor" opacity=".12" />
    {food.kind === "snack" ? <>
      <path d="M21 6h38l3 56H18z" fill={food.color} /><path d="M21 6h38v5H21zM18 57h44v5H18z" fill="#f0e3be" />
      <ellipse cx="40" cy="34" rx="17" ry="15" fill="#f6ecd3" />
      <path d="M30 37q7-20 19-6-1 17-19 6" fill={food.color} /><circle cx="38" cy="32" r="2" fill="#665342" />
    </> : <>
      <path d="m12 26 50-6 9 30-50 8z" fill="#43554c" /><path d="m12 26 48-7 10 21-49 9z" fill="#e8e7d7" />
      {[0, 1, 2, 3, 4, 5].map((i) => <ellipse key={i} cx={26 + i % 3 * 13} cy={29 + Math.floor(i / 3) * 9} rx="7" ry="4" fill={i % 3 ? food.color : "#7e995e"} />)}
      <path d="m15 25 45-6 9 21-48 8z" fill="#d8e5dd" opacity=".35" />
    </>}
  </svg>;
}

export function KitchenPanel({ station, close }: { station: KitchenStation; close: () => void }) {
  const view = useGame((state) => state.view);
  const selfId = useGame((state) => state.selfId);
  const [now, setNow] = useState(() => net.serverNow());
  const [pending, setPending] = useState(false);
  const player = view?.players.find((entry) => entry.id === selfId);
  const kitchen = view?.kitchen;
  useEffect(() => {
    const timer = window.setInterval(() => setNow(net.serverNow()), 100);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => {
    if (station !== "fridge") return;
    net.food({ action: "open-fridge" });
    const timer = window.setInterval(() => net.food({ action: "open-fridge" }), 4_000);
    return () => window.clearInterval(timer);
  }, [station]);
  useEffect(() => {
    if (!player) return;
    const target = stationById(station, GROUND_FLOOR)!;
    if (player.floor !== GROUND_FLOOR || Math.hypot(player.x - target.x, player.y - target.z) > target.radius + 0.65) close();
  }, [player?.floor, player?.x, player?.y, station, close]);
  useEffect(() => {
    if (!pending) return;
    const timer = window.setTimeout(() => setPending(false), 500);
    return () => window.clearTimeout(timer);
  }, [pending]);
  if (!player || !kitchen) return null;
  const send = (payload: FoodPayload, leave = false) => {
    if (pending || !net.connected) return;
    unlockKitchenAudio(); setPending(true); net.food(payload);
    if (leave) close();
  };
  const holding = player.food;
  const busy = pending || Boolean(player.eatingUntil || player.drinking);
  const holdingMessage = holding && <div className="kitchen-holding">
    <FoodIllustration id={holding.id} /><div><small>IN YOUR HANDS</small><strong>{foodName(holding)}</strong>
      <p>{canEat(holding) ? "Take it with you, or enjoy it here." : "Pop this in the microwave to heat it up."}</p></div>
    {canEat(holding) && <button type="button" className="secondary-button" disabled={busy} onClick={() => send({ action: "eat" }, true)}>Eat {FOOD[holding.id].kind === "snack" ? "snack" : "lunch"}</button>}
  </div>;
  if (station === "fridge") return <div className="kitchen-content">
    <p className="kitchen-intro">Something good for your lunch break.</p>
    {holding ? <>{holdingMessage}{FOOD[holding.id].kind === "lunch" && <button type="button" className="secondary-button kitchen-wide" disabled={busy} onClick={() => send({ action: "return-lunch" }, true)}>Put lunch back in fridge</button>}</>
      : <div className="kitchen-choices" aria-label="Lunch choices">{LUNCHES.map((id) => <button type="button" key={id} disabled={busy} onClick={() => send({ action: "take-lunch", id }, true)}><FoodIllustration id={id} /><strong>{FOOD[id].name}</strong><small>Take cold lunch →</small></button>)}</div>}
    <p className="kitchen-hint">Pick a lunch, heat it at the counter, then find a seat.</p>
  </div>;
  if (station === "vending") {
    const vend = kitchen.vending;
    const mine = !vend.ownerId || vend.ownerId === selfId;
    const owner = view?.players.find((entry) => entry.id === vend.ownerId)?.name ?? "A coworker";
    const ready = now >= vend.readyAt;
    return <div className="kitchen-content">
      <p className="kitchen-intro">A little something between meetings.</p>
      {holding ? holdingMessage : vend.food ? <div className="kitchen-cycle" role="status">
        <FoodIllustration id={vend.food.id} /><strong>{ready ? mine ? "Your snack is in the tray." : "A snack is waiting in the tray." : "One snack, coming right up…"}</strong>
        {!mine && <p>{owner} is using the machine.</p>}
        <button type="button" className="primary-button kitchen-wide" disabled={busy || !ready || !mine} onClick={() => send({ action: "collect-snack" }, true)}>{ready ? "Pick up snack" : "Dispensing…"}</button>
      </div> : <div className="kitchen-choices" aria-label="Snack choices">{SNACKS.map((id) => <button type="button" key={id} disabled={busy} onClick={() => send({ action: "vend", id })}><FoodIllustration id={id} /><strong>{FOOD[id].name}</strong><small>Dispense snack →</small></button>)}</div>}
      <p className="kitchen-hint">Carry it around the office or stop for a bite.</p>
    </div>;
  }
  const microwave = kitchen.microwave;
  const mine = !microwave.ownerId || microwave.ownerId === selfId;
  const owner = view?.players.find((entry) => entry.id === microwave.ownerId)?.name ?? "A coworker";
  const heating = Boolean(microwave.startedAt && now < microwave.readyAt);
  const ready = Boolean(microwave.startedAt && now >= microwave.readyAt);
  return <div className="kitchen-content">
    {microwave.food ? <div className="kitchen-cycle">
      <FoodIllustration id={microwave.food.id} />
      <strong role="status">{heating ? `Heating · ${Math.max(1, Math.ceil((microwave.readyAt - now) / 1000))}s` : ready ? "Ding! Lunch is ready." : "Lunch is on the turntable."}</strong>
      {!mine && <p>{owner}’s lunch is in the microwave.</p>}
      {heating && <progress aria-label="Heating progress" value={Math.min(HEAT_MS, now - microwave.startedAt)} max={HEAT_MS} />}
      {mine && <>
        {!microwave.startedAt && <button type="button" className="primary-button kitchen-wide" disabled={busy} onClick={() => send({ action: "start-microwave" })}>Start microwave · 6 seconds</button>}
        {ready && <button type="button" className="primary-button kitchen-wide" disabled={busy || Boolean(holding)} onClick={() => send({ action: "collect-lunch" }, true)}>Take hot lunch</button>}
        {!ready && <button type="button" className="text-button" disabled={busy || Boolean(holding)} onClick={() => send({ action: "cancel-microwave" }, true)}>{heating ? "Stop and take lunch back" : "Take cold lunch back"}</button>}
        {holding && <p>Your hands are full. Finish your snack or return your other lunch first.</p>}
      </>}
    </div> : holding && FOOD[holding.id].kind === "lunch" && !holding.heated ? <>
      {holdingMessage}<button type="button" className="primary-button kitchen-wide" disabled={busy} onClick={() => send({ action: "load-microwave" })}>Put lunch in microwave</button>
    </> : <>
      <p className="kitchen-intro">A warm lunch, in a moment.</p>{holdingMessage}
      <p className="kitchen-hint">{holding?.heated ? "Your lunch is already warm. Find a comfy seat and enjoy it." : "Take a cold lunch from the fridge beside the vending machine."}</p>
    </>}
    <button type="button" className="secondary-button kitchen-wide" onClick={close}>{heating ? "Let it heat · walk away" : "Back to the office"}</button>
  </div>;
}

export function CarriedFood() {
  const view = useGame((state) => state.view);
  const selfId = useGame((state) => state.selfId);
  const player = view?.players.find((entry) => entry.id === selfId);
  if (!player?.food) return null;
  const food = player.food, edible = canEat(food), eating = Boolean(player.eatingUntil);
  return <section className="carried-food" aria-label="Carried food">
    <FoodIllustration id={food.id} /><div><strong>{foodName(food)}</strong><small>{eating ? "Enjoying a bite…" : edible ? "Make yourself comfortable." : "Heat it in the break-room microwave."}</small></div>
    {edible && <button type="button" disabled={eating || player.drinking} onClick={() => net.food({ action: "eat" })}>{eating ? "Eating…" : <>Eat {FOOD[food.id].kind === "snack" ? "snack" : "lunch"}<kbd>F</kbd></>}</button>}
  </section>;
}
