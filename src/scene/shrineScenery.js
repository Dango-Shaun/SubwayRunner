import * as THREE from 'three';
import { lanternGlow, paintedSurface, routePoster } from './paintedTextures.js';
import { createSceneryBatch } from './sceneryGeometry.js';
import { addLandmark, hasLandmark } from './routeArchitecture.js';

function roofPoint(u, v, w, d, rise) {
  const slope = Math.abs(v);
  const gable = Math.abs(u) ** 5;
  return [
    u * w * (0.68 + 0.32 * slope) / 2,
    rise * ((1 - slope) ** 1.62 + 0.20 * gable * slope ** 4),
    v * d / 2,
  ];
}

function roofSurface(w, d, rise, thickness, snow = false) {
  const vertices = [];
  const uv = [];
  const indices = [];
  const widthSteps = 14;
  const depthSteps = 12;
  for (let j = 0; j <= depthSteps; j++) {
    for (let i = 0; i <= widthSteps; i++) {
      const u = 2 * i / widthSteps - 1;
      const v = 2 * j / depthSteps - 1;
      const [x, y, z] = roofPoint(u * (snow ? 0.93 : 1), v * (snow ? 0.88 : 1), w, d, rise);
      vertices.push(x, y + thickness, z);
      uv.push(i / widthSteps, j / depthSteps);
      if (i === widthSteps || j === depthSteps) continue;
      const a = j * (widthSteps + 1) + i;
      const b = a + 1;
      const c = a + widthSteps + 1;
      indices.push(a, c, b, b, c, c + 1);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

export function createShrineScenery(length, wildlife) {
  const diffuse = (color, extra = {}) => new THREE.MeshLambertMaterial({ color, ...extra });
  const lit = (color) => new THREE.MeshBasicMaterial({ color });
  const courtyardMap = paintedSurface('paving', 3, 10);
  const m = {
    snow: diffuse(0xcbd9ef),
    stone: diffuse(0x8491a7, { map: paintedSurface('plaster', 1, 1) }),
    path: diffuse(0xbcc2cd, { map: courtyardMap }),
    seam: diffuse(0x535871),
    foundation: diffuse(0x595b74),
    roof: diffuse(0x343950, { side: THREE.DoubleSide, map: paintedSurface('paving', 8, 4) }),
    roofSnow: diffuse(0xd5dce9, { side: THREE.DoubleSide }),
    tile: diffuse(0x474257),
    timber: diffuse(0x553e45),
    timberLight: diffuse(0x92685d),
    blossom: diffuse(0xcf8f9e, { emissive: 0x301b2a, emissiveIntensity: 0.55 }),
    blossomLight: diffuse(0xe5b4b9, { emissive: 0x301b2a, emissiveIntensity: 0.53 }),
    vermilion: diffuse(0xc44739, { emissive: 0x341313, emissiveIntensity: 0.5 }),
    deepRed: diffuse(0x803333),
    plaster: diffuse(0xe2cbbb, { map: paintedSurface('plaster', 2, 1) }),
    gold: diffuse(0xc8975e, { emissive: 0x2b190e, emissiveIntensity: 0.38 }),
    paper: lit(0xffce86),
    nightWindow: diffuse(0x7f5961, { emissive: 0x70351c, emissiveIntensity: 0.35 }),
    rope: diffuse(0xc7a77c),
    paperFlag: diffuse(0xe9ddc9),
    pine: diffuse(0x456461),
    pineShade: diffuse(0x2e5358),
    cedarSnow: diffuse(0xabbdd7),
    water: diffuse(0x3e617d, { emissive: 0x172b3b, emissiveIntensity: 0.47 }),
    ripple: lit(0x7f9caf),
    ice: diffuse(0x93b6cf, { emissive: 0x354160, emissiveIntensity: 0.54 }),
    iceLight: diffuse(0xbecee9, { emissive: 0x485a80, emissiveIntensity: 0.54 }),
    reflection: lit(0xb38975),
    rock: diffuse(0x666b88, { flatShading: true }),
    ridge: diffuse(0x585d81, { flatShading: true }),
    alpine: diffuse(0xffffff, { vertexColors: true, flatShading: true }),
    gateSign: new THREE.MeshBasicMaterial({ map: routePoster('稲荷参道', '雪夜神社', '#e4a370', true) }),
    hallSign: new THREE.MeshBasicMaterial({ map: routePoster('雪夜神社', '参 拝 口', '#e4a370', true) }),
    innSign: new THREE.MeshBasicMaterial({ map: routePoster('雪見屋', '山 の 宿', '#d8ad79', true) }),
    gardenSign: new THREE.MeshBasicMaterial({ map: routePoster('灯籠庭園', '雪夜神社', '#cfb181', true) }),
    stairSign: new THREE.MeshBasicMaterial({ map: routePoster('奥の院', '杉 木 参 道', '#db9e78', true) }),
    glow: new THREE.MeshBasicMaterial({
      map: lanternGlow(), transparent: true, opacity: 0.53, depthWrite: false,
      side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    }),
  };
  const rock = new THREE.DodecahedronGeometry(1, 0);
  const needles = new THREE.ConeGeometry(1, 1, 9);

  function groundGlow(b, x, y, z, diameter) {
    const width = Math.min(diameter, 2 * (Math.abs(x) - 6.35));
    const halo = new THREE.PlaneGeometry(width, diameter).rotateX(-Math.PI / 2);
    b.add(m.glow, halo, x, y + 0.012, z);
  }

  function roof(b, x, y, z, w, d, rise, snow = true) {
    b.add(m.roof, roofSurface(w, d, rise, 0), x, y, z);
    if (snow) b.add(m.roofSnow, roofSurface(w, d, rise, 0.105, true), x, y, z);
    for (const v of [-1, 1]) {
      for (let i = 0; i < 8; i++) {
        const a = roofPoint(i / 4 - 1, v, w, d, rise);
        const c = roofPoint((i + 1) / 4 - 1, v, w, d, rise);
        b.beam(m.tile, [x + a[0], y + a[1], z + a[2]], [x + c[0], y + c[1], z + c[2]], 0.15);
      }
      for (let i = -5; i <= 5; i++) {
        const a = roofPoint(i / 6, v, w, d, rise);
        b.box(m.timberLight, x + a[0], y + a[1] - 0.12, z + a[2] * 0.91, 0.14, 0.12, 0.34);
      }
    }
    b.post(m.tile, x, y + rise + 0.05, z, 0.12, 0.19, 0.16, 8);
    b.box(m.tile, x, y + rise + 0.10, z, w * 0.68, 0.18, 0.17);
  }

  function lantern(b, x, y, z, size, stone = true) {
    const base = stone ? m.stone : m.deepRed;
    if (stone) {
      b.box(m.foundation, x, y + 0.10 * size, z, size * 0.66, 0.19 * size, size * 0.66);
      b.post(base, x, y + 0.55 * size, z, size * 0.13, size * 0.19, size * 0.78, 6);
    } else {
      b.post(m.timber, x, y + 0.72 * size, z, 0.07 * size, 0.085 * size, 1.42 * size, 8);
    }
    const h = y + (stone ? 1.07 : 1.52) * size;
    b.box(base, x, h - 0.18 * size, z, size * 0.53, 0.12 * size, size * 0.53);
    b.box(m.paper, x, h, z, size * 0.35, 0.30 * size, size * 0.35);
    for (const u of [-1, 1]) {
      for (const v of [-1, 1]) {
        b.box(base, x + u * 0.18 * size, h, z + v * 0.18 * size, 0.065 * size, 0.33 * size, 0.065 * size);
      }
    }
    b.add(base, new THREE.ConeGeometry(0.44 * size, 0.25 * size, 4).rotateY(Math.PI / 4), x, h + 0.25 * size, z);
    b.add(m.snow, rock.clone().scale(size * 0.24, size * 0.07, size * 0.23), x, h + 0.36 * size, z);
    groundGlow(b, x, y, z, size * 2.8);
  }

  function pine(b, x, y, z, size, wind) {
    b.post(m.timber, x, y + size * 1.5, z, size * 0.10, size * 0.16, size * 3.2, 7);
    for (let i = 0; i < 4; i++) {
      const spread = size * (1.36 - 0.26 * i);
      const h = size * (2 - 0.18 * i);
      const px = x + wind * i * 0.15 * size;
      const py = y + size * (1.64 + i * 0.86);
      const turn = i * 0.32 + wind;
      b.add(i % 2 ? m.pine : m.pineShade, needles.clone().scale(spread, h, spread * 0.88).rotateZ(wind * 0.06).rotateY(turn), px, py, z);
      b.add(m.cedarSnow, needles.clone().scale(spread * 0.84, h * 0.72, spread * 0.76).rotateZ(wind * 0.06).rotateY(turn),
        px, py + h * 0.15, z);
    }
  }

  function plumTree(b, x, z, scale, random) {
    const branches = [
      [1.95, -1.15, 2.95, -0.41],
      [2.18, 0.88, 3.36, -0.96],
      [2.29, 0.43, 3.31, 0.95],
      [2.11, 1.40, 2.83, 0.38],
    ];
    b.beam(m.timber, [x, 0.08, z], [x - 0.30 * scale, 2.30 * scale, z + 0.09], 0.26 * scale);
    for (const [ay, bx, by, bz] of branches) {
      b.beam(m.timberLight, [x - 0.24 * scale, ay * scale, z + 0.08],
        [x + bx * scale, by * scale, z + bz * scale], 0.14 * scale);
      for (let i = 0; i < 4; i++) {
        const cx = x + (bx + (random() - 0.5) * 1.15) * scale;
        const cy = (by + (random() - 0.2) * 0.54) * scale;
        const cz = z + (bz + (random() - 0.5) * 1.09) * scale;
        const spread = (0.30 + random() * 0.19) * scale;
        const crown = new THREE.IcosahedronGeometry(1, 1).scale(spread, spread * 0.53, spread * 0.91);
        b.add(i % 2 ? m.blossom : m.blossomLight, crown, cx, cy, cz);
      }
    }
    groundGlow(b, x - 0.1, 0.03, z, 3.1 * scale);
  }

  function rail(b, x, y, za, zb, timber = m.vermilion) {
    const length = zb - za;
    for (const oy of [0.34, 0.72]) b.box(timber, x, y + oy, (za + zb) * 0.5, 0.12, 0.11, length);
    for (let z = za; z < zb + 0.05; z += 1.8) {
      b.box(m.foundation, x, y + 0.12, z, 0.28, 0.24, 0.28);
      b.box(timber, x, y + 0.53, z, 0.17, 0.94, 0.17);
      b.box(m.tile, x, y + 1.01, z, 0.24, 0.11, 0.24);
    }
  }

  function torii(b, x, z, size, sign = false) {
    const span = 1.32 * size;
    for (const side of [-1, 1]) {
      const px = x + side * span;
      b.post(m.foundation, px, 0.17, z, 0.26 * size, 0.32 * size, 0.34, 10);
      b.beam(m.vermilion, [px, 0.30, z], [x + side * span * 0.90, 3.7 * size, z], 0.29 * size);
      b.box(m.deepRed, px, 0.44, z, 0.36 * size, 0.52, 0.37 * size);
    }
    b.box(m.vermilion, x, 2.84 * size, z, 3.29 * size, 0.22 * size, 0.27 * size);
    b.box(m.deepRed, x, 3.62 * size, z, 3.43 * size, 0.29 * size, 0.43 * size);
    for (let i = -4; i < 4; i++) {
      const ax = i * 0.48 * size;
      const bx = (i + 1) * 0.48 * size;
      const up = (w) => 3.83 * size + Math.pow(w / size / 1.92, 4) * 0.29 * size;
      b.beam(m.tile, [x + ax, up(ax), z], [x + bx, up(bx), z], 0.18 * size, 0.62 * size);
      b.beam(m.snow, [x + ax, up(ax) + 0.10 * size, z], [x + bx, up(bx) + 0.10 * size, z],
        0.06 * size, 0.44 * size);
    }
    b.box(m.gold, x, 3.20 * size, z - 0.17, 0.41 * size, 0.53 * size, 0.08);
    if (sign) {
      b.box(m.gateSign, x, 3.19 * size, z - 0.228, 0.72 * size, 0.40 * size, 0.02);
      for (let i = -2; i < 2; i++) {
        b.beam(m.rope, [x + i * 0.60, 2.68 + 0.10 * Math.abs(i), z - 0.19],
          [x + (i + 1) * 0.60, 2.68 + 0.10 * Math.abs(i + 1), z - 0.19], 0.045);
        const paper = new THREE.BoxGeometry(0.11, 0.28, 0.025).rotateZ(i % 2 ? -0.23 : 0.23);
        b.add(m.paperFlag, paper, x + i * 0.52 + 0.22, 2.52, z - 0.20);
      }
    }
  }

  function steppingPath(b, x, start, end) {
    for (let z = start; z <= end; z += 0.75) {
      for (const offset of [-0.48, 0.48]) {
        b.box(m.stone, x + offset, 0.032, z, 0.87, 0.085, 0.66, offset * 0.033);
      }
    }
  }

  function emaRack(b, x, z) {
    for (const end of [-1, 1]) {
      b.box(m.foundation, x + end * 0.91, 0.12, z, 0.37, 0.24, 0.38);
      b.box(m.timber, x + end * 0.91, 0.95, z, 0.18, 1.74, 0.18);
    }
    for (const y of [0.89, 1.35]) {
      b.box(m.deepRed, x, y, z, 1.94, 0.10, 0.13);
      for (let i = -3; i <= 3; i++) {
        const px = x + i * 0.205;
        const tag = new THREE.BoxGeometry(0.15, 0.20, 0.052).rotateZ(Math.sin(i * 7 + y) * 0.15);
        b.add(i % 3 ? m.rope : m.timberLight, tag, px, y - 0.17, z - 0.08);
        b.box(m.gold, px, y - 0.04, z - 0.078, 0.020, 0.075, 0.02);
      }
    }
    roof(b, x, 1.84, z, 2.55, 1.04, 0.33);
  }

  function building(b, x, y, z, width, depth, height, kind) {
    const main = kind === 'hall';
    const frame = main ? m.vermilion : m.timber;
    const front = z - depth * 0.5;
    const back = z + depth * 0.5;
    b.box(m.foundation, x, y + 0.22, z, width + 1.45, 0.44, depth + 1.50);
    b.box(m.stone, x, y + 0.45, z, width + 1.65, 0.18, depth + 1.68);
    b.box(m.plaster, x, y + height / 2 + 0.48, z, width, height, depth);
    b.box(m.timber, x, y + 0.63, z, width + 0.16, 0.24, depth + 0.16);
    b.box(frame, x, y + height + 0.42, z, width + 0.30, 0.38, depth + 0.30);

    for (const side of [-1, 1]) {
      const edge = x + side * width * 0.5;
      for (const f of [-0.5, -0.17, 0.17, 0.5]) {
        b.box(frame, edge, y + height * 0.5 + 0.46, z + depth * f, 0.25, height, 0.23);
      }
      for (const f of [-0.33, 0, 0.33]) {
        const wz = z + depth * f;
        const wy = y + height * 0.56 + 0.40;
        const windowWidth = depth * 0.24;
        b.box(m.timber, edge + side * 0.07, wy, wz, 0.18, height * 0.56, windowWidth + 0.22);
        b.box(f === 0 && !main ? m.nightWindow : m.paper, edge + side * 0.18, wy, wz, 0.065, height * 0.47, windowWidth);
        for (const u of [-0.25, 0, 0.25]) {
          b.box(m.timber, edge + side * 0.225, wy, wz + windowWidth * u, 0.047, height * 0.49, 0.048);
        }
        for (const off of [-0.14, 0.09]) b.box(m.timber, edge + side * 0.225, wy + height * off, wz, 0.047, 0.048, windowWidth);
      }
    }
    for (const f of [-0.48, -0.18, 0.18, 0.48]) {
      b.box(frame, x + width * f, y + height * 0.55 + 0.34, front - 0.12, 0.24, height * 1.02, 0.24);
      b.box(frame, x + width * f, y + height * 0.55 + 0.34, back + 0.12, 0.24, height * 1.02, 0.24);
    }
    for (const side of [-1, 1]) {
      const px = x + side * width * 0.31;
      b.box(m.paper, px, y + height * 0.62, front - 0.07, width * 0.20, height * 0.35, 0.09);
      for (const dx of [-0.27, 0, 0.27]) {
        b.box(m.timber, px + dx * width * 0.20, y + height * 0.62, front - 0.14, 0.055, height * 0.35, 0.08);
      }
      b.box(m.timber, px, y + height * 0.6, front - 0.14, width * 0.21, 0.055, 0.08);
      const lampZ = front - 0.89;
      b.post(m.gold, x + side * width * 0.23, y + height * 0.76, lampZ, 0.11, 0.11, 0.56, 8);
      b.post(m.paper, x + side * width * 0.23, y + height * 0.76, lampZ, 0.16, 0.16, 0.32, 10);
    }
    b.box(m.timber, x, y + height * 0.47, front - 0.13, width * 0.33, height * 0.70, 0.16);
    for (const dx of [-0.055, 0.055]) {
      b.box(m.gold, x + dx * width, y + height * 0.50, front - 0.235, 0.072, 0.20, 0.03);
    }
    b.box(main ? m.hallSign : m.innSign, x, y + height * 0.91, front - 0.28, width * 0.30, height * 0.16, 0.07);
    const steps = Math.max(2, Math.ceil((y + 0.50) / 0.28));
    for (let i = 0; i < steps; i++) {
      const h = (y + 0.5) * (i + 1) / steps;
      b.box(m.stone, x, h / 2, front - (steps - i) * 0.42, width * 0.61, h, 0.47);
    }
    roof(b, x, y + height + 0.58, z, width + 2.14, depth + 2.10, height * 0.62);
    if (main) {
      roof(b, x, y + height * 0.81 + 0.58, front - 0.92, width * 0.65, 2.9, 0.78);
    }
    groundGlow(b, x, 0.04, front - 3.1, width * 0.85);
  }

  function pagoda(b, x, z) {
    const base = 1.30;
    b.box(m.foundation, x, 0.43, z, 6.8, 0.86, 6.8);
    b.box(m.stone, x, 1.03, z, 6.25, 0.42, 6.25);
    for (let level = 0; level < 5; level++) {
      const w = 4.8 - level * 0.65;
      const y = base + level * 1.92;
      b.box(m.deepRed, x, y + 0.59, z, w, 1.22, w);
      b.box(m.timberLight, x, y + 0.11, z, w + 0.65, 0.23, w + 0.65);
      for (const side of [-1, 1]) {
        for (const f of [-0.31, 0, 0.31]) {
          const px = x + f * w;
          const pz = z + f * w;
          const edge = w * 0.5 + 0.06;
          b.box(m.paper, px, y + 0.69, z + side * edge, w * 0.16, 0.53, 0.055);
          b.box(m.paper, x + side * edge, y + 0.69, pz, 0.055, 0.53, w * 0.16);
          b.box(m.timber, px, y + 0.69, z + side * (edge + 0.04), 0.045, 0.54, 0.05);
          b.box(m.timber, x + side * (edge + 0.04), y + 0.69, pz, 0.05, 0.54, 0.045);
        }
      }
      roof(b, x, y + 1.22, z, w + 1.80, w + 1.80, 0.89);
    }
    b.post(m.gold, x, 11.98, z, 0.07, 0.13, 2.35, 10);
    for (let i = 0; i < 6; i++) b.post(m.gold, x, 11.44 + i * 0.21, z, 0.35 - 0.031 * i, 0.30 - 0.031 * i, 0.075, 14);
    b.add(m.gold, new THREE.SphereGeometry(0.15, 10, 7), x, 13.21, z);
  }

  function streamAndBridge(b, side, random) {
    const x = side * 11.1;
    b.box(m.water, x, 0.012, 0, 4.25, 0.045, length - 0.06);
    for (let i = 0; i < 32; i++) {
      const z = (random() - 0.5) * (length - 1);
      b.box(i % 7 ? m.ripple : m.reflection, x + (random() - 0.5) * 3.8, 0.045, z,
        0.055 + random() * 0.10, 0.014, 0.25 + random() * 1.16);
    }
    for (const bank of [-2.2, 2.2]) {
      for (let i = 0; i < 14; i++) {
        const stone = rock.clone().scale(0.42 + random() * 0.28, 0.31 + random() * 0.37, 0.48 + random() * 0.39);
        b.add(i % 3 ? m.rock : m.snow, stone, x + bank, 0.13, (i - 6.5) * 2.19);
      }
    }
    const z = 3.6;
    for (let i = 0; i < 14; i++) {
      const u = (i - 6.5) / 6.5;
      const y = 0.16 + 0.78 * Math.cos(u * Math.PI * 0.5);
      const px = x + u * 3.0;
      b.box(i % 3 ? m.timberLight : m.plaster, px, y, z, 0.46, 0.19, 2.5);
      for (const s of [-1, 1]) {
        if (i % 2 === 0) b.box(m.vermilion, px, y + 0.47, z + s * 1.18, 0.14, 1.0, 0.15);
        if (i < 13) {
          const ny = 0.16 + 0.78 * Math.cos((u + 1 / 6.5) * Math.PI * 0.5);
          for (const h of [0.42, 0.94]) {
            b.beam(m.vermilion, [px, y + h, z + s * 1.18], [px + 3 / 6.5, ny + h, z + s * 1.18], 0.13);
          }
        }
      }
    }
  }

  function garden(b, side, random, upper) {
    const x = side * 13.05, z = upper ? 1.9 : -1.32;
    const size = upper ? 1.12 : 0.96;
    const waters = new THREE.CircleGeometry(1, 36).rotateX(-Math.PI / 2).scale(4.9 * size, 1, 9.35 * size);
    b.add(m.water, waters, x, 0.055, z);
    for (let i = 0; i < 31; i++) {
      const angle = i * Math.PI * 2 / 31;
      const px = x + Math.cos(angle) * 4.86 * size;
      const pz = z + Math.sin(angle) * 9.23 * size;
      b.add(i % 3 === 0 ? m.snow : m.rock, rock.clone().scale(0.52 + random() * 0.28, 0.21 + random() * 0.32, 0.44 + random() * 0.51),
        px, 0.13, pz);
      if (i % 3 === 0) b.box(m.ripple, x + (px - x) * 0.74, 0.065, z + (pz - z) * 0.84, 0.44 + random() * 0.81, 0.013, 0.067);
    }
    if (upper) {
      const ring = new THREE.TorusGeometry(1, 0.064, 6, 40).rotateX(-Math.PI / 2).scale(1.12, 0.18, 1.73);
      b.add(m.ripple, ring, x, 0.071, z);
      for (let i = 0; i < 8; i++) {
        b.box(m.reflection, x - side * (i - 4) * 0.20, 0.074, z - (i - 4) * 0.34,
          0.25 + Math.sin(i * 0.39) * 1.12, 0.014, 0.12);
      }
      snowPine(b, side * 21.1, 2, 1.02);
      return;
    }
    for (const dz of [-3.2, 2.4]) {
      const island = rock.clone().scale(1.55, 0.31, 1.41);
      b.add(m.stone, island, x + side * 0.37, 0.15, z + dz);
      b.add(m.snow, rock.clone().scale(1.43, 0.22, 1.31), x + side * 0.37, 0.37, z + dz);
      lantern(b, x + side * 0.35, 0.53, z + dz, 1.3);
      for (let j = 0; j < 4; j++) b.box(m.reflection, x - side * (0.09 + j * 0.60), 0.073, z + dz - (j + 1) * 0.52,
        0.25 + j * 0.10, 0.014, 0.060);
    }
    b.post(m.timber, side * 8.12, 0.82, -9.1, 0.081, 0.093, 1.58);
    b.box(m.gardenSign, side * 8.12, 1.71, -9.15, 1.58, 0.86, 0.071);
    plumTree(b, side * 18.2, 0.42, 1.53, random);
    rail(b, side * 8.96, 0.022, -6.6, 7.4, m.timber);
  }

  function snowStreet(b, side, random, upper) {
    const x = side * 13.55;
    for (let i = 0; i < 3; i++) {
      const z = -10.2 + i * 10.06;
      const offset = upper ? Math.sin(i * 1.8) * 1.55 : 0.20 * i;
      building(b, x + side * offset, 0.29 + i * 0.07, z, 5.50 + i * 0.35, 5.15, 3.12 + (i % 2) * 0.48, 'inn');
      for (const dz of [-2.22, 2.22]) {
        const stance = side * 9.82;
        lantern(b, stance, 0.09, z + dz, 0.99, false);
        b.post(m.timber, stance + side * 0.48, 1.24, z + dz + 0.44, 0.068, 0.085, 2.45);
        b.box(i % 2 ? m.deepRed : m.vermilion, stance + side * 0.48, 1.99, z + dz + 0.40, 0.48, 0.93, 0.055);
        for (let seam = 0; seam < 4; seam++) {
          b.box(m.paperFlag, stance + side * (0.55 + seam * 0.038), 2.32 - seam * 0.123, z + dz + 0.36, 0.17, 0.027, 0.032);
        }
      }
    }
    for (let i = 0; i < 12; i++) {
      b.box(m.stone, side * (9.68 + random() * 1.0), 0.08, -13.42 + i * 2.45, 0.75, 0.16, 0.85);
    }
  }

  function cedarApproach(b, side, random, upper) {
    const z = upper ? 1.85 : 5.25;
    const backX = side * (17.65 + (upper ? 1.7 : 0));
    const extent = Math.abs(backX) - 9.07;
    const count = 18;
    for (let i = 0; i < count; i++) {
      const h = 0.15 + i * 0.18;
      const px = side * (9.07 + extent * i / (count - 1));
      b.box(i % 4 ? m.stone : m.foundation, px, h * 0.5, z, extent / count + 0.14, h, 3.32);
      for (const end of [-1, 1]) {
        b.box(m.stone, px, h + 0.01, z + end * 1.69, extent / count + 0.13, 0.24, 0.22);
        if (i % 4 === 0) {
          b.box(m.snow, px, h + 0.19, z + end * 1.73, extent / count + 0.19, 0.10, 0.44);
          lantern(b, px, h + 0.11, z + end * 2.03, 0.91);
        }
      }
    }
    building(b, backX + side * 3.21, 3.21, z + 4.3, 5.8, 5.0, 3.45, 'hall');
    b.box(m.foundation, backX + side * 3.4, 1.61, z + 4.25, 9.0, 3.21, 9.65);
    b.box(m.snow, backX + side * 3.4, 3.24, z + 4.25, 8.89, 0.15, 9.54);
    const label = side * 8.70;
    b.post(m.timber, label, 0.78, z - 3.35, 0.081, 0.095, 1.54);
    b.box(m.stairSign, label, 1.63, z - 3.39, 1.39, 0.80, 0.078);
    for (let j = 0; j < 3; j++) {
      pine(b, side * (13.12 + j * 3.09), 0.19 + j * 0.72, z - 3.72 - j * 1.89, 1.18 + random() * 0.41, side * (0.2 + random() * 0.21));
    }
  }

  function frostRavine(b, side, random) {
    const x = side * 15.41;
    for (let i = 0; i < 8; i++) {
      const z = -9.36 + i * 2.63;
      const rise = 1.61 + random() * 2.71 + (i % 3) * 0.55;
      const face = rock.clone().scale(2.0 + random() * 1.35, rise, 1.72 + random() * 1.09).rotateY(random() * Math.PI);
      b.add(i % 3 ? m.rock : m.ridge, face, x + side * ((i % 2) * 1.15), rise * 0.49, z);
      b.add(m.snow, rock.clone().scale(2.21, 0.45, 1.42).rotateY(i * 0.31),
        x + side * 0.21, rise * 1.24, z + 0.3);
      for (let col = 0; col < 6; col++) {
        const dx = 1.42 + (col % 3) * 0.27 + random() * 0.33;
        const dz = z + (col - 2.5) * 0.45;
        const h = (0.54 + random() * 1.10) * (i > 2 ? 1.45 : 1);
        const shard = new THREE.ConeGeometry(0.13 + random() * 0.15, h, 6)
          .rotateZ(Math.PI + (random() - 0.5) * 0.24);
        b.add(col % 4 ? m.ice : m.iceLight, shard, x - side * dx, rise * 1.14 - h * 0.5, dz);
      }
    }
    const pond = new THREE.CircleGeometry(1, 24).rotateX(-Math.PI / 2).scale(3.65, 1, 8.15);
    b.add(m.ice, pond, side * 12.10, 0.074, 0.7);
    for (let i = 0; i < 7; i++) b.box(m.iceLight, side * (10.4 + random() * 3.6), 0.085, -4.8 + i * 1.64, 0.54, 0.013, 0.065, i * 0.42);
    rail(b, side * 8.92, 0.04, -12.2, 12.2, m.timberLight);
  }

  function summit(b, x, z, size, random) {
    const mountain = new THREE.ConeGeometry(1, 1, 15, 6, true).toNonIndexed();
    const p = mountain.attributes.position;
    const colors = new Float32Array(p.count * 3);
    const phase = random() * 6.28;
    const tone = new THREE.Color();
    for (let i = 0; i < p.count; i++) {
      const t = p.getY(i) + 0.5;
      const a = Math.atan2(p.getX(i), p.getZ(i));
      const r = (1 - t) ** 1.43 * (1 + 0.11 * Math.sin(4 * a + phase));
      const y = t + Math.sin(6 * a + phase) * 0.078 * Math.sin(Math.PI * t);
      p.setXYZ(i, Math.sin(a) * r * 1.45, y, Math.cos(a) * r * 1.66);
      tone.setHex(y > 0.71 ? 0xe1eaff : y > 0.58 ? 0x8999b8 : 0x525e81).toArray(colors, i * 3);
    }
    mountain.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    mountain.computeVertexNormals();
    b.add(m.alpine, mountain.scale(size, size, size), x, -1.1, z);
  }

  function snowPine(b, x, z, size) {
    // Yukitsuri: the rope cone above the tree is intentionally mostly air.
    const top = 9.2 * size;
    b.post(m.timberLight, x, top / 2, z, 0.08, 0.17, top, 8);
    b.post(m.gold, x, top, z, 0.1, 0.27, 0.48, 8);
    for (let i = 0; i < 14; i++) {
      const a = i * Math.PI / 7;
      const r = size * (3.4 + 0.18 * Math.cos(3 * a));
      const y = size * (2.3 + 0.36 * Math.sin(3 * a));
      const dx = Math.cos(a) * r, dz = Math.sin(a) * r;
      b.beam(m.rope, [x, top, z], [x + dx, y, z + dz], 0.05);
      if (i % 2) continue;
      b.beam(m.timber, [x, size, z], [x + dx, y, z + dz], 0.22);
      for (const tier of [0, 1]) {
        const px = x + dx * (0.83 - tier * 0.44), pz = z + dz * (0.83 - tier * 0.44);
        const py = y + size * (0.12 + tier * 1.46);
        b.add(m.pineShade, rock.clone().scale(1.58, 0.62, 1.33).scale(size, size, size), px, py, pz);
        b.add(m.snow, rock.clone().scale(1.44, 0.4, 1.19).scale(size, size, size), px, py + size * 0.38, pz);
      }
    }
    lantern(b, x, 0.04, z - 3.25 * size, 1.32);
  }

  function bamboo(b, side, random) {
    for (let i = 0; i < 21; i++) {
      const x = side * (11.2 + random() * 6), z = -10.3 + i * 1.01;
      const h = 5 + random() * 5.5, lean = (random() - 0.55) * 2.6;
      b.beam(m.pine, [x, 0, z], [x + lean, h, z], 0.17);
      for (let j = 1; j < 6; j++) {
        const px = x + lean * j / 6, y = h * j / 6;
        b.post(m.pineShade, px, y, z, 0.14, 0.14, 0.09);
        if (j < 4) continue;
        const s = (i + j) % 2 ? 1 : -1;
        const lift = j === 4 ? 0.63 : h / 6;
        const tip = px + s * (j === 4 ? 0.95 : 0.38);
        b.beam(m.pine, [px, y, z], [tip, y + lift, z], 0.07);
        for (let k = -2; k <= 2; k++) {
          const angle = k * 0.63 + i;
          const leaf = rock.clone().scale(1.12, 0.14, 0.29).rotateZ(-0.26 - 0.10 * k).rotateY(angle);
          b.add(k % 2 ? m.pine : m.pineShade, leaf, tip + Math.cos(angle) * 0.62,
            y + lift - 0.12, z - Math.sin(angle) * 0.62);
        }
        if ((i + j) % 3 !== 0) b.add(m.cedarSnow, rock.clone().scale(0.81, 0.15, 0.59), tip, y + lift + 0.09, z);
      }
    }
    rail(b, side * 9.84, 0.03, -12.4, 12.4, m.timberLight);
  }

  function candleField(b, side) {
    for (let i = 0; i < 18; i++) {
      const z = -12.6 + i * 1.48;
      const x = side * (12.9 + 2.46 * Math.sin(i * 0.49));
      const h = 0.41 + (i % 3) * 0.22;
      b.post(m.snow, x, h / 2, z, 0.31, 0.55, h, 9);
      b.post(m.paper, x, h + 0.04, z, 0.18, 0.21, 0.1, 8);
      b.add(m.paper, rock.clone().scale(0.21, h * 0.4, 0.21), x - side * 0.32, h * 0.48, z - 0.2);
      groundGlow(b, x, 0.03, z, 2.8);
    }
  }

  const names = ['main-hall', 'vermilion-avenue', 'red-bridge', 'pagoda', 'lantern-garden',
    'inn-street', 'mountain-sanctuary', 'ice-ravine', 'snow-ropes', 'bamboo', 'snow-candles',
    'plum-orchard', 'moon-pool', 'castle', 'boat-slip', 'drum-station', 'timber-gallery',
    'hot-spring', 'bell-house', 'warehouse-quay', 'theatre', 'thatch', 'market', 'moon-museum'];

  return (index, random) => {
    const b = createSceneryBatch();
    const side = ((index ^ (index >> 2) ^ (index >> 3)) & 1) === 0 ? -1 : 1;
    const variant = index;
    const landmarkSide = index % 2 ? 1 : -1;
    const animals = [];
    for (const s of [-1, 1]) {
      const settled = s === landmarkSide && hasLandmark('shrine', index);
      b.box(m.snow, s * 17.5, -0.06, 0, 21.95, 0.12, length);
      b.box(m.path, s * 8.05, 0.035, 0, 2.75, 0.07, length);
      b.box(m.stone, s * 6.63, 0.12, 0, 0.22, 0.24, length);
      b.box(m.snow, s * 6.61, 0.255, 0, 0.25, 0.045, length);
      const lamps = [[-10, 6], [-3], [-12, 0, 11], [-7, 9], []][(index + (s > 0 ? 2 : 0)) % 5];
      for (const z of lamps) {
        lantern(b, s * 7.41, 0.07, z + (random() - 0.5) * 1.8, 0.88 + random() * 0.37, index % 3 !== 1);
      }
      for (let i = 0; i < (settled ? 0 : 9); i++) {
        const x = s * (9.8 + random() * 13.0);
        if ([2, 4, 7, 12].includes(index) && s === side && Math.abs(x) < 19) continue;
        const z = (random() - 0.5) * 29;
        const size = 0.3 + random() * 0.75;
        b.add(i % 3 ? m.snow : m.rock, rock.clone().scale(size, size * 0.47, size * 0.83).rotateY(random() * Math.PI),
          x, size * 0.19, z);
      }
      const forestEdge = variant === 6 || variant === 7 || variant === 9;
      const trees = forestEdge ? 8 : 1 + (index + s + 1) % 4;
      for (let i = 0; i < trees; i++) {
        const x = s * ((settled ? 29 : 23) + random() * 13);
        pine(b, x, 0, -14 + (i + random()) * 28 / trees, 0.82 + random() * 1.0, s * (random() - 0.5));
      }
      const open = !settled && (index + s + 1) % 3 === 0;
      if (open && index % 2) summit(b, s * 65, 4, 24 + random() * 8, random);
      for (let i = 0; i < (open ? 1 : 3); i++) {
        b.add(i === 0 ? m.rock : m.ridge,
          rock.clone().scale(10 + i * 3, (open ? 3 : 5 + i * 3) + random() * 5, 11 + random() * 4)
            .rotateZ(s * (0.08 + random() * 0.25)).rotateY(random() * Math.PI),
          s * ((settled ? 45 : 38) + i * 12), 1.6 + i * 1.5, (random() - 0.5) * 20);
      }
      if (!settled && !open && (s !== side || index === 0)) {
        pine(b, s * (11.7 + random() * 3), 0, s * side * 11.7, 0.81 + random() * 0.7, s * 0.39);
      }
    }
    if (variant === 0) {
      building(b, side * 14.3, 1.10, 1.9, 8.6, 7.0, 4.55, 'hall');
      rail(b, side * 10.3, 0.13, -12.5, -6.5);
      torii(b, -side * 9.65, -3.5, 1.18, true);
      steppingPath(b, -side * 9.65, -11.4, 7.8);
      lantern(b, side * 10.5, 0.06, -4.8, 1.45, false);
      emaRack(b, side * 10.75, -1.6);
      plumTree(b, -side * 12.7, 3.8, 1.15, random);
    } else if (variant === 1) {
      for (let i = 0; i < 5; i++) torii(b, side * 9.57, -12.5 + i * 5.35, 1.12 - i * 0.035, i === 0);
      steppingPath(b, side * 9.57, -14.5, 14.6);
      rail(b, side * 11.55, 0.10, -13.5, 13.5, m.deepRed);
      plumTree(b, -side * 10.8, -5.7, 1.04, random);
    } else if (variant === 2) {
      streamAndBridge(b, side, random);
      rail(b, -side * 10.0, 0, -10.5, 12.9, m.timber);
      plumTree(b, side * 13.9, -1.4, 0.93, random);
    } else if (variant === 3) {
      pagoda(b, side * 14.7, 3.15);
      rail(b, side * 9.0, 0.06, -11.8, 14.7, m.deepRed);
      lantern(b, side * 10.7, 0.043, -5.5, 1.5, false);
      emaRack(b, side * 10.63, -2.1);
      plumTree(b, side * 10.8, 9.4, 1.06, random);
    } else if (variant === 4 || variant === 12) {
      const upper = variant === 12;
      garden(b, side, random, upper);
      animals.push(wildlife('rabbit', side * 9.60, 0.10, -4.85, -side * 0.83, 1.08, index * 0.5));
      animals.push(wildlife('koi', side * 11.05, 0.066, upper ? 0.32 : -1.83, 0, 1.15, index + 0.6));
      if (upper) animals.push(wildlife('koi', side * 14.54, 0.067, 4.20, 0, 0.89, index + 2.21));
    } else if (variant === 5) {
      snowStreet(b, side, random, true);
      rail(b, -side * 10.26, 0.04, -12.2, 12.2, m.deepRed);
      for (const z of [-9.8, 2.3, 12.6]) plumTree(b, -side * (11.54 + random() * 2.49), z, 1.02 + random() * 0.26, random);
    } else if (variant === 6) {
      cedarApproach(b, side, random, true);
      emaRack(b, -side * 11.02, 0.2);
      animals.push(wildlife('deer', -side * 10.92, 0.10, -4.8, side * 1.04, 1.0, index));
    } else if (variant === 7) {
      frostRavine(b, side, random);
      animals.push(wildlife('fox', -side * 9.82, 0.05, 1.41, side * 0.98, 1.13, index * 0.42));
    } else if (variant === 8) {
      snowPine(b, side * 14.5, -4, 1.14);
      snowPine(b, side * 18.7, 6.9, 0.76);
      steppingPath(b, side * 9.84, -10, 11);
    } else if (variant === 9) {
      bamboo(b, side, random);
      animals.push(wildlife('deer', -side * 10.9, 0.08, -1.8, side, 1.13, index));
    } else if (variant === 10) {
      candleField(b, side);
      animals.push(wildlife('fox', -side * 10.61, 0.05, 3.1, side, 1, index));
    } else if (variant === 11) {
      for (let j = 0; j < 5; j++) {
        plumTree(b, side * (11.8 + random() * 5), j * 5.4 - 10.8, 0.9 + random() * 0.68, random);
      }
      animals.push(wildlife('rabbit', side * 9.9, 0.1, -2.1, -side, 1.07, index));
    } else if (variant === 16) {
      b.box(m.ice, landmarkSide * 15.4, 0.028, 0, 11.6, 0.054, 17.3);
      for (let j = 0; j < 11; j++) {
        b.box(m.reflection, landmarkSide * (10.6 + random() * 2.5), 0.07, j * 1.39 - 7, 0.72, 0.02, 0.13);
      }
    } else if (variant === 13 || variant === 18 || variant === 21) {
      plumTree(b, -landmarkSide * 13.2, 6.1, 1.34, random);
      steppingPath(b, landmarkSide * 9.56, -10, 9);
    }
    if ([13, 15, 17, 18, 20, 21, 22, 23].includes(index)) {
      const doorstep = index === 13 ? 15.6 : 12.5;
      for (const z of [-5.1, 2.7]) groundGlow(b, landmarkSide * doorstep, 0.02, z, 7.7);
    }
    const group = b.finish(`shrine-${names[index]}`);
    addLandmark(group, 'shrine', index, landmarkSide);
    for (const animal of animals) group.add(animal);
    return group;
  };
}
