# CLAUDE.md — Comple

Bu dosya, projede çalışan Claude oturumunun bilmesi gerekenleri toplar. Claude Code bu dosyayı her oturumda otomatik okur. Proje iki bilgisayarda (Özgür'ün ve Fatih'in) ortak GitHub reposu üzerinden ilerliyor; çalışmaya başlamadan önce `git pull` yap. Verilen kararlar ve mevcut durum aşağıda.

## Kullanıcılar ve iletişim
- Ekip 2 kişi, bir hackathondayız (tema: **AI for Campus**). Toplam süre 2 saat, plan: [ROADMAP.md](ROADMAP.md).
- Kullanıcılar Türkçe yazıyor: **Türkçe cevap ver.** Arayüzdeki tüm metinler de Türkçe.
- Vakit çok kısıtlı: uzun tartışma yerine kısa öneri + uygulama. Kod dondurma: planın 1:45'inden sonra yeni özellik yok, sadece bug fix.

## Proje
Comple: öğrencilerin kampüs sorun bildirimlerini **anlamlarına göre** birleştiren (aynı sorunu farklı cümlelerle bildirenleri tek kümede toplayan) ve yönetime öncelik sırasıyla gösteren sistem.

**Kesin kısıtlar (kullanıcı kararı, değiştirme):**
- **Harici veritabanı yok, tamamen mock veri.** Veri sunucuda tek bir JSON dosyasında (`.data/state.json`, git'e girmez).
- **Kümeleme sunucuda yapılır (2026-11-28, Fatih'in kararı).** Öğrencinin cihazı sadece bildirimi gönderir; model indirmez, veri tutmaz. Neden: öğrenci 120 MB model indirmek zorunda kalıyordu, veri her cihazın kendi localStorage'ındaydı (telefondan gelen bildirim panele ulaşamıyordu) ve öğrencinin tarayıcısı herkesin bildirimlerini tutuyordu. Bu, ROADMAP Bölüm 8'deki "Yol A" (REST API).
- Öğrenci ayrı bir uygulama indirmeyecek: sistem ileride **okulun kendi uygulamasına** REST API olarak bağlanacak. Endpoint'ler `server.py` başında listeli.
- Tarayıcı tarafında npm / build adımı yok. Düz HTML + CSS + vanilla JS (ES modules). Stil: Pico.css (CDN).

## Mimari
- `server.py` — **tüm iş mantığı ve veri:** embedding (fastembed), kümeleme, Claude kararı, öncelik, saklama, REST API (`/api/v1/...`) ve statik dosyalar. Nokta ile başlayan yolları (`.env`, `.data`, `.models`, `.git`) dışarı vermez.
- `js/core.js` — ince istemci, DOM'a dokunmaz. Her fonksiyon bir endpoint çağırır. ROADMAP Bölüm 3'teki isimler aynı; **hepsi artık Promise döner** (`listClusters`, `getCluster`, `updateStatus`, `getStats` dahil, `await` ile çağır).
  - `init(onProgress)`, `submitReport({text, location, category})`, `findSimilar(text)`, `listClusters({status})`, `getCluster(id)`, `updateStatus(id, status)`, `getStats()`, `resetDemo(onProgress)`, `onChange(callback)`
  - `onChange`: `/api/v1/status`'taki `version`'ı 1.5 sn'de bir yoklar, değişince callback'i çağırır. Panel canlı güncellemeyi bununla yapar (eski `storage` olayının yerine; başka cihazdan gelen bildirimi de görür).
- `mock_reports.json` — 41 Türkçe mock bildirim (8 tekrar eden sorun × 4–5 ifade + 7 tekil). `hoursAgo` alanı yükleme anına göre tarih üretir.
- `report.html` + `js/report.js` — öğrenci ekranı (okulun app'indeki "Sorun Bildir" ekranının taklidi).
- `admin.html` + `js/admin.js` — yönetim paneli.
- `index.html` — iki sayfaya link + "Demo'yu sıfırla".
- `sunum.html` — jüriye gösterilecek 4 slaytlık sunum (sorun → çözüm → iki aşamalı yapay zekâ kararı → öncelikli liste). Bağımsız sayfa, `core.js` kullanmaz, `index.html`'den link yok. Gezinme: ok tuşları / boşluk / tıklama, alttaki noktalar.

## server.py'de verilmiş kararlar (neden böyle)
- **Embedding:** fastembed + `sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2` (tarayıcıda kullanılan modelin aynısı), normalize. İlk açılışta ~240 MB `.models/` klasörüne iner, sonra bildirim başına ~20 ms.
- **Kümeleme:** yeni bildirim, her kümenin **merkezine** (bildirim vektörlerinin ortalaması) cosine ile karşılaştırılır. Önce "en yakın tek bildirim" denendi; zincirleme yanlış birleşmeler yaptığı için merkeze geçildi.
- **Yapay zekâ kararı (`decide()`):** API anahtarı varsa en yakın 5 küme (skoru eşiğin yarısından büyük olanlar) başlık + son 3 örnek bildirimle Claude Haiku 5.5'e gider; model `match` (küme id ya da null), `category`, `title` döndürür. Yeni kümenin başlığı modelin yazdığı kısa başlık olur. Claude çağrısı kilit dışında yapılır. Neden: embedding skorlarında doğru eşleşmeler (Wi-Fi kümeleri 0.56–0.60) ile yanlışlar (asansör ↔ su sebili 0.57) aynı aralıkta, hiçbir eşik ikisini ayıramıyor.
- **Yedek (eşik):** anahtar yoksa ya da Claude hata verirse `SIMILARITY_THRESHOLD = 0.6`. Mock veriyle ölçüldü: 0.58'de yanlış birleşmeler başlıyor, 0.65'te aynı sorunlar bölünüyor. Her bildirimde `decidedBy: "llm" | "threshold"` tutulur; `state.judge` mock verinin hangi yöntemle kümelendiğini tutar, açılışta değişmişse mock veri yeniden kümelenir.
- **Öncelik:** `20·log2(1+bildirim) + kategori ağırlığı + aciliyet (+20) + 5·son 24 saatteki bildirim`. Kümeler listelenirken yeniden hesaplanır.
- Çözülmüş (`resolved`) bir kümeye yeni benzer bildirim gelirse küme tekrar `open` olur.
- Kategori boşsa Claude'un kategorisi, o da yoksa anahtar kelime tahmini (`CATEGORY_KEYWORDS`) kullanılır.

**Yapay zekâ kararıyla ölçüm (2026-11-28):** 41 bildirim → 17 küme (ideal 15), **yanlış birleştirme yok**. Kütüphane Wi-Fi 5/5 tek kümede, priz ayrı. Ayrı kalan 2 bildirim: oda numarası yazmayan "B blok 2. kattaki sınıfta görüntü gelmiyor" ve "D bloğun giriş katındaki lavabolar" (1. kat ile aynı yer mi belirsiz). Bildirim başına ~1.5 sn.

**Bilinen zayıflıklar (sadece eşik yönteminde, yapay zekâ kapalıyken):** "Kütüphanede priz yok" kütüphane Wi-Fi kümesine katılıyor; projeksiyon bildirimleri 3 + 2 olarak iki kümeye bölünüyor. Yapay zekâ açıkken bu sorunlar yok.

## Mevcut durum
**Bitti ve tarayıcıda doğrulandı:**
- Proje iskeleti, `core.js`'in tamamı, 41 mock bildirim
- Öğrenci ekranı: bildirim gönderme, yazarken benzer sorun önerisi (500 ms bekleyerek), sonuç mesajı
- Panel: özet kartlar (toplam, son 24 saat, açık/işlemde/çözüldü), grafikler (binalara göre, kategoriye göre, son 7 gün; kütüphanesiz düz HTML çubuklar), duruma ve binaya göre filtre (bina çubuğuna tıklamak da süzer), kümeye tıklayınca detay penceresi (öğrenci bildirimleri, benzerlik %, tarih, yapay zekâ/eşik) ve durum butonları, yeni bildirim alan kümeye vurgu, canlı güncelleme
- Panel listesi: sıralama seçimi (öncelik, bildirim sayısı çoktan aza / azdan çoğa, en yeni, en eski; `admin.js` içindeki `SORTERS`), çözülmüş kümeler her zaman en altta, öncelik çubukları listedeki en yüksek önceliğe göre göreli
- Arayüz yeniden tasarlandı, uygulamanın adı "Comple" oldu (eski adı Campus Pulse; `.claude/launch.json`'daki yapılandırma adı hâlâ `campus-pulse`)
- Sunum sayfası (`sunum.html`)
- Öğrenci formu: gönderim sürerken buton kilitli (çift gönderim yok), hata mesajı gösteriliyor
- Sunucu: yeni bildirimler `submit_lock` ile sırayla karara girer (aynı anda gelen iki benzer bildirim ayrı küme açmasın diye)
- `/api/v1/stats` artık `byStatus`, `byBuilding` ([{name, reports, openClusters}]), `daily` (son 7 gün) ve `last24h` da döndürür. Bina, serbest yazılmış konumdan `building_of()` ile çıkarılır ("B Blok / 204", "B204" → "B Blok"; konum boşsa metinden). Kümeler `building` alanıyla gelir.
- Sayfa Finder'dan (`file://`) açılırsa doğru localhost linkini gösteren uyarı çıkar

**Özgür'ün bilgisayarı (2026-12-04'te repo baştan klonlandı):** `.venv`, `.env`, `.models/` henüz yok. Önce aşağıdaki kurulum komutlarını çalıştır, `.env`'e anahtarı yaz; ilk açılışta model iner.

**Sıradaki işler (öncelik sırasıyla):**
1. `report.js`: öneride bildirim sayısını da göster (`findSimilar` zaten `reportCount` döndürüyor)
2. Demo provası (ROADMAP Bölüm 7)

## Çalıştırma ve doğrulama
Claude Code'un önizlemesi: `.claude/launch.json` içindeki `campus-pulse` yapılandırması (`preview_start`).
```bash
.venv/bin/python server.py     # ilk kez: python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
```
- API anahtarı `.env` dosyasında (`ANTHROPIC_API_KEY=...`, git'e girmez). Sunucu açılışta yapay zekâ kararının AÇIK/KAPALI olduğunu yazar.
- Anahtar yoksa sunucu yine çalışır, kümelemeyi eşik yöntemiyle yapar.
- Telefondan deneme: telefon aynı Wi-Fi'da (ya da laptop telefonun hotspot'unda) iken `http://<laptop-ip>:8000/report.html`. Ağ cihazları birbirinden ayırıyorsa: `cloudflared tunnel --url http://localhost:8000`.
- `file://` ile açılmaz (ES modules). Port doluysa (`Address already in use`) başka port kullan: `PORT=8001 .venv/bin/python server.py`.
- **İlk açılışta sunucu embedding modelini (~240 MB) indirir ve mock veriyi Claude'dan geçirir (~1 dk)**; sonra saniyeler içinde açılır. Yeni bilgisayarda demodan önce mutlaka bir kez çalıştır.
- Temiz başlangıç: `index.html`'deki "Demo'yu sıfırla" ya da sunucuyu durdurup `.data/` klasörünü silmek.
- Hızlı kontrol (tarayıcı konsolu):
  ```js
  const core = await import('/js/core.js');
  (await core.listClusters()).map(c => `${c.title} (${c.reportIds.length}) p=${c.priority}`);
  await core.findSimilar('2. kattaki B sınıfında görüntü gelmiyor');
  ```
- Değişiklikten sonra `report.html` ve `admin.html`'i iki sekmede açıp bir bildirim gönder, panelde sayacın arttığını gör.

## Kod kuralları
- Kullanıcıdan gelen metni DOM'a **`textContent` ile** yaz, `innerHTML` ile değil (XSS).
- Tarayıcı tarafına yeni bağımlılık ya da build aracı ekleme (CDN yeter). Sunucu tarafındaki bağımlılıklar `anthropic` ve `fastembed` (requirements.txt); yenisini eklemeden önce sor.
- Dosya sahipliği (birleştirme çakışmasın diye): A → `server.py`, `js/core.js`, `mock_reports.json`; B → HTML (`sunum.html` dahil), CSS, `js/report.js`, `js/admin.js`.
- Git: tek dal `main`, GitHub'daki private repo. Küçük ve sık commit; push etmeden önce sayfaların açıldığını kontrol et.
