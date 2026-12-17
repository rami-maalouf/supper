#!/usr/bin/env bash
# Determines targeted vs full mode, Android inclusion, and verifies that
# EXPO_PUBLIC_SUPPER_API points to a reachable test Supper order server before
# any build or Agent Session starts.
set -euo pipefail

if ! command -v set-output >/dev/null 2>&1; then
  set-output() { echo "output $1=$2"; }
fi

MODE="targeted"
if [ "${INPUT_MODE:-}" = "full" ] || [ "${EVENT_LABEL:-}" = "qa-swarm" ]; then
  MODE="full"
elif echo "${PR_LABELS_JSON:-[]}" | grep -q '"qa-swarm"'; then
  MODE="full"
fi

RUN_ANDROID="false"
if [ "$MODE" = "full" ]; then
  RUN_ANDROID="true"
fi

API_URL="${EXPO_PUBLIC_SUPPER_API:-}"
API_URL="${API_URL%/}"
PREVIEW_REACHABLE="false"

if [ -z "$API_URL" ]; then
  echo "EXPO_PUBLIC_SUPPER_API is not set in the preview EAS environment." >&2
  echo "Agent Sessions start cloud simulators via Expo MCP (without CLI local egress), so Supper needs a reachable test order server URL in EXPO_PUBLIC_SUPPER_API." >&2
  exit 1
fi

if curl -fsS --max-time 6 "${API_URL}/health" | grep -q '"ok":true'; then
  PREVIEW_REACHABLE="true"
else
  echo "Supper test backend health check failed at ${API_URL}/health." >&2
  echo "Halting before builds and Agent Sessions so no simulator minutes are wasted." >&2
  exit 1
fi

PR_NUM="${PR_NUMBER_EVENT:-${INPUT_PR_NUMBER:-}}"
if ! [[ "$PR_NUM" =~ ^[0-9]+$ ]]; then PR_NUM=""; fi

set-output mode "$MODE"
set-output run_android "$RUN_ANDROID"
set-output api_url "$API_URL"
set-output preview_reachable "$PREVIEW_REACHABLE"
set-output commit_sha "$(git rev-parse HEAD)"
set-output commit_short "$(git rev-parse --short HEAD)"
set-output pr_number "$PR_NUM"
set-output run_started_at "$(date +%s)"
