# Packaging: Android app, e-note taker, optional desktop

What is in the repository: `capacitor.config.ts`, the generated `android/` project (Capacitor 9, app id `in.autoed.classroom`), and the e-note taker route `/enote` (`src/enote/`).
What is NOT done: no APK/AAB has been built or signed, nothing has been run on a real tablet, no Play listing exists, and the Tauri desktop shell is not created (only described below).

## 0. One-time setup on your computer
- Node.js 24 or newer (the Capacitor 9 CLI refuses older Node). Check with `node -v`.
- Android Studio (current stable). On first launch let it install the Android SDK, platform tools and a JDK 21 (Settings > Build > Gradle > Gradle JDK = the bundled JBR).
- In the repo: `npm install`.
- Create `.env.production` in the repo root (the Supabase keys are compiled into the app):
  ```
  VITE_SUPABASE_URL=https://<project>.supabase.co
  VITE_SUPABASE_ANON_KEY=<anon key>
  ```

## 1. Build and run the Android app (student tablet / mentor phone)
1. `npm run cap:build` (runs `tsc`, `vite build`, then `cap sync android`, copying `dist/` into `android/app/src/main/assets/public`).
2. `npm run cap:open:android` opens the project in Android Studio. Wait for Gradle sync to finish.
3. Plug in a tablet with USB debugging on (or start an emulator) and press Run. Or from the terminal: `npm run cap:run:android`.
4. After every web change repeat step 1 (`npm run cap:sync` alone is enough if `dist/` is already fresh).
5. Live reload while developing: run `npm run dev -- --host`, then `CAP_SERVER_URL=http://<your-pc-ip>:5173 npm run cap:sync` and Run again. Unset the variable and re-sync before making a release build.

Notes
- The web app keeps its offline store (IndexedDB) inside the Android WebView; the `https` scheme in `capacitor.config.ts` keeps that storage stable across updates. Do not change `androidScheme` after students have data on devices.
- Screen orientation: the PWA manifest asks for landscape. To force it natively, add `android:screenOrientation="sensorLandscape"` to the `<activity>` in `android/app/src/main/AndroidManifest.xml` (tablets) and leave it unset for mentor phones.
- App icon / splash: put a 1024x1024 `assets/icon-only.png` (and `assets/splash.png`, 2732x2732) in `assets/`, then `npx capacitor-assets generate --android`.
- Camera/microphone: add `<uses-permission android:name="android.permission.CAMERA"/>` and `RECORD_AUDIO` to the manifest if you use exam snapshots or voice notes. Test on a device; WebView permission prompts must be accepted once.

## 2. Signing and release builds
1. Android Studio: Build > Generate Signed App Bundle / APK > Android App Bundle > Create new keystore (store file outside the repo; for example `~/keys/autoed-classroom.jks`). Write down the store password, key alias, key password and BACK UP the keystore in two places. Losing it means you can never update the app under the same listing (Play App Signing, below, reduces this risk).
2. Choose the `release` variant and finish. Output: `android/app/release/app-release.aab`.
3. Before the first release raise `versionCode` and `versionName` in `android/app/build.gradle` (`defaultConfig`) for every upload.
4. Command line alternative (needs the keystore configured in `android/app/build.gradle` `signingConfigs`, secrets taken from env vars, never committed): `cd android && ./gradlew bundleRelease`.
5. `android/.gitignore` already excludes build output; never commit `*.jks`, `keystore.properties` or `.env.production`.

## 3. Distribution
### Google Play (public or school-wide)
1. Create a Google Play Developer account (one-time USD 25; organisations need a D-U-N-S number).
2. Play Console > Create app. Fill App content: privacy policy URL (use the Privacy page text, hosted publicly), Data safety form (student data, accounts, optional camera/microphone), target audience (includes children: complete the Families policy questionnaire), and content rating.
3. Enrol in Play App Signing (default). Upload the `.aab` to Internal testing first, add tester emails, install from the opt-in link on a real tablet.
4. New personal developer accounts must run a closed test with 12+ testers for 14 days before production; organisation accounts are exempt. Check the current rule in Play Console.
5. Promote to Production when ready. For a private school roll-out use a Managed Google Play private app instead (next).

### MDM / school-managed fleet (recommended for classroom tablets)
Use Android Enterprise with any MDM (Google Endpoint Management, Scalefusion, Hexnode, Microsoft Intune, etc.).
1. Enrol tablets (zero-touch or QR provisioning on factory reset devices).
2. Publish the app as a Managed Google Play private app (Play Console > Advanced settings > Managed Google Play, add the organisation ID from the MDM), or upload the signed APK/AAB directly in the MDM as an in-house app.
3. Assign the app to the tablet group and set it to force-install.
4. Kiosk lock: in the MDM choose "dedicated device / single app (lock task) mode" and select `in.autoed.classroom`. For the e-note taker see section 4.
5. Disable the Play Store, camera (unless used), USB file transfer, and notifications for these devices through MDM policies.

### Sideloading (pilot only)
Share a signed `app-release.apk` (Build > Generate Signed Bundle / APK > APK). Devices must allow "install unknown apps". No automatic updates.

## 4. E-note taker (tablets and e-ink)
- Route: `/enote` (inside the app or in a browser). It is outside the normal menu, full screen, no navigation, big pen controls, black on white with no animation.
- Offline first: strokes are stored on the device on every change; handwritten pages are sent with the existing `note_save` RPC when the internet is available and appear in the student Notes list as "Handwritten". Existing handwritten notes are pulled in so the same student sees them on any device.
- Sign in once as the student (normal login), then open `/enote`.
- Kiosk lock (web level): open `/enote?kiosk=1&pin=1234`. This is remembered on the device. The lock hides the exit link, swallows the back button and right-click menu, asks for full screen on first touch, and asks the teacher PIN (4 to 8 digits) to unlock. Use `?kiosk=0` to clear it. The PIN is a classroom guard, not a security boundary.
- Real lock (recommended): build a dedicated e-note app that opens straight into the notebook: `CAP_START_PATH="/enote?kiosk=1&pin=1234" npm run cap:build`, then build and sign as in sections 2 and 3 (use a different `appId` in `capacitor.config.ts`, for example `in.autoed.enote`, if you want it installed next to the normal app). Lock it to the device with the MDM single-app (lock task) policy. There is no menu link to `/enote` inside the normal app, so ordinary students reach it only by this build or by typing the address in a browser. Unset `CAP_START_PATH` and re-run `cap:build` before building the normal app.
- E-ink devices (Onyx Boox, reMarkable-like Android e-readers): install the same APK or open the web page in the device browser. Turn on the vendor's "A2 / fast refresh" for the app in the device settings; the page itself uses no animation.
- Not built: handwriting-to-text (ink is stored as ink, by design), voice notes inside `/enote`, native stylus latency tuning, and pen-pressure testing on specific devices.

## 5. Optional: Tauri desktop shell (board PC, Windows/macOS/Linux)
Not created in the repo. Steps if you want a desktop wrapper for the classroom board PC:
1. Install Rust (rustup) and the Tauri prerequisites for your OS (https://tauri.app/start/prerequisites/). Windows needs WebView2 (preinstalled on Windows 11).
2. In the repo: `npm i -D @tauri-apps/cli@latest` then `npx tauri init` with: app name `AutoEd Classroom`, window title the same, web assets `../dist`, dev URL `http://localhost:5173`, dev command `npm run dev`, build command `npm run build`.
3. In `src-tauri/tauri.conf.json` set the main window to `"fullscreen": true`, `"decorations": false` for kiosk use, and identifier `in.autoed.classroom`.
4. `npx tauri dev` to try, `npx tauri build` to produce an installer (`.msi`/`.exe`, `.dmg`, `.deb`/`.AppImage`) in `src-tauri/target/release/bundle/`.
5. Sign installers for production (Windows code-signing certificate, Apple Developer ID + notarisation) or users will see security warnings.
6. Note the board also works as the PWA in Chrome/Edge: `chrome --kiosk --app=https://<your-host>/board/<classroomId>` is the simplest kiosk, with no installer.

## 6. Pre-flight checklist before giving devices to students
- Install on one real tablet; log in as a student; write in `/enote` with the airplane mode on; turn the network on and confirm the page appears under Notes.
- Confirm login persists after reboot and after the app is force-stopped.
- Check the app works on the school Wi-Fi (the Supabase host must be reachable; edge function `classroom-api` must be deployed for AI features, see STATUS.md).
- Keep the keystore and `.env.production` out of git and backed up.
