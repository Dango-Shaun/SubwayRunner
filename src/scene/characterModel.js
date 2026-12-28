import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

// +Z 为正面。肩、肘、髋、膝的枢轴与 player.js 共用，配件跟随对应骨架。
function tint(hex, amount) {
  return new THREE.Color(hex).lerp(new THREE.Color(0xffffff), amount);
}

function toonGradient() {
  const texture = new THREE.DataTexture(
    new Uint8Array([155, 155, 155, 255, 205, 205, 205, 255, 255, 255, 255, 255]),
    3, 1, THREE.RGBAFormat,
  );
  texture.minFilter = THREE.NearestFilter;
  texture.magFilter = THREE.NearestFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  return texture;
}

export function createCharacterModel({ visualRoot, skin, dimensions: D, kneeY, kneeToSole }) {
  const gradientMap = toonGradient();
  const toon = (color) => new THREE.MeshToonMaterial({ color, gradientMap });
  const materials = {
    skin: toon(skin.colors.skin),
    ear: toon(tint(skin.colors.accent, 0.62)),
    hair: toon(tint(skin.colors.hair, 0.06)),
    hairLight: toon(tint(skin.colors.hair, 0.11)),
    top: toon(skin.colors.top),
    topLight: toon(tint(skin.colors.top, 0.18)),
    bottom: toon(skin.colors.bottom),
    bottomLight: toon(tint(skin.colors.bottom, 0.16)),
    shoe: toon(skin.colors.shoes),
    sole: toon(0xf6eee1),
    accent: toon(skin.colors.accent),
    detail: toon(skin.colors.detail),
    bag: toon(tint(skin.colors.accent, 0.10)),
    white: new THREE.MeshBasicMaterial({ color: 0xfffcf5 }),
    eye: new THREE.MeshBasicMaterial({ color: 0x292434 }),
    iris: new THREE.MeshBasicMaterial({ color: 0x9b6949 }),
    mouth: new THREE.MeshBasicMaterial({ color: 0x94534c }),
  };

  function part(parent, geometry, material, x = 0, y = 0, z = 0) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  }

  function oval(parent, material, radii, position) {
    const geometry = new THREE.SphereGeometry(1, 24, 16);
    geometry.scale(...radii);
    return part(parent, geometry, material, ...position);
  }

  function box(parent, material, size, position, radius = 0.035) {
    return part(parent, new RoundedBoxGeometry(...size, 4, radius), material, ...position);
  }

  function limb(parent, material, length, radiusTop, radiusBottom) {
    const geometry = new THREE.CylinderGeometry(radiusTop, radiusBottom, length, 20);
    geometry.translate(0, -length / 2, 0);
    return part(parent, geometry, material);
  }

  function seam(parent, material, points, radius = 0.012) {
    const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)));
    return part(parent, new THREE.TubeGeometry(curve, 16, radius, 8, false), material);
  }

  const character = new THREE.Group();
  character.name = 'character-model';
  visualRoot.add(character);
  const upperBody = new THREE.Group();
  upperBody.name = 'character-upper-body';
  upperBody.position.y = D.hipY;
  character.add(upperBody);

  // 圆肩、短夹克和宽松裤装，主轮廓在远处仍然清楚。
  const torso = oval(upperBody, materials.top, [0.235, 0.255, 0.165], [0, 0.205, 0]);
  const jacketHem = box(upperBody, materials.topLight, [0.43, 0.075, 0.30], [0, 0.015, 0]);
  box(character, materials.bottom, [0.36, 0.16, 0.26], [0, D.hipY - 0.045, 0], 0.065);
  box(upperBody, materials.detail, [0.024, 0.34, 0.016], [0, 0.21, 0.164], 0.007);
  box(upperBody, materials.accent, [0.036, 0.055, 0.025], [0, 0.34, 0.177], 0.009);
  for (const side of [-1, 1]) {
    const collar = box(upperBody, materials.detail, [0.12, 0.07, 0.09], [side * 0.065, 0.417, 0.08], 0.025);
    collar.rotation.z = side * 0.30;
    seam(upperBody, materials.topLight, [
      [side * 0.10, 0.10, 0.145], [side * 0.13, 0.14, 0.145], [side * 0.16, 0.18, 0.13],
    ]);
  }
  const badge = oval(upperBody, materials.accent, [0.046, 0.049, 0.012], [-0.12, 0.29, 0.15]);
  badge.rotation.y = -0.25;
  box(upperBody, materials.detail, [0.017, 0.045, 0.012], [-0.12, 0.29, 0.163], 0.004);

  // 大头、饱满脸颊、短发。额前用圆润发束，后脑保持完整弧面。
  const head = new THREE.Group();
  head.name = 'character-head';
  head.position.y = 0.47;
  upperBody.add(head);
  oval(head, materials.skin, [0.08, 0.10, 0.08], [0, -0.025, 0]);
  oval(head, materials.skin, [0.235, 0.26, 0.215], [0, 0.20, 0.015]);
  const cap = part(head,
    new THREE.SphereGeometry(1, 32, 20, 0, Math.PI * 2, 0, 1.42),
    materials.hair, 0, 0.225, 0.005,
  );
  cap.scale.set(0.252, 0.28, 0.237);
  oval(head, materials.hair, [0.245, 0.227, 0.13], [0, 0.20, -0.115]);
  // 宽发束贴合后脑，背面也有流向和层次。
  for (const side of [-1, 1]) {
    const lock = oval(head, materials.hairLight, [0.045, 0.12, 0.018], [side * 0.145, 0.22, -0.215]);
    lock.rotation.z = side * -0.22;
    lock.rotation.y = side * 0.45;
  }
  for (let i = -2; i <= 2; i += 1) {
    const bang = oval(head, i === -1 ? materials.hairLight : materials.hair,
      [0.073, 0.105, 0.050], [i * 0.077, 0.344 - Math.abs(i) * 0.022, 0.180 - Math.abs(i) * 0.017]);
    bang.rotation.z = -0.32 + i * 0.13;
  }
  for (const side of [-1, 1]) {
    oval(head, materials.hair, [0.046, 0.095, 0.063], [side * 0.216, 0.20, 0.015]);
    oval(head, materials.skin, [0.046, 0.066, 0.042], [side * 0.23, 0.12, 0.015]);
    oval(head, materials.ear, [0.022, 0.034, 0.014], [side * 0.253, 0.12, 0.041]);
    const eye = oval(head, materials.white, [0.055, 0.069, 0.022], [side * 0.083, 0.192, 0.210]);
    eye.rotation.y = side * 0.16;
    oval(head, materials.iris, [0.034, 0.047, 0.015], [side * 0.080, 0.187, 0.228]);
    oval(head, materials.eye, [0.023, 0.038, 0.010], [side * 0.078, 0.190, 0.240]);
    oval(head, materials.white, [0.011, 0.014, 0.006], [side * 0.078 - 0.009, 0.211, 0.250]);
    const brow = oval(head, materials.hair, [0.051, 0.012, 0.013], [side * 0.087, 0.278, 0.207]);
    brow.rotation.z = side * -0.10;
    oval(head, materials.ear, [0.039, 0.018, 0.008], [side * 0.142, 0.116, 0.191]);
  }
  oval(head, materials.skin, [0.030, 0.027, 0.034], [0, 0.128, 0.224]);
  seam(head, materials.mouth, [[-0.035, 0.079, 0.207], [0, 0.066, 0.219], [0.035, 0.079, 0.207]], 0.006);
  const tuft = oval(head, materials.hair, [0.061, 0.10, 0.061], [0.044, 0.455, -0.015]);
  tuft.rotation.z = -0.6;

  // 肩膀留出摆臂空隙，手掌做成松握的卡通拳头。
  function createArm(side) {
    const arm = new THREE.Group();
    arm.position.set(side * D.shoulderX, D.shoulderY - D.hipY, 0);
    oval(arm, materials.detail, [0.088, 0.09, 0.088], [0, -0.025, 0]);
    limb(arm, materials.detail, 0.22, 0.083, 0.066);
    box(arm, materials.accent, [0.145, 0.033, 0.142], [0, -0.12, 0], 0.013);
    const elbow = new THREE.Group();
    elbow.position.y = -0.22;
    arm.add(elbow);
    oval(elbow, materials.detail, [0.066, 0.067, 0.066], [0, 0, 0]);
    limb(elbow, materials.detail, 0.20, 0.066, 0.052);
    box(elbow, materials.topLight, [0.115, 0.055, 0.115], [0, -0.178, 0], 0.02);
    const wrist = new THREE.Group();
    wrist.position.y = -0.20;
    elbow.add(wrist);
    oval(wrist, materials.skin, [0.060, 0.071, 0.056], [0, -0.050, 0.012]);
    oval(wrist, materials.skin, [0.027, 0.037, 0.032], [-side * 0.045, -0.038, 0.043]);
    arm.userData.elbow = elbow;
    arm.userData.wrist = wrist;
    return arm;
  }

  function createLeg(side) {
    const leg = new THREE.Group();
    leg.position.set(side * D.hipX, D.hipY, 0);
    oval(leg, materials.bottom, [0.099, 0.11, 0.104], [0, -0.04, 0]);
    limb(leg, materials.bottom, kneeY, 0.098, 0.081);
    const knee = new THREE.Group();
    knee.position.y = -kneeY;
    leg.add(knee);
    oval(knee, materials.bottom, [0.082, 0.083, 0.084], [0, 0, 0]);
    const shinLength = kneeToSole - D.shoeHeight / 2;
    limb(knee, materials.bottom, shinLength, 0.081, 0.061);
    box(knee, materials.bottomLight, [0.135, 0.055, 0.145], [0, -shinLength + 0.035, 0], 0.02);
    const shoe = new THREE.Group();
    shoe.position.set(0, -shinLength, 0.05);
    knee.add(shoe);
    const h = D.shoeHeight;
    box(shoe, materials.sole, [0.215, 0.045, D.shoeDepth], [0, -h / 2 + 0.0225, 0], 0.02);
    box(shoe, materials.shoe, [0.20, h - 0.035, 0.32], [0, 0.012, 0.012], 0.045);
    box(shoe, materials.accent, [0.165, 0.052, 0.035], [0, 0.025, -0.151], 0.015);
    box(shoe, materials.accent, [0.018, 0.030, 0.19], [side * 0.101, 0.018, 0.025], 0.008);
    for (const z of [-0.025, 0.018, 0.061]) {
      box(shoe, materials.detail, [0.115, 0.013, 0.018], [0, h / 2, z], 0.005);
    }
    leg.userData.knee = knee;
    leg.userData.shoe = shoe;
    return leg;
  }

  const leftArm = createArm(-1);
  const rightArm = createArm(1);
  const leftLeg = createLeg(-1);
  const rightLeg = createLeg(1);
  upperBody.add(leftArm, rightArm);
  character.add(leftLeg, rightLeg);

  // 背面是主要游戏视角，彩色小书包与短发形成清晰轮廓。
  const bagGroup = new THREE.Group();
  bagGroup.position.set(0, 0.21, -0.20);
  upperBody.add(bagGroup);
  box(bagGroup, materials.bag, [0.32, 0.35, 0.16], [0, 0, -0.025], 0.065);
  box(bagGroup, materials.accent, [0.26, 0.14, 0.075], [0, -0.07, -0.116], 0.032);
  seam(bagGroup, materials.detail, [[-0.10, -0.025, -0.157], [0, -0.015, -0.159], [0.10, -0.025, -0.157]], 0.007);
  oval(bagGroup, materials.detail, [0.041, 0.041, 0.009], [0.072, 0.075, -0.109]);
  box(bagGroup, materials.accent, [0.014, 0.039, 0.012], [0.072, 0.075, -0.120], 0.004);
  seam(bagGroup, materials.topLight, [[-0.048, 0.17, -0.005], [-0.05, 0.215, -0.005], [0.05, 0.215, -0.005], [0.048, 0.17, -0.005]], 0.016);
  for (const side of [-1, 1]) {
    seam(bagGroup, materials.topLight, [
      [side * 0.10, 0.11, 0.025], [side * 0.16, 0.22, 0.08],
      [side * 0.19, 0.14, 0.25], [side * 0.16, -0.08, 0.30],
    ], 0.022);
  }

  const skirt = part(upperBody,
    new THREE.CylinderGeometry(0.205, 0.28, 0.20, 24), materials.bottomLight, 0, -0.065, 0,
  );
  const scarfGroup = new THREE.Group();
  upperBody.add(scarfGroup);
  const scarfRing = part(scarfGroup, new THREE.TorusGeometry(0.095, 0.038, 12, 24), materials.accent, 0, 0.455, 0);
  scarfRing.rotation.x = Math.PI / 2;
  const scarfTail = box(scarfGroup, materials.accent, [0.12, 0.32, 0.045], [0.10, 0.26, -0.205], 0.018);
  scarfTail.rotation.set(0.15, 0, -0.15);

  const ponytail = new THREE.Group();
  ponytail.position.set(0, 0.19, -0.23);
  head.add(ponytail);
  const pony = oval(ponytail, materials.hair, [0.10, 0.19, 0.105], [0, -0.10, -0.04]);
  pony.rotation.x = -0.40;
  part(ponytail, new THREE.TorusGeometry(0.068, 0.017, 10, 20), materials.accent, 0, 0.015, 0.015);
  const hairBow = new THREE.Group();
  hairBow.position.set(0, 0.35, -0.20);
  head.add(hairBow);
  for (const side of [-1, 1]) {
    const loop = oval(hairBow, materials.accent, [0.095, 0.060, 0.035], [side * 0.085, 0, 0]);
    loop.rotation.z = side * 0.3;
  }
  oval(hairBow, materials.detail, [0.037, 0.037, 0.038], [0, 0, -0.009]);

  function createHat(material, bandMaterial, brimRadius) {
    const hat = new THREE.Group();
    hat.position.y = 0.41;
    const brim = part(hat, new THREE.CylinderGeometry(brimRadius, brimRadius, 0.035, 32), material);
    brim.scale.z = 0.9;
    oval(hat, material, [0.23, 0.14, 0.21], [0, 0.055, 0]);
    part(hat, new THREE.CylinderGeometry(0.221, 0.226, 0.037, 32), bandMaterial, 0, 0.032, 0);
    return hat;
  }
  const explorerHat = createHat(materials.accent, materials.top, 0.32);
  const travelerHat = createHat(materials.detail, materials.accent, 0.29);
  head.add(explorerHat, travelerHat);
  const oniHorns = new THREE.Group();
  head.add(oniHorns);
  for (const side of [-1, 1]) {
    const horn = part(oniHorns, new THREE.ConeGeometry(0.067, 0.20, 20), materials.accent, side * 0.18, 0.46, 0);
    horn.rotation.z = -side * 0.35;
  }
  const oniCoat = new THREE.Group();
  upperBody.add(oniCoat);
  for (const side of [-1, 1]) {
    const tail = box(oniCoat, materials.top, [0.19, 0.40, 0.06], [side * 0.115, 0.04, -0.18], 0.026);
    tail.rotation.set(0.15, 0, -side * 0.10);
    oval(oniCoat, materials.accent, [0.10, 0.055, 0.115], [side * 0.25, 0.38, 0]);
  }
  const oniCharm = box(upperBody, materials.detail, [0.09, 0.12, 0.02], [0, 0.26, -0.19], 0.012);
  oniCharm.rotation.z = 0.30;

  function setSkin(nextSkin) {
    const colors = nextSkin.colors;
    for (const key of ['skin', 'top', 'bottom', 'accent', 'detail']) {
      materials[key].color.setHex(colors[key]);
    }
    materials.ear.color.copy(tint(colors.accent, 0.62));
    materials.hair.color.copy(tint(colors.hair, 0.06));
    materials.hairLight.color.copy(tint(colors.hair, 0.11));
    materials.topLight.color.copy(tint(colors.top, 0.18));
    materials.bottomLight.color.copy(tint(colors.bottom, 0.16));
    materials.shoe.color.setHex(colors.shoes);
    materials.bag.color.copy(tint(colors.accent, 0.10));
    materials.iris.color.setHex(nextSkin.style === 'oni' ? 0xdd644e : 0x9b6949);
    const style = nextSkin.style;
    bagGroup.visible = style === 'student' || style === 'explorer';
    bagGroup.scale.setScalar(style === 'explorer' ? 1.12 : 1);
    skirt.visible = style === 'sakura' || style === 'shrine';
    scarfGroup.visible = style === 'traveler';
    ponytail.visible = ['sakura', 'traveler', 'shrine', 'oni'].includes(style);
    hairBow.visible = style === 'sakura' || style === 'shrine';
    explorerHat.visible = style === 'explorer';
    travelerHat.visible = style === 'traveler';
    tuft.visible = !explorerHat.visible && !travelerHat.visible;
    oniHorns.visible = style === 'oni';
    oniCoat.visible = style === 'oni';
    oniCharm.visible = style === 'oni';
  }
  setSkin(skin);

  return {
    character, upperBody, torso, head, leftArm, rightArm, leftLeg, rightLeg,
    leftKnee: leftLeg.userData.knee, rightKnee: rightLeg.userData.knee,
    leftShoe: leftLeg.userData.shoe, rightShoe: rightLeg.userData.shoe,
    ponytail, scarfTail, bagGroup, skirt, hairBow, oniCoat, jacketHem, setSkin,
  };
}
