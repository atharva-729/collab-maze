"""End-to-end check of the real pages through the real public relay (Playwright + installed Chrome).

Serves this folder on localhost, opens the big screen, opens one phone per team from the team QR addresses, and checks:
both phones join the right team, a held arrow shows in the live vote bars, Start → countdown → play, a phone holding
the right arrow moves its team (it's 100% of its team), the idle team doesn't move, bots finish the round, the results
show, both phones hear who won, and no page throws an error. Screenshots go to the folder given as the first argument.

    py tests/e2e.py [screenshot-folder]
"""
import pathlib, subprocess, sys, time
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
PORT = 8793
SHOTS = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None
fails = []
sys.stdout.reconfigure(encoding="utf-8", errors="replace")


def check(cond, msg):
    print(("PASS " if cond else "FAIL ") + msg, flush=True)
    if not cond:
        fails.append(msg)


def shot(page, name):
    if SHOTS:
        SHOTS.mkdir(parents=True, exist_ok=True)
        page.screenshot(path=str(SHOTS / name))


def hold(phone, d, secs):
    """Press and hold the arrow d (0 up, 1 right, 2 down, 3 left) on a phone page like a finger would."""
    box = phone.locator(f'.pb[data-d="{d}"]').bounding_box()
    phone.mouse.move(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2)
    phone.mouse.down()
    time.sleep(secs)
    phone.mouse.up()


def main():
    srv = subprocess.Popen([sys.executable, "-m", "http.server", str(PORT), "--bind", "127.0.0.1"], cwd=ROOT,
                           stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(1.5)
    errors = []
    try:
        with sync_playwright() as p:
            b = p.chromium.launch(channel="chrome", headless=True, args=["--autoplay-policy=no-user-gesture-required"])
            stage = b.new_context(viewport={"width": 1600, "height": 900}).new_page()
            stage.on("pageerror", lambda e: errors.append("stage: " + str(e)))
            stage.on("console", lambda m: errors.append("stage console: " + m.text) if m.type == "error" else None)
            stage.goto(f"http://127.0.0.1:{PORT}/?phones=here")
            stage.evaluate("localStorage.clear()")
            stage.reload()
            stage.wait_for_function("window.__stage && window.__stage.broker", timeout=20000)
            check(True, "stage connected to the relay: " + stage.evaluate("__stage.broker"))
            check("v" in stage.inner_text("#sVer"), "stage shows its version: " + stage.inner_text("#sVer"))
            urls = stage.evaluate("__stage.joinUrls")
            check("t=A" in urls["A"] and "t=B" in urls["B"], f"one join address per team: {urls['A']} | {urls['B']}")
            check(stage.locator("#qrA svg").count() == 1 and stage.locator("#qrB svg").count() == 1, "two QR codes drawn")
            shot(stage, "stage-lobby.png")

            phones = {}
            for t in "AB":
                ph = b.new_context(viewport={"width": 390, "height": 800}, is_mobile=True, has_touch=True).new_page()
                ph.on("pageerror", lambda e, t=t: errors.append(f"phone {t}: " + str(e)))
                ph.on("console", lambda m, t=t: errors.append(f"phone {t} console: " + m.text) if m.type == "error" else None)
                ph.goto(urls[t])
                phones[t] = ph
            for t, ph in phones.items():
                check(ph.evaluate("document.documentElement.className") == "is-phone", f"phone {t}: same page opens as the phone view")
                ph.wait_for_function("__phone.link.hb && __phone.link.offset != null", timeout=20000)
                check(ph.evaluate(f"document.body.classList.contains('{t}')"), f"phone {t}: on team {t}, clock offset {ph.evaluate('Math.round(__phone.link.offset)')} ms, round trip {ph.evaluate('__phone.link.rtt')} ms")
            stage.wait_for_function("__stage.game.players.A.size === 1 && __stage.game.players.B.size === 1", timeout=10000)
            check(True, "stage: one player on each team")
            check(phones["A"].inner_text("#pTeamName") == "Leaders" and phones["B"].inner_text("#pTeamName") == "New Joiners", "phones show their team names")

            # live vote bars in the lobby
            box = phones["A"].locator('.pb[data-d="1"]').bounding_box()
            phones["A"].mouse.move(box["x"] + 20, box["y"] + 20); phones["A"].mouse.down()
            stage.wait_for_function("__stage.game.tally('A', performance.now()).counts[1] === 1", timeout=5000)
            check(True, "a held arrow on the phone shows in the stage's live vote bars")
            check(stage.inner_text("#vbA1 .nm") == "1", "vote bar → shows 1")
            shot(phones["A"], "phone-A-holding.png")
            phones["A"].mouse.up()
            stage.wait_for_function("__stage.game.players.A.values().next().value.held === null", timeout=5000)
            check(True, "release reaches the stage")

            # play
            stage.evaluate("(() => { const t = document.getElementById('tick'); t.value = 0.5; t.dispatchEvent(new Event('input')); })()")
            stage.click("#bStart")
            stage.wait_for_function("__stage.game.phase === 'countdown'")
            check(True, "Start → countdown")
            phones["A"].wait_for_function("__phone.link.hb && __phone.link.hb.ph === 'countdown'", timeout=5000)
            check("Starting" in phones["A"].inner_text("#pStatus"), "phone shows the countdown: " + phones["A"].inner_text("#pStatus"))
            stage.wait_for_function("__stage.game.phase === 'play'", timeout=6000)
            check(True, "countdown → play")
            phones["A"].wait_for_function("__phone.link.hb.ph === 'play'", timeout=5000)
            check("key" in phones["A"].inner_text("#pStatus").lower(), "phone status: " + phones["A"].inner_text("#pStatus"))

            moved = 0
            for _ in range(5):
                d = stage.evaluate("__stage.game.bestDir('A')")
                before = stage.evaluate("__stage.game.teams.A.stats.moves")
                hold(phones["A"], d, 0.9)
                time.sleep(0.6)
                if stage.evaluate("__stage.game.teams.A.stats.moves") > before:
                    moved += 1
            check(moved >= 4, f"phone A holding the right arrow moves team A ({moved}/5 holds moved it; {stage.evaluate('__stage.game.teams.A.stats.moves')} steps)")
            check(stage.evaluate("__stage.game.teams.B.stats.moves") == 0, "team B (nobody pressing) hasn't moved")
            res = phones["A"].inner_text("#pResult")
            check(any(w in res for w in ("moved", "No move", "bumped")), "phone A sees the team's result: " + res)
            shot(stage, "stage-play.png")
            shot(phones["A"], "phone-A-play.png")

            # bots finish it for team B
            stage.evaluate("""(() => { document.querySelector('.h-fake').open = true;
              const n = document.getElementById('botsB'); n.value = 12; n.dispatchEvent(new Event('input'));
              const s = document.getElementById('skillB'); s.value = 1; s.dispatchEvent(new Event('input'));
              const t = document.getElementById('tick'); t.value = 0.25; t.dispatchEvent(new Event('input')); })()""")
            stage.wait_for_function("__stage.game.teams.B.stats.moves > 3", timeout=8000)
            check(True, "bots move team B (12 bots + 1 idle phone = 92% agree)")
            time.sleep(3)
            shot(stage, "stage-bots.png")
            stage.wait_for_function("__stage.game.phase === 'over'", timeout=120000)
            w = stage.evaluate("__stage.game.winner")
            check(w == "B", f"round over, winner {w} ({stage.evaluate('__stage.game.endWhy')})")
            check(not stage.locator("#over").is_hidden() and "win" in stage.inner_text("#over h2"), "results: " + stage.inner_text("#over h2"))
            time.sleep(1.5)
            check("YOU WIN" in phones["B"].inner_text("#pStatus"), "phone B: " + phones["B"].inner_text("#pStatus"))
            check("won this round" in phones["A"].inner_text("#pStatus"), "phone A: " + phones["A"].inner_text("#pStatus"))
            shot(stage, "stage-over.png")
            shot(phones["B"], "phone-B-win.png")
            check(stage.evaluate("__stage.game.wins.B") == 1, "win tally: B 1")

            stage.click("#bStart")
            stage.wait_for_function("__stage.game.phase === 'lobby'")
            time.sleep(0.3)
            check(stage.locator("#over").is_hidden(), "Next round → lobby, new maze, results closed")
            b.close()
    finally:
        srv.terminate()
    check(not errors, "no page errors" + ("" if not errors else ": " + " | ".join(errors[:5])))
    print("ALL PASS" if not fails else f"FAILED {len(fails)}")


if __name__ == "__main__":
    main()
