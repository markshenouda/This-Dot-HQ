import "@fontsource/inter/400.css";
import "@fontsource/inter/500.css";
import "@fontsource/inter/600.css";
import "@fontsource/inter/700.css";
import "@fontsource/inter/800.css";
import "@fontsource/special-elite/400.css";
import "./styles.css";
import "./ui/gameTheme.css";
import "./ui/startup.css";
import { createRoot } from "react-dom/client";
import { App } from "./App";

async function boot() {
  try {
    await document.fonts.ready;
  } catch {
    // Fonts are a nice-to-have; never block the game on them.
  }
  const root = document.getElementById("root");
  if (!root) throw new Error("Missing #root");
  createRoot(root).render(<App />);
}

void boot();
