# NOVA

NOVA is an Expo SDK 58 travel-safety app. The home dashboard has Local and Global modes, with Home, Journeys, Circle, Assistant, and Profile tabs.

## Run locally

```sh
npm ci
npm run web
```

On web, use localhost or HTTPS for camera, microphone, and location. Browser support and permissions govern recording, browser notifications, speech and phone-app handoffs.

To run on a physical iOS or Android device, use an Expo Go version compatible with SDK 58 or use a development build. For a build with NOVA's camera permission strings and Android backup settings, generate a native build using the Expo config:

```sh
npx expo run:ios
npx expo run:android
```

These native commands require the corresponding local toolchains. For an EAS development build, install the SDK-compatible `expo-dev-client` with `npx expo install expo-dev-client`, set the iOS bundle identifier and Android application ID, configure an EAS development profile, then run `npx eas-cli@latest build --profile development --platform ios` or `--platform android`. Start Metro with `npx expo start --dev-client`. The repository does not include credentials or an EAS project binding.

## Check the app

```sh
npx tsc --noEmit
node --test scripts/test-nova.cjs
npx expo install --check
npx expo-doctor
npx expo export --platform all
```

Expo Router generates route declarations when Metro starts. The test script uses in-memory storage and device doubles. Physical-device checks should cover permission denial, camera flipping, photo, silent and audible video, app interruption, media preview, SMS draft behavior and cancellation. Use a test contact for call and SMS handoffs.

The `npm run lint` script is present. ESLint and its Expo config still need installation. Once the registry is reachable, run `npx expo lint` to bootstrap them and review the generated dependency and config changes.

## Local behavior and platform capabilities

- The local profile, contacts, journeys, trips, checklists, saved information, Circle records, and Assistant history persist on the device. Native data uses the app's private document storage. The web client uses same-origin browser storage for records and IndexedDB for files. Clearing site data, using private browsing, or uninstalling the app can remove this data. The local store has no app-level encryption. Android backups are disabled in NOVA's native build config. Platform-managed backup and device access policies may differ elsewhere.
- The app stores captures and PDF attachments privately. Native photo/video capture uses Expo Camera. Playback and PDF preview use the system viewer when available. Supported browsers can record photos, video and standalone audio and play them back. Previewing or downloading through a system viewer is an explicit user action.
- On supported browsers, a user can opt into foreground location and request browser notification permission. Browser reminders require an open app session. Native currently supports manual journey origins, manual check-ins and in-app due/overdue indicators. There is no continuous background tracking or automatic escalation.
- The SOS screen previews the recipient and message before a phone-app handoff. Device and browser support determine whether the dialler or composer opens and whether SMS body prefilling works. Users can copy the draft manually. Neither a handoff nor a missed check-in indicates delivery or an emergency.
- Map searches open real listings outside NOVA. Destination resources link to official guidance. India is the only built-in emergency number entry and has an official source. The app labels personal emergency numbers and other saved travel details as user-entered.
- Circle records stay on the device by default. Opt-in Supabase sync makes a private account backup. Posts, support requests, and reports reach no other users. Assistant replies are local rules. Supported browsers can use browser speech services with the user's permission. Browser speech recognition can use the browser provider's network service.

## Native capability integration

The registry was unavailable when installing optional native modules for this implementation. The following module setup requires network access and a rebuilt native client after updating permissions:

```sh
npx expo install expo-location expo-notifications expo-audio expo-sms
```

- Implement the native functions in `src/nova/device.ts` with `expo-location` foreground permission, current position, and a removable position subscription. Preserve the screen's focus and AppState limits.
- Use `expo-notifications` to request notification permission and schedule local notifications for check-ins and ETA. Persist the returned notification identifiers per journey, reconcile them at startup, and cancel and reschedule them after check-in, edits, completion, or cancellation. Use an Android notification channel. Keep in-app warnings as a fallback.
- Use `expo-audio` in the native recorder for explicit microphone permission, audio recording, timer, stop and a reviewable draft. Save only through the same private storage flow as other captures.
- Use `expo-sms` to present the platform composer and distinguish cancellation, submission, and unknown results. A submission does not establish delivery.

## Supabase setup

1. Create a Supabase project. In **Connect**, copy the **Project URL**. In **Settings → API Keys**, copy the **Publishable key** beginning with `sb_publishable_`.
2. Copy `.env.example` to `.env.local`, replace the placeholders with those two values, and restart Expo. The client accepts only a publishable key. Keep service-role keys, database passwords and SMS provider secrets out of Expo environment variables.
3. In the Supabase **SQL Editor**, run both files in `supabase/migrations` in filename order. The first creates owner-scoped tables and transactional sync RPCs. The second creates the private `nova-recordings` and `nova-documents` buckets and owner-folder policies. Verify the buckets are marked private and the **Data API** is enabled with the `public` schema exposed.
4. In **Authentication → Sign In / Providers → Phone**, enable phone sign-in and configure a supported SMS provider. Allow new users to sign up if you want OTP to create accounts. Use international phone numbers and six-digit SMS codes. SMS provider credentials belong in the Supabase dashboard.
5. For a live smoke test in a test project, use two accounts. Verify OTP and round-trip sync for one account, then verify the second account cannot list the first account’s rows or read or write objects under the first account’s folder. Confirm local changes survive an offline edit and later sync. The repository tests use a mocked Supabase transport.

### App integration

Open **Sign in or create account** from the welcome screen or **Profile → Account and cloud sync**. Enter your phone number with the country calling code, then enter the six-digit SMS code. **Sign in** is for an existing account. **Create account** enables account creation through the same OTP flow.

After signing in, open **Set up cloud sync** in Profile and review the consent text. **Enable sync** opens the account without copying guest records. **Enable sync and copy guest records** imports eligible records once under their existing IDs, leaving the original guest data intact. Profile displays **Pending**, **Synced**, **Offline**, or **Failed**. Use **Sync now** to retry, **Pause sync** to keep working on the signed-in account locally, or **Sign out** to return to the original guest data. Clearing local data clears device caches and files while cloud records remain on the server.

A refresh token is saved in browser origin storage on web, or in SecureStore on supported native builds. The access token stays in memory. A restart restores the session and previously granted sync consent. Signed-in account data remains available offline when a cached session can be restored. Native builds without SecureStore keep their sessions in memory and show this limitation in Profile. Expo Go for SDK 58 includes SecureStore. For a standalone build, run `npx expo install expo-secure-store` when the package registry is reachable, then rebuild the native app.

Guest import copies syncable data and leaves the original guest store intact. Review the fields before consent. Trusted contact numbers, journey text and trip details are private cloud records once synced. Captures, photos, PDF attachments, explicit GPS samples and Assistant messages stay on the device. Free-text fields can contain locations or other sensitive details. Circle sync backs up the account’s private posts, comments, reactions, reports and blocks. Shared publishing and moderator delivery are unavailable. The private buckets are provisioned for future explicit uploads. The current sync client never calls them.

Sync compares the last synced records with local and remote changes. Independent edits merge and deletions sync. Overlapping edits report record IDs and pause reconciliation while preserving both copies. Profile reports a conflict as Failed. The app preserves both versions and has no conflict-resolution controls. The cloud path is optional, and Expo can run with both variables unset.

## Future backend integrations

The provider contracts for additional services live in [src/nova/integrations.ts](src/nova/integrations.ts).

| Area | Server operations |
| --- | --- |
| Places | Proxy searches through a configured places provider. Require consent for precise coordinates, keep provider credentials server-side, and display provider attribution. |
| Assistant | Accept minimal user-approved context for text replies or transcription. Generate spoken audio server-side with short-lived URLs. Keep local text replies available during outages. |
| Emergency | Create a confirmed SMS or call request with an idempotency key. Return a queued state first. Validate signed provider callbacks and expose status by request ID. Keep native call and SMS options available separately. |

Configure the backend secret store with `TWILIO_ACCOUNT_SID`, `TWILIO_API_KEY_SID`, `TWILIO_API_KEY_SECRET`, `TWILIO_FROM_NUMBER`, and a server-only Twilio auth token for webhook verification. Configure `MURF_API_KEY` and a server-selected voice ID for synthesized responses, plus credentials for the chosen text or speech-to-text provider. These names are proposed server settings and are unused in this checkout. The app can receive a public backend base URL once a real backend exists. Keep vendor keys, service tokens, and webhook secrets out of mobile or web source and `EXPO_PUBLIC_*` variables.
