# Gullhaven Water Taxi

A harbour water-taxi simulator: start the engines, work the levers, put her alongside without scratching the
paint, and get people where they're going. Career mode, a jobs board, weather, licence ranks, and twelve docking
challenges with medals.

- **Desktop:** the web version, with the full helm console and keyboard or controller.
- **Android:** an app with thumb controls, built from this repo.

## Install on Android

1. On your phone, open **Releases → Latest** on this repo's GitHub page.
2. Tap the `gullhaven-….apk` file to download it, then open it.
3. The first time, Android asks you to allow installs from your browser (or Files app). Allow it and install.

Every push to `main` builds a new release. New builds install over the old one and keep your saved game.

## Touch controls

- **Throttle** (left thumb): slide up for ahead, down for astern. It stays put and clicks into neutral in the middle.
- **Wheel** (right thumb): slide to steer; let go and it returns to midships. **Thrusters** sit above it.
- **Make fast / Cast off** in the middle. Casting off starts the engines.
- **Skip** appears in open water with somewhere to go: the route autopilot sails the crossing at high speed, and
  time, fuel and comfort all still count. You still leave and dock yourself.
- **Joystick** on boats that have one. In the docking challenges, twin-engine boats get a throttle per engine.
- Android's **back** button closes panels, pauses, and on the title screen leaves the app.

## Layout

| Path | What |
|---|---|
| `game/` | The game's source. `game/build.sh` joins it into one page, `gullhaven.html`. |
| `scripts/` | `build-android-assets.sh` builds the page and puts it in the app with its fonts. |
| `android/` | The Android app: a full-screen WebView that serves the page from the app's assets. |
| `.github/workflows/android.yml` | Builds the APK and publishes it as a release. |

## Signing

Builds are signed with `android/app/gullhaven-shared.keystore`, a convenience key kept in the repo so that every
build installs over the previous one. It isn't private: anyone with this repo could sign an app with it. For a
private key, add these repository secrets and the workflow uses them instead: `ANDROID_KEYSTORE_B64` (the keystore,
base64), `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`. Switching keys means uninstalling
the old build once.

## Build it yourself

Needs Node, JDK 17, Gradle 8.11 and the Android SDK:

```
bash scripts/build-android-assets.sh
gradle -p android assembleRelease
```

Fonts: Barlow Condensed and IBM Plex, under the SIL Open Font License (see `android/app/src/main/assets/fonts`).
