import * as THREE from 'three';
import { canopyLightTexture, contactShadow, paintedSurface, routePoster } from './paintedTextures.js';
import { createSceneryBatch } from './sceneryGeometry.js';
import { addLandmark, hasLandmark } from './routeArchitecture.js';

const sides = [-1, 1];
const stoneShape = new THREE.DodecahedronGeometry(1, 1);
const shootShape = new THREE.SphereGeometry(1, 9, 5);

function canopyMass(detail) {
  const geometry = new THREE.IcosahedronGeometry(1, detail);
  const positions = geometry.attributes.position;
  const colors = [];
  for (let i = 0; i < positions.count; i++) {
    const x = positions.getX(i), y = positions.getY(i), z = positions.getZ(i);
    const lobe = 1 + 0.125 * Math.sin(x * 10.5 + 2.2 * y) * Math.cos(z * 7.3 + 1.7 * y)
      + 0.112 * Math.sin(z * 4.33 - x * 5.4) * Math.cos(y * 5);
    const value = 0.81 + 0.18 * (0.5 + y * 0.5) + 0.085 * Math.sin(x * 5 + z * 2) * Math.cos(y * 7.0);
    positions.setXYZ(i, x * lobe + y * 0.17, y * lobe, z * lobe);
    colors.push(value * 1.04, value, value * 0.97);
  }
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  return geometry;
}

function canopyPaint(color, windClock) {
  const material = new THREE.MeshLambertMaterial({ color, vertexColors: true });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.windClock = windClock;
    shader.vertexShader = shader.vertexShader.replace('#include <common>',
      '#include <common>\nuniform float windClock;').replace('#include <begin_vertex>', `
        #include <begin_vertex>
        float gust = sin(position.x * 0.19 + position.z * 0.29 + windClock * 2.3);
        transformed.x += gust * 0.038 * smoothstep(0.5, 4.5, position.y);
        transformed.z += cos(gust + windClock * 1.7) * 0.025;
      `);
  };
  return material;
}

function landscapeSurface(width, length, heightAt) {
  const rows = 17, cols = 10;
  const positions = [], uv = [], tones = [], indices = [];
  const span = new THREE.Color();
  for (let j = 0; j <= rows; j++) {
    for (let i = 0; i <= cols; i++) {
      const x = width * i / cols;
      const z = length * (j / rows - 0.5);
      const y = heightAt(x, z);
      positions.push(x - width / 2, y, z);
      uv.push(x / width, j / rows);
      const patch = 0.83 + Math.sin(x * 1.8 + z * 0.52) * 0.06 + Math.cos(z * 0.78 - x * 1.23) * 0.06;
      span.setRGB(patch, patch + 0.016, patch - 0.023);
      tones.push(span.r, span.g, span.b);
      if (j === rows || i === cols) continue;
      const a = j * (cols + 1) + i;
      indices.push(a, a + cols + 1, a + 1, a + 1, a + cols + 1, a + cols + 2);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(tones, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function cedarBough() {
  const shape = new THREE.ConeGeometry(1, 1, 13, 3);
  const points = shape.attributes.position;
  for (let i = 0; i < points.count; i++) {
    const x = points.getX(i), y = points.getY(i), z = points.getZ(i);
    const angle = Math.atan2(z, x);
    const sweep = 1 + Math.cos(angle * 5 + y * 3.8) * 0.14 + Math.sin(angle * 3) * 0.11;
    points.setXYZ(i, x * sweep + y * 0.07, y - (1 - Math.max(0, y + 0.5)) * Math.cos(angle * 6) * 0.09, z * sweep);
  }
  shape.computeVertexNormals();
  return shape;
}

function strataMaterial(color, bias) {
  const material = new THREE.MeshLambertMaterial({ color, flatShading: true });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.strataBias = { value: bias };
    shader.vertexShader = shader.vertexShader.replace('#include <common>',
      '#include <common>\nvarying vec3 vLedgePoint;').replace('#include <begin_vertex>',
      '#include <begin_vertex>\nvLedgePoint = position;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>',
      '#include <common>\nvarying vec3 vLedgePoint;\nuniform float strataBias;').replace('#include <color_fragment>', `
        #include <color_fragment>
        float layer = (vLedgePoint.y + 0.10 * vLedgePoint.z + 0.12 * sin(vLedgePoint.x * 1.1)) * 1.65;
        float shale = smoothstep(0.72, 0.86, fract(layer)) * (1.0 - smoothstep(0.93, 0.99, fract(layer)));
        float warmth = 0.94 + 0.12 * sin(layer * 0.99);
        diffuseColor.rgb *= mix(vec3(warmth + strataBias, warmth, warmth - strataBias), vec3(0.75, 0.75, 0.81), shale * 0.56);
      `);
  };
  return material;
}

function movingWater(color, vertical = false) {
  const material = new THREE.MeshLambertMaterial({
    color, side: THREE.DoubleSide, emissive: vertical ? 0x35596b : 0x164652, emissiveIntensity: vertical ? 0.7 : 0.38,
  });
  material.transparent = vertical;
  material.depthWrite = !vertical;
  const phase = { value: 0 };
  material.onBeforeCompile = (shader) => {
    shader.uniforms.flowTime = phase;
    shader.uniforms.flowVertical = { value: vertical ? 1 : 0 };
    shader.vertexShader = shader.vertexShader.replace('#include <common>',
      '#include <common>\nvarying vec3 vRiverPoint;\nvarying vec2 vFlowEdge;').replace('#include <begin_vertex>',
      '#include <begin_vertex>\nvRiverPoint = position;\nvFlowEdge = uv;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>',
      '#include <common>\nvarying vec3 vRiverPoint;\nvarying vec2 vFlowEdge;\nuniform float flowTime;\nuniform float flowVertical;').replace('#include <color_fragment>', `
        #include <color_fragment>
        float across = vRiverPoint.x * 2.75 + sin(vRiverPoint.z * 3.8 + flowTime) * 0.48;
        float along = mix(vRiverPoint.z * 4.9 - flowTime * 1.5, vRiverPoint.y * 6.1 + flowTime * 4.0, flowVertical);
        float ring = sin(along + across) * sin(along * 1.58 - across * 0.57);
        float light = mix(0.72, 1.05, 0.5 + 0.5 * sin(across * 1.5 - along * 0.11));
        vec3 foam = vec3(0.36, 0.52, 0.56) * smoothstep(0.51, 0.99, ring) * mix(0.39, 0.75, flowVertical);
        float spray = smoothstep(0.0, 0.14, vFlowEdge.x) * (1.0 - smoothstep(0.86, 1.0, vFlowEdge.x));
        diffuseColor.a *= mix(1.0, spray * (0.76 + 0.24 * ring), flowVertical);
        diffuseColor.rgb = diffuseColor.rgb * light + foam;
      `);
  };
  return { material, phase };
}

function groundMist(windClock, color) {
  return new THREE.ShaderMaterial({
    uniforms: {
      ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
      windClock,
      mistTone: { value: new THREE.Color(color) },
    },
    side: THREE.DoubleSide,
    transparent: true,
    depthWrite: false,
    fog: true,
    vertexShader: `
      #include <fog_pars_vertex>
      varying vec2 vMistUV;
      varying vec3 vMistPlace;
      void main() {
        vMistUV = uv;
        vMistPlace = position;
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `
      #include <fog_pars_fragment>
      uniform float windClock;
      uniform vec3 mistTone;
      varying vec2 vMistUV;
      varying vec3 vMistPlace;
      void main() {
        vec2 p = vMistUV * 2.0 - 1.0;
        float lift = sin(p.x * 2.3 + windClock * 0.45 + vMistPlace.z * 0.10) * 0.31;
        float veil = 1.0 - smoothstep(0.14, 1.0, length(vec2(p.x * 1.02, (p.y - lift) * 1.48)));
        float strands = 0.72 + 0.28 * sin(p.x * 11.0 + p.y * 4.6 - windClock * 0.46 + vMistPlace.x * 0.25);
        gl_FragColor = vec4(mistTone, veil * strands * 0.26);
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
}

function clothColor(color, windClock) {
  const cloth = new THREE.MeshLambertMaterial({ color, side: THREE.DoubleSide });
  cloth.onBeforeCompile = (shader) => {
    shader.uniforms.windClock = windClock;
    shader.vertexShader = shader.vertexShader.replace('#include <common>',
      '#include <common>\nuniform float windClock;').replace('#include <begin_vertex>', `
        #include <begin_vertex>
        float pitch = position.z * 0.41 + windClock * 5.5 - uv.x * 5.5;
        transformed.z += sin(pitch) * uv.x * 0.13;
        transformed.y += sin(pitch * 0.70) * uv.x * 0.050;
      `);
  };
  return cloth;
}

function ribbon(points, width, taper = false) {
  const vertices = [], uv = [], indices = [];
  for (let i = 0; i < points.length; i++) {
    const [x, y, z] = points[i];
    const tangent = i < points.length - 1 ? points[i + 1] : points[i - 1];
    let dx = tangent[0] - x, dz = tangent[2] - z;
    if (i === points.length - 1) { dx *= -1; dz *= -1; }
    const norm = Math.hypot(dx, dz) || 1;
    const endLoss = taper ? THREE.MathUtils.smoothstep(Math.min(i, points.length - i - 1), 0, 6) : 1;
    const w = width * 0.5 * (0.09 + 0.91 * endLoss);
    vertices.push(x - dz * w / norm, y, z + dx * w / norm);
    vertices.push(x + dz * w / norm, y, z - dx * w / norm);
    uv.push(0, i / (points.length - 1), 1, i / (points.length - 1));
    if (i < points.length - 1) indices.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function unevenRock(sx, sy, sz, turn) {
  const geometry = stoneShape.clone();
  const positions = geometry.attributes.position;
  for (let i = 0; i < positions.count; i++) {
    const x = positions.getX(i), y = positions.getY(i), z = positions.getZ(i);
    const noise = 1 + 0.13 * Math.sin(x * 7 + z * 3.2 + turn) * Math.cos(y * 5 - turn);
    positions.setXYZ(i, x * noise + y * 0.15, y + 0.07 * Math.sin(z * 5), z * noise);
  }
  geometry.computeVertexNormals();
  return geometry.scale(sx, sy, sz).rotateY(turn);
}

export function createNaturalScenery(length, wildlife) {
  const diffuse = (color, extra = {}) => new THREE.MeshLambertMaterial({ color, ...extra });
  const bough = cedarBough();
  const canopyShape = canopyMass(2);
  const distantCanopy = canopyMass(1);
  const windClock = { value: 0 };
  const groundMap = paintedSurface('plaster', 5, 7);
  const stream = movingWater(0x4d8490);
  const plunge = movingWater(0x9fbdc8, true);
  const reservoir = movingWater(0x5d7fa0);
  const m = {
    forestGround: diffuse(0x657c59, { vertexColors: true, map: groundMap }),
    mossGround: diffuse(0x566e5d, { vertexColors: true, map: groundMap }),
    highGround: diffuse(0xa78b70, { vertexColors: true, map: groundMap }),
    meadow: diffuse(0x9a995e, { vertexColors: true, map: groundMap }),
    rockWet: strataMaterial(0x5e7375, 0.022),
    rockDry: strataMaterial(0x94746f, 0.043),
    paleRock: strataMaterial(0xb19b86, 0.032),
    slate: strataMaterial(0x707685, 0.013),
    ridge: strataMaterial(0x888099, 0.021),
    darkRidge: strataMaterial(0x5e6879, 0.020),
    moss: diffuse(0x779862),
    cedar: diffuse(0x416c59),
    cedarLight: diffuse(0x669073),
    cedarDry: diffuse(0x607565),
    canopy: canopyPaint(0x51885f, windClock),
    canopyLight: canopyPaint(0x83aa69, windClock),
    canopyDark: canopyPaint(0x416d59, windClock),
    autumnBase: canopyPaint(0xc38650, windClock),
    autumnLight: canopyPaint(0xd6aa63, windClock),
    autumnShadow: canopyPaint(0xa75851, windClock),
    amber: diffuse(0xc38b53),
    scarlet: diffuse(0xae6252),
    bannerGold: clothColor(0xc7a55d, windClock),
    bannerRed: clothColor(0xb76856, windClock),
    fern: diffuse(0x6f9c64, { side: THREE.DoubleSide }),
    fernLight: diffuse(0xa3b981, { side: THREE.DoubleSide }),
    reeds: diffuse(0x95a17a),
    flower: diffuse(0xefcc8b, { emissive: 0x312210, emissiveIntensity: 0.35 }),
    violet: diffuse(0xa789ae),
    mushroom: diffuse(0xd39677),
    pale: diffuse(0xe3d5b7),
    bark: diffuse(0x765a48, { map: paintedSurface('wood', 2, 2) }),
    timber: diffuse(0x755f50),
    timberLight: diffuse(0xa7896e),
    cabin: diffuse(0xa48b76, { map: paintedSurface('plaster', 2, 2) }),
    roof: diffuse(0x4c6169),
    post: diffuse(0x536a69),
    path: diffuse(0xc8b8a0, { side: THREE.DoubleSide, map: paintedSurface('gravel', 2, 10) }),
    board: diffuse(0x858170),
    window: new THREE.MeshBasicMaterial({ color: 0xeacb95 }),
    ripple: new THREE.MeshBasicMaterial({ color: 0xa9c2c1, transparent: true, opacity: 0.49, depthWrite: false }),
    forestMist: groundMist(windClock, 0xb6d1c2),
    valleyMist: groundMist(windClock, 0xdab3a4),
    filteredSun: new THREE.MeshBasicMaterial({
      map: canopyLightTexture(), transparent: true, opacity: 0.23, depthWrite: false,
      blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    }),
    signal: new THREE.MeshBasicMaterial({ color: 0xffb65d }),
    shade: new THREE.MeshBasicMaterial({ map: contactShadow(), transparent: true, opacity: 0.68, depthWrite: false }),
  };
  const sign = (name, subtitle, tint) => new THREE.MeshBasicMaterial({ map: routePoster(name, subtitle, tint) });
  const signs = {
    creek: sign('溪岸步道', '雨林旧线', '#a6b991'), falls: sign('青岚瀑布', '林间观景台', '#97bacc'),
    nursery: sign('雨林苗圃', '林务工作站', '#adc087'), lookout: sign('云海望台', '山道观景步道', '#e1b27e'),
    mine: sign('旧线遗址', '山地矿运线', '#cfa585'), station: sign('山脊站', '黄昏联络线', '#dcb891'),
  };

  function rock(b, material, x, y, z, sx, sy, sz, turn) {
    b.add(material, unevenRock(sx, sy, sz, turn), x, y, z);
    if (Math.abs(x) < 27 && y < 0.62 && sy > 0.26) {
      groundShade(b, x, Math.max(0.044, y - sy * 0.36), z, sx * 2.5, sz * 2.66, turn);
    }
  }

  function groundShade(b, x, y, z, w, d, angle = 0) {
    const safeWidth = Math.min(w, (Math.abs(x) - 6.43) * 2);
    if (safeWidth < 0.18) return;
    const footprint = new THREE.PlaneGeometry(safeWidth, d).rotateZ(angle).rotateX(-Math.PI / 2);
    b.add(m.shade, footprint, x, y, z);
  }

  function path(b, points, width) {
    const trail = [];
    for (let i = 0; i < points.length - 1; i++) {
      const a = points[i], c = points[i + 1];
      const steps = Math.ceil(Math.hypot(c[0] - a[0], c[2] - a[2]) / 0.44);
      for (let step = 0; step < steps; step++) {
        const fraction = step / steps;
        trail.push(a.map((coordinate, axis) => THREE.MathUtils.lerp(coordinate, c[axis], fraction)));
      }
    }
    trail.push(points[points.length - 1]);
    b.add(m.path, ribbon(trail, width, true), 0, 0, 0);
  }

  function postSign(b, material, x, y, z) {
    b.post(m.post, x, y + 0.8, z, 0.065, 0.086, 1.6, 7);
    b.box(m.roof, x, y + 1.60, z - 0.03, 1.34, 0.79, 0.12);
    const panel = new THREE.PlaneGeometry(1.22, 0.69).rotateY(Math.PI);
    b.add(material, panel, x, y + 1.60, z - 0.099);
  }

  function cedar(b, x, y, z, size, drift, dry = false) {
    x = Math.sign(x) * Math.max(Math.abs(x), 6.50 + 1.66 * size);
    b.post(m.bark, x, y + 1.55 * size, z, 0.084 * size, 0.19 * size, 3.1 * size, 8);
    if (Math.abs(x) < 22) groundShade(b, x, y + 0.044, z, size * 2.6, size * 2.1);
    for (let i = 0; i < 4; i++) {
      const width = (1.31 - i * 0.26) * size;
      const height = (1.70 - i * 0.235) * size;
      const lift = y + (1.81 + i * 0.72) * size;
      const xOffset = i * drift * 0.10 * size;
      b.add(dry ? m.cedarDry : i % 2 ? m.cedarLight : m.cedar,
        bough.clone().scale(width, height, width * 0.9).rotateY(drift + i * 0.62), x + xOffset, lift, z);
      if (i < 2) {
        const side = i % 2 ? -1 : 1;
        b.beam(m.bark, [x, lift - 0.55 * size, z], [x + side * 0.83 * size, lift - 0.46 * size, z + 0.18 * size], 0.075 * size);
      }
    }
  }

  function oak(b, x, y, z, scale, random, autumn = false, distant = false) {
    x = Math.sign(x) * Math.max(Math.abs(x), 6.45 + 2.53 * scale);
    const lean = (random() - 0.45) * scale * 0.83;
    const low = autumn ? m.autumnShadow : m.canopyDark;
    const base = autumn ? m.autumnBase : m.canopy;
    const top = autumn ? m.autumnLight : m.canopyLight;
    const leaf = distant ? distantCanopy : canopyShape;
    const trunk = new THREE.CylinderGeometry(0.12 * scale, 0.23 * scale, 3.12 * scale, 9).rotateZ(-lean * 0.16);
    b.add(m.bark, trunk, x + lean * 0.33, y + 1.54 * scale, z);
    if (!distant) groundShade(b, x, y + 0.05, z, scale * 3.46, scale * 3.10);
    const branches = distant ? 4 : 6;
    for (let s = 0; s < branches; s++) {
      const angle = s * 2 * Math.PI / branches + random() * 0.43;
      const spread = (0.62 + random() * 0.55) * scale;
      const tip = [x + lean + Math.cos(angle) * spread, y + (2.83 + random() * 0.91) * scale, z + Math.sin(angle) * spread];
      b.beam(m.bark, [x + lean * 0.45, y + (1.64 + 0.14 * s) * scale, z], tip, 0.099 * scale);
      const crown = leaf.clone()
        .scale(scale * (0.78 + random() * 0.22), scale * (0.49 + random() * 0.32), scale * 0.90)
        .rotateY(angle);
      b.add(s > 3 ? top : s > 1 ? base : low, crown, tip[0], tip[1] + 0.23 * scale, tip[2]);
      if (s < 3 && !distant) {
        b.beam(m.bark, [x, y + 0.16 * scale, z], [x + Math.cos(angle) * 0.75 * scale, y + 0.018, z + Math.sin(angle) * 0.64 * scale], 0.088 * scale);
      }
    }
    b.add(top, leaf.clone().scale(1.08 * scale, 0.63 * scale, 1.13 * scale), x + lean, y + 3.94 * scale, z);
  }

  function fern(b, x, y, z, size, phase) {
    const v = [], indices = [];
    for (let i = 0; i < 7; i++) {
      const turn = phase + i * 2.4;
      const ax = Math.cos(turn), az = Math.sin(turn);
      const bend = 0.43 + Math.sin(i * 2.1) * 0.13;
      const tip = [ax * size * 0.68, y + size * bend, az * size * 0.68];
      const base = v.length / 3;
      v.push(0, y, 0, tip[0] * 0.42 - az * 0.12 * size, y + size * 0.48, tip[2] * 0.42 + ax * 0.12 * size,
        tip[0], tip[1], tip[2], tip[0] * 0.52 + az * 0.11 * size, y + size * 0.43, tip[2] * 0.52 - ax * 0.11 * size);
      indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(v.length / 3 * 2), 2));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    b.add(phase > 3 ? m.fern : m.fernLight, geometry, x, 0, z);
  }

  function wildFlowers(b, x, y, z, scale, random, autumn = false) {
    for (let i = 0; i < 5; i++) {
      const dx = (random() - 0.5) * scale;
      const dz = (random() - 0.5) * scale;
      const rise = (0.17 + random() * 0.38) * scale;
      b.beam(m.reeds, [x + dx, y, z + dz], [x + dx * 1.13, y + rise, z + dz], 0.011);
      const petal = shootShape.clone().scale(0.095 * scale, 0.049 * scale, 0.091 * scale);
      b.add(i % 3 === 1 && !autumn ? m.violet : m.flower, petal, x + dx * 1.13, y + rise, z + dz);
    }
  }

  function grassClump(b, x, z, scale, phase, dry) {
    const v = [], uv = [], ix = [];
    for (let i = 0; i < 8; i++) {
      const a = phase + i * Math.PI / 4.0;
      const width = (i % 2 ? 0.10 : 0.073) * scale;
      const height = (0.33 + Math.sin(i * 2.6) * 0.12) * scale;
      const dx = Math.cos(a), dz = Math.sin(a);
      const id = i * 4;
      v.push(-dz * width, 0, dx * width, dz * width, 0, -dx * width,
        dx * 0.23 * scale + dz * width * 0.5, height * 0.62, dz * 0.23 * scale - dx * width * 0.5,
        dx * 0.53 * scale, height, dz * 0.53 * scale);
      uv.push(0, 0, 1, 0, 1, 0.6, 0.5, 1);
      ix.push(id, id + 1, id + 2, id, id + 2, id + 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(ix);
    g.computeVertexNormals();
    b.add(dry ? m.fernLight : m.fern, g, x, 0.034, z);
  }

  function deadfall(b, x, z, length, heading) {
    const axisX = Math.sin(heading), axisZ = Math.cos(heading);
    const center = [x, 0.27, z];
    const body = new THREE.CylinderGeometry(0.25, 0.31, length, 12).rotateX(Math.PI / 2).rotateY(heading);
    b.add(m.bark, body, ...center);
    for (const s of [-1, 1]) {
      const edge = length * 0.5 + 0.012;
      for (const [r, material, shift] of [[0.235, m.timberLight, 0], [0.165, m.timber, 0.013], [0.105, m.timberLight, 0.022]]) {
        const ring = new THREE.CylinderGeometry(r, r, 0.019, 11).rotateX(Math.PI / 2).rotateY(heading);
        b.add(material, ring, x + s * axisX * (edge + shift), 0.27, z + s * axisZ * (edge + shift));
      }
    }
    for (let i = 0; i < 9; i++) {
      const d = (i - 4) * length / 11;
      const sprout = canopyShape.clone().scale(0.26 + (i % 3) * 0.07, 0.105 + i * 0.006, 0.28).rotateY(i * 0.83);
      if (i % 2) sprout.deleteAttribute('color');
      b.add(i % 2 ? m.moss : m.canopyLight, sprout,
        x + axisX * d + axisZ * Math.sin(i * 1.35) * 0.15, 0.48 + Math.cos(i) * 0.07, z + axisZ * d);
    }
    for (let i = 0; i < 4; i++) {
      const d = length * (i / 7 - 0.38);
      const offset = (i % 2 ? 1 : -1) * 0.23;
      b.add(m.mushroom, shootShape.clone().scale(0.14 + i * 0.012, 0.052, 0.095),
        x + axisX * d + offset * axisZ, 0.29 + i * 0.036, z + axisZ * d - offset * axisX);
    }
  }

  function grove(b, side, x, z, random, size = 1) {
    for (let i = 0; i < 13; i++) {
      const bx = side * (x + random() * 3.8);
      const bz = z + (random() - 0.5) * 7.7;
      const h = (3 + random() * 3.9) * size;
      const lean = (random() - 0.5) * 0.72;
      b.beam(i % 2 ? m.cedar : m.fernLight, [bx, 0.05, bz], [bx + lean, h, bz + 0.19], 0.082 + random() * 0.028);
      for (let j = 1; j < 5; j++) {
        b.post(m.cedarLight, bx + lean * j / 5, h * j / 5, bz + 0.19 * j / 5, 0.065, 0.066, 0.061, 7);
      }
      for (const s of [-1, 1]) {
        const cluster = shootShape.clone().scale(0.86 * size, 0.25 * size, 0.53 * size).rotateZ(s * 0.25);
        b.add(i % 2 ? m.cedarLight : m.cedar, cluster, bx + lean + s * 0.46, h - 0.55 + s * 0.42, bz);
      }
    }
  }

  function bank(b, side, terrain, heightAt, extent = 31) {
    const geometry = landscapeSurface(extent, length, (x, z) => {
      const across = side < 0 ? extent - x : x;
      // Both ends meet the same shoulder profile so the variation reads as a slope instead of a seam.
      const verge = 0.114 + THREE.MathUtils.smoothstep(across, 6.1, 23.3) * 0.27;
      const interior = THREE.MathUtils.smoothstep(length / 2 - Math.abs(z), 0, 5.45);
      return THREE.MathUtils.lerp(verge, heightAt(across, z), interior);
    });
    b.add(terrain, geometry, side * (6.40 + extent / 2), -0.14, 0);
  }

  function spring(b, side, width, material, shape, outer = 12.0) {
    const points = Array.from({ length: 15 }, (_, i) => {
      const z = (i / 14 - 0.5) * length;
      const y = THREE.MathUtils.lerp(-0.19, 0.071, THREE.MathUtils.smoothstep(14 - Math.abs(i * 2 - 14), 0, 4.35));
      return [side * (outer + Math.sin(z * 0.18 + shape) * 1.06), y, z];
    });
    b.add(material, ribbon(points, width), 0, 0, 0);
    for (let i = 1; i < points.length - 1; i++) {
      const [x, y, z] = points[i];
      if (y < 0.036) continue;
      b.box(m.ripple, x + Math.cos(i * 2.83) * width * 0.38, y + 0.02, z, 0.31 + (i % 3) * 0.27, 0.013, 0.10, i * 0.074);
      for (const s of sides) {
        if (i % 3 !== 0) rock(b, i % 2 ? m.moss : m.rockWet, x + s * (width * 0.5 + 0.07), 0.10, z, 0.47, 0.23, 0.66, i * 0.52);
      }
    }
  }

  function rail(b, x, y, z, len, wood = m.timber) {
    b.box(wood, x, y + 0.75, z, 0.14, 0.12, len);
    b.box(wood, x, y + 0.36, z, 0.10, 0.10, len);
    for (let step = -len / 2 + 0.65; step < len / 2; step += 1.88) {
      b.box(m.post, x, y + 0.43, z + step, 0.16, 0.86, 0.19);
    }
  }

  function boardwalk(b, x, y, z, len, width) {
    for (let step = -len / 2; step < len / 2; step += 0.38) {
      b.box(Math.floor(step * 9) % 3 ? m.timberLight : m.board, x, y + 0.14, z + step, width, 0.17, 0.345);
    }
    for (const side of sides) {
      const px = x + side * width * 0.44;
      rail(b, px, y + 0.17, z, len);
      for (let step = -len / 2 + 1; step < len / 2; step += 3.8) b.box(m.timber, px, y * 0.55, z + step, 0.21, y + 0.28, 0.23);
    }
  }

  function cabin(b, x, y, z, width, depth, style) {
    const height = 2.4 + 0.35 * style;
    b.box(m.post, x, y + 0.24, z, width + 0.50, 0.44, depth + 0.54);
    b.box(m.cabin, x, y + 0.45 + height / 2, z, width, height, depth);
    for (let oy = 0.58; oy < height + 0.40; oy += 0.23) {
      b.box(m.timberLight, x, y + oy, z, width + 0.046, 0.035, depth + 0.046);
    }
    for (const s of sides) {
      const angle = s * 0.41;
      const gable = new THREE.BoxGeometry(width * 0.61, 0.21, depth + 0.81).rotateZ(angle * -1);
      b.add(m.roof, gable, x + s * width * 0.265, y + height + 0.91, z);
      b.box(m.roof, x + s * (width * 0.5 + 0.03), y + height + 0.55, z, 0.15, 0.14, depth + 0.87);
      for (const axis of [-1, 0, 1]) {
        const wz = z + axis * depth * 0.27;
        b.box(m.timber, x + s * (width * 0.5 + 0.065), y + height * 0.58 + 0.42, wz, 0.18, 0.96, 0.80);
        b.box(m.window, x + s * (width * 0.5 + 0.16), y + height * 0.58 + 0.42, wz, 0.051, 0.74, 0.63);
        b.box(m.timber, x + s * (width * 0.5 + 0.21), y + height * 0.58 + 0.42, wz, 0.069, 0.77, 0.058);
      }
    }
    b.box(m.timber, x, y + 1.19, z - depth * 0.5 - 0.09, 0.96, 1.56, 0.15);
    b.box(m.timberLight, x, y + 1.81, z - depth * 0.5 - 0.55, width * 0.67, 0.13, 1.34);
    b.box(m.post, x + width * 0.27, y + height + 1.26, z + depth * 0.29, 0.48, 1.05, 0.52);
  }

  function falls(b, side, originZ, level, random) {
    const x = side * (16.3 + level * 0.35);
    const top = 4.0 + level * 1.6;
    for (let i = 0; i < 6; i++) {
      rock(b, i % 2 ? m.rockWet : m.slate, x + side * (1.05 + (i % 2) * 1.20), 0.70 + i * (top / 7),
        originZ + (i - 2.5) * 0.55, 2.3 + random() * 0.8, 1.38 + random() * 0.96, 2.25, random() * Math.PI);
    }
    rock(b, m.rockWet, x - side * 0.61, top - 0.32, originZ, 1.76, 0.61, 1.49, -0.42);
    rock(b, m.moss, x - side * 0.12, top + 0.18, originZ + 0.82, 1.32, 0.44, 1.09, 0.08);
    for (let i = 0; i < 5; i++) {
      const offset = (i - 2) * 0.31;
      const shape = new THREE.PlaneGeometry(0.51 + (i % 2) * 0.16, top, 4, 16).rotateY(-side * Math.PI / 2);
      const pos = shape.attributes.position;
      for (let v = 0; v < pos.count; v++) {
        const y = pos.getY(v);
        const drop = (y + top / 2) / top;
        const flutter = 0.076 * Math.sin(drop * 12 + i * 3) * (1 - drop);
        pos.setX(v, -side * (0.86 * (1 - drop) ** 2 - Math.sin(drop * Math.PI) * 0.23 + flutter));
        pos.setZ(v, pos.getZ(v) * (0.81 + 0.45 * (1 - drop)) + flutter * 0.36);
      }
      shape.computeVertexNormals();
      b.add(plunge.material, shape, x - side * (1.6 + i * 0.05), top * 0.5 + 0.14, originZ + offset);
    }
    for (let i = 0; i < 15; i++) {
      const angle = i * 2.25;
      const px = x - side * (2.3 + 0.93 * Math.abs(Math.sin(angle)));
      b.box(m.ripple, px, 0.09, originZ + Math.cos(angle) * (0.8 + random() * 0.6), 0.13 + random() * 0.70, 0.02, 0.21);
    }
  }

  function pool(b, side, z, size, material = stream.material) {
    const waters = new THREE.CircleGeometry(1, 38).rotateX(-Math.PI / 2).scale(3.6 * size, 1, 6.4 * size);
    const x = side * (9.3 + 3.6 * size);
    b.add(material, waters, x, 0.054, z);
    for (let i = 0; i < 15; i++) {
      const a = i * 2 * Math.PI / 15;
      const stoneX = x + 3.52 * size * Math.cos(a);
      rock(b, i % 4 ? m.rockWet : m.moss, stoneX, 0.019, z + 6.02 * size * Math.sin(a), 0.34 + i % 3 * 0.13, 0.18, 0.67, i);
    }
  }

  function wisps(b, side, z, layers, mountain = false) {
    const tone = mountain ? m.valleyMist : m.forestMist;
    for (const [i, [offset, height, width, spread]] of layers.entries()) {
      const haze = new THREE.PlaneGeometry(width, height).rotateY(side * (i % 2 ? 0.63 : 1.04));
      b.add(tone, haze, side * (offset + spread), height * 0.46 + (mountain ? 1.5 : 0.03), z + spread * (i % 2 ? -1 : 1));
    }
  }

  function highCanopy(b, side, z, upper) {
    const x = side * (11.9 + (upper ? 0.6 : 0));
    const base = 11.7 + (upper ? 0.8 : 0);
    const crownRoot = [x - side * 1.07, base - 0.70, z + 1.20];
    const trunkKnee = [x + side * 0.11, 4.4, z + 0.27];
    b.beam(m.bark, [x + side * 0.27, 0.015, z], trunkKnee, 0.76);
    b.beam(m.bark, trunkKnee, [x - side * 0.25, base * 0.73, z + 0.78], 0.56);
    b.beam(m.bark, [x - side * 0.25, base * 0.73, z + 0.78], crownRoot, 0.40);
    groundShade(b, x, 0.07, z, 4.9, 4.2);
    for (let i = 0; i < 5; i++) {
      const theta = i * 2.2;
      b.beam(m.bark, [x, 0.43, z], [x + Math.cos(theta) * 1.26, 0.039, z + Math.sin(theta) * 1.18], 0.24);
    }
    const arms = [
      crownRoot,
      [side * 8.22, base + 0.22, z + 2.35],
      [side * 5.68, base + 0.48, z + 2.54],
      [side * 2.57, base + 0.76, z + 1.90],
    ];
    for (const branch of [-1, 1]) {
      const tip = [x + side * 1.73, base - 1.34, z + branch * 2.10];
      b.beam(m.bark, [x - side * 0.27, base * 0.71, z + 0.73], tip, 0.23);
      b.add(m.canopy, canopyShape.clone().scale(1.46, 0.87, 1.43), tip[0], tip[1] + 0.53, tip[2]);
    }
    for (let i = 0; i < arms.length - 1; i++) {
      b.beam(m.bark, arms[i], arms[i + 1], 0.24 - i * 0.039);
      const [px, y, pz] = arms[i + 1];
      const shape = canopyShape.clone().scale(1.56 + i * 0.34, 0.79 + i * 0.09, 1.46 + i * 0.28).rotateY(i * 0.71);
      b.add(i % 2 ? m.canopyDark : m.canopy, shape, px, y + 0.4, pz);
      b.add(m.canopyLight, distantCanopy.clone().scale(1.01 + i * 0.22, 0.72, 0.92), px + side * 0.70, y + 0.9, pz - 0.60);
      if (i < 2) {
        const mid = [px + side * 0.44, y - 0.89, pz - 0.48];
        const tip = [px - side * 0.32, y - 1.47, pz - 0.50];
        b.beam(m.fern, [px, y - 0.33, pz], mid, 0.055);
        b.beam(m.fern, mid, tip, 0.038);
        b.add(m.canopyDark, distantCanopy.clone().scale(0.19, 0.33, 0.20), ...tip);
      }
    }
  }

  function sunbreak(b, side, z, width, height) {
    for (let i = 0; i < 2; i++) {
      const ray = new THREE.PlaneGeometry(width - i * 0.38, height - i * 0.56)
        .rotateZ(-side * (0.34 + i * 0.055)).rotateY(side * (i - 1) * 0.16);
      b.add(m.filteredSun, ray, side * (13.17 + i * 0.90), height * 0.43 + 0.24,
        z + i * 1.25 - 1.37);
    }
  }

  function valleyCrossing(b, side, z, raised) {
    const start = 8.45, end = raised ? 21.3 : 18.7;
    const rise = raised ? 2.44 : 1.42;
    const length = end - start;
    const heightAt = (u) => 0.24 + rise * u + 0.42 * Math.sin(u * Math.PI);
    for (let i = 0; i <= 29; i++) {
      const u = i / 29;
      const px = side * (start + length * u);
      const y = heightAt(u);
      b.box(i % 4 ? m.timberLight : m.timber, px, y, z, length / 30, 0.14, 1.98);
      for (const edge of sides) {
        const oz = z + edge * 0.89;
        if (i % 3 === 0) {
          b.box(m.post, px, y + 0.38, oz, 0.11, 0.88, 0.15);
          b.box(m.timber, px, y + 0.81, oz, 0.20, 0.073, 0.20);
        }
        if (i < 29) {
          const nextU = (i + 1) / 29;
          const nextX = side * (start + length * nextU);
          for (const h of [0.33, 0.78]) {
            b.beam(m.timber, [px, y + h, oz], [nextX, heightAt(nextU) + h, oz], 0.067);
          }
        }
        if (i % 7 === 0 && i > 0) {
          b.box(m.post, px, y * 0.42, oz, 0.23, Math.max(0.42, y), 0.23);
        }
      }
    }
    rock(b, m.slate, side * (end + 1.2), rise * 0.51, z, 2.65, rise, 3.10, side * 0.76);
  }

  function bannerStand(b, side, z, golden) {
    const x = side * 9.67;
    b.post(m.post, x, 2.12, z, 0.047, 0.082, 4.18, 8);
    b.box(m.timber, x - side * 0.58, 4.03, z, 1.23, 0.081, 0.088);
    const flag = new THREE.PlaneGeometry(1.19, 0.50, 9, 3);
    if (side > 0) flag.rotateY(Math.PI);
    b.add(golden ? m.bannerGold : m.bannerRed, flag, x - side * 0.585, 3.76, z + 0.042);
  }

  return {
    buildForest: (index, random) => buildForest(index, random, { m, wildlife, bank, rock, oak, fern, cedar, grove, grassClump, deadfall, distantCanopy,
      wildFlowers, spring, pool, falls, boardwalk, rail, cabin, path, postSign, signs, wisps, highCanopy, sunbreak, water: stream.material }),
    buildMountain: (index, random) => buildMountain(index, random, { m, wildlife, bank, rock, oak, fern, cedar, grassClump,
      wildFlowers, pool, falls, boardwalk, rail, cabin, path, postSign, signs, wisps, valleyCrossing, bannerStand, reservoir: reservoir.material }),
    updateTime(seconds) {
      stream.phase.value = reservoir.phase.value = plunge.phase.value = seconds;
      windClock.value = seconds;
    },
  };
}

const forestNames = ['bamboo-ravine', 'waterfall', 'reed-wetlands', 'cedar-grove',
  'ranger-station', 'fern-clearing', 'stone-bridge', 'forest-nursery'];
const mountainNames = ['red-gorge', 'autumn-arcade', 'terraced-hillside', 'alpine-lake',
  'stone-outpost', 'old-mining-line', 'wind-ridge', 'switchback-trail'];

function buildForest(index, random, kit) {
  const { m, wildlife, bank, rock, oak, fern, cedar, grove, wildFlowers, grassClump, deadfall, spring, pool, falls,
    boardwalk, rail, cabin, path, postSign, signs, wisps, highCanopy, sunbreak, water, distantCanopy } = kit;
  const b = createSceneryBatch();
  const variant = index % 8;
  const secondary = index >= 8;
  const direction = ((index ^ (index >> 2) ^ (index >> 3)) & 1) === 0 ? -1 : 1;
  const fauna = [];

  for (const side of sides) {
    const primary = side === direction;
    const wetland = primary && [0, 1, 2, 6].includes(variant);
    const settled = !primary && hasLandmark('forest', index);
    const clearing = variant === 2 || variant === 5;
    const hill = wetland ? 1.1 : (secondary ? 3.8 : 2.2);
    bank(b, side, wetland ? m.mossGround : m.forestGround, (x, z) => {
      const depth = THREE.MathUtils.smoothstep(x, wetland ? 14 : 5, 26);
      const waves = 0.59 + 0.26 * Math.cos(z * 0.37 + side * index) + 0.13 * Math.sin(x * 1.15 + z * 0.57);
      return (wetland ? 0.09 : 0.17) + depth * hill * waves;
    });
    // A continuous forested ridge behind the gaps between village buildings.
    // Keep its variation independent of the seeded plants and wildlife.
    for (let j = 0; j < 4; j++) {
      const phase = 1.73 * index + j * 0.84 + side;
      const rise = 7.9 + 3.2 * Math.sin(phase) + (secondary ? 2 : 0);
      const distance = 45 + 5 * Math.cos(phase);
      b.add(m.canopyDark, distantCanopy.clone().scale(13, rise, 13).rotateY(phase),
        side * distance, 0.13, j * 8 - 12);
      b.add(m.canopy, distantCanopy.clone().scale(5.7, 2.71, 6.8).rotateY(-phase),
        side * (distance - 5), rise * 0.75, j * 8 - 12.4);
    }
    const treeCount = clearing ? 4 : variant === 3 ? 7 : 5;
    for (let i = 0; i < treeCount; i++) {
      const z = -14.2 + i * 30.8 / treeCount + (random() - 0.5) * 3.3;
      const x = side * ((clearing || settled ? 26 : 20.6) + random() * 10.1);
      if ((index + i) % 3 === 1) {
        cedar(b, x, 0.38 + hill * 0.22, z, 1.1 + random() * 1.09, side * random(), false);
      } else {
        oak(b, x, 0.24 + hill * 0.24, z, 1.21 + random() * 1.19, random, false, true);
      }
    }
    for (let i = 0; i < (clearing ? 1 : 3); i++) {
      const z = -10.9 + i * 10.05 + random() * 3.1;
      if (!primary || (!wetland && variant !== 4 && variant !== 7)) {
        const x = side * (settled ? 22 + random() * 2.4 : i === 1 ? 15.3 + random() * 2.4 : 12.2 + random() * 3.2);
        if ((i + variant) % 3 === 2) cedar(b, x, 0.10, z, 1.04 + random() * 0.60, side * 0.52);
        else oak(b, x, 0.08, z, 1.03 + random() * 0.66, random);
      }
    }
    for (let i = 0; i < 13; i++) {
      const z = (i - 6) * 2.40 + (random() - 0.5) * 1.45;
      const x = side * (7.3 + random() * (wetland ? 1.48 : 4.5));
      if (i % 4 !== 1) fern(b, x, 0.03, z, 0.53 + random() * 0.66, random() * 6.28);
      if ((i + variant) % 5 === 0) wildFlowers(b, x + side * 0.38, 0.05, z + 0.30, 0.86, random);
      grassClump(b, side * (6.95 + random() * 1.40), z + 0.76, 0.64 + random() * 0.54, i * 0.91, false);
      if (i % 3 === 1) rock(b, i % 2 ? m.moss : m.rockWet, x + side * 0.39, 0.11, z,
        0.43 + random() * 0.37, 0.14 + random() * 0.31, 0.27 + random() * 0.51, i * 0.52);
    }
    if (!primary) {
      if (settled) {
        for (let j = 0; j < 7; j++) {
          const z = -14.5 + j * 4.77;
          if (Math.abs(z) < 6.5 || (j + index) % 3 === 1) continue;
          const x = side * (10.96 + 0.63 * Math.cos(j + index));
          b.add(m.canopy, distantCanopy.clone().scale(1.13, 0.91, 1.57), x, 0.44, z);
          b.add(m.canopyLight, distantCanopy.clone().scale(0.78, 0.64, 0.86), x - side * 0.63, 0.36, z + 0.75);
        }
      }
      path(b, [[side * 8.0, 0.062, -16], [side * 8.8, 0.069, -10], [side * 8.43, 0.069, -3],
        [side * (secondary ? 10.6 : 9.1), 0.080, 4.2], [side * 8.40, 0.084, 11.0], [side * 8.2, 0.07, 16]], 1.13);
      if (secondary) {
        for (let i = 0; i < 5; i++) {
          const z = -9 + i * 4.8;
          b.post(m.timber, side * 9.07, 0.45, z, 0.072, 0.096, 0.89, 7);
          b.box(m.pale, side * 9.07, 0.72, z - 0.08, 0.11, 0.12, 0.025);
        }
      }
    }
  }

  const s = direction;
  switch (variant) {
    case 0:
      spring(b, s, 3.10, water, index * 0.52, 11.7);
      grove(b, s, 12.9, -9.1, random, 1.16);
      grove(b, s, secondary ? 16.1 : 13.7, 7.2, random, 1.05);
      boardwalk(b, s * 8.45, 0.28, 3.4, 13.4, 1.14);
      postSign(b, signs.creek, s * 7.52, 0.05, -7.6);
      fauna.push(wildlife('heron', s * 11.25, 0.080, 5.1, -s * 1.22, 0.92, index));
      break;
    case 1:
      pool(b, s, -1.1, secondary ? 1.16 : 0.96);
      falls(b, s, 0, secondary ? 2 : 1, random);
      boardwalk(b, s * 8.57, 0.32, -3.1, 11.9, 1.43);
      postSign(b, signs.falls, s * 8.30, 0.20, -10.2);
      rock(b, m.rockWet, s * 17.9, 2.8, 3.2, 4.4, 4.6, 3.4, 0.43);
      wisps(b, s, 0.6, [[11.8, 1.12, 5.4, 0.5], [11.7, 2.15, 6.9, 2.8], [13.62, 2.0, 7.65, 3.1]]);
      if (secondary) sunbreak(b, s, 4.1, 2.7, 10.6);
      rock(b, m.moss, -s * 16.6, 0.58, -8.4, 4.05, 1.97, 5.02, 0.57);
      for (let i = 0; i < 4; i++) fern(b, -s * (10.0 + i * 0.43), 0.19, -7.2 + i * 1.58, 1.16 + random() * 0.62, index + i * 0.8);
      if (secondary) fern(b, s * 10.6, 0.09, 6.5, 2.3, index);
      break;
    case 2:
      pool(b, s, 1.8, 1.12);
      boardwalk(b, s * 9.12, 0.25, 0.75, 22.5, 1.42);
      for (let i = 0; i < 36; i++) {
        const x = s * (10.0 + random() * 6.2);
        const z = (random() - 0.5) * 24;
        const h = 0.27 + random() * 0.86;
        b.beam(m.reeds, [x, 0.04, z], [x + s * 0.13, h, z + 0.06], 0.033);
        if (i % 2 === 0) b.add(m.timber, shootShape.clone().scale(0.048, 0.126, 0.044), x + 0.13 * s, h, z + 0.06);
      }
      fauna.push(wildlife('heron', s * 10.1, 0.06, -2.2, -s * 1.24, 1.1, index * 0.3));
      wisps(b, s, 3.6, [[11.6, 0.8, 9.4, 1.1], [13.8, 1.5, 7.5, 3.9]]);
      if (secondary) fauna.push(wildlife('heron', s * 14.2, 0.058, 5.2, s * 0.81, 0.89, index));
      break;
    case 3:
      for (let i = 0; i < 6; i++) cedar(b, s * (12.0 + (i % 2) * 3.8), 0.07, -13.0 + i * 5.23,
        1.4 + random() * 0.61, s * (0.26 + 0.24 * i));
      for (let i = 0; i < 5; i++) {
        const z = -9.4 + i * 4.2;
        b.post(m.pale, s * 8.32, 0.13, z, 0.046, 0.056, 0.25, 7);
        b.add(m.mushroom, shootShape.clone().scale(0.15, 0.077, 0.14), s * 8.32, 0.277, z);
      }
      fauna.push(wildlife('deer', s * 9.55, 0.04, 3.2, -s * 1.06, 1.07, index));
      deadfall(b, s * 9.76, -7.4, secondary ? 4.83 : 3.61, 0.56 * s);
      if (secondary) highCanopy(b, -s, -8.2, true);
      if (secondary) fauna.push(wildlife('deer', s * 12.35, 0.15, 7.25, s * 0.73, 0.76, index + 0.6));
      break;
    case 4:
      cabin(b, s * 13.75, 0.06, 2.5, secondary ? 5.45 : 4.35, 5.55, 1);
      rail(b, s * 9.08, 0.03, -1.1, 13.8);
      postSign(b, signs.nursery, s * 8.20, 0.015, -8.15);
      for (let i = 0; i < 7; i++) {
        const z = -11.25 + i * 1.31;
        b.box(m.timber, s * 10.0, 0.25 + (i % 2) * 0.12, z, 0.70, 0.48 + (i % 2) * 0.22, 0.82);
        b.box(m.timberLight, s * 10.0, 0.50 + (i % 2) * 0.24, z, 0.74, 0.06, 0.84);
      }
      if (secondary) fauna.push(wildlife('dove', s * 11.2, 3.5, 3.6, -s * 0.82, 0.56, index));
      break;
    case 5:
      for (let i = 0; i < 17; i++) wildFlowers(b, s * (8.36 + random() * 5.5), 0.07, -12.6 + 1.53 * i, 0.77 + random() * 0.56, random);
      for (let i = 0; i < 3; i++) rock(b, m.moss, s * (14.1 + i * 1.9), 0.48, 2.2 + i * 2.0, 1.22, 0.71, 1.07, i);
      fauna.push(wildlife('rabbit', s * 8.77, 0.05, -1.0, -s * 0.9, 1.21, index));
      fauna.push(wildlife('rabbit', s * 9.36, 0.05, 2.8, s * 0.24, 0.98, index + 1.2));
      deadfall(b, s * 11.09, 2.28, 3.33, -0.68 * s);
      fauna.push(wildlife('butterfly', s * 8.92, 1.18, -4.25, -s * 0.91, 1.12, index * 0.37));
      sunbreak(b, s, 0.4, 3.4, 12.1);
      if (secondary) fauna.push(wildlife('butterfly', -s * 8.85, 1.06, 3.30, s * 1.13, 0.93, index + 0.96));
      break;
    case 6: {
      spring(b, s, 3.46, water, 0.4 + index * 0.83, 12.81);
      const z = 2.8;
      for (let i = -7; i <= 7; i++) {
        const px = s * 12.1 + i * 0.50;
        const top = 0.3 + 0.94 * Math.cos(i * Math.PI / 14);
        b.box(m.rockWet, px, top, z, 0.533, 0.43, 1.85);
        for (const d of sides) {
          b.box(m.paleRock, px, top + 0.39, z + d * 0.78, 0.52, 0.35, 0.21);
          if (i % 3 === 0) b.box(m.rockWet, px, top + 0.54, z + d * 0.78, 0.28, 0.24, 0.28);
        }
      }
      postSign(b, signs.creek, s * 7.65, 0.06, -5.4);
      highCanopy(b, s, 10.51, secondary);
      if (secondary) falls(b, s, 7.1, 0, random);
      break;
    }
    case 7:
      grove(b, s, 16.6, 6.1, random, 0.88);
      cabin(b, s * 14.1, 0.10, 7.4, 3.9, 4.4, 0);
      for (let row = 0; row < 4; row++) {
        const x = s * (9.50 + row * 1.28);
        b.box(m.timber, x, 0.18, -4.0, 1.06, 0.33, 8.5);
        b.box(m.moss, x, 0.364, -4, 0.89, 0.07, 8.3);
        for (let j = 0; j < 8; j++) fern(b, x, 0.417, -7.25 + j * 0.94, 0.44 + random() * 0.32, random() * 4.9);
      }
      postSign(b, signs.nursery, s * 8.71, 0.025, -8.8);
      break;
  }
  const group = b.finish(`forest-${forestNames[variant]}${secondary ? '-upper' : ''}`);
  addLandmark(group, 'forest', index, -direction);
  for (const figure of fauna) group.add(figure);
  return group;
}

function buildMountain(index, random, kit) {
  const { m, wildlife, bank, rock, oak, fern, cedar, grassClump, wildFlowers, pool, falls, boardwalk, rail, cabin,
    path, postSign, signs, wisps, valleyCrossing, bannerStand, reservoir } = kit;
  const b = createSceneryBatch();
  const variant = index % 8;
  const secondary = index >= 8;
  const direction = ((index ^ (index >> 1) ^ (index >> 3)) & 1) === 1 ? -1 : 1;
  const fauna = [];

  for (const side of sides) {
    const primary = side === direction;
    const open = primary && [2, 3, 6].includes(variant);
    const settled = !primary && hasLandmark('mountain', index);
    bank(b, side, open ? m.meadow : m.highGround, (x, z) => {
      const hill = THREE.MathUtils.smoothstep(x, open ? 13 : 5, 27);
      return 0.13 + hill * (0.40 + 0.23 * Math.cos(z * 0.32 + index) + 0.22 * Math.sin(x * 0.42 - z * 0.19))
        * (open ? 1.8 : secondary ? 5.4 : 4.1);
    });
    const profiles = [
      [[9.6, 6.5], [13.9, 8.1], [17.6, 10.3], [12.6, 13.4]],
      [[4.2, 8.0], [6.9, 13.8], [8.8, 15.1], [11.7, 16.3]],
      [[3.7, 7.1], [6.2, 9.0], [12.9, 12.6], [15.6, 15.9]],
      [[4.3, 8.2], [7.8, 10.1], [14.4, 13.7], [16.2, 12.8]],
      [[6.9, 9.9], [7.9, 10.7], [12.4, 11.1], [17.7, 13.5]],
      [[10.9, 8.1], [14.2, 10.1], [11.1, 10.5], [14.2, 13.3]],
      [[3.1, 7.1], [4.9, 8.1], [8.9, 10.3], [11.2, 13.5]],
      [[6.9, 7.6], [9.9, 11.2], [13.2, 14.1], [14.0, 12.9]],
    ][variant];
    for (let i = 0; i < profiles.length; i++) {
      const [rise, base] = profiles[i];
      const x = side * ((open ? 39 : settled ? 35 : 28) + i * 8.3 + random() * 3.4);
      const z = -12 + i * 8.8 + (random() - 0.5) * 7;
      rock(b, i < 2 ? (side === direction ? m.rockDry : m.slate) : i === 2 ? m.ridge : m.darkRidge,
        x, 1.4 + rise * 0.46, z, base, rise * (0.84 + random() * 0.60), 7 + random() * 8, side * 0.52 + random());
    }
    for (let i = 0; i < 10; i++) {
      const z = -13.4 + i * 3.08 + (random() - 0.5) * 1.40;
      const x = side * (7.45 + random() * (open ? 1.92 : 3.70));
      if ((i + variant) % 3 === 1) {
        rock(b, i % 2 ? m.paleRock : m.rockDry, x, 0.16, z, 0.33 + random() * 0.57, 0.22 + random() * 0.37, 0.32 + random() * 0.54, i * 0.42);
      } else if (i % 2) {
        wildFlowers(b, x, 0.01, z, 0.72 + random() * 0.38, random, true);
      } else {
        fern(b, x, 0.06, z, 0.48 + random() * 0.53, random() * 6.28);
      }
      if (i % 3 !== 1) grassClump(b, side * (7.0 + random() * 2.10), z - 0.53, 0.82 + random() * 0.39, i * 1.44, true);
    }
    for (let i = 0; i < (open ? 2 : 5); i++) {
      const x = side * (settled ? 23 + random() * 5 : open ? 20 + random() * 6.4 : 13.0 + random() * 7.6);
      const y = 0.40 + random() * (primary ? 0.47 : 0.22);
      const z = -14.50 + i * (open ? 21.0 : 6.67) + random() * 2.9;
      if (variant === 1 || (index + i) % 5 === 1) oak(b, x, y, z, 0.98 + random() * 0.55, random, true);
      else cedar(b, x, y, z, 1.07 + random() * 0.60, side * (random() + 0.25), true);
    }
    if (!primary) {
      path(b, [[side * 8.5, 0.032, -16], [side * 7.82, 0.048, -7], [side * 9.15, 0.09, 1],
        [side * (secondary ? 9.9 : 8.46), 0.075, 9], [side * 8.28, 0.041, 16]], 1.26);
    }
  }

  const s = direction;
  switch (variant) {
    case 0:
      for (let i = 0; i < 8; i++) {
        const z = -14.3 + i * 4.1;
        const x = s * (14.4 + Math.sin(i * 1.15) * 2.2);
        const rise = 1.6 + random() * (secondary ? 2.9 : 1.8);
        rock(b, i % 2 ? m.rockDry : m.paleRock, x, rise * 0.48, z, 3.2 + random() * 1.18, rise, 2.3 + random() * 1.2, 0.21 * i);
        rock(b, m.slate, x + s * 3.66, rise + 1.29, z + 0.65, 4.5, rise + 0.7, 3.6, 0.34 * i);
      }
      for (let i = 0; i < 7; i++) {
        const x = s * (20.9 + i * 1.1);
        const rise = 3.6 + random() * 4.9;
        const cap = new THREE.CylinderGeometry(0.61 + random() * 0.4, 0.9 + random() * 0.45, rise, 6, 2)
          .rotateZ((i % 2 ? s : -s) * 0.11).rotateY(i * 0.7);
        b.add(i % 2 ? m.slate : m.rockDry, cap, x, rise * 0.43, -7.6 + i * 2.53);
      }
      rail(b, s * 7.24, 0.03, 4.4, 17.5, m.post);
      fauna.push(wildlife('hawk', s * 14.1, 10.1, 5.8, -s * 1.08, 1.22, index));
      break;
    case 1:
      for (let i = 0; i < 6; i++) oak(b, s * (9.62 + (i % 2) * 2.0), 0.016, -13.7 + i * 5.38,
        0.95 + random() * 0.46, random, true);
      for (let i = 0; i < 22; i++) {
        const x = s * (7.1 + random() * 4.1);
        const z = -13.35 + (i - 1) * 1.35;
        b.add(i % 2 ? m.amber : m.scarlet, shootShape.clone().scale(0.17, 0.015, 0.08).rotateY(i * 0.46), x, 0.05, z);
      }
      fauna.push(wildlife('fox', s * 8.95, 0.05, 0.22, -s * 1.26, 1.21, index));
      break;
    case 2:
      for (let i = 0; i < 4; i++) {
        const x = s * (10.15 + i * 3.22), y = 0.24 + i * 0.85;
        b.box(m.rockDry, x, y / 2, 0.6 + i, 3.60, y, 23 - i * 3.7);
        b.box(m.board, x, y, 0.6 + i, 3.56, 0.20, 23 - i * 3.7);
        rail(b, x - s * 1.46, y + 0.06, 0.6 + i, 20 - i * 3.7);
        for (let j = 0; j < 6; j++) {
          const z = -8.2 + j * 2.68 + i * 0.67;
          if (Math.abs(z - 0.6 - i) < (22 - i * 3.7) * 0.47)
            wildFlowers(b, x + s * 0.49, y + 0.15, z, secondary ? 1.10 : 0.84, random, true);
        }
      }
      cabin(b, s * 19.25, 2.85, 3.8, 3.95, 4.22, 1);
      break;
    case 3:
      pool(b, s, 0.8, secondary ? 1.39 : 1.21, reservoir);
      boardwalk(b, s * 8.60, 0.27, 2.2, 18.8, 1.55);
      postSign(b, signs.lookout, s * 7.87, 0.051, -8.8);
      wisps(b, s, 3.5, [[14.7, 2.3, 11.3, 3.0], [23.6, 3.1, 21.0, 4.7]], true);
      if (secondary) falls(b, s, 7.48, 0, random);
      fauna.push(wildlife('heron', s * 11.1, 0.08, 3.85, -s * 1.08, 0.99, index));
      fauna.push(wildlife('hawk', s * 18.4, 9.1, 8.8, -s * 1.15, 1.1, index * 0.49));
      break;
    case 4:
      cabin(b, s * 12.25, 0.37, 3.1, secondary ? 6.2 : 5.1, 6.1, 2);
      postSign(b, signs.station, s * 7.95, 0.07, -6.8);
      boardwalk(b, s * 8.53, 0.19, 2.4, 16.6, 1.14);
      for (const z of [-6.9, 8.9]) {
        b.post(m.post, s * 7.66, 1.57, z, 0.068, 0.077, 3.1, 8);
        b.box(m.roof, s * 7.66, 2.81, z, 0.26, 0.53, 0.24);
        b.add(m.signal, shootShape.clone().scale(0.086, 0.10, 0.036), s * 7.66, 2.88, z - 0.14);
      }
      break;
    case 5:
      for (let i = 0; i < 10; i++) {
        const z = -13.5 + i * 2.84;
        const x = s * (10.41 + 0.91 * Math.sin(i * 0.31));
        b.box(m.timber, x, 0.21, z, 1.98, 0.32, 0.39);
        if (i % 2) rock(b, m.rockDry, x + s * 2.14, 0.48, z, 1.08, 0.58, 1.15, i);
        if (i < 9) {
          const next = s * (10.41 + 0.91 * Math.sin((i + 1) * 0.31));
          for (const d of sides) b.beam(m.post, [x + d * 0.62, 0.43, z], [next + d * 0.62, 0.43, z + 2.84], 0.073);
        }
      }
      postSign(b, signs.mine, s * 7.74, 0.05, -8.65);
      cabin(b, s * 15.18, 0.39, -0.6, 3.1, 3.9, 1);
      for (const dz of [-0.71, 0.71]) {
        for (const side of [-1, 1]) b.post(m.post, s * 11.09 + side * 0.60, 0.58, 4.11 + dz, 0.20, 0.20, 0.14, 9);
      }
      for (const side of [-1, 1]) {
        b.add(m.timber, new THREE.BoxGeometry(0.13, 0.57, 1.97).rotateZ(side * 0.19),
          s * 11.09 + side * 0.63, 0.92, 4.11);
        b.box(m.timberLight, s * 11.09 + side * 0.62, 1.20, 4.11, 0.18, 0.10, 2.0);
      }
      b.box(m.post, s * 11.09, 0.63, 4.11, 1.47, 0.17, 2.06);
      for (let i = 0; i < 5; i++) rock(b, i % 2 ? m.rockDry : m.slate,
        s * 11.09 + (random() - 0.5) * 0.73, 0.86, 3.57 + i * 0.28, 0.30, 0.23, 0.32, i * 0.97);
      fauna.push(wildlife('fox', s * 9.55, 0.04, 5.1, -s * 1.43, 1.11, index * 0.71));
      break;
    case 6:
      boardwalk(b, s * 8.50, 0.58, 4.45, 18.2, 1.55);
      postSign(b, signs.lookout, s * 8.04, 0.28, -7.17);
      wisps(b, s, -0.7, [[15.0, 3.0, 12.8, 1.7], [19.2, 3.5, 18.4, 5.2], [24.5, 3.1, 21.4, 5.1]], true);
      for (const z of [-7.6, -1.3, 6.4, 12]) bannerStand(b, s, z, z <= 2);
      if (secondary) valleyCrossing(b, s, 1.7, true);
      for (let i = 0; i < 4; i++) rock(b, m.slate, s * (17 + i * 5.2), 0.42, -8 + i * 6.6, 2.4, 1.3, 4.84, i * 0.6);
      for (let i = 0; i < 3; i++) {
        const y = 0.095 + i * 0.18;
        const x = s * (11.5 + i * 2.0);
        const shell = new THREE.CircleGeometry(1, 28).rotateX(-Math.PI / 2).scale(2.3 - i * 0.32, 1, 4.80 - i * 0.66);
        b.add(m.board, shell, x, y, -2.9 + i * 4.45);
        for (let j = 0; j < 5; j++) {
          const pz = -4.2 + i * 4.45 + j * 1.12;
          wildFlowers(b, x + s * (j % 2 ? 0.53 : 0.95), y, pz, 0.88 + random() * 0.40, random, true);
        }
      }
      fauna.push(wildlife('hawk', s * 14.8, 7.4, -0.8, -s * 1.24, 1.26, index + 0.42));
      break;
    case 7:
      path(b, [[s * 8.63, 0.08, -16], [s * 9.25, 0.12, -10.6], [s * 12.35, 0.29, -4.4],
        [s * 15.6, 0.46, 1.3], [s * 11.18, 0.26, 5.8], [s * 8.51, 0.11, 15.9]], 1.28);
      for (let i = 0; i < 9; i++) {
        const z = -11.9 + i * 2.88;
        const x = s * (9.63 + 2.2 * Math.sin(i / 8 * Math.PI));
        rock(b, m.paleRock, x + s * 0.60, 0.11, z, 0.58, 0.36, 0.49, i);
        wildFlowers(b, x - s * 0.57, 0.13, z, 0.82, random, true);
      }
      fauna.push(wildlife('rabbit', s * 8.98, 0.10, 4.41, -s * 0.99, 1.17, index));
      if (secondary) cabin(b, s * 17.71, 0.52, 7.75, 3.78, 4.05, 1);
      break;
  }
  const group = b.finish(`mountain-${mountainNames[variant]}${secondary ? '-upper' : ''}`);
  addLandmark(group, 'mountain', index, -direction);
  for (const figure of fauna) group.add(figure);
  return group;
}
