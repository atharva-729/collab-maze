"""Load test through the real public relay: the big screen plus N simulated phones per team (tools/fake-players.html,
each on its own relay connection), a whole round played by them. Prints what the stage saw.

    py tests/run_load.py                    # 15 v 15, skill 0.9 v 0.6, 0.5 s per move, 70% agreement
    py tests/run_load.py 30 30 0.85 0.85    # players A, players B, skill A, skill B
"""
import json, pathlib, subprocess, sys, time
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
PORT = 8794
sys.stdout.reconfigure(encoding="utf-8", errors="replace")


def main():
    na, nb = (int(sys.argv[1]), int(sys.argv[2])) if len(sys.argv) > 2 else (15, 15)
    sa, sb = (float(sys.argv[3]), float(sys.argv[4])) if len(sys.argv) > 4 else (0.9, 0.6)
    srv = subprocess.Popen([sys.executable, "-m", "http.server", str(PORT), "--bind", "127.0.0.1"], cwd=ROOT,
                           stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(1.5)
    errors = []
    try:
        with sync_playwright() as p:
            b = p.chromium.launch(channel="chrome", headless=True)
            stage = b.new_context(viewport={"width": 1600, "height": 900}).new_page()
            stage.on("pageerror", lambda e: errors.append("stage: " + str(e)))
            stage.goto(f"http://127.0.0.1:{PORT}/?phones=here")
            stage.evaluate("localStorage.clear()"); stage.reload()
            stage.wait_for_function("window.__stage && window.__stage.broker", timeout=20000)
            stage.evaluate("""(() => { for (const [id, v] of [['tick', 0.5], ['agree', 0.7], ['time', 300]]) { const e = document.getElementById(id); e.value = v; e.dispatchEvent(new Event('input')); } })()""")
            room = stage.evaluate("__stage.room")
            fakes = b.new_context().new_page()
            fakes.on("pageerror", lambda e: errors.append("fakes: " + str(e)))
            fakes.goto(f"http://127.0.0.1:{PORT}/tools/fake-players.html?r={room}&a={na}&b={nb}&sa={sa}&sb={sb}")
            t0 = time.time()
            want = "__stage.game.tally('A', performance.now()).active >= %d && __stage.game.tally('B', performance.now()).active >= %d" % (na, nb)
            try:
                stage.wait_for_function(want, timeout=90000)
                print(f"all {na + nb} fake phones counted by the stage after {time.time() - t0:.1f} s", flush=True)
            except Exception:
                print("not all phones arrived:", stage.evaluate("[__stage.game.tally('A', performance.now()).active, __stage.game.tally('B', performance.now()).active]"))
            stage.click("#bStart")
            t1 = time.time()
            rates = []
            while time.time() - t1 < 330:
                time.sleep(2)
                rates.append(stage.evaluate("__stage.rate"))
                if stage.evaluate("__stage.game.phase") == "over":
                    break
            r = stage.evaluate("""(() => { const g = __stage.game, n = performance.now();
              const t = (id) => ({ moves: g.teams[id].stats.moves, bumps: g.teams[id].stats.bumps, hits: g.teams[id].stats.hits, sync: +g.syncScore(id).toFixed(2),
                left: g.remaining(id), active: g.tally(id, n).active, route: g.teams[id].L.difficulty });
              return { phase: g.phase, winner: g.winner, why: g.endWhy, secs: +(g.playMs / 1000).toFixed(1), ticks: g.tick, A: t('A'), B: t('B') }; })()""")
            r["msgs_per_s"] = {"median": sorted(rates)[len(rates) // 2] if rates else None, "peak": max(rates) if rates else None}
            r["fakes"] = fakes.inner_text("#st")
            print(json.dumps(r, indent=1), flush=True)
            b.close()
    finally:
        srv.terminate()
    print("no page errors" if not errors else "ERRORS: " + " | ".join(errors[:5]))


if __name__ == "__main__":
    main()
