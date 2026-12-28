# DE88 DSP Audio Mobile (Doddi Elektronik88)

Paket siap upload ke GitHub untuk build APK otomatis via **GitHub Actions** + **Capacitor**.

## Isi Paket
- `package.json` & `capacitor.config.ts`
- `.github/workflows/build-apk.yml` (otomatis `npx cap add android`, `cap sync`, dan `./gradlew assembleDebug`)
- `www/index.html`, `www/style.css`, `www/app.js`

## Cara Build APK di GitHub
1. Buat repository baru di GitHub.
2. Upload semua isi folder/ZIP ini ke root repository (branch `main`).
3. Buka tab **Actions** → jalankan workflow **Build DE88 DSP Android APK** (atau tunggu otomatis saat push).
4. Setelah selesai, unduh artifact **`DE88-DSP-Audio-APK`** (`app-debug.apk`).

Kontak: Doddi Elektronik88 • WA `081217719882`
