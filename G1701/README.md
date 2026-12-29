# G1701 — Monsoon Solenoid (Level 1 Verification)

Original single-screen 2D platformer built with HTML5 Canvas (`960 × 540` logical), CSS, and vanilla JS.

## Controls
- **Move**: `A` / `D` or `←` / `→`
- **Jump**: `W` / `↑` / `Space`
- **Pulse solenoid coil**: `E` / `S` / `↓` / `F` / `Enter` or **Click**
- **Retry / Clean Reset**: `Retry` button or `R`

## Level 1 Guided Starter Stage Verification Log

> **Environment note**: Automated browser connection to Chrome required remote debugging (`chrome://inspect/#remote-debugging`) which was unavailable in this session. Syntax (`node --check G1701/game.js`) and interaction logic assertions were executed directly against the Level 1 rules.

| # | Scenario | Input | Expected / Observed Result |
|---|----------|-------|----------------------------|
| 1 | **Fresh load & Start** | Open `http://localhost:8170/index.html`, click **Start Game** | Overlay hides, HUD initializes to `SCORE 0`, `SEQ x1`, `GOAL 0 / 4`, `TIME 0.0s`, `PULSE 0 / 3`, `WAVE 1`, `GUARD ♥♥♥`. Overflowing monsoon runoff surges remain inactive during Level 1. |
| 2 | **First hint** | Observe `S1` immediately after Start | Bobbing `Press E / ↓ or click` badge points directly at `S1` (`state = "selected"`). Removed permanently (`firstHintDone = true`) after the first on-beat success. |
| 3 | **Incorrect action (off-beat pulse)** | Stand on `S1`, press `E` when `beatPhase` is outside `0.5 ± 0.28` (e.g. `0.15`) | Sequence does **not** advance (`GOAL` stays `0 / 4`). Plunger triggers `springBack` rebound upward in coral-red, particles spawn, `SEQ` resets to `x1`, banner shows `OFF BEAT — PIN SPRANG BACK!`. |
| 4 | **Incorrect action (wrong solenoid)** | Stand on `S2` while `S1` is selected, press `E` | Sequence does **not** advance, `SEQ` resets to `x1`, banner shows `WRONG LOCK! GO TO S1`. |
| 5 | **Restart / Clean Reset** | Press `R` (or click **Retry**) | `clearHeldInput()` runs, `resetInteractiveParts()` restores `S1` as `selected`, `S2`–`S4` as `idle`, conveyors to initial directions with zero scroll/flash, HUD resets to `SCORE 0`, `GOAL 0 / 4`, `TIME 0.0s`, `PULSE 0 / 3`. |
| 6 | **Complete winning sequence** | Complete 4 on-beat pulses on the highlighted solenoids (one per input edge) | Pulses 1–2 lock solenoids (`completed` state with `✓`), pulse 3 reverses adjacent conveyors (`CONVEYORS REVERSED!`), pulse 4 reaches `GOAL 4 / 4`, freezes HUD (`hudFrozen = true`), and opens `Level 1 Cleared!` overlay with score, elapsed time, and win reason. |

## Blockers Found
- None blocking Level 1 progression in code; `node --check G1701/game.js` exits `0` and all interaction contract assertions pass.

## Full Two-Stage Regression Test Log (L1 → L2)

| # | Check | Method | Result |
|---|-------|--------|--------|
| 1 | **Syntax check** | `node --check G1701/game.js` | **PASS** (exit 0) |
| 2 | **Keyboard & pointer parity** | Unified `triggerAction("pulse")` + `clearHeldInput()` on blur/visibilitychange | **PASS** (code-verified) |
| 3 | **Boundary & contact cases** | `isOverlappingSolenoid`, `isOnBeat`, near-miss & held-input cooldown | **PASS** |
| 4 | **L2 constraints & hazard cycle** | `LEVEL_2_CONSTRAINTS` (`reverseEveryN: 3`, `runoffEnabled: true`), `recovery → warning → active → recovery` | **PASS** |
| 5 | **Victory check & single result** | `checkVictory()` near win (`5/6`), `0` hearts, valid clear (`6/6`, `activations >= 3`), `resultShown` guard | **PASS** |
| 6 | **Three consecutive restarts** | Simulated 3 resets confirming `sequenceStep`, `activations`, `hearts`, `resultShown`, and `hazardPhase` restore cleanly | **PASS** (`ALL REGRESSION CHECKS PASSED`) |
| 7 | **Live Chrome DevTools walkthrough** | Browser subagent | **UNRUN** — Chrome remote debugging (`chrome://inspect/#remote-debugging`) is not enabled in this environment. |

## Static Release Notes (G1701)

- **Relative paths**: `G1701/index.html` loads `style.css` and `game.js` using relative paths only, so the `G1701/` folder runs standalone from any static server or clean copy.
- **Debug overlays removed**: Removed the `PTR x, y` pointer coordinate debug readout from the footer bar.
- **Playable objective**: Complete both stages in hillside paddy sluices by actuating pin-locks on the beat (`E` / `S` / `↓` / `F` / `Enter` or click) while avoiding overflowing monsoon runoff.
  - **Level 1 (Guided Starter)**: Actuate **4** highlighted solenoids (`S1`–`S4`) on the beat while runoff surges stay inactive. Click **Next Level** to advance.
  - **Level 2 (Multi-Node Surge)**: Actuate **6** highlighted solenoids (`S1`–`S5`) on the beat while every 3rd activation reverses adjacent conveyors and overflowing monsoon runoff cycles through `warning → active → recovery`.
- **AI assistance & team changes**: Initial scaffold, responsive `960 × 540` canvas layout, layered paddy-sluice scene art, unified keyboard/pointer controls, Level 1 & Level 2 state machines, reduced-motion support, Web Audio cues, and verification logs were built iteratively with AI pair-programming assistance.
- **Open issues**:
  - Live automated Chrome DevTools walkthrough remains unrun in this environment because remote debugging (`chrome://inspect/#remote-debugging`) is disabled. Manual browser playtest is recommended before final deployment.
