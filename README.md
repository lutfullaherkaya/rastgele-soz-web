# Nur Damlası — Risale-i Nur Günlük Okuma & Tefeül

Tüm Risale-i Nur külliyatından (15 eser) her gün deterministik olarak bir kısım sunan, rastgele okuma ve tefeül açma özelliği bulunan, hafif, çevrimdışı çalışabilen (PWA) ve iPhone 11 / Android / masaüstü uyumlu web uygulaması.

## Özellikler

- **Tam Külliyat (Hafif & Hızlı):** 15 eserin tamamı `data/books/*.json` olarak bölünmüş ve yalnızca ihtiyaç duyulan eser yüklenir.
- **Günün Kısmı & Rastgele Okuma:** Her güne özel sabit kısım, tek dokunuşla rastgele yeni kısım ve son 60 kısmı tekrarlamayan akıllı seçim.
- **Kitap Filtreleme:** İstediğiniz eserleri seçebilir veya *Ana 4 Eser*, *Lâhikalar*, *Diğer Eserler* hazır gruplarını kullanabilirsiniz.
- **Tefeül:** İsteğe bağlı niyetle (yalnızca cihazınızda saklanır) seçili eserlerden rastgele bir sayfa açar.
- **Doğrudan `risaleoku.com` Kaynak Bağlantısı:** Okuduğunuz kısmın tam kitap ve sayfa numarasıyla `https://risaleoku.com/#reader/<kitap>?page=<sayfa>` adresine gider.
- **Çift Katmanlı Ücretsiz Görsel Üretimi:**
  - *Katman 1 (Anlık, Çevrimdışı):* Metnin ruhuna göre tezhip ve suluboya tarzında cihaz içi Canvas çizimi.
  - *Katman 2 (Ücretsiz AI):* FLUX.1-schnell (Hugging Face Space) üzerinden sanatsal görsel üretir ve `IndexedDB` ile önbelleğe alır.
- **Mini Lûgat:** Osmanlıca kelimelere dokunarak sade Türkçe anlamını görebilirsiniz.
- **Okuma Araçları:** Kâğıt / Sepya / Gece teması, yazı boyutu ayarı, *Öncesini / Devamını Oku*, favoriler, kişisel notlar, okuma geçmişi, günlük seri, sesli okuma (TTS) ve 1080×1350 paylaşılabilir görsel kart.
- **PWA:** iPhone Safari ("Ana Ekrana Ekle"), Android Chrome ve masaüstüne uygulama gibi yüklenir.

## Veri Kaynağı ve Güncelleme

Metinler [`alitekdemir/Risale-i-Nur-Diyanet`](https://github.com/alitekdemir/Risale-i-Nur-Diyanet) açık kaynak derlemesinden üretilmiştir. Yeniden oluşturmak için:

```bash
python scripts/build_corpus.py
python scripts/generate_icons.py
```

## Ücretsiz Yayınlama (GitHub Pages)

1. GitHub'da yeni bir public depo oluşturun (`rastgele-soz-web`).
2. `main` dalına pushlayın:
   ```bash
   git remote add origin https://github.com/<KULLANICI>/rastgele-soz-web.git
   git push -u origin main
   ```
3. Depo ayarlarında **Settings → Pages → Source: GitHub Actions** seçin. Uygulama otomatik olarak yayınlanacaktır.
