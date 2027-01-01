
import { h } from "../lib/dom.js";
import { t, getLang } from "../i18n.js";
import { loadResults, loadLecturers, roleLabels } from "../lib/registry.js";
import { CONFIG } from "../../config.js";
import { dummyBadge } from "../ui/badge.js";

export default async function render(root) {
  const [data, lecturers] = await Promise.all([
    loadResults(),
    loadLecturers(),
  ]);

  const lang = getLang();
  const idn = CONFIG.identity;

  const val = (v) => (
    v && typeof v === "object" && !Array.isArray(v)
      ? v[lang] || v.id
      : Array.isArray(v)
        ? v.join(", ")
        : String(v)
  );

  /* =====================================================
     DOSEN
     ===================================================== */

  const labels = roleLabels(lecturers, lang);
  const shown = lecturers.map((l, i) => ({ ...l, label: labels[i] })).filter((l) => l.show);
 const people = shown.length
  ? h("section", { class: "people-section" },
      h("h2", { class: "reveal" },
        lang === "en" ? "Supervisors and Examiners" : "Dosen Pembimbing dan Penguji"
      ),
      h("ul", {
        class: `people people--count-${shown.length}`,
      },
        shown.map((l) => {
          const displayRole = l.label;

          return h("li", {
            class: "card person reveal",
          },
            h("img", {
              src: l.photo || "assets/photos/dosen-placeholder.svg",
              alt: l.name,
              width: 120,
              height: 160,
              loading: "lazy",
            }),
            h("div", { class: "person__info" },
              h("strong", {}, l.name),
              displayRole
                ? h("span", { class: "muted" }, displayRole)
                : null
            )
          );
        })
      )
    )
  : null;

  /* =====================================================
     DAFTAR PUSTAKA: PENCARIAN, SORTIR, PAGINATION
     ===================================================== */

  let refQuery = "";
  let refSort = "year-desc";
  let refLimit = "5";
  let refPage = 1;

  const refSearch = h("input", {
    type: "search",
    placeholder: lang === "en"
      ? "Search title, author, or year..."
      : "Cari judul, penulis, atau tahun...",
    oninput: (e) => {
      refQuery = e.target.value.toLowerCase().trim();
      refPage = 1;
      paintReferences();
    },
  });

  const refSortSelect = h("select", {
    onchange: (e) => {
      refSort = e.target.value;
      refPage = 1;
      paintReferences();
    },
  },
    h("option", { value: "year-desc" },
      lang === "en" ? "Newest year" : "Tahun terbaru"
    ),
    h("option", { value: "year-asc" },
      lang === "en" ? "Oldest year" : "Tahun terlama"
    ),
    h("option", { value: "alpha-asc" },
      lang === "en" ? "Title A–Z" : "Judul A–Z"
    ),
    h("option", { value: "alpha-desc" },
      lang === "en" ? "Title Z–A" : "Judul Z–A"
    )
  );

  const refLimitSelect = h("select", {
    onchange: (e) => {
      refLimit = e.target.value;
      refPage = 1;
      paintReferences();
    },
  },
    h("option", { value: "5" },
      lang === "en" ? "5 per page" : "5 per halaman"
    ),
    h("option", { value: "10" },
      lang === "en" ? "10 per page" : "10 per halaman"
    ),
    h("option", { value: "all" },
      lang === "en" ? "Show all" : "Tampilkan semua"
    )
  );

  const refList = h("ol", { class: "refs" });
  const refPagination = h("div", {
    class: "refs-pagination",
  });

  const refInfo = h("p", {
    class: "muted refs-info",
    "aria-live": "polite",
  });

  function getReferenceYear(reference) {
    const match = String(reference).match(
      /\b(?:19|20)\d{2}\b/
    );
    return match ? Number(match[0]) : 0;
  }

  function paintReferences() {
    const allReferences = Array.isArray(data.references)
      ? data.references
      : [];

    let filtered = allReferences.filter((reference) =>
      String(reference).toLowerCase().includes(refQuery)
    );

    filtered.sort((a, b) => {
      const first = String(a);
      const second = String(b);

      if (refSort === "alpha-asc") {
        return first.localeCompare(second);
      }

      if (refSort === "alpha-desc") {
        return second.localeCompare(first);
      }

      if (refSort === "year-asc") {
        return getReferenceYear(first) - getReferenceYear(second);
      }

      return getReferenceYear(second) - getReferenceYear(first);
    });

    const total = filtered.length;
    const pageSize = refLimit === "all"
      ? Math.max(total, 1)
      : Number(refLimit);

    const totalPages = refLimit === "all"
      ? 1
      : Math.max(1, Math.ceil(total / pageSize));

    refPage = Math.min(Math.max(1, refPage), totalPages);

    const start = refLimit === "all"
      ? 0
      : (refPage - 1) * pageSize;

    const visible = refLimit === "all"
      ? filtered
      : filtered.slice(start, start + pageSize);

    refList.replaceChildren(
      ...visible.map((reference, index) =>
        h("li", {},
          reference
        )
      )
    );

    if (total === 0) {
      refList.replaceChildren(
        h("li", { class: "muted" },
          lang === "en"
            ? "No matching references found."
            : "Referensi tidak ditemukan."
        )
      );
    }

    refInfo.textContent = total === 0
      ? (lang === "en" ? "0 references" : "0 referensi")
      : lang === "en"
        ? `Showing ${start + 1}–${Math.min(start + visible.length, total)} of ${total} references`
        : `Menampilkan ${start + 1}–${Math.min(start + visible.length, total)} dari ${total} referensi`;

    refPagination.replaceChildren();

    if (refLimit !== "all" && totalPages > 1) {
      refPagination.append(
        h("button", {
          class: "btn btn--outline",
          type: "button",
          disabled: refPage === 1,
          onclick: () => {
            refPage--;
            paintReferences();
          },
        }, lang === "en" ? "Previous" : "Sebelumnya")
      );

      for (let page = 1; page <= totalPages; page++) {
        refPagination.append(
          h("button", {
            class: page === refPage
              ? "btn btn--primary"
              : "btn btn--outline",
            type: "button",
            "aria-current": page === refPage ? "page" : null,
            onclick: () => {
              refPage = page;
              paintReferences();
            },
          }, String(page))
        );
      }

      refPagination.append(
        h("button", {
          class: "btn btn--outline",
          type: "button",
          disabled: refPage === totalPages,
          onclick: () => {
            refPage++;
            paintReferences();
          },
        }, lang === "en" ? "Next" : "Berikutnya")
      );
    }
  }

  const referenceControls = h("div", {
    class: "refs-controls",
  },
    refSearch,
    refSortSelect,
    refLimitSelect
  );

  paintReferences();

  /* =====================================================
     ALUR PENELITIAN
     ===================================================== */

  const flow = ["1", "2", "3", "4"].map((n) =>
    h("li", { class: "card reveal" },
      h("h3", {}, t(`about.flow.${n}.t`)),
      h("p", {
        class: "muted",
        style: "margin:0",
      }, t(`about.flow.${n}.d`))
    )
  );

  /* =====================================================
     IDENTITAS PENGUJI
     ===================================================== */

  const facultyName = lang === "en"
    ? "Faculty of Technology and Design"
    : "Fakultas Teknologi dan Desain";

  const identityTitle = lang === "en"
    ? "Examiner Profile"
    : "Identitas Penguji";

  root.append(
    h("div", { class: "wrap" },

      h("div", { class: "page-head reveal" },
        h("h1", {}, t("about.title")),
        h("p", {}, t("about.intro"))
      ),

      h("section", { class: "block" },
        h("h2", { class: "reveal" },
          t("about.flow.title")
        ),
        h("ol", { class: "flow" }, flow)
      ),

      people,

      h("div", { class: "about-grid" },

        h("section", { class: "card reveal identity-card" },
  h("img", {
    class: "identity-card__photo",
    src: "assets/photos/penulis.jpg",
    alt: idn.name,
    width: 120,
    height: 160,
  }),

  h("div", { class: "identity-card__content" },
    h("div", { class: "identity-card__heading" },
      h("h2", { style: "margin:0" }, "Identitas Peneliti")
    ),

    h("dl", { class: "defs identity-card__details" },
      h("dt", {}, t("about.id.name")),
      h("dd", {}, "Yudhistira Nalendra Aryadhewa Az-zhafir"),

      h("dt", {}, t("about.id.nim")),
      h("dd", {}, "312310032"),

      h("dt", {}, t("about.id.prodi")),
      h("dd", {}, t("about.id.prodi.value")),

      h("dt", {}, lang === "en" ? "Faculty" : "Fakultas"),
      h("dd", {}, facultyName),

      h("dt", {}, lang === "en" ? "University" : "Universitas"),
      h("dd", {}, lang === "en" ? "Ma Chung University" : "Universitas Ma Chung")
    )
  )
),

        h("section", { class: "card reveal" },
          h("div", { class: "mcard__head" },
            h("h2", {}, t("about.cfg.title")),
            data.meta.dummy ? dummyBadge() : null
          ),
          h("dl", { class: "defs" },
            data.experiment.flatMap((e) => [
              h("dt", {}, t("cfg." + e.key)),
              h("dd", {}, val(e.value)),
            ])
          )
        ),

        h("section", { class: "card reveal" },
          h("h2", {}, t("about.refs.title")),
          h("p", { class: "muted" },
            t("about.refs.note")
          ),
          referenceControls,
          refInfo,
          refList,
          refPagination
        )
      )
    )
  );
}
