import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const urls = import.meta.glob('../assets/real/*.glb', { eager: true, query: '?url', import: 'default' });
const loader = new GLTFLoader();

// Retain the outer sole in ankle coordinates so contact follows the actual boot shape.
function sampleSole(surface, shoe, sign) {
  const positions = surface.geometry.getAttribute('position');
  const point = new THREE.Vector3();
  const inverse = shoe.matrixWorld.clone().invert().multiply(surface.matrixWorld);
  const samples = new Map();
  for (let i = 0; i < positions.count; i++) {
    point.fromBufferAttribute(positions, i);
    if (point.x * sign <= 0 || point.y > 0.105) continue;
    point.applyMatrix4(inverse);
    const key = Math.round(point.x * 45) * 100 + Math.round(point.z * 45);
    if (!samples.has(key) || samples.get(key).y > point.y) samples.set(key, point.clone());
  }
  return Array.from(samples.values());
}

function bindRunner(root, skinId) {
  root.userData.skinId = skinId;
  root.updateMatrixWorld(true);
  const joint = name => root.getObjectByName('runner-' + name);
  const surface = joint('surface');
  surface.frustumCulled = false;
  surface.material.emissiveMap = surface.material.map;
  surface.material.emissive.setRGB(0.18, 0.18, 0.18);
  const sides = [-1, 1].map(sign => {
    const limb = name => joint((sign < 0 ? 'left-' : 'right-') + name);
    const shoe = limb('shoe');
    return {
      sign, arm: limb('arm'), elbow: limb('elbow'), wrist: limb('wrist'),
      leg: limb('leg'), knee: limb('knee'), shoe, sole: sampleSole(surface, shoe, sign),
    };
  });
  const accessories = [];
  for (const [name, motion] of [['ponytail', 1.1], ['long-hair', 0.72]]) {
    if (joint(name)) accessories.push({ joint: joint(name), motion });
  }
  const torso = joint('torso');
  return {
    root, hips: joint('hips'), torso, torsoHeight: torso.position.y, head: joint('head'),
    sides, accessories, skirt: skinId === 'sakura' || skinId === 'shrine' || skinId === 'oni',
  };
}

function disposeRunner(root) {
  root.removeFromParent();
  root.traverse(object => {
    if (!object.isMesh) return;
    object.geometry.dispose();
    object.skeleton?.dispose();
    object.material.map?.dispose();
    object.material.dispose();
  });
}


export function createOriginalRunner(visualRoot, source) {
  const foot = new THREE.Vector3();
  const input = [
    { arm: source.leftArm, leg: source.leftLeg },
    { arm: source.rightArm, leg: source.rightLeg },
  ];
  let rig;

  function sync(slide = 0, floorHeight, runPhase = 0, speed = 0, dt = 0) {
    if (!rig) return;
    const { root, hips, torso, head, sides, accessories, skirt } = rig;
    torso.position.y = rig.torsoHeight - slide * 0.151;
    torso.rotation.set(source.upperBody.rotation.x + slide * 0.53, source.upperBody.rotation.y, source.upperBody.rotation.z);
    head.rotation.set(source.head.rotation.x - slide * 0.22, source.head.rotation.y, source.head.rotation.z);
    const running = THREE.MathUtils.smoothstep(speed, 0, 18);
    hips.rotation.y = -source.upperBody.rotation.y * 0.34;
    torso.rotation.y -= hips.rotation.y;
    for (const { joint, motion, restRoll = 0 } of accessories) {
      const pitch = -motion * (0.135 + Math.sin(runPhase * 2 - 0.5) * 0.11) * running - slide * 0.22 * motion;
      const roll = restRoll + motion * Math.sin(runPhase - 0.75) * 0.15 * running;
      joint.rotation.x = dt ? THREE.MathUtils.damp(joint.rotation.x, pitch, 15, dt) : pitch;
      joint.rotation.z = dt ? THREE.MathUtils.damp(joint.rotation.z, roll, 14, dt) : roll;
    }

    sides.forEach((side, i) => {
      const { arm, leg } = input[i];
      side.arm.rotation.set(arm.rotation.x * 0.96, arm.rotation.y * 0.42,
        arm.rotation.z * 0.65 + side.sign * (0.120 - 0.066 * running));
      side.elbow.rotation.x = arm.userData.elbow.rotation.x * 0.85;
      side.wrist.rotation.set(arm.userData.wrist.rotation.x, -side.sign * (0.06 + 0.24 * running), 0);
      const front = side.sign < 0;
      const hipAngle = leg.rotation.x * (skirt ? 0.90 : 1) - slide * (front ? 0.25 : 0.10);
      const kneeOffset = front ? -0.91 : 0.69;
      side.leg.rotation.set(hipAngle, leg.rotation.y, leg.rotation.z + side.sign * (0.019 + 0.050 * slide));
      side.knee.rotation.x = leg.userData.knee.rotation.x + slide * kneeOffset;
      side.shoe.rotation.x = THREE.MathUtils.lerp(leg.userData.shoe.rotation.x + leg.rotation.x - hipAngle,
        (front ? -0.04 : 0.18) - hipAngle - side.knee.rotation.x, slide);
    });

    root.position.y = 0;
    root.scale.y = 1 - 0.24 * slide;
    if (floorHeight === undefined) return;
    // The lowest point of either shoe follows the current running surface.
    root.updateWorldMatrix(true, true);
    let lowest = Infinity;
    for (const { shoe, sole } of sides) {
      for (const point of sole) {
        foot.copy(point).applyMatrix4(shoe.matrixWorld);
        lowest = Math.min(lowest, foot.y);
      }
    }
    root.position.y = THREE.MathUtils.clamp(floorHeight - lowest + 0.003, -0.26, 0.27);
  }

  // Keep rendering the current runner while a new model is decoded.
  let requested;
  async function select(id) {
    const skin = urls[`../assets/real/${id}.glb`] ? id : 'student';
    if (requested === skin) return;
    requested = skin;
    if (rig?.root.userData.skinId === skin) return;
    let scene;
    try {
      ({ scene } = await loader.loadAsync(urls[`../assets/real/${skin}.glb`]));
      if (requested !== skin || rig?.root.userData.skinId === skin) {
        disposeRunner(scene);
        return;
      }
      const next = bindRunner(scene.getObjectByName('original-runner'), skin);
      if (rig) disposeRunner(rig.root);
      rig = next;
      visualRoot.add(rig.root);
      source.character.visible = false;
      sync();
    } catch (error) {
      if (scene) disposeRunner(scene);
      if (requested !== skin) return;
      requested = undefined;
      source.character.visible = !rig;
      console.error('角色模型加载失败', skin, error);
    }
  }

  return { select, sync };
}
