import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const { smoothstep } = THREE.MathUtils;

const ramp = new THREE.DataTexture(new Uint8Array([
  158, 158, 158, 255, 194, 194, 194, 255, 235, 235, 235, 255, 255, 255, 255, 255,
]), 4, 1);
ramp.minFilter = THREE.LinearFilter;
ramp.magFilter = THREE.LinearFilter;
ramp.needsUpdate = true;

const faceShapes = {
  student: { cheek: 0.98, jaw: 0.91, chin: 1.04, brow: 1.02, nose: 0.97, stature: 1.01, shoulder: 0.18, marks: 0, expression: [0.07, 0.004, 0.011] },
  sakura: { cheek: 0.99, jaw: 0.71, chin: 0.99, brow: 1.05, nose: 0.95, stature: 0.96, shoulder: 0.09, marks: 1, expression: [0.10, 0.007, 0.013] },
  explorer: { cheek: 0.94, jaw: 1.19, chin: 1.10, brow: 0.96, nose: 1.21, stature: 1.06, shoulder: 0.23, marks: 2, expression: [0.12, 0.005, 0.014] },
  traveler: { cheek: 0.78, jaw: 0.88, chin: 1.25, brow: 1.06, nose: 1.24, stature: 1.10, shoulder: 0.11, marks: 3, expression: [0.12, -0.004, 0.009] },
  shrine: { cheek: 0.88, jaw: 0.84, chin: 1.24, brow: 1.04, nose: 1.04, stature: 1.02, shoulder: 0.08, marks: 4, expression: [0.09, 0.004, 0.002] },
  oni: { cheek: 1.04, jaw: 1.27, chin: 1.01, brow: 0.96, nose: 1.08, stature: 1.13, shoulder: 0.25, marks: 5, expression: [0.15, 0.014, -0.009] },
  'blue-hoodie': { cheek: 0.92, jaw: 0.80, chin: 1.11, brow: 0.94, nose: 0.95, stature: 0.97, shoulder: 0.13, marks: 6, expression: [0.05, 0.006, 0.013] },
};

export function reshapePaintedPoint(x, y, z, profile, skinId, target) {
  const form = faceShapes[skinId];
  const neck = profile.neck + 0.075;
  const hips = profile.hip + 0.075;
  const limb = smoothstep(y, 0.065, hips);
  const trunk = smoothstep(y, hips, neck);
  const front = smoothstep(z, 0.015, 0.19);
  const shoulder = smoothstep(y, hips + 0.018, neck - 0.15) *
    (1 - smoothstep(y, neck - 0.13, neck - 0.002));
  const scalp = smoothstep(y, neck - 0.11, neck + 0.16);
  const lowerFace = smoothstep(y, neck - 0.18, neck + 0.021) *
    (1 - smoothstep(Math.abs(x), 0.22, 0.35)) * front;
  const head = Math.max(scalp, lowerFace * 0.93);
  const forehead = smoothstep(y, neck + 0.23, neck + 0.49);
  const cheek = smoothstep(y, neck + 0.03, neck + 0.17) * (1 - forehead);
  const jaw = (1 - smoothstep(y, neck + 0.085, neck + 0.215)) * head;
  const ear = smoothstep(Math.abs(x), 0.225, 0.35) * (1 - smoothstep(y, neck + 0.30, neck + 0.44))
    * smoothstep(y, neck + 0.025, neck + 0.125);
  const width = 1 + (form.cheek - 1) * cheek + (form.jaw - 1) * jaw + (form.brow - 1) * forehead;
  const jawDepth = 0.065 * (form.chin - 1) * jaw;
  const [eyeX, eyeY, radius] = eyePaint[skinId];
  const [squint, tilt, smile] = form.expression;
  const eyeDx = Math.abs(x) - eyeX;
  const eyeDy = y - eyeY;
  const eyeWeight = (1 - smoothstep(Math.hypot(eyeDx * 0.82, eyeDy), radius, radius * 2.14)) * front;
  const lipDx = Math.abs(x);
  const lipWeight = (1 - smoothstep(Math.hypot(lipDx * 0.62, y - (eyeY - 0.142)), 0.032, 0.116)) * front;
  const expression = (-eyeDy * squint + eyeDx / (radius * 1.4) * tilt) * eyeWeight
    + smoothstep(lipDx, 0.03, 0.12) * smile * lipWeight;
  return target.set(
    x * (1 + form.shoulder * shoulder - 0.19 * head - 0.06 * ear) * (1 + (width - 1) * front),
    y + form.stature * (0.275 * limb + 0.184 * trunk) - 0.23 * Math.max(0, y - neck) * head * (1 - ear * 0.52)
      - (form.chin - 1) * jaw * 0.15 * front + expression,
    z * (1 - 0.10 * head) + (form.nose - 1) * 0.135 * cheek * front * (1 - smoothstep(Math.abs(x), 0.035, 0.135))
      + jawDepth * front,
  );
}

export function reshapeRunnerPoint(x, y, z, profile, skinId, target, paintTarget) {
  const head = smoothstep(y, profile.neck - 0.025, profile.neck + 0.07);
  const legs = smoothstep(y, 0.11, profile.hip);
  const shoulders = smoothstep(y, profile.hip, profile.shoulder[1]) * (1 - head);
  const hand = smoothstep(Math.abs(x), profile.wrist[0] - 0.05, profile.wrist[0] + 0.08) *
    (1 - smoothstep(y, profile.wrist[1], profile.wrist[1] + 0.12)) * (1 - head);
  const face = smoothstep(z, 0.02, 0.25) *
    smoothstep(y, profile.neck + 0.08, profile.neck + 0.24) *
    (1 - smoothstep(y, profile.neck + 0.42, profile.neck + 0.58));

  const previous = (paintTarget ?? target).set(
    x * (1 - 0.11 * head + 0.07 * shoulders - 0.055 * hand),
    y + 0.075 * legs - 0.245 * Math.max(0, y - profile.neck) * head,
    z * (1 - 0.075 * head - 0.14 * face) - hand * (z - profile.wrist[2]) * 0.09,
  );
  return reshapePaintedPoint(previous.x, previous.y, previous.z, profile, skinId, target);
}

// Centers are in the reshaped bind pose so the pigment stays aligned as the head turns.
const eyePaint = {
  student: [0.137, 1.206, 0.048, 0x715044, 1.20, 0.76, -0.05],
  sakura: [0.130, 1.194, 0.047, 0x773e56, 1.33, 0.68, 0.12],
  explorer: [0.128, 1.165, 0.043, 0x646e48, 1.22, 0.64, -0.08],
  traveler: [0.126, 1.161, 0.044, 0x976236, 1.20, 0.70, -0.15],
  shrine: [0.131, 1.170, 0.048, 0x555b82, 1.20, 0.71, 0.10],
  oni: [0.131, 1.227, 0.045, 0x9a4131, 1.34, 0.59, 0.22],
  'blue-hoodie': [0.097, 1.306, 0.031, 0x6e4738, 1.37, 0.80, 0.06],
};

export function surfacePoint(geometry, material, x, y, side) {
  const ray = new THREE.Raycaster(new THREE.Vector3(x, y, side * 3), new THREE.Vector3(0, 0, -side));
  return ray.intersectObject(new THREE.Mesh(geometry, material))[0]?.point;
}

export function findPaintedSurface(model, profile, skinId, x, y, side = 1) {
  const guess = reshapePaintedPoint(x, y, side * 0.23, profile, skinId, new THREE.Vector3());
  return surfacePoint(model.geometry, model.material, guess.x, guess.y, side);
}

export function runnerPaint(color) {
  return new THREE.MeshToonMaterial({ color, gradientMap: ramp });
}


export function createRunnerMaterial(source, skinId) {
  const material = new THREE.MeshToonMaterial({
    map: source.map,
    gradientMap: ramp,
    side: source.side,
    alphaTest: source.alphaTest,
  });
  const [x, y, radius, tint, apertureX, apertureY, tilt] = eyePaint[skinId];
  const oldDepth = skinId === 'blue-hoodie' ? 0.17 : 0.135;
  const marks = faceShapes[skinId].marks;
  material.name = 'Painted fabric and skin';
  material.onBeforeCompile = (shader) => {
    shader.uniforms.irisPlacement = { value: new THREE.Vector4(x, y, radius, oldDepth) };
    shader.uniforms.irisPigment = { value: new THREE.Color(tint) };
    shader.uniforms.eyeShape = { value: new THREE.Vector3(apertureX, apertureY, tilt) };
    shader.uniforms.faceMarks = { value: marks };
    shader.vertexShader = shader.vertexShader.replace('#include <common>', `
      #include <common>
      attribute vec3 artistCoord;
      varying vec3 vRunnerPoint;
    `).replace('#include <begin_vertex>', `
      #include <begin_vertex>
      vRunnerPoint = artistCoord;
    `);
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `
      #include <common>
      varying vec3 vRunnerPoint;
      uniform vec4 irisPlacement;
      uniform vec3 irisPigment;
      uniform vec3 eyeShape;
      uniform float faceMarks;

      float paintDot(vec2 p, vec2 center, vec2 radius) {
        return 1.0 - smoothstep(0.63, 1.0, length((p - center) / radius));
      }
    `).replace('#include <map_fragment>', `
      #include <map_fragment>
      #ifdef USE_MAP
        vec3 brushed = texture2D(map, vMapUv, 1.35).rgb;
        diffuseColor.rgb = mix(diffuseColor.rgb, brushed, mix(0.64, 0.44, smoothstep(0.72, 1.16, vRunnerPoint.y)));
      #endif
      float value = dot(diffuseColor.rgb, vec3(0.24, 0.64, 0.12));
      vec3 pigment = mix(vec3(value), diffuseColor.rgb, 0.88);
      pigment = pigment / (0.85 + 0.25 * pigment);
      vec2 eye = (vec2(abs(vRunnerPoint.x), vRunnerPoint.y) - irisPlacement.xy) / irisPlacement.z;
      float face = smoothstep(irisPlacement.w, irisPlacement.w + 0.047, vRunnerPoint.z);
      vec2 pupilPoint = vec2(eye.x + 0.035, eye.y - eye.x * eyeShape.z * 0.27 - 0.025);
      float irisRadius = length(pupilPoint / vec2(eyeShape.x * 0.74, eyeShape.y * 1.23));
      float fill = (1.0 - smoothstep(0.81, 1.09, irisRadius)) * face;
      vec3 iris = irisPigment * mix(0.48, 1.51, 1.0 - smoothstep(-0.70, 0.44, pupilPoint.y));
      iris = mix(iris, vec3(0.025, 0.022, 0.030), 1.0 - smoothstep(0.46, 0.56, irisRadius));
      iris *= 1.0 - smoothstep(0.76, 0.99, irisRadius) * 0.50;
      float shine = paintDot(pupilPoint, vec2(-sign(vRunnerPoint.x) * 0.17, 0.23), vec2(0.101, 0.086));
      iris = mix(iris, vec3(0.91, 0.82, 0.70), shine);
      pigment = mix(pigment, iris, fill * 0.86);
      vec2 p = vec2(abs(vRunnerPoint.x), vRunnerPoint.y);
      float skinTone = smoothstep(0.12, 0.34, pigment.r) * smoothstep(0.012, 0.08, pigment.r - pigment.b);
      vec2 cheek = vec2(irisPlacement.x, irisPlacement.y - 0.069);
      if (faceMarks > 1.5 && faceMarks < 2.5) {
        float freckles = paintDot(p, cheek + vec2(0.022, 0.012), vec2(0.012, 0.009))
          + paintDot(p, cheek + vec2(-0.018, 0.005), vec2(0.008, 0.007))
          + paintDot(p, cheek + vec2(0.043, -0.008), vec2(0.008, 0.007));
        pigment = mix(pigment, vec3(0.35, 0.135, 0.077), 0.66 * clamp(freckles, 0.0, 1.0) * face * skinTone);
      } else if (faceMarks > 2.5 && faceMarks < 3.5) {
        float chin = paintDot(p, vec2(0.026, irisPlacement.y - 0.196), vec2(0.072, 0.033));
        float jaw = paintDot(p, vec2(0.14, irisPlacement.y - 0.147), vec2(0.043, 0.029));
        vec2 cell = floor(vRunnerPoint.xy * vec2(282.0, 365.0));
        float grain = fract(sin(dot(cell, vec2(23.817, 57.93))) * 254.87);
        float beard = clamp(chin + jaw, 0.0, 1.0) * (0.25 + smoothstep(0.46, 0.95, grain) * 0.46);
        pigment = mix(pigment, vec3(0.23, 0.147, 0.100), beard * skinTone * face * 0.76);
      } else if (faceMarks > 4.5 && faceMarks < 5.5) {
        float stripe = paintDot(p, cheek + vec2(0.056, 0.016), vec2(0.048, 0.014))
          + paintDot(p, cheek + vec2(0.049, -0.007), vec2(0.031, 0.009));
        pigment = mix(pigment, vec3(0.56, 0.10, 0.09), clamp(stripe, 0.0, 1.0) * skinTone * face * 0.85);
      } else if (faceMarks > 0.5 && faceMarks < 4.5) {
        float rouge = paintDot(p, cheek + vec2(0.026, -0.008), vec2(0.066, 0.032));
        pigment = mix(pigment, vec3(0.77, 0.27, 0.24), rouge * face * skinTone * 0.33);
      }
      vec3 ink = vec3(0.026, 0.035, 0.058);
      if (faceMarks > 0.5 && faceMarks < 1.5) {
        float trousers = smoothstep(0.105, 0.16, vRunnerPoint.y) *
          (1.0 - smoothstep(0.49, 0.56, vRunnerPoint.y)) *
          (1.0 - smoothstep(0.23, 0.29, abs(vRunnerPoint.x)));
        vec3 dye = vec3(0.135, 0.093, 0.153) * (0.52 + value * 0.91);
        pigment = mix(pigment, dye, trousers * 0.93);
      }
      diffuseColor.rgb = max(pigment, pigment * 0.86 + ink * 0.4);
    `).replace('#include <opaque_fragment>', `
      float rim = pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 3.0);
      outgoingLight = mix(outgoingLight, outgoingLight * vec3(0.45, 0.55, 0.68), rim * 0.46);
      outgoingLight += diffuseColor.rgb * vec3(0.075, 0.082, 0.093);
      #include <opaque_fragment>
    `);
  };
  return material;
}

const outfitDetails = {
  student: { fabric: 0x344c67, seam: 0xd4816b, metal: 0xf1d6a1, width: 0.34, height: 0.30, depth: 0.095, symbol: 'bars' },
  sakura: { fabric: 0x9e586d, seam: 0xf1afa7, metal: 0xf5d9b8, width: 0.24, height: 0.21, depth: 0.060, symbol: 'petal' },
  explorer: { fabric: 0x505d3b, seam: 0xb8a272, metal: 0xeac489, width: 0.36, height: 0.34, depth: 0.12, symbol: 'peak' },
  traveler: { fabric: 0x934a39, seam: 0xe3a960, metal: 0xf2d5a0, width: 0.28, height: 0.18, depth: 0.075, symbol: 'peak' },
  shrine: { fabric: 0x8b384a, seam: 0xe8b08e, metal: 0xf7e3bb, width: 0.18, height: 0.27, depth: 0.047, symbol: 'bars' },
  oni: { fabric: 0x402d46, seam: 0xa65466, metal: 0xeebc7f, width: 0.25, height: 0.29, depth: 0.064, symbol: 'peak' },
  'blue-hoodie': { fabric: 0x355d8a, seam: 0x8cacc1, metal: 0xf3d4aa, width: 0.24, height: 0.16, depth: 0.052, symbol: 'bars' },
};

export function addOutfitDetail(model, chest, head, profile, skinId) {
  const detail = outfitDetails[skinId];
  const { width, height, depth, symbol } = detail;
  const y = reshapeRunnerPoint(0, profile.shoulder[1] - height * 0.40, 0, profile, skinId, new THREE.Vector3()).y;
  const back = surfacePoint(model.geometry, model.material, 0, y, -1);
  if (!back) return;

  const pocket = new THREE.Group();
  pocket.name = 'runner-outfit-detail';
  pocket.position.copy(back).sub(chest.rest);
  pocket.position.z -= depth * 0.18;
  const cloth = runnerPaint(detail.fabric);
  const stitch = runnerPaint(detail.seam);
  const pin = runnerPaint(detail.metal);
  function piece(geometry, material, x, py, z, angle = 0) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, py, z);
    mesh.rotation.z = angle;
    pocket.add(mesh);
  }
  piece(new RoundedBoxGeometry(width, height, depth, 2, 0.033), cloth, 0, 0, 0);
  piece(new RoundedBoxGeometry(width * 0.88, height * 0.24, 0.027, 2, 0.010),
    stitch, 0, height * 0.30, -depth * 0.43);
  const bar = () => new THREE.BoxGeometry(width * 0.24, 0.011, 0.012);
  if (symbol === 'petal') {
    for (let i = 0; i < 5; i++) {
      const angle = i * Math.PI * 0.4;
      const petal = new THREE.SphereGeometry(0.017, 8, 5).scale(0.72, 1.28, 0.32);
      piece(petal, pin, Math.sin(angle) * 0.022, -0.015 + Math.cos(angle) * 0.022, -depth * 0.51, -angle);
    }
  } else if (symbol === 'peak') {
    piece(bar(), pin, width * -0.083, -0.015, -depth * 0.53, 0.66);
    piece(bar(), pin, width * 0.083, -0.015, -depth * 0.53, -0.66);
  } else {
    piece(bar(), pin, 0, 0, -depth * 0.53);
    piece(bar(), pin, 0, -0.023, -depth * 0.53);
  }
  chest.bone.add(pocket);

  if (skinId === 'sakura') {
    const clip = findPaintedSurface(model, profile, skinId, 0.205, 1.49);
    if (clip) {
      const flower = new THREE.Group();
      flower.position.copy(clip).sub(head.rest);
      flower.position.z += 0.015;
      flower.rotation.z = -0.25;
      for (let i = 0; i < 5; i++) {
        const angle = i * Math.PI * 0.4;
        const petal = new THREE.Mesh(new THREE.SphereGeometry(0.038, 10, 8).scale(0.80, 1.2, 0.46), stitch);
        petal.position.set(Math.sin(angle) * 0.038, Math.cos(angle) * 0.038, 0.005);
        flower.add(petal);
      }
      const center = new THREE.Mesh(new THREE.SphereGeometry(0.029, 10, 8).scale(1, 1, 0.55), pin);
      center.position.z = 0.028;
      flower.add(center);
      head.bone.add(flower);
    }
  }
}

export function disposeRunnerTextures(material, retainedMap) {
  const textures = new Set(Object.values(material).filter((value) => value?.isTexture));
  const retainedImage = retainedMap?.source.data;
  const images = new Set();
  for (const texture of textures) {
    if (texture === retainedMap || texture === ramp) continue;
    if (texture.source.data !== retainedImage) images.add(texture.source.data);
    texture.dispose();
  }
  for (const image of images) image?.close?.();
  material.dispose();
}
