#!/bin/sh
# Runs the example locally against the Tonable API.
#
# Tonable gives you two things:
#   - your brand ID: set BRAND_ID below (or export it before running), and
#   - your service account key file: save it as ./keys/service-account.json.
export PORT=3020

export BRAND_ID="${BRAND_ID:-}"

export AUTH_KEY_PATH="${AUTH_KEY_PATH:-./keys/service-account.json}"

pnpm run dev
