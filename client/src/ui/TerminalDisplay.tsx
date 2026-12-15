import { useEffect, useRef } from "react";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import "@xterm/xterm/css/xterm.css";

const colors = { input: 96, error: 91, event: 92, output: 37 };
export type Line = { kind: keyof typeof colors; text: string };

// The separate native command line retains IME, touch keyboard and screen reader support.
export default function TerminalDisplay({ lines, focus }: { lines: Line[]; focus: () => void }) {
  const host = useRef<HTMLDivElement>(null);
  const terminal = useRef<Terminal>(null);
  const previous = useRef<Line[]>([]);
  useEffect(() => {
    const element = host.current!;
    const term = new Terminal({
      convertEol: true,
      disableStdin: true,
      scrollback: 2500,
      fontSize: 14,
      fontFamily: "Menlo, Consolas, monospace",
      lineHeight: 1.2,
      theme: {
        background: "#041211",
        foreground: "#e4f4ef",
        white: "#e4f4ef",
        brightGreen: "#80e3a5",
        brightCyan: "#6cdfe5",
      },
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(element);
    terminal.current = term;
    term.write("\x1b[?25l");
    if (term.textarea) term.textarea.tabIndex = -1;
    const resize = () => {
      if (element.clientWidth && element.clientHeight) fit.fit();
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(element);
    return () => {
      observer.disconnect();
      term.dispose();
      terminal.current = null;
      previous.current = [];
    };
  }, []);
  useEffect(() => {
    const term = terminal.current!;
    const old = previous.current;
    const offset = old.length ? lines.lastIndexOf(old[old.length - 1]) + 1 : 0;
    if (!offset) term.write("\x1b[2J\x1b[3J\x1b[H");
    // Only the renderer emits control sequences, never file contents or operator input.
    for (const line of lines.slice(offset)) {
      const text = line.text.replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/g, " ");
      term.writeln("\x1b[" + colors[line.kind] + "m" + text + "\x1b[0m");
    }
    previous.current = lines;
  }, [lines]);
  return (
    <div className="dot-display">
      <div
        ref={host}
        className="dot-screen"
        aria-hidden="true"
        onClick={() => {
          if (!terminal.current?.hasSelection()) focus();
        }}
      />
      <div className="dot-transcript" role="log" aria-label="DOT/OS output" aria-live="polite">
        {lines.map((line, i) => (
          <div key={i} className={"dot-" + line.kind}>
            {line.text}
          </div>
        ))}
      </div>
    </div>
  );
}
