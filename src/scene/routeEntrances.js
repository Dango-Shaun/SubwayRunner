import * as THREE from 'three';
import { lanternGlow, paintedSurface, routePoster } from './paintedTextures.js';
import { createSceneryBatch } from './sceneryGeometry.js';

const REGIONS = [
  ['晨光校园', '校 园 街 区', '#e2ae84'],
  ['雨林旧线', '溪 岸 森 林', '#adc28e'],
  ['黄昏山道', '高 地 山 脊', '#dfb184'],
  ['雪夜神社', '山 間 参 道', '#e6b083'],
];

export function createRouteEntrances() {
  const mat = (color, extras = {}) => new THREE.MeshLambertMaterial({ color, ...extras });
  const plaster = paintedSurface('plaster', 2, 2);
  const bronze = mat(0xb69161);
  const stone = mat(0xacaaaa, { map: plaster });
  const timber = mat(0x73584e);
  const red = mat(0xbc5147, { emissive: 0x401b19, emissiveIntensity: 0.39 });
  const shadowRed = mat(0x703a43);
  const teal = mat(0x395b63);
  const forestGreen = mat(0x6a865e);
  const rust = mat(0xa0725f, { map: plaster });
  const snow = mat(0xd6e1ec);
  const paper = mat(0xf6ddaf);
  const bulb = new THREE.MeshBasicMaterial({ color: 0xffd79a });
  const glow = new THREE.MeshBasicMaterial({
    map: lanternGlow(), side: THREE.DoubleSide, transparent: true,
    depthWrite: false, opacity: 0.44, blending: THREE.AdditiveBlending,
  });
  const needle = new THREE.IcosahedronGeometry(1, 1);
  const designs = REGIONS.map(([title, subtitle, accent], i) => new THREE.MeshBasicMaterial({
    map: routePoster(title, subtitle, accent, i === 3),
  }));

  function placard(b, type, x, y, z, width, foundation) {
    b.box(foundation, x, y, z, width + 0.21, width * 0.56 + 0.17, 0.19);
    const words = new THREE.PlaneGeometry(width, width * 0.56).rotateY(Math.PI);
    b.add(designs[type], words, x, y, z - 0.106);
  }

  function lantern(b, material, x, y, z, decorative = false) {
    b.post(bulb, x, y, z, 0.18, 0.18, 0.41, decorative ? 12 : 4);
    for (const h of [-0.24, 0.24]) {
      b.post(material, x, y + h, z, 0.232, 0.232, 0.10, 8);
    }
    if (decorative) for (const s of [-1, 1]) {
      b.post(material, x, y + s * 0.125, z, 0.188, 0.188, 0.020, 10);
    }
    const halo = new THREE.PlaneGeometry(1.62, 1.63).rotateY(Math.PI);
    b.add(glow, halo, x, y, z - 0.32);
  }

  function base(b, x, z, type) {
    const flooring = type === 3 ? snow : stone;
    for (let j = 0; j < 5; j++) {
      b.box(flooring, x, 0.06 + j * 0.025, z + (j - 2) * 0.70,
        2.80 - Math.abs(j - 2) * 0.23, 0.14 + j * 0.05, 0.67);
    }
  }

  function cityGate(b, side) {
    const x = side * 9.33, z = -8.8;
    base(b, x, z + 1.0, 0);
    for (const end of [-1, 1]) {
      const px = x + end * 2.05;
      for (let row = 0; row < 6; row++) {
        b.box(row % 2 ? rust : stone, px, 0.30 + row * 0.52, z, 0.49, 0.49, 0.55);
      }
      b.box(teal, px, 3.20, z, 0.56, 0.20, 0.69);
      lantern(b, bronze, px, 2.44, z - 0.40);
      b.box(teal, px + end * 0.66, 1.06, z, 1.13, 0.14, 0.12);
    }
    b.box(teal, x, 3.23, z, 4.68, 0.23, 0.54);
    for (let i = -4; i <= 4; i++) {
      const px = x + i * 0.52;
      b.box(bronze, px, 3.16, z - 0.27, 0.16, 0.06, 0.03);
    }
    placard(b, 0, x, 3.03, z - 0.27, 1.88, teal);
  }

  function forestTrail(b, side) {
    const x = side * 8.93, z = -7.4;
    base(b, x, z + 0.96, 1);
    for (const end of [-1, 1]) {
      const px = x + end * 1.03;
      b.post(stone, px, 0.31, z, 0.22, 0.30, 0.61, 7);
      b.beam(timber, [px, 0.57, z], [x + end * 0.94, 2.65, z + 0.13], 0.21);
      b.add(forestGreen, needle.clone().scale(0.31, 0.15, 0.42), px, 0.66, z);
      b.add(forestGreen, needle.clone().scale(0.41, 0.31, 0.33), px + end * 0.54, 0.22, z - 0.31);
    }
    b.box(timber, x, 2.64, z, 2.65, 0.24, 0.49);
    b.box(teal, x, 2.80, z, 2.71, 0.11, 0.61);
    placard(b, 1, x, 2.21, z - 0.16, 1.73, timber);
    lantern(b, bronze, x - side * 0.93, 1.53, z - 0.24);
  }

  function ridgeSign(b, side) {
    const x = side * 9.66, z = -7.08;
    base(b, x, z + 1.01, 2);
    for (let i = 0; i < 6; i++) {
      const shape = new THREE.DodecahedronGeometry(1, 0)
        .scale((1.83 - i * 0.13) * 0.5, 0.44, (1.05 - i * 0.07) * 0.56)
        .rotateY(i * 0.46);
      b.add(i % 2 ? rust : stone, shape, x + side * (0.60 + i * 0.12), 0.31 + i * 0.44, z + i * 0.092);
    }
    b.post(teal, x - side * 0.73, 1.12, z - 0.27, 0.096, 0.12, 2.17, 8);
    placard(b, 2, x - side * 0.73, 2.18, z - 0.42, 1.54, timber);
    lantern(b, bronze, x + side * 0.71, 3.18, z + 0.35);
  }

  function winterApproach(b, side) {
    const x = side * 9.73, z = -8.72;
    base(b, x, z + 1.45, 3);
    for (const end of [-1, 1]) {
      const px = x + end * 1.72;
      b.post(stone, px, 0.15, z, 0.28, 0.38, 0.30, 10);
      b.beam(red, [px, 0.30, z], [x + end * 1.54, 3.81, z], 0.30);
      b.post(shadowRed, px, 0.38, z, 0.24, 0.24, 0.42, 9);
      b.beam(teal, [x + end * 1.43, 4.02, z], [x + end * 2.22, 4.27, z], 0.21, 0.61);
      lantern(b, shadowRed, px - end * 0.68, 2.39, z - 0.33, true);
      b.beam(bronze, [px, 2.83, z - 0.22], [x + end * 0.79, 2.64, z - 0.32], 0.045);
    }
    b.box(red, x, 3.37, z, 4.22, 0.29, 0.35);
    b.box(teal, x, 4.06, z, 3.05, 0.22, 0.63);
    b.box(snow, x, 4.20, z, 2.97, 0.09, 0.52);
    placard(b, 3, x, 3.46, z - 0.26, 1.44, shadowRed);
    b.beam(bronze, [x - 0.81, 2.64, z - 0.32], [x + 0.81, 2.64, z - 0.32], 0.051);
    for (let i = -2; i <= 2; i++) {
      b.box(paper, x + i * 0.35, 2.44 - Math.cos(i * 0.9) * 0.09, z - 0.32, 0.11, 0.33, 0.04, i * 0.07);
    }
  }

  const builders = [cityGate, forestTrail, ridgeSign, winterApproach];
  const templates = REGIONS.map((_, region) => [-1, 1].map((side) => {
    const batch = createSceneryBatch();
    builders[region](batch, side);
    return batch.finish(`route-entrance-${region}`);
  }));

  return (region, ordinal) => templates[region][ordinal % 2].clone();
}
