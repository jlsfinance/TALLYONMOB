#!/usr/bin/env python3
"""Probe Oracle reminder workers without enabling deliveries."""
import json
import subprocess
import sys

workers = {
    "sync-reminder": ("x-cron-secret", "SYNC_REMINDER_SECRET", "sent"),
    "reminder-delivery": ("x-reminder-secret", "REMINDER_WORKER_SECRET", "processed"),
}
name = sys.argv[1]
header, source, count = workers[name]
# The worker and request run in the same container. Never send a secret off-container.
script = r'''
set -eu
test "${ORACLE_DELIVERY:-}" != enabled || exit 11
test -n "${!3}" || exit 12
exec 3<>/dev/tcp/127.0.0.1/9000
printf 'POST /%s HTTP/1.1\r\nHost: localhost\r\n%s: %s\r\nContent-Type: application/json\r\nContent-Length: 2\r\nConnection: close\r\n\r\n{}' "$1" "$2" "${!3}" >&3
cat <&3
'''
result = subprocess.run(
    ["docker", "exec", "syncora-prod-functions", "bash", "-c", script, "_", name, header, source],
    capture_output=True, timeout=35)
if result.returncode:
    sys.exit(f"{name}: probe stopped ({result.returncode})")
status, _, body = result.stdout.partition(b"\r\n\r\n")
code = status.split()[1] if status else b""
if code != b"200":
    sys.exit(f"{name}: HTTP {code!r}")
if b'transfer-encoding: chunked' in status.lower():
    body = body.split(b'\r\n')[1]
data = json.loads(body)
if data.get("dryRun") is not True or data.get(count) != 0:
    sys.exit("Expected no deliveries")
print(name, "dry run passed, deliveries 0")
