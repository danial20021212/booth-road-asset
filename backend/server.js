import "./env.js";
import express from "express";
import cors from "cors";
import { detectBuffer, detectImage, listImages } from "./detect.js";
import { allowUpload, parseImageUpload, uploadsEnabled } from "./uploads.js";
import { checkAdmin, sanitizeDetections, saveEdited } from "./editor.js";

const app = express();
const PORT = process.env.PORT || 8000;

app.set("trust proxy", true); // behind ngrok, so the visitor's real address is used for the upload limit
// CORS_ORIGIN lists the addresses allowed to use this server, separated by commas, for example
// https://your-app.vercel.app,http://localhost:5173. If it isn't set, any address is allowed.
const allowedOrigins = (process.env.CORS_ORIGIN || "").split(",").map((o) => o.trim().replace(/\/$/, "")).filter(Boolean);
app.use(cors({ origin: allowedOrigins.length ? allowedOrigins : true }));

app.get("/api/health", (req, res) => {
  res.json({
    ok: true,
    hasKey: Boolean(process.env.ROBOFLOW_API_KEY),
    cacheOnly: process.env.CACHE_ONLY === "1",
    uploads: uploadsEnabled(),
    editing: Boolean(process.env.ADMIN_KEY),
  });
});

// GET /api/images/assets  or  /api/images/defects
app.get("/api/images/:mode", async (req, res) => {
  try {
    res.json(await listImages(req.params.mode));
  } catch (e) {
    res.status(e.status || 500).json({ error: e.message });
  }
});

async function runDetect(mode, req, res) {
  const { id } = req.params;
  const started = Date.now();
  try {
    const { detections, cached } = await detectImage(mode, id, { fresh: req.query.fresh === "1" });
    console.log(`[detect:${mode}] ${id}: ${detections.length} objects, ${cached ? "cached" : "live"}, ${Date.now() - started}ms`);
    res.json({ detections, cached });
  } catch (e) {
    console.error(`[detect:${mode}] ${id} failed:`, e.message);
    res.status(e.status || 500).json({ error: e.message });
  }
}

// POST /api/detect/assets/road-01       road assets (saved result if there is one, otherwise calls Roboflow)
// POST /api/detect/defects/defect-01    road defects
// Add ?fresh=1 to ignore the saved result and call Roboflow again.
app.post("/api/detect/:mode/:id", (req, res) => runDetect(req.params.mode, req, res));

// Old address, still works for road assets: POST /api/detect/road-01
app.post("/api/detect/:id", (req, res) => runDetect("assets", req, res));

// POST /api/detect-upload/assets   body: { "image": "data:image/jpeg;base64,..." }
// A visitor's own photo. Always calls Roboflow live, nothing is saved. ALLOW_UPLOADS=0 switches it off.
app.post("/api/detect-upload/:mode", express.json({ limit: "15mb" }), async (req, res) => {
  const { mode } = req.params;
  const started = Date.now();
  try {
    if (!uploadsEnabled()) return res.status(403).json({ error: "Uploads are turned off" });
    if (!allowUpload(req.ip)) return res.status(429).json({ error: "Too many uploads, try again in a minute" });

    const buffer = parseImageUpload(req.body);
    const detections = await detectBuffer(mode, buffer);
    console.log(`[upload:${mode}] ${detections.length} objects, ${Math.round(buffer.length / 1024)}KB, ${Date.now() - started}ms`);
    res.json({ detections });
  } catch (e) {
    console.error(`[upload:${mode}] failed:`, e.message);
    res.status(e.status || 500).json({ error: e.message });
  }
});

// GET /api/admin/check   header: x-admin-key. Says whether the key is right, so the editor can unlock.
app.get("/api/admin/check", (req, res) => {
  try {
    checkAdmin(req);
    res.json({ ok: true });
  } catch (e) {
    res.status(e.status || 500).json({ error: e.message });
  }
});

// PUT /api/detections/assets/road-01   header: x-admin-key   body: { "detections": [...] }
// Replaces the saved result for one frame, so the booth shows the edited boxes from then on.
// Needs ADMIN_KEY in .env, otherwise editing is off.
app.put("/api/detections/:mode/:id", express.json({ limit: "2mb" }), async (req, res) => {
  const { mode, id } = req.params;
  try {
    checkAdmin(req);
    const detections = sanitizeDetections(req.body?.detections);
    await saveEdited(mode, id, detections);
    console.log(`[edit:${mode}] ${id}: saved ${detections.length} boxes`);
    res.json({ ok: true, count: detections.length });
  } catch (e) {
    console.error(`[edit:${mode}] ${id} failed:`, e.message);
    res.status(e.status || 500).json({ error: e.message });
  }
});

// Errors from the body parser (for example a file that is too large) come back as JSON too.
app.use((err, req, res, next) => {
  res.status(err.status || 500).json({ error: err.message });
});

app.listen(PORT, () => console.log(`Booth server running on http://localhost:${PORT}`));