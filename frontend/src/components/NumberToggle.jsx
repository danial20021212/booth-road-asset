import React from "react";

// A small on/off switch for showing the numbers on the boxes.
// `accent` is the Tailwind background class of the "on" track, so each screen can use its own colour.
const NumberToggle = ({ on, onChange, accent = "bg-cyan-400" }) => {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      onClick={() => onChange(!on)}
      className="flex shrink-0 items-center gap-3 rounded-full border-2 border-slate-600 px-4 py-2 text-lg font-medium text-slate-200 transition active:scale-95"
    >
      Numbers
      <span className={`relative h-7 w-12 rounded-full transition-colors ${on ? accent : "bg-slate-600"}`}>
        <span
          className={`absolute top-1 h-5 w-5 rounded-full bg-white transition-all ${on ? "left-6" : "left-1"}`}
        />
      </span>
    </button>
  );
};

export default NumberToggle;