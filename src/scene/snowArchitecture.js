import * as THREE from 'three';

// Shared with the vertex-colour workshop. Only paper, amber and vermilion
// lights are unshaded, so the moon still models the shape of each facade.
const paper = 0xffdf9d, amber = 0xffc072, ember = 0xff6840;
const snow = 0xdce8fa, tile = 0x38445e, dark = 0x3f313c, cypress = 0xca8555;
const wood = 0x85503e, plaster = 0xecd9bc, stone = 0x9b9ba8, glass = 0x618caa;
const sides = [-1, 1];

function quay({ box }, depth) {
  box(0x385676, -1.4, 0.04, 0, 13, 0.08, depth);
  for (const s of sides) {
    box(stone, -1.4, 0.17, s * depth / 2, 13.5, 0.34, 0.44);
    box(snow, -1.4, 0.38, s * depth / 2, 13.6, 0.10, 0.46);
  }
  box(tile, -7.94, 0.17, 0, 0.42, 0.34, depth);
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 5; j++) {
      const x = -4.55 - j * 0.47;
      const z = -7.8 + i * 6.1 - j * 0.54;
      box(j === 1 ? amber : 0xedab72, x, 0.106, z, 0.8 - j * 0.095, 0.02, 0.11, 0, 0.23);
    }
  }
  for (let i = 0; i < 32; i++) {
    const z = (i * 7.31 % (depth - 2)) - depth / 2 + 1;
    box(i % 4 ? 0x9ac0d3 : 0xe0ae81, -7.32 + (i * 3.73 % 6), 0.093, z,
      0.22 + (i % 5) * 0.26, 0.018, 0.10, 0, 0.19);
  }
}

// An open boat slip under a lit upper floor, rather than windows at water level.
export function funaya(b) {
  const { box, rod, post, gable, bays } = b;
  quay(b, 22);
  for (const [x, z, h] of [[0.4, 2, 3.45], [2.2, 7.65, 2.94]]) {
    for (const s of sides) {
      box(wood, x + s * 2.79, h / 2, z, 0.2, h, 5.4);
      box(dark, x + s * 2.75, h / 2, z - 2.73, 0.35, h, 0.37);
      rod(cypress, [x + s * 2.65, h - 1.4, z - 2.84], [x + s * 1.31, h, z - 2.84], 0.18);
    }
    box(dark, x, h / 2, z + 2.64, 5.6, h, 0.2);
    box(wood, x, h + 1.43, z, 5.84, 2.88, 5.66);
    bays(x, h + 1.6, z, 5.9, 5.7, 1.67, 4, dark, amber, true, false);
    box(tile, x, h + 0.19, z - 3.21, 6.3, 0.18, 1.41, -0.17);
    box(snow, x, h + 0.33, z - 3.21, 6.31, 0.14, 1.39, -0.17);
    gable(x, h + 2.83, z, 6.18, 6.1, 2.35, plaster, tile, true);
    box(dark, x, h + 3.47, z - 3.06, 1.3, 0.64, 0.13);
  }
  box(wood, -3.04, 0.59, -1.9, 1.14, 0.21, 13.3);
  for (const z of [-8.3, -4.4, -0.5, 3.4]) {
    post(dark, -3.27, 0.65, z, 0.16, 0.18, 1.3);
    post(paper, -3.27, 1.43, z, 0.13, 0.13, 0.26);
  }
  // Tapered hull with a lifted prow and two rowing seats.
  box(tile, 0, 0.26, -3.19, 1.91, 0.35, 4.1);
  box(wood, 0, 0.49, -1.12, 2, 0.68, 0.14);
  for (const s of sides) {
    box(wood, s, 0.49, -3.19, 0.17, 0.69, 4.18);
    box(wood, s * 0.5, 0.67, -6.26, 0.18, 0.68, 2.33, 0.16, s * 0.455);
    rod(cypress, [s, 0.83, -5.24], [0, 1.19, -7.28], 0.12);
    box(cypress, 0, 0.65, -3.19 + s, 1.92, 0.12, 0.42);
  }
  post(dark, 0, 1.36, -6.39, 0.059, 0.062, 1.81);
  post(ember, 0, 1.92, -6.39, 0.25, 0.25, 0.48);
}

// A roof at every storey, staggered along the slope. Louvres run continuously
// across the corner, with a different pitch on the upper viewing deck.
export function theatre({ box, bays, stairs }) {
  box(tile, 0, 0.36, 0, 9.6, 0.72, 10.3);
  stairs(0, -5.28, 0.72, 4, 6.4);
  for (let i = 0; i < 4; i++) {
    const s = i % 2 ? -1 : 1;
    const y = 0.72 + i * 3.35;
    const x = s * 0.39;
    box(i === 2 ? wood : tile, x, y + 1.61, 0, 8, 3.22, 8.66);
    bays(x, y + 1.59, 0, 8.05, 8.72, 2.28, 5, dark, i === 1 ? glass : amber, false, false);
    for (let j = -5; j <= 5; j++) {
      if (!i && Math.abs(j) < 2) continue;
      const h = 3.1 + s * j * 0.12;
      box(cypress, x + j * 0.78, y + h / 2, -4.57, 0.15, h, 0.43);
      box(cypress, x - 4.19, y + 1.52, j * 0.84, 0.39, 3.04, 0.15);
    }
    box(dark, x, y + 3.29, 0, 10.6, 0.31, 11, 0, 0, s * 0.14);
    box(snow, x, y + 3.52, 0, 10.56, 0.17, 10.92, 0, 0, s * 0.14);
  }
}

export function drumGate({ box, post, rod, bays }) {
  box(stone, 0, 0.11, 0, 16, 0.22, 13.6);
  box(tile, 0, 3.28, 5.24, 13.38, 6.18, 3.44);
  bays(0, 3.93, 5.24, 13.45, 3.51, 3.82, 7, stone, amber, true, false);
  box(dark, 0, 1.96, 3.31, 4.8, 3.53, 0.41);
  for (const s of sides) box(glass, s * 1.07, 1.82, 3.06, 1.99, 3.12, 0.11);
  box(wood, 0, 3.84, 2.39, 6.67, 0.29, 2.53);
  box(paper, 0, 3.66, 1.19, 6.3, 0.11, 0.11);
  // The two twisted timber drums are hollow, revealing the lit station behind.
  for (const s of sides) {
    const x = s * 4.41;
    post(tile, x, 0.51, -3, 1.83, 2.02, 0.64);
    post(amber, x, 0.89, -3, 1.73, 1.73, 0.12);
    for (let i = 0; i < 14; i++) {
      const a = i * Math.PI / 7, t = a + s * 2.12;
      rod(i % 2 ? cypress : 0xae5436,
        [x + Math.cos(a) * 1.64, 0.88, -3 + Math.sin(a) * 1.64],
        [x + Math.cos(t) * 2.14, 9.3, -3 + Math.sin(t) * 2.14], 0.32);
    }
    post(wood, x, 9.16, -3, 2.42, 2.13, 0.54);
    box(tile, s * 6.77, 3.1, 3, 0.34, 6.2, 6.2);
  }
  for (let i = -6; i <= 6; i++) {
    const x = i * 1.22;
    const y = 9.61 + 0.034 * i * i;
    const r = Math.atan(i * 0.056);
    box(wood, x, y, -3, 1.34, 0.78, 5.3, 0, 0, r);
    box(snow, x, y + 0.51, -3, 1.34, 0.25, 5.31, 0, 0, r);
    box(cypress, x, y - 0.45, -3, 0.37, 0.32, 6.1);
    const a = i * 0.208;
    const px = 7 * Math.sin(a), py = 5 + 7 * Math.cos(a);
    box(glass, px, py, 3.48, 1.46, 0.18, 6.9, 0, 0, -a);
    box(plaster, px, py, 0, 1.55, 0.32, 0.23, 0, 0, -a);
    box(stone, px, py + 0.11, 3.48, 0.11, 0.13, 7);
    if (i % 3 === 0) box(plaster, x * 0.73, 6.55, 3.53, 0.12, 0.38, 4.44);
  }
}

export function timberGallery({ box, bays }) {
  for (const s of sides) {
    for (let j = 0; j < 5; j++) {
      const width = 6.8 - j * 0.2;
      for (let k = -1; k <= 1; k++) {
        box((j + k) % 2 ? stone : 0x787e8e, k * width / 3, j + 0.5, s * 10.47,
          width / 3 - 0.04, 0.974, 4.3 - j * 0.14);
      }
    }
    box(snow, 0, 5.06, s * 10.47, 6.42, 0.17, 3.76);
  }
  box(dark, 0, 1.33, 0, 2.8, 2.66, 2.17);
  for (let i = 0; i < 8; i++) {
    const y = 1.35 + i * 0.48;
    const span = 3.69 + i * 2.42;
    for (const x of [-2.15, 0, 2.15]) box(i % 2 ? wood : cypress, x, y, 0, 0.38, 0.32, span);
    for (const s of sides) box(cypress, 0, y + 0.23, s * (span / 2 - 0.67), 5.62, 0.24, 0.41);
  }
  box(tile, 0, 6.59, 0, 5.32, 3.06, 23.84);
  bays(0, 6.72, 0, 5.4, 23.87, 1.95, 9, dark, amber, false, false);
  box(wood, 0, 8.29, 0, 7.5, 0.44, 25.62);
  for (let j = -4; j <= 4; j++) {
    box(wood, -2.84, 6.57, j * 2.65, 0.22, 3.08, 0.15);
    box(cypress, -2.84, 8.02, j * 2.65, 1.78, 0.16, 0.25);
  }
  box(snow, 0, 8.6, 0, 7.41, 0.22, 25.5);
}

export function moonMuseum({ box, post, add }) {
  // A low circular glass pavilion with a moon-window in a freestanding screen.
  post(tile, 0, 0.28, 2, 6.55, 6.55, 0.56, 40);
  post(glass, 0, 2.52, 2, 5.87, 5.87, 4, 40);
  for (let i = 0; i < 32; i++) {
    const a = i * Math.PI / 16;
    const x = Math.sin(a) * 5.96, z = 2 + Math.cos(a) * 5.96;
    box(plaster, x, 2.55, z, 0.12, 4.04, 0.18, 0, a);
    if (i % 8 < 3) box(paper, x, 2.43, z, 0.89, 3.46, 0.062, 0, a);
  }
  post(dark, 0, 4.64, 2, 7, 7, 0.36, 40);
  post(snow, 0, 4.94, 2, 6.95, 6.95, 0.26, 40);
  post(plaster, 1.44, 5.85, 3, 1.68, 1.68, 2, 24);
  post(amber, 1.44, 6.91, 3, 1.57, 1.57, 0.18, 24);
  box(tile, -2.4, 0.46, -6, 7.44, 0.92, 1.46);
  add(plaster, new THREE.TorusGeometry(2.62, 0.42, 8, 40), -2.4, 3.18, -6);
  add(amber, new THREE.TorusGeometry(2.58, 0.062, 6, 40), -2.4, 3.18, -6.43);
}

export function canalStore(b) {
  const { box, post, gable, bays, add } = b;
  quay(b, 24);
  box(tile, 0.5, 0.43, 0, 9, 0.86, 15.2);
  box(0xc2ae99, 0.5, 3.91, 0, 8, 6.15, 14.2);
  for (let i = 0; i < 6; i++) {
    box(stone, 0.5, 1.02 + i, 0, 8.1, 0.11, 14.31);
    box(0x81514d, -3.68, 3.94, -6.92 + i * 2.77, 0.39, 6.23, 0.39);
  }
  bays(0.5, 5.66, 0, 8.26, 14.39, 1.14, 5, tile, amber, true, false);
  gable(0.5, 6.93, 0, 8.8, 14.66, 2.62, 0x97584a, tile, true);
  add(paper, new THREE.CylinderGeometry(0.61, 0.61, 0.18, 18).rotateX(Math.PI / 2), 0.5, 7.99, -7.39);
  for (const s of sides) {
    box(wood, 0.5 + s * 1.04, 2.62, -7.23, 2, 3.6, 0.16);
    box(dark, 0.5 + s * 1.04, 2.62, -7.38, 0.16, 3.87, 0.13, 0, 0, -s * 0.49);
  }
  for (const z of [-9.7, -1.7, 6.3]) {
    post(tile, -7.94, 1.86, z, 0.081, 0.14, 3.31);
    post(tile, -7.94, 0.57, z, 0.19, 0.34, 0.54);
    post(paper, -7.94, 3.76, z, 0.39, 0.22, 0.72, 6);
    post(tile, -7.94, 4.31, z, 0.08, 0.49, 0.38, 6);
  }
}
