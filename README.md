# Delicious

Paste a link and Delicious opens every video behind it as a full-screen, TikTok-style feed:
swipe up and down, each video autoplays and loops. Sound is always off unless you switch it on
in Settings; the player itself has no sound buttons.

## What's here

| Path | What |
| --- | --- |
| `ios/` | Native SwiftUI app, iOS 17+. The Xcode project is generated from `ios/project.yml` with XcodeGen. |
| `ios/Packages/DeliciousKit` | App logic with no UI: link parsing (web pages, Reddit, X, Streamable, TikTok, Imgur, direct files), the saved library, settings defaults. Unit-tested with `swift test`. |
| `ios/DeliciousTests` | App tests run on the iOS simulator (model, playback window, muting). |
| `server/delicious-api` | Supabase edge function (deployed to the `fillsign` project) that parses links server-side and caches results in `public.delicious_parse_cache`. |
| `.github/workflows/ios.yml` | CI: server tests, core tests, simulator tests, unsigned Release build packaged as `Delicious.ipa` (workflow artifact). |

## How a link is read

1. The app asks `delicious-api` (cached 6 hours).
2. If the server is off, unreachable or finds nothing (Reddit and TikTok often block cloud servers),
   the phone parses the link itself with the same rules.

## Install (Sideloadly)

Download `Delicious-ipa` from the latest green run of the **iOS** workflow, unzip it, drag
`Delicious.ipa` into Sideloadly, enter your Apple ID and press Start. On the iPhone, trust the
developer profile under Settings → General → VPN & Device Management.

## Develop

```sh
cd ios/Packages/DeliciousKit && swift test       # logic tests (macOS or Linux)
cd ios && xcodegen generate && open Delicious.xcodeproj
node --experimental-strip-types --test server/delicious-api/parse.test.ts
```
