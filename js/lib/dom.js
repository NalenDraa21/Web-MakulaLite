/* Pembuat elemen kecil supaya kode halaman mudah dibaca. */
const SVG_NS = "http://www.w3.org/2000/svg";

function make(ns, tag, attrs, kids) {
  const el = ns ? document.createElementNS(ns, tag) : document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "html") el.innerHTML = v; // hanya untuk string tepercaya (ikon)
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const kid of kids.flat(Infinity)) {
    if (kid == null || kid === false) continue;
    el.append(kid.nodeType ? kid : document.createTextNode(kid));
  }
  return el;
}

export const h = (tag, attrs, ...kids) => make(null, tag, attrs, kids);
export const s = (tag, attrs, ...kids) => make(SVG_NS, tag, attrs, kids);
export const $ = (sel, root = document) => root.querySelector(sel);
