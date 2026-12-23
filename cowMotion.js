/**
 * Oil Motion 2D Pointer-Follow Cow Animator (Full-Screen Fluid Runtime)
 * Two-layer critically-damped `smoothDamp` physics (gaze + camera parallax)
 * ported from `.agents/skills/oil-motion/assets/interactive-motion.ts`,
 * with exact Porter-Duff bilinear blending over pre-sliced 768px WebP tiles.
 */

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

export function smoothDamp(current, target, velocity, smoothTime, maxSpeed, deltaTime) {
  const safeTime = Math.max(0.0001, smoothTime);
  const omega = 2 / safeTime;
  const x = omega * deltaTime;
  const decay = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
  const originalTarget = target;
  const maxChange = maxSpeed * safeTime;
  const change = clamp(current - target, -maxChange, maxChange);
  const limitedTarget = current - change;
  const temp = (velocity + omega * change) * deltaTime;
  let nextVelocity = (velocity - omega * temp) * decay;
  let nextPosition = limitedTarget + (change + temp) * decay;

  if ((originalTarget - current > 0) === (nextPosition > originalTarget)) {
    nextPosition = originalTarget;
    nextVelocity = 0;
  }
  return [nextPosition, nextVelocity];
}

// Strictly monotonic smooth blend across [0, 1] with zero dead zones
const softBlend = (t) => {
  const u = clamp(t, 0, 1);
  return 0.6 * u + 0.4 * (u * u * (3 - 2 * u));
};

/**
 * Compute continuous bilinear tile weights in fixed top-left -> bottom-right order.
 * Eliminates threshold pops across sector midpoints (0.5) and cardinal axes (0).
 */
export function computeTileWeights(posX, posY) {
  const gx = clamp(posX + 1, 0, 2);
  const gy = clamp(posY + 1, 0, 2);

  const c0 = Math.min(1, Math.floor(gx));
  const c1 = Math.min(2, c0 + 1);
  const r0 = Math.min(1, Math.floor(gy));
  const r1 = Math.min(2, r0 + 1);

  const fx = softBlend(gx - c0);
  const fy = softBlend(gy - r0);

  return [
    { c: c0, r: r0, w: (1 - fx) * (1 - fy) },
    { c: c1, r: r0, w: fx * (1 - fy) },
    { c: c0, r: r1, w: (1 - fx) * fy },
    { c: c1, r: r1, w: fx * fy }
  ];
}

export function initCowMotion(options = {}) {
  const canvas = options.canvas || document.getElementById('cow-canvas');
  const stage = options.stage || document.getElementById('cow-stage');
  const hint = options.hint || document.getElementById('cow-hint');
  if (!canvas || !stage) return null;

  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) return null;

  const manifest = {
    atlasUrl: options.atlasUrl || 'assets/cow-atlas.webp',
    columns: 3,
    rows: 3,
    cellSize: 768,
    headAnchor: [0.29, 0.34],
    smoothTime: 0.20,
    cameraSmoothTime: 0.34,
    maxSpeed: 5.0,
    bleed: 1.06,
    ...options
  };

  const reducedMotion = Boolean(
    window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );

  // Layer 1: Gaze / head orientation state
  let posX = 0;
  let posY = 0;
  let velX = 0;
  let velY = 0;
  let targetX = 0;
  let targetY = 0;

  // Layer 2: Slower camera parallax state
  let camX = 0;
  let camY = 0;
  let camVelX = 0;
  let camVelY = 0;
  let camTargetX = 0;
  let camTargetY = 0;

  // Cached viewport + cover geometry (zero layout reads inside rAF)
  let vw = 0;
  let vh = 0;
  let dpr = 1;
  let focalX = 0.50;
  const focalY = 0.47;
  let baseSize = 0;
  let baseDx = 0;
  let baseDy = 0;
  let headScreenX = 0;
  let headScreenY = 0;
  let pointerRadius = 320;

  let startTime = 0;
  let lastTime = 0;
  let raf = 0;
  let atlasReady = false;
  let hintHidden = false;
  let destroyed = false;
  let tileCanvases = null;

  const atlasImg = new Image();
  atlasImg.decoding = 'async';

  const syncViewport = () => {
    vw = Math.max(1, window.innerWidth || document.documentElement.clientWidth || 1024);
    vh = Math.max(1, window.innerHeight || document.documentElement.clientHeight || 768);
    dpr = Math.min(window.devicePixelRatio || 1, 1.75);

    const pw = Math.round(vw * dpr);
    const ph = Math.round(vh * dpr);
    if (canvas.width !== pw || canvas.height !== ph) {
      canvas.width = pw;
      canvas.height = ph;
    }

    const aspect = vw / vh;
    const tAspect = clamp((aspect - 0.75) / (1.15 - 0.75), 0, 1);
    focalX = 0.38 + (0.50 - 0.38) * tAspect;

    baseSize = Math.max(vw, vh) * manifest.bleed;
    baseDx = clamp(vw * 0.5 - baseSize * focalX, vw - baseSize, 0);
    baseDy = clamp(vh * 0.5 - baseSize * focalY, vh - baseSize, 0);

    headScreenX = baseDx + baseSize * manifest.headAnchor[0];
    headScreenY = baseDy + baseSize * manifest.headAnchor[1];
    pointerRadius = Math.max(220, Math.min(vw, vh) * 0.44);
  };

  const sliceAtlas = () => {
    const { columns, rows, cellSize } = manifest;
    const slices = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < columns; c++) {
        const tile = document.createElement('canvas');
        tile.width = cellSize;
        tile.height = cellSize;
        const tctx = tile.getContext('2d', { alpha: false });
        tctx.imageSmoothingEnabled = true;
        tctx.imageSmoothingQuality = 'high';
        tctx.drawImage(
          atlasImg,
          c * cellSize,
          r * cellSize,
          cellSize,
          cellSize,
          0,
          0,
          cellSize,
          cellSize
        );
        slices.push(tile);
      }
    }
    tileCanvases = slices;
  };

  const render = (now = 0) => {
    if (!atlasReady || !tileCanvases || destroyed) return;
    if (!vw || !vh) syncViewport();

    if (!startTime && now) startTime = now;
    const elapsed = startTime && now ? (now - startTime) / 1000 : 0;
    const breathScale = reducedMotion ? 1 : 1 + Math.sin(elapsed * 1.15) * 0.0035;
    const size = baseSize * breathScale;

    const uncappedDx = baseDx - (size - baseSize) * focalX;
    const uncappedDy = baseDy - (size - baseSize) * focalY;

    const leftBleed = -uncappedDx;
    const rightBleed = uncappedDx + size - vw;
    const topBleed = -uncappedDy;
    const bottomBleed = uncappedDy + size - vh;

    const panLimitX = Math.max(0, Math.min(22, leftBleed, rightBleed));
    const panLimitY = Math.max(0, Math.min(18, topBleed, bottomBleed));

    const panX = reducedMotion ? 0 : -camX * panLimitX;
    const panY = reducedMotion ? 0 : -camY * panLimitY;

    const dx = clamp(uncappedDx + panX, vw - size, 0) * dpr;
    const dy = clamp(uncappedDy + panY, vh - size, 0) * dpr;
    const drawSize = size * dpr;

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    const tiles = computeTileWeights(posX, posY);
    let accum = 0;
    for (let i = 0; i < tiles.length; i++) {
      const tile = tiles[i];
      if (tile.w <= 0.0005) continue;
      accum += tile.w;
      ctx.globalAlpha = tile.w / accum;
      ctx.drawImage(tileCanvases[tile.r * 3 + tile.c], dx, dy, drawSize, drawSize);
    }
    ctx.globalAlpha = 1;
  };

  const tick = (now) => {
    raf = 0;
    if (destroyed || document.hidden) return;
    const deltaTime = lastTime ? Math.min((now - lastTime) / 1000, 1 / 24) : 1 / 60;
    lastTime = now;

    if (reducedMotion) {
      posX = 0;
      posY = 0;
      velX = 0;
      velY = 0;
      camX = 0;
      camY = 0;
      camVelX = 0;
      camVelY = 0;
      render(now);
      return;
    }

    [posX, velX] = smoothDamp(posX, targetX, velX, manifest.smoothTime, manifest.maxSpeed, deltaTime);
    [posY, velY] = smoothDamp(posY, targetY, velY, manifest.smoothTime, manifest.maxSpeed, deltaTime);
    [camX, camVelX] = smoothDamp(
      camX,
      camTargetX,
      camVelX,
      manifest.cameraSmoothTime,
      manifest.maxSpeed * 0.6,
      deltaTime
    );
    [camY, camVelY] = smoothDamp(
      camY,
      camTargetY,
      camVelY,
      manifest.cameraSmoothTime,
      manifest.maxSpeed * 0.6,
      deltaTime
    );

    render(now);
    raf = requestAnimationFrame(tick);
  };

  const startLoop = () => {
    if (!raf && !destroyed && atlasReady && !reducedMotion && !document.hidden) {
      lastTime = 0;
      raf = requestAnimationFrame(tick);
    }
  };

  const stopLoop = () => {
    if (raf) {
      cancelAnimationFrame(raf);
      raf = 0;
    }
    lastTime = 0;
  };

  const updatePointerTarget = (clientX, clientY) => {
    if (reducedMotion) return;
    if (!vw || !vh) syncViewport();
    const nx = Math.tanh((clientX - headScreenX) / pointerRadius);
    const ny = Math.tanh((clientY - headScreenY) / pointerRadius);
    targetX = nx;
    targetY = ny;
    camTargetX = nx * 0.65;
    camTargetY = ny * 0.65;

    if (!hintHidden && hint) {
      hintHidden = true;
      hint.classList.add('is-hidden');
    }
    startLoop();
  };

  const resetTarget = () => {
    targetX = 0;
    targetY = 0;
    camTargetX = 0;
    camTargetY = 0;
    startLoop();
  };

  const onPointerMove = (e) => updatePointerTarget(e.clientX, e.clientY);
  const onPointerDown = (e) => updatePointerTarget(e.clientX, e.clientY);
  const onTouchMove = (e) => {
    if (e.touches && e.touches[0]) {
      updatePointerTarget(e.touches[0].clientX, e.touches[0].clientY);
    }
  };
  const onResize = () => {
    syncViewport();
    render(performance.now());
  };
  const onVisibilityChange = () => {
    if (document.hidden) {
      stopLoop();
    } else {
      startLoop();
    }
  };

  syncViewport();

  atlasImg.addEventListener('load', () => {
    sliceAtlas();
    atlasReady = true;
    canvas.classList.add('is-ready');
    render(performance.now());
    startLoop();
  });

  atlasImg.src = manifest.atlasUrl;

  window.addEventListener('pointermove', onPointerMove, { passive: true });
  window.addEventListener('pointerdown', onPointerDown, { passive: true });
  window.addEventListener('touchmove', onTouchMove, { passive: true });
  document.documentElement.addEventListener('mouseleave', resetTarget, { passive: true });
  window.addEventListener('blur', resetTarget, { passive: true });
  window.addEventListener('resize', onResize, { passive: true });
  document.addEventListener('visibilitychange', onVisibilityChange);

  return {
    setGaze(nx, ny, snap = false) {
      if (destroyed) return;
      const cx = clamp(Number(nx) || 0, -1, 1);
      const cy = clamp(Number(ny) || 0, -1, 1);
      targetX = cx;
      targetY = cy;
      camTargetX = cx * 0.65;
      camTargetY = cy * 0.65;
      if (snap && !reducedMotion) {
        posX = cx;
        posY = cy;
        velX = 0;
        velY = 0;
        camX = camTargetX;
        camY = camTargetY;
        camVelX = 0;
        camVelY = 0;
        render(performance.now());
      } else {
        startLoop();
      }
    },
    getState() {
      return {
        nx: Number(posX.toFixed(4)),
        ny: Number(posY.toFixed(4)),
        camX: Number(camX.toFixed(4)),
        camY: Number(camY.toFixed(4)),
        targetX: Number(targetX.toFixed(4)),
        targetY: Number(targetY.toFixed(4)),
        atlasReady,
        reducedMotion,
        vw,
        vh
      };
    },
    destroy() {
      destroyed = true;
      stopLoop();
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('touchmove', onTouchMove);
      document.documentElement.removeEventListener('mouseleave', resetTarget);
      window.removeEventListener('blur', resetTarget);
      window.removeEventListener('resize', onResize);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    }
  };
}

const boot = () => {
  if (document.getElementById('cow-canvas')) {
    window.__cowMotion = initCowMotion();
  }
};

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }
}
