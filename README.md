# Campus Pulse

Akıllı kampüs sorun bildirim ve kümeleme sistemi. Plan: [ROADMAP.md](ROADMAP.md) · Mevcut durum ve Claude için devam notları: [CLAUDE.md](CLAUDE.md)

## Çalıştırma

```bash
python3 -m http.server 8000
```

Sonra http://localhost:8000 adresini açın. (`file://` ile açmayın, ES modules çalışmaz.)

Demo için `report.html` ve `admin.html` sayfalarını iki ayrı sekmede yan yana açın.

## Dosyalar

| Dosya | Sahibi | Ne yapar |
|---|---|---|
| `js/core.js` | A | Tüm iş mantığı: tarayıcıda embedding (transformers.js), küme merkezine göre birleştirme, öncelik, localStorage. Model inmezse kelime tabanlı yedeğe düşer. |
| `js/mock-data.js` | A | İlk açılışta yüklenen mock bildirimler |
| `report.html`, `js/report.js` | B | Öğrenci ekranı (okul app'i taklidi) |
| `admin.html`, `js/admin.js` | B | Yönetim paneli |
| `css/style.css` | B | Pico.css üstüne eklemeler |

## Okulun uygulamasına bağlanma

Bütün mantık `js/core.js` içinde ve her fonksiyon ileride bir REST endpoint'e karşılık geliyor (ROADMAP.md Bölüm 3 ve 8).

## Notlar

- İlk açılışta AI modeli (~120 MB) indirilir, sonra tarayıcı önbelleğinden saniyeler içinde açılır. Demodan önce aynı tarayıcıda bir kez açın.
- Birleştirme eşiği `js/core.js` içindeki `SIMILARITY_THRESHOLD` sabitinde (model için 0.60).
