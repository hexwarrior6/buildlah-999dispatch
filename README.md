# What’s Your Emergency?

*A Voice-Controlled Emergency Dispatcher Simulator*

《紧急求助，请讲》是一款单人应急调度模拟游戏。首版地图限定新加坡。玩家手动接听来电，通过交谈核实地点和现场情况，再经无线电指派有限的车组。编剧定义案件事实，NPC 依据角色知识回答，模拟规则决定行车、资源占用和结局。

## 当前可运行版本

桌面浏览器里的脚本训练班次用于验证模块接线。新加坡内容包包含六个虚构案件和八支车组，默认班次按固定顺序接入其中三案。接听第一通 995 来电，询问地点，再向消防车 F-06 和救护车 M-03 下达派遣。用 **Advance 10s** 推进模拟时间，观察车辆位置和后续来电。**Save shift** 在当前浏览器保存进度，刷新后使用 **Load shift** 继续。**End shift** 结算已出现的案件。

训练功能无需账号、API 密钥或外部地图服务。**Check mic** 只在点击时申请输入权限，检查完成即释放设备。第一案的实时接线和选项对话位于右侧 Core Channel，见文末。街景和跨班次成长属于后续开发范围。

## 本地运行

在仓库根目录使用 Node.js 22.12 或更新版本及 npm。

```sh
npm ci
npm run dev
```

值班台位于 <http://localhost:5173>。调试语音服务契约时，在第二个终端运行 `npm run gateway`。服务监听 `127.0.0.1:5174`，Vite 将 `/api/voice` 转发到该服务。默认训练可独立运行。构建用 `npm run build`，静态产物在 `dist/`。

## 技术栈

| 范围 | 技术选型 | 选择依据 |
|---|---|---|
| 值班台 | React 19、TypeScript 严格模式、Vite 7 | DOM 面板承载来电、笔录、车队和键盘操作；地图模块单独加载 |
| 规则引擎 | 纯 TypeScript、显式模拟时钟、有种子的案件生成器 | 同一内容版本与命令序列可重现班次，测试可一次跨过多个模拟时间点 |
| 地理呈现 | MapLibre GL JS 6、本地 GeoJSON | 新加坡底图、地图镜头与标记独立于调度规则；地图故障时仍可操作车队 |
| 交互与语音 | 浏览器 MediaDevices、脚本适配器；在线版采用 ElevenLabs Agents | 当前可检查麦克风、运行脚本对话；在线版由服务端签发短期凭据，浏览器直连语音服务 |
| 校验与存储 | Zod 4、IndexedDB、idb-keyval | 校验外部动作与存档版本；通过单次事务写入训练存档 |
| 云端（已选定，待接入） | Supabase Auth、Edge Functions、PostgreSQL | 登录与云档归属由 Auth 管理；函数负责语音授权与计量；数据库保存跨设备进度与结算 |
| 验证 | Vitest、Playwright | 分别验证规则、接口与构建后在浏览器中的真实操作 |

依赖版本由 `package-lock.json` 锁定。React + Vite 静态客户端承载单人模拟，IndexedDB 是本机存档。生产语音网关部署为 Supabase Edge Function；现有 Node.js 网关用于本地契约测试。云存档在手动保存、交班和换设备恢复时同步。桌面商店封装待首发渠道确定后评估。

## 模块与代码入口

初次浏览仓库时，可从[仓库目录指南](docs/project-structure.md)查看目录树，再按具体任务找到源码与测试。

[交互式游戏模块图](docs/game-modules.html)可在本地浏览器打开，切换查看游戏模块、案件生命周期和值班台布局。

| 模块 | 职责与扩展位置 |
|---|---|
| [内容包](src/content/singapore.ts) | 编写案件真相、来电者知识、可披露线索、单位编制和班次排程。新增案件在此注册，启动时校验引用、坐标、时间和资源需求 |
| [模拟内核](src/simulation/index.ts) | 唯一持有班次状态，处理来电、时间边界、资源占用与结案。内部按状态转换、抽取案件、车队移动和评分分文件 |
| [班次会话](src/session/shift.ts) | 装配内容与引擎，为值班台提供命令、玩家快照和结算。记录已接受的命令，用于存档与回放 |
| [指令契约](src/session/commands.ts) | 定义接听、披露事实、派遣、撤回、推进时间和交班。新增动作需同时定义输入校验、规则实现与回放测试 |
| [NPC 对话](src/npc/conversation.ts) | 构造来电者与车组各自可知的信息。训练适配器使用编剧预设话题；实时语义适配器可通过同一接口接收原话、返回候选动作 |
| [通话频道](src/communication/channel.ts) | 绑定案件、收件人及当前对话回合。检查角色可执行的动作；切换频道或挂起后，过期回调失效 |
| [音频输入](src/audio/microphone.ts) | 申请麦克风、设置采集约束、释放输入轨道。后续采集流在此接入实时传输 |
| [语音网关](server/voice.mjs) | 提供模式查询与短期会话签发接口。默认进入脚本模式，申请实时凭据返回 503。生产实现沿用该职责，在 Edge Function 内接入 ElevenLabs、身份校验、限流及成本上限 |
| [地图](src/map/SectorMap.tsx) | 将模拟坐标投影为经纬度，绘制离线地图、车辆和已知事件。车辆沿本地街道路网行驶；地图路线、行车进度及到场时间使用同一条路径，侧视车标随地图缩放 |
| [持久化](src/platform/saves.ts) | 将训练班次存入本地单槽 IndexedDB。恢复时验证格式、规则、内容版本，再在新引擎回放；失败时保留当前班次 |
| [值班台](src/app/DispatchDesk.tsx) | 管理玩家选择、通话操作、地图、存取档和复盘。界面通过会话接口读写游戏 |
| [验证](tests) | 固定案件回归、NPC 知识隔离、迟到回调、语音网关、存档回放和完整浏览器流程 |

### 一次派车怎样生效

```mermaid
flowchart LR
  Script[新加坡剧本] --> Engine[模拟内核]
  UI[值班台] --> Session[班次会话]
  Session --> Actor[NPC 角色上下文]
  Actor --> Adapter[对话适配器]
  Adapter --> Turn[当前频道与回合校验]
  Turn --> Cmd[指令契约]
  Session --> Cmd
  Cmd --> Engine
  Engine --> View[玩家可见快照与结算]
  View --> UI
  Cmd -->|执行成功| Log[班次命令日志]
  Log --> DB[IndexedDB]
  DB -->|校验并回放| Session
```

地图和 UI 读取玩家可见快照。AI 可以提出派车请求，车辆是否可用、目的地是否已知，以及派遣能否生效，由模拟内核判定。修改规则或默认案件数据时，先判断是否影响旧日志的重放结果，再决定保留旧解释器、迁移或提升存档版本。

## 验证命令

```sh
npm run typecheck
npm test
npm run build
npm run test:e2e
```

浏览器测试会构建生产包并在本地 5183 端口临时预览。默认使用 Playwright Chromium，已有系统 Chrome 的环境可以运行 `CHROME_CHANNEL=chrome npm run test:e2e`。首次配置 Playwright Chromium 可用 `npx playwright install chromium`。

## 制作与发行规划

[游戏制作计划](docs/production.md)定义玩法、任务生产和发行验收。[详细架构](docs/architecture.md)记录完整切片的设计目标，包括道路寻路、在线语音、自动时钟和快照迁移。[视觉与素材](assets/README.md)收录界面基准及可用原图。[地图数据说明](public/maps/NOTICE.md)记录底图来源与署名。

## 第一案语音演示

运行 `npm run dev`，打开 <http://localhost:5173/>。第一案在原调度台右侧 **Core Channel** 默认使用 **Live voice**。点击 **Answer call** 并允许使用麦克风，来电者先开口。接线时直接说话即可；切到 **Radio** 后使用 **Talk** 录制无线电命令，再按一次发送。现场、笔录、车队和存档共用原班次。点击 Hold、切换频道或离开班次都会关闭当前接线麦克风。

**Dialogue choices** 可用点选方式完成同一案件。询问地点、烟情和伤情后切换到 Radio，可查询状态、派出双车，或随派遣转达已核实的伤情。无语音配置时默认使用选项。麦克风被拒绝时可重新连接或切换到选项。

实时语音使用本机 `.env.local` 中的 `ELEVENLABS_API_KEY`、`ELEVENLABS_AGENT_ID` 和可选的 `ELEVENLABS_CALLER_BRANCH_ID`。网关签发短期会话地址，浏览器通过 WebSocket 双向传输音频，同时显示字幕，并通过角色工具记录已披露事实。实时通话和无线电服务使用账户额度。

| 演示动作 | 可以怎么说 | 值班台反馈 |
|---|---|---|
| 接听 995 | 等来电者说完开场 | 出现通话字幕 |
| 核实现场 | “Which entrance should our crews meet you at?” 然后问 “Is anybody hurt?” | 地图确认入口，笔录记录伤情 |
| 切到 Radio | “Are you on scene already?” | 车组报告待命 |
| 下令 | “Send both crews to the east lobby. One neighbour is struggling to breathe.” | 两车回读、出动并到场，结案记录显示是否转达伤情 |
