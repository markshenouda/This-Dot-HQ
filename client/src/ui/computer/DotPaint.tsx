import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from "react";
import { downloadFile, saveFile, type DesktopFile } from "./desktopFiles";

const COLORS = ["#fff9e9", "#293b32", "#547c57", "#9dbb81", "#d3dfa4", "#f0cb79", "#ca8655", "#a94d44", "#efb2a5", "#7d5368", "#b28eaf", "#4b718d", "#7dafbf", "#c0ddd1", "#858b80", "#ffffff"];
interface Drawing { id: string; title: string; pixels: number[]; created: number; }
const blank = (): Drawing => ({ id: crypto.randomUUID(), title: "Untitled drawing", pixels: Array(1024).fill(0), created: Date.now() });
function renderImage(pixels: number[]) {
  const canvas = document.createElement("canvas"); canvas.width = canvas.height = 256;
  const context = canvas.getContext("2d")!;
  pixels.forEach((pixel, index) => { context.fillStyle = COLORS[pixel] ?? COLORS[0]; context.fillRect(index % 32 * 8, Math.floor(index / 32) * 8, 8, 8); });
  return canvas.toDataURL("image/png");
}

export function DotPaint({ playerName, request, useWallpaper }: { playerName: string; request: DesktopFile | null; useWallpaper: (image: string) => void }) {
  const key = `clocked-in:branch-os:paint:${playerName.toLowerCase()}`;
  const [drawing, setDrawing] = useState<Drawing>(() => {
    try { const saved = JSON.parse(localStorage.getItem(key) ?? "null"); if (saved && typeof saved.id === "string" && typeof saved.title === "string" && Array.isArray(saved.pixels) && saved.pixels.length === 1024 && saved.pixels.every((pixel: number) => Number.isInteger(pixel) && pixel >= 0 && pixel < 16)) return saved; } catch { /* Start a fresh canvas. */ }
    return blank();
  });
  const [color, setColor] = useState(1), [tool, setTool] = useState("pen"), [history, setHistory] = useState<number[][]>([]), [message, setMessage] = useState("32 × 32 pixels. A little room for a big idea.");
  const canvas = useRef<HTMLCanvasElement>(null), latest = useRef(drawing), dirty = useRef(false), dragging = useRef<{ x: number; y: number } | null>(null);
  const [cursor, setCursor] = useState({ x: 0, y: 0 });
  latest.current = drawing;
  function save(current = latest.current) {
    const image = renderImage(current.pixels);
    saveFile(playerName, { ...current, kind: "drawing", title: current.title.trim() || "Untitled drawing", image });
    dirty.current = false;
    return image;
  }
  useEffect(() => {
    try { localStorage.setItem(key, JSON.stringify(drawing)); } catch { setMessage("Draft not saved · browser storage is full or unavailable."); }
  }, [drawing, key]);
  useEffect(() => () => { if (dirty.current) { try { save(); } catch { /* The draft remains in browser storage when available. */ } } }, [playerName]);
  useEffect(() => {
    if (!request?.pixels) return;
    if (dirty.current && latest.current.id === request.id) {
      try { save(); setMessage("Your latest changes are saved in File Cabinet."); } catch { setMessage("Your latest changes are still in this draft. Browser storage may be full."); }
      return;
    }
    try { if (dirty.current && latest.current.id !== request.id) save(); }
    catch { setMessage("Save your current drawing before opening another file."); return; }
    setDrawing({ id: request.id, title: request.title, pixels: [...request.pixels], created: request.created }); setHistory([]); dirty.current = false;
  }, [request]);
  useLayoutEffect(() => {
    const context = canvas.current?.getContext("2d"); if (!context) return;
    drawing.pixels.forEach((pixel, index) => { context.fillStyle = COLORS[pixel]; context.fillRect(index % 32 * 10, Math.floor(index / 32) * 10, 10, 10); });
    context.strokeStyle = "#52674a20"; context.lineWidth = .5;
    for (let index = 0; index <= 32; index++) { context.beginPath(); context.moveTo(index * 10, 0); context.lineTo(index * 10, 320); context.moveTo(0, index * 10); context.lineTo(320, index * 10); context.stroke(); }
    context.strokeStyle = "#9f6d38"; context.lineWidth = 1; context.strokeRect(cursor.x * 10 + .5, cursor.y * 10 + .5, 9, 9);
  }, [drawing.pixels, cursor]);
  function point(event: PointerEvent<HTMLCanvasElement>) {
    const box = event.currentTarget.getBoundingClientRect();
    return { x: Math.max(0, Math.min(31, Math.floor((event.clientX - box.left) / box.width * 32))), y: Math.max(0, Math.min(31, Math.floor((event.clientY - box.top) / box.height * 32))) };
  }
  function mark(to: { x: number; y: number }, from = to) {
    dirty.current = true; setCursor(to);
    setDrawing((current) => {
      const pixels = [...current.pixels], ink = tool === "eraser" ? 0 : color;
      if (tool === "fill") {
        const target = pixels[to.y * 32 + to.x]; if (target === ink) return current;
        const queue = [to.y * 32 + to.x];
        while (queue.length) { const index = queue.pop()!; if (pixels[index] !== target) continue; pixels[index] = ink;
          if (index % 32 > 0) queue.push(index - 1); if (index % 32 < 31) queue.push(index + 1); if (index >= 32) queue.push(index - 32); if (index < 992) queue.push(index + 32); }
      } else {
        const steps = Math.max(Math.abs(to.x - from.x), Math.abs(to.y - from.y), 1);
        for (let step = 0; step <= steps; step++) pixels[Math.round(from.y + (to.y - from.y) * step / steps) * 32 + Math.round(from.x + (to.x - from.x) * step / steps)] = ink;
      }
      return { ...current, pixels };
    });
  }
  function remember() { setHistory((entries) => [...entries.slice(-19), [...latest.current.pixels]]); }
  function savedAction(action?: (image: string) => void) {
    try { const image = save(); action?.(image); setMessage(action ? "Drawing saved and set as your wallpaper." : "Drawing saved in File Cabinet."); }
    catch (error) { setMessage(error instanceof Error && error.message.includes("Cabinet") ? error.message : "Couldn’t save · browser storage is full or unavailable."); }
  }
  return <div className="paint-app os-app">
    <div className="os-toolbar"><input aria-label="Drawing title" value={drawing.title} maxLength={60} onChange={(event) => { dirty.current = true; setDrawing({ ...drawing, title: event.target.value }); }} /><button type="button" onClick={() => { try { if (dirty.current) save(); setDrawing(blank()); setHistory([]); setMessage("A fresh canvas."); } catch { setMessage("Couldn’t save the current drawing. Export it before starting a new one."); } }}>New</button><button type="button" disabled={!history.length} onClick={() => { dirty.current = true; setDrawing({ ...drawing, pixels: history[history.length - 1] }); setHistory(history.slice(0, -1)); }}>Undo</button><button type="button" className="os-primary" onClick={() => savedAction()}>Save drawing</button></div>
    <div className="paint-workbench"><aside><div className="paint-tools" role="group" aria-label="Drawing tools">{["pen", "fill", "eraser"].map((entry) => <button key={entry} type="button" aria-pressed={tool === entry} onClick={() => setTool(entry)}>{entry}</button>)}</div><div className="paint-palette" role="group" aria-label="Paint colors">{COLORS.map((entry, index) => <button key={index} type="button" aria-label={`Color ${index + 1}`} title={entry} aria-pressed={color === index} style={{ background: entry }} onClick={() => { setColor(index); if (tool === "eraser") setTool("pen"); }} />)}</div><button type="button" onClick={() => savedAction(useWallpaper)}>Use as wallpaper</button><button type="button" onClick={() => downloadFile(renderImage(drawing.pixels), drawing.title)}>Export PNG</button></aside>
      <div className="paint-canvas-wrap"><canvas ref={canvas} width={320} height={320} role="img" aria-label="Pixel canvas. Arrow keys move, Space paints." tabIndex={0}
        onPointerDown={(event) => { event.preventDefault(); event.currentTarget.focus(); event.currentTarget.setPointerCapture(event.pointerId); remember(); const next = point(event); mark(next); if (tool !== "fill") dragging.current = next; }}
        onPointerMove={(event) => { if (dragging.current) { const next = point(event); mark(next, dragging.current); dragging.current = next; } }} onPointerUp={() => { dragging.current = null; }} onPointerCancel={() => { dragging.current = null; }} onLostPointerCapture={() => { dragging.current = null; }}
        onKeyDown={(event) => { if (event.key.startsWith("Arrow")) { event.preventDefault(); setCursor({ x: Math.max(0, Math.min(31, cursor.x + (event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0))), y: Math.max(0, Math.min(31, cursor.y + (event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0))) }); } else if (event.code === "Space") { event.preventDefault(); remember(); mark(cursor); } }} /></div></div>
    <p className="os-status" role="status">{message}</p>
  </div>;
}
