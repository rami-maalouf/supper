# CI lane: Customer split-bill checkout & refund isolation (iPhone)

This lane runs inside an **Expo Agent Session**. Host (Sam), Guest 1 (Theo), Kitchen, and Courier are **scripted HTTP API counterparts** (`bun scripts/agent/seed-lane.ts seed customer-refund` + background `bun scripts/agent/seed-lane.ts watch`) running in your sandbox. This iPhone simulator drives **Mina** through the real app UI. Explicitly label the scripted counterparts in `result.json`.

## Steps

1. In the sandbox, run `SUPPER_API_URL=<api_url> bun scripts/agent/seed-lane.ts seed customer-refund`, read the 6-character group code from `agent-output/seeded-fixture.md`, and start `SUPPER_API_URL=<api_url> bun scripts/agent/seed-lane.ts watch` in the background.
2. On Frankie's menu, tap `Group order` → `Join a group`. Enter `Mina` and the seeded 6-character group code, then tap `Join group`. Confirm the banner shows `Code <CODE>`. Take a screenshot.
3. Add one `Margherita` and one `Fresh lemonade`, tap `View bag`, confirm Mina's share is **$25.88**, and tap `Approve $25.88`. Take a screenshot.
4. Wait a few seconds for the scripted HTTP counterparts (Sam, Kitchen, Courier) to place the $74.34 order and complete delivery. Open `My orders` and confirm `Delivered`, total `$74.34`, and Mina's share `$25.88`. Take a screenshot.
5. Tap `Missing an item?` → `Report missing Margherita` → `Send report`. Wait a few seconds for the scripted HTTP Kitchen counterpart to confirm the $20.28 refund.
6. Confirm Mina's receipt displays `$20.28 refunded to you` and a remaining balance of **$5.60**. In the sandbox, read `agent-output/counterpart-assertions.json` and confirm `passed: true` with Sam at `$28.18` (`refunded: 0`) and Theo at `$20.28` (`refunded: 0`). Take a screenshot.

## Out of scope

- Do not switch to Kitchen or Courier roles in this lane.
- Do not modify any project source files.

## Pass condition

Mina joins the seeded split group, approves $25.88, reports only her Margherita missing after scripted delivery, owes $5.60 with $20.28 refunded, and `counterpart-assertions.json` confirms Theo ($20.28) and Sam ($28.18) have $0 refunded.
