// admin.js — yönetim paneli davranışı. Sahibi: B
// Özet kartlar, grafikler (bina / kategori / son 7 gün), filtreli küme listesi, küme detayı + durum değiştirme.
import { init, listClusters, getCluster, getStats, updateStatus, onChange } from "./core.js";

const $ = (id) => document.getElementById(id);
const list = $("cluster-list");
const statusFilter = $("filter-status");
const buildingFilter = $("filter-building");
const sortOrder = $("sort-order");
const dialog = $("detail");

// Listeyi sıralama seçenekleri. Sunucu önceliğe göre sıralı gönderir; diğerleri burada yapılır.
const time = (iso) => new Date(iso).getTime();
const SORTERS = {
  priority: (a, b) => b.priority - a.priority,
  "count-desc": (a, b) => b.reportIds.length - a.reportIds.length || b.priority - a.priority,
  "count-asc": (a, b) => a.reportIds.length - b.reportIds.length || b.priority - a.priority,
  newest: (a, b) => time(b.lastSeen) - time(a.lastSeen),
  oldest: (a, b) => time(a.firstSeen) - time(b.firstSeen),
};

const STATUS_LABEL = { open: "Açık", in_progress: "İşlemde", resolved: "Çözüldü" };
const CATEGORY_LABEL = {
  güvenlik: "Güvenlik", erişilebilirlik: "Erişilebilirlik", teknik: "Teknik",
  wifi: "Wi-Fi", yemekhane: "Yemekhane", diğer: "Diğer",
};
const dateFmt = new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const dayFmt = new Intl.DateTimeFormat("tr-TR", { weekday: "short", day: "numeric" });

let openClusterId = null; // detayı açık küme
let lastCounts = null; // vurgu için: kümeId → bildirim sayısı

// ---------------------------------------------------------------------------
// Grafikler: kütüphane yok, düz HTML çubuklar. Değer her çubuğun yanında yazılı.
// ---------------------------------------------------------------------------

function el(tag, className, text) {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text !== undefined) e.textContent = text;
  return e;
}

/** Yatay çubuk grafik. rows: [{label, value, tip, onClick?, active?}] */
function renderBars(container, rows) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  container.replaceChildren(
    ...rows.map((r) => {
      const row = el(r.onClick ? "button" : "div", "bar-row" + (r.active ? " active" : ""));
      row.title = r.tip;
      if (r.onClick) {
        row.type = "button";
        row.addEventListener("click", r.onClick);
      }
      const track = el("span", "bar-track");
      const bar = el("span", "bar");
      bar.style.width = `${(r.value / max) * 100}%`;
      track.append(bar);
      row.append(el("span", "bar-label", r.label), track, el("span", "bar-value", String(r.value)));
      return row;
    }),
  );
}

/** Dikey sütun grafik (zaman). rows: [{label, value, tip}] */
function renderColumns(container, rows) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  container.replaceChildren(
    ...rows.map((r) => {
      const col = el("div", "col");
      col.title = r.tip;
      const plot = el("div", "col-plot");
      const bar = el("span", "col-bar");
      bar.style.height = `${(r.value / max) * 100}%`;
      plot.append(el("span", "col-value", String(r.value)), bar);
      col.append(plot, el("span", "col-label", r.label));
      return col;
    }),
  );
}

function renderStats(s) {
  const tiles = [
    ["Toplam bildirim", s.total],
    ["Son 24 saat", s.last24h],
    ["Açık sorun", s.byStatus.open],
    ["İşlemde", s.byStatus.in_progress],
    ["Çözüldü", s.byStatus.resolved],
  ];
  $("stats").replaceChildren(
    ...tiles.map(([label, value]) => {
      const a = el("article", "tile");
      a.append(el("small", "", label), el("strong", "", String(value)));
      return a;
    }),
  );

  renderBars(
    $("chart-building"),
    s.byBuilding.map((b) => ({
      label: b.name,
      value: b.reports,
      tip: `${b.name}: ${b.reports} bildirim, ${b.openClusters} çözülmemiş sorun`,
      active: buildingFilter.value === b.name,
      onClick: () => {
        buildingFilter.value = buildingFilter.value === b.name ? "" : b.name;
        render();
      },
    })),
  );

  renderBars(
    $("chart-category"),
    Object.entries(s.byCategory)
      .sort((a, b) => b[1] - a[1])
      .map(([cat, n]) => ({ label: CATEGORY_LABEL[cat] || cat, value: n, tip: `${CATEGORY_LABEL[cat] || cat}: ${n} bildirim` })),
  );

  renderColumns(
    $("chart-daily"),
    s.daily.map((d) => {
      const label = dayFmt.format(new Date(d.date + "T12:00:00"));
      return { label, value: d.count, tip: `${label}: ${d.count} bildirim` };
    }),
  );

  // Bina filtresinin seçenekleri grafikteki binalarla aynı
  const current = buildingFilter.value;
  buildingFilter.replaceChildren(
    el("option", "", "Tüm binalar"),
    ...s.byBuilding.map((b) => {
      const o = el("option", "", b.name);
      o.value = b.name;
      return o;
    }),
  );
  buildingFilter.firstChild.value = "";
  buildingFilter.value = s.byBuilding.some((b) => b.name === current) ? current : "";
}

// ---------------------------------------------------------------------------
// Küme listesi
// ---------------------------------------------------------------------------

function renderList(clusters) {
  const sorter = SORTERS[sortOrder.value] || SORTERS.priority;
  const shown = clusters
    .filter((c) => !buildingFilter.value || c.building === buildingFilter.value)
    // Çözülmüş kümeler her sıralamada en altta
    .sort((a, b) => (a.status === "resolved") - (b.status === "resolved") || sorter(a, b));
  // Öncelik barı göreceli: listedeki en yüksek puanlı küme tam dolu
  const maxPriority = Math.max(1, ...shown.map((c) => c.priority));
  $("list-empty").hidden = shown.length > 0;
  list.replaceChildren(
    ...shown.map((c) => {
      const a = el("article", `cluster status-${c.status}`);
      a.tabIndex = 0;
      a.setAttribute("aria-haspopup", "dialog"); // role="button" verilmez: Pico kartı butona boyuyor
      a.setAttribute("aria-label", `${c.title}: bildirimleri gör`);
      const header = el("header");
      header.append(el("strong", "", c.title), el("span", "badge", `${c.reportIds.length} bildirim`));
      const meta = el("small", "", `${CATEGORY_LABEL[c.category] || c.category} · ${c.building} · `);
      meta.append(el("span", `status-pill ${c.status}`, STATUS_LABEL[c.status]));
      const prog = el("progress");
      prog.max = maxPriority;
      prog.value = c.priority;
      prog.title = `Öncelik puanı: ${c.priority}`;
      a.append(header, meta, prog);
      a.addEventListener("click", () => openDetail(c.id));
      a.addEventListener("keydown", (e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), openDetail(c.id)));
      // Yeni bildirim alan ya da yeni açılan kümeyi vurgula
      if (lastCounts && (lastCounts.get(c.id) ?? 0) < c.reportIds.length) a.classList.add("flash");
      return a;
    }),
  );
  // Süzülmüş listede görünmeyen kümelerin eski sayısı korunur, filtre kalkınca boşuna vurgulanmasın
  lastCounts = new Map([...(lastCounts || []), ...clusters.map((c) => [c.id, c.reportIds.length])]);
}

async function render() {
  const [s, clusters] = await Promise.all([getStats(), listClusters({ status: statusFilter.value || undefined })]);
  renderStats(s);
  renderList(clusters);
  if (openClusterId && dialog.open) await fillDetail(openClusterId);
}

// ---------------------------------------------------------------------------
// Küme detayı: öğrencilerin mesajları
// ---------------------------------------------------------------------------

async function fillDetail(id) {
  const c = await getCluster(id);
  if (!c) return closeDetail();
  $("detail-title").textContent = c.title;
  $("detail-meta").textContent =
    `${CATEGORY_LABEL[c.category] || c.category} · ${c.location || c.building} · öncelik ${c.priority} · ` +
    `ilk bildirim ${dateFmt.format(new Date(c.firstSeen))}, son ${dateFmt.format(new Date(c.lastSeen))}`;
  for (const b of dialog.querySelectorAll("[data-status]")) {
    const current = b.dataset.status === c.status;
    b.className = current ? "" : "outline";
    b.setAttribute("aria-pressed", String(current));
  }
  $("detail-count").textContent = `Öğrencilerden gelen ${c.reports.length} bildirim`;
  $("detail-reports").replaceChildren(
    ...c.reports.map((r) => {
      const li = el("li");
      li.append(el("p", "", r.text)); // öğrenci metni: textContent
      const parts = [dateFmt.format(new Date(r.createdAt)), r.location || "konum yazılmamış"];
      if (r.score != null) parts.push(`benzerlik %${Math.round(r.score * 100)}`);
      else parts.push("sorunu ilk bildiren");
      parts.push(r.decidedBy === "llm" ? "yapay zekâ birleştirdi" : "benzerlik eşiğiyle birleşti");
      li.append(el("small", "", parts.join(" · ")));
      return li;
    }),
  );
}

async function openDetail(id) {
  openClusterId = id;
  await fillDetail(id);
  if (!dialog.open) dialog.showModal();
}

function closeDetail() {
  openClusterId = null;
  if (dialog.open) dialog.close();
}

dialog.querySelector(".close-btn").addEventListener("click", closeDetail);
dialog.addEventListener("click", (e) => e.target === dialog && closeDetail()); // dışına tıklayınca kapan
dialog.addEventListener("close", () => (openClusterId = null));

for (const b of dialog.querySelectorAll("[data-status]")) {
  b.addEventListener("click", async () => {
    if (!openClusterId) return;
    b.setAttribute("aria-busy", "true");
    try {
      await updateStatus(openClusterId, b.dataset.status);
      await render();
    } catch (err) {
      alert(`Durum değiştirilemedi: ${err.message}`);
    } finally {
      b.removeAttribute("aria-busy");
    }
  });
}

statusFilter.addEventListener("change", render);
buildingFilter.addEventListener("change", render);
sortOrder.addEventListener("change", render);

await init((p) => ($("model-status").textContent = p < 100 ? `Sunucu hazırlanıyor… %${p}` : ""));
await render();
// Başka bir cihazdan (öğrencinin telefonu) bildirim gelince canlı güncelle
onChange(render);
