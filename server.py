"""Comple sunucusu: kümeleme, öncelik ve veri burada. Tarayıcı sadece ekranı çizer.

Akış: bildirim → embedding (sunucuda, fastembed) → küme merkezleriyle cosine → en yakın 5 aday
      → Claude Haiku 5.5 "aynı sorun mu, yeni mi" der (API anahtarı yoksa ya da hata olursa eşik 0.60)
      → kümeye ekle ya da yeni küme aç → öncelik.

Endpoint'ler (ROADMAP Bölüm 3; okulun uygulaması da bunları çağırır):
  POST  /api/v1/reports            {text, location, category} → {reportId, clusterId, isDuplicate, similarCount, clusterTitle, message}
  POST  /api/v1/reports/similar    {text} → en benzer 3 açık küme
  GET   /api/v1/clusters?status=   önceliğe göre sıralı kümeler
  GET   /api/v1/clusters/{id}      küme + bildirimleri
  PATCH /api/v1/clusters/{id}      {status: open | in_progress | resolved}
  GET   /api/v1/stats              {total, open, byCategory, byStatus, byBuilding, daily, last24h}
  GET   /api/v1/status             {ready, progress, version, llm}  (panel bununla canlı güncellenir)
  POST  /api/v1/demo/reset         mock veriyi yeniden yükler (sadece demo)

Çalıştırma:
  python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
  cp .env.example .env              # ANTHROPIC_API_KEY=...
  .venv/bin/python server.py        # http://localhost:8000
"""

import json
import math
import os
import re
import sys
import threading
import warnings
from datetime import datetime, timedelta, timezone
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import List, Literal, Optional
from urllib.parse import parse_qs, urlparse

warnings.filterwarnings("ignore")  # macOS LibreSSL uyarısı vb.

ROOT = Path(__file__).resolve().parent
DATA_FILE = ROOT / ".data" / "state.json"  # nokta ile başladığı için dışarı servis edilmez
PORT = int(os.environ.get("PORT", "8000"))

EMBED_MODEL = "sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2"
LLM_MODEL = "claude-haiku-5-5"

# Yapay zekâ kapalıyken: küme merkezine en az bu kadar benzerse aynı küme sayılır.
# Mock veriyle ölçüldü: 0.58'de yanlış birleşmeler başlıyor, 0.65'te aynı sorunlar bölünüyor.
SIMILARITY_THRESHOLD = 0.6
SUGGEST_THRESHOLD = SIMILARITY_THRESHOLD * 0.85  # "zaten bildirilmiş olabilir" önerisi
LLM_CANDIDATES = 5
LLM_MIN_SCORE = SIMILARITY_THRESHOLD * 0.5  # bunun altındaki kümeler aday bile olmaz

CATEGORIES = ["güvenlik", "erişilebilirlik", "teknik", "wifi", "yemekhane", "diğer"]
CATEGORY_WEIGHT = {"güvenlik": 30, "erişilebilirlik": 25, "teknik": 15, "wifi": 15, "yemekhane": 10, "diğer": 5}
URGENT_WORDS = ["acil", "tehlike", "kırık", "kırıl", "su bas", "yangın", "duman", "düştü", "takıldı", "güvenli değil"]
CATEGORY_KEYWORDS = {
    "güvenlik": ["karanlık", "ışık yok", "lamba", "aydınlatma", "yangın", "duman", "güvenli", "kilitli", "korku"],
    "erişilebilirlik": ["rampa", "asansör", "tekerlekli", "engelli", "merdiven"],
    "wifi": ["wifi", "wi-fi", "internet", "kablosuz", "eduroam", "bağlantı"],
    "teknik": ["projeksiyon", "projektör", "bilgisayar", "priz", "görüntü", "slayt", "cihaz"],
    "yemekhane": ["yemek", "yemekhane", "kantin", "çorba", "öğle"],
}
STATUSES = ["open", "in_progress", "resolved"]


def load_dotenv():
    env = ROOT / ".env"
    if not env.exists():
        return
    for line in env.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if line and not line.startswith("#") and "=" in line:
            key, value = line.split("=", 1)
            os.environ.setdefault(key.strip(), value.strip().strip('"').strip("'"))


load_dotenv()

# ---------------------------------------------------------------------------
# Claude (kümeleme kararı)
# ---------------------------------------------------------------------------

client = None
if os.environ.get("ANTHROPIC_API_KEY"):
    try:
        import anthropic
        from pydantic import BaseModel

        client = anthropic.Anthropic(timeout=20.0, max_retries=1)

        class Judgement(BaseModel):
            match: Optional[str]  # aday küme id'si ya da yeni sorunsa null
            category: Literal["güvenlik", "erişilebilirlik", "teknik", "wifi", "yemekhane", "diğer"]
            title: str  # yeni küme için kısa başlık

    except ImportError:
        print("! 'anthropic' paketi yok: .venv/bin/pip install -r requirements.txt", file=sys.stderr)

JUDGE_SYSTEM = """Bir üniversite kampüsünde öğrencilerin gönderdiği sorun bildirimlerini birleştiriyorsun.
Görevin: yeni bildirimin, verilen aday kümelerden biriyle AYNI SORUN olup olmadığına karar vermek.

AYNI SORUN demek: aynı yerdeki aynı arıza ya da eksiklik. Bakım ekibi tek bir iş emriyle çözer.
- Farklı kelimeler aynı şeyi anlatabilir: internet = wifi = kablosuz ağ = eduroam = bağlantı;
  projeksiyon = projektör = görüntü gelmiyor; kalorifer = ısıtma = petek; lamba = aydınlatma = karanlık.
- Konum yazılmamışsa ya da kısaltılmışsa (B204 = B-204 = B blok 204) metindeki ipuçlarına bak.
- Benzer konu ama farklı sorun AYRIDIR: kütüphanede priz yok ≠ kütüphane wifi;
  kantin fiyatları ≠ yemekler soğuk; su sebili bozuk ≠ tuvalette su yok; spor salonunda sıcak su ≠ D blok tuvalet.
- Aynı arıza farklı binadaysa AYRIDIR (C blok asansörü ≠ A blok asansörü).
Emin değilsen yeni sorun say: yanlış birleştirmek, ayrı bırakmaktan daha kötü.

Çıktı:
- match: aynı sorun olan adayın id'si, hiçbiri değilse null.
- category: bildirimin kategorisi.
- title: yeni sorun ise yönetim panelinde görünecek kısa, net Türkçe başlık (en fazla 8 kelime, yer + sorun,
  örn. "Kütüphane Wi-Fi bağlantı sorunu"). Mevcut kümeye aitse boş bırakabilirsin."""


def ask_claude(text, location, candidates):
    lines = []
    for c in candidates:
        samples = "; ".join(s[:200] for s in c["samples"][:3])
        lines.append(f'- id={c["id"]} | başlık: {c["title"][:200]} | konum: {c["location"][:100]} | örnek bildirimler: {samples}')
    user = (
        f"Yeni bildirim: {text[:1000]}\nKonum: {location[:200] or '(yazılmamış)'}\n\n"
        "Aday kümeler (benzerliğe göre sıralı):\n" + ("\n".join(lines) if lines else "(aday yok)")
    )
    response = client.messages.parse(
        model=LLM_MODEL,
        max_tokens=1024,
        output_config={"effort": "low"},
        system=JUDGE_SYSTEM,
        messages=[{"role": "user", "content": user}],
        output_format=Judgement,
    )
    if response.stop_reason != "end_turn" or response.parsed_output is None:
        raise RuntimeError(f"Beklenmeyen yanıt: stop_reason={response.stop_reason}")
    j = response.parsed_output
    ids = {c["id"] for c in candidates}
    return {"match": j.match if j.match in ids else None, "category": j.category, "title": j.title.strip()[:120]}


# ---------------------------------------------------------------------------
# Embedding (sunucuda; model ilk açılışta ~240 MB iner, sonra .models/ önbelleğinden açılır)
# ---------------------------------------------------------------------------

_embedder = None
_embedder_lock = threading.Lock()


def embed(text):
    global _embedder
    with _embedder_lock:
        if _embedder is None:
            from fastembed import TextEmbedding

            _embedder = TextEmbedding(EMBED_MODEL, cache_dir=str(ROOT / ".models"))
        vec = next(iter(_embedder.embed([text])))
    return normalize([float(x) for x in vec])


def normalize(v):
    n = math.sqrt(sum(x * x for x in v)) or 1.0
    return [x / n for x in v]


def dot(a, b):
    return sum(x * y for x, y in zip(a, b))


# ---------------------------------------------------------------------------
# Kümeleme ve öncelik
# ---------------------------------------------------------------------------


def now_iso(dt=None):
    return (dt or datetime.now(timezone.utc)).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def parse_iso(s):
    return datetime.fromisoformat(s.replace("Z", "+00:00"))


def rank_clusters(state, vector):
    """Her kümenin merkezine (bildirim vektörlerinin ortalaması) benzerlik, büyükten küçüğe.
    En yakın tek bildirim yerine merkeze bakmak, kümelerin zincirleme yanlış büyümesini engeller."""
    sums = {}
    for r in state["reports"]:
        s = sums.get(r["clusterId"])
        if s is None:
            sums[r["clusterId"]] = list(r["vector"])
        else:
            for i, x in enumerate(r["vector"]):
                s[i] += x
    ranked = [{"clusterId": cid, "score": dot(vector, normalize(s))} for cid, s in sums.items()]
    return sorted(ranked, key=lambda r: r["score"], reverse=True)


def guess_category(text):
    t = text.lower()
    for category, words in CATEGORY_KEYWORDS.items():
        if any(w in t for w in words):
            return category
    return "diğer"


def priority(cluster, reports, now):
    own = [r for r in reports if r["clusterId"] == cluster["id"]]
    urgent = any(w in r["text"].lower() for r in own for w in URGENT_WORDS)
    last24h = sum(1 for r in own if now - parse_iso(r["createdAt"]) < timedelta(hours=24))
    score = 20 * math.log2(1 + len(own)) + CATEGORY_WEIGHT.get(cluster["category"], 5) + (20 if urgent else 0) + 5 * last24h
    return round(score, 1)


def find_cluster(state, cluster_id):
    return next((c for c in state["clusters"] if c["id"] == cluster_id), None)


def decide(state, text, location, vector):
    """Bildirim hangi kümeye girecek? Ağır iş (Claude çağrısı) kilit dışında yapılabilsin diye state'i değiştirmez."""
    ranked = rank_clusters(state, vector)
    if client is not None:
        candidates = []
        for r in ranked[:LLM_CANDIDATES]:
            if r["score"] < LLM_MIN_SCORE:
                continue
            c = find_cluster(state, r["clusterId"])
            samples = [x["text"] for x in state["reports"] if x["clusterId"] == c["id"]][-3:]
            candidates.append({"id": c["id"], "title": c["title"], "location": c["location"], "samples": samples})
        try:
            j = ask_claude(text, location, candidates)
            hit = next((r for r in ranked if r["clusterId"] == j["match"]), None)
            return {"clusterId": hit and hit["clusterId"], "score": hit and hit["score"], "title": j["title"], "category": j["category"], "by": "llm"}
        except Exception as err:
            print(f"! Claude kararı alınamadı, eşik kullanılıyor: {type(err).__name__}: {err}", file=sys.stderr)
    top = ranked[0] if ranked else None
    if top and top["score"] >= SIMILARITY_THRESHOLD:
        return {"clusterId": top["clusterId"], "score": top["score"], "by": "threshold"}
    return {"clusterId": None, "score": None, "by": "threshold"}


def add_report(state, item, vector, decision):
    text, location, category, created = item["text"], item.get("location", ""), item.get("category", ""), item["createdAt"]
    report = {
        "id": f"r{state['nextId']}",
        "text": text,
        "location": location,
        "category": category,
        "createdAt": created,
        "vector": [round(x, 4) for x in vector],
        "clusterId": None,
        "score": None,
        "decidedBy": decision["by"],
    }
    state["nextId"] += 1

    cluster = find_cluster(state, decision["clusterId"]) if decision["clusterId"] else None
    if cluster:
        report["score"] = round(decision["score"], 2)
        cluster["location"] = cluster["location"] or location
        if cluster["status"] == "resolved":
            cluster["status"] = "open"  # sorun tekrar etti
    else:
        cluster = {
            "id": f"c{state['nextId']}",
            "title": decision.get("title") or text,
            "category": category or decision.get("category") or guess_category(text),
            "location": location,
            "reportIds": [],
            "status": "open",
            "priority": 0,
            "firstSeen": created,
            "lastSeen": created,
        }
        state["nextId"] += 1
        state["clusters"].append(cluster)

    report["clusterId"] = cluster["id"]
    cluster["reportIds"].append(report["id"])
    cluster["lastSeen"] = max(cluster["lastSeen"], created)
    cluster["firstSeen"] = min(cluster["firstSeen"], created)
    state["reports"].append(report)
    cluster["priority"] = priority(cluster, state["reports"], datetime.now(timezone.utc))
    return report, cluster


# ---------------------------------------------------------------------------
# Saklama (tek JSON dosyası; ileride PostgreSQL + pgvector)
# ---------------------------------------------------------------------------

lock = threading.RLock()
submit_lock = threading.Lock()  # yeni bildirimleri sıraya koyar (bkz. submit_report)
state = None
status = {"ready": False, "progress": 0, "version": 0}


def judge_mode():
    return "llm" if client is not None else "threshold"


def save():
    DATA_FILE.parent.mkdir(exist_ok=True)
    tmp = DATA_FILE.with_suffix(".tmp")
    tmp.write_text(json.dumps(state, ensure_ascii=False), encoding="utf-8")
    tmp.replace(DATA_FILE)
    status["version"] += 1


def seed():
    """Mock bildirimleri sırayla kümeleyip yeni bir state kurar, bitince eskisinin yerine koyar."""
    global state
    status.update(ready=False, progress=0)
    try:
        mock = json.loads((ROOT / "mock_reports.json").read_text(encoding="utf-8"))["reports"]
        now = datetime.now(timezone.utc)
        items = sorted(
            ({**m, "createdAt": now_iso(now - timedelta(hours=m["hoursAgo"]))} for m in mock),
            key=lambda m: m["createdAt"],
        )
        new = {"judge": judge_mode(), "nextId": 1, "reports": [], "clusters": []}
        for i, item in enumerate(items):
            vector = embed(item["text"])
            add_report(new, item, vector, decide(new, item["text"], item.get("location", ""), vector))
            status["progress"] = round((i + 1) / len(items) * 100)
        # Claude çağrılarından biri bile başarısız olduysa "threshold" yazılır: anahtar düzelince yeniden kümelenir.
        if not all(r["decidedBy"] == "llm" for r in new["reports"]):
            new["judge"] = "threshold"
        with lock:
            state = new
            save()
        print(f"Mock veri hazır: {len(new['reports'])} bildirim → {len(new['clusters'])} küme ({new['judge']})")
    finally:
        status.update(ready=True, progress=100)


def start_seed():
    threading.Thread(target=seed, daemon=True).start()


def startup():
    global state
    if DATA_FILE.exists():
        try:
            state = json.loads(DATA_FILE.read_text(encoding="utf-8"))
        except ValueError:
            state = None
    if state is None or state.get("judge") != judge_mode():
        start_seed()
    else:
        threading.Thread(target=lambda: embed("ısınma"), daemon=True).start()  # modeli önceden yükle
        status.update(ready=True, progress=100)


# ---------------------------------------------------------------------------
# API
# ---------------------------------------------------------------------------


def public_report(r):
    return {k: v for k, v in r.items() if k != "vector"}


def submit_report(body):
    text = str(body.get("text") or "").strip()[:1000]
    if not text:
        raise ValueError("Bildirim metni boş olamaz.")
    location = str(body.get("location") or "").strip()[:200]
    category = str(body.get("category") or "")
    category = category if category in CATEGORIES else ""

    vector = embed(text)
    # Bildirimler sırayla karara girer: aynı anda gelen iki benzer bildirim birbirini görsün, iki ayrı küme açmasın.
    # Okumalar (panel, istatistik) `lock`'u kullandığı için Claude beklenirken engellenmez.
    with submit_lock:
        with lock:
            snapshot = {"reports": list(state["reports"]), "clusters": [dict(c) for c in state["clusters"]]}
        decision = decide(snapshot, text, location, vector)  # Claude çağrısı `lock` dışında
        with lock:
            report, cluster = add_report(
                state, {"text": text, "location": location, "category": category, "createdAt": now_iso()}, vector, decision
            )
            save()
    others = len(cluster["reportIds"]) - 1
    return {
        "reportId": report["id"],
        "clusterId": cluster["id"],
        "isDuplicate": others > 0,
        "similarCount": others,
        "clusterTitle": cluster["title"],
        "message": f"Bu sorun daha önce {others} kişi tarafından bildirildi. Bildirimin eklendi ve önceliği yükseltildi."
        if others
        else "Yeni bir sorun olarak kaydedildi ve yönetime iletildi.",
    }


def find_similar(body):
    text = str(body.get("text") or "").strip()[:1000]
    if not text:
        return []
    vector = embed(text)
    with lock:
        out = []
        for r in rank_clusters(state, vector):
            if r["score"] < SUGGEST_THRESHOLD or len(out) == 3:
                break
            c = find_cluster(state, r["clusterId"])
            if c["status"] != "resolved":
                out.append({"clusterId": c["id"], "title": c["title"], "score": round(r["score"], 2), "reportCount": len(c["reportIds"])})
        return out


def list_clusters(status_filter):
    with lock:
        now = datetime.now(timezone.utc)
        out = [
            {**c, "priority": priority(c, state["reports"], now), "building": cluster_building(c)}
            for c in state["clusters"]
            if not status_filter or c["status"] == status_filter
        ]
    return sorted(out, key=lambda c: c["priority"], reverse=True)


def get_cluster(cluster_id):
    with lock:
        c = find_cluster(state, cluster_id)
        if not c:
            return None
        reports = sorted(
            (public_report(r) for r in state["reports"] if r["clusterId"] == cluster_id),
            key=lambda r: r["createdAt"],
            reverse=True,
        )
        return {
            **c,
            "priority": priority(c, state["reports"], datetime.now(timezone.utc)),
            "building": cluster_building(c),
            "reports": reports,
        }


def update_status(cluster_id, body):
    new_status = body.get("status")
    if new_status not in STATUSES:
        raise ValueError(f"Geçersiz durum: {new_status}")
    with lock:
        c = find_cluster(state, cluster_id)
        if not c:
            return None
        c["status"] = new_status
        save()
        return dict(c)


# Serbest yazılmış konumu binaya indirger: "B Blok / 204", "B204", "b bloğun 2. katı" → "B Blok"
BUILDING_KEYWORDS = [
    ("kütüphane", "Kütüphane"), ("yemekhane", "Yemekhane"), ("kantin", "Kantin"), ("otopark", "Otopark"),
    ("spor salon", "Spor salonu"), ("amfi", "Amfi"), ("lab", "Laboratuvar"), ("bahçe", "Bahçe"),
    ("mühendislik", "Mühendislik Fakültesi"), ("sks", "SKS"),
]
BLOCK_RE = re.compile(r"(?<![a-zçğıöşü])([a-eA-E])\s*[- ]?\s*(?:blo[kğ]|\d{2,3}\b)", re.IGNORECASE)


def building_of(location, text=""):
    for source in (location, text):  # önce yazılan konum, yoksa bildirim metni
        s = (source or "").strip()
        if not s:
            continue
        m = BLOCK_RE.search(s)
        if m:
            return f"{m.group(1).upper()} Blok"
        low = s.lower().replace("İ", "i")
        for word, name in BUILDING_KEYWORDS:
            if word in low:
                return name
        if source is location:
            return s[:40]
    return "Belirtilmemiş"


def cluster_building(c):
    """Kümedeki bildirimlerin en çok geçtiği bina (panelde binaya göre filtre için)."""
    counts = {}
    for r in state["reports"]:
        if r["clusterId"] == c["id"]:
            b = building_of(r["location"] or c["location"], r["text"])
            counts[b] = counts.get(b, 0) + 1
    return max(counts, key=counts.get) if counts else building_of(c["location"], c["title"])


def get_stats():
    with lock:
        now = datetime.now(timezone.utc)
        clusters = {c["id"]: c for c in state["clusters"]}
        by_category, by_building, daily = {}, {}, {}
        for c in state["clusters"]:
            by_category[c["category"]] = by_category.get(c["category"], 0) + len(c["reportIds"])
        for r in state["reports"]:
            c = clusters[r["clusterId"]]
            b = by_building.setdefault(building_of(r["location"] or c["location"], r["text"]), {"reports": 0, "open": set()})
            b["reports"] += 1
            if c["status"] != "resolved":
                b["open"].add(c["id"])
            day = parse_iso(r["createdAt"]).astimezone().date().isoformat()  # sunucunun yerel günü
            daily[day] = daily.get(day, 0) + 1
        today = now.astimezone().date()
        return {
            "total": len(state["reports"]),
            "open": sum(1 for c in state["clusters"] if c["status"] != "resolved"),
            "byCategory": by_category,
            "byStatus": {s: sum(1 for c in state["clusters"] if c["status"] == s) for s in STATUSES},
            "byBuilding": sorted(
                ({"name": k, "reports": v["reports"], "openClusters": len(v["open"])} for k, v in by_building.items()),
                key=lambda b: (-b["reports"], b["name"]),
            ),
            "daily": [
                {"date": d, "count": daily.get(d, 0)}
                for d in ((today - timedelta(days=i)).isoformat() for i in range(6, -1, -1))
            ],
            "last24h": sum(1 for r in state["reports"] if now - parse_iso(r["createdAt"]) < timedelta(hours=24)),
        }


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def send_json(self, code, body):
        data = json.dumps(body, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(data)

    def read_json(self):
        length = min(int(self.headers.get("Content-Length") or 0), 100_000)
        return json.loads(self.rfile.read(length) or b"{}")

    def route(self, method):
        url = urlparse(self.path)
        parts = [p for p in url.path.split("/") if p]
        if parts[:2] != ["api", "v1"]:
            return False
        rest = parts[2:]
        try:
            if method == "GET" and rest == ["status"]:
                return self.send_json(200, {**status, "llm": client is not None})
            if not status["ready"] and state is None:
                return self.send_json(503, {"error": "Sunucu hazırlanıyor, birkaç saniye sonra tekrar deneyin."})
            if method == "POST" and rest == ["reports"]:
                return self.send_json(201, submit_report(self.read_json()))
            if method == "POST" and rest == ["reports", "similar"]:
                return self.send_json(200, find_similar(self.read_json()))
            if method == "GET" and rest == ["clusters"]:
                return self.send_json(200, list_clusters(parse_qs(url.query).get("status", [None])[0]))
            if method == "GET" and len(rest) == 2 and rest[0] == "clusters":
                c = get_cluster(rest[1])
                return self.send_json(200, c) if c else self.send_json(404, {"error": "Küme bulunamadı"})
            if method == "PATCH" and len(rest) == 2 and rest[0] == "clusters":
                c = update_status(rest[1], self.read_json())
                return self.send_json(200, c) if c else self.send_json(404, {"error": "Küme bulunamadı"})
            if method == "GET" and rest == ["stats"]:
                return self.send_json(200, get_stats())
            if method == "POST" and rest == ["demo", "reset"]:
                if status["ready"]:
                    start_seed()
                return self.send_json(202, {"ok": True})
            return self.send_json(404, {"error": "Bilinmeyen endpoint"})
        except ValueError as err:
            return self.send_json(400, {"error": str(err)})
        except Exception as err:
            print(f"! {method} {self.path}: {type(err).__name__}: {err}", file=sys.stderr)
            return self.send_json(500, {"error": "Sunucu hatası"})

    def do_GET(self):
        if self.route("GET") is not False:
            return
        # Gizli dosyaları (.env, .data, .models, .venv, .git) dışarı verme
        if any(p.startswith(".") for p in urlparse(self.path).path.split("/") if p):
            return self.send_error(404)
        super().do_GET()

    def do_POST(self):
        if self.route("POST") is False:
            self.send_error(404)

    def do_PATCH(self):
        if self.route("PATCH") is False:
            self.send_error(404)

    def log_message(self, fmt, *args):
        if args and "/api/v1/" in str(args[0]) and "/status" not in str(args[0]):
            super().log_message(fmt, *args)


if __name__ == "__main__":
    startup()
    print(f"Comple: http://localhost:{PORT}")
    print(f"Yapay zekâ kararı: {'AÇIK (' + LLM_MODEL + ')' if client else 'KAPALI (.env içinde ANTHROPIC_API_KEY yok) - eşik yöntemi kullanılır'}")
    ThreadingHTTPServer(("0.0.0.0", PORT), Handler).serve_forever()
