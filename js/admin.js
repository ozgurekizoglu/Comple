// admin.js — yönetim paneli davranışı. Sahibi: B
// TODO(B): küme detayı, durum butonları, filtre, yeni küme vurgusu.
import { init, listClusters, getStats } from "./core.js";

const list = document.getElementById("cluster-list");
const stats = document.getElementById("stats");
const status = document.getElementById("model-status");

const STATUS_LABEL = { open: "Açık", in_progress: "İşlemde", resolved: "Çözüldü" };

function render() {
  const s = getStats();
  stats.innerHTML = `
    <article><small>Toplam bildirim</small><h2>${s.total}</h2></article>
    <article><small>Açık sorun</small><h2>${s.open}</h2></article>
    <article><small>Kategori</small><h2>${Object.keys(s.byCategory).length}</h2></article>`;

  list.replaceChildren(
    ...listClusters().map((c) => {
      const el = document.createElement("article");
      el.className = "cluster";
      el.innerHTML = `
        <header>
          <strong></strong>
          <span class="badge">${c.reportIds.length} bildirim</span>
        </header>
        <small>${c.category} · ${c.location} · ${STATUS_LABEL[c.status]}</small>
        <progress value="${Math.min(c.priority, 100)}" max="100"></progress>`;
      el.querySelector("strong").textContent = c.title; // kullanıcı metni: textContent ile
      return el;
    }),
  );
}

await init((p) => (status.textContent = p < 100 ? `AI modeli yükleniyor… %${p}` : ""));
render();
// Diğer sekmede (öğrenci ekranı) bildirim gelince canlı güncelle
window.addEventListener("storage", render);
