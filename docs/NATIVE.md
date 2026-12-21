# Native builds

Homebook’s website uses the Vibration API where the browser has it (Chrome on Android) and stays silent where it does not (Safari on iPhone, including a home-screen web app). The Capacitor projects in `android/` and `ios/` call `@capacitor/haptics`, which uses the system haptic engine.

This environment can create the projects. It cannot compile them: there is no Android SDK and no Xcode. A Mac is required for iOS. Android Studio, or a CI runner with the Android SDK, is required for Android.

## Web assets

GitHub Pages serves the site from `/homebook-prototype/`. A Capacitor web view loads the built files from the app root, so the native build uses a relative base.

```bash
VITE_BASE=./ npm run build
npx cap sync
```

`npm run build` without `VITE_BASE` is the Pages build. Do not sync that output into the native projects.

## Android

1. Install Android Studio and an SDK (API 24 or newer matches the Capacitor 7 template).
2. `npx cap open android`
3. Run the `app` configuration on a device or emulator.

Or from a machine with the SDK on `PATH`:

```bash
cd android && ./gradlew assembleDebug
```

## iOS

1. On a Mac, install Xcode.
2. `npx cap open ios`
3. Select the App target and run on a simulator or phone.

The iOS project was added with Swift Package Manager (`npx cap add ios --packagemanager SPM`), so CocoaPods is not required.

## What the app does at runtime

`src/lib/tap.ts` tries Capacitor first. If `Capacitor.isNativePlatform()` is false, or the import throws, it calls `navigator.vibrate` and ignores a missing function. Sound is a short Web Audio tone. Both are skipped when the mute flag `homebook.feedback` is `off`, and when `prefers-reduced-motion: reduce` matches. Mute is on the Back up page.

Phase 4 adds `@capacitor/camera`, `@capacitor/filesystem`, `@capacitor/share`, and `@capacitor/push-notifications`. Web and PWA builds call `src/lib/native/*`, which uses the browser file picker, IndexedDB cache, Web Share / clipboard, and the Notification API when the native plugins are not present.
