import React from "react";

// Previous / Next buttons with a dot for each page. Renders nothing when there is only one page.
const PageControls = ({ page, pages, onChange }) => {
  if (pages <= 1) return null;

  const first = page === 0;
  const last = page === pages - 1;

  return (
    <div className="flex items-center gap-5">
      <button
        onClick={() => onChange(page - 1)}
        disabled={first}
        className="rounded-full border-2 border-slate-600 px-8 py-3 text-2xl font-semibold text-slate-200 transition hover:border-cyan-400 active:scale-95 disabled:pointer-events-none disabled:opacity-30"
      >
        ← Previous
      </button>

      <div className="flex items-center">
        {Array.from({ length: pages }, (_, i) => (
          <button
            key={i}
            onClick={() => onChange(i)}
            aria-label={`Page ${i + 1}`}
            className="p-2"
          >
            <span className={`block h-4 w-4 rounded-full transition ${i === page ? "bg-cyan-400" : "bg-slate-600"}`} />
          </button>
        ))}
      </div>

      <button
        onClick={() => onChange(page + 1)}
        disabled={last}
        className="rounded-full bg-cyan-400 px-8 py-3 text-2xl font-bold text-slate-950 transition active:scale-95 disabled:pointer-events-none disabled:opacity-30"
      >
        Next →
      </button>
    </div>
  );
};

export default PageControls;