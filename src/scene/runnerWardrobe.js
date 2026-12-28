import * as THREE from 'three';
import { TAU, cloth, dyeColor, group, jointLoft, loft, oval, strand, thread } from './runnerSculpt.js';

const DESIGNS = {
  student: [0x323c5d, 0x313959, 0x36384d, 0xb76748, 0xf0ce92, 0xcfbaa1],
  sakura: [0xc57488, 0xeacbb3, 0x563649, 0xe591a2, 0xf4c991, 0xe1c7b1],
  explorer: [0x686e4c, 0xd8c3a1, 0x635844, 0xbd8350, 0xe9c183, 0x775748],
  traveler: [0xd29755, 0xb47944, 0x42475a, 0x9f4838, 0xecc58c, 0x7a5842],
  shrine: [0xeed9be, 0xe7cdb4, 0xa13e45, 0x983847, 0xd4a16a, 0xe5cbad],
  oni: [0x493042, 0x642d45, 0x392e3f, 0x944056, 0xe3af72, 0x693844],
  'blue-hoodie': [0x4266a1, 0x405c95, 0x383947, 0x819bc5, 0xe4c78e, 0x6995b8],
};

const SLEEVE_DYE = {
  student: `float stripe = 1.0 - smoothstep(0.012, 0.018, abs(fabricPosition.z - 0.012));
    stripe *= smoothstep(0.019, 0.041, abs(fabricPosition.x));
    diffuseColor.rgb = mix(diffuseColor.rgb, ${dyeColor(0xe5c7a1)}, stripe * 0.93);`,
  explorer: `float cuffEdge = smoothstep(-0.198, -0.175, fabricPosition.y);
    diffuseColor.rgb = mix(${dyeColor(0xb9714a)}, diffuseColor.rgb, cuffEdge);
    diffuseColor.rgb *= 0.89 + 0.11 * smoothstep(0.007, 0.023, abs(fabricPosition.y + 0.156));`,
  traveler: `float elbowPanel = (1.0 - smoothstep(0.074, 0.096, abs(fabricPosition.y + 0.267))) * (1.0 - smoothstep(-0.049, -0.016, fabricPosition.z));
    diffuseColor.rgb = mix(diffuseColor.rgb, ${dyeColor(0x8d523f)}, elbowPanel * 0.7);`,
  shrine: `float edgeBand = (1.0 - smoothstep(0.007, 0.013, abs(fabricPosition.y + 0.480))) * smoothstep(0.015, 0.04, abs(fabricPosition.z));
    diffuseColor.rgb = mix(diffuseColor.rgb, ${dyeColor(0xa44a52)}, edgeBand * 0.78);`,
  'blue-hoodie': `float dyeCoordinate = fabricPosition.y - 0.91 * abs(fabricPosition.z);
    float chevron = 1.0 - smoothstep(0.012, 0.019, min(abs(dyeCoordinate + 0.193), abs(dyeCoordinate + 0.260)));
    diffuseColor.rgb = mix(diffuseColor.rgb, ${dyeColor(0xc9c9c9)}, chevron * smoothstep(0.012, 0.045, abs(fabricPosition.x)));`,
};

const LEG_DYE = {
  student: `float tape = (1.0 - smoothstep(0.012, 0.019, abs(fabricPosition.z - 0.005))) * smoothstep(0.036, 0.056, abs(fabricPosition.x));
    diffuseColor.rgb = mix(diffuseColor.rgb, ${dyeColor(0xbca17f)}, tape * 0.64);`,
  shrine: `float wave = (1.0 - smoothstep(0.010, 0.018, abs(fabricPosition.y + 0.827))) * (0.69 + 0.31 * sin(fabricPosition.x * 88.0));
    diffuseColor.rgb = mix(diffuseColor.rgb, ${dyeColor(0xc56758)}, wave);`,
  traveler: `float kneeFade = (1.0 - smoothstep(0.037, 0.11, abs(fabricPosition.y + 0.44))) * smoothstep(0.018, 0.069, fabricPosition.z);
    diffuseColor.rgb = mix(diffuseColor.rgb, ${dyeColor(0x6b6272)}, kneeFade * 0.52);`,
};

export function runnerPalette(id) {
  const [jacket, sleeve, pants, accent, metal, shoe] = DESIGNS[id];
  const shaded = color => cloth(color, { vertexColors: true });
  const fabric = color => cloth(color, { vertexColors: true, woven: true });
  return {
    jacket: fabric(jacket), sleeve: cloth(sleeve, { vertexColors: true, woven: true, dye: SLEEVE_DYE[id] }),
    pants: cloth(pants, { vertexColors: true, woven: true, dye: LEG_DYE[id] }), accent: fabric(accent),
    metal: cloth(metal, { metalness: 0.14 }), shoe: shaded(shoe),
    piping: cloth(new THREE.Color(jacket).lerp(new THREE.Color(0x292632), 0.36)),
    light: cloth(0xe6cfad), rubber: shaded(0xd1be9e), dark: shaded(0x383039),
  };
}

function patch(parent, material, x, y, z, width, height, depth) {
  return loft(parent, material, [[-height, width * 0.61, depth * 0.48, 0, 0.64],
    [-height * 0.84, width * 0.93, depth * 0.95, 0, 0.84], [-height * 0.58, width, depth],
    [height * 0.69, width, depth], [height * 0.93, width * 0.91, depth * 0.92],
    [height, width * 0.65, depth * 0.42]], x, y, z, 0.48, 24);
}

function crest(parent, palette, x, y, z, motif) {
  const emblem = group(parent, x, y, z, 'runner-outfit-detail');
  const rays = motif === 'flower' ? 5 : 4;
  for (let i = 0; i < rays; i++) {
    const angle = TAU * i / rays;
    const ray = oval(emblem, palette.metal, Math.sin(angle) * 0.019, Math.cos(angle) * 0.019, 0, 0.008, 0.018, 0.004);
    ray.rotation.z = -angle;
  }
  oval(emblem, palette.light, 0, 0, 0.003, 0.008, 0.008, 0.004);
}

function openCollar(chest, palette, wide, tall) {
  const spread = wide ? 0.110 : 0.085;
  loft(chest, palette.light, [[0.341, 0.007, 0.022, 0.119], [0.371, 0.026, 0.024, 0.116],
    [0.429, 0.047, 0.020, 0.096], [0.481, 0.067, 0.017, 0.070], [0.514, 0.057, 0.013, 0.062]], 0, 0, 0, 0.68, 24);
  for (const sign of [-1, 1]) {
    strand(chest, palette.jacket, [[sign * 0.056, 0.510 + tall, -0.044], [sign * 0.077, 0.533 + tall, 0.042],
      [sign * spread, 0.479, 0.085], [sign * 0.047, 0.418, 0.128], [sign * 0.007, 0.343, 0.142]],
    [0.016, 0.035, 0.034, 0.023, 0.003], [0.010, 0.018, 0.013, 0.010, 0.002], sign * 0.36);
    thread(chest, palette.piping, [[sign * 0.070, 0.530 + tall, 0.046], [sign * 0.083, 0.478, 0.104],
      [sign * 0.044, 0.408, 0.141]], 0.0025);
  }
}

function messenger(chest, palette, shoulder, accessories) {
  const leather = cloth(0x9a563e, { vertexColors: true, woven: true });
  const flap = cloth(0xbf7d55, { vertexColors: true, woven: true });
  const strap = cloth(0xa66f4f, { vertexColors: true });
  const bag = group(chest, -0.129, 0.085, -0.124, 'runner-messenger');
  bag.rotation.z = -0.19;
  patch(bag, leather, 0, 0.002, -0.043, 0.126, 0.104, 0.067);
  patch(bag, flap, 0, 0.042, -0.104, 0.122, 0.060, 0.018);
  thread(bag, palette.light, [[-0.092, 0.052, -0.120], [-0.060, 0.014, -0.125], [0.048, 0.014, -0.125], [0.093, 0.052, -0.120]], 0.0024);
  for (const sign of [-1, 1]) patch(bag, palette.metal, sign * 0.048, -0.020, -0.118, 0.010, 0.013, 0.006);
  strand(chest, strap, [[-0.151, 0.115, -0.180], [-0.038, 0.225, -0.142], [0.077, 0.354, -0.131],
    [shoulder * 0.67, 0.457, -0.095], [shoulder * 0.67, 0.490, 0.017], [0.104, 0.399, 0.119],
    [0.021, 0.277, 0.151], [-0.078, 0.141, 0.126], [-0.145, 0.043, 0.057]],
  [0.013, 0.019, 0.020, 0.019, 0.018, 0.016, 0.019, 0.018, 0.009], [0.010, 0.009, 0.007, 0.007, 0.008, 0.010, 0.007, 0.008, 0.003]);
  const clasp = patch(chest, palette.metal, 0.065, 0.339, 0.142, 0.023, 0.018, 0.008);
  clasp.rotation.z = -0.53;
  accessories.push({ joint: bag, motion: 0.36, restRoll: -0.19 });
}

function backpack(chest, palette, id, shoulder) {
  const pack = group(chest, 0, 0.255, -0.141, 'runner-backpack');
  const canvas = cloth(id === 'sakura' ? 0x713b51 : 0x515641, { vertexColors: true, woven: true });
  patch(pack, canvas, 0, 0.003, -0.060, id === 'explorer' ? 0.150 : 0.125, 0.183, 0.076);
  patch(pack, id === 'explorer' ? palette.accent : palette.piping, 0, -0.059, -0.126, 0.092, 0.069, 0.018);
  thread(pack, palette.light, [[-0.068, 0.12, -0.110], [0, 0.137, -0.129], [0.068, 0.12, -0.110]], 0.0036);
  const badge = group(pack, 0.041, 0.040, -0.138);
  badge.rotation.y = Math.PI;
  crest(badge, palette, 0, 0, 0, id === 'sakura' ? 'flower' : 'compass');
  if (id === 'explorer') {
    const bedroll = group(pack, 0, 0.154, -0.073);
    bedroll.rotation.z = 1.43;
    loft(bedroll, palette.accent, [[-0.149, 0.045, 0.047], [-0.141, 0.063, 0.065], [-0.123, 0.063, 0.065],
      [0.123, 0.064, 0.063], [0.141, 0.061, 0.060], [0.149, 0.039, 0.044]]);
    for (const sign of [-1, 1]) {
      loft(bedroll, palette.shoe, [[sign * 0.106 - 0.014, 0.065, 0.066], [sign * 0.106 + 0.014, 0.065, 0.066]]);
      const rollEnd = group(bedroll, 0, sign * 0.147, 0);
      rollEnd.rotation.x = sign * Math.PI / 2;
      const spiral = Array.from({ length: 19 }, (_, index) => {
        const t = index / 18;
        const a = t * TAU * 1.8;
        return [Math.cos(a) * t * 0.047, Math.sin(a) * t * 0.047, 0.002];
      });
      thread(rollEnd, palette.light, spiral, 0.0026);
    }
    thread(pack, palette.light, [[-0.125, -0.059, -0.126], [-0.145, 0.040, -0.104], [0.0, 0.103, -0.139],
      [0.125, 0.052, -0.126], [0.028, -0.031, -0.156], [-0.101, -0.002, -0.152]], 0.0082, 8);
  } else {
    patch(pack, palette.accent, 0, 0.108, -0.100, 0.109, 0.061, 0.021);
    patch(pack, palette.metal, 0, 0.051, -0.127, 0.018, 0.019, 0.007);
  }
  for (const sign of [-1, 1]) {
    const strapX = sign * shoulder * 0.62;
    strand(chest, canvas, [[strapX, 0.113, 0.084], [strapX, 0.215, 0.115], [strapX, 0.349, 0.121],
      [strapX, 0.438, 0.090], [strapX, 0.473, -0.008], [strapX, 0.436, -0.100], [strapX, 0.344, -0.177]],
    [0.009, 0.016, 0.018, 0.017, 0.017, 0.018, 0.015], [0.005, 0.007, 0.008, 0.007, 0.007, 0.009, 0.012]);
    if (id === 'explorer') {
      patch(pack, palette.shoe, sign * 0.137, -0.084, -0.049, 0.031, 0.068, 0.040);
      oval(pack, palette.metal, sign * 0.137, -0.021, -0.050, 0.024, 0.012, 0.029);
    }
  }
}

function hood(chest, palette) {
  const pivot = group(chest, 0, 0.430, -0.056);
  loft(pivot, palette.jacket, [[-0.158, 0.010, 0.013, -0.104, 0.66], [-0.125, 0.094, 0.033, -0.090, 0.79],
    [-0.080, 0.131, 0.063, -0.057, 0.92], [-0.033, 0.142, 0.076, -0.036, 0.95],
    [0.008, 0.123, 0.074, -0.026], [0.028, 0.085, 0.067, -0.026], [0.021, 0.074, 0.054, -0.027]], 0, 0, 0, 1, 32);
  oval(pivot, palette.piping, 0, 0.012, -0.030, 0.080, 0.013, 0.060);
  const fold = [[-0.092, 0.485, -0.023], [-0.109, 0.476, 0.062], [-0.088, 0.460, 0.101], [0, 0.431, 0.123],
    [0.088, 0.455, 0.103], [0.107, 0.477, 0.059], [0.091, 0.486, -0.024]];
  strand(chest, palette.jacket, fold, [0.013, 0.021, 0.021, 0.018, 0.021, 0.020, 0.013],
    [0.009, 0.009, 0.010, 0.009, 0.010, 0.009, 0.009]);
  thread(chest, palette.accent, [[-0.087, 0.475, 0.107], [0, 0.438, 0.135], [0.085, 0.467, 0.108]], 0.0022);
  for (const sign of [-1, 1]) {
    thread(chest, palette.light, [[sign * 0.059, 0.449, 0.098], [sign * 0.068, 0.374, 0.145],
      [sign * 0.059, 0.281 + sign * 0.020, 0.150]], 0.0032);
  }
  patch(chest, palette.jacket, 0, 0.141, 0.092, 0.119, 0.059, 0.033);
  for (const sign of [-1, 1]) thread(chest, palette.piping, [[sign * 0.112, 0.096, 0.113], [sign * 0.101, 0.151, 0.121], [sign * 0.077, 0.190, 0.132]], 0.0034);
}

function scarf(chest, palette, accessories) {
  loft(chest, palette.accent, [[0.452, 0.094, 0.080, 0.013, 0.76], [0.468, 0.105, 0.079, 0.012],
    [0.505, 0.096, 0.077], [0.524, 0.083, 0.064], [0.522, 0.077, 0.061]], 0, 0, 0, 0.7, 26);
  strand(chest, palette.accent, [[-0.062, 0.515, -0.030], [-0.077, 0.486, 0.091], [-0.015, 0.454, 0.135],
    [0.097, 0.374, 0.137], [0.090, 0.237, 0.147]], [0.029, 0.045, 0.070, 0.057, 0.003], [0.018, 0.018, 0.028, 0.017, 0.002], 0.18);
  thread(chest, palette.metal, [[-0.006, 0.436, 0.164], [0.067, 0.403, 0.166], [0.100, 0.312, 0.160]], 0.0022);
  const tail = group(chest, 0.070, 0.473, -0.068, 'runner-scarf');
  strand(tail, palette.accent, [[0, 0, 0], [0.044, -0.082, -0.087], [0.056, -0.188, -0.107], [0.012, -0.321, -0.138]],
    [0.024, 0.040, 0.043, 0.030], [0.007, 0.011, 0.008, 0.001], 0.25);
  thread(tail, palette.light, [[-0.008, -0.302, -0.129], [0.018, -0.311, -0.142], [0.046, -0.301, -0.133]], 0.0026);
  accessories.push({ joint: tail, motion: 1.22 });
}

export function dressTorso(chest, hips, id, shape, palette, accessories) {
  const { shoulder, waist, pelvis, depth, body } = shape;
  const scaled = y => y * body;
  loft(hips, palette.pants, [[-0.068, pelvis * 0.52, 0.086 * depth, -0.005, 0.96], [-0.052, pelvis * 0.92, 0.105 * depth, -0.006, 0.98],
    [-0.034, pelvis * 0.98, 0.111 * depth, -0.007], [0.012, pelvis * 0.97, 0.110 * depth, 0, 0.97], [0.076, waist, 0.103 * depth, 0, 0.93]], 0, 0, 0, 0.82, 32);
  loft(chest, palette.jacket, [[scaled(-0.081), pelvis * 1.082, 0.126 * depth, 0.006, 0.80],
    [scaled(-0.067), pelvis * 1.094, 0.128 * depth, 0.007, 0.90], [scaled(0.020), waist * 1.09, 0.115 * depth, 0, 0.97],
    [scaled(0.100), waist, 0.102 * depth, -0.003, 0.90], [scaled(0.210), waist * 1.04, 0.125 * depth, 0.001, 0.96],
    [scaled(0.316), shoulder * 0.94, 0.131 * depth, 0.006], [scaled(0.407), shoulder * 1.06, 0.118 * depth, 0.002],
    [scaled(0.467), shoulder * 0.94, 0.090 * depth, -0.002, 0.97], [scaled(0.507), 0.098, 0.071 * depth, 0.001],
    [scaled(0.523), 0.069, 0.062, 0.003, 0.86]], 0, 0, 0, 0.70, 36);
  const gear = group(chest);
  gear.scale.y = body;
  if (id === 'shrine' || id === 'sakura') {
    if (id === 'shrine') {
      strand(gear, palette.accent, [[0.060, 0.515, 0.022], [0.052, 0.459, 0.083], [0.029, 0.372, 0.130],
        [-0.008, 0.291, 0.140], [-0.072, 0.194, 0.121], [-0.106, 0.115, 0.100]],
      [0.011, 0.019, 0.020, 0.019, 0.016, 0.003], [0.003, 0.006, 0.007, 0.009, 0.006, 0.003]);
      strand(gear, palette.accent, [[-0.064, 0.515, 0.020], [-0.056, 0.458, 0.082], [-0.041, 0.375, 0.122], [0.003, 0.302, 0.134]],
      [0.011, 0.019, 0.018, 0.004], [0.004, 0.006, 0.007, 0.004]);
    } else for (const sign of [-1, 1]) thread(gear, palette.light,
      [[sign * 0.066, 0.499, 0.059], [sign * 0.057, 0.425, 0.101], [sign * 0.027, 0.374, 0.119],
        [0, 0.343, 0.126]], 0.008);
    loft(gear, id === 'shrine' ? palette.accent : palette.piping, [[-0.064, pelvis * 1.100, 0.131 * depth, 0.007, 0.83],
      [-0.050, pelvis * 1.095, 0.133 * depth, 0.007, 0.92], [0.015, waist * 1.15, 0.124 * depth, 0.003], [0.028, waist * 1.13, 0.122 * depth, 0.003]], 0, 0, 0, 0.70, 36);
    if (id === 'sakura') {
      crest(gear, palette, -0.071, 0.319, 0.119, 'flower');
      thread(gear, palette.piping, [[0, 0.339, 0.126], [0, 0.168, 0.103], [0, 0.041, 0.107]], 0.0025);
      backpack(gear, palette, id, shoulder);
      for (const sign of [-1, 1]) {
        thread(gear, palette.light, [[sign * 0.070, 0.189, 0.127], [sign * 0.095, 0.158, 0.121],
          [sign * 0.120, 0.129, 0.107]], 0.0050);
        for (let i = 0; i < 3; i++) oval(gear, palette.metal, sign * 0.019, 0.285 - i * 0.060, 0.138 - i * 0.006, 0.006, 0.006, 0.004);
      }
    } else {
      crest(gear, palette, 0, 0.019, 0.134, 'flower');
      const sash = group(gear, 0, 0.013, -0.129, 'runner-sash');
      const waistCord = group(gear, 0.078, -0.005, 0.135);
      thread(waistCord, palette.light, [[-0.149, 0.012, -0.004], [-0.065, -0.006, 0.012], [0.008, 0.004, 0.005]], 0.0042);
      crest(waistCord, palette, 0.014, 0.011, 0.004, 'flower');
      for (const sign of [-1, 1]) {
        strand(waistCord, palette.light, [[0.014, 0.014, 0], [0.014 + sign * 0.017, -0.032, 0.010],
          [0.014 + sign * 0.028, -0.113, 0.017]], [0.005, 0.009, 0.006], [0.004, 0.006, 0.004]);
      }
      for (const sign of [-1, 1]) {
        const loop = oval(sash, palette.accent, sign * 0.046, 0.004, -0.010, 0.057, 0.022, 0.014);
        loop.rotation.z = sign * 0.27;
        strand(sash, palette.accent, [[0, 0, 0], [sign * 0.059, -0.056, -0.021], [sign * 0.087, -0.150, -0.033]],
          [0.020, 0.033, 0.020], [0.006, 0.009, 0.003]);
      }
      accessories.push({ joint: sash, motion: 0.48 });
    }
    return;
  }
  if (id === 'blue-hoodie') {
    hood(gear, palette);
    thread(gear, palette.light, [[-0.119, 0.330, 0.123], [-0.085, 0.311, 0.135], [-0.054, 0.333, 0.133]], 0.005);
    thread(gear, palette.accent, [[-0.111, 0.314, 0.130], [-0.085, 0.299, 0.140], [-0.063, 0.315, 0.138]], 0.0033);
    return;
  }
  if (id === 'student' || id === 'explorer' || id === 'traveler') {
    loft(gear, id === 'student' ? palette.light : palette.piping,
      [[-0.081, pelvis * 1.084, 0.127 * depth, 0.006, 0.72], [-0.074, pelvis * 1.102, 0.132 * depth, 0.007],
        [-0.058, pelvis * 1.093, 0.131 * depth, 0.007], [-0.052, pelvis * 1.073, 0.128 * depth, 0.007]], 0, 0, 0, 0.70, 36);
  }
  thread(gear, id === 'student' ? palette.light : palette.piping, [[0, -0.062, 0.129 * depth], [0, 0.099, 0.109 * depth],
    [0, 0.266, 0.144 * depth], [0, 0.427, 0.125 * depth], [0, 0.503, 0.074 * depth]], id === 'student' ? 0.006 : 0.004);
  patch(gear, palette.accent, -0.003, 0.358, 0.148 * depth, 0.010, 0.021, 0.008);
  if (id === 'student') {
    openCollar(gear, palette, false, 0.010);
    messenger(gear, palette, shoulder, accessories);
  }
  if (id === 'explorer') {
    openCollar(gear, palette, true, 0.019);
    backpack(gear, palette, id, shoulder);
  }
  if (id === 'traveler') scarf(gear, palette, accessories);
  if (id === 'oni') {
    const cape = group(gear, 0, 0.442, -0.102, 'runner-pilgrim-cape');
    for (const sign of [-1, 1]) {
      strand(cape, palette.accent, [[sign * 0.091, 0, 0], [sign * 0.089, -0.155, -0.038],
        [sign * 0.110, -0.325, -0.068], [sign * 0.091, -0.551, -0.108]],
      [0.045, 0.091, 0.098, 0.053], [0.007, 0.019, 0.020, 0.003], sign * 0.23);
      thread(cape, palette.metal, [[sign * 0.181, -0.311, -0.064], [sign * 0.169, -0.424, -0.087], [sign * 0.119, -0.525, -0.109]], 0.0033);
    }
    const back = group(cape, 0, -0.213, -0.067);
    back.rotation.y = Math.PI;
    crest(back, palette, 0, 0, 0, 'compass');
    accessories.push({ joint: cape, motion: 0.98 });
    loft(gear, palette.dark, [[-0.015, pelvis * 1.064, 0.133 * depth], [0.014, pelvis * 1.086, 0.137 * depth],
      [0.075, waist * 1.120, 0.116 * depth]], 0, 0, 0, 0.72, 38);
    thread(gear, palette.light, [[-0.162, 0.031, 0.072], [-0.086, 0.018, 0.130], [0, 0.035, 0.155],
      [0.082, 0.020, 0.131], [0.158, 0.037, 0.080]], 0.010, 8);
    strand(gear, palette.accent, [[0.060, 0.514, 0.036], [0.122, 0.467, 0.089], [0.065, 0.365, 0.145],
      [-0.022, 0.245, 0.150], [-0.105, 0.111, 0.117]], [0.014, 0.041, 0.037, 0.029, 0.013],
    [0.009, 0.016, 0.011, 0.008, 0.004], 0.38);
    thread(gear, palette.metal, [[0.105, 0.480, 0.102], [0.069, 0.399, 0.153], [0.003, 0.296, 0.161],
      [-0.068, 0.170, 0.150]], 0.0033);
    for (const sign of [-1, 1]) {
      thread(gear, palette.metal, [[sign * 0.110, 0.459, 0.085], [sign * 0.079, 0.345, 0.134], [sign * 0.126, 0.219, 0.105]], 0.005);
    }
  }
  for (const sign of [-1, 1]) {
    thread(gear, palette.piping, [[sign * 0.078, 0.140, 0.105 * depth], [sign * 0.106, 0.114, 0.101 * depth],
      [sign * 0.130, 0.085, 0.093 * depth]], 0.0061);
    if (id === 'explorer' || id === 'traveler') {
      const flap = patch(gear, palette.jacket, sign * 0.092, 0.294, 0.103 * depth, 0.058, 0.046, 0.020);
      flap.rotation.y = sign * 0.24;
      thread(gear, palette.piping, [[sign * 0.043, 0.320, 0.128 * depth], [sign * 0.084, 0.304, 0.130 * depth], [sign * 0.135, 0.320, 0.107 * depth]], 0.0031);
      oval(gear, palette.metal, sign * 0.093, 0.302, 0.133 * depth, 0.006, 0.006, 0.004);
    }
  }
  crest(gear, palette, id === 'student' || id === 'explorer' ? -0.064 : -0.107, 0.365, 0.136 * depth, 'compass');
}

export function dressArm(arm, elbow, wrist, id, shape, palette, skin, sign) {
  const upper = shape.upper;
  const lower = shape.fore;
  const r = shape.arm;
  const flare = id === 'shrine' ? 1.46 : 1;
  const fold = id === 'shrine' ? 0.013 : id === 'blue-hoodie' ? 0.006 : 0.002;
  jointLoft(arm, elbow, palette.sleeve, [[-upper - lower - 0.006, r * 0.56 * flare, r * 0.52 * flare, 0, 0.83],
    [-upper - lower + 0.025, r * 0.62 * flare, r * 0.62 * flare, 0, 0.88], [-upper - lower * 0.62, r * 0.72 * flare, r * 0.71 + fold, 0.004, 0.95],
    [-upper - lower * 0.32, r * 0.82 + fold, r * 0.79 + fold, 0.005], [-upper - 0.049, r * 0.82 + fold, r * 0.77 + fold, 0.003], [-upper - 0.018, r * 0.79, r * 0.81 + fold, -0.004],
    [-upper + 0.015, r * 0.79, r * 0.79, -0.007], [-upper + 0.049, r * 0.84, r * 0.83, -0.004], [-upper * 0.66, r * 0.92, r * 0.88],
    [-upper * 0.41, r * 1.02, r * 0.98], [-upper * 0.15, r * 1.04, r * 1.04], [0.016, r * 0.90, r * 0.97],
    [0.039, r * 0.67, r * 0.70], [0.051, r * 0.35, r * 0.37], [0.058, 0.002, 0.002]], 0.079, 0.94, 26);
  const cuff = id === 'shrine' || id === 'student' ? palette.accent : palette.piping;
  loft(elbow, cuff, [[-lower - 0.008, r * 0.49 * flare, r * 0.49 * flare, 0, 0.72],
    [-lower - 0.002, r * 0.59 * flare, r * 0.54 * flare], [-lower + 0.022, r * 0.68 * flare, r * 0.59 * flare],
    [-lower + 0.026, r * 0.64 * flare, r * 0.56 * flare]], 0, 0, 0, 0.9, 22);
  if (id === 'oni') {
    for (const [index, y] of [0.021, -0.039, -0.090].entries()) {
      const plate = loft(arm, index === 0 ? palette.accent : palette.jacket, [[-0.082, r * 1.15, r * 1.13, 0, 0.56], [-0.069, r * 1.27, r * 1.25, 0, 0.83],
        [-0.018, r * 1.31, r * 1.29], [0.020, r * 1.09, r * 1.14], [0.067, r * 0.50, r * 0.59], [0.074, 0.004, 0.004]],
      sign * (0.016 + 0.003 * index), y, -0.006, 0.68, 26);
      plate.rotation.z = -sign * (0.14 + 0.04 * index);
      thread(arm, palette.metal, [[sign * 0.023, y - 0.067, 0.097], [sign * 0.088, y - 0.055, 0.083], [sign * 0.127, y - 0.037, 0.002],
        [sign * 0.094, y - 0.052, -0.086]], index === 0 ? 0.0048 : 0.0036);
    }
  }
  if (id === 'explorer') {
    loft(arm, palette.light, [[-0.195, r * 0.96, r * 0.95, 0, 0.74], [-0.179, r * 1.01, r * 1.01], [-0.153, r * 1.08, r * 1.04],
      [-0.146, r * 1.03, r * 1.00]], 0, 0, 0, 0.9, 24);
  }
  if (id === 'sakura' && sign < 0) {
    const embroidery = cloth(0x944f60);
    const blossom = cloth(0xe88e9c);
    thread(arm, embroidery, [[-0.047, -0.200, 0.042], [-0.054, -0.146, 0.046], [-0.040, -0.081, 0.060], [-0.026, -0.027, 0.062]], 0.0028);
    for (let index = 0; index < 3; index++) {
      const flower = group(arm, -0.042 + index * 0.007, -0.153 + index * 0.047, 0.061);
      for (let petal = 0; petal < 5; petal++) {
        const angle = petal * TAU / 5;
        const mesh = oval(flower, blossom, 0.009 * Math.cos(angle), 0.009 * Math.sin(angle), 0, 0.007, 0.004, 0.003);
        mesh.rotation.z = angle;
      }
    }
  }
  const hand = id === 'oni' || id === 'explorer' ? palette.dark : skin;
  const h = shape.hand;
  loft(wrist, hand, [[-0.112 * h, 0.020 * h, 0.018 * h, 0.012], [-0.096 * h, 0.029 * h, 0.022 * h, 0.006],
    [-0.066 * h, 0.034 * h, 0.025 * h, 0.004], [-0.038 * h, 0.031 * h, 0.022 * h, 0.001],
    [-0.013 * h, 0.025 * h, 0.021 * h], [0.014, 0.022 * h, 0.020 * h]], 0, 0, 0, 0.78, 18);
  const thumb = oval(wrist, skin, sign * 0.026 * h, -0.055 * h, 0.019, 0.013 * h, 0.026 * h, 0.013 * h);
  thumb.rotation.z = sign * 0.36;
  for (let i = 0; i < 4; i++) {
    const x = (i - 1.5) * 0.0135 * h;
    const y = -0.098 * h - (1.5 - Math.abs(i - 1.5)) * 0.003;
    const finger = oval(wrist, skin, x, y, 0.018, 0.0075 * h, 0.016 * h, 0.011 * h);
    finger.rotation.x = -0.69;
  }
}

export function dressLeg(leg, knee, shoe, id, shape, palette, sign) {
  const thigh = shape.thigh;
  const shin = shape.shin;
  const w = shape.leg;
  const hakama = id === 'shrine';
  const f = hakama ? 1.28 : id === 'blue-hoodie' ? 1.06 : 1;
  const pleat = hakama ? 0.007 : 0.0008;
  const hem = id === 'sakura' ? -0.036 : 0;
  jointLoft(leg, knee, palette.pants, [[-thigh - shin - 0.004 + hem, w * 0.48 * f, w * 0.49, 0.005, 0.77],
    [-thigh - shin + 0.036, w * 0.54 * f, w * 0.54, 0.004, 0.92, pleat * 0.5],
    [-thigh - shin * 0.71, w * 0.60 * f, w * 0.58, -0.007, 0.94, pleat], [-thigh - shin * 0.48, w * 0.67 * f, w * 0.68, -0.015, 1, pleat],
    [-thigh - 0.099, w * 0.72 * f, w * 0.71, -0.009, 0.99, pleat], [-thigh - 0.042, w * 0.72 * f, w * 0.72, 0.003, 0.93, pleat],
    [-thigh - 0.013, w * 0.73 * f, w * 0.74, 0.012, 0.98, pleat], [-thigh + 0.022, w * 0.76 * f, w * 0.77, 0.011, 0.96, pleat],
    [-thigh + 0.066, w * 0.79 * f, w * 0.83, 0.006, 0.98, pleat], [-thigh * 0.68, w * 0.89 * f, w * 0.93, 0.002, 1, pleat],
    [-thigh * 0.34, w * 0.99 * f, w * 0.99, -0.003, 1, pleat], [-0.026, w * 0.98, w * 1.02, -0.009],
    [0.031, w * 0.91, w * 0.96, -0.012], [0.067, w * 0.71, w * 0.78, -0.014, 0.92]], 0.097, 0.90, hakama ? 68 : 30);
  if (id === 'explorer' || id === 'blue-hoodie') {
    const pocket = patch(leg, palette.pants, sign * w * 0.93, -0.162, 0.014, 0.054, 0.087, 0.024);
    pocket.rotation.y = sign * Math.PI / 2;
    const flap = patch(leg, palette.piping, sign * w * 1.10, -0.131, 0.014, 0.047, 0.033, 0.009);
    flap.rotation.y = sign * Math.PI / 2;
    oval(leg, palette.metal, sign * w * 1.19, -0.133, 0.014, 0.0037, 0.007, 0.007);
  }
  const size = shape.foot;
  const boot = ['explorer', 'traveler', 'oni', 'warden'].includes(id);
  const sole = boot ? palette.dark : palette.rubber;
  const ring = (y, width, depth, z, shade = 1) => [y, width * size, depth * size, z * size, shade];
  loft(shoe, sole, [ring(-0.113, 0.047, 0.111, 0.049, 0.57), ring(-0.109, 0.062, 0.135, 0.049, 0.82),
    ring(-0.085, 0.068, 0.141, 0.050), ring(-0.075, 0.064, 0.136, 0.050)], 0, 0, 0, 0.68, 34);
  loft(shoe, palette.shoe, [ring(-0.084, 0.063, 0.132, 0.050, 0.72), ring(-0.062, 0.066, 0.135, 0.051),
    ring(-0.033, 0.063, 0.120, 0.047), ring(-0.010, 0.055, 0.096, 0.029), ring(0.013, 0.050, 0.068, 0.009),
    ring(boot ? 0.084 : 0.038, 0.049, 0.055, -0.003, 0.90), ring(boot ? 0.093 : 0.041, 0.043, 0.046, -0.002, 0.75)], 0, 0, 0, 0.70, 34);
  for (let lace = 0; lace < 3; lace++) {
    const z = (0.082 + 0.023 * lace) * size;
    const y = 0.005 - lace * 0.009;
    thread(shoe, palette.light, [[-0.036 * size, y - 0.007, z], [0, y, z + 0.005], [0.039 * size, y - 0.008, z - 0.004]], 0.0034);
  }
  if (id === 'shrine') {
    thread(shoe, palette.accent, [[-0.051, -0.043, 0.107], [0.006, -0.012, 0.099], [0.051, -0.043, 0.105]], 0.0051);
    thread(shoe, palette.piping, [[0.012, -0.020, 0.123], [0.011, -0.038, 0.159], [0.009, -0.058, 0.179]], 0.0034);
  }
  if (!boot) {
    for (const side of [-1, 1]) thread(shoe, palette.light, [[side * 0.053 * size, -0.066, -0.053 * size],
      [side * 0.064 * size, -0.055, 0.020 * size], [side * 0.062 * size, -0.046, 0.099 * size]], 0.0047);
  }
}

export function addSakuraHem(hips, palette) {
  const drape = group(hips, 0, -0.049, 0, 'runner-pleated-skirt');
  loft(drape, palette.pants, [[-0.218, 0.224, 0.166, 0.014, 0.83, 0.013], [-0.180, 0.213, 0.154, 0.012, 0.92, 0.011],
    [-0.092, 0.191, 0.135, 0.008, 0.97, 0.007], [-0.023, 0.172, 0.122, 0.005, 1, 0.004], [0.027, 0.162, 0.114]], 0, 0, 0, 0.85, 108);
  loft(drape, palette.accent, [[-0.209, 0.223, 0.168, 0.014, 0.85, 0.012], [-0.198, 0.220, 0.162, 0.012, 0.93, 0.012]], 0, 0, 0, 0.85, 108);
  strand(drape, palette.light, [[-0.085, 0.021, 0.096], [-0.115, -0.038, 0.109], [-0.144, -0.114, 0.113],
    [-0.165, -0.217, 0.124]], [0.007, 0.012, 0.016, 0.018], [0.002, 0.004, 0.004, 0.003]);
  return drape;
}
