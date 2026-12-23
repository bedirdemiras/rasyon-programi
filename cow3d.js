/**
 * Zero-CDN Offline WebGL2/WebGL1 glTF 2.0 3D Cow Runtime (`assets/models/cow.glb`)
 * - Pure binary glTF v2 parser (no Three.js, no external CDN)
 * - 52-joint linear blend skinning + dual-clip animation blending (`COW IDLE 1` <-> `COW WALK`)
 * - Smooth cursor look-at (neck + head bones) & gentle studio floor walking follow
 * - Soft procedural contact shadow & 3-point Swiss studio lighting
 */

const clamp = (v, min, max) => Math.min(max, Math.max(min, v));

const smoothstep = (e0, e1, x) => {
  const u = clamp((x - e0) / (e1 - e0), 0, 1);
  return u * u * (3 - 2 * u);
};

const wrapAngle = (a) => {
  let x = a;
  while (x > Math.PI) x -= Math.PI * 2;
  while (x < -Math.PI) x += Math.PI * 2;
  return x;
};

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

export function parseGlb(arrayBuffer) {
  const dv = new DataView(arrayBuffer);
  if (dv.byteLength < 20) throw new Error('GLB too small');
  const magic = dv.getUint32(0, true);
  if (magic !== 0x46546c67) throw new Error('Invalid GLB magic');
  const version = dv.getUint32(4, true);
  if (version !== 2) throw new Error('Unsupported GLB version: ' + version);

  let offset = 12;
  let json = null;
  let bin = null;
  while (offset + 8 <= dv.byteLength) {
    const chunkLen = dv.getUint32(offset, true);
    const chunkType = dv.getUint32(offset + 4, true);
    const start = offset + 8;
    const end = Math.min(dv.byteLength, start + chunkLen);
    if (chunkType === 0x4e4f534a) {
      const text = new TextDecoder('utf-8').decode(new Uint8Array(arrayBuffer, start, end - start));
      json = JSON.parse(text);
    } else if (chunkType === 0x004e4942) {
      bin = new Uint8Array(arrayBuffer, start, end - start);
    }
    offset = start + chunkLen;
  }
  if (!json || !bin) throw new Error('GLB missing JSON or BIN chunk');
  return { json, bin };
}

/**
 * Pure steering solver for gentle studio walking & head look-at toward cursorWorld (x, y, z).
 * Forward vector of model after M_fix is +X; rotY(heading) maps +X to (cos h, 0, -sin h).
 */
export function computeWalkSteering(cow, cursorWorld, dt) {
  const cx = clamp(cursorWorld.x, -2.35, 2.35);
  const cz = clamp(cursorWorld.z, -1.25, 1.35);
  const cy = Number.isFinite(cursorWorld.y) ? cursorWorld.y : 0.95;

  const dx = cx - cow.x;
  const dz = cz - cow.z;
  const dist = Math.hypot(dx, dz);

  let walkTarget = cow.isWalking ? dist > 0.56 : dist > 0.88;
  if (!cow.activeCursor) walkTarget = false;

  let targetHeading = cow.heading;
  if (walkTarget && dist > 0.05) {
    // rotY(h) forward = (cos h, -sin h) => h = atan2(-dz, dx)
    targetHeading = Math.atan2(-dz, dx);
  } else if (cow.activeCursor && dist > 0.2) {
    const desired = Math.atan2(-dz, dx);
    const diff = wrapAngle(desired - cow.heading);
    if (Math.abs(diff) > 1.15) {
      targetHeading = cow.heading + Math.sign(diff) * (Math.abs(diff) - 0.95);
    }
  }

  const dHead = wrapAngle(targetHeading - cow.heading);
  const [deltaHead, nextHeadingVel] = smoothDamp(
    0,
    dHead,
    cow.headingVel || 0,
    walkTarget ? 0.24 : 0.42,
    4.8,
    dt
  );
  const heading = wrapAngle(cow.heading + deltaHead);

  const targetSpeed = walkTarget ? smoothstep(0.50, 1.55, dist) * 1.15 : 0;
  const [currentSpeed, nextSpeedVel] = smoothDamp(
    cow.currentSpeed || 0,
    targetSpeed,
    cow.speedVel || 0,
    0.26,
    4.0,
    dt
  );
  const walkBlend = clamp(currentSpeed / 0.80, 0, 1);

  const move = currentSpeed * dt;
  const fwdX = Math.cos(heading);
  const fwdZ = -Math.sin(heading);

  const nextX = clamp(cow.x + fwdX * move, -2.35, 2.35);
  const nextZ = clamp(cow.z + fwdZ * move, -1.25, 1.35);

  // Relative yaw & pitch from cow's nose toward cursor
  const rightX = Math.sin(heading);
  const rightZ = Math.cos(heading);
  const gx = cx - nextX;
  const gz = cz - nextZ;
  const localFwd = gx * fwdX + gz * fwdZ;
  const localRight = gx * rightX + gz * rightZ;
  const rawYaw = Math.atan2(localRight, Math.max(0.25, localFwd));
  const headYawTarget = cow.activeCursor ? clamp(rawYaw, -0.82, 0.82) : 0;

  const dy = cy - 1.32;
  const horiz = Math.max(0.8, Math.hypot(gx, gz));
  const headPitchTarget = cow.activeCursor ? clamp(Math.atan2(dy, horiz), -0.34, 0.36) : 0;

  return {
    x: nextX,
    z: nextZ,
    heading,
    headingVel: nextHeadingVel,
    targetSpeed,
    currentSpeed,
    speedVel: nextSpeedVel,
    walkBlend,
    walkTarget,
    headYawTarget,
    headPitchTarget,
    dist
  };
}

// ---- Compact Column-Major Mat4 & Quat Math ----

function m4Identity(out) {
  out[0] = 1; out[1] = 0; out[2] = 0; out[3] = 0;
  out[4] = 0; out[5] = 1; out[6] = 0; out[7] = 0;
  out[8] = 0; out[9] = 0; out[10] = 1; out[11] = 0;
  out[12] = 0; out[13] = 0; out[14] = 0; out[15] = 1;
  return out;
}

function m4Mul(out, a, b) {
  const a00 = a[0], a01 = a[1], a02 = a[2], a03 = a[3];
  const a10 = a[4], a11 = a[5], a12 = a[6], a13 = a[7];
  const a20 = a[8], a21 = a[9], a22 = a[10], a23 = a[11];
  const a30 = a[12], a31 = a[13], a32 = a[14], a33 = a[15];

  for (let i = 0; i < 4; i++) {
    const o = i * 4;
    const b0 = b[o], b1 = b[o + 1], b2 = b[o + 2], b3 = b[o + 3];
    out[o]     = a00 * b0 + a10 * b1 + a20 * b2 + a30 * b3;
    out[o + 1] = a01 * b0 + a11 * b1 + a21 * b2 + a31 * b3;
    out[o + 2] = a02 * b0 + a12 * b1 + a22 * b2 + a32 * b3;
    out[o + 3] = a03 * b0 + a13 * b1 + a23 * b2 + a33 * b3;
  }
  return out;
}

function m4FromTRS(out, t, r, s) {
  const x = r[0], y = r[1], z = r[2], w = r[3];
  const x2 = x + x, y2 = y + y, z2 = z + z;
  const xx = x * x2, xy = x * y2, xz = x * z2;
  const yy = y * y2, yz = y * z2, zz = z * z2;
  const wx = w * x2, wy = w * y2, wz = w * z2;
  const sx = s[0], sy = s[1], sz = s[2];
  out[0] = (1 - (yy + zz)) * sx;
  out[1] = (xy + wz) * sx;
  out[2] = (xz - wy) * sx;
  out[3] = 0;
  out[4] = (xy - wz) * sy;
  out[5] = (1 - (xx + zz)) * sy;
  out[6] = (yz + wx) * sy;
  out[7] = 0;
  out[8] = (xz + wy) * sz;
  out[9] = (yz - wx) * sz;
  out[10] = (1 - (xx + yy)) * sz;
  out[11] = 0;
  out[12] = t[0];
  out[13] = t[1];
  out[14] = t[2];
  out[15] = 1;
  return out;
}

function m4Perspective(out, fovy, aspect, near, far) {
  const f = 1 / Math.tan(fovy * 0.5);
  const nf = 1 / (near - far);
  out[0] = f / aspect; out[1] = 0; out[2] = 0; out[3] = 0;
  out[4] = 0; out[5] = f; out[6] = 0; out[7] = 0;
  out[8] = 0; out[9] = 0; out[10] = (far + near) * nf; out[11] = -1;
  out[12] = 0; out[13] = 0; out[14] = 2 * far * near * nf; out[15] = 0;
  return out;
}

function m4LookAt(out, eye, center, up) {
  let zx = eye[0] - center[0], zy = eye[1] - center[1], zz = eye[2] - center[2];
  let len = Math.hypot(zx, zy, zz) || 1;
  zx /= len; zy /= len; zz /= len;

  let xx = up[1] * zz - up[2] * zy;
  let xy = up[2] * zx - up[0] * zz;
  let xz = up[0] * zy - up[1] * zx;
  len = Math.hypot(xx, xy, xz) || 1;
  xx /= len; xy /= len; xz /= len;

  const yx = zy * xz - zz * xy;
  const yy = zz * xx - zx * xz;
  const yz = zx * xy - zy * xx;

  out[0] = xx; out[1] = yx; out[2] = zx; out[3] = 0;
  out[4] = xy; out[5] = yy; out[6] = zy; out[7] = 0;
  out[8] = xz; out[9] = yz; out[10] = zz; out[11] = 0;
  out[12] = -(xx * eye[0] + xy * eye[1] + xz * eye[2]);
  out[13] = -(yx * eye[0] + yy * eye[1] + yz * eye[2]);
  out[14] = -(zx * eye[0] + zy * eye[1] + zz * eye[2]);
  out[15] = 1;
  return out;
}

function m4Invert(out, a) {
  const a00 = a[0], a01 = a[1], a02 = a[2], a03 = a[3];
  const a10 = a[4], a11 = a[5], a12 = a[6], a13 = a[7];
  const a20 = a[8], a21 = a[9], a22 = a[10], a23 = a[11];
  const a30 = a[12], a31 = a[13], a32 = a[14], a33 = a[15];

  const b00 = a00 * a11 - a01 * a10;
  const b01 = a00 * a12 - a02 * a10;
  const b02 = a00 * a13 - a03 * a10;
  const b03 = a01 * a12 - a02 * a11;
  const b04 = a01 * a13 - a03 * a11;
  const b05 = a02 * a13 - a03 * a12;
  const b06 = a20 * a31 - a21 * a30;
  const b07 = a20 * a32 - a22 * a30;
  const b08 = a20 * a33 - a23 * a30;
  const b09 = a21 * a32 - a22 * a31;
  const b10 = a21 * a33 - a23 * a31;
  const b11 = a22 * a33 - a23 * a32;

  let det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
  if (!det) return null;
  det = 1 / det;

  out[0] = (a11 * b11 - a12 * b10 + a13 * b09) * det;
  out[1] = (a02 * b10 - a01 * b11 - a03 * b09) * det;
  out[2] = (a31 * b05 - a32 * b04 + a33 * b03) * det;
  out[3] = (a22 * b04 - a21 * b05 - a23 * b03) * det;
  out[4] = (a12 * b08 - a10 * b11 - a13 * b07) * det;
  out[5] = (a00 * b11 - a02 * b08 + a03 * b07) * det;
  out[6] = (a32 * b02 - a30 * b05 - a33 * b01) * det;
  out[7] = (a20 * b05 - a22 * b02 + a23 * b01) * det;
  out[8] = (a10 * b10 - a11 * b08 + a13 * b06) * det;
  out[9] = (a01 * b08 - a00 * b10 - a03 * b06) * det;
  out[10] = (a30 * b04 - a31 * b02 + a33 * b00) * det;
  out[11] = (a21 * b02 - a20 * b04 - a23 * b00) * det;
  out[12] = (a11 * b07 - a10 * b09 - a12 * b06) * det;
  out[13] = (a00 * b09 - a01 * b07 + a02 * b06) * det;
  out[14] = (a31 * b01 - a30 * b03 - a32 * b00) * det;
  out[15] = (a20 * b03 - a21 * b01 + a22 * b00) * det;
  return out;
}

function qMul(out, a, b) {
  const ax = a[0], ay = a[1], az = a[2], aw = a[3];
  const bx = b[0], by = b[1], bz = b[2], bw = b[3];
  out[0] = aw * bx + ax * bw + ay * bz - az * by;
  out[1] = aw * by - ax * bz + ay * bw + az * bx;
  out[2] = aw * bz + ax * by - ay * bx + az * bw;
  out[3] = aw * bw - ax * bx - ay * by - az * bz;
  return out;
}

function qSlerp(out, a, b, t) {
  let ax = a[0], ay = a[1], az = a[2], aw = a[3];
  let bx = b[0], by = b[1], bz = b[2], bw = b[3];
  let cosom = ax * bx + ay * by + az * bz + aw * bw;
  if (cosom < 0) {
    cosom = -cosom;
    bx = -bx; by = -by; bz = -bz; bw = -bw;
  }
  let s0, s1;
  if (1 - cosom > 1e-5) {
    const omega = Math.acos(clamp(cosom, -1, 1));
    const sinom = Math.sin(omega);
    s0 = Math.sin((1 - t) * omega) / sinom;
    s1 = Math.sin(t * omega) / sinom;
  } else {
    s0 = 1 - t;
    s1 = t;
  }
  out[0] = s0 * ax + s1 * bx;
  out[1] = s0 * ay + s1 * by;
  out[2] = s0 * az + s1 * bz;
  out[3] = s0 * aw + s1 * bw;
  const inv = 1 / (Math.hypot(out[0], out[1], out[2], out[3]) || 1);
  out[0] *= inv; out[1] *= inv; out[2] *= inv; out[3] *= inv;
  return out;
}

function qFromAxisAngle(out, ax, ay, az, angle) {
  const half = angle * 0.5;
  const s = Math.sin(half);
  out[0] = ax * s;
  out[1] = ay * s;
  out[2] = az * s;
  out[3] = Math.cos(half);
  return out;
}

function readAccessorFloat(json, bin, idx) {
  const acc = json.accessors[idx];
  const bv = json.bufferViews[acc.bufferView];
  const compCount = acc.type === 'SCALAR' ? 1 : acc.type === 'VEC2' ? 2 : acc.type === 'VEC3' ? 3 : acc.type === 'VEC4' ? 4 : 16;
  const start = (bv.byteOffset || 0) + (acc.byteOffset || 0);
  const count = acc.count * compCount;
  const bytes = bin.slice(start, start + count * 4);
  return { data: new Float32Array(bytes.buffer), count: acc.count, stride: compCount };
}

function extractClip(json, bin, animIndex) {
  const anim = json.animations[animIndex];
  if (!anim) return { duration: 1, tracks: [] };
  const tracks = [];
  let duration = 0;
  for (const ch of anim.channels) {
    const samp = anim.samplers[ch.sampler];
    const times = readAccessorFloat(json, bin, samp.input).data;
    const vals = readAccessorFloat(json, bin, samp.output);
    if (times.length > 0 && times[times.length - 1] > duration) {
      duration = times[times.length - 1];
    }
    tracks.push({
      node: ch.target.node,
      path: ch.target.path,
      times,
      values: vals.data,
      stride: vals.stride
    });
  }
  return { duration: Math.max(0.01, duration), tracks };
}

function sampleClipTrack(track, t, out) {
  const times = track.times;
  const vals = track.values;
  const s = track.stride;
  const n = times.length;
  if (n === 0) return false;
  if (t <= times[0] || n === 1) {
    for (let k = 0; k < s; k++) out[k] = vals[k];
    return true;
  }
  if (t >= times[n - 1]) {
    const off = (n - 1) * s;
    for (let k = 0; k < s; k++) out[k] = vals[off + k];
    return true;
  }
  let lo = 0, hi = n - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (times[mid] <= t) lo = mid;
    else hi = mid;
  }
  const span = times[hi] - times[lo];
  const f = span > 1e-6 ? (t - times[lo]) / span : 0;
  const o0 = lo * s, o1 = hi * s;
  if (s === 4) {
    qSlerp(out, [vals[o0], vals[o0 + 1], vals[o0 + 2], vals[o0 + 3]], [vals[o1], vals[o1 + 1], vals[o1 + 2], vals[o1 + 3]], f);
  } else {
    for (let k = 0; k < s; k++) out[k] = vals[o0 + k] + (vals[o1 + k] - vals[o0 + k]) * f;
  }
  return true;
}

// ---- WebGL Shaders ----

const COW_VS = `
precision highp float;
attribute vec3 aPos;
attribute vec3 aNormal;
attribute vec2 aUv;
attribute vec4 aJoints;
attribute vec4 aWeights;

uniform mat4 uModel;
uniform mat4 uViewProj;
uniform mat4 uJoints[52];

varying vec2 vUv;
varying vec3 vWorldNormal;
varying vec3 vWorldPos;

void main() {
  int j0 = int(aJoints.x + 0.5);
  int j1 = int(aJoints.y + 0.5);
  int j2 = int(aJoints.z + 0.5);
  int j3 = int(aJoints.w + 0.5);

  mat4 skinMat =
    aWeights.x * uJoints[j0] +
    aWeights.y * uJoints[j1] +
    aWeights.z * uJoints[j2] +
    aWeights.w * uJoints[j3];

  vec4 localPos = skinMat * vec4(aPos, 1.0);
  vec4 worldPos = uModel * localPos;
  vec3 localN = mat3(skinMat) * aNormal;
  vWorldNormal = normalize(mat3(uModel) * localN);
  vWorldPos = worldPos.xyz;
  vUv = aUv;
  gl_Position = uViewProj * worldPos;
}
`;

const COW_FS = `
precision highp float;
uniform sampler2D uTex;
uniform vec3 uCamPos;

varying vec2 vUv;
varying vec3 vWorldNormal;
varying vec3 vWorldPos;

void main() {
  vec3 albedo = pow(texture2D(uTex, vUv).rgb, vec3(2.2));
  vec3 N = normalize(vWorldNormal);
  if (!gl_FrontFacing) N = -N;
  vec3 V = normalize(uCamPos - vWorldPos);

  // Soft Swiss studio 3-point lighting
  vec3 keyDir = normalize(vec3(0.55, 0.78, 0.65));
  vec3 fillDir = normalize(vec3(-0.65, 0.35, 0.45));
  vec3 rimDir = normalize(vec3(-0.2, 0.55, -0.82));

  float key = max(dot(N, keyDir), 0.0);
  float fill = max(dot(N, fillDir), 0.0);
  float hemi = N.y * 0.5 + 0.5;
  float rim = pow(1.0 - max(dot(N, V), 0.0), 3.0) * (0.45 + 0.55 * max(dot(N, rimDir), 0.0));

  vec3 H = normalize(keyDir + V);
  float spec = pow(max(dot(N, H), 0.0), 28.0) * 0.14;

  vec3 light =
    mix(vec3(0.32, 0.34, 0.33), vec3(0.68, 0.72, 0.74), hemi) * 0.72 +
    vec3(1.0, 0.98, 0.94) * key * 0.88 +
    vec3(0.76, 0.84, 0.90) * fill * 0.32;

  vec3 col = albedo * light + vec3(spec) + vec3(0.95, 0.98, 0.96) * rim * 0.24;
  // Filmic curve + sRGB encode
  col = (col * (2.51 * col + 0.03)) / (col * (2.43 * col + 0.59) + 0.14);
  col = pow(clamp(col, 0.0, 1.0), vec3(1.0 / 2.2));
  gl_FragColor = vec4(col, 1.0);
}
`;

const SHADOW_VS = `
precision highp float;
attribute vec2 aQuad;
uniform mat4 uViewProj;
uniform vec2 uCowPos;
uniform float uHeading;
varying vec2 vLocal;
void main() {
  vLocal = aQuad;
  float lx = aQuad.x * 1.48;
  float lz = aQuad.y * 0.76;
  float ch = cos(uHeading);
  float sh = sin(uHeading);
  float wx = uCowPos.x + lx * ch + lz * sh;
  float wz = uCowPos.y - lx * sh + lz * ch;
  gl_Position = uViewProj * vec4(wx, 0.004, wz, 1.0);
}
`;

const SHADOW_FS = `
precision highp float;
varying vec2 vLocal;
void main() {
  float d = length(vLocal * vec2(1.0, 1.08));
  float a = smoothstep(1.0, 0.08, d) * 0.24;
  gl_FragColor = vec4(0.08, 0.14, 0.12, a);
}
`;

function compileShader(gl, type, src) {
  const s = gl.createShader(type);
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
    throw new Error('Shader compile error: ' + gl.getShaderInfoLog(s));
  }
  return s;
}

function linkProgram(gl, vsSrc, fsSrc) {
  const prog = gl.createProgram();
  gl.attachShader(prog, compileShader(gl, gl.VERTEX_SHADER, vsSrc));
  gl.attachShader(prog, compileShader(gl, gl.FRAGMENT_SHADER, fsSrc));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    throw new Error('Program link error: ' + gl.getProgramInfoLog(prog));
  }
  return prog;
}

export function initCow3D(options = {}) {
  const canvas = options.canvas || document.getElementById('cow-canvas');
  const hint = options.hint || document.getElementById('cow-hint');
  const loader = options.loader || document.getElementById('cow-loader');
  if (!canvas) return null;

  const gl = canvas.getContext('webgl2', { antialias: true, alpha: true, premultipliedAlpha: false }) ||
             canvas.getContext('webgl',  { antialias: true, alpha: true, premultipliedAlpha: false });
  if (!gl) {
    if (loader) loader.textContent = 'WebGL desteklenmiyor';
    return null;
  }

  const reducedMotion = Boolean(
    window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );

  const cowProg = linkProgram(gl, COW_VS, COW_FS);
  const shadowProg = linkProgram(gl, SHADOW_VS, SHADOW_FS);

  const locs = {
    aPos: gl.getAttribLocation(cowProg, 'aPos'),
    aNormal: gl.getAttribLocation(cowProg, 'aNormal'),
    aUv: gl.getAttribLocation(cowProg, 'aUv'),
    aJoints: gl.getAttribLocation(cowProg, 'aJoints'),
    aWeights: gl.getAttribLocation(cowProg, 'aWeights'),
    uModel: gl.getUniformLocation(cowProg, 'uModel'),
    uViewProj: gl.getUniformLocation(cowProg, 'uViewProj'),
    uJoints: gl.getUniformLocation(cowProg, 'uJoints[0]'),
    uTex: gl.getUniformLocation(cowProg, 'uTex'),
    uCamPos: gl.getUniformLocation(cowProg, 'uCamPos'),
    shQuad: gl.getAttribLocation(shadowProg, 'aQuad'),
    shViewProj: gl.getUniformLocation(shadowProg, 'uViewProj'),
    shCowPos: gl.getUniformLocation(shadowProg, 'uCowPos'),
    shHeading: gl.getUniformLocation(shadowProg, 'uHeading')
  };

  // Contact shadow quad
  const shadowBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, shadowBuf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);

  // Camera & matrices
  let vw = 1440, vh = 900, dpr = 1;
  const projMat = new Float32Array(16);
  const viewMat = new Float32Array(16);
  const viewProj = new Float32Array(16);
  const invViewProj = new Float32Array(16);
  const camPos = [0, 2.35, 5.7];
  const camTarget = [0, 0.90, 0];
  const modelMat = new Float32Array(16);
  const rotYMat = new Float32Array(16);
  const tmpMat = new Float32Array(16);

  // Rigid upright + centering root fix derived from cow.glb bounding box
  // Raw coords after node 55: X[-30.66..-28.00], Y[-1.99..0.002], Z[-42.42..-41.50]
  // RotX(PI) -> Y upright [0..1.99], +X forward, hooves at y = 0, centered at origin
  const rootFix = new Float32Array([
    1,  0,  0, 0,
    0, -1,  0, 0,
    0,  0, -1, 0,
    29.33, 0, -41.96, 1
  ]);

  const updateCameraMatrices = (driftX = 0, driftZ = 0) => {
    const aspect = vw / vh;
    const fov = aspect < 0.85 ? (50 * Math.PI) / 180 : (38 * Math.PI) / 180;
    const distScale = aspect < 0.85 ? 1.48 : 1.0;
    camPos[0] = driftX * 0.7;
    camPos[1] = 2.25 * (aspect < 0.85 ? 1.15 : 1.0);
    camPos[2] = 5.8 * distScale + driftZ * 0.15;
    camTarget[0] = driftX;
    camTarget[1] = 0.88;
    camTarget[2] = driftZ * 0.5;

    m4Perspective(projMat, fov, aspect, 0.2, 40);
    m4LookAt(viewMat, camPos, camTarget, [0, 1, 0]);
    m4Mul(viewProj, projMat, viewMat);
    m4Invert(invViewProj, viewProj);
  };

  const syncViewport = () => {
    vw = Math.max(1, window.innerWidth || document.documentElement.clientWidth || 1024);
    vh = Math.max(1, window.innerHeight || document.documentElement.clientHeight || 768);
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    const pw = Math.round(vw * dpr);
    const ph = Math.round(vh * dpr);
    if (canvas.width !== pw || canvas.height !== ph) {
      canvas.width = pw;
      canvas.height = ph;
    }
    gl.viewport(0, 0, pw, ph);
    updateCameraMatrices(camDriftX, camDriftZ);
  };

  // Animation & cow state
  let ready = false;
  let destroyed = false;
  let raf = 0;
  let frames = 0;
  let lastTime = 0;
  let idleTime = 0;
  let walkTime = 0;
  let hintHidden = false;

  let cowX = 0;
  let cowZ = 0;
  let cowBounceY = 0;
  let cowHeading = -Math.PI * 0.34; // welcoming 3/4 facing viewer-right
  let headingVel = 0;
  let isWalking = false;
  let currentSpeed = 0;
  let speedVel = 0;
  let walkBlend = 0;

  // Overlapping action layers: head leads (0.09s), neck follows (0.16s), spine arcs (0.22s)
  let headYaw = 0, headYawVel = 0;
  let headPitch = 0, headPitchVel = 0;
  let neckYaw = 0, neckYawVel = 0;
  let neckPitch = 0, neckPitchVel = 0;
  let spineYaw = 0, spineYawVel = 0;

  // Filtered pointer & subtle cinema camera drift
  let activeCursor = false;
  let cursorWorld = { x: 0.6, y: 1.1, z: 2.0 };
  let filtCursor = { x: 0.6, y: 1.1, z: 2.0 };
  let filtCursorVx = 0, filtCursorVy = 0, filtCursorVz = 0;
  let camDriftX = 0, camDriftVx = 0;
  let camDriftZ = 0, camDriftVz = 0;

  // GPU / glTF data
  let gltf = null;
  let vbo = null;
  let ibo = null;
  let indexCount = 0;
  let drawMode = gl.TRIANGLE_STRIP;
  let tex = null;
  let jointNodes = [];
  let jointCount = 0;
  let vertexCount = 0;
  let ibm = null;
  let parentOf = [];
  let baseT = [];
  let baseR = [];
  let baseS = [];
  let curT = [];
  let curR = [];
  let curS = [];
  let worldMats = [];
  let localMats = [];
  let jointUniforms = null;
  let clipIdle = null;
  let clipWalk = null;
  let trackTmp = new Float32Array(4);
  let seamTmp = new Float32Array(4);
  let qLookTmp = new Float32Array(4);
  let qPitchTmp = new Float32Array(4);
  let qResTmp = new Float32Array(4);
  let mInvMesh = new Float32Array(16);

  const samplePose = (nowDt) => {
    const nNodes = gltf.nodes.length;
    for (let i = 0; i < nNodes; i++) {
      curT[i][0] = baseT[i][0]; curT[i][1] = baseT[i][1]; curT[i][2] = baseT[i][2];
      curR[i][0] = baseR[i][0]; curR[i][1] = baseR[i][1]; curR[i][2] = baseR[i][2]; curR[i][3] = baseR[i][3];
      curS[i][0] = baseS[i][0]; curS[i][1] = baseS[i][1]; curS[i][2] = baseS[i][2];
    }

    // Idle clip baseline
    if (clipIdle) {
      idleTime = (idleTime + nowDt) % clipIdle.duration;
      for (let i = 0; i < clipIdle.tracks.length; i++) {
        const tr = clipIdle.tracks[i];
        if (tr.node === 50 && tr.path === 'translation') continue; // keep grounded root
        if (sampleClipTrack(tr, idleTime, trackTmp)) {
          if (tr.path === 'translation') { curT[tr.node][0] = trackTmp[0]; curT[tr.node][1] = trackTmp[1]; curT[tr.node][2] = trackTmp[2]; }
          else if (tr.path === 'rotation') { curR[tr.node][0] = trackTmp[0]; curR[tr.node][1] = trackTmp[1]; curR[tr.node][2] = trackTmp[2]; curR[tr.node][3] = trackTmp[3]; }
          else if (tr.path === 'scale') { curS[tr.node][0] = trackTmp[0]; curS[tr.node][1] = trackTmp[1]; curS[tr.node][2] = trackTmp[2]; }
        }
      }
    }

    // Blend walk clip with stride-matched speed & seamless loop-boundary crossfade
    if (clipWalk && walkBlend > 0.004) {
      const walkRate = 0.58 + (currentSpeed / 1.15) * 0.62;
      walkTime = (walkTime + nowDt * walkRate) % clipWalk.duration;
      const seamWindow = Math.min(0.055, clipWalk.duration * 0.15);
      const seamStart = clipWalk.duration - seamWindow;
      const seamAlpha = walkTime > seamStart ? (walkTime - seamStart) / seamWindow : 0;

      const w = clamp(walkBlend, 0, 1);
      for (let i = 0; i < clipWalk.tracks.length; i++) {
        const tr = clipWalk.tracks[i];
        if (sampleClipTrack(tr, walkTime, trackTmp)) {
          if (seamAlpha > 0 && sampleClipTrack(tr, 0, seamTmp)) {
            if (tr.path === 'rotation') {
              qSlerp(trackTmp, trackTmp, seamTmp, seamAlpha);
            } else {
              for (let k = 0; k < tr.stride; k++) {
                trackTmp[k] += (seamTmp[k] - trackTmp[k]) * seamAlpha;
              }
            }
          }
          if (tr.path === 'translation') {
            if (tr.node === 50) continue; // keep hooves grounded cleanly
            curT[tr.node][0] += (trackTmp[0] - curT[tr.node][0]) * w;
            curT[tr.node][1] += (trackTmp[1] - curT[tr.node][1]) * w;
            curT[tr.node][2] += (trackTmp[2] - curT[tr.node][2]) * w;
          } else if (tr.path === 'rotation') {
            qSlerp(curR[tr.node], curR[tr.node], trackTmp, w);
          } else if (tr.path === 'scale') {
            curS[tr.node][0] += (trackTmp[0] - curS[tr.node][0]) * w;
            curS[tr.node][1] += (trackTmp[1] - curS[tr.node][1]) * w;
            curS[tr.node][2] += (trackTmp[2] - curS[tr.node][2]) * w;
          }
        }
      }
      cowBounceY = Math.abs(Math.sin((walkTime / clipWalk.duration) * Math.PI * 2)) * 0.014 * w;
    } else {
      cowBounceY = 0;
    }

    // Layered overlapping follow-through: Spine (29, 28) -> Neck (27, 14) -> Head (13)
    const applyLook = (nodeIdx, yawAng, pitchAng) => {
      if (nodeIdx >= nNodes || !curR[nodeIdx]) return;
      qFromAxisAngle(qLookTmp, 0, 1, 0, yawAng);
      qFromAxisAngle(qPitchTmp, 0, 0, 1, -pitchAng);
      qMul(qResTmp, qLookTmp, qPitchTmp);
      qMul(curR[nodeIdx], curR[nodeIdx], qResTmp);
    };
    applyLook(29, spineYaw * 0.45, 0);
    applyLook(28, spineYaw * 0.55, 0);
    applyLook(27, neckYaw * 0.24, neckPitch * 0.24);
    applyLook(14, neckYaw * 0.34, neckPitch * 0.34);
    applyLook(13, headYaw * 0.42, headPitch * 0.42);

    // Local TRS -> World matrix propagation (scene roots: node 55 -> children...)
    for (let i = 0; i < nNodes; i++) {
      m4FromTRS(localMats[i], curT[i], curR[i], curS[i]);
    }
    const visited = new Uint8Array(nNodes);
    const computeWorld = (idx) => {
      if (visited[idx]) return worldMats[idx];
      visited[idx] = 1;
      const p = parentOf[idx];
      if (p >= 0) {
        m4Mul(worldMats[idx], computeWorld(p), localMats[idx]);
      } else {
        worldMats[idx].set(localMats[idx]);
      }
      return worldMats[idx];
    };
    for (let i = 0; i < nNodes; i++) computeWorld(i);

    m4Invert(mInvMesh, worldMats[0]);
    for (let j = 0; j < jointCount; j++) {
      const nodeIdx = jointNodes[j];
      const ibmView = ibm.subarray(j * 16, j * 16 + 16);
      m4Mul(tmpMat, worldMats[nodeIdx], ibmView);
      const dst = jointUniforms.subarray(j * 16, j * 16 + 16);
      if (mInvMesh) m4Mul(dst, mInvMesh, tmpMat);
      else dst.set(tmpMat);
    }
  };

  const renderFrame = () => {
    if (!ready || destroyed) return;
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    // 1. Soft procedural contact shadow directly underneath cow
    gl.useProgram(shadowProg);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    gl.disable(gl.DEPTH_TEST);
    gl.bindBuffer(gl.ARRAY_BUFFER, shadowBuf);
    gl.enableVertexAttribArray(locs.shQuad);
    gl.vertexAttribPointer(locs.shQuad, 2, gl.FLOAT, false, 0, 0);
    gl.uniformMatrix4fv(locs.shViewProj, false, viewProj);
    gl.uniform2f(locs.shCowPos, cowX, cowZ);
    gl.uniform1f(locs.shHeading, cowHeading);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    // 2. Rigged & skinned Holstein cow
    gl.disable(gl.BLEND);
    gl.depthMask(true);
    gl.enable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);

    m4Identity(rotYMat);
    const ch = Math.cos(cowHeading);
    const sh = Math.sin(cowHeading);
    rotYMat[0] = ch; rotYMat[2] = -sh;
    rotYMat[8] = sh; rotYMat[10] = ch;
    rotYMat[12] = cowX; rotYMat[13] = cowBounceY; rotYMat[14] = cowZ;
    m4Mul(modelMat, rotYMat, rootFix);

    gl.useProgram(cowProg);
    gl.uniformMatrix4fv(locs.uModel, false, modelMat);
    gl.uniformMatrix4fv(locs.uViewProj, false, viewProj);
    gl.uniformMatrix4fv(locs.uJoints, false, jointUniforms);
    gl.uniform3f(locs.uCamPos, camPos[0], camPos[1], camPos[2]);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.uniform1i(locs.uTex, 0);

    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.enableVertexAttribArray(locs.aJoints);
    gl.vertexAttribPointer(locs.aJoints, 4, gl.UNSIGNED_SHORT, false, 72, 0);
    gl.enableVertexAttribArray(locs.aNormal);
    gl.vertexAttribPointer(locs.aNormal, 3, gl.FLOAT, false, 72, 8);
    gl.enableVertexAttribArray(locs.aPos);
    gl.vertexAttribPointer(locs.aPos, 3, gl.FLOAT, false, 72, 20);
    gl.enableVertexAttribArray(locs.aUv);
    gl.vertexAttribPointer(locs.aUv, 2, gl.FLOAT, false, 72, 48);
    gl.enableVertexAttribArray(locs.aWeights);
    gl.vertexAttribPointer(locs.aWeights, 4, gl.FLOAT, false, 72, 56);

    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
    gl.drawElements(drawMode, indexCount, gl.UNSIGNED_SHORT, 0);
  };

  const tick = (now) => {
    raf = 0;
    if (destroyed || document.hidden || !ready) return;
    const dt = lastTime ? Math.min((now - lastTime) / 1000, 1 / 12) : 1 / 60;
    lastTime = now;

    if (!reducedMotion) {
      [filtCursor.x, filtCursorVx] = smoothDamp(filtCursor.x, cursorWorld.x, filtCursorVx, 0.08, 12, dt);
      [filtCursor.y, filtCursorVy] = smoothDamp(filtCursor.y, cursorWorld.y, filtCursorVy, 0.08, 12, dt);
      [filtCursor.z, filtCursorVz] = smoothDamp(filtCursor.z, cursorWorld.z, filtCursorVz, 0.08, 12, dt);

      const steer = computeWalkSteering({
        x: cowX,
        z: cowZ,
        heading: cowHeading,
        headingVel,
        isWalking,
        currentSpeed,
        speedVel,
        activeCursor
      }, filtCursor, dt);

      cowX = steer.x;
      cowZ = steer.z;
      cowHeading = steer.heading;
      headingVel = steer.headingVel;
      isWalking = steer.walkTarget;
      currentSpeed = steer.currentSpeed;
      speedVel = steer.speedVel;
      walkBlend = steer.walkBlend;

      [headYaw, headYawVel]     = smoothDamp(headYaw,   steer.headYawTarget,   headYawVel,   0.09, 10, dt);
      [headPitch, headPitchVel] = smoothDamp(headPitch, steer.headPitchTarget, headPitchVel, 0.09, 10, dt);
      [neckYaw, neckYawVel]     = smoothDamp(neckYaw,   steer.headYawTarget,   neckYawVel,   0.16,  8, dt);
      [neckPitch, neckPitchVel] = smoothDamp(neckPitch, steer.headPitchTarget, neckPitchVel, 0.16,  8, dt);

      const spineTarget = steer.headYawTarget * 0.22 + clamp(-headingVel * 0.09, -0.18, 0.18) * walkBlend;
      [spineYaw, spineYawVel] = smoothDamp(spineYaw, spineTarget, spineYawVel, 0.22, 6, dt);

      [camDriftX, camDriftVx] = smoothDamp(camDriftX, cowX * 0.20, camDriftVx, 0.65, 3, dt);
      [camDriftZ, camDriftVz] = smoothDamp(camDriftZ, cowZ * 0.12, camDriftVz, 0.65, 3, dt);
      updateCameraMatrices(camDriftX, camDriftZ);
    }

    samplePose(reducedMotion ? 0 : dt);
    renderFrame();
    frames++;
    raf = requestAnimationFrame(tick);
  };

  const startLoop = () => {
    if (!raf && !destroyed && ready && !document.hidden) {
      lastTime = 0;
      raf = requestAnimationFrame(tick);
    }
  };

  const unprojectPointerToGround = (clientX, clientY) => {
    const ndcX = (clientX / vw) * 2 - 1;
    const ndcY = 1 - (clientY / vh) * 2;
    const unproj = (z) => {
      const x = invViewProj[0] * ndcX + invViewProj[4] * ndcY + invViewProj[8] * z + invViewProj[12];
      const y = invViewProj[1] * ndcX + invViewProj[5] * ndcY + invViewProj[9] * z + invViewProj[13];
      const zz = invViewProj[2] * ndcX + invViewProj[6] * ndcY + invViewProj[10] * z + invViewProj[14];
      const w = invViewProj[3] * ndcX + invViewProj[7] * ndcY + invViewProj[11] * z + invViewProj[15];
      return [x / w, y / w, zz / w];
    };
    const pNear = unproj(-1);
    const pFar = unproj(1);
    const dirY = pFar[1] - pNear[1];
    if (Math.abs(dirY) < 1e-4) return null;
    const tGround = (0 - pNear[1]) / dirY;
    const gx = clamp(pNear[0] + (pFar[0] - pNear[0]) * tGround, -2.35, 2.35);
    const gz = clamp(pNear[2] + (pFar[2] - pNear[2]) * tGround, -1.25, 1.35);
    // Vertical gaze height responsive to vertical cursor position
    const gy = clamp(0.45 + (1 - clientY / vh) * 2.1, 0.3, 2.5);
    return { x: gx, y: gy, z: gz };
  };

  const handlePointer = (clientX, clientY) => {
    const pt = unprojectPointerToGround(clientX, clientY);
    if (!pt) return;
    activeCursor = true;
    cursorWorld = pt;
    if (!hintHidden && hint) {
      hintHidden = true;
      hint.classList.add('is-hidden');
    }
  };

  const onPointerMove = (e) => handlePointer(e.clientX, e.clientY);
  const onPointerDown = (e) => handlePointer(e.clientX, e.clientY);
  const onTouchMove = (e) => {
    if (e.touches && e.touches[0]) handlePointer(e.touches[0].clientX, e.touches[0].clientY);
  };
  const onLeave = () => {
    activeCursor = false;
  };
  const onResize = () => {
    syncViewport();
    if (ready) renderFrame();
  };
  const onVisibility = () => {
    if (document.hidden && raf) { cancelAnimationFrame(raf); raf = 0; }
    else startLoop();
  };

  syncViewport();

  const loadTexture = (blob) => new Promise((res, rej) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      const t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.generateMipmap(gl.TEXTURE_2D);
      URL.revokeObjectURL(url);
      res(t);
    };
    img.onerror = (e) => { URL.revokeObjectURL(url); rej(e); };
    img.src = url;
  });

  (async () => {
    const resp = await fetch(options.modelUrl || 'assets/models/cow.glb');
    if (!resp.ok) throw new Error('GLB fetch failed: ' + resp.status);
    const buf = await resp.arrayBuffer();
    const parsed = parseGlb(buf);
    gltf = parsed.json;
    const bin = parsed.bin;

    const prim = gltf.meshes[0].primitives[0];
    drawMode = prim.mode !== undefined ? prim.mode : gl.TRIANGLES;
    vertexCount = gltf.accessors[prim.attributes.POSITION].count;
    indexCount = gltf.accessors[prim.indices].count;

    const bvVerts = gltf.bufferViews[gltf.accessors[prim.attributes.POSITION].bufferView];
    const vertBytes = bin.subarray(bvVerts.byteOffset || 0, (bvVerts.byteOffset || 0) + bvVerts.byteLength);
    vbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, vertBytes, gl.STATIC_DRAW);

    const bvIdx = gltf.bufferViews[gltf.accessors[prim.indices].bufferView];
    const idxBytes = bin.subarray(bvIdx.byteOffset || 0, (bvIdx.byteOffset || 0) + bvIdx.byteLength);
    ibo = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idxBytes, gl.STATIC_DRAW);

    const skin = gltf.skins[0];
    jointNodes = skin.joints;
    jointCount = jointNodes.length;
    ibm = readAccessorFloat(gltf, bin, skin.inverseBindMatrices).data;
    jointUniforms = new Float32Array(jointCount * 16);

    const nNodes = gltf.nodes.length;
    parentOf = new Array(nNodes).fill(-1);
    for (let i = 0; i < nNodes; i++) {
      const ch = gltf.nodes[i].children || [];
      for (let c = 0; c < ch.length; c++) parentOf[ch[c]] = i;
    }
    baseT = gltf.nodes.map((n) => n.translation ? n.translation.slice() : [0, 0, 0]);
    baseR = gltf.nodes.map((n) => n.rotation ? n.rotation.slice() : [0, 0, 0, 1]);
    baseS = gltf.nodes.map((n) => n.scale ? n.scale.slice() : [1, 1, 1]);
    curT = baseT.map((t) => new Float32Array(t));
    curR = baseR.map((r) => new Float32Array(r));
    curS = baseS.map((s) => new Float32Array(s));
    localMats = Array.from({ length: nNodes }, () => new Float32Array(16));
    worldMats = Array.from({ length: nNodes }, () => new Float32Array(16));

    clipIdle = extractClip(gltf, bin, 2); // COW IDLE 1
    clipWalk = extractClip(gltf, bin, 4); // COW WALK

    const imgDef = gltf.images[0];
    const imgBv = gltf.bufferViews[imgDef.bufferView];
    const imgBytes = bin.subarray(imgBv.byteOffset || 0, (imgBv.byteOffset || 0) + imgBv.byteLength);
    tex = await loadTexture(new Blob([imgBytes], { type: imgDef.mimeType || 'image/webp' }));

    ready = true;
    canvas.classList.add('is-ready');
    if (loader) loader.classList.add('is-hidden');
    samplePose(0);
    renderFrame();
    startLoop();
  })().catch((err) => {
    console.error('3D cow load failed:', err);
    if (loader) loader.textContent = '3B model yüklenemedi';
  });

  window.addEventListener('pointermove', onPointerMove, { passive: true });
  window.addEventListener('pointerdown', onPointerDown, { passive: true });
  window.addEventListener('touchmove', onTouchMove, { passive: true });
  document.documentElement.addEventListener('mouseleave', onLeave, { passive: true });
  window.addEventListener('resize', onResize, { passive: true });
  document.addEventListener('visibilitychange', onVisibility);

  return {
    setCursorWorld(x, z, y = 1.1) {
      activeCursor = true;
      cursorWorld = { x: Number(x) || 0, y: Number(y) || 1.1, z: Number(z) || 0 };
      startLoop();
    },
    getState() {
      return {
        ready,
        frames,
        vertexCount,
        jointCount,
        x: Number(cowX.toFixed(4)),
        z: Number(cowZ.toFixed(4)),
        heading: Number(cowHeading.toFixed(4)),
        walkBlend: Number(walkBlend.toFixed(4)),
        currentSpeed: Number(currentSpeed.toFixed(4)),
        headYaw: Number(headYaw.toFixed(4)),
        headPitch: Number(headPitch.toFixed(4)),
        vw,
        vh
      };
    },
    destroy() {
      destroyed = true;
      if (raf) cancelAnimationFrame(raf);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('touchmove', onTouchMove);
      document.documentElement.removeEventListener('mouseleave', onLeave);
      window.removeEventListener('resize', onResize);
      document.removeEventListener('visibilitychange', onVisibility);
    }
  };
}

const boot = () => {
  if (document.getElementById('cow-canvas')) {
    window.__cow3d = initCow3D();
  }
};

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }
}
