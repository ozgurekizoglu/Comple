// core.js — Campus Pulse iş mantığı. DOM'a DOKUNMAZ. Sahibi: A
// Sözleşme: ROADMAP.md Bölüm 3. İmzalar sabit; içler şimdilik SAHTE (B bloklanmasın diye).
// TODO(A): sahte gövdeleri gerçek embedding + kümeleme ile değiştir.

import { MOCK_REPORTS } from "./mock-data.js";

export const SIMILARITY_THRESHOLD = 0.7;
const STORAGE_KEY = "campus-pulse-v1";

// ---- Sahte veri (A gerçeğini yazınca silinecek) ----
const fakeClusters = [
  { id: "c1", title: "B-204'te projeksiyon açılmıyor", category: "teknik", location: "B Blok / 204",
    reportIds: ["r1", "r2", "r3", "r4", "r5"], status: "open", priority: 78,
    firstSeen: "2026-11-27T09:00:00Z", lastSeen: "2026-11-28T10:30:00Z" },
  { id: "c2", title: "Kütüphanede Wi-Fi sürekli kopuyor", category: "wifi", location: "Kütüphane",
    reportIds: ["r6", "r7", "r8"], status: "in_progress", priority: 61,
    firstSeen: "2026-11-26T14:00:00Z", lastSeen: "2026-11-28T08:10:00Z" },
  { id: "c3", title: "A blok girişindeki rampa kırık", category: "erişilebilirlik", location: "A Blok giriş",
    reportIds: ["r9"], status: "open", priority: 55,
    firstSeen: "2026-11-28T07:45:00Z", lastSeen: "2026-11-28T07:45:00Z" },
];

/** Modeli yükler, ilk açılışta mock veriyi embed edip localStorage'a yazar. onProgress(0..100) */
export async function init(onProgress = () => {}) {
  // TODO(A): transformers.js pipeline("feature-extraction", "Xenova/paraphrase-multilingual-MiniLM-L12-v2")
  void MOCK_REPORTS; void STORAGE_KEY;
  onProgress(100);
}

/** POST /api/v1/reports karşılığı */
export async function submitReport({ text, location = "", category = "" }) {
  // TODO(A): embed → cosine → kümeye ekle ya da yeni küme aç → priority güncelle → kaydet
  void location; void category;
  const c = fakeClusters[0];
  return {
    reportId: "r_fake",
    clusterId: c.id,
    isDuplicate: true,
    similarCount: c.reportIds.length,
    clusterTitle: c.title,
    message: `Bu sorun daha önce ${c.reportIds.length} kişi tarafından bildirildi, önceliği yükseltildi. ("${text}")`,
  };
}

/** POST /api/v1/reports/similar karşılığı — en benzer 3 küme */
export async function findSimilar(text) {
  void text;
  return [{ clusterId: "c1", title: fakeClusters[0].title, score: 0.83 }];
}

/** GET /api/v1/clusters karşılığı — önceliğe göre sıralı */
export function listClusters({ status } = {}) {
  return fakeClusters
    .filter((c) => !status || c.status === status)
    .sort((a, b) => b.priority - a.priority);
}

/** GET /api/v1/clusters/{id} karşılığı */
export function getCluster(clusterId) {
  const cluster = fakeClusters.find((c) => c.id === clusterId);
  if (!cluster) return null;
  return { ...cluster, reports: cluster.reportIds.map((id) => ({ id, text: `(sahte bildirim ${id})`, score: 0.8 })) };
}

/** PATCH /api/v1/clusters/{id} karşılığı. status: "open" | "in_progress" | "resolved" */
export function updateStatus(clusterId, status) {
  const cluster = fakeClusters.find((c) => c.id === clusterId);
  if (cluster) cluster.status = status;
  return cluster ?? null;
}

/** GET /api/v1/stats karşılığı */
export function getStats() {
  const byCategory = {};
  for (const c of fakeClusters) byCategory[c.category] = (byCategory[c.category] ?? 0) + c.reportIds.length;
  return {
    total: fakeClusters.reduce((n, c) => n + c.reportIds.length, 0),
    open: fakeClusters.filter((c) => c.status !== "resolved").length,
    byCategory,
  };
}

/** Sadece demo: localStorage temizlenir, mock veri yeniden yüklenir */
export async function resetDemo() {
  localStorage.removeItem(STORAGE_KEY);
  await init();
}
