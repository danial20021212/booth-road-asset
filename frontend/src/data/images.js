// Road asset frames. Put the images in /public/images as road-01.jpg, road-02.jpg ... road-12.jpg.
// `id` is what the Express server receives: POST /api/detect/assets/:id
//
// COUNT is how many frames to show: 6 per page, so 12 gives two pages.
// Set it to the number of image files you actually have, so no empty tiles appear.
const COUNT = 12;
const EXT = "jpg"; // change if your files are .png

// Optional custom titles, for example { "road-03": "Kuching roundabout" }.
// Any frame not listed here is called "Frame 03", "Frame 04" and so on.
const TITLES = {};

const pad = (n) => String(n).padStart(2, "0");

export const IMAGES = Array.from({ length: COUNT }, (_, i) => {
  const id = `road-${pad(i + 1)}`;
  return { id, title: TITLES[id] ?? `Frame ${pad(i + 1)}`, src: `/images/${id}.${EXT}` };
});