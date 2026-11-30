import React, { useCallback, useEffect, useRef, useState } from "react";
import { IMAGES } from "./data/images";
import { DEFECT_IMAGES } from "./data/defectImages";
import { clearUploads, detect, detectUpload } from "./api";
import { describe, IDLE_RESET_MS, MODES, REVEAL_STEP_MS } from "./constants";
import { useIdleReset } from "./hooks/useIdleReset";
import ModeSelect from "./components/ModeSelect";
import ImageGrid from "./components/ImageGrid";
import Stage from "./components/Stage";
import ClassChips from "./components/ClassChips";
import DetectionList from "./components/DetectionList";
import Spotlight from "./components/Spotlight";
import ChallengeModal from "./components/ChallengeModal";
import UploadBar from "./components/UploadBar";
import NumberToggle from "./components/NumberToggle";
import PageControls from "./components/PageControls";
import EditorModal from "./components/EditorModal";

const FRAMES = { assets: IMAGES, defects: DEFECT_IMAGES };
const PAGE_SIZE = 6; // the grid is 3 x 2

// Open the site with ?admin on the end of the address (for example https://your-site.vercel.app/?admin)
// to show the "Edit boxes" button. Visitors never see it. The server still needs the admin key to save.
const IS_ADMIN =
  typeof window !== "undefined" &&
  new URLSearchParams(window.location.search).has("admin");

// kind: null (home) -> "assets" | "defects"
// phase: "select" -> "ready" -> "scanning" -> "result"
const App = () => {
  const [kind, setKind] = useState(null);
  const [page, setPage] = useState(0); // which page of frames the grid shows
  const [phase, setPhase] = useState("select");
  const [image, setImage] = useState(null);
  const [ratio, setRatio] = useState(16 / 9);
  const [detections, setDetections] = useState([]);
  const [visibleCount, setVisibleCount] = useState(0);
  const [activeGroups, setActiveGroups] = useState(new Set());
  const [selected, setSelected] = useState(null); // detection number (n) or null
  const [showNumbers, setShowNumbers] = useState(true); // numbers on the boxes
  const [error, setError] = useState("");
  const [challengeOpen, setChallengeOpen] = useState(false);
  const [editorOpen, setEditorOpen] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false); // the file dialog is open, so don't reset to Home
  const runId = useRef(0); // lets us ignore a detection that finishes after the visitor moved on

  const cfg = kind ? MODES[kind] : null;

  const clearResults = () => {
    setDetections([]);
    setVisibleCount(0);
    setActiveGroups(new Set());
    setSelected(null);
    setError("");
  };

  // Back to the grid of frames (stays in the same mode).
  const backToGrid = useCallback(() => {
    runId.current += 1;
    setPhase("select");
    setImage(null);
    setDetections([]);
    setVisibleCount(0);
    setActiveGroups(new Set());
    setSelected(null);
    setError("");
    setChallengeOpen(false);
    setEditorOpen(false);
    clearUploads(); // forget any uploaded photo's result
    setPickerOpen(false);
  }, []);

  // Back to the two-button home screen. Also what the idle timer does.
  const goHome = useCallback(() => {
    backToGrid();
    setShowNumbers(true); // the next visitor starts with numbers on
    setPage(0);
    setKind(null);
  }, [backToGrid]);

  useIdleReset(kind !== null && !pickerOpen, IDLE_RESET_MS, goHome);

  const chooseKind = (k) => {
    backToGrid();
    setPage(0);
    setKind(k);
  };

  const pick = (img) => {
    runId.current += 1;
    clearResults();
    setImage(img);
    setPhase("ready");
  };

  const runDetection = async () => {
    const myRun = ++runId.current;
    clearResults();
    setPhase("scanning");
    try {
      const result = image.upload
        ? await detectUpload(image.src, kind)
        : await detect(image.id, kind);
      if (myRun !== runId.current) return;
      setDetections(result);
      setActiveGroups(new Set(result.map((d) => describe(d).group)));
      setPhase("result");
    } catch (e) {
      if (myRun !== runId.current) return;
      setError(
        e.status === 429
          ? "Too many uploads right now. Please wait a minute and try again."
          : e.status === 403
            ? "Photo uploads are switched off at this booth."
            : "Something went wrong. Please try again.",
      );
      setPhase("ready");
    }
  };

  // Reveal detections one by one after the scan finishes.
  useEffect(() => {
    if (phase !== "result" || visibleCount >= detections.length) return;
    const t = setTimeout(() => setVisibleCount((c) => c + 1), REVEAL_STEP_MS);
    return () => clearTimeout(t);
  }, [phase, visibleCount, detections.length]);

  const revealed = detections.slice(0, visibleCount);
  const shown = revealed.filter((d) => activeGroups.has(describe(d).group));
  const selectedDet = shown.find((d) => d.n === selected) || null;

  const toggleGroup = (group) => {
    setActiveGroups((prev) => {
      const next = new Set(prev);
      next.has(group) ? next.delete(group) : next.add(group);
      return next;
    });
    if (selectedDet && describe(selectedDet).group === group) setSelected(null);
  };

  // The editor saved new boxes for this frame: show them on the results screen straight away.
  const applyEdited = (list) => {
    setDetections(list);
    setVisibleCount(list.length);
    setActiveGroups(new Set(list.map((d) => describe(d).group)));
    setSelected(null);
  };

  const onGrid = kind !== null && phase === "select";

  return (
    <div className="flex h-screen w-screen select-none flex-col overflow-hidden bg-slate-950 p-8 text-slate-100">
      {/* Header */}
      <header className="mb-6 flex items-end justify-between">
        <div>
          <p className="font-mono text-lg uppercase tracking-[0.3em] text-cyan-400">
            {cfg ? cfg.eyebrow : "AI Road Inspection"}
          </p>
          <h1 className="text-5xl font-bold tracking-tight">
            {!cfg
              ? "What should the AI inspect?"
              : onGrid
                ? cfg.selectTitle
                : image.title}
          </h1>
        </div>
        {kind !== null && (
          <button
            onClick={onGrid ? goHome : backToGrid}
            className="rounded-full border-2 border-slate-600 px-8 py-3 text-2xl font-medium text-slate-300 transition hover:border-cyan-400 hover:text-white active:scale-95"
          >
            {onGrid ? "← Home" : "← Choose another"}
          </button>
        )}
      </header>

      {/* Body */}
      <main className="min-h-0 flex-1">
        {kind === null ? (
          <ModeSelect onPick={chooseKind} />
        ) : onGrid ? (
          <div className="flex h-full flex-col">
            <div className="min-h-0 flex-1">
              <ImageGrid
                key={`${kind}-${page}`}
                images={FRAMES[kind].slice(
                  page * PAGE_SIZE,
                  (page + 1) * PAGE_SIZE,
                )}
                offset={page * PAGE_SIZE}
                onPick={pick}
              />
            </div>
            {/* Pinned under the grid: upload on the left, page controls on the right. */}
            <footer className="mt-6 flex items-center justify-between">
              <UploadBar onPhoto={pick} onPickerOpen={setPickerOpen} />
              <PageControls
                page={page}
                pages={Math.ceil(FRAMES[kind].length / PAGE_SIZE)}
                onChange={setPage}
              />
            </footer>
          </div>
        ) : (
          <div className="flex h-full gap-8">
            <div className="min-h-0 min-w-0 flex-1">
              <Stage
                image={image}
                ratio={ratio}
                onRatio={setRatio}
                phase={phase}
                detections={shown}
                selected={selected}
                onSelect={setSelected}
                showNumbers={showNumbers}
              />
            </div>

            {/* Side panel */}
            <aside className="flex min-h-0 w-[32rem] shrink-0 flex-col gap-4 rounded-2xl bg-slate-900 p-6 ring-1 ring-slate-800">
              {phase === "ready" && (
                <>
                  <p className="text-2xl text-slate-300">{cfg.readyText}</p>
                  {error && <p className="text-xl text-red-400">{error}</p>}
                  <div className="mt-auto flex flex-col gap-4">
                    <button
                      onClick={() => setChallengeOpen(true)}
                      className="rounded-2xl border-2 border-amber-400 bg-amber-400/10 py-4 text-3xl font-bold text-amber-300 transition hover:bg-amber-400/20 active:scale-95"
                    >
                      Can you beat the AI?
                      <span className="block text-lg font-normal text-amber-200/80">
                        Draw your own boxes, then compare
                      </span>
                    </button>
                    <div className="relative overflow-hidden rounded-2xl">
                      <span className="absolute inset-0 animate-ping rounded-2xl bg-cyan-400/40" />
                      <button
                        onClick={runDetection}
                        className="relative w-full rounded-2xl bg-cyan-400 py-6 text-4xl font-bold text-slate-950 transition active:scale-95"
                      >
                        Detect {cfg.noun[1]}
                      </button>
                    </div>
                  </div>
                </>
              )}

              {phase === "scanning" && (
                <div className="my-auto text-center">
                  <p className="font-mono text-3xl text-cyan-400">Scanning…</p>
                  <p className="mt-3 text-xl text-slate-400">{cfg.scanText}</p>
                </div>
              )}

              {phase === "result" && (
                <>
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-baseline gap-3">
                      <p className="font-mono text-6xl font-bold text-cyan-400">
                        {revealed.length}
                      </p>
                      <p className="text-2xl text-slate-300">
                        road{" "}
                        {detections.length === 1 ? cfg.noun[0] : cfg.noun[1]}{" "}
                        found
                      </p>
                    </div>
                    <NumberToggle on={showNumbers} onChange={setShowNumbers} />
                  </div>

                  <ClassChips
                    detections={revealed}
                    activeGroups={activeGroups}
                    onToggle={toggleGroup}
                  />

                  {selectedDet ? (
                    <Spotlight
                      det={selectedDet}
                      src={image.src}
                      ratio={ratio}
                    />
                  ) : (
                    <p className="text-lg text-slate-500">
                      Tap a box or a row to zoom in on it
                    </p>
                  )}

                  <DetectionList
                    detections={shown}
                    selected={selected}
                    onSelect={setSelected}
                  />

                  {IS_ADMIN && !image.upload && (
                    <button
                      onClick={() => setEditorOpen(true)}
                      className="rounded-2xl border-2 border-dashed border-emerald-400 bg-emerald-400/10 py-3 text-xl font-semibold text-emerald-300 transition hover:bg-emerald-400/20 active:scale-95"
                    >
                      ✎ Edit boxes (admin)
                    </button>
                  )}

                  <div className="grid grid-cols-2 gap-3">
                    <button
                      onClick={runDetection}
                      className="rounded-2xl border-2 border-cyan-400 py-3 text-xl font-semibold text-cyan-300 transition active:scale-95"
                    >
                      Scan again
                    </button>
                    <button
                      onClick={backToGrid}
                      className="rounded-2xl bg-cyan-400 py-3 text-xl font-bold text-slate-950 transition active:scale-95"
                    >
                      Try another
                    </button>
                  </div>
                </>
              )}
            </aside>
          </div>
        )}
      </main>

      {challengeOpen && image && (
        <ChallengeModal
          image={image}
          ratio={ratio}
          kind={kind}
          onClose={() => setChallengeOpen(false)}
        />
      )}

      {editorOpen && image && !image.upload && (
        <EditorModal
          image={image}
          ratio={ratio}
          kind={kind}
          detections={detections}
          onSaved={applyEdited}
          onClose={() => setEditorOpen(false)}
        />
      )}
    </div>
  );
};

export default App;
