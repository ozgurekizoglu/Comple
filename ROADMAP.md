# Campus Pulse — 2 Saatlik Hackathon Roadmap (2 kişi, sadece web app)

> **Tema:** AI for Campus
> **Fikir:** Öğrencilerin kampüs sorun bildirimlerini anlamlarına göre birleştiren (aynı sorunu farklı cümlelerle bildirenleri tek kayıtta toplayan), kümeleyen ve yönetime öncelik sırasıyla gösteren sistem.
> **Kısıtlar:** 2 kişi · 120 dakika · **backend yok, harici veritabanı yok, tamamen mock veri.**
> **Ana ilke:** Campus Pulse ayrı bir öğrenci uygulaması olarak düşünülmüyor. Bugün tarayıcıda çalışan bir web app olarak yapılıyor, ama bütün mantık **tek bir modülde (`core.js`)** duruyor. Bu modül ileride okulun app'ine ya REST API'ye taşınarak ya da doğrudan gömülerek bağlanacak. Öğrenci okulun uygulaması dışında hiçbir şey indirmeyecek.

---

## ✅ Mevcut Durum (bilgisayar değişimi öncesi)

- **Bitti:** iskelet, `core.js`'in tamamı (tarayıcıda AI, kümeleme, öncelik), 41 mock bildirim, öğrenci ekranı, panelin liste ve canlı güncelleme kısmı.
- **Sırada:** panelde küme detayı → durum butonları → filtre → vurgu animasyonu → demo provası.
- Ayrıntılar, verilen kararlar ve devam talimatları: [CLAUDE.md](CLAUDE.md) (Claude Code bu dosyayı otomatik okur).
- Yeni bilgisayarda ilk iş: `python3 -m http.server 8000` ile açıp modelin (~120 MB) inmesini beklemek.

---

## 1. Mimari (bir bakışta)

```
┌──────────────────────────────┐          ┌──────────────────────────────┐
│ report.html                  │          │ admin.html                   │
│ "Okulun app'i" ekranı (taklit)│          │ Yönetim paneli               │
│ Öğrenci sorun bildirir        │          │ Önceliğe göre kümeler        │
└──────────────┬───────────────┘          └──────────────┬───────────────┘
               │  submitReport()                          │  listClusters(), updateStatus()
               ▼                                          ▼
        ┌────────────────────────────────────────────────────────┐
        │ core.js — TÜM İŞ MANTIĞI (DOM'a dokunmaz)               │
        │  1. Metni embedding'e çevir (transformers.js, tarayıcıda)│
        │  2. Kayıtlı bildirimlerle cosine benzerliği hesapla      │
        │  3. Benzerse kümeye ekle, değilse yeni küme aç           │
        │  4. Öncelik skorunu güncelle                             │
        └──────────────────────────┬─────────────────────────────┘
                                   ▼
                    localStorage (vektörler + kümeler)
                    ilk açılışta mock-data.js ile doldurulur
```

**Neden böyle?**
- Sunucu, veritabanı ve API anahtarı yok. AI modeli tarayıcıda çalışıyor, yani **gerçek semantik benzerlik** var, sahte değil.
- İki sayfa aynı `localStorage`'ı paylaşıyor. Biri öğrenci, biri yönetim ekranı olarak iki sekmede açıldığında panel **canlı güncelleniyor**, bu da demoda çok iyi görünüyor.
- `core.js` fonksiyonları ileride gelecek REST endpoint'lerle birebir eşleşiyor (Bölüm 3). Okula geçiş "UI'ı yeniden yaz" değil, "bu fonksiyonları sunucuya taşı" demek.

---

## 2. Teknoloji (kararlar kesin, tartışmaya vakit yok)

| Konu | Seçim | Neden |
|---|---|---|
| Arayüz | **Düz HTML + CSS + vanilla JS (ES modules)** | Build adımı ve npm yok, dosyayı kaydet ve yenile |
| Stil | **Pico.css** (CDN, tek satır) | Sıfır uğraşla düzgün görünüm |
| Embedding | **transformers.js** (CDN) + `Xenova/paraphrase-multilingual-MiniLM-L12-v2` | Türkçe destekliyor, tamamen tarayıcıda çalışıyor |
| Vektör arama | **Kendi cosine fonksiyonumuz** (~10 satır) | 100'den az bildirim için vektör DB gereksiz |
| Saklama | **localStorage** | Backend yok, sayfa yenilense de veri kalıyor |
| Çalıştırma | `python3 -m http.server 8000` | ES modules `file://` ile çalışmaz, yerel sunucu şart |

**Yedek plan (model inmezse):** `core.js` içinde `embed()` fonksiyonu kelime tabanlı bir benzerliğe düşer (normalize edilmiş kelime kümesi + Jaccard). Demo yine çalışır, sadece daha az akıllı olur.

---

## 3. `core.js` Sözleşmesi (İLK 10 DAKİKADA DONDURULACAK)

İki kişi bu imzalar üzerinden paralel çalışır. B, A bitirene kadar aynı imzalı sahte fonksiyonlar kullanır.

| `core.js` fonksiyonu | Dönen değer | İleride okul entegrasyonundaki karşılığı |
|---|---|---|
| `await init(onProgress)` | model yüklenir, ilk açılışta mock veri embed edilir | sunucu açılışı |
| `await submitReport({ text, location, category })` | `{ reportId, clusterId, isDuplicate, similarCount, clusterTitle, message }` | `POST /api/v1/reports` |
| `await findSimilar(text)` | en benzer 3 küme `[{ clusterId, title, score }]` | `POST /api/v1/reports/similar` |
| `listClusters({ status })` | önceliğe göre sıralı küme dizisi | `GET /api/v1/clusters` |
| `getCluster(clusterId)` | küme + içindeki tüm bildirimler | `GET /api/v1/clusters/{id}` |
| `updateStatus(clusterId, status)` | güncellenmiş küme | `PATCH /api/v1/clusters/{id}` |
| `getStats()` | `{ total, open, byCategory }` | `GET /api/v1/stats` |
| `resetDemo()` | localStorage temizlenir, mock veri yeniden yüklenir | (sadece demo) |

**Veri şekli:**
```js
// report
{ id, text, location, category, createdAt, clusterId, vector /* number[] */ }
// cluster
{ id, title, category, location, reportIds: [], status: "open"|"in_progress"|"resolved",
  priority, firstSeen, lastSeen }
```

---

## 4. Çekirdek Algoritma

**Kümeleme (her yeni bildirimde):**
1. `text` embedding'e çevrilir (`pooling: "mean", normalize: true`).
2. Her kümenin merkezine (bildirim vektörlerinin ortalaması) cosine benzerliği hesaplanır.
3. En yüksek skor ≥ **0.60** ise o kümeye eklenir. Eşik mock veriyle ayarlandı ve tek bir sabitte (`SIMILARITY_THRESHOLD`) duruyor.
4. Değilse yeni küme açılır, başlığı ilk bildirimin metni olur.

**Öncelik skoru (`priority()` tek fonksiyon):**
```
priority = 20 * log2(1 + bildirim_sayısı)
         + kategori_ağırlığı   (güvenlik 30, erişilebilirlik 25, teknik 15, wifi 15, yemekhane 10, diğer 5)
         + aciliyet_bonusu     (metinde "acil", "tehlike", "kırık", "su bas", "yangın", "düştü" → +20)
         + tazelik             (son 24 saatteki bildirim sayısı × 5)
```

---

## 5. Klasör Yapısı

```
Okulhackathon/
├── ROADMAP.md
├── README.md            # çalıştırma + okula entegrasyon notu
├── index.html           # iki sayfaya link + "Demo'yu sıfırla" butonu
├── report.html          # öğrenci ekranı (okul app'i taklidi, mobil görünüm)
├── admin.html           # yönetim paneli
├── css/style.css        # Pico üstüne küçük eklemeler
└── js/
    ├── core.js          # [A] tüm mantık: embed, kümeleme, öncelik, saklama
    ├── mock-data.js     # [A] ~40 Türkçe mock bildirim
    ├── report.js        # [B] öğrenci ekranı davranışı
    └── admin.js         # [B] panel davranışı
```

**Dosya sahipliği:** A `core.js` ve `mock-data.js` dosyalarına, B HTML, CSS, `report.js` ve `admin.js` dosyalarına dokunur. Böylece merge çakışması olmaz.

---

## 6. Zaman Planı (120 dakika)

**A = AI ve çekirdek mantık**, **B = arayüz ve demo**

### ⏱ 0:00 – 0:10 | Kurulum (ikisi birlikte)
- [ ] Repoyu klonlayın, `python3 -m http.server 8000` ile çalıştığını görün
- [ ] Bölüm 3'teki sözleşmeyi birlikte okuyun, değişecekse **şimdi** değişsin
- [ ] Klasör yapısını ve boş dosyaları oluşturup pushlayın
- [ ] A: modeli bir kere tarayıcıda yükleyin, böylece önbelleğe girer (ilk iniş birkaç dakika sürebilir)

### ⏱ 0:10 – 0:50 | Paralel çekirdek
- **A:**
  - [ ] `embed(text)`: transformers.js `pipeline("feature-extraction", ...)`
  - [ ] `cosine()`, `submitReport()`, kümeleme, localStorage okuma/yazma
  - [ ] `mock-data.js`: 8 gerçek sorunun her biri için 3–5 farklı ifade (projeksiyon, Wi-Fi, yemekhane, rampa/asansör, tuvalet, ısıtma, kütüphane, otopark) ve 6–8 tekil sorun
  - [ ] Konsolda test: "B-204'te projeksiyon açılmıyor" ile "B blok 2. kattaki sınıfta görüntü gelmiyor" aynı kümeye düşüyor mu? Eşiği buna göre ayarlayın
- **B:**
  - [ ] `report.html`: telefon genişliğinde kart; metin, konum ve kategori alanları; "Bildir" butonu; sonuç kutusu
  - [ ] `admin.html`: üstte 3 istatistik kartı, altta önceliğe göre sıralı küme listesi (başlık, bildirim sayısı rozeti, kategori, durum, öncelik çubuğu)
  - [ ] İkisi de **sahte `core.js` fonksiyonlarıyla** çalışsın (sabit JSON döndürsün)

### ⏱ 0:50 – 1:00 | 🔀 Entegrasyon 1
- [ ] B'nin sayfaları gerçek `core.js`'e bağlanır
- [ ] `init()` sırasında "AI modeli yükleniyor… %" göstergesi
- [ ] Mock veriyle panel dolu ve kümeler mantıklı görünüyor

### ⏱ 1:00 – 1:30 | Özellikler
- **A:**
  - [ ] `priority()` ve sıralama
  - [ ] `findSimilar()`: öğrenci yazarken "Bu sorun zaten bildirilmiş olabilir: … (7 kişi)" önerisi
  - [ ] `getStats()`, `updateStatus()`, `resetDemo()`
  - [ ] Mock embedding'leri localStorage'a yaz ki yenilemede tekrar hesaplanmasın
- **B:**
  - [ ] Küme detayı: tıklayınca içindeki tüm bildirimler ve benzerlik skorları açılsın
  - [ ] Durum değiştirme butonları (Açık → İşlemde → Çözüldü) ve filtre
  - [ ] Canlı güncelleme: `window.addEventListener("storage", render)` ile diğer sekmede bildirim gelince panel yenilensin, yeni kümeye kısa bir vurgu animasyonu
  - [ ] Öğrenci ekranında `findSimilar` önerisini göster (yazmayı bıraktıktan 500 ms sonra)

### ⏱ 1:30 – 1:45 | 🔀 Entegrasyon 2 ve cila
- [ ] Uçtan uca prova: öğrenci sekmesinde bildir, panel sekmesinde sayaç artsın
- [ ] Boş durum, hata durumu ve "model yüklenemedi" yedeği çalışıyor mu?
- [ ] README: çalıştırma komutu ve "okula nasıl bağlanır" (Bölüm 8'in kısa hali)

### ⏱ 1:45 – 2:00 | 🧊 Kod dondurma ve sunum
- [ ] **1:45'ten sonra yeni özellik yok**, sadece bug fix
- [ ] `resetDemo()` ile temiz başlangıç; demoyu 2 kez prova edin
- [ ] Yedek: demo akışının ekran kaydını alın (internet veya model sorunu olursa)
- [ ] Son commit ve push

---

## 7. Demo Senaryosu (3 dakika)

1. **Problem (20 sn):** "Yönetim aynı sorunu onlarca farklı cümleyle duyuyor ama kaç kişinin yaşadığını ve ne kadar acil olduğunu göremiyor."
2. **Panel (30 sn):** Mock veriyle dolu panel. En üstte "B blok projeksiyon arızası, 5 bildirim".
3. **Canlı bildirim (60 sn):** Ekran ikiye bölünmüş, solda öğrenci ekranı, sağda panel.
   - *"2. kattaki B sınıfında görüntü gelmiyor"* yazın. Daha göndermeden öneri çıkar: "Bu sorun zaten bildirilmiş olabilir". Gönderin, sağda sayaç 6'ya çıkar ve küme yukarı kayar.
   - Kelimeleri tamamen farklı ama anlamı aynı bir cümle yazın: **"Klasik anahtar kelime eşleştirme bunu yakalayamazdı."**
   - Tamamen yeni bir sorun yazın, yeni küme açıldığını gösterin.
4. **Entegrasyon (40 sn):** Bölüm 3'teki tabloyu gösterin: "Bütün mantık tek modülde. Okulun app'i bunu ya API olarak çağıracak ya da doğrudan gömecek. Öğrenci yeni bir uygulama indirmiyor."
5. **Kapanış (30 sn):** Gelecek planı (Bölüm 9).

---

## 8. Okulun Uygulamasına Geçiş Yolu (sunumda anlatılacak, bugün kodlanmayacak)

**Yol A — REST API (önerilen):** `core.js` içindeki fonksiyonlar bir Node.js (Express/Fastify) sunucusuna taşınır. transformers.js Node'da da aynı kodla çalışıyor. localStorage yerine bir veritabanı (örn. PostgreSQL + pgvector) gelir. Okulun app'i Bölüm 3'teki endpoint'leri çağırır. Öğrenci kimliği okul sisteminden hash olarak gelir, ayrı bir giriş ekranı olmaz.

**Yol B — Doğrudan gömme:** Okulun app'i web tabanlıysa ya da webview kullanıyorsa `report.html` app içinde açılır, `core.js` aynen kullanılır. Okulun admin paneli ise `admin.html`'i gömer.

**Değişmeyecek olanlar:** arayüz akışı, kümeleme algoritması, öncelik formülü, veri şekli. Değişecek tek şey veriyi saklayan yer.

---

## 9. Gelecek Planı (sunumda söylenecek)
- Fotoğraf ekleme ve görsel embedding (kırık rampa fotoğrafını metinle eşleştirme)
- Sorun çözülünce bildirim yapan herkese okul app'i üzerinden otomatik bildirim
- Sorumlu birime (bilgi işlem, yapı işleri, yemekhane) otomatik yönlendirme
- Kampüs krokisi üzerinde sorun yoğunluğu ısı haritası
- Tekrarlayan sorun tespiti ("her pazartesi Wi-Fi çöküyor" → kök neden uyarısı)

---

## 10. Gecikirse Kesilecekler (en üstteki ilk kesilir)
1. Yeni kümedeki vurgu animasyonu
2. Durum filtresi ve `getStats()` kartları
3. `findSimilar()` canlı öneri
4. Durum değiştirme butonları
5. **Asla kesilmez:** bildirim gönder, anlamsal kümeleme, önceliğe göre sıralı panel, iki sekmeli canlı demo

## 11. Riskler ve Önlemler
| Risk | Önlem |
|---|---|
| Model inişi yavaş (~100 MB) / hackathon interneti kötü | 0:00'da indirin, tarayıcı önbelleğe alır. Demoyu aynı tarayıcıdan yapın |
| Model hiç yüklenmiyor | `embed()` kelime tabanlı benzerliğe düşer, demo yine çalışır |
| Eşik yanlış (her şey birleşiyor ya da hiçbir şey birleşmiyor) | 0:50'de mock veriyle ayarlayın. Tek sabit, kolay değişir |
| `file://` ile açınca modüller yüklenmiyor | Her zaman `python3 -m http.server 8000` kullanın |
| Merge çakışması | Bölüm 5'teki dosya sahipliğine uyun, küçük ve sık commit atın |
| Demo anında bozulma | `resetDemo()` butonu ve önceden alınmış ekran kaydı |
