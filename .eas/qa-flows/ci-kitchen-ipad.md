# CI lane: Kitchen tablet queue, stock & refund approval (iPad)

This lane runs inside an **Expo Agent Session**. The customer, delivery, and missing-item report actions are **scripted via the Supper HTTP API** (`bun scripts/agent/seed-lane.ts seed kitchen-ipad`) before driving the iPad simulator. Explicitly label those scripted actions in `result.json` — do not claim they ran on separate live simulators.

## Steps

1. Seed the fixture in the sandbox (`SUPPER_API_URL=<api_url> bun scripts/agent/seed-lane.ts seed kitchen-ipad`) and note the two seeded order IDs from `agent-output/seeded-fixture.md`.
2. Switch the app to the Kitchen role (`Switch role` → `Kitchen`). Confirm `Order queue` renders cleanly on the wide iPad split-pane layout without clipped or overlapping controls. Take a screenshot.
3. Select the newly seeded active placed order (Wild mushroom + House Caesar), tap `Accept order`, then tap `Mark ready for pickup`. Take a screenshot.
4. Switch to the `Menu` tab in the segmented control. Toggle `Margherita available` off and confirm `Sold out`, then toggle it back on so stock is restored. Take a screenshot.
5. Return to `Orders`, select the seeded delivered group order with Mina's pending refund request, and tap `Review refund`. Confirm the sheet names **Mina** and **$20.28**, tap `Confirm refund`, and confirm `Mina · $20.28 refunded` appears. Take a screenshot.

## Out of scope

- Do not place customer orders or drive courier screens in this lane.
- Do not confirm a refund if the name is not Mina or the amount is not $20.28.

## Pass condition

The iPad split-pane queue renders cleanly, the seeded active order advances to ready, menu stock toggles off and back on, and only Mina's $20.28 missing-item refund is confirmed.
