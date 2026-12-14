'use client';

import { useEffect, useRef } from 'react';
import { useReducedMotion } from '@/lib/use-reduced-motion';

const VERT = `
attribute vec2 aPos;
void main() {
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`;

const FRAG = `
precision mediump float;
uniform sampler2D uTex;
uniform vec2 uRes;
uniform float uRot;

float hit(vec3 ro, vec3 rd, float r) {
  float b = dot(ro, rd);
  float c = dot(ro, ro) - r * r;
  float d = b * b - c;
  if (d < 0.0) return -1.0;
  return -b - sqrt(d);
}

void main() {
  vec2 uv = (gl_FragCoord.xy / uRes) * 2.0 - 1.0;
  uv.x *= uRes.x / uRes.y;
  vec3 ro = vec3(0.0, 0.06, 2.45);
  vec3 rd = normalize(vec3(uv * 1.02, -1.65));
  float t = hit(ro, rd, 1.0);
  vec3 col = vec3(0.0);
  float alpha = 0.0;

  if (t > 0.0) {
    vec3 p = ro + rd * t;
    vec3 n = normalize(p);
    float tilt = 0.18;
    float cy = cos(tilt);
    float sy = sin(tilt);
    vec3 tilted = vec3(n.x, n.y * cy - n.z * sy, n.y * sy + n.z * cy);
    float c = cos(uRot);
    float s = sin(uRot);
    vec3 q = vec3(tilted.x * c + tilted.z * s, tilted.y, -tilted.x * s + tilted.z * c);
    float lat = asin(clamp(q.y, -1.0, 1.0));
    float lon = atan(q.z, q.x);
    vec2 tuv = vec2(lon / 6.2831853 + 0.5, lat / 3.1415926 + 0.5);
    vec3 tex = texture2D(uTex, tuv).rgb;
    vec3 L = normalize(vec3(-0.45, 0.55, 0.7));
    float ndl = clamp(dot(n, L), 0.0, 1.0);
    float fres = pow(1.0 - clamp(dot(n, -rd), 0.0, 1.0), 2.15);
    float lights = smoothstep(0.12, 0.55, max(tex.r, tex.g * 0.85));
    col = tex * (0.85 + ndl * 1.05);
    col += vec3(1.0, 0.88, 0.62) * lights * 1.25;
    col += vec3(0.28, 0.72, 1.0) * fres * 1.05;
    float spec = pow(clamp(dot(reflect(-L, n), -rd), 0.0, 1.0), 42.0);
    col += vec3(0.7, 0.9, 1.0) * spec * 0.35;
    alpha = 1.0;
  }

  float halo = hit(ro, rd, 1.14);
  if (halo > 0.0 && t < 0.0) {
    vec3 p = ro + rd * halo;
    vec3 n = normalize(p);
    float fres = pow(1.0 - clamp(dot(n, -rd), 0.0, 1.0), 1.25);
    col += vec3(0.22, 0.68, 1.0) * fres;
    alpha = max(alpha, fres * 0.92);
  }

  if (alpha < 0.02) discard;
  gl_FragColor = vec4(col, alpha);
}
`;

function compile(gl: WebGLRenderingContext, type: number, source: string) {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

export function NetworkGlobe() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const prefersReduced = useReducedMotion();

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const gl = canvas.getContext('webgl', { alpha: true, premultipliedAlpha: false, antialias: true });
    if (!gl) return;

    const vs = compile(gl, gl.VERTEX_SHADER, VERT);
    const fs = compile(gl, gl.FRAGMENT_SHADER, FRAG);
    if (!vs || !fs) return;
    const program = gl.createProgram();
    if (!program) return;
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return;
    gl.useProgram(program);

    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(program, 'aPos');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 1);

    const uRes = gl.getUniformLocation(program, 'uRes');
    const uRot = gl.getUniformLocation(program, 'uRot');
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

    const motionOff = prefersReduced || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let rot = 2.25;
    let raf = 0;
    let stopped = false;

    const draw = () => {
      const cssW = canvas.clientWidth;
      const cssH = canvas.clientHeight;
      if (cssW < 2 || cssH < 2) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.round(cssW * dpr);
      const h = Math.round(cssH * dpr);
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      gl.viewport(0, 0, w, h);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.uniform2f(uRes, w, h);
      gl.uniform1f(uRot, rot);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    };

    const tick = () => {
      if (stopped || document.hidden) return;
      rot += 0.0014;
      draw();
      raf = requestAnimationFrame(tick);
    };

    const start = () => {
      cancelAnimationFrame(raf);
      draw();
      if (motionOff || document.hidden) return;
      raf = requestAnimationFrame(tick);
    };

    const onVisibility = () => {
      if (document.hidden) cancelAnimationFrame(raf);
      else start();
    };

    const image = new Image();
    image.onload = () => {
      if (stopped) return;
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
      start();
    };
    image.src = '/earth-night.jpg';

    const observer = new ResizeObserver(() => draw());
    observer.observe(canvas);
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      stopped = true;
      cancelAnimationFrame(raf);
      observer.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
      gl.deleteProgram(program);
      gl.deleteTexture(texture);
      gl.deleteBuffer(buffer);
    };
  }, [prefersReduced]);

  return <canvas ref={canvasRef} aria-hidden className="block h-full w-full" />;
}
