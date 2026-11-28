# Campus Pulse — 2.5 Saatlik Hackathon Roadmap

> **Tema:** AI for Campus
> **Fikir:** Öğrencilerin kampüs sorun bildirimlerini semantik olarak birleştiren (deduplication), kümeleyen ve yönetime öncelik sırasıyla gösteren sistem.
> **Ana ilke:** Campus Pulse **ayrı bir öğrenci uygulaması değildir.** Okulun mevcut uygulamasına bağlanan bir **arka uç servisidir (API-first)**. Öğrenci yalnızca okulun uygulamasını kullanır; bizim sistemimiz arka planda çalışır.

---

## 1. Mimari (bir bakışta)

```
┌────────────────────────┐        REST / JSON         ┌──────────────────────────────┐
│  Okulun mevcut app'i   │  ───────────────────────▶  │   Campus Pulse API (FastAPI) │
│  (mobil / web)         │   X-API-Key + student_ref  │                              │
│  "Sorun Bildir" ekranı │  ◀───────────────────────  │  1. Metni embedding'e çevir   │
└────────────────────────┘   cluster_id, durum, vb.   │  2. Vektör DB'de en yakın     │
                                                      │     kümeyi bul               │
┌────────────────────────┐                            │  3. Benzerse birleştir,       │
│  Yönetim Paneli        │  ◀── GET /clusters ──────  │     değilse yeni küme aç     │
│  (bizim demo paneli    │                            │  4. Öncelik skorunu güncelle  │
│   veya okulun admin'i) │                            └──────────────┬───────────────┘
└────────────────────────┘                                           │
                                                      ┌──────────────▼───────────────┐
                                                      │ ChromaDB (vektör)  + SQLite   │
                                                      └──────────────────────────────┘
```

**Neden bu şekilde?**
- Okulun app'i sadece 2-3 endpoint çağırır → entegrasyon maliyeti çok düşük.
- Öğrenci kimliği okul sisteminden gelir (`student_ref`), bizde ayrıca login yok.
- Yönetim paneli de aynı API'yi kullanır; okul isterse kendi admin paneline gömer.

---

## 2. Teknoloji Seçimi (hız odaklı, kararlar kesin)

| Katman | Seçim | Neden |
|---|---|---|
| API | **Python + FastAPI** | Otomatik OpenAPI/Swagger dokümanı → okulun geliştiricilerine direkt verilebilir |
| Embedding | **sentence-transformers** `paraphrase-multilingual-MiniLM-L12-v2` | Türkçe destekli, lokal çalışır, API key gerekmez, hızlı |
| Vektör DB | **ChromaDB** (embedded, dosyaya yazar) | Kurulum yok, `pip install` yeterli |
| İlişkisel veri | **SQLite** (SQLModel veya düz `sqlite3`) | Küme/bildirim meta verisi için |
| (Opsiyonel) LLM | Claude Haiku (`claude-haiku-5-5`) | Küme başlığı özetleme + kategori/aciliyet çıkarımı. **Yoksa kural tabanlı fallback.** |
| Yönetim paneli | **Tek HTML sayfası** (FastAPI'den servis edilir, vanilla JS + fetch) | Build adımı yok |
| Demo "okul app'i" | **Tek HTML form** (okulun app'ini simüle eder) | Entegrasyonu canlı göstermek için |

---

## 3. API Sözleşmesi (İLK 15 DAKİKADA DONDURULACAK)

Tüm istekler `X-API-Key: <okulun anahtarı>` başlığı taşır. Okulun app'i sunucudan sunucuya çağırır.

### `POST /api/v1/reports` — Yeni bildirim
```json
// istek
{
  "student_ref": "hash_8f3a...",        // okulun verdiği anonim öğrenci kimliği
  "text": "B-204'te projeksiyon açılmıyor",
  "location": "B Blok / 204",           // opsiyonel
  "category": "teknik",                 // opsiyonel, boşsa biz tahmin ederiz
  "source": "school_app"                // school_app | web | kiosk
}
// cevap 201
{
  "report_id": "r_123",
  "cluster_id": "c_45",
  "is_duplicate": true,
  "similar_count": 7,
  "cluster_title": "B blok 2. kat projeksiyon arızası",
  "status": "open",
  "message": "Bu sorun daha önce 6 kişi tarafından bildirildi, önceliği yükseltildi."
}
```

### `GET /api/v1/reports/{report_id}` — Öğrencinin kendi bildiriminin durumu
### `GET /api/v1/clusters?sort=priority&status=open` — Yönetim paneli listesi
```json
[{ "cluster_id": "c_45", "title": "...", "category": "teknik", "location": "B Blok",
   "report_count": 7, "priority_score": 86.4, "status": "open",
   "first_seen": "...", "last_seen": "...", "sample_reports": ["...", "..."] }]
```
### `GET /api/v1/clusters/{cluster_id}` — Küme detayı + tüm bildirimler
### `PATCH /api/v1/clusters/{cluster_id}` — Durum güncelle (`open | in_progress | resolved`)
### `POST /api/v1/reports/similar` — (Opsiyonel) Öğrenci yazarken "Bu sorun zaten bildirildi mi?" önerisi
### `GET /api/v1/stats` — Kategori/konum bazlı özet (panel üst kartları)

> Okulun geliştiricisine verilecek tek şey: **API base URL + API key + `/docs` (Swagger) linki.**

---

## 4. Çekirdek Algoritma

**Kümeleme (online, artımlı — her bildirimde):**
1. `text` (+ varsa `location`) birleştirilip embedding'e çevrilir.
2. Chroma'da **en yakın 5 bildirim** aranır (cosine).
3. En yakın benzerlik ≥ **0.72** (demo verisiyle ayarlanacak) **ve** konum çelişmiyorsa → o bildirimin kümesine eklenir.
4. Değilse yeni küme açılır; küme başlığı = ilk bildirim metni (LLM varsa özet).

**Öncelik skoru:**
```
priority = report_count_ağırlığı * log(1 + report_count)
         + kategori_ağırlığı          (erişilebilirlik/güvenlik > teknik > yemekhane > diğer)
         + aciliyet_bonusu            ("acil", "tehlikeli", "kırık", "su basmış" vb. anahtar kelime / LLM)
         + tazelik                    (son 24 saatte gelen bildirim sayısı)
```
Formül tek bir fonksiyonda (`priority.py`) durur; demo sırasında ağırlıklar kolayca ayarlanır.

---

## 5. Klasör Yapısı

```
Okulhackathon/
├── ROADMAP.md
├── README.md                  # kurulum + entegrasyon rehberi (okul geliştiricisi için)
├── requirements.txt
├── app/
│   ├── main.py                # FastAPI app, router'lar, static dosyalar
│   ├── api.py                 # endpoint'ler
│   ├── auth.py                # X-API-Key kontrolü
│   ├── embeddings.py          # model yükleme + encode
│   ├── clustering.py          # en yakın komşu + küme atama
│   ├── priority.py            # öncelik skoru
│   ├── llm.py                 # (opsiyonel) başlık/kategori, fallback'li
│   ├── db.py                  # SQLite modelleri
│   └── schemas.py             # Pydantic istek/cevap modelleri
├── static/
│   ├── admin.html             # yönetim paneli
│   └── school_app_demo.html   # okul app'i simülasyonu
├── scripts/
│   └── seed.py                # ~60 gerçekçi Türkçe bildirimle demo verisi
└── data/                      # chroma + sqlite dosyaları (.gitignore)
```

---

## 6. Zaman Planı (150 dakika)

Ekip 4 kişi varsayıldı: **A** = Backend/API, **B** = AI/Kümeleme, **C** = Frontend (panel + demo app), **D** = Veri/Demo/Sunum. 3 kişiyseniz D'nin işlerini C ve B paylaşır.

### ⏱ 0:00 – 0:15 | Kurulum ve sözleşme (herkes)
- [ ] Repo klonla, `python -m venv .venv`, `requirements.txt` (fastapi, uvicorn, sentence-transformers, chromadb, pydantic)
- [ ] Embedding modelini **şimdi** indir (ilk indirme birkaç dakika sürer): `python -c "from sentence_transformers import SentenceTransformer; SentenceTransformer('paraphrase-multilingual-MiniLM-L12-v2')"`
- [ ] Bölüm 3'teki API sözleşmesini oku, itiraz varsa şimdi değiştir — **sonra değişmez**
- [ ] Branch stratejisi: herkes kendi branch'inde, küçük sık merge (`main` hep çalışır durumda)

### ⏱ 0:15 – 1:05 | Çekirdek (paralel)
- **A:** `main.py`, `schemas.py`, `auth.py`, `db.py`; tüm endpoint'ler önce **sahte cevap** dönsün (C bloklanmasın)
- **B:** `embeddings.py` + `clustering.py`; tek başına test: 10 cümleyle eşik değeri ayarla
- **C:** `admin.html` iskeleti — küme kartları listesi, sahte JSON ile
- **D:** `seed.py` için 60 bildirim yaz: ~8 gerçek sorun × farklı ifadeler + 10 tekil sorun (projeksiyon, Wi-Fi, yemekhane, asansör/rampa, tuvalet, ısıtma, kütüphane, otopark)

### ⏱ 1:05 – 1:15 | 🔀 Entegrasyon noktası 1
- [ ] A + B: `POST /reports` gerçek kümelemeyi çağırıyor
- [ ] `seed.py` çalıştır → kümeler mantıklı mı? Eşiği ayarla

### ⏱ 1:15 – 1:50 | Özellikler
- **A:** `GET/PATCH /clusters`, `/stats`, `/reports/{id}`
- **B:** `priority.py` + (vakit varsa) `llm.py` ile küme başlığı & kategori; **fallback zorunlu**
- **C:** `admin.html` gerçek API'ye bağlı: önceliğe göre sıralı liste, küme detayı, durum değiştirme butonu, üstte istatistik kartları
- **D:** `school_app_demo.html` — okulun app'ini taklit eden form; gönderince "X kişi daha bildirdi" mesajı

### ⏱ 1:50 – 2:10 | 🔀 Entegrasyon noktası 2 + cila
- [ ] Uçtan uca akış: demo app'ten bildir → panelde küme sayısı canlı artıyor
- [ ] `/reports/similar` (yazarken öneri) — sadece her şey çalışıyorsa
- [ ] README: "Okulun app'ine nasıl bağlanır?" bölümü (3 adım + örnek `curl`)

### ⏱ 2:10 – 2:30 | 🧊 Kod dondurma + sunum
- [ ] **2:10'dan sonra yeni özellik yok**, sadece bug fix
- [ ] Demo veritabanını sıfırla + seed'le, demo senaryosunu 2 kez prova et
- [ ] Sunum: problem → canlı demo → entegrasyon mimarisi → gelecek planı
- [ ] Son commit + push

---

## 7. Demo Senaryosu (3 dakika)

1. **Problem (20 sn):** "Yönetim aynı sorunu 30 farklı şekilde duyuyor ama kaç kişinin yaşadığını göremiyor."
2. **Panel (30 sn):** Seed verisiyle dolu panel → en üstte "B blok projeksiyon arızası — 7 bildirim".
3. **Canlı bildirim (60 sn):** Okul app'i demosundan *"2. kattaki B sınıfında görüntü gelmiyor"* yaz → cevap: *"Bu sorun 7 kişi tarafından bildirildi"* → panelde sayaç 8'e çıkar, öncelik yükselir.
   Ardından tamamen yeni bir sorun yaz → yeni küme açıldığını göster.
4. **Entegrasyon (40 sn):** Swagger `/docs` sayfasını aç: "Okulun app'i bu 2 endpoint'i çağırıyor, öğrenci başka hiçbir uygulama indirmiyor."
5. **Kapanış (30 sn):** Gelecek planı (Bölüm 9).

---

## 8. Okul Uygulamasına Entegrasyon Rehberi (README'ye de girecek)

**Seçenek A — API entegrasyonu (önerilen):**
1. Okul, Campus Pulse'ı kendi sunucusunda/bulutunda çalıştırır (`uvicorn app.main:app`).
2. Okulun app backend'i, öğrenci "Sorun Bildir" dediğinde `POST /api/v1/reports` çağırır; `student_ref` olarak öğrenci numarasının hash'ini gönderir (kişisel veri bizde tutulmaz).
3. Cevaptaki `message` ve `similar_count` app ekranında gösterilir; durum takibi için `GET /reports/{id}`.

**Seçenek B — Gömülü (webview):** Okul, `school_app_demo.html` benzeri formu app içinde webview olarak açar. Kod değişikliği minimum.

**Seçenek C — Yönetim tarafı:** Okulun admin paneli `GET /clusters` ile listeyi çeker, ya da bizim `admin.html` iframe ile gömülür.

**Güvenlik notları:** API key sunucudan sunucuya kullanılır, mobil app'e gömülmez. Öğrenci kimliği yalnızca hash olarak gelir. CORS sadece okulun domain'ine açılır.

---

## 9. Gelecek Planı (sunumda söylenecek, kodlanmayacak)
- Fotoğraf ekleme + görsel embedding (kırık rampa fotoğrafı ile metni eşleştirme)
- Çözülen sorunda bildirim yapan herkese otomatik push bildirimi (okul app'i üzerinden, webhook ile)
- Sorumlu birime (bilgi işlem, yapı işleri, yemekhane) otomatik yönlendirme
- Isı haritası: kampüs krokisi üzerinde sorun yoğunluğu
- Tekrarlayan sorun tespiti (her pazartesi Wi-Fi çöküyor → kök neden uyarısı)

---

## 10. Gecikme Durumunda Kesilecekler (öncelik sırasıyla en önce kesilen en üstte)
1. `/reports/similar` (yazarken öneri)
2. LLM ile başlık/kategori → ilk bildirim metni başlık olur, kategori formdan gelir
3. `/stats` ve istatistik kartları
4. `PATCH` durum değiştirme
5. **Asla kesilmez:** `POST /reports` + kümeleme + önceliğe göre sıralı panel + canlı demo

## 11. Riskler ve Önlemler
| Risk | Önlem |
|---|---|
| Model indirmesi yavaş / internet kötü | 0:00'da indir; bir laptopta önbelleği paylaş |
| Eşik yanlış → her şey birleşiyor ya da hiçbir şey birleşmiyor | Seed verisiyle 1:05'te ayarla; eşik `.env`'de değil sabit, tek yerde |
| Merge çakışmaları | Dosya sahipliği Bölüm 6'daki gibi; ortak dosya sadece `schemas.py` (A'nın) |
| LLM API hatası / kota | `llm.py` her zaman fallback döner, demo LLM'siz de çalışır |
| Demo anında çökme | Seed'li DB'nin yedeği + demo videosu kaydı (2:20'de) |
