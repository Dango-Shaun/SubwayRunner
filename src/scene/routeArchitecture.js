import * as THREE from 'three';
import { createSceneryBatch } from './sceneryGeometry.js';
import { routePoster } from './paintedTextures.js';
import { funaya, canalStore, theatre, drumGate, timberGallery, moonMuseum } from './snowArchitecture.js';

// Buildings use local -Z as the approaching facade and -X as the track side.
// A site is mirrored as a whole, keeping balconies, braces and signs together.
const sides = [-1, 1];
const solid = new THREE.MeshLambertMaterial({ vertexColors: true });
const lit = new THREE.MeshBasicMaterial({ vertexColors: true });
const cube = new THREE.BoxGeometry();
const clay = 0xb9664a, ivory = 0xffebc5, navy = 0x344259, teal = 0x347677;
const oak = 0xa96339, cedar = 0x653e30, beam = 0x402e31, slate = 0x4a5263;
const brass = 0xe0a354, stone = 0x91857a, red = 0xc34337, snow = 0xdce8fa;
const glass = 0x49798a, glow = 0xffc072, paper = 0xffdf9d, fire = 0xff6840;

function workshop() {
  const batch = createSceneryBatch();
  const color = new THREE.Color();
  // Bake the palette into the vertex buffer. All fixed details share two draws per site.
  function add(c, geo, x, y, z) {
    const count = geo.attributes.position.count;
    const rgb = new Float32Array(count * 3);
    color.setHex(c);
    for (let i = 0; i < rgb.length; i += 3) color.toArray(rgb, i);
    geo.setAttribute('color', new THREE.BufferAttribute(rgb, 3));
    batch.add(c === glow || c === paper || c === fire ? lit : solid, geo, x, y, z);
  }
  function box(c, x, y, z, w, h, d, rx = 0, ry = 0, rz = 0) {
    const g = cube.clone().scale(w, h, d);
    if (rx) g.rotateX(rx);
    if (ry) g.rotateY(ry);
    if (rz) g.rotateZ(rz);
    add(c, g, x, y, z);
  }
  function rod(c, a, b, thickness, depth = thickness) {
    const start = new THREE.Vector3(...a);
    const delta = new THREE.Vector3(...b).sub(start);
    const g = cube.clone().scale(thickness, delta.length(), depth);
    start.addScaledVector(delta, 0.5);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), delta.normalize()));
    add(c, g, start.x, start.y, start.z);
  }
  function post(c, x, y, z, top, bottom, h, n = 12) {
    add(c, new THREE.CylinderGeometry(top, bottom, h, n), x, y, z);
  }
  // A squared frustum with an independently adjustable ridge, also used for stone plinths.
  function hip(c, x, y, z, w, d, h, ridge = 0.53, end = 0.04) {
    const g = cube.clone();
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const roof = p.getY(i) > 0;
      p.setXYZ(i, p.getX(i) * w * (roof ? ridge : 1), roof ? h : 0, p.getZ(i) * d * (roof ? end : 1));
    }
    g.computeVertexNormals();
    add(c, g, x, y, z);
  }
  function gable(x, y, z, w, d, rise, wall, tile, frosted = false) {
    hip(wall, x, y, z, w, d, rise, 0.008, 1);
    const pitch = Math.atan2(rise, w / 2);
    const len = Math.hypot(w / 2, rise) + 0.85;
    for (const s of sides) {
      box(tile, x + s * w / 4, y + rise / 2, z, len, 0.29, d + 1.1, 0, 0, -s * pitch);
      if (frosted) box(snow, x + s * w / 4, y + rise / 2 + 0.23, z, len - 0.15, 0.22, d + 1, 0, 0, -s * pitch);
    }
    box(tile, x, y + rise + 0.13, z, 0.38, 0.32, d + 1.32);
  }
  function deck(x, y, z, w, d, timber, trim) {
    box(timber, x, y, z, w, 0.25, d);
    for (const h of [0.42, 1.04]) {
      box(trim, x, y + h, z - d / 2, w, 0.12, 0.14);
      box(trim, x - w / 2, y + h, z, 0.14, 0.12, d);
    }
    for (let i = 0; i <= 6; i++) {
      box(timber, x + (i / 6 - 0.5) * w, y + 0.59, z - d / 2, 0.13, 1.19, 0.13);
      if (i) box(timber, x - w / 2, y + 0.59, z + (i / 6 - 0.5) * d, 0.13, 1.19, 0.13);
    }
  }
  // Window bands wrap around the corner so the facade remains detailed as it passes.
  function bays(x, y, z, w, d, h, count, frame, pane, lattice = false, occupied = true) {
    const pitch = 1 / count;
    for (let i = 0; i < count; i++) {
      const u = (i + 0.5) * pitch - 0.5;
      const c = !occupied && i % 3 === 0 ? 0x835b50 : i % 3 === 1 && pane === glow ? paper : pane;
      box(c, x + u * w, y, z - d / 2, w * pitch * 0.76, h, 0.12);
      box(c, x - w / 2, y, z + u * d, 0.12, h, d * pitch * 0.76);
      if (lattice) {
        box(frame, x + u * w, y, z - d / 2 - 0.08, 0.078, h, 0.08);
        box(frame, x - w / 2 - 0.08, y, z + u * d, 0.08, h, 0.078);
      }
    }
    for (const dy of lattice ? [-0.52, 0.14, 0.52] : [-0.52, 0.52]) {
      box(frame, x, y + dy * h, z - d / 2 - 0.09, w + 0.22, 0.10, 0.15);
      box(frame, x - w / 2 - 0.09, y + dy * h, z, 0.15, 0.10, d + 0.22);
    }
  }
  function stairs(x, z, y, n, w) {
    for (let i = 1; i <= n; i++) {
      box(stone, x, y * i / (2 * n), z - (n - i) * 0.42, w, y * i / n, 0.46);
    }
    for (const s of sides) {
      const edge = x + s * w / 2;
      const start = z - (n - 1) * 0.42;
      rod(oak, [edge, y / n + 0.87, start], [edge, y + 0.87, z], 0.14);
      for (const [pz, py] of [[start, y / n], [z, y]]) box(cedar, edge, py + 0.44, pz, 0.14, 1.04, 0.14);
    }
  }
  return { add, box, rod, post, hip, gable, deck, bays, stairs, finish: batch.finish };
}

function clockHall(b, upper, standalone) {
  const { box, add, hip, bays, post } = b;
  const wall = upper ? ivory : clay;
  const trim = upper ? clay : ivory;
  box(0xbfb5a1, 0, 0.05, 0, 6.86, 0.1, 7.94);
  box(wall, 0, 6.6, 0, 5.2, 13.2, 5.2);
  for (const h of [0.7, 4.1, 8.9, 13.3]) box(trim, 0, h, 0, 5.64, 0.33, 5.64);
  for (const h of [2.5, 6.4]) bays(0, h, 0, 5.23, 5.23, 2.45, 3, trim, navy, true);
  box(cedar, 0, 1.55, -2.83, 1.91, 3.03, 0.39);
  box(teal, 0, 3.36, -3.03, 2.53, 0.21, 1.02);
  for (const s of sides) box(brass, s * 0.17, 1.48, -3.08, 0.07, 0.61, 0.11);
  for (const s of sides) {
    box(trim, s * 2.42, 6.6, -2.54, 0.36, 13, 0.33);
    box(trim, -2.54, 6.6, s * 2.42, 0.33, 13, 0.36);
  }
  for (const [r, c, z] of [[1.89, navy, -2.65], [1.68, paper, -2.77]]) {
    add(c, new THREE.CylinderGeometry(r, r, 0.18, 32).rotateX(Math.PI / 2), 0, 11.1, z);
    add(c, new THREE.CylinderGeometry(r, r, 0.18, 32).rotateZ(Math.PI / 2), z, 11.1, 0);
  }
  for (let i = 0; i < 12; i++) {
    const a = i * Math.PI / 6;
    box(navy, 1.4 * Math.sin(a), 11.1 + 1.4 * Math.cos(a), -2.88, 0.11, 0.26, 0.06, 0, 0, -a);
    box(navy, -2.88, 11.1 + 1.4 * Math.cos(a), 1.4 * Math.sin(a), 0.06, 0.26, 0.11, a);
  }
  for (const [u, v] of [[-0.8, 0.41], [0.9, 0.94]]) {
    b.rod(navy, [0, 11.1, -2.94], [u, 11.1 + v, -2.94], 0.15);
    b.rod(navy, [-2.94, 11.1, 0], [-2.94, 11.1 + v, u], 0.15);
  }
  hip(teal, 0, 13.46, 0, 6.5, 6.5, 3.7, 0.28, 0.28);
  box(trim, 0, 17.6, 0, 1.55, 1.25, 1.55);
  post(teal, 0, 18.94, 0, 0.07, 1.44, 1.65, 8);
  post(brass, 0, 20, 0, 0.06, 0.14, 1.2);
  if (standalone) return;
  box(wall, 0.7, 3.3, 6.3, 6.45, 6.6, 7.4);
  bays(0.7, 4.64, 6.3, 6.49, 7.45, 2, 4, trim, glass, true);
  b.gable(0.7, 6.6, 6.3, 6.45, 7.4, 2.5, wall, teal);
}

function observatory(b, upper, mountain) {
  const { post, box, add } = b;
  const wall = mountain ? stone : upper ? clay : ivory;
  post(wall, 0, 4.6, 0, 3.9, 4.65, 9.2, 16);
  for (const y of [1, 5.4, 8.8]) post(slate, 0, y, 0, 4.66, 4.66, 0.34, 16);
  for (let i = 0; i < 16; i++) {
    const a = (i + 0.5) * Math.PI / 8;
    box(i % 3 ? glass : glow, Math.sin(a) * 4.07, 7.1, Math.cos(a) * 4.07, 1.11, 2.5, 0.23, 0, a);
  }
  post(teal, 0, 9.4, 0, 4.45, 4.45, 1, 20);
  add(mountain ? 0x72949a : 0x8fbecc, new THREE.SphereGeometry(4.35, 24, 10, 0, Math.PI * 2, 0, Math.PI / 2), 0, 9.8, 0);
  for (const x of [-0.78, 0, 0.78]) {
    add(x ? teal : slate, new THREE.TorusGeometry(4.31, x ? 0.15 : 0.75, 8, 24, Math.PI).rotateY(Math.PI / 2), x, 9.8, 0);
  }
  for (const [d, r, h, c] of [[4.58, 0.67, 4.2, ivory], [6.65, 0.79, 0.76, navy], [7.05, 0.57, 0.10, glass]]) {
    add(c, new THREE.CylinderGeometry(r, r, h, 14).rotateX(-0.92), 0, 9.8 + d * Math.cos(0.92), -d * Math.sin(0.92));
  }
  box(slate, 0, 1.52, -4.48, 2.1, 3.04, 0.25);
  box(teal, 0, 3.24, -4.85, 3.4, 0.22, 1.42);
}

function gym(b, upper) {
  const { box, add, bays } = b;
  box(0xbeb8aa, 0, 0.04, -1.6, 10.92, 0.08, 21.26);
  for (const s of sides) {
    box(clay, s * 3.91, 0.32, -10.4, 1.47, 0.56, 2.35);
    for (const dz of [-0.67, 0, 0.67]) {
      add(0x61854e, new THREE.SphereGeometry(0.67, 7, 5), s * 3.91, 0.82, -10.4 + dz);
    }
  }
  box(ivory, 0, 3.75, 0, 9.6, 7.5, 17);
  for (const h of [2.05, 5.77]) bays(0, h, 0, 9.64, 17.05, 2.08, 7, teal, glass, true);
  for (let i = -3; i <= 3; i++) box(clay, -4.96, 3.74, i * 2.76, 0.57, 7.5, 0.40);
  const arch = new THREE.CylinderGeometry(5.22, 5.22, 18, 24, 1, false, -Math.PI / 2, Math.PI)
    .rotateX(-Math.PI / 2).scale(1, 0.76, 1);
  add(upper ? clay : teal, arch, 0, 7.5, 0);
  for (let i = -3; i <= 3; i++) {
    add(ivory, new THREE.TorusGeometry(5.25, 0.12, 6, 20, Math.PI).scale(1, 0.76, 1), 0, 7.5, i * 3);
  }
  box(navy, 0, 1.75, -8.69, 3.6, 3.5, 0.57);
  for (const s of sides) {
    box(glass, s * 0.84, 1.57, -9, 1.55, 2.92, 0.12);
    box(ivory, s * 0.2, 1.45, -9.08, 0.08, 0.61, 0.1);
  }
  box(clay, 0, 3.69, -9.25, 5.9, 0.28, 2.15);
  for (const s of sides) box(ivory, s * 2.5, 1.8, -10, 0.22, 3.6, 0.22);
}

function townHouse(b, upper, theatre) {
  const { box, bays, gable } = b;
  const floors = upper ? 4 : 3;
  const h = floors * 3.1;
  box(0xb3aa9c, 0, 0.054, -1.41, 11.6, 0.11, 16.51);
  box(theatre ? 0x93473e : 0xe7b282, 0, h / 2, 0, 7.6, h, 12);
  for (let i = 0; i < floors; i++) {
    bays(0, i * 3.1 + 1.7, 0, 7.64, 12.06, 1.72, 4, ivory, i === 0 ? glow : glass, true);
    if (i > 0) b.deck(-0.38, 3.1 * i, -0.39, 8.71, 13.18, ivory, navy);
  }
  for (let i = 0; i < 14; i++) box(i % 2 ? ivory : theatre ? red : teal, -4.58, 3, (i - 6.5) * 0.89, 1.7, 0.22, 0.87, 0, 0, 0.25);
  if (!theatre) {
    gable(0, h, 0, 7.7, 12, 2.75, ivory, clay);
    box(clay, 2.6, h + 1.62, 3.9, 0.82, 3.45, 0.81);
    return;
  }
  box(ivory, 0, h + 0.2, 0, 8.5, 0.5, 12.8);
  for (const s of [-1, 0, 1]) {
    const height = h + (s ? 1.4 : 2.6);
    box(teal, s * 1.06, height / 2, -6.9, 1, height, 0.51);
    box(paper, s * 1.06, height / 2, -7.18, 0.18, height - 0.6, 0.12);
  }
  box(navy, 0, 3.57, -7.89, 8.1, 1.21, 2.8);
  box(beam, 0, 1.51, -7.31, 4.19, 3.01, 0.41);
  for (const s of sides) {
    box(glass, s * 0.94, 1.48, -7.57, 1.65, 2.55, 0.2);
    box(brass, s * 0.3, 1.41, -7.73, 0.09, 0.67, 0.09);
    box(red, s * 3.64, 1.54, -8.95, 0.31, 3.16, 0.3);
  }
  box(paper, 0, 3.59, -9.32, 7.7, 0.73, 0.12);
  for (let j = -6; j <= 6; j++) box(fire, j * 0.61, 4.17, -9.37, 0.24, 0.24, 0.15);
}

function tower(b, upper, treeHouse) {
  const { box, rod, post, deck, bays, hip, add } = b;
  const h = treeHouse ? 6.8 : upper ? 12.6 : 10.3;
  if (treeHouse) {
    post(cedar, 0, 7, 0, 0.62, 1.35, 14, 9);
    for (let i = 0; i < 7; i++) {
      const x = Math.sin(i * 2.4) * 3.22, z = Math.cos(i * 2.4) * 3.22;
      const y = 13 + i % 3 * 1.25;
      rod(cedar, [0, 10.6, 0], [x, y, z], 0.61);
      add(i % 2 ? 0x588442 : 0x346953, new THREE.SphereGeometry(1, 9, 5).scale(3.25, 2.34, 3.57), x, y + 0.73, z);
      rod(oak, [0, 3.2, 0], [x, h, z], 0.28);
    }
  } else {
    for (const s of sides) {
      for (const t of sides) rod(cedar, [s * 2.8, 0, t * 2.8], [s * 1.95, h, t * 1.95], 0.42);
      for (let j = 0; j < 3; j++) {
        const r = 2.8 - j * 0.28;
        rod(oak, [-r, j * h / 3, s * r], [0.28 - r, (j + 1) * h / 3, s * (0.28 - r)], 0.23);
        rod(oak, [s * r, j * h / 3, -r], [s * (0.28 - r), (j + 1) * h / 3, 0.28 - r], 0.23);
      }
    }
    for (let j = 1; j < 3; j++) box(cedar, 0, h * j / 3, 0, 5.6, 0.34, 5.6);
  }
  deck(0, h, 0, 7.4, 7.4, cedar, brass);
  box(oak, 0, h + 1.53, 0, 5.5, 3, 5.5);
  bays(0, h + 1.88, 0, 5.56, 5.56, 1.44, 4, beam, glow, true);
  hip(treeHouse ? 0xb77a3d : teal, 0, h + 3.02, 0, 7.8, 7.8, 2.35, 0.2, 0.2);
  if (!treeHouse) {
    post(beam, 0, h + 6.8, 0, 0.06, 0.11, 3.5);
    box(red, 1.08, h + 7.86, 0, 2.18, 1.05, 0.12);
  }
  for (const s of sides) box(cedar, s * 0.47, h * 0.5, -3.55, 0.12, h, 0.11);
  for (let i = 1; i < h / 0.48; i++) box(oak, 0, i * 0.48, -3.55, 0.99, 0.09, 0.11);
}

function lodge(b, upper, alpine) {
  const { box, rod, deck, bays, gable, stairs } = b;
  const floor = alpine ? 1.5 : upper ? 3.3 : 2.55;
  const stories = alpine || upper ? 2 : 1;
  if (alpine) box(stone, 0, 0.75, 0, 8.6, floor, 11.8);
  else {
    for (const s of sides) {
      for (const z of [-5.7, 0, 5.7]) box(cedar, s * 3.9, floor / 2, z, 0.37, floor, 0.37);
      rod(oak, [s * 3.9, 0.15, -5.7], [-s * 3.9, floor, -5.7], 0.24);
    }
  }
  stairs(0, -6.52, floor, alpine ? 4 : 8, 2.9);
  for (let i = 0; i < 7; i++) {
    box(i % 2 ? stone : 0xa9967f, -i * 0.88, 0.12, (alpine ? -8.71 : -10.3) - Math.sin(i * 0.6) * 0.48,
      0.81, 0.22, 1.52, 0, -0.12 * Math.sin(i));
  }
  for (let i = 0; i < stories; i++) {
    const y = floor + i * 3.21;
    box(alpine && i === 0 ? ivory : cedar, 0, y + 1.62, 0, 7.4, 3.24, 10.8);
    bays(0, y + 1.72, 0, 7.46, 10.88, 1.69, 4, oak, alpine ? glow : glass, true);
    if (i) deck(0, y, 0, 9.4, 12.62, cedar, upper ? red : brass);
    else box(oak, 0, y, 0, 9.5, 0.33, 12.6);
    for (const s of sides) box(oak, s * 3.64, y + 1.55, -5.53, 0.27, 3.24, 0.27);
  }
  const y = floor + stories * 3.21;
  gable(0, y, 0, 9, 12.6, alpine ? 4.5 : 2.91, oak, alpine ? clay : 0x536b4e);
  box(beam, 0, y + 1.08, -6.39, 1.78, 1.96, 0.18);
  box(paper, 0, y + 1.13, -6.52, 1.37, 1.47, 0.19);
  box(beam, 0, y + 1.13, -6.63, 0.13, 1.49, 0.14);
  if (alpine) {
    box(stone, 2.67, y + 2.72, 1.8, 0.93, 5.45, 1.14);
    box(beam, 2.67, y + 5.47, 1.8, 1.24, 0.27, 1.46);
    for (let i = 0; i < 7; i++) box(i % 2 ? red : brass, -4.8, floor + 4.14, i * 1.56 - 4.68, 0.43, 0.36, 1.06);
  } else {
    for (let j = -3; j <= 3; j++) box(oak, -4.34, floor + 1.58, j * 1.89, 0.2, 3.17, 0.2);
  }
  box(cedar, 0, floor + 1.35, -5.59, 2.05, 2.7, 0.23);
  box(glow, 0, floor + 1.96, -5.74, 1.23, 0.84, 0.1);
  box(brass, -0.68, floor + 1.18, -5.74, 0.13, 0.21, 0.12);
}

function mill(b, upper, wind) {
  const { post, box, add, rod, gable, bays } = b;
  const rotor = workshop();
  if (wind) {
    post(ivory, 0, 5.45, 0, 2.98, 4.07, 10.9, 12);
    for (const y of [1.16, 5.63, 10.71]) post(cedar, 0, y, 0, 4.14 - y * 0.085, 4.14 - y * 0.085, 0.34);
    post(clay, 0, 12.49, 0, 0.21, 3.92, 3.3);
    for (const y of [3.33, 7.8]) {
      for (const angle of [0, 0.52, 1.05, 1.57]) {
        const radius = 4.01 - y * 0.098;
        const x = -Math.sin(angle) * radius, z = -Math.cos(angle) * radius;
        box(beam, x, y, z, 1.24, 1.94, 0.35, 0, angle);
        box(glow, x * 1.047, y, z * 1.047, 0.91, 1.62, 0.28, 0, angle);
        box(cedar, x * 1.088, y, z * 1.088, 0.11, 1.69, 0.17, 0, angle);
      }
    }
    add(cedar, new THREE.CylinderGeometry(0.47, 0.47, 2.08, 10).rotateX(Math.PI / 2), 0, 9.15, -3.58);
    for (let i = 0; i < 4; i++) {
      const a = i * Math.PI / 2;
      const blade = (c, x, y, w, h) => rotor.box(c, x * Math.cos(a) - y * Math.sin(a),
        x * Math.sin(a) + y * Math.cos(a), c === ivory ? 0.1 : -0.04, w, h, 0.16, 0, 0, a);
      blade(cedar, 0, 3.79, 0.27, 7.65);
      blade(ivory, 0.81, 4.95, 1.36, 5.16);
      for (let k = 0; k < 5; k++) blade(k === 4 ? red : oak, 0.79, 2.65 + k * 1.16, 1.58, 0.14);
    }
    rotor.add(brass, new THREE.CylinderGeometry(0.76, 0.76, 0.68, 12).rotateX(Math.PI / 2), 0, 0, 0);
  } else {
    box(stone, 0, 1.31, 0, 7.5, 2.62, 8.7);
    box(upper ? ivory : oak, 0, 5.18, 0, 7.5, 5.2, 8.7);
    bays(0, 5.87, 0, 7.54, 8.74, 1.85, 3, cedar, glow, true);
    gable(0, 7.75, 0, 8.13, 9.2, 3.32, cedar, teal);
    box(0x467d7b, -1.1, 0.39, -6.32, 9.8, 0.47, 3.7);
    for (const s of sides) {
      box(0x686c5b, -1.1, 0.37, -6.32 + s * 1.88, 10.13, 0.84, 0.39);
      box(0x59764e, -1.1, 0.8, -6.32 + s * 1.88, 10.16, 0.11, 0.42);
      box(cedar, s * 3.4, 5.27, -4.47, 0.35, 5.42, 0.35);
      rod(oak, [s * 3.4, 6.94, -4.57], [0, 10.61, -4.57], 0.21);
    }
    for (let i = 0; i < 12; i++) {
      box(0xa0deda, -5.52 + i * 0.73, 0.64, -6.35 + Math.sin(i * 5.83) * 1.44, 0.59, 0.04, 0.1);
    }
    box(beam, 0, 8.96, -4.65, 1.43, 1.35, 0.17);
    box(glow, 0, 8.96, -4.76, 0.99, 0.91, 0.12);
    for (const s of sides) {
      rod(cedar, [-1.3 + s * 1.46, 0, -7.5], [-1.3, 3.76, -7.5], 0.36);
      rotor.add(cedar, new THREE.TorusGeometry(3.05, 0.21, 6, 24), 0, 0, s * 0.77);
    }
    for (let i = 0; i < 16; i++) {
      const a = i * Math.PI / 8;
      rotor.box(oak, Math.cos(a) * 3.06, Math.sin(a) * 3.06, 0, 0.68, 0.19, 1.7, 0, 0, a);
      if (i % 2 === 0) rotor.rod(oak, [0, 0, 0], [Math.cos(a) * 3, Math.sin(a) * 3, 0], 0.21);
    }
    add(beam, new THREE.CylinderGeometry(0.34, 0.34, 3.55, 10).rotateX(Math.PI / 2), -1.3, 3.76, -6);
  }
  const wheel = rotor.finish(wind ? 'wind-sails' : 'mill-wheel');
  wheel.position.set(wind ? 0 : -1.3, wind ? 9.15 : 3.76, wind ? -4.64 : -6.15);
  wheel.userData.turnRate = wind ? 0.51 : -0.78;
  return wheel;
}

function viaduct(b, upper) {
  const { box } = b;
  const h = upper ? 6.4 : 4.1;
  for (let i = 0; i < 3; i++) {
    const z = (i - 1) * 8.4;
    // Masonry follows the arch intrados, leaving the valley visible below.
    for (let j = 0; j < 16; j++) {
      const angle = (j + 0.5) * Math.PI / 16;
      const u = 3.62 * Math.cos(angle);
      const rise = 3.62 * Math.sin(angle);
      box(j % 2 ? 0xd2ae8c : 0xb3927e, 0, h + rise, z + u, 5.22, 0.81, 1.04, -angle);
      if (j < 8) {
        const y = Math.sqrt(3.65 ** 2 - (j * 0.45) ** 2);
        for (const s of sides) box(stone, 0, h + y / 2 + 2.05, z + s * (j + 0.5) * 0.45, 4.79, 4.1 - y, 0.46);
      }
    }
  }
  for (const z of [-12.6, -4.2, 4.2, 12.6]) {
    box(stone, 0, h / 2 + 2, z, 4.97, h + 4, 1.89);
    for (let k = 1; k < h / 0.85; k++) box(0x78655d, 0, k * 0.85, z, 5.02, 0.085, 1.94);
    box(0xd2ae8c, 0, h, z, 5.51, 0.64, 2.54);
    box(slate, 0, 1.03, z, 5.6, 2.07, 2.7);
  }
  for (const y of [h + 4.22, h + 5.24]) box(cedar, 0, y, 0, 5.69, 0.31, 27.4);
  for (let j = -12; j <= 12; j++) box(stone, -2.67, h + 4.72, j * 1.12, 0.25, 0.94, 0.25);
}

function cableStation(b, upper) {
  const { box, rod, bays, post } = b;
  box(stone, 0, 1.4, 6.9, 7.81, 2.8, 7.8);
  box(upper ? clay : ivory, 0, 5.24, 6.9, 7.8, 4.89, 7.8);
  bays(0, 5.5, 6.9, 7.87, 7.86, 2.34, 4, slate, glass, true);
  box(navy, 0, 7.8, 6.9, 9, 0.44, 9.51);
  box(beam, 0, 1.65, 2.95, 2.92, 3.3, 0.17);
  for (const s of sides) box(glow, s * 0.69, 2.05, 2.82, 1.12, 1.66, 0.1);
  box(red, 0, 3.32, 2.31, 4, 0.24, 1.55);
  for (const s of sides) {
    rod(slate, [s * 2.29, 0, -10.8], [s * 0.93, 12.86, -10.8], 0.46);
    rod(navy, [s * 1.7, 6, -10.8], [-s * 0.99, 12.41, -10.8], 0.22);
    const x = s * 2.13;
    rod(beam, [x, 12.85, -10.8], [x, 7.34, 4], 0.104);
    const z = s * 3.05 - 3.83, y = 12.85 - (z + 10.8) * 5.51 / 14.8;
    post(navy, x, y - 0.83, z, 0.1, 0.11, 1.75);
    box(red, x, y - 3.43, z, 2.56, 1.11, 2.55);
    box(0x42718a, x, y - 2.29, z, 2.48, 1.21, 2.49);
    box(ivory, x, y - 1.63, z, 2.73, 0.24, 2.77);
    for (const t of [-1, 0, 1]) {
      box(red, x + t * 1.19, y - 2.3, z - 1.25, 0.10, 1.24, 0.12);
      box(red, x - 1.25, y - 2.3, z + t * 1.19, 0.12, 1.24, 0.10);
    }
  }
  box(slate, 0, 12.8, -10.8, 6.1, 0.56, 0.55);
  box(oak, 0, 1.61, -11.03, 2.96, 1.72, 0.18);
  for (const s of sides) box(cedar, s * 1.15, 0.92, -11, 0.18, 1.84, 0.18);
}

// A broad dark fascia, raised corners and two courses of snow keep the eaves
// readable against the night sky even when the house is several chunks away.
function snowRoof(b, y, w, d, h, z = 0) {
  b.hip(navy, 0, y, z, w, d, h, 0.57, 0.08);
  b.hip(snow, 0, y + 0.23, z, w * 0.96, d * 0.96, h, 0.57, 0.06);
  b.box(slate, 0, y + h + 0.22, z, w * 0.63, 0.49, 0.53);
  b.box(snow, 0, y + h + 0.5, z, w * 0.65, 0.15, 0.52);
  for (const s of sides) {
    b.box(beam, 0, y, z + s * (d / 2 - 0.12), w * 0.76, 0.35, 0.36);
    b.box(beam, s * (w / 2 - 0.12), y, z, 0.36, 0.35, d * 0.76);
    for (const t of sides) {
      for (const [c, dy] of [[navy, 0], [snow, 0.19]]) {
        b.rod(c, [s * w * 0.37, y + dy, z + t * (d / 2 - 0.13)],
          [s * w * 0.52, y + dy + 0.47, z + t * d * 0.5], 0.24, 0.39);
        b.rod(c, [s * (w / 2 - 0.13), y + dy, z + t * d * 0.37],
          [s * w * 0.52, y + dy + 0.47, z + t * d * 0.5], 0.24, 0.39);
      }
    }
  }
}

function castle(b, upper) {
  const { box, hip, bays, rod } = b;
  hip(0x777688, 0, 0, 0, 13, 14.4, 4.45, 0.79, 0.76);
  for (let i = 0; i < 5; i++) {
    const w = 13 - i * 0.52;
    for (const s of sides) box(slate, -w / 2 + 0.58, 0.46 + i * 0.85, s * (w / 2 - 0.27), 1.38, 0.74, 1.66);
  }
  const levels = upper ? 4 : 3;
  for (let i = 0; i < levels; i++) {
    const y = 4.42 + 3.58 * i, w = 10.5 - i * 1.65;
    const last = i === levels - 1;
    box(last ? beam : ivory, 0, y + 1.7, 0, w, 3.42, w);
    box(navy, 0, y + 0.26, 0, w + 0.22, 0.58, w + 0.22);
    bays(0, y + 1.93, 0, w + 0.06, w + 0.06, last ? 1.36 : 0.88, 6 - i, beam, last || i === 0 ? glow : slate, true);
    if (last) b.deck(0, y + 0.29, 0, w + 1.56, w + 1.56, red, brass);
    snowRoof(b, y + 3.4, w + 3.34, w + 3.34, last ? 3.02 : 2.15);
    if (!last) {
      hip(ivory, 0, y + 3.47, -w / 2 - 0.62, 5.05, 1.42, 1.91, 0.03, 1);
      for (const s of sides) {
        rod(navy, [0, y + 5.42, -w / 2 - 1.45], [s * 2.9, y + 3.53, -w / 2 - 1.45], 0.25);
        rod(snow, [0, y + 5.63, -w / 2 - 1.45], [s * 2.9, y + 3.74, -w / 2 - 1.45], 0.19);
      }
    } else {
      for (const s of sides) {
        const x = s * (w + 3.34) * 0.29;
        rod(brass, [x, y + 6.76, 0], [x + s * 0.64, y + 7.62, 0], 0.36);
        rod(brass, [x + s * 0.64, y + 7.62, 0], [x + s * 0.36, y + 7.96, 0], 0.21);
      }
    }
  }
}

function lantern(b, x, y, z) {
  b.post(fire, x, y, z, 0.32, 0.32, 0.92);
  for (const h of [-0.5, 0.5]) b.post(beam, x, y + h, z, 0.23, 0.23, 0.14, 8);
  b.post(paper, x, y, z, 0.34, 0.34, 0.17, 10);
}

function bellHouse(b, upper) {
  const { box, post, rod, add } = b;
  const y = upper ? 3.6 : 1.83;
  b.hip(slate, 0, 0, 0, 9.7, 9.7, y, 0.82, 0.82);
  b.stairs(0, -4.13, y, upper ? 9 : 5, 3.45);
  b.deck(0, y, 0, 8.5, 8.5, cedar, red);
  for (const s of sides) {
    for (const t of sides) {
      rod(red, [s * 3.19, y, t * 3.19], [s * 2.76, y + 6.38, t * 2.76], 0.55);
      box(brass, s * 2.84, y + 5.28, t * 2.84, 0.74, 0.4, 0.74);
      lantern(b, s * 3.65, y + 5.01, t * 3.65);
    }
    box(cedar, 0, y + 6.01, s * 2.86, 8.84, 0.61, 0.59);
    box(cedar, s * 2.86, y + 6.01, 0, 0.59, 0.61, 8.84);
  }
  post(beam, 0, y + 5.38, 0, 0.13, 0.19, 1.6);
  post(0x61847b, 0, y + 3.63, 0, 1.07, 1.44, 2.72, 20);
  post(0x425e54, 0, y + 2.28, 0, 1.46, 1.71, 0.47, 20);
  for (const v of [2.12, 2.93, 4.6]) post(brass, 0, y + v, 0, 1.71 - (v - 2) * 0.21, 1.72 - (v - 2) * 0.21, 0.14, 20);
  add(oak, new THREE.CylinderGeometry(0.23, 0.23, 3.15, 10).rotateX(Math.PI / 2), 0, y + 3.11, -3.12);
  for (const s of sides) rod(brass, [0, y + 3.08, -3.1 + s * 1.25], [0, y + 6.36, -2.3 + s * 1.87], 0.068);
  snowRoof(b, y + 6.43, 10.5, 10.5, 3.12);
}

function inn(b, upper, market) {
  const { box, bays, deck, post } = b;
  const count = market ? 3 : 1;
  for (let i = 0; i < count; i++) {
    const z = (i - 1) * (market ? 7.05 : 0);
    const w = market ? 6.2 : 8.7, d = market ? 6.65 : 14;
    const levels = market ? 1 + ((upper + i) % 2) : upper ? 4 : 3;
    for (let j = 0; j < levels; j++) {
      const y = 0.36 + j * 3.27;
      box(j % 2 ? cedar : beam, 0, y + 1.6, z, w, 3.32, d);
      bays(0, y + 1.66, z, w + 0.05, d + 0.05, 1.89, market ? 3 : 6, cedar, glow, true, j % 2 === 0);
      if (j && !market) deck(0, y, z, w + 1.95, d + 1.75, cedar, red);
      box(navy, -w / 2 - 0.59, y + 3.05, z, 1.87, 0.22, d + 0.32, 0, 0, 0.22);
      box(snow, -w / 2 - 0.59, y + 3.24, z, 1.87, 0.15, d + 0.28, 0, 0, 0.22);
    }
    snowRoof(b, 0.38 + levels * 3.27, w + 2.89, d + (market ? 0.24 : 2.5), 2.24, z);
    for (const s of sides) {
      const end = z + s * (d / 2 - 0.48);
      box(red, -w / 2 - 1.21, 1.46, end, 0.22, 2.94, 0.22);
      lantern(b, -w / 2 - 1.55, 2.13, end);
    }
    for (let j = 0; j < 4; j++) {
      box(j % 2 ? 0x9995a5 : 0x81869a, -w / 2 - 1.8 - j * 1.05, 0.057, z, 0.97, 0.13, 2.2);
    }
    for (let j = -2; j <= 2; j++) {
      const c = [red, 0x425691, teal][i];
      box(c, -w / 2 - 1.14, 2.16, z + j * 0.81, 0.09, 1.08, 0.77);
      box(ivory, -w / 2 - 1.22, 2.16, z + j * 0.81, 0.06, 0.32, 0.32, Math.PI / 4);
    }
    if (!market) {
      b.stairs(0, -9.25, 0.61, 3, 4.85);
      box(cedar, 0, 0.3, -8.05, 5.64, 0.59, 2.61);
      box(beam, 0, 1.82, -7.25, 3.65, 2.95, 0.41);
      for (const s of sides) {
        box(red, s * 2.44, 1.98, -9.05, 0.32, 3.11, 0.31);
        box(paper, s * 0.8, 2.04, -7.5, 1.39, 2.48, 0.14);
        lantern(b, s * 1.94, 2.87, -9.42);
      }
      snowRoof(b, 3.53, 6.36, 3.62, 1.42, -8.19);
      box(beam, 0, 3.18, -9.98, 2.82, 1.61, 0.24);
      post(stone, 2, levels * 3.27 + 2.5, z + 4, 0.54, 0.74, 5.7);
      post(snow, 2, levels * 3.27 + 5.4, z + 4, 0.74, 0.74, 0.27);
    }
  }
}

function thatched(b, upper) {
  const { box, bays, gable, rod } = b;
  box(cedar, 0, 2.47, 0, 8, 4.94, 11);
  bays(0, 2.55, 0, 8.05, 11.05, 2, 5, beam, glow, true);
  const rise = upper ? 9 : 7.1;
  gable(0, 4.87, 0, 9.86, 12, rise, oak, 0x715541, true);
  for (const h of [6.4, 8.74]) {
    for (const s of sides) {
      box(paper, s * 0.95, h, -6.06, 1.36, 1.14, 0.12);
      box(beam, s * 0.95, h, -6.15, 0.09, 1.19, 0.12);
    }
    box(beam, 0, h - 0.78, -6.11, h > 7 ? 4.9 : 8.15, 0.22, 0.16);
  }
  for (const s of sides) {
    rod(beam, [s * 4.68, 4.93, -6.11], [0, 4.87 + rise, -6.11], 0.3);
    lantern(b, s * 3.48, 3.63, -5.86);
  }
}

// The route advances five indices per chunk and seven across a lap boundary.
// Repeated structures are separated by at least two intervening layouts.
// Each entry records the builder, distance from track centre, and longitudinal offset.
const sites = {
  campus: [
    [gym, 17.3, 0], [townHouse, 17.9, 0, true], null, [clockHall, 21.3, -4],
    [clockHall, 21.1, 0], [clockHall, 11.2, -10.6, true], null, [gym, 25.1, 0],
    [gym, 17.4, 0], [observatory, 16.6, -3], null, [observatory, 22.1, -3],
    [townHouse, 22, 1], null, [townHouse, 13.6, -6, true], [townHouse, 25.4, 1],
  ],
  forest: [
    [lodge, 15.3, 4], [tower, 14, 5.5, true], [lodge, 15.3, 1], [lodge, 16, -2],
    null, [mill, 15.7, -1], [mill, 15.6, 0], null,
    null, [tower, 16.2, 4.6, true], [tower, 14.8, -3, true], null,
    [tower, 14.8, -3], [mill, 14, 1.3], [tower, 14.4, -1], [tower, 15, 1],
  ],
  mountain: [
    [mill, 15.2, 0, true], null, [mill, 15.6, 0, true], null,
    [cableStation, 14, 0], null, [viaduct, 15, 0], [cableStation, 16.5, 0],
    [lodge, 15.5, 0, true], null, [lodge, 14.9, -1, true], [lodge, 16, 2, true],
    [observatory, 14.2, -3, true], [viaduct, 14.2, 0], [observatory, 15, 0, true], [mill, 16.4, -2, true],
  ],
  shrine: {
    13: [castle, 21.7, 1], 14: [funaya, 18.4, 0], 15: [drumGate, 18.9, 2],
    16: [timberGallery, 15.4, 0], 17: [inn, 17.7, 1], 18: [bellHouse, 15.4, -1],
    19: [canalStore, 18.1, 0], 20: [theatre, 17.7, 2], 21: [thatched, 15.9, -1],
    22: [inn, 17, 0, true], 23: [moonMuseum, 17.7, 1],
  },
};

export function hasLandmark(region, index) {
  return Boolean(sites[region][index]);
}

const signs = new Map();
function signboard(group, side, title, caption, x, y, z, w, night = false) {
  if (!signs.has(title)) {
    signs.set(title, new THREE.MeshBasicMaterial({ map: routePoster(title, caption, '#ffbd79', night) }));
  }
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(w, w * 0.5625), signs.get(title));
  sign.position.set(x, y, z);
  sign.rotation.y = Math.PI;
  sign.scale.x = side; // Cancel the site's reflection for lettering.
  group.add(sign);
}

export function addLandmark(group, region, index, side) {
  const site = sites[region][index];
  if (!site) return;
  const [build, offset, z, style = false] = site;
  const b = workshop();
  const movingPart = build(b, index >= 8, style);
  const building = b.finish('regional-landmark');
  if (build === gym) signboard(building, side, '青葉体育館', '学 園 通 り', 0, 8.78, -9.18, 3.87);
  if (build === townHouse && style) signboard(building, side, '朝日映劇', 'C I N E M A', 0, 5.79, -7.32, 4.26);
  if (build === cableStation) signboard(building, side, '山頂駅', '山 岳 索 道', 0, 1.61, -11.15, 2.76);
  if (build === inn && !style) signboard(building, side, '白雪温泉', '露 天 風 呂', 0, 3.18, -10.13, 2.58, true);
  if (build === theatre) signboard(building, side, '雪灯座', '浅 草 通 り', 0, 2.6, -4.84, 2.48, true);
  if (movingPart) building.add(movingPart);
  building.scale.x = side;
  building.position.set(side * offset, 0, z);
  group.add(building);
}
