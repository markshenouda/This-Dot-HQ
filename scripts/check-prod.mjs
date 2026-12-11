#!/usr/bin/env node
/**
 * Fail the build if dev-only testing code leaks into the shipped bundle.
 *
 * The Game Lab lives at client/lab.html and is a separate Vite entry, so it
 * should never appear in client/dist. The same goes for test globals and any
 * future dev-only server switch.
 *
 *   node scripts/check-prod.mjs
 */
import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const targets = [
  { dir: join(root, "client/dist"), required: true },
  { dir: join(root, "dist/server"), required: false },
];
const markers = [
  ["__lab", "Game Lab global"],
  ["lab.html", "Game Lab page"],
  ["src/lab/", "Game Lab module"],
  ["__dotHq", "debug handle"],
  ["DEV_TOOLS", "dev-only server tools"],
  ["devWalk", "dev walker"],
];

async function* walk(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(path);
    else yield path;
  }
}

const leaks = [];
for (const target of targets) {
  if (!existsSync(target.dir)) {
    if (target.required) {
      console.error(`Missing ${relative(root, target.dir)}. Run "npm run build:client" first.`);
      process.exit(1);
    }
    continue;
  }
  for await (const path of walk(target.dir)) {
    const name = relative(root, path);
    if (name.endsWith("lab.html")) {
      leaks.push(`${name}: Game Lab page is in the build`);
      continue;
    }
    if (!/\.(?:js|css|html|json|txt|map)$/.test(path)) continue;
    const text = await readFile(path, "utf8");
    for (const [marker, label] of markers) {
      if (text.includes(marker)) leaks.push(`${name}: ${label} (${marker})`);
    }
  }
}

if (leaks.length) {
  console.error("Production bundle contains dev-only code:");
  for (const leak of [...new Set(leaks)]) console.error(`  - ${leak}`);
  process.exit(1);
}
console.log("Production bundle is clean: no Game Lab or dev-only markers.");
