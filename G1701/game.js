(() => {
  "use strict";

  const canvas = document.getElementById("gameCanvas");
  const ctx = canvas.getContext("2d");

  const startBtn = document.getElementById("startBtn");
  const nextBtn = document.getElementById("nextBtn");
  const muteBtn = document.getElementById("muteBtn");
  const retryBtn = document.getElementById("retryBtn");
  const ptrCoords = document.getElementById("ptrCoords");
  const overlay = document.getElementById("overlay");
  const overlayTitle = document.getElementById("overlayTitle");
  const overlayDesc = document.getElementById("overlayDesc");
  const statusText = document.getElementById("statusText");

  const scoreVal = document.getElementById("scoreVal");
  const comboVal = document.getElementById("comboVal");
  const goalVal = document.getElementById("goalVal");
  const timeVal = document.getElementById("timeVal");
  const pulseCountVal = document.getElementById("pulseCountVal");
  const waveVal = document.getElementById("waveVal");
  const heartsVal = document.getElementById("heartsVal");

  const W = canvas.width;
  const H = canvas.height;

  // Respect user reduced-motion preference
  const prefersReducedMotion =
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  // Game constants
  const GRAVITY = 1350;
  const MOVE_SPEED = 270;
  const JUMP_VELOCITY = -560;
  const CONVEYOR_SPEED = 115;

  // Procedural Web Audio (unlocked on first interaction)
  let audioCtx = null;
  let audioMuted = false;

  function ensureAudio() {
    if (audioMuted) return;
    if (!audioCtx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) audioCtx = new AC();
    }
    if (audioCtx && audioCtx.state === "suspended") {
      audioCtx.resume().catch(() => {});
    }
  }

  function playTone(freq, duration, type = "sine", gainVal = 0.08, slideTo = null) {
    if (audioMuted || !audioCtx) return;
    const now = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (slideTo !== null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, slideTo), now + duration);
    }
    gain.gain.setValueAtTime(gainVal, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start(now);
    osc.stop(now + duration);
  }

  // Input state
  const keys = Object.create(null);
  let pulseQueued = false;

  function triggerAction(action) {
    if (!state.running) return;
    if (action === "pulse") {
      pulseQueued = true;
    } else if (action === "jump") {
      tryJump();
    }
  }

  function clearHeldInput() {
    for (const k of Object.keys(keys)) {
      keys[k] = false;
    }
    pulseQueued = false;
  }

  window.addEventListener("blur", clearHeldInput);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) clearHeldInput();
  });

  window.addEventListener("keydown", (e) => {
    const code = e.code;
    if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"].includes(code)) {
      e.preventDefault();
    }
    if (!keys[code]) {
      if (code === "KeyR") {
        clearHeldInput();
        overlay.classList.remove("visible");
        resetGame();
        return;
      }
      if (["KeyE", "KeyS", "ArrowDown", "KeyF", "Enter"].includes(code)) {
        triggerAction("pulse");
      }
      if (["KeyW", "ArrowUp", "Space"].includes(code)) {
        triggerAction("jump");
      }
    }
    keys[code] = true;
  });

  // Pointer mapping through canvas bounding rectangle -> logical 960 x 540
  const pointer = { x: W / 2, y: H / 2, inside: false };

  function mapPointerToLogical(e) {
    const rect = canvas.getBoundingClientRect();
    const scaleX = rect.width > 0 ? W / rect.width : 1;
    const scaleY = rect.height > 0 ? H / rect.height : 1;
    const x = Math.max(0, Math.min(W, (e.clientX - rect.left) * scaleX));
    const y = Math.max(0, Math.min(H, (e.clientY - rect.top) * scaleY));
    return { x, y };
  }

  canvas.addEventListener("pointermove", (e) => {
    const p = mapPointerToLogical(e);
    pointer.x = p.x;
    pointer.y = p.y;
    pointer.inside = true;
    if (ptrCoords) {
      ptrCoords.textContent = `PTR ${Math.round(p.x)}, ${Math.round(p.y)}`;
    }
  });

  canvas.addEventListener("pointerleave", () => {
    pointer.inside = false;
    if (ptrCoords) ptrCoords.textContent = "PTR --, --";
  });

  canvas.addEventListener("pointerdown", (e) => {
    ensureAudio();
    const p = mapPointerToLogical(e);
    pointer.x = p.x;
    pointer.y = p.y;
    pointer.inside = true;
    if (ptrCoords) {
      ptrCoords.textContent = `PTR ${Math.round(p.x)}, ${Math.round(p.y)}`;
    }
    triggerAction("pulse");
  });

  window.addEventListener("keyup", (e) => {
    keys[e.code] = false;
  });

  // Level 2-only constraints stored separately from the base Level 1 rules
  const LEVEL_2_CONSTRAINTS = {
    reverseEveryN: 3,
    runoffEnabled: true,
    runoffInterval: 1.8,
    maxSameSpotPulses: 2,
  };

  function getActiveConstraints(levelNum) {
    return levelNum === 2
      ? LEVEL_2_CONSTRAINTS
      : { reverseEveryN: 3, runoffEnabled: false, runoffInterval: Infinity, maxSameSpotPulses: Infinity };
  }

  // Separate Level 1 & Level 2 configurations
  const LEVEL_CONFIGS = {
    1: {
      name: "Level 1 — Guided Starter",
      goalSteps: 4,
      beatSpeed: 0.85,
      runoffActive: false,
      startPlayer: { x: 466, y: 440 },
      terraces: [
        { x: 0, y: 492, w: W, h: 48, kind: "floor" },
        { x: 40, y: 388, w: 230, h: 24, kind: "terrace" },
        { x: 690, y: 388, w: 230, h: 24, kind: "terrace" },
        { x: 350, y: 292, w: 260, h: 24, kind: "terrace" },
        { x: 75, y: 196, w: 220, h: 24, kind: "terrace" },
        { x: 665, y: 196, w: 220, h: 24, kind: "terrace" },
      ],
      conveyors: [
        { id: 0, x: 270, y: 388, w: 420, h: 18, shape: "rect", dir: 1, scroll: 0, flash: 0, state: "idle", reset: { dir: 1, scroll: 0, flash: 0, state: "idle" } },
        { id: 1, x: 180, y: 292, w: 170, h: 18, shape: "rect", dir: -1, scroll: 0, flash: 0, state: "idle", reset: { dir: -1, scroll: 0, flash: 0, state: "idle" } },
        { id: 2, x: 610, y: 292, w: 170, h: 18, shape: "rect", dir: 1, scroll: 0, flash: 0, state: "idle", reset: { dir: 1, scroll: 0, flash: 0, state: "idle" } },
        { id: 3, x: 295, y: 196, w: 370, h: 18, shape: "rect", dir: -1, scroll: 0, flash: 0, state: "idle", reset: { dir: -1, scroll: 0, flash: 0, state: "idle" } },
      ],
      solenoids: [
        { id: 0, label: "S1", x: 145, y: 388, w: 48, h: 62, shape: "coil", adj: [0, 1], plunger: 0, springBack: 0, lockFlash: 0, cooldown: 0, state: "selected", reset: { plunger: 0, springBack: 0, lockFlash: 0, cooldown: 0, state: "selected" } },
        { id: 1, label: "S2", x: 805, y: 388, w: 48, h: 62, shape: "coil", adj: [0, 2], plunger: 0, springBack: 0, lockFlash: 0, cooldown: 0, state: "idle", reset: { plunger: 0, springBack: 0, lockFlash: 0, cooldown: 0, state: "idle" } },
        { id: 2, label: "S3", x: 480, y: 292, w: 48, h: 62, shape: "coil", adj: [1, 2, 3], plunger: 0, springBack: 0, lockFlash: 0, cooldown: 0, state: "idle", reset: { plunger: 0, springBack: 0, lockFlash: 0, cooldown: 0, state: "idle" } },
        { id: 3, label: "S4", x: 185, y: 196, w: 48, h: 62, shape: "coil", adj: [1, 3], plunger: 0, springBack: 0, lockFlash: 0, cooldown: 0, state: "idle", reset: { plunger: 0, springBack: 0, lockFlash: 0, cooldown: 0, state: "idle" } },
      ],
    },
    2: {
      name: "Level 2 — Multi-Node Surge",
      goalSteps: 6,
      beatSpeed: 1.08,
      runoffActive: true,
      tuning: {
        beatWindow: 0.28,
        warningDur: 1.5,
        activeDur: 2.0,
        recoveryDur: 2.2,
        runoffSpeedBase: 112,
        maxRunoffBalls: 4,
      },
      startPlayer: { x: 466, y: 254 },
      terraces: [
        { x: 0, y: 492, w: W, h: 48, kind: "floor" },
        { x: 25, y: 404, w: 190, h: 24, kind: "terrace" },
        { x: 385, y: 404, w: 190, h: 24, kind: "terrace" },
        { x: 745, y: 404, w: 190, h: 24, kind: "terrace" },
        { x: 165, y: 300, w: 210, h: 24, kind: "terrace" },
        { x: 585, y: 300, w: 210, h: 24, kind: "terrace" },
        { x: 345, y: 196, w: 270, h: 24, kind: "terrace" },
        { x: 40, y: 186, w: 160, h: 24, kind: "terrace" },
        { x: 760, y: 186, w: 160, h: 24, kind: "terrace" },
      ],
      conveyors: [
        { id: 0, x: 215, y: 404, w: 170, h: 18, shape: "rect", dir: 1, scroll: 0, flash: 0, state: "idle", reset: { dir: 1, scroll: 0, flash: 0, state: "idle" } },
        { id: 1, x: 575, y: 404, w: 170, h: 18, shape: "rect", dir: -1, scroll: 0, flash: 0, state: "idle", reset: { dir: -1, scroll: 0, flash: 0, state: "idle" } },
        { id: 2, x: 375, y: 300, w: 210, h: 18, shape: "rect", dir: 1, scroll: 0, flash: 0, state: "idle", reset: { dir: 1, scroll: 0, flash: 0, state: "idle" } },
        { id: 3, x: 200, y: 196, w: 145, h: 18, shape: "rect", dir: -1, scroll: 0, flash: 0, state: "idle", reset: { dir: -1, scroll: 0, flash: 0, state: "idle" } },
        { id: 4, x: 615, y: 196, w: 145, h: 18, shape: "rect", dir: 1, scroll: 0, flash: 0, state: "idle", reset: { dir: 1, scroll: 0, flash: 0, state: "idle" } },
      ],
      solenoids: [
        { id: 0, label: "S1", x: 120, y: 404, w: 48, h: 62, shape: "coil", adj: [0, 3], plunger: 0, springBack: 0, lockFlash: 0, cooldown: 0, state: "selected", reset: { plunger: 0, springBack: 0, lockFlash: 0, cooldown: 0, state: "selected" } },
        { id: 1, label: "S2", x: 840, y: 404, w: 48, h: 62, shape: "coil", adj: [1, 4], plunger: 0, springBack: 0, lockFlash: 0, cooldown: 0, state: "idle", reset: { plunger: 0, springBack: 0, lockFlash: 0, cooldown: 0, state: "idle" } },
        { id: 2, label: "S3", x: 270, y: 300, w: 48, h: 62, shape: "coil", adj: [0, 2], plunger: 0, springBack: 0, lockFlash: 0, cooldown: 0, state: "idle", reset: { plunger: 0, springBack: 0, lockFlash: 0, cooldown: 0, state: "idle" } },
        { id: 3, label: "S4", x: 690, y: 300, w: 48, h: 62, shape: "coil", adj: [1, 2], plunger: 0, springBack: 0, lockFlash: 0, cooldown: 0, state: "idle", reset: { plunger: 0, springBack: 0, lockFlash: 0, cooldown: 0, state: "idle" } },
        { id: 4, label: "S5", x: 480, y: 196, w: 48, h: 62, shape: "coil", adj: [2, 3, 4], plunger: 0, springBack: 0, lockFlash: 0, cooldown: 0, state: "idle", reset: { plunger: 0, springBack: 0, lockFlash: 0, cooldown: 0, state: "idle" } },
      ],
    },
  };

  let terraces = LEVEL_CONFIGS[1].terraces.map((t) => ({ ...t }));
  let conveyors = LEVEL_CONFIGS[1].conveyors.map((c) => ({ ...c, reset: { ...c.reset } }));
  let solenoids = LEVEL_CONFIGS[1].solenoids.map((s) => ({ ...s, adj: [...s.adj], reset: { ...s.reset } }));

  function loadLevelLayout(levelNum) {
    const cfg = LEVEL_CONFIGS[levelNum] || LEVEL_CONFIGS[1];
    terraces = cfg.terraces.map((t) => ({ ...t }));
    conveyors = cfg.conveyors.map((c) => ({ ...c, reset: { ...c.reset } }));
    solenoids = cfg.solenoids.map((s) => ({ ...s, adj: [...s.adj], reset: { ...s.reset } }));
    return cfg;
  }

  function resetInteractiveParts() {
    for (const c of conveyors) {
      c.dir = c.reset.dir;
      c.scroll = c.reset.scroll;
      c.flash = c.reset.flash;
      c.state = c.reset.state;
    }
    for (const s of solenoids) {
      s.plunger = s.reset.plunger;
      s.springBack = s.reset.springBack;
      s.lockFlash = s.reset.lockFlash;
      s.cooldown = s.reset.cooldown;
      s.state = s.reset.state;
    }
  }

  // Rain drops (ambient monsoon atmosphere)
  const rain = Array.from({ length: 85 }, () => ({
    x: Math.random() * W,
    y: Math.random() * H,
    len: 10 + Math.random() * 14,
    speed: 420 + Math.random() * 220,
  }));

  // Particles
  const particles = [];

  function spawnParticles(x, y, color, count = 12, speed = 150) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 35 + Math.random() * speed;
      particles.push({
        x,
        y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp - 40,
        life: 0.35 + Math.random() * 0.35,
        maxLife: 0.7,
        size: 2.5 + Math.random() * 3,
        color,
      });
    }
  }

  // Player
  const player = {
    x: 465,
    y: 440,
    w: 28,
    h: 38,
    vx: 0,
    vy: 0,
    onGround: false,
    facing: 1,
    invuln: 0,
    coyote: 0,
  };

  // Dynamic game state
  const state = {
    running: false,
    gameOver: false,
    score: 0,
    combo: 1,
    activations: 0,
    wave: 1,
    hearts: 3,
    targetId: 0,
    sequenceStep: 0,
    beatPhase: 0,
    beatSpeed: 0.9,
    runoffTimer: 0,
    runoffLevel: 0, // 0..1 flood gauge on bottom floor
    floodBalls: [],
    bannerText: "",
    bannerTimer: 0,
    shake: 0,
    time: 0,
    starterStage: true,
    firstHintDone: false,
    elapsed: 0,
    hudFrozen: false,
    resultShown: false,
    level: 1,
    goalSteps: 4,
    hazard: {
      phase: "recovery", // "warning" | "active" | "recovery"
      timer: 2.0,
      warningDur: 1.4,
      activeDur: 2.2,
      recoveryDur: 2.0,
      reset: { phase: "recovery", timer: 2.0 },
    },
  };

  function resetHazard() {
    state.hazard.phase = state.hazard.reset.phase;
    state.hazard.timer = state.hazard.reset.timer;
  }

  function resetGame(levelNum = state.level) {
    const cfg = loadLevelLayout(levelNum);
    clearHeldInput();
    state.level = levelNum;
    state.goalSteps = cfg.goalSteps;
    state.running = true;
    state.gameOver = false;
    state.score = 0;
    state.combo = 1;
    state.activations = 0;
    state.wave = levelNum;
    state.hearts = 3;
    state.targetId = 0;
    state.sequenceStep = 0;
    state.beatPhase = 0;
    state.beatSpeed = cfg.beatSpeed;
    state.runoffTimer = cfg.runoffActive ? 1.5 : 2.4;
    state.runoffLevel = cfg.runoffActive ? 0.12 : 0.04;
    state.floodBalls = [];
    state.bannerText = levelNum === 1 ? "STARTER: PULSE S1" : "LEVEL 2: MULTI-NODE SURGE!";
    state.bannerTimer = 1.6;
    state.shake = 0;
    state.starterStage = !cfg.runoffActive;
    state.firstHintDone = levelNum > 1;
    state.elapsed = 0;
    state.hudFrozen = false;
    state.resultShown = false;

    player.x = cfg.startPlayer.x;
    player.y = cfg.startPlayer.y;
    player.vx = 0;
    player.vy = 0;
    player.onGround = false;
    player.facing = 1;
    player.invuln = 0;
    player.coyote = 0;

    resetInteractiveParts();
    if (cfg.tuning) {
      state.hazard.warningDur = cfg.tuning.warningDur;
      state.hazard.activeDur = cfg.tuning.activeDur;
      state.hazard.recoveryDur = cfg.tuning.recoveryDur;
      state.hazard.reset.timer = cfg.tuning.recoveryDur;
    } else {
      state.hazard.warningDur = 1.4;
      state.hazard.activeDur = 2.2;
      state.hazard.recoveryDur = 2.0;
      state.hazard.reset.timer = 2.0;
    }
    resetHazard();

    if (nextBtn) nextBtn.hidden = true;
    particles.length = 0;
    updateHUD();
    statusText.textContent = levelNum === 1
      ? "Level 1: Pulse the glowing brass solenoid (E / S / ↓ or Click) on the beat."
      : "Level 2: Actuate 6 multi-node pin-locks while dodging overflowing monsoon runoff!";
  }

  function updateHUD() {
    if (state.hudFrozen) return;
    scoreVal.textContent = String(state.score);
    comboVal.textContent = `x${state.combo}`;
    if (goalVal) {
      goalVal.textContent = `${Math.min(state.goalSteps, state.sequenceStep)} / ${state.goalSteps}`;
    }
    if (timeVal) {
      timeVal.textContent = `${state.elapsed.toFixed(1)}s`;
    }
    pulseCountVal.textContent = `${state.activations % 3} / 3`;
    waveVal.textContent = String(state.wave);
    heartsVal.textContent = "♥".repeat(Math.max(0, state.hearts)) + "♡".repeat(Math.max(0, 3 - state.hearts));
  }

  function showBanner(text, duration = 1.2) {
    state.bannerText = text;
    state.bannerTimer = duration;
  }

  function pickNextTarget() {
    let next = state.targetId;
    while (next === state.targetId) {
      next = Math.floor(Math.random() * solenoids.length);
    }
    state.targetId = next;
    for (const s of solenoids) {
      if (s.id === next) {
        s.state = "selected";
      } else if (s.lockFlash > 0) {
        s.state = "completed";
      } else {
        s.state = "idle";
      }
    }
  }

  function tryJump() {
    if (player.onGround || player.coyote > 0) {
      player.vy = JUMP_VELOCITY;
      player.onGround = false;
      player.coyote = 0;
      playTone(260, 0.11, "triangle", 0.06, 440);
      spawnParticles(player.x + player.w / 2, player.y + player.h, "#a7f3d0", 6, 90);
    }
  }

  function getPlayerBounds(p) {
    return { left: p.x, right: p.x + p.w, top: p.y, bottom: p.y + p.h };
  }

  function getSolenoidBounds(s) {
    return { left: s.x - s.w / 2, right: s.x + s.w / 2, top: s.y - s.h, bottom: s.y };
  }

  function isOverlappingSolenoid(p, s) {
    const pb = getPlayerBounds(p);
    const sb = getSolenoidBounds(s);
    const padX = 12;
    const padY = 8;
    return (
      pb.right >= sb.left - padX &&
      pb.left <= sb.right + padX &&
      pb.bottom >= sb.top - padY &&
      pb.top <= sb.bottom + padY
    );
  }

  function isOnBeat(phase) {
    return Math.abs(phase - 0.5) < 0.28;
  }

  function tryPulseSolenoid() {
    let closest = null;
    let bestDist = Infinity;
    const px = player.x + player.w / 2;
    for (const s of solenoids) {
      if (isOverlappingSolenoid(player, s)) {
        const dx = Math.abs(px - s.x);
        if (dx < bestDist) {
          bestDist = dx;
          closest = s;
        }
      }
    }

    if (!closest || closest.cooldown > 0) return;

    closest.plunger = 1;
    closest.cooldown = 0.22;

    const isTarget = closest.id === state.targetId;
    if (isTarget) {
      // Check rhythmic beat window using extracted state check
      const onBeat = isOnBeat(state.beatPhase);

      if (!onBeat) {
        // Mistimed pulse: pin springs back without advancing the sequence
        closest.springBack = 1;
        closest.plunger = 0;
        state.combo = 1;
        state.shake = 4;
        playTone(190, 0.16, "sawtooth", 0.06, 110);
        spawnParticles(closest.x, closest.y - 44, "#fb7185", 10, 130);
        showBanner("OFF BEAT — PIN SPRANG BACK!", 1.0);
        statusText.textContent = "Pulse the highlighted coil inside the green beat window.";
        updateHUD();
        return;
      }

      state.activations += 1;
      state.sequenceStep += 1;
      if (!state.firstHintDone) {
        state.firstHintDone = true;
      }
      state.combo = Math.min(8, state.combo + 1);
      const pts = 150 * state.combo;
      state.score += pts;
      state.runoffLevel = Math.max(0.05, state.runoffLevel - 0.12);
      closest.lockFlash = 1;
      closest.state = "completed";

      playTone(587, 0.14, "triangle", 0.09, 880);
      spawnParticles(closest.x, closest.y - 36, "#4ade80", 18, 180);

      // Every Nth activation reverses adjacent conveyor directions (Level 2 constraint)
      const activeConstraints = getActiveConstraints(state.level);
      if (state.activations % activeConstraints.reverseEveryN === 0) {
        for (const cid of closest.adj) {
          const conv = conveyors.find((c) => c.id === cid);
          if (conv) {
            conv.dir *= -1;
            conv.flash = 1;
            spawnParticles(conv.x + conv.w / 2, conv.y, "#38bdf8", 12, 160);
          }
        }
        state.shake = 7;
        showBanner("CONVEYORS REVERSED!", 1.35);
        playTone(220, 0.22, "sawtooth", 0.06, 130);
        statusText.textContent = "3rd pulse! Adjacent conveyors reversed direction!";
      } else {
        showBanner(`ON BEAT! +${pts}`, 0.9);
        statusText.textContent = `Pin-lock actuated! ${3 - (state.activations % 3)} pulse(s) until conveyor flip.`;
      }

      if (checkVictory(state)) {
        updateHUD();
        winLevel1();
        return;
      }

      if (state.sequenceStep % 4 === 0) {
        state.wave += 1;
        state.beatSpeed = Math.min(1.65, state.beatSpeed + 0.12);
      }

      pickNextTarget();
      updateHUD();
    } else {
      // Wrong solenoid penalty
      state.combo = 1;
      state.shake = 4;
      playTone(150, 0.16, "square", 0.05, 100);
      spawnParticles(closest.x, closest.y - 26, "#fb7185", 10, 120);
      showBanner(`WRONG LOCK! GO TO ${solenoids[state.targetId].label}`, 1.0);
      updateHUD();
    }
  }

  function spawnRunoff() {
    const cfg = LEVEL_CONFIGS[state.level];
    const maxBalls = cfg && cfg.tuning ? cfg.tuning.maxRunoffBalls : 6;
    if (state.floodBalls.length >= maxBalls) return;
    const baseSpeed = cfg && cfg.tuning ? cfg.tuning.runoffSpeedBase : 105;
    const side = Math.random() < 0.5 ? 0 : 1;
    const startX = side === 0 ? 35 : W - 35;
    const vx = (side === 0 ? 1 : -1) * (baseSpeed + state.wave * 14 + Math.random() * 28);
    state.floodBalls.push({
      x: startX,
      y: 120 + Math.floor(Math.random() * 3) * 96,
      vx,
      vy: 0,
      r: 13 + Math.random() * 5,
      life: 9,
    });
  }

  function damagePlayer(reason) {
    if (player.invuln > 0) return;
    state.hearts -= 1;
    state.combo = 1;
    player.invuln = 1.4;
    player.vy = -320;
    state.shake = 9;
    playTone(140, 0.25, "sawtooth", 0.08, 70);
    spawnParticles(player.x + player.w / 2, player.y + player.h / 2, "#38bdf8", 16, 170);
    statusText.textContent = reason;
    updateHUD();

    if (state.hearts <= 0) {
      endGame();
    }
  }

  function checkVictory(s) {
    if (s.gameOver || s.resultShown) return false;
    const allPinsActuated = s.sequenceStep >= s.goalSteps;
    const stillAlive = s.hearts > 0;
    const reversalDone = s.level < 2 || s.activations >= 3;
    return allPinsActuated && stillAlive && reversalDone;
  }

  function winLevel1() {
    if (state.resultShown) return;
    state.resultShown = true;
    state.running = false;
    state.gameOver = true;
    state.hudFrozen = true;
    clearHeldInput();
    playTone(523, 0.14, "triangle", 0.09, 659);
    playTone(659, 0.2, "triangle", 0.09, 784);
    const hasNext = Boolean(LEVEL_CONFIGS[state.level + 1]);
    overlayTitle.textContent = hasNext ? `Level ${state.level} Cleared!` : "All Sluices Cleared!";
    overlayDesc.innerHTML = hasNext
      ? `You actuated all <strong>${state.goalSteps}</strong> terrace-sluice pin-locks on the beat.<br/>` +
        `Score: <strong>${state.score}</strong> · Time: <strong>${state.elapsed.toFixed(1)}s</strong>.<br/>` +
        `Click <strong>Next Level</strong> for the multi-node monsoon surge!`
      : `You mastered both hillside paddy sluice stages!<br/>` +
        `Score: <strong>${state.score}</strong> · Time: <strong>${state.elapsed.toFixed(1)}s</strong>.<br/>` +
        `Press <strong>R</strong> or click <strong>Retry</strong> to replay Level ${state.level}.`;
    startBtn.textContent = hasNext ? "Retry" : "Play Again";
    if (nextBtn) nextBtn.hidden = !hasNext;
    overlay.classList.add("visible");
    statusText.textContent = hasNext
      ? `Level ${state.level} complete! Click Next Level or press R to replay.`
      : "Level 2 complete! Press R or click Retry to replay.";
  }

  function endGame(reason = "Overflowing monsoon runoff broke through your guard.") {
    if (state.resultShown) return;
    state.resultShown = true;
    updateHUD();
    state.running = false;
    state.gameOver = true;
    state.hudFrozen = true;
    clearHeldInput();
    overlayTitle.textContent = "Runoff Overflowed!";
    overlayDesc.innerHTML =
      `${reason}<br/>` +
      `Final score: <strong>${state.score}</strong> · Time: <strong>${state.elapsed.toFixed(1)}s</strong> · ` +
      `Pin-locks actuated: <strong>${state.activations}</strong>.<br/>Press <strong>R</strong> or click <strong>Retry</strong> to try again.`;
    startBtn.textContent = "Retry";
    overlay.classList.add("visible");
  }

  function getSolids() {
    return terraces.concat(conveyors);
  }

  function update(dt) {
    state.time += dt;

    // Update rain always for ambient life
    for (const r of rain) {
      r.x -= r.speed * 0.14 * dt;
      r.y += r.speed * dt;
      if (r.y > H) {
        r.y = -20;
        r.x = Math.random() * (W + 120);
      }
      if (r.x < -30) r.x += W + 60;
    }

    // Decay particles
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.life -= dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 420 * dt;
      if (p.life <= 0) particles.splice(i, 1);
    }

    // Animate conveyor scroll even on title screen
    for (const c of conveyors) {
      c.scroll += c.dir * CONVEYOR_SPEED * dt;
      if (c.flash > 0) c.flash = Math.max(0, c.flash - dt * 2.5);
    }

    if (state.shake > 0) state.shake = Math.max(0, state.shake - dt * 28);
    if (state.bannerTimer > 0) state.bannerTimer = Math.max(0, state.bannerTimer - dt);

    if (!state.running) return;

    // Update elapsed time and compact HUD readout from live game state
    state.elapsed += dt;
    if (timeVal && !state.hudFrozen) {
      timeVal.textContent = `${state.elapsed.toFixed(1)}s`;
    }

    // Beat cycle
    state.beatPhase += dt * state.beatSpeed;
    if (state.beatPhase >= 1) {
      state.beatPhase -= 1;
      state.runoffLevel = Math.min(1, state.runoffLevel + 0.032 + state.wave * 0.004);
    }

    // Solenoid animations & state decay
    for (const s of solenoids) {
      if (s.plunger > 0) s.plunger = Math.max(0, s.plunger - dt * 5);
      if (s.springBack > 0) s.springBack = Math.max(0, s.springBack - dt * 3.2);
      if (s.lockFlash > 0) {
        s.lockFlash = Math.max(0, s.lockFlash - dt * 0.85);
        if (s.lockFlash === 0 && s.state === "completed") {
          s.state = s.id === state.targetId ? "selected" : "idle";
        }
      }
      if (s.cooldown > 0) s.cooldown = Math.max(0, s.cooldown - dt);
    }

    // Horizontal input
    const left = keys.ArrowLeft || keys.KeyA;
    const right = keys.ArrowRight || keys.KeyD;
    let moveX = 0;
    if (left) { moveX -= 1; player.facing = -1; }
    if (right) { moveX += 1; player.facing = 1; }

    player.vx = moveX * MOVE_SPEED;

    // Apply conveyor push if standing on one
    let standingConveyor = null;
    if (player.onGround) {
      const px = player.x + player.w / 2;
      const py = player.y + player.h;
      for (const c of conveyors) {
        if (Math.abs(py - c.y) < 6 && px >= c.x && px <= c.x + c.w) {
          standingConveyor = c;
          break;
        }
      }
    }
    if (standingConveyor) {
      player.vx += standingConveyor.dir * CONVEYOR_SPEED * 0.85;
    }

    // Move & collide X
    player.x += player.vx * dt;
    if (player.x < 8) player.x = 8;
    if (player.x + player.w > W - 8) player.x = W - 8 - player.w;

    // Gravity & Y
    const prevBottom = player.y + player.h;
    player.vy += GRAVITY * dt;
    player.y += player.vy * dt;

    let grounded = false;
    if (player.vy >= 0) {
      const solids = getSolids();
      for (const s of solids) {
        const overlapsX = player.x + player.w > s.x + 2 && player.x < s.x + s.w - 2;
        const crossedTop = prevBottom <= s.y + 8 && player.y + player.h >= s.y;
        if (overlapsX && crossedTop) {
          player.y = s.y - player.h;
          player.vy = 0;
          grounded = true;
          break;
        }
      }
    }

    if (grounded) {
      player.onGround = true;
      player.coyote = 0.1;
    } else {
      player.onGround = false;
      player.coyote = Math.max(0, player.coyote - dt);
    }

    if (player.invuln > 0) player.invuln = Math.max(0, player.invuln - dt);

    if (pulseQueued) {
      pulseQueued = false;
      tryPulseSolenoid();
    }

    // Level 2 runoff hazard cycle: recovery -> warning -> active -> recovery
    const activeConstraints = getActiveConstraints(state.level);
    if (activeConstraints.runoffEnabled && !state.starterStage) {
      const h = state.hazard;
      h.timer -= dt;
      if (h.timer <= 0) {
        if (h.phase === "recovery") {
          h.phase = "warning";
          h.timer = h.warningDur;
          playTone(330, 0.14, "square", 0.04, 260);
          showBanner("RUNOFF WARNING!", 1.2);
        } else if (h.phase === "warning") {
          h.phase = "active";
          h.timer = h.activeDur;
          spawnRunoff();
        } else {
          h.phase = "recovery";
          h.timer = h.recoveryDur;
        }
      }
      if (h.phase === "active") {
        state.runoffTimer -= dt;
        if (state.runoffTimer <= 0) {
          spawnRunoff();
          state.runoffTimer = Math.max(0.85, activeConstraints.runoffInterval - state.wave * 0.12);
        }
      }
    }

    // Update runoff surges
    for (let i = state.floodBalls.length - 1; i >= 0; i--) {
      const b = state.floodBalls[i];
      b.life -= dt;
      b.vy += GRAVITY * 0.72 * dt;
      b.x += b.vx * dt;
      b.y += b.vy * dt;

      // Bounce off terraces & floor
      for (const t of terraces) {
        if (b.x > t.x && b.x < t.x + t.w && b.y + b.r >= t.y && b.y - b.r < t.y + 12 && b.vy > 0) {
          b.y = t.y - b.r;
          b.vy = -210;
        }
      }

      // Hit player?
      const cx = player.x + player.w / 2;
      const cy = player.y + player.h / 2;
      const dist = Math.hypot(cx - b.x, cy - b.y);
      if (dist < b.r + 14) {
        state.floodBalls.splice(i, 1);
        damagePlayer("Hit by overflowing monsoon runoff!");
        continue;
      }

      if (b.life <= 0 || b.x < -50 || b.x > W + 50 || b.y > H + 50) {
        state.floodBalls.splice(i, 1);
      }
    }

    // Bottom flood surge damage if runoffLevel hits full
    if (state.runoffLevel >= 1) {
      state.runoffLevel = 0.55;
      if (player.y + player.h > 465) {
        damagePlayer("Valley floor flooded! Climb the terraces!");
      }
    }
  }

  function drawBackground() {
    // Low-contrast misty monsoon sky so foreground objects pop clearly
    const sky = ctx.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, "#102124");
    sky.addColorStop(0.45, "#193536");
    sky.addColorStop(1, "#122624");
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, W, H);

    // Soft monsoon cloud bands
    ctx.fillStyle = "rgba(180, 215, 218, 0.06)";
    ctx.beginPath();
    ctx.ellipse(210, 82, 220, 34, 0, 0, Math.PI * 2);
    ctx.ellipse(690, 68, 250, 38, 0, 0, Math.PI * 2);
    ctx.ellipse(480, 118, 190, 24, 0, 0, Math.PI * 2);
    ctx.fill();

    // Distant stone aqueduct silhouette (low contrast)
    ctx.fillStyle = "rgba(22, 46, 44, 0.65)";
    ctx.fillRect(0, 150, W, 18);
    for (let x = 36; x < W; x += 120) {
      ctx.fillRect(x, 168, 22, 160);
    }

    // Muted terraced paddy hills with subtle calm water shimmer
    const hills = [
      { y: 192, color: "rgba(24, 56, 50, 0.58)", sheen: "rgba(130, 200, 195, 0.08)", amp: 14 },
      { y: 278, color: "rgba(20, 48, 42, 0.68)", sheen: "rgba(130, 200, 195, 0.07)", amp: 12 },
      { y: 368, color: "rgba(16, 40, 35, 0.78)", sheen: "rgba(130, 200, 195, 0.06)", amp: 10 },
    ];
    for (const h of hills) {
      ctx.fillStyle = h.color;
      ctx.beginPath();
      ctx.moveTo(0, H);
      for (let x = 0; x <= W; x += 60) {
        ctx.lineTo(x, h.y + Math.sin(x * 0.008 + h.y) * h.amp);
      }
      ctx.lineTo(W, H);
      ctx.closePath();
      ctx.fill();

      // Subtle paddy water reflection strip
      ctx.fillStyle = h.sheen;
      ctx.fillRect(0, h.y + 8, W, 10);
    }

    // Subtle atmospheric rain behind playable objects
    ctx.strokeStyle = "rgba(160, 215, 232, 0.16)";
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    for (const r of rain) {
      ctx.moveTo(r.x, r.y);
      ctx.lineTo(r.x - r.len * 0.14, r.y + r.len);
    }
    ctx.stroke();

    // Soft mist band to further separate background from usable foreground
    const mist = ctx.createLinearGradient(0, 160, 0, H);
    mist.addColorStop(0, "rgba(195, 228, 224, 0.05)");
    mist.addColorStop(1, "rgba(195, 228, 224, 0)");
    ctx.fillStyle = mist;
    ctx.fillRect(0, 160, W, H - 160);
  }

  function drawTerraces() {
    for (const t of terraces) {
      // Stone wall body
      ctx.fillStyle = "#2b3b37";
      ctx.fillRect(t.x, t.y, t.w, t.h);

      // Emerald paddy grass lip
      ctx.fillStyle = t.kind === "floor" ? "#1e5c45" : "#2e8b57";
      ctx.fillRect(t.x, t.y, t.w, 6);

      // Highlight edge
      ctx.fillStyle = "rgba(255,255,255,0.12)";
      ctx.fillRect(t.x, t.y, t.w, 2);

      // Stone joints
      ctx.strokeStyle = "rgba(0,0,0,0.28)";
      ctx.lineWidth = 1;
      for (let x = t.x + 32; x < t.x + t.w; x += 32) {
        ctx.beginPath();
        ctx.moveTo(x, t.y + 6);
        ctx.lineTo(x, t.y + t.h);
        ctx.stroke();
      }
    }
  }

  function drawConveyors() {
    for (const c of conveyors) {
      ctx.save();
      ctx.fillStyle = c.flash > 0 ? "#1f6f8b" : "#3a2f26";
      ctx.fillRect(c.x, c.y, c.w, c.h);

      // Border rails
      ctx.strokeStyle = c.flash > 0 ? "#7dd3fc" : "#b8894c";
      ctx.lineWidth = 2;
      ctx.strokeRect(c.x, c.y, c.w, c.h);

      // Moving chevrons showing direction
      ctx.beginPath();
      ctx.rect(c.x + 2, c.y + 2, c.w - 4, c.h - 4);
      ctx.clip();

      const spacing = 28;
      const offset = ((c.scroll % spacing) + spacing) % spacing;
      ctx.strokeStyle = c.flash > 0 ? "#e0f2fe" : "#f5b942";
      ctx.lineWidth = 2.2;
      for (let x = c.x - spacing + offset; x < c.x + c.w + spacing; x += spacing) {
        const midY = c.y + c.h / 2;
        const tip = c.dir > 0 ? 6 : -6;
        ctx.beginPath();
        ctx.moveTo(x - tip, midY - 4);
        ctx.lineTo(x + tip, midY);
        ctx.lineTo(x - tip, midY + 4);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  function drawSolenoids() {
    for (const s of solenoids) {
      const isSelected = s.state === "selected";
      const isCompleted = s.state === "completed";
      const baseX = s.x;
      const baseY = s.y;

      // Distinct aura for selected (amber/jade pulse) vs completed (steady emerald lock)
      if (isSelected) {
        const pulse = 0.5 + 0.5 * Math.sin(state.time * 8);
        const grad = ctx.createRadialGradient(baseX, baseY - 28, 6, baseX, baseY - 28, 52 + pulse * 10);
        grad.addColorStop(0, "rgba(245, 185, 66, 0.50)");
        grad.addColorStop(1, "rgba(245, 185, 66, 0)");
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(baseX, baseY - 28, 58, 0, Math.PI * 2);
        ctx.fill();
      } else if (isCompleted) {
        const grad = ctx.createRadialGradient(baseX, baseY - 28, 6, baseX, baseY - 28, 44);
        grad.addColorStop(0, "rgba(74, 222, 128, 0.55)");
        grad.addColorStop(1, "rgba(74, 222, 128, 0)");
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(baseX, baseY - 28, 48, 0, Math.PI * 2);
        ctx.fill();
      }

      // Base pad
      ctx.fillStyle = isCompleted ? "#14532d" : "#1f2e2b";
      ctx.fillRect(baseX - 24, baseY - 6, 48, 6);

      // Solenoid coil housing (distinct idle / selected / completed colors)
      ctx.fillStyle = isCompleted ? "#16a34a" : isSelected ? "#d97706" : "#6b4b32";
      ctx.fillRect(baseX - 15, baseY - 42, 30, 36);
      ctx.strokeStyle = isCompleted ? "#bbf7d0" : isSelected ? "#fde68a" : "#443020";
      ctx.lineWidth = 2;
      for (let wy = baseY - 36; wy <= baseY - 12; wy += 6) {
        ctx.beginPath();
        ctx.moveTo(baseX - 15, wy);
        ctx.lineTo(baseX + 15, wy);
        ctx.stroke();
      }

      // Magnetic plunger rod (snaps down when pulsed; rebounds upward on mistimed spring-back)
      const rebound = (!prefersReducedMotion && s.springBack > 0)
        ? -Math.sin(s.springBack * Math.PI * 3) * 10 - s.springBack * 6
        : 0;
      const plungerDrop = (isCompleted ? 14 : s.plunger * 14) + rebound;
      ctx.fillStyle = s.springBack > 0 ? "#fb7185" : isCompleted ? "#4ade80" : isSelected ? "#f8fafc" : "#94a3b8";
      ctx.fillRect(baseX - 6, baseY - 58 + plungerDrop, 12, 20);
      ctx.fillStyle = s.springBack > 0 ? "#fda4af" : isCompleted ? "#86efac" : isSelected ? "#f5b942" : "#64748b";
      ctx.fillRect(baseX - 11, baseY - 62 + plungerDrop, 22, 7);

      // Clear success outline (emerald) & distinct invalid-action cue (dashed coral)
      if (isCompleted) {
        ctx.strokeStyle = "#4ade80";
        ctx.lineWidth = 3;
        ctx.strokeRect(baseX - 20, baseY - 46, 40, 44);
      } else if (s.springBack > 0) {
        ctx.save();
        ctx.setLineDash([4, 3]);
        ctx.strokeStyle = "#fb7185";
        ctx.lineWidth = 2.5;
        ctx.strokeRect(baseX - 20, baseY - 46, 40, 44);
        ctx.restore();
        ctx.fillStyle = "#fb7185";
        ctx.font = "bold 14px Segoe UI, sans-serif";
        ctx.textAlign = "center";
        ctx.fillText("×", baseX, baseY - 82);
      }

      // Label + state glyph
      ctx.fillStyle = isCompleted ? "#86efac" : isSelected ? "#fef08a" : "#cbd5e1";
      ctx.font = "bold 12px Segoe UI, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(isCompleted ? `${s.label} ✓` : s.label, baseX, baseY - 70);

      // Rhythmic beat ring for selected solenoid
      if (isSelected && state.running) {
        const ringR = 20 + (1 - Math.abs(state.beatPhase - 0.5) * 2) * 24;
        const onBeat = Math.abs(state.beatPhase - 0.5) < 0.26;
        ctx.strokeStyle = onBeat ? "#4ade80" : "rgba(245, 185, 66, 0.7)";
        ctx.lineWidth = onBeat ? 3 : 2;
        ctx.beginPath();
        ctx.arc(baseX, baseY - 30, ringR, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
  }

  function drawRunoff() {
    // Level 2 visible warning / active / recovery band across the sluice stage
    if (!state.starterStage) {
      const h = state.hazard;
      if (h.phase === "warning") {
        const blink = 0.25 + 0.2 * Math.sin(state.time * 16);
        ctx.fillStyle = `rgba(245, 185, 66, ${blink})`;
        ctx.fillRect(0, 128, W, 22);
        ctx.fillStyle = "#fef08a";
        ctx.font = "bold 12px Segoe UI, sans-serif";
        ctx.textAlign = "center";
        ctx.fillText("⚠ RUNOFF SURGE WARNING — REPOSITION!", W / 2, 143);
      } else if (h.phase === "active") {
        ctx.fillStyle = "rgba(56, 189, 248, 0.28)";
        ctx.fillRect(0, 128, W, 22);
        ctx.fillStyle = "#e0f2fe";
        ctx.font = "bold 12px Segoe UI, sans-serif";
        ctx.textAlign = "center";
        ctx.fillText("RUNOFF SURGE ACTIVE", W / 2, 143);
      } else {
        ctx.fillStyle = "rgba(74, 222, 128, 0.14)";
        ctx.fillRect(0, 128, W, 18);
        ctx.fillStyle = "#bbf7d0";
        ctx.font = "bold 11px Segoe UI, sans-serif";
        ctx.textAlign = "center";
        ctx.fillText("RECOVERY WINDOW", W / 2, 141);
      }
    }

    // Rising monsoon water on valley floor
    const waterH = 12 + state.runoffLevel * 44;
    const waterY = H - waterH;
    ctx.fillStyle = "rgba(56, 189, 248, 0.36)";
    ctx.beginPath();
    ctx.moveTo(0, H);
    for (let x = 0; x <= W; x += 24) {
      ctx.lineTo(x, waterY + Math.sin(x * 0.04 + state.time * 5) * 4);
    }
    ctx.lineTo(W, H);
    ctx.closePath();
    ctx.fill();

    // Runoff surge balls
    for (const b of state.floodBalls) {
      const grad = ctx.createRadialGradient(b.x - 4, b.y - 4, 2, b.x, b.y, b.r);
      grad.addColorStop(0, "#e0f2fe");
      grad.addColorStop(0.6, "#38bdf8");
      grad.addColorStop(1, "rgba(14, 116, 144, 0.85)");
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawPlayer() {
    if (player.invuln > 0 && Math.floor(player.invuln * 14) % 2 === 0) return;

    const x = player.x;
    const y = player.y;

    // Rain cloak body
    ctx.fillStyle = "#f5b942";
    ctx.beginPath();
    ctx.roundRect(x + 2, y + 12, player.w - 4, player.h - 12, 6);
    ctx.fill();

    // Head
    ctx.fillStyle = "#fde6c4";
    ctx.beginPath();
    ctx.arc(x + player.w / 2, y + 11, 9, 0, Math.PI * 2);
    ctx.fill();

    // Conical paddy hat
    ctx.fillStyle = "#d9b37c";
    ctx.beginPath();
    ctx.moveTo(x - 5, y + 9);
    ctx.lineTo(x + player.w / 2, y - 5);
    ctx.lineTo(x + player.w + 5, y + 9);
    ctx.closePath();
    ctx.fill();

    // Eyes
    ctx.fillStyle = "#1c1917";
    const eyeOffset = player.facing * 3;
    ctx.fillRect(x + player.w / 2 + eyeOffset - 1.5, y + 10, 3, 3);
  }

  function drawBeatBar() {
    const barW = 260;
    const barH = 10;
    const bx = (W - barW) / 2;
    const by = 18;

    ctx.fillStyle = "rgba(8, 17, 15, 0.72)";
    ctx.fillRect(bx, by, barW, barH);
    ctx.strokeStyle = "#355e53";
    ctx.lineWidth = 1.5;
    ctx.strokeRect(bx, by, barW, barH);

    // Sweet spot zone
    ctx.fillStyle = "rgba(74, 222, 128, 0.35)";
    ctx.fillRect(bx + barW * 0.24, by + 1, barW * 0.52, barH - 2);

    // Moving beat cursor
    const cx = bx + state.beatPhase * barW;
    ctx.fillStyle = "#f5b942";
    ctx.fillRect(cx - 3, by - 3, 6, barH + 6);

    ctx.fillStyle = "#93b3a8";
    ctx.font = "bold 10px Segoe UI, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("RHYTHMIC PULSE WINDOW", W / 2, by + 23);
  }

  function drawParticles() {
    for (const p of particles) {
      ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  function drawBanner() {
    if (state.bannerTimer <= 0 || !state.bannerText) return;
    ctx.save();
    ctx.globalAlpha = Math.min(1, state.bannerTimer * 2);
    ctx.font = "bold 22px Segoe UI, sans-serif";
    ctx.textAlign = "center";
    ctx.fillStyle = "#081512";
    ctx.fillText(state.bannerText, W / 2 + 2, 76 + 2);
    ctx.fillStyle = "#4ade80";
    ctx.fillText(state.bannerText, W / 2, 76);
    ctx.restore();
  }

  function drawFirstHint() {
    if (!state.running || state.firstHintDone) return;
    const s = solenoids[state.targetId];
    if (!s) return;

    const bob = Math.sin(state.time * 5) * 5;
    const x = s.x;
    const y = s.y - 114 + bob;

    ctx.save();
    // Pill badge
    const label = "Press E / ↓ or click";
    ctx.font = "bold 12px Segoe UI, sans-serif";
    const padX = 10;
    const w = ctx.measureText(label).width + padX * 2;
    const h = 24;

    ctx.fillStyle = "rgba(8, 17, 15, 0.88)";
    ctx.strokeStyle = "#4ade80";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(x - w / 2, y - h / 2, w, h, 8);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = "#ecfdf5";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(label, x, y);

    // Small downward arrow
    ctx.fillStyle = "#4ade80";
    ctx.beginPath();
    ctx.moveTo(x - 6, y + h / 2);
    ctx.lineTo(x + 6, y + h / 2);
    ctx.lineTo(x, y + h / 2 + 8);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  function render() {
    ctx.save();
    if (state.shake > 0 && !prefersReducedMotion) {
      const sx = (Math.random() - 0.5) * state.shake;
      const sy = (Math.random() - 0.5) * state.shake;
      ctx.translate(sx, sy);
    }

    drawBackground();
    drawTerraces();
    drawConveyors();
    drawSolenoids();
    drawRunoff();
    drawPlayer();
    drawParticles();
    drawFirstHint();
    drawBeatBar();
    drawBanner();

    ctx.restore();
  }

  // Single requestAnimationFrame loop
  let lastTime = performance.now();
  function loop(now) {
    const dt = Math.min(0.05, (now - lastTime) / 1000);
    lastTime = now;

    update(dt);
    render();
    requestAnimationFrame(loop);
  }

  startBtn.addEventListener("click", () => {
    ensureAudio();
    overlay.classList.remove("visible");
    const targetLevel = startBtn.textContent === "Play Again" ? 1 : state.level;
    resetGame(targetLevel);
  });

  if (nextBtn) {
    nextBtn.addEventListener("click", () => {
      ensureAudio();
      overlay.classList.remove("visible");
      resetGame(state.level + 1);
    });
  }

  if (muteBtn) {
    muteBtn.addEventListener("click", () => {
      audioMuted = !audioMuted;
      muteBtn.textContent = audioMuted ? "Muted" : "SFX On";
      muteBtn.setAttribute("aria-pressed", String(audioMuted));
      if (!audioMuted) ensureAudio();
    });
  }

  retryBtn.addEventListener("click", () => {
    ensureAudio();
    overlay.classList.remove("visible");
    resetGame(state.level);
  });

  // Expose logical canvas metrics & interaction helpers for verification
  window.__G1701__ = {
    W,
    H,
    mapPointerToLogical,
    pointer,
    getPlayerBounds,
    getSolenoidBounds,
    isOverlappingSolenoid,
    isOnBeat,
  };

  // Initialize first frame and start loop
  updateHUD();
  requestAnimationFrame(loop);
})();
