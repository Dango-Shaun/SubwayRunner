import * as THREE from 'three';
import { paintedSurface, routePoster } from './paintedTextures.js';
import { createSceneryBatch } from './sceneryGeometry.js';

export const CAMPUS_PLACES = [
  'school-gate', 'station-platform', 'shopping-street', 'greenhouse',
  'canal-park', 'library-square', 'rail-workshop', 'amphitheater',
];

export function createCampusScenery(wildlife) {
  const paint = (color, extra = {}) => new THREE.MeshLambertMaterial({ color, ...extra });
  const brickMap = paintedSurface('paving', 5, 3);
  const plaster = paintedSurface('plaster', 2, 3);
  const pavement = paintedSurface('paving', 4, 8);
  const m = {
    brick: paint(0xa36a5f, { map: brickMap }),
    red: paint(0xb97269),
    rose: paint(0xd68c80),
    limewash: paint(0xd8be9a, { map: plaster }),
    stone: paint(0x94a0a3, { map: plaster }),
    sidewalk: paint(0xb2ad9e, { map: pavement }),
    trim: paint(0xe4ceac),
    iron: paint(0x375664),
    teal: paint(0x477f7f),
    wood: paint(0x97765f),
    door: paint(0x455c63),
    grass: paint(0x789667),
    green: paint(0x638960),
    plant: paint(0xa4ae72),
    darkGreen: paint(0x486a64),
    flower: paint(0xe59b9c),
    yellow: paint(0xe1b470),
    water: paint(0x789ca7, { emissive: 0x3b646c, emissiveIntensity: 0.44 }),
    glass: paint(0x85a6ae, { transparent: true, opacity: 0.28, depthWrite: false, side: THREE.DoubleSide }),
    light: new THREE.MeshBasicMaterial({ color: 0xffd9a3 }),
    line: new THREE.MeshBasicMaterial({ color: 0xc9c9b5 }),
  };
  const icon = (name, place, color) => new THREE.MeshBasicMaterial({ map: routePoster(name, place, color) });
  const signs = [
    icon('校门广场', '晨光校园', '#dcb28f'), icon('校园站', '东 行 站 台', '#95c2bd'),
    icon('栖鸟街', '学园商店街', '#d3a799'), icon('植物温室', '校 园 花 房', '#a5bd96'),
    icon('水岸公园', '运河步道', '#93c1c1'), icon('校园图书馆', '阅 览 广 场', '#e1a97e'),
    icon('车辆工坊', '晨光检修段', '#c3b482'), icon('露天剧场', '校园活动区', '#dba095'),
  ];
  const leaf = new THREE.IcosahedronGeometry(1, 1);

  function sign(b, mat, x, y, z, width = 1.79) {
    b.box(m.iron, x, y, z, width + 0.11, width * 0.56 + 0.10, 0.14);
    b.add(mat, new THREE.PlaneGeometry(width, width * 0.56).rotateY(Math.PI), x, y, z - 0.083);
  }

  function planter(b, x, z, rect, random, y = 0) {
    const [w, d] = rect;
    b.box(m.brick, x, y + 0.18, z, w, 0.36, d);
    b.box(m.trim, x, y + 0.36, z, w + 0.11, 0.10, d + 0.11);
    b.box(m.grass, x, y + 0.422, z, w * 0.89, 0.044, d * 0.86);
    for (let i = 0; i < Math.ceil(w * d * 6); i++) {
      const px = x + (random() - 0.5) * w * 0.86, pz = z + (random() - 0.5) * d * 0.84;
      const h = 0.08 + random() * 0.18;
      const scale = 0.10 + random() * 0.10;
      b.add(i % 4 ? m.green : m.plant, leaf.clone().scale(scale, h, scale), px, y + 0.45 + h * 0.44, pz);
      if (i % 3 === 0) b.add(i % 2 ? m.flower : m.yellow, leaf.clone().scale(0.084, 0.055, 0.088), px, y + 0.52 + h, pz);
    }
  }

  function bollards(b, x, z, length) {
    for (let step = -length * 0.5; step <= length * 0.5; step += 1.65) {
      b.post(m.iron, x, 0.30, z + step, 0.072, 0.094, 0.60, 8);
      b.post(m.yellow, x, 0.52, z + step, 0.075, 0.075, 0.07, 8);
    }
  }

  function promenade(b, side, red, random) {
    b.box(m.sidewalk, side * 9.87, 0.036, 0, 4.20, 0.06, 31.7);
    for (const z of [-12, 10]) {
      planter(b, side * 9.8, z, red ? [1.35, 2.95] : [1.56, 2.06], random);
    }
  }

  function platform(b, side, sheltered) {
    const x = side * 9.72, z = 1.9;
    b.box(m.stone, x, 0.22, z, 5.62, 0.44, 25.4);
    b.box(m.sidewalk, x, 0.46, z, 5.68, 0.12, 25.4);
    b.box(m.yellow, side * 7.15, 0.54, z, 0.17, 0.029, 25.4);
    for (const end of [-1, 1]) {
      for (let i = 0; i < 3; i++) {
        b.box(m.stone, x, 0.055 * (3 - i), z + end * (12.70 + i * 0.41), 4.4, 0.11 * (3 - i), 0.44);
      }
    }
    for (const p of [-7.8, -1.45, 4.9, 10.8]) {
      b.box(m.iron, side * 10.9, 2.14, p, 0.24, 3.4, 0.25);
      b.beam(m.iron, [side * 10.9, 3.45, p], [side * 7.73, 4.37, p], 0.18);
    }
    const roof = new THREE.BoxGeometry(4.11, 0.25, 23.25).rotateZ(-side * 0.12);
    b.add(sheltered ? m.teal : m.iron, roof, side * 9.27, 4.52, 1.28);
    for (const p of [-6, 2, 10]) b.box(m.light, side * 8.63, 4.27, p, 0.15, 0.06, 2.6);
    sign(b, signs[1], side * 9.55, 3.38, -8.85);
    for (const z0 of [-5.9, 3.2, 9.65]) {
      b.box(m.wood, side * 10.5, 0.91, z0, 0.56, 0.12, 2.06);
      b.box(m.iron, side * 10.77, 1.19, z0, 0.12, 0.28, 2.06);
      for (const dz of [-0.71, 0.71]) b.box(m.iron, side * 10.51, 0.71, z0 + dz, 0.12, 0.35, 0.11);
    }
  }

  function storeRow(b, side, warm, random) {
    for (let i = 0; i < 4; i++) {
      const x = side * (14.5 + random() * 2.15), z = -11.1 + i * 7.0;
      const h = 3.6 + random() * 2.5;
      const front = x - side * 2.82;
      const paint = i % 3 ? m.limewash : m.brick;
      b.box(paint, x, h / 2, z, 5.6, h, 6.46);
      b.box(m.iron, x, h, z, 6.0, 0.23, 6.8);
      for (const off of [-1.74, 0, 1.74]) {
        b.box(m.door, front, 1.45, z + off, 0.17, 2.34, 1.38);
        b.box(i % 2 ? m.light : m.teal, front - side * 0.12, 1.7, z + off, 0.08, 1.45, 1.00);
        b.box(m.trim, front - side * 0.167, 1.55, z + off, 0.08, 0.053, 1.07);
        b.box(m.teal, front, h - 0.89, z + off, 0.14, 0.9, 1.02);
        b.box(m.wood, front, h - 1.40, z + off, 0.29, 0.10, 1.22);
      }
      for (let tile = 0; tile < 12; tile++) {
        const shade = new THREE.BoxGeometry(1.65, 0.088, 0.52).rotateZ(side * 0.19);
        b.add(tile % 2 ? m.trim : warm ? m.red : m.teal, shade, front - side * 0.58, 2.86, z + (tile - 5.5) * 0.49);
      }
      if (i === 0 || i === 2) sign(b, signs[2], front - side * 0.69, 3.17, z - 2.82, 1.24);
    }
    bollards(b, side * 8.75, 0.6, 20.8);
  }

  function greenhouse(b, side, upper, random) {
    const x = side * 13.55, z = upper ? 2.1 : -1.1, w = 5.94, d = 14.38;
    b.box(m.brick, x, 0.37, z, w, 0.74, d);
    const ridge = new THREE.CylinderGeometry(0.085, 0.085, d + 0.45, 7).rotateX(Math.PI / 2);
    b.add(m.darkGreen, ridge, x, 4.80, z);
    for (const s of [-1, 1]) {
      const wall = new THREE.PlaneGeometry(d, 2.68).rotateY(s * Math.PI / 2);
      b.add(m.glass, wall, x + s * w / 2, 2.07, z);
      const roof = new THREE.PlaneGeometry(w * 0.575, d).rotateX(-Math.PI / 2).rotateZ(-s * 0.48);
      b.add(m.glass, roof, x + s * w * 0.245, 4.04, z);
      for (let zi = -d / 2; zi <= d / 2 + 0.2; zi += d / 7) {
        b.box(m.darkGreen, x + s * w * 0.5, 2.04, z + zi, 0.105, 2.75, 0.15);
        b.beam(m.darkGreen, [x + s * w * 0.5, 3.42, z + zi], [x, 4.80, z + zi], 0.105);
      }
      for (const y of [1.5, 2.6, 3.39]) b.box(m.darkGreen, x + s * w * 0.5, y, z, 0.12, 0.093, d);
      for (let i = 0; i < 4; i++) {
        const rowZ = z - 5.32 + i * 3.35;
        planter(b, x + s * 1.29, rowZ, [1.29, 1.62], random, 0.72);
        for (const dz of [-0.92, 0.89]) {
          const potX = x + s * 1.92;
          b.post(m.red, potX, 1.03, rowZ + dz, 0.22, 0.16, 0.46, 8);
          b.add(m.darkGreen, leaf.clone().scale(0.31, 0.41, 0.32), potX, 1.54, rowZ + dz);
          b.add(m.plant, leaf.clone().scale(0.27, 0.27, 0.24), potX - s * 0.12, 1.71, rowZ + dz + 0.05);
        }
      }
    }
    sign(b, signs[3], x - side * 1.5, 2.45, z - d / 2 - 0.18, 1.56);
  }

  function canal(b, side, random, wide) {
    const x = side * 12.75;
    const width = wide ? 5.5 : 4.22;
    b.box(m.water, x, 0.008, 0, width, 0.059, 31.96);
    for (const s of [-1, 1]) {
      const edge = x + s * width * 0.54;
      b.box(m.stone, edge, 0.16, 0, 0.45, 0.33, 31.96);
      b.box(m.trim, edge, 0.34, 0, 0.53, 0.10, 31.96);
      for (let i = 0; i < 6; i++) {
        const z = -13.2 + i * 5.15;
        b.post(m.iron, edge, 0.62, z, 0.073, 0.079, 0.60, 8);
      }
      b.box(m.iron, edge, 0.90, 0, 0.092, 0.084, 31.96);
    }
    for (let i = 0; i < 24; i++) b.box(m.line, x + (random() - 0.5) * width * 0.91, 0.045, -14.1 + i * 1.16, 0.24 + random() * 0.45, 0.011, 0.07);
    const bridgeZ = wide ? -3.4 : 3.1;
    for (let i = -8; i <= 8; i++) {
      const dx = i * (width * 0.65 / 8);
      const y = 0.25 + Math.cos(i / 8 * Math.PI / 2) * 0.69;
      b.box(m.wood, x + dx, y, bridgeZ, width * 0.088, 0.14, 2.33);
      for (const s of [-1, 1]) {
        if (i % 2 === 0) b.box(m.teal, x + dx, y + 0.39, bridgeZ + s * 1.1, 0.10, 0.79, 0.12);
        b.box(m.teal, x + dx, y + 0.81, bridgeZ + s * 1.1, width * 0.088, 0.085, 0.13);
      }
    }
    b.post(m.iron, side * 9.0, 0.87, -8.44, 0.08, 0.09, 1.73, 8);
    sign(b, signs[4], side * 9.0, 1.72, -8.46, 1.48);
  }

  function library(b, side, annex, random) {
    const x = side * 16.02, z = 1.9, w = 11.33, d = 9.28;
    const h = annex ? 7.2 : 6.42;
    b.box(m.brick, x, h / 2, z, w, h, d);
    b.box(m.trim, x, h + 0.19, z, w + 0.91, 0.39, d + 0.94);
    b.box(m.iron, x, h + 0.54, z, w + 0.93, 0.30, d + 0.96);
    const facade = x - side * w * 0.5;
    b.box(m.trim, facade - side * 1.10, h - 1.57, z, 2.53, 0.30, d + 0.13);
    for (const dz of [-3.3, -1.12, 1.12, 3.3]) {
      b.post(m.trim, facade - side * 1.72, (h - 1.57) * 0.52, z + dz, 0.26, 0.31, h - 1.58, 10);
      b.post(m.stone, facade - side * 1.72, 0.29, z + dz, 0.33, 0.38, 0.56, 8);
      b.box(m.door, facade - side * 0.09, h * 0.64, z + dz, 0.18, h * 0.35, 1.49);
      b.box(m.teal, facade - side * 0.19, h * 0.64, z + dz, 0.065, h * 0.31, 1.30);
      b.box(m.trim, facade - side * 0.24, h * 0.64, z + dz, 0.06, h * 0.32, 0.07);
    }
    for (let i = 0; i < 4; i++) {
      b.box(m.stone, facade - side * (2.3 - i * 0.36), 0.099 * (i + 1), z, 0.43, 0.198 * (i + 1), 8.11);
    }
    sign(b, signs[5], facade - side * 1.14, h - 1.03, z - d * 0.51 - 0.05, 2.11);
    planter(b, side * 8.91, z - 5.9, [1.65, 3.78], random);
  }

  function railWorkshop(b, side, upper) {
    const x = side * 14.5, z = 2.1, w = upper ? 10 : 8.2, d = 16.1;
    b.box(m.brick, x + side * w * 0.46, 2.55, z, 0.80, 5.10, d);
    b.box(m.brick, x, 2.55, z + d * 0.5, w, 5.10, 0.46);
    for (const dz of [-7.5, -3.7, 0, 3.7, 7.5]) {
      for (const s of [-1, 1]) {
        const offset = s * w * 0.45;
        b.box(m.iron, x + offset, 2.51, z + dz, 0.20, 5.05, 0.22);
        b.beam(m.iron, [x + offset, 5.05, z + dz], [x, 6.35, z + dz], 0.16);
      }
      b.box(m.iron, x, 5.03, z + dz, w, 0.17, 0.16);
      b.box(m.light, x, 4.89, z + dz, w * 0.43, 0.072, 0.13);
    }
    for (const s of [-1, 1]) {
      const roof = new THREE.BoxGeometry(w * 0.56, 0.21, d + 0.64).rotateZ(-s * 0.29);
      b.add(m.iron, roof, x + s * w * 0.234, 5.68, z);
    }
    const trainX = x - side * 1.42;
    b.box(m.door, trainX, 1.14, z, 2.27, 1.82, 11.25);
    b.box(m.teal, trainX, 1.83, z, 2.30, 0.67, 11.35);
    b.box(m.iron, trainX, 2.16, z, 2.41, 0.29, 11.46);
    for (let i = -3; i <= 3; i++) {
      b.box(m.trim, trainX - side * 1.148, 1.50, z + i * 1.37, 0.11, 0.55, 0.96);
      b.box(m.teal, trainX - side * 1.21, 1.50, z + i * 1.37, 0.065, 0.42, 0.83);
    }
    for (const s of [-1, 1]) b.box(m.light, trainX + s * 0.77, 0.84, z - 5.66, 0.30, 0.15, 0.09);
    sign(b, signs[6], x - side * 2.62, 4.45, z - d * 0.5 - 0.6, 2.05);
  }

  function amphitheater(b, side, paved, random) {
    const x = side * 14.73, z = -1.18;
    for (let i = 0; i < 5; i++) {
      const height = 0.31 + i * 0.30;
      const shape = new THREE.CylinderGeometry(4.25 + i * 0.70, 4.25 + i * 0.70, 0.29, 24, 1, false,
        -side * Math.PI / 2 - 0.93, 1.86);
      b.add(i % 2 ? m.stone : m.trim, shape, x, height, z);
    }
    b.add(paved ? m.sidewalk : m.wood, new THREE.CylinderGeometry(3.83, 3.84, 0.19, 30), x, 0.10, z);
    b.box(m.iron, x, 1.95, z + 2.46, 3.75, 3.84, 0.21);
    for (let i = -2; i <= 2; i++) b.box(i % 2 ? m.rose : m.red, x + i * 0.75, 2.03, z + 2.31, 0.71, 3.54, 0.20);
    sign(b, signs[7], x, 2.74, z + 2.12, 1.77);
    planter(b, side * 8.92, 3.8, [1.46, 3.55], random);
  }

  return (group, variant, side, upper, random) => {
    const b = createSceneryBatch();
    const animals = [];
    if (variant !== 1) promenade(b, side, variant === 4 || variant === 7, random);
    switch (variant) {
      case 0: {
        const x = side * 9.34;
        for (const z of [-2.6, 2.6]) {
          b.box(m.brick, x, 1.12, z, 0.83, 2.25, 0.79);
          b.box(m.trim, x, 2.28, z, 0.97, 0.19, 0.94);
        }
        b.box(m.iron, x, 2.65, 0, 0.34, 0.18, 5.8);
        sign(b, signs[0], x, 2.48, -2.84, 1.53);
        break;
      }
      case 1: platform(b, side, upper); break;
      case 2: storeRow(b, side, upper, random); break;
      case 3: greenhouse(b, side, upper, random); break;
      case 4:
        canal(b, side, random, upper);
        animals.push(wildlife('dove', side * 9.15, 2.7, 3.2, -side * 1.0, 0.60, 0.6));
        if (upper) animals.push(wildlife('dove', side * 11.4, 3.25, 6.2, -side * 1.15, 0.54, 1.9));
        break;
      case 5: library(b, side, upper, random); break;
      case 6: railWorkshop(b, side, upper); break;
      case 7:
        amphitheater(b, side, upper, random);
        animals.push(wildlife('dove', side * 8.10, 2.35, 0.3, -side * 0.72, 0.52, 0.8));
        break;
    }
    group.add(b.finish(CAMPUS_PLACES[variant]));
    for (const animal of animals) group.add(animal);
  };
}
