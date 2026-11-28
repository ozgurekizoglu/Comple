// core.js — Campus Pulse iş mantığı. DOM'a DOKUNMAZ. Sahibi: A
// Sözleşme: ROADMAP.md Bölüm 3. Her dışa açık fonksiyon ileride bir REST endpoint'e karşılık gelir.
//
// Akış: metin → embedding (tarayıcıda, transformers.js) → kayıtlı bildirimlerle cosine
//       → eşik üstündeyse o kümeye ekle, değilse yeni küme aç → öncelik skorunu güncelle.
// Veri localStorage'da durur; her çağrı oradan okur, böylece öğrenci ve panel sekmeleri hep aynı veriyi görür.

import { MOCK_REPORTS } from "./mock-data.js";

const TRANSFORMERS_URL = "https://cdn.jsdelivr.net/npm/@huggingface/transformers@3";
const MODEL_ID = "Xenova/paraphrase-multilingual-MiniLM-L12-v2";
const STORAGE_KEY = "campus-pulse-v1";

// Yeni bildirimin bir kümeye girmesi için küme merkezine (ortalama vektör) en az bu kadar benzemesi gerekir.
// Mock veriyle ayarlandı: model için 0.60 → 0.58'de yanlış birleşmeler başlıyor, 0.65'te aynı sorunlar bölünüyor.
// Model ve yedek yöntemin skor aralıkları farklı, o yüzden iki ayrı eşik.
export const SIMILARITY_THRESHOLD = { model: 0.6, fallback: 0.33 };
// "Zaten bildirilmiş olabilir" önerisi için daha gevşek eşik (eşiğin bu oranı).
const SUGGEST_RATIO = 0.85;

const CATEGORY_WEIGHT = { güvenlik: 30, erişilebilirlik: 25, teknik: 15, wifi: 15, yemekhane: 10, diğer: 5 };
const URGENT_WORDS = ["acil", "tehlike", "kırık", "kırıl", "su bas", "yangın", "duman", "düştü", "takıldı", "güvenli değil"];
const CATEGORY_KEYWORDS = {
  güvenlik: ["karanlık", "ışık yok", "lamba", "aydınlatma", "yangın", "duman", "güvenli", "kilitli", "korku"],
  erişilebilirlik: ["rampa", "asansör", "tekerlekli", "engelli", "merdiven"],
  wifi: ["wifi", "wi-fi", "internet", "kablosuz", "eduroam", "bağlantı"],
  teknik: ["projeksiyon", "projektör", "bilgisayar", "priz", "görüntü", "slayt", "cihaz"],
  yemekhane: ["yemek", "yemekhane", "kantin", "çorba", "öğle"],
};

const STATUSES = ["open", "in_progress", "resolved"];

// ---------------------------------------------------------------------------
// Embedding
// ---------------------------------------------------------------------------

let embedderPromise = null; // { kind: "model" | "fallback", embed(text) => Promise<number[]> }

function loadEmbedder(onProgress) {
  embedderPromise ??= (async () => {
    try {
      const { pipeline } = await import(TRANSFORMERS_URL);
      const files = {};
      const extractor = await pipeline("feature-extraction", MODEL_ID, {
        dtype: "q8",
        progress_callback: (e) => {
          if (e.status !== "progress" || !e.total) return;
          files[e.file] = e;
          const all = Object.values(files);
          const loaded = all.reduce((n, f) => n + f.loaded, 0);
          const total = all.reduce((n, f) => n + f.total, 0);
          onProgress(Math.round((loaded / total) * 80));
        },
      });
      return {
        kind: "model",
        embed: async (text) => Array.from((await extractor(text, { pooling: "mean", normalize: true })).data),
      };
    } catch (err) {
      console.warn("[campus-pulse] AI modeli yüklenemedi, kelime tabanlı benzerliğe geçildi:", err);
      return { kind: "fallback", embed: async (text) => fallbackEmbed(text) };
    }
  })();
  return embedderPromise;
}

// Yedek: kelime + harf üçlüsü (trigram) hash vektörü. Türkçe eklerde ("projeksiyon"/"projeksiyonu") de eşleşir.
const FALLBACK_DIM = 512;
function fallbackEmbed(text) {
  const v = new Array(FALLBACK_DIM).fill(0);
  const words = text.toLocaleLowerCase("tr").replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter(Boolean);
  const add = (token, weight) => (v[hash(token) % FALLBACK_DIM] += weight);
  for (const w of words) {
    add("w:" + w, 1);
    const padded = ` ${w} `;
    for (let i = 0; i + 3 <= padded.length; i++) add(padded.slice(i, i + 3), 0.5);
  }
  return normalize(v);
}

function hash(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

function normalize(v) {
  const n = Math.hypot(...v) || 1;
  return v.map((x) => x / n);
}

// Vektörler normalize olduğu için cosine = iç çarpım.
function cosine(a, b) {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}

const round = (v) => v.map((x) => Math.round(x * 1e4) / 1e4); // localStorage'ı küçük tutar

// ---------------------------------------------------------------------------
// Saklama
// ---------------------------------------------------------------------------

function emptyState(embedder) {
  return { embedder, nextId: 1, reports: [], clusters: [] };
}

function load() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY));
  } catch {
    return null;
  }
}

function save(state) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

function requireState() {
  const state = load();
  if (!state) throw new Error("Campus Pulse başlatılmadı: önce init() çağırın.");
  return state;
}

// ---------------------------------------------------------------------------
// Kümeleme ve öncelik
// ---------------------------------------------------------------------------

function threshold(state) {
  return SIMILARITY_THRESHOLD[state.embedder];
}

// Her kümenin merkezine (bildirim vektörlerinin ortalaması) benzerlik, büyükten küçüğe.
// En yakın tek bildirime bakmak yerine merkeze bakmak, kümelerin zincirleme yanlış büyümesini engeller.
function rankClusters(state, vector) {
  const sums = new Map();
  for (const r of state.reports) {
    const sum = sums.get(r.clusterId);
    if (sum) for (let i = 0; i < sum.length; i++) sum[i] += r.vector[i];
    else sums.set(r.clusterId, [...r.vector]);
  }
  return [...sums]
    .map(([clusterId, sum]) => ({ clusterId, score: cosine(vector, normalize(sum)) }))
    .sort((a, b) => b.score - a.score);
}

function guessCategory(text) {
  const t = text.toLocaleLowerCase("tr");
  for (const [category, words] of Object.entries(CATEGORY_KEYWORDS)) {
    if (words.some((w) => t.includes(w))) return category;
  }
  return "diğer";
}

function priority(cluster, reports, now) {
  const own = reports.filter((r) => r.clusterId === cluster.id);
  const urgent = own.some((r) => URGENT_WORDS.some((w) => r.text.toLocaleLowerCase("tr").includes(w)));
  const last24h = own.filter((r) => now - Date.parse(r.createdAt) < 24 * 3600 * 1000).length;
  const score =
    20 * Math.log2(1 + own.length) +
    (CATEGORY_WEIGHT[cluster.category] ?? CATEGORY_WEIGHT.diğer) +
    (urgent ? 20 : 0) +
    5 * last24h;
  return Math.round(score * 10) / 10;
}

// Bildirimi state'e ekler (kaydetmez). Hem seed hem submitReport bunu kullanır.
function addReport(state, { text, location = "", category = "", createdAt }, vector) {
  const [top] = rankClusters(state, vector);
  const report = {
    id: `r${state.nextId++}`,
    text,
    location,
    category,
    createdAt,
    vector: round(vector),
    clusterId: null,
    score: null,
  };

  let cluster;
  if (top && top.score >= threshold(state)) {
    cluster = state.clusters.find((c) => c.id === top.clusterId);
    report.score = Math.round(top.score * 100) / 100;
    cluster.location ||= location;
    if (cluster.status === "resolved") cluster.status = "open"; // sorun tekrar etti
  } else {
    cluster = {
      id: `c${state.nextId++}`,
      title: text,
      category: category || guessCategory(text),
      location,
      reportIds: [],
      status: "open",
      priority: 0,
      firstSeen: createdAt,
      lastSeen: createdAt,
    };
    state.clusters.push(cluster);
  }

  report.clusterId = cluster.id;
  cluster.reportIds.push(report.id);
  if (createdAt > cluster.lastSeen) cluster.lastSeen = createdAt;
  if (createdAt < cluster.firstSeen) cluster.firstSeen = createdAt;
  state.reports.push(report);
  cluster.priority = priority(cluster, state.reports, Date.now());
  return { report, cluster, isDuplicate: cluster.reportIds.length > 1 };
}

async function seed(embedder, onProgress) {
  const now = Date.now();
  const state = emptyState(embedder.kind);
  const items = MOCK_REPORTS.map((m) => ({ ...m, createdAt: new Date(now - m.hoursAgo * 3600 * 1000).toISOString() }))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  for (const [i, item] of items.entries()) {
    addReport(state, item, await embedder.embed(item.text));
    onProgress(80 + Math.round(((i + 1) / items.length) * 20));
  }
  save(state);
}

// ---------------------------------------------------------------------------
// Dışa açık API (ROADMAP Bölüm 3)
// ---------------------------------------------------------------------------

let initPromise = null;

/** Modeli yükler; ilk açılışta (ya da embedding yöntemi değiştiyse) mock veriyi embed edip kaydeder. onProgress(0..100) */
export function init(onProgress = () => {}) {
  initPromise ??= (async () => {
    const embedder = await loadEmbedder(onProgress);
    const state = load();
    if (!state || state.embedder !== embedder.kind) await seed(embedder, onProgress);
    onProgress(100);
    return embedder.kind;
  })();
  return initPromise;
}

/** POST /api/v1/reports karşılığı */
export async function submitReport({ text, location = "", category = "" }) {
  text = String(text ?? "").trim();
  if (!text) throw new Error("Bildirim metni boş olamaz.");
  await init();
  const embedder = await loadEmbedder();
  const vector = await embedder.embed(text);

  // Embedding sürerken diğer sekme veri yazmış olabilir: en güncel hali oku, sonra yaz.
  const state = requireState();
  const { report, cluster, isDuplicate } = addReport(
    state,
    { text, location: location.trim(), category, createdAt: new Date().toISOString() },
    vector,
  );
  save(state);

  const others = cluster.reportIds.length - 1;
  return {
    reportId: report.id,
    clusterId: cluster.id,
    isDuplicate,
    similarCount: others,
    clusterTitle: cluster.title,
    message: isDuplicate
      ? `Bu sorun daha önce ${others} kişi tarafından bildirildi. Bildirimin eklendi ve önceliği yükseltildi.`
      : "Yeni bir sorun olarak kaydedildi ve yönetime iletildi.",
  };
}

/** POST /api/v1/reports/similar karşılığı — çözülmemiş en benzer 3 küme */
export async function findSimilar(text) {
  text = String(text ?? "").trim();
  if (!text) return [];
  await init();
  const vector = await (await loadEmbedder()).embed(text);
  const state = requireState();
  const min = threshold(state) * SUGGEST_RATIO;
  return rankClusters(state, vector)
    .filter((r) => r.score >= min)
    .map((r) => ({ ...r, cluster: state.clusters.find((c) => c.id === r.clusterId) }))
    .filter((r) => r.cluster.status !== "resolved")
    .slice(0, 3)
    .map(({ clusterId, score, cluster }) => ({
      clusterId,
      title: cluster.title,
      score: Math.round(score * 100) / 100,
      reportCount: cluster.reportIds.length,
    }));
}

/** GET /api/v1/clusters karşılığı — önceliğe göre sıralı (öncelikler okuma anına göre tazelenir) */
export function listClusters({ status } = {}) {
  const state = load();
  if (!state) return [];
  const now = Date.now();
  return state.clusters
    .filter((c) => !status || c.status === status)
    .map((c) => ({ ...c, priority: priority(c, state.reports, now) }))
    .sort((a, b) => b.priority - a.priority);
}

/** GET /api/v1/clusters/{id} karşılığı — küme + bildirimleri (vektörler hariç, en yeni önce) */
export function getCluster(clusterId) {
  const state = load();
  const cluster = state?.clusters.find((c) => c.id === clusterId);
  if (!cluster) return null;
  const reports = state.reports
    .filter((r) => r.clusterId === clusterId)
    .map(({ vector, ...r }) => r)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return { ...cluster, priority: priority(cluster, state.reports, Date.now()), reports };
}

/** PATCH /api/v1/clusters/{id} karşılığı. status: "open" | "in_progress" | "resolved" */
export function updateStatus(clusterId, status) {
  if (!STATUSES.includes(status)) throw new Error(`Geçersiz durum: ${status}`);
  const state = requireState();
  const cluster = state.clusters.find((c) => c.id === clusterId);
  if (!cluster) return null;
  cluster.status = status;
  save(state);
  return cluster;
}

/** GET /api/v1/stats karşılığı */
export function getStats() {
  const state = load();
  if (!state) return { total: 0, open: 0, byCategory: {} };
  const byCategory = {};
  for (const c of state.clusters) byCategory[c.category] = (byCategory[c.category] ?? 0) + c.reportIds.length;
  return {
    total: state.reports.length,
    open: state.clusters.filter((c) => c.status !== "resolved").length,
    byCategory,
  };
}

/** Sadece demo: veriyi silip mock veriyi yeniden yükler */
export async function resetDemo(onProgress = () => {}) {
  localStorage.removeItem(STORAGE_KEY);
  await seed(await loadEmbedder(onProgress), onProgress);
  onProgress(100);
}
