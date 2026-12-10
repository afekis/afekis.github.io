# AFEKS Design — mobil ilova (Android + iPhone)

React Native + Expo (SDK 58). Ilova saytni (`https://afekis.github.io/afeks-design/`) ichida ochadi va mobil imkoniyatlar qo‘shadi:

- mikrofon/kamera ruxsati (ovozli suhbat, ovoz klon, rasm yuklash);
- yaratilgan rasm, video, PDF/Word fayllarni telefonga saqlash yoki ulashish (`a[download]` va `blob:` havolalar ushlanadi);
- Android “Orqaga” tugmasi, pastga tortib yangilash, internet yo‘q ekrani, xato bo‘lsa qayta yuklash;
- tashqi havolalar (Telegram, to‘lov, manbalar) tizim brauzerida ochiladi;
- sayt ilova ichida ekanini `AFEKSApp/<versiya>` user-agent va `window.AFEKS_APP` orqali biladi (masalan, Google kirish tugmasi yashiriladi — Google WebView ichida kirishni bloklaydi).

## Avtomatik yig‘ish (GitHub Actions)
`afeks-design/mobile/**` o‘zgarsa yoki Actions → “AFEKS mobil ilova” → *Run workflow* bosilsa:
- **Android APK** (`AFEKS-Design-1.0.0.apk`)
- **iOS**: imzosiz IPA (Sideloadly/AltStore bilan o‘z Apple ID’ingiz orqali o‘rnatiladi) va simulyator build’i

Hammasi repo’ning **Releases** bo‘limiga `mobile-v1.0.0-buildN` relizi sifatida qo‘yiladi.

### Play Market uchun doimiy imzo (ixtiyoriy)
Hozir APK Expo’ning debug kaliti bilan imzolanadi — telefonga o‘rnatish uchun yetarli, lekin Play Market’ga yuklab bo‘lmaydi.
Doimiy kalit uchun repo Settings → Secrets → Actions ga qo‘shing: `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`.
Kalit yaratish: `keytool -genkeypair -v -keystore afeks.jks -alias afeks -keyalg RSA -keysize 2048 -validity 10000`, so‘ng `base64 -w0 afeks.jks`.
**Kalitni yo‘qotmang** — usiz ilovani yangilab bo‘lmaydi.

### App Store
Apple Developer akkaunti ($99/yil) kerak. Mac’da: `npm ci && npx expo prebuild -p ios && open ios/AFEKSDesign.xcworkspace` → Signing’da jamoangizni tanlang → Product → Archive.

## Mahalliy ishlab chiqish
```bash
npm ci
npx expo run:android   # Android Studio + emulyator yoki USB telefon
npx expo run:ios       # Mac + Xcode
npx tsc --noEmit       # tip tekshiruvi
```
