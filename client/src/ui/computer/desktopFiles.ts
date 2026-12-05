import { useEffect, useState } from "react";

export interface DesktopFile {
  id: string;
  kind: "drawing" | "photo";
  title: string;
  image: string;
  created: number;
  pixels?: number[];
}
export const FILES_CHANGED = "branch-files-changed";
export const filesKey = (name: string) => `clocked-in:branch-os:files:${name.toLowerCase()}`;
export const notesKey = (name: string) => `clocked-in:branch-os:notes:${name.toLowerCase()}:v2`;
export const notifyFiles = () => window.dispatchEvent(new Event(FILES_CHANGED));

export function readFiles(name: string): DesktopFile[] {
  try {
    const data: unknown = JSON.parse(localStorage.getItem(filesKey(name)) ?? "[]");
    return Array.isArray(data) ? data.filter((file): file is DesktopFile => file && typeof file.id === "string" &&
      ["drawing", "photo"].includes(file.kind) && typeof file.title === "string" && typeof file.created === "number" &&
      typeof file.image === "string" && file.image.startsWith("data:image/png;base64,") && file.image.length < 1_000_000 &&
      (file.kind !== "drawing" || (Array.isArray(file.pixels) && file.pixels.length === 1024 && file.pixels.every((pixel: unknown) => Number.isInteger(pixel) && Number(pixel) >= 0 && Number(pixel) < 16)))).slice(0, 32) : [];
  } catch { return []; }
}

export function saveFile(name: string, file: DesktopFile) {
  const existing = readFiles(name);
  if (existing.length >= 32 && !existing.some((entry) => entry.id === file.id)) throw new Error("File Cabinet is full. Remove a picture to make room.");
  localStorage.setItem(filesKey(name), JSON.stringify([file, ...existing.filter((entry) => entry.id !== file.id)]));
  notifyFiles();
}
export function removeFile(name: string, id: string) {
  localStorage.setItem(filesKey(name), JSON.stringify(readFiles(name).filter((file) => file.id !== id)));
  notifyFiles();
}
export function useDesktopFiles(name: string) {
  const [files, setFiles] = useState(() => readFiles(name));
  useEffect(() => {
    const refresh = () => setFiles(readFiles(name));
    refresh();
    window.addEventListener(FILES_CHANGED, refresh);
    window.addEventListener("storage", refresh);
    return () => { window.removeEventListener(FILES_CHANGED, refresh); window.removeEventListener("storage", refresh); };
  }, [name]);
  return files;
}
export function downloadFile(image: string, title: string) {
  const link = document.createElement("a");
  link.href = image;
  link.download = `${title.replace(/[^a-z0-9 _-]/gi, "").slice(0, 70) || "This Dot picture"}.png`;
  link.click();
}
