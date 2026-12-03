import path from "node:path";
import fs from "node:fs";
import express from "express";
import { defineServer, defineRoom, listen } from "colyseus";
import { OfficeRoom } from "./rooms/OfficeRoom";

const port = Number(process.env.PORT ?? 2567);
const isProduction = process.env.NODE_ENV === "production";
const clientDist = path.resolve(process.cwd(), "client/dist");

const config = defineServer({
  rooms: {
    office: defineRoom(OfficeRoom, { private: false }),
    "office-private": defineRoom(OfficeRoom, { private: true }),
    "office-offsite": defineRoom(OfficeRoom, { private: true }),
  },
  express(app: express.Application) {
    app.use((req, res, next) => {
      res.setHeader("Access-Control-Allow-Origin", process.env.CORS_ORIGIN ?? "*");
      res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
      res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
      res.setHeader("Access-Control-Max-Age", "86400");
      if (req.method === "OPTIONS") {
        res.status(204).end();
        return;
      }
      next();
    });

    app.get("/health", (_req, res) => {
      res.json({ ok: true, service: "clocked-in", time: Date.now() });
    });

    if (isProduction && fs.existsSync(clientDist)) {
      app.use(express.static(clientDist, { index: false, maxAge: "1h" }));
      app.use((req, res, next) => {
        if (req.method !== "GET") return next();
        if (!req.accepts("html")) return next();
        if (
          req.path.startsWith("/matchmake") ||
          req.path.startsWith("/colyseus") ||
          req.path.startsWith("/health") ||
          req.path.startsWith("/assets")
        ) {
          return next();
        }
        res.sendFile(path.join(clientDist, "index.html"));
      });
    }
  },
});

await listen(config, port);
console.log(`[clocked-in] Colyseus listening on http://localhost:${port}`);
if (isProduction) {
  console.log(`[clocked-in] serving client from ${clientDist}`);
}
