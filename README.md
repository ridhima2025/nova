# NOVA

<img src="assets/images/nova-icon.png" alt="NOVA logo with three white stars on violet rings" width="104">

**A local-first travel safety app designed for women.**

NOVA helps you plan a journey, set an arrival check-in, and keep trusted contacts within reach. Use **Local** for everyday journeys and **Global** to plan trips and organize travel information.

[Try it in your browser](#try-it-in-your-browser) · [Build for Android](#build-for-android) · [Roadmap](#roadmap) · [Developer guide](DEVELOPMENT.md)

## Phone preview

<img src="docs/images/nova-phone-preview.png" alt="NOVA phone UI mockup showing the Local map preview, journey shortcuts, and SOS" width="300">

*Design mockup of the Local dashboard. The current app layout may differ.*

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

## Roadmap

| Planned feature | Where it stands |
| --- | --- |
| **Automatic voice check-in** | An AI callback would ask the traveler whether they arrived safely or need help after a missed arrival. The prototype still needs carrier verification and live call testing. |
| **Automatic SMS to trusted contacts** | The goal is to send an alert to opted-in contacts after a missed arrival. Carrier SMS requires provider approval and delivery testing. Today, NOVA lets you review and send an SOS draft through your phone’s messaging app. |

## Tech stack

NOVA uses **Expo SDK 58, React Native, Expo Router, and TypeScript**. Core records stay on the device by default. **Supabase** supports optional accounts, sync, and shared features when configured.

See the [developer guide](DEVELOPMENT.md) for cloud setup, platform behavior, and testing.
