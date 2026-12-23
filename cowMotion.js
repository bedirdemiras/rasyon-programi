/**
 * Oil Motion 2D Polar 24-FPS Cow Animator
 * - Snappy critically-damped `smoothDamp` physics (gaze 0.085s, camera parallax 0.18s)
 * - Asymmetric viewport-edge pointer normalization so all quadrants (including top-right) reach r = 1.0
 * - 8 directions x 24 progressive frames (192 frames total) composited over 1536px master plate
 */

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

const softBlend = (t) => {
  const u = clamp(t, 0, 1);
  return u * u * (3 - 2 * u);
};

export const DIRECTION_DEFS = [
  { key: 'right',      angleDeg: 0,   atlas: 'assets/motion/dir_right.webp' },
  { key: 'down-right', angleDeg: 45,  atlas: 'assets/motion/dir_down_right.webp' },
  { key: 'down',       angleDeg: 90,  atlas: 'assets/motion/dir_down.webp' },
  { key: 'down-left',  angleDeg: 135, atlas: 'assets/motion/dir_down_left.webp' },
  { key: 'left',       angleDeg: 180, atlas: 'assets/motion/dir_left.webp' },
  { key: 'up-left',    angleDeg: 225, atlas: 'assets/motion/dir_up_left.webp' },
  { key: 'up',         angleDeg: 270, atlas: 'assets/motion/dir_up.webp' },
  { key: 'up-right',   angleDeg: 315, atlas: 'assets/motion/dir_up_right.webp' }
];

// Load priority puts upper/side interactive directions first
const LOAD_PRIORITY_KEYS = [
  'up-right', 'up', 'right', 'left', 'up-left', 'down-right', 'down', 'down-left'
];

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

/**
 * Map normalized gaze vector (posX, posY) in unit disk to adjacent 45-deg sectors
 * and 24-frame radial index [0..23].
 */
export function computePolarLookup(posX, posY) {
  const rawR = clamp(Math.hypot(posX, posY), 0, 1);
  const r = rawR >= 0.998 ? 1 : rawR;
  const rawDeg = r > 1e-6 ? (Math.atan2(posY, posX) * 180) / Math.PI : 0;
  const angleDeg = ((rawDeg % 360) + 360) % 360;

  const sector = (angleDeg / 45) % 8;
  const idxA = Math.floor(sector) % 8;
  const idxB = (idxA + 1) % 8;
  const angT = softBlend(sector - Math.floor(sector));

  const frameFloat = r * 23;
  const f0 = clamp(Math.floor(frameFloat), 0, 23);
  const f1 = clamp(f0 + 1, 0, 23);
  const ft = frameFloat - f0;

  const dirA = DIRECTION_DEFS[idxA].key;
  const dirB = DIRECTION_DEFS[idxB].key;
  const primaryDir = angT > 0.5 ? dirB : dirA;

  return {
    r,
    angleDeg,
    dirA,
    dirB,
    primaryDir,
    angT,
    frameFloat,
    f0,
    f1,
    ft,
    frameIndex: Math.round(frameFloat)
  };
}

export function initCowMotion(options = {}) {
  const canvas = options.canvas || document.getElementById('cow-canvas');
  const stage = options.stage || document.getElementById('cow-stage');
  const hint = options.hint || document.getElementById('cow-hint');
  if (!canvas || !stage) return null;

  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) return null;

  const manifest = {
    masterUrl: options.masterUrl || 'assets/cow-master.webp',
    roi: { x: 0.0, y: 0.02, w: 0.58, h: 0.96 },
    frameWidth: 360,
    frameHeight: 600,
    columns: 6,
    rows: 4,
    framesPerTransition: 24,
    headAnchor: [0.29, 0.34],
    smoothTime: 0.070,
    cameraSmoothTime: 0.16,
    maxSpeed: 16.0,
    bleed: 1.06,
    ...options
  };

  const reducedMotion = Boolean(
    window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );

  // Layer 1: Snappy gaze physics
  let posX = 0;
  let posY = 0;
  let velX = 0;
  let velY = 0;
  let targetX = 0;
  let targetY = 0;

  // Layer 2: Subtle camera parallax
  let camX = 0;
  let camY = 0;
  let camVelX = 0;
  let camVelY = 0;
  let camTargetX = 0;
  let camTargetY = 0;

  // Cached viewport + cover geometry (zero layout thrash inside rAF)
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
  let reachLeft = 200;
  let reachRight = 400;
  let reachUp = 150;
  let reachDown = 350;

  let startTime = 0;
  let lastTime = 0;
  let raf = 0;
  let masterReady = false;
  let loadedDirs = 0;
  let hintHidden = false;
  let destroyed = false;

  const masterImg = new Image();
  masterImg.decoding = 'async';

  const dirImages = new Map();
  const dirReady = new Map();

  // Reusable ROI offscreen canvas prevents feathered edge double-darkening during blends
  const roiScratch = document.createElement('canvas');
  roiScratch.width = manifest.frameWidth;
  roiScratch.height = manifest.frameHeight;
  const roiCtx = roiScratch.getContext('2d');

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

    // Asymmetric reaches guarantee every viewport corner hits r = 1.0 cleanly
    reachRight = Math.max(140, (vw - headScreenX) * 0.78);
    reachLeft = Math.max(140, headScreenX * 0.78);
    reachDown = Math.max(140, (vh - headScreenY) * 0.78);
    reachUp = Math.max(100, headScreenY * 0.75);
  };

  const drawFrameFromDir = (targetCtx, dirKey, frameIdx, dx, dy, dw, dh) => {
    const img = dirImages.get(dirKey);
    const col = frameIdx % manifest.columns;
    const row = Math.floor(frameIdx / manifest.columns);
    const sx = col * manifest.frameWidth;
    const sy = row * manifest.frameHeight;
    targetCtx.drawImage(img, sx, sy, manifest.frameWidth, manifest.frameHeight, dx, dy, dw, dh);
  };

  const render = (now = 0) => {
    if (!masterReady || destroyed) return;
    if (!vw || !vh) syncViewport();

    if (!startTime && now) startTime = now;
    const elapsed = startTime && now ? (now - startTime) / 1000 : 0;
    const breathScale = reducedMotion ? 1 : 1 + Math.sin(elapsed * 1.15) * 0.0032;
    const size = baseSize * breathScale;

    const uncappedDx = baseDx - (size - baseSize) * focalX;
    const uncappedDy = baseDy - (size - baseSize) * focalY;

    const panLimitX = Math.max(0, Math.min(20, -uncappedDx, uncappedDx + size - vw));
    const panLimitY = Math.max(0, Math.min(16, -uncappedDy, uncappedDy + size - vh));

    const panX = reducedMotion ? 0 : -camX * panLimitX;
    const panY = reducedMotion ? 0 : -camY * panLimitY;

    const dx = clamp(uncappedDx + panX, vw - size, 0) * dpr;
    const dy = clamp(uncappedDy + panY, vh - size, 0) * dpr;
    const drawSize = size * dpr;

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.globalAlpha = 1;
    ctx.drawImage(masterImg, dx, dy, drawSize, drawSize);

    const lookup = computePolarLookup(posX, posY);
    if (reducedMotion || lookup.r <= 0.005) return;

    const candidates = [];
    const pushDir = (dirKey, dirW) => {
      if (dirW <= 0.005 || !dirReady.get(dirKey)) return;
      if (lookup.ft <= 0.02 || lookup.f0 === lookup.f1) {
        candidates.push({ dirKey, frame: lookup.f0, w: dirW });
      } else if (lookup.ft >= 0.98) {
        candidates.push({ dirKey, frame: lookup.f1, w: dirW });
      } else {
        candidates.push({ dirKey, frame: lookup.f0, w: dirW * (1 - lookup.ft) });
        candidates.push({ dirKey, frame: lookup.f1, w: dirW * lookup.ft });
      }
    };

    pushDir(lookup.dirA, 1 - lookup.angT);
    pushDir(lookup.dirB, lookup.angT);

    if (candidates.length === 0) return;

    const { roi, frameWidth, frameHeight } = manifest;
    const roiDx = dx + roi.x * drawSize;
    const roiDy = dy + roi.y * drawSize;
    const roiDw = roi.w * drawSize;
    const roiDh = roi.h * drawSize;

    if (candidates.length === 1) {
      drawFrameFromDir(ctx, candidates[0].dirKey, candidates[0].frame, roiDx, roiDy, roiDw, roiDh);
      return;
    }

    // Compose multi-frame blend into clean ROI buffer first so edge feathering stays exact
    roiCtx.clearRect(0, 0, frameWidth, frameHeight);
    roiCtx.imageSmoothingEnabled = true;
    roiCtx.imageSmoothingQuality = 'high';
    let accum = 0;
    for (let i = 0; i < candidates.length; i++) {
      const item = candidates[i];
      accum += item.w;
      roiCtx.globalAlpha = item.w / accum;
      drawFrameFromDir(roiCtx, item.dirKey, item.frame, 0, 0, frameWidth, frameHeight);
    }
    roiCtx.globalAlpha = 1;
    ctx.drawImage(roiScratch, roiDx, roiDy, roiDw, roiDh);
  };

  const tick = (now) => {
    raf = 0;
    if (destroyed || document.hidden) return;
    const deltaTime = lastTime ? Math.min((now - lastTime) / 1000, 1 / 8) : 1 / 60;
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
      manifest.maxSpeed * 0.45,
      deltaTime
    );
    [camY, camVelY] = smoothDamp(
      camY,
      camTargetY,
      camVelY,
      manifest.cameraSmoothTime,
      manifest.maxSpeed * 0.45,
      deltaTime
    );

    render(now);
    raf = requestAnimationFrame(tick);
  };

  const startLoop = () => {
    if (!raf && !destroyed && masterReady && !reducedMotion && !document.hidden) {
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

    let rawX = clamp((clientX - headScreenX) / (clientX >= headScreenX ? reachRight : reachLeft), -1, 1);
    let rawY = clamp((clientY - headScreenY) / (clientY >= headScreenY ? reachDown : reachUp), -1, 1);
    const len = Math.hypot(rawX, rawY);
    if (len > 1) {
      rawX /= len;
      rawY /= len;
    }

    targetX = rawX;
    targetY = rawY;
    camTargetX = rawX * 0.6;
    camTargetY = rawY * 0.6;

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
    if (document.hidden) stopLoop();
    else startLoop();
  };

  syncViewport();

  masterImg.addEventListener('load', () => {
    masterReady = true;
    canvas.classList.add('is-ready');
    render(performance.now());
    startLoop();
  });
  masterImg.src = manifest.masterUrl;

  for (const key of LOAD_PRIORITY_KEYS) {
    const def = DIRECTION_DEFS.find((d) => d.key === key);
    if (!def) continue;
    dirReady.set(def.key, false);
    const img = new Image();
    img.decoding = 'async';
    img.addEventListener('load', () => {
      dirReady.set(def.key, true);
      loadedDirs++;
      render(performance.now());
    });
    img.src = def.atlas;
    dirImages.set(def.key, img);
  }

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
      let cx = Number(nx) || 0;
      let cy = Number(ny) || 0;
      const len = Math.hypot(cx, cy);
      if (len > 1) {
        cx /= len;
        cy /= len;
      }
      targetX = cx;
      targetY = cy;
      camTargetX = cx * 0.6;
      camTargetY = cy * 0.6;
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
      const lookup = computePolarLookup(posX, posY);
      return {
        nx: Number(posX.toFixed(4)),
        ny: Number(posY.toFixed(4)),
        camX: Number(camX.toFixed(4)),
        camY: Number(camY.toFixed(4)),
        targetX: Number(targetX.toFixed(4)),
        targetY: Number(targetY.toFixed(4)),
        r: Number(lookup.r.toFixed(4)),
        angleDeg: Number(lookup.angleDeg.toFixed(1)),
        primaryDir: lookup.primaryDir,
        frameIndex: lookup.frameIndex,
        atlasReady: masterReady,
        allReady: masterReady && loadedDirs === DIRECTION_DEFS.length,
        loadedDirs,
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
