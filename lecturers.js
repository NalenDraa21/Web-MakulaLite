/* Pengaturan dosen (maks. 5). Nomor peran otomatis mengikuti urutan. */
import { h } from "../lib/dom.js";
import { t } from "../i18n.js";
import { loadJSON } from "../lib/data.js";
import { invalidateRemote, LECTURER_PHOTO_RE, MAX_LECTURERS, ROLES, slotIds, mergeLecturers, roleLabels } from "../lib/registry.js";
import { statusLine, errText } from "./ui.js";

export default async function render(el, ctx) {
  const { client, profile } = ctx;
  const base = await loadJSON("data/lecturers.json");
  const { data: rows, error } = await client.from("site_config").select("key,value").eq("key", "lecturers");
  if (error) { el.append(h("p", { class: "status is-error" }, t("admin.needsql"))); return; }

  const list = mergeLecturers(base, rows[0]?.value || {}).map((l) => ({ ...l, custom: !!l.title }));
  const [msg, say] = statusLine();
  const cards = h("div", { class: "lecturer-admin-list" });
  const addBtn = h("button", { class: "btn btn--outline", type: "button", onclick: () => {
    list.push({ name: "", title: "", role: "", photo: "", show: true, custom: false });
    paint();
  } }, "+ Tambah dosen");
  const field = (label, control) => h("div", { class: "field" }, h("label", {}, label), control);
  const text = (l, key, placeholder) => h("input", { type: "text", value: l[key] || "", maxlength: 120, placeholder, oninput: (e) => { l[key] = e.target.value; } });

  /* Teks opsi mengikuti nomor yang akan didapat dosen pada posisi ini. */
  function optionLabel(i, role) {
    if (role === "ketua_penguji") return ROLES[role].id;
    const n = list.slice(0, i).filter((x) => x.role === role && !x.custom).length + 1;
    return `${ROLES[role].id} ${n}`;
  }

  function paint() {
    cards.replaceChildren(...list.map((l, i) => {
      const chair = list.find((x) => x !== l && x.role === "ketua_penguji" && !x.custom);
      const select = h("select", { class: "input", onchange: (e) => {
        const v = e.target.value;
        l.custom = v === "other";
        l.role = l.custom ? "" : v;
        if (!l.custom) l.title = "";
        paint();
      } },
        h("option", { value: "" }, "(Kosong)"),
        Object.keys(ROLES).map((r) => h("option", {
          value: r,
          selected: !l.custom && l.role === r,
          disabled: r === "ketua_penguji" && !!chair,
        }, optionLabel(i, r) + (r === "ketua_penguji" && chair ? ` (dipakai ${chair.name || "dosen lain"})` : ""))),
        h("option", { value: "other", selected: l.custom }, "Lainnya (ketik manual)"));

      return h("section", { class: "card admin-section lecturer-admin-card" },
        h("div", { class: "mcard__head" },
          h("h3", {}, "Identitas Dosen"),
          h("label", { class: "switch" },
            h("input", { type: "checkbox", checked: l.show, onchange: (e) => { l.show = e.target.checked; } }),
            " Tampilkan di halaman Tentang")),
        h("div", { class: "form-grid" },
          field("Nama dosen (beserta gelar)", text(l, "name", "Nama lengkap dan gelar")),
          field("Peran", select),
          l.custom ? field("Peran manual", text(l, "title", "Tulis peran")) : null,
          field("Lokasi foto", text(l, "photo", "assets/photos/nama-berkas.jpg"))),
        h("div", { class: "row" },
          h("button", { class: "btn btn--outline", type: "button", onclick: () => { list.splice(i, 1); paint(); } }, "Hapus dosen")));
    }));
    addBtn.disabled = list.length >= MAX_LECTURERS;
  }

  async function save() {
    const names = list.map((l) => l.name.trim().toLowerCase().replace(/\s+/g, " "));
    if (names.some((n) => !n)) return say("Isi nama dosen, atau hapus kartu yang kosong.", "err");
    if (new Set(names).size !== names.length) return say("Ada nama dosen yang duplikat.", "err");
    if (list.some((l) => l.photo.trim() && !LECTURER_PHOTO_RE.test(l.photo.trim()))) return say(t("admin.lec.photo.bad"), "err");
    if (list.filter((l) => l.role === "ketua_penguji" && !l.custom).length > 1) return say("Ketua Penguji hanya boleh satu.", "err");

    const value = Object.fromEntries(slotIds(base).map((id, i) => {
      const l = list[i];
      return [id, l
        ? { show: l.show, name: l.name.trim(), title: l.custom ? l.title.trim() : "", role: l.custom ? "" : l.role, photo: l.photo.trim() }
        : { show: false, name: "", title: "", role: "", photo: "" }];
    }));
    const { error: e } = await client.from("site_config").upsert({ key: "lecturers", value, updated_at: new Date().toISOString(), updated_by: profile.id });
    if (e) { console.error(e); return say(errText(e), "err"); }
    invalidateRemote();
    say(t("admin.lec.saved"), "ok");
  }

  el.append(
    h("h2", {}, "Pengaturan Dosen"),
    h("p", { class: "muted" }, "Maksimal 5 dosen. Nomor peran mengikuti urutan kartu."),
    cards,
    h("div", { class: "row" }, addBtn,
      h("button", { class: "btn btn--primary", type: "button", onclick: save }, t("admin.save")),
      h("a", { class: "btn btn--outline", href: "#/about" }, t("admin.cfg.preview"))),
    msg);
  paint();
}
