// mock-data.js — ilk açılışta yüklenecek mock bildirimler. Sahibi: A
// TODO(A): ~40 bildirime tamamla: 8 gerçek sorun × 3–5 farklı ifade + 6–8 tekil sorun.
// Konular: projeksiyon, Wi-Fi, yemekhane, rampa/asansör, tuvalet, ısıtma, kütüphane, otopark.
// createdAt'leri son 3 güne yayın ki "tazelik" skoru anlamlı olsun.

export const MOCK_REPORTS = [
  { text: "B-204'te projeksiyon açılmıyor", location: "B Blok / 204", category: "teknik", createdAt: "2026-11-27T09:00:00Z" },
  { text: "B blok 2. kattaki sınıfta görüntü gelmiyor", location: "B Blok", category: "teknik", createdAt: "2026-11-27T13:20:00Z" },
  { text: "Kütüphanede internet sürekli kopuyor", location: "Kütüphane", category: "wifi", createdAt: "2026-11-26T14:00:00Z" },
  { text: "A blok girişindeki rampa kırık, tekerlekli sandalyeyle girilemiyor", location: "A Blok giriş", category: "erişilebilirlik", createdAt: "2026-11-28T07:45:00Z" },
];
