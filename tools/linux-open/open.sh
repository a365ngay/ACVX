#!/bin/sh
# Inside a container without network: starts ACVX as a person does and waits for its server and its window.
# $1: the program. Prints what the program said when it does not open.
export HOME=/tmp/home ACM_HOME=/tmp/home/acm ACM_CLAUDE_BASE=/tmp/home/claude ACM_CODEX_BASE=/tmp/home/codex ACM_GEMINI_BASE=/tmp/home/gemini
mkdir -p "$ACM_HOME" "$ACM_CLAUDE_BASE" "$ACM_CODEX_BASE" /tmp/home/bin
# a "claude" that does nothing: ACVX does not try to install the real one
printf '#!/bin/sh\nexit 0\n' > /tmp/home/bin/claude; chmod +x /tmp/home/bin/claude
export PATH="/tmp/home/bin:$PATH" DISPLAY=:7 NO_AT_BRIDGE=1
# the large one: beside it there are small ones for the tray and the program's own use
window() { xwininfo -root -tree 2>/dev/null | grep '("acvx" "Acvx")' | grep -qE ' [0-9]{4}x[0-9]{3}\+'; }
Xvfb :7 -screen 0 1440x900x24 >/dev/null 2>&1 &
sleep 1
dbus-run-session -- "$1" >/tmp/said 2>&1 &
app=$!
n=0
while [ $n -lt 90 ]; do
  kill -0 $app 2>/dev/null || break
  if curl -fsS -m 2 http://127.0.0.1:4317/healthz >/dev/null 2>&1 && window; then
    sleep 5 # a page that takes its window down does so at once
    if kill -0 $app 2>/dev/null && window; then echo "opened after $n s"; exit 0; fi
    break
  fi
  sleep 1; n=$((n + 1))
done
echo "did not open"; tail -n 12 /tmp/said; exit 1
