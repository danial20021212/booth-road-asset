import "./env.js";
import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { listImages, MODE_NAMES } from "./detect.js";

const here = path.dirname(fileURLToPath(import.meta.url));

// The same folders detect.js reads saved results from. Keep these in step with it.
const CACHE_DIRS = {
  assets: path.join(here, "cache"),
  defects: path.join(here, "cache", "defects"),
};

const fail = (status, message) => Object.assign(new Error(message), { status });

// ---------- Who may edit ----------
// Editing is switched off unless ADMIN_KEY is set in .env. The key travels in the x-admin-key header.
const failures = new Map(); // ip -> [timestamps of wrong keys], so the key can't be guessed by trial and error

export function checkAdmin(req) {
  const expected = process.env.ADMIN_KEY;
  if (!expected) throw fail(403, "Editing is switched off. Set ADMIN_KEY in the server .env to turn it on.");

  const ip = req.ip || "unknown";
  const now = Date.now();
  const recent = (failures.get(ip) || []).filter((t) => now - t < 60_000);
  if (recent.length >= 10) throw fail(429, "Too many wrong keys. Wait a minute and try again.");

  const given = Buffer.from(String(req.get("x-admin-key") || ""));
  const want = Buffer.from(expected);
  const ok = given.length === want.length && crypto.timingSafeEqual(given, want);
  if (!ok) {
    recent.push(now);
    failures.set(ip, recent);
    throw fail(401, "Wrong admin key");
  }
}

// ---------- What may be saved ----------
const isNum = (v) => typeof v === "number" && Number.isFinite(v);
const text = (v, max) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);

// Takes whatever the browser sent and returns clean detections in the same format the AI results use:
// { label, box_2d: [ymin, xmin, ymax, xmax] on a 0-1000 scale, shape, main_color, category, confidence }
export function sanitizeDetections(input) {
  if (!Array.isArray(input)) throw fail(400, "detections must be a list");
  if (input.length > 500) throw fail(400, "Too many boxes");

  return input.map((d, i) => {
    const n = i + 1;
    const label = text(d?.label, 80)?.toLowerCase(); // same lowercase labels the AI results use
    if (!label) throw fail(400, `Box ${n} has no label`);

    const b = d.box_2d;
    if (!Array.isArray(b) || b.length !== 4 || !b.every(isNum)) throw fail(400, `Box ${n} has bad coordinates`);
    const [ymin, xmin, ymax, xmax] = b.map((v) => Math.min(1000, Math.max(0, Math.round(v))));
    if (ymax <= ymin || xmax <= xmin) throw fail(400, `Box ${n} has no size`);

    const confidence = isNum(d.confidence) ? Math.min(1, Math.max(0, d.confidence)) : 1;
    return {
      label,
      box_2d: [ymin, xmin, ymax, xmax],
      shape: text(d.shape, 40),
      main_color: text(d.main_color, 40),
      category: text(d.category, 60),
      confidence: Math.round(confidence * 100) / 100,
    };
  });
}

// ---------- Saving ----------
export async function saveEdited(mode, id, detections) {
  if (!MODE_NAMES.includes(mode)) throw fail(400, `Unknown mode "${mode}"`);
  if (!/^[\w-]+$/.test(id)) throw fail(400, "Invalid image id");

  // Only frames that really exist can be edited, so nothing stray is ever written.
  const images = await listImages(mode).catch(() => []);
  if (!images.some((img) => img.id === id)) throw fail(404, `No image named "${id}"`);

  const dir = CACHE_DIRS[mode];
  const file = path.join(dir, `${id}.json`);
  await fs.mkdir(dir, { recursive: true });

  // Keep the very first version (the AI's own result) next to it, once, so edits can always be undone by hand.
  // COPYFILE_EXCL makes this do nothing if a backup already exists or there is nothing to back up.
  await fs.copyFile(file, path.join(dir, `${id}.original.json`), fs.constants.COPYFILE_EXCL).catch(() => {});

  // Write to a temporary file first, then swap it in, so a crash can never leave half a file behind.
  const tmp = `${file}.${process.pid}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(detections, null, 2));
  await fs.rename(tmp, file);
}