import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { LANE_COUNT, LANE_WIDTH, SEGMENT_LENGTH } from '../core/constants.js';

/**
 * 城市环境：两侧建筑、人行道、护栏、路灯、树木、广告牌、远景天际线、云。
 *
 * 与赛道的关系：
 *   - 所有环境物与赛道共用 state.speed * deltaTime，沿 -Z 移动（云用慢速视差）；
 *   - 人行道 / 护栏按 SEGMENT_LENGTH 分段循环，保证无缝隙；
 *   - 建筑与路边设施各自独立成池，越过回收边界后重新随机外观并接到最远处。
 *
 * 性能约定（本轮外观升级的重点）：
 *   所有静态细节都按"材质"合并成一个几何体。一栋楼看着有几十个窗格、腰线、
 *   屋顶设备，实际只占 3 个 Mesh；一段护栏有横梁 + 立柱，也只占 1 个 Mesh。
 *   实例之间只切换共享 geometry / material 的引用，运行中不新建 Mesh / Geometry。
 *
 * 安全边界：赛道半宽 4.5，所有近景建筑内侧边缘至少留到 8.5，
 * 路灯 / 树 / 广告牌一律站在人行道外沿，绝不侵入道路和障碍物活动区域。
 */

const TRACK_HALF_WIDTH = (LANE_COUNT * LANE_WIDTH) / 2; // 4.5
const SIDEWALK_WIDTH = 2.6; // 人行道宽（从 4.5 到 7.1）
const SIDEWALK_HEIGHT = 0.16;

const SPAWN_Z = 150; // 初始铺设的最远端
const RECYCLE_Z = -35; // 越过这里就回收（在摄像机身后，看不见）
const LOOP_COUNT = 14; // 人行道 / 护栏的分段数
const BUILDING_COUNT = 22; // 近景建筑
const SKYLINE_COUNT = 12; // 远景天际线（更远、更高、更淡，靠雾自然分层）
const PROP_COUNT = { lamp: 12, tree: 16, billboard: 8 };
const CLOUD_COUNT = 14;

const SEED = 42424242; // 固定种子：每次运行的城市布局一致，方便对比调试
const PROTO_SEED = 987654321; // 原型生成用独立随机，不干扰布局序列

// ---------- 配色（明亮低饱和卡通风格，但比原来多几层明暗） ----------
const COLORS = {
  walls: [0xe9e2d6, 0xdce7f0, 0xf3ded0, 0xd8e6dd, 0xe6dff0, 0xf2e9c9, 0xd9dee6, 0xf0d9d0],
  skyline: [0xb9c9d6, 0xc7d3dd, 0xb0c2d2, 0xcbd8e2],
  glassDark: 0x7fa8c9, // 暗窗（受光的玻璃）
  glassLit: 0xffe3a0, // 亮窗（不受光照影响，像屋里开着灯）
  greenery: 0x6aab74, // 楼前绿化（灌木丛），填补人行道与楼体之间的空白草地
  sidewalk: 0xded7c9,
  kerb: 0xb9b1a1,
  fence: 0x8fb3d9,
  marking: 0xf2c14e, // 靠赛道的黄色警示带
  lampPole: 0x5b6570,
  lampGlow: 0xfff2b0,
  treeTrunk: 0x8b6b4a,
  treeLeaves: [0x6cbf7c, 0x57a86a, 0x8fce88, 0x4f9d76],
  billboardFrame: 0x515b68,
  billboardGlow: 0xfff0c2,
  cloud: 0xffffff,
};

/** 线性同余随机（与项目其他模块一致，序列可复现） */
function createRandom(seed) {
  let value = seed;
  return function next() {
    value = (value * 1103515245 + 12345) % 2147483648;
    return value / 2147483648;
  };
}

/** 造一个盒子并把位置烘焙进几何（供合并用） */
function box(w, h, d, x, y, z) {
  const g = new THREE.BoxGeometry(w, h, d);
  g.translate(x, y, z);
  return g;
}

/** 带顶点色的盒子：用于广告牌图案，一套几何里就能有多种颜色 */
function coloredBox(w, h, d, x, y, z, hex) {
  const g = box(w, h, d, x, y, z);
  const c = new THREE.Color(hex);
  const n = g.attributes.position.count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    arr[i * 3] = c.r;
    arr[i * 3 + 1] = c.g;
    arr[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return g;
}

/** 合并并断言成功（mergeGeometries 属性不一致时会返回 null，必须尽早暴露） */
function merged(parts, label) {
  const g = mergeGeometries(parts);
  if (!g) throw new Error(`城市几何合并失败: ${label}`);
  return g;
}

// ============================================================
// 建筑原型：预生成 8 套，每套 = 3 个按材质合并的几何
// ============================================================
const PROTOTYPES = [
  { width: 6, depth: 6, floors: 4, cols: 3, winH: 1.0, roof: 'tank' },
  { width: 8, depth: 7, floors: 6, cols: 4, winH: 1.1, roof: 'setback' },
  { width: 7, depth: 8, floors: 8, cols: 3, winH: 1.2, roof: 'antenna' },
  { width: 10, depth: 7, floors: 5, cols: 5, winH: 1.0, roof: 'units' },
  { width: 6, depth: 6, floors: 10, cols: 3, winH: 1.15, roof: 'setback' },
  { width: 9, depth: 9, floors: 7, cols: 4, winH: 1.25, roof: 'tank' },
  { width: 5, depth: 7, floors: 12, cols: 3, winH: 1.0, roof: 'antenna' },
  { width: 11, depth: 8, floors: 4, cols: 5, winH: 1.3, roof: 'units' },
];

/**
 * 生成一套建筑原型。
 *   wall      墙体 / 基座 / 檐口 / 楼层腰线 / 窗格竖框 / 屋顶设备（可换墙色）
 *   glassDark 每面每层一条通长深色玻璃带
 *   glassLit  随机亮起的窗格（叠在玻璃带外侧）
 * 竖框把玻璃带切成一格格窗户，所以只需要 3 个 Mesh 就有"整面窗格"的效果。
 */
function buildBuildingPrototype(cfg, rand) {
  const { width, depth, floors, cols, winH, roof } = cfg;
  const floorH = 2.7;
  const height = floors * floorH;
  const wall = [];
  const glassDark = [];
  const glassLit = [];

  // 主体 + 基座 + 檐口
  wall.push(box(width, height, depth, 0, height / 2, 0));
  wall.push(box(width + 0.5, 0.5, depth + 0.5, 0, 0.25, 0));
  wall.push(box(width + 0.55, 0.42, depth + 0.55, 0, height + 0.21, 0));
  // 楼层腰线：让高楼有明确的分层，而不是一根纯色柱子
  for (let f = 1; f < floors; f++) {
    wall.push(box(width + 0.1, 0.09, depth + 0.1, 0, f * floorH, 0));
  }
  // 底部一圈挑檐（裙房感）
  wall.push(box(width + 1.1, 0.28, depth + 1.1, 0, 2.5, 0));

  // 窗：±x 两面 + -z 面（相机沿 +Z 观察，+z 面永远背对镜头，不做）
  const spanX = depth * 0.86;
  const spanZ = width * 0.86;
  for (let f = 0; f < floors; f++) {
    const fy = f * floorH + floorH * 0.58;

    for (const side of [-1, 1]) {
      glassDark.push(box(0.04, winH, spanX, side * (width / 2 + 0.04), fy, 0));
      for (let c = 0; c <= cols; c++) {
        const z = -spanX / 2 + (spanX / cols) * c;
        wall.push(box(0.07, winH + 0.14, 0.08, side * (width / 2 + 0.075), fy, z));
      }
      for (let c = 0; c < cols; c++) {
        if (rand() < 0.32) {
          const z = -spanX / 2 + (spanX / cols) * (c + 0.5);
          glassLit.push(box(0.05, winH - 0.14, spanX / cols - 0.14,
            side * (width / 2 + 0.095), fy, z));
        }
      }
    }

    glassDark.push(box(spanZ, winH, 0.04, 0, fy, -(depth / 2 + 0.04)));
    for (let c = 0; c <= cols; c++) {
      const x = -spanZ / 2 + (spanZ / cols) * c;
      wall.push(box(0.08, winH + 0.14, 0.07, x, fy, -(depth / 2 + 0.075)));
    }
    for (let c = 0; c < cols; c++) {
      if (rand() < 0.32) {
        const x = -spanZ / 2 + (spanZ / cols) * (c + 0.5);
        glassLit.push(box(spanZ / cols - 0.14, winH - 0.14, 0.05,
          x, fy, -(depth / 2 + 0.095)));
      }
    }
  }

  // 屋顶：女儿墙 + 设备箱 +（可选）水塔/天线/退台
  wall.push(box(width + 0.3, 0.55, 0.16, 0, height + 0.55, -depth / 2));
  wall.push(box(width + 0.3, 0.55, 0.16, 0, height + 0.55, depth / 2));
  for (const side of [-1, 1]) {
    wall.push(box(0.16, 0.55, depth + 0.3, side * width / 2, height + 0.55, 0));
  }
  const units = 2 + Math.floor(rand() * 2);
  for (let i = 0; i < units; i++) {
    const w = 0.9 + rand() * 0.9;
    const h = 0.5 + rand() * 0.7;
    wall.push(box(w, h, w, (rand() - 0.5) * (width - 2), height + 0.42 + h / 2,
      (rand() - 0.5) * (depth - 2)));
  }
  if (roof === 'antenna' || roof === 'tank') {
    const ax = (rand() - 0.5) * width * 0.4;
    wall.push(box(0.09, 2.2, 0.09, ax, height + 1.4, 0));
    wall.push(box(0.36, 0.18, 0.36, ax, height + 2.55, 0));
  }
  if (roof === 'setback') {
    wall.push(box(width * 0.6, 1.8, depth * 0.6, 0, height + 1.2, 0));
  }

  // glassLit 可能一套都没亮窗 -> 补一个兜底，避免合并空数组
  if (glassLit.length === 0) {
    glassLit.push(box(0.05, winH - 0.14, 0.3, width / 2 + 0.095, floorH * 0.58, 0));
  }

  // 楼前绿化：两侧各摆 1~2 丛压扁的低模灌木。
  // 放在 ±x 两侧（而不是只放内侧），这样无论建筑落在赛道左边还是右边，
  // 靠赛道那一侧都有绿化，不会出现"楼前光秃秃一片绿"。
  const greenery = [];
  const bushCount = 2 + Math.floor(rand() * 3);
  for (let i = 0; i < bushCount; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const r = 0.55 + rand() * 0.55;
    const g = new THREE.IcosahedronGeometry(1, 0);
    g.scale(r * 1.15, r * 0.85, r * 1.15);
    g.translate(
      side * (width / 2 + 0.45 + rand() * 0.4),
      r * 0.7,
      (rand() - 0.5) * depth * 0.7
    );
    greenery.push(g);
  }

  return {
    wall: merged(wall, 'building-wall'),
    glassDark: merged(glassDark, 'building-glassDark'),
    glassLit: merged(glassLit, 'building-glassLit'),
    greenery: merged(greenery, 'building-greenery'),
    width,
    depth,
    height,
  };
}

// ============================================================
// 人行道 / 护栏：按材质合并，每段 4 个 Mesh（两侧合在一起）
// ============================================================
function buildLoopGeometry() {
  const L = SEGMENT_LENGTH;
  const sidewalk = [];
  const kerb = [];
  const fence = [];
  const marking = [];

  for (const side of [-1, 1]) {
    const cx = side * (TRACK_HALF_WIDTH + SIDEWALK_WIDTH / 2);
    sidewalk.push(box(SIDEWALK_WIDTH, SIDEWALK_HEIGHT, L, cx, SIDEWALK_HEIGHT / 2, 0));
    kerb.push(box(0.28, SIDEWALK_HEIGHT + 0.06, L,
      side * (TRACK_HALF_WIDTH + 0.14), (SIDEWALK_HEIGHT + 0.06) / 2, 0));

    // 护栏：上/中两道横梁 + 踢脚板 + 每隔 2.4m 一根立柱（不再是"一整片墙"）
    const fx = side * (TRACK_HALF_WIDTH + SIDEWALK_WIDTH - 0.12);
    fence.push(box(0.09, 0.09, L, fx, 0.78, 0));
    fence.push(box(0.07, 0.07, L, fx, 0.42, 0));
    fence.push(box(0.12, 0.16, L, fx, 0.08, 0));
    const posts = Math.round(L / 2.4);
    for (let i = 0; i < posts; i++) {
      fence.push(box(0.09, 0.8, 0.09, fx, 0.4, -L / 2 + (L / posts) * i));
    }

    // 靠赛道一侧的黄色警示带
    marking.push(box(0.16, 0.012, L, side * (TRACK_HALF_WIDTH + 0.42),
      SIDEWALK_HEIGHT + 0.008, 0));
    // 人行道砖缝：很浅的细线，只提供纹理感，不影响任何判定
    const seams = Math.round(L / 2);
    for (let i = 1; i < seams; i++) {
      kerb.push(box(SIDEWALK_WIDTH - 0.3, 0.008, 0.04, cx,
        SIDEWALK_HEIGHT + 0.006, -L / 2 + (L / seams) * i));
    }
  }

  return {
    sidewalk: merged(sidewalk, 'loop-sidewalk'),
    kerb: merged(kerb, 'loop-kerb'),
    fence: merged(fence, 'loop-fence'),
    marking: merged(marking, 'loop-marking'),
  };
}

// ============================================================
// 路边设施几何
// ============================================================
function buildTreeGeometry() {
  // 树干（圆柱）+ 方形树池，两者都是 indexed、属性一致，可合并
  const trunk = new THREE.CylinderGeometry(0.16, 0.22, 1.8, 6);
  trunk.translate(0, 0.9, 0);
  const pot = box(0.9, 0.16, 0.9, 0, 0.08, 0);
  const trunkParts = [trunk, pot];

  // 树冠：4 团低模球错落堆叠，比单个球自然得多
  const blobs = [
    [0, 2.55, 0, 1.15],
    [-0.55, 2.25, 0.18, 0.8],
    [0.5, 2.3, -0.2, 0.85],
    [0.05, 3.15, 0.1, 0.72],
  ];
  const crown = blobs.map(([x, y, z, s]) => {
    const g = new THREE.IcosahedronGeometry(1, 0);
    g.scale(s * 1.05, s * 0.85, s * 1.05);
    g.translate(x, y, z);
    return g;
  });

  return { trunk: merged(trunkParts, 'tree-trunk'), crown: merged(crown, 'tree-crown') };
}

function buildLampGeometry() {
  const structure = [];
  const pole = new THREE.CylinderGeometry(0.08, 0.11, 4.2, 6);
  pole.translate(0, 2.1, 0);
  structure.push(pole);
  structure.push(box(0.42, 0.16, 0.42, 0, 0.08, 0)); // 底座
  // 双臂路灯：两边都有灯，不用按左右侧镜像
  for (const side of [-1, 1]) {
    structure.push(box(1.0, 0.07, 0.07, side * 0.5, 4.15, 0)); // 横臂
    structure.push(box(0.52, 0.18, 0.3, side * 0.95, 4.06, 0)); // 灯罩
  }
  const bulbs = [];
  for (const side of [-1, 1]) {
    bulbs.push(box(0.38, 0.06, 0.22, side * 0.95, 3.96, 0));
  }
  return { structure: merged(structure, 'lamp-structure'), bulbs: merged(bulbs, 'lamp-bulbs') };
}

/** 广告牌：3 套原创抽象图案（非真实品牌），图案用顶点色合并成一个几何 */
function buildBillboardGeometry(variant) {
  const frame = [];
  const glow = [];
  const art = [];

  for (const side of [-1, 1]) {
    frame.push(box(0.16, 2.4, 0.16, side * 1.35, 1.2, 0)); // 支腿
    frame.push(box(0.1, 1.2, 0.1, side * 1.0, 1.9, 0)); // 斜撑
  }
  frame.push(box(3.8, 2.4, 0.18, 0, 3.4, 0)); // 板面
  frame.push(box(3.5, 2.1, 0.06, 0, 3.4, 0.12)); // 深色内框

  // 发光边框 + 顶部射灯
  glow.push(box(3.8, 0.09, 0.06, 0, 4.62, 0.14));
  glow.push(box(3.8, 0.09, 0.06, 0, 2.18, 0.14));
  for (const side of [-1, 1]) {
    glow.push(box(0.09, 2.4, 0.06, side * 1.86, 3.4, 0.14));
    glow.push(box(0.34, 0.12, 0.22, side * 1.1, 4.78, 0.2));
  }

  if (variant === 0) {
    art.push(coloredBox(1.0, 1.7, 0.05, -1.0, 3.4, 0.17, 0xff8a3d));
    art.push(coloredBox(0.9, 1.7, 0.05, 0.1, 3.4, 0.17, 0x4d96ff));
    art.push(coloredBox(0.8, 1.7, 0.05, 1.15, 3.4, 0.17, 0xffd24a));
  } else if (variant === 1) {
    art.push(coloredBox(3.3, 1.9, 0.05, 0, 3.4, 0.17, 0x2f6fd0));
    art.push(coloredBox(2.3, 0.22, 0.05, -0.25, 3.85, 0.2, 0xffffff));
    art.push(coloredBox(1.6, 0.16, 0.05, -0.6, 3.4, 0.2, 0xdfe9ff));
    art.push(coloredBox(1.1, 0.16, 0.05, -0.85, 3.05, 0.2, 0xffd24a));
  } else {
    const palette = [0xff8a3d, 0x4d96ff, 0xffd24a, 0x57c785];
    for (let i = 0; i < 4; i++) {
      for (let j = 0; j < 2; j++) {
        art.push(coloredBox(0.7, 0.75, 0.05, -1.35 + i * 0.9, 3.05 + j * 0.8,
          0.17, palette[(i + j) % 4]));
      }
    }
  }

  return {
    frame: merged(frame, 'billboard-frame'),
    art: merged(art, 'billboard-art'),
    glow: merged(glow, 'billboard-glow'),
  };
}

function buildCloudGeometry(rand) {
  const count = 3 + Math.floor(rand() * 3);
  const parts = [];
  for (let i = 0; i < count; i++) {
    const g = new THREE.IcosahedronGeometry(1, 0);
    const s = 1.6 + rand() * 1.8;
    g.scale(s * 1.5, s * 0.55, s);
    g.translate((i - count / 2) * 1.9 + (rand() - 0.5),
      (rand() - 0.5) * 0.5, (rand() - 0.5) * 1.2);
    parts.push(g);
  }
  return merged(parts, 'cloud');
}

// ============================================================
// 管理器
// ============================================================
export function createCityManager(scene, state) {
  const group = new THREE.Group();
  group.name = 'city';
  scene.add(group);

  const random = createRandom(SEED);
  const randomRange = (min, max) => min + random() * (max - min);
  const protoRandom = createRandom(PROTO_SEED);

  // ---------- 共用材质 ----------
  const wallMaterials = COLORS.walls.map((c) => new THREE.MeshLambertMaterial({ color: c }));
  const skylineMaterials = COLORS.skyline.map((c) => new THREE.MeshLambertMaterial({ color: c }));
  const leafMaterials = COLORS.treeLeaves.map((c) => new THREE.MeshLambertMaterial({ color: c }));
  const materials = {
    glassDark: new THREE.MeshLambertMaterial({ color: COLORS.glassDark }),
    glassLit: new THREE.MeshBasicMaterial({ color: COLORS.glassLit }), // 恒亮，像屋内开灯
    greenery: new THREE.MeshLambertMaterial({ color: COLORS.greenery }),
    sidewalk: new THREE.MeshLambertMaterial({ color: COLORS.sidewalk }),
    kerb: new THREE.MeshLambertMaterial({ color: COLORS.kerb }),
    fence: new THREE.MeshLambertMaterial({ color: COLORS.fence }),
    marking: new THREE.MeshLambertMaterial({ color: COLORS.marking }),
    lampPole: new THREE.MeshLambertMaterial({ color: COLORS.lampPole }),
    lampGlow: new THREE.MeshBasicMaterial({ color: COLORS.lampGlow }),
    treeTrunk: new THREE.MeshLambertMaterial({ color: COLORS.treeTrunk }),
    billboardFrame: new THREE.MeshLambertMaterial({ color: COLORS.billboardFrame }),
    billboardArt: new THREE.MeshLambertMaterial({ vertexColors: true }),
    billboardGlow: new THREE.MeshBasicMaterial({ color: COLORS.billboardGlow }),
    cloud: new THREE.MeshBasicMaterial({
      color: COLORS.cloud, transparent: true, opacity: 0.82, depthWrite: false,
    }),
  };

  // ---------- 一次性生成共享几何 ----------
  const prototypes = PROTOTYPES.map((cfg) => buildBuildingPrototype(cfg, protoRandom));
  const loopGeo = buildLoopGeometry();
  const treeGeo = buildTreeGeometry();
  const lampGeo = buildLampGeometry();
  const billboards = [0, 1, 2].map((v) => buildBillboardGeometry(v));
  const cloudGeometries = Array.from({ length: 5 }, () => buildCloudGeometry(protoRandom));

  // ============================================================
  // 1. 人行道 + 护栏：分段循环
  // ============================================================
  const loops = [];
  for (let i = 0; i < LOOP_COUNT; i++) {
    const root = new THREE.Group();
    root.name = 'city-loop';
    root.add(new THREE.Mesh(loopGeo.sidewalk, materials.sidewalk));
    root.add(new THREE.Mesh(loopGeo.kerb, materials.kerb));
    root.add(new THREE.Mesh(loopGeo.fence, materials.fence));
    root.add(new THREE.Mesh(loopGeo.marking, materials.marking));
    const z = -20 + i * SEGMENT_LENGTH + SEGMENT_LENGTH / 2;
    root.position.z = z;
    group.add(root);
    loops.push({ root, z });
  }

  // ============================================================
  // 2. 建筑（近景 + 远景天际线），统一池化
  // ============================================================
  const buildings = [];
  for (let i = 0; i < BUILDING_COUNT + SKYLINE_COUNT; i++) {
    const root = new THREE.Group();
    root.name = i < BUILDING_COUNT ? 'city-building' : 'city-skyline';
    const wall = new THREE.Mesh(prototypes[0].wall, wallMaterials[0]);
    const glassDark = new THREE.Mesh(prototypes[0].glassDark, materials.glassDark);
    const glassLit = new THREE.Mesh(prototypes[0].glassLit, materials.glassLit);
    const greenery = new THREE.Mesh(prototypes[0].greenery, materials.greenery);
    root.add(wall, glassDark, glassLit, greenery);
    group.add(root);
    buildings.push({
      root, wall, glassDark, glassLit, greenery,
      far: i >= BUILDING_COUNT, z: 0, halfDepth: 0,
    });
  }

  /** 随机化一栋建筑：换原型几何、换墙色、换位、换缩放 */
  function randomizeBuilding(building, z) {
    const proto = prototypes[Math.floor(random() * prototypes.length)];
    building.wall.geometry = proto.wall;
    building.glassDark.geometry = proto.glassDark;
    building.glassLit.geometry = proto.glassLit;
    building.greenery.geometry = proto.greenery;

    const palette = building.far ? skylineMaterials : wallMaterials;
    building.wall.material = palette[Math.floor(random() * palette.length)];

    const side = random() < 0.5 ? -1 : 1;
    const innerEdge = building.far
      ? randomRange(26, 52)
      : randomRange(TRACK_HALF_WIDTH + 4, TRACK_HALF_WIDTH + 16);
    const scale = building.far ? randomRange(1.5, 2.4) : randomRange(0.9, 1.15);
    const width = proto.width * scale;

    building.root.position.set(side * (innerEdge + width / 2), 0, z);
    building.root.scale.setScalar(scale);
    building.z = z;
    building.halfDepth = (proto.depth * scale) / 2;
  }

  // 初始铺设
  {
    let z = -20;
    for (const building of buildings) {
      z += randomRange(building.far ? 16 : 10, building.far ? 40 : 34);
      randomizeBuilding(building, z);
    }
    let maxZ = -Infinity;
    for (const b of buildings) maxZ = Math.max(maxZ, b.z);
    const shift = Math.min(0, SPAWN_Z - maxZ);
    if (shift < 0) {
      for (const b of buildings) {
        b.z += shift;
        b.root.position.z = b.z;
      }
    }
  }

  // ============================================================
  // 3. 路边设施：路灯 / 树 / 广告牌
  // ============================================================
  function createLamp() {
    const root = new THREE.Group();
    root.add(new THREE.Mesh(lampGeo.structure, materials.lampPole));
    root.add(new THREE.Mesh(lampGeo.bulbs, materials.lampGlow));
    return root;
  }

  function createTree() {
    const root = new THREE.Group();
    root.add(new THREE.Mesh(treeGeo.trunk, materials.treeTrunk));
    const crown = new THREE.Mesh(treeGeo.crown, leafMaterials[0]);
    root.add(crown);
    root.userData.crown = crown;
    return root;
  }

  function createBillboard() {
    const root = new THREE.Group();
    root.add(new THREE.Mesh(billboards[0].frame, materials.billboardFrame));
    const art = new THREE.Mesh(billboards[0].art, materials.billboardArt);
    root.add(art);
    root.add(new THREE.Mesh(billboards[0].glow, materials.billboardGlow));
    root.userData.art = art;
    return root;
  }

  const propFactories = { lamp: createLamp, tree: createTree, billboard: createBillboard };
  const props = { lamp: [], tree: [], billboard: [] };
  const propInnerX = {
    lamp: TRACK_HALF_WIDTH + 1.9,
    tree: TRACK_HALF_WIDTH + 3.6,
    billboard: TRACK_HALF_WIDTH + 3.2,
  };
  const propGap = { lamp: [16, 26], tree: [14, 30], billboard: [54, 96] };

  for (const type of Object.keys(propFactories)) {
    for (let i = 0; i < PROP_COUNT[type]; i++) {
      const root = propFactories[type]();
      root.name = `city-${type}`;
      group.add(root);
      props[type].push({ root, z: 0, halfDepth: 1 });
    }
  }

  function placeProp(type, item, z) {
    const side = random() < 0.5 ? -1 : 1;
    const jitter = randomRange(-0.5, 0.5);
    item.root.position.set(side * (propInnerX[type] + jitter), 0, z);
    item.root.rotation.y = type === 'billboard' ? (side > 0 ? -Math.PI / 2 : Math.PI / 2) : 0;
    const scale = type === 'tree' ? randomRange(0.8, 1.25) : randomRange(0.92, 1.08);
    item.root.scale.setScalar(scale);

    // 每次回收后换一套外观，避免"一整排完全一样"
    if (type === 'tree') {
      item.root.userData.crown.material = leafMaterials[Math.floor(random() * leafMaterials.length)];
    } else if (type === 'billboard') {
      const v = billboards[Math.floor(random() * billboards.length)];
      item.root.userData.art.geometry = v.art;
    }

    item.z = z;
    item.halfDepth = type === 'billboard' ? 1.8 : 0.8;
  }

  for (const type of Object.keys(props)) {
    const [minGap, maxGap] = propGap[type];
    let z = -20;
    for (const item of props[type]) {
      z += randomRange(minGap, maxGap);
      placeProp(type, item, z);
    }
  }

  // ============================================================
  // 4. 云：高空慢速视差，纯装饰
  // ============================================================
  const clouds = [];
  for (let i = 0; i < CLOUD_COUNT; i++) {
    const root = new THREE.Mesh(cloudGeometries[i % cloudGeometries.length], materials.cloud);
    root.name = 'city-cloud';
    group.add(root);
    clouds.push({ root, z: 0 });
  }

  function placeCloud(cloud, z) {
    const side = random() < 0.5 ? -1 : 1;
    const s = randomRange(0.8, 1.8);
    cloud.root.position.set(side * randomRange(16, 72), randomRange(24, 46), z);
    cloud.root.scale.set(s, s * randomRange(0.7, 1.1), s);
    cloud.z = z;
  }

  {
    let z = -40;
    for (const cloud of clouds) {
      z += randomRange(12, 26);
      placeCloud(cloud, z);
    }
  }

  // ============================================================
  // 5. 每帧更新
  // ============================================================
  function update(deltaTime) {
    const moveDistance = state.speed * deltaTime;

    // 5.1 人行道 / 护栏：整体后移，越界的接到最远端
    let farthestLoop = -Infinity;
    for (const loop of loops) {
      loop.z -= moveDistance;
      loop.root.position.z = loop.z;
      if (loop.z > farthestLoop) farthestLoop = loop.z;
    }
    for (const loop of loops) {
      if (loop.z + SEGMENT_LENGTH / 2 < RECYCLE_Z) {
        farthestLoop += SEGMENT_LENGTH;
        loop.z = farthestLoop;
        loop.root.position.z = loop.z;
      }
    }

    // 5.2 建筑：移动 + 回收重排
    let farthestBuilding = -Infinity;
    for (const building of buildings) {
      building.z -= moveDistance;
      building.root.position.z = building.z;
      if (building.z > farthestBuilding) farthestBuilding = building.z;
    }
    for (const building of buildings) {
      if (building.z + building.halfDepth < RECYCLE_Z) {
        const z = farthestBuilding + building.halfDepth + randomRange(8, 26);
        randomizeBuilding(building, z);
        farthestBuilding = z;
      }
    }

    // 5.3 路边设施
    for (const type of Object.keys(props)) {
      const list = props[type];
      const [minGap, maxGap] = propGap[type];
      let farthest = -Infinity;
      for (const item of list) {
        item.z -= moveDistance;
        item.root.position.z = item.z;
        if (item.z > farthest) farthest = item.z;
      }
      for (const item of list) {
        if (item.z + item.halfDepth < RECYCLE_Z) {
          const z = farthest + randomRange(minGap, maxGap);
          placeProp(type, item, z);
          farthest = z;
        }
      }
    }

    // 5.4 云：只按 12% 的速度移动，形成"远处慢、近处快"的视差
    let farthestCloud = -Infinity;
    for (const cloud of clouds) {
      cloud.z -= moveDistance * 0.12;
      cloud.root.position.z = cloud.z;
      if (cloud.z > farthestCloud) farthestCloud = cloud.z;
    }
    for (const cloud of clouds) {
      if (cloud.z < -70) {
        const z = farthestCloud + randomRange(24, 48);
        placeCloud(cloud, z);
        farthestCloud = z;
      }
    }
  }

  /** 环境是纯装饰且循环无缝，重开时无需重置位置，保留接口即可 */
  function clear() {}

  function stats() {
    let meshes = 0;
    group.traverse((object) => {
      if (object.isMesh) meshes++;
    });
    return {
      loops: loops.length,
      buildings: buildings.length,
      lamps: props.lamp.length,
      trees: props.tree.length,
      billboards: props.billboard.length,
      clouds: clouds.length,
      meshes,
      totalObjects: group.children.length,
    };
  }

  return { update, clear, stats };
}
