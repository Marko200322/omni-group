export const atmosphereVertexShader = /* glsl */ `
varying vec3 vNormal;
void main() {
  vNormal = normalize(normalMatrix * normal);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

export const atmosphereFragmentShader = /* glsl */ `
varying vec3 vNormal;
void main() {
  float rim = 1.0 - dot(vNormal, vec3(0.0, 0.0, 1.0));
  float intensity = pow(rim, 2.2) * 1.65;
  vec3 glow = vec3(0.2, 0.85, 1.0);
  gl_FragColor = vec4(glow, intensity * 1.0);
}
`;

export const earthVertexShader = /* glsl */ `
varying vec2 vUv;
varying vec3 vNormalW;
void main() {
  vUv = uv;
  vNormalW = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

export const earthFragmentShader = /* glsl */ `
uniform sampler2D dayTexture;
uniform sampler2D nightTexture;
uniform vec3 sunDirection;
varying vec2 vUv;
varying vec3 vNormalW;
void main() {
  float lambert = dot(normalize(vNormalW), normalize(sunDirection));
  vec4 dayColor = texture2D(dayTexture, vUv);
  vec4 nightColor = texture2D(nightTexture, vUv);
  float dayMix = smoothstep(-0.05, 0.35, lambert);
  vec3 nightLit = nightColor.rgb * (1.35 + nightColor.a * 3.0);
  nightLit *= vec3(0.55, 0.88, 1.15);
  vec3 color = mix(nightLit, dayColor.rgb * vec3(0.75, 0.92, 1.08), dayMix);
  color += vec3(0.06, 0.22, 0.45) * pow(max(0.0, lambert), 3.0);
  gl_FragColor = vec4(color, 1.0);
}
`;