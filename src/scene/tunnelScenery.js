import * as THREE from 'three';
import { SEGMENT_LENGTH } from '../core/constants.js';
import { lanternGlow, paintedSurface, routePoster } from './paintedTextures.js';
import { createSceneryBatch } from './sceneryGeometry.js';

export const TUNNEL_STYLES = [
  {
    id: 'classic', name: '经典白瓷', sign: '旧城联络线', detail: '站 台 通 道',
    wall: 0xc7cbc2, plinth: 0x526568, beam: 0x698081, edge: 0x9ca6a0, accent: 0x4c8b87, light: 0xffe4b1,
  },
  {
    id: 'tech', name: '深蓝科技', sign: '蓝线联络道', detail: '东 行 正 线',
    wall: 0x849baa, plinth: 0x3c515d, beam: 0x566d81, edge: 0x8298a0, accent: 0x3d939a, light: 0xcceaff,
  },
  {
    id: 'work', name: '暖橙工地', sign: '检修联络道', detail: '工 务 检 修 区',
    wall: 0xb59b80, plinth: 0x57534f, beam: 0x75594b, edge: 0x9d826b, accent: 0xa77540, light: 0xffd29b,
  },
  {
    id: 'industry', name: '暗红工业', sign: '旧线机务段', detail: '通 风 竖 井',
    wall: 0x969498, plinth: 0x53494f, beam: 0x674c4a, edge: 0x887a7c, accent: 0x9a5149, light: 0xffceaf,
  },
];

const SHRINE_LINE = {
  id: 'shrine', sign: '雪夜神社', detail: '雪 見 隧 道',
  wall: 0x939ab4, plinth: 0x51485c, beam: 0x824b51, edge: 0xb39ba2, accent: 0xb95545, light: 0xffcb85,
};
const FOREST_LINE = {
  id: 'forest', sign: '青岚林道', detail: '溪 岸 回 廊',
  wall: 0x82948b, plinth: 0x4c665f, beam: 0x655b51, edge: 0xa6aa8e, accent: 0x6e8666, light: 0xffdfac,
};
const MOUNTAIN_LINE = {
  id: 'mountain', sign: '赤岭山道', detail: '山 脊 隧 道',
  wall: 0xab9287, plinth: 0x665a5b, beam: 0x805e53, edge: 0xc5ab93, accent: 0xa66a4e, light: 0xffcf94,
};
export const TUNNEL_WALL_STYLES = [...TUNNEL_STYLES, SHRINE_LINE, FOREST_LINE, MOUNTAIN_LINE];
export const REGION_TUNNEL_STYLE = Object.freeze({
  shrine: TUNNEL_STYLES.length, forest: TUNNEL_STYLES.length + 1, mountain: TUNNEL_STYLES.length + 2,
});
const WIDTH = 5.95;
const HALF = SEGMENT_LENGTH / 2;
const PAIRS = [-1, 1];

export function tunnelPartitionMaterial(style) {
  const material = new THREE.MeshLambertMaterial({ color: style.wall, side: THREE.DoubleSide });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.tileLight = { value: new THREE.Color(style.light).multiplyScalar(0.19) };
    shader.vertexShader = shader.vertexShader.replace('#include <common>',
      '#include <common>\nvarying vec3 vPartition;').replace('#include <begin_vertex>', `
        #include <begin_vertex>
        vPartition = position * vec3(length(modelMatrix[0].xyz), length(modelMatrix[1].xyz), length(modelMatrix[2].xyz));
      `);
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>',
      '#include <common>\nvarying vec3 vPartition;\nuniform vec3 tileLight;').replace('#include <opaque_fragment>', `
        float course = vPartition.y / 0.82;
        float axis = vPartition.z + 0.71 * vPartition.x;
        float joint = abs(fract(axis / 1.54 + mod(floor(course), 2.0) * 0.5) - 0.5);
        float tile = 1.0 - smoothstep(0.465, 0.49, joint);
        float wash = sin(axis * 2.8 + vPartition.y * 3.2) * 0.025 + sin(axis * 0.46) * 0.055;
        float band = smoothstep(1.95, 2.1, vPartition.y) * (1.0 - smoothstep(4.8, 5.0, vPartition.y));
        float shadow = mix(0.57, 0.93, smoothstep(0.18, 5.2, vPartition.y));
        outgoingLight = outgoingLight * (shadow + wash) * mix(0.70, 1.0, tile);
        outgoingLight += diffuseColor.rgb * tileLight * band;
        #include <opaque_fragment>
      `);
  };
  return material;
}

function archSegment(a, b, radius, rise, border, depth) {
  const shape = new THREE.Shape();
  shape.moveTo(Math.cos(a) * radius, Math.sin(a) * rise);
  shape.lineTo(Math.cos(b) * radius, Math.sin(b) * rise);
  shape.lineTo(Math.cos(b) * (radius + border), Math.sin(b) * (rise + border));
  shape.lineTo(Math.cos(a) * (radius + border), Math.sin(a) * (rise + border));
  shape.closePath();
  return new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, steps: 1 }).translate(0, 0, -depth / 2);
}

function arch(batch, material, second, x, y, z, width, rise, thickness, depth, rotation = 0) {
  for (let i = 0; i < 13; i++) {
    const angle = i * Math.PI / 13;
    const shape = archSegment(angle + 0.009, angle + Math.PI / 13 - 0.009, width, rise, thickness, depth)
      .rotateY(rotation);
    batch.add(i % 4 === 1 ? second : material, shape, x, y, z);
  }
}

function lightedLambert(color, map, light, intensity) {
  const material = new THREE.MeshLambertMaterial({ color, map });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.lampTint = { value: new THREE.Color(light).multiplyScalar(intensity) };
    shader.vertexShader = shader.vertexShader.replace('#include <common>',
      '#include <common>\nvarying vec3 vTunnelPoint;').replace('#include <begin_vertex>',
      '#include <begin_vertex>\nvTunnelPoint = position;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>',
      '#include <common>\nvarying vec3 vTunnelPoint;\nuniform vec3 lampTint;')
      .replace('#include <opaque_fragment>', `
        float zDist = min(abs(vTunnelPoint.z - 5.8), abs(vTunnelPoint.z + 5.8));
        float lampPool = exp(-zDist * zDist * 0.105);
        float wallFalloff = exp(-abs(vTunnelPoint.y - 3.25) * 0.25);
        float heightFade = smoothstep(0.12, 1.5, vTunnelPoint.y);
        outgoingLight *= (0.69 + 0.31 * heightFade);
        outgoingLight += diffuseColor.rgb * lampTint * (0.23 + lampPool * wallFalloff);
        #include <opaque_fragment>
      `);
  };
  return material;
}

export function createTunnelScenery() {
  const templates = new Map();
  const palettes = new Map();
  const plaster = paintedSurface('plaster', 2, 2);
  const slabs = paintedSurface('paving', 6, 4);
  const glow = new THREE.MeshBasicMaterial({
    map: lanternGlow(), transparent: true, opacity: 0.50, depthWrite: false,
    side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
  });

  function palette(style) {
    if (palettes.has(style.id)) return palettes.get(style.id);
    const night = style.id === 'shrine';
    const forest = style.id === 'forest';
    const paint = (color, strength = 0.55, map = null) => lightedLambert(color, map, style.light, strength);
    const posterBorder = night ? '#ffbd84' : forest ? '#c1c89a' : style.id === 'mountain' ? '#dab69c' : '#a8d1d1';
    const signs = new THREE.MeshBasicMaterial({ map: routePoster(style.sign, style.detail, posterBorder, night) });
    const m = {
      wall: paint(style.wall, 0.78, plaster),
      crown: paint(style.plinth, 0.59, plaster),
      beam: paint(style.beam),
      edge: paint(style.edge, 0.42),
      accent: paint(style.accent, 0.76),
      deck: paint(style.edge, 0.65, slabs),
      recess: paint(0x263540, 0.25),
      track: paint(night ? 0x8b687a : 0x687a85, 0.57),
      brass: paint(0xbb9062, 0.51),
      paper: new THREE.MeshBasicMaterial({ color: style.light }),
      sign: signs,
      status: new THREE.MeshBasicMaterial({ color: night ? 0xeabc81 : 0x86dfc1 }),
      snow: paint(0xc7d6ed, 0.31),
      moss: paint(0x748f68, 0.50),
      rock: paint(style.id === 'mountain' ? 0x96776b : 0x6f8a81, 0.45, plaster),
    };
    palettes.set(style.id, m);
    return m;
  }

  function wallLamp(b, m, side, z, night) {
    const x = side * 5.69;
    b.box(m.recess, x, 3.19, z, 0.13, 0.86, 0.58);
    b.box(m.paper, x - side * 0.11, 3.19, z, 0.10, 0.66, 0.37);
    for (const y of [2.99, 3.38]) b.box(night ? m.accent : m.recess, x - side * 0.17, y, z, 0.08, 0.043, 0.42);
    b.box(m.beam, x - side * 0.035, 3.59, z, 0.26, 0.10, 0.61);
    if (night) b.box(m.brass, x - side * 0.15, 2.78, z, 0.10, 0.14, 0.19);
    b.add(glow, new THREE.PlaneGeometry(3.2, 2.96).rotateY(side * Math.PI / 2), x - side * 0.20, 3.19, z);
    b.add(glow, new THREE.PlaneGeometry(1.7, 3.2).rotateX(-Math.PI / 2), side * 5.23, 0.123, z);
  }

  function sideWall(b, m, side, z, length, height = 9.78, y = height / 2) {
    b.box(m.wall, side * WIDTH, y, z, 0.36, height, length);
  }

  function tiledWall(b, m, side) {
    for (const y of [0.70, 1.30, 1.96, 2.64, 3.31, 4.01, 4.69]) {
      b.box(m.beam, side * 5.763, y, 0, 0.018, 0.018, SEGMENT_LENGTH);
    }
    for (let row = 0; row < 6; row++) {
      for (let z = -HALF + (row % 2 ? 0.74 : 1.5); z < HALF; z += 1.5) {
        b.box(m.beam, side * 5.765, 1.0 + row * 0.67, z, 0.019, 0.62, 0.023);
      }
    }
  }

  function gallery(b, m, side, night) {
    const x = side * WIDTH;
    const panes = [-8.8, -2.94, 2.94, 8.8];
    b.box(m.beam, x, 0.46, 0, 0.58, 0.85, SEGMENT_LENGTH);
    b.box(m.edge, x, 0.92, 0, 0.75, 0.16, SEGMENT_LENGTH);
    b.box(m.wall, x, 8.56, 0, 0.40, 2.46, SEGMENT_LENGTH);
    b.box(m.accent, x, 7.26, 0, 0.72, 0.22, SEGMENT_LENGTH);
    b.box(m.edge, x, 6.94, 0, 0.51, 0.12, SEGMENT_LENGTH);
    for (const z of [-HALF + 0.32, -5.88, 0, 5.88, HALF - 0.32]) {
      b.box(m.beam, x, 3.85, z, 0.67, 7.7, 0.68);
      b.box(m.edge, x, 1.15, z, 0.73, 0.22, 0.76);
      b.box(m.edge, x, 6.50, z, 0.72, 0.24, 0.77);
      if (night) b.box(m.brass, x - side * 0.35, 4.82, z, 0.054, 0.20, 0.33);
    }
    for (const z of panes) {
      arch(b, m.edge, m.beam, x, 5.32, z, 2.55, 1.53, 0.24, 0.49, Math.PI / 2);
      for (const off of [-1.72, -0.86, 0, 0.86, 1.72]) {
        b.box(m.accent, x, 1.33, z + off, 0.15, 0.79, 0.12);
      }
      b.box(m.accent, x, 1.73, z, 0.16, 0.12, 5.1);
    }
    // Uneven broken sections of light make the view between piers easier to read at speed.
    for (const z of [-HALF + 0.37, 0, HALF - 0.37]) wallLamp(b, m, side, z, night);
  }

  function equipment(b, m, side, z, style) {
    const x = side * 5.68;
    if (style.id === 'tech') {
      b.box(m.recess, x, 2.30, z, 0.24, 1.90, 2.05);
      for (const dz of [-0.60, 0, 0.60]) {
        b.box(m.accent, x - side * 0.16, 2.31, z + dz, 0.078, 1.60, 0.51);
        for (const y of [2.38, 2.53, 2.68]) b.box(m.edge, x - side * 0.21, y, z + dz, 0.026, 0.035, 0.40);
        b.box(m.status, x - side * 0.22, 1.92, z + dz, 0.031, 0.09, 0.18);
      }
    } else {
      b.box(m.recess, x, 2.83, z, 0.26, 1.50, 2.25);
      b.box(m.beam, x - side * 0.17, 2.83, z, 0.10, 1.29, 2.03);
      for (let i = -4; i <= 4; i++) {
        b.box(m.edge, x - side * 0.24, 2.83 + i * 0.116, z, 0.10, 0.041, 1.76);
      }
      if (style.id === 'work' || style.id === 'industry') {
        for (const y of [4.53, 4.91]) {
          b.add(m.accent, new THREE.CylinderGeometry(0.11, 0.11, 4.0, 10).rotateX(Math.PI / 2), x - side * 0.15, y, z);
          for (const d of [-1.60, 1.60]) b.box(m.edge, x - side * 0.11, y, z + d, 0.27, 0.29, 0.14);
        }
      }
    }
  }

  function signOnWall(b, m, side, z) {
    b.box(m.recess, side * 5.72, 3.28, z, 0.15, 1.22, 2.11);
    b.add(m.sign, new THREE.PlaneGeometry(1.93, 1.09).rotateY(-side * Math.PI / 2), side * 5.63, 3.28, z);
  }

  function portal(b, m, z, outward, night) {
    const depth = 0.77;
    for (const side of PAIRS) {
      for (let row = 0; row < 8; row++) {
        b.box(row % 3 ? m.beam : m.edge, side * 6.10, 0.53 + row * 0.91, z,
          row % 2 ? 0.82 : 0.91, 0.88, depth);
      }
      b.box(m.edge, side * 6.03, 7.48, z, 1.00, 0.27, 0.93);
      b.box(m.beam, side * 6.75, 2.58, z + outward * 0.41, 0.70, 5.16, 1.55);
      b.box(night ? m.snow : m.edge, side * 6.75, 5.19, z + outward * 0.42, 0.78, 0.17, 1.64);
      b.box(m.accent, side * 6.35, 4.66, z + outward * 0.49, 0.33, 0.83, 0.26);
      b.box(m.paper, side * 6.35, 4.66, z + outward * 0.64, 0.21, 0.60, 0.05);
    }
    arch(b, m.beam, m.edge, 0, 7.56, z, 5.68, 2.04, 0.77, depth);
    b.box(m.recess, 0, 9.26, z + outward * 0.41, 2.73, 0.86, 0.14);
    const plaque = new THREE.PlaneGeometry(2.56, 0.76);
    if (outward < 0) plaque.rotateY(Math.PI);
    b.add(m.sign, plaque, 0, 9.27, z + outward * 0.50);
    if (night) {
      for (let i = -4; i < 4; i++) {
        const from = i * 1.66;
        const to = (i + 1) * 1.66;
        const rise = (x) => 10.44 + 0.45 * (x / 6.64) ** 6;
        b.beam(m.recess, [from, rise(from), z], [to, rise(to), z], 0.28, 1.36);
        b.beam(m.snow, [from, rise(from) + 0.14, z], [to, rise(to) + 0.14, z], 0.11, 1.24);
      }
    }
  }

  function cutStone(b, m, side, open, mountain) {
    // Side returns and drainage sit behind the railing. The openings stay clear toward the landscape.
    for (const z of [-9, -4.40, 1.25, 6.7, 10.6]) {
      const x = side * (open ? 5.34 : 5.64);
      const dry = mountain ? m.edge : m.moss;
      b.box(m.rock, x, 0.43, z, 0.37, 0.66, 0.85, 0.09);
      b.box(dry, x - side * 0.071, 0.77, z + 0.09, 0.44, 0.14, 0.81, z * 0.019);
      if (open) continue;
      for (let i = 0; i < 3; i++) {
        const clast = new THREE.IcosahedronGeometry(1, 0).scale(0.32, 0.85 - i * 0.15, 0.48 + i * 0.14);
        const y = 5.70 + i * 0.84 + Math.sin(z * 0.78) * 0.3;
        b.add(i % 2 ? m.rock : dry, clast.rotateX(z * 0.03), side * 5.77, y, z + (i - 1) * 0.37);
      }
    }
    if (!open && !mountain) {
      for (const z of [-7.65, 1.15, 9.30]) {
        for (let i = 0; i < 4; i++) {
          const h = 0.68 + 0.22 * Math.sin(z + i * 2.1);
          const tendril = new THREE.ConeGeometry(0.10, h, 4).rotateZ(Math.PI + 0.12);
          b.add(m.moss, tendril, side * 5.64, 7.20 - h * 0.5, z + (i - 1.5) * 0.24);
        }
      }
    }
  }

  function build(style, section) {
    const night = style.id === 'shrine';
    const forest = style.id === 'forest';
    const mountain = style.id === 'mountain';
    const m = palette(style);
    const b = createSceneryBatch();
    const entry = section === 'entry';
    const exit = section === 'exit';
    const opened = section === 'both' || section === 'balcony' ? PAIRS
      : section === 'gallery-left' ? [-1] : section === 'gallery-right' ? [1] : [];
    const solidRoof = section !== 'both';

    if (solidRoof) b.box(m.crown, 0, 9.80, 0, 12.25, 0.36, SEGMENT_LENGTH);
    for (const side of PAIRS) {
      b.box(m.deck, side * 5.29, 0.042, 0, 0.81, 0.13, SEGMENT_LENGTH);
      b.box(m.accent, side * 4.965, 0.114, 0, 0.077, 0.021, SEGMENT_LENGTH);
      b.box(m.track, side * 5.68, 0.38, 0, 0.16, 0.44, SEGMENT_LENGTH);
      const open = opened.includes(side);
      if (open) {
        gallery(b, m, side, night);
      } else {
        sideWall(b, m, side, 0, SEGMENT_LENGTH);
        b.box(m.beam, side * 5.75, 0.44, 0, 0.14, 0.87, SEGMENT_LENGTH);
        b.box(m.accent, side * 5.75, night ? 1.29 : 1.42, 0, 0.08, 0.30, SEGMENT_LENGTH);
        if (style.id === 'classic' || style.id === 'tech' || night || forest) tiledWall(b, m, side);
        signOnWall(b, m, side, side * -3.0);
        if (section === 'service') equipment(b, m, side, side * 7.55, style);
        for (const z of [-5.8, 5.8]) wallLamp(b, m, side, z, night);
        for (const z of [-9.2, -1.3, 9.2]) {
          b.box(m.beam, side * 5.72, 4.24, z, 0.23, 8.45, 0.21);
          b.box(m.edge, side * 5.67, 5.56, z, 0.32, 0.22, 0.38);
        }
      }
      if (forest || mountain) cutStone(b, m, side, open, mountain);
      if (solidRoof) {
        b.add(m.recess, new THREE.CylinderGeometry(0.106, 0.106, SEGMENT_LENGTH, 10).rotateX(Math.PI / 2),
          side * 4.85, 9.37, 0);
        for (const z of [-9.2, -1.3, 9.2]) {
          b.beam(m.beam, [side * 5.76, 7.56, z], [side * 4.19, 9.60, z], 0.24, 0.28);
          b.box(m.accent, side * 4.54, 9.47, z, 0.63, 0.18, 0.61);
        }
      }
    }
    for (const z of [-8.5, 0, 8.5]) {
      b.box(m.beam, 0, 9.56, z, 11.64, 0.24, solidRoof ? 0.25 : 0.43);
      if (!solidRoof) b.box(m.edge, 0, 9.76, z, 12.03, 0.18, 0.55);
    }
    if (solidRoof) {
      for (const z of [-6.8, 2.9, 10.0]) {
        for (const x of [-2.18, 2.18]) {
          b.box(m.beam, x, 9.55, z, 0.51, 0.16, 3.28);
          b.box(m.paper, x, 9.44, z, 0.32, 0.075, 2.84);
          b.box(m.edge, x, 9.39, z - 1.43, 0.41, 0.055, 0.095);
        }
      }
    }
    if (entry || exit) portal(b, m, entry ? -HALF + 0.32 : HALF - 0.32, entry ? -1 : 1, night);
    return b.finish(`tunnel-${style.id}-${section}`);
  }

  return (styleIndex, section) => {
    const style = TUNNEL_WALL_STYLES[styleIndex];
    const key = `${style.id}:${section}`;
    if (!templates.has(key)) templates.set(key, build(style, section));
    return templates.get(key).clone();
  };
}
