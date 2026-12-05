# 仓库目录指南

## 从仓库根目录看

```text
whats-your-emergency/
├── README.md              启动方式、技术栈与模块入口
├── docs/                  制作计划、架构和模块图解
├── assets/
│   ├── references/        网页样板、指挥中心概念图，供视觉对照
│   └── artwork/           车辆、事件与驻点的制作原图
├── public/maps/           游戏直接加载的新加坡底图及数据署名
├── src/                   值班台、模拟规则和客户端存档
├── server/                本地语音网关
├── tests/                 规则、会话、音频、网关与浏览器测试
├── index.html             浏览器入口，加载 src/app/main.tsx
├── package.json           依赖和开发、测试、构建命令
├── package-lock.json      可复现安装使用的依赖版本
├── vite.config.ts         开发端口、语音 API 代理等 Vite 配置
├── tsconfig.json          TypeScript 类型检查配置
└── playwright.config.ts   浏览器测试使用的浏览器、地址和启动命令
```

看界面应该做成什么样，打开[调度台参考样板](../assets/references/dispatch.html)。找可裁切的车辆和图标，查[素材索引](../assets/README.md)。核对实际地理数据与署名，查[地图数据说明](../public/maps/NOTICE.md)。

## 一通电话会经过哪些源码目录

```text
src/
├── content/         编剧写下的案件、来电者知道的事实、车队和班次排程
├── app/             玩家操作的值班台、React 入口与样式
├── session/         创建班次，接收操作指令，记录可重放的操作
├── npc/             组装角色知识，调用对话适配器生成候选回复或动作
├── communication/   绑定通话对象和回合，处理频道切换与过期回复
├── audio/           按需申请麦克风，结束时释放音轨
├── simulation/      推进时钟、处理案件与车队、计算结案和评分
├── map/             将模拟坐标转换为经纬度，在地图上绘制可见状态
└── platform/        将训练班次写入浏览器 IndexedDB，并读取存档
```

以大巴窑火警为例，案件的地点、现场需求和来电者能透露的线索写在 [singapore.ts](../src/content/singapore.ts)。玩家在 [DispatchDesk.tsx](../src/app/DispatchDesk.tsx) 按下接听，[shift.ts](../src/session/shift.ts) 将指令交给当前班次。询问地点时，[conversation.ts](../src/npc/conversation.ts) 根据角色知识作答，[channel.ts](../src/communication/channel.ts) 检查这条回复是否仍属于当前通话。训练版用预设问题完成这一步。

地点被确认后，模拟引擎可以接受派车指令。[SectorMap.tsx](../src/map/SectorMap.tsx) 读取班次快照并绘制车组位置。保存时，会话层准备版本、种子和操作记录，[saves.ts](../src/platform/saves.ts) 负责写入设备。

## 事件引擎内部

```text
src/simulation/
├── index.ts                创建引擎，协调时钟、案件、车队与结算
├── config.ts               校验案件、车组、排程和评分配置
├── incident-generator.ts   选择指定或随机剧本，为本次案件分配编号
├── state-machine.ts        检查案件状态转换及接听、暂挂等操作
├── dispatch.ts             计算车辆行程、当前位置、到场与释放
├── scoring.ts              计算响应时间、资源匹配、事实收集等评分
├── types.ts                定义案件、单位、角色知识和玩家可见快照
└── result.ts               统一表示操作成功或失败
```

改动落在哪一层，可以用三个问题判断：

- **只改这宗火警需要几辆车？** 改 content 里的案件定义。
- **改所有车辆的行驶或撤回规则？** 从 [dispatch.ts](../src/simulation/dispatch.ts) 入手，并用[引擎回归测试](../tests/engine.test.ts)验证位置与耗时。
- **只改车在地图上的颜色或标签？** 看 [SectorMap.tsx](../src/map/SectorMap.tsx) 和[值班台样式](../src/app/desk.css)。

## 服务端、测试与本地生成目录

[server/index.mjs](../server/index.mjs) 启动本地 HTTP 服务，[server/voice.mjs](../server/voice.mjs) 处理语音模式查询和会话凭据接口。规划中的 Supabase 生产后端及其数据职责见[技术架构](architecture.md)。

[tests/](../tests) 下按模块命名测试。[session.test.ts](../tests/session.test.ts) 检查跨模块行为，包括迟到的通话回复与存档回放；[browser/shift.e2e.ts](../tests/browser/shift.e2e.ts) 从玩家视角操作接听、派车、存档恢复和交班。

本地还会看到三个工具生成的目录：`node_modules/` 是 npm 安装的依赖，`dist/` 是 Vite 构建出的发行文件，`test-results/` 是浏览器测试的运行输出。修改游戏功能从源码入手，重新执行对应命令即可生成这些文件。

想看模块如何连接，打开[交互式游戏模块图](game-modules.html)；想看各阶段计划，读[游戏制作计划](production.md)。
