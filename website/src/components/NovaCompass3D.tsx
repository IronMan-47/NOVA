"use client";

import React, { useEffect, useRef, useState } from "react";

interface NovaCompass3DProps {
  size?: number;
  interactive?: boolean;
  className?: string;
}

const deg = (d: number) => (d * Math.PI) / 180;
const norm3 = (v: number[]): [number, number, number] => {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};
const cross3 = (a: number[], b: number[]): [number, number, number] => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];

const mat4Mul = (a: Float32Array, b: Float32Array): Float32Array => {
  const o = new Float32Array(16);
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      o[c * 4 + r] =
        a[r] * b[c * 4] +
        a[4 + r] * b[c * 4 + 1] +
        a[8 + r] * b[c * 4 + 2] +
        a[12 + r] * b[c * 4 + 3];
    }
  }
  return o;
};

const mat4Translate = (x: number, y: number, z: number) =>
  new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1]);
const mat4RotX = (a: number) => {
  const c = Math.cos(a);
  const s = Math.sin(a);
  return new Float32Array([1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1]);
};
const mat4RotY = (a: number) => {
  const c = Math.cos(a);
  const s = Math.sin(a);
  return new Float32Array([c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1]);
};
const mat4RotZ = (a: number) => {
  const c = Math.cos(a);
  const s = Math.sin(a);
  return new Float32Array([c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
};
const mat4RotAxis = (axis: number[], a: number) => {
  const [x, y, z] = norm3(axis);
  const c = Math.cos(a);
  const s = Math.sin(a);
  const t = 1 - c;
  return new Float32Array([
    t * x * x + c,
    t * x * y + s * z,
    t * x * z - s * y,
    0,
    t * x * y - s * z,
    t * y * y + c,
    t * y * z + s * x,
    0,
    t * x * z + s * y,
    t * y * z - s * x,
    t * z * z + c,
    0,
    0,
    0,
    0,
    1,
  ]);
};
const mat4EulerXYZ = (rx: number, ry: number, rz: number) =>
  mat4Mul(mat4Mul(mat4RotX(deg(rx)), mat4RotY(deg(ry))), mat4RotZ(deg(rz)));
const mat4Perspective = (fovy: number, aspect: number, near: number, far: number) => {
  const f = 1 / Math.tan(fovy / 2);
  const nf = 1 / (near - far);
  return new Float32Array([
    f / aspect,
    0,
    0,
    0,
    0,
    f,
    0,
    0,
    0,
    0,
    (far + near) * nf,
    -1,
    0,
    0,
    2 * far * near * nf,
    0,
  ]);
};

export function CompassFallbackSvg({ size = 32 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <ellipse
        cx="32"
        cy="32"
        rx="24"
        ry="24"
        stroke="#38BDF8"
        strokeOpacity="0.7"
        strokeWidth="2"
      />
      <ellipse
        cx="32"
        cy="32"
        rx="27"
        ry="10"
        transform="rotate(-18 32 32)"
        stroke="#7DD3FC"
        strokeWidth="1.5"
      />
      <path
        d="M32 7L36.5 25.5L55 32L36.5 38.5L32 57L27.5 38.5L9 32L27.5 25.5L32 7Z"
        fill="#DC2626"
        stroke="#FCA5A5"
        strokeWidth="0.9"
      />
      <path
        d="M32 19L39 25L45 32L39 39L32 45L25 39L19 32L25 25L32 19Z"
        fill="#991B1B"
        opacity="0.85"
      />
      <circle cx="56" cy="24" r="2.8" fill="#BAE6FD" />
    </svg>
  );
}

export function NovaCompass3D({
  size = 36,
  interactive = false,
  className = "",
}: NovaCompass3DProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [webglUnsupported, setWebglUnsupported] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const glContext = canvas.getContext("webgl2", {
      antialias: true,
      alpha: true,
      premultipliedAlpha: false,
    });
    if (!glContext) {
      queueMicrotask(() => setWebglUnsupported(true));
      return;
    }
    const gl: WebGL2RenderingContext = glContext;

    const vsSrc = `#version 300 es
      layout(location=0) in vec3 aPos;
      layout(location=1) in vec3 aNorm;
      uniform mat4 uMVP, uModel;
      out vec3 vNorm, vWorldPos;
      void main() {
        vec4 wp = uModel * vec4(aPos, 1.0);
        vWorldPos = wp.xyz;
        vNorm = mat3(uModel) * aNorm;
        gl_Position = uMVP * vec4(aPos, 1.0);
      }`;

    const fsSrc = `#version 300 es
      precision highp float;
      in vec3 vNorm, vWorldPos;
      uniform vec4 uBaseColor;
      uniform vec3 uEmissive;
      uniform float uMetallic, uRoughness;
      uniform vec3 uCamPos;
      out vec4 outColor;
      void main() {
        vec3 N = normalize(vNorm);
        vec3 V = normalize(uCamPos - vWorldPos);
        vec3 L1 = normalize(vec3(0.55, 0.75, 0.65));
        vec3 L2 = normalize(vec3(-0.6, -0.3, 0.7));
        float d1 = max(dot(N, L1), 0.0);
        float d2 = max(dot(N, L2), 0.0) * 0.45;
        vec3 H1 = normalize(L1 + V);
        float spec = pow(max(dot(N, H1), 0.0), mix(128.0, 14.0, uRoughness)) * mix(0.25, 1.1, uMetallic);
        float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.0) * 0.35;
        vec3 col = uBaseColor.rgb * (0.18 + 0.85 * d1 + d2) + spec * mix(vec3(1.0), uBaseColor.rgb, uMetallic * 0.6) + uEmissive + fresnel * uEmissive;
        outColor = vec4(col, uBaseColor.a);
      }`;

    const compile = (type: number, src: string) => {
      const shader = gl.createShader(type);
      if (!shader) return null;
      gl.shaderSource(shader, src);
      gl.compileShader(shader);
      return shader;
    };

    const vs = compile(gl.VERTEX_SHADER, vsSrc);
    const fs = compile(gl.FRAGMENT_SHADER, fsSrc);
    const prog = gl.createProgram();
    if (!vs || !fs || !prog) {
      queueMicrotask(() => setWebglUnsupported(true));
      return;
    }

    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    gl.useProgram(prog);

    const uMVP = gl.getUniformLocation(prog, "uMVP");
    const uModel = gl.getUniformLocation(prog, "uModel");
    const uBaseColor = gl.getUniformLocation(prog, "uBaseColor");
    const uEmissive = gl.getUniformLocation(prog, "uEmissive");
    const uMetallic = gl.getUniformLocation(prog, "uMetallic");
    const uRoughness = gl.getUniformLocation(prog, "uRoughness");
    const uCamPos = gl.getUniformLocation(prog, "uCamPos");

    const buffersToDispose: WebGLBuffer[] = [];
    const vaosToDispose: WebGLVertexArrayObject[] = [];

    function createGPUMesh(pos: number[], norm: number[], idx: number[]) {
      const vao = gl.createVertexArray();
      const pBuf = gl.createBuffer();
      const nBuf = gl.createBuffer();
      const iBuf = gl.createBuffer();
      if (!vao || !pBuf || !nBuf || !iBuf) {
        throw new Error("WebGL buffer allocation failed");
      }
      vaosToDispose.push(vao);
      buffersToDispose.push(pBuf, nBuf, iBuf);

      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, pBuf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(pos), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);

      gl.bindBuffer(gl.ARRAY_BUFFER, nBuf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(norm), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 0, 0);

      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, iBuf);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(idx), gl.STATIC_DRAW);
      gl.bindVertexArray(null);
      return { vao, count: idx.length };
    }

    function makeStar() {
      const zPeak = 0.24;
      const arms = [
        [0, 0.78],
        [45, 0.45],
        [90, 0.9],
        [135, 0.45],
        [180, 0.78],
        [225, 0.45],
        [270, 0.9],
        [315, 0.45],
      ];
      const vAngs = [25, 65, 115, 155, 205, 245, 295, 335];
      const vr = 0.215;
      const tips = arms.map(([a, r]) => [r * Math.cos(deg(a)), r * Math.sin(deg(a)), 0]);
      const vals = vAngs.map((a) => [vr * Math.cos(deg(a)), vr * Math.sin(deg(a)), 0]);
      const cf = [0, 0, zPeak];
      const cb = [0, 0, -zPeak];
      const tris: number[][][] = [];
      for (let i = 0; i < 8; i++) {
        const t = tips[i];
        const vc = vals[i];
        const vw = vals[(i + 7) % 8];
        tris.push([cf, t, vc], [cf, vw, t], [cb, vc, t], [cb, t, vw]);
      }
      const pos: number[] = [];
      const norm: number[] = [];
      const idx: number[] = [];
      tris.forEach(([p0, p1, p2], ti) => {
        const n = norm3(
          cross3(
            [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]],
            [p2[0] - p0[0], p2[1] - p0[1], p2[2] - p0[2]]
          )
        );
        const b = ti * 3;
        pos.push(...p0, ...p1, ...p2);
        norm.push(...n, ...n, ...n);
        idx.push(b, b + 1, b + 2);
      });
      return createGPUMesh(pos, norm, idx);
    }

    function makeTorusArc(
      majorR: number,
      rFn: (u: number) => number,
      a0 = 0,
      a1 = 360,
      segU = 72,
      segV = 10,
      closedU = true
    ) {
      const pos: number[] = [];
      const norm: number[] = [];
      const idx: number[] = [];
      const uCnt = closedU ? segU : segU + 1;
      for (let iu = 0; iu < uCnt; iu++) {
        const uf = iu / segU;
        const th = deg(a0 + (a1 - a0) * uf);
        const ct = Math.cos(th);
        const st = Math.sin(th);
        const rt = rFn(uf);
        for (let iv = 0; iv < segV; iv++) {
          const ph = 2 * Math.PI * (iv / segV);
          const cp = Math.cos(ph);
          const sp = Math.sin(ph);
          const nx = ct * cp;
          const ny = st * cp;
          const nz = sp;
          pos.push(majorR * ct + nx * rt, majorR * st + ny * rt, nz * rt);
          norm.push(nx, ny, nz);
        }
      }
      for (let iu = 0; iu < segU; iu++) {
        const iun = closedU ? (iu + 1) % uCnt : iu + 1;
        for (let iv = 0; iv < segV; iv++) {
          const ivn = (iv + 1) % segV;
          const a = iu * segV + iv;
          const b = iun * segV + iv;
          const c = iun * segV + ivn;
          const d = iu * segV + ivn;
          idx.push(a, b, c, a, c, d);
        }
      }
      return { pos, norm, idx };
    }

    function mergeParts(parts: Array<{ pos: number[]; norm: number[]; idx: number[] }>) {
      const pos: number[] = [];
      const norm: number[] = [];
      const idx: number[] = [];
      let off = 0;
      for (const p of parts) {
        pos.push(...p.pos);
        norm.push(...p.norm);
        for (const i of p.idx) idx.push(i + off);
        off += p.pos.length / 3;
      }
      return createGPUMesh(pos, norm, idx);
    }

    function makeSphere(rad: number, rings = 12, secs = 16) {
      const pos: number[] = [];
      const norm: number[] = [];
      const idx: number[] = [];
      for (let r = 0; r <= rings; r++) {
        const ph = Math.PI * (r / rings);
        const sp = Math.sin(ph);
        const cp = Math.cos(ph);
        for (let s = 0; s <= secs; s++) {
          const th = 2 * Math.PI * (s / secs);
          const nx = sp * Math.cos(th);
          const ny = cp;
          const nz = sp * Math.sin(th);
          pos.push(rad * nx, rad * ny, rad * nz);
          norm.push(nx, ny, nz);
        }
      }
      const st = secs + 1;
      for (let r = 0; r < rings; r++) {
        for (let s = 0; s < secs; s++) {
          const a = r * st + s;
          const b = (r + 1) * st + s;
          const c = (r + 1) * st + s + 1;
          const d = r * st + s + 1;
          if (r !== 0) idx.push(a, d, b);
          if (r !== rings - 1) idx.push(b, d, c);
        }
      }
      return createGPUMesh(pos, norm, idx);
    }

    function makeTechArcs() {
      const specs = [
        [1.32, 62, 108, 0.011, 14],
        [1.32, 282, 318, 0.011, 10],
        [1.32, 206, 232, 0.009, 9],
      ];
      const parts = [];
      for (const [mr, a0, a1, rt, nt] of specs) {
        parts.push(
          makeTorusArc(mr, (t) => rt * Math.sin(Math.PI * (0.12 + 0.76 * t)), a0, a1, 24, 8, false)
        );
        const span = (a1 - a0) * 0.55;
        const ts = a0 + (a1 - a0) * 0.15;
        for (let k = 0; k < nt; k++) {
          const ang = ts + span * (k / Math.max(1, nt - 1));
          parts.push(makeTorusArc(mr - 0.036, () => 0.0045, ang - 0.7, ang + 0.7, 2, 6, false));
        }
      }
      return mergeParts(parts);
    }

    const meshes = {
      star: makeStar(),
      inner1: (() => {
        const d = makeTorusArc(1.0, () => 0.022, 0, 360, 72, 10, true);
        return createGPUMesh(d.pos, d.norm, d.idx);
      })(),
      inner2: (() => {
        const d = makeTorusArc(0.955, () => 0.014, 0, 360, 72, 8, true);
        return createGPUMesh(d.pos, d.norm, d.idx);
      })(),
      outer: (() => {
        const d = makeTorusArc(1.09, () => 0.012, 0, 360, 72, 8, true);
        return createGPUMesh(d.pos, d.norm, d.idx);
      })(),
      orbitTrack: (() => {
        const d = makeTorusArc(1.28, () => 0.008, 0, 360, 72, 8, true);
        return createGPUMesh(d.pos, d.norm, d.idx);
      })(),
      cometWake: (() => {
        const d = makeTorusArc(1.28, (t) => 0.006 + 0.02 * Math.pow(t, 2.2), -220, 0, 56, 8, false);
        return createGPUMesh(d.pos, d.norm, d.idx);
      })(),
      orbCore: makeSphere(0.05),
      orbHalo: makeSphere(0.095),
      techArcs: makeTechArcs(),
    };

    const mats = {
      star: {
        base: [0.85, 0.05, 0.08, 1.0],
        emis: [0.24, 0.02, 0.03],
        met: 0.78,
        rough: 0.24,
      },
      bright: {
        base: [0.35, 0.82, 1.0, 1.0],
        emis: [0.38, 0.82, 1.0],
        met: 0.1,
        rough: 0.2,
      },
      soft: {
        base: [0.14, 0.55, 1.0, 0.65],
        emis: [0.14, 0.52, 1.0],
        met: 0.1,
        rough: 0.25,
      },
      orbCore: {
        base: [1.0, 1.0, 1.0, 1.0],
        emis: [0.9, 0.98, 1.0],
        met: 0.0,
        rough: 0.1,
      },
      orbHalo: {
        base: [0.28, 0.8, 1.0, 0.34],
        emis: [0.25, 0.8, 1.0],
        met: 0.0,
        rough: 0.2,
      },
      tech: {
        base: [0.15, 0.6, 1.0, 0.82],
        emis: [0.15, 0.6, 1.0],
        met: 0.2,
        rough: 0.25,
      },
    };

    let yaw = 0.28;
    let pitch = 0.14;
    const dist = 3.85;
    let dragging = false;
    let lx = 0;
    let ly = 0;

    const onPointerDown = (e: PointerEvent) => {
      if (!interactive) return;
      dragging = true;
      lx = e.clientX;
      ly = e.clientY;
      canvas.setPointerCapture(e.pointerId);
    };
    const onPointerMove = (e: PointerEvent) => {
      if (!interactive || !dragging) return;
      yaw += (e.clientX - lx) * 0.01;
      pitch = Math.max(-1.4, Math.min(1.4, pitch + (e.clientY - ly) * 0.01));
      lx = e.clientX;
      ly = e.clientY;
    };
    const onPointerUp = () => {
      dragging = false;
    };

    if (interactive) {
      canvas.addEventListener("pointerdown", onPointerDown);
      canvas.addEventListener("pointermove", onPointerMove);
      canvas.addEventListener("pointerup", onPointerUp);
    }

    let animTime = 0;
    let lastTs = performance.now();
    let rafId = 0;

    function resize() {
      if (!canvas) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.max(1, Math.round(canvas.clientWidth * dpr));
      const h = Math.max(1, Math.round(canvas.clientHeight * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      gl?.viewport(0, 0, canvas.width, canvas.height);
    }

    function drawItem(
      mesh: { vao: WebGLVertexArrayObject; count: number },
      modelMat: Float32Array,
      vpMat: Float32Array,
      mat: { base: number[]; emis: number[]; met: number; rough: number }
    ) {
      if (!gl) return;
      gl.uniformMatrix4fv(uModel, false, modelMat);
      gl.uniformMatrix4fv(uMVP, false, mat4Mul(vpMat, modelMat));
      gl.uniform4fv(uBaseColor, mat.base);
      gl.uniform3fv(uEmissive, mat.emis);
      gl.uniform1f(uMetallic, mat.met);
      gl.uniform1f(uRoughness, mat.rough);
      gl.bindVertexArray(mesh.vao);
      gl.drawElements(gl.TRIANGLES, mesh.count, gl.UNSIGNED_SHORT, 0);
    }

    const frame = (ts: number) => {
      const dt = Math.min(0.05, (ts - lastTs) / 1000);
      lastTs = ts;
      animTime = (animTime + dt) % 12.0;

      resize();
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.DEPTH_TEST);

      const cx = dist * Math.cos(pitch) * Math.sin(yaw);
      const cy = dist * Math.sin(pitch);
      const cz = dist * Math.cos(pitch) * Math.cos(yaw);
      gl.uniform3f(uCamPos, cx, cy, cz);

      const proj = mat4Perspective(deg(42), canvas.width / Math.max(1, canvas.height), 0.1, 30.0);
      const f = norm3([-cx, -cy, -cz]);
      const r = norm3(cross3(f, [0, 1, 0]));
      const u = cross3(r, f);
      const view = new Float32Array([
        r[0],
        u[0],
        -f[0],
        0,
        r[1],
        u[1],
        -f[1],
        0,
        r[2],
        u[2],
        -f[2],
        0,
        -(r[0] * cx + r[1] * cy + r[2] * cz),
        -(u[0] * cx + u[1] * cy + u[2] * cz),
        f[0] * cx + f[1] * cy + f[2] * cz,
        1,
      ]);
      const vp = mat4Mul(proj, view);

      const p = animTime / 12.0;
      const tau = 2.0 * Math.PI;
      const mStar = mat4RotAxis([0.06, 1.0, 0.04], 2.0 * tau * p);
      const mInner1 = mat4Mul(mat4EulerXYZ(4, -6, 0), mat4RotAxis([0.85, 0.45, 0.25], 1.0 * tau * p));
      const mInner2 = mat4Mul(
        mat4EulerXYZ(-5, 9, 0),
        mat4RotAxis([-0.45, 0.88, 0.15], -2.0 * tau * p)
      );
      const mOuter = mat4Mul(mat4EulerXYZ(7, 5, 0), mat4RotAxis([0.65, -0.75, 0.1], 1.0 * tau * p));
      const mTech = mat4Mul(mat4EulerXYZ(2, -3, 0), mat4RotAxis([0.15, 0.1, 0.98], -1.0 * tau * p));
      const mOrbitPrecess = mat4RotY(1.0 * tau * p);
      const mOrbitFrame = mat4Mul(mOrbitPrecess, mat4EulerXYZ(68, -5, 10));
      const mSpinner = mat4Mul(mOrbitFrame, mat4RotZ(deg(-14) + 3.0 * tau * p));
      const mOrb = mat4Mul(mSpinner, mat4Translate(1.28, 0, 0));

      gl.disable(gl.BLEND);
      gl.depthMask(true);
      drawItem(meshes.star, mStar, vp, mats.star);
      drawItem(meshes.inner1, mInner1, vp, mats.bright);
      drawItem(meshes.cometWake, mSpinner, vp, mats.bright);
      drawItem(meshes.orbCore, mOrb, vp, mats.orbCore);

      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);
      drawItem(meshes.inner2, mInner2, vp, mats.soft);
      drawItem(meshes.outer, mOuter, vp, mats.soft);
      drawItem(meshes.orbitTrack, mOrbitFrame, vp, mats.soft);
      drawItem(meshes.techArcs, mTech, vp, mats.tech);
      drawItem(meshes.orbHalo, mOrb, vp, mats.orbHalo);
      gl.depthMask(true);

      rafId = requestAnimationFrame(frame);
    };

    rafId = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(rafId);
      if (interactive) {
        canvas.removeEventListener("pointerdown", onPointerDown);
        canvas.removeEventListener("pointermove", onPointerMove);
        canvas.removeEventListener("pointerup", onPointerUp);
      }
      vaosToDispose.forEach((v) => gl.deleteVertexArray(v));
      buffersToDispose.forEach((b) => gl.deleteBuffer(b));
      gl.deleteProgram(prog);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
    };
  }, [interactive]);

  if (webglUnsupported) {
    return <CompassFallbackSvg size={size} />;
  }

  return (
    <canvas
      ref={canvasRef}
      width={size}
      height={size}
      style={{ width: size, height: size }}
      aria-label="N.O.V.A 3D Crimson Compass Star emblem"
      className={`block shrink-0 ${interactive ? "cursor-grab active:cursor-grabbing" : ""} ${className}`}
    />
  );
}
