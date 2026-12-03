// Every tunable value in one place. The starred ones are sliders in the host panel (changed live, remembered on the
// laptop that runs the big screen); the rest are here so they can be tuned without hunting through code.
(function (root) {
  "use strict";
  root.CONFIG = {
    VERSION: "v1.0",

    // ---- teams (host panel) ----
    nameA: "Leaders",       // * team names shown on screen and on phones
    nameB: "New Joiners",

    // ---- the vote (host panel) ----
    tickSec: 0.5,           // * seconds per move: every tick the team's votes are counted and the character moves once (or not)
    agree: 0.7,             // * share of the team that must press the same arrow in a tick for the character to move
    countIdle: true,        // * true: share of everyone connected (idle phones count against). false: share of those who pressed
    tapTicks: 2,            // * a quick tap counts for this many ticks (holding a button counts for as long as it's held)

    // ---- the maze (host panel) ----
    size: 9,                // * maze is size × size cells (7 small and quick … 15 big)
    loops: 0.35,            // * share of dead ends opened into loops (0 = classic maze with one true path; more = more ways round)
    sameMaze: true,         // * both teams get the identical maze (else two different mazes of equal path length)
    enemies: 2,             // * wandering enemies per maze
    enemyEvery: 2,          // * enemies step once every this many ticks (1 = as fast as a perfectly synced team)
    onHit: "stun",          // * "stun" (frozen a few seconds) or "start" (back to the start, key kept)
    stunSec: 2.5,           // * seconds a team is stunned when an enemy catches it
    stars: 2,               // * lightning stars per maze: grab one to freeze the OTHER team
    freezeSec: 3,           // * seconds the other team is frozen by a star
    timeLimit: 240,         // * seconds per round (0 = none). At time-up the team closest to finishing wins

    // ---- presence ----
    aliveMs: 7000,          // a phone silent for this long stops counting towards its team
    holdStaleMs: 2600,      // a held button with no refresh for this long is treated as released (lost release message)
    holdRefreshMs: 900,     // the phone re-sends a held button this often
    hbMinMs: 280,           // the stage sends phones a state update at most this often
  };
})(typeof window !== "undefined" ? window : globalThis);
