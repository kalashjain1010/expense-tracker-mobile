# Expense Tracker Mobile (Android SMS)

Private internal APK that reads bank/UPI debit SMS, suggests a category, asks you to confirm, then writes into the same Google Sheet as [trackexpense.vercel.app](https://trackexpense.vercel.app).

**Repo:** https://github.com/kalashjain1010/expense-tracker-mobile

## How it pairs with the web app
The web app ([trackexpense.vercel.app](https://trackexpense.vercel.app), repo [kalashjain1010/expense-tracker](https://github.com/kalashjain1010/expense-tracker)) owns your Google Sheet. This app is a companion that only adds expenses:

1. **Continue with Google** opens `/auth/google/mobile` in the browser. The backend returns a session token via `expensetracker://auth/callback`, and the app stores it in **SecureStore** (Android Keystore-backed).
2. SMS are read and parsed **on the device**. Only merchant, amount, date and UPI ref are sent to `POST /api/expense/import-suggest` to get a category.
3. When you tap **Save**, `POST /api/expense/import` adds the amount to that day's row in the same Sheet you see on the web. Use the same Google account on both.

## What it does
- Import modes: **Fetch since last check** (default) or **Live while open** (polls ~25s)
- On-device regex parser for Indian debit SMS. Covers HDFC, ICICI, SBI, Axis, Kotak, BOB, IDFC, Paytm and generic UPI/card/ATM templates. Credits, refunds, OTPs, promos, collect requests, bill reminders and failed/reversed transactions are ignored.
- Category suggestion via backend (`rules` + optional free Gemini)
- Confirm modal → merges into same-day Spend row (appends note)

### Duplicate protection
- Each SMS is keyed by its UPI/RRN ref (or a hash of sender + date + amount + text when there's no ref).
- Saved and skipped keys are remembered (last 500), and pending items are never queued twice.
- Each fetch only reads SMS newer than the previous fetch's start time.
- The backend **adds** to the day's total, so don't re-import the same SMS after reinstalling (that resets local state and rescans the last 7 days). Skip anything you've already saved.

## What it does not do
- iOS / Play Store
- Read GPay/PhonePe in-app history (no public APIs)
- Background import when the app is force-stopped on aggressive OEMs

## Setup

### 1. Backend (expense-tracker API)
Deploy the web/API repo with mobile routes:
- `GET /auth/google/mobile`
- `GET /auth/google/mobile/callback`
- `POST /api/expense/import-suggest`
- `POST /api/expense/import`
- Bearer `Authorization` sessions

In Google Cloud OAuth **Web** client, add redirect:
```
https://trackexpense.vercel.app/auth/google/mobile/callback
```

Optional env on Vercel:
```
GOOGLE_MOBILE_REDIRECT_URI=https://trackexpense.vercel.app/auth/google/mobile/callback
MOBILE_APP_REDIRECT=expensetracker://auth/callback
GEMINI_API_KEY=...   # free tier; optional
```

### 2. App
```bash
cd expense-tracker-mobile
npm install
npx expo prebuild --platform android
npx expo run:android
```

Expo Go **cannot** read SMS — you need a **dev client / release APK**.

### 3. Release APK (sideload)
```bash
npx expo prebuild --platform android
cd android && ./gradlew assembleRelease
# APK: android/app/build/outputs/apk/release/app-release.apk
```

Install on phone: enable **Install unknown apps**, copy APK, open it.

Env for API host (optional):
```
EXPO_PUBLIC_API_BASE=https://trackexpense.vercel.app
```

Friends installing a prebuilt APK: see [INSTALL.md](INSTALL.md).

## Development
```bash
npm run test:parse   # SMS parser unit tests (node --test, no device needed)
npx expo-doctor      # dependency / config checks
```
When you get a new SMS format wrong, add the raw text (with account digits masked) as a case in `src/lib/smsParse.test.js`.

## Permissions
- `READ_SMS` — inbox query for bank/UPI debits only (parsed on device; only confirmed rows go to your sheet)

## Troubleshooting
| Symptom | Fix |
| --- | --- |
| "SMS permission is turned off" | Tap **Open app settings** → Permissions → SMS → Allow. |
| "SMS reading needs the custom Android build" | You're in Expo Go. Install the dev client or the release APK. |
| "Your session expired" | Sign in again. Pending imports are kept on the device. |
| "Can't reach the server" | You're offline. Reading SMS and the queue still work; suggestions fall back to *Others*, and Save works once you're back online. |
| A debit was missed / mis-parsed | Open an issue with the SMS text (mask account digits) so a parser test can be added. |

## Privacy
SMS stay on-device in a pending queue until you Save/Skip. OTPs are filtered out by the parser. The session token is kept in SecureStore, not AsyncStorage.
