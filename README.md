# 地铁跑酷 · SubwayRunner

_浏览器单人三车道跑酷游戏｜产品 0.0.1 · 验收文档 1.1_

---

## 🚀 快速开始

解压完整目录，双击[地铁跑酷.html](地铁跑酷.html)，用支持 WebGL 2 的 Chrome 打开。首次完成或跳过引导，选普通或地狱，再点“开始奔跑”。普通模式可以先试着在中间车道直跑，观察金币、道具和隧道。无需登录或先装 Node.js。

| 操作 | 键盘 | 触屏 |
| --- | --- | --- |
| 换道 | A / D 或 ← / → | 左右滑 |
| 跳跃 | W、↑ 或空格 | 上滑或轻点 |
| 滑铲、空中俯冲 | S 或 ↓ | 下滑 |
| 暂停、继续 | P 或 Esc | 右上角暂停、继续奔跑 |

## 📚 验收导航

先看[可打印验收手册](验收手册.html)。以下源文档可在 Git 中分别查看修订记录。

| 验收重点 | 材料 |
| --- | --- |
| 需求与操作边界 | [软件需求规格说明书](docs/requirements/requirements.md) |
| 模块、接口与数据流 | [软件设计说明书](docs/design/design.md) |
| 自动化、缺陷复测和桌面截图 | [测试计划与结果](docs/testing/report.md) |
| 与 Agent 的多轮沟通 | [协作记录与设计迭代](docs/development/dialogue.md) |
| 分支、提交及文档修订 | [版本记录](CHANGELOG.md) |

## ⚙️ 源码运行

建议 Node.js 22.12+，实测 26.13.1。第一次安装需要能访问锁文件所列的 npm 源。Windows 若限制 PowerShell 脚本，可用 npm.cmd 替代 npm。

```sh
npm ci
npm run dev
```

浏览器访问终端显示的本机地址。开发入口 index.html 不能代替离线版双击打开。

| 命令 | 用途 |
| --- | --- |
| npm test | 规则、生成器与雪景几何测试 |
| npm run build | 网站部署目录 dist，需通过 HTTP 访问 |
| npm run build:single | 输出 dist-single/index.html |
| npm run docs | 从 Markdown 重建根目录验收手册并检查相对链接 |
| npm run verify | 执行测试、两种构建和离线资源校验 |

修改游戏后，先执行 verify，通过后在 PowerShell 中用 `Copy-Item -LiteralPath dist-single/index.html -Destination 地铁跑酷.html -Force` 更新交付副本。文档修订后另执行 docs。

## 📦 工程结构与排查

- src/main.js：入口、生命周期与事件协调
- src/core：规则、存档、难度与配置，参数见 [constants.js](src/core/constants.js)
- src/input、src/ui：设备输入、菜单、引导和 HUD
- src/scene、src/assets：三维场景、模型、立绘和背景
- public/audio：可选音频说明；tests、scripts：测试与构建辅助
- docs：规格、设计、测试、协作和实测截图

启动白屏时，先核对打开的是根目录中文文件而非开发入口，再检查浏览器 WebGL 2 支持。存档按浏览器环境隔离；换浏览器、移动离线文件或禁用本地存储可能看不到旧进度。暂停菜单的无敌开关只用于检查场景，成绩演示请保持关闭。

## 🔄 查看 Git 历史

普通 ZIP 没有 .git。若使用交付包，在解压后的项目根目录执行下面命令。它从随包的 bundle 恢复到新的 history-copy 目录，不会覆盖原目录。

```sh
git clone -b codex/acceptance SubwayRunner.bundle history-copy
git -C history-copy branch -a
git -C history-copy log --graph --decorate --oneline --all
git -C history-copy diff 6dbd9af 947cd49 -- docs/requirements docs/design docs/testing/report.md
```

若已在原仓库，请直接使用 `git log --graph --decorate --oneline --all`。验收分支是 codex/acceptance，master 保留早期原型。
