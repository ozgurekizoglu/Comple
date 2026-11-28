// core.js — Campus Pulse istemcisi. DOM'a DOKUNMAZ. Sahibi: A
// Sözleşme: ROADMAP.md Bölüm 3. Her fonksiyon server.py'deki bir REST endpoint'ini çağırır.
//
// Kümeleme, yapay zekâ, öncelik ve veri SUNUCUDA (server.py). Tarayıcı model indirmez, veri tutmaz:
// öğrencinin telefonu sadece bildirimi gönderir, panel sunucudan okur. Okulun uygulaması da aynı endpoint'leri çağırabilir.

const API = "/api/v1";

async function request(method, path, body) {
  const res = await fetch(API + path, {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Sunucu hatası (${res.status})`);
  return data;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitUntilReady(onProgress) {
  for (;;) {
    const s = await request("GET", "/status");
    onProgress(s.progress);
    if (s.ready) return s;
    await sleep(700);
  }
}

/** Sunucu hazır olana kadar bekler (ilk açılışta mock veri kümelenir). onProgress(0..100). Döner: "llm" | "threshold" */
export async function init(onProgress = () => {}) {
  const s = await waitUntilReady(onProgress);
  return s.llm ? "llm" : "threshold";
}

/** POST /api/v1/reports */
export function submitReport({ text, location = "", category = "" }) {
  text = String(text ?? "").trim();
  if (!text) return Promise.reject(new Error("Bildirim metni boş olamaz."));
  return request("POST", "/reports", { text, location, category });
}

/** POST /api/v1/reports/similar — çözülmemiş en benzer 3 küme */
export function findSimilar(text) {
  text = String(text ?? "").trim();
  if (!text) return Promise.resolve([]);
  return request("POST", "/reports/similar", { text });
}

/** GET /api/v1/clusters — önceliğe göre sıralı */
export function listClusters({ status } = {}) {
  return request("GET", "/clusters" + (status ? `?status=${encodeURIComponent(status)}` : ""));
}

/** GET /api/v1/clusters/{id} — küme + bildirimleri (en yeni önce). Yoksa null. */
export function getCluster(clusterId) {
  return request("GET", `/clusters/${encodeURIComponent(clusterId)}`).catch(() => null);
}

/** PATCH /api/v1/clusters/{id}. status: "open" | "in_progress" | "resolved" */
export function updateStatus(clusterId, status) {
  return request("PATCH", `/clusters/${encodeURIComponent(clusterId)}`, { status });
}

/** GET /api/v1/stats */
export function getStats() {
  return request("GET", "/stats");
}

/** Sadece demo: veriyi silip mock veriyi yeniden kümeler */
export async function resetDemo(onProgress = () => {}) {
  await request("POST", "/demo/reset");
  await sleep(300);
  await waitUntilReady(onProgress);
}

/** Veri değişince (başka bir cihazdan bildirim, durum değişikliği) callback çağrılır. Durdurmak için dönen fonksiyonu çağır. */
export function onChange(callback, intervalMs = 1500) {
  let last = null;
  let stopped = false;
  (async () => {
    while (!stopped) {
      try {
        const { version, ready } = await request("GET", "/status");
        if (ready && last !== null && version !== last) callback();
        if (ready) last = version;
      } catch {
        // sunucu kısa süre erişilemezse sessizce tekrar dene
      }
      await sleep(intervalMs);
    }
  })();
  return () => (stopped = true);
}
