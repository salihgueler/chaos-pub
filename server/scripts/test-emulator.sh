#!/usr/bin/env bash
# Start a private AWS Emulator on a free port, run the tests against it, then stop it.
# The test code does not change: the SDK reads these environment variables.
#
# Linux (and CI): uses the installed aws-emulator package.
# macOS and Windows: uses the Docker image built from the AWS Emulator docs or the
# aws-emulator skill (tag: aws-emulator, or set EMULATOR_IMAGE).
set -euo pipefail

image="${EMULATOR_IMAGE:-aws-emulator}"
cleanup=()
trap 'for c in "${cleanup[@]-}"; do [ -n "$c" ] && eval "$c"; done' EXIT

if command -v aws-emulator >/dev/null 2>&1; then
  log="$(mktemp)"
  aws-emulator -p 0 -t off >"$log" 2>&1 &
  emulator_pid=$!
  cleanup+=("kill $emulator_pid 2>/dev/null || true; wait $emulator_pid 2>/dev/null || true; rm -f '$log'")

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
  port="${endpoint##*:}"
elif command -v docker >/dev/null 2>&1 && docker image inspect "$image" >/dev/null 2>&1; then
  # Docker can't forward a port the emulator picks itself, so pick a free one here
  # and use the same number on both sides.
  port="$(node -e 'const s=require("net").createServer();s.listen(0,"127.0.0.1",()=>{console.log(s.address().port);s.close()})')"
  mkdir -p "$HOME/.aws/emulator/$port"
  name="chaos-pub-test-$port"
  docker run -d --rm --name "$name" \
    -p "127.0.0.1:$port:$port" \
    -v "$HOME/.aws/emulator/$port:/home/emulator/.aws/emulator/$port" \
    -e EMULATOR_TELEMETRY=off \
    "$image" -p "$port" >/dev/null
  cleanup+=("docker stop '$name' >/dev/null 2>&1 || true")
  endpoint="https://127.0.0.1:$port"
else
  echo "No AWS Emulator found. Install the package (Linux), or build the '$image' Docker image (macOS, Windows)." >&2
  exit 1
fi

dir="$HOME/.aws/emulator/$port"
ready=""
for _ in $(seq 30); do
  if [ -f "$dir/ca.pem" ] && curl -sf --cacert "$dir/ca.pem" "$endpoint/__admin/health" >/dev/null 2>&1; then
    ready=yes
    break
  fi
  sleep 1
done
if [ -z "$ready" ]; then
  echo "AWS Emulator did not answer its health check at $endpoint" >&2
  exit 1
fi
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
