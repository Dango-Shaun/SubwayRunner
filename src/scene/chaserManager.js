import * as THREE from 'three';
import { CHASER } from '../core/constants.js';
import { bone, cloth, group, loft, oval, thread } from './runnerSculpt.js';
import { dressArm, dressLeg } from './runnerWardrobe.js';

/**
 * 追逐者：一个纯视觉的"影子"，永远跟在玩家身后。
 *
 * 刻意不接入碰撞与状态机 —— 它只负责压迫感与失败演出。
 * 距离 chaseGap 由本模块自己维护，外部通过 relief()/penalty() 推动它：
 *   吃金币/道具 -> 拉开；护盾被撞破 -> 猛扑。
 *
 * 造型取向：不是真人警察，而是没有脸的黑色影子 + 两只发红的眼睛 + 拖在身后的残影。
 */

const clamp01 = (v) => Math.min(1, Math.max(0, v));
const BASE_CHASER_SCALE = 0.75;

/** 造一个简化的人形（残影用，比主体少一半网格），比例与主体保持一致 */
function buildEcho() {
  const group = new THREE.Group();
  const dark = new THREE.MeshBasicMaterial({ color: 0x120810 });
  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.33, 1.12, 5), dark);
  torso.position.y = 1.22;
  const head = new THREE.Mesh(new THREE.IcosahedronGeometry(0.26, 0), dark);
  head.position.y = 1.98;
  head.scale.set(1, 1.2, 0.85);
  group.add(torso, head);
  return group;
}

/**
 * @param {function(number, number): number} heightAt 高度场查询 (x, z) -> 地表高度，
 *   来自 surfaceSystem。追逐者必须踩在玩家脚下的同一片地形上（坡道/车顶），
 *   否则玩家爬上列车时它会沉在地面里，从"跟着你"变成"埋在坡里"。
 */
export function createChaserManager(scene, state, heightAt = () => 0) {
  const root = new THREE.Group();
  root.name = 'chaser';
  scene.add(root);

  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const coat = cloth(0x3b5661, { vertexColors: true, woven: true });
  const uniform = cloth(0x242d42, { vertexColors: true, woven: true });
  const leather = cloth(0x302c34, { vertexColors: true });
  const trim = cloth(0xb58160, { metalness: 0.21 });
  const eyeMaterial = new THREE.MeshBasicMaterial({ color: 0xff835b });
  const wispMaterial = new THREE.MeshBasicMaterial({
    color: 0x14060f, transparent: true, opacity: 0.35, depthWrite: false,
  });

  loft(bodyGroup, uniform, [[0.923, 0.168, 0.121, -0.009], [1.026, 0.214, 0.140, -0.007], [1.159, 0.194, 0.137]], 0, 0, 0, 0.82, 32);
  loft(bodyGroup, coat, [[0.993, 0.218, 0.151, -0.010, 0.73], [1.035, 0.219, 0.151, -0.010, 0.89],
    [1.137, 0.199, 0.139], [1.239, 0.196, 0.137], [1.395, 0.231, 0.168], [1.544, 0.254, 0.161, 0.009],
    [1.624, 0.218, 0.125, 0.004], [1.685, 0.107, 0.101, 0.005], [1.704, 0.078, 0.073, 0.006]], 0, 0, 0, 0.72, 38);
  loft(bodyGroup, leather, [[1.074, 0.217, 0.153, -0.008], [1.091, 0.216, 0.153, -0.007],
    [1.127, 0.208, 0.148, -0.004]], 0, 0, 0, 0.72, 38);
  const head = group(bodyGroup, 0, 1.795, 0.014);
  loft(bodyGroup, leather, [[1.581, 0.114, 0.103], [1.645, 0.099, 0.092], [1.725, 0.081, 0.079, 0.008], [1.783, 0.077, 0.073, 0.015]], 0, 0, 0, 0.83, 28);
  loft(head, leather, [[-0.105, 0.039, 0.044, 0.036], [-0.088, 0.081, 0.069, 0.022], [-0.047, 0.110, 0.103, 0.005],
    [0.026, 0.133, 0.120], [0.103, 0.144, 0.126, -0.006], [0.170, 0.119, 0.109, -0.012]], 0, 0, 0, 0.83, 34);
  loft(head, coat, [[0.112, 0.144, 0.134, -0.012], [0.138, 0.170, 0.155, -0.013], [0.185, 0.186, 0.169, -0.006],
    [0.213, 0.154, 0.150, -0.004], [0.235, 0.115, 0.104, -0.006], [0.243, 0.004, 0.004, -0.008]], 0, 0, 0, 0.83, 40);
  loft(head, trim, [[0.109, 0.149, 0.140, -0.011], [0.121, 0.152, 0.142, -0.010], [0.130, 0.157, 0.144, -0.009]], 0, 0, 0, 0.83, 40);
  const visor = oval(head, leather, 0, 0.111, 0.129, 0.142, 0.016, 0.111);
  visor.rotation.x = 0.18;
  oval(head, trim, 0, 0.162, 0.143, 0.022, 0.028, 0.007);
  thread(bodyGroup, trim, [[0, 1.149, 0.141], [0, 1.381, 0.173], [0, 1.581, 0.143], [0, 1.680, 0.104]], 0.0042);
  thread(bodyGroup, trim, [[-0.114, 1.477, -0.148], [0, 1.438, -0.171], [0.114, 1.477, -0.148]], 0.009);
  thread(bodyGroup, trim, [[-0.084, 1.429, -0.155], [0, 1.397, -0.171], [0.084, 1.429, -0.155]], 0.006);

  const eyes = [-1, 1].map(sign => {
    const socket = group(head, sign * 0.055, 0.068, 0.113);
    const eye = oval(socket, eyeMaterial, 0, 0, 0, 0.023, 0.008, 0.007);
    eye.rotation.z = sign * 0.18;
    return socket;
  });

  const shape = { upper: 0.328, fore: 0.291, thigh: 0.487, shin: 0.458, arm: 0.079, leg: 0.103, hand: 1.08, foot: 1.10 };
  const palette = { sleeve: coat, pants: uniform, piping: leather, accent: trim, shoe: leather, light: trim, dark: leather };
  const [left, right] = [-1, 1].map(sign => {
    const arm = bone(bodyGroup, sign * 0.252, 1.554, 0.001);
    const elbow = bone(arm, 0, -shape.upper);
    const wrist = group(elbow, 0, -shape.fore);
    wrist.rotation.y = -sign * 1.3;
    const leg = bone(bodyGroup, sign * 0.112, shape.thigh + shape.shin + 0.113);
    const knee = bone(leg, 0, -shape.thigh);
    const shoe = group(knee, 0, -shape.shin);
    dressArm(arm, elbow, wrist, 'warden', shape, palette, leather, sign);
    dressLeg(leg, knee, shoe, 'warden', shape, palette, sign);
    thread(arm, trim, [[-0.058, -0.095, 0.051], [0, -0.111, 0.083], [0.058, -0.095, 0.051]], 0.0052);
    return { arm, elbow, leg, knee, shoe };
  });

  // 脚下黑雾：几团半透明球，让影子像"浮在地上"而不是站着
  const wisps = [];
  for (let i = 0; i < 4; i++) {
    const wisp = new THREE.Mesh(new THREE.SphereGeometry(0.19 + i * 0.035, 6, 4), wispMaterial);
    wisp.position.set((i - 1.5) * 0.18, 0.12, (i % 2 ? -0.2 : 0.2));
    bodyGroup.add(wisp);
    wisps.push(wisp);
  }

  // 三层残影：拖在主体身后（更负的 Z），透明度从近到远递减
  const echoes = [];
  for (let i = 0; i < 3; i++) {
    const echo = buildEcho();
    echo.position.z = -0.45 * (i + 1);
    const material = new THREE.MeshBasicMaterial({
      color: 0x1a0812, transparent: true, opacity: 0.3 - i * 0.08, depthWrite: false,
    });
    echo.traverse((o) => { if (o.isMesh) o.material = material; });
    root.add(echo);
    echoes.push({ root: echo, material, baseOpacity: 0.3 - i * 0.08 });
  }

  let gap = CHASER.initialGap;
  let phase = 0;
  let lungeElapsed = -1; // <0 表示没有在扑击
  let lungeFrom = gap;
  let danger = 0;
  let lastPlayerX = 0; // 上一帧玩家位置，抓捕演出用它算"从侧后方抱过来"的落点

  /** 拉开距离（吃金币/道具） */
  function relief(amount) {
    gap = Math.min(CHASER.maxGap, gap + amount);
  }

  /** 猛扑一段（护盾被撞破） */
  function penalty(amount) {
    gap = Math.max(CHASER.minGap, gap - amount);
  }

  /** 危险度 0~1：越近越高，供暗角与心跳使用 */
  function getDanger() {
    return danger;
  }

  function getGap() {
    return gap;
  }

  /**
   * 每帧推进（只在 running 状态调用）。
   * @param {number} deltaTime
   * @param {number} playerX 玩家实际 X，追逐者会平滑跟随（不是瞬移）
   */
  function update(deltaTime, playerX) {
    // 自然逼近：玩家不做任何事也会被慢慢追上
    gap = Math.max(CHASER.minGap, gap - CHASER.creepRate * deltaTime);
    danger = clamp01((CHASER.initialGap - gap) / CHASER.dangerRange);
    state.chaseGap = gap;

    // 横向错位：不完全压在玩家正后方。
    // 相机在玩家背后俯视，追逐者若站在正后方会把它整个人挡住（跑/滑板姿势都看不见），
    // 所以让它偏到侧后方一点：危险度越高错得越开，像从侧后方贴上来的感觉。
    lastPlayerX = playerX;
    const flankX = playerX + CHASER.flankOffset + danger * CHASER.flankSpread;
    root.position.x += (flankX - root.position.x) * Math.min(1, 6 * deltaTime);

    // 限制常规追逐镜头中的纵向位置，用模型缩放表达逼近程度。
    root.position.z = -Math.min(gap, 2.6);

    // 踩在玩家脚下的同一片地形上：坡道/车顶都要跟着爬，用平滑插值避免逐帧跳变
    const groundY = heightAt(root.position.x, root.position.z);
    root.position.y += (groundY - root.position.y) * Math.min(1, 7 * deltaTime);

    root.scale.setScalar(BASE_CHASER_SCALE + danger * 0.45);

    phase += deltaTime * (10 + danger * 5); // 越危险跑得越急
    const swing = Math.sin(phase);
    left.arm.rotation.set(swing * 0.55 - 0.12, 0, -0.17);
    right.arm.rotation.set(-swing * 0.55 - 0.12, 0, 0.17);
    left.elbow.rotation.x = -0.86 + 0.16 * swing;
    right.elbow.rotation.x = -0.86 - 0.16 * swing;
    left.leg.rotation.x = -swing * 0.59;
    right.leg.rotation.x = swing * 0.59;
    left.knee.rotation.x = 0.14 + 0.64 * Math.max(0, -Math.sin(phase - 0.69)) ** 2;
    right.knee.rotation.x = 0.14 + 0.64 * Math.max(0, Math.sin(phase - 0.69)) ** 2;
    left.shoe.rotation.x = -0.46 * (left.leg.rotation.x + left.knee.rotation.x);
    right.shoe.rotation.x = -0.46 * (right.leg.rotation.x + right.knee.rotation.x);
    bodyGroup.position.y = Math.abs(swing) * 0.07;
    // 高频小幅抽搐：规律跑步之外再加一层"非人"的不稳定感
    head.rotation.z = Math.sin(phase * 3.7) * 0.07;
    head.rotation.y = Math.sin(phase * 1.9) * 0.12;

    for (let i = 0; i < wisps.length; i++) {
      wisps[i].scale.setScalar(0.85 + Math.sin(phase * 0.7 + i) * 0.18);
    }
    for (let i = 0; i < echoes.length; i++) {
      echoes[i].material.opacity = echoes[i].baseOpacity * (0.6 + danger * 0.9);
      echoes[i].root.position.z = -0.45 * (i + 1) - Math.sin(phase * 0.5 + i) * 0.08;
    }
  }

  /**
   * 失败演出：两段式抓捕。
   * 第 1 段（0.45s）：从当前距离扑到玩家背后贴身位置，双臂张开呈"拥抱式抓捕"；
   * 第 2 段：抓住后不停——躯干抖动、把玩家微微"拎起来"、红眼脉动，
   *   配合 sceneManager 的死亡特写镜头，形成完整的抓捕画面。
   * gameover 后主循环冻结世界，但每帧继续调用 tickLunge() 让演出持续进行。
   */
  const GRAB_REACH = 0.45;
  let grabX = 0; // 抓捕时略微偏到玩家左侧，避免从右后方机位看过去把玩家整个挡住

  function lunge() {
    lungeFrom = gap;
    // 抓捕落点偏到玩家左侧：特写机位在右后方，这样能同时拍到两人
    grabX = lastPlayerX - 0.45;
    lungeElapsed = 0;
  }

  function tickLunge(deltaTime) {
    if (lungeElapsed < 0) return false;
    lungeElapsed += deltaTime;
    const t = Math.min(1, lungeElapsed / GRAB_REACH);
    const eased = t * t * (3 - 2 * t);

    // 从 -lungeFrom 插值到 -0.5（玩家背后贴身位置），不要越过玩家挡住镜头
    const visualFrom = -Math.min(lungeFrom, 2.6);
    root.position.z = visualFrom + (-0.5 - visualFrom) * eased;
    root.position.x += (grabX - root.position.x) * Math.min(1, 10 * deltaTime);
    const groundY = heightAt(root.position.x, root.position.z);
    root.position.y += (groundY - root.position.y) * Math.min(1, 10 * deltaTime);

    // 扑击：前倾 + 双臂前伸内收（抱住玩家），红眼急速放大。
    // 前倾角控制在 0.3 左右：再大就从"俯身抓住"变成"整个人横着拍上来"，
    // 侧面看会像一块躺倒的木板。
    bodyGroup.rotation.x = -0.3 * eased;
    bodyGroup.rotation.y = 0;
    left.arm.rotation.set(-1.2 * eased, 0.25 * eased, -0.33 * eased);
    right.arm.rotation.set(-1.2 * eased, -0.25 * eased, 0.33 * eased);
    left.elbow.rotation.x = right.elbow.rotation.x = -0.28 * eased;
    left.leg.rotation.x = 0.3 * eased;
    right.leg.rotation.x = -0.22 * eased;
    left.knee.rotation.x = 0.18 * eased;
    right.knee.rotation.x = 0.40 * eased;
    root.scale.setScalar(BASE_CHASER_SCALE + danger * 0.45 + 0.1 * eased); // 扑到脸上时体型再涨一档
    for (const eye of eyes) eye.scale.setScalar(1 + eased * 1.8);

    if (t >= 1) {
      // 抓住后持续挣扎晃动：像真的按住了猎物，而不是摆个静止姿势
      const hold = lungeElapsed - GRAB_REACH;
      bodyGroup.rotation.x = -0.3 + Math.sin(hold * 22) * 0.05;
      bodyGroup.rotation.y = Math.sin(hold * 13) * 0.06;
      bodyGroup.position.y = 0.16 + Math.abs(Math.sin(hold * 17)) * 0.06; // 拎起来的起伏
      head.rotation.z = Math.sin(hold * 19) * 0.16;
      const pulse = 1 + Math.sin(hold * 9) * 0.35;
      for (const eye of eyes) eye.scale.setScalar(2.4 * pulse);
      root.position.y = groundY + Math.abs(Math.sin(hold * 17)) * 0.06;
    }
    return true;
  }

  /** 重开或回菜单：归位并清除扑击/抓捕姿态 */
  function reset(playerX = 0) {
    gap = CHASER.initialGap;
    danger = 0;
    phase = 0;
    lungeElapsed = -1;
    state.chaseGap = gap;
    const visualZ = -Math.min(gap, 2.6);
    root.position.set(playerX, heightAt(playerX, visualZ), visualZ);
    root.scale.setScalar(BASE_CHASER_SCALE);
    bodyGroup.rotation.x = 0;
    bodyGroup.rotation.y = 0;
    bodyGroup.position.y = 0;
    head.rotation.set(0, 0, 0);
    for (const { arm, elbow, leg, knee, shoe } of [left, right]) {
      for (const joint of [arm, elbow, leg, knee, shoe]) joint.rotation.set(0, 0, 0);
    }
    for (const eye of eyes) eye.scale.setScalar(1);
  }

  reset(0);

  return { root, update, tickLunge, lunge, relief, penalty, reset, getDanger, getGap };
}
