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
  POWERUP,
} from '../core/constants.js';

/**
 * 玩家模型（低模卡通风格，纯基础几何体组合）。
 *
 * 尺寸依据：跑道单条宽度 LANE_WIDTH = 3，人物身高约 1.73，肩宽约 0.9，
 * 约为一条跑道的三分之一，既能在屏幕下方中央看清，也不会挡住大半条路。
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

// ---------- 人体尺寸（单位：世界单位） ----------
const DIMENSIONS = {
  totalHeight: 1.73, // 脚底到头顶
  torsoWidth: 0.56,
  torsoHeight: 0.6,
  torsoDepth: 0.3,
  torsoCenterY: 1.02, // 躯干中心高度：0.72（髋）~ 1.32（颈）
  hipY: 0.72, // 髋关节高度 = 腿长 + 鞋高
  shoulderY: 1.26, // 肩关节高度
  shoulderX: 0.42, // 肩关节到中轴的水平距离（比臂半宽多留 0.06 间隙，避免手臂与躯干贴在一起）
  hipX: 0.145, // 髋关节到中轴的水平距离
  headRadius: 0.21,
  headCenterY: 1.5,
  armLength: 0.5,
  legLength: 0.62,
  shoeHeight: 0.12,
  shoeDepth: 0.36,
};

// ---------- 碰撞尺寸（游戏判定用，与人物网格尺寸无关） ----------
// 未来接 GLB 时网格会换，但游戏判定不能跟着变，所以单独定义。
// 数值取自当前程序化角色的实际占地范围：
//   站姿网格宽 1.010（含外张的手臂）、深 0.445、高 1.723
//   判定宽度取 0.70（介于躯干 0.56 与含手臂 1.01 之间），深度留 0.05 余量
const COLLISION_SIZE = {
  width: 0.7, // 判定宽度（X）
  height: 1.72, // 站立判定高度（Y）
  depth: 0.5, // 判定深度（Z）
};

// ---------- 膝关节 ----------
const KNEE_Y = DIMENSIONS.legLength / 2; // 膝关节到大腿根部的距离 = 0.31
// 膝关节到鞋底的距离（鞋水平时）：髋高 - 膝高 = 0.41
const KNEE_TO_SOLE = DIMENSIONS.hipY - KNEE_Y;

// ---------- 跑步动画参数 ----------
const RUN = {
  cadenceRate: 0.6, // 相位速度 = 速度 × 该系数；速度 14 时完整周期约 0.375s（比之前快 33%）
  maxCadenceSpeed: 20, // 步频上限：速度再高也不会让腿抖成一片
  legSwing: 0.46, // 髋关节前后摆幅（弧度，约 26°）
  kneeMin: 0.12, // 最小屈膝：并腿时也保留一点弯度，避免"直棍腿"
  kneeMax: 1.25, // 后摆时的最大屈膝（约 72°），形成明显的收腿动作
  armSwing: 0.58, // 手臂摆幅（弧度，约 33°）
  lean: 0.15, // 上半身前倾角（约 8.6°）
  headCounter: 0.08, // 头部反向仰角，保持视线水平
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

// ---------- 换道手感 ----------
const LEAN_MAX = 0.12; // 换道过程中身体的侧倾幅度（弧度，约 7°）

// ---------- 滑铲姿态 ----------
const SLIDE_DROP = 0.46; // 身体下沉量（髋部高度 0.72 -> 0.26）
const SLIDE_LEG_ANGLE = 1.35; // 双腿向前伸展的角度（弧度，约 77°）
const SLIDE_ARM_ANGLE = 0.6; // 手臂向后摆的幅度
const SLIDE_TORSO_TILT = 0.2; // 躯干后仰角度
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
export function createPlayer() {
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

  let visualClock = 0;

  // 上半身：枢轴放在髋部（y = 0.72）。
  // 躯干、头、双臂都挂在这里，所以"整体前倾"时三者一起刚性倾斜，
  // 不会出现"斜着的躯干顶着一个直立的头"。
  // 子节点都按"相对髋部"的局部坐标摆放，世界坐标与改造前完全一致。
  const upperBody = new THREE.Group();
  upperBody.name = 'player-upper-body';
  upperBody.position.y = DIMENSIONS.hipY;
  visualRoot.add(upperBody);

  // ---------- 共用材质（同一部件类型复用同一份，避免重复创建） ----------
  const skinMaterial = new THREE.MeshLambertMaterial({ color: COLORS.skin });
  const hairMaterial = new THREE.MeshLambertMaterial({ color: COLORS.hair });
  const shirtMaterial = new THREE.MeshLambertMaterial({ color: COLORS.shirt });
  const pantsMaterial = new THREE.MeshLambertMaterial({ color: COLORS.pants });
  const shoeMaterial = new THREE.MeshLambertMaterial({ color: COLORS.shoes });

  // ---------- 共用几何体（左右对称部件复用同一份几何体） ----------
  const torsoGeometry = new THREE.BoxGeometry(
    DIMENSIONS.torsoWidth,
    DIMENSIONS.torsoHeight,
    DIMENSIONS.torsoDepth
  );
  const headGeometry = new THREE.SphereGeometry(DIMENSIONS.headRadius, 16, 12);
  // 头发：只取球体上半部分（thetaLength 控制"戴帽子"的范围）
  const hairGeometry = new THREE.SphereGeometry(
    DIMENSIONS.headRadius + 0.005,
    16,
    12,
    0,
    Math.PI * 2,
    0,
    Math.PI * 0.55
  );
  const armGeometry = new THREE.BoxGeometry(0.16, DIMENSIONS.armLength, 0.18);
  const handGeometry = new THREE.SphereGeometry(0.085, 10, 8);
  const legSegmentGeometry = new THREE.BoxGeometry(0.22, KNEE_Y, 0.24);
  const shoeGeometry = new THREE.BoxGeometry(0.24, DIMENSIONS.shoeHeight, DIMENSIONS.shoeDepth);

  // ---------- 躯干 ----------
  const torso = new THREE.Mesh(torsoGeometry, shirtMaterial);
  torso.position.y = DIMENSIONS.torsoCenterY - DIMENSIONS.hipY; // 相对髋部：1.02 - 0.72 = 0.30
  upperBody.add(torso);

  // ---------- 头部（头部 Group 的原点放在脖颈处，方便以后做点头/低头动作） ----------
  const headY = DIMENSIONS.torsoCenterY + DIMENSIONS.torsoHeight / 2; // 1.32
  const head = new THREE.Group();
  head.position.y = headY - DIMENSIONS.hipY; // 相对髋部：0.60

  const headMesh = new THREE.Mesh(headGeometry, skinMaterial);
  headMesh.position.y = DIMENSIONS.headCenterY - headY; // 局部偏移，使球心位于 1.50
  head.add(headMesh);

  const hair = new THREE.Mesh(hairGeometry, hairMaterial);
  hair.position.y = DIMENSIONS.headCenterY - headY + 0.008; // 略高一点，覆盖头顶
  head.add(hair);
  upperBody.add(head);

  /**
   * 创建一条手臂：Group 原点在肩关节（相对髋部定位），网格向下偏移半个臂长，
   * 这样旋转 Group 就是绕肩膀摆动。
   */
  function createArm(side) {
    const arm = new THREE.Group();
    arm.position.set(side * DIMENSIONS.shoulderX, DIMENSIONS.shoulderY - DIMENSIONS.hipY, 0);

    const sleeve = new THREE.Mesh(armGeometry, shirtMaterial);
    sleeve.position.y = -DIMENSIONS.armLength / 2;
    arm.add(sleeve);

    const hand = new THREE.Mesh(handGeometry, skinMaterial);
    hand.position.y = -DIMENSIONS.armLength - 0.03;
    arm.add(hand);

    return arm;
  }

  /**
   * 创建一条腿：髋关节(Group) → 大腿(Mesh) → 膝关节(Group) → 小腿(Mesh) + 鞋。
   * 膝关节枢轴在大腿末端，弯折时小腿和鞋一起向后抬，形成真正的屈膝跑姿。
   * 站立时世界坐标与拆分前完全一致（大腿 0.41~0.72、小腿 0.10~0.41、鞋 0~0.12）。
   */
  function createLeg(side) {
    const leg = new THREE.Group();
    leg.position.set(side * DIMENSIONS.hipX, DIMENSIONS.hipY, 0);

    // 大腿：占腿长的一半
    const thigh = new THREE.Mesh(legSegmentGeometry, pantsMaterial);
    thigh.position.y = -KNEE_Y / 2;
    leg.add(thigh);

    // 膝关节：原点在大腿末端
    const knee = new THREE.Group();
    knee.position.y = -KNEE_Y;
    leg.add(knee);

    // 小腿：从膝关节继续向下
    const shin = new THREE.Mesh(legSegmentGeometry, pantsMaterial);
    shin.position.y = -KNEE_Y / 2;
    knee.add(shin);

    const shoe = new THREE.Mesh(shoeGeometry, shoeMaterial);
    // 相对膝关节：-(髋高 - 膝关节高度 - 鞋高/2)
    shoe.position.set(0, -(DIMENSIONS.hipY - KNEE_Y - DIMENSIONS.shoeHeight / 2), 0.05);
    knee.add(shoe);

    leg.userData.knee = knee;
    leg.userData.shoe = shoe;

    return leg;
  }

  // side = -1 为左侧（-X），+1 为右侧（+X）
  const leftArm = createArm(-1);
  const rightArm = createArm(1);
  const leftLeg = createLeg(-1);
  const rightLeg = createLeg(1);
  upperBody.add(leftArm, rightArm); // 手臂跟随上半身一起倾斜
  visualRoot.add(leftLeg, rightLeg); // 双腿不跟随上半身前倾

  // 膝关节与鞋的引用（跑步动画直接操作）
  const leftKnee = leftLeg.userData.knee;
  const rightKnee = rightLeg.userData.knee;
  const leftShoe = leftLeg.userData.shoe;
  const rightShoe = rightLeg.userData.shoe;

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
    active: false, // 本次跳跃是否已经给过初速度（防止同一跳每帧重复起跳）
  };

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

  // 落地判定容差：脚底允许比表面略低一点仍算"从上方踩到了它"
  // （列车坡道在高速移动时一帧能抬升 0.24，留一点余量避免偶发穿模）
  const LAND_TOLERANCE = 0.06;

  /**
   * 脚底高度解析式：给定髋角与膝角，算出脚底的世界 y（身体不额外升降时）。
   *
   * 鞋底在运行时被反向旋转成水平，所以脚底位置只由两段腿的竖直投影决定：
   *   脚底 = 髋高 - 大腿长·cos(髋) - (膝到鞋底)·cos(髋+膝)
   * 站立时 (0, 0) 代入恰好为 0，与拆分前的世界坐标一致。
   */
  function footBottomY(hipAngle, kneeAngle) {
    return (
      DIMENSIONS.hipY -
      KNEE_Y * Math.cos(hipAngle) -
      KNEE_TO_SOLE * Math.cos(hipAngle + kneeAngle)
    );
  }

  const smoothstep = (t) => t * t * (3 - 2 * t);

  /**
   * 腿（含鞋子）在髋关节坐标系里、随前伸角度变化时"低于髋部多少"。
   * 鞋子不是质点，鞋跟向后伸出 0.13、鞋尖向前伸出 0.23，
   * 前伸旋转时鞋跟会往下扎，所以必须按最深的角点计算，否则会穿到地面以下。
   */
  function legReachBelowHip(angle) {
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    // 两个关键角点：[y, z]，rotation.x 为 -angle 时的 y' = y·cosθ + z·sinθ
    const corners = [
      [-DIMENSIONS.hipY, -0.13], // 鞋跟底部
      [-DIMENSIONS.hipY, 0.23], // 鞋尖底部
    ];
    let lowest = 0;
    for (const [y, z] of corners) {
      lowest = Math.min(lowest, y * cos + z * sin);
    }
    return -lowest; // 正数：最低点低于髋部的距离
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

      // 起跳：只有站在支撑面上（或刚离开边缘）才给初速度。
      // 走下边缘后处于空中时再按跳跃，只要还在土狼时间内仍然算数（不会二段跳）。
      if (action === 'jumping' && !jump.active) {
        jump.active = true;
        if (jump.grounded || coyoteTimer > 0) {
          // 弹簧鞋只放大初速度，重力与落地判定不变 —— 高度约 ×倍率²，滞空约 ×倍率
          jump.velocity = JUMP_VELOCITY * jumpMultiplier;
          jump.grounded = false;
          coyoteTimer = 0;
        }
      } else if (action !== 'jumping') {
        jump.active = false;
      }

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
        // 站在支撑面上：坡道/小台阶直接跟随；落差过大说明踩空，转入下落
        const diff = surface - feetY;
        if (diff > MAX_STEP_UP) {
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
    const maxDrop = DIMENSIONS.hipY - legReachBelowHip(legAngle);
    const drop = pose > 0 ? Math.min(SLIDE_DROP * pose, maxDrop) : 0;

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
    // 只要离地就切到跳跃姿势：既包含主动起跳，也包含"走下边缘"的自由下落
    const targetJump = jump.grounded ? 0 : 1;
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

    // ---------- 5. 跑步循环：相位由"时间 × 速度"推进，与帧率无关 ----------
    const cadenceSpeed = Math.min(Math.max(speed, 0), RUN.maxCadenceSpeed);
    runPhase = (runPhase + cadenceSpeed * RUN.cadenceRate * deltaTime) % (Math.PI * 2);

    const swing = Math.sin(runPhase);
    const runWeight = weights.run;
    const armSwing = RUN.armSwing * swing;

    // 髋：左右反相
    const leftHip = -RUN.legSwing * swing * runWeight;
    const rightHip = RUN.legSwing * swing * runWeight;
    leftLeg.rotation.x += leftHip;
    rightLeg.rotation.x += rightHip;

    // 膝：腿往后摆时明显屈膝收腿（小腿向上折），前摆时接近伸直。
    // 这是"像跑步"而不是"像走路"的关键：走路膝盖几乎不弯。
    const kneeLeftRun =
      (RUN.kneeMin + (RUN.kneeMax - RUN.kneeMin) * Math.max(0, -swing)) * runWeight;
    const kneeRightRun =
      (RUN.kneeMin + (RUN.kneeMax - RUN.kneeMin) * Math.max(0, swing)) * runWeight;
    // 绝对赋值（不是累加）：膝关节每帧重算，滑铲时自动归 0，保持原来"直腿前伸"的姿势
    leftKnee.rotation.x = kneeLeftRun + JUMP_POSE.knee * weights.jump;
    rightKnee.rotation.x = kneeRightRun + JUMP_POSE.knee * weights.jump;

    // 手臂与同侧腿反相
    leftArm.rotation.x += armSwing * runWeight;
    rightArm.rotation.x += -armSwing * runWeight;

    // ---------- 6. 跳跃姿势（同样用权重叠加，落地后自动淡出） ----------
    leftLeg.rotation.x += JUMP_POSE.leg * weights.jump;
    rightLeg.rotation.x += JUMP_POSE.leg * weights.jump;
    leftArm.rotation.x += JUMP_POSE.arm * weights.jump;
    rightArm.rotation.x += JUMP_POSE.arm * weights.jump;

    // ---------- 7. 上半身前倾（跑步时自然前压，头部反向仰起保持视线） ----------
    upperBody.rotation.x = RUN.lean * runWeight + JUMP_POSE.lean * weights.jump;
    head.rotation.x += -RUN.headCounter * runWeight;

    // ---------- 8. 鞋底保持水平 ----------
    // 鞋挂在膝关节下，会跟着大腿+小腿一起转；
    // 反向旋转 (髋+膝) 让鞋底始终与地面平行，脚落地才自然（也便于下面算贴地）。
    leftShoe.rotation.x = -(leftHip + kneeLeftRun);
    rightShoe.rotation.x = -(rightHip + kneeRightRun);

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
      leftShoe.rotation.x = -(SKATE_POSE.legBack + SKATE_POSE.kneeBack) * skateW;
      rightShoe.rotation.x = -(SKATE_POSE.legFront + SKATE_POSE.kneeFront) * skateW;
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

    root.position.y = feetY;
    visualRoot.position.y = -drop + skateOffset + strideOffset;

    // height 是"相对当前地表的高度"，仅供调试/测试查看；游戏逻辑只认 grounded
    return { grounded: jump.grounded, height: feetY - surface };
  }

  const parts = { torso, head, leftArm, rightArm, leftLeg, rightLeg, leftKnee, rightKnee };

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
  }

  /** 复位视觉层（重开游戏时调用，避免残留受击姿势与动画相位） */
  function resetVisual() {
    visualRoot.rotation.x = 0;
    visualRoot.rotation.y = 0;
    visualRoot.rotation.z = 0;
    visualRoot.position.y = 0;
    upperBody.rotation.x = 0;
    // 肢体归位：避免重开后的第一帧还停在上一局的滑铲/跳跃姿势上
    torso.rotation.x = 0;
    head.rotation.x = 0;
    leftArm.rotation.x = 0;
    rightArm.rotation.x = 0;
    leftArm.rotation.z = 0;
    rightArm.rotation.z = 0;
    leftLeg.rotation.x = 0;
    rightLeg.rotation.x = 0;
    leftKnee.rotation.x = 0;
    rightKnee.rotation.x = 0;
    leftShoe.rotation.x = 0;
    rightShoe.rotation.x = 0;
    // 跑步相位与权重一并归零，避免新一局从上一局的半空中动作开始
    runPhase = 0;
    weights.run = 0;
    weights.jump = 0;
    weights.slide = 0;
    // 竖直运动状态归零：回到地面起跑
    feetY = 0;
    jump.velocity = 0;
    jump.grounded = true;
    jump.active = false;
    // 道具光效不能跨局残留
    shieldBubble.visible = false;
    magnetRing.visible = false;
    springRing.visible = false;
    jetpackGroup.visible = false;
    skateGroup.visible = false;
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
    playHitFeedback,
    resetVisual,
    setPowerupVisuals,
    /**
     * 显示/隐藏当前程序化模型（未来接 GLB 时先隐藏它，再往 visualRoot 里加模型）。
     * 只切换可见性，不删除节点，随时可以回退。
     */
    setProceduralVisible(visible) {
      for (const part of Object.values(parts)) part.visible = visible;
    },
  };
}
