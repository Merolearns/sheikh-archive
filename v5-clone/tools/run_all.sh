#!/bin/bash
# Build, sync testroot, serve it, run HTTP + behaviour tests. Usage: bash tools/run_all.sh [shots]
set -u
V4=$(cd "$(dirname "$0")/.." && pwd)
TR=$V4/testroot
cd "$V4" || exit 1
# X4 gate: the network-guard unit tests run first and a red guard
# suite fails the run before BUILD can count as green.
python3 -m unittest guard/test_network_guard.py > "$TR/guard-tests.out" 2>&1 || { echo "GUARD TESTS FAILED"; tail "$TR/guard-tests.out"; exit 1; }
echo "GUARD: $(grep -E '^Ran [0-9]+ test' "$TR/guard-tests.out") OK"
python3 build.py > "$TR/build.out" 2>&1 || { echo "BUILD FAILED"; tail "$TR/build.out"; exit 1; }
# Sync testroot via hardlinks into a fresh dir, then swap: never delete the
# good copy before the new one exists (Nov 21 2026 quota wipe). The previous
# good testroot is kept at Preview.old as the fallback.
rm -rf "$TR/Preview.new"
cp -al build/Preview "$TR/Preview.new" || { echo "TESTROOT SYNC FAILED"; exit 1; }
rm -rf "$TR/Preview.old"
mv "$TR/Preview" "$TR/Preview.old"
mv "$TR/Preview.new" "$TR/Preview"
cd "$TR" && BROWSER=true python3 -u Preview/archive_server.py > server.log 2>&1 &
SRV=$!
trap 'kill $SRV 2>/dev/null' EXIT
sleep 2
python3 "$V4/tools/http_tests.py" http://127.0.0.1:8765 > "$TR/http-tests.out" 2>&1
echo "HTTP: $(grep -c ^PASS "$TR/http-tests.out") pass, $(grep -c "^FAIL " "$TR/http-tests.out") fail"
node "$V4/tools/behavior_tests.js" http://127.0.0.1:8765 > "$TR/behavior-tests.out" 2>&1 || echo "BEHAVIOUR exited $? (a failure or a crash), see behavior-tests.out"
echo "BEHAVIOUR: $(grep -c ^PASS "$TR/behavior-tests.out") pass, $(grep -c "^FAIL " "$TR/behavior-tests.out") fail"
node "$V4/tools/admin_tests.js" http://127.0.0.1:8765 > "$TR/admin-tests.out" 2>&1 || echo "ADMIN exited $? (a failure or a crash), see admin-tests.out"
echo "ADMIN: $(grep -c ^PASS "$TR/admin-tests.out") pass, $(grep -c "^FAIL " "$TR/admin-tests.out") fail"
if [ "${1:-}" = shots ]; then
  node "$V4/tools/shots.js" http://127.0.0.1:8765 > "$TR/shots.out" 2>&1 || echo "SHOTS exited $? (a failure or a crash), see shots.out"
  echo "SHOTS: $(tail -1 "$TR/shots.out")"
fi
echo DONE
