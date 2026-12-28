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

  // Game state
  const state = {
    elapsed: 0,
    fps: 0,
    lastTime: 0,
  };

  function update(dt) {
    state.elapsed += dt;
  }

  function render() {
    // Clear frame
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(0, 0, GAME_WIDTH, GAME_HEIGHT);

    // Subtle background grid
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.12)';
    ctx.lineWidth = 1;
    const gridSize = 40;

    ctx.beginPath();
    for (let x = gridSize; x < GAME_WIDTH; x += gridSize) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, GAME_HEIGHT);
    }
    for (let y = gridSize; y < GAME_HEIGHT; y += gridSize) {
      ctx.moveTo(0, y);
      ctx.lineTo(GAME_WIDTH, y);
    }
    ctx.stroke();

    // Animated pulse indicator to verify the game loop is running
    const pulse = 18 + Math.sin(state.elapsed * 3) * 4;
    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    ctx.arc(GAME_WIDTH / 2, GAME_HEIGHT / 2 - 20, pulse, 0, Math.PI * 2);
    ctx.fill();

    // Status text
    ctx.fillStyle = '#f8fafc';
    ctx.font = '600 24px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Game Loop Initialized', GAME_WIDTH / 2, GAME_HEIGHT / 2 + 32);

    ctx.fillStyle = '#94a3b8';
    ctx.font = '14px system-ui, -apple-system, sans-serif';
    ctx.fillText(
      `Resolution: ${GAME_WIDTH}×${GAME_HEIGHT}  |  FPS: ${state.fps}`,
      GAME_WIDTH / 2,
      GAME_HEIGHT / 2 + 58
    );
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
    window.requestAnimationFrame(gameLoop);
  }

  init();
})();
