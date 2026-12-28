# 地铁跑酷软件设计说明书

_文档 SR-DES · 1.1 · 游戏构建 8fec722 · 配套 [需求规格](../requirements/requirements.md)_

---

## 📋 系统组成

浏览器单进程运行。页面入口只提供挂载点，[主程序](../../src/main.js)创建状态和各管理器并连接回调。规则以数值计算为主，场景层负责模型、位置和对象池。UI 通过回调发出请求，不自行计算分数或碰撞。

| 模块 | 输入与输出 | 实现入口 |
| --- | --- | --- |
| 输入与控制 R02–03 | 键盘、触摸 → 动作请求 → 目标车道和姿态 | [inputManager](../../src/input/inputManager.js)、[playerControl](../../src/core/playerControl.js) |
| 赛道与障碍 R04 | 世界里程 → 区间计划、封道和活动障碍 | [trackManager](../../src/scene/trackManager.js)、[obstacleManager](../../src/scene/obstacleManager.js) |
| 地表与碰撞 R04 | 模型实际位置、碰撞尺寸 → 支撑高度和首个命中 | [surfaceSystem](../../src/core/surfaceSystem.js)、[collisionSystem](../../src/core/collisionSystem.js) |
| 单局规则 R05–07 | 时间、距离、拾取 → 道具、分数与难度 | [powerupSystem](../../src/core/powerupSystem.js)、[scoreSystem](../../src/core/scoreSystem.js)、[difficulty](../../src/core/difficulty.js) |
| 外观与世界 R09–10 | 角色编号、经过时间、位置 → 骨架、天气与场景 | [player](../../src/scene/player.js)、[environmentManager](../../src/scene/environmentManager.js) |
| 交互与存储 R01、R08、R11 | 页面事件与结算结果 → 菜单、HUD、本地记录 | [UI](../../src/ui/index.js)、[bestScore](../../src/core/bestScore.js)、[skins](../../src/core/skins.js) |

## 🔄 单局状态与时序

| 当前状态 | 事件 | 转移及副作用 |
| --- | --- | --- |
| ready | 开始奔跑 | startGame 载入对应最高分，重置管理器，进入 running |
| running | 暂停或页面隐藏 | paused，停止世界和镜头推进 |
| paused | 继续、重开或返回 | 恢复 running、初始化新局或返回 ready，不将放弃当作死亡 |
| running | 撞击 | 短保护时跳过；否则消耗护盾或滑板并清场；无保护转 gameover |
| gameover | 重开或换难度 | 同模式重新运行或返回 ready |

一帧先算速度和距离增量，再刷新计分倍率、赛道与道具计时。场景更新障碍和角色实际位置，随后拾取道具、金币并刷新 HUD，最后处理碰撞。这样同帧捡到的护盾可以挡下当帧撞击。结束时先设状态再持久化；延迟显示结算前复查状态。追逐者参与演出，不是额外死亡判据。

## ⚙️ 空间、规则与取舍

玩家位于 z=0，前方为正 z。屏幕左、中、右车道 x 分别为 3、0、−3。换道目标不代替实际碰撞位置。普通障碍用三轴区间重叠，纵向合并上一帧和当前帧位置以免高速穿透；列车共用地表函数，车顶高 2.2，半长 6.5，坡长 8。车头能否进入取决于前坡开关。

[通行分析](../../src/core/passability.js)将封墙和无前坡列车视为阻断，其他障碍允许通过动作解决。截面有路不等于不同玩家都有足够的换道反应时间。轨道按里程、环境按时间独立推进：12 段各 24 米的轨道与 10 段各 32 米的景观分别循环，主题计划让隧道与路旁景物协调。

四区域时长依次为 55、65、55、70 秒，每区最后 9 秒混合，权重过半时切主区域。[雪夜编排](../../src/scene/snowSequence.js)在 24 个模板之间改变次序，地标和自然留白交替，模板缓存后克隆。场景用固定数量的分块换取可控的几何开销。

## 🔍 隧道判定修订

1.0 版同时存在两类 front/rear：列车布局中的布尔开关和足迹中的数值坐标。1.1 版由 canAddTrains 直接将原始开关转换为 rampFront、rampRear；足迹仅用于空间重叠。通过把转换放进规则模块，可以不启动渲染器就复测。

若三道阻断区间交集非空，其左端必为某段的起点或检查范围的左端。生成守卫只看候选范围端点和范围内所有障碍起点。诊断接口 analyzeTunnel 在此基础上保留等距采样用于展示，按坐标排序去重并拒绝非正步长。设活动障碍数 n，单个候选最坏要查 O(n) 个点，每点扫描三道，最坏耗时 O(n²)，临时空间 O(n)。该判断发生在生成时，不逐帧扫描整条隧道。

## 💾 数据与接口

[共享状态](../../src/core/gameState.js)记录本局距离、速度、动作、目标和实际车道、道具秒数、连击与分数。重开时还需调用计分器 reset 清掉上次累计距离游标。金币分和距离分按产生时的倍率累加，分别向下取整后相加。例如无里程加成时连续十枚为 9×10 + 15 = 105 分。

| 存储键 | 结构与容错 |
| --- | --- |
| subwayRunnerBestScore_normal / _hell | 非负整数文本；普通兼容旧无后缀键，非法值回退 0 |
| subwayRunnerSkinProgressV1 | JSON：totalDistance、bestDistance、hellDistance、selectedSkinId。读入校验里程及角色权限 |
| subwayRunnerOnboarded | 字符串 1 表示已看过；无法读取时跳过强制引导 |

[构建配置](../../vite.config.js)使用 Vite。网站版按 URL 加载模型；单文件模式内联模型及脚本样式。运行时资源见 [real](../../src/assets/real) 和 [portraits](../../src/assets/portraits)。没有远端数据库，客户端数据只能作为本机娱乐记录。
