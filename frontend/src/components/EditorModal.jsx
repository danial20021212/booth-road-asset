import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  checkAdminKey,
  getAdminKey,
  rememberAdminKey,
  saveDetections,
} from "../api";
import { applyType, editTypesFor, typeFor } from "../lib/editTypes";
import NumberToggle from "./NumberToggle";

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const pct = (v) => `${v * 100}%`;

const MIN_SIZE = 0.004; // smallest a box edge can get, as a fraction of the image (the saved precision is 0.001)
const MIN_DRAG = 0.006; // a drag shorter than this while drawing is treated as a stray click
const ZOOMS = [1, 1.5, 2, 3, 4];

// Resize handles. Edges first, corners last so a corner wins when they overlap on a small box.
const HANDLES = [
  { m: "n", x: 0.5, y: 0, cursor: "ns-resize" },
  { m: "s", x: 0.5, y: 1, cursor: "ns-resize" },
  { m: "w", x: 0, y: 0.5, cursor: "ew-resize" },
  { m: "e", x: 1, y: 0.5, cursor: "ew-resize" },
  { m: "nw", x: 0, y: 0, cursor: "nwse-resize" },
  { m: "se", x: 1, y: 1, cursor: "nwse-resize" },
  { m: "ne", x: 1, y: 0, cursor: "nesw-resize" },
  { m: "sw", x: 0, y: 1, cursor: "nesw-resize" },
];

const rectOf = (d) => ({
  xmin: Math.min(d.x0, d.x1),
  xmax: Math.max(d.x0, d.x1),
  ymin: Math.min(d.y0, d.y1),
  ymax: Math.max(d.y0, d.y1),
});

const boxStyle = (b) => ({
  left: pct(b.xmin),
  top: pct(b.ymin),
  width: pct(b.xmax - b.xmin),
  height: pct(b.ymax - b.ymin),
});

// Admin editor for the saved boxes of one sample frame: move, resize, delete, retype and add boxes,
// then save them to the server so the booth shows the edited result from then on.
// detections: the frame's current boxes (as shown on the results screen). onSaved gets the saved list.
const EditorModal = ({ image, ratio, kind, detections, onSaved, onClose }) => {
  const types = useMemo(() => editTypesFor(kind), [kind]);
  const dense = types.length > 8;

  const nextId = useRef(detections.length + 1);
  const [boxes, setBoxes] = useState(() =>
    detections.map((d, i) => ({
      id: i + 1,
      label: d.label,
      category: d.category,
      shape: d.shape,
      main_color: d.main_color,
      confidence: d.confidence,
      box: { ...d.box },
    })),
  );
  const [selectedId, setSelectedId] = useState(null);
  const [tool, setTool] = useState("select"); // "select" (move, resize, retype) or "draw" (add boxes)
  const [drawType, setDrawType] = useState(types[0].key);
  const [drawing, setDrawing] = useState(null); // { x0, y0, x1, y1 } while dragging out a new box
  const [zoom, setZoom] = useState(1);
  const [showNumbers, setShowNumbers] = useState(true);

  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");
  const [confirmClose, setConfirmClose] = useState(false);

  const [unlocked, setUnlocked] = useState(false);
  const [keyInput, setKeyInput] = useState("");
  const [checking, setChecking] = useState(false);
  const keyRef = useRef(getAdminKey());

  const layerRef = useRef(null);
  const drag = useRef(null); // { id, mode, start, orig } while moving or resizing a box

  const selected = boxes.find((b) => b.id === selectedId) || null;
  const selectedIndex = selected ? boxes.indexOf(selected) : -1;

  // Any change to the boxes goes through here, so "unsaved changes" is always right.
  const mutate = useCallback((fn) => {
    setBoxes(fn);
    setDirty(true);
    setSaved(false);
  }, []);

  const removeBox = useCallback(
    (id) => {
      mutate((bs) => bs.filter((b) => b.id !== id));
      setSelectedId((cur) => (cur === id ? null : cur));
    },
    [mutate],
  );

  // ---- admin key ----
  // A key remembered from earlier in this browser tab unlocks the editor straight away.
  useEffect(() => {
    let alive = true;
    if (keyRef.current) {
      checkAdminKey(keyRef.current)
        .then(() => alive && setUnlocked(true))
        .catch(() => {});
    }
    return () => {
      alive = false;
    };
  }, []);

  const unlock = async () => {
    const key = keyInput.trim();
    if (!key) return;
    setChecking(true);
    setError("");
    try {
      await checkAdminKey(key);
      keyRef.current = key;
      rememberAdminKey(key);
      setUnlocked(true);
    } catch (e) {
      setError(e.status ? e.message : "Couldn't reach the server.");
    } finally {
      setChecking(false);
    }
  };

  // ---- picking a type ----
  const pickerDisabled = tool === "select" && !selected;
  const activeKey =
    tool === "select"
      ? selected
        ? typeFor(selected, types).key
        : null
      : drawType;

  const chooseType = (t) => {
    if (tool === "select" && selected) {
      mutate((bs) =>
        bs.map((b) => (b.id === selected.id ? applyType(b, t) : b)),
      );
    } else if (tool === "draw") {
      setDrawType(t.key);
    }
  };

  // ---- moving and resizing ----
  const point = (e) => {
    const r = layerRef.current.getBoundingClientRect();
    return {
      x: clamp((e.clientX - r.left) / r.width, 0, 1),
      y: clamp((e.clientY - r.top) / r.height, 0, 1),
    };
  };

  const startDrag = (e, id, mode) => {
    e.stopPropagation();
    if (!unlocked || tool !== "select") return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const b = boxes.find((x) => x.id === id);
    drag.current = { id, mode, start: point(e), orig: { ...b.box } };
    setSelectedId(id);
  };

  const moveDrag = (e) => {
    const d = drag.current;
    if (!d) return;
    const p = point(e);
    const dx = p.x - d.start.x;
    const dy = p.y - d.start.y;
    const o = d.orig;
    let { xmin, ymin, xmax, ymax } = o;

    if (d.mode === "move") {
      const w = o.xmax - o.xmin;
      const h = o.ymax - o.ymin;
      xmin = clamp(o.xmin + dx, 0, 1 - w);
      ymin = clamp(o.ymin + dy, 0, 1 - h);
      xmax = xmin + w;
      ymax = ymin + h;
    } else {
      if (d.mode.includes("w")) xmin = clamp(o.xmin + dx, 0, o.xmax - MIN_SIZE);
      if (d.mode.includes("e")) xmax = clamp(o.xmax + dx, o.xmin + MIN_SIZE, 1);
      if (d.mode.includes("n")) ymin = clamp(o.ymin + dy, 0, o.ymax - MIN_SIZE);
      if (d.mode.includes("s")) ymax = clamp(o.ymax + dy, o.ymin + MIN_SIZE, 1);
    }
    mutate((bs) =>
      bs.map((b) =>
        b.id === d.id ? { ...b, box: { xmin, ymin, xmax, ymax } } : b,
      ),
    );
  };

  const endDrag = () => {
    drag.current = null;
  };

  // ---- drawing a new box ----
  const onLayerDown = (e) => {
    if (!unlocked) return;
    if (tool === "draw") {
      e.currentTarget.setPointerCapture(e.pointerId);
      const p = point(e);
      setDrawing({ x0: p.x, y0: p.y, x1: p.x, y1: p.y });
    } else {
      setSelectedId(null); // a click on empty image deselects
    }
  };

  const onLayerMove = (e) => {
    if (!drawing) return;
    const p = point(e);
    setDrawing((d) => d && { ...d, x1: p.x, y1: p.y });
  };

  const onLayerUp = () => {
    if (!drawing) return;
    const r = rectOf(drawing);
    setDrawing(null);
    if (r.xmax - r.xmin < MIN_DRAG || r.ymax - r.ymin < MIN_DRAG) return;

    const type = types.find((t) => t.key === drawType) || types[0];
    const id = nextId.current++;
    mutate((bs) => [
      ...bs,
      {
        id,
        label: type.label,
        category: type.category,
        shape: null,
        main_color: null,
        confidence: 1,
        box: r,
      },
    ]);
    setSelectedId(id);
  };

  const switchTool = (t) => {
    setTool(t);
    setDrawing(null);
    drag.current = null;
  };

  // ---- keyboard: Delete removes, arrows nudge (Shift = bigger steps), Esc deselects ----
  useEffect(() => {
    const onKey = (e) => {
      if (!unlocked || selectedId == null) return;
      const tag = e.target?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;

      if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault();
        removeBox(selectedId);
      } else if (e.key === "Escape") {
        setSelectedId(null);
      } else if (e.key.startsWith("Arrow")) {
        e.preventDefault();
        const step = e.shiftKey ? 0.005 : 0.001;
        const dx =
          e.key === "ArrowLeft" ? -step : e.key === "ArrowRight" ? step : 0;
        const dy =
          e.key === "ArrowUp" ? -step : e.key === "ArrowDown" ? step : 0;
        mutate((bs) =>
          bs.map((b) => {
            if (b.id !== selectedId) return b;
            const w = b.box.xmax - b.box.xmin;
            const h = b.box.ymax - b.box.ymin;
            const xmin = clamp(b.box.xmin + dx, 0, 1 - w);
            const ymin = clamp(b.box.ymin + dy, 0, 1 - h);
            return {
              ...b,
              box: { xmin, ymin, xmax: xmin + w, ymax: ymin + h },
            };
          }),
        );
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [unlocked, selectedId, removeBox, mutate]);

  // Keep the selected box's row in view in the list.
  useEffect(() => {
    if (selectedId != null)
      document
        .getElementById(`edit-row-${selectedId}`)
        ?.scrollIntoView({ block: "nearest" });
  }, [selectedId]);

  // ---- saving and closing ----
  const save = async () => {
    setSaving(true);
    setError("");
    try {
      const prepared = await saveDetections(
        kind,
        image.id,
        boxes,
        keyRef.current,
      );
      setDirty(false);
      setSaved(true);
      onSaved(prepared);
    } catch (e) {
      if (e.status === 401 || e.status === 403) setUnlocked(false);
      setError(
        e.status
          ? e.message
          : "Couldn't reach the server. Your changes are still here, try Save again.",
      );
    } finally {
      setSaving(false);
    }
  };

  const requestClose = () => (dirty ? setConfirmClose(true) : onClose());

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-slate-950 p-8 text-slate-100">
      <header className="mb-6 flex items-end justify-between">
        <div>
          <p className="font-mono text-lg uppercase tracking-[0.3em] text-emerald-400">
            Admin · {image.title}
          </p>
          <h1 className="text-5xl font-bold tracking-tight">Edit detections</h1>
        </div>
        <button
          onClick={requestClose}
          className="rounded-full border-2 border-slate-600 px-8 py-3 text-2xl font-medium text-slate-300 transition hover:border-emerald-400 hover:text-white active:scale-95"
        >
          ✕ Close
        </button>
      </header>

      <div className="flex min-h-0 flex-1 gap-8">
        {/* Image */}
        <div className="relative min-h-0 min-w-0 flex-1">
          <div className="absolute left-3 top-3 z-40 flex items-center gap-3 rounded-xl bg-slate-950/85 px-3 py-2 ring-1 ring-slate-600">
            <button
              onClick={() =>
                setZoom(ZOOMS[Math.max(0, ZOOMS.indexOf(zoom) - 1)])
              }
              disabled={zoom === ZOOMS[0]}
              className="h-9 w-9 rounded-lg bg-slate-800 text-2xl font-bold text-white disabled:opacity-30"
              aria-label="Zoom out"
            >
              −
            </button>
            <span className="w-14 text-center font-mono text-lg">
              {Math.round(zoom * 100)}%
            </span>
            <button
              onClick={() =>
                setZoom(
                  ZOOMS[Math.min(ZOOMS.length - 1, ZOOMS.indexOf(zoom) + 1)],
                )
              }
              disabled={zoom === ZOOMS[ZOOMS.length - 1]}
              className="h-9 w-9 rounded-lg bg-slate-800 text-2xl font-bold text-white disabled:opacity-30"
              aria-label="Zoom in"
            >
              +
            </button>
          </div>

          <div className="flex h-full w-full overflow-auto rounded-2xl bg-slate-900 [container-type:size]">
            <div
              ref={layerRef}
              onPointerDown={onLayerDown}
              onPointerMove={onLayerMove}
              onPointerUp={onLayerUp}
              onPointerCancel={() => {
                setDrawing(null);
                endDrag();
              }}
              className={`relative m-auto shrink-0 touch-none ring-1 ring-emerald-500/40 ${
                tool === "draw" && unlocked ? "cursor-crosshair" : ""
              }`}
              style={{
                width: `calc(min(100cqw, 100cqh * ${ratio}) * ${zoom})`,
                aspectRatio: ratio,
              }}
            >
              <img
                src={image.src}
                alt={image.title}
                draggable={false}
                className="pointer-events-none absolute inset-0 h-full w-full"
              />

              {boxes.map((b, i) => {
                const type = typeFor(b, types);
                const sel = b.id === selectedId;
                const { ymin } = b.box;
                const canDrag = unlocked && tool === "select";
                return (
                  <div
                    key={b.id}
                    onPointerDown={(e) => startDrag(e, b.id, "move")}
                    onPointerMove={moveDrag}
                    onPointerUp={endDrag}
                    onPointerCancel={endDrag}
                    className={`absolute ${sel ? "z-20" : "z-10"} ${canDrag ? "cursor-move" : "pointer-events-none"}`}
                    style={{
                      ...boxStyle(b.box),
                      border: `${sel ? 3 : 2}px solid ${type.color}`,
                      background: `${type.color}${sel ? "33" : "1a"}`,
                      boxShadow: sel
                        ? `0 0 0 2px #020617, 0 0 20px 4px ${type.color}99`
                        : "none",
                    }}
                  >
                    {(showNumbers || sel) && (
                      <span
                        className={`pointer-events-none absolute left-1/2 flex -translate-x-1/2 items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 font-mono text-sm font-bold text-slate-950 ${
                          ymin < 0.05 ? "top-full mt-1" : "bottom-full mb-1"
                        }`}
                        style={{ background: type.color }}
                      >
                        {showNumbers && i + 1}
                        {sel && <span className="font-sans">{type.name}</span>}
                      </span>
                    )}

                    {sel &&
                      canDrag &&
                      HANDLES.map((h) => (
                        <span
                          key={h.m}
                          onPointerDown={(e) => startDrag(e, b.id, h.m)}
                          className="absolute h-4 w-4 rounded-sm border-2 border-slate-950 bg-white"
                          style={{
                            left: pct(h.x),
                            top: pct(h.y),
                            transform: "translate(-50%, -50%)",
                            cursor: h.cursor,
                          }}
                        />
                      ))}
                  </div>
                );
              })}

              {/* The box being drawn */}
              {drawing && (
                <div
                  className="pointer-events-none absolute rounded-sm border-[3px] border-dashed"
                  style={{
                    ...boxStyle(rectOf(drawing)),
                    borderColor: (
                      types.find((t) => t.key === drawType) || types[0]
                    ).color,
                    background: `${(types.find((t) => t.key === drawType) || types[0]).color}22`,
                  }}
                />
              )}
            </div>
          </div>
        </div>

        {/* Side panel */}
        <aside
          className={`flex min-h-0 shrink-0 flex-col gap-4 rounded-2xl bg-slate-900 p-6 ring-1 ring-slate-800 ${
            dense ? "w-[40rem]" : "w-[32rem]"
          }`}
        >
          {!unlocked ? (
            <div className="my-auto space-y-4">
              <p className="text-3xl font-semibold text-white">Admin key</p>
              <p className="text-lg text-slate-400">
                Enter the value of{" "}
                <span className="font-mono text-slate-200">ADMIN_KEY</span> from
                the server's .env file to edit the saved boxes.
              </p>
              <input
                type="password"
                autoFocus
                value={keyInput}
                onChange={(e) => setKeyInput(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && unlock()}
                placeholder="Admin key"
                className="w-full select-text rounded-xl bg-slate-800 px-4 py-3 text-2xl text-white outline-none ring-2 ring-slate-600 focus:ring-emerald-400"
              />
              {error && <p className="text-lg text-red-400">{error}</p>}
              <button
                onClick={unlock}
                disabled={checking || !keyInput.trim()}
                className="w-full rounded-2xl bg-emerald-400 py-4 text-2xl font-bold text-slate-950 transition active:scale-95 disabled:opacity-40"
              >
                {checking ? "Checking…" : "Unlock"}
              </button>
            </div>
          ) : (
            <>
              {/* Tool */}
              <div className="grid grid-cols-2 gap-2 rounded-2xl bg-slate-800 p-1.5">
                {[
                  ["select", "Select / edit"],
                  ["draw", "+ Add box"],
                ].map(([k, label]) => (
                  <button
                    key={k}
                    onClick={() => switchTool(k)}
                    className={`rounded-xl py-3 text-xl font-semibold transition active:scale-95 ${
                      tool === k
                        ? "bg-emerald-400 text-slate-950"
                        : "text-slate-300"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <p className="text-base text-slate-500">
                {tool === "draw"
                  ? "Pick a type, then drag on the image to draw a box."
                  : "Click a box. Drag it to move, drag a white handle to resize. Delete removes it, arrow keys nudge it."}
              </p>

              {/* Type picker */}
              <div className="flex items-center justify-between gap-3">
                <p className="text-xl font-semibold text-white">
                  {tool === "draw"
                    ? "Type of the new box"
                    : selected
                      ? `Type of box ${selectedIndex + 1}`
                      : "Select a box to change its type"}
                </p>
                <NumberToggle
                  on={showNumbers}
                  onChange={setShowNumbers}
                  accent="bg-emerald-400"
                />
              </div>
              <div
                className={`grid max-h-[15rem] shrink-0 gap-2 overflow-y-auto pr-1 ${
                  dense ? "grid-cols-3" : "grid-cols-2"
                } ${pickerDisabled ? "pointer-events-none opacity-40" : ""}`}
              >
                {types.map((t) => {
                  const on = activeKey === t.key;
                  return (
                    <button
                      key={t.key}
                      onClick={() => chooseType(t)}
                      className={`flex items-center gap-2 rounded-xl border-2 px-3 py-2 text-left text-lg font-medium text-white transition active:scale-95 ${
                        on
                          ? "bg-slate-800"
                          : "border-transparent bg-slate-800/40 hover:bg-slate-800"
                      }`}
                      style={{ borderColor: on ? t.color : undefined }}
                    >
                      <span
                        className="h-3.5 w-3.5 shrink-0 rounded-full"
                        style={{ background: t.color }}
                      />
                      <span className="leading-tight">{t.name}</span>
                    </button>
                  );
                })}
              </div>

              {/* Boxes */}
              <p className="text-xl font-semibold text-white">
                Boxes{" "}
                <span className="font-mono text-emerald-300">
                  {boxes.length}
                </span>
              </p>
              <ul className="min-h-0 flex-1 space-y-2 overflow-y-auto pr-1">
                {boxes.length === 0 && (
                  <li className="text-lg text-slate-500">
                    No boxes. Use “+ Add box” to draw one.
                  </li>
                )}
                {boxes.map((b, i) => {
                  const type = typeFor(b, types);
                  const on = b.id === selectedId;
                  const sub =
                    [b.shape, b.main_color].filter(Boolean).join(" · ") ||
                    `${Math.round((b.confidence ?? 1) * 100)}%`;
                  return (
                    <li
                      key={b.id}
                      id={`edit-row-${b.id}`}
                      className="flex items-center gap-2"
                    >
                      <button
                        onClick={() => {
                          setSelectedId(on ? null : b.id);
                          if (!on) switchTool("select");
                        }}
                        className={`flex min-w-0 flex-1 items-center gap-4 rounded-xl border-2 px-4 py-2 text-left transition active:scale-[0.98] ${
                          on
                            ? "bg-slate-800"
                            : "border-transparent bg-slate-800/40 hover:bg-slate-800"
                        }`}
                        style={{ borderColor: on ? type.color : undefined }}
                      >
                        <span
                          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full font-mono text-lg font-bold text-slate-950"
                          style={{ background: type.color }}
                        >
                          {i + 1}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-xl font-semibold text-white">
                            {type.name}
                          </span>
                          <span className="block truncate text-base capitalize text-slate-400">
                            {sub}
                          </span>
                        </span>
                      </button>
                      <button
                        onClick={() => removeBox(b.id)}
                        className="h-12 w-12 shrink-0 rounded-xl border-2 border-slate-700 text-xl text-red-400 transition hover:border-red-400 active:scale-95"
                        aria-label={`Delete box ${i + 1}`}
                      >
                        ✕
                      </button>
                    </li>
                  );
                })}
              </ul>

              {/* Save */}
              <div className="space-y-2">
                {error && <p className="text-lg text-red-400">{error}</p>}
                {saved && !dirty && (
                  <p className="text-lg text-emerald-400">
                    Saved. The booth now uses these boxes.
                  </p>
                )}

                {confirmClose ? (
                  <div className="space-y-2">
                    <p className="text-xl font-semibold text-amber-300">
                      Discard your unsaved changes?
                    </p>
                    <div className="grid grid-cols-2 gap-3">
                      <button
                        onClick={() => setConfirmClose(false)}
                        className="rounded-2xl border-2 border-emerald-400 py-3 text-xl font-semibold text-emerald-300 transition active:scale-95"
                      >
                        Keep editing
                      </button>
                      <button
                        onClick={onClose}
                        className="rounded-2xl bg-red-500 py-3 text-xl font-bold text-white transition active:scale-95"
                      >
                        Discard
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-3">
                    <button
                      onClick={requestClose}
                      className="rounded-2xl border-2 border-slate-600 py-3 text-xl font-semibold text-slate-300 transition active:scale-95"
                    >
                      {dirty ? "Cancel" : "Done"}
                    </button>
                    <button
                      onClick={save}
                      disabled={!dirty || saving}
                      className="rounded-2xl bg-emerald-400 py-3 text-xl font-bold text-slate-950 transition active:scale-95 disabled:opacity-40"
                    >
                      {saving
                        ? "Saving…"
                        : dirty
                          ? "Save to server"
                          : "No changes"}
                    </button>
                  </div>
                )}
              </div>
            </>
          )}
        </aside>
      </div>
    </div>
  );
};

export default EditorModal;
