(() => {
  'use strict';

  // Logical game dimensions
  const GAME_WIDTH = 960;
  const GAME_HEIGHT = 540;

  const canvas = document.getElementById('gameCanvas');
  const ctx = canvas.getContext('2d');

  // Configure canvas resolution and high-DPI scaling
  function configureCanvas() {
    const dpr = window.devicePixelRatio || 1;
    canvas.width = GAME_WIDTH * dpr;
    canvas.height = GAME_HEIGHT * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  // Fit canvas cleanly within the viewport while preserving aspect ratio
  function resizeDisplay() {
    const scale = Math.min(
      (window.innerWidth - 32) / GAME_WIDTH,
      (window.innerHeight - 32) / GAME_HEIGHT
    );
    canvas.style.width = `${Math.floor(GAME_WIDTH * scale)}px`;
    canvas.style.height = `${Math.floor(GAME_HEIGHT * scale)}px`;
  }

  // Keyboard input state
  const keys = {
    up: false,
    down: false,
    left: false,
    right: false,
  };

  // Lightweight Web Audio API synthesizer (no external assets needed)
  const audio = {
    ctx: null,
    muted: false,
    bgGain: null,
    started: false,
    ensure() {
      if (this.ctx) {
        if (this.ctx.state === 'suspended') this.ctx.resume();
        return;
      }
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.startAmbient();
    },
    startAmbient() {
      if (!this.ctx || this.started) return;
      this.started = true;
      const master = this.ctx.createGain();
      master.gain.value = this.muted ? 0 : 0.045;
      master.connect(this.ctx.destination);
      this.bgGain = master;

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 380;
      filter.connect(master);

      // Gentle Arctic ambient chord (C3, G3, D4)
      for (const freq of [130.81, 196.0, 293.66]) {
        const osc = this.ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.value = freq;
        osc.connect(filter);
        osc.start();
      }
    },
    toggleMute() {
      this.muted = !this.muted;
      if (this.bgGain) {
        this.bgGain.gain.value = this.muted ? 0 : 0.045;
      }
    },
    tone(freq, duration, type = 'sine', volume = 0.08, slideTo = null) {
      if (this.muted || !this.ctx) return;
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);
      if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, now + duration);
      gain.gain.setValueAtTime(volume, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + duration);
    },
    dash() {
      this.ensure();
      this.tone(240, 0.16, 'triangle', 0.09, 520);
    },
    collect(aligned) {
      this.ensure();
      this.tone(aligned ? 660 : 520, 0.14, 'sine', 0.08, aligned ? 990 : 720);
      if (aligned) {
        setTimeout(() => this.tone(880, 0.16, 'sine', 0.06, 1180), 55);
      }
    },
    doorOpen() {
      this.ensure();
      this.tone(330, 0.18, 'triangle', 0.09, 440);
      setTimeout(() => this.tone(554, 0.28, 'sine', 0.08, 660), 110);
    },
    hit() {
      this.ensure();
      this.tone(150, 0.22, 'sawtooth', 0.07, 65);
    },
    win() {
      this.ensure();
      this.tone(523.25, 0.16, 'sine', 0.08);
      setTimeout(() => this.tone(659.25, 0.16, 'sine', 0.08), 110);
      setTimeout(() => this.tone(783.99, 0.3, 'sine', 0.09), 220);
    },
    lose() {
      this.ensure();
      this.tone(280, 0.25, 'triangle', 0.08, 120);
    },
  };

  function handleKeyChange(event, isDown) {
    if (isDown) {
      audio.ensure();
    }
    switch (event.code) {
      case 'KeyW':
      case 'ArrowUp':
        keys.up = isDown;
        event.preventDefault();
        break;
      case 'KeyS':
      case 'ArrowDown':
        keys.down = isDown;
        event.preventDefault();
        break;
      case 'KeyA':
      case 'ArrowLeft':
        keys.left = isDown;
        event.preventDefault();
        break;
      case 'KeyD':
      case 'ArrowRight':
        keys.right = isDown;
        event.preventDefault();
        break;
      case 'Space':
      case 'ShiftLeft':
      case 'ShiftRight':
        if (isDown) {
          tryDash();
        }
        event.preventDefault();
        break;
      case 'KeyR':
        if (isDown && (state.mode === 'won' || state.mode === 'lost')) {
          startLevel(state.level.number);
          state.mode = 'playing';
        }
        break;
      case 'Enter':
        if (isDown) {
          if (state.mode === 'menu') {
            startLevel(1);
            state.mode = 'playing';
          } else if (state.mode === 'won' && state.level.number === 1) {
            startLevel(2);
            state.mode = 'playing';
          }
        }
        break;
      case 'KeyP':
      case 'Escape':
        if (isDown) {
          if (state.mode === 'playing') {
            state.mode = 'paused';
          } else if (state.mode === 'paused') {
            state.mode = 'playing';
          }
        }
        event.preventDefault();
        break;
      case 'KeyM':
        if (isDown) {
          audio.toggleMute();
        }
        break;
      default:
        break;
    }
  }

  // Playable fjord bounds for the player
  const PLAY_BOUNDS = {
    minX: 28,
    maxX: GAME_WIDTH - 28,
    minY: 298,
    maxY: GAME_HEIGHT - 32,
  };

  // Game state
  const state = {
    elapsed: 0,
    fps: 0,
    lastTime: 0,
    player: {
      x: GAME_WIDTH / 2,
      y: 430,
      vx: 0,
      vy: 0,
      radius: 18,
      maxSpeed: 240,
      accel: 1450,
      friction: 10,
      facingX: 0,
      facingY: -1,
      dash: {
        activeTimer: 0,
        cooldownTimer: 0,
        duration: 0.18,
        cooldown: 1.4,
        speed: 620,
        cost: 16,
        dirX: 0,
        dirY: -1,
      },
      trail: [],
    },
    snowflakes: Array.from({ length: 75 }, () => ({
      x: Math.random() * GAME_WIDTH,
      y: Math.random() * GAME_HEIGHT,
      r: 1 + Math.random() * 2.2,
      speedY: 18 + Math.random() * 34,
      speedX: -12 + Math.random() * 24,
      phase: Math.random() * Math.PI * 2,
      alpha: 0.35 + Math.random() * 0.55,
    })),
    iceFloes: [
      { x: 340, y: 392, w: 92, h: 20, bobPhase: 0.4 },
      { x: 530, y: 418, w: 118, h: 24, bobPhase: 2.1 },
      { x: 430, y: 356, w: 68, h: 14, bobPhase: 4.0 },
    ],
    thermalVents: [
      { x: 255, y: 452, strength: 1.0, radius: 170, phase: 0.3 },
      { x: 480, y: 342, strength: 0.85, radius: 145, phase: 1.9 },
      { x: 710, y: 446, strength: 0.95, radius: 165, phase: 3.4 },
    ],
    thermopile: {
      gradX: 0,
      gradY: -1,
      heatLevel: 0,
      alignment: 0,
      status: 'MISALIGNED',
    },
    embers: [],
    emberSpawnTimer: 0.4,
    heatCollected: 0,
    embersHarvested: 0,
    particles: [],
    floatingTexts: [],
    collectFlash: 0,
    doors: [
      {
        id: 'west',
        label: 'WEST AUX',
        x: 68,
        y: 356,
        w: 44,
        h: 64,
        requiredEnergy: 50,
        isOpen: false,
        openProgress: 0,
      },
      {
        id: 'east',
        label: 'EAST AUX',
        x: GAME_WIDTH - 112,
        y: 356,
        w: 44,
        h: 64,
        requiredEnergy: 100,
        isOpen: false,
        openProgress: 0,
      },
    ],
    batteries: {
      thermal: { label: 'THERMAL CELL', level: 82, max: 100, color: '#fb923c' },
      aux: { label: 'AUX CELL', level: 55, max: 100, color: '#38bdf8' },
    },
    level: {
      number: 1,
      name: 'LEVEL 1: FIRST THAW',
      alignedOnce: false,
      completed: false,
    },
    icebergs: [],
    hitCooldown: 0,
    mode: 'menu',
  };

  function tryDash() {
    const p = state.player;
    const d = p.dash;
    const thermal = state.batteries.thermal;

    if (d.activeTimer > 0 || d.cooldownTimer > 0) {
      return;
    }

    if (thermal.level < d.cost) {
      state.floatingTexts.push({
        x: p.x,
        y: p.y - 24,
        text: 'LOW POWER',
        color: '#fb7185',
        life: 0.65,
        maxLife: 0.65,
      });
      return;
    }

    // Consume thermal battery energy
    thermal.level = Math.max(0, thermal.level - d.cost);

    // Dash along current input direction, or facing direction if idle
    let moveX = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
    let moveY = (keys.down ? 1 : 0) - (keys.up ? 1 : 0);
    if (moveX !== 0 || moveY !== 0) {
      const len = Math.hypot(moveX, moveY);
      d.dirX = moveX / len;
      d.dirY = moveY / len;
      p.facingX = d.dirX;
      p.facingY = d.dirY;
    } else {
      d.dirX = p.facingX;
      d.dirY = p.facingY;
    }

    d.activeTimer = d.duration;
    d.cooldownTimer = d.cooldown;
    audio.dash();

    // Small dash burst ring feedback
    state.particles.push({
      x: p.x,
      y: p.y,
      ring: true,
      r: 10,
      maxR: 36,
      life: 0.28,
      maxLife: 0.28,
      color: '#fef08a',
    });
  }

  function updatePlayer(dt) {
    const p = state.player;
    const d = p.dash;

    if (d.cooldownTimer > 0) {
      d.cooldownTimer = Math.max(0, d.cooldownTimer - dt);
    }

    // Fade dash afterimage trail
    for (let i = p.trail.length - 1; i >= 0; i--) {
      p.trail[i].life -= dt;
      if (p.trail[i].life <= 0) {
        p.trail.splice(i, 1);
      }
    }

    if (d.activeTimer > 0) {
      d.activeTimer = Math.max(0, d.activeTimer - dt);
      p.vx = d.dirX * d.speed;
      p.vy = d.dirY * d.speed;
      p.trail.push({ x: p.x, y: p.y, life: 0.22, maxLife: 0.22 });
    } else {
      let moveX = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
      let moveY = (keys.down ? 1 : 0) - (keys.up ? 1 : 0);

      // Normalize diagonal input so movement speed is consistent
      if (moveX !== 0 || moveY !== 0) {
        const length = Math.hypot(moveX, moveY);
        moveX /= length;
        moveY /= length;
        p.vx += moveX * p.accel * dt;
        p.vy += moveY * p.accel * dt;
        p.facingX = moveX;
        p.facingY = moveY;
      } else {
        // Smooth damping when no keys are pressed
        const damp = Math.exp(-p.friction * dt);
        p.vx *= damp;
        p.vy *= damp;
        if (Math.hypot(p.vx, p.vy) < 2) {
          p.vx = 0;
          p.vy = 0;
        }
      }

      // Clamp to max speed
      const speed = Math.hypot(p.vx, p.vy);
      if (speed > p.maxSpeed) {
        const scale = p.maxSpeed / speed;
        p.vx *= scale;
        p.vy *= scale;
      }
    }

    // Apply velocity
    p.x += p.vx * dt;
    p.y += p.vy * dt;

    resolveCollisions();
  }

  function resolveCollisions() {
    const p = state.player;
    const r = p.radius;

    // Outer playable fjord boundary clamping (accounting for player radius)
    if (p.x - r < PLAY_BOUNDS.minX) {
      p.x = PLAY_BOUNDS.minX + r;
      if (p.vx < 0) p.vx = 0;
    } else if (p.x + r > PLAY_BOUNDS.maxX) {
      p.x = PLAY_BOUNDS.maxX - r;
      if (p.vx > 0) p.vx = 0;
    }

    if (p.y - r < PLAY_BOUNDS.minY) {
      p.y = PLAY_BOUNDS.minY + r;
      if (p.vy < 0) p.vy = 0;
    } else if (p.y + r > PLAY_BOUNDS.maxY) {
      p.y = PLAY_BOUNDS.maxY - r;
      if (p.vy > 0) p.vy = 0;
    }

    // Solid collision against closed auxiliary doors (circle vs AABB)
    for (const door of state.doors) {
      if (door.isOpen) continue;

      const closestX = Math.max(door.x, Math.min(p.x, door.x + door.w));
      const closestY = Math.max(door.y, Math.min(p.y, door.y + door.h));
      const dx = p.x - closestX;
      const dy = p.y - closestY;
      const distSq = dx * dx + dy * dy;

      if (distSq < r * r) {
        const dist = Math.sqrt(distSq);
        if (dist > 0.0001) {
          const overlap = r - dist;
          const nx = dx / dist;
          const ny = dy / dist;
          p.x += nx * overlap;
          p.y += ny * overlap;

          // Remove velocity component pushing into the closed door
          const vn = p.vx * nx + p.vy * ny;
          if (vn < 0) {
            p.vx -= vn * nx;
            p.vy -= vn * ny;
          }
        } else {
          // Fallback if center is exactly inside the door box
          p.x = door.id === 'west' ? door.x + door.w + r : door.x - r;
          p.vx = 0;
        }
      }
    }

    // Keep player inside the snow-bank channel (angled lower left & right shorelines)
    const bankSlopeLeft = 22 + Math.max(0, (p.y - 385) * 0.85);
    const bankSlopeRight = GAME_WIDTH - 22 - Math.max(0, (p.y - 385) * 0.85);
    if (p.x - r < bankSlopeLeft) {
      p.x = bankSlopeLeft + r;
      if (p.vx < 0) p.vx = 0;
    } else if (p.x + r > bankSlopeRight) {
      p.x = bankSlopeRight - r;
      if (p.vx > 0) p.vx = 0;
    }
  }

  function updateThermopile() {
    const p = state.player;
    const tp = state.thermopile;

    // Accumulate heat level and heat-gradient vector from all geothermal vents
    let totalHeat = 0;
    let gx = 0;
    let gy = 0;

    for (const vent of state.thermalVents) {
      const dx = vent.x - p.x;
      const dy = vent.y - p.y;
      const dist = Math.hypot(dx, dy);
      const safeDist = Math.max(dist, 12);

      // Smooth radial thermal contribution
      const normDist = dist / vent.radius;
      const heat = vent.strength * Math.exp(-normDist * normDist * 1.4);
      totalHeat += heat;

      // Gradient points toward increasing temperature
      const weight = heat / safeDist;
      gx += dx * weight;
      gy += dy * weight;
    }

    const gradMag = Math.hypot(gx, gy);
    if (gradMag > 0.0001) {
      tp.gradX = gx / gradMag;
      tp.gradY = gy / gradMag;
    }

    tp.heatLevel = Math.min(1, totalHeat);

    // Alignment between player's facing direction and heat-gradient vector
    const dot = p.facingX * tp.gradX + p.facingY * tp.gradY;
    tp.alignment = Math.round(((dot + 1) / 2) * 100);

    if (tp.alignment >= 85) {
      tp.status = 'ALIGNED';
    } else if (tp.alignment >= 50) {
      tp.status = 'TUNING';
    } else {
      tp.status = 'MISALIGNED';
    }
  }

  function spawnEmber() {
    const vent =
      state.thermalVents[Math.floor(Math.random() * state.thermalVents.length)];
    const angle = Math.random() * Math.PI * 2;
    const dist = 16 + Math.random() * 58;
    const x = Math.max(
      PLAY_BOUNDS.minX + 16,
      Math.min(PLAY_BOUNDS.maxX - 16, vent.x + Math.cos(angle) * dist)
    );
    const y = Math.max(
      PLAY_BOUNDS.minY + 14,
      Math.min(PLAY_BOUNDS.maxY - 14, vent.y + Math.sin(angle) * dist * 0.72)
    );

    const isL2 = state.level.number === 2;
    state.embers.push({
      x,
      y,
      vx: (-12 + Math.random() * 24) * (isL2 ? 1.3 : 1),
      vy: (-8 + Math.random() * 16) * (isL2 ? 1.3 : 1),
      radius: 10,
      maxLife: isL2 ? 6.5 + Math.random() * 3.5 : 9 + Math.random() * 5,
      life: 1,
      baseHeat: 25,
      phase: Math.random() * Math.PI * 2,
    });
  }

  function emitHeatBurst(x, y, amount, alignedBonus) {
    // Spark particles
    for (let i = 0; i < 14; i++) {
      const angle = (Math.PI * 2 * i) / 14 + Math.random() * 0.3;
      const speed = 55 + Math.random() * 95;
      state.particles.push({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        r: 2 + Math.random() * 2.5,
        life: 0.45 + Math.random() * 0.25,
        maxLife: 0.7,
        color: alignedBonus ? '#34d399' : '#fef08a',
      });
    }

    // Expanding collection ring
    state.particles.push({
      x,
      y,
      ring: true,
      r: 8,
      maxR: 42,
      life: 0.4,
      maxLife: 0.4,
      color: alignedBonus ? '#34d399' : '#fb923c',
    });

    // Floating heat gain label
    state.floatingTexts.push({
      x,
      y: y - 10,
      text: alignedBonus ? `+${amount} HEAT ★` : `+${amount} HEAT`,
      color: alignedBonus ? '#6ee7b7' : '#fef08a',
      life: 0.95,
      maxLife: 0.95,
    });

    state.collectFlash = 0.28;
  }

  function updateEmbers(dt) {
    // Periodically spawn cooling embers up to cap
    state.emberSpawnTimer -= dt;
    if (state.emberSpawnTimer <= 0 && state.embers.length < 6) {
      spawnEmber();
      state.emberSpawnTimer = 1.6 + Math.random() * 1.4;
    }

    const p = state.player;
    for (let i = state.embers.length - 1; i >= 0; i--) {
      const ember = state.embers[i];
      ember.life -= dt / ember.maxLife;
      ember.x += (ember.vx + Math.sin(state.elapsed * 1.8 + ember.phase) * 8) * dt;
      ember.y += (ember.vy + Math.cos(state.elapsed * 1.4 + ember.phase) * 5) * dt;

      // Keep embers within the playable fjord basin
      ember.x = Math.max(PLAY_BOUNDS.minX + 12, Math.min(PLAY_BOUNDS.maxX - 12, ember.x));
      ember.y = Math.max(PLAY_BOUNDS.minY + 12, Math.min(PLAY_BOUNDS.maxY - 12, ember.y));

      // Remove if completely cooled out
      if (ember.life <= 0) {
        state.embers.splice(i, 1);
        continue;
      }

      // Check heat harvesting collision with player
      const dist = Math.hypot(p.x - ember.x, p.y - ember.y);
      const collectRadius = p.radius + ember.radius * (0.65 + ember.life * 0.35) + 4;
      if (dist <= collectRadius) {
        const alignedBonus = state.thermopile.status === 'ALIGNED';
        const rawHeat = Math.max(5, Math.round(ember.baseHeat * (0.35 + ember.life * 0.65)));
        const gained = alignedBonus ? Math.round(rawHeat * 1.5) : rawHeat;

        state.heatCollected += gained;
        state.embersHarvested += 1;

        // Recharge both independent batteries on heat harvest
        state.batteries.thermal.level = Math.min(
          state.batteries.thermal.max,
          state.batteries.thermal.level + gained * 0.65
        );
        state.batteries.aux.level = Math.min(
          state.batteries.aux.max,
          state.batteries.aux.level + gained * (alignedBonus ? 0.9 : 0.5)
        );

        emitHeatBurst(ember.x, ember.y, gained, alignedBonus);
        audio.collect(alignedBonus);
        state.embers.splice(i, 1);
      }
    }
  }

  function updateFeedback(dt) {
    if (state.collectFlash > 0) {
      state.collectFlash = Math.max(0, state.collectFlash - dt);
    }

    for (let i = state.particles.length - 1; i >= 0; i--) {
      const pt = state.particles[i];
      pt.life -= dt;
      if (pt.life <= 0) {
        state.particles.splice(i, 1);
        continue;
      }
      if (pt.ring) {
        const progress = 1 - pt.life / pt.maxLife;
        pt.r = 8 + (pt.maxR - 8) * progress;
      } else {
        pt.x += pt.vx * dt;
        pt.y += pt.vy * dt;
        pt.vx *= 0.94;
        pt.vy *= 0.94;
      }
    }

    for (let i = state.floatingTexts.length - 1; i >= 0; i--) {
      const ft = state.floatingTexts[i];
      ft.life -= dt;
      ft.y -= 34 * dt;
      if (ft.life <= 0) {
        state.floatingTexts.splice(i, 1);
      }
    }
  }

  function updateDoors(dt) {
    for (const door of state.doors) {
      if (!door.isOpen && state.heatCollected >= door.requiredEnergy) {
        door.isOpen = true;
        audio.doorOpen();
        emitHeatBurst(door.x + door.w / 2, door.y + door.h / 2, door.requiredEnergy, true);
        state.floatingTexts.push({
          x: door.x + door.w / 2,
          y: door.y - 12,
          text: `${door.label} OPEN`,
          color: '#6ee7b7',
          life: 1.4,
          maxLife: 1.4,
        });
      }

      const target = door.isOpen ? 1 : 0;
      door.openProgress += (target - door.openProgress) * Math.min(1, dt * 4.5);
    }
  }

  function updateBatteries(dt) {
    const p = state.player;
    const isMoving = Math.hypot(p.vx, p.vy) > 12;
    const openDoors = state.doors.filter((d) => d.isOpen).length;

    // Thermal cell: passive fjord chill drain + movement consumption
    const isL2 = state.level.number === 2;
    const thermalDrain = isMoving ? (isL2 ? 5.2 : 4.5) : (isL2 ? 1.6 : 1.0);
    const ventRecharge = state.thermopile.heatLevel > 0.55 ? state.thermopile.heatLevel * 3.8 : 0;
    state.batteries.thermal.level = Math.max(
      0,
      Math.min(
        state.batteries.thermal.max,
        state.batteries.thermal.level - thermalDrain * dt + ventRecharge * dt
      )
    );

    // Aux cell: consumed by open doors; slowly regenerates while aligned near a vent
    const auxDrain = openDoors * 1.8;
    const auxRegen =
      state.thermopile.status === 'ALIGNED' && state.thermopile.heatLevel > 0.5 ? 2.2 : 0;
    state.batteries.aux.level = Math.max(
      0,
      Math.min(state.batteries.aux.max, state.batteries.aux.level - auxDrain * dt + auxRegen * dt)
    );
  }

  function startLevel(levelNumber) {
    state.player.x = GAME_WIDTH / 2;
    state.player.y = 430;
    state.player.vx = 0;
    state.player.vy = 0;
    state.player.facingX = 0;
    state.player.facingY = -1;
    state.player.dash.activeTimer = 0;
    state.player.dash.cooldownTimer = 0;
    state.player.trail = [];

    state.embers = [];
    state.emberSpawnTimer = 0.2;
    state.heatCollected = 0;
    state.embersHarvested = 0;
    state.particles = [];
    state.floatingTexts = [];

    const isLevel2 = levelNumber === 2;
    state.doors[0].requiredEnergy = isLevel2 ? 80 : 50;
    state.doors[1].requiredEnergy = isLevel2 ? 150 : 100;
    for (const door of state.doors) {
      door.isOpen = false;
      door.openProgress = 0;
    }

    state.batteries.thermal.level = isLevel2 ? 75 : 82;
    state.batteries.aux.level = isLevel2 ? 45 : 55;
    state.level.number = levelNumber;
    state.level.name = isLevel2 ? 'LEVEL 2: GLACIAL DRIFT' : 'LEVEL 1: FIRST THAW';
    state.level.alignedOnce = false;
    state.level.completed = false;
    state.hitCooldown = 0;

    // Level 2 introduces moving calving iceberg hazards
    if (isLevel2) {
      state.icebergs = [
        {
          x: 480,
          y: 388,
          baseX: 480,
          baseY: 388,
          radius: 26,
          axis: 'x',
          range: 190,
          speed: 1.05,
          phase: 0,
        },
        {
          x: 360,
          y: 410,
          baseX: 360,
          baseY: 410,
          radius: 22,
          axis: 'y',
          range: 56,
          speed: 1.35,
          phase: 1.6,
        },
        {
          x: 600,
          y: 410,
          baseX: 600,
          baseY: 410,
          radius: 22,
          axis: 'y',
          range: 56,
          speed: 1.25,
          phase: 4.2,
        },
      ];
    } else {
      state.icebergs = [];
    }
  }

  function resetLevel() {
    startLevel(state.level.number);
  }

  function updateLevel() {
    if (state.thermopile.status === 'ALIGNED') {
      state.level.alignedOnce = true;
    }

    const allDoorsOpen = state.doors.every((d) => d.isOpen);
    if (!state.level.completed && state.level.alignedOnce && state.embersHarvested >= 2 && allDoorsOpen) {
      state.level.completed = true;
      state.mode = 'won';
      audio.win();
      emitHeatBurst(state.player.x, state.player.y, state.heatCollected, true);
    }

    // Lose condition: thermal battery completely depleted in the freezing fjord
    if (state.mode === 'playing' && state.batteries.thermal.level <= 0) {
      state.mode = 'lost';
      audio.lose();
    }
  }

  function updateIcebergs(dt) {
    if (state.hitCooldown > 0) {
      state.hitCooldown = Math.max(0, state.hitCooldown - dt);
    }

    const p = state.player;
    for (const berg of state.icebergs) {
      const wave = Math.sin(state.elapsed * berg.speed + berg.phase);
      if (berg.axis === 'x') {
        berg.x = berg.baseX + wave * berg.range;
        berg.y = berg.baseY + Math.sin(state.elapsed * 2.2 + berg.phase) * 2.5;
      } else {
        berg.y = berg.baseY + wave * berg.range;
        berg.x = berg.baseX + Math.sin(state.elapsed * 1.8 + berg.phase) * 2.5;
      }

      // Circle-vs-circle collision detection with player
      const dx = p.x - berg.x;
      const dy = p.y - berg.y;
      const dist = Math.hypot(dx, dy);
      const minDist = p.radius + berg.radius;
      if (dist < minDist) {
        const nx = dist > 0.001 ? dx / dist : 0;
        const ny = dist > 0.001 ? dy / dist : -1;
        const overlap = minDist - dist;
        p.x += nx * overlap;
        p.y += ny * overlap;

        // Soft knockback impulse
        p.vx = nx * 180;
        p.vy = ny * 180;

        if (state.hitCooldown <= 0) {
          state.hitCooldown = 0.65;
          audio.hit();
          state.batteries.thermal.level = Math.max(0, state.batteries.thermal.level - 10);
          state.floatingTexts.push({
            x: p.x,
            y: p.y - 22,
            text: '-10 CHILL',
            color: '#7dd3fc',
            life: 0.75,
            maxLife: 0.75,
          });
          state.particles.push({
            x: berg.x + nx * berg.radius,
            y: berg.y + ny * berg.radius,
            ring: true,
            r: 6,
            maxR: 30,
            life: 0.3,
            maxLife: 0.3,
            color: '#7dd3fc',
          });
        }
      }
    }
  }

  function update(dt) {
    state.elapsed += dt;

    // Only simulate gameplay while actively playing
    if (state.mode === 'playing') {
      updatePlayer(dt);
      updateIcebergs(dt);
      resolveCollisions();
      updateThermopile();
      updateEmbers(dt);
      updateDoors(dt);
      updateBatteries(dt);
      updateLevel();
      updateFeedback(dt);
    }

    // Update gently drifting snowfall
    for (const flake of state.snowflakes) {
      flake.y += flake.speedY * dt;
      flake.x += (flake.speedX + Math.sin(state.elapsed * 0.9 + flake.phase) * 14) * dt;

      if (flake.y > GAME_HEIGHT + 6) {
        flake.y = -6;
        flake.x = Math.random() * GAME_WIDTH;
      }
      if (flake.x < -8) flake.x = GAME_WIDTH + 8;
      if (flake.x > GAME_WIDTH + 8) flake.x = -8;
    }
  }

  function drawSky() {
    const sky = ctx.createLinearGradient(0, 0, 0, 315);
    sky.addColorStop(0, '#0b1d33');
    sky.addColorStop(0.42, '#163b5e');
    sky.addColorStop(0.78, '#4e83a8');
    sky.addColorStop(1, '#cfe8f4');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, GAME_WIDTH, 325);

    // Subtle northern lights shimmer
    ctx.save();
    for (let i = 0; i < 2; i++) {
      const yBase = 68 + i * 32;
      const aurora = ctx.createLinearGradient(120, yBase - 35, 840, yBase + 45);
      aurora.addColorStop(0, 'rgba(56, 189, 248, 0)');
      aurora.addColorStop(0.35, i === 0 ? 'rgba(52, 211, 153, 0.14)' : 'rgba(56, 189, 248, 0.11)');
      aurora.addColorStop(0.65, i === 0 ? 'rgba(34, 211, 238, 0.16)' : 'rgba(129, 140, 248, 0.09)');
      aurora.addColorStop(1, 'rgba(56, 189, 248, 0)');

      ctx.fillStyle = aurora;
      ctx.beginPath();
      ctx.moveTo(80, yBase + 25);
      for (let x = 80; x <= 880; x += 40) {
        const wave = Math.sin(x * 0.008 + state.elapsed * (0.45 + i * 0.15) + i * 2) * 16;
        ctx.lineTo(x, yBase + wave);
      }
      ctx.lineTo(880, yBase + 58);
      ctx.lineTo(80, yBase + 58);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    // Soft distant stars in upper sky
    ctx.fillStyle = 'rgba(241, 245, 249, 0.55)';
    const stars = [
      [95, 36, 1.2], [210, 52, 1], [315, 24, 1.5], [468, 40, 1.1],
      [602, 28, 1.3], [730, 48, 1], [852, 32, 1.4], [150, 88, 0.9],
      [392, 74, 1], [664, 70, 0.9], [790, 92, 1.1],
    ];
    for (const [sx, sy, sr] of stars) {
      const twinkle = 0.55 + Math.sin(state.elapsed * 2 + sx) * 0.35;
      ctx.globalAlpha = twinkle;
      ctx.beginPath();
      ctx.arc(sx, sy, sr, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // Pale Arctic sun halo near horizon
    const sunGrad = ctx.createRadialGradient(480, 250, 8, 480, 250, 175);
    sunGrad.addColorStop(0, 'rgba(248, 252, 255, 0.82)');
    sunGrad.addColorStop(0.28, 'rgba(204, 232, 247, 0.35)');
    sunGrad.addColorStop(1, 'rgba(204, 232, 247, 0)');
    ctx.fillStyle = sunGrad;
    ctx.fillRect(280, 75, 400, 250);
  }

  function drawMountains() {
    // Far misty ridge in center fjord opening
    ctx.fillStyle = '#7ca4c2';
    ctx.beginPath();
    ctx.moveTo(260, 290);
    ctx.lineTo(355, 210);
    ctx.lineTo(425, 235);
    ctx.lineTo(495, 198);
    ctx.lineTo(568, 228);
    ctx.lineTo(645, 206);
    ctx.lineTo(725, 290);
    ctx.closePath();
    ctx.fill();

    // Snow highlight on far ridge
    ctx.fillStyle = '#d9ecf6';
    ctx.beginPath();
    ctx.moveTo(355, 210);
    ctx.lineTo(382, 230);
    ctx.lineTo(358, 236);
    ctx.lineTo(340, 225);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(495, 198);
    ctx.lineTo(525, 222);
    ctx.lineTo(492, 229);
    ctx.lineTo(476, 214);
    ctx.closePath();
    ctx.fill();

    // Left towering fjord wall
    const leftWall = ctx.createLinearGradient(0, 95, 360, 320);
    leftWall.addColorStop(0, '#2a4a66');
    leftWall.addColorStop(1, '#1e354d');
    ctx.fillStyle = leftWall;
    ctx.beginPath();
    ctx.moveTo(0, 100);
    ctx.lineTo(118, 128);
    ctx.lineTo(222, 182);
    ctx.lineTo(318, 238);
    ctx.lineTo(395, 295);
    ctx.lineTo(0, 325);
    ctx.closePath();
    ctx.fill();

    // Left snow caps
    ctx.fillStyle = '#eaf4fa';
    ctx.beginPath();
    ctx.moveTo(0, 100);
    ctx.lineTo(118, 128);
    ctx.lineTo(222, 182);
    ctx.lineTo(192, 190);
    ctx.lineTo(148, 162);
    ctx.lineTo(106, 152);
    ctx.lineTo(42, 132);
    ctx.lineTo(0, 128);
    ctx.closePath();
    ctx.fill();

    // Right towering fjord wall
    const rightWall = ctx.createLinearGradient(960, 90, 580, 320);
    rightWall.addColorStop(0, '#335978');
    rightWall.addColorStop(1, '#1c334a');
    ctx.fillStyle = rightWall;
    ctx.beginPath();
    ctx.moveTo(960, 92);
    ctx.lineTo(835, 136);
    ctx.lineTo(735, 174);
    ctx.lineTo(632, 232);
    ctx.lineTo(562, 295);
    ctx.lineTo(960, 325);
    ctx.closePath();
    ctx.fill();

    // Right snow caps
    ctx.fillStyle = '#e5f2f9';
    ctx.beginPath();
    ctx.moveTo(960, 92);
    ctx.lineTo(835, 136);
    ctx.lineTo(735, 174);
    ctx.lineTo(762, 184);
    ctx.lineTo(806, 160);
    ctx.lineTo(858, 152);
    ctx.lineTo(960, 126);
    ctx.closePath();
    ctx.fill();
  }

  function drawGlaciers() {
    // Left glacier wall descending into the water
    ctx.fillStyle = '#7dd3fc';
    ctx.beginPath();
    ctx.moveTo(0, 230);
    ctx.lineTo(90, 224);
    ctx.lineTo(165, 248);
    ctx.lineTo(255, 266);
    ctx.lineTo(298, 296);
    ctx.lineTo(286, 322);
    ctx.lineTo(0, 330);
    ctx.closePath();
    ctx.fill();

    // Glacier vertical ice facets (left)
    const leftFacets = [
      [[90, 224], [130, 240], [116, 324], [78, 324], '#bae6fd'],
      [[165, 248], [210, 258], [202, 322], [156, 322], '#e0f2fe'],
      [[235, 262], [255, 266], [286, 322], [228, 322], '#38bdf8'],
      [[18, 228], [62, 226], [56, 326], [10, 326], '#0284c7'],
    ];
    for (const [p1, p2, p3, p4, color] of leftFacets) {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(p1[0], p1[1]);
      ctx.lineTo(p2[0], p2[1]);
      ctx.lineTo(p3[0], p3[1]);
      ctx.lineTo(p4[0], p4[1]);
      ctx.closePath();
      ctx.fill();
    }

    // Right glacier wall
    ctx.fillStyle = '#67c8f5';
    ctx.beginPath();
    ctx.moveTo(960, 222);
    ctx.lineTo(862, 232);
    ctx.lineTo(780, 252);
    ctx.lineTo(698, 272);
    ctx.lineTo(656, 298);
    ctx.lineTo(668, 322);
    ctx.lineTo(960, 330);
    ctx.closePath();
    ctx.fill();

    // Glacier vertical ice facets (right)
    const rightFacets = [
      [[862, 232], [818, 242], [826, 324], [872, 324], '#bae6fd'],
      [[780, 252], [735, 262], [742, 322], [790, 322], '#e0f2fe'],
      [[712, 268], [698, 272], [668, 322], [718, 322], '#38bdf8'],
      [[904, 226], [948, 224], [954, 326], [898, 326], '#0284c7'],
    ];
    for (const [p1, p2, p3, p4, color] of rightFacets) {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(p1[0], p1[1]);
      ctx.lineTo(p2[0], p2[1]);
      ctx.lineTo(p3[0], p3[1]);
      ctx.lineTo(p4[0], p4[1]);
      ctx.closePath();
      ctx.fill();
    }

    // Soft snow ledge on top of glaciers
    ctx.fillStyle = '#f0f9ff';
    ctx.beginPath();
    ctx.moveTo(0, 224);
    ctx.lineTo(90, 218);
    ctx.lineTo(165, 242);
    ctx.lineTo(255, 260);
    ctx.lineTo(255, 269);
    ctx.lineTo(162, 252);
    ctx.lineTo(88, 229);
    ctx.lineTo(0, 234);
    ctx.closePath();
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(960, 216);
    ctx.lineTo(862, 226);
    ctx.lineTo(780, 246);
    ctx.lineTo(698, 266);
    ctx.lineTo(698, 275);
    ctx.lineTo(782, 256);
    ctx.lineTo(864, 236);
    ctx.lineTo(960, 226);
    ctx.closePath();
    ctx.fill();
  }

  function drawFrozenWater() {
    // Deep glacial water base
    const waterGrad = ctx.createLinearGradient(0, 290, 0, GAME_HEIGHT);
    waterGrad.addColorStop(0, '#5a9bc4');
    waterGrad.addColorStop(0.28, '#28648f');
    waterGrad.addColorStop(0.68, '#174469');
    waterGrad.addColorStop(1, '#0e2c47');
    ctx.fillStyle = waterGrad;
    ctx.fillRect(0, 290, GAME_WIDTH, GAME_HEIGHT - 290);

    // Subtle sunlit shimmer path down the fjord center
    const shimmerGrad = ctx.createLinearGradient(480, 290, 480, 495);
    shimmerGrad.addColorStop(0, 'rgba(224, 242, 254, 0.36)');
    shimmerGrad.addColorStop(0.5, 'rgba(186, 230, 253, 0.14)');
    shimmerGrad.addColorStop(1, 'rgba(186, 230, 253, 0)');
    ctx.fillStyle = shimmerGrad;
    ctx.beginPath();
    ctx.moveTo(410, 290);
    ctx.lineTo(550, 290);
    ctx.lineTo(680, 500);
    ctx.lineTo(280, 500);
    ctx.closePath();
    ctx.fill();

    // Animated horizontal ice ripples
    ctx.strokeStyle = 'rgba(224, 242, 254, 0.24)';
    ctx.lineWidth = 1.5;
    for (let i = 0; i < 8; i++) {
      const y = 308 + i * 26;
      const offset = Math.sin(state.elapsed * 0.8 + i * 1.4) * 18;
      const width = 54 + i * 18;
      ctx.beginPath();
      ctx.moveTo(480 - width / 2 + offset, y);
      ctx.lineTo(480 + width / 2 + offset, y);
      ctx.stroke();
    }

    // Frozen ice shelf edging along the left and right shorelines
    ctx.fillStyle = 'rgba(207, 237, 252, 0.72)';
    ctx.beginPath();
    ctx.moveTo(0, 322);
    ctx.lineTo(295, 322);
    ctx.lineTo(318, 336);
    ctx.lineTo(260, 354);
    ctx.lineTo(222, 372);
    ctx.lineTo(0, 384);
    ctx.closePath();
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(960, 322);
    ctx.lineTo(665, 322);
    ctx.lineTo(642, 338);
    ctx.lineTo(705, 356);
    ctx.lineTo(745, 374);
    ctx.lineTo(960, 386);
    ctx.closePath();
    ctx.fill();

    // Thin surface cracks on the frozen edges
    ctx.strokeStyle = 'rgba(12, 74, 110, 0.28)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(148, 332);
    ctx.lineTo(192, 344);
    ctx.lineTo(234, 340);
    ctx.moveTo(192, 344);
    ctx.lineTo(212, 362);
    ctx.moveTo(812, 334);
    ctx.lineTo(768, 348);
    ctx.lineTo(724, 344);
    ctx.stroke();

    // Drifting ice floes in the center basin
    for (const floe of state.iceFloes) {
      const bob = Math.sin(state.elapsed * 1.1 + floe.bobPhase) * 2.2;
      const fx = floe.x;
      const fy = floe.y + bob;

      // Underwater ice edge
      ctx.fillStyle = '#7dd3fc';
      ctx.beginPath();
      ctx.ellipse(fx, fy + 5, floe.w / 2, floe.h / 2, 0, 0, Math.PI * 2);
      ctx.fill();

      // Snowy top surface
      ctx.fillStyle = '#eef8fd';
      ctx.beginPath();
      ctx.ellipse(fx, fy, floe.w / 2 - 2, floe.h / 2 - 2, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawPineTree(x, y, scale) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scale, scale);

    // Trunk
    ctx.fillStyle = '#334155';
    ctx.fillRect(-3, 0, 6, 12);

    // Pine layers (dark evergreen)
    const layers = [
      { top: -54, base: -30, halfW: 16 },
      { top: -38, base: -14, halfW: 21 },
      { top: -22, base: 2, halfW: 26 },
    ];
    for (const layer of layers) {
      ctx.fillStyle = '#1e3a4c';
      ctx.beginPath();
      ctx.moveTo(0, layer.top);
      ctx.lineTo(layer.halfW, layer.base);
      ctx.lineTo(-layer.halfW, layer.base);
      ctx.closePath();
      ctx.fill();

      // Snow dusting on branches
      ctx.fillStyle = '#e6f4fb';
      ctx.beginPath();
      ctx.moveTo(0, layer.top);
      ctx.lineTo(layer.halfW * 0.68, layer.top + 13);
      ctx.lineTo(0, layer.top + 9);
      ctx.lineTo(-layer.halfW * 0.68, layer.top + 13);
      ctx.closePath();
      ctx.fill();
    }

    ctx.restore();
  }

  function drawSnowyForeground() {
    // Left snowy bank
    const leftBank = ctx.createLinearGradient(0, 390, 0, GAME_HEIGHT);
    leftBank.addColorStop(0, '#f4fbff');
    leftBank.addColorStop(0.55, '#d8ebf5');
    leftBank.addColorStop(1, '#b6d4e6');
    ctx.fillStyle = leftBank;
    ctx.beginPath();
    ctx.moveTo(0, 376);
    ctx.quadraticCurveTo(130, 378, 225, 422);
    ctx.quadraticCurveTo(285, 452, 330, GAME_HEIGHT);
    ctx.lineTo(0, GAME_HEIGHT);
    ctx.closePath();
    ctx.fill();

    // Right snowy bank
    const rightBank = ctx.createLinearGradient(GAME_WIDTH, 390, GAME_WIDTH, GAME_HEIGHT);
    rightBank.addColorStop(0, '#f4fbff');
    rightBank.addColorStop(0.55, '#d8ebf5');
    rightBank.addColorStop(1, '#b6d4e6');
    ctx.fillStyle = rightBank;
    ctx.beginPath();
    ctx.moveTo(GAME_WIDTH, 372);
    ctx.quadraticCurveTo(830, 378, 735, 424);
    ctx.quadraticCurveTo(670, 456, 628, GAME_HEIGHT);
    ctx.lineTo(GAME_WIDTH, GAME_HEIGHT);
    ctx.closePath();
    ctx.fill();

    // Bottom foreground snow ridge framing the single screen
    ctx.fillStyle = '#e7f4fb';
    ctx.beginPath();
    ctx.moveTo(0, 502);
    ctx.quadraticCurveTo(190, 476, 360, 520);
    ctx.quadraticCurveTo(480, 540, 610, 518);
    ctx.quadraticCurveTo(790, 476, GAME_WIDTH, 504);
    ctx.lineTo(GAME_WIDTH, GAME_HEIGHT);
    ctx.lineTo(0, GAME_HEIGHT);
    ctx.closePath();
    ctx.fill();

    // Snow-dusted pine trees framing both banks
    drawPineTree(54, 412, 1.08);
    drawPineTree(106, 426, 0.85);
    drawPineTree(156, 446, 0.72);
    drawPineTree(904, 410, 1.12);
    drawPineTree(852, 428, 0.86);
    drawPineTree(798, 448, 0.7);
  }

  function drawSnowfall() {
    ctx.fillStyle = '#f8fafc';
    for (const flake of state.snowflakes) {
      ctx.globalAlpha = flake.alpha;
      ctx.beginPath();
      ctx.arc(flake.x, flake.y, flake.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  function drawPlayer() {
    const p = state.player;

    // Dash afterimage trail
    for (const ghost of p.trail) {
      const alpha = (ghost.life / ghost.maxLife) * 0.48;
      ctx.fillStyle = `rgba(251, 146, 60, ${alpha})`;
      ctx.beginPath();
      ctx.arc(ghost.x, ghost.y, p.radius * (0.65 + (ghost.life / ghost.maxLife) * 0.3), 0, Math.PI * 2);
      ctx.fill();
    }

    const pulse = 1 + Math.sin(state.elapsed * 5) * 0.08;
    const tilt = (p.vx / p.maxSpeed) * 0.22;

    ctx.save();
    ctx.translate(p.x, p.y);

    // Soft warm thermal aura
    const aura = ctx.createRadialGradient(0, 0, 6, 0, 0, 44 * pulse);
    aura.addColorStop(0, 'rgba(251, 146, 60, 0.52)');
    aura.addColorStop(0.45, 'rgba(245, 158, 11, 0.2)');
    aura.addColorStop(1, 'rgba(245, 158, 11, 0)');
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.arc(0, 0, 44 * pulse, 0, Math.PI * 2);
    ctx.fill();

    // Subtle shadow on the frozen water
    ctx.fillStyle = 'rgba(15, 23, 42, 0.35)';
    ctx.beginPath();
    ctx.ellipse(0, p.radius + 3, p.radius * 0.9, 6, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.rotate(tilt);

    // Outer insulated shell / chassis
    ctx.fillStyle = '#7c2d12';
    ctx.strokeStyle = '#fdba74';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, p.radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Copper thermopile coil rings
    ctx.strokeStyle = '#fb923c';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(0, 0, p.radius - 5, 0, Math.PI * 2);
    ctx.stroke();

    // Glowing thermal core
    const coreGrad = ctx.createRadialGradient(-2, -2, 2, 0, 0, 10 * pulse);
    coreGrad.addColorStop(0, '#fef9c3');
    coreGrad.addColorStop(0.55, '#fb923c');
    coreGrad.addColorStop(1, '#ea580c');
    ctx.fillStyle = coreGrad;
    ctx.beginPath();
    ctx.arc(0, 0, 9.5 * pulse, 0, Math.PI * 2);
    ctx.fill();

    // Directional heat sensor pip
    const pipDist = p.radius - 1;
    ctx.fillStyle = '#fef08a';
    ctx.beginPath();
    ctx.arc(p.facingX * pipDist, p.facingY * pipDist, 3.2, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  function drawThermalVents() {
    for (const vent of state.thermalVents) {
      const pulse = 1 + Math.sin(state.elapsed * 2.6 + vent.phase) * 0.09;

      // Broad warm heat-gradient glow under the water
      const heatGrad = ctx.createRadialGradient(
        vent.x,
        vent.y,
        6,
        vent.x,
        vent.y,
        vent.radius * 0.65 * pulse
      );
      heatGrad.addColorStop(0, 'rgba(251, 146, 60, 0.34)');
      heatGrad.addColorStop(0.45, 'rgba(245, 158, 11, 0.14)');
      heatGrad.addColorStop(1, 'rgba(245, 158, 11, 0)');
      ctx.fillStyle = heatGrad;
      ctx.beginPath();
      ctx.arc(vent.x, vent.y, vent.radius * 0.65 * pulse, 0, Math.PI * 2);
      ctx.fill();

      // Subtle concentric thermal ring
      ctx.strokeStyle = 'rgba(253, 186, 116, 0.25)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.ellipse(vent.x, vent.y, 18 * pulse, 8 * pulse, 0, 0, Math.PI * 2);
      ctx.stroke();

      // Geothermal vent core
      ctx.fillStyle = '#ea580c';
      ctx.beginPath();
      ctx.ellipse(vent.x, vent.y, 7, 3.5, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawAlignmentVector() {
    const p = state.player;
    const tp = state.thermopile;
    const arrowLen = p.radius + 14;
    const angle = Math.atan2(tp.gradY, tp.gradX);

    const statusColor =
      tp.status === 'ALIGNED'
        ? '#34d399'
        : tp.status === 'TUNING'
          ? '#fbbf24'
          : '#fb7185';

    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(angle);

    // Subtle dashed ring indicating sensor lock state
    ctx.strokeStyle = statusColor;
    ctx.globalAlpha = tp.status === 'ALIGNED' ? 0.72 : 0.45;
    ctx.lineWidth = 1.6;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.arc(0, 0, p.radius + 8, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    // Arrow pointing along detected heat gradient
    ctx.globalAlpha = 0.9;
    ctx.fillStyle = statusColor;
    ctx.beginPath();
    ctx.moveTo(arrowLen + 7, 0);
    ctx.lineTo(arrowLen - 2, -5);
    ctx.lineTo(arrowLen - 2, 5);
    ctx.closePath();
    ctx.fill();

    ctx.restore();
  }

  function drawEmbers() {
    for (const ember of state.embers) {
      const heat = ember.life;
      const pulse = 1 + Math.sin(state.elapsed * 5 + ember.phase) * 0.1;
      const r = ember.radius * (0.62 + heat * 0.38) * pulse;

      // Color shifts from hot gold-orange to cooling dark red
      const glowColor =
        heat > 0.55
          ? `rgba(251, 146, 60, ${0.42 * heat + 0.12})`
          : `rgba(225, 29, 72, ${0.32 * heat + 0.1})`;
      const coreColor =
        heat > 0.65 ? '#fef08a' : heat > 0.35 ? '#fb923c' : '#be123c';

      // Soft radial glow
      const glow = ctx.createRadialGradient(ember.x, ember.y, 1, ember.x, ember.y, r * 2.4);
      glow.addColorStop(0, glowColor);
      glow.addColorStop(1, 'rgba(251, 146, 60, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(ember.x, ember.y, r * 2.4, 0, Math.PI * 2);
      ctx.fill();

      // Cooling progress ring around ember
      ctx.strokeStyle = 'rgba(254, 240, 138, 0.55)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(ember.x, ember.y, r + 4, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * heat);
      ctx.stroke();

      // Ember body
      ctx.fillStyle = coreColor;
      ctx.beginPath();
      ctx.arc(ember.x, ember.y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawFeedback() {
    for (const pt of state.particles) {
      const alpha = Math.max(0, pt.life / pt.maxLife);
      ctx.globalAlpha = alpha;
      if (pt.ring) {
        ctx.strokeStyle = pt.color;
        ctx.lineWidth = 2.5 * alpha;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, pt.r, 0, Math.PI * 2);
        ctx.stroke();
      } else {
        ctx.fillStyle = pt.color;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, pt.r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;

    ctx.font = '700 13px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    for (const ft of state.floatingTexts) {
      ctx.globalAlpha = Math.max(0, ft.life / ft.maxLife);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, ft.x, ft.y);
    }
    ctx.globalAlpha = 1;
  }

  function drawHUD() {
    const tp = state.thermopile;
    const statusColor =
      tp.status === 'ALIGNED'
        ? '#34d399'
        : tp.status === 'TUNING'
          ? '#fbbf24'
          : '#fb7185';

    const x = 16;
    const y = 16;
    const w = 228;
    const h = 112;

    ctx.save();
    // Translucent dark-slate HUD panel
    ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.28)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 8);
    ctx.fill();
    ctx.stroke();

    // Header + status badge
    ctx.font = '600 11px system-ui, -apple-system, sans-serif';
    ctx.fillStyle = '#cbd5e1';
    ctx.textAlign = 'left';
    ctx.fillText('THERMOPILE', x + 12, y + 22);

    ctx.font = '700 11px system-ui, -apple-system, sans-serif';
    ctx.fillStyle = statusColor;
    ctx.textAlign = 'right';
    ctx.fillText(tp.status, x + w - 12, y + 22);

    // Alignment bar
    ctx.font = '500 11px system-ui, -apple-system, sans-serif';
    ctx.fillStyle = '#94a3b8';
    ctx.textAlign = 'left';
    ctx.fillText(`Alignment: ${tp.alignment}%`, x + 12, y + 42);

    ctx.fillStyle = 'rgba(51, 65, 85, 0.9)';
    ctx.fillRect(x + 12, y + 48, w - 24, 7);
    ctx.fillStyle = statusColor;
    ctx.fillRect(x + 12, y + 48, ((w - 24) * tp.alignment) / 100, 7);

    // Heat gradient strength bar
    const heatPct = Math.round(tp.heatLevel * 100);
    ctx.fillStyle = '#94a3b8';
    ctx.fillText(`Heat Gradient: ${heatPct}%`, x + 12, y + 70);

    ctx.fillStyle = 'rgba(51, 65, 85, 0.9)';
    ctx.fillRect(x + 12, y + 76, w - 24, 6);
    ctx.fillStyle = '#fb923c';
    ctx.fillRect(x + 12, y + 76, (w - 24) * tp.heatLevel, 6);

    // Harvested heat total
    ctx.font = '600 11px system-ui, -apple-system, sans-serif';
    ctx.fillStyle = '#fef08a';
    ctx.textAlign = 'left';
    ctx.fillText(`Heat Collected: ${state.heatCollected}`, x + 12, y + 98);
    ctx.fillStyle = '#94a3b8';
    ctx.textAlign = 'right';
    ctx.fillText(`Embers: ${state.embersHarvested}`, x + w - 12, y + 98);

    ctx.restore();
  }

  function drawDoors() {
    for (const door of state.doors) {
      const ratio = Math.min(1, state.heatCollected / door.requiredEnergy);
      const statusColor = door.isOpen ? '#34d399' : ratio >= 0.5 ? '#fbbf24' : '#fb7185';
      const cx = door.x + door.w / 2;

      ctx.save();

      // Open portal interior glow behind the sliding panels
      if (door.openProgress > 0.02) {
        const portalGrad = ctx.createRadialGradient(
          cx,
          door.y + door.h / 2,
          4,
          cx,
          door.y + door.h / 2,
          door.h * 0.72
        );
        portalGrad.addColorStop(0, `rgba(110, 231, 183, ${0.72 * door.openProgress})`);
        portalGrad.addColorStop(0.55, `rgba(56, 189, 248, ${0.38 * door.openProgress})`);
        portalGrad.addColorStop(1, 'rgba(14, 165, 233, 0)');
        ctx.fillStyle = portalGrad;
        ctx.fillRect(door.x - 10, door.y - 8, door.w + 20, door.h + 16);
      }

      // Outer reinforced bulkhead frame
      ctx.fillStyle = '#0f172a';
      ctx.strokeStyle = statusColor;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(door.x - 4, door.y - 4, door.w + 8, door.h + 8, 6);
      ctx.fill();
      ctx.stroke();

      // Inner dark doorway cavity
      ctx.fillStyle = door.isOpen ? '#064e3b' : '#1e293b';
      ctx.fillRect(door.x, door.y, door.w, door.h);

      // Sliding upper & lower cryo-door panels
      const halfH = door.h / 2;
      const slideOffset = halfH * 0.88 * door.openProgress;

      ctx.fillStyle = '#475569';
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = 1;
      // Top panel
      ctx.fillRect(door.x, door.y, door.w, Math.max(0, halfH - slideOffset));
      ctx.strokeRect(door.x, door.y, door.w, Math.max(0, halfH - slideOffset));
      // Bottom panel
      const bottomY = door.y + halfH + slideOffset;
      ctx.fillRect(door.x, bottomY, door.w, Math.max(0, halfH - slideOffset));
      ctx.strokeRect(door.x, bottomY, door.w, Math.max(0, halfH - slideOffset));

      // Status beacon above door
      ctx.fillStyle = statusColor;
      ctx.beginPath();
      ctx.arc(cx, door.y - 11, 4.5, 0, Math.PI * 2);
      ctx.fill();

      // Label and energy requirement readout
      ctx.font = '700 10px system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#f8fafc';
      ctx.fillText(door.label, cx, door.y - 20);

      // Power requirement bar beneath door
      const barW = door.w + 8;
      const barX = door.x - 4;
      const barY = door.y + door.h + 8;
      ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
      ctx.fillRect(barX, barY, barW, 6);
      ctx.fillStyle = statusColor;
      ctx.fillRect(barX, barY, barW * ratio, 6);

      ctx.font = '600 10px system-ui, -apple-system, sans-serif';
      ctx.fillStyle = statusColor;
      ctx.fillText(
        door.isOpen ? 'OPEN' : `${Math.min(state.heatCollected, door.requiredEnergy)}/${door.requiredEnergy}`,
        cx,
        barY + 17
      );

      ctx.restore();
    }
  }

  function drawBatteryHUD() {
    const w = 228;
    const h = 136;
    const x = GAME_WIDTH - w - 16;
    const y = 16;
    const list = [state.batteries.thermal, state.batteries.aux];

    ctx.save();
    // Translucent dark-slate panel matching the left HUD
    ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.28)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 8);
    ctx.fill();
    ctx.stroke();

    ctx.font = '600 11px system-ui, -apple-system, sans-serif';
    ctx.fillStyle = '#cbd5e1';
    ctx.textAlign = 'left';
    ctx.fillText('DUAL BATTERY', x + 12, y + 22);

    list.forEach((bat, index) => {
      const rowY = y + 40 + index * 34;
      const pct = Math.round((bat.level / bat.max) * 100);
      const isLow = pct < 25;
      const barColor =
        isLow && Math.sin(state.elapsed * 8) > 0 ? '#fb7185' : bat.color;

      // Label and percentage
      ctx.font = '500 11px system-ui, -apple-system, sans-serif';
      ctx.fillStyle = isLow ? '#fda4af' : '#94a3b8';
      ctx.textAlign = 'left';
      ctx.fillText(bat.label, x + 12, rowY);

      ctx.font = '700 11px system-ui, -apple-system, sans-serif';
      ctx.fillStyle = barColor;
      ctx.textAlign = 'right';
      ctx.fillText(`${pct}%`, x + w - 12, rowY);

      // Battery shell + fill bar
      const barX = x + 12;
      const barY = rowY + 6;
      const barW = w - 28;
      const barH = 12;

      ctx.fillStyle = 'rgba(30, 41, 59, 0.95)';
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.45)';
      ctx.lineWidth = 1;
      ctx.fillRect(barX, barY, barW, barH);
      ctx.strokeRect(barX, barY, barW, barH);

      // Battery terminal cap
      ctx.fillStyle = 'rgba(148, 163, 184, 0.55)';
      ctx.fillRect(barX + barW, barY + 3, 4, barH - 6);

      // Charge fill
      const fillW = Math.max(0, (barW - 2) * (bat.level / bat.max));
      ctx.fillStyle = barColor;
      ctx.fillRect(barX + 1, barY + 1, fillW, barH - 2);
    });

    // Dash cooldown indicator
    const d = state.player.dash;
    const readyRatio = d.cooldownTimer <= 0 ? 1 : 1 - d.cooldownTimer / d.cooldown;
    const dashColor = d.cooldownTimer <= 0 ? '#34d399' : '#fbbf24';
    ctx.font = '600 10px system-ui, -apple-system, sans-serif';
    ctx.fillStyle = dashColor;
    ctx.textAlign = 'left';
    ctx.fillText(
      d.cooldownTimer <= 0 ? 'DASH [SPACE/SHIFT]: READY' : `DASH: ${d.cooldownTimer.toFixed(1)}s`,
      x + 12,
      y + 114
    );
    ctx.fillStyle = 'rgba(30, 41, 59, 0.95)';
    ctx.fillRect(x + 12, y + 120, w - 24, 6);
    ctx.fillStyle = dashColor;
    ctx.fillRect(x + 12, y + 120, (w - 24) * readyRatio, 6);

    ctx.restore();
  }

  function drawLevelBanner() {
    const cx = GAME_WIDTH / 2;
    const allDoorsOpen = state.doors.every((d) => d.isOpen);

    let objective = '1. Align thermopile with a warm vent (WASD / Arrows)';
    let accent = '#fbbf24';

    if (state.level.completed) {
      objective = 'TUTORIAL COMPLETE — Press R to Replay';
      accent = '#34d399';
    } else if (state.level.alignedOnce && state.embersHarvested < 2) {
      objective = `2. Harvest cooling embers (${state.embersHarvested}/2)`;
      accent = '#fb923c';
    } else if (state.level.alignedOnce && !allDoorsOpen) {
      objective = '3. Collect heat to open both Auxiliary Doors';
      accent = '#38bdf8';
    }

    ctx.save();
    const w = 420;
    const h = 50;
    const x = cx - w / 2;
    const y = 16;

    ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.28)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 8);
    ctx.fill();
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.font = '700 11px system-ui, -apple-system, sans-serif';
    ctx.fillStyle = '#e2e8f0';
    const bannerTag =
      state.level.number === 2 ? 'HIGH-PRESSURE FINALE' : 'NO ICEBERG HAZARDS';
    ctx.fillText(`${state.level.name}  •  ${bannerTag}`, cx, y + 19);

    ctx.font = '600 12px system-ui, -apple-system, sans-serif';
    ctx.fillStyle = accent;
    ctx.fillText(objective, cx, y + 38);
    ctx.restore();
  }

  function drawObjectiveIndicators() {
    if (state.level.completed) return;

    const p = state.player;
    const targets = [];

    if (!state.level.alignedOnce) {
      // Guide to nearest geothermal vent
      let nearest = state.thermalVents[0];
      let bestDist = Infinity;
      for (const vent of state.thermalVents) {
        const d = Math.hypot(vent.x - p.x, vent.y - p.y);
        if (d < bestDist) {
          bestDist = d;
          nearest = vent;
        }
      }
      if (nearest) targets.push({ x: nearest.x, y: nearest.y - 26, color: '#fbbf24' });
    } else if (state.embersHarvested < 2 && state.embers.length > 0) {
      // Guide to hottest active ember
      let hottest = state.embers[0];
      for (const ember of state.embers) {
        if (ember.life > hottest.life) hottest = ember;
      }
      targets.push({ x: hottest.x, y: hottest.y - 22, color: '#fb923c' });
    } else {
      // Guide to locked auxiliary doors
      for (const door of state.doors) {
        if (!door.isOpen) {
          targets.push({ x: door.x + door.w / 2, y: door.y - 34, color: '#38bdf8' });
        }
      }
    }

    const bob = Math.sin(state.elapsed * 5) * 4;
    ctx.save();
    for (const t of targets) {
      ctx.fillStyle = t.color;
      ctx.beginPath();
      ctx.moveTo(t.x, t.y + 8 + bob);
      ctx.lineTo(t.x - 7, t.y - 3 + bob);
      ctx.lineTo(t.x + 7, t.y - 3 + bob);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  function drawControlHints() {
    const cx = GAME_WIDTH / 2;
    const allDoorsOpen = state.doors.every((d) => d.isOpen);

    let hint = 'Controls:  [WASD / ARROWS] Move toward the glowing vent';
    if (state.level.completed) {
      hint = 'Great job!  Press [R] to replay Level 1';
    } else if (state.level.alignedOnce && state.embersHarvested < 2) {
      hint = 'Tip: Harvest cooling embers before they fade  •  Aligned = 1.5× bonus';
    } else if (state.level.alignedOnce && !allDoorsOpen) {
      hint = 'New Control:  [SPACE / SHIFT] Speed Dash (uses Thermal Cell)';
    }

    ctx.save();
    ctx.font = '600 12px system-ui, -apple-system, sans-serif';
    const textW = ctx.measureText(hint).width;
    const pillW = Math.max(360, textW + 32);
    const pillH = 28;
    const x = cx - pillW / 2;
    const y = GAME_HEIGHT - 38;

    ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.28)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(x, y, pillW, pillH, 14);
    ctx.fill();
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.fillStyle = '#e2e8f0';
    ctx.fillText(hint, cx, y + 18);
    ctx.restore();
  }

  function drawVictoryScreen() {
    if (!state.level.completed) return;

    const cx = GAME_WIDTH / 2;
    const cy = GAME_HEIGHT / 2;
    const w = 360;
    const h = 196;

    ctx.save();
    // Dim backdrop
    ctx.fillStyle = 'rgba(15, 23, 42, 0.58)';
    ctx.fillRect(0, 0, GAME_WIDTH, GAME_HEIGHT);

    // Victory card
    ctx.fillStyle = 'rgba(15, 23, 42, 0.94)';
    ctx.strokeStyle = '#34d399';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(cx - w / 2, cy - h / 2, w, h, 14);
    ctx.fill();
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.font = '800 22px system-ui, -apple-system, sans-serif';
    ctx.fillStyle = '#6ee7b7';
    ctx.fillText(`LEVEL ${state.level.number} COMPLETE!`, cx, cy - 52);

    ctx.font = '600 13px system-ui, -apple-system, sans-serif';
    ctx.fillStyle = '#cbd5e1';
    ctx.fillText('Both Auxiliary Doors Powered & Open', cx, cy - 26);

    // Stats summary
    ctx.font = '600 13px system-ui, -apple-system, sans-serif';
    ctx.fillStyle = '#fef08a';
    ctx.fillText(
      `Heat: ${state.heatCollected}   •   Embers: ${state.embersHarvested}   •   Doors: 2/2`,
      cx,
      cy + 8
    );

    // Action prompts
    if (state.level.number === 1) {
      ctx.fillStyle = '#34d399';
      ctx.beginPath();
      ctx.roundRect(cx - 110, cy + 28, 220, 34, 8);
      ctx.fill();
      ctx.font = '700 13px system-ui, -apple-system, sans-serif';
      ctx.fillStyle = '#0f172a';
      ctx.fillText('Press ENTER for Level 2', cx, cy + 50);
    }

    ctx.font = '500 12px system-ui, -apple-system, sans-serif';
    ctx.fillStyle = '#94a3b8';
    ctx.fillText('Press R to Replay Level', cx, cy + 82);

    ctx.restore();
  }

  function drawIcebergs() {
    for (const berg of state.icebergs) {
      const r = berg.radius;
      const bob = Math.sin(state.elapsed * 2.5 + berg.phase) * 2;

      ctx.save();
      ctx.translate(berg.x, berg.y + bob);

      // Animated waterline ripple ring
      ctx.strokeStyle = 'rgba(186, 230, 253, 0.35)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.ellipse(0, r * 0.48, r * 1.12, r * 0.42, 0, 0, Math.PI * 2);
      ctx.stroke();

      // Deep submerged ice base
      ctx.fillStyle = '#0369a1';
      ctx.beginPath();
      ctx.moveTo(-r * 0.95, r * 0.35);
      ctx.lineTo(-r * 0.55, -r * 0.75);
      ctx.lineTo(r * 0.12, -r * 0.98);
      ctx.lineTo(r * 0.72, -r * 0.58);
      ctx.lineTo(r * 0.95, r * 0.35);
      ctx.closePath();
      ctx.fill();

      // Mid-tone crystalline ice facet
      ctx.fillStyle = '#7dd3fc';
      ctx.beginPath();
      ctx.moveTo(-r * 0.55, -r * 0.75);
      ctx.lineTo(r * 0.12, -r * 0.98);
      ctx.lineTo(r * 0.35, r * 0.25);
      ctx.lineTo(-r * 0.45, r * 0.3);
      ctx.closePath();
      ctx.fill();

      // Bright sunlit snow ridge
      ctx.fillStyle = '#f0f9ff';
      ctx.beginPath();
      ctx.moveTo(-r * 0.22, -r * 0.62);
      ctx.lineTo(r * 0.12, -r * 0.98);
      ctx.lineTo(r * 0.6, -r * 0.45);
      ctx.lineTo(r * 0.25, -r * 0.2);
      ctx.closePath();
      ctx.fill();

      ctx.restore();
    }
  }

  function drawStateOverlay() {
    if (state.mode === 'playing' || state.mode === 'won') return;

    const cx = GAME_WIDTH / 2;
    const cy = GAME_HEIGHT / 2;

    ctx.save();
    ctx.fillStyle = 'rgba(15, 23, 42, 0.56)';
    ctx.fillRect(0, 0, GAME_WIDTH, GAME_HEIGHT);

    if (state.mode === 'menu') {
      const w = 420;
      const h = 210;
      ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(cx - w / 2, cy - h / 2, w, h, 14);
      ctx.fill();
      ctx.stroke();

      ctx.textAlign = 'center';
      ctx.font = '800 28px system-ui, -apple-system, sans-serif';
      ctx.fillStyle = '#f8fafc';
      ctx.fillText('FJORD THERMOPHILE', cx, cy - 42);

      ctx.font = '500 13px system-ui, -apple-system, sans-serif';
      ctx.fillStyle = '#94a3b8';
      ctx.fillText('Align  •  Harvest Heat  •  Power Auxiliary Doors', cx, cy - 12);

      ctx.fillStyle = '#fb923c';
      ctx.beginPath();
      ctx.roundRect(cx - 110, cy + 16, 220, 38, 8);
      ctx.fill();
      ctx.font = '700 14px system-ui, -apple-system, sans-serif';
      ctx.fillStyle = '#0f172a';
      ctx.fillText('Press ENTER to Play', cx, cy + 40);

      ctx.font = '500 11px system-ui, -apple-system, sans-serif';
      ctx.fillStyle = '#64748b';
      ctx.fillText('WASD / Arrows Move  •  Space / Shift Dash  •  P Pause', cx, cy + 82);
    } else if (state.mode === 'paused') {
      const w = 300;
      const h = 136;
      ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(cx - w / 2, cy - h / 2, w, h, 12);
      ctx.fill();
      ctx.stroke();

      ctx.textAlign = 'center';
      ctx.font = '800 24px system-ui, -apple-system, sans-serif';
      ctx.fillStyle = '#fbbf24';
      ctx.fillText('PAUSED', cx, cy - 12);
      ctx.font = '600 13px system-ui, -apple-system, sans-serif';
      ctx.fillStyle = '#cbd5e1';
      ctx.fillText('Press P or ESC to Resume', cx, cy + 26);
    } else if (state.mode === 'lost') {
      const w = 340;
      const h = 168;
      ctx.fillStyle = 'rgba(15, 23, 42, 0.94)';
      ctx.strokeStyle = '#fb7185';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(cx - w / 2, cy - h / 2, w, h, 14);
      ctx.fill();
      ctx.stroke();

      ctx.textAlign = 'center';
      ctx.font = '800 24px system-ui, -apple-system, sans-serif';
      ctx.fillStyle = '#fb7185';
      ctx.fillText('THERMAL DEPLETED', cx, cy - 34);
      ctx.font = '500 13px system-ui, -apple-system, sans-serif';
      ctx.fillStyle = '#cbd5e1';
      ctx.fillText(`Heat Collected: ${state.heatCollected}  •  Embers: ${state.embersHarvested}`, cx, cy);

      ctx.fillStyle = '#fb7185';
      ctx.beginPath();
      ctx.roundRect(cx - 100, cy + 22, 200, 34, 8);
      ctx.fill();
      ctx.font = '700 13px system-ui, -apple-system, sans-serif';
      ctx.fillStyle = '#0f172a';
      ctx.fillText('Press R to Retry', cx, cy + 44);
    }

    ctx.restore();
  }

  function render() {
    drawSky();
    drawMountains();
    drawGlaciers();
    drawFrozenWater();
    drawThermalVents();
    drawDoors();
    drawIcebergs();
    drawEmbers();
    if (state.mode === 'playing') {
      drawObjectiveIndicators();
    }
    drawSnowyForeground();
    drawAlignmentVector();
    drawPlayer();
    drawFeedback();
    drawSnowfall();

    // Subtle warm edge pulse on heat collection
    if (state.collectFlash > 0) {
      const flashAlpha = (state.collectFlash / 0.28) * 0.14;
      ctx.fillStyle = `rgba(251, 146, 60, ${flashAlpha})`;
      ctx.fillRect(0, 0, GAME_WIDTH, GAME_HEIGHT);
    }

    // Subtle icy low-battery vignette warning
    if (state.mode === 'playing' && state.batteries.thermal.level < 25) {
      const dangerPulse = 0.18 + Math.sin(state.elapsed * 7) * 0.08;
      const vig = ctx.createRadialGradient(
        GAME_WIDTH / 2,
        GAME_HEIGHT / 2,
        GAME_WIDTH * 0.28,
        GAME_WIDTH / 2,
        GAME_HEIGHT / 2,
        GAME_WIDTH * 0.62
      );
      vig.addColorStop(0, 'rgba(56, 189, 248, 0)');
      vig.addColorStop(1, `rgba(225, 29, 72, ${dangerPulse})`);
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, GAME_WIDTH, GAME_HEIGHT);
    }

    if (state.mode !== 'menu') {
      drawHUD();
      drawBatteryHUD();
      drawLevelBanner();
      drawControlHints();
    }
    drawVictoryScreen();
    drawStateOverlay();
  }

  function gameLoop(timestamp) {
    if (!state.lastTime) {
      state.lastTime = timestamp;
    }

    // Clamp delta time to avoid huge jumps when switching tabs
    const dt = Math.min((timestamp - state.lastTime) / 1000, 0.05);
    state.lastTime = timestamp;
    state.fps = dt > 0 ? Math.round(1 / dt) : 0;

    update(dt);
    render();

    window.requestAnimationFrame(gameLoop);
  }

  function init() {
    configureCanvas();
    resizeDisplay();
    window.addEventListener('resize', () => {
      configureCanvas();
      resizeDisplay();
    });
    window.addEventListener('keydown', (event) => handleKeyChange(event, true));
    window.addEventListener('keyup', (event) => handleKeyChange(event, false));
    window.addEventListener('blur', () => {
      keys.up = false;
      keys.down = false;
      keys.left = false;
      keys.right = false;
    });
    window.requestAnimationFrame(gameLoop);
  }

  init();
})();
