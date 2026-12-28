import * as THREE from 'three';
import { TAU, cloth, ellipse, group, loft, oval, part, strand, surface, thread } from './runnerSculpt.js';
import atlasUrl from '../assets/runner-face-atlas.jpg?inline';

const atlasReady = { value: 0 };
const atlas = new THREE.TextureLoader().load(atlasUrl, () => { atlasReady.value = 1; });
atlas.colorSpace = THREE.SRGBColorSpace;
atlas.anisotropy = 4;

// Landmark positions in the painted sheet. Each row maps the rest mesh face to the atlas.
const FACE_GUIDES = {
  student: [227, 1050, 116, 176, 203, 271, 305, 365],
  sakura: [671, 1055, 117, 176, 209, 267, 301, 363],
  explorer: [1113, 1010, 120, 166, 197, 253, 292, 367],
  traveler: [1559, 1120, 119, 170, 199, 269, 301, 366],
  shrine: [227, 1085, 553, 618, 649, 717, 754, 810],
  oni: [671, 1090, 554, 603, 632, 701, 738, 806],
  'blue-hoodie': [1112, 1080, 554, 610, 638, 701, 736, 805],
};

const FACES = {
  student: { skin: 0xda9d79, hair: 0x29232c, width: 1.02, jaw: 1.06, length: 0.98, spread: 0.051, crop: 'swept' },
  sakura: { skin: 0xe1a285, hair: 0x3a252b, width: 0.97, jaw: 0.84, length: 1.02, spread: 0.052, crop: 'pony' },
  explorer: { skin: 0xb9714a, hair: 0x342820, width: 1.06, jaw: 1.20, length: 0.98, spread: 0.058, crop: 'short' },
  traveler: { skin: 0xc88864, hair: 0x52332d, width: 0.91, jaw: 0.91, length: 1.13, spread: 0.046, crop: 'parted' },
  shrine: { skin: 0xe0a88d, hair: 0x2c2838, width: 0.91, jaw: 0.87, length: 1.05, spread: 0.048, crop: 'long' },
  oni: { skin: 0xce8d70, hair: 0x271d2b, width: 1.06, jaw: 1.17, length: 1.01, spread: 0.053, crop: 'crest' },
  'blue-hoodie': { skin: 0xd1926c, hair: 0x5d3627, width: 1, jaw: 1.02, length: 0.99, spread: 0.052, crop: 'curl' },
};

// Sculpted from chin through mandible, cheek, brow, and crown.
const SKULL = [
  [-0.153, 0.001, 0.003, 0.032], [-0.143, 0.044, 0.048, 0.032],
  [-0.123, 0.073, 0.075, 0.021], [-0.096, 0.094, 0.093, 0.013],
  [-0.065, 0.111, 0.105, 0.008], [-0.030, 0.125, 0.113, 0.001],
  [0.011, 0.127, 0.118, -0.004], [0.050, 0.124, 0.119, -0.008],
  [0.090, 0.119, 0.112, -0.011], [0.124, 0.104, 0.100, -0.011],
  [0.151, 0.076, 0.080, -0.010], [0.171, 0.042, 0.054, -0.013],
  [0.178, 0.001, 0.002, -0.013],
];

function skullPoint(face, height, angle) {
  const detected = SKULL.findIndex(([y], index) => index > 0 && height <= y);
  const interval = detected < 0 ? SKULL.length - 2 : detected - 1;
  const before = SKULL[Math.max(0, interval - 1)];
  const [low, ...a] = SKULL[interval];
  const [high, ...b] = SKULL[interval + 1];
  const after = SKULL[Math.min(SKULL.length - 1, interval + 2)];
  const t = THREE.MathUtils.clamp((height - low) / (high - low), 0, 1);
  const [width, depth, offset] = a.map((value, index) => {
    const next = b[index];
    const startSlope = (next - before[index + 1]) * (high - low) / (high - before[0]);
    const endSlope = (after[index + 1] - value) * (high - low) / (after[0] - low);
    return value + t * (startSlope + t * (3 * (next - value) - 2 * startSlope - endSlope + t * (2 * (value - next) + startSlope + endSlope)));
  });
  const s = Math.sin(angle);
  const c = Math.cos(angle);
  const jaw = 1 + (face.jaw - 1) * (1 - THREE.MathUtils.smoothstep(height, -0.115, -0.023));
  const x = s * width * face.width * jaw;
  let z = offset + depth * c;
  if (c > 0) {
    z += 0.010 * s * s * c;
    const noseSize = { short: 1.18, long: 0.83, parted: 1.15, pony: 0.89 }[face.crop] ?? 1;
    const nose = 0.027 * noseSize * Math.exp(-((x / (0.020 * noseSize)) ** 2) - (((height + 0.036) / 0.019) ** 2));
    const alar = 0.008 * Math.exp(-(((Math.abs(x) - 0.016) / 0.009) ** 2) - (((height + 0.046) / 0.009) ** 2));
    const bridge = 0.015 * noseSize * Math.exp(-((x / 0.015) ** 2) - (((height - 0.002) / (face.crop === 'parted' ? 0.050 : 0.035)) ** 2));
    const sockets = 0.006 * Math.exp(-(((Math.abs(x) - face.spread) / 0.024) ** 2) - (((height - 0.015) / 0.017) ** 2));
    const lip = 0.0045 * Math.exp(-((x / 0.026) ** 2) - (((height + 0.089) / 0.014) ** 2));
    z += (nose + alar + bridge + lip - sockets) * c;
  }
  return [x, height * face.length, z];
}

function paintedSkin(id, face) {
  const material = cloth(face.skin, { finish: 'skin', roughness: 0.82 });
  const compileLighting = material.onBeforeCompile;
  const [center, xScale, hairline, brow, eye, nose, mouth, chin] = FACE_GUIDES[id];
  material.customProgramCacheKey = () => 'runner:portrait-paint';
  material.onBeforeCompile = shader => {
    compileLighting(shader);
    shader.uniforms.portraitAtlas = { value: atlas };
    shader.uniforms.portraitReady = atlasReady;
    shader.uniforms.portraitColumns = { value: new THREE.Vector2(center, xScale) };
    shader.uniforms.portraitUpper = { value: new THREE.Vector3(hairline, brow, eye) };
    shader.uniforms.portraitLower = { value: new THREE.Vector3(nose, mouth, chin) };
    shader.vertexShader = 'varying vec3 facePosition;\n' + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nfacePosition = position;');
    shader.fragmentShader = `
      uniform sampler2D portraitAtlas;
      uniform float portraitReady;
      uniform vec2 portraitColumns;
      uniform vec3 portraitUpper;
      uniform vec3 portraitLower;
      varying vec3 facePosition;
    ` + shader.fragmentShader.replace('#include <color_fragment>', `
      #include <color_fragment>
      float faceY = facePosition.y;
      float pixelY = portraitUpper.x
        + (portraitUpper.y - portraitUpper.x) * clamp((0.115 - faceY) / 0.068, 0.0, 1.0)
        + (portraitUpper.z - portraitUpper.y) * clamp((0.047 - faceY) / 0.033, 0.0, 1.0)
        + (portraitLower.x - portraitUpper.z) * clamp((0.014 - faceY) / 0.055, 0.0, 1.0)
        + (portraitLower.y - portraitLower.x) * clamp((-0.041 - faceY) / 0.046, 0.0, 1.0)
        + (portraitLower.z - portraitLower.y) * clamp((-0.087 - faceY) / 0.065, 0.0, 1.0);
      float pixelX = portraitColumns.x + facePosition.x * portraitColumns.y;
      vec3 pigment = texture2D(portraitAtlas, vec2(pixelX / 1774.0, 1.0 - pixelY / 887.0)).rgb;
      float centerWidth = mix(0.044, 0.079, smoothstep(-0.155, -0.055, faceY));
      centerWidth += 0.011 * (1.0 - smoothstep(0.022, 0.051, abs(faceY - 0.019)));
      centerWidth -= 0.028 * smoothstep(0.037, 0.107, faceY);
      float edge = 1.0 - smoothstep(centerWidth - 0.018, centerWidth + 0.007, abs(facePosition.x));
      float vertical = smoothstep(-0.156, -0.124, faceY) * (1.0 - smoothstep(0.081, 0.119, faceY));
      float projection = smoothstep(0.039, 0.084, facePosition.z);
      float coverage = edge * vertical * projection;
      diffuseColor.rgb = mix(diffuseColor.rgb, pigment * vec3(1.08, 1.06, 1.04), portraitReady * coverage * (0.71 + 0.29 * coverage));
    `);
  };
  return material;
}
function scalp(parent, face, material) {
  const { crop } = face;
  const flowDirection = { swept: 1.01, parted: -0.86, pony: -0.70, crest: 0.42, curl: 0.48, long: -0.26, short: 0.22 }[crop];
  const crown = { swept: 0.029, parted: 0.024, pony: 0.014, crest: 0.034, curl: 0.030, long: 0.013, short: 0.010 }[crop];
  const waveCount = { short: 19, swept: 10, parted: 12, pony: 14, long: 18, curl: 12, crest: 8 }[crop];
  const geometry = surface(39, 108, (row, angle) => {
    const f = row / 38;
    const front = THREE.MathUtils.smoothstep(Math.cos(angle), -0.28, 0.84);
    const temple = 0.033 * Math.exp(-(((Math.abs(Math.sin(angle)) - 0.86) / 0.19) ** 2)) * Math.max(0, Math.cos(angle));
    const wave = crop === 'long' ? 0.034 * Math.exp(-((Math.sin(angle) / 0.49) ** 2)) - 0.009 * Math.cos(angle * 2) :
      0.023 * Math.sin(angle * 2 + flowDirection * 1.8) + 0.005 * Math.sin(angle * 8);
    const nape = crop === 'short' ? -0.065 : crop === 'swept' || crop === 'curl' ? -0.078 : -0.098;
    const edge = nape + front * (0.080 - nape) + front * wave + temple;
    const height = THREE.MathUtils.lerp(edge, 0.1778, f);
    const [x, y, z] = skullPoint(face, height, angle);
    const flow = angle + Math.sin(f * 1.9) * flowDirection;
    const ridges = Math.cos(flow * waveCount + (crop === 'curl' ? Math.cos(f * 14 + angle * 3) * 0.64 : 0.28));
    const grooves = Math.cos(flow * (2 * waveCount) + f * 2) * 0.23;
    const mass = (crown + 0.030 * front) * Math.sin(f * 2.57) * (0.50 + 0.50 * Math.cos(flow - 0.21) ** 2);
    const body = (0.009 + mass + ridges * (crop === 'curl' ? 0.0047 : 0.0034) + grooves * 0.004) * (1 - f ** 12);
    const lift = crown * f + 0.010 * ridges * Math.sin(f * Math.PI) * (crop === 'curl' ? 1.0 : 0.44);
    const swept = crop === 'swept' ? 0.026 * f : crop === 'crest' ? -0.017 * f : 0;
    const shade = 0.78 + 0.12 * front + f * 0.12 + ridges * 0.077 + grooves * 0.07;
    const glint = Math.max(0, ridges) * Math.sin(f * Math.PI);
    const color = crop === 'crest' ? [shade + glint * 0.31, shade - glint * 0.06, shade - glint * 0.05]
      : crop === 'long' ? [shade - glint * 0.02, shade + glint * 0.02, shade + glint * 0.18] : shade;
    return [x + Math.sin(angle) * body + swept, y + lift - 0.002 * (1 - f), z + Math.cos(angle) * body, color];
  });
  part(parent, geometry, material);
}

function sweepLocks(head, face, material) {
  const { crop } = face;
  if (crop === 'long') {
    for (const sign of [-1, 1]) {
      strand(head, material, [[sign * 0.011, 0.175, 0.034], [sign * 0.047, 0.158, 0.091], [sign * 0.092, 0.119, 0.103],
        [sign * 0.106, 0.040, 0.049], [sign * 0.120, -0.119, 0.043], [sign * 0.101, -0.233 - 0.031 * sign, 0.044]],
      [0.010, 0.014, 0.018, 0.018, 0.012, 0.001], [0.010, 0.010, 0.012, 0.012, 0.009, 0.001], sign * 0.44);
    }
    return;
  }
  if (crop === 'short' || crop === 'swept' || crop === 'crest') return;
  if (crop === 'pony') {
    strand(head, material, [[-0.047, 0.172, 0.085], [-0.094, 0.137, 0.093], [-0.126, 0.044, 0.069], [-0.135, -0.066, 0.052]],
      [0.015, 0.035, 0.019, 0.002], [0.012, 0.018, 0.012, 0.001], -0.32);
    return;
  }
  const dir = crop === 'parted' ? -1 : 1;
  const curl = crop === 'curl';
  const count = curl ? 5 : 3;
  for (let i = 0; i < count; i++) {
    const x = (i - (count - 1) / 2) * (curl ? 0.033 : 0.045);
    const arc = 0.013 * Math.cos(i - 1);
    const flick = curl ? (i % 2 ? -0.034 : 0.023) : 0.044 * dir;
    strand(head, material, [[x - flick * 0.52, 0.164 + arc, -0.041], [x + flick * 0.21, 0.191 + arc, 0.028],
      [x + flick * 0.76, 0.155 + arc, 0.107], [x + flick, 0.098 + arc, 0.122 - Math.abs(x + flick) * 0.20]],
    [0.010, curl ? 0.023 : 0.027, curl ? 0.021 : 0.023, 0.001], [0.008, 0.011, 0.011, 0.001], flick * 8);
  }
}

function longHair(head, id, material, accent, accessories) {
  if (id === 'sakura') {
    // The gathered hair, tie and moving ponytail share a single attachment point.
    const pivot = group(head, 0.066, 0.117, -0.109, 'runner-ponytail');
    oval(head, material, 0.061, 0.106, -0.098, 0.051, 0.056, 0.049);
    oval(pivot, accent, 0, 0.012, -0.022, 0.045, 0.040, 0.027);
    for (let i = 0; i < 5; i++) {
      const offset = (i - 2) * 0.018;
      strand(pivot, material, [[offset * 0.50, 0.016, -0.019], [0.047 + offset, -0.047, -0.088 - 0.022 * Math.cos(i)],
        [0.058 + offset, -0.212, -0.074 - 0.016 * Math.cos(i)], [0.078 + offset * 0.72, -0.390 - (2 - Math.abs(i - 2)) * 0.035, -0.092]],
      [0.026, 0.045, 0.031, 0.001], [0.022, 0.042, 0.023, 0.001], offset * 6);
    }
    const petal = cloth(0xf6aeb5);
    const stamens = cloth(0xf8c675);
    for (const [x, y, z, size] of [[-0.098, 0.115, 0.102, 1], [-0.120, 0.143, 0.077, 0.74], [-0.078, 0.147, 0.108, 0.62]]) {
      const flower = group(head, x, y, z);
      flower.scale.setScalar(size);
      for (let i = 0; i < 5; i++) {
        const angle = i * TAU / 5;
        const piece = oval(flower, petal, Math.sin(angle) * 0.015, Math.cos(angle) * 0.015, 0, 0.010, 0.016, 0.006);
        piece.rotation.z = -angle;
      }
      oval(flower, stamens, 0, 0, 0.007, 0.007, 0.007, 0.004);
    }
    accessories.push({ joint: pivot, motion: 0.84 });
    return;
  }
  const pivot = group(head, 0, -0.018, -0.077, 'runner-long-hair');
  part(pivot, surface(45, 88, (row, angle) => {
    const t = row / 44;
    const sx = Math.sin(angle);
    const sz = Math.cos(angle);
    const ridge = Math.cos(angle * 18 + t * 1.8 + 0.32 * Math.sin(t * 8));
    const broad = Math.sin(Math.PI * t ** 0.57);
    const width = 0.066 * t + 0.083 * broad + 0.039 * (1 - t ** 0.30);
    const depth = (0.011 + 0.033 * broad + 0.004 * ridge) * Math.sin(Math.PI * (0.1 + t * 0.87));
    const x = sx * width + 0.010 * Math.sin(t * 3.8) * (1 - t);
    const hem = (0.055 * Math.abs(sx) + 0.008 * Math.cos(angle * 9)) * (1 - t) ** 7;
    const y = -0.508 + 0.623 * t + hem;
    const z = -0.107 + 0.091 * t ** 2.3 + sx * sx * (0.022 + t * 0.018) + sz * depth;
    return [x, y, z, 0.78 + 0.17 * t + ridge * 0.095 + (1 - sz) * 0.025];
  }), material);
  const ribbon = group(pivot, 0, -0.18, -0.142);
  for (const sign of [-1, 1]) {
    strand(ribbon, accent, [[0, 0, 0], [sign * 0.069, 0.027, -0.010], [sign * 0.086, 0.015, 0.001], [sign * 0.042, -0.005, 0.011]],
      [0.007, 0.025, 0.019, 0.003], [0.006, 0.009, 0.006, 0.001]);
    strand(ribbon, accent, [[sign * 0.013, 0, -0.010], [sign * 0.031, -0.056, -0.020], [sign * 0.057, -0.139, -0.041]],
      [0.012, 0.018, 0.001], [0.004, 0.006, 0.001]);
  }
  oval(ribbon, cloth(0xd5ae72), 0, -0.003, -0.012, 0.018, 0.016, 0.009);
  accessories.push({ joint: pivot, motion: 0.55 });
}

function headwear(head, id, palette) {
  if (id === 'student') {
    const frame = cloth(0x8a643d, { metalness: 0.28, roughness: 0.46 });
    const lens = cloth(0x84afad, { transparent: true, opacity: 0.085, depthWrite: false, roughness: 0.16 });
    for (const sign of [-1, 1]) {
      const glasses = group(head, sign * 0.054, 0.015, 0.118);
      glasses.rotation.y = sign * 0.19;
      ellipse(glasses, frame, 0.034, 0.023, 0.073, 0, 0, 0);
      oval(glasses, lens, 0, 0, -0.001, 0.033, 0.022, 0.0015);
      thread(head, frame, [[sign * 0.087, 0.017, 0.114], [sign * 0.113, 0.028, 0.083], [sign * 0.129, 0.018, 0.011]], 0.0026);
    }
    thread(head, frame, [[-0.020, 0.019, 0.125], [0, 0.027, 0.132], [0.020, 0.019, 0.125]], 0.0022);
  }
  if (id === 'explorer') {
    const hat = group(head, 0, 0.139, -0.014);
    hat.rotation.z = -0.10;
    hat.rotation.x = 0.16;
    const felt = cloth(0x9c8151, { vertexColors: true });
    const edge = cloth(0x574835);
    loft(hat, felt, [[-0.014, 0.154, 0.150], [-0.013, 0.191, 0.169], [-0.003, 0.194, 0.172], [0.007, 0.145, 0.139], [0.028, 0.140, 0.134], [0.073, 0.123, 0.109], [0.091, 0.082, 0.075], [0.094, 0.001, 0.001]]);
    loft(hat, edge, [[0.012, 0.147, 0.137], [0.025, 0.145, 0.136], [0.042, 0.138, 0.131]]);
    const bronze = cloth(0xc59c5d, { metalness: 0.24 });
    const glass = cloth(0x52645b, { roughness: 0.36 });
    for (const sign of [-1, 1]) {
      const goggle = group(hat, sign * 0.044, 0.045, 0.126);
      goggle.rotation.y = sign * 0.29;
      ellipse(goggle, bronze, 0.033, 0.024, 0.17, 0, 0, 0);
      oval(goggle, glass, 0, 0, 0.002, 0.030, 0.022, 0.010);
    }
  }
  if (id === 'oni') {
    const horn = cloth(0xa33846, { vertexColors: true });
    const base = cloth(0x63303b);
    for (const sign of [-1, 1]) {
      oval(head, base, sign * 0.088, 0.144, 0.054, 0.033, 0.026, 0.028);
      strand(head, horn, [[sign * 0.085, 0.153, 0.054], [sign * 0.105, 0.196, 0.065], [sign * 0.108, 0.230, 0.060], [sign * 0.096, 0.253, 0.047]],
        [0.029, 0.023, 0.014, 0.001], [0.026, 0.019, 0.011, 0.001]);
    }
  }
  if (id === 'shrine') {
    for (const sign of [-1, 1]) {
      const pin = group(head, sign * 0.130, 0.025, -0.003);
      pin.rotation.y = sign * 0.64;
      for (let i = 0; i < 4; i++) {
        const angle = i * TAU * 0.25 + Math.PI * 0.25;
        const loop = ellipse(pin, i % 2 ? palette.metal : palette.accent, 0.010, 0.018, 0.22,
          Math.sin(angle) * 0.016, Math.cos(angle) * 0.016, 0);
        loop.rotation.z = -angle;
      }
      oval(pin, palette.metal, 0, 0, 0.008, 0.009, 0.009, 0.005);
      thread(pin, palette.light, [[0, -0.012, 0.004], [sign * 0.006, -0.048, 0.013], [sign * 0.012, -0.088, 0.025]], 0.0029);
      strand(pin, palette.accent, [[sign * 0.012, -0.080, 0.025], [sign * 0.012, -0.107, 0.031],
        [sign * 0.017, -0.123, 0.036]], [0.004, 0.008, 0.006], [0.004, 0.006, 0.001]);
    }
  }
}

export function addRunnerHead(pivot, id, palette, accessories) {
  const face = FACES[id];
  const head = group(pivot, 0, 0.142, 0.003, 'runner-face');
  const skin = cloth(face.skin, { finish: 'skin' });
  const shadedEar = cloth(new THREE.Color(face.skin).lerp(new THREE.Color(0x9f5148), 0.38));
  const hair = cloth(face.hair, { vertexColors: true, roughness: 0.57, finish: 'hair' });
  part(head, surface(56, 64, (row, angle) => skullPoint(face, -0.153 + 0.331 * row / 55, angle)), paintedSkin(id, face));
  for (const sign of [-1, 1]) {
    const ear = group(head, sign * 0.120 * face.width, -0.033, 0.002);
    ear.rotation.z = -sign * 0.16;
    ear.rotation.y = -sign * 0.34;
    oval(ear, skin, 0, 0, 0, 0.024, 0.036, 0.018);
    oval(ear, shadedEar, sign * 0.004, -0.002, 0.014, 0.013, 0.021, 0.006);
    oval(ear, skin, -sign * 0.001, -0.014, 0.016, 0.010, 0.010, 0.006);
  }
  scalp(head, face, hair);
  sweepLocks(head, face, hair);
  if (['sakura', 'shrine'].includes(id)) longHair(head, id, hair, palette.accent, accessories);
  headwear(head, id, palette);
  return skin;
}
