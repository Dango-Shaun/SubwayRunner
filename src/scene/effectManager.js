import * as THREE from 'three';

/**
 * 短生命周期视觉特效（目前只有金币收集闪光）。
 *
 * 设计要点：
 *   1. 对象池：特效实例一次创建、反复复用，运行中不新建 Mesh；
 *   2. 时间驱动：用 deltaTime 累计进度，不同帧率下时长一致；
 *   3. 材质每个实例独立（需要各自控制 opacity），几何体全局共享。
 */

const POOL_SIZE = 12; // 同时最多 12 个特效，足够连续吃金币
const DURATION = 0.36; // 单个特效时长（秒）
const PARTICLE_COUNT = 6; // 每颗金币的粒子数，控制性能开销
const COLOR = 0xffd24a; // 与 3D 金币同色

export function createEffectManager(scene) {
  const group = new THREE.Group();
  group.name = 'effects';
  scene.add(group);

  // 共享几何体
  const ringGeometry = new THREE.RingGeometry(0.18, 0.26, 16);
  const particleGeometry = new THREE.SphereGeometry(0.045, 6, 4);

  // 预先计算粒子飞散方向（XY 平面均分，略微上扬）
  const directions = [];
  for (let i = 0; i < PARTICLE_COUNT; i++) {
    const angle = (i / PARTICLE_COUNT) * Math.PI * 2;
    directions.push({ x: Math.cos(angle), y: Math.sin(angle) * 0.7 + 0.35 });
  }

  const effects = [];

  for (let i = 0; i < POOL_SIZE; i++) {
    const root = new THREE.Group();
    root.visible = false;

    // 每个实例独立材质，才能各自淡出
    const ringMaterial = new THREE.MeshBasicMaterial({
      color: COLOR,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const particleMaterial = new THREE.MeshBasicMaterial({
      color: COLOR,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });

    const ring = new THREE.Mesh(ringGeometry, ringMaterial);
    root.add(ring);

    const particles = [];
    for (let p = 0; p < PARTICLE_COUNT; p++) {
      const particle = new THREE.Mesh(particleGeometry, particleMaterial);
      root.add(particle);
      particles.push(particle);
    }

    group.add(root);
    effects.push({
      root,
      ring,
      ringMaterial,
      particleMaterial,
      particles,
      active: false,
      elapsed: 0,
    });
  }

  let cursor = 0;

  /** 找一个空闲特效；都忙则轮流覆盖，避免无限占池 */
  function acquire() {
    let effect = effects.find((e) => !e.active);
    if (!effect) {
      effect = effects[cursor % POOL_SIZE];
      cursor++;
    }
    return effect;
  }

  /**
   * 在某处播放一次金币收集闪光。
   * @param {{x:number, y:number, z:number}} position 金币被收集时的位置
   */
  function spawnCoinBurst(position) {
    const effect = acquire();
    // 特效池与道具共用，必须每次显式设回金色，否则会沿用上一次道具的颜色
    effect.ringMaterial.color.setHex(COLOR);
    effect.particleMaterial.color.setHex(COLOR);
    effect.burstScale = 1;

    effect.active = true;
    effect.elapsed = 0;
    effect.root.position.set(position.x, position.y, position.z);
    effect.root.visible = true;
    effect.ring.scale.setScalar(0.25);
    effect.ringMaterial.opacity = 0.85;
    effect.particleMaterial.opacity = 0.95;

    for (let i = 0; i < PARTICLE_COUNT; i++) {
      const particle = effect.particles[i];
      particle.position.set(0, 0, 0);
      particle.scale.setScalar(1);
    }

    return effect;
  }

  /**
   * 道具拾取 / 护盾破碎的闪光，复用同一个特效池，只换颜色与尺寸。
   * @param {{x:number,y:number,z:number}} position
   * @param {number} color 十六进制颜色
   * @param {number} scale 相对金币特效的放大倍数
   */
  function spawnColoredBurst(position, color, scale = 1.4) {
    const effect = acquire();
    effect.ringMaterial.color.setHex(color);
    effect.particleMaterial.color.setHex(color);
    effect.burstScale = scale;

    effect.active = true;
    effect.elapsed = 0;
    effect.root.position.set(position.x, position.y, position.z);
    effect.root.visible = true;
    effect.ring.scale.setScalar(0.25 * scale);
    effect.ringMaterial.opacity = 0.9;
    effect.particleMaterial.opacity = 0.95;

    for (let i = 0; i < PARTICLE_COUNT; i++) {
      const particle = effect.particles[i];
      particle.position.set(0, 0, 0);
      particle.scale.setScalar(1);
    }
    return effect;
  }

  function spawnPowerupBurst(position, color) {
    return spawnColoredBurst(position, color, 1.5);
  }

  function spawnShieldBreak(position) {
    return spawnColoredBurst(position, 0x9fd8ff, 2.4);
  }

  /** 播完回收 */
  function deactivate(effect) {
    effect.active = false;
    effect.elapsed = 0;
    effect.root.visible = false;
    effect.ringMaterial.opacity = 0;
    effect.particleMaterial.opacity = 0;
  }

  /**
   * 每帧推进所有特效。
   * @param {number} deltaTime 帧间隔（秒）
   */
  function update(deltaTime) {
    for (const effect of effects) {
      if (!effect.active) continue;

      effect.elapsed += deltaTime;
      const progress = Math.min(1, effect.elapsed / DURATION);
      const eased = 1 - (1 - progress) * (1 - progress); // 先快后慢

      const burstScale = effect.burstScale || 1;

      // 光环扩散 + 淡出
      effect.ring.scale.setScalar((0.25 + eased * 1.15) * burstScale);
      effect.ringMaterial.opacity = 0.85 * (1 - progress);

      // 粒子向外飞散 + 缩小 + 淡出
      effect.particleMaterial.opacity = 0.95 * (1 - progress);
      const distance = (0.15 + eased * 0.55) * burstScale;
      for (let i = 0; i < PARTICLE_COUNT; i++) {
        const dir = directions[i];
        effect.particles[i].position.set(dir.x * distance, dir.y * distance * 0.8, 0);
        effect.particles[i].scale.setScalar(1 - progress * 0.6);
      }

      if (progress >= 1) deactivate(effect);
    }
  }

  /** 立即清空所有特效（重开游戏时调用） */
  function clear() {
    for (const effect of effects) {
      if (effect.active) deactivate(effect);
    }
  }

  return {
    update,
    clear,
    spawnCoinBurst,
    spawnPowerupBurst,
    spawnShieldBreak,
    stats: () => ({
      active: effects.filter((e) => e.active).length,
      total: effects.length,
    }),
  };
}
