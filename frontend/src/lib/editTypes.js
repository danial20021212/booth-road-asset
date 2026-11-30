import { describe, MODES } from "../constants";

// Everything the editor lets you set a box to. Unlike the visitor-facing picker (which lumps all
// arrows into "Road arrow"), the editor keeps every arrow separate, because the saved label has to be exact.

const SIGN_CATEGORIES = [
  "warning",
  "regulatory_prohibitive",
  "regulatory_mandatory",
  "informative",
  "construction_temporary",
  "unknown",
];

// [saved label, name shown in the editor]
const ARROWS = [
  ["left turn arrow road marking", "Left arrow"],
  ["right turn arrow road marking", "Right arrow"],
  ["straight arrow road marking", "Straight arrow"],
  ["left and straight arrow road marking", "Left + straight arrow"],
  ["right and straight arrow road marking", "Right + straight arrow"],
  ["left and u-turn arrow road marking", "Left + U-turn arrow"],
  ["right and u-turn arrow road marking", "Right + U-turn arrow"],
  ["u-turn arrow road marking", "U-turn arrow"],
];

const OTHER_ASSETS = [
  "expressway sign",
  "traffic light",
  "yellow box junction",
  "feeder pillar",
  "bus stop",
  "traffic island",
  "flexible bollard",
  "streetlight",
  "guardrail",
];

// One choice in the picker. `det` is what gets saved: { label, category }.
const makeType = (key, det, nameOverride) => {
  const info = describe(det);
  return { key, label: det.label, category: det.category ?? null, name: nameOverride ?? info.name, color: info.color };
};

const ASSET_TYPES = [
  ...SIGN_CATEGORIES.map((c) => makeType(`sign:${c}`, { label: "traffic sign", category: c })),
  makeType("expressway sign", { label: "expressway sign" }),
  makeType("traffic light", { label: "traffic light" }),
  ...ARROWS.map(([label, name]) => makeType(label, { label }, name)),
  ...OTHER_ASSETS.filter((l) => l !== "expressway sign" && l !== "traffic light").map((l) => makeType(l, { label: l })),
];

const DEFECT_TYPES = MODES.defects.groups.map((l) => makeType(l, { label: l }));

export const editTypesFor = (kind) => (kind === "defects" ? DEFECT_TYPES : ASSET_TYPES);

// Which picker choice a saved box corresponds to.
export function typeKeyOf(det) {
  const label = (det.label || "").toLowerCase().replace(/_/g, " ").trim();
  const group = describe(det).group;
  return group === "arrow" ? label : group; // arrows are separate choices here, everything else shares describe()'s groups
}

// The picker choice for a box. A label the list doesn't know (say an odd spelling from the AI) still
// shows up properly, as its own one-off choice, and is saved back unchanged.
export function typeFor(det, types) {
  const key = typeKeyOf(det);
  const hit = types.find((t) => t.key === key);
  if (hit) return hit;
  const info = describe(det);
  return { key, label: det.label, category: det.category ?? null, name: info.name, color: info.color };
}

// Change a box to another type. Shape and colour only make sense for traffic signs.
export function applyType(box, type) {
  const isSign = type.label === "traffic sign";
  return {
    ...box,
    label: type.label,
    category: type.category ?? null,
    shape: isSign ? box.shape : null,
    main_color: isSign ? box.main_color : null,
  };
}