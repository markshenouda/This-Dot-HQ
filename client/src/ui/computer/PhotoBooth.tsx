import { useMemo, useRef, useState } from "react";
import type { PlayerView } from "@shared/protocol";
import { AvatarPreview } from "../AvatarPreview";
import { saveFile, useDesktopFiles } from "./desktopFiles";

const BACKGROUNDS = { meadow: "#b6c6a1", sunset: "#d8a47d", blue: "#9fbac5" };
export function PhotoBooth({ player }: { player: PlayerView }) {
  const appearanceKey = JSON.stringify(player.appearance);
  const appearance = useMemo(() => player.appearance, [appearanceKey]);
  const capture = useRef<(() => string | null) | null>(null);
  const [background, setBackground] = useState<keyof typeof BACKGROUNDS>("meadow"), [filter, setFilter] = useState("original"), [title, setTitle] = useState(`${player.name} at This Dot`), [message, setMessage] = useState("Strike a pose, then take a picture."), [busy, setBusy] = useState(false);
  const files = useDesktopFiles(player.name).filter((file) => file.kind === "photo");
  const cssFilter = filter === "mono" ? "grayscale(1)" : filter === "warm" ? "sepia(.45) saturate(.85)" : "none";
  async function takePhoto() {
    const source = capture.current?.();
    if (!source) { setMessage("The camera is still getting ready. Try again in a moment."); return; }
    setBusy(true);
    try {
      const avatar = new Image(); avatar.src = source; await avatar.decode();
      const canvas = document.createElement("canvas"); canvas.width = 480; canvas.height = 560;
      const context = canvas.getContext("2d")!;
      context.fillStyle = "#fbf5df"; context.fillRect(0, 0, 480, 560);
      context.fillStyle = BACKGROUNDS[background]; context.fillRect(20, 20, 440, 440);
      context.save(); context.beginPath(); context.rect(20, 20, 440, 440); context.clip(); context.filter = cssFilter;
      const ratio = Math.min(420 / avatar.width, 430 / avatar.height);
      context.drawImage(avatar, 240 - avatar.width * ratio / 2, 30 + (430 - avatar.height * ratio) / 2, avatar.width * ratio, avatar.height * ratio);
      context.restore();
      context.fillStyle = "#365547"; context.font = "bold 21px Georgia"; context.textAlign = "center"; context.fillText(title.trim() || "A little office moment", 240, 500, 420);
      context.font = "10px monospace"; context.fillText("THIS DOT HQ  /  PHOTO BOOTH", 240, 536);
      saveFile(player.name, { id: crypto.randomUUID(), kind: "photo", title: title.trim() || "Office portrait", created: Date.now(), image: canvas.toDataURL("image/png") });
      setMessage("Picture saved in File Cabinet. Looking good!");
    } catch (error) { setMessage(error instanceof Error && error.message.includes("Cabinet") ? error.message : "Couldn’t save the picture. Browser storage may be full or unavailable."); }
    finally { setBusy(false); }
  }
  return <div className="os-app booth-app"><div className="os-app-heading"><span>MAKE A LITTLE MEMORY</span><h3>Photo Booth</h3></div>
    <div className="booth-layout"><div className="booth-preview" style={{ background: BACKGROUNDS[background] }}><div style={{ filter: cssFilter }}><AvatarPreview appearance={appearance} preset={player.preset} captureRef={capture} /></div></div>
      <div className="booth-controls"><label>Caption<input aria-label="Photo caption" maxLength={48} value={title} onChange={(event) => setTitle(event.target.value)} /></label><label>Backdrop<select aria-label="Photo backdrop" value={background} onChange={(event) => setBackground(event.target.value as keyof typeof BACKGROUNDS)}>{Object.keys(BACKGROUNDS).map((entry) => <option key={entry} value={entry}>{entry}</option>)}</select></label><label>Filter<select aria-label="Photo filter" value={filter} onChange={(event) => setFilter(event.target.value)}><option value="original">Original</option><option value="mono">Black & white</option><option value="warm">Warm film</option></select></label><button type="button" className="os-primary" disabled={busy} onClick={() => void takePhoto()}>{busy ? "Developing…" : "Take photo"}</button><span>{files.length} photo{files.length === 1 ? "" : "s"} in your cabinet</span></div></div>
    <p className="os-status" role="status">{message}</p></div>;
}
