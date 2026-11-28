// admin.js — yönetim paneli davranışı. Sahibi: B
// TODO(B): küme detayı, durum butonları, filtre, yeni küme vurgusu.
import { init, listClusters, getStats, onChange } from "./core.js";

const list = document.getElementById("cluster-list");
const stats = document.getElementById("stats");
const status = document.getElementById("model-status");

const STATUS_LABEL = { open: "Açık", in_progress: "İşlemde", resolved: "Çözüldü" };

async function render() {
  const [s, clusters] = await Promise.all([getStats(), listClusters()]);
  stats.innerHTML = `
    <article><small>Toplam bildirim</small><h2>${s.total}</h2></article>
    <article><small>Açık sorun</small><h2>${s.open}</h2></article>
    <article><small>Kategori</small><h2>${Object.keys(s.byCategory).length}</h2></article>`;

  list.replaceChildren(
    ...clusters.map((c) => {
      const el = document.createElement("article");
      el.className = "cluster";
      el.innerHTML = `
        <header>
          <strong></strong>
          <span class="badge">${c.reportIds.length} bildirim</span>
        </header>
        <small></small>
        <progress value="${Math.min(c.priority, 100)}" max="100"></progress>`;
      // kullanıcı ve model metni: textContent ile
      el.querySelector("strong").textContent = c.title;
      el.querySelector("small").textContent = `${c.category} · ${c.location} · ${STATUS_LABEL[c.status]}`;
      return el;
    }),
  );
}

await init((p) => (status.textContent = p < 100 ? `Sunucu hazırlanıyor… %${p}` : ""));
await render();
// Başka bir cihazdan (öğrencinin telefonu) bildirim gelince canlı güncelle
onChange(render);
