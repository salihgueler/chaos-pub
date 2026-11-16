#!/usr/bin/env bash
# Start a private AWS Emulator on a free port, run the tests against it, then stop it.
# The test code does not change: the SDK reads these environment variables.
set -euo pipefail

log="$(mktemp)"
aws-emulator -p 0 >"$log" 2>&1 &
emulator_pid=$!
trap 'kill "$emulator_pid" 2>/dev/null || true; wait "$emulator_pid" 2>/dev/null || true; rm -f "$log"' EXIT

# The startup line of the log names the endpoint, including the port it picked.
endpoint=""
for _ in $(seq 30); do
  endpoint="$(grep -o '"endpoint_url":"[^"]*"' "$log" | head -n 1 | cut -d '"' -f 4 || true)"
  [ -n "$endpoint" ] && break
  sleep 1
done
if [ -z "$endpoint" ]; then
  echo "AWS Emulator did not start:" >&2
  cat "$log" >&2
  exit 1
fi

dir="$HOME/.aws/emulator/${endpoint##*:}"
for _ in $(seq 30); do
  curl -sf --cacert "$dir/ca.pem" "$endpoint/__admin/health" >/dev/null && break
  sleep 1
done
echo "AWS Emulator is ready at $endpoint"

# Never let the tests reach a real account.
unset AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY AWS_SESSION_TOKEN AWS_PROFILE
export AWS_ENDPOINT_URL="$endpoint"
export AWS_SHARED_CREDENTIALS_FILE="$dir/emulator_credentials"
export AWS_CONFIG_FILE="$dir/config"
export AWS_CA_BUNDLE="$dir/ca.pem"
export NODE_EXTRA_CA_CERTS="$dir/ca.pem"
export AWS_EC2_METADATA_DISABLED=true
export AWS_REGION=us-east-1
export AWS_DEFAULT_REGION=us-east-1

TEST_TARGET=aws npx vitest run "$@"
