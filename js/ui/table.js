/* Isi tabel bertahap supaya halaman tidak macet saat barisnya banyak. */
export function renderChunked(parent, items, make, size = 12) {
  let i = 0;
  const step = () => {
    const frag = document.createDocumentFragment();
    const end = Math.min(items.length, i + size);
    for (; i < end; i++) frag.append(make(items[i]));
    parent.append(frag);
    if (i < items.length) requestAnimationFrame(step);
  };
  step();
}
