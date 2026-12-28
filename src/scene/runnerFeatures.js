import * as THREE from 'three';
import { findPaintedSurface, runnerPaint } from './runnerArt.js';

function lockGeometry(points, width, thickness) {
  const curve = new THREE.CatmullRomCurve3(points.map((point) => new THREE.Vector3(...point)));
  const sections = 13, sides = 9;
  const frames = curve.computeFrenetFrames(sections, false);
  const vertices = [], colors = [], indices = [];
  for (let i = 0; i <= sections; i++) {
    const u = i / sections;
    const center = curve.getPointAt(u);
    const taper = Math.max(0.022, (0.70 + 0.57 * Math.sin(u * Math.PI)) * (1 - u ** 2.6));
    for (let side = 0; side < sides; side++) {
      const a = side * 2 * Math.PI / sides;
      const vertex = center.clone()
        .addScaledVector(frames.normals[i], Math.cos(a) * width * taper)
        .addScaledVector(frames.binormals[i], Math.sin(a) * thickness * taper);
      vertices.push(vertex.x, vertex.y, vertex.z);
      const strand = 0.81 + 0.14 * Math.cos(a - 0.35) + 0.073 * Math.cos(3 * a + 0.8 - u * 1.4)
        + 0.075 * Math.sin(u * Math.PI);
      colors.push(strand * 1.07, strand, strand * 0.985);
      if (i === sections) continue;
      const a0 = i * sides + side;
      const a1 = i * sides + (side + 1) % sides;
      indices.push(a0, a1, a0 + sides, a1, a1 + sides, a0 + sides);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

const hairstyles = {
  sakura: {
    hair: 0x392b2e, strand: 0x5b3a42, ribbon: 0xca6882,
    anchor: [0.066, 1.46, -1],
    locks: [
      [[[0, 0, 0.032], [0.125, -0.085, -0.104], [0.185, -0.29, -0.183], [0.163, -0.54, -0.195], [0.22, -0.71, -0.16]], 0.098, 0.078],
      [[[0.035, 0.008, -0.018], [0.172, -0.12, -0.137], [0.237, -0.34, -0.17], [0.24, -0.54, -0.14], [0.28, -0.64, -0.105]], 0.072, 0.062],
      [[[-0.031, 0.007, -0.021], [0.078, -0.12, -0.162], [0.111, -0.31, -0.205], [0.095, -0.61, -0.165]], 0.063, 0.049],
    ],
  },
  shrine: {
    hair: 0x2d2b3b, strand: 0x4b435d, ribbon: 0xa64358,
    anchor: [0, 1.235, -1],
    locks: [
      [[[-0.060, 0.042, 0.060], [-0.134, -0.109, -0.036], [-0.158, -0.31, -0.105], [-0.156, -0.65, -0.15], [-0.11, -0.78, -0.16]], 0.098, 0.078],
      [[[0.058, 0.044, 0.057], [0.131, -0.105, -0.049], [0.164, -0.30, -0.097], [0.177, -0.58, -0.148], [0.14, -0.75, -0.133]], 0.098, 0.075],
      [[[0.01, 0.017, 0.067], [0.018, -0.13, -0.064], [0.021, -0.32, -0.098], [0.017, -0.55, -0.129]], 0.115, 0.068],
    ],
  },
};

function pleats(width, depth, height, start = 0, end = 1) {
  const positions = [], indices = [];
  const rings = 4, folds = 48;
  for (let ring = 0; ring <= rings; ring++) {
    const u = THREE.MathUtils.lerp(start, end, ring / rings);
    for (let i = 0; i < folds; i++) {
      const turn = i / folds * Math.PI * 2;
      const fold = (i % 4 === 0 ? 0.022 : i % 4 === 1 ? -0.009 : -0.002) * u;
      const flare = 0.86 + 0.14 * u;
      positions.push(Math.sin(turn) * (width * flare + fold), -height * u - fold * 0.19,
        Math.cos(turn) * (depth * flare + fold * 0.63));
      if (ring === rings) continue;
      const a = ring * folds + i;
      const b = ring * folds + (i + 1) % folds;
      indices.push(a, a + folds, b, b, a + folds, b + folds);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

export function addRunnerFeatures(model, head, chest, hips, profile, skinId) {
  const moving = [];
  const fit = (x, y, side) => findPaintedSurface(model, profile, skinId, x, y, side);
  function piece(parent, geometry, material, x, y, z, tilt = 0) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    mesh.rotation.z = tilt;
    parent.add(mesh);
  }

  const hairstyle = hairstyles[skinId];
  if (hairstyle) {
    const point = fit(...hairstyle.anchor);
    if (point) {
      const hair = new THREE.Group();
      hair.name = skinId === 'sakura' ? 'long-ponytail' : 'long-shrine-hair';
      hair.position.copy(point).sub(head.rest);
      // Long hair is anchored under the original hairline and articulated separately from the head.
      hair.position.z += 0.027;
      if (skinId === 'shrine') hair.position.y -= 0.145;
      const base = runnerPaint(hairstyle.hair);
      const strand = runnerPaint(hairstyle.strand);
      base.vertexColors = true;
      strand.vertexColors = true;
      for (const [i, [points, width, thickness]] of hairstyle.locks.entries()) {
        piece(hair, lockGeometry(points, width, thickness), i === 1 ? strand : base, 0, 0, 0);
      }
      const ribbonSide = skinId === 'sakura' ? 1 : -1;
      for (const [points, width, thickness] of hairstyle.locks.slice(0, 2)) {
        const lightCurve = points.map(([x, y, z]) => [x + width * ribbonSide * 0.34, y - 0.02, z - thickness * 0.78]);
        piece(hair, lockGeometry(lightCurve, width * 0.21, thickness * 0.20), strand, 0, 0, 0);
      }
      const ribbon = runnerPaint(hairstyle.ribbon);
      const knot = new THREE.SphereGeometry(0.055, 12, 8).scale(1.12, 0.65, 0.62);
      const py = skinId === 'sakura' ? -0.07 : -0.35;
      const pz = skinId === 'sakura' ? -0.13 : -0.19;
      const px = skinId === 'sakura' ? 0.09 : 0.01;
      piece(hair, knot, ribbon, px, py, pz);
      for (const s of [-1, 1]) {
        const fold = new THREE.SphereGeometry(0.071, 10, 7).scale(1, 0.54, 0.42);
        piece(hair, fold, ribbon, px + s * 0.062, py + 0.019, pz + 0.015, s * 0.32);
      }
      if (skinId === 'shrine') {
        const bell = runnerPaint(0xc2935b);
        const cap = new THREE.SphereGeometry(0.030, 11, 8).scale(1, 1.16, 0.94);
        piece(hair, cap, bell, px, py - 0.056, pz - 0.025);
      }
      head.bone.add(hair);
      moving.push({ group: hair, lift: 1, sway: skinId === 'sakura' ? 1 : 0.65 });
      for (const s of skinId === 'sakura' ? [-1, 1] : []) {
        const sideburn = fit(s * 0.233, 1.40, 1);
        if (!sideburn) continue;
        const local = sideburn.sub(head.rest);
        const curve = [[-s * 0.02, 0.053, -0.071], [s * 0.029, -0.12, -0.039],
          [s * 0.042, -0.242, -0.015], [s * 0.059, -0.34, -0.039]];
        piece(head.bone, lockGeometry(curve, 0.034, 0.030), base, local.x + s * 0.011, local.y, local.z - 0.013);
      }
    }
  }

  if (skinId === 'sakura') {
    const overlay = new THREE.Group();
    overlay.name = 'pleated-sakura-overskirt';
    overlay.position.set(0, 0.035, 0.023);
    const fabric = runnerPaint(0x754758);
    fabric.side = THREE.DoubleSide;
    const hem = runnerPaint(0xd5a2a1);
    hem.side = THREE.DoubleSide;
    const waistband = runnerPaint(0x956777);
    waistband.side = THREE.DoubleSide;
    piece(overlay, pleats(0.274, 0.218, 0.225), fabric, 0, 0, 0);
    piece(overlay, pleats(0.278, 0.224, 0.225, 0.89), hem, 0, 0, 0);
    piece(overlay, pleats(0.287, 0.238, 0.225, 0.02, 0.19), waistband, 0, 0.01, 0.005);
    hips.bone.add(overlay);
  }

  if (skinId === 'student') {
    const frame = runnerPaint(0x43495e);
    const rim = new THREE.TorusGeometry(0.058, 0.0065, 7, 30).scale(1.12, 0.88, 0.8);
    const lenses = [-1, 1].map((s) => fit(s * 0.137, 1.206, 1));
    if (lenses.every(Boolean)) {
      const front = Math.max(...lenses.map((point) => point.z)) + 0.026;
      for (const point of lenses) {
        point.z = front;
        point.sub(head.rest);
        piece(head.bone, rim.clone().rotateY(point.x > 0 ? 0.09 : -0.09), frame, point.x, point.y, point.z);
        const sign = Math.sign(point.x);
        const temple = new THREE.CatmullRomCurve3([
          point.clone().add(new THREE.Vector3(sign * 0.065, 0.011, 0)),
          point.clone().add(new THREE.Vector3(sign * 0.107, 0.018, -0.095)),
          point.clone().add(new THREE.Vector3(sign * 0.114, -0.01, -0.19)),
        ]);
        piece(head.bone, new THREE.TubeGeometry(temple, 11, 0.0065, 6, false), frame, 0, 0, 0);
      }
      piece(head.bone, new THREE.BoxGeometry(Math.abs(lenses[0].x - lenses[1].x) - 0.122, 0.011, 0.009),
        frame, (lenses[0].x + lenses[1].x) / 2, lenses[0].y + 0.01, lenses[0].z);
      rim.dispose();
    } else {
      rim.dispose();
      frame.dispose();
    }
  } else if (skinId === 'explorer') {
    const point = fit(0, 1.49, 1);
    if (point) {
      const local = point.sub(head.rest);
      const frame = runnerPaint(0x574d43);
      const brass = runnerPaint(0xa78759);
      const lens = runnerPaint(0x687d78);
      piece(head.bone, new THREE.BoxGeometry(0.28, 0.033, 0.052), frame, local.x, local.y, local.z + 0.019);
      for (const sign of [-1, 1]) {
        const x = local.x + sign * 0.081;
        piece(head.bone, new THREE.TorusGeometry(0.064, 0.0098, 8, 24).scale(1.20, 0.73, 0.9),
          brass, x, local.y, local.z + 0.054);
        piece(head.bone, new THREE.SphereGeometry(0.063, 14, 9).scale(1.1, 0.71, 0.20),
          lens, x, local.y, local.z + 0.049);
      }
    }
  } else if (skinId === 'traveler') {
    const point = fit(0, 0.926, 1);
    if (point) {
      const scarf = new THREE.Group();
      scarf.name = 'traveler-scarf';
      scarf.position.copy(point).sub(chest.rest);
      scarf.position.z += 0.045;
      const material = runnerPaint(0xa54332);
      piece(scarf, new THREE.SphereGeometry(0.12, 16, 9).scale(1.42, 0.49, 0.52), material, 0, 0.055, 0);
      const fold = [[0.02, 0.025, 0.015], [0.10, -0.082, 0.058], [0.14, -0.215, 0.036], [0.12, -0.353, -0.019]];
      piece(scarf, lockGeometry(fold, 0.057, 0.030), material, 0, 0, 0);
      chest.bone.add(scarf);
      moving.push({ group: scarf, lift: -0.4, sway: 0.8 });
    }
  } else if (skinId === 'blue-hoodie') {
    const point = fit(0.145, 1.238, 1);
    if (point) {
      const bandage = runnerPaint(0xeec8a1);
      const local = point.sub(head.rest);
      const tape = new THREE.BoxGeometry(0.070, 0.025, 0.008).rotateY(0.51);
      piece(head.bone, tape, bandage, local.x, local.y, local.z + 0.006, -0.24);
    }
  }
  return moving;
}
