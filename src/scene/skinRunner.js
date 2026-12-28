import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import blueHoodie from '../assets/trial-runner.glb?url';
import { RUNNER_PROFILES } from './runnerProfiles.js';
import { addOutfitDetail, createRunnerMaterial, disposeRunnerTextures, reshapeRunnerPoint } from './runnerArt.js';
import { addRunnerFeatures } from './runnerFeatures.js';

const modelUrls = import.meta.glob('../assets/characters/*.glb', {
  eager: true,
  query: '?url',
  import: 'default',
});

function modelUrl(skinId) {
  return skinId === 'blue-hoodie' ? blueHoodie : modelUrls[`../assets/characters/${skinId}.glb`];
}

// 枢轴按这个模型的 A 字站姿标定，坐标已归一到游戏角色的身高。
function createRig(mesh, height, profile, skinId) {
  const geometry = mesh.geometry;
  geometry.applyMatrix4(mesh.matrixWorld);
  geometry.computeBoundingBox();
  const { min, max } = geometry.boundingBox;
  const scale = height / (max.y - min.y);
  geometry.translate(0, -min.y, 0);
  geometry.scale(scale, scale, scale);

  const bones = [];
  function addBone(parent, x, y, z) {
    const bone = new THREE.Bone();
    const rest = reshapeRunnerPoint(x, y, z, profile, skinId, new THREE.Vector3());
    bone.position.copy(rest);
    if (parent) {
      bone.position.sub(parent.rest);
      parent.bone.add(bone);
    }
    bones.push(bone);
    return { bone, rest, index: bones.length - 1 };
  }

  const hips = addBone(null, 0, profile.hip, 0);
  const chest = addBone(hips, 0, profile.hip + 0.01, 0);
  const head = addBone(chest, 0, profile.neck, 0.008);
  const armRest = Math.atan2(profile.wrist[0] - profile.shoulder[0], profile.shoulder[1] - profile.wrist[1]);
  const makeSide = (sign) => {
    const joint = (parent, [x, y, z]) => addBone(parent, sign * x, y, z);
    const arm = joint(chest, profile.shoulder);
    const elbow = joint(arm, profile.elbow);
    const hand = joint(elbow, profile.wrist);
    const leg = joint(hips, profile.thigh);
    const knee = joint(leg, profile.knee);
    const shoe = joint(knee, profile.ankle);
    return { arm, elbow, hand, leg, knee, shoe };
  };
  const left = makeSide(-1);
  const right = makeSide(1);
  const position = geometry.getAttribute('position');
  const normal = geometry.getAttribute('normal');
  const indices = new Uint16Array(position.count * 4);
  const weights = new Float32Array(position.count * 4);
  const paintCoordinates = new Float32Array(position.count * 3);
  const soleCells = new Map();
  const smooth = THREE.MathUtils.smoothstep;
  const [shoulderX, shoulderY] = profile.shoulder;
  const [elbowX, elbowY] = profile.elbow;
  const [wristX, wristY] = profile.wrist;
  const kneeY = profile.knee[1];
  const ankleY = profile.ankle[1];
  const paintedPoint = new THREE.Vector3();
  const reshapedPoint = new THREE.Vector3();
  const direction = new THREE.Vector3();
  const tangent = new THREE.Vector3();
  const bitangent = new THREE.Vector3();
  const offsetT = new THREE.Vector3();
  const offsetB = new THREE.Vector3();
  const eps = 0.001;

  for (let i = 0; i < position.count; i += 1) {
    const x = position.getX(i);
    const y = position.getY(i);
    const z = position.getZ(i);
    if (y < (profile.skirt ? 0.17 : 0.07)) {
      // 每个鞋底区域保留最低的一个顶点，贴地时也计算鞋尖、鞋跟和外缘。
      const cell = `${Math.floor(x / 0.05)},${Math.floor(y / 0.035)},${Math.floor(z / 0.05)}`;
      const previous = soleCells.get(cell);
      if (previous === undefined || position.getY(previous) > y) soleCells.set(cell, i);
    }
    const side = x < 0 ? left : right;
    const outward = Math.abs(x);
    const neck = smooth(y, profile.neck - 0.05, profile.neck + 0.062);
    const sleeveEdge = shoulderX - 0.032 + Math.max(0, shoulderY - y) * 0.30;
    const sleeve = smooth(outward, sleeveEdge - 0.025, sleeveEdge + 0.064);
    const handEdge = wristX - 0.095;
    const handClearance = smooth(outward, handEdge - 0.035, handEdge + 0.02) *
      (1 - smooth(y, wristY, elbowY));
    const arm = Math.max(sleeve, handClearance) * smooth(y, wristY - 0.24, wristY - 0.13) *
      (1 - smooth(y, shoulderY + 0.028, profile.neck)) * smooth(z, -0.28, -0.14);
    const alongArm = Math.sin(armRest) * (outward - elbowX) - Math.cos(armRest) * (y - elbowY);
    const bend = Math.max(smooth(alongArm, -0.068, 0.055), 1 - smooth(y, wristY - 0.025, elbowY - 0.02));
    const wrist = Math.max(smooth(alongArm, 0.030, 0.081), 1 - smooth(y, wristY - 0.025, wristY + 0.030));
    const leg = (1 - smooth(y, profile.hip - 0.12, profile.hip + 0.06)) * (1 - arm);
    const shin = 1 - smooth(y, kneeY - 0.065, kneeY + 0.07);
    const ankle = 1 - smooth(y, ankleY - 0.025, ankleY + 0.044);
    const body = Math.max(0, 1 - neck - arm - leg);
    const waist = smooth(y, profile.hip - 0.085, profile.hip + 0.075);
    // 裙摆中间同时随两腿移动，避免左右腿在中线拉开材质。
    const acrossSkirt = profile.skirt ? 0.5 * (1 - smooth(outward, 0, 0.16)) * smooth(y, 0.13, 0.23) : 0;
    const opposite = x < 0 ? right : left;
    const influences = [
      [hips.index, body * (1 - waist)], [chest.index, body * waist], [head.index, neck],
      [side.arm.index, arm * (1 - bend)], [side.elbow.index, arm * bend * (1 - wrist)],
      [side.hand.index, arm * bend * wrist], [side.leg.index, leg * (1 - shin) * (1 - acrossSkirt)],
      [opposite.leg.index, leg * (1 - shin) * acrossSkirt],
      [side.knee.index, leg * shin * (1 - ankle)], [side.shoe.index, leg * shin * ankle],
    ].sort((a, b) => b[1] - a[1]).slice(0, 4);
    const sum = influences.reduce((total, [, weight]) => total + weight, 0);
    for (let k = 0; k < influences.length; k += 1) {
      indices[i * 4 + k] = influences[k][0];
      weights[i * 4 + k] = influences[k][1] / sum;
    }
    reshapeRunnerPoint(x, y, z, profile, skinId, reshapedPoint, paintedPoint);
    paintedPoint.toArray(paintCoordinates, i * 3);
    position.setXYZ(i, reshapedPoint.x, reshapedPoint.y, reshapedPoint.z);
    if (normal) {
      direction.fromBufferAttribute(normal, i).normalize();
      tangent.set(Math.abs(direction.y) > 0.85 ? 1 : 0, Math.abs(direction.y) > 0.85 ? 0 : 1, 0)
        .cross(direction).normalize();
      bitangent.crossVectors(direction, tangent);
      reshapeRunnerPoint(x + tangent.x * eps, y + tangent.y * eps, z + tangent.z * eps, profile, skinId, offsetT);
      reshapeRunnerPoint(x + bitangent.x * eps, y + bitangent.y * eps, z + bitangent.z * eps, profile, skinId, offsetB);
      direction.crossVectors(offsetT.sub(reshapedPoint), offsetB.sub(reshapedPoint)).normalize();
      normal.setXYZ(i, direction.x, direction.y, direction.z);
    }
  }

  position.needsUpdate = true;
  if (normal) normal.needsUpdate = true;
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  geometry.setAttribute('skinIndex', new THREE.BufferAttribute(indices, 4));
  geometry.setAttribute('skinWeight', new THREE.BufferAttribute(weights, 4));
  geometry.setAttribute('artistCoord', new THREE.BufferAttribute(paintCoordinates, 3));
  const material = createRunnerMaterial(mesh.material, skinId);
  disposeRunnerTextures(mesh.material, material.map);
  const model = new THREE.SkinnedMesh(geometry, material);
  model.name = 'imported-runner';
  model.frustumCulled = false;
  model.add(hips.bone);
  model.updateMatrixWorld(true);
  model.bind(new THREE.Skeleton(bones));
  addOutfitDetail(model, chest, head, profile, skinId);
  const accessories = addRunnerFeatures(model, head, chest, hips, profile, skinId);
  const posedArmRest = Math.atan2(right.hand.rest.x - right.arm.rest.x, right.arm.rest.y - right.hand.rest.y);
  return { model, hips, chest, head, left, right, armRest: posedArmRest, accessories, skirt: profile.skirt, soleIndices: [...soleCells.values()] };
}

function disposeRig({ model }) {
  model.removeFromParent();
  model.skeleton.dispose();
  const materials = new Set();
  model.traverse((object) => {
    if (!object.isMesh) return;
    object.geometry.dispose();
    materials.add(object.material);
  });
  for (const material of materials) disposeRunnerTextures(material);
}

export function createSkinRunner(visualRoot, source, height) {
  let rig;
  let selectedId;
  let request = 0;
  let loading = false;
  const shoePoint = new THREE.Vector3();

  function sync(slide = 0, floorHeight, runPhase = 0, speed = 0, deltaTime = 0) {
    if (!rig?.model.visible) return;
    const { hips, chest, head, left, right } = rig;
    chest.bone.position.y = chest.rest.y - hips.rest.y - slide * (rig.skirt ? 0.16 : 0.11);
    chest.bone.rotation.set(source.upperBody.rotation.x + slide * (rig.skirt ? 0.99 : 0.92), source.upperBody.rotation.y, 0);
    head.bone.rotation.set(source.head.rotation.x - slide * 0.27, source.head.rotation.y, 0);
    const wind = THREE.MathUtils.smoothstep(speed, 0, 18);
    for (const { group, lift, sway } of rig.accessories) {
      const pitch = -lift * (0.07 + Math.cos(runPhase * 2 - 0.8) * 0.14) * wind - lift * slide * 0.22;
      const roll = sway * Math.sin(runPhase - 0.65) * 0.14 * wind;
      group.rotation.x = deltaTime ? THREE.MathUtils.damp(group.rotation.x, pitch, 15, deltaTime) : pitch;
      group.rotation.z = deltaTime ? THREE.MathUtils.damp(group.rotation.z, roll, 13, deltaTime) : roll;
    }

    for (const [side, sign, arm, leg] of [
      [left, -1, source.leftArm, source.leftLeg],
      [right, 1, source.rightArm, source.rightLeg],
    ]) {
      side.arm.bone.rotation.set(arm.rotation.x * 0.94, arm.rotation.y * 0.8, arm.rotation.z - sign * rig.armRest * 0.78);
      side.elbow.bone.rotation.x = arm.userData.elbow.rotation.x * 0.76;
      side.hand.bone.rotation.x = arm.userData.wrist.rotation.x;
      side.leg.bone.rotation.copy(leg.rotation);
      if (rig.skirt) side.leg.bone.rotation.x *= 0.83;
      side.leg.bone.rotation.z -= sign * 0.06;
      side.knee.bone.rotation.x = leg.userData.knee.rotation.x;
      side.shoe.bone.rotation.x = leg.userData.shoe.rotation.x + leg.rotation.x - side.leg.bone.rotation.x;
    }
    rig.model.position.y = 0;
    rig.model.scale.y = 1 - 0.19 * slide;
    if (floorHeight !== undefined) {
      // 用实际蒙皮后的鞋底找接触点，兼顾各角色不同的鞋型和滑铲角度。
      let lowest = Infinity;
      visualRoot.updateWorldMatrix(true, false);
      rig.model.updateMatrixWorld(true);
      const position = rig.model.geometry.getAttribute('position');
      for (const index of rig.soleIndices) {
        shoePoint.fromBufferAttribute(position, index);
        rig.model.applyBoneTransform(index, shoePoint);
        shoePoint.applyMatrix4(rig.model.matrixWorld);
        lowest = Math.min(lowest, shoePoint.y);
      }
      rig.model.position.y = THREE.MathUtils.clamp(floorHeight - lowest + 0.004, -0.32, 0.33);
    }
  }

  function select(skinId) {
    if (skinId === selectedId && (rig || loading)) return;
    selectedId = skinId;
    const current = ++request;
    loading = false;
    if (rig) disposeRig(rig);
    rig = undefined;
    source.character.visible = true;
    const url = modelUrl(skinId);
    if (!url) return;
    loading = true;
    new GLTFLoader().loadAsync(url).then(({ scene }) => {
      scene.updateMatrixWorld(true);
      const mesh = scene.getObjectByProperty('isMesh', true);
      const next = createRig(mesh, height, RUNNER_PROFILES[skinId], skinId);
      if (current !== request) {
        disposeRig(next);
        return;
      }
      rig = next;
      visualRoot.add(rig.model);
      source.character.visible = false;
      sync();
    }).catch((error) => {
      if (current === request) console.warn('角色模型加载失败，已显示备用造型。', error);
    }).finally(() => {
      if (current === request) loading = false;
    });
  }

  return { select, sync };
}
