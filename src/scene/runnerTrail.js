import * as THREE from 'three';

const TRAILS = {
  sakura: { kind: 0, color: 0xf18ab0, interval: 0.070, size: 0.128, height: 0.82, life: 0.81 },
  shrine: { kind: 1, color: 0x9adfff, interval: 0.099, size: 0.102, height: 0.64, life: 1.0 },
  oni: { kind: 2, color: 0xf46f4c, interval: 0.074, size: 0.087, height: 0.27, life: 0.70 },
};
const PARTICLE_COUNT = 20;

export function createRunnerTrail(root) {
  const positions = new Float32Array(PARTICLE_COUNT * 3);
  const opacity = new Float32Array(PARTICLE_COUNT);
  const spin = new Float32Array(PARTICLE_COUNT);
  const life = new Float32Array(PARTICLE_COUNT);
  const velocity = new Float32Array(PARTICLE_COUNT);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute('fade', new THREE.BufferAttribute(opacity, 1).setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute('spin', new THREE.BufferAttribute(spin, 1).setUsage(THREE.DynamicDrawUsage));
  const material = new THREE.ShaderMaterial({
    uniforms: {
      shape: { value: 0 }, pigment: { value: new THREE.Color() }, pointSize: { value: 12 },
    },
    transparent: true,
    depthWrite: false,
    vertexShader: `
      uniform float pointSize;
      attribute float fade;
      attribute float spin;
      varying float vFade;
      varying float vSpin;
      void main() {
        vec4 point = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * point;
        gl_PointSize = clamp(pointSize / max(1.0, -point.z), 1.0, 46.0);
        vFade = fade;
        vSpin = spin;
      }`,
    fragmentShader: `
      uniform float shape;
      uniform vec3 pigment;
      varying float vFade;
      varying float vSpin;
      void main() {
        if (vFade < 0.008) discard;
        vec2 p = gl_PointCoord * 2.0 - 1.0;
        float s = sin(vSpin);
        float c = cos(vSpin);
        p = mat2(c, -s, s, c) * p;
        float edge;
        if (shape < 0.5) {
          vec2 q = vec2(p.x * 1.4 - 0.20 * p.y, p.y);
          edge = length(q) + p.y * 0.22;
          edge = max(edge, 0.97 - length(q - vec2(0.10, -0.86)) * 0.85);
        } else if (shape < 1.5) {
          vec2 q = abs(p);
          edge = mix(q.x + q.y, max(q.x, q.y) * 1.8, 0.44);
        } else {
          edge = length(vec2(p.x * 1.54, p.y * 0.83));
        }
        float fade = (1.0 - smoothstep(0.48, 0.92, edge)) * vFade;
        vec3 color = mix(pigment, vec3(1.0, 0.87, 0.77), (1.0 - smoothstep(0.22, 0.8, edge)) * 0.30);
        gl_FragColor = vec4(color, fade);
        #include <colorspace_fragment>
      }`,
  });
  const points = new THREE.Points(geometry, material);
  points.name = 'runner-style-trail';
  points.visible = false;
  points.frustumCulled = false;
  root.add(points);
  let selected;
  let clock = 0, cursor = 0;
  let lastX = 0, lastY = 0;
  let time = 0;

  function reset() {
    life.fill(0);
    opacity.fill(0);
    clock = 0;
    lastX = root.position.x;
    lastY = root.position.y;
    points.visible = false;
  }

  function select(skinId) {
    selected = TRAILS[skinId];
    reset();
    if (!selected) return;
    material.uniforms.shape.value = selected.kind;
    material.uniforms.pigment.value.setHex(selected.color);
  }

  function update(dt, speed, action, flying) {
    if (!selected || dt <= 0) return;
    const dx = root.position.x - lastX;
    const dy = root.position.y - lastY;
    lastX = root.position.x;
    lastY = root.position.y;
    time += dt;
    points.visible = speed >= 6 && !flying;
    if (!points.visible) {
      reset();
      return;
    }
    material.uniforms.pointSize.value = selected.size * Math.min(window.innerHeight, 1200) * Math.min(window.devicePixelRatio, 2);
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      life[i] = Math.max(0, life[i] - dt);
      opacity[i] = 0.72 * Math.min(1, life[i] * 4.5) * Math.min(1, (selected.life - life[i]) * 10);
      const k = i * 3;
      positions[k] += velocity[i] * dt - dx;
      positions[k + 1] += (selected.kind === 0 ? -0.30 : 0.48) * dt - dy;
      positions[k + 2] -= (1.25 + speed * 0.31) * dt;
      spin[i] += velocity[i] * dt * 5.2;
    }
    clock += dt;
    if (clock >= selected.interval) {
      clock -= selected.interval;
      const i = cursor++ % PARTICLE_COUNT;
      const k = i * 3;
      const wave = Math.sin(time * 11.42 + i * 2.32);
      const side = i % 2 ? -1 : 1;
      positions[k] = side * (0.23 + 0.15 * Math.abs(wave));
      positions[k + 1] = (action === 'sliding' ? selected.height * 0.58 : selected.height) + 0.15 * wave;
      positions[k + 2] = -0.26 + 0.078 * wave;
      velocity[i] = side * (0.19 + 0.45 * Math.abs(wave));
      life[i] = selected.life;
      spin[i] = time * 2.7 + i * 0.5;
    }
    geometry.attributes.position.needsUpdate = true;
    geometry.attributes.fade.needsUpdate = true;
    geometry.attributes.spin.needsUpdate = true;
  }

  return { select, reset, update };
}
