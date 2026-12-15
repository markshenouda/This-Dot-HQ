import type { BoardNote } from "@shared/protocol";
import type { WhiteboardView } from "../whiteboardView";

type Pen = CanvasRenderingContext2D;
const MARKER = '"Chalkboard SE", "Comic Sans MS", "Trebuchet MS", sans-serif';
const PAPER = ["#ffe78c", "#a8e3d0", "#ffbeaa", "#bddffa", "#ead0ef", "#ffe999"];
const INK = "#23485c";

// Wrap by word where possible. Even a pasted URL must stay on its own paper.
function linesFor(ctx: Pen, text: string, width: number) {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(" ")) {
    const next = line ? line + " " + word : word;
    if (ctx.measureText(next).width <= width) {
      line = next;
      continue;
    }
    if (line) lines.push(line);
    line = "";
    for (const char of word) {
      if (ctx.measureText(line + char).width > width) {
        lines.push(line);
        line = "";
      }
      line += char;
    }
  }
  return [...lines, line];
}

function sticky(ctx: Pen, note: BoardNote, index: number, width: number, height: number) {
  ctx.save();
  ctx.rotate([-0.025, 0.018, -0.012, 0.016, -0.018, 0.027][index]);
  ctx.translate(-width / 2, -height / 2);
  const pad = Math.min(width * 0.055, height * 0.1);
  const wrap = width - 2 * pad;
  const paper = ctx.createLinearGradient(0, 0, 0, height);
  paper.addColorStop(0, "#0001");
  paper.addColorStop(0.14, "#fff0");
  paper.addColorStop(1, "#fff4");
  ctx.shadowColor = "#342b2440";
  ctx.shadowBlur = 8;
  ctx.shadowOffsetY = 6;
  ctx.fillStyle = PAPER[index];
  ctx.fillRect(0, 0, width, height);
  ctx.shadowColor = "transparent";
  ctx.fillStyle = paper;
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = "#785b2717";
  ctx.beginPath();
  ctx.moveTo(width - pad, height);
  ctx.lineTo(width, height - pad);
  ctx.lineTo(width, height);
  ctx.fill();

  const signature = Math.min(22, Math.max(12, height * 0.115));
  ctx.font = 'bold ' + signature + 'px Arial, sans-serif';
  ctx.fillStyle = "#385451";
  ctx.fillText("— " + note.author, pad, height - pad * 0.85, wrap);
  const room = height - signature - pad * 2;
  let size = Math.floor(Math.min(31, height * 0.19, width * 0.083));
  let lines: string[];
  do {
    ctx.font = size + "px " + MARKER;
    lines = linesFor(ctx, note.text, wrap);
    if (lines.length * size * 1.18 <= room || size <= 11) break;
    size--;
  } while (true);
  ctx.fillStyle = "#243a42";
  ctx.textBaseline = "middle";
  const step = Math.min(size * 1.18, room / lines.length);
  lines.forEach((line, i) => ctx.fillText(line, pad, pad + room / 2 + (i - (lines.length - 1) / 2) * step, wrap));
  ctx.restore();
}

function paperPlane(ctx: Pen, x: number, y: number, scale: number) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  ctx.strokeStyle = "#468e89";
  ctx.lineWidth = 3;
  ctx.setLineDash([6, 8]);
  ctx.stroke(new Path2D("M-200 0 C-135 50 -95 -44 -130 -10 C-155 18 -101 42 -46 6"));
  ctx.setLineDash([]);
  ctx.strokeStyle = INK;
  ctx.lineWidth = 4;
  ctx.stroke(new Path2D("M-40 -4 L28 -24 L4 25 L-10 10 L-25 19 L-23 4 Z M-23 4 L28 -24 L-10 10"));
  ctx.restore();
}

function emptyBoard(ctx: Pen, width: number, height: number) {
  ctx.save();
  ctx.translate(width / 2, height / 2);
  const scale = Math.min(width / 420, height / 250);
  ctx.scale(scale, scale);
  ctx.rotate(-0.06);
  ctx.fillStyle = "#ffe389";
  ctx.shadowColor = "#443b2933";
  ctx.shadowOffsetY = 6;
  ctx.shadowBlur = 9;
  ctx.fillRect(-54, -94, 108, 100);
  ctx.shadowColor = "transparent";
  ctx.fillStyle = "#e2bd6a";
  ctx.fillRect(-22, -102, 44, 16);
  ctx.lineWidth = 5;
  ctx.strokeStyle = INK;
  ctx.stroke(new Path2D("M-18 -60 v8 M18 -60 v8 M-25 -39 Q-4 -11 24 -38"));
  ctx.strokeStyle = "#cc674a";
  ctx.stroke(new Path2D("M-74 -72 l-12 -8 M-78 -53 h-18 M76 -65 l14 -10 M80 -46 h16"));
  ctx.fillStyle = INK;
  ctx.font = "bold 29px " + MARKER;
  ctx.textAlign = "center";
  ctx.fillText("Leave the first note!", 0, 55);
  ctx.strokeStyle = "#43827a";
  ctx.lineWidth = 4;
  ctx.stroke(new Path2D("M-28 77 Q-65 93 -140 96 l14 -11 M-140 96 l14 11"));
  ctx.restore();
}

/** Paint the shared Three.js texture, including while the camera is approaching. */
export function paintWhiteboard(ctx: Pen, notes: BoardNote[], view: WhiteboardView | null) {
  const { width, height, fullWidth, header, footer, page, columns, rows } = view ?? {
    width: 1050, height: 500, fullWidth: 1050, header: 75, footer: 90, page: 0, columns: 3, rows: 2,
  };
  ctx.save();
  ctx.scale(ctx.canvas.width / fullWidth, ctx.canvas.height / height);
  const board = ctx.createLinearGradient(0, 0, 0, height);
  board.addColorStop(0, "#e1e6de");
  board.addColorStop(0.045, "#f8f9f3");
  board.addColorStop(0.75, "#eff3ec");
  board.addColorStop(1, "#e5ebe5");
  ctx.fillStyle = board;
  ctx.fillRect(0, 0, fullWidth, height);
  ctx.translate((fullWidth - width) / 2, 0);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  const margin = Math.min(width * 0.04, height * 0.06);
  const size = Math.min(header * 0.56, width * 0.068);
  ctx.font = "bold " + size + "px " + MARKER;
  ctx.fillStyle = INK;
  const title = "Office notes";
  const end = margin + ctx.measureText(title).width;
  ctx.fillText(title, margin, header * 0.68);
  ctx.strokeStyle = "#439185";
  ctx.lineWidth = size * 0.085;
  ctx.beginPath();
  ctx.moveTo(margin, header * 0.82);
  ctx.quadraticCurveTo(end * 0.6, header * 0.76, end + 8, header * 0.83);
  ctx.stroke();
  if (width > 640) paperPlane(ctx, width * 0.6, header * 0.5, Math.min(header / 86, width / 1080));
  ctx.translate(0, header);
  const available = height - header - footer;
  if (!notes.length) emptyBoard(ctx, width, available);
  const cell = (width - margin) / columns;
  const row = available / rows;
  const start = page * columns * rows;
  for (let i = 0; i < columns * rows && start + i < notes.length; i++) {
    ctx.save();
    ctx.translate(margin / 2 + (i % columns + 0.5) * cell, (Math.floor(i / columns) + 0.5) * row);
    sticky(ctx, notes[notes.length - 1 - start - i], start + i, cell * 0.93, row * 0.89);
    ctx.restore();
  }
  ctx.restore();
}
