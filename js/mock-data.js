// mock-data.js — ilk açılışta yüklenen mock bildirimler. Sahibi: A
// 8 tekrar eden sorun (farklı ifadelerle) + tekil sorunlar.
// hoursAgo: yükleme anına göre kaç saat önce bildirildi (demo günü tarihler hep taze kalsın diye).
// category boş olanlar bilerek boş: core.js kategoriyi metinden tahmin eder.

export const MOCK_REPORTS = [
  // 1) B-204 projeksiyon
  { text: "B-204'te projeksiyon açılmıyor", location: "B Blok / 204", category: "teknik", hoursAgo: 50 },
  { text: "B blok 2. kattaki sınıfta görüntü gelmiyor, hoca slayt gösteremedi", location: "B Blok", category: "teknik", hoursAgo: 30 },
  { text: "204 numaralı derslikte projektör bozuk", location: "B Blok", category: "", hoursAgo: 20 },
  { text: "B204 projeksiyon cihazı çalışmıyor, ders yarım kaldı", location: "", category: "teknik", hoursAgo: 6 },
  { text: "Sınıftaki projektör yine görüntü vermiyor", location: "B Blok / 204", category: "", hoursAgo: 2 },

  // 2) Kütüphane Wi-Fi
  { text: "Kütüphanede internet sürekli kopuyor", location: "Kütüphane", category: "wifi", hoursAgo: 70 },
  { text: "Kütüphane wifi'ı çok yavaş, hiçbir şey açılmıyor", location: "Kütüphane", category: "wifi", hoursAgo: 40 },
  { text: "Kütüphanenin 2. katında kablosuz ağa bağlanamıyorum", location: "Kütüphane 2. kat", category: "", hoursAgo: 22 },
  { text: "Eduroam kütüphanede sürekli düşüyor", location: "Kütüphane", category: "wifi", hoursAgo: 9 },
  { text: "Kütüphanede çalışırken bağlantı kesiliyor, ödev yükleyemedim", location: "", category: "", hoursAgo: 3 },

  // 3) Yemekhane
  { text: "Yemekhanede yemekler soğuk geliyor", location: "Merkez Yemekhane", category: "yemekhane", hoursAgo: 60 },
  { text: "Öğle yemeği buz gibiydi, ısıtılmadan veriliyor", location: "Yemekhane", category: "", hoursAgo: 28 },
  { text: "Yemekhanedeki yemekler hep soğuk servis ediliyor", location: "", category: "yemekhane", hoursAgo: 12 },
  { text: "Yemekhanede çorba bile soğuktu bugün", location: "Merkez Yemekhane", category: "yemekhane", hoursAgo: 4 },

  // 4) A blok rampa (erişilebilirlik)
  { text: "A blok girişindeki rampa kırık, tekerlekli sandalyeyle girilemiyor", location: "A Blok giriş", category: "erişilebilirlik", hoursAgo: 45 },
  { text: "A bloğun engelli rampası hasarlı, çok tehlikeli", location: "A Blok", category: "", hoursAgo: 25 },
  { text: "A blok önündeki rampada beton kırılmış, biri düştü", location: "A Blok giriş", category: "erişilebilirlik", hoursAgo: 8 },
  { text: "Tekerlekli sandalye kullanan arkadaşım A bloğa giremiyor, rampa bozuk", location: "", category: "erişilebilirlik", hoursAgo: 1 },

  // 5) C blok asansör
  { text: "C blok asansörü çalışmıyor", location: "C Blok", category: "erişilebilirlik", hoursAgo: 55 },
  { text: "C bloktaki asansör iki gündür arızalı", location: "C Blok", category: "", hoursAgo: 35 },
  { text: "C blokta asansör katlar arasında takıldı", location: "C Blok", category: "güvenlik", hoursAgo: 15 },
  { text: "C blok asansör yine bozuk, merdiven çıkamayan öğrenciler derse gelemiyor", location: "", category: "", hoursAgo: 5 },

  // 6) D blok tuvalet
  { text: "D blok 1. kat tuvaletlerinde su yok", location: "D Blok 1. kat", category: "diğer", hoursAgo: 48 },
  { text: "D bloğun giriş katındaki lavabolarda musluktan su akmıyor", location: "D Blok", category: "", hoursAgo: 26 },
  { text: "D blok tuvaletleri çok kirli ve su gelmiyor", location: "D Blok", category: "diğer", hoursAgo: 11 },
  { text: "D blok zemin kattaki WC'de su kesik", location: "", category: "", hoursAgo: 3 },

  // 7) Amfi ısıtma
  { text: "Büyük amfide kalorifer yanmıyor, çok soğuk", location: "Amfi 1", category: "diğer", hoursAgo: 52 },
  { text: "Amfi 1 buz gibi, ısıtma çalışmıyor", location: "Amfi 1", category: "", hoursAgo: 29 },
  { text: "Amfide montla ders dinliyoruz, ısıtma yok", location: "Amfi 1", category: "", hoursAgo: 10 },
  { text: "Amfi 1'deki petekler soğuk", location: "", category: "diğer", hoursAgo: 4 },

  // 8) Otopark aydınlatma (güvenlik)
  { text: "Arka otoparkta lambalar yanmıyor, akşam çok karanlık", location: "Arka otopark", category: "güvenlik", hoursAgo: 65 },
  { text: "Otopark akşamları zifiri karanlık, yürürken korkuyorum", location: "Otopark", category: "", hoursAgo: 33 },
  { text: "Arka otoparktaki aydınlatma bozuk, güvenli değil", location: "Arka otopark", category: "güvenlik", hoursAgo: 14 },
  { text: "Akşam dersinden çıkınca otoparkta hiç ışık yok", location: "", category: "", hoursAgo: 2 },

  // Tekil sorunlar (benzerlerine yakın ama farklı — ayrışmayı test eder)
  { text: "Kütüphanede masalarda priz yok, laptop şarj edemiyoruz", location: "Kütüphane", category: "teknik", hoursAgo: 18 },
  { text: "Bilgisayar laboratuvarında 3 bilgisayar açılmıyor", location: "Lab 2", category: "teknik", hoursAgo: 16 },
  { text: "Kantindeki fiyatlar çok yüksek", location: "Kantin", category: "yemekhane", hoursAgo: 40 },
  { text: "Spor salonu duşlarında sıcak su yok", location: "Spor salonu", category: "", hoursAgo: 21 },
  { text: "Bahçedeki bankların çoğu kırık", location: "Merkez bahçe", category: "diğer", hoursAgo: 58 },
  { text: "E blok koridorundaki su sebili bozuk", location: "E Blok", category: "", hoursAgo: 7 },
  { text: "Yangın merdiveni kapısı kilitli duruyor", location: "B Blok", category: "güvenlik", hoursAgo: 13 },
];
