# OUTFIT. iOS App — Kurulum Rehberi

## 1. Expo projesi oluştur

```bash
npx create-expo-app OutfitApp --template blank
cd OutfitApp
```

## 2. Bağımlılıkları yükle

```bash
npx expo install \
  react-native-safe-area-context \
  react-native-screens
```

> **Not:** `react-native-safe-area-context` zorunludur — `SafeAreaProvider` ve `useSafeAreaInsets` buna bağlıdır.

## 3. App dosyasını kopyala

```bash
cp OutfitApp.jsx App.js
```

## 4. API URL'ini ayarla

`App.js` dosyasının üstünde (CONFIG bölümü):

```js
const API_BASE = 'http://localhost:8000';      // iOS Simulator
// const API_BASE = 'http://192.168.1.42:8000'; // Gerçek iPhone (kendi IP'ini yaz)
```

Mac'te IP bulmak için:
```bash
ipconfig getifaddr en0
```

## 5. Backend'i başlat (ayrı terminalde)

```bash
cd Outfit-Compatibility
./start_api.sh
```

Veya Docker ile:
```bash
docker-compose up api
```

## 6. Uygulamayı çalıştır

```bash
# iOS Simulator
npx expo start --ios

# Expo Go (iPhone — aynı WiFi'de olmalı)
npx expo start
# QR kodu Expo Go uygulamasıyla tara
```

---

## Özellikler

| Ekran | Özellik |
|-------|---------|
| **Katalog** | 500 ürün, 2 kolonlu grid, lazy loading |
| **Katalog** | Canlı arama (isim + ID) |
| **Katalog** | Kategori filtresi (chip'ler) |
| **Katalog** | Sayfalama (18 ürün/sayfa) |
| **Katalog** | Uzun bas → kombine ekle/çıkar |
| **Katalog** | Kart'a bas → ürün detayı |
| **Detay Sheet** | iOS bottom sheet (pageSheet) |
| **Detay Sheet** | Kombine ekle / çıkar |
| **Detay Sheet** | Benzerleri Bul → /api/recommend |
| **Kombin** | Seçili ürünleri listele |
| **Kombin** | Uyumluluk kontrolü → animasyonlu skor |
| **Kombin** | Öneriler Al → mini grid |
| **Kombin** | Kombini Tamamla → kategori seç |
| **Genel** | Toast bildirimleri (başarı / hata) |
| **Genel** | API sağlık kontrolü (header göstergesi) |
| **Genel** | Pull-to-refresh |
| **Genel** | Hata durumu + Tekrar Dene |

## Mimari Notlar

- **Context pattern:** `OutfitCtx` (global outfit state) + `ToastCtx` (global bildirimler)
- **API layer:** `apiFetch()` — 15 saniyelik timeout, HTTP hata yönetimi, AbortController
- **FlatList optimizasyonu:** `removeClippedSubviews`, `initialNumToRender`, `maxToRenderPerBatch`
- **Animasyonlar:** `useNativeDriver: true` (scale), `useNativeDriver: false` sadece width animasyonu için
- **ScoreBar:** `flex` animasyonu — RN'de `%` string width çalışmaz, bu yüzden flex kullanıldı
- **Image fallback:** Emoji katmanı altına, `Image` üste — load hatası emoji'yi ortaya çıkarır
- **SafeAreaProvider:** `react-native-safe-area-context`'ten, iOS notch/home bar için doğru yol

## Klasör Yapısı (tek dosya)

```
OutfitApp/
├── App.js                ← OutfitApp.jsx buraya kopyalanır
├── package.json
└── app.json
```

## Sorun Giderme

**"Network request failed"**
→ iOS Simulator için localhost çalışır. Gerçek cihazda IP adresini `API_BASE`'e yaz.

**"Unable to resolve module react-native-safe-area-context"**
→ `npx expo install react-native-safe-area-context` çalıştır, sonra `npx expo start -c`

**Ürünler yüklenmiyor**
→ `curl http://localhost:8000/health` ile API'nin çalıştığını kontrol et.
→ FastAPI loglarını incele: `docker-compose logs api -f`