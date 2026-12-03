# Collab Maze

**Two teams, one character each, and a maze. Each team moves only when enough of its players press the same arrow at the same time.**

The big screen is split in two, one maze per team. Each team scans its own QR code, and every phone becomes a four-arrow
pad. Every half second (adjustable) the screen counts each team's votes: if enough of the team (70% by default) pressed
the **same** arrow, the character steps that way. Get the 🔑 key, then reach the 🚪 door. First team through wins.

It tests how in sync a group thinks: everyone sees the maze, but the character only moves when the team agrees.

- **Enemies** wander the maze; getting caught stuns you for a few seconds (or sends you back to the start).
- **⚡ Stars** freeze the *other* team for a few seconds.
- **Live vote bars** under each maze fill up as people press, with a dashed line showing how many are needed, so the
  room can see when a team is split.
- Same maze for both teams by default, or two different mazes with route lengths matched to the step.
- Nothing to install, no accounts. Phones can be on Wi-Fi or mobile data. No server of our own: phones and the screen
  meet on a free public MQTT relay by room code (the same approach as my [build-the-drop](https://github.com/atharva-729/build-the-drop)).

## Running it at the party

1. **Laptop** (projector): open https://atharva-729.github.io/collab-maze/ in Chrome, **or** in this folder run
   `python -m http.server 8000` and open http://localhost:8000/ (works even if the laptop can't open GitHub Pages; the
   QR codes still send phones to the GitHub Pages copy). Press **F** for full screen; **H** shows or hides the host panel.
2. Rename the teams in the host panel if you like (defaults: **Leaders** and **New Joiners**).
3. Each team scans **its own** QR code (left half = left team). The count under each code shows who's in. In the lobby,
   pressing arrows fills the vote bars, so people can check their phone works.
4. **Start round** (or Space): 3-2-1-GO and the mazes appear. The small QR codes next to the vote bars stay up for latecomers.
5. A team wins by getting the key and then reaching the door. At the time limit, the team with fewer steps left wins
   (then better team sync). A results table shows time, moves, wall bumps, catches, stars, team sync and steps left.
6. **Next round (new maze)** keeps everyone connected and keeps the win count.

**Manual ways out:** **WASD** pushes the left team one step and the **arrow keys** push the right team (for a stuck
team, or if the relay fails). **Bots** in the host panel add simulated players to either team, with a slider for
how often they press the right way: use them to test, to demo before people join, or to fill a team that's short.
Settings and the win count are remembered on the laptop; a reload keeps the same room code, so phones stay connected.

## Host settings

All in the host panel, live. Defaults are in [`config.js`](config.js).

| Setting | Default | What it does |
|---|---|---|
| Seconds per move | 0.5 s | One vote count (and at most one step) per tick. Longer = easier to coordinate. |
| Agreement needed | 70% | Share of the team that must press the same arrow in a tick. A tie never moves. |
| A tap counts for | 2 moves | A quick tap stays counted this many ticks (taps are used up when the team moves, so one tap = one step at most). Holding a button counts for as long as it's held. |
| Idle phones count against | on | On: share of everyone connected. Off: share of those pressing (much easier). |
| Size | 9 × 9 | 7 is quick, 11 is long, 15 is very long. |
| Extra loops | 35% | Opens dead ends into loops: more ways round, fewer hopeless wrong turns. 0 = one true path. |
| Same maze for both teams | on | Off: two different mazes whose start → key → door routes are the same length. |
| Enemies per maze / step every | 2 / 2 moves | Enemies wander (never turning back unless at a dead end). Step every 1 move = as fast as a perfect team. |
| When caught | stunned 2.5 s | Or: back to the start (keeps the key). Short safety time after, so no chain-stuns. |
| Freeze stars / freeze time | 2 / 3 s | Grab a star: the other team can't move for that long. |
| Time limit | 4:00 | 0 = none. |
| Presets | | Easy (0.8 s, 55%, taps 3 moves), Normal (0.6 s, 70%, 2), Hard (0.4 s, 85%, 1). |

**Rule of thumb:** a perfectly agreed team does the default 9 × 9 maze (route about 50–80 steps) in under a minute at
0.5 s a move. Real teams of 10–15 will be slower; a guess (not yet measured with people) is a step every second or
two, so about 2–3 minutes. If nobody is moving,
press **Easy** (or lower Agreement to 50–60%); if it's too easy, **Hard**.

## How it works

- **Phone** (`phone.js`): pressing an arrow sends `press`; holding re-sends it every ~1 s (so a lost message can't
  leave a button stuck); letting go sends `release`. The phone shows the team's last result, a bar that fills each tick
  (on the stage's clock, synced by ping/pong), and buzzes on the key, getting caught, being frozen and winning.
- **Big screen** (`stage.js`): hears every phone, runs the game, draws the mazes, and sends the phones a short state
  message after every tick (and every second regardless).
- **Game** (`game.js`, no page needed): votes → tick → move or bump → key / star / door → enemies → catches → win.
  A player's vote is the arrow they're holding, else their last tap if it's recent enough. Phones silent for 7 s stop
  counting towards their team.
- **Mazes** (`maze.js`): seeded recursive backtracker (long winding corridors), then a share of dead ends opened into
  loops. The key is placed well off the direct route; enemies start far from the start. The seed goes to the phones, so
  the simulated players can rebuild the same maze.
- **Relay** (`relay.js`, `phonelink.js`): a tiny MQTT-over-WebSocket client and the phone's reconnecting link with clock
  offset, from my build-the-drop project. Public brokers: HiveMQ first, Mosquitto as a fallback.

One page, one address: with `?r=ROOM&t=A` (or `t=B`) it's a phone; otherwise it's the big screen. A version label on
both shows if a phone has an old cached copy.

## Tests

No Node needed: everything runs in Chrome (headless) or Python + Playwright with the installed Chrome.

| Test | Run | What it checks |
|---|---|---|
| `tests/engine-test.html` | open in Chrome, or headless `--dump-dom` | Mazes connected, perfect at 0 loops, seeded; layouts (key detour, items on distinct cells); matched route lengths; votes (threshold, ties, taps, holds, lost releases, idle phones); full rounds with bots (perfect team takes the shortest route; better-synced team wins 12/12 with enemies and stars on); enemies identical on both halves; stars freeze; locked door; time limit; pause; speed |
| `tests/e2e.py` | `py tests/e2e.py [shots]` | The real page on localhost through the real relay: two team QR codes, one phone per team joins the right team, a held arrow shows in the vote bars, countdown, a phone moves its team, bots finish the round, results, both phones hear who won, no page errors |
| `tests/run_load.py` | `py tests/run_load.py [A B skillA skillB]` | Load test through the real relay: the big screen plus N simulated phones per team, each on its own connection, a whole round |
| `tools/fake-players.html` | open in a browser | Fills a real big screen's teams with simulated phones (`?r=ROOM&a=15&b=15&sa=0.8&sb=0.7`) |

Load test result (3 Dec 2026, 15 v 15 simulated phones, real relay): all 30 counted, ~110 messages a second at the
stage (peak 130), round trip ~340 ms, round finished with no page errors.

## Real-phone checklist (before the room fills)

- [ ] iPhone (Safari) and Android (Chrome): scan each code → the right team name shows → **Connected** (green) at the top
- [ ] Holding an arrow fills that bar on the big screen; letting go empties it within a second or two
- [ ] Holding the screen doesn't select text or open a menu; the page doesn't scroll or zoom while pressing
- [ ] Start a round with a few people: the character moves when everyone holds the same arrow
- [ ] The laptop's sound is on (countdown beeps, key, catches, win fanfare)

## License

MIT. QR code generator by Kazuhiko Arase (MIT), in `vendor/`.
