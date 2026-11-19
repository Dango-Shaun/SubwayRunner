import * as THREE from 'three';
import { CHASER } from '../core/constants.js';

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

  // 纯黑不受光材质：卡通场景里突然出现一块"没有细节的黑"最瘆人
  const shadowMaterial = new THREE.MeshBasicMaterial({ color: 0x07070c });
  const eyeMaterial = new THREE.MeshBasicMaterial({ color: 0xff2020 });
  const wispMaterial = new THREE.MeshBasicMaterial({
    color: 0x14060f, transparent: true, opacity: 0.35, depthWrite: false,
  });

  // 细长躯干 + 尖头（无脸），只留两只红眼作为五官。
  // 体型刻意做得比玩家（1.72m）高大：瘦长 ~2.3m 的轮廓在卡通小人堆里
  // 一眼就能认出"这不是同类"，是压迫感的造型基础。
  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.30, 1.16, 6), shadowMaterial);
  torso.position.y = 1.25;
  bodyGroup.add(torso);

  const head = new THREE.Mesh(new THREE.IcosahedronGeometry(0.26, 0), shadowMaterial);
  head.position.y = 2.08;
  head.scale.set(1.05, 1.25, 0.9);
  bodyGroup.add(head);

  const eyes = [];
  for (const side of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.055, 8, 6), eyeMaterial);
    // 追逐者在玩家身后、面朝 +Z，所以正脸眼睛贴在人形的 +Z 面
    eye.position.set(side * 0.105, 2.10, 0.22);
    bodyGroup.add(eye);
    eyes.push(eye);

    // 背面两点红光：相机始终在追逐者身后，看不到正脸。
    // 这两点让"后脑勺透出红光"从玩家视角也成立，是恐怖感的主要来源。
    const backGlow = new THREE.Mesh(new THREE.SphereGeometry(0.044, 8, 6), eyeMaterial);
    backGlow.position.set(side * 0.085, 2.10, -0.22);
    bodyGroup.add(backGlow);
    eyes.push(backGlow);
  }

  // 四肢：细而长，摆动幅度比玩家大，像爪子在地上刨
  const leftArmPivot = new THREE.Group();
  const rightArmPivot = new THREE.Group();
  for (const [pivot, side] of [[leftArmPivot, -1], [rightArmPivot, 1]]) {
    pivot.position.set(side * 0.30, 1.70, 0);
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.04, 1.0, 5), shadowMaterial);
    arm.position.y = -0.5;
    pivot.add(arm);
    bodyGroup.add(pivot);
  }

  const leftLegPivot = new THREE.Group();
  const rightLegPivot = new THREE.Group();
  for (const [pivot, side] of [[leftLegPivot, -1], [rightLegPivot, 1]]) {
    pivot.position.set(side * 0.12, 0.82, 0);
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.05, 0.82, 5), shadowMaterial);
    leg.position.y = -0.41;
    pivot.add(leg);
    bodyGroup.add(pivot);
  }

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

    // 相机在 (0, 6.2, -10) 俯视，z 小于 -2.7 的地面物体会落到画面下边缘之外。
    // 所以视觉 z 钳制在 -2.6（玩家脚后跟附近），"远近"改用模型缩放表达：
    // 平时小而远、危险时大而近，既看得见影子，也不会挡住玩家。
    root.position.z = -Math.min(gap, 2.6);

    // 踩在玩家脚下的同一片地形上：坡道/车顶都要跟着爬，用平滑插值避免逐帧跳变
    const groundY = heightAt(root.position.x, root.position.z);
    root.position.y += (groundY - root.position.y) * Math.min(1, 7 * deltaTime);

    // 0.85~1.3：本体已放大到 ~2.3m，最低档也有 1.96m（比玩家高），危险时 3m 压顶
    root.scale.setScalar(0.85 + danger * 0.45);

    phase += deltaTime * (10 + danger * 5); // 越危险跑得越急
    const swing = Math.sin(phase);
    leftArmPivot.rotation.x = swing * 0.95;
    rightArmPivot.rotation.x = -swing * 0.95;
    leftLegPivot.rotation.x = -swing * 0.85;
    rightLegPivot.rotation.x = swing * 0.85;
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
    leftArmPivot.rotation.x = rightArmPivot.rotation.x = -1.2 * eased;
    leftArmPivot.rotation.z = -0.55 * eased; // 向内收，包住玩家
    rightArmPivot.rotation.z = 0.55 * eased;
    leftLegPivot.rotation.x = 0.3 * eased;
    rightLegPivot.rotation.x = -0.22 * eased;
    root.scale.setScalar(0.85 + danger * 0.45 + 0.1 * eased); // 扑到脸上时体型再涨一档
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
    root.scale.setScalar(0.85); // 与 update() 的最小缩放一致
    bodyGroup.rotation.x = 0;
    bodyGroup.rotation.y = 0;
    bodyGroup.position.y = 0;
    leftArmPivot.rotation.set(0, 0, 0);
    rightArmPivot.rotation.set(0, 0, 0);
    leftLegPivot.rotation.set(0, 0, 0);
    rightLegPivot.rotation.set(0, 0, 0);
    for (const eye of eyes) eye.scale.setScalar(1);
  }

  reset(0);

  return { root, update, tickLunge, lunge, relief, penalty, reset, getDanger, getGap };
}
