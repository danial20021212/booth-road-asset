// Road defect photos. Put the images in /public/defects as defect-01.jpg, defect-02.jpg ... defect-12.jpg.
// `id` is what the Express server receives: POST /api/detect/defects/:id
//
// COUNT is how many photos to show: 6 per page, so 12 gives two pages.
// Set it to the number of image files you actually have, so no empty tiles appear.
const COUNT = 12;
const EXT = "jpg"; // change if your files are .png

// Optional custom titles, for example { "defect-03": "Jalan Song" }.
// Any photo not listed here is called "Road 03", "Road 04" and so on.
const TITLES = {};

const pad = (n) => String(n).padStart(2, "0");

export const DEFECT_IMAGES = Array.from({ length: COUNT }, (_, i) => {
  const id = `defect-${pad(i + 1)}`;
  return { id, title: TITLES[id] ?? `Road ${pad(i + 1)}`, src: `/defects/${id}.${EXT}` };
});