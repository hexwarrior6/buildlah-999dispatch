# 视觉参考与游戏素材

| 参考 | 用途 |
|---|---|
| [驻点、警情、标志与全部操作图标一览](references/dispatch-art-board.png) | 用普通图片查看器打开，按显示用途浏览。 |
| [调度台原型](references/dispatch.html) | 网页主要视觉基准。中央地图、左侧单位详情与车队、右侧事件与城市概览。原型引用 Google Fonts，离线查看时字形可能不同。 |
| [新加坡指挥中心概念图](references/新加坡999紧急调度指挥中心.png) | 对照新加坡岛轮廓、道路层次、发光路线与警情标记。实际路网和坐标由地图模块提供。 |
| [车辆视角与尺寸测试图](references/vehicle-recognition-sheet.png) | 在调度台深色底上并排检查七种车辆的侧面、96 px 详情、48 px 列表和 32 px 地图效果。各车按展示位缩放。 |

调度台原型由 Claude Code 制作，新加坡概念图由 Gemini 生成。两份参考保留原始品牌和示例数据。正式页面使用项目名 What’s Your Emergency?。

## 车辆

[可直接使用的素材](../public/art)随 Vite 构建发布。所有游戏用 WebP 统一使用 640 × 640 透明画布，等比居中导出。制作原图是多对象图集，保留各自的原始分辨率。每种车有三张图。以交警摩托为例，地图使用 `/art/traffic_police-map.webp`。

| 文件名 | 尺寸 | 用法 |
|---|---|---|
| `{type}-map.webp` | 640 × 640 | 俯视，车头朝上。地图显示 24–48 px，以中心为锚点按航向旋转。 |
| `{type}-portrait.webp` | 640 × 640 | 三分之四前视，车头朝左下。车队列表显示 48 px；选中单位卡可显示 96–160 px。 |
| `{type}-side.webp` | 640 × 640 | 正侧面，车头朝左。图像上下留白。横向展示位可按非透明轮廓取景，各车型均等比显示。 |

| type | 车型 | 识别特征 |
|---|---|---|
| `police` | 巡逻警车 | 白底、深蓝车头、红蓝斜纹 |
| `traffic_police` | 交警摩托 | 风挡、双侧尾箱和白蓝整流罩 |
| `ambulance` | 救护车 | 白色高顶厢体、橙蓝横纹 |
| `fire` | 常规泵浦消防车 | 双轴、封闭器材舱、车顶水带 |
| `red_rhino` | 轻型消防车 | 短车身、开放座舱和外露卷管 |
| `rescue` | 重型救援车 | 三轴、黄色横带、后置折臂 |
| `aerial_ladder` | 云梯消防车 | 贯穿车顶的银色长梯与前端救援篮 |

前六个标识与[新加坡内容包](../src/content/singapore.ts)的单位类型一致。云梯消防车是车库扩展素材。车辆外观是游戏化设计。主屏小比例尺下，消防车型辅以呼号或选中标签。

**制作原图**均在 [artwork](artwork)。基础三车使用[透明俯视图](artwork/vehicle-top-down-transparent.png)、[透明肖像](artwork/vehicle-portraits-transparent.png)和[透明侧面图](artwork/vehicle-side-profiles.png)导出。另四种车的原画每张从左到右排列俯视、侧面、三分之四视图，分别为[交警摩托](artwork/traffic-police-motorcycle-views.png)、[轻型消防车](artwork/light-fire-tender-views.png)、[重型救援车](artwork/heavy-rescue-truck-views.png)和[云梯车](artwork/aerial-ladder-truck-views.png)。

## 驻点与警情

| 文件名 | 尺寸 | 用法 |
|---|---|---|
| `{service}-station-badge.webp` | 640 × 640 | 概览地图的驻点徽章，显示 24–40 px。[矢量母版](artwork/map-markers.svg) |
| `{service}-station.webp` | 640 × 640 | 放大地图或详情卡中的建筑，显示 48–128 px。[建筑原稿](artwork/station-buildings.png) |
| `incident-{kind}.webp` | 640 × 640 | 案件队列和地图警情标记，显示 24–40 px。[矢量母版](artwork/map-markers.svg) |

驻点 `service` 包含 `police`、`fire`、`ambulance`。警情 `kind` 包含 `fire`、`traffic`、`medical`、`assault`、`suspicious`、`rescue`、`hazard`、`crime`、`public-safety`、`unknown`。玩家只问出地点时可先用 `unknown`，确认类别后再切换。内容包中的 `traffic_accident` 使用 `traffic`，`public_safety` 使用 `public-safety`。入室案件使用 `crime`。

旧项目的[车辆俯视](references/vehicle-sprites-top-down.png)、[肖像](references/vehicle-portraits-three-quarter.jpg)、[警情圆章](references/incident-marker-assets.jpg)和[驻点徽章](references/station-marker-assets.jpg)是带背景的风格参考。游戏使用上面列出的透明素材。

## 界面图标与标志

[操作图标集](../public/art/dispatch-icons.svg)打开即可浏览 37 个 24 × 24 的 SVG 符号。26 个沿用原型图形，11 个补足通话、地图朝向与街景入口等操作。按钮通过 CSS 的 `color` 控制主色，并使用可读的操作名称。例如：

```html
<button aria-label="Answer call">
  <svg width="24" height="24" aria-hidden="true">
    <use href="/art/dispatch-icons.svg#answer-call"></use>
  </svg>
</button>
```

| 场景 | 符号 ID |
|---|---|
| 接线与无线电 | `answer-call`、`end-call`、`hold-call`、`mic`、`mic-off`、`radio`、`captions`、`broadcast` |
| 地图与派遣 | `dispatch`、`reassign`、`reroute`、`follow`、`waypoint`、`layers`、`zoom-in`、`zoom-out`、`north`、`street-view` |
| 导航与筛选 | `dispatch-desk`、`units`、`intel`、`report`、`search`、`filter`、`next`、`expand`、`cancel` |
| 单位与状态 | `police`、`fire`、`medical`、`incident`、`warning`、`partly-cloudy`、`rain` |
| 班次播放 | `play`、`pause`、`fast-forward` |

[游戏标志候选](../public/art/dispatch-mark.svg)用电话听筒的负形构成游戏名末尾的问号，以橙红色点作识别色，可与游戏名并排测试。地图路线、警情脉冲和单位选中框由界面实时绘制。

## 当前覆盖范围

调度主屏具备车队、驻点、六类剧本警情、通话操作和[新加坡地图数据](../public/maps/NOTICE.md)。街景已有入口图标，实景照片与覆盖点位尚待选定。生涯与局站管理的升级插画、发行封面仍待对应阶段制作。
