import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { contactShadow, paintedSurface, stationSign, weatherParticle } from './paintedTextures.js';
import { SEGMENT_LENGTH } from '../core/constants.js';
import { createShrineScenery } from './shrineScenery.js';
import { snowLayout } from './snowSequence.js';
import { createNaturalScenery } from './naturalScenery.js';
import { animateWildlife, bindWildlife, createWildlife } from './roadsideWildlife.js';
import { CAMPUS_PLACES, createCampusScenery } from './campusScenery.js';
import { createRouteEntrances } from './routeEntrances.js';
import { addLandmark, hasLandmark } from './routeArchitecture.js';

/**
 * 环境主题导演：只负责可见场景，不参与碰撞、计分和难度。
 *
 * 每局从日式校园的晨光出发，按有效游戏时间进入雨林、黄昏山道和雪夜神社，
 * 再循环回校园。赛道两侧装饰按固定长度循环，天空、雾、灯光和天气则连续混合。
 */

const TRANSITION_SECONDS = 9;
const CHUNK_LENGTH = 32;
const CHUNK_COUNT = 10;
const CHUNK_START_Z = -20;
const CHUNK_TRAVEL = CHUNK_LENGTH * CHUNK_COUNT;
const ROUTE_LAYOUTS = 16;
const TUNNEL_OUTER_X = 6.32;

const THEMES = [
  {
    id: 'campus',
    name: '晨光校园',
    duration: 55,
    skyTop: 0x689eae,
    skyMid: 0xf6cba3,
    skyBottom: 0xffb787,
    fog: 0xd8b7a3,
    fogNear: 36,
    fogFar: 190,
    ground: 0x819164,
    ambient: 0xffefde,
    ambientIntensity: 0.70,
    hemiSky: 0xc5dfe6,
    hemiGround: 0x6d7981,
    hemiIntensity: 0.86,
    sun: 0xffd4a0,
    sunIntensity: 1.40,
    sunPosition: [12, 9, -9],
    weather: 'petals',
  },
  {
    id: 'forest',
    name: '雨林旧线',
    duration: 65,
    skyTop: 0x39596a,
    skyMid: 0x789098,
    skyBottom: 0xa8b9ad,
    fog: 0x718982,
    fogNear: 25,
    fogFar: 155,
    ground: 0x4d6f52,
    ambient: 0xc9d8d5,
    ambientIntensity: 0.59,
    hemiSky: 0x8fa8ac,
    hemiGround: 0x304c39,
    hemiIntensity: 0.65,
    sun: 0xc7d6d2,
    sunIntensity: 0.72,
    sunPosition: [7, 13, -8],
    weather: 'rain',
  },
  {
    id: 'mountain',
    name: '黄昏山道',
    duration: 55,
    skyTop: 0x545584,
    skyMid: 0xc98977,
    skyBottom: 0xf1c08f,
    fog: 0xb18b78,
    fogNear: 35,
    fogFar: 190,
    ground: 0x746c52,
    ambient: 0xe3d1dc,
    ambientIntensity: 0.65,
    hemiSky: 0xdfb5a5,
    hemiGround: 0x8b8291,
    hemiIntensity: 0.71,
    sun: 0xffb06a,
    sunIntensity: 0.88,
    sunPosition: [-11, 8, -5],
    weather: 'leaves',
  },
  {
    id: 'shrine',
    name: '雪夜神社',
    duration: 70,
    skyTop: 0x071127,
    skyMid: 0x14264b,
    skyBottom: 0x34466a,
    fog: 0x334366,
    fogNear: 35,
    fogFar: 168,
    ground: 0xcbd8e2,
    ambient: 0xa8bfe8,
    ambientIntensity: 0.65,
    hemiSky: 0x9db9ef,
    hemiGround: 0x29364b,
    hemiIntensity: 0.75,
    sun: 0xb9d1ff,
    sunIntensity: 0.70,
    sunPosition: [-7, 15, -5],
    weather: 'snow',
  },
];

const CYCLE_SECONDS = THEMES.reduce((sum, theme) => sum + theme.duration, 0);

const WEATHER_STYLES = {
  petals: { color: 0xffc3d3, count: 130, size: 0.13, fall: 0.55, drift: 1.25 },
  rain: { color: 0xb7dfe7, count: 225, size: 0.29, fall: 17, drift: 0.48 },
  leaves: { color: 0xe5a34e, count: 120, size: 0.15, fall: 1.15, drift: 1.75 },
  snow: { color: 0xe5eeff, count: 270, size: 0.14, fall: 1.25, drift: 0.72 },
};

const REGIONAL_GRADES = [
  [0x8dbfce, 0xffd6ab, 0xd9b8a1, 0xffdb9d, 0.10],
  [0x6f9d9e, 0xc6d7b9, 0x9ab0a0, 0xe2e4b2, 0.24],
  [0x7e6c92, 0xe4b08f, 0xc99c8c, 0xffca8b, 0.18],
  [0x202d58, 0x597196, 0x465974, 0xc4defe, 0.15],
].map(([top, horizon, fog, light, gain]) => ({
  top: new THREE.Color(top), horizon: new THREE.Color(horizon),
  fog: new THREE.Color(fog), light: new THREE.Color(light), gain,
}));

function smoothstep(value) {
  const t = Math.min(1, Math.max(0, value));
  return t * t * (3 - 2 * t);
}

function createRandom(seed) {
  let value = seed;
  return function next() {
    value = (value * 1103515245 + 12345) % 2147483648;
    return value / 2147483648;
  };
}

function themeWeightsAt(seconds) {
  const wrapped = ((seconds % CYCLE_SECONDS) + CYCLE_SECONDS) % CYCLE_SECONDS;
  let cursor = 0;
  let current = 0;

  for (let i = 0; i < THEMES.length; i++) {
    const end = cursor + THEMES[i].duration;
    if (wrapped < end || i === THEMES.length - 1) {
      current = i;
      break;
    }
    cursor = end;
  }

  const theme = THEMES[current];
  const localTime = wrapped - cursor;
  const transitionStart = theme.duration - TRANSITION_SECONDS;
  const blend = localTime <= transitionStart
    ? 0
    : smoothstep((localTime - transitionStart) / TRANSITION_SECONDS);
  const next = (current + 1) % THEMES.length;
  const weights = [0, 0, 0, 0];
  weights[current] = 1 - blend;
  weights[next] = blend;

  return {
    current,
    next,
    localTime,
    dominant: blend >= 0.5 ? next : current,
    weights,
  };
}

export function regionAtTime(seconds) {
  return THEMES[themeWeightsAt(seconds).dominant].id;
}

/**
 * @param getTunnelPlans 可选：返回当前隧道计划数组 [{ start, length, type }]。
 *   用于「隧道感知装饰剔除」——见 chunkOverlapsTunnel。
 */
export function createEnvironmentManager(scene, state, getTunnelPlans, getTunnelRoofs) {
  const root = new THREE.Group();
  root.name = 'environment-director';
  scene.add(root);

  const city = scene.getObjectByName('city');
  if (city) city.visible = false;

  const lights = {
    ambient: null,
    hemi: null,
    sun: null,
  };
  let ground = null;
  scene.traverse((object) => {
    if (object.isAmbientLight) lights.ambient = object;
    if (object.isHemisphereLight) lights.hemi = object;
    if (object.isDirectionalLight) lights.sun = object;
    if (object.isMesh && object.geometry?.type === 'PlaneGeometry' && object.position.y < -0.1) {
      ground = object;
    }
  });

  const sky = scene.getObjectByName('sky-gradient');
  const skyUniforms = {
    skyTop: { value: new THREE.Color(THEMES[0].skyTop) },
    skyMid: { value: new THREE.Color(THEMES[0].skyMid) },
    skyBottom: { value: new THREE.Color(THEMES[0].skyBottom) },
    daylight: { value: 1 },
    cloudLight: { value: 1 },
    moonlight: { value: 0 },
    skyTime: { value: 0 },
  };
  if (sky) {
    sky.material.dispose();
    sky.material = new THREE.ShaderMaterial({
      uniforms: skyUniforms,
      vertexShader: `
        varying vec3 vSkyPoint;
        void main() {
          vec4 worldPosition = modelMatrix * vec4(position, 1.0);
          vSkyPoint = worldPosition.xyz;
          gl_Position = projectionMatrix * viewMatrix * worldPosition;
        }
      `,
      fragmentShader: `
        uniform vec3 skyTop;
        uniform vec3 skyMid;
        uniform vec3 skyBottom;
        uniform float daylight;
        uniform float cloudLight;
        uniform float moonlight;
        uniform float skyTime;
        varying vec3 vSkyPoint;

        float noise(vec2 p) {
          vec2 i = floor(p), u = fract(p);
          u *= u * (3.0 - 2.0 * u);
          vec4 h = fract(sin(vec4(dot(i, vec2(17.37, 62.1)),
            dot(i + vec2(1, 0), vec2(17.37, 62.1)),
            dot(i + vec2(0, 1), vec2(17.37, 62.1)),
            dot(i + vec2(1, 1), vec2(17.37, 62.1)))) * 4375.82);
          return mix(mix(h.x, h.y, u.x), mix(h.z, h.w, u.x), u.y);
        }
        void main() {
          vec3 ray = normalize(vSkyPoint);
          vec3 color = mix(skyBottom, skyMid, smoothstep(-0.24, 0.03, ray.y));
          color = mix(color, skyTop, smoothstep(0.015, 0.52, ray.y));
          vec2 ink = vec2(atan(ray.x, ray.z) * 8.0 - skyTime * 0.018, ray.y * 19.0);
          float wisps = noise(ink) * 0.68 + noise(ink * 2.15) * 0.32;
          float clouds = smoothstep(0.52, 0.72, wisps) *
            smoothstep(0.055, 0.14, ray.y) * (1.0 - smoothstep(0.39, 0.65, ray.y));
          color = mix(color, mix(skyTop, skyMid, 0.77) + vec3(0.08, 0.07, 0.055), clouds * cloudLight);
          float streak = noise(vec2(ink.x * 1.5 + 0.23, ink.y * 2.2 + 2.5));
          float rimCloud = smoothstep(0.65, 0.92, streak) * smoothstep(0.15, 0.22, ray.y) *
            (1.0 - smoothstep(0.36, 0.57, ray.y));
          color = mix(color, skyMid + vec3(0.032, 0.026, 0.023), rimCloud * cloudLight * 0.27);
          float halo = dot(ray, normalize(vec3(-0.36, 0.17, 1.0)));
          color = mix(color, vec3(1.0, 0.48, 0.22), daylight * 0.52 * smoothstep(0.89, 0.998, halo));
          color = mix(color, vec3(1.0, 0.89, 0.62), daylight * 0.84 * smoothstep(0.9982, 0.9989, halo));
          float moonHalo = dot(normalize(vSkyPoint - cameraPosition), normalize(vec3(42.0, 43.0, 230.0) - cameraPosition));
          color += vec3(0.061, 0.082, 0.134) * moonlight * pow(smoothstep(0.974, 1.0, moonHalo), 4.0);
          gl_FragColor = vec4(color, 1.0);
          #include <colorspace_fragment>
        }
      `,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });
  }

  const boxGeometry = new THREE.BoxGeometry(1, 1, 1);
  const trunkGeometry = new THREE.CylinderGeometry(0.22, 0.3, 2.5, 6);
  const crownGeometry = new THREE.IcosahedronGeometry(1, 1);
  const moonGeometry = new THREE.SphereGeometry(2.8, 16, 10);
  const patchGeometry = new THREE.PlaneGeometry(1, 1);
  const cylinderGeometry = new THREE.CylinderGeometry(1, 1, 1, 8);
  const grassGeometry = new THREE.ConeGeometry(0.09, 0.42, 5);
  const flowerGeometry = new THREE.IcosahedronGeometry(0.12, 0);

  const materials = {
    trunk: new THREE.MeshLambertMaterial({ color: 0x66513d, flatShading: true }),
    cherry: new THREE.MeshLambertMaterial({ color: 0xcb778c }),
    cherryLight: new THREE.MeshLambertMaterial({ color: 0xf4adab }),
    leaf: new THREE.MeshLambertMaterial({ color: 0x669a65 }),
    leafDark: new THREE.MeshLambertMaterial({ color: 0x416b55 }),
    schoolWall: new THREE.MeshLambertMaterial({ color: 0xd6b895, map: paintedSurface('plaster', 2, 2) }),
    schoolRoof: new THREE.MeshLambertMaterial({ color: 0x355461 }),
    window: new THREE.MeshLambertMaterial({ color: 0x538794 }),
    windowLight: new THREE.MeshLambertMaterial({ color: 0xdfaa6a, emissive: 0x774827, emissiveIntensity: 0.24 }),
    windowGlint: new THREE.MeshLambertMaterial({ color: 0x99b2ae }),
    brick: new THREE.MeshLambertMaterial({ color: 0xa75e55 }),
    iron: new THREE.MeshLambertMaterial({ color: 0x304b51 }),
    brass: new THREE.MeshLambertMaterial({ color: 0xd09b54 }),
    lampShade: new THREE.MeshLambertMaterial({ color: 0x36616a }),
    stationBoard: new THREE.MeshLambertMaterial({ map: stationSign('01', '晨光校园', '#e5a967'), emissive: 0x354536, emissiveIntensity: 0.5 }),
    sign: new THREE.MeshLambertMaterial({ color: 0xe7edf0 }),
    stone: new THREE.MeshLambertMaterial({ color: 0x7c858a, flatShading: true }),
    lantern: new THREE.MeshBasicMaterial({ color: 0xffd999 }),
    grass: new THREE.MeshLambertMaterial({ color: 0x6f9a61, flatShading: true }),
    flower: new THREE.MeshLambertMaterial({ color: 0xf5c6d2, flatShading: true }),
    soil: new THREE.MeshLambertMaterial({ color: 0x5e5040 }),
    concrete: new THREE.MeshLambertMaterial({ color: 0xb9b6aa, map: paintedSurface('paving', 2, 15) }),
    track: new THREE.MeshLambertMaterial({ color: 0xa75d4a }),
    trackLine: new THREE.MeshLambertMaterial({ color: 0xf2eee3 }),
    vendingRed: new THREE.MeshLambertMaterial({ color: 0xc84b4b }),
    vendingBlue: new THREE.MeshLambertMaterial({ color: 0x477c9c }),
    pole: new THREE.MeshLambertMaterial({ color: 0x5c5c57 }),
    wire: new THREE.LineBasicMaterial({ color: 0x3f4444, transparent: true, opacity: 0.7 }),
    wood: new THREE.MeshLambertMaterial({ color: 0x705238 }),
    // 校园强化：教学楼台阶/门廊、标准操场、旗杆、卡通学生
    schoolTrim: new THREE.MeshLambertMaterial({ color: 0xcfc4ab }),
    schoolGlassDark: new THREE.MeshLambertMaterial({ color: 0x5f93a8 }),
    fieldRed: new THREE.MeshLambertMaterial({ color: 0xb5674f }),
    fieldGreen: new THREE.MeshLambertMaterial({ color: 0x6f9e63 }),
    fieldLine: new THREE.MeshBasicMaterial({ color: 0xf2eee3 }),
    flagPole: new THREE.MeshLambertMaterial({ color: 0xb9c0c6 }),
    flagRed: new THREE.MeshLambertMaterial({ color: 0xd23b32, side: THREE.DoubleSide }),
    flagYellow: new THREE.MeshBasicMaterial({ color: 0xffd54a, side: THREE.DoubleSide }),
    treeShade: new THREE.MeshBasicMaterial({ map: contactShadow(), transparent: true, opacity: 0.57, depthWrite: false }),
  };

  function addMesh(parent, geometry, material, position, scale = [1, 1, 1]) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(...position);
    mesh.scale.set(...scale);
    parent.add(mesh);
    return mesh;
  }

  function addTree(parent, x, z, scale, material, random) {
    const turn = random() * Math.PI * 2;
    const spread = (random() - 0.28) * 0.45;
    const dx = Math.cos(turn), dz = Math.sin(turn);
    const light = material === materials.cherry || material === materials.cherryLight
      ? materials.cherryLight : materials.leaf;
    const shade = light === materials.cherryLight ? materials.cherry : materials.leafDark;
    const parts = [[materials.trunk, trunkGeometry.clone()
      .scale(scale, scale * 1.25, scale).rotateZ(spread * 0.3).translate(x, 1.54 * scale, z)]];
    for (const sign of [-1, 1]) {
      const branch = trunkGeometry.clone().scale(scale * 0.43, scale * 0.59, scale * 0.43);
      branch.rotateZ(sign * 0.48).rotateY(-turn);
      branch.translate(x - sign * dx * 0.37 * scale, 2.62 * scale, z - sign * dz * 0.37 * scale);
      parts.push([materials.trunk, branch]);
    }
    const lobes = [
      [0, 3.58, 0, 1.48, 1.32, 1.37, material],
      [-0.99, 3.22, 0.28, 1.14, 0.98, 1.16, shade],
      [0.91, 3.52, -0.16, 1.08, 1.03, 1.12, light],
      [-0.22, 4.29, -0.13, 1.02, 0.89, 1.06, light],
      [0.17, 3.12, -0.85, 1.13, 0.84, 1.03, material],
    ];
    for (const [lx, ly, lz, sx, sy, sz, paint] of lobes) {
      const crown = crownGeometry.clone().scale(sx * scale, sy * scale, sz * scale).rotateY(turn + ly);
      crown.translate(x + (lx * dx - lz * dz) * scale, ly * scale, z + (lx * dz + lz * dx) * scale);
      parts.push([paint, crown]);
    }
    addMergedParts(parent, parts);
    addPatch(parent, x, z, 3.5 * scale, 2.9 * scale, materials.treeShade).position.y = 0.026;
  }


  function addBush(parent, x, z, scale, material) {
    const bush = addMesh(parent, crownGeometry, material, [x, 0.72 * scale, z], [scale, 0.62 * scale, scale]);
    bush.rotation.y = x * 0.31 + z * 0.07;
  }

  function addPatch(parent, x, z, width, depth, material, rotation = 0) {
    const patch = new THREE.Mesh(patchGeometry, material);
    patch.rotation.set(-Math.PI / 2, 0, rotation);
    patch.position.set(x, 0.012, z);
    patch.scale.set(width, depth, 1);
    parent.add(patch);
    return patch;
  }

  /**
   * 一组只占一个绘制调用的地面细碎物。
   * 草、花、落叶和雪堆都集中成 InstancedMesh，避免增加几十次 draw call。
   */
  function addGroundDetails(parent, geometry, material, count, random, options = {}) {
    const instanced = new THREE.InstancedMesh(geometry, material, count);
    const dummy = new THREE.Object3D();
    const minX = options.minX ?? 5.7;
    const maxX = options.maxX ?? 17;
    const y = options.y ?? 0.2;
    for (let i = 0; i < count; i++) {
      const side = random() < 0.5 ? -1 : 1;
      const scale = (options.minScale ?? 0.7) + random() * ((options.maxScale ?? 1.5) - (options.minScale ?? 0.7));
      dummy.position.set(
        side * (minX + random() * (maxX - minX)),
        y + random() * 0.08,
        (random() - 0.5) * 29,
      );
      dummy.rotation.set(0, random() * Math.PI * 2, 0);
      dummy.scale.set(
        scale * (0.8 + random() * 0.55),
        scale * (0.7 + random() * 0.9),
        scale * (0.8 + random() * 0.55),
      );
      dummy.updateMatrix();
      instanced.setMatrixAt(i, dummy.matrix);
    }
    instanced.instanceMatrix.needsUpdate = true;
    instanced.frustumCulled = false;
    parent.add(instanced);
    return instanced;
  }

  function addFence(parent, side, z, length, material = materials.wood) {
    const x = side * 5.45;
    addMesh(parent, boxGeometry, material, [x, 0.58, z], [0.08, 0.08, length]);
    addMesh(parent, boxGeometry, material, [x, 0.98, z], [0.08, 0.08, length]);
    const postCount = Math.max(3, Math.round(length / 5));
    const posts = new THREE.InstancedMesh(boxGeometry, material, postCount);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < postCount; i++) {
      dummy.position.set(x, 0.55, z - length / 2 + (i / (postCount - 1)) * length);
      dummy.scale.set(0.1, 1.1, 0.1);
      dummy.updateMatrix();
      posts.setMatrixAt(i, dummy.matrix);
    }
    posts.instanceMatrix.needsUpdate = true;
    posts.frustumCulled = false;
    parent.add(posts);
  }

  function addUtilityPole(parent, side, z, random) {
    const x = side * (7.1 + random() * 0.7);
    addMesh(parent, cylinderGeometry, materials.pole, [x, 3.35, z], [0.12, 6.7, 0.12]);
    addMesh(parent, boxGeometry, materials.pole, [x, 5.75, z], [2.15, 0.12, 0.12]);
    addMesh(parent, boxGeometry, materials.sign, [x, 5.98, z], [0.34, 0.22, 0.12]);

    const wireGeometry = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(x - 0.7, 5.82, z - 18),
      new THREE.Vector3(x - 0.7, 5.72, z),
      new THREE.Vector3(x - 0.7, 5.72, z),
      new THREE.Vector3(x - 0.7, 5.82, z + 18),
      new THREE.Vector3(x + 0.7, 5.82, z - 18),
      new THREE.Vector3(x + 0.7, 5.72, z),
      new THREE.Vector3(x + 0.7, 5.72, z),
      new THREE.Vector3(x + 0.7, 5.82, z + 18),
    ]);
    parent.add(new THREE.LineSegments(wireGeometry, materials.wire));
  }


  function addBench(parent, side, z, random) {
    const x = side * (5.8 + random() * 0.7);
    addMesh(parent, boxGeometry, materials.wood, [x, 0.46, z], [0.52, 0.1, 1.8]);
    addMesh(parent, boxGeometry, materials.wood, [x + side * 0.24, 0.84, z], [0.1, 0.7, 1.8]);
    addMesh(parent, boxGeometry, materials.schoolRoof, [x, 0.22, z - 0.65], [0.12, 0.44, 0.12]);
    addMesh(parent, boxGeometry, materials.schoolRoof, [x, 0.22, z + 0.65], [0.12, 0.44, 0.12]);
  }

  function addVendingMachine(parent, side, z, material) {
    const x = side * 6.4;
    addMesh(parent, boxGeometry, material, [x, 1.05, z], [0.82, 2.1, 1.28]);
    addMesh(parent, boxGeometry, materials.window, [x - side * 0.43, 1.3, z], [0.05, 0.92, 0.88]);
    addMesh(parent, boxGeometry, materials.sign, [x - side * 0.44, 0.55, z], [0.055, 0.32, 0.82]);
  }



  // ---------- 校园强化建模（只加可见几何，不碰碰撞/赛道）----------
  /** 造一个已烘焙世界坐标的盒子几何，供合并用 */
  function partBox(w, h, d, x, y, z) {
    const g = new THREE.BoxGeometry(w, h, d);
    g.translate(x, y, z);
    return g;
  }

  /** 按材质分组合并几何体：一组材质 → 一个 Mesh，控制 draw call */
  function addMergedParts(parent, parts) {
    const groups = new Map();
    for (const [mat, geo] of parts) {
      if (!groups.has(mat)) groups.set(mat, []);
      groups.get(mat).push(geo);
    }
    for (const [mat, geos] of groups) {
      const merged = geos.length > 1 ? mergeGeometries(geos) : geos[0];
      parent.add(new THREE.Mesh(merged, mat));
      if (geos.length > 1) geos.forEach((g) => g.dispose());
    }
  }

  function batchScenery(group) {
    const batches = new Map();
    for (const mesh of group.children) {
      if (!mesh.isMesh || mesh.isInstancedMesh || mesh.material.transparent) continue;
      const key = `${mesh.material.id}:${mesh.geometry.index !== null}`;
      if (!batches.has(key)) batches.set(key, []);
      batches.get(key).push(mesh);
    }
    for (const meshes of batches.values()) {
      if (meshes.length < 2) continue;
      const parts = meshes.map((mesh) => {
        mesh.updateMatrix();
        return mesh.geometry.clone().applyMatrix4(mesh.matrix);
      });
      const geometry = mergeGeometries(parts);
      parts.forEach((part) => part.dispose());
      if (!geometry) continue;
      const batched = new THREE.Mesh(geometry, meshes[0].material);
      group.remove(...meshes);
      group.add(batched);
    }
  }

  /**
   * 高大教学楼：三层窗列 + 层间腰线 + 门廊台阶 + 屋顶楼梯间 + 钟面 + 校名牌。
   * 比旧版 6m 盒子高一倍，立面从"几扇窗"变成"一整排窗"，一眼就是教学楼。
   */
  function addSchool(rootNode, side, z, random) {
    const cx = side * (13.8 + random() * 1.8);
    const W = 9.6, D = 10.7, H = 10.8;
    const facadeX = cx - side * (W / 2 + 0.04);
    const frontZ = z - D / 2;
    const parts = [];
    const box = (mat, ...args) => parts.push([mat, partBox(...args)]);
    box(materials.schoolWall, W, H, D, cx, H / 2, z);
    box(materials.brick, W + 0.15, 0.86, D + 0.15, cx, 0.43, z);
    box(materials.schoolRoof, W + 1.0, 0.33, D + 1.0, cx, H, z);
    for (const y of [3.6, 7.2, 10.53]) {
      box(materials.schoolTrim, W + 0.46, 0.13, D + 0.46, cx, y, z);
    }
    for (const corner of [-1, 1]) {
      box(materials.brick, 0.48, 9.63, 0.55, cx + corner * (W / 2 - 0.12), 5.63, frontZ + 0.14);
      box(materials.brick, 0.46, 9.63, 0.55, facadeX, 5.63, z + corner * (D / 2 - 0.42));
    }
    function windowAt(x, y, wz, onSide, lit) {
      const plane = (mat, w, h, offset, dy = 0, dx = 0) => {
        if (onSide) box(mat, 0.11, h, w, x - side * offset, y + dy, wz + dx);
        else box(mat, w, h, 0.11, x + dx, y + dy, wz - offset);
      };
      plane(materials.brick, 1.68, 1.98, 0.06);
      plane(materials.schoolRoof, 1.46, 1.77, 0.12);
      plane(lit ? materials.windowLight : materials.window, 1.24, 1.53, 0.18);
      plane(materials.windowGlint, 1.24, 0.20, 0.22, 0.59);
      plane(materials.schoolRoof, 0.07, 1.54, 0.25, 0, 0.03);
      plane(materials.schoolRoof, 1.29, 0.07, 0.25, 0.19);
      plane(materials.schoolTrim, 1.79, 0.12, 0.24, -0.98);
    }
    for (let row = 0; row < 3; row++) {
      const y = 2.12 + row * 3.6;
      for (const col of [-1.5, -0.5, 0.5, 1.5]) {
        windowAt(facadeX, y, z + col * 2.22, true, random() < 0.34);
        windowAt(cx + col * 2.04, y, frontZ, false, random() < 0.39);
      }
    }
    const towerX = cx - side * 1.35;
    box(materials.brick, 2.75, 2.65, 2.7, towerX, H + 1.16, frontZ + 1.35);
    box(materials.schoolTrim, 3.16, 0.19, 3.03, towerX, H + 2.51, frontZ + 1.35);
    const roof = new THREE.ConeGeometry(2.35, 1.27, 4).rotateY(Math.PI / 4);
    parts.push([materials.schoolRoof, roof.translate(towerX, H + 3.2, frontZ + 1.35)]);
    for (const [radius, mat, dz] of [[0.72, materials.schoolRoof, 0.04], [0.59, materials.schoolTrim, 0.10]]) {
      const clock = new THREE.CylinderGeometry(radius, radius, 0.08, 20).rotateX(Math.PI / 2);
      parts.push([mat, clock.translate(towerX, H + 1.39, frontZ - dz)]);
    }
    box(materials.schoolRoof, 0.067, 0.45, 0.07, towerX, H + 1.55, frontZ - 0.16);
    box(materials.schoolRoof, 0.41, 0.067, 0.07, towerX + 0.15, H + 1.37, frontZ - 0.16);
    box(materials.schoolRoof, 1.45, 0.22, 3.35, facadeX - side * 0.54, 3.10, z);
    box(materials.iron, 0.15, 2.25, 1.90, facadeX - side * 0.13, 1.19, z);
    box(materials.schoolTrim, 1.32, 0.20, 3.13, facadeX - side * 0.59, 0.10, z);
    addMergedParts(rootNode, parts);
  }

  /** 标准操场：红色塑胶跑道 + 绿色球场 + 白线 + 球门（替换原先像田地的三色色块） */
  function addSportsField(parent, side, z, random) {
    const cx = side * (13.2 + random() * 1.2);
    const parts = [];
    parts.push([materials.fieldRed, partBox(11.6, 0.06, 27, cx, 0.02, z)]);
    parts.push([materials.fieldGreen, partBox(8.0, 0.07, 23, cx, 0.05, z)]);
    for (const off of [-5.0, -4.4, 4.4, 5.0]) {
      parts.push([materials.fieldLine, partBox(0.08, 0.02, 26.5, cx + off, 0.09, z)]);
    }
    for (const off of [-3.9, 3.9]) {
      parts.push([materials.fieldLine, partBox(0.08, 0.02, 22.6, cx + off, 0.1, z)]);
    }
    for (const off of [-11.3, 11.3]) {
      parts.push([materials.fieldLine, partBox(7.9, 0.02, 0.08, cx, 0.1, z + off)]);
    }
    parts.push([materials.fieldLine, partBox(7.9, 0.02, 0.08, cx, 0.1, z)]);
    for (const end of [-1, 1]) {
      const gz = z + end * 11.3;
      for (const off of [-1.1, 1.1]) {
        parts.push([materials.fieldLine, partBox(0.12, 1.3, 0.12, cx + off, 0.65, gz)]);
      }
      parts.push([materials.fieldLine, partBox(2.3, 0.12, 0.12, cx, 1.3, gz)]);
    }
    addMergedParts(parent, parts);
  }

  /** 旗杆 + 飘扬的红旗与五角星 */
  function addFlag(parent, side, z) {
    const x = side * 6.7;
    const inner = -side;
    const parts = [];
    parts.push([materials.flagPole, partBox(0.12, 6.4, 0.12, x, 3.2, z)]);
    parts.push([materials.schoolTrim, partBox(0.5, 0.16, 0.5, x, 0.08, z)]);
    parts.push([materials.flagRed, partBox(1.9, 1.15, 0.04, x + inner * 0.95, 5.6, z)]);
    parts.push([materials.flagRed, partBox(0.7, 1.15, 0.04, x + inner * 2.25, 5.45, z + 0.12)]);
    // 五星红旗：一大四小共五颗。大星在左上（靠旗杆），四颗小星呈 C 形环绕大星。
    parts.push([materials.flagYellow, partBox(0.34, 0.34, 0.05, x + inner * 0.35, 5.85, z - 0.04)]);
    const smallStars = [
      [0.78, 6.02], // 上
      [1.12, 5.86], // 右上
      [1.12, 5.64], // 右下
      [0.78, 5.48], // 下
    ];
    for (const [sx, sy] of smallStars) {
      parts.push([materials.flagYellow, partBox(0.11, 0.11, 0.05, x + inner * sx, sy, z - 0.04)]);
    }
    addMergedParts(parent, parts);
  }

  function addBikeRack(parent, side, z) {
    const x = side * 7.5;
    const parts = [];
    const tube = (mat, bx, z0, y0, z1, y1, width) => {
      const length = Math.hypot(z1 - z0, y1 - y0);
      const shape = partBox(width, length, width, 0, 0, 0).rotateX(Math.atan2(z1 - z0, y1 - y0));
      parts.push([mat, shape.translate(bx, (y0 + y1) * 0.5, (z0 + z1) * 0.5)]);
    };
    parts.push([materials.iron, partBox(1.38, 0.12, 0.12, x, 0.46, z + 0.12)]);
    for (const [offset, material] of [[-0.42, materials.brick], [0.48, materials.brass]]) {
      const bx = x + offset;
      const bz = z + offset * 0.70;
      for (const wheel of [-0.54, 0.54]) {
        const tire = new THREE.TorusGeometry(0.29, 0.031, 6, 15).rotateY(Math.PI / 2);
        parts.push([materials.iron, tire.translate(bx, 0.33, bz + wheel)]);
        parts.push([materials.stone, partBox(0.029, 0.032, 0.49, bx, 0.33, bz + wheel)]);
      }
      tube(material, bx, bz - 0.54, 0.34, bz - 0.24, 0.68, 0.039);
      tube(material, bx, bz - 0.24, 0.68, bz + 0.35, 0.72, 0.045);
      tube(material, bx, bz + 0.35, 0.72, bz + 0.54, 0.34, 0.039);
      tube(material, bx, bz + 0.35, 0.72, bz - 0.04, 0.34, 0.037);
      tube(material, bx, bz - 0.04, 0.34, bz - 0.54, 0.34, 0.037);
      tube(material, bx, bz - 0.04, 0.34, bz - 0.24, 0.68, 0.037);
      parts.push([materials.iron, partBox(0.15, 0.058, 0.24, bx, 0.74, bz - 0.24)]);
      parts.push([materials.iron, partBox(0.32, 0.045, 0.074, bx, 0.86, bz + 0.33)]);
    }
    addMergedParts(parent, parts);
  }

  function addFlowerBed(parent, side, z, random) {
    const x = side * 8.0;
    const parts = [
      [materials.brick, partBox(0.99, 0.39, 3.9, x, 0.2, z)],
      [materials.soil, partBox(0.87, 0.06, 3.76, x, 0.41, z)],
    ];
    for (let i = 0; i < 23; i++) {
      const px = x + (random() - 0.5) * 0.78;
      const pz = z + (random() - 0.5) * 3.62;
      const scale = 0.57 + random() * 0.52;
      parts.push([materials.leaf, grassGeometry.clone().scale(scale, scale, scale).translate(px, 0.53, pz)]);
      parts.push([i % 3 === 0 ? materials.brass : materials.cherryLight,
        flowerGeometry.clone().scale(scale, scale, scale).translate(px, 0.65 + scale * 0.075, pz)]);
    }
    addMergedParts(parent, parts);
  }

  /** 低矮附属楼（体育馆/食堂），让非教学楼一侧也不空 */
  function addAnnex(parent, side, z, random) {
    const cx = side * (14 + random() * 1.5);
    const W = 10, D = 9, H = 5.6;
    const facadeX = cx - side * (W / 2 + 0.03);
    const parts = [];
    parts.push([materials.schoolWall, partBox(W, H, D, cx, H / 2, z)]);
    parts.push([materials.schoolRoof, partBox(W + 0.6, 0.4, D + 0.6, cx, H + 0.2, z)]);
    parts.push([materials.schoolTrim, partBox(W + 0.3, 0.25, D + 0.3, cx, 3.2, z)]);
    for (let i = 0; i < 4; i++) {
      parts.push([materials.window, partBox(0.1, 1.5, 1.4, facadeX, 1.9, z + (i - 1.5) * 2.1)]);
    }
    parts.push([materials.sign, partBox(0.12, 0.55, 3.6, facadeX - side * 0.1, 4.6, z)]);
    addMergedParts(parent, parts);
  }

  function addStreetFront(parent, side, z, random) {
    const parts = [];
    const box = (mat, ...args) => parts.push([mat, partBox(...args)]);
    const cx = side * 18.2;
    const h = 5.7 + random() * 2;
    box(materials.brick, 8.6, h, 10, cx, h / 2, z);
    box(materials.schoolTrim, 8.98, 0.22, 10.4, cx, h - 0.26, z);
    box(materials.schoolRoof, 9.14, 0.28, 10.55, cx, h + 0.10, z);
    const front = z - 5.07;
    for (let i = -1; i <= 1; i++) {
      const x = cx + i * 2.62;
      box(materials.schoolRoof, 1.87, 2.2, 0.17, x, 1.4, front);
      box(i % 2 ? materials.windowLight : materials.window, 1.52, 1.6, 0.19, x, 1.5, front - 0.10);
      box(materials.schoolTrim, 1.78, 0.17, 0.27, x, 2.6, front);
      box(materials.window, 1.38, 1.24, 0.13, x, 4.12, front - 0.10);
      box(materials.schoolTrim, 1.58, 0.12, 0.28, x, 3.46, front);
    }
    for (let band = 0; band < 14; band++) {
      const awning = partBox(0.59, 0.10, 1.55, 0, 0, 0).rotateX(-0.16);
      awning.translate(cx + (band - 6.5) * 0.59, 2.83, front - 0.60);
      parts.push([band % 2 ? materials.brick : materials.schoolTrim, awning]);
    }
    addMergedParts(parent, parts);
  }

  function addTracksideDetails(parent, side, z) {
    const x = side * 5.75;
    addMergedParts(parent, [
      [materials.stone, partBox(0.52, 0.36, 0.52, x, 0.18, z)],
      [materials.iron, partBox(0.16, 4.14, 0.16, x, 2.24, z)],
      [materials.iron, partBox(0.85, 0.11, 0.12, x + side * 0.4, 4.28, z)],
      [materials.lampShade, partBox(0.58, 0.17, 0.37, x + side * 0.75, 4.22, z)],
      [materials.lantern, partBox(0.42, 0.075, 0.27, x + side * 0.75, 4.11, z)],
      [materials.stone, partBox(0.62, 0.19, 0.63, x + side * 0.1, 0.1, z + 4.2)],
      [materials.iron, partBox(0.46, 0.68, 0.49, x + side * 0.1, 0.45, z + 4.2)],
      [materials.brass, partBox(0.32, 0.08, 0.04, x + side * 0.1, 0.6, z + 3.94)],
    ]);
  }

  function addRailGantry(parent, z, hasSign) {
    const parts = [];
    const box = (mat, ...args) => parts.push([mat, partBox(...args)]);
    for (const side of [-1, 1]) {
      const x = side * 5.92;
      box(materials.stone, 0.76, 0.72, 0.81, x, 0.36, z);
      box(materials.iron, 0.31, 9.35, 0.37, x, 5.10, z);
      box(materials.lampShade, 0.49, 0.17, 0.51, x, 8.77, z);
    }
    for (const y of [8.95, 9.73]) box(materials.iron, 12.2, 0.19, 0.32, 0, y, z);
    for (let i = 0; i < 12; i++) {
      const brace = partBox(0.12, 1.24, 0.18, 0, 0, 0).rotateZ(i % 2 ? 0.88 : -0.88);
      parts.push([materials.lampShade, brace.translate(i - 5.5, 9.34, z)]);
    }
    for (const x of [-3, 0, 3]) {
      box(materials.iron, 0.12, 0.45, 0.12, x, 8.73, z);
      box(materials.brass, 0.22, 0.16, 0.34, x, 8.53, z);
    }
    if (hasSign) box(materials.stationBoard, 4.7, 1.32, 0.18, 0, 8.52, z - 0.24);
    addMergedParts(parent, parts);
  }

  function addDistantBuildings(parent, side, random, variant, upper, setback) {
    const parts = [];
    const wide = variant === 6 || variant === 7;
    const skyline = variant === 1 || variant === 2 || variant === 5;
    for (let i = 0; i < (skyline ? 4 : 3); i++) {
      const x = side * (setback + random() * 11);
      const z = i * (skyline ? 8.3 : 10.5) - 12 + random() * 4;
      const h = (wide ? 5 : 8) + random() * (skyline ? 11 : 6);
      const w = (wide ? 7 : 4) + random() * 3.2;
      const d = wide ? 6.7 : 5.8 + random() * 1.05;
      parts.push([i % 2 ? materials.schoolWall : materials.schoolGlassDark, partBox(w, h, d, x, h * 0.5, z)]);
      parts.push([materials.schoolRoof, partBox(w + 0.30, 0.34, d + 0.25, x, h, z)]);
      for (let y = 2.75; y < h - 0.7; y += wide ? 2.28 : 1.52) {
        const wallX = x - side * (w / 2 + 0.05);
        const pane = i % 2 ? materials.schoolGlassDark : materials.window;
        parts.push([pane, partBox(0.10, 0.74, d * 0.77, wallX, y, z)]);
        if (upper || wide) {
          parts.push([materials.schoolTrim, partBox(0.38, 0.13, d * 0.89, wallX, y - 0.47, z)]);
        }
        for (const off of [-0.30, 0, 0.30]) {
          parts.push([pane, partBox(w * 0.19, 0.68, 0.09, x + off * w, y, z - d / 2 - 0.04)]);
        }
      }
      if (wide && (i + variant) % 2 === 1) {
        for (const offset of [-0.22, 0.22]) {
          const roof = partBox(w * 0.54, 0.39, d + 0.50, 0, 0, 0).rotateZ(-offset * 1.18);
          parts.push([materials.schoolRoof, roof.translate(x + offset * w, h + 0.79, z)]);
        }
      } else {
        const plantWidth = w * (upper ? 0.36 : 0.58);
        parts.push([materials.schoolWall, partBox(plantWidth, 0.73, d * 0.42, x + side * w * 0.15, h + 0.48, z)]);
        if (i % 3 === 0) {
          parts.push([materials.iron, partBox(0.11, 1.96, 0.11, x + w * 0.19, h + 1.26, z - d * 0.35)]);
          parts.push([materials.stone, partBox(0.85, 0.10, 0.12, x + w * 0.19, h + 2.10, z - d * 0.35)]);
        }
      }
    }
    addMergedParts(parent, parts);
  }

  function buildCampus(index, random) {
    const group = new THREE.Group();
    const variant = index % 8;
    const upper = index >= 8;
    const schoolSide = ((index ^ (index >> 2) ^ (index >> 3)) & 1) === 0 ? -1 : 1;
    const featureSide = -schoolSide;
    const landmarkSide = [7, 14, 15].includes(index) ? schoolSide : featureSide;
    group.name = `campus-${CAMPUS_PLACES[variant]}${upper ? '-upper' : ''}`;

    for (const side of [-1, 1]) {
      const z = (random() - 0.5) * 15;
      addPatch(group, side * 7.15, 0, 3.7, 31, materials.concrete);
      addTracksideDetails(group, side, -7 + side * 5);
      if (variant !== 4 || side === schoolSide) {
        const setback = side === landmarkSide && hasLandmark('campus', index) ? 34 : 26;
        addDistantBuildings(group, side, random, variant, upper, setback);
      }
      addFence(group, side, 0, 30, materials.schoolRoof);
      if (variant !== 2 && (side === schoolSide || [0, 4, 7].includes(variant))) {
        addTree(group, side * (8.25 + random() * 3.0), z - 8, 0.89 + random() * 0.42, materials.cherry, random);
        addTree(group, side * (8.95 + random() * 3.4), z + 7, 0.80 + random() * 0.43, materials.cherryLight, random);
      }
      for (let i = 0; i < 3; i++) {
        addBush(
          group,
          side * (6.25 + random() * 1.1),
          -10 + i * 10 + random() * 2,
          0.48 + random() * 0.22,
          materials.leaf,
        );
      }
      addGroundDetails(group, grassGeometry, materials.grass, 15, random, {
        minX: 9.5,
        maxX: 17,
        minScale: 0.7,
        maxScale: 1.3,
      });
      addGroundDetails(group, flowerGeometry, materials.flower, 12, random, {
        minX: 6.5,
        maxX: 15,
        y: 0.22,
        minScale: 0.65,
        maxScale: 1.15,
      });
    }

    const buildingZ = (random() - 0.5) * 7;
    if (variant === 0 || variant === 3) {
      addSchool(group, schoolSide, buildingZ, random);
      addFlag(group, schoolSide, buildingZ + (random() - 0.5) * 5);
    } else if (variant === 1 || variant === 7) {
      addSportsField(group, schoolSide, buildingZ, random);
      addBench(group, schoolSide, -13, random);
      addBench(group, schoolSide, 13, random);
    } else if (variant === 2 || variant === 5) {
      addStreetFront(group, schoolSide, buildingZ, random);
    } else {
      addAnnex(group, schoolSide, index === 14 ? 7.6 : buildingZ, random);
      addUtilityPole(group, schoolSide, index === 14 ? 0.8 : -9, random);
      addVendingMachine(group, schoolSide, 6, materials.vendingBlue);
      if (upper) addVendingMachine(group, schoolSide, -4.9, materials.vendingRed);
    }
    addFlowerBed(group, schoolSide, -5, random);
    if (variant === 1 || upper) addBikeRack(group, schoolSide, 4);
    if (variant === 0 || variant === 1 || (variant === 6 && upper)) addRailGantry(group, 8, variant === 1);
    addCampusPlace(group, variant, featureSide, upper, random);
    addLandmark(group, 'campus', index, landmarkSide);
    return group;
  }



  function prepareRoadside(group) {
    const clearanceByRange = new Map();
    for (const item of [...group.children]) {
      const bounds = new THREE.Box3().setFromObject(item);
      if (bounds.min.x >= TUNNEL_OUTER_X || bounds.max.x <= -TUNNEL_OUTER_X) continue;
      const start = Math.floor(bounds.min.z / 4) * 4;
      const end = Math.ceil(bounds.max.z / 4) * 4;
      const key = `${start}:${end}`;
      if (!clearanceByRange.has(key)) clearanceByRange.set(key, { item: new THREE.Group(), start, end });
      clearanceByRange.get(key).item.add(item);
    }
    batchScenery(group);
    const clearance = [...clearanceByRange.values()];
    for (const { item } of clearance) {
      batchScenery(item);
      group.add(item);
    }
    return clearance;
  }

  const wildlife = createWildlife();
  const addCampusPlace = createCampusScenery(wildlife);
  const buildEntrance = createRouteEntrances();
  const natural = createNaturalScenery(CHUNK_LENGTH, wildlife);
  const buildShrine = createShrineScenery(CHUNK_LENGTH, wildlife);
  const routeBuilders = [buildCampus, natural.buildForest, natural.buildMountain, buildShrine];
  const routeCache = routeBuilders.map(() => new Map());

  function layoutFor(theme, ordinal) {
    // The odd stride visits every layout before repeats; shifting each circuit prevents a loop
    // of the same consecutive views when the actual scene groups recycle behind the runner.
    const index = theme === 3 ? snowLayout(ordinal)
      : (ordinal * 5 + Math.floor(ordinal / ROUTE_LAYOUTS) * 2 + theme * 6) % ROUTE_LAYOUTS;
    const templates = routeCache[theme];
    if (!templates.has(index)) {
      const random = createRandom(9001 + theme * 2399 + index * 131);
      const view = routeBuilders[theme](index, random);
      const clearance = theme === 0 ? prepareRoadside(view) : [];
      templates.set(index, { view, clearance: clearance.map(({ item, start, end }) => ({
        child: view.children.indexOf(item), start, end,
      })) });
    }
    return templates.get(index);
  }

  function loadLayout(chunk, theme) {
    const { view, clearance } = layoutFor(theme, chunk.ordinal);
    const decor = view.clone();
    chunk.decor?.removeFromParent();
    chunk.root.add(decor);
    chunk.decor = decor;
    chunk.theme = theme;
    chunk.clearance = clearance.map(({ child, start, end }) => ({ item: decor.children[child], start, end }));
    chunk.animals = bindWildlife(decor);
    chunk.rotor = decor.getObjectByName('regional-landmark')?.children.find(child => child.userData.turnRate);
  }

  const chunks = [];
  for (let i = 0; i < CHUNK_COUNT; i++) {
    const decorRoot = new THREE.Group();
    root.add(decorRoot);
    chunks.push({ root: decorRoot, ordinal: i, theme: -1, z: CHUNK_START_Z + i * CHUNK_LENGTH });
  }

  const moon = new THREE.Mesh(
    moonGeometry,
    new THREE.MeshBasicMaterial({
      color: 0xe5efff,
      transparent: true,
      opacity: 0,
      fog: false,
      depthWrite: false,
    }),
  );
  moon.position.set(42, 43, 230);
  root.add(moon);

  function createWeather(type) {
    const config = WEATHER_STYLES[type];
    const random = createRandom(4100 + config.count * 19 + type.length * 71);
    const positions = new Float32Array(config.count * 3);
    const covered = new Float32Array(config.count);
    const phases = new Float32Array(config.count);
    const speeds = new Float32Array(config.count);

    function seed(i, high = false) {
      positions[i * 3] = (random() - 0.5) * 58;
      positions[i * 3 + 1] = high ? 16 + random() * 14 : random() * 28;
      positions[i * 3 + 2] = -5 + random() * 205;
      phases[i] = random() * Math.PI * 2;
      speeds[i] = 0.72 + random() * 0.7;
    }
    for (let i = 0; i < config.count; i++) seed(i);

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('covered', new THREE.BufferAttribute(covered, 1).setUsage(THREE.DynamicDrawUsage));
    const material = new THREE.PointsMaterial({
      color: config.color,
      size: config.size,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      sizeAttenuation: true,
      map: weatherParticle(type),
    });
    material.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader.replace('#include <common>',
        '#include <common>\nattribute float covered;\nvarying float vCovered;').replace('#include <begin_vertex>',
        '#include <begin_vertex>\nvCovered = covered;');
      shader.fragmentShader = shader.fragmentShader.replace('#include <common>',
        '#include <common>\nvarying float vCovered;').replace('#include <map_particle_fragment>',
        '#include <map_particle_fragment>\nif (vCovered > 0.5) discard;');
    };
    const points = new THREE.Points(geometry, material);
    points.name = `weather-${type}`;
    points.frustumCulled = false;
    points.visible = false;
    root.add(points);

    return {
      type,
      config,
      positions,
      covered,
      phases,
      speeds,
      geometry,
      material,
      points,
      seed,
    };
  }

  const weather = Object.fromEntries(
    Object.keys(WEATHER_STYLES).map((type) => [type, createWeather(type)]),
  );

  let weatherTime = 0;
  const colorA = new THREE.Color();
  const colorB = new THREE.Color();
  const colorC = new THREE.Color();

  function blendColor(weights, key) {
    let r = 0;
    let g = 0;
    let b = 0;
    for (let i = 0; i < THEMES.length; i++) {
      if (weights[i] === 0) continue;
      colorC.setHex(THEMES[i][key]);
      r += colorC.r * weights[i];
      g += colorC.g * weights[i];
      b += colorC.b * weights[i];
    }
    return colorA.setRGB(r, g, b);
  }

  function blendNumber(weights, key) {
    let value = 0;
    for (let i = 0; i < THEMES.length; i++) {
      value += THEMES[i][key] * weights[i];
    }
    return value;
  }

  function updateAtmosphere(mix) {
    const { weights, current, localTime } = mix;
    const grade = REGIONAL_GRADES[current];
    const duration = THEMES[current].duration;
    const phase = localTime / duration;
    const gradeAmount = weights[current] * smoothstep(phase * 4) * smoothstep((1 - phase) * 5)
      * (0.23 + 0.38 * (0.5 + 0.5 * Math.sin(phase * 9.2 - 1.6)));
    skyUniforms.skyTop.value.copy(blendColor(weights, 'skyTop').lerp(grade.top, gradeAmount));
    skyUniforms.skyMid.value.copy(blendColor(weights, 'skyMid').lerp(grade.horizon, gradeAmount));
    skyUniforms.skyBottom.value.copy(blendColor(weights, 'skyBottom'));
    skyUniforms.daylight.value = weights[0] + 0.78 * weights[2];
    skyUniforms.cloudLight.value = 0.48 * weights[0] + 0.32 * weights[1] + 0.55 * weights[2] + 0.10 * weights[3];
    skyUniforms.moonlight.value = weights[3];
    skyUniforms.skyTime.value = state.elapsed;

    const fogColor = blendColor(weights, 'fog').lerp(grade.fog, gradeAmount);
    if (scene.fog) {
      scene.fog.color.copy(fogColor);
      scene.fog.near = blendNumber(weights, 'fogNear') + gradeAmount * (current === 1 ? 13 : 8);
      scene.fog.far = blendNumber(weights, 'fogFar');
    }
    if (scene.background?.isColor) scene.background.copy(fogColor);

    if (ground?.material?.color) ground.material.color.copy(blendColor(weights, 'ground'));
    if (lights.ambient) {
      lights.ambient.color.copy(blendColor(weights, 'ambient'));
      lights.ambient.intensity = blendNumber(weights, 'ambientIntensity');
    }
    if (lights.hemi) {
      lights.hemi.color.copy(blendColor(weights, 'hemiSky'));
      lights.hemi.groundColor.copy(blendColor(weights, 'hemiGround'));
      lights.hemi.intensity = blendNumber(weights, 'hemiIntensity');
    }
    if (lights.sun) {
      lights.sun.color.copy(blendColor(weights, 'sun').lerp(grade.light, gradeAmount));
      lights.sun.intensity = blendNumber(weights, 'sunIntensity') + grade.gain * gradeAmount;
      colorA.setHex(0);
      for (let i = 0; i < THEMES.length; i++) {
        colorB.fromArray(THEMES[i].sunPosition);
        colorA.r += colorB.r * weights[i];
        colorA.g += colorB.g * weights[i];
        colorA.b += colorB.b * weights[i];
      }
      lights.sun.position.copy(colorA);
    }

    moon.material.opacity = weights[3] * 0.9;
    moon.visible = weights[3] > 0.02;
  }

  function resetWeather(item) {
    for (let i = 0; i < item.config.count; i++) item.seed(i, true);
    item.geometry.attributes.position.needsUpdate = true;
  }

  function updateWeather(deltaTime, weights) {
    weatherTime += deltaTime;
    const roofCenters = getTunnelRoofs?.() ?? [];
    for (let i = 0; i < THEMES.length; i++) {
      const item = weather[THEMES[i].weather];
      const weight = weights[i];
      item.material.opacity = weight * (item.type === 'rain' ? 0.48 : 0.78);
      item.points.visible = weight > 0.015;
      if (!item.points.visible) continue;

      const pos = item.positions;
      for (let p = 0; p < item.config.count; p++) {
        const offset = p * 3;
        pos[offset + 1] -= item.config.fall * item.speeds[p] * deltaTime;
        pos[offset] += Math.sin(weatherTime * 1.8 + item.phases[p]) * item.config.drift * deltaTime;

        if (pos[offset + 1] < 0 || pos[offset] < -32 || pos[offset] > 32) {
          item.seed(p, true);
        }
        const px = pos[offset];
        const py = pos[offset + 1];
        const pz = pos[offset + 2];
        item.covered[p] = Math.abs(px) < 5.78 && py < 9.63 &&
          roofCenters.some((z) => Math.abs(z - pz) < SEGMENT_LENGTH / 2) ? 1 : 0;
      }
      item.geometry.attributes.position.needsUpdate = true;
      item.geometry.attributes.covered.needsUpdate = true;
    }
  }

  function placeClearance(items, mileage, tunnels) {
    for (const { item, start, end } of items) {
      item.visible = !tunnels.some((plan) =>
        mileage + start < plan.start + plan.length + 0.4 && mileage + end > plan.start - 0.4);
    }
  }

  function assignEntrances() {
    for (const chunk of chunks) {
      if (!chunk.root.visible) continue;
      const previous = chunks[(chunk.ordinal + CHUNK_COUNT - 1) % CHUNK_COUNT];
      const entersRegion = (previous.ordinal === chunk.ordinal - 1 && previous.theme >= 0 && previous.theme !== chunk.theme)
        || (chunk.ordinal === 2 && chunk.theme === 0);
      const key = entersRegion ? `${chunk.ordinal}:${chunk.theme}` : '';
      if (key === chunk.entranceKey) continue;
      chunk.entrance?.removeFromParent();
      chunk.entrance = entersRegion ? buildEntrance(chunk.theme, chunk.ordinal) : null;
      chunk.entranceKey = key;
      if (chunk.entrance) chunk.root.add(chunk.entrance);
    }
  }

  function placeChunks(deltaTime) {
    const speed = Math.max(1, state.speed);
    const atmosphere = themeWeightsAt(state.elapsed);
    const visibleDepth = blendNumber(atmosphere.weights, 'fogFar') + CHUNK_LENGTH;
    const tunnels = getTunnelPlans?.().filter((plan) => plan.type === 'tunnel') ?? [];
    for (const chunk of chunks) {
      chunk.z -= speed * deltaTime;
      if (chunk.z < CHUNK_START_Z - CHUNK_LENGTH) {
        chunk.z += CHUNK_TRAVEL;
        chunk.ordinal += CHUNK_COUNT;
        chunk.theme = -1;
      }
      chunk.root.position.z = chunk.z;
      chunk.root.visible = chunk.z < visibleDepth && chunk.z > -CHUNK_LENGTH * 1.5;
      if (!chunk.root.visible) continue;

      if (chunk.theme === -1 || chunk.z > 34) {
        const lookAhead = Math.max(0, chunk.z) / speed;
        const theme = themeWeightsAt(state.elapsed + lookAhead).dominant;
        if (chunk.theme !== theme) loadLayout(chunk, theme);
      }
      placeClearance(chunk.clearance, state.distance + chunk.z, tunnels);
      if (chunk.z < 88) animateWildlife(chunk.animals, state.elapsed);
      if (chunk.rotor) chunk.rotor.rotation.z = state.elapsed * chunk.rotor.userData.turnRate;
    }
    assignEntrances();
  }

  function reset() {
    weatherTime = 0;
    natural.updateTime(0);
    for (let i = 0; i < chunks.length; i++) {
      chunks[i].ordinal = i;
      chunks[i].theme = -1;
      chunks[i].z = CHUNK_START_Z + i * CHUNK_LENGTH;
      chunks[i].root.position.z = chunks[i].z;
    }
    for (const item of Object.values(weather)) resetWeather(item);
    const mix = themeWeightsAt(0);
    updateAtmosphere(mix);
    updateWeather(0, mix.weights);
    placeChunks(0);
  }

  function update(deltaTime) {
    const mix = themeWeightsAt(state.elapsed);
    updateAtmosphere(mix);
    updateWeather(deltaTime, mix.weights);
    placeChunks(deltaTime);
    natural.updateTime(state.elapsed);
  }

  reset();

  return {
    update,
    reset,
    getCurrentTheme: () => THEMES[themeWeightsAt(state.elapsed).dominant],
    stats: () => ({
      theme: THEMES[themeWeightsAt(state.elapsed).dominant].id,
      chunks: chunks.length,
      layouts: chunks.filter((chunk) => chunk.root.visible).map((chunk) => ({
        z: Math.round(chunk.z), region: THEMES[chunk.theme].id, name: chunk.decor.name,
        animals: chunk.animals.map(({ motion }) => motion.kind),
        entrance: Boolean(chunk.entrance),
      })),
      weather: Object.keys(weather),
    }),
  };
}
