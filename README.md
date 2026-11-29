# NOVA

NOVA is a local-first travel safety app designed for women. Plan a journey, set an arrival check-in, and prepare an SOS message for a trusted contact. Local mode focuses on everyday journeys. Global mode helps you plan trips and find destination resources.

## Try NOVA in a browser

Install Node.js and npm, then run:

```sh
git clone https://github.com/ridhima2025/nova.git
cd nova
npm ci
npm run web
```

Open the localhost URL printed in your terminal. Choose **Get started** and create a local profile to try the core features without a Supabase account or API keys. To see the main flow, add a test contact, start a journey, and review an SOS draft. Use an Android build to try native notifications and phone-app handoffs.

On web, use localhost or HTTPS for camera, microphone, and location. Browser support and permissions govern recording, browser notifications, speech and phone-app handoffs.

## Run on a phone

Build an Android APK using the [local Android setup](#local-android-build-and-post-exam-restart). For iOS, use `npx expo run:ios` with Xcode installed. Native notification, recognition, camera and background-location checks should use an installed development build or local APK.

Automated AI phone callbacks are a prototype pending carrier verification and end-to-end testing. The current SOS flow opens the dialler or a prefilled SMS draft for you to review.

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
- The app stores captures and PDF attachments privately. Native photo/video capture uses Expo Camera and standalone audio uses Expo Audio. Audio plays in NOVA. Native video and PDF preview use a compatible system viewer when available. Supported browsers can record photos, video and standalone audio and play them back. Previewing or downloading through a system viewer is an explicit user action.
- On supported browsers, a user can opt into foreground location and request browser notification permission. Browser reminders require an open app session. Native supports manual journey origins, manual check-ins and in-app due/overdue indicators. Foreground GPS is available when the installed native build provides Expo Location. Background location is optional in native development builds. Local monitoring prompts only on the device. Optional server monitoring for opted-in NOVA contacts is described below.
- The SOS screen previews the recipient and message before a phone-app handoff. Device and browser support determine whether the dialler or composer opens and whether SMS body prefilling works. Users can copy the draft manually. Neither a handoff nor a missed check-in indicates delivery or an emergency.
- Map searches open real listings outside NOVA. Directions and nearby place searches use external Maps links and require no NOVA API credentials. Destination resources link to official guidance. India is the only built-in emergency number entry and has an official source. The app labels personal emergency numbers and other saved travel details as user-entered.
- Circle records stay on the device by default. Opt-in Supabase sync makes a private account backup. Only posts explicitly published through Shared Circle reach other signed-in users. Private drafts and private sync are separate. Assistant replies use offline rules and keep conversation history on the device. Reply playback uses system text-to-speech. Optional voice input requires on-device speech recognition and an installed language pack. Type your question when voice input is unavailable.

## Native capability integration

Native GPS, recording, secure sessions, local notifications and sharing use SDK 58 packages. NOVA asks for location and microphone permissions only on user action. Under **Profile → Permissions**, grant reminder permission. Arrival and check-in reminders contain generic text and are rescheduled when a journey changes. OS delivery timing can vary.

In an active journey, choose **Set up background tracking**, review the consent screen and grant foreground and background permission. Tracking is limited to one journey, retains only the latest sample locally, and expires at the ETA that was set when enabled or after 12 hours. To extend background sampling, stop and turn it back on after updating the ETA. Ending the journey, changing data scope, or turning off tracking stops the task. Operating-system and force-quit behavior can interrupt updates, so use a native development build to test this feature.

### Missed arrival alerts

Start a LOCAL journey with a relative ETA or a local arrival date and time, then set a grace period (default five minutes). Allow device reminders from the journey screen or Profile. NOVA schedules an arrival prompt and a second warning after the grace period. Tap the notification or **Open NOVA** to open the journey. Pausing suspends the journey’s alerts. If the ETA has passed, set a new time before resuming. Confirm arrival, cancel the journey, or dismiss it as a false alarm to clear pending alerts. NOVA records the false-alarm response with the journey.

When the grace period ends without confirmation, NOVA shows **Missed arrival** and records it when the app runs again. The alert shows the latest available location and recording time if you enabled location sampling. Use **Look up saved location address** to ask the device for an address when available. The address stays local and coordinates still work if lookup fails. Choose a trusted contact, review the draft, then open your SMS app and send it yourself. NOVA cannot verify sending or delivery. No location fix is needed for arrival monitoring.

The missed-arrival notification has a **Review emergency options** action and a separate Android notification channel. It opens the current alert in NOVA after you tap it. Journey contacts are preselected for the native SMS draft, or you can choose a single recipient. **Open messaging app** and **Open dialler** require a review step. A group draft can expose recipients’ numbers to each other. NOVA records the handoff request on this device so that another attempt for the same alert is clearly marked. This record proves neither sending nor delivery. Resolving or cancelling the journey clears pending NOVA escalation. A draft already handed to another app is controlled by that app.

NOVA does not request `SEND_SMS` or `CALL_PHONE`. On Android, direct SMS needs carrier service, installer allowlisting and user-granted `SEND_SMS`. Google Play restricts SMS permissions to eligible role holders and reviewed exceptions. The physical safety exception needs Play approval, and NOVA has no approved exception. Direct ordinary calls need the user-granted `CALL_PHONE` permission. Android's public `ACTION_CALL` does not place emergency-number calls and background activity launches are restricted. The composer and dialler flows here need no default-app role for NOVA. They work without an internet connection when a compatible phone app and carrier service are available. Your carrier may charge for sending an SMS or placing a call.

Native schedules are reconciled when NOVA starts or returns to the foreground. Expo Notifications restores scheduled alerts on Android boot where the OS permits it. On Android, grant notification permission and optionally allow exact alarms from the journey screen. Without exact-alarm access, alerts may be delayed. Force-stop, battery restrictions, muted notification channels and iOS notification settings can also affect delivery. Test these settings on the phone you intend to use. Web shows in-app alerts while running. See [Expo Notifications for SDK 58](https://docs.expo.dev/versions/v58.0.0/sdk/notifications/).

## Supabase setup

1. Create a **Free** Supabase project. In **Connect**, copy the **Project URL**. In **Settings → API Keys**, copy the **Publishable key** beginning with `sb_publishable_`.
2. Copy `.env.example` to `.env.local`, set `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, and restart Expo. Keep service-role keys, database passwords and SMTP/SMS credentials out of the app.
3. For a fresh project, apply all SQL files in `supabase/migrations` in filename order. For an existing project, apply only pending migrations. Make sure **Data API** exposes the `public` schema and the `nova-recordings` and `nova-documents` buckets are private. Email auth uses the existing Supabase user IDs and requires no new migration.
4. In **Authentication → Sign In / Providers**, allow new users to sign up, enable **Email**, and leave **Confirm email** enabled. In the password settings, set the minimum length to 8 or higher. Leave **Phone** disabled for an email-only project. Enable it only if you need existing phone-only accounts or optional SMS login and have a configured SMS provider.
5. In **Authentication → URL Configuration**, set **Site URL** to your reachable NOVA web origin. Use `http://localhost:8081` only when testing in a browser on the machine running Expo. On an iPhone, localhost points to the phone. Supabase can fall back to the Site URL if the requested redirect is missing from the allowlist. Add the following exact **Redirect URLs** for the platforms you use:

   | Platform | Redirect URLs |
   | --- | --- |
   | Native development build or installed app | `nova://confirm-email`, `nova://reset-password` |
   | Local web | `http://localhost:8081/confirm-email`, `http://localhost:8081/reset-password` |
   | Hosted web | `https://YOUR-NOVA-HOST/confirm-email`, `https://YOUR-NOVA-HOST/reset-password` (substitute the actual HTTPS origin) |

6. For a ₹0 hosted development smoke test, keep Supabase’s default SMTP and use email addresses already on the project’s organization team. Keep the default confirmation and recovery templates. Default SMTP is rate limited and only delivers to team addresses. For users outside the team, configure **Authentication → SMTP Settings → Enable custom SMTP** with an SMTP relay you can use within its free allowance. Supply its sender address, sender name, host, port, username and password in Supabase. Keep the default templates, which use the Supabase confirmation link. See [Supabase SMTP limits and settings](https://supabase.com/docs/guides/auth/auth-smtp).
7. With test accounts, verify signup, confirmation, password login, sign-out and reset. Open both email links in the same app install or browser profile that requested them. Use an installed NOVA development build for the `nova://` links. Expo Go cannot receive that scheme. For signup, add `<p>Confirmation code: {{ .Token }}</p>` to the Confirm signup template and keep the `{{ .ConfirmationURL }}` link. Request a fresh signup email, then choose **Enter email code** in NOVA to confirm without opening Safari. Password reset links still require an installed build or NOVA web. After updating the Dashboard, request a fresh link. In NOVA, tap **Finish confirmation**, then sign in with your password. Verify round-trip sync, offline edits, and that a second account cannot access the first account’s rows or private storage folder. Repository tests use a mocked Supabase transport.

### App integration

Open **Sign in or create account** from the welcome screen or **Profile → Account and cloud sync**. Use an email address and password. **Forgot password?** sends a reset link when email delivery is configured. **Use phone SMS instead** is optional and can reopen an existing phone account where the phone provider is enabled. A new email registration creates a separate account from an existing phone-only account. Keep the existing sign-in method to access that account’s profile and synced records. **Continue as guest** works without a Supabase project or credentials.

After signing in, NOVA opens that account’s on-device data. Signing out returns to the separate guest data. Open **Set up cloud sync** in Profile and review the consent text. **Enable sync** opens the account without copying guest records. **Enable sync and copy guest records** imports eligible records once under their existing IDs, leaving the original guest data intact. Profile displays **Pending**, **Synced**, **Offline**, or **Failed**. Use **Sync now** to retry, **Pause sync** to keep working on the signed-in account locally, or **Sign out** to return to the original guest data. Clearing local data clears device caches and files while cloud records remain on the server.

A refresh token is saved in browser origin storage on web, or in SecureStore on supported native builds. The access token stays in memory. A restart restores the session and previously granted sync consent. Signed-in account data remains available offline when a cached session can be restored. The native dependency is included in this checkout. Rebuild any development client created before SecureStore was added. Expo Go for SDK 58 includes SecureStore.

Guest import copies syncable data and leaves the original guest store intact. Review the fields before consent. Trusted contact numbers, journey text and trip details are private cloud records once synced. Captures, photos, PDF attachments, explicit GPS samples and Assistant messages stay on the device. Free-text fields can contain locations or other sensitive details. Circle sync backs up the account’s private posts, comments, reactions, reports and blocks. Shared publishing and moderator delivery are unavailable. The private buckets are provisioned for future explicit uploads. The current sync client never calls them.

Sync compares the last synced records with local and remote changes. Independent edits merge and deletions sync. Overlapping edits report record IDs and pause reconciliation while preserving both copies. Profile reports a conflict as Failed. The app preserves both versions and has no conflict-resolution controls. The cloud path is optional, and Expo can run with both variables unset.

## Shared Circle and cloud account deletion

Use the existing NOVA-dev project ref `rteeiqpyisvfxntlgueu`. Apply the new files in this order in **SQL Editor** or through an already configured migration workflow:

1. `supabase/migrations/202611280003_nova_shared_circle.sql`
2. `supabase/migrations/202611280004_nova_provider_requests.sql`

The shared feed is available to authenticated members. Email confirmation or optional phone OTP verifies access to the email address or number. Identity verification is unavailable. Members must explicitly publish, and other members see only the chosen display name and published content. Shared JPEGs are limited to 120 KB, have metadata stripped by NOVA before upload, and load separately from the feed. Reports are visible to project administrators in `nova_community_reports`. An administrator can set `hidden = true` on a reported post or comment. There is no staffed moderation queue. Feed updates use polling every 20 seconds while the sheet is open.

From the project root, configure your Supabase CLI access, then deploy the authenticated Edge Function:

```sh
supabase login
supabase functions deploy nova-services --project-ref rteeiqpyisvfxntlgueu --no-verify-jwt
```

The function validates each caller through Supabase Auth at `/auth/v1/user` before using server-only credentials. It expects the platform-provided `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY`. The function handles confirmed cloud-account deletion only using these server-side values. Keep the service-role key out of the app.

### Emergency alerts without a paid provider

SOS works with locally saved trusted contacts, including in guest mode. Review the recipient and optional journey or location details, then confirm **Open messaging app** or **Open dialler**. Send the draft or place the call yourself in the device app. If a browser or device cannot open the app or prefill the SMS, copy the selectable draft or dial the displayed number manually. NOVA reports the handoff or launch failure. Sending, delivery, and call connection are unverified. Carrier charges may apply.

Emergency alerts need no paid provider, Edge Function, sign-in, or cloud sync. Missed check-ins remain in-app prompts after a five-minute grace period. Supabase phone OTP is separate and still needs its own configuration if enabled. A configured OTP provider can carry its own charges. Guest access, local journeys, SOS handoff, Quick Capture, trip planning, private Circle drafts and the offline Assistant need no provider account.

Migration 004 stays in place for installations that already applied it. The current function does not use its legacy provider quotas. Previously deployed functions and their Dashboard settings must be managed separately.

**Profile → Delete cloud account** requests Supabase Auth account deletion for the current verified session after explicit confirmation. If Supabase rejects deletion because Storage objects are owned by that account, remove those objects through the secure project admin workflow before retrying. Local data can be cleared separately under **Privacy**. Cloud services need a hosted smoke test with two accounts. Do not use real emergency contacts for that test.

## Local Android build and post-exam restart

Use Android Studio’s SDK Manager to install Android 17 / API 37, Build-Tools 37.0.0, Platform-Tools, NDK 27.1.12297006 and CMake. Install Homebrew OpenJDK 17 with `brew install openjdk@17` if it is missing. For an emulator, create or start one in Android Studio Device Manager. For a physical device, enable USB debugging and accept the computer’s prompt.

```sh
cd ~/practice/nova
export JAVA_HOME="$(brew --prefix openjdk@17)/libexec/openjdk.jdk/Contents/Home"
export ANDROID_HOME="$HOME/Library/Android/sdk"
export PATH="$JAVA_HOME/bin:$ANDROID_HOME/platform-tools:$PATH"
npm ci
npx expo prebuild --platform android --no-install
adb devices
npx expo run:android
```

For a standalone APK using the generated project's local test signing:

```sh
cd ~/practice/nova
(cd android && ./gradlew :app:assembleRelease)
adb install -r android/app/build/outputs/apk/release/app-release.apk
```

For web, run `npm ci` and `npx expo start --web` from the project root. Guest mode needs no cloud setup. For accounts, keep `.env.local` outside Git and follow the **Supabase setup** steps above. Run `deno check supabase/functions/nova-services/index.ts` to check the local account-deletion function.

### Physical Android checklist

- Reminders: grant notifications and optionally **Settings → Apps → Special app access → Alarms & reminders → NOVA**. Start a test journey with a short ETA and grace period. Lock the screen and verify both notifications, their journey links, and a restart before the ETA. Repeat with arrival confirmation, pause and resume, edited ETA, cancellation and notifications denied.
- Location and SOS: test with GPS denied and granted. Opt in to background location separately and check the Android tracking indicator. Compare the last location and timestamp, try address lookup, then open a draft for a test contact without sending it. Check the dialler opens without starting a call.
- Capture: test photo, silent video, video with sound and separate audio. Review before saving. Try discard, private export, relaunch and confirmed deletion. Test permission denial and an interruption while recording.
- Assistant: allow microphone access, check English and Hindi in **Voice options**, and install the corresponding offline speech language packs if your device supports them. Try recognition and playback in airplane mode, and verify the typed fallback. iOS voice input follows the device speech language.
- Accounts and Circle: use two test accounts. Confirm email and reset links, sign in, relaunch offline, then sign out and verify guest data. With sync consent, verify each account sees only its own private records. Explicitly publish a sample shared post and JPEG, comment, react, report and block. Verify private drafts and captures stay out of Shared Circle.

Notifications and GPS depend on OS permissions and battery settings. Delivery after force-stop or restart varies by device. Email delivery and cross-account access require an end-to-end test project. Shared reports are stored for review and require a human moderator. Destination numbers are currently built in only for India, and document review dates are displayed in the app.

### After exams

First finish the physical-device checklist. Next validate hosted account and Circle isolation with two test accounts, then improve sync conflict resolution and add sourced offline destination coverage.

## Unattended emergency alerts (opt-in, deployment required)

### Backend and push setup

1. Check the linked project's **Organization → Billing / Usage** before changing anything. The published Supabase Free limit is 500,000 Edge Function invocations per billing cycle per organization. A once-per-minute job uses at most 44,640 invocations in a 31-day month, before other traffic. Check database, egress, and compute usage too. Confirm Free is the actual organization plan. No project billing metadata is available from the app's publishable key. See [Supabase quotas](https://supabase.com/docs/guides/platform/billing-on-supabase).
2. Apply pending migrations in order, including `supabase/migrations/202611280005_nova_escalation.sql`. The migration creates private monitoring, consent, device, event and push tables. The mobile app calls the authenticated, ownership-checked `nova_emergency` RPC. Only `service_role` can run the worker RPC.
3. Create or link an Expo project. Put its UUID in `EXPO_PUBLIC_EAS_PROJECT_ID` in `.env.local`. In Firebase, add the Android package `com.kridhima.nova`. Save its **client** `google-services.json` at the repository root and add `NOVA_ANDROID_GOOGLE_SERVICES_FILE=./google-services.json` to `.env.local`. Configure the FCM v1 service credential in Expo's project dashboard. Keep the private FCM service-account JSON out of the app and repository. Run `npx expo prebuild --platform android --no-install` to copy the client config into the existing native project and apply the Google Services Gradle plugin. Then run `npx expo run:android --device` to rebuild locally. See [Expo FCM setup](https://docs.expo.dev/push-notifications/fcm-credentials/).
4. Enable enhanced push security in the Expo dashboard and generate an Expo access token. In Supabase Edge Function secrets, set `NOVA_EXPO_ACCESS_TOKEN` to that token and `NOVA_CRON_SECRET` to a randomly generated secret (for example, generate one locally with `openssl rand -hex 32`). The hosted function uses the platform's `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`. Never put those private keys in Expo environment variables.
5. After authorizing deployment, deploy the worker with `supabase functions deploy nova-escalation --project-ref YOUR_PROJECT_REF`. Keep gateway verification enabled. In Supabase Vault create `nova_escalation_url` with the deployed HTTPS function URL (`https://YOUR_PROJECT_REF.supabase.co/functions/v1/nova-escalation`), `nova_cron_secret` with the same value as the worker's `NOVA_CRON_SECRET`, and `nova_cron_gateway_key` with the project's legacy JWT-format `anon` key. Cron sends this key as a Bearer JWT as well as an `apikey`. A modern `sb_publishable_` key is not a JWT. Configure the existing `NOVA_EXPO_ACCESS_TOKEN` before testing the worker. As a project administrator, run `supabase/ops/nova-escalation-cron.sql` manually. Verify a successful Cron run and an HTTP 200 from the worker. To disable it, run `select cron.unschedule('nova-emergency-minute');`.
6. For iOS remote push, configure compatible APNs signing and Expo credentials through an existing eligible Apple Developer team. Apple Developer Program membership ordinarily has an annual fee. Browser users can view the private inbox. No web push implementation is included.

### Device and account smoke test

- Sign in on two installed Android devices. Open **Profile → Emergency push and contact consent** on each, enable push, privately share an invite code, and have the recipient explicitly accept. A third signed-in but unpaired account should see no event from its inbox or from an event link.
- Start a journey with the opted-in contact and enable cloud monitoring. Confirm **Server acknowledged** before testing. Turn the owner's phone offline or close NOVA before the deadline, keeping the contact online. After grace and the next job run, verify the contact's generic push, the authenticated detail screen, and the owner's inbox. Verify that a denied or disabled notification permission does not expose data or break local SOS.
- Repeat with a pre-deadline confirmation, cancel, pause and revised ETA. Resolve a missed journey after dispatch and check the resolution update. Revoke pairing and verify that the recipient loses detail access. Test reinstall or an expired token and use **Refresh push registration** if needed.
- Test optional sharing with and without an active GPS watcher. Only separately consented tracking samples can be uploaded, and the server uses the last received point. Confirm the native SMS composer and dialler stay user-controlled.

### Reliability and cost boundaries

The server evaluates the absolute ETA and grace period using database time. It can detect a miss with the owner's phone closed or offline once an active monitor is acknowledged. Changes made offline cannot cancel or alter server monitoring until acknowledged. A journey started offline may remain local if its initial deadline passes before arm sync. If you switch accounts on an offline device and the server cannot remove the previous push registration, remove it from the previous account before enabling push for the new one. From another signed-in device, use the server-monitor list to stop an active monitor. Explicitly stop active server monitoring before clearing app data if you want it to end.

Consent is bound to an accepted account pairing, with a one-time code that expires after 24 hours. A verified phone number is optional for push, and phone verification itself requires a working Supabase SMS provider. Journey location is excluded from general cloud backup. Cloud alert location has separate consent. The alert details are access checked and the lock-screen payload contains only generic text and an opaque identifier. Push tickets and receipts record provider progress. A provider receipt does not establish device delivery. If a worker loses a submission response, it records an unknown outcome instead of risking a duplicate send. Push cannot arrive on an offline device until it reconnects, and expires after the short provider TTL. Local reminders remain separate.

No unattended SMS or calls are dispatched. The future telephony interface is in `supabase/functions/nova-escalation/telephony.ts`. Android direct SMS needs installer allowlisting, runtime permission, and a compliant distribution path such as an approved Google Play physical-safety exception. Direct ordinary calls and emergency-number calls have separate restrictions. The SMS composer and dialler remain available, with potential carrier charges. Keep all paid telephony credentials out of this setup.

### Local backend test

To run the optional isolated PostgreSQL test without adding an app dependency:

```sh
pg_test_dir="$(mktemp -d)"
npm install --prefix "$pg_test_dir" @electric-sql/pglite
NOVA_PGLITE_MODULE="$pg_test_dir/node_modules/@electric-sql/pglite" node --test
deno check supabase/functions/nova-escalation/index.ts
```

## January voice demo (Murf optional)

The existing Assistant has a **Voice agent** action. From a missed LOCAL journey, **Speak to NOVA about this arrival** opens an arrival-specific conversation. The app displays the real speech transcript and listening, processing and speaking states. It asks for clarification when it cannot verify an answer. A clear safety statement must be repeated and followed by **Confirm arrival**. Speech recognition alone cannot close an alert. A help request leaves the alert open and offers the existing SOS review. The voice session is turn-based and can be stopped. NOVA does not record in the background.

On-device recognition and playback remain the default. The optional server uses **Falcon 2.1** and the multilingual female voice **Pooja** for audio, and **Finch-Indic** for short native microphone turns. English and Hindi are selectable. Hinglish asks Finch for Hindi code-mixed output and lets Falcon follow the script. Recognition accuracy is device and provider dependent. If Finch is enabled, NOVA sends the short audio clip to Murf after user opt-in. If Murf playback is enabled, NOVA sends the generated reply text. NOVA does not retain the audio or transcript on its server. Murf's own retention policy still applies. The owner's cloud voice checks store classifications and timestamps, with no transcripts or audio.

### Enable Murf using your existing key

1. In the Murf dashboard, confirm the existing key has usable **free trial** quota and that overage, automatic refill and paid billing are off. Finch has a separately priced API. Leave Finch disabled unless the dashboard or Murf confirms free entitlement for that key. See [Murf trial limits](https://help.murf.ai/murf-api-plans-and-limits) and [Finch pricing](https://murf.ai/api/docs/models/finch).
2. Apply pending migrations in order, including `202611280005_nova_escalation.sql` and `202611280006_nova_voice.sql`. From the Supabase project root, use the existing authenticated CLI. Reuse the existing Edge Function secret `MURF_API_KEY`. If it is missing from this project, add the key you already have through the Dashboard.
3. Set `NOVA_VOICE_DEMO_USERS` to the comma-separated Supabase Auth user UUIDs permitted to use the demo. After checking quota and billing, set `NOVA_MURF_FREE_TRIAL_CONFIRMED=true`. Set `NOVA_MURF_FREE_STT_CONFIRMED=true` only if Finch's free entitlement is confirmed. These safeguards are opt-in and are not a provider billing check. The database caps the entire deployment at 2,500 synthesis characters and 90 recorded seconds, with no automatic reset. An attempted upstream request consumes the app's cap even when it fails.
4. Deploy after approval.

```sh
cd ~/practice/nova
supabase functions deploy nova-voice --project-ref YOUR_PROJECT_REF
```

The function checks the bearer token against Supabase Auth and applies the demo allowlist before using Murf. To enable unattended push from scratch, also follow the earlier migration, Cron and `nova-escalation` deployment instructions. The voice function alone does not schedule cloud alerts.

### Android smoke test

```sh
cd ~/practice/nova
export JAVA_HOME="$(brew --prefix openjdk@17)/libexec/openjdk.jdk/Contents/Home"
export ANDROID_HOME="$HOME/Library/Android/sdk"
export PATH="$JAVA_HOME/bin:$ANDROID_HOME/platform-tools:$PATH"
npm ci
adb devices
npx expo run:android --device
```

Sign in as an allowlisted user, open **Assistant → Voice agent → Check Murf demo access**, then opt in to playback and, separately, Finch if offered. Allow the microphone and say one short sentence such as “I arrived safely.” Finish the turn when using Finch. Verify the transcript and audio. Test Hindi and Hinglish independently. For a missed journey, test silence, a help request, and the two-part arrival confirmation. Verify the owner and consenting contact's push separately using the two-device smoke test. Use test contacts only.

**Carrier calling and SMS:** No unattended carrier provider is configured. The Exotel trial is time-limited and its trial SMS template cannot carry NOVA's dynamic emergency text. Twilio's trial restricts recipients and SMS content, and India voice has caller-ID restrictions. Vonage's trial voice is limited to the registered number. A complete carrier demo needs an approved Indian route that explicitly supports outbound IVR or bidirectional call audio and dynamic, compliant emergency SMS for your test recipients, plus usable provider entitlement. The existing Supabase push flow and reviewed phone app handoffs remain available.

## Exotel outbound callback setup

All carrier calls default to off. Exotel’s [AgentStream quickstart](https://docs.exotel.com/exotel-agentstream/overview-and-quickstart) requires completed KYC and enabled AgentStream access. Check that the account and ExoPhone can use Connect Voice AI for the destination and that the planned call is covered by existing credits. NOVA limits submitted requests. Exotel and Murf control provider charges.

- Apply pending migrations in order through `202611280008_nova_exotel_sms.sql` after reviewing `supabase db push --linked --dry-run`. The new migration adds private SMS consent and audit data and a live contact-call authorization check. It starts no jobs. See the existing escalation worker instructions for its schedule and authorization.
- Deploy the standalone Deno service in `services/nova-agentstream/index.ts` using a private runtime behind a TLS reverse proxy that supports WebSocket upgrades. It listens on port 8080 by default and serves `/health` and `/media`. Use your actual host. Disable request query logging at the proxy because the media URL contains a short-lived call capability. It is consumed once and bound to Exotel’s account and call SID.
- Supply the standalone runtime’s `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `EXOTEL_ACCOUNT_SID` and existing `MURF_API_KEY` using its private secret manager. Enable the two existing Murf free-entitlement flags only after confirming the account supports free Falcon and Finch. Keep server credentials out of client configuration. The media service uses the existing Murf demo quota, with no raw audio or transcripts stored.
- Set `EXOTEL_API_HOST` to the subdomain shown in Exotel API Credentials (`api.exotel.com` for Singapore or `api.in.exotel.com` for Mumbai, the default). Set `EXOTEL_CALLER_ID` to the saved ExoPhone and `NOVA_EXOTEL_STREAM_URL` to the actual `wss://...` URL ending in `/media`. The function checks the service’s HTTPS health endpoint before reserving calls. Configure the existing Exotel credentials and demo allowlist in Supabase. Keep `NOVA_EXOTEL_NO_CHARGE_CONFIRMED`, `NOVA_EXOTEL_TEST_ENABLED` and `NOVA_EXOTEL_AUTOMATIC_ENABLED` false until authorized. Set the first two true only for an approved test. Keep automatic calling off during development.
- Deploy `nova-voice` with gateway JWT verification enabled. `Emergency alerts → Carrier callbacks → Check TEST CALL availability` exposes the manual action only for an allowlisted signed-in tester. The test ignores supplied numbers and uses the Supabase-verified Indian mobile. The audit stores provider-reported call state and the agent’s separate outcome. For ongoing status polling and automatic calls, deploy the updated escalation worker through its existing secured Cron configuration. Reconfigure the Cron job with the gateway key before redeploying a worker that previously accepted unsigned gateway requests.

### Free hosting for a supervised demo

Run Deno locally and use a [Cloudflare Quick Tunnel](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/do-more-with-tunnels/trycloudflare/) for public TLS and [WebSocket support](https://developers.cloudflare.com/network/websockets/). The tunnel is free, requires no Cloudflare account or domain, and gives you a temporary hostname. Keep the laptop awake, online and running both processes during the demo. Restarting the tunnel changes the URL. For a stable URL, a [named tunnel](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/) can use a domain you already manage in Cloudflare. Quick Tunnels are for testing and have no uptime guarantee.

From the repository root, create a private local env file and fill it in using the corresponding existing server-side values. Leave the Murf flags false until you confirm free access to both products.

```sh
test -f services/nova-agentstream/.env.local || (umask 077 && cp services/nova-agentstream/.env.example services/nova-agentstream/.env.local)
nano services/nova-agentstream/.env.local
```

```sh
deno run --env-file=services/nova-agentstream/.env.local \
  --allow-env=HOST,PORT,SUPABASE_URL,SUPABASE_SERVICE_ROLE_KEY,EXOTEL_ACCOUNT_SID,MURF_API_KEY,NOVA_MURF_FREE_TRIAL_CONFIRMED,NOVA_MURF_FREE_STT_CONFIRMED \
  --allow-net=127.0.0.1:8080,rteeiqpyisvfxntlgueu.supabase.co,in.api.murf.ai \
  services/nova-agentstream/index.ts
```

Check local readiness with `curl -i http://127.0.0.1:8080/health`. HTTP 503 is expected while credentials or Murf entitlement flags are missing. HTTP 200 means configuration is present and does not verify the provider account. After authorizing public exposure, install `cloudflared` with `brew install cloudflared` and run `cloudflared tunnel --url http://127.0.0.1:8080` in a separate terminal. Verify `https://YOUR_HOST/health`, then use `wss://YOUR_HOST/media` as `NOVA_EXOTEL_STREAM_URL` in Supabase. Avoid HTTP request logging of media query parameters.

Ask Exotel to verify outbound Connect to the intended Indian mobile with direct bidirectional `StreamUrl` support, approved ExoPhone, KYC or test-recipient restrictions, any WSS hostname allowlist, and charges for the complete call. NOVA uses direct Connect, which does not need an App Bazaar flow for that API mode. Confirm separately with Murf that the current account provides free Falcon 2.1 **and** Finch/Finch-Indic capacity for the demo. Finch receives a short WAV per spoken turn, while Falcon streams PCM back through AgentStream. No provider access or carrier cost is established by a passing local test.

Run the provider-free bridge tests with `deno test services/nova-agentstream/session.protocol.ts`.

The owner callback opens in English, then uses a Hindi follow-up when Finch returns Hindi or recognized Hinglish wording. Mixed mode requests Finch-Indic automatic language detection. This is turn-based and uses a bounded decision engine for arrival and help, with two safety statements required to stop further calls. A recognition failure leaves safety unresolved. In the app Assistant, questions about the saved destination, last recorded location and number of selected contacts use device speech and display the answer locally.

Once configured, automatic calls first attempt the journey owner. A provider-confirmed busy or no-answer can trigger one retry. An explicit help response or an unresolved outcome can trigger one call per selected, paired and opted-in contact whose verified phone matches the saved contact number. A clear repeated safety response stops further calls for that alert and asks the owner to confirm arrival in the app. Pending or ambiguous owner submissions are never resubmitted. The project caps calls at eight reservations per rolling 24 hours and manual tests at one per account per rolling 24 hours. Existing push alerts remain in place. Provider call completion alone does not establish that a human heard the agent. The spoken contact message mentions the unresolved alert and directs the recipient to the app for private details.

### Exotel carrier SMS

Keep `NOVA_EXOTEL_SMS_ENABLED=false` and `NOVA_EXOTEL_SMS_NO_CHARGE_CONFIRMED=false` until separate approval. Configure the existing Exotel API credentials and these server-only settings in Supabase Edge Function Secrets:

| Setting | Value |
| --- | --- |
| `EXOTEL_SMS_SENDER_ID` | The six-character sender header approved on DLT and mapped in Exotel |
| `EXOTEL_SMS_DLT_ENTITY_ID` | The registered DLT principal entity ID |
| `EXOTEL_SMS_DLT_TEMPLATE_ID` | The message template approved for the opt-in service category |
| `EXOTEL_SMS_APPROVED_BODY` | The exact approved privacy-preserving text, with no dynamic fields, up to 160 basic ASCII characters |

Ask Exotel to confirm the full cost of one SMS, the sender and route binding, and whether the approved template and callback are supported for the account. The template should direct the recipient to Emergency alerts in NOVA for private journey details. The worker sends it verbatim and does not add personal data or shorten URLs.

After deployment approval, deploy `nova-exotel-sms-status` using the checked-in function-specific JWT configuration. This is the only unauthenticated-gateway endpoint. It checks a per-attempt callback capability, then queries Exotel for authoritative status. Keep callback query strings out of logs. Cron also polls accepted messages. Early callbacks can be recovered by polling. NOVA requires Exotel's handset-delivery confirmation before showing delivered. Only an explicit HTTP 429 permits one retry. Unknown submissions and terminal failures are not resent.

Both the owner and the paired contact must verify Indian mobile numbers and explicitly allow carrier SMS in **Emergency alerts → Carrier SMS** before the alert. An unresolved owner call, or an explicit help outcome, makes opted-in contacts eligible. Arrival confirmation, consent withdrawal and unpairing block pending work. Existing SMS drafts, push alerts and dialler actions remain available.
