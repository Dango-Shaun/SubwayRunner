import * as THREE from 'three';
import {
  LANE_WIDTH,
  LANE_CHANGE_DURATION,
  GRAVITY,
  DIVE_EXTRA_GRAVITY,
  JUMP_VELOCITY,
  SLIDE_DURATION,
  MAX_STEP_UP,
  MAX_STEP_DOWN,
  rampFollowStep,
  POWERUP,
} from '../core/constants.js';
import { DEFAULT_SKIN_ID, getSkinById } from '../core/skins.js';
import { createCharacterModel } from './characterModel.js';
import { createOriginalRunner } from './originalRunner.js';
import { createRunnerTrail } from './runnerTrail.js';
import { contactShadow } from './paintedTextures.js';

/**
 * 玩家实体与卡通角色动画。
 *
 * 跑道单条宽度 LANE_WIDTH = 3，卡通角色身高约 1.78。
 * 大头、短躯干与圆润四肢的网格由 characterModel 创建。
 *
 * 局部坐标约定（与项目全局约定一致）：
 *   +Y 向上，脚底位于 y = 0（因此 root 直接放在 y = 0 的地面上就不会悬空或陷地）
 *   +Z 为玩家面朝方向（角色朝向 +Z，即远离摄像机的前方）
 *
 * 肢体控制约定：
 *   手臂、腿分别挂在以"肩部/髋部"为原点的 Group 上，
 *   后续做跑步动画时只需旋转 leftArm.rotation.x / leftLeg.rotation.x 即可绕关节摆动，
 *   不需要重新计算模型的位移。
 */

// ---------- 卡通角色尺寸（单位：世界单位） ----------
const DIMENSIONS = {
  totalHeight: 1.78,
  torsoWidth: 0.47,
  torsoHeight: 0.47,
  torsoDepth: 0.33,
  torsoCenterY: 0.965,
  hipY: 0.76,
  shoulderY: 1.15,
  shoulderX: 0.25,
  hipX: 0.11,
  headRadius: 0.26,
  headCenterY: 1.43,
  armLength: 0.42,
  legLength: 0.64,
  shoeHeight: 0.14,
  shoeDepth: 0.36,
};

// ---------- 碰撞尺寸（游戏判定用，与人物网格尺寸无关） ----------
// 未来接 GLB 时网格会换，但游戏判定不能跟着变，所以单独定义。
// 判定尺寸独立于装扮和四肢摆动，按稳定的身体占地范围计算。
const COLLISION_SIZE = {
  width: 0.7, // 判定宽度（X）
  height: 1.72, // 站立判定高度（Y）
  depth: 0.5, // 判定深度（Z）
};

// ---------- 膝关节 ----------
const KNEE_Y = DIMENSIONS.legLength / 2;
// 膝关节到鞋底的距离（鞋水平时）：髋高 - 大腿长度。
const KNEE_TO_SOLE = DIMENSIONS.hipY - KNEE_Y;

// ---------- 跑步动画参数 ----------
const RUN = {
  cadenceRate: 0.72, // 相位速度 = 速度 × 该系数；速度 14 时完整周期约 0.375s（比之前快 33%）
  maxCadenceSpeed: 20, // 步频上限：速度再高也不会让腿抖成一片
  legSwing: 0.50, // 自然步幅，避免大腿过度前踢
  kneeMin: 0.12, // 最小屈膝：并腿时也保留一点弯度，避免"直棍腿"
  kneeMax: 1.80, // 回收腿时脚跟向臀部折叠
  armSwing: 0.42, // 放松摆臂，肘部保持在身侧
  forearmSwing: 0.52, // 小臂独立的绝对摆幅：不是大臂的附属角度
  forearmPhase: 0.72, // 小臂相位偏移，和大臂错开，形成自然的先后节奏
  kneeLag: 0.4, // 小腿相对大腿的相位滞后：大腿先带，小腿再收
  lean: 0.10, // 轻微前倾
  headCounter: 0.08, // 头部反向仰角，保持视线水平
  hipTwist: 0.08, // 骨盆轻微扭转（不产生左右摇摆）
  shoulderTwist: 0.10, // 肩部与骨盆反向扭转
  headTwist: 0.04, // 头部小幅反向补偿，视线保持稳定
  bounce: 0.05, // 每步一次的竖直起伏（两拍/周期）
  baseLift: 0.002, // 基础抬升：兜住极小残余误差
  weightRate: 10, // 姿态权重过渡速度（越大切换越快）
};

// 跳跃姿势（在空中时叠加）
const JUMP_POSE = {
  leg: -0.4, // 大腿前收
  knee: 0.7, // 屈膝收腿
  arm: -0.85, // 双臂上摆
  lean: 0.08, // 上半身略微前倾
};

// ---------- 起跳预备动作（counter-movement jump） ----------
// 真人起跳不是"站着直接弹起"，而是先下蹲蓄力、再蹬伸离地。
// 设计张力：这个动作越真实越慢，但跑酷是反应型玩法——蓄力太久会吞输入、撞障碍死局。
// 折中：蓄力 0.16s（约 10 帧 @60fps）——低于"按键迟钝"的感知阈值（约 150ms），
// 玩家感觉仍是"按跳即跳"，但眼睛能看到明确的蹲下→蹬伸；
// 高速下 0.16s 仅前进约 4m，远小于障碍最小间距 14~20m，不会造成死局。
// [待实测] time / knee / leg 需要录屏逐帧 playtest 校准。
const JUMP_CROUCH = {
  time: 0.16, // 蓄力时长（秒）：约 10 帧，背面视角也能看清蹲下 [待实测]
  knee: 1.60, // 蓄力屈膝角：约 92°，深蹲到脚底抬起 0.28m
  leg: -0.50, // 蓄力时大腿前摆约 29°，重心前移到脚掌上方
  lean: 0.42, // 上身明显前倾配合蓄力
  arm: 1.05, // 双臂大幅向后下方甩，蓄力（与腾空的 -0.85 反向）
  elbow: -0.30, // 蓄力时肘也向前屈（负值 = 前折），手贴腰侧不反关节
  extendTime: 0.11, // 离地后蹬伸残留的衰减时长，让蹲→跳连成一条曲线
};

// 鞋子在膝关节局部坐标里的位置（与 characterModel.createLeg 里一致）：
// 屈膝时鞋会绕膝旋转并抬起，下蹲要靠 visualRoot 下沉同样的高度才能贴住地面。
const SHOE_DROP = KNEE_TO_SOLE - DIMENSIONS.shoeHeight / 2;
const SHOE_Z = 0.05;
function crouchFootY(hipAngle, kneeAngle) {
  const total = hipAngle + kneeAngle;
  return (
    DIMENSIONS.hipY -
    KNEE_Y * Math.cos(hipAngle) -
    SHOE_DROP * Math.cos(total) -
    SHOE_Z * Math.sin(total) -
    DIMENSIONS.shoeHeight / 2
  );
}

// ---------- 换道手感 ----------
const LEAN_MAX = 0.12; // 换道过程中身体的侧倾幅度（弧度，约 7°）

// ---------- 滑铲姿态 ----------
const SLIDE_DROP = 0.46; // 身体下沉量（髋部高度 0.90 -> 0.44）
const SLIDE_UPPER_BODY_TUCK = 0.42; // 卡通大头随上身收低，给横杆下方留出通过空间
const SLIDE_LEG_ANGLE = 0.90; // 大腿前伸角度（约 52°），配合屈膝形成贴地滑铲
const SLIDE_KNEE_ANGLE = 1.25; // 滑铲时屈膝，避免长腿人物“直腿插地”
const SLIDE_ARM_ANGLE = 0.6; // 手臂向后摆的幅度
const SLIDE_TORSO_TILT = 0.24; // 躯干后仰角度
const SLIDE_RAMP = 0.12; // 进入 / 退出姿态的过渡时间（秒）

// ---------- 滑板巡航姿势（踩着滑板时替代跑步动作） ----------
// 侧身站板、重心压低、手臂张开保持平衡——正版的滑板就是这个观感。
// 负角度 = 向前（与滑铲的 -legAngle 前伸同一方向约定）。
const SKATE_POSE = {
  // 侧身角度接近 60°：这是滑板真正的前进站姿（人侧对方向、板朝前）。
  // 同时这个角度把两腿的左右间距映射成前后间距，双脚自然一前一后踩在板上。
  stanceYaw: 0.4,
  legFront: -0.45, // 前脚向前压
  legBack: 0.35, // 后脚向后蹬
  kneeFront: 0.55, // 前腿屈膝
  kneeBack: 0.4, // 后腿稍直，负责蹬板
  armDown: -0.1, // 双臂略微下压
  armOut: 0.5, // 双臂侧平举保持平衡
  lean: 0.12, // 上身前倾压板
  headCounter: 0.05, // 头部反向补偿视线
  deckY: 0.05, // 板面顶面离地高度（脚底要踩在这个高度，不能陷进板里）
};

// ---------- 配色（与蓝天 0x87ceeb、灰色跑道 0xf6f6f0 形成明显区分） ----------
const COLORS = {
  skin: 0xffc9a3, // 皮肤
  hair: 0x33251c, // 头发
  shirt: 0xff6b35, // 上衣：亮橙色
  pants: 0x2f4a80, // 裤子：藏蓝色
  shoes: 0x2b2b2b, // 鞋子：炭黑色
};

/**
 * 创建玩家模型。
 *
 * 层级（游戏实体与视觉表现分离）：
 *   root（游戏实体，只负责世界位置：X 换道 / Y 跳跃）
 *   └── visualRoot（视觉层，侧倾、滑铲下沉等外观变化都在这里）
 *       ├── torso / head / leftArm / rightArm / leftLeg / rightLeg（程序化模型）
 *       └── （未来）GLB 角色模型
 *
 * @returns {{ root, visualRoot, parts, dimensions, collision, update, isGrounded, setProceduralVisible }}
 *   root     —— 直接加入场景即可，局部坐标脚底在 y = 0
 *   parts    —— 各身体部件引用，供程序化动画使用
 *   collision—— 独立于网格的碰撞尺寸，供后续碰撞检测使用
 */
export function createPlayer({ skinId = DEFAULT_SKIN_ID } = {}) {
  const initialSkin = getSkinById(skinId);
  // ---------- 游戏实体（唯一坐标真值） ----------
  // root 只负责"玩家在世界中的位置"：换道 X、跳跃 Y。
  // 它不承载任何人物外观，未来换模型时完全不需要动它。
  const root = new THREE.Group();
  root.name = 'player';

  // ---------- 视觉层（人物外观与姿态） ----------
  // 所有人物部件、以及未来要接入的 GLB 角色，都挂在这里。
  // 视觉层的旋转/缩放/下沉只影响外观，不会改变 root 的世界坐标。
  const visualRoot = new THREE.Group();
  visualRoot.name = 'player-visual';
  root.add(visualRoot);
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1.27, 1.11), new THREE.MeshBasicMaterial({
    map: contactShadow(),
    transparent: true,
    depthWrite: false,
    opacity: 0.72,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  }));
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.074;
  root.add(shadow);

  // ---------- 道具视觉反馈 ----------
  // 挂在 root 而不是 visualRoot 下：换道侧倾、滑铲下沉都不应该让光环歪掉。
  // 三者都只影响外观，不参与任何碰撞或高度判定。
  const shieldBubble = new THREE.Mesh(
    new THREE.SphereGeometry(1.02, 16, 12),
    new THREE.MeshBasicMaterial({
      color: 0x6fd0ff, transparent: true, opacity: 0.26,
      side: THREE.DoubleSide, depthWrite: false,
    })
  );
  // 低模线框层：让光罩在明亮场景里也能读出"能量护盾"的轮廓
  shieldBubble.add(new THREE.Mesh(
    new THREE.IcosahedronGeometry(1.045, 1),
    new THREE.MeshBasicMaterial({
      color: 0xbfefff, wireframe: true, transparent: true, opacity: 0.22, depthWrite: false,
    })
  ));
  shieldBubble.position.y = 0.9;
  shieldBubble.visible = false;
  root.add(shieldBubble);

  const magnetRing = new THREE.Mesh(
    new THREE.RingGeometry(0.6, 0.76, 28),
    new THREE.MeshBasicMaterial({
      color: 0xff4d6d, transparent: true, opacity: 0.7,
      side: THREE.DoubleSide, depthWrite: false,
    })
  );
  magnetRing.rotation.x = -Math.PI / 2;
  magnetRing.position.y = 0.04;
  magnetRing.visible = false;
  root.add(magnetRing);

  const springRing = new THREE.Mesh(
    new THREE.RingGeometry(0.34, 0.46, 24),
    new THREE.MeshBasicMaterial({
      color: 0x57cc99, transparent: true, opacity: 0.75,
      side: THREE.DoubleSide, depthWrite: false,
    })
  );
  springRing.rotation.x = -Math.PI / 2;
  springRing.position.y = 0.03;
  springRing.visible = false;
  root.add(springRing);

  // ---------- 喷气背包：背包本体 + 两束向下的火焰 ----------
  // 挂在 visualRoot 上，跟着人物一起跑动/前倾，看起来才像"背在身上"
  const jetpackGroup = new THREE.Group();
  jetpackGroup.position.set(0, 1.02, -0.27); // 背后偏下
  const packTank = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.19, 0.34, 4, 10),
    new THREE.MeshLambertMaterial({ color: 0xd9dee6 })
  );
  jetpackGroup.add(packTank);
  const packTrim = new THREE.Mesh(
    new THREE.TorusGeometry(0.16, 0.035, 6, 12),
    new THREE.MeshLambertMaterial({ color: 0xff9f1c })
  );
  packTrim.rotation.x = Math.PI / 2;
  packTrim.position.y = -0.18;
  jetpackGroup.add(packTrim);

  const flames = [];
  for (const side of [-1, 1]) {
    const flame = new THREE.Mesh(
      new THREE.ConeGeometry(0.11, 0.52, 8),
      new THREE.MeshBasicMaterial({ color: 0xffb703, transparent: true, opacity: 0.9, depthWrite: false })
    );
    flame.rotation.x = Math.PI; // 锥尖朝下
    flame.position.set(side * 0.1, -0.5, 0);
    jetpackGroup.add(flame);
    flames.push(flame);
  }
  jetpackGroup.visible = false;
  visualRoot.add(jetpackGroup);

  // ---------- 滑板：脚下板面 + 四个轮子 ----------
  const skateGroup = new THREE.Group();
  // 板身居中：双脚落在板面中段，滑板姿势下侧身站板不会踩到板外
  skateGroup.position.set(0, 0.02, 0.02);
  const deck = new THREE.Mesh(
    new THREE.BoxGeometry(0.4, 0.06, 0.92),
    new THREE.MeshLambertMaterial({ color: 0xb388eb })
  );
  // 板面顶面贴近脚底（y≈0.06），轮子略沉进地面也不明显，整体读作"踩在板上"
  deck.position.y = 0.05;
  skateGroup.add(deck);
  for (const dz of [-0.3, 0.3]) {
    for (const dx of [-0.15, 0.15]) {
      const wheel = new THREE.Mesh(
        new THREE.CylinderGeometry(0.06, 0.06, 0.05, 10),
        new THREE.MeshLambertMaterial({ color: 0xffd166 })
      );
      wheel.rotation.z = Math.PI / 2;
      wheel.position.set(dx, -0.02, dz);
      skateGroup.add(wheel);
    }
  }
  skateGroup.visible = false;
  root.add(skateGroup);

  const skateWheels = skateGroup.children.filter(
    (child) => child.type === 'Mesh' && child.geometry?.type === 'CylinderGeometry',
  );

  let visualClock = 0;

  // ---------- 角色视觉模型（程序化二次元风格，桌面端精细版） ----------
  // 造型与动画接口分离：characterModel 只负责网格，player.js 继续负责物理和姿态。
  const characterModel = createCharacterModel({
    visualRoot,
    skin: initialSkin,
    dimensions: DIMENSIONS,
    kneeY: KNEE_Y,
    kneeToSole: KNEE_TO_SOLE,
  });
  const {
    upperBody,
    head,
    torso,
    leftArm,
    rightArm,
    leftLeg,
    rightLeg,
    leftKnee,
    rightKnee,
    leftShoe,
    rightShoe,
    ponytail,
    scarfTail,
    bagGroup,
    skirt,
    hairBow,
    oniCoat,
    jacketHem,
  } = characterModel;
  const skinRunner = createOriginalRunner(visualRoot, characterModel);
  const runnerTrail = createRunnerTrail(root);

  let activeSkin = initialSkin;

  function setSkin(nextSkinId) {
    const skin = getSkinById(nextSkinId);
    activeSkin = skin;
    root.userData.skinId = skin.id;
    characterModel.setSkin(skin);
    skinRunner.select(skin.id);
    runnerTrail.select(skin.id);
    deck.material.color.setHex(skin.colors.accent);
    for (const wheel of skateWheels) wheel.material.color.setHex(skin.colors.detail);
    return skin;
  }

  setSkin(initialSkin.id);

  // ---------- 换道动画状态（复用同一个对象，每帧只改数值，不创建新对象） ----------
  const laneMove = {
    fromX: root.position.x, // 本次动画的起点 X
    targetX: root.position.x, // 本次动画的目标 X
    elapsed: 0, // 已经播放的时间（秒）
    duration: LANE_CHANGE_DURATION,
    settled: true, // 是否已经停在目标位置
  };

  // ---------- 竖直运动状态 ----------
  // 关键设计：用"脚底世界高度 feetY + 竖直速度"表示竖直运动，而不是"相对地面的跳跃高度"。
  // 旧模型里 jump.height 是相对 groundY 的，一旦空中脚下变成地面，groundY 往下漂，
  // 起跳基准就被拉低了 —— 落到 2.345 的车顶会被判成"高差过大"而拒绝支撑。
  // 换成世界高度后：空中绝对高度不受脚下地形影响，落地只需比较"脚底是否从上方穿过真实地表"。
  let feetY = 0; // 脚底的世界高度（= root.position.y）
  const jump = {
    velocity: 0, // 竖直速度（+ 向上 / - 向下）
    grounded: true, // 是否站在某个支撑面上
    active: false, // 本次跳跃是否已经受理（防止同一跳每帧重复触发）
    charging: false, // 是否正在下蹲蓄力（蓄力期间脚不离地）
    chargeTime: 0, // 已蓄力时长（秒）
  };
  // 蹬伸残留：离地后从 1 衰减到 0，让"蹲到底 → 蹬直 → 收腿腾空"连成一条曲线，
  // 不是蓄力结束的那一帧突然跳到空中姿势。
  let extend = 0;

  // 土狼时间：刚走出支撑面边缘的一小段时间内仍然允许起跳。
  // control 层放行了这类输入，这里必须同样放行，否则会出现"按了跳、状态变成 jumping、
  // 但没给初速度 → 角色原地掉下去"的诡异表现。只在"最近还站在地上"时生效，
  // 跳过一次后 coyote 已经清零，所以不会变成二段跳。
  const COYOTE_TIME = 0.12;
  let coyoteTimer = 0;

  // ---------- 跑步相位与姿态权重 ----------
  // 相位只由时间与速度决定，所以 30/60/144 FPS 下动作进度一致
  let runPhase = 0;
  const weights = { run: 0, jump: 0, slide: 0, skate: 0 };

  // 附属部件的原始角度：二阶摆动只在此基础上叠加，停止跑步时自动归位。
  const secondaryBase = {
    scarfTailX: scarfTail.rotation.x,
    scarfTailZ: scarfTail.rotation.z,
    jacketHemX: jacketHem.rotation.x,
  };

  // 落地判定容差：脚底允许比表面略低一点仍算"从上方踩到了它"
  // （列车坡道在高速移动时一帧能抬升 0.24，留一点余量避免偶发穿模）
  const LAND_TOLERANCE = 0.06;

  /**
   * 脚底高度解析式：给定髋角与膝角，算出脚底的世界 y（身体不额外升降时）。
   *
   * 新角色的脚踝会反向补偿 (髋角+膝角)，鞋底始终保持水平，
   * 所以脚底高度只由大腿竖直投影决定：
   *   脚底 = 髋高 - 大腿长·cos(髋) - 膝到鞋底
   * 站立时 (0, 0) 代入为 0；屈膝不会改变鞋底离地高度（这正是水平鞋底的特征）。
   */
  function footBottomY(hipAngle, kneeAngle) {
    return DIMENSIONS.hipY - KNEE_Y * Math.cos(hipAngle) - KNEE_TO_SOLE;
  }

  const smoothstep = (t) => t * t * (3 - 2 * t);

  /**
   * 腿（含水平鞋底）在髋关节坐标系里"低于髋部多少"。
   * 鞋底水平时鞋跟/鞋尖不会更低，所以只需大腿投影 + 固定的膝到鞋底距离。
   * 滑铲时据此限制下沉量，保证精细鞋模型不会扎进地面。
   */
  function legReachBelowHip(hipAngle, kneeAngle = 0) {
    return KNEE_Y * Math.cos(hipAngle) + KNEE_TO_SOLE;
  }

  /**
   * 计算滑铲姿态强度 0~1：
   * 前 SLIDE_RAMP 秒平滑压下去，最后 SLIDE_RAMP 秒平滑站起来，中间保持全压低。
   */
  function slidePoseStrength(slideElapsed) {
    const enter = Math.min(1, slideElapsed / SLIDE_RAMP);
    const exit = Math.min(1, (SLIDE_DURATION - slideElapsed) / SLIDE_RAMP);
    return smoothstep(Math.max(0, Math.min(enter, exit)));
  }

  /**
   * 更新玩家状态（换道动画 + 跳跃物理 + 滑铲姿态）。
   * @param {number} deltaTime 帧间隔（秒）
   * @param {number} targetX 目标车道中心的 X 坐标
   * @param {'running'|'jumping'|'sliding'} action 当前动作状态（由控制层决定）
   * @param {number} slideElapsed 滑铲已持续时间（秒，由控制层计时）
   */
  function update(deltaTime, targetX, action = 'running', slideElapsed = 0, speed = 0, groundHeight = 0, jumpMultiplier = 1, flying = false, skateActive = false) {
    visualClock += deltaTime;

    // 道具光效：缓慢脉动，让"生效中"一眼可见
    if (shieldBubble.visible) {
      shieldBubble.material.opacity = 0.26 + Math.sin(visualClock * 5) * 0.07;
      shieldBubble.position.y = characterModel.character.visible ? 0.90 : 1.01;
      shieldBubble.scale.y = characterModel.character.visible ? 1.00 : 1.12;
    }
    if (magnetRing.visible) {
      magnetRing.rotation.z += deltaTime * 1.6;
      magnetRing.material.opacity = 0.6 + Math.sin(visualClock * 7) * 0.12;
    }
    if (springRing.visible) {
      springRing.scale.setScalar(1 + Math.sin(visualClock * 8) * 0.1);
    }
    // 喷气背包：两束火焰高频抖动（不同相位，避免整块同频闪烁）
    if (jetpackGroup.visible) {
      jetpackGroup.position.set(0, characterModel.character.visible ? 1.02 : 1.22, characterModel.character.visible ? -0.27 : -0.37);
      for (let i = 0; i < flames.length; i++) {
        const flicker = 0.8 + Math.sin(visualClock * 34 + i * 2.1) * 0.2;
        flames[i].scale.set(1, flicker, 1);
        flames[i].material.opacity = 0.65 + flicker * 0.3;
      }
    }

    // 先算滑铲姿态强度，换道侧倾要用它来决定是否倾斜（滑铲时身体平贴，不再侧倾）
    const pose = action === 'sliding' ? slidePoseStrength(slideElapsed) : 0;

    // ---------- 1. 左右换道（与动作互不影响） ----------
    if (targetX !== laneMove.targetX) {
      laneMove.fromX = root.position.x;
      laneMove.targetX = targetX;
      laneMove.elapsed = 0;
      laneMove.settled = false;
    }

    if (!laneMove.settled) {
      laneMove.elapsed += deltaTime;
      const t = Math.min(1, laneMove.elapsed / laneMove.duration); // 0 -> 1 的进度

      // smoothstep 缓动：两端平滑、中段最快速率仅为平均值的 1.5 倍
      root.position.x = laneMove.fromX + (laneMove.targetX - laneMove.fromX) * smoothstep(t);

      // 轻微侧倾：由视觉层承担，朝换道方向压一点身，中段幅度最大、两端归零。
      // 滑铲时身体已经贴地，侧倾会让鞋角扎进地面，所以此时不倾斜。
      const direction = Math.sign(laneMove.targetX - laneMove.fromX);
      const leanScale = pose > 0 ? 0 : 1;
      visualRoot.rotation.z = -direction * LEAN_MAX * leanScale * Math.sin(Math.PI * t);

      if (t >= 1) {
        root.position.x = laneMove.targetX; // 精确落位，避免浮点累积误差
        visualRoot.rotation.z = 0;
        laneMove.settled = true;
      }
    }

    // ---------- 2. 竖直运动：世界高度 + 竖直速度 ----------
    // surface = 当前 (x, z) 处最高的可站立表面（地面 0 / 坡道斜面 / 车顶 2.345）。
    // 每帧都用"当前帧真实的列车位置"重新查询，所以列车移动、换道都会立刻反映在落点上。
    const surface = groundHeight;

    if (flying) {
      // 喷气背包：被托向飞行高度。这里不走"接地/起跳"那套物理，
      // 而是以固定爬升速度把脚底拉向 target，避免地面高度突然从 0 变成 5.2
      // 时被 MAX_STEP_UP 判成"撞在侧面"而原地不动。
      const rise = POWERUP.jetpackRiseSpeed * deltaTime;
      feetY += Math.max(-rise, Math.min(rise, surface - feetY));
      jump.velocity = 0;
      jump.grounded = false;
      jump.active = true; // 锁住起跳逻辑，防止飞行中被按跳
      coyoteTimer = 0;
    } else {
      // 土狼时间计时：站在支撑面上时保持满值，离地后开始倒计时
      if (jump.grounded) coyoteTimer = COYOTE_TIME;
      else coyoteTimer = Math.max(0, coyoteTimer - deltaTime);

      // 起跳分两段：先受理并"下蹲蓄力"，蓄力满了才真正给初速度离地。
      // 只有站在支撑面上（或刚离开边缘的土狼时间内）才受理，不会二段跳。
      if (action === 'jumping' && !jump.active) {
        jump.active = true;
        if (jump.grounded || coyoteTimer > 0) {
          jump.charging = true;
          jump.chargeTime = 0;
        } else {
          // 空中按跳：受理但不给任何东西，落地松手后自动复位
          jump.active = true;
        }
      } else if (action !== 'jumping' && !jump.charging) {
        // 蓄力中不允许被复位：否则控制层看到"还没离地"会把动作改回 running，
        // 蓄力被打断 → 这一跳凭空消失。蓄力的收尾由下面的计时逻辑负责。
        jump.active = false;
      }

      // 蓄力推进：脚保持在支撑面上，只播放下蹲姿态；到时才蹬伸离地。
      if (jump.charging) {
        // 玩家在蓄力的这几十毫秒里改按滑铲：取消这一跳，直接交给滑铲逻辑。
        if (action === 'sliding') {
          jump.charging = false;
          jump.active = false;
        } else {
          jump.chargeTime += deltaTime;
          if (jump.chargeTime >= JUMP_CROUCH.time) {
            jump.charging = false;
            // 弹簧鞋只放大初速度，重力与落地判定不变 —— 高度约 ×倍率²，滞空约 ×倍率
            jump.velocity = JUMP_VELOCITY * jumpMultiplier;
            jump.grounded = false;
            coyoteTimer = 0;
            extend = 1; // 开始蹬伸残留
          }
        }
      }

      // 蹬伸残留衰减：离地后一小段时间内仍带一点下蹲姿态，看起来是"蹬直了才飞起来"
      if (extend > 0) extend = Math.max(0, extend - deltaTime / JUMP_CROUCH.extendTime);

      if (!jump.grounded) {
        // 空中：自由落体 + 落地检测
        // 空中滑铲（俯冲）：收腿抱团 + 额外下压重力，让玩家能主动取消滞空。
        // 姿态上 targetSlide 权重会照常生效，看起来就是一团缩起来往下砸。
        jump.velocity -= GRAVITY * deltaTime;
        if (action === 'sliding') jump.velocity -= DIVE_EXTRA_GRAVITY * deltaTime;
        const nextY = feetY + jump.velocity * deltaTime;

        // A. 上升的表面从下方顶到脚底 —— 最典型的情况是"跳过一个路障，正好落在列车坡道上"。
        //    坡道随列车前进而抬升（速度 25 时约 0.34/帧），如果玩家这时还在空中，
        //    坡道会从脚下升到脚底之上，把玩家"吞"进斜面里；之后无论怎么下落都
        //    满足不了"上一帧脚底在表面之上"，最终被判成撞车侧面。
        //    物理上坡道应该把玩家托起来，所以这里只要高差不超过一级台阶就直接站上去。
        if (surface > feetY && surface - feetY <= MAX_STEP_UP) {
          feetY = surface;
          jump.velocity = 0;
          jump.grounded = true;
        } else if (jump.velocity <= 0 && nextY <= surface && feetY >= surface - LAND_TOLERANCE) {
          // B. 从上方落到表面：必须同时满足正在下降、本帧脚底穿过表面、上一帧脚底还在表面上方。
          //    第三条保证"不会从表面下方被吸上去"，也保证不会贴到列车侧面。
          feetY = surface; // 精确落在表面上，不留浮点残差
          jump.velocity = 0;
          jump.grounded = true;
        } else {
          feetY = nextY;
        }
      } else {
        // 站在支撑面上：坡道/小台阶直接跟随；落差过大说明踩空，转入下落。
        // 无上限加速下，坡道每帧抬升会超过固定 0.6。这里区分两种情况：
        //   脚底已离开地面（>0.05，正站坡道上）→ 按当前速度动态放宽跟随上限，
        //     保证高速下脚底跟得上坡面，不复发「爬坡道必死」；
        //   脚底仍在地面（≈0）→ 保持固定 0.6，车顶冲到脚下时判为撞侧面（交给碰撞系统），
        //     绝不被动态上限瞬间吸上车顶。碰撞判定本身也始终用固定 0.6。
        const onRamp = feetY > 0.05;
        const followLimit = onRamp ? rampFollowStep(speed, deltaTime) : MAX_STEP_UP;
        const diff = surface - feetY;
        if (diff > followLimit) {
          // 表面比脚底高太多 —— 这是"撞在侧面"，不获取支撑（交给碰撞系统判定）
        } else if (diff >= -MAX_STEP_DOWN) {
          feetY = surface;
        } else {
          jump.grounded = false;
          jump.velocity = 0;
        }
      }
    }

    // ---------- 3. 滑铲姿态：下沉 + 腿前伸 + 手臂后摆 + 躯干后仰 ----------
    const legAngle = SLIDE_LEG_ANGLE * pose;

    // 下沉量不能超过"脚底离地面还剩多少"，否则会穿到地面以下；
    // 前伸角度很小时反而需要略微抬起，所以这里允许 drop 为负值（最多抬几毫米，肉眼不可见）
    const maxDrop = DIMENSIONS.hipY - legReachBelowHip(legAngle, SLIDE_KNEE_ANGLE * pose);
    const drop = pose > 0 ? Math.min(SLIDE_DROP * pose, maxDrop) : 0;
    upperBody.position.y = DIMENSIONS.hipY - SLIDE_UPPER_BODY_TUCK * pose;

    leftLeg.rotation.x = -legAngle;
    rightLeg.rotation.x = -legAngle;
    leftArm.rotation.x = SLIDE_ARM_ANGLE * pose;
    rightArm.rotation.x = SLIDE_ARM_ANGLE * pose;
    torso.rotation.x = -SLIDE_TORSO_TILT * pose;
    head.rotation.x = SLIDE_TORSO_TILT * 0.5 * pose;

    // ---------- 4. 姿态权重：跑步 / 跳跃 / 滑铲 / 滑板 之间平滑过渡 ----------
    // 权重是"叠加量"的总开关：滑铲时 runWeight 归零，跑步就不会覆盖滑铲姿势
    const targetSkate =
      skateActive && action === 'running' && jump.grounded && !flying ? 1 : 0;
    const targetRun = action === 'running' && jump.grounded && !targetSkate ? 1 : 0;
    // 离地后切到跳跃姿势。刚蹬离地的这一小段（extend>0）先保留下蹲蓄力姿态，
    // 让 jump 权重随蹬伸残留衰减而升起 —— 两者此消彼长，蹲→跳连成一条曲线，
    // 而不是"深蹲姿势 + 完整跳跃姿势"叠加导致过度蜷缩。
    const targetJump = jump.grounded ? 0 : 1 - extend;
    const targetSlide = action === 'sliding' ? 1 : 0;
    // 指数逼近而不是线性插值：这样过渡速度与帧率无关，
    // 30/60/144 FPS 下同一时刻的权重完全一致。
    const weightStep = 1 - Math.exp(-RUN.weightRate * deltaTime);
    weights.run += (targetRun - weights.run) * weightStep;
    weights.jump += (targetJump - weights.jump) * weightStep;
    weights.slide += (targetSlide - weights.slide) * weightStep;
    weights.skate += (targetSkate - weights.skate) * weightStep;

    // 一旦进入跳跃/滑铲，跑步姿态立刻让位：
    // 否则过渡的这几帧里"跑步摆腿 + 滑铲前伸"会叠加，脚会扎进地面。
    // 落地/起身时 targetRun 变回 1，仍然按平滑曲线淡入，不会有突兀感。
    if (action !== 'running') weights.run = 0;

    // ---------- 5. 跑步循环：相位由时间和速度推进，加入真实步态曲线 ----------
    // 游戏世界速度增幅远大于真实跑速，步频只温和提升。
    const cadenceSpeed = Math.min(16, 12.5 + Math.max(0, speed - 14) * 0.18);
    runPhase = (runPhase + cadenceSpeed * RUN.cadenceRate * deltaTime) % (Math.PI * 2);

    const phase = runPhase;
    const runWeight = weights.run;
    // 左右腿严格反相；swingL > 0 表示左腿向前迈（rotation.x 为负 = 前）。
    const swingL = Math.sin(phase);
    const swingR = -swingL;

    // 髋：前摆略大于后摆，落地时有明确的“送髋”。
    const hipSwing = (s) => -RUN.legSwing * (s >= 0 ? 1.06 : 0.92) * s;
    const leftHip = hipSwing(swingL) * runWeight;
    const rightHip = hipSwing(swingR) * runWeight;
    leftLeg.rotation.x += leftHip;
    rightLeg.rotation.x += rightHip;
    // 只允许轻微的前后平面扭转，不做左右摇摆：躯干和双腿保持在各自车道内。
    leftLeg.rotation.y = RUN.hipTwist * swingL * runWeight;
    rightLeg.rotation.y = -RUN.hipTwist * swingL * runWeight;
    leftLeg.rotation.z = 0;
    rightLeg.rotation.z = 0;

    // 膝：大腿先摆，小腿滞后一点再收（RUN.kneeLag），形成“大腿带小腿”的节奏。
    // 滞后相位让小腿不是和大腿同时到位，避免两条腿像剪刀一样机械。
    // 后蹬结束后收小腿，向前摆至落脚位置时重新伸膝。
    const kneeLagL = Math.sin(phase - 0.85);
    const kneeLagR = Math.sin(phase + Math.PI - 0.85);
    const kneeFlex = (hipSwingValue, laggedSwing) => {
      const recovery = Math.pow(Math.max(0, -laggedSwing), 2);
      const stance = Math.max(0, hipSwingValue) * 0.10;
      return RUN.kneeMin + (RUN.kneeMax - RUN.kneeMin) * recovery + stance;
    };
    const kneeLeftRun = kneeFlex(swingL, kneeLagL) * runWeight;
    const kneeRightRun = kneeFlex(swingR, kneeLagR) * runWeight;
    // 绝对赋值（不是累加）：膝关节每帧重算，滑铲时自动归 0。
    leftKnee.rotation.x = kneeLeftRun + JUMP_POSE.knee * weights.jump + SLIDE_KNEE_ANGLE * pose;
    rightKnee.rotation.x = kneeRightRun + JUMP_POSE.knee * weights.jump + SLIDE_KNEE_ANGLE * pose;

    // 手臂与同侧腿反相。真人摆臂非对称：向前送得多、向后甩得少，
    // 所以正半周（后摆）乘 0.7，负半周（前摆）给满幅 —— 这样手主要落在身前，不会甩到头侧。
    const armSwing = (s) =>
      RUN.armSwing * (s >= 0 ? 0.7 : 1.0) * s;
    leftArm.rotation.x += armSwing(swingL) * runWeight;
    rightArm.rotation.x += armSwing(swingR) * runWeight;
    // 肘部与腰侧留出空隙，前臂轻微朝外，避免肩部转动时拳头卷进躯干。
    const armClearance = 0.10 * runWeight;
    leftArm.rotation.z = -armClearance;
    rightArm.rotation.z = armClearance;
    leftArm.rotation.y = -0.12 * runWeight;
    rightArm.rotation.y = 0.12 * runWeight;
    // 肘关节：真人跑步时肘始终"向前屈"（约 60~80°），手在身体前方/腰侧，
    // 绝不会随大臂摆到后方就反折成一根向后翘的棍子（反关节）。
    // 关键是肘角恒为负：负 rotation.x = 前臂向前折。
    //   大臂前摆（swingL<0，左臂向前）→ 肘屈得更紧（手抬到胸前）
    //   大臂后摆（swingL>0，左臂向后）→ 肘略打开（手落回腰侧），但仍向前屈
    // 再叠一点独立相位的微动，让小臂不是死死焊在大臂上。
    const elbowBase = -1.35; // 屈肘约 77°，手自然抬在腰部以上
    const elbowWave = 0.04 * Math.sin(phase + RUN.forearmPhase) * runWeight;
    const elbowLeft = elbowBase + 0.12 * swingL * runWeight + elbowWave;
    const elbowRight = elbowBase - 0.12 * swingL * runWeight - elbowWave;
    // 跳跃时双臂上摆、肘伸直（趋近 0）；滑铲/滑板保持屈曲
    leftArm.userData.elbow.rotation.x =
      elbowLeft + 1.0 * weights.jump - 0.12 * weights.skate;
    rightArm.userData.elbow.rotation.x =
      elbowRight + 1.0 * weights.jump - 0.12 * weights.skate;
    // 小臂与大臂保持同一平面（矢状面），不再左右外张/外旋。
    leftArm.userData.elbow.rotation.z = 0;
    rightArm.userData.elbow.rotation.z = 0;
    // 手腕随摆臂轻微放松，手上不是一根僵直的棍子。
    leftArm.userData.wrist.rotation.x = -0.04 * swingL * runWeight;
    rightArm.userData.wrist.rotation.x = 0.04 * swingL * runWeight;

    // ---------- 6. 跳跃姿势（同样用权重叠加，落地后自动淡出） ----------
    leftLeg.rotation.x += JUMP_POSE.leg * weights.jump;
    rightLeg.rotation.x += JUMP_POSE.leg * weights.jump;
    leftArm.rotation.x += JUMP_POSE.arm * weights.jump;
    rightArm.rotation.x += JUMP_POSE.arm * weights.jump;

    // ---------- 7. 上半身：前倾 + 反向拧转 + 头部稳定 ----------
    upperBody.rotation.x = RUN.lean * runWeight + JUMP_POSE.lean * weights.jump;
    upperBody.rotation.y = -RUN.shoulderTwist * swingL * runWeight;
    upperBody.rotation.z = 0;
    head.rotation.x += -RUN.headCounter * runWeight + 0.035 * Math.cos(2 * phase) * runWeight;
    head.rotation.y = RUN.headTwist * swingL * runWeight;
    head.rotation.z = 0;

    // ---------- 7.5 起跳蓄力 / 蹬伸残留 ----------
    // crouch 在蓄力期从 0 平滑涨到 1，离地后随 extend 从 1 平滑退回 0。
    // 蓄力阶段 action=jumping 但 grounded=true，所以上面跑步/跳跃权重都是 0，
    // 这里直接把下蹲姿态写进各关节，不会和任何姿势打架。
    const crouch = jump.charging
      ? smoothstep(Math.min(1, jump.chargeTime / JUMP_CROUCH.time))
      : smoothstep(extend);
    if (crouch > 0.0001) {
      // 双腿并拢 + 深屈膝：膝盖只在前后平面弯曲，不做左右外展成八字。
      // 两腿 rotation.z 已在第 6 步无条件归零，这里保持并拢。
      leftLeg.rotation.x += JUMP_CROUCH.leg * crouch;
      rightLeg.rotation.x += JUMP_CROUCH.leg * crouch;
      leftKnee.rotation.x += JUMP_CROUCH.knee * crouch;
      rightKnee.rotation.x += JUMP_CROUCH.knee * crouch;
      // 双臂在同一矢状面内向后下方甩蓄势，左右旋转保持 0（不外张/外旋）。
      leftArm.rotation.x += JUMP_CROUCH.arm * crouch;
      rightArm.rotation.x += JUMP_CROUCH.arm * crouch;
      leftArm.userData.elbow.rotation.x += JUMP_CROUCH.elbow * crouch;
      rightArm.userData.elbow.rotation.x += JUMP_CROUCH.elbow * crouch;
      // 上身随之下压前倾，头部反向补偿保持视线大致朝前
      upperBody.rotation.x += JUMP_CROUCH.lean * crouch;
      head.rotation.x -= JUMP_CROUCH.lean * 0.5 * crouch;
    }

    // ---------- 8. 脚踝：鞋底水平补偿 + 跑动中的抬跟 / 勾脚 ----------
    // 蹬地瞬间脚跟抬起（正角让脚尖朝下），前摆落地前脚尖回勾（负角）。
    const rollLeft = (0.28 * Math.max(0, -swingL) - 0.16 * Math.max(0, swingL)) * runWeight;
    const rollRight = (0.28 * Math.max(0, -swingR) - 0.16 * Math.max(0, swingR)) * runWeight;
    leftShoe.rotation.x = -(leftLeg.rotation.x + leftKnee.rotation.x) + rollLeft;
    rightShoe.rotation.x = -(rightLeg.rotation.x + rightKnee.rotation.x) + rollRight;

    // ---------- 8.2 二阶摆动：头发 / 围巾 / 书包 / 衣摆随步频滞后 ----------
    const bounce = Math.cos(2 * phase) * runWeight;
    ponytail.rotation.x = 0.16 * Math.sin(phase - 1.0) * runWeight;
    ponytail.rotation.z = 0.13 * Math.cos(phase - 0.6) * runWeight;
    hairBow.rotation.z = 0.05 * Math.cos(phase - 0.4) * runWeight;
    scarfTail.rotation.x = secondaryBase.scarfTailX + 0.26 * Math.sin(phase - 1.2) * runWeight;
    scarfTail.rotation.z = secondaryBase.scarfTailZ + 0.18 * Math.cos(phase - 0.8) * runWeight;
    bagGroup.rotation.x = -0.045 * Math.sin(phase - 0.7) * runWeight;
    bagGroup.rotation.z = 0.05 * Math.cos(phase - 0.5) * runWeight;
    skirt.rotation.x = 0.10 * Math.sin(phase - 0.9) * runWeight;
    skirt.rotation.z = 0.08 * Math.cos(phase - 0.6) * runWeight;
    jacketHem.rotation.x = secondaryBase.jacketHemX + 0.06 * Math.sin(phase - 0.8) * runWeight;
    oniCoat.rotation.x = 0.08 * Math.sin(phase - 1.1) * runWeight;

    // ---------- 8.5 滑板巡航姿势（权重平滑过渡，覆盖跑步/滑铲的残留姿态） ----------
    // 用绝对赋值整体覆盖：踩板时不需要跑步摆腿，只要一个稳定的侧身站姿。
    // 视觉层整体侧转 stanceYaw，与脚下滑板的朝向一起构成"侧身滑行"。
    const skateW = weights.skate;
    if (skateW > 0.001) {
      visualRoot.rotation.y = SKATE_POSE.stanceYaw * skateW;
      leftLeg.rotation.x = SKATE_POSE.legBack * skateW;
      rightLeg.rotation.x = SKATE_POSE.legFront * skateW;
      leftKnee.rotation.x = SKATE_POSE.kneeBack * skateW;
      rightKnee.rotation.x = SKATE_POSE.kneeFront * skateW;
      leftArm.rotation.x = SKATE_POSE.armDown * skateW;
      rightArm.rotation.x = SKATE_POSE.armDown * skateW;
      // 手臂侧展：负角让左臂向外（-x），右臂取正角向外（+x），都朝身体外侧张开
      leftArm.rotation.z = -SKATE_POSE.armOut * skateW;
      rightArm.rotation.z = SKATE_POSE.armOut * skateW;
      upperBody.rotation.x = SKATE_POSE.lean * skateW;
      head.rotation.x = -SKATE_POSE.headCounter * skateW;
      // 鞋底保持水平（脚踝反向补偿大腿+小腿的旋转）
      leftShoe.rotation.x = -(leftLeg.rotation.x + leftKnee.rotation.x);
      rightShoe.rotation.x = -(rightLeg.rotation.x + rightKnee.rotation.x);
    } else {
      visualRoot.rotation.y = 0;
    }
    // 脚底要踩在板面上：按当前腿部角度算出最低脚底相对 root 的高度，
    // 再把整个人抬到"脚底正好贴着板面"，避免屈膝后脚扎进板里。
    const skateFeet = Math.min(
      footBottomY(SKATE_POSE.legFront, SKATE_POSE.kneeFront),
      footBottomY(SKATE_POSE.legBack, SKATE_POSE.kneeBack)
    );
    const skateOffset = (SKATE_POSE.deckY - skateFeet) * weights.skate;

    // ---------- 9. 垂直位置 ----------
    // 脚底世界高度已经在第 2 步里由"重力积分 + 落地检测"算好了，这里只负责写回和控制视觉层。
    // 注意：视觉起伏（跑步贴地补偿）只作用于 visualRoot，绝不参与游戏高度判定。
    const leftFoot = footBottomY(leftHip, kneeLeftRun);
    const rightFoot = footBottomY(rightHip, kneeRightRun);
    const strideOffset = -Math.min(leftFoot, rightFoot) + RUN.baseLift * runWeight;

    // 蓄力深蹲时鞋会绕膝抬起（脚底脱离地面）。把 visualRoot 压下同样的高度，
    // 让蹲下的脚稳稳踩在原地 —— 否则会看到"蹲下去整个人飘起来"。
    // 只在地面蓄力/刚蹬离地时补偿；完全腾空后 strideOffset 已由 runWeight=0 归零，
    // 这里也随 crouch 归零，不影响空中姿态。
    const crouchDrop =
      crouch > 0.0001
        ? crouchFootY(JUMP_CROUCH.leg * crouch, JUMP_CROUCH.knee * crouch)
        : 0;

    root.position.y = feetY;
    const shadowHeight = feetY - surface;
    shadow.visible = shadowHeight >= -0.15 && shadowHeight < 3 && !flying;
    shadow.position.y = 0.074 - shadowHeight;
    shadow.scale.setScalar(1 + Math.max(0, shadowHeight) * 0.19);
    shadow.material.opacity = 0.78 * (1 - THREE.MathUtils.smoothstep(shadowHeight, 0, 3));
    // 跑步起伏与重心横移只作用于视觉层，不改变 root（碰撞/高度判定完全不受影响）。
    visualRoot.position.x = 0;
    visualRoot.position.y =
      -drop + skateOffset + strideOffset - crouchDrop + RUN.bounce * bounce;
    // 蒙皮模型按实际鞋底贴地，滑板时贴合当前板面高度。
    skinRunner.sync(pose, jump.grounded ? feetY + SKATE_POSE.deckY * weights.skate : undefined, runPhase, speed, deltaTime);
    runnerTrail.update(deltaTime, speed, action, flying);

    // height 是"相对当前地表的高度"，仅供调试/测试查看；游戏逻辑只认 grounded
    return { grounded: jump.grounded, height: feetY - surface };
  }

  const parts = {
    torso, head, leftArm, rightArm, leftLeg, rightLeg,
    leftKnee, rightKnee, leftShoe, rightShoe,
  };

  /**
   * 被抓捕姿势：上半身后仰 + 双臂向上乱挥 + 脸朝上。
   * 只改 visualRoot 与肢体局部旋转，不动 root，碰撞位置与世界坐标完全不受影响。
   * Game Over 后主循环不再推进，这个挣扎姿势会保持住，
   * 与追逐者的拥抱式抓捕、特写镜头合成完整的死亡演出。
   */
  function playHitFeedback() {
    visualRoot.rotation.x = -0.28; // 负角度 = 上半身向后仰（与滑铲躯干后仰同一方向约定）
    visualRoot.position.y = -0.05; // 轻微下沉
    torso.rotation.x = -0.16;
    head.rotation.x = -0.3; // 脸朝上，看着抓住自己的东西
    leftArm.rotation.x = -2.3; // 双臂甩过头顶挣扎
    rightArm.rotation.x = -2.7;
    leftArm.rotation.z = 0.35;
    rightArm.rotation.z = -0.35;
    leftLeg.rotation.x = 0.5; // 一条腿被拽离地
    rightLeg.rotation.x = -0.2;
    skinRunner.sync();
  }

  /** 复位视觉层（重开游戏时调用，避免残留受击姿势与动画相位） */
  function resetVisual() {
    runnerTrail.reset();
    shadow.visible = true;
    shadow.position.y = 0.074;
    shadow.scale.setScalar(1);
    shadow.material.opacity = 0.78;
    visualRoot.rotation.x = 0;
    visualRoot.rotation.y = 0;
    visualRoot.rotation.z = 0;
    visualRoot.position.x = 0;
    visualRoot.position.y = 0;
    upperBody.position.y = DIMENSIONS.hipY;
    upperBody.rotation.x = 0;
    upperBody.rotation.y = 0;
    upperBody.rotation.z = 0;
    // 肢体归位：避免重开后的第一帧还停在上一局的滑铲/跳跃姿势上
    torso.rotation.x = 0;
    head.rotation.x = 0;
    head.rotation.y = 0;
    head.rotation.z = 0;
    leftArm.rotation.x = 0;
    rightArm.rotation.x = 0;
    leftArm.rotation.z = 0;
    rightArm.rotation.z = 0;
    leftArm.rotation.y = 0;
    rightArm.rotation.y = 0;
    leftLeg.rotation.x = 0;
    rightLeg.rotation.x = 0;
    leftLeg.rotation.y = 0;
    rightLeg.rotation.y = 0;
    leftLeg.rotation.z = 0;
    rightLeg.rotation.z = 0;
    leftKnee.rotation.x = 0;
    rightKnee.rotation.x = 0;
    leftArm.userData.elbow.rotation.x = 0;
    rightArm.userData.elbow.rotation.x = 0;
    leftArm.userData.elbow.rotation.z = 0;
    rightArm.userData.elbow.rotation.z = 0;
    leftArm.userData.wrist.rotation.x = 0;
    rightArm.userData.wrist.rotation.x = 0;
    leftShoe.rotation.x = 0;
    rightShoe.rotation.x = 0;
    // 二阶摆动部件归位
    ponytail.rotation.x = 0;
    ponytail.rotation.z = 0;
    hairBow.rotation.z = 0;
    scarfTail.rotation.x = secondaryBase.scarfTailX;
    scarfTail.rotation.z = secondaryBase.scarfTailZ;
    bagGroup.rotation.x = 0;
    bagGroup.rotation.z = 0;
    skirt.rotation.x = 0;
    skirt.rotation.z = 0;
    jacketHem.rotation.x = secondaryBase.jacketHemX;
    oniCoat.rotation.x = 0;
    // 跑步相位与权重一并归零，避免新一局从上一局的半空中动作开始
    runPhase = 0;
    weights.run = 0;
    weights.jump = 0;
    weights.slide = 0;
    weights.skate = 0;
    // 竖直运动状态归零：回到地面起跑
    feetY = 0;
    jump.velocity = 0;
    jump.grounded = true;
    jump.active = false;
    jump.charging = false;
    jump.chargeTime = 0;
    extend = 0;
    // 道具光效不能跨局残留
    shieldBubble.visible = false;
    magnetRing.visible = false;
    springRing.visible = false;
    jetpackGroup.visible = false;
    skateGroup.visible = false;
    // 换道动画状态一并归位：否则死在换道途中重开，laneMove 闭包跨局残留
    // （settled=false + 旧 fromX），新一局角色会从旧车道瞬移滑回，
    // 且逻辑车道与碰撞盒的 X 在开场短暂不一致。
    laneMove.fromX = root.position.x;
    laneMove.targetX = root.position.x;
    laneMove.elapsed = 0;
    laneMove.settled = true;
    skinRunner.sync();
  }

  /**
   * 同步道具的视觉反馈。由 main.js 每帧根据剩余时间调用。
   * @param {{magnet:boolean, shield:boolean, spring:boolean, jetpack:boolean, skate:boolean}} active
   */
  function setPowerupVisuals(active) {
    shieldBubble.visible = Boolean(active.shield);
    magnetRing.visible = Boolean(active.magnet);
    springRing.visible = Boolean(active.spring);
    jetpackGroup.visible = Boolean(active.jetpack);
    skateGroup.visible = Boolean(active.skate);
  }

  return {
    root, // 游戏实体：只负责世界位置（X 换道、Y 跳跃）
    visualRoot, // 视觉层：人物外观与姿态都挂在这里，未来 GLB 模型也加到这里
    parts, // 供后续动画（跑步摆臂、迈腿等）直接引用
    // 模型网格尺寸（描述"长什么样"）
    dimensions: { ...DIMENSIONS, laneWidth: LANE_WIDTH },
    // 碰撞尺寸（描述"占多大地方"），与网格尺寸分离，见文件顶部的 COLLISION_SIZE
    collision: { ...COLLISION_SIZE },
    update,
    isGrounded: () => jump.grounded,
    // 蓄力期间脚还踩在地上，但动作状态必须保持 jumping，不能被控制层当成"已落地"复位
    isJumpCharging: () => jump.charging,
    playHitFeedback,
    resetVisual,
    setPowerupVisuals,
    setSkin,
    getSkin: () => activeSkin,
    /**
     * 显示/隐藏当前程序化模型（未来接 GLB 时先隐藏它，再往 visualRoot 里加模型）。
     * 只切换可见性，不删除节点，随时可以回退。
     */
    setProceduralVisible(visible) {
      characterModel.character.visible = visible;
    },
  };
}
