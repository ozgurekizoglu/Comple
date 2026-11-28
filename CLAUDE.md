# CLAUDE.md — Campus Pulse

Bu dosya, projede çalışan Claude oturumunun bilmesi gerekenleri toplar. Claude Code bu dosyayı her oturumda otomatik okur. Proje başka bir bilgisayarda (Fatih'in bilgisayarı) devam ediyor; önceki oturumda verilen kararlar ve mevcut durum aşağıda.

## Kullanıcılar ve iletişim
- Ekip 2 kişi, bir hackathondayız (tema: **AI for Campus**). Toplam süre 2 saat, plan: [ROADMAP.md](ROADMAP.md).
- Kullanıcılar Türkçe yazıyor: **Türkçe cevap ver.** Arayüzdeki tüm metinler de Türkçe.
- Vakit çok kısıtlı: uzun tartışma yerine kısa öneri + uygulama. Kod dondurma: planın 1:45'inden sonra yeni özellik yok, sadece bug fix.

## Proje
Campus Pulse: öğrencilerin kampüs sorun bildirimlerini **anlamlarına göre** birleştiren (aynı sorunu farklı cümlelerle bildirenleri tek kümede toplayan) ve yönetime öncelik sırasıyla gösteren sistem.

**Kesin kısıtlar (kullanıcı kararı, değiştirme):**
- **Backend yok, harici veritabanı yok, tamamen mock veri.** Sadece tarayıcıda çalışan web app.
- Öğrenci ayrı bir uygulama indirmeyecek: sistem ileride **okulun kendi uygulamasına** REST API olarak ya da doğrudan gömülerek bağlanacak. Bu yüzden bütün mantık tek modülde (`js/core.js`), arayüz sadece onu çağırır.
- npm / build adımı yok. Düz HTML + CSS + vanilla JS (ES modules). Stil: Pico.css (CDN).

## Mimari
- `js/core.js` — **tüm iş mantığı, DOM'a dokunmaz.** Dışa açık fonksiyonların imzaları sabit (ROADMAP Bölüm 3); her biri ileride bir REST endpoint'e karşılık geliyor. **İmzaları değiştirme**, gerekiyorsa önce kullanıcıya sor.
  - `init(onProgress)`, `submitReport({text, location, category})`, `findSimilar(text)`, `listClusters({status})`, `getCluster(id)`, `updateStatus(id, status)`, `getStats()`, `resetDemo()`
- `js/mock-data.js` — 41 Türkçe mock bildirim (8 tekrar eden sorun × 4–5 ifade + 7 tekil). `hoursAgo` alanı yükleme anına göre tarih üretir.
- `report.html` + `js/report.js` — öğrenci ekranı (okulun app'indeki "Sorun Bildir" ekranının taklidi).
- `admin.html` + `js/admin.js` — yönetim paneli.
- `index.html` — iki sayfaya link + "Demo'yu sıfırla".
- Veri `localStorage`'da (`campus-pulse-v1` anahtarı). `core.js` her çağrıda oradan okur; iki sekme aynı veriyi görür ve panel `storage` olayıyla canlı güncellenir.

## core.js'te verilmiş kararlar (neden böyle)
- **Embedding:** transformers.js (CDN, `@huggingface/transformers@3`) + `Xenova/paraphrase-multilingual-MiniLM-L12-v2`, `dtype: "q8"`, mean pooling + normalize. Tamamen tarayıcıda çalışır.
- **Kümeleme:** yeni bildirim, her kümenin **merkezine** (bildirim vektörlerinin ortalaması) cosine ile karşılaştırılır. Önce "en yakın tek bildirim" denendi; zincirleme yanlış birleşmeler yaptığı için merkeze geçildi.
- **Eşik:** `SIMILARITY_THRESHOLD = { model: 0.6, fallback: 0.33 }`. Mock veriyle ölçüldü: model için 0.58'de yanlış birleşmeler başlıyor, 0.65'te aynı sorunlar bölünüyor. 0.60'ta 41 bildirim → 19 küme (ideal 15).
- **Yedek:** model yüklenemezse `embed()` kelime + harf üçlüsü hash vektörüne düşer (aynı cosine yolu, daha az akıllı). Hangi yöntemle kaydedildiği `state.embedder`'da tutulur; yöntem değişirse mock veri yeniden embed edilir.
- **Öncelik:** `20·log2(1+bildirim) + kategori ağırlığı + aciliyet (+20) + 5·son 24 saatteki bildirim`. `listClusters` okuma anında yeniden hesaplar.
- Çözülmüş (`resolved`) bir kümeye yeni benzer bildirim gelirse küme tekrar `open` olur.
- Kategori boşsa metinden anahtar kelimeyle tahmin edilir (`CATEGORY_KEYWORDS`).

**Bilinen zayıflıklar (model sınırı):** "Kütüphanede priz yok" kütüphane Wi-Fi kümesine katılıyor; projeksiyon bildirimleri 3 + 2 olarak iki kümeye bölünüyor. Kabul edildi, demoda bilinçli olarak bu örneklerden kaçınılabilir.

## Mevcut durum
**Bitti ve tarayıcıda doğrulandı:**
- Proje iskeleti, `core.js`'in tamamı, 41 mock bildirim
- Öğrenci ekranı: bildirim gönderme, yazarken benzer sorun önerisi (500 ms bekleyerek), sonuç mesajı
- Panel: istatistik kartları, önceliğe göre sıralı küme listesi, diğer sekmeden gelen bildirimle canlı güncelleme

**Sıradaki işler (öncelik sırasıyla):**
1. `admin.js`: kümeye tıklayınca detay (içindeki bildirimler, her birinin `score` benzerlik değeri, tarih)
2. `admin.js`: durum butonları (Açık → İşlemde → Çözüldü) — `updateStatus` sonrası `render()` çağır (`storage` olayı aynı sekmede tetiklenmez)
3. `admin.js`: durum filtresi (`listClusters({ status })`)
4. Yeni/güncellenen kümeye vurgu: `.cluster.flash` sınıfı `css/style.css`'te hazır, sadece eklenmesi lazım
5. `report.js`: öneride bildirim sayısını da göster (`findSimilar` zaten `reportCount` döndürüyor)
6. Demo provası (ROADMAP Bölüm 7)

## Çalıştırma ve doğrulama
```bash
python3 -m http.server 8000
```
- `file://` ile açılmaz (ES modules). Port doluysa (`Address already in use`) başka port kullan: `python3 -m http.server 8001`.
- **İlk açılışta model ~120 MB iner, birkaç dakika sürer**; sonra tarayıcı önbelleğinden saniyeler içinde açılır. Yeni bilgisayarda demodan önce mutlaka bir kez aç.
- Temiz başlangıç: `index.html`'deki "Demo'yu sıfırla" ya da konsolda `localStorage.clear()` + yenile.
- Hızlı kontrol (tarayıcı konsolu):
  ```js
  const core = await import('/js/core.js');
  core.listClusters().map(c => `${c.title} (${c.reportIds.length}) p=${c.priority}`);
  await core.findSimilar('2. kattaki B sınıfında görüntü gelmiyor');
  ```
- Değişiklikten sonra `report.html` ve `admin.html`'i iki sekmede açıp bir bildirim gönder, panelde sayacın arttığını gör.

## Kod kuralları
- Kullanıcıdan gelen metni DOM'a **`textContent` ile** yaz, `innerHTML` ile değil (XSS).
- Yeni bağımlılık ya da build aracı ekleme. CDN dışında bir şey gerekmez.
- Dosya sahipliği (birleştirme çakışmasın diye): A → `js/core.js`, `js/mock-data.js`; B → HTML, CSS, `js/report.js`, `js/admin.js`.
- Git: tek dal `main`, GitHub'daki private repo. Küçük ve sık commit; push etmeden önce sayfaların açıldığını kontrol et.
