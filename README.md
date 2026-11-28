# Campus Pulse

Akıllı kampüs sorun bildirim ve kümeleme sistemi. Plan: [ROADMAP.md](ROADMAP.md) · Mevcut durum ve Claude için devam notları: [CLAUDE.md](CLAUDE.md)

## Çalıştırma

İlk kurulum (bir kez):

```bash
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
cp .env.example .env   # içine ANTHROPIC_API_KEY=... yazın
```

Çalıştırma:

```bash
.venv/bin/python server.py
```

Sonra http://localhost:8000 adresini açın. (`file://` ile açmayın, ES modules çalışmaz.)

**Kümeleme sunucuda:** öğrencinin cihazı sadece bildirimi gönderir, model indirmez ve veri tutmaz. `server.py` bildirimi embedding'e çevirir (fastembed, ilk açılışta ~240 MB iner), en yakın 5 kümeyi aday seçer ve API anahtarı varsa son kararı Claude Haiku 5.5 verir ("internet" = "wifi" = "eduroam" gibi eşleşmeleri yakalar, yeni kümeye kısa başlık yazar). Anahtar yoksa ya da hata olursa eşik yöntemi kullanılır. Maliyet bildirim başına yaklaşık $0.0002. İlk açılışta 41 mock bildirim de modelden geçer (~1 dk).

**Telefondan demo:** telefon laptopla aynı ağdayken `http://<laptop-ip>:8000/report.html` açın; gönderilen bildirim panele 1–2 saniyede düşer. Ağ cihazları birbirinden ayırıyorsa: `cloudflared tunnel --url http://localhost:8000`.

Demo için `report.html` ve `admin.html` sayfalarını iki ayrı sekmede yan yana açın.

## Dosyalar

| Dosya | Sahibi | Ne yapar |
|---|---|---|
| `server.py` | A | Tüm iş mantığı ve veri: embedding, küme merkezine göre birleştirme, Claude kararı, öncelik, REST API (`/api/v1/...`) |
| `js/core.js` | A | Tarayıcı istemcisi: her fonksiyon bir endpoint çağırır |
| `mock_reports.json` | A | İlk açılışta yüklenen mock bildirimler |
| `report.html`, `js/report.js` | B | Öğrenci ekranı (okul app'i taklidi) |
| `admin.html`, `js/admin.js` | B | Yönetim paneli |
| `css/style.css` | B | Pico.css üstüne eklemeler |

## Okulun uygulamasına bağlanma

Bütün mantık `server.py`'de ve REST API olarak açık (`/api/v1/reports`, `/api/v1/clusters`, ... listesi `server.py`'nin başında). Okulun uygulaması bu endpoint'leri doğrudan çağırabilir (ROADMAP.md Bölüm 3 ve 8).

## Notlar

- İlk açılışta sunucu embedding modelini (~240 MB) indirir ve mock veriyi kümeler (~1 dk). Demodan önce sunucuyu bir kez çalıştırın.
- Yapay zekâ kapalıyken kullanılan birleştirme eşiği `server.py` içindeki `SIMILARITY_THRESHOLD` sabitinde (0.60).
