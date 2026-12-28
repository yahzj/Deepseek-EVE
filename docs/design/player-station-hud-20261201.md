# 空间站页 HUD 与信息层级优化

> 状态：待船长观感验收。2026-12-01，零号 `dsh/c01-save-transaction`。
> 船长原话：「仅限空间站内容」「你补齐缺失的工具和技能（如果拥有这个技能会更好的话），然后开始工作，工作范围按你列出的」。
> 接手依据：`docs/design/player-station-hud-handoff-20261201.md`。本卡只记本批实施与验证，不代表布局已获观感批准、已合入或已部署。

## 一、范围与不做

- 范围：仅第二阶段空间站页的 HUD、信息层级与操作布局；改动集中在 `apps/desktop/src/renderer/src/features/stations/` 六个 TSX、`playerStation.css`，以及 `tools/player-station-game/smoke.cjs` 的断言与临时探针。
- 不做：全局顶栏、底部导航、日志栏、方向系统、生成物 CSS；经济数值、材料、科研、成长、人口规模、船锁、存档格式（v32 / 最低 v31）；调试门禁与正式入口；轮盘交互、六页签功能、写操作链路；未提交内容的提交、合入、推送、部署；个人存档。
- 新增/改写玩家文案按 `whale-copy` 先审。本批**未新增任何中文或英文文案**：页头读数、警戒状态、施工计数全部复用既有稳定 id（`ui.playerStation.supply` / `demand` / `engineersAvailable` / `projects`、`ui.playerStationGame.warning.*` / `residentSummary`）。舰员待办缺少可用的「待回复」正向短句，故页签 `aria-label` 仅以「页签名 · 数量」表述，未擅自造句。

## 二、依据

- 工具补齐：`ui-ux-pro-max` 原未接入，已装到用户级技能目录 `C:\Users\ya\.workbuddy\skills\ui-ux-pro-max`（GitHub 直连失败，改用镜像克隆成功，v2.15.0）。
- 按其 `search.py --domain ux` 定向查询采用的准则：**Color Only**（信息不得只靠颜色，需图标/文字）、**Contextual Live Badge Updates**（计数变化用一条带上下文的原子状态消息，不把每个标记做成竞争 live 区域）、**Compact Label Overflow**（标记不换行、不悬停独占）。「dashboard glanceable metrics」一次无命中，已如实记未用该依据；「collapsible section disclosure」仅命中 Active State / Smooth Scroll，与本批折叠无关，未引用。
- 知识库参考：`.wiki/references/designing-interfaces-tidwell.md`（`confidence: verified`）的 Dashboard、Center Stage、渐进呈现、前注意力变量与视觉层级。
- 同域实现与正式运行视图是取数唯一来源：`runtime.view().power`、`developmentView().availableEngineers`、`warningView().online`、`crewView().teams[].pending`、`populationView()`；近域返航信号由 `playerStationArrivals()` 单点取数，安全页与页头共用，不另写规则。

## 三、实施（A–E）

| 项 | 改动 | 文件 |
|---|---|---|
| A | 页头在主体建成后另起一行显示「供电 / 用电 / 可用工程师 / 近域警戒」四项读数；用电超载、警戒离线用 amber + 文字，不只靠颜色。未建成时该行显示既有主体状态 | `PlayerStationGamePage.tsx` |
| B | 六页签 `data-badge` + CSS `::after` 显示施工数、待回复通讯数、警戒离线「!」；计数不进入 `textContent`，`aria-label` 带上下文，不新增 live 区域 | 同上、`playerStation.css` |
| C | 建成后运输区与回收材料默认折叠为 `<details>`（玩家可展开，在途运输在 summary 保留进度条）；未建成时仍默认展开 | 同上、`PlayerStationPanel.tsx` |
| D | 生产三面板（精炼/采矿/制造）统一「运行列表在前、派工表单在后」；人口页来源船回收条移到人口面板之后 | `PlayerStationRefiningPanel.tsx`、`PlayerStationMiningPanel.tsx`、`PlayerStationGameOperations.tsx`、`PlayerStationGamePage.tsx` |
| E | 区块标题 `font-size: inherit` → `--wui-fs-md`（12px→14px），嵌套 h4 保持原尺寸；新增 HUD / 折叠 / 标记样式全部限 `playerStation.css` | `playerStation.css` |

## 四、验证

- `npm run tier` → **T1（自动判定）**；`npm run verify` 通过（typecheck / content:check / l10n:check / ui:rot-check / boot:check 五条）。本轮 `tsx` 未出现 `ENOMEM`。
- 重构建：`node node_modules/vite/bin/vite.js build --config tools/player-station-game/vite.config.ts --emptyOutDir=false`。沙箱批量删除保护拦截了默认清空输出目录（92 个旧文件 > 阈值 50），故用 `--emptyOutDir=false` 保留旧静态资源、覆盖新入口；未绕过保护删文件。
- `node tools/player-station-game/generate.cjs` 重生成合成档；`node tools/player-station-game/smoke.cjs` 通过：**28 组 / 56 张截图，异常、console.error、几何失败均为 0**。报告 `tools/_ui-artifacts/player-station-game-smoke-1796139808112/report.json`。
- 冒烟新增断言（保留全部原业务断言）：页头四项读数标签、六页签 `textContent` 不被标记污染、建成后运输区默认折叠、舰员页签待回复计数与真实状态一致、回复后标记随真实命令清除。
- 前后对照：基线 `player-station-game-smoke-1796105349817/classic-1366-construction.png` 页头仅站名+居民、运输表单占首屏；新版同档 `player-station-game-smoke-1796139808112/classic-1366-construction.png` 页头多一行状态读数、运输区收成 summary。`classic-1366-crew-pending.png` 可见舰员页签琥珀色「1」标记与完整二择。
- 手动方向：手动档只在参赛包生效，按 `web/vite.toy.config.ts` 另构建到 `tools/_ui-artifacts/player-station-game-toy-dist`；临时探针 `tools/player-station-game/_toy-orientation-probe.cjs` 覆盖 classic/modern × 1366/390 × 手动横屏/竖屏共 **8 组通过、8 张截图**。报告 `player-station-game-toy-orientation-1796139784423/report.json`。

## 五、未决与全局发现（不越域修改）

- 参赛包 modern × 390 × 手动竖屏（不旋转）存在**全局底导** `.app-nav-side` 横向溢出（`rootScroll 558 > rootWidth 390`，溢出元素为 `app-nav-side`、`app-nav-group is-right`、`app-nav-icon`）。空间站二级面板本身 `panelScrollWidth == panelWidth`、后代溢出 0、末端控件可达。该发现位于全局外壳、不属于本批空间站域，也不由本批改动引入，已在探针报告 `globalFindings` 留档，**未修改**；如要处理须船长另行授权跨域。
- 本批未跑集中整库回归；浏览器几何与断言不等于船长观感验收。候选布局、长期内容缺口与截图主观感受均未写成已批准结论。
- 交接卡所列上一会话未提交改动全部保留；本卡不授予提交、合入、推送或部署权限。
