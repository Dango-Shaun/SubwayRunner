import * as THREE from 'three';
import { COLORS, CAMERA_FOV, CAMERA_POSITION, CAMERA_LOOK_AT } from '../core/constants.js';

/**
 * 场景基础设施：只负责渲染器、场景、相机、灯光和窗口自适应。
 * 这里不包含任何游戏规则。
 */
export function createSceneManager(container) {
  // ---------- 渲染器 ----------
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2)); // 高分屏下限制像素比，保证帧率
  renderer.setSize(window.innerWidth, window.innerHeight);
  container.appendChild(renderer.domElement);

  // ---------- 场景 ----------
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(COLORS.sky);
  // 远处淡入天空色，让循环接缝处不会出现生硬的断层
  scene.fog = new THREE.Fog(COLORS.sky, 40, 260);

  // 渐变天空：一个包住整个场景的大球，内表面按高度插值顶点色。
  // 纯色背景 + 雾虽然能跑，但画面上部一大片死板的纯蓝显得很"简陋"。
  // 这里用 BackSide + fog:false + 最先渲染，等价于一张不会穿帮的天空贴图，
  // 且中段颜色故意取 COLORS.sky，与雾色一致，远景物体淡入时不会有接缝。
  const SKY_RADIUS = 500;
  const skyGeometry = new THREE.SphereGeometry(SKY_RADIUS, 24, 16);
  const skyPositions = skyGeometry.attributes.position;
  const skyColors = new Float32Array(skyPositions.count * 3);
  const skyTop = new THREE.Color(0x4a94d8);
  const skyMid = new THREE.Color(COLORS.sky);
  const skyBottom = new THREE.Color(0xdceef8);
  const tmpColor = new THREE.Color();
  for (let i = 0; i < skyPositions.count; i++) {
    const h = skyPositions.getY(i) / SKY_RADIUS; // -1（下）.. 1（上）
    // 相机俯角约 10°，画面顶部只对应到 h≈0.3，所以系数要陡（×2.0），
    // 否则可见范围内的渐变几乎看不出来，天空还是一整片纯蓝。
    if (h >= 0) tmpColor.copy(skyMid).lerp(skyTop, Math.min(1, h * 2.0));
    else tmpColor.copy(skyMid).lerp(skyBottom, Math.min(1, -h * 1.8));
    skyColors[i * 3] = tmpColor.r;
    skyColors[i * 3 + 1] = tmpColor.g;
    skyColors[i * 3 + 2] = tmpColor.b;
  }
  skyGeometry.setAttribute('color', new THREE.BufferAttribute(skyColors, 3));
  const skyDome = new THREE.Mesh(
    skyGeometry,
    new THREE.MeshBasicMaterial({
      vertexColors: true,
      side: THREE.BackSide,
      fog: false,
      depthWrite: false,
    })
  );
  skyDome.name = 'sky-gradient';
  skyDome.renderOrder = -1000; // 先画天空，后续所有不透明物体自然覆盖
  scene.add(skyDome);

  // ---------- 相机 ----------
  const camera = new THREE.PerspectiveCamera(
    CAMERA_FOV,
    window.innerWidth / window.innerHeight,
    0.1,
    1000
  );
  camera.position.set(...CAMERA_POSITION);
  const lookTarget = new THREE.Vector3(...CAMERA_LOOK_AT);
  camera.lookAt(lookTarget);

  // ---------- 死亡特写镜头 ----------
  // 平时相机纹丝不动（跑酷需要稳定参照系）；抓捕演出时把镜头拉到玩家侧前方
  // 的近景，看着追逐者从背后按住玩家。结束后留在原地做手持式微晃，
  // 重开/回菜单时由 resetCamera() 精确归位。
  const homePosition = camera.position.clone();
  const homeLook = lookTarget.clone();
  let captureShot = null; // null = 相机在常规机位
  let flightLift = 0; // 当前插值后的抬升量（喷气背包飞行时相机跟着往上抬）
  let flightLiftTarget = 0;
  // 隧道封中间道时，相机要横向避让到玩家所在通道，否则会被 9.62m 高的封墙整个埋住
  // （相机固定 x=0、y=6.2，正好在中间道墙体内）。null = 不避让，用常规机位。
  let laneFollowX = null;
  // 常规机位的"镜头跟随"：玩家换道时镜头跟着大幅平移（对齐地铁跑酷正版手感），
  // 人物几乎被带到画面居中，换道的位移感明显。
  let playerX = 0;
  // 跟随比例 1.0：镜头完全跟着玩家横向移动，人物始终居中——换道时整条世界横移，
  // 这正是正版地铁跑酷的手感（人物固定居中、背景在动），跟随感最明显。
  const CAMERA_X_FOLLOW = 1.0;
  // 跟随速率 20/s（指数逼近）：约 0.1s 内贴合玩家实时位置，几乎没有额外延迟。
  // 玩家换道动画本身 0.3s 的平滑已经够柔，镜头不再叠加滞后，否则会有"追不上"的拖沓感。
  const CAMERA_X_SPEED = 20;

  /**
   * 喷气背包飞行高度变化时调用：相机跟着抬高一部分，
   * 否则角色飞到 5.2m 后会在地平线附近缩成一个小点。
   * @param {number} lift 玩家脚底离地高度（0 表示落地）
   */
  function setFlightLift(lift) {
    flightLiftTarget = Math.max(0, lift);
  }

  /**
   * 隧道封路视野避让：只在中道被封的隧道内调用。
   * 让相机横向平滑跟随玩家所在的安全通道，避免被封墙埋住导致整屏是墙。
   * @param {number|null} x 目标 X（玩家实时 X）；null 表示回到常规中央机位
   */
  function setLaneFollow(x) {
    laneFollowX = x;
  }

  /**
   * 常规机位的镜头软跟随：每帧传入玩家实时 X（换道动画中本身就是平滑值）。
   * 镜头目标 = 基准机位 + 玩家X × 1.0；封中道隧道的全量避让优先级更高。
   * @param {number} x 玩家当前世界 X
   */
  function setPlayerX(x) {
    playerX = x;
  }

  /**
   * 播放抓捕特写：0.9 秒内从常规机位飞到玩家侧后方的低机位近景。
   * 机位取在背后偏右 2.4m / 后 5m / 高 2.1m，形成"背后四分之三"视角：
   * 前景是追逐者的黑色轮廓与红眼，中景是被它整个罩住的玩家，
   * 既看得清谁抓住了谁，又保留了跑酷游戏里的车道方向感。
   * @param {number} playerX 玩家所在车道 X，镜头取景中心跟着车道偏移
   */
  function playCaptureShot(playerX) {
    captureShot = {
      elapsed: 0,
      duration: 0.9,
      fromPos: camera.position.clone(),
      toPos: new THREE.Vector3(playerX * 0.5 + 3.6, 2.0, -2.9),
      fromLook: lookTarget.clone(),
      toLook: new THREE.Vector3(playerX * 0.5 + 0.1, 1.45, -0.3),
    };
  }

  /** 每帧推进相机（主循环始终调用；没有演出时只处理飞行抬升） */
  function updateCamera(deltaTime) {
    if (!captureShot) {
      // 横向目标：封中间道隧道的全量避让优先；平时走"软跟随"
      // （跟玩家 X 的 100%，人物始终居中）。视线的 x 同步平移同样的量，保持"平行向前看"。
      const targetX = laneFollowX === null
        ? homePosition.x + playerX * CAMERA_X_FOLLOW
        : laneFollowX;
      if (Math.abs(camera.position.x - targetX) > 0.001) {
        const speed = laneFollowX === null ? CAMERA_X_SPEED : 4; // 避让慢一点更稳
        const stepX = (targetX - camera.position.x) * Math.min(1, speed * deltaTime);
        camera.position.x += stepX;
        lookTarget.x += stepX; // 视线跟着镜头平移，相对方向不变
      }

      // 飞行抬升：只抬 55% 的高度、视线抬 75%，既跟得住又不让跑道消失
      if (Math.abs(flightLift - flightLiftTarget) > 0.001) {
        flightLift += (flightLiftTarget - flightLift) * Math.min(1, 5 * deltaTime);
      }
      camera.position.y = homePosition.y + flightLift * 0.55;
      lookTarget.y = homeLook.y + flightLift * 0.75;
      camera.lookAt(lookTarget);
      return;
    }
    captureShot.elapsed += deltaTime;
    const shot = captureShot;
    const t = Math.min(1, shot.elapsed / shot.duration);
    const eased = t * t * (3 - 2 * t);
    camera.position.lerpVectors(shot.fromPos, shot.toPos, eased);
    lookTarget.lerpVectors(shot.fromLook, shot.toLook, eased);
    if (t >= 1) {
      // 到位后的手持感：几个不同频率的正弦叠加，像纪录片记者在抖
      const time = shot.elapsed;
      camera.position.x = shot.toPos.x + Math.sin(time * 2.3) * 0.05 + Math.sin(time * 5.1) * 0.02;
      camera.position.y = shot.toPos.y + Math.sin(time * 3.1) * 0.04;
      lookTarget.x = shot.toLook.x + Math.sin(time * 1.7) * 0.05;
      lookTarget.y = shot.toLook.y + Math.sin(time * 2.9) * 0.03;
    }
    camera.lookAt(lookTarget);
  }

  /** 重开或回菜单：相机回到常规机位 */
  function resetCamera() {
    captureShot = null;
    flightLift = 0;
    flightLiftTarget = 0;
    laneFollowX = null; // 重开回到中央机位，不残留上一局的避让偏移
    playerX = 0; // 软跟随基准也归零（新一局玩家从中间道起跑）
    camera.position.copy(homePosition);
    lookTarget.copy(homeLook);
    camera.lookAt(lookTarget);
  }

  // ---------- 灯光（卡通风格：环境光 + 半球天光 + 一盏平行光，不使用阴影） ----------
  // 半球光给"朝上的面偏天空白、朝下的面偏冷灰"的差异，车厢与建筑才有体积感；
  // 只用 AmbientLight 会把所有面照成同一个亮度，正是之前画面发平的原因之一。
  scene.add(new THREE.AmbientLight(0xffffff, 0.45));
  scene.add(new THREE.HemisphereLight(0xffffff, 0x8ba9bd, 0.5));
  // 方向光放在 -Z 侧：相机沿 +Z 观察，物体朝相机的 -Z 面才会被照亮。
  // 原来放在 (5,10,5)，等于所有正面都处在背光里，建筑看起来就是一块暗砖。
  const directionalLight = new THREE.DirectionalLight(0xfff6e8, 0.85);
  directionalLight.position.set(6, 12, -5);
  scene.add(directionalLight);

  // ---------- 地面（静止的大平面，用来衬托流动的跑道） ----------
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(600, 1200),
    new THREE.MeshLambertMaterial({ color: COLORS.ground })
  );
  ground.rotation.x = -Math.PI / 2; // 平面默认竖直，旋转后平铺在地面上
  ground.position.set(0, -0.2, 200);
  scene.add(ground);

  // ---------- 窗口尺寸自适应 ----------
  function handleResize() {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  }
  window.addEventListener('resize', handleResize);

  return {
    scene,
    camera,
    renderer,
    playCaptureShot,
    updateCamera,
    resetCamera,
    setFlightLift,
    setLaneFollow,
    setPlayerX,
    render() {
      renderer.render(scene, camera);
    },
  };
}
