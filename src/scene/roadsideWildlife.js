import * as THREE from 'three';
import { createSceneryBatch } from './sceneryGeometry.js';
import { contactShadow } from './paintedTextures.js';

const oval = new THREE.SphereGeometry(1, 12, 8);
const eyeGeometry = new THREE.SphereGeometry(0.024, 8, 6);
const capsule = new THREE.CapsuleGeometry(1, 1, 4, 8);

export function createWildlife() {
  const painted = (color) => new THREE.MeshLambertMaterial({ color });
  const m = {
    dark: painted(0x222532), fawn: painted(0xb58057), fawnLight: painted(0xe3b78b),
    fox: painted(0xc86739), foxDark: painted(0x533a42), pale: painted(0xefdaca),
    heron: painted(0x8a9da9), heronDark: painted(0x4a6375), beak: painted(0xd1a657),
    rabbit: painted(0xbfa9a1), pink: painted(0xca858c), hawk: painted(0x6a4f45),
    dove: painted(0x84929c), doveDark: painted(0x657584),
    butterfly: new THREE.MeshLambertMaterial({ color: 0xbc8fc1, emissive: 0x362535, emissiveIntensity: 0.49, side: THREE.DoubleSide }),
    koiIvory: painted(0xe7caa7), koiRust: painted(0xc6674e),
    wingRim: new THREE.MeshLambertMaterial({ color: 0x4b415c, side: THREE.DoubleSide }),
    groundShadow: new THREE.MeshBasicMaterial({ map: contactShadow(), transparent: true, opacity: 0.53, depthWrite: false }),
  };
  const templates = new Map();

  function ball(batch, mat, x, y, z, sx, sy, sz, tip = 0) {
    batch.add(mat, oval.clone().scale(sx, sy, sz).rotateX(tip), x, y, z);
  }

  function leg(batch, material, x, y, z, height, width) {
    batch.add(material, capsule.clone().scale(width, height * 0.333, width), x, y, z);
  }

  function eyes(batch, x, y, z, spread, size = 1) {
    for (const s of [-1, 1]) {
      batch.add(m.dark, eyeGeometry.clone().scale(size, size, size), x + s * spread, y, z);
      batch.add(m.pale, eyeGeometry.clone().scale(0.31 * size, 0.31 * size, 0.31 * size),
        x + s * spread + 0.006, y + 0.006, z + 0.016 * size);
    }
  }

  function doe() {
    const core = createSceneryBatch();
    ball(core, m.fawn, 0, 0.89, 0.01, 0.20, 0.25, 0.50, -0.13);
    ball(core, m.fawnLight, 0, 0.80, 0.01, 0.164, 0.13, 0.37);
    ball(core, m.fawn, 0, 1.04, 0.28, 0.118, 0.29, 0.14, -0.31);
    for (const side of [-1, 1]) {
      for (const z of [-0.25, 0.24]) {
        leg(core, m.fawn, 0.114 * side, 0.51, z, 0.48, 0.046);
        leg(core, m.fawnLight, 0.112 * side, 0.23, z + 0.038, 0.37, 0.034);
        ball(core, m.dark, 0.112 * side, 0.059, z + 0.06, 0.047, 0.053, 0.075);
      }
      for (const z of [-0.28, -0.16, -0.04]) {
        ball(core, m.pale, side * 0.185, 1.01 - (z + 0.15) * 0.1, z, 0.025, 0.033, 0.041);
      }
    }
    ball(core, m.fawnLight, 0, 0.96, -0.51, 0.060, 0.10, 0.10, -0.29);
    const root = core.finish('deer');
    const head = createSceneryBatch();
    ball(head, m.fawn, 0, 0.02, 0.08, 0.118, 0.14, 0.172, 0.28);
    ball(head, m.fawnLight, 0, -0.055, 0.19, 0.083, 0.059, 0.095);
    ball(head, m.dark, 0, -0.047, 0.265, 0.059, 0.037, 0.029);
    for (const side of [-1, 1]) {
      const shape = oval.clone().scale(0.065, 0.17, 0.043).rotateZ(-side * 0.74);
      head.add(m.fawn, shape, side * 0.115, 0.13, 0.005);
      head.add(m.pale, oval.clone().scale(0.045, 0.11, 0.025).rotateZ(-side * 0.73), side * 0.127, 0.15, 0.036);
    }
    eyes(head, 0, 0.047, 0.15, 0.088, 0.87);
    const moving = head.finish('wildlife-head');
    moving.position.set(0, 1.28, 0.36);
    root.add(moving);
    return root;
  }

  function fox() {
    const core = createSceneryBatch();
    ball(core, m.fox, 0, 0.40, 0.01, 0.15, 0.16, 0.33);
    ball(core, m.pale, 0, 0.33, 0.21, 0.123, 0.13, 0.153);
    for (const s of [-1, 1]) {
      for (const z of [-0.21, 0.22]) {
        leg(core, m.foxDark, s * 0.095, 0.147, z, 0.25, 0.042);
        ball(core, m.dark, s * 0.096, 0.046, z + 0.026, 0.049, 0.035, 0.064);
      }
    }
    const root = core.finish('fox');
    const head = createSceneryBatch();
    ball(head, m.fox, 0, 0.026, 0.045, 0.13, 0.12, 0.148);
    ball(head, m.pale, 0, -0.042, 0.109, 0.11, 0.061, 0.118, 0.31);
    ball(head, m.dark, 0, -0.037, 0.214, 0.050, 0.035, 0.035);
    for (const s of [-1, 1]) {
      head.add(m.fox, new THREE.ConeGeometry(0.066, 0.17, 4).rotateZ(-s * 0.16), s * 0.082, 0.149, 0.016);
      ball(head, m.foxDark, s * 0.084, 0.135, 0.052, 0.041, 0.047, 0.026);
    }
    eyes(head, 0, 0.017, 0.136, 0.072, 0.70);
    const moving = head.finish('wildlife-head');
    moving.position.set(0, 0.53, 0.22);
    const tail = createSceneryBatch();
    ball(tail, m.fox, 0.02, 0.048, -0.204, 0.109, 0.095, 0.259, 0.2);
    ball(tail, m.pale, 0.023, 0.076, -0.363, 0.085, 0.069, 0.135, 0.26);
    const plume = tail.finish('wildlife-tail');
    plume.position.set(0.019, 0.38, -0.23);
    root.add(moving, plume);
    return root;
  }

  function rabbit() {
    const parts = createSceneryBatch();
    ball(parts, m.rabbit, 0, 0.16, 0, 0.106, 0.126, 0.161);
    ball(parts, m.pale, 0, 0.18, -0.153, 0.065, 0.064, 0.058);
    ball(parts, m.pale, 0, 0.13, 0.051, 0.087, 0.079, 0.091);
    const root = parts.finish('rabbit');
    const head = createSceneryBatch();
    ball(head, m.rabbit, 0, 0.034, 0.019, 0.092, 0.096, 0.086);
    eyes(head, 0, 0.047, 0.070, 0.064, 0.67);
    ball(head, m.pink, 0, 0.016, 0.103, 0.025, 0.024, 0.018);
    for (const s of [-1, 1]) {
      head.add(m.rabbit, oval.clone().scale(0.034, 0.11, 0.030).rotateZ(-s * 0.15), s * 0.039, 0.167, 0.007);
      head.add(m.pink, oval.clone().scale(0.021, 0.083, 0.013).rotateZ(-s * 0.15), s * 0.043, 0.176, 0.029);
    }
    const moving = head.finish('wildlife-head');
    moving.position.set(0, 0.232, 0.085);
    root.add(moving);
    return root;
  }

  function heron() {
    const b = createSceneryBatch();
    for (const side of [-1, 1]) {
      b.beam(m.beak, [side * 0.07, 0.08, 0.016], [side * 0.09, 0.66, -0.02], 0.024);
      b.beam(m.beak, [side * 0.07, 0.058, -0.04], [side * 0.08, 0.048, 0.155], 0.023);
    }
    ball(b, m.heron, 0, 0.70, 0, 0.14, 0.17, 0.28, -0.08);
    for (const s of [-1, 1]) ball(b, m.heronDark, s * 0.10, 0.71, -0.01, 0.072, 0.125, 0.26, -0.09);
    b.beam(m.pale, [0, 0.72, 0.14], [0, 1.08, 0.185], 0.075);
    b.beam(m.pale, [0, 1.03, 0.185], [0, 1.26, 0.101], 0.059);
    const root = b.finish('heron');
    const head = createSceneryBatch();
    ball(head, m.pale, 0, 0.015, 0.035, 0.058, 0.064, 0.097);
    ball(head, m.heronDark, 0, 0.048, -0.02, 0.05, 0.017, 0.102, -0.22);
    head.add(m.beak, new THREE.ConeGeometry(0.031, 0.235, 5).rotateX(Math.PI / 2), 0, -0.005, 0.18);
    eyes(head, 0, 0.025, 0.08, 0.045, 0.5);
    const moving = head.finish('wildlife-head');
    moving.position.set(0, 1.26, 0.11);
    root.add(moving);
    return root;
  }

  function bird(raptor) {
    const core = createSceneryBatch();
    const body = raptor ? m.hawk : m.dove;
    const feather = raptor ? m.dark : m.doveDark;
    ball(core, body, 0, 0, 0, 0.12, 0.102, 0.24);
    ball(core, raptor ? m.pale : m.dove, 0, 0.052, 0.17, 0.075, 0.077, 0.094);
    eyes(core, 0, 0.072, 0.208, 0.059, 0.70);
    core.add(m.beak, new THREE.ConeGeometry(0.029, 0.082, 5).rotateX(Math.PI / 2), 0, 0.033, 0.263);
    ball(core, feather, 0, -0.021, -0.222, 0.105, 0.024, 0.145);
    const root = core.finish(raptor ? 'raptor' : 'dove');
    for (const side of [-1, 1]) {
      const wing = createSceneryBatch();
      wing.add(body, oval.clone().scale(0.29, 0.041, 0.157).rotateY(side * 0.19), side * 0.19, 0, -0.034);
      wing.add(feather, oval.clone().scale(0.33, 0.024, 0.089).rotateY(side * 0.30), side * 0.40, 0.004, -0.11);
      for (let i = 0; i < 3; i++) {
        wing.add(feather, oval.clone().scale(0.16, 0.017, 0.033).rotateY(side * (0.78 + i * 0.12)),
          side * (0.54 + i * 0.03), 0.005, -0.15 - i * 0.044);
      }
      const moving = wing.finish(side === -1 ? 'wildlife-wing-left' : 'wildlife-wing-right');
      moving.position.x = side * 0.075;
      root.add(moving);
    }
    return root;
  }

  function butterfly() {
    const core = createSceneryBatch();
    ball(core, m.dark, 0, 0, 0, 0.035, 0.038, 0.124);
    for (const side of [-1, 1]) {
      core.beam(m.dark, [0.004 * side, 0.015, 0.079], [0.051 * side, 0.073, 0.158], 0.012);
    }
    const root = core.finish('butterfly');
    for (const side of [-1, 1]) {
      const wing = createSceneryBatch();
      for (const [dx, z, sx, sz, tilt] of [[0.127, 0.058, 0.163, 0.134, 0.23], [0.112, -0.070, 0.125, 0.110, -0.11]]) {
        const outline = new THREE.CircleGeometry(1, 14).rotateX(-Math.PI / 2).scale(sx, 1, sz).rotateY(side * tilt);
        const enamel = new THREE.CircleGeometry(1, 14).rotateX(-Math.PI / 2).scale(sx * 0.83, 1, sz * 0.83).rotateY(side * tilt);
        wing.add(m.wingRim, outline, side * dx, 0, z);
        wing.add(m.butterfly, enamel, side * dx * 0.93, 0.007, z);
      }
      const moving = wing.finish(side === -1 ? 'wildlife-wing-left' : 'wildlife-wing-right');
      moving.position.x = side * 0.026;
      root.add(moving);
    }
    return root;
  }

  function koi() {
    const core = createSceneryBatch();
    ball(core, m.koiIvory, 0, 0, 0, 0.119, 0.092, 0.275);
    ball(core, m.koiRust, 0.0, 0.059, 0.091, 0.105, 0.039, 0.083, -0.1);
    ball(core, m.koiRust, 0.035, 0.057, -0.090, 0.078, 0.033, 0.12);
    ball(core, m.koiIvory, 0, -0.002, 0.19, 0.082, 0.056, 0.109);
    eyes(core, 0, 0.04, 0.245, 0.065, 0.58);
    for (const s of [-1, 1]) {
      core.add(m.koiIvory, oval.clone().scale(0.103, 0.023, 0.067).rotateY(s * 0.49), s * 0.118, -0.021, 0.073);
    }
    const root = core.finish('koi');
    const fins = createSceneryBatch();
    for (const s of [-1, 1]) {
      fins.add(m.koiRust, oval.clone().scale(0.073, 0.022, 0.16).rotateY(s * 0.31), s * 0.040, 0, -0.122);
    }
    root.add(fins.finish('wildlife-tail'));
    return root;
  }

  const builders = { deer: doe, fox, heron, rabbit, hawk: () => bird(true), dove: () => bird(false), butterfly, koi };
  const shadows = { deer: [0.69, 1.30], fox: [0.54, 1.06], rabbit: [0.38, 0.50], heron: [0.43, 0.55] };
  return function animal(kind, x, y, z, heading, size, phase) {
    if (!templates.has(kind)) {
      const shape = builders[kind]();
      if (shadows[kind]) {
        const shade = new THREE.Mesh(new THREE.PlaneGeometry(...shadows[kind]).rotateX(-Math.PI / 2), m.groundShadow);
        shade.name = 'wildlife-shadow';
        shape.add(shade);
      }
      templates.set(kind, shape);
    }
    const figure = templates.get(kind).clone();
    figure.position.set(x, y, z);
    figure.rotation.y = heading;
    figure.scale.setScalar(size);
    figure.userData.wildlife = { kind, x, y, z, heading, size, phase };
    return figure;
  };
}

export function bindWildlife(group) {
  const creatures = [];
  group.traverse((figure) => {
    const motion = figure.userData.wildlife;
    if (!motion) return;
    creatures.push({
      figure, motion, head: figure.getObjectByName('wildlife-head'), tail: figure.getObjectByName('wildlife-tail'),
      left: figure.getObjectByName('wildlife-wing-left'), right: figure.getObjectByName('wildlife-wing-right'),
      shade: figure.getObjectByName('wildlife-shadow'),
    });
  });
  return creatures;
}

export function animateWildlife(creatures, elapsed) {
  for (const { figure, motion, head, tail, left, right, shade } of creatures) {
    const { kind, x, y, z, heading, phase, size } = motion;
    const t = elapsed + phase;
    const slow = Math.sin(t * 0.93);
    if (head) {
      head.rotation.y = slow * (kind === 'heron' ? 0.42 : 0.28);
      head.rotation.x = 0.075 * Math.sin(t * 2.9) + (kind === 'deer' ? 0.32 * Math.max(0, Math.sin(t * 0.61)) ** 3 : 0);
    }
    if (tail) tail.rotation.y = Math.sin(t * 3.25) * 0.27;
    if (left && right) {
      const gliding = kind === 'hawk';
      const flitting = kind === 'butterfly';
      const beat = Math.sin(t * (gliding ? 4.1 : flitting ? 22.1 : 11.6)) * (gliding ? 0.33 : flitting ? 1.09 : 0.74);
      left.rotation.z = beat;
      right.rotation.z = -beat;
      figure.position.set(x + Math.sin(t * 0.67) * (gliding ? 2.5 : 0.65),
        y + Math.cos(t * 1.53) * (gliding ? 0.72 : 0.29), z + Math.cos(t * 0.63) * (flitting ? 0.72 : 2.1));
      figure.rotation.y = heading + slow * 0.63;
    } else if (kind === 'koi') {
      const u = t * 0.67;
      const vx = Math.cos(u) * 0.63;
      const vz = -Math.sin(u) * 1.06;
      figure.position.set(x + Math.sin(u) * 0.63, y + Math.sin(t * 2.1) * 0.012, z + Math.cos(u) * 1.06);
      figure.rotation.y = Math.atan2(vx, vz);
    } else if (kind === 'rabbit') {
      const hop = Math.max(0, Math.sin(t * 1.75)) ** 4;
      figure.position.y = y + hop * 0.18 * size;
      figure.position.z = z + 0.22 * slow;
      if (shade) shade.position.y = -hop * 0.18;
    }
  }
}
