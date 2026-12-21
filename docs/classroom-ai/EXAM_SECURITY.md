# Secure exam: what is built, how to provision tablets, how to test

Status: code written and unit-tested in a browser/Node environment. **The Android lock has not been compiled or run on any device** (no Android SDK was available when it was written). Treat every item in section 8 as unverified until you have run it on a real tablet and a real phone.

## 0. The honest limit (read first)
No remote exam is cheat-proof. A student can have a second device, a helper in the room, or a rooted phone. What this system does is make cheating **harder, more visible and reviewable**: a locked device, a server-anchored clock, encrypted paper at rest, a log of leaving the app, optional on-device face-presence checks, "same wrong answers" detection, and a facilitator watching a live board. **The facilitator is the real invigilator.** Every signal is a prompt for a conversation. Nothing here marks a child down, fails them or accuses them automatically (the one existing rule, "leave the screen more than N times and the paper is handed in", is the old per-exam limit `max_tab_switches` and is unchanged).

## 1. Pieces
| Piece | Where |
|---|---|
| Native lock plugin (Java) | `android/app/src/main/java/in/autoed/classroom/ExamLockPlugin.java`, `ExamDeviceAdminReceiver.java`, `MainActivity.java`, `res/xml/device_admin.xml`, `AndroidManifest.xml` |
| JS lock wrapper + browser fallback | `src/exam/lock.ts` |
| Exam state machine | `src/exam/session.ts` (+ `clock.ts`, `crypto.ts`, `face.ts`, `ports.ts`, `rpc.ts`) |
| Review score (explainable) | `src/exam/signals.ts` |
| Invigilator board | `src/exam/InvigilatorBoard.tsx` (+ `board.ts`), shown as the **Live invigilation** tab of `/exams/:examId` |
| Student screen | `src/pages/student/StudentExam.tsx` |
| Database | migrations `classroom_023_proctoring`, `classroom_024_similarity` |

## 2. Native plugin API (`ExamLock`, Capacitor)
Registered in `MainActivity.onCreate` (`registerPlugin(ExamLockPlugin.class)` before `super.onCreate`). JS: `createExamLock()` in `src/exam/lock.ts`.

| Method | Does |
|---|---|
| `enter({ exitSalt?, exitHash?, keepAwake? })` | Starts lock-task / screen pinning; `FLAG_SECURE` (no screenshots or recents thumbnail; `setRecentsScreenshotEnabled(false)` on Android 13+); keep-screen-on; immersive mode with swipe-only transient bars and system-gesture exclusion rects (Android caps these at 200 dp per edge); Do-Not-Disturb "total silence" **only if the user granted notification-policy access**; swallows Back; drops taps arriving through another app's overlay and counts them; screenshot callback on Android 14+. Device owner: `setLockTaskPackages` + `setLockTaskFeatures(NONE)` so home, recents, notifications and the status bar are off. Returns the status. |
| `exit({ code?, submitted? })` | Releases everything. Needs the staff code (SHA-256 of `salt + code`, compared natively; 5 wrong tries then a 60 s lockout) **or** `submitted: true` (called by the app after the paper is handed in). If the school never set a code, an unsubmitted exit is refused (`no_exit_code_set`). |
| `status()` | `{ native, locked, pinMode: none|pinned|locked, pinned, deviceOwner, lockTaskPermitted, flagSecure, dnd: on|off|needs_permission|unsupported, overlayTouches, focusLost, backgrounded, screenshots, othersRan }`. `othersRan` is "the app lost focus or went to the background at least once" (we do not read other apps' usage). |
| `events({ clear? })` | The native event buffer (300 events), so nothing is lost if the web view reloads. |
| `requestDndAccess()` | Opens the system screen where the user grants Do-Not-Disturb access (apps cannot grant it themselves). |
| event `lockEvent` | `{ type: focus_lost | focus_gained | background | foreground(durationMs) | unpinned | overlay_touch | screenshot | locked | unlocked | exit_refused | pin_error | lock_error, at }` |

Release builds use R8 (`minifyEnabled true`); `proguard-rules.pro` keeps the plugin and the receiver.

## 3. School setup (database)
Principal/admin, once per campus (RPC `exam_security_set(org, branch, secure_required, exit_code)`; `staffExamApi.setSecurity` in `src/exam/rpc.ts`; there is no admin screen for it yet):
```sql
select classroom.exam_security_set('<org>', '<branch>', true, '482913');   -- 4 to 8 digits; stored as salt + SHA-256 only
```
* `secure_required = true` (default): the exam only starts in the Android app with the lock active. In a browser the exam shows "Ask your invigilator / needs the exam app".
* `secure_required = false`: the exam may be taken in a browser, **clearly labelled "Practice mode - not secure"** on the student's screen, in the receipt and in the review flags. Use this for demos and rehearsals.
* Per exam (`exams.settings`): `face_check: 'off' | 'flag' | 'required'` (only effective when the school camera mode is on **and** the parent gave `exam_camera` consent), `camera_snapshots` (existing; tiny images, consent-gated), `min_battery_pct` (default 30), `max_tab_switches` (existing).

## 4. Provisioning school tablets (device owner = the strong lock)
As device owner the lock is silent and strict (no "Got it" pinning dialog, no unpin gesture). Do this on **factory-reset** tablets, one time.

**A. USB / adb (a few tablets)**
1. Factory reset; at setup skip Google account and every optional step (no accounts may exist on the device).
2. Enable Developer options, USB debugging.
3. Install the signed APK: `adb install app-release.apk`.
4. `adb shell dpm set-device-owner in.autoed.classroom/.ExamDeviceAdminReceiver` (must print "Success"; error "already has accounts" means remove accounts or reset again).
5. Open the app; sign in as a student; start a practice exam: no pin dialog should appear and the status bar and gestures should be gone.
6. To release a tablet later: add a debug-only "remove device owner" path, or factory reset. (`dpm remove-active-admin` only works for test-only owners.)

**B. QR / zero-touch provisioning (a whole classroom)**
1. Host the signed APK at an https URL; compute its checksum: `openssl dgst -binary -sha256 app-release.apk | openssl base64 | tr '+/' '-_' | tr -d '='`.
2. QR content (JSON): `{"android.app.extra.PROVISIONING_DEVICE_ADMIN_COMPONENT_NAME":"in.autoed.classroom/.ExamDeviceAdminReceiver","android.app.extra.PROVISIONING_DEVICE_ADMIN_PACKAGE_DOWNLOAD_LOCATION":"https://<host>/app-release.apk","android.app.extra.PROVISIONING_DEVICE_ADMIN_PACKAGE_CHECKSUM":"<checksum>","android.app.extra.PROVISIONING_SKIP_ENCRYPTION":true,"android.app.extra.PROVISIONING_WIFI_SSID":"<school wifi>","android.app.extra.PROVISIONING_WIFI_PASSWORD":"<password>"}`.
3. On a factory-reset tablet tap the welcome screen six times, scan the QR. Android downloads the app and makes it device owner.

**C. Through an MDM** (Scalefusion, Hexnode, Intune, Google Endpoint Management): enrol as dedicated device, publish the app, set single-app (lock task) kiosk for `in.autoed.classroom`, disable status bar, notifications, Play Store, USB file transfer, safe mode, factory reset. The app's own `enter()` then works inside the MDM kiosk (it will not claim device-owner itself if the MDM already is).

**Samsung Knox:** Knox Configure / Knox Manage can do the same single-app kiosk with extra controls (block multi-window, edge panels, screenshots, hardware keys). Use it as the MDM in option C; the app still sets `FLAG_SECURE`.

**Managed Chrome / Chromebooks (no app):** the browser fallback is practice mode only. For a Chromebook lab use an enterprise-managed kiosk session with the exam URL pinned, `ScreenCaptureAllowed=false`, `DeveloperToolsAvailability=2`, and the school sets `secure_required=false`. This is better than an unmanaged browser but it is **not** the secure mode in this document and is flagged as practice in the reports.

**A child's own phone:** the app asks Android for screen pinning (a confirm dialog the child must accept). It is weaker: the system unpin gesture (Back + Recents held) works. The app notices (`unpinned`) and tries to pin again, and it appears on the facilitator's board. If pinning is declined, the pre-check stops the exam ("Ask your invigilator").

## 5. How an exam runs (state machine, `src/exam/session.ts`)
`idle -> precheck -> (blocked) -> identity -> downloading -> ready -> running -> submitting -> submitted` (`failed` on unrecoverable errors; `blocked` can be retried).
* **Pre-check** (all must pass unless stated): lock active (or school allows browser practice), battery >= 30% or charging (unknown battery does not block), free space >= 50 MB (unknown does not block), server clock readable, camera consent shown (information only), network or a saved paper. A failed lock releases the pin again so a child is never stuck on a screen that cannot start.
* **Identity:** if `face_check` is on and consent exists, the on-device detector (`src/camera`) checks that exactly one face is present in most of five samples. Only a pass/fail and a timestamp are kept; frames are discarded. Three failures: `required` waits for the invigilator to confirm in person; `flag` lets the child continue and flags it. A device that cannot detect faces never blocks a child. During the exam a light monitor samples every 30 s and raises `face_absent` / `multiple_faces` only after a run of samples.
* **Paper:** `exam_start` returns the shuffled paper (answer keys are never sent). Each question is encrypted with AES-GCM using a random per-session key (bound to session + question id) and stored; a question is decrypted only when shown. By default the key is memory-only. Option `keyStorage: 'storage'` keeps the key beside the paper so a crashed tablet can reopen the exam without a network; that protects against casual file browsing, **not** against someone with full access to the device storage.
* **Timer:** server-anchored (`server_time`, re-anchored on every heartbeat using the round-trip midpoint). The tablet's date is never used for the deadline. A wrong tablet date (> 5 min) or a clock changed mid-exam is logged as `time_anomaly`. Offline restarts continue from the last known server time and never gain time from a changed clock.
* **Answers:** written to local storage on every change; sent to the school every 5 s; an offline tablet shows "No network - answers kept on this tablet" and resends. Heartbeat every 20 s carries signals and live state, and receives pause / extra time / "already closed".
* **Submit:** manual or automatic when time ends. No network: the hand-in is queued in the offline outbox (`src/offline`), the student gets a receipt marked "saved on this device", and it is delivered automatically when the network returns (`exam_submit` is unchanged and still does the marking).
* **Receipt:** answered count, time, and a short code (SHA-256 of the submitted answers) so a student can show what they handed in.
* **Resume after a crash:** reopening the exam restores answers, flags, deadline and queued signals from local storage; the paper is re-fetched (same seed) or reopened from the stored copy if the key was kept.

## 6. Signals and review priority (`src/exam/signals.ts`)
Kinds: `app_background, focus_lost, copy_paste_attempt, face_absent, multiple_faces, network_drop, time_anomaly, rapid_answers, devtools` plus `fullscreen_exit, screenshot_attempt, overlay, unpinned, lock_failed, identity_pass/fail, resume, paused/resumed, extra_time, practice_mode`. The device sends `ago_ms`; the server stores `now() - ago_ms`, so a wrong tablet clock cannot move events around. `proctor_log` caps 100 events per call and 2000 per sitting.

Score 0-100 = sum of per-kind points, each capped (for example `app_background` 8 each up to 40, `devtools` 25 each up to 50, `network_drop` 2 each up to 10), plus up to 15 for long total absence. Levels: <20 nothing unusual, 20-39 a little unusual, 40-69 worth a look, 70+ look at this first. Every reason is shown in words with the innocent explanations (a call, school Wi-Fi, looking down to write...). The result always carries `action: 'none'`.

**Same wrong answers** (`exam_similarity(exam, min_shared=3, min_ratio=0.6)`, staff only): among students who handed in, counts questions (mcq / numeric / short) both got wrong **with the same wrong answer**, relative to the smaller number of mistakes, and prints what chance alone would give for multiple-choice. Pairs are only compared inside one exam (one class, one paper); options are compared by text so shuffling does not hide matches.

## 7. Live board
`/exams/:examId` -> **Live invigilation** tab (`<InvigilatorBoard examId=... />`). Polls `proctor_summary` every 5 s: online / not heard from / paused / handed in, lock (locked, browser-not-secure, unlocked), face seen, answered count, last seen, review level. Tap for the event list, the score with reasons, **Pause student** / **Resume** (`exam_pause`, keeps the remaining time; the deadline is pushed out while paused so closing the exam cannot hand in a paused sitting) and **+5 / +10 / +15 min** (`exam_extend`, 1 to 120). All staff actions are logged (`log_access` + a proctor event with who and why).

## 8. Test checklist (needs a real device)
Build per `PACKAGING.md`, then on **(a) a device-owner tablet** and **(b) an ordinary phone**:
1. Start an exam: pre-check shows lock, battery, storage, clock, network all green. On (b) accept the pinning dialog. Decline it once: the exam must refuse to start and say "Ask your invigilator".
2. Status bar, home, recents, notification shade: unreachable on (a); on (b) the unpin gesture works and `Unpinned` shows on the facilitator board within ~30 s.
3. Screenshot (power + volume): blocked or black. Recents thumbnail: blank. Screen recording / casting: black.
4. Receive a call / WhatsApp message: no pop-up (with DND access granted; without it the pre-check still passes, the status shows `needs_permission`).
5. Pull down the shade (on a phone), switch app via gesture: events `focus_lost` / `app_background` with a duration; the existing warning counter increments.
6. Back button: does nothing. Rotate: answers kept.
7. Airplane mode for 2 minutes while answering: indicator turns to "No network", answers kept; turn it on: they reach the school; `network_drop` appears once.
8. Force-stop the app mid-exam, reopen: resumes with answers and the correct remaining time. Reboot the tablet: same (with `keyStorage: 'storage'` it must work with no network).
9. Change the tablet date by 2 hours: timer unaffected; `time_anomaly` flagged.
10. Let time run out in airplane mode: paper is queued, receipt says "saved on this device"; reconnect: delivered and marked.
11. Face check with a parent-consented student: pass; cover the camera 4 samples (about 2 min): `face_absent` once. Student with no consent: no camera at all.
12. From the facilitator's tablet: Pause a student (their clock freezes, banner shows), Resume, +10 min (clock jumps up within 20 s).
13. Wrong exit code 5 times: 60 s lockout; right code: unlocks and the student can reopen the exam later; after hand-in the lock releases by itself.
14. Browser (not the app) with `secure_required = true`: exam refuses to start. With `false`: starts with the "Practice mode - not secure" banner; copy/paste, right click, F12, Ctrl+P blocked and logged.

## 9. What was verified here, and what was not
Verified in this environment: TypeScript compile; unit tests for the state machine (every state, offline hand-in, timer drift and re-anchoring, pause, extra time, resume after a crash, queued delivery), AES-GCM round trip and tampering, the review score and its reasons, the browser fallback detection, face decisions, board helpers; the SQL functions (`proctor_log`, `proctor_summary`, `exam_pause`, `exam_extend`, `exam_similarity`) were run against the live project with seeded rows on the demo org and then removed.

**Not verified (needs hardware):** that the Java compiles against Capacitor 9 / compileSdk 37 and runs; lock-task and screen pinning behaviour per Android version and OEM (Samsung, Xiaomi, Realme and others customise pinning); DND; gesture exclusion; the screenshot callback; overlay-touch detection; the QR provisioning JSON on your devices; `getBattery` in the WebView (Chromium WebView on some tablets does not expose it: the check then passes with "not available"); camera permission prompt inside the WebView for the face check; whether the browser FaceDetector exists on your tablets (if not, face checks are skipped and shown as "unverified", never blocking).

## 10. Known limits
* The staff exit code hash is sent to the student's device (salted SHA-256 of 4 to 8 digits). Anyone able to read the app's memory could brute-force it. It is a classroom guard, not a security boundary.
* Pre-download of an encrypted paper **before** the exam starts is not built: `exam_start` needs the network once at the start (the key is generated on the device after the download). After that everything works offline.
* `exam_event` (the old tab-switch counter) and `proctor_log` both receive leave events; the board uses `proctor_log`, the old review table still reads the old list. The old camera snapshot detail key (`thumb`) does not match what `staff/lib.ts proctorSummary` reads (`image`), so snapshots are stored but not displayed in the old Students tab (not changed here).
* Face presence is not face identity: it does not match the student to a photo (that would need stored biometric templates and stronger consent).
* iOS is not supported by the native lock.
