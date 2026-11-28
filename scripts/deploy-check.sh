#!/usr/bin/env bash
# Bring the image up in each of the documented setups (deploy/) from nothing, as an operator would, and check that each is up and keeps what
# it is given:
#
#   eval "docker build $(pnpm exec sovereign-manifest docker-args) -t plainwrite:ci ."
#   PLAINWRITE_IMAGE=plainwrite:ci scripts/deploy-check.sh        # all of them, or name some: sqld file postgres run sovereign
#
# For each compose setup it starts the files, waits for them to report healthy, asks /api/health which database it is on, takes the whole
# thing down *without* its volumes and up again (so the migrations have run twice against the same database and nothing broke), and stops the
# container with SIGTERM: it must stop within seconds and exit 143, the signal's own code. A container that had to be killed after the grace
# period would say 137. It never touches deploy/.env if there is one: it stops instead.
#
# `run` is one `docker run` of the file form on a named volume, checking that the process is not root and the file is on the volume.
#
# `sovereign` is how an instance hosts it: the settings under Plainwrite's own names, secrets as `_FILE`s, a PostgreSQL it made, and a PORT
# that is not the image's own. It must come up, send sign-in to core with no password asked, answer its notices' addresses, and stop on
# SIGTERM. The image's label must be the manifest.
#
# A setting that is wrong must stop the image with a message that names it, and no value.
#
# Written for bash 3.2.
# $files is a list of `-f` arguments and is split on purpose.
# shellcheck disable=SC2086
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
cd "$root/deploy"

image="${PLAINWRITE_IMAGE:-plainwrite}"
port="${PLAINWRITE_CHECK_PORT:-3987}"
setups="${*:-sqld file postgres run sovereign}"

if [ -e .env ]; then
  echo "deploy/.env exists; this check writes its own and will not overwrite yours. Move it aside and run again." >&2
  exit 2
fi

secret="$(openssl rand -base64 48)"
key="$(openssl rand -base64 32)"
password="$(openssl rand -hex 16)"

cat >.env <<ENV
PLAINWRITE_URL=http://localhost:$port
PLAINWRITE_AUTH_SECRET=$secret
PLAINWRITE_ENCRYPTION_KEY=$key
PLAINWRITE_AUTH_SIGNUP=invite
POSTGRES_PASSWORD=$password
ENV

project=""
files=""
secrets_dir=""
cleanup() {
  if [ -n "$project" ]; then docker compose -p "$project" $files down -v --remove-orphans >/dev/null 2>&1 || true; fi
  rm -f .env
  docker rm -f plainwrite-check-run plainwrite-check-sov plainwrite-check-sov-pg >/dev/null 2>&1 || true
  docker volume rm plainwrite-check-run >/dev/null 2>&1 || true
  docker network rm plainwrite-check-sov >/dev/null 2>&1 || true
  if [ -n "${secrets_dir:-}" ]; then rm -rf "$secrets_dir"; fi
}
trap cleanup EXIT

export PLAINWRITE_IMAGE="$image" PLAINWRITE_PORT="$port"
fail() {
  echo "FAIL: $*" >&2
  if [ -n "$project" ]; then docker compose -p "$project" $files logs --no-color --tail 40 >&2 || true; fi
  exit 1
}

up() { docker compose -p "$project" $files up -d --no-build --wait --wait-timeout 240 >/dev/null 2>&1 || fail "$1: did not become healthy"; }

# What /api/health says its database is: `sqlite` for both of SQLite's forms, `postgres`.
database() { curl -s --max-time 10 "http://localhost:$port/api/health" | sed -n 's/.*"database":"\([a-z]*\)".*/\1/p'; }

# The container's exit code after a stop, and how long the stop took, in seconds.
stop_and_check() {
  local name="$1" started elapsed code
  started="$(date +%s)"
  docker stop --time 10 "$name" >/dev/null
  elapsed=$(($(date +%s) - started))
  code="$(docker inspect -f '{{.State.ExitCode}}' "$name")"
  [ "$code" = 143 ] || fail "$2: stopped with exit code $code, not 143 (SIGTERM)"
  [ "$elapsed" -le 5 ] || fail "$2: took $elapsed s to stop, which is too long"
}

# $1 the setup's name, $2 the compose files, $3 the database it must be on.
check_compose() {
  local logs
  echo "== $1"
  project="plainwrite-check-$1"
  files="$2"

  up "$1"
  [ "$(database)" = "$3" ] || fail "$1: the database is '$(database)', not '$3'"

  # Down without the volumes and up again: the database is the same, and the migrations run a second time against it.
  docker compose -p "$project" $files down >/dev/null 2>&1 || fail "$1: could not stop"
  up "$1 (again)"
  [ "$(database)" = "$3" ] || fail "$1: after a restart the database is '$(database)', not '$3'"
  # Read whole before it is searched: a search that stops at its first match leaves the writer a closed pipe, which `pipefail` counts.
  logs="$(docker compose -p "$project" $files logs web 2>&1)"
  grep -q 'migrations applied' <<<"$logs" || fail "$1: the migrations were not reported as applied"

  stop_and_check "$(docker compose -p "$project" $files ps -q web)" "$1"
  docker compose -p "$project" $files down -v --remove-orphans >/dev/null 2>&1 || true
  project=""
  files=""
  echo "   ok"
}

# The one docker run of DESIGN.md §23, as written: a file, on a named volume, with the settings it names.
check_run() {
  echo "== run"
  docker volume rm plainwrite-check-run >/dev/null 2>&1 || true
  docker run -d --name plainwrite-check-run -p "127.0.0.1:$port:3012" -v plainwrite-check-run:/data \
    -e PLAINWRITE_DB_DIALECT=sqlite -e PLAINWRITE_SQLITE_URL=file:/data/plainwrite.db \
    -e PLAINWRITE_URL="https://plainwrite.example.com" -e PLAINWRITE_AUTH_LOCAL=true -e PLAINWRITE_AUTH_SECRET="$secret" -e PLAINWRITE_ENCRYPTION_KEY="$key" \
    "$image" >/dev/null
  for attempt in $(seq 1 60); do
    if [ "$(database)" = sqlite ]; then break; fi
    if [ "$attempt" = 60 ]; then
      docker logs --tail 40 plainwrite-check-run >&2
      fail "run: did not come up"
    fi
    sleep 1
  done
  [ "$(docker exec plainwrite-check-run id -un)" = node ] || fail "run: the process is root"
  docker exec plainwrite-check-run test -f /data/plainwrite.db || fail "run: the database file is not on the volume"
  stop_and_check plainwrite-check-run run
  docker rm plainwrite-check-run >/dev/null
  docker volume rm plainwrite-check-run >/dev/null
  echo "   ok"
}

# An instance hosting the app: PostgreSQL it made, secrets as files, a port of its own, and a core that is not there (the app starts without one).
check_sovereign() {
  echo "== sovereign"
  local sov_port=3555 base pw label file page want code
  # The image says what it needs by carrying its manifest as a label, equal to the file (the instance reads the label, not the source).
  label="$(docker inspect -f '{{index .Config.Labels "io.github.sovereignfs.app-manifest"}}' "$image")"
  file="$(node -e 'process.stdout.write(JSON.stringify(JSON.parse(require("fs").readFileSync("../sovereign.manifest.json", "utf8"))))')"
  [ "$label" = "$file" ] || fail "sovereign: the image's manifest label is not sovereign.manifest.json (build it with the arguments sovereign-manifest docker-args prints)"
  base="http://localhost:$port"
  pw="$(openssl rand -hex 16)"
  secrets_dir="$(mktemp -d)"
  printf '%s' "$secret" >"$secrets_dir/auth_secret"
  # As an instance makes a `generate` entry of 32 bytes: URL-safe base64, no padding.
  openssl rand -base64 32 | tr '+/' '-_' | tr -d '=\n' >"$secrets_dir/encryption_key"
  printf '%s' "$(openssl rand -hex 16)" >"$secrets_dir/core_secret"
  printf '%s' "postgres://plainwrite:$pw@plainwrite-check-sov-pg:5432/plainwrite" >"$secrets_dir/postgres_url"
  chmod 644 "$secrets_dir"/*
  chmod 755 "$secrets_dir"

  docker network create plainwrite-check-sov >/dev/null
  docker run -d --name plainwrite-check-sov-pg --network plainwrite-check-sov \
    -e POSTGRES_USER=plainwrite -e POSTGRES_DB=plainwrite -e POSTGRES_PASSWORD="$pw" postgres:18 >/dev/null
  for attempt in $(seq 1 60); do
    if docker exec plainwrite-check-sov-pg pg_isready -U plainwrite -d plainwrite >/dev/null 2>&1; then break; fi
    if [ "$attempt" = 60 ]; then fail "sovereign: PostgreSQL did not come up"; fi
    sleep 1
  done

  docker run -d --name plainwrite-check-sov --network plainwrite-check-sov -p "127.0.0.1:$port:$sov_port" -v "$secrets_dir:/run/secrets:ro" \
    -e PORT="$sov_port" -e PLAINWRITE_URL="$base" \
    -e PLAINWRITE_DB_DIALECT=postgres -e PLAINWRITE_POSTGRES_URL_FILE=/run/secrets/postgres_url \
    -e PLAINWRITE_AUTH_SECRET_FILE=/run/secrets/auth_secret -e PLAINWRITE_ENCRYPTION_KEY_FILE=/run/secrets/encryption_key \
    -e PLAINWRITE_CORE_URL=https://core.sovereign.invalid -e PLAINWRITE_CORE_CLIENT_ID=plainwrite -e PLAINWRITE_CORE_CLIENT_SECRET_FILE=/run/secrets/core_secret \
    "$image" >/dev/null
  for attempt in $(seq 1 90); do
    if [ "$(database)" = postgres ]; then break; fi
    if [ "$attempt" = 90 ]; then
      docker logs --tail 40 plainwrite-check-sov >&2
      fail "sovereign: did not come up on port $sov_port"
    fi
    sleep 1
  done

  # Suite mode: sign-in sends the browser to core at once, with no password to type.
  want="$base/api/auth/sign-in/sovereign?returnTo=%2F"
  [ "$(curl -s -o /dev/null -w '%{http_code} %{redirect_url}' --max-time 10 "$base/sign-in")" = "307 $want" ] || fail "sovereign: /sign-in does not send the browser to core: $(curl -s -o /dev/null -w '%{http_code} %{redirect_url}' --max-time 10 "$base/sign-in")"
  page="$(curl -sSL --max-time 20 "$base/sign-in")"
  if grep -qi 'type="password"' <<<"$page"; then fail "sovereign: the sign-in page asks for a password"; fi

  # The addresses of core's notices are there: a request with no token is refused, and not a 404.
  for address in backchannel-logout account-deleted; do
    code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 10 -X POST -H 'content-type: application/x-www-form-urlencoded' -d 'unrelated=1' "$base/api/sovereign/$address")"
    [ "$code" = 400 ] || fail "sovereign: /api/sovereign/$address answers $code to a request with no token, not 400"
  done

  [ "$(docker exec plainwrite-check-sov id -un)" = node ] || fail "sovereign: the process is root"
  stop_and_check plainwrite-check-sov sovereign
  # Only the app was stopped, and the PostgreSQL it was given is still running: a plain `docker rm` of it is refused.
  docker rm plainwrite-check-sov >/dev/null
  docker rm -f plainwrite-check-sov-pg >/dev/null
  docker network rm plainwrite-check-sov >/dev/null
  rm -rf "$secrets_dir"
  secrets_dir=""
  echo "   ok"
}

# A wrong setting stops the image, with a message that names it and no value. Needs no database: the settings are checked first.
check_refusal() {
  echo "== a wrong setting"
  local out status
  set +e
  out="$(docker run --rm -e PLAINWRITE_URL=http://plainwrite.example.com "$image" 2>&1)"
  status=$?
  set -e
  [ "$status" -ne 0 ] || fail "a plain-http PLAINWRITE_URL did not stop the image"
  grep -q 'PLAINWRITE_URL' <<<"$out" || fail "the refusal does not name PLAINWRITE_URL: $out"
  if grep -q 'plainwrite.example.com' <<<"$out"; then fail "the refusal repeats the value"; fi
  echo "   ok"
}

for setup in $setups; do
  case "$setup" in
    sqld) check_compose sqld "-f compose.yaml" sqlite ;;
    file) check_compose file "-f compose.file.yaml" sqlite ;;
    postgres) check_compose postgres "-f compose.yaml -f compose.postgres.yaml" postgres ;;
    run) check_run ;;
    sovereign) check_sovereign ;;
    *) echo "unknown setup: $setup (sqld file postgres run sovereign)" >&2; exit 2 ;;
  esac
done
check_refusal
echo "all setups ok"
