# Working notes for this repo

Read README.md first. Built 3 Dec 2026 for a live party that evening: two teams (10–15 each) vote with phone arrow pads;
a team's character moves when enough of the team press the same arrow in a tick. Sister project: `../build-the-drop`
(relay, phone link, QR and test patterns come from there).

## This laptop
- **No Node.** Engine tests: open `tests/engine-test.html` in headless Chrome with `--dump-dom` (run it from Git Bash;
  PowerShell sometimes swallows Chrome's output). `py tests/e2e.py`, `py tests/run_load.py` use Python 3.14 + Playwright (`py`, not `python`).
- Ports 8765/8766 may be in use by other local servers; the tests use 8793/8794.
- github.com and *.github.io are not reachable over HTTPS from here (git over SSH works). The user checks the live
  Pages site on their phone.

## Rules
- Robust and forgiving beats features: it must work in the room. Keep the manual ways out (bots, WASD/arrow push).
- One page, one URL; phone vs stage chosen from the address. Bump `CONFIG.VERSION` on every change that phones load.
- Before calling anything ready: engine tests, e2e, load test; then the real-phone checklist in the README.
- Public GitHub repo: personal work only, neutral wording. `git grep -i` for work names before each push.
