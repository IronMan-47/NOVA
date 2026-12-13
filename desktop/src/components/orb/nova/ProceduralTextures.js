import * as THREE from 'three';

/**
 * Deterministic PRNG (Mulberry32) so procedural textures and geometry are reproducible.
 * @param {number} seed
 * @returns {() => number}
 */
export function createSeededRandom(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash2D(ix, iy) {
  const n = Math.sin(ix * 127.1 + iy * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

function valueNoise2D(x, y) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2D(ix, iy);
  const b = hash2D(ix + 1, iy);
  const c = hash2D(ix, iy + 1);
  const d = hash2D(ix + 1, iy + 1);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

function fbm2D(x, y, octaves = 4) {
  let value = 0;
  let amp = 0.5;
  let freq = 1.0;
  for (let i = 0; i < octaves; i++) {
    value += amp * valueNoise2D(x * freq, y * freq);
    freq *= 2.02;
    amp *= 0.5;
  }
  return value;
}

/**
 * Fallback DataTexture generator when running in headless Node (no DOM canvas).
 * @param {number} width
 * @param {number} height
 * @param {(u: number, v: number) => [number, number, number, number]} pixelFn
 */
function createProceduralDataTexture(width, height, pixelFn) {
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    const v = y / height;
    for (let x = 0; x < width; x++) {
      const u = x / width;
      const [r, g, b, a] = pixelFn(u, v);
      const idx = (y * width + x) * 4;
      data[idx] = Math.max(0, Math.min(255, r));
      data[idx + 1] = Math.max(0, Math.min(255, g));
      data[idx + 2] = Math.max(0, Math.min(255, b));
      data[idx + 3] = Math.max(0, Math.min(255, a));
    }
  }
  const tex = new THREE.DataTexture(data, width, height, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates an intricate holographic planetary texture with organic neural filaments,
 * fragmented circuit traces, data nodes, and uneven density pockets.
 * Uses pure white/grey luminance + alpha so any runtime tint colour applies cleanly.
 */
export function createPlanetaryHoloTexture() {
  if (typeof document === 'undefined') {
    return createProceduralDataTexture(256, 128, (u, v) => {
      const angle = u * Math.PI * 2;
      const nx = Math.cos(angle) * 2.5;
      const nz = Math.sin(angle) * 2.5;
      const n = fbm2D(nx + 4.2, v * 5.0 + nz * 0.4, 4);
      const ridge = 1.0 - Math.abs(n * 2.0 - 1.0);
      const filament = Math.pow(ridge, 3.0);
      const lum = Math.floor(filament * 255);
      const alpha = Math.floor(Math.min(1, filament * 1.15 + n * 0.12) * 255);
      return [lum, lum, lum, alpha];
    });
  }

  const width = 1024;
  const height = 512;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  const rng = createSeededRandom(20261128);

  ctx.clearRect(0, 0, width, height);

  // 1. Subtle uneven cloud density pockets (transparent vs luminous patches)
  const img = ctx.createImageData(width, height);
  const d = img.data;
  for (let y = 0; y < height; y++) {
    const v = y / height;
    const poleFade = Math.sin(v * Math.PI);
    for (let x = 0; x < width; x++) {
      const u = x / width;
      const theta = u * Math.PI * 2;
      // Seamless horizontal wrap via cylinder mapping
      const sx = Math.cos(theta) * 2.2 + 5.1;
      const sz = Math.sin(theta) * 2.2 + 3.7;
      const n1 = fbm2D(sx + v * 1.4, sz + v * 4.2, 4);
      const n2 = fbm2D(sx * 2.3 + 9.1, sz * 2.3 + v * 7.5, 3);
      const ridge = Math.pow(1.0 - Math.abs(n2 * 2.0 - 1.0), 4.2);
      const density = Math.max(0, n1 - 0.34) * 1.15;
      const val = Math.min(1, (density * 0.42 + ridge * 0.55) * (0.35 + 0.65 * poleFade));

      const idx = (y * width + x) * 4;
      const lum = Math.floor(val * 220);
      d[idx] = lum;
      d[idx + 1] = lum;
      d[idx + 2] = lum;
      d[idx + 3] = Math.floor(val * 165);
    }
  }
  ctx.putImageData(img, 0, 0);

  // Helper to draw seamlessly across horizontal wrap boundary
  const drawWrapped = (fn) => {
    for (const offsetX of [-width, 0, width]) {
      ctx.save();
      ctx.translate(offsetX, 0);
      fn();
      ctx.restore();
    }
  };

  // 2. Organic branching neural pathways
  const nodePoints = [];
  for (let i = 0; i < 85; i++) {
    const x = rng() * width;
    const y = 38 + rng() * (height - 76);
    nodePoints.push({ x, y, r: 1.2 + rng() * 2.2 });
  }

  ctx.lineCap = 'round';
  for (let i = 0; i < nodePoints.length; i++) {
    const a = nodePoints[i];
    // Connect nearby nodes with organic bezier filaments
    for (let j = i + 1; j < nodePoints.length; j++) {
      const b = nodePoints[j];
      let dx = b.x - a.x;
      if (dx > width * 0.5) dx -= width;
      if (dx < -width * 0.5) dx += width;
      const dy = b.y - a.y;
      const dist = Math.hypot(dx, dy);
      if (dist < 115 && rng() < 0.48) {
        const bx = a.x + dx;
        const by = b.y;
        const cx = a.x + dx * 0.5 + (rng() - 0.5) * 42;
        const cy = a.y + dy * 0.5 + (rng() - 0.5) * 42;
        const alpha = (1 - dist / 115) * (0.28 + rng() * 0.52);

        drawWrapped(() => {
          ctx.strokeStyle = `rgba(255,255,255,${alpha.toFixed(3)})`;
          ctx.lineWidth = 0.7 + rng() * 1.4;
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.quadraticCurveTo(cx, cy, bx, by);
          ctx.stroke();
        });
      }
    }
  }

  // 3. Fragmented fine circuit traces & telemetry micro-segments
  for (let i = 0; i < 140; i++) {
    const x = rng() * width;
    const y = 30 + rng() * (height - 60);
    const len1 = 12 + rng() * 48;
    const dir = rng() < 0.5 ? 1 : -1;
    const diag = (rng() < 0.45 ? 1 : 0) * (8 + rng() * 18) * (rng() < 0.5 ? 1 : -1);
    const len2 = 10 + rng() * 34;
    const alpha = 0.25 + rng() * 0.65;

    drawWrapped(() => {
      ctx.strokeStyle = `rgba(255,255,255,${alpha.toFixed(3)})`;
      ctx.lineWidth = 0.8 + rng() * 1.1;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + len1 * dir, y);
      if (diag !== 0) {
        ctx.lineTo(x + (len1 + Math.abs(diag)) * dir, y + diag);
        ctx.lineTo(x + (len1 + Math.abs(diag) + len2) * dir, y + diag);
      }
      ctx.stroke();

      // Tiny terminal node
      if (rng() < 0.7) {
        ctx.fillStyle = `rgba(255,255,255,${Math.min(1, alpha + 0.2).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(x, y, 1.4, 0, Math.PI * 2);
        ctx.fill();
      }
    });
  }

  // 4. Luminous neural cluster nodes
  for (const pt of nodePoints) {
    drawWrapped(() => {
      const grad = ctx.createRadialGradient(pt.x, pt.y, 0, pt.x, pt.y, pt.r * 5.5);
      grad.addColorStop(0, 'rgba(255,255,255,0.95)');
      grad.addColorStop(0.3, 'rgba(255,255,255,0.45)');
      grad.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.r * 5.5, 0, Math.PI * 2);
      ctx.fill();
    });
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates segmented holographic telemetry markings for orbital rings.
 */
export function createRingTelemetryTexture() {
  if (typeof document === 'undefined') {
    return createProceduralDataTexture(256, 32, (u, v) => {
      const band = Math.sin(v * Math.PI);
      const seg = ((Math.floor(u * 24) % 3) !== 0) ? 1.0 : 0.2;
      const tick = (Math.floor(u * 128) % 4 === 0 && v > 0.25 && v < 0.75) ? 1.0 : 0.35;
      const val = Math.floor(band * seg * tick * 255);
      return [val, val, val, val];
    });
  }

  const width = 1024;
  const height = 128;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  const rng = createSeededRandom(981723);

  ctx.clearRect(0, 0, width, height);

  // Subtle edge rails
  ctx.strokeStyle = 'rgba(255,255,255,0.38)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, 14);
  ctx.lineTo(width, 14);
  ctx.moveTo(0, height - 14);
  ctx.lineTo(width, height - 14);
  ctx.stroke();

  // Segmented holographic arc blocks
  let cursor = 0;
  while (cursor < width) {
    const segLen = 28 + rng() * 96;
    const gap = 10 + rng() * 28;
    const isBright = rng() < 0.26;
    const alpha = isBright ? 0.92 : 0.22 + rng() * 0.35;
    const y = isBright ? 38 : 30 + rng() * 36;
    const h = isBright ? 52 : 12 + rng() * 22;

    ctx.fillStyle = `rgba(255,255,255,${alpha.toFixed(3)})`;
    ctx.fillRect(cursor, y, segLen, h);

    if (isBright) {
      // Inner dark cutout lines inside bright blocks for sci-fi UI feel
      ctx.clearRect(cursor + 6, y + 8, Math.max(4, segLen * 0.35), 4);
      ctx.clearRect(cursor + 6, y + h - 12, Math.max(4, segLen * 0.55), 3);
    }

    cursor += segLen + gap;
  }

  // Fine precision tick marks along ring circumference
  for (let x = 0; x < width; x += 8) {
    const major = x % 64 === 0;
    ctx.fillStyle = major ? 'rgba(255,255,255,0.85)' : 'rgba(255,255,255,0.3)';
    ctx.fillRect(x, major ? 18 : 22, major ? 2 : 1, major ? 16 : 8);
    ctx.fillRect(x, major ? height - 34 : height - 30, major ? 2 : 1, major ? 16 : 8);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates a soft multi-stop radial glow sprite texture for particles and mist wisps.
 */
export function createGlowSpriteTexture() {
  if (typeof document === 'undefined') {
    return createProceduralDataTexture(64, 64, (u, v) => {
      const dx = (u - 0.5) * 2;
      const dy = (v - 0.5) * 2;
      const dist = Math.min(1, Math.hypot(dx, dy));
      const falloff = Math.pow(1 - dist, 2.4);
      const val = Math.floor(falloff * 255);
      return [255, 255, 255, val];
    });
  }

  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  const half = size / 2;
  const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
  grad.addColorStop(0.0, 'rgba(255,255,255,1.0)');
  grad.addColorStop(0.18, 'rgba(255,255,255,0.82)');
  grad.addColorStop(0.45, 'rgba(255,255,255,0.28)');
  grad.addColorStop(1.0, 'rgba(255,255,255,0.0)');

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}
