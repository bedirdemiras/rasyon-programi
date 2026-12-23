/**
 * Oil Motion 2D Pointer-Follow Cow Animator
 * Spring-damper physics (`smoothDamp`) ported from `.agents/skills/oil-motion/assets/interactive-motion.ts`,
 * paired with a 3x3 directional watercolor sprite atlas (`assets/cow-atlas.webp`).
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

// Sharpened smoothstep weight keeps each sector crisp while softly blending boundaries
const sharpen = (t) => {
  const u = clamp((t - 0.25) / 0.5, 0, 1);
  return u * u * (3 - 2 * u);
};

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
    cellSize: 512,
    headAnchor: [0.30, 0.34],
    smoothTime: 0.12,
    maxSpeed: 6.5,
    ...options
  };

  const reducedMotion = Boolean(
    window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );

  let posX = 0;
  let posY = 0;
  let velX = 0;
  let velY = 0;
  let targetX = 0;
  let targetY = 0;
  let lastTime = 0;
  let raf = 0;
  let atlasReady = false;
  let hintHidden = false;
  let destroyed = false;

  const atlasImg = new Image();
  atlasImg.decoding = 'async';

  const syncCanvasSize = () => {
    const rect = stage.getBoundingClientRect();
    const cssSize = Math.max(120, Math.round(rect.width));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const pxSize = Math.round(cssSize * dpr);
    if (canvas.width !== pxSize || canvas.height !== pxSize) {
      canvas.width = pxSize;
      canvas.height = pxSize;
    }
  };

  const drawTile = (col, row, alpha) => {
    if (alpha <= 0.005) return;
    const { cellSize } = manifest;
    const sx = col * cellSize;
    const sy = row * cellSize;
    ctx.globalAlpha = alpha;
    ctx.drawImage(atlasImg, sx, sy, cellSize, cellSize, 0, 0, canvas.width, canvas.height);
  };

  const render = () => {
    if (!atlasReady || destroyed) return;
    syncCanvasSize();

    const gx = clamp(posX + 1, 0, 2);
    const gy = clamp(posY + 1, 0, 2);

    const c0 = Math.min(1, Math.floor(gx));
    const c1 = Math.min(2, c0 + 1);
    const r0 = Math.min(1, Math.floor(gy));
    const r1 = Math.min(2, r0 + 1);

    const fx = sharpen(gx - c0);
    const fy = sharpen(gy - r0);

    const w00 = (1 - fx) * (1 - fy);
    const w10 = fx * (1 - fy);
    const w01 = (1 - fx) * fy;
    const w11 = fx * fy;

    // Draw dominant tile opaque first, then cross-dissolve neighbors cleanly
    const tiles = [
      { c: c0, r: r0, w: w00 },
      { c: c1, r: r0, w: w10 },
      { c: c0, r: r1, w: w01 },
      { c: c1, r: r1, w: w11 }
    ].sort((a, b) => b.w - a.w);

    ctx.globalAlpha = 1;
    const primary = tiles[0];
    drawTile(primary.c, primary.r, 1);

    for (let i = 1; i < tiles.length; i++) {
      if (tiles[i].w > 0.01) {
        drawTile(tiles[i].c, tiles[i].r, tiles[i].w);
      }
    }
    ctx.globalAlpha = 1;

    if (!reducedMotion) {
      canvas.style.transform = `scale(1.015) translate(${(posX * 2.5).toFixed(2)}px, ${(posY * 2).toFixed(2)}px)`;
    }
  };

  const tick = (now) => {
    raf = 0;
    if (destroyed) return;
    const deltaTime = lastTime ? Math.min((now - lastTime) / 1000, 1 / 24) : 1 / 60;
    lastTime = now;

    if (reducedMotion) {
      posX = 0;
      posY = 0;
      velX = 0;
      velY = 0;
    } else {
      [posX, velX] = smoothDamp(posX, targetX, velX, manifest.smoothTime, manifest.maxSpeed, deltaTime);
      [posY, velY] = smoothDamp(posY, targetY, velY, manifest.smoothTime, manifest.maxSpeed, deltaTime);
    }

    render();

    if (
      !reducedMotion &&
      (Math.abs(targetX - posX) > 0.002 ||
        Math.abs(targetY - posY) > 0.002 ||
        Math.abs(velX) > 0.002 ||
        Math.abs(velY) > 0.002)
    ) {
      raf = requestAnimationFrame(tick);
    } else {
      lastTime = 0;
    }
  };

  const schedule = () => {
    if (!raf && !destroyed && atlasReady) {
      raf = requestAnimationFrame(tick);
    }
  };

  const updatePointerTarget = (clientX, clientY) => {
    if (reducedMotion) return;
    const rect = stage.getBoundingClientRect();
    const anchorX = rect.left + rect.width * manifest.headAnchor[0];
    const anchorY = rect.top + rect.height * manifest.headAnchor[1];
    const radius = Math.max(220, Math.min(window.innerWidth, window.innerHeight) * 0.36);
    targetX = Math.tanh((clientX - anchorX) / radius);
    targetY = Math.tanh((clientY - anchorY) / radius);

    if (!hintHidden && hint) {
      hintHidden = true;
      hint.classList.add('is-hidden');
    }
    schedule();
  };

  const resetTarget = () => {
    targetX = 0;
    targetY = 0;
    schedule();
  };

  const onPointerMove = (e) => updatePointerMove(e.clientX, e.clientY);
  const updatePointerMove = (x, y) => updatePointerTarget(x, y);
  const onTouchMove = (e) => {
    if (e.touches && e.touches[0]) {
      updatePointerTarget(e.touches[0].clientX, e.touches[0].clientY);
    }
  };
  const onPointerDown = (e) => updatePointerTarget(e.clientX, e.clientY);
  const onResize = () => render();

  atlasImg.addEventListener('load', () => {
    atlasReady = true;
    canvas.classList.add('is-ready');
    render();
    if (Math.abs(targetX - posX) > 0.002 || Math.abs(targetY - posY) > 0.002) {
      schedule();
    }
  });

  atlasImg.src = manifest.atlasUrl;

  window.addEventListener('pointermove', onPointerMove, { passive: true });
  window.addEventListener('pointerdown', onPointerDown, { passive: true });
  window.addEventListener('touchmove', onTouchMove, { passive: true });
  document.documentElement.addEventListener('mouseleave', resetTarget, { passive: true });
  window.addEventListener('blur', resetTarget, { passive: true });
  window.addEventListener('resize', onResize, { passive: true });

  const controller = {
    setGaze(nx, ny, snap = false) {
      if (destroyed) return;
      targetX = clamp(Number(nx) || 0, -1, 1);
      targetY = clamp(Number(ny) || 0, -1, 1);
      if (snap && !reducedMotion) {
        posX = targetX;
        posY = targetY;
        velX = 0;
        velY = 0;
        render();
      } else {
        schedule();
      }
    },
    getState() {
      return {
        nx: Number(posX.toFixed(4)),
        ny: Number(posY.toFixed(4)),
        targetX: Number(targetX.toFixed(4)),
        targetY: Number(targetY.toFixed(4)),
        atlasReady,
        reducedMotion
      };
    },
    destroy() {
      destroyed = true;
      if (raf) cancelAnimationFrame(raf);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('touchmove', onTouchMove);
      document.documentElement.removeEventListener('mouseleave', resetTarget);
      window.removeEventListener('blur', resetTarget);
      window.removeEventListener('resize', onResize);
    }
  };

  return controller;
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
