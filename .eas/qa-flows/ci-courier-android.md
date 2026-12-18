# CI lane: Cross-platform PR verification & courier paused delivery (Android Pixel 9)

This lane runs inside an **Expo Agent Session** on an Android Pixel 9 emulator. The customer group order, kitchen prep, Courier 1 pickup release, and Host (Sam) `Meet outside` reply are **scripted HTTP API counterparts** (`bun scripts/agent/seed-lane.ts seed courier-android` + background `bun scripts/agent/seed-lane.ts watch`) running in your sandbox. Explicitly label those scripted actions in `result.json`.

## Steps

1. In the sandbox, inspect `git diff origin/main...HEAD` (or `git show HEAD`) alongside the PR title/description so you know what changed. Seed the fixture (`SUPPER_API_URL=<api_url> bun scripts/agent/seed-lane.ts seed courier-android`) and start `SUPPER_API_URL=<api_url> bun scripts/agent/seed-lane.ts watch` in the background. Note the seeded order ID from `agent-output/seeded-fixture.md`.
2. Start the Android Pixel 9 emulator with `simulator_start` (`platform: "android"`, `device: "pixel_9"`, `buildId: <android_build_id>`). If the PR touches theming or dark mode, pass `openUrl: "supper://?appearance=dark"` so Android verifies the exact same dark appearance as iOS. Poll `simulator_get` until `IN_PROGRESS`.
3. On Frankie's Customer menu on Android, verify the PR's visible changes (for example dark palette contrast, layout, sheets, or native controls) render cleanly on Android with no clipped text or broken surfaces. Take a screenshot.
4. Switch to the Courier role (`Switch role` → `Courier`). Confirm the seeded reassigned pickup offer appears with `Another courier released this pickup. It's available again.`. Take a screenshot.
5. Tap `Accept delivery`, then `Confirm pickup`. Verify the route map and pickup details render cleanly on Android.
6. Tap `Report a problem` → `No building access`. Immediately confirm `Delivery paused` appears and `Mark delivered` is NOT shown while paused (take a screenshot). Then wait ~5 seconds for the scripted HTTP Host (Sam) watcher to reply `Meet outside`, and confirm `Customer replied` and `Meet the customer outside the building.` appear. Take a screenshot.
7. Tap `Retry delivery`, then `Mark delivered` → `Confirm delivery`. Confirm delivery completed cleanly by verifying either `Delivery complete` (when no other ready offers exist) OR that the seeded Order `#<id>` appears under `Recent deliveries` (when other ready offers remain in the shared test server). Take a screenshot.

## Out of scope

- Do not report or refund missing items in this lane.
- Do not modify any project source files.

## Pass condition

The PR's visible changes (including dark appearance when relevant) hold up on Android without regressions, the seeded reassigned pickup pauses on `No building access`, the scripted host `Meet outside` reply unlocks retry, and the seeded order completes delivery (`Delivery complete` or listed under `Recent deliveries`).
