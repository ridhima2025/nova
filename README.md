# NOVA

<img src="assets/images/nova-icon.png" alt="NOVA logo with three white stars on violet rings" width="104">

**A local-first travel safety app designed for women.**

NOVA helps you plan a journey, set an arrival check-in, and keep trusted contacts within reach. Use **Local** for everyday journeys and **Global** to plan trips and organize travel information.

[Try it in your browser](#try-it-in-your-browser) · [Build for Android](#build-for-android) · [Developer guide](DEVELOPMENT.md)

## What you can do

| Feature | What it does |
| --- | --- |
| **Local journeys** | Set an arrival time and grace period, check in, and review an alert if you miss your arrival. |
| **Trusted contacts and SOS** | Review a call or prefilled SMS before opening your phone app. Add your available location to the draft when you choose. |
| **Global trip planning** | Save trips, checklists, accommodation details, and travel document references. |
| **Quick Capture** | Review and save photos, video, or audio on supported devices. |
| **Circle and Assistant** | Keep private posts, opt into Shared Circle with a configured account, and get rule-based travel guidance. |

Home adapts to the screen size. The phone layout stacks the map preview and shortcuts. The laptop layout places a larger map preview next to the tools panel. The preview is illustrative. An active journey can open directions in Maps.

## Try it in your browser

Install Node.js and npm, then run:

```sh
git clone https://github.com/ridhima2025/nova.git
cd nova
npm ci
npm run web
```

1. Open the localhost URL printed in your terminal.
2. Choose **Get started** and create a local profile. Guest mode works without a Supabase account or API keys.
3. In **Local** mode, add a test contact and start a journey. Open **SOS** to review a draft without sending it.

## Build for Android

Use the [local Android build instructions](DEVELOPMENT.md#local-android-build) to generate an installable APK with Android Studio’s toolchain. Use a native build to test device reminders, GPS, and phone-app handoffs. Browser support for these features varies.

## Tech stack and status

NOVA uses **Expo SDK 58, React Native, Expo Router, and TypeScript**. Core records stay on the device by default. **Supabase** supports optional accounts, sync, and shared features when configured.

Automated AI phone callbacks are a prototype pending carrier verification and end-to-end testing. The current SOS flow asks you to review the action before opening your dialler or messaging app.

See the [developer guide](DEVELOPMENT.md) for cloud setup, platform behavior, and testing.
