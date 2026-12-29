# 文档索引（非归档文档）

> **本表由 `npm run docs:index`（`tools/docs-index.ts`）自动生成，禁止手改**——改文档后重跑即刷新。
> **只读**：生成器不改任何既有文档，只覆写本文件；`--check` 模式只校验不写。
>
> **怎么用**：① 按任务找入口看 **`docs/catalog.md`（文档目录 · 指路）**；
> ② 设计与工作文档须核对状态及当前实现；日期、被引数和已实现标记不授予实施权限。
> ③ 没有船长明确查阅要求，禁止阅读、检索或自动载入旧记录，也不得绕查Git历史。
> 本工具在遍历前跳过全部archive目录，不读取或收录其正文，不扫描全仓源码。
>
> **口径**：标题 = 文档一级标题 · 状态 = 头部 `状态：…` 归一成 5 类 · 日期 = 文件名里的 `YYYYMMDD`（没有就留空）·
> 被引 = 其他非归档文档提到本篇文件名的次数；零引用只提示导航缺口，不决定有效性。

## 统计

- 非归档文档 **478** 份（docs下排除archive目录及本索引，另含根AGENTS.md）· 合计 **6378** KB · **67794** 行
- 状态分布：**未标注** 242 · **已确认/已实现** 152 · **进行中** 48 · **待裁定** 35 · **历史留档** 1
- 孤儿文档（0 引用）**181** 份 · 状态未标注 **242** 份
- 一、常用文档（按任务查阅）：**11** 份
- 七、评审与体检（review）：**6** 份
- 三、设计与工作文档（需核实状态）：**449** 份
- 二、其它（docs 根目录）：**3** 份
- 五、专题：战斗数据（design/battle-data）：**1** 份
- 八、测试档说明（test-saves）：**2** 份
- 六、专题：舰船美术（design/ship-battle-art）：**6** 份

## 一、常用文档（按任务查阅） —— 11 份

| 文档 | 标题 | 状态 | 日期 | 体量 | 被引（文档） |
|---|---|---|---|---|---|
| `AGENTS.md` | AGENTS.md — 大鲸鱼-深空放置 · 仓库级 AI 工作约定 | 未标注 | — | 13 KB / 134 行 | 58 |
| `docs/architecture.md` | 架构文档 | 未标注 | — | 10 KB / 101 行 | 32 |
| `docs/catalog.md` | 文档目录 | 未标注 | — | 15 KB / 86 行 | 14 |
| `docs/content-workbench.md` | 内容工作台 | 未标注 | — | 2 KB / 35 行 | 2 |
| `docs/data-editor.md` | 大鲸鱼数据编辑器 | 未标注 | — | 4 KB / 45 行 | 7 |
| `docs/data-map.md` | 数据速查页 | 未标注 | — | 3 KB / 38 行 | 5 |
| `docs/development-conventions.md` | 开发约定 | 未标注 | — | 28 KB / 176 行 | 29 |
| `docs/glossary-en.md` | 英文术语与专名译名表（English Glossary & Naming Table） | 未标注（现行译名表） | — | 46 KB / 810 行 | 18 |
| `docs/glossary.md` | 术语词典 | 未标注 | — | 33 KB / 246 行 | 67 |
| `docs/roadmap.md` | 当前待办与实施边界 | 未标注 | — | 13 KB / 83 行 | 66 |
| `docs/single-source.md` | 单点索引（谁有权算、谁只能读） | 未标注 | — | 50 KB / 338 行 | 22 |

## 七、评审与体检（review） —— 6 份

| 文档 | 标题 | 状态 | 日期 | 体量 | 被引（文档） |
|---|---|---|---|---|---|
| `docs/review/acceptance-20261105.md` | 待验收项批量验收台账 · 2026-11-05 | 未标注（已生效） | 2026-11-05 | 15 KB / 110 行 | 0 |
| `docs/review/arch-guard-baseline-20260927.md` | 架构护栏首轮基线：存量重复实现与越层直读清单（2026-09-27 · 三号 verify） | 待裁定（待船长裁决） | 2026-09-27 | 16 KB / 133 行 | 3 |
| `docs/review/pending-decisions-20260910.md` | 待船长裁决清单（2026-09-10 · 二号整理，供逐条审核） | 未标注 | 2026-09-10 | 29 KB / 374 行 | 2 |
| `docs/review/econ-activity-rates-20260905.md` | 各活动赚钱速率体检（2026-09-05，二号应船长要求产出） | 未标注 | 2026-09-05 | 6 KB / 71 行 | 0 |
| `docs/review/hull-p2-preview-20260905.md` | 承伤持久化 P2：数值与甲抗/盾抗流派平衡预览（2026-09-05，供船长拍板） | 未标注 | 2026-09-05 | 3 KB / 40 行 | 0 |
| `docs/review/guoqing-audit-followup.md` | 国庆节审查当前跟进 | 未标注（已复核修复） | — | 3 KB / 22 行 | 4 |

## 三、设计与工作文档（需核实状态） —— 449 份

| 文档 | 标题 | 状态 | 日期 | 体量 | 被引（文档） |
|---|---|---|---|---|---|
| `docs/design/station-mining-routes-20261229.md` | 空间站采矿航路与人类巡逻 | 未标注 | 2026-12-29 | 6 KB / 111 行 | 0 |
| `docs/design/exchange-challenge-hall-20261228.md` | 夺股托管挑战大厅、长期战绩和股东身份 | 已确认/已实现（已实现） | 2026-12-28 | 6 KB / 37 行 | 1 |
| `docs/design/issues-p01-20261228.md` | GitHub 反馈 P0 与 P1 修复 | 已确认/已实现（已实现） | 2026-12-28 | 22 KB / 142 行 | 1 |
| `docs/design/save-rescue-20261228.md` | 网页存档救援 | 已确认/已实现（已实现） | 2026-12-28 | 8 KB / 64 行 | 2 |
| `docs/design/station-construction-transport-20261228.md` | 建站材料：多副船并行与主控舰队运输 | 已确认/已实现（已实现建站运输与战沉接任） | 2026-12-28 | 12 KB / 102 行 | 2 |
| `docs/design/station-defense-challenge-20261228.md` | 清剿后的空间站攻防与分阶段战力验证 | 未标注 | 2026-12-28 | 9 KB / 63 行 | 7 |
| `docs/design/station-first-lessons-20261228.md` | 新手与空间站基础教程 | 未标注 | 2026-12-28 | 2 KB / 17 行 | 0 |
| `docs/design/station-haul-20261228.md` | 五个副船位要不要拿一个做矿区接驳 | 未标注 | 2026-12-28 | 14 KB / 97 行 | 5 |
| `docs/design/station-regional-benchmark-20261228.md` | 区域联防战斗强度、耗材与收益实测 | 未标注 | 2026-12-28 | 20 KB / 137 行 | 8 |
| `docs/design/station-release-20261228.md` | 空间站开放、玩家反馈与英文版 | 未标注 | 2026-12-28 | 7 KB / 80 行 | 5 |
| `docs/design/station-resident-haul-20261228.md` | 接驳由居民驾驶，运输船占外派指挥点 | 未标注 | 2026-12-28 | 7 KB / 51 行 | 8 |
| `docs/design/station-siege-pause-20261228.md` | 暂停正式攻城，保留日常防卫和交班演练 | 未标注 | 2026-12-28 | 3 KB / 26 行 | 5 |
| `docs/design/station-theater-20261228.md` | 大规模战斗改为战场指挥与居民自治 | 未标注 | 2026-12-28 | 10 KB / 77 行 | 5 |
| `docs/design/station-war-preparation-20261228.md` | 大规模战争的战前准备与自动作战 | 未标注 | 2026-12-28 | 7 KB / 53 行 | 7 |
| `docs/design/verification-workflow-20261228.md` | 工程验证分档与空间站浏览器并行 | 已确认/已实现（已实现） | 2026-12-28 | 3 KB / 33 行 | 1 |
| `docs/design/exchange-ai-stress-20261227.md` | 夺股战零手续费、同档撮合和 AI 补位压力测试 | 已确认/已实现（已实现） | 2026-12-27 | 9 KB / 69 行 | 1 |
| `docs/design/station-domestic-work-20261227.md` | P2 续谈 · 居民先给自己的空间站干活 | 未标注 | 2026-12-27 | 12 KB / 83 行 | 5 |
| `docs/design/station-fleet-research-boosts-20261227.md` | 舰队精研、研究员用药与临时增益 | 待裁定（待裁决） | 2026-12-27 | 16 KB / 114 行 | 9 |
| `docs/design/station-gaps-20261227.md` | 空间站经营与结局缺口核对 | 未标注（讨论稿） | 2026-12-27 | 13 KB / 71 行 | 6 |
| `docs/design/station-population-p2-20261227.md` | P2 讨论 · 让居民接手商路 | 未标注 | 2026-12-27 | 15 KB / 100 行 | 3 |
| `docs/design/station-premium-boosts-20261227.md` | 整枚突触加速剂与非主控作业增益 | 待裁定（待裁决） | 2026-12-27 | 10 KB / 64 行 | 11 |
| `docs/design/station-recovery-20261227.md` | 空站复玩后的交班、排程与整备修正 | 未标注 | 2026-12-27 | 17 KB / 117 行 | 10 |
| `docs/design/station-replay-20261227.md` | 同一座空站再走一遍 · 居民协作与科研版 | 未标注 | 2026-12-27 | 37 KB / 241 行 | 11 |
| `docs/design/station-research-mastery-20261227.md` | 玩家技能学完后如何协助空间站科研 | 待裁定（待裁决） | 2026-12-27 | 12 KB / 97 行 | 5 |
| `docs/design/station-research-materials-20261227.md` | 空间站科研的实验材料与离线备料 | 待裁定（待裁决） | 2026-12-27 | 18 KB / 140 行 | 8 |
| `docs/design/station-research-planning-20261227.md` | 科研的开放时机与长期排程 | 待裁定（待裁决） | 2026-12-27 | 6 KB / 59 行 | 6 |
| `docs/design/station-resident-operations-20261227.md` | 居民协作生产、协会长期订单与回站诊断 | 未标注（待验收） | 2026-12-27 | 13 KB / 107 行 | 12 |
| `docs/design/station-science-20261227.md` | 空间站科研、备料、毕业协助与作业药 | 未标注（待验收） | 2026-12-27 | 17 KB / 123 行 | 8 |
| `docs/design/stock-onboarding-20261227.md` | 股市新手引导与专业界面导览 | 未标注（已实施并本地验证通过） | 2026-12-27 | 4 KB / 41 行 | 0 |
| `docs/design/exchange-raids-20261226.md` | 深空证券交易所与夺股战重构 | 未标注（本地实施及专项验收完成） | 2026-12-26 | 16 KB / 91 行 | 1 |
| `docs/design/station-empty-run-20261226.md` | 新版空站至交班界面试玩 | 未标注 | 2026-12-26 | 39 KB / 260 行 | 26 |
| `docs/design/station-handover-20261226.md` | 空间站交班、片尾与单屏经营 | 未标注 | 2026-12-26 | 11 KB / 86 行 | 12 |
| `docs/design/station-industry-orders-20261226.md` | 清剿后的工业生产与协会长期订单 | 待裁定（待裁决） | 2026-12-26 | 13 KB / 96 行 | 11 |
| `docs/design/station-research-work-20261226.md` | 空间站科研扩充与研究员的长期工作 | 待裁定（待裁决） | 2026-12-26 | 14 KB / 97 行 | 10 |
| `docs/design/station-resident-work-20261226.md` | 空间站居民怎样接手经营 | 待裁定（待裁决） | 2026-12-26 | 20 KB / 140 行 | 10 |
| `docs/design/station-autonomous-defense-20261224.md` | 自主防卫、激光与战损船插修复 | 未标注 | 2026-12-24 | 18 KB / 148 行 | 16 |
| `docs/design/station-cost-20261224.md` | 建站成本与发展周期重算 | 未标注 | 2026-12-24 | 24 KB / 176 行 | 6 |
| `docs/design/station-crew-career-20261224.md` | 舰员成长期间的训练、服役与交接 | 未标注 | 2026-12-24 | 23 KB / 145 行 | 6 |
| `docs/design/station-crew-career-implementation-20261224.md` | 舰员实战进阶与轮训 | 未标注 | 2026-12-24 | 9 KB / 58 行 | 4 |
| `docs/design/station-crew-copy-review-20261224.md` | 舰员中文集中审阅与旧条目处理表 | 待裁定（待审） | 2026-12-24 | 16 KB / 195 行 | 2 |
| `docs/design/station-crew-retraining-20261224.md` | 舰员重组、训练机与选拔中心 | 未标注 | 2026-12-24 | 20 KB / 258 行 | 14 |
| `docs/design/station-crew-skills-traits-20261224.md` | 舰员技能与永久特性怎样改变行动 | 已确认/已实现（已确认特性比例） | 2026-12-24 | 20 KB / 130 行 | 8 |
| `docs/design/station-crew-traits-implementation-20261224.md` | 舰员天赋、七类技能与特性实装记录 | 已确认/已实现（已完成本机验收） | 2026-12-24 | 15 KB / 117 行 | 10 |
| `docs/design/station-entry-20261224.md` | 建站时机与第一次完成入侵 | 未标注 | 2026-12-24 | 3 KB / 20 行 | 5 |
| `docs/design/station-frontier-20261224.md` | 空间站协会班船、繁荣和沿线防卫 | 未标注 | 2026-12-24 | 12 KB / 55 行 | 10 |
| `docs/design/station-month-20261224.md` | 空间站月度发展与舰员培养重算 | 未标注 | 2026-12-24 | 16 KB / 119 行 | 10 |
| `docs/design/station-operations-20261224.md` | 空间站守备、整备和经营两阶段实装 | 未标注 | 2026-12-24 | 19 KB / 126 行 | 10 |
| `docs/design/station-raid-calibration-20261224.md` | 海盗袭击与正式攻城的实战校准 | 未标注 | 2026-12-24 | 37 KB / 273 行 | 10 |
| `docs/design/station-research-links-20261224.md` | 空间站科研树与建筑对应表 | 未标注 | 2026-12-24 | 4 KB / 38 行 | 4 |
| `docs/design/station-siege-20261224.md` | 空间站区域攻城、人口营救与建筑恢复 | 未标注 | 2026-12-24 | 11 KB / 81 行 | 13 |
| `docs/design/player-copy-review-20261223.md` | 玩家中文文案审校 · 2026-12-23 | 已确认/已实现（已批准并写入主树） | 2026-12-23 | 21 KB / 87 行 | 3 |
| `docs/design/save-station-fixes-20261223.md` | 存档保护与空间站经营修复记录 | 已确认/已实现（已完成本地整合与回归） | 2026-12-23 | 7 KB / 57 行 | 6 |
| `docs/design/station-capacity-20261223.md` | 空间站后期人口、编制与面积测算 | 已确认/已实现（已批准本机实装） | 2026-12-23 | 26 KB / 210 行 | 15 |
| `docs/design/station-content-and-finale-20261223.md` | 空间站制作表 · 界面、经营内容与结局分镜 | 已确认/已实现（已批准本机实装） | 2026-12-23 | 30 KB / 213 行 | 8 |
| `docs/design/station-crew-growth-20261223.md` | 舰员基础养成、技能与永久特性 | 进行中（进行中） | 2026-12-23 | 50 KB / 385 行 | 31 |
| `docs/design/station-defense-rewards-20261223.md` | 空间站战斗回报与舰员养成优先顺序 | 待裁定（待审） | 2026-12-23 | 13 KB / 76 行 | 11 |
| `docs/design/station-diplomacy-20261223.md` | 章鱼人外交与人类复苏后的第一次接触 | 已确认/已实现（讨论已完成） | 2026-12-23 | 10 KB / 101 行 | 4 |
| `docs/design/station-implementation-20261223.md` | 玩家空间站经营与结局实施 | 已确认/已实现（已完成本机实装与自动验收） | 2026-12-23 | 18 KB / 119 行 | 13 |
| `docs/design/station-management-plan-20261223.md` | 空间站经营与结局完善计划 | 已确认/已实现（已批准本机实装） | 2026-12-23 | 33 KB / 197 行 | 6 |
| `docs/design/station-pirate-campaign-20261223.md` | 海盗试探、小规模入侵与正式攻城 | 待裁定（待审） | 2026-12-23 | 19 KB / 140 行 | 11 |
| `docs/design/station-playthrough-20261223.md` | 以 6 单位人口完成自主交班　从空站到结局的连续实机试玩 | 已确认/已实现（已完成本机单档试玩） | 2026-12-23 | 29 KB / 214 行 | 9 |
| `docs/design/station-prosperity-20261223.md` | 空间站结局判定、繁荣值与防务缺口 | 已确认/已实现（讨论已完成） | 2026-12-23 | 5 KB / 55 行 | 4 |
| `docs/design/station-release-20261223.md` | 空间站主线与网页候选版（2026-12-23） | 未标注 | 2026-12-23 | 10 KB / 91 行 | 6 |
| `docs/design/station-siege-recovery-20261223.md` | 空间站攻城、人口营救与离线保护 | 待裁定（待审） | 2026-12-23 | 22 KB / 151 行 | 11 |
| `docs/design/station-supply-study-20261223.md` | 网页收尾③ · 建站备料与首位居民 | 未标注 | 2026-12-23 | 7 KB / 60 行 | 7 |
| `docs/design/station-trade-independence-20261223.md` | 空间站外交与独立玩法方案 | 待裁定（设计选定·验证待定） | 2026-12-23 | 15 KB / 102 行 | 20 |
| `docs/design/web-finish-plan-20261223.md` | 《大鲸鱼·深空放置》网页版收尾计划 | 已确认/已实现（已确认收尾方向） | 2026-12-23 | 19 KB / 139 行 | 6 |
| `docs/design/zero-acceptance-20261223.md` | 零号工作树验收记录 | 已确认/已实现（已完成初验） | 2026-12-23 | 12 KB / 75 行 | 2 |
| `docs/design/player-station-crew-dispatch-20261201.md` | 空间站舰员：通讯试做与事件短稿 | 待裁定（待审） | 2026-12-01 | 3 KB / 29 行 | 5 |
| `docs/design/player-station-growth-finish-20261201.md` | 第二阶段空间站：养成收束 | 已确认/已实现（已实现第二阶段可玩闭环） | 2026-12-01 | 3 KB / 25 行 | 5 |
| `docs/design/player-station-hud-20261201.md` | 空间站页 HUD 与信息层级优化 | 待裁定（待船长观感验收） | 2026-12-01 | 7 KB / 44 行 | 5 |
| `docs/design/player-station-hud-handoff-20261201.md` | 空间站 HUD 优化交接卡 | 已确认/已实现（已完成本轮交接） | 2026-12-01 | 9 KB / 82 行 | 2 |
| `docs/design/fleet-fit-file-20261123.md` | 舰队装配文件 | 未标注（实现完成） | 2026-11-23 | 4 KB / 50 行 | 0 |
| `docs/design/release-0.1.9-20261122.md` | 0.1.9 网页发布 | 未标注（已合并推送并完成0.1.9网页版双入） | 2026-11-22 | 3 KB / 22 行 | 0 |
| `docs/design/player-station-game-integration-20261121.md` | 第二阶段：调试游戏接入 | 未标注（正式游戏接入及同步main后的合并结） | 2026-11-21 | 7 KB / 48 行 | 5 |
| `docs/design/second-stage-crew-security-20261121.md` | 第二阶段：舰员培养与区域安全 | 未标注（本批非破坏性独立流程实现与自测完成、） | 2026-11-21 | 9 KB / 66 行 | 2 |
| `docs/design/player-station-preset-completion-20261120.md` | 玩家空间站：独立经营预设交付 | 未标注（站内经营预设实现与独立自测完成、待船） | 2026-11-20 | 8 KB / 62 行 | 1 |
| `docs/design/feedback-entry-20261118.md` | 游戏内反馈入口（反馈 → 自建服务器代发 GitHub Issue） | 未标注（实施中） | 2026-11-18 | 3 KB / 39 行 | 0 |
| `docs/design/fleet-distance-20261118.md` | 编队预设交战距离 | 未标注（实现、完整回归与合入验证完成） | 2026-11-18 | 6 KB / 49 行 | 0 |
| `docs/design/release-0.1.7-20261113.md` | 0.1.7 网页版发布 | 未标注（待合并推送与网页版部署） | 2026-11-13 | 1 KB / 18 行 | 0 |
| `docs/design/release-0.1.8-20261113.md` | 0.1.8 网页版发布 | 未标注（待合并推送与网页版部署） | 2026-11-13 | 2 KB / 20 行 | 0 |
| `docs/design/repair-drone-update-20261113.md` | 修理无人机受击与修理表现 | 已确认/已实现（已实现） | 2026-11-13 | 2 KB / 16 行 | 0 |
| `docs/design/release-0.1.6-20261112.md` | 0.1.6 网页版发布 | 未标注（已合并推送） | 2026-11-12 | 3 KB / 24 行 | 2 |
| `docs/design/work-fleet-production-20261111.md` | 实际出勤编队采集与打捞 | 未标注（已按船长2026-11-12「合并到） | 2026-11-11 | 5 KB / 44 行 | 2 |
| `docs/design/human-revival-station-implementation-20261110.md` | 第二阶段空间站：首批实施开工单 | 未标注（A/B1/B2/B3/C1/C2/C） | 2026-11-10 | 31 KB / 171 行 | 0 |
| `docs/design/signal-auto-guard-simulation-20261110.md` | 自动探索守卫实战推演 | 未标注（实现、专项、T2检查、存档往返及双布） | 2026-11-10 | 5 KB / 30 行 | 3 |
| `docs/design/web-publish-signal-auto-20261110.md` | 信号自动探索修复网页版发布 | 未标注（已合并推送） | 2026-11-10 | 4 KB / 36 行 | 3 |
| `docs/design/release-0.1.5-20261109.md` | 0.1.5 推送与部署 | 未标注（网页版已部署并核验） | 2026-11-09 | 4 KB / 37 行 | 1 |
| `docs/design/signal-auto-ordinary-quota-20261109.md` | 信号空间自动探索普通资源额度修复 | 未标注（实现、专项、整库回归及网页版发布核验） | 2026-11-09 | 6 KB / 60 行 | 0 |
| `docs/design/signal-auto-report-detail-20261109.md` | 信号空间自动探索逐层报告 | 未标注（方案已由船长确认） | 2026-11-09 | 3 KB / 35 行 | 2 |
| `docs/design/stock-gameplay-integration-20261109.md` | 证券交易所 · 与整体玩法联动设计（正式版） | 未标注（方案已由船长确认） | 2026-11-09 | 12 KB / 186 行 | 0 |
| `docs/design/stock-exchange-bet-orders-fix-20261108.md` | 交易所下注与委托修复（2026-11-08） | 未标注 | 2026-11-08 | 9 KB / 107 行 | 0 |
| `docs/design/black-market-coating-20261107.md` | 黑市名称裁切与护盾镀膜零盾 | 已确认/已实现（二号已实现自测） | 2026-11-07 | 2 KB / 21 行 | 0 |
| `docs/design/courier-fleet-presets-20261107.md` | 快递免遇袭与编队预设 | 已确认/已实现（二号已实现自测） | 2026-11-07 | 3 KB / 29 行 | 0 |
| `docs/design/exchange-savings-rate-20261107.md` | 交易所理财收益率调整（2026-11-07） | 未标注（方案已由船长确认） | 2026-11-07 | 3 KB / 82 行 | 1 |
| `docs/design/faction-blueprint-hints-20261107.md` | 势力插件制造卡获取提示 | 已确认/已实现（二号已实现自测） | 2026-11-07 | 1 KB / 13 行 | 0 |
| `docs/design/flagship-current-fleet-20261107.md` | 旗舰战沿用当前编队 | 未标注（船长明确授权） | 2026-11-07 | 3 KB / 25 行 | 0 |
| `docs/design/ship-tier-range-20261107.md` | 舰级额外武器射程 | 已确认/已实现（二号已实现自测） | 2026-11-07 | 2 KB / 22 行 | 0 |
| `docs/design/exchange-intra-persona-trading-20261106.md` | 人格盘中主动交易：让市场靠真实成交“活”起来（2026-11-06 · 一号 · main） | 未标注（已落码 · 本地提交 · 尚未部署生） | 2026-11-06 | 9 KB / 71 行 | 0 |
| `docs/design/exchange-pure-flow-pricing-20261106.md` | 股市纯流量价：价格水平只由真实买卖盘决定（2026-11-06 · 一号 · main） | 未标注（已落码 · 已推送 · 已部署生产） | 2026-11-06 | 10 KB / 82 行 | 2 |
| `docs/design/exchange-trade-driven-kline-20261106.md` | 股市成交驱动：K 线与最新价只认真实成交（2026-11-06 · 一号 · main） | 待裁定（已落码 · 待船长验收） | 2026-11-06 | 6 KB / 65 行 | 3 |
| `docs/design/announcement-draft-update-20261105.md` | 本次更新公告修订稿 | 未标注（船长2026-11-05明确要求“将） | 2026-11-05 | 4 KB / 60 行 | 2 |
| `docs/design/cloud-8443-20261105.md` | 云端入口切 8443（2026-11-05） | 未标注（已上线、本地合入） | 2026-11-05 | 5 KB / 55 行 | 2 |
| `docs/design/exchange-demand-adaptive-20261105.md` | 深空证券交易所 · 玩家需求自适应流动性（2026-11-05） | 未标注（已部署生产） | 2026-11-05 | 13 KB / 124 行 | 0 |
| `docs/design/exchange-feedback-20261105.md` | 股市交易反馈与界面修复 | 未标注（实施中） | 2026-11-05 | 7 KB / 53 行 | 5 |
| `docs/design/exchange-guest-readonly-20261105.md` | 股市游客只读（移除模拟盘）· 2026-11-05 | 未标注 | 2026-11-05 | 5 KB / 65 行 | 3 |
| `docs/design/exchange-ui-copy-20261105.md` | 证券交易所界面文案与方向配色整改（2026-11-05） | 未标注（实施中） | 2026-11-05 | 19 KB / 155 行 | 1 |
| `docs/design/fleet-command-compensation-20261105.md` | 旧存档编队协同指挥补偿 | 未标注（船长明确指定） | 2026-11-05 | 4 KB / 46 行 | 0 |
| `docs/design/l10n-exchange-and-en-20261105.md` | 交易所文案迁表与英文准备收口（2026-11-05） | 已确认/已实现（已合入并推送） | 2026-11-05 | 7 KB / 66 行 | 0 |
| `docs/design/player-market-exclusive-20261105.md` | 独占产物的玩家交易接入 | 已确认/已实现（本地实现与验证已完成） | 2026-11-05 | 5 KB / 37 行 | 3 |
| `docs/design/audio-ingest-20261104.md` | 音效正式入库（音效台导出 → audio:install） | 已确认/已实现（已实现、专项自测通过） | 2026-11-04 | 6 KB / 65 行 | 3 |
| `docs/design/exchange-ui-ux-audit-20261104.md` | 证券交易所 UI/UX 深度体验审核与逐轮优化（2026-11-04） | 已确认/已实现（已完成） | 2026-11-04 | 3 KB / 40 行 | 1 |
| `docs/design/faction-plugin-expansion-20261104.md` | 阵营插件扩充与回复规则 · 2026-11-04 | 已确认/已实现（危机超载速度惩罚追加已落地） | 2026-11-04 | 24 KB / 205 行 | 3 |
| `docs/design/fleet-repair-all-20261104.md` | 舰队全部修理 | 未标注 | 2026-11-04 | 2 KB / 48 行 | 0 |
| `docs/design/player-market-relay-20261104.md` | 玩家市场异步转发设计 | 进行中（进行中 - 方案已批准） | 2026-11-04 | 19 KB / 205 行 | 2 |
| `docs/design/sfx-console-20261104.md` | 音效台调试批：大窗页签 / 场景预演 / 实时触发 / 一键入库 · 2026-11-04 工作文档 | 已确认/已实现（已实现自测） | 2026-11-04 | 8 KB / 84 行 | 3 |
| `docs/design/stock-exchange-events-64-20261104.md` | 股市 · 64 事件四象分类与六人格改名（实施规格） | 已确认/已实现（已获船长确认） | 2026-11-04 | 5 KB / 94 行 | 1 |
| `docs/design/stock-exchange-handoff-20261104.md` | 股票交易所系统交接文档（Handoff） | 未标注 | 2026-11-04 | 17 KB / 224 行 | 4 |
| `docs/design/stock-exchange-products-20261104.md` | 股市 · 保底产品与本地资金模型（2026-11-04） | 已确认/已实现（资金模型已实现并部署） | 2026-11-04 | 6 KB / 68 行 | 5 |
| `docs/design/ui-ux-20-rounds-audit-20261104.md` | 全局 UI/UX 20 轮深度审核与自动化修复全记录（2026-11-04） | 未标注（全部 20 轮圆满完成） | 2026-11-04 | 33 KB / 398 行 | 0 |
| `docs/design/activitybar-progress-smoothness-20261103.md` | 设计文档：左侧活动栏进度条刷新率与平滑度优化 (2026-11-03) | 未标注 | 2026-11-03 | 4 KB / 63 行 | 0 |
| `docs/design/cloud-settings-20261103.md` | 账号与云存档设置（2026-11-03） | 未标注（本批仅本地合入） | 2026-11-03 | 10 KB / 69 行 | 3 |
| `docs/design/deep-space-exchange-dual-mode-20261103.md` | 设计文档：深空证券交易所（DSSE）双模式 UI/UX 重构 (2026-11-03) | 未标注 | 2026-11-03 | 4 KB / 57 行 | 0 |
| `docs/design/deep-space-exchange-pro-refinement-20261103.md` | 深空证券交易所 · 专业界面重构与活动栏常驻监控设计（2026-11-03） | 已确认/已实现（已获船长授权实施完毕并通过全量验收） | 2026-11-03 | 14 KB / 129 行 | 3 |
| `docs/design/main-git-sync-20261103.md` | 主树 Git 同步工作记录（2026-11-03） | 未标注（本地第三次 merge 待完成、待验） | 2026-11-03 | 2 KB / 26 行 | 1 |
| `docs/design/online-chat-20261103.md` | 在线聊天接入（2026-11-03） | 未标注（2026-11-04 已在本地将 f） | 2026-11-03 | 10 KB / 118 行 | 2 |
| `docs/design/settings-subpages-20261103.md` | 设置子页面分类（2026-11-03） | 未标注（设置分类及第一轮远端同步已包含在本地） | 2026-11-03 | 4 KB / 44 行 | 2 |
| `docs/design/stock-exchange-ai-ecosystem-20261103.md` | 证券交易所 · AI 市场生态设计（让市场「活」起来） | 未标注（设计稿） | 2026-11-03 | 9 KB / 175 行 | 3 |
| `docs/design/stock-exchange-backend-b0-20261103.md` | 证券交易所 · 后端 B0 工作文档（订单簿/撮合/账户/REST） | 已确认/已实现（B0-1 已实现） | 2026-11-03 | 5 KB / 66 行 | 4 |
| `docs/design/stock-exchange-backend-spec-20261103.md` | 证券交易所 · 后端契约级设计（P0 实施基线） | 未标注（待开工确认） | 2026-11-03 | 26 KB / 461 行 | 6 |
| `docs/design/stock-exchange-economy-pvp-20261103.md` | 证券交易所 · 经济闭环与 PvP/AI 博弈设计 | 未标注（设计稿　｜　日期：2026-11-0） | 2026-11-03 | 11 KB / 169 行 | 4 |
| `docs/design/stock-exchange-go-migration-20261103.md` | 全量迁 Go · 迁移计划与阶段划分 | 已确认/已实现（已获船长方向批准） | 2026-11-03 | 5 KB / 82 行 | 1 |
| `docs/design/stock-exchange-go-stack-20261103.md` | 证券交易所 · Go 技术栈与开源参考调研 | 未标注（调研稿） | 2026-11-03 | 11 KB / 153 行 | 1 |
| `docs/design/stock-exchange-integration-20261103.md` | 股市系统 · 联调部署契约（Go 交易所 ↔ Node 主服务 ↔ 桌面前端） | 未标注（执行中） | 2026-11-03 | 16 KB / 187 行 | 4 |
| `docs/design/stock-exchange-pacing-emotion-20261103.md` | 证券交易所 · 节奏与情绪设计（Tension & Release） | 未标注（设计稿） | 2026-11-03 | 13 KB / 213 行 | 1 |
| `docs/design/stock-exchange-parallel-20261103.md` | 证券交易所 · 并行化架构决策（交易所计算线独立） | 未标注（实施中　｜　日期：2026-11-0） | 2026-11-03 | 7 KB / 101 行 | 1 |
| `docs/design/stock-exchange-playtest-20261103.md` | 证券交易所 · 可玩性算法验证（P0：建造前筛参数） | 未标注（设计并实施中　｜　日期：2026-1） | 2026-11-03 | 6 KB / 105 行 | 2 |
| `docs/design/stock-exchange-playtest-v2-20261103.md` | 证券交易所 · 可玩性验证 v2：赌桌级动力学验证 | 未标注（设计并实施中　｜　日期：2026-1） | 2026-11-03 | 12 KB / 206 行 | 0 |
| `docs/design/stock-exchange-prototype-20261103.md` | 证券交易所 · 可点击原型（F0）工作文档 | 未标注（实施中） | 2026-11-03 | 15 KB / 201 行 | 0 |
| `docs/design/stock-exchange-round-model-20261103.md` | 股市 · 回合制行情与撮合模型（5 分钟一轮，可配） | 未标注（设计已定） | 2026-11-03 | 6 KB / 93 行 | 5 |
| `docs/design/stock-exchange-server-20261103.md` | 证券交易所（服务端真股市）设计方案 | 待裁定（待裁决） | 2026-11-03 | 43 KB / 615 行 | 7 |
| `docs/design/stock-exchange-short-selling-20261103.md` | 股市 · 做空与借券（回合制 B2） | 已确认/已实现（v1 已实现并灰度上线） | 2026-11-03 | 6 KB / 84 行 | 1 |
| `docs/design/stock-market-system-20261103.md` | 证券交易所（股市系统）设计方案与技术架构 | 待裁定（设计方案待裁决） | 2026-11-03 | 13 KB / 198 行 | 5 |
| `docs/design/ui-scifi-hud-refinement-20261103.md` | 科幻未来（Modern HUD）UI/UX 全维规范化修复与体验优化 · 2026-11-03 | 待裁定（已完成 · 待船长验收） | 2026-11-03 | 3 KB / 43 行 | 1 |
| `docs/design/ui-ux-ergonomics-audit-20261103.md` | 设计文档：UI/UX 工效学与视觉硬伤全面修复 (2026-11-03) | 未标注 | 2026-11-03 | 3 KB / 59 行 | 0 |
| `docs/design/whale-server-1000ccu-20261103.md` | whale-server · 1000 人在线容量评估与重构方案 | 未标注（方案稿） | 2026-11-03 | 12 KB / 209 行 | 1 |
| `docs/design/carbon-icons-modern-layout-20261102.md` | 现代布局 Carbon Icons 升级方案（科幻未来专供 · 2026-11-02） | 未标注（已结合船长两次指令深化） | 2026-11-02 | 7 KB / 88 行 | 0 |
| `docs/design/cosmic-hud-layout-20261102.md` | 界面外壳：第三套可选布局「深空 HUD / Cosmic」设计方案 | 未标注（船长已裁定并下达优化令） | 2026-11-02 | 10 KB / 155 行 | 2 |
| `docs/design/d2-main-integration-20261102.md` | 二号与主树整合及上传核验 | 未标注（本地整合与冲突处理完成） | 2026-11-02 | 6 KB / 72 行 | 0 |
| `docs/design/datadog-dashboard-ui-20261102.md` | 深空数据看板与复杂后台监控大屏（DataDog / Mixpanel 风格）三轮 UX 审查与全量修复落地记录（2026-11-02） | 未标注（待验收） | 2026-11-02 | 8 KB / 85 行 | 1 |
| `docs/design/encrypted-container-research-20261102.md` | 生产研究所与加密货柜 | 已确认/已实现（研究所与加密货柜已实现） | 2026-11-02 | 6 KB / 50 行 | 0 |
| `docs/design/faction-plug-tuning-20261102.md` | 势力舰船插件调整 | 未标注（船长授权“由你决定） | 2026-11-02 | 6 KB / 58 行 | 1 |
| `docs/design/manual-publish-20261102.md` | 统一手动发布 | 未标注（实现与本地专项验证完成） | 2026-11-02 | 3 KB / 25 行 | 0 |
| `docs/design/modern-ui-industry-hud-20261102.md` | 设计工作文档：新版 UI 整体重塑 · 星际飞船控制台与航电 HUD（2026-11-02） | 进行中（进行中 · 船长授权全部实施与整体 ） | 2026-11-02 | 9 KB / 130 行 | 0 |
| `docs/design/repair-drone-market-20261102.md` | 军用修理无人机市场与图纸 | 未标注（船长授权由二号决定参数并一起执行） | 2026-11-02 | 6 KB / 57 行 | 1 |
| `docs/design/settings-fixes-20261102.md` | 设置界面四项报障修复（字号 / 配色 / 宇宙背景 / 选中按钮）· 2026-11-02 | 已确认/已实现（已落地 · 船长验收完成） | 2026-11-02 | 22 KB / 286 行 | 1 |
| `docs/design/signal-auto-estimate-20261102.md` | 信号空间自动探索估算方案 | 未标注（船长2026-11-02回复「按你推） | 2026-11-02 | 12 KB / 108 行 | 4 |
| `docs/design/signal-auto-yield-comparison-20261102.md` | 信号自动探索新旧收益对照 | 未标注（二号完成正式配对对照） | 2026-11-02 | 9 KB / 83 行 | 0 |
| `docs/design/sortie-departure-20261102.md` | 主控离港与出击阶段 | 未标注（船长已明确“确认”完整实施方案） | 2026-11-02 | 8 KB / 81 行 | 1 |
| `docs/design/sound-layers-20261102.md` | 声音系统追加批：BGM / 环境音 / 战斗细分 / 音高随机 · 2026-11-02 工作文档 | 未标注（实施中） | 2026-11-02 | 12 KB / 133 行 | 3 |
| `docs/design/sound-system-20261102.md` | 声音系统（本机音效台）· 2026-11-02 工作文档 | 已确认/已实现（已实现 + 独立审查修复完毕） | 2026-11-02 | 19 KB / 174 行 | 4 |
| `docs/design/ui-activitybar-and-bottom-nav-20261102.md` | 左侧活动栏排版重构与底部导航栏字号优化 · 2026-11-02 | 未标注 | 2026-11-02 | 5 KB / 52 行 | 0 |
| `docs/design/ui-comms-chamfer-modern-20261102.md` | 通讯界面科幻未来 HUD 缺角风格统一改造 · 2026-11-02 | 未标注 | 2026-11-02 | 3 KB / 43 行 | 0 |
| `docs/design/enemy-compact-trapezoid-20261101.md` | 敌舰紧凑梯形排列 | 未标注（船长回复「按你推荐来） | 2026-11-01 | 11 KB / 86 行 | 0 |
| `docs/design/fleet-support-final-20261101.md` | 编队支援装备与离线简报收尾 | 未标注（二号实现与专项自测完成） | 2026-11-01 | 4 KB / 38 行 | 1 |
| `docs/design/hauling-load-dialog-20261101.md` | 运输承运弹窗与收益去重 | 未标注（船长2026-11-01确认） | 2026-11-01 | 3 KB / 33 行 | 1 |
| `docs/design/hauling-stop-lock-20261101.md` | 运输停止与在途货量锁定 | 未标注（2026-11-09 按船长原定口径） | 2026-11-01 | 3 KB / 29 行 | 0 |
| `docs/design/industrial-fleet-ambush-20261101.md` | 工业编队质量与随机遇袭 | 未标注（实现及专项自测完成） | 2026-11-01 | 71 KB / 551 行 | 0 |
| `docs/design/oarfish-escort-readings-20261101.md` | 皇带鱼满载多波遇袭与护航实测 | 未标注（多波增幅实现及独立合成实测完成） | 2026-11-01 | 6 KB / 58 行 | 2 |
| `docs/design/oarfish-support-calibration-20261101.md` | 新版支援皇带鱼护航复测 | 未标注（二号完成本轮取数） | 2026-11-01 | 7 KB / 74 行 | 2 |
| `docs/design/oarfish-transport-readings-20261101.md` | 单皇带鱼满载运输遇袭读数 | 未标注（独立合成测试完成） | 2026-11-01 | 4 KB / 48 行 | 0 |
| `docs/design/repair-drone-logistics-20261101.md` | 修理无人机与后勤舰 | 已确认/已实现（船长已确认） | 2026-11-01 | 3 KB / 29 行 | 2 |
| `docs/design/command-fleet-all-ships-save-20261031.md` | 满技能全舰船编队验收档 | 未标注（已生成并通过自动核验） | 2026-10-31 | 3 KB / 33 行 | 1 |
| `docs/design/d2-electron-startup-20261031.md` | 二号Electron开发启动修复 | 未标注（本树运行时已补齐） | 2026-10-31 | 3 KB / 22 行 | 0 |
| `docs/design/desktop-background-pump-20261031.md` | 桌面熄屏后计时停滞 | 已确认/已实现（后台节流修复已完成并通过自动核验） | 2026-10-31 | 4 KB / 41 行 | 0 |
| `docs/design/enemy-fleet-comparison-20261031.md` | 敌卡新旧血量与输出逐卡对照 | 未标注 | 2026-10-31 | 41 KB / 511 行 | 0 |
| `docs/design/enemy-fleet-rebalance-20261031.md` | 多舰编队后的敌卡调整方案 | 已确认/已实现（船长已批准） | 2026-10-31 | 25 KB / 227 行 | 1 |
| `docs/design/enemy-fleet-sustain-20261031.md` | 辅助混编与常驻完整循环校准 | 未标注（合成实战读数） | 2026-10-31 | 31 KB / 323 行 | 2 |
| `docs/design/enemy-fleet-vault-focus-20261031.md` | 穹顶守卫持续作战重点复测 | 未标注（合成实战读数） | 2026-10-31 | 9 KB / 118 行 | 2 |
| `docs/design/fleet-command-deck-20261031.md` | 我的舰队卡牌与编队操作融合 | 未标注（界面实现完成） | 2026-10-31 | 5 KB / 60 行 | 0 |
| `docs/design/fleet-command-license-standing-20261031.md` | 编队技能训练许可与声望门槛 | 未标注（实现、专项回归和隔离桌面验证完成） | 2026-10-31 | 5 KB / 43 行 | 1 |
| `docs/design/fleet-command-standing-unlock-20261031.md` | 编队技能分类与20声望解锁通讯 | 未标注（实现、专项回归与隔离桌面冒烟完成） | 2026-10-31 | 5 KB / 49 行 | 1 |
| `docs/design/range-ew-strength-proposal-20261031.md` | 射程电子战强度统一方案 | 未标注（船长回复「确定） | 2026-10-31 | 21 KB / 209 行 | 1 |
| `docs/design/refining-yield-params-20261031.md` | 精炼所得日志参数修复 | 未标注（已修复并完成本地验证） | 2026-10-31 | 4 KB / 25 行 | 1 |
| `docs/design/bounty-standing-20261030.md` | 每日赏金分档声望与三档保底 | 已确认/已实现（已实现） | 2026-10-30 | 11 KB / 76 行 | 2 |
| `docs/design/combat-command-budget-20261030.md` | 常态多舰编队与指挥成本 | 已确认/已实现（舰级选靶权重已实现待验收） | 2026-10-30 | 45 KB / 409 行 | 3 |
| `docs/design/combat-command-implementation-20261030.md` | 统一指挥预算与12舰战斗实施 | 未标注（实现与本地专项验证完成） | 2026-10-30 | 18 KB / 150 行 | 4 |
| `docs/design/d2-integration-20261030.md` | 二号修复与声望调整合入 | 未标注（已本地合入主树） | 2026-10-30 | 4 KB / 31 行 | 2 |
| `docs/design/industry-domain-folders-20261030.md` | 工业功能域分目录与拆分 | 未标注（实施与专项完成） | 2026-10-30 | 5 KB / 37 行 | 2 |
| `docs/design/market-domain-folders-20261030.md` | 市场功能域分目录与拆分 | 未标注（实施与专项完成） | 2026-10-30 | 5 KB / 36 行 | 2 |
| `docs/design/new-invasion-design-20261030.md` | 新入侵方向与实施边界 | 未标注（船长恢复讨论「新多编队规则下的鱿鱼亡） | 2026-10-30 | 16 KB / 148 行 | 1 |
| `docs/design/noncombat-domain-folders-20261030.md` | 非战斗功能域分目录与拆分 | 未标注（成就、技能、工业首批及市场实施与专项） | 2026-10-30 | 10 KB / 89 行 | 1 |
| `docs/design/skills-domain-folders-20261030.md` | 技能功能域分目录与拆分 | 未标注（实施与专项验证完成） | 2026-10-30 | 5 KB / 36 行 | 1 |
| `docs/design/guoqing-audit-closeout-20261029.md` | 国庆审查遗留复核与修复 | 已确认/已实现（已实现） | 2026-10-29 | 6 KB / 48 行 | 3 |
| `docs/design/history-doc-cleanup-20261029.md` | 常用文档历史内容清理 | 未标注（清理与专项检查完成） | 2026-10-29 | 4 KB / 46 行 | 2 |
| `docs/design/human-revival-station-construction-20261028.md` | 第二阶段空间站：自建站、施工与工程材料 | 进行中（进行中） | 2026-10-28 | 46 KB / 311 行 | 4 |
| `docs/design/human-revival-station-costs-20261028.md` | 第二阶段空间站：研究、材料成本与旧站量级 | 进行中（进行中） | 2026-10-28 | 33 KB / 291 行 | 4 |
| `docs/design/human-revival-station-facilities-20261028.md` | 第二阶段空间站：设施职责、容量与运行边界 | 进行中（进行中） | 2026-10-28 | 38 KB / 334 行 | 5 |
| `docs/design/human-revival-station-population-20261028.md` | 第二阶段空间站：人口复苏、课程与转运 | 进行中（进行中） | 2026-10-28 | 32 KB / 238 行 | 4 |
| `docs/design/human-revival-station-recovery-20261028.md` | 第二阶段空间站：故障恢复、岗位与人类作业 | 进行中（进行中） | 2026-10-28 | 18 KB / 139 行 | 4 |
| `docs/design/human-revival-station-science-20261028.md` | 第二阶段空间站：科研框架与研究样例 | 进行中（进行中） | 2026-10-28 | 17 KB / 147 行 | 6 |
| `docs/design/domain-folders-20261027.md` | 功能域分目录与战斗拆分 | 未标注（第一阶段通过发布检查） | 2026-10-27 | 8 KB / 65 行 | 0 |
| `docs/design/loop-range-confirm-minimize-20261026.md` | 连续战斗确认距离后默认最小化 | 已确认/已实现（已确认） | 2026-10-26 | 4 KB / 34 行 | 1 |
| `docs/design/battle-range-confirm-clarity-20261023.md` | 射程确认原因与距离滑条 | 已确认/已实现（已确认） | 2026-10-23 | 3 KB / 33 行 | 2 |
| `docs/design/support-and-plug-stacking-20261023.md` | 支援件与舰船插件多件惩罚 | 已确认/已实现（已确认） | 2026-10-23 | 5 KB / 56 行 | 0 |
| `docs/design/signal-auto-tech-20261022.md` | 信号空间自动探索科技与收益读数（2026-10-22） | 未标注（已本地合入主树） | 2026-10-22 | 13 KB / 98 行 | 3 |
| `docs/design/battle-card-range-memory-20261021.md` | 按卡距离记忆与射程变化确认 | 已确认/已实现（已实现） | 2026-10-21 | 7 KB / 61 行 | 1 |
| `docs/design/signal-beacon-siege-torpedo-20261019.md` | 信标围剿核查与鱼雷舰加成调整 | 未标注（实现完成） | 2026-10-19 | 4 KB / 41 行 | 1 |
| `docs/design/debug-invasion-autostart-pause-20261018.md` | 暂停调试入侵自动开场 | 已确认/已实现（已实现并自检） | 2026-10-18 | 2 KB / 21 行 | 1 |
| `docs/design/final-quantity-ceiling-20261018.md` | 最终整数数量统一向上取整 | 已确认/已实现（已确认） | 2026-10-18 | 7 KB / 69 行 | 0 |
| `docs/design/gravekeeper-flagship-finish-20261018.md` | 永陵舰级挂载与旗舰残余血池核查 | 未标注（已复现并修复） | 2026-10-18 | 3 KB / 29 行 | 2 |
| `docs/design/human-revival-station-research-20261018.md` | 第二阶段空间站：设计总览与决策摘要 | 进行中（进行中） | 2026-10-18 | 4 KB / 51 行 | 12 |
| `docs/design/l10n-en-release-20261018.md` | 英文本地化批次：发射器、信号空间与守墓内容 | 未标注（完成） | 2026-10-18 | 5 KB / 49 行 | 0 |
| `docs/design/scan-stacking-richtext-20261018.md` | 扫描加成富文本同步 | 未标注（修复完成） | 2026-10-18 | 3 KB / 27 行 | 1 |
| `docs/design/black-market-bulk-resource-fix-20261013.md` | 黑市单个矿石上架修复 | 已确认/已实现（已实现） | 2026-10-13 | 5 KB / 42 行 | 1 |
| `docs/design/unbox-result-ledger-20261013.md` | 货柜拆解上一批产物记录 | 已确认/已实现（已实现） | 2026-10-13 | 6 KB / 49 行 | 1 |
| `docs/design/planetary-wheel-traits-20261011.md` | 地表建筑配色与轮盘交互、特性标签 | 已确认/已实现（已实现并自检） | 2026-10-11 | 6 KB / 39 行 | 1 |
| `docs/design/signal-auto-weight-20261011.md` | 信号空间自动探索超重编队修复 | 已确认/已实现（已实现） | 2026-10-11 | 2 KB / 24 行 | 1 |
| `docs/design/stellar-readability-20261011.md` | 星系星图可读性修正 | 已确认/已实现（已实现并自检） | 2026-10-11 | 7 KB / 63 行 | 1 |
| `docs/design/workspace-release-20261011.md` | 多工作区合并与推送 | 未标注（已整合并完成发布验证） | 2026-10-11 | 4 KB / 35 行 | 0 |
| `docs/design/planetary-surface-ui-20261010.md` | 地表控制台与设施图标优化 | 已确认/已实现（已实现并自检） | 2026-10-10 | 7 KB / 46 行 | 1 |
| `docs/design/acid-burster-charge-20261009.md` | 酸液爆虫冲锋倍率下调 | 已确认/已实现（已实现） | 2026-10-09 | 3 KB / 32 行 | 1 |
| `docs/design/alien-invasion-loot-20261009.md` | 异形入侵掉落装备设计 | 已确认/已实现（已实现） | 2026-10-09 | 16 KB / 175 行 | 0 |
| `docs/design/boost-copy-ammo-warning-20261009.md` | 加速剂文案与战前弹药预警收口 | 已确认/已实现（已合入主树） | 2026-10-09 | 10 KB / 69 行 | 1 |
| `docs/design/drone-hull-start-fix-20261009.md` | 无人机舰固有启动时间补齐 | 未标注（按船长设定修正完成） | 2026-10-09 | 3 KB / 29 行 | 1 |
| `docs/design/drone-start-damage-range-20261009.md` | 无人机启动时间、伤害飘字与装配靶场 | 已确认/已实现（已实现） | 2026-10-09 | 10 KB / 82 行 | 0 |
| `docs/design/faction-drone-permanent-blueprints-20261009.md` | 势力无人机永久蓝图报价 | 已确认/已实现（五种完整方案已实现并自测完成） | 2026-10-09 | 10 KB / 114 行 | 0 |
| `docs/design/pressure-chamber-cycle-fix-20261009.md` | 增压加速腔误接推进周期 | 未标注（已修正） | 2026-10-09 | 4 KB / 37 行 | 0 |
| `docs/design/push-regression-contract-20261009.md` | 推送前回归契约修正 | 已确认/已实现（修正已合入） | 2026-10-09 | 4 KB / 31 行 | 0 |
| `docs/design/zero-integration-20261009.md` | 零号技能与装配修复整合 | 已确认/已实现（已合入主树并完成主树专项/构建） | 2026-10-09 | 5 KB / 41 行 | 0 |
| `docs/design/announcement-draft-corona-reinforcement-20261008.md` | 公告待审稿：光环中枢增援与装置调整 | 待裁定（待船长审字） | 2026-10-08 | 1 KB / 23 行 | 1 |
| `docs/design/announcement-draft-shield-field-20261007.md` | 护盾力场、装备代价与一次性舰船蓝图调整公告待审 | 未标注（已按船长要求整合） | 2026-10-07 | 5 KB / 42 行 | 0 |
| `docs/design/announcement-draft-wreck-loot-buy-20261007.md` | 残骸回收与装备收购公告待审 | 待裁定（待船长审核） | 2026-10-07 | 2 KB / 23 行 | 0 |
| `docs/design/planetary-habitation-20261007.md` | 星球勘探、改造与人类家园建设方案 | 已确认/已实现（已实现并合入） | 2026-10-07 | 40 KB / 402 行 | 1 |
| `docs/design/planetary-system-search-20261007.md` | 深空星系搜索与种子坐标方案 | 已确认/已实现（已实现并合入） | 2026-10-07 | 32 KB / 282 行 | 4 |
| `docs/design/announcement-draft-signal-space-20261006.md` | 信号空间公告待审稿 | 待裁定（待船长明确批准） | 2026-10-06 | 1 KB / 26 行 | 0 |
| `docs/design/drone-launch-preview-20261005.md` | 无人机队列出击隔离预演 | 待裁定（待船长审查） | 2026-10-05 | 5 KB / 67 行 | 0 |
| `docs/design/real-playthrough-bug-test-20261005.md` | 三目标实机式全流程BUG测试 | 未标注（已按船长要求挂起） | 2026-10-05 | 5 KB / 43 行 | 0 |
| `docs/design/small-ship-preview-20261005.md` | 插件小船混编与命中曲线隔离预演 | 待裁定（待船长审查） | 2026-10-05 | 11 KB / 100 行 | 0 |
| `docs/design/small-ship-survival-proposal-20261005.md` | 势力护卫与驱逐舰的生存优化方案 | 待裁定（待船长确认） | 2026-10-05 | 5 KB / 49 行 | 0 |
| `docs/design/beacon-target-highsec-20261003.md` | 信号发射器：高安判据改看「玩家选定的目标星系」 | 未标注 | 2026-10-03 | 5 KB / 64 行 | 0 |
| `docs/design/corona-balance-20261003.md` | 光环敌舰强度调整 | 已确认/已实现（已确认、已合入） | 2026-10-03 | 9 KB / 71 行 | 3 |
| `docs/design/trident-beam-cannon-20261003.md` | 三叉戟光束炮（R 族势力能量武器 · 三连射）（2026-10-03 · 二号 · 进行中） | 未标注 | 2026-10-03 | 9 KB / 101 行 | 1 |
| `docs/design/code-review-20261002.md` | 代码审查报告：多余代码 · 重复效果代码 · 重构与模块化 · 风险（工作文档 · 2026-10-02） | 已确认/已实现（已交付报告） | 2026-10-02 | 12 KB / 130 行 | 2 |
| `docs/design/corona-mounts-20261002.md` | R 族两件新挂载件：垂暮级「待机护盾阵列」· 旗舰「聚焦阵列」（2026-10-03 · 二号 · 已落码 · 待船长验收） | 未标注 | 2026-10-02 | 16 KB / 204 行 | 0 |
| `docs/design/corona-pd-laser-20261002.md` | R 族势力件「PD激光」（激光近防炮）（2026-10-02 · 二号 · 待船长验收） | 未标注 | 2026-10-02 | 10 KB / 120 行 | 0 |
| `docs/design/fit-hold-row-20261002.md` | 装配页属性表补「货舱容量（装后）」＋ 装配页标签比对改单点（工作文档 · 2026-10-02） | 进行中（进行中 · 已落码待验收） | 2026-10-02 | 4 KB / 48 行 | 0 |
| `docs/design/mobile-wormhole-20261002.md` | 手机模式 · 虫洞探索界面全屏两栏 ＋ 货仓触摸拖拽（工作文档） | 进行中（进行中） | 2026-10-02 | 5 KB / 73 行 | 0 |
| `docs/design/player-bugfix-20261002.md` | 玩家报障三修（期望距离 · 技能加速自动续用）（工作文档） | 进行中（进行中） | 2026-10-02 | 5 KB / 60 行 | 0 |
| `docs/design/r-open-distance-20261002.md` | 开场距离被 R 族族格顶掉（2026-10-03 · 二号 · 已落码 · 待验收） | 未标注 | 2026-10-02 | 4 KB / 60 行 | 2 |
| `docs/design/refactor-modularization-20261002.md` | 按功能模块拆分（重构蓝图与批次台账 · 工作文档 · 2026-10-02） | 进行中（进行中） | 2026-10-02 | 51 KB / 605 行 | 0 |
| `docs/design/return-log-copy-20261002.md` | 返航/停机日志文案调整 ＋「正文 ≠ id」收口（工作文档 · 2026-10-02） | 待裁定（已落码 · 待船长验收） | 2026-10-02 | 10 KB / 106 行 | 1 |
| `docs/design/salvage-wreck-unit-and-target-20261002.md` | 打捞「捞了等于没捞」两处修（尾部不足 1 件 ＋ 陈旧打捞对象） | 未标注 | 2026-10-02 | 6 KB / 89 行 | 0 |
| `docs/design/starmap-zoom-20261002.md` | 星图放大 ＋ 扩大星系判定范围（工作文档） | 进行中（进行中） | 2026-10-02 | 5 KB / 67 行 | 0 |
| `docs/design/weekend-family-rotation-20261002.md` | 入侵族的选择：本期设为 R ＋ 下周起循环敌对势力（2026-10-02 · 二号 · 待验收） | 未标注 | 2026-10-02 | 4 KB / 59 行 | 0 |
| `docs/design/activity-gate-registry-20261001.md` | 主控活动登记表（实验室漏登记）· 2026-10-01 | 未标注 | 2026-10-01 | 23 KB / 231 行 | 2 |
| `docs/design/blackbox-copy-fix-20261001.md` | 首发黑匣通讯「谜质 → 装备」用词修正（工作文档） | 进行中（进行中） | 2026-10-01 | 5 KB / 61 行 | 0 |
| `docs/design/boost-autorenew-20261001.md` | 技能加速「自动续用」开关 ＋ 工业页标签顺序（工作文档） | 进行中（进行中） | 2026-10-01 | 6 KB / 84 行 | 0 |
| `docs/design/comms-export-20261001.md` | 通讯文案工作台（导出工具）· 2026-10-01 | 进行中（进行中） | 2026-10-01 | 5 KB / 67 行 | 1 |
| `docs/design/comms-import-20261001.md` | 通讯文案工作台 · 回写（船长改稿落地）· 2026-10-01 | 未标注 | 2026-10-01 | 5 KB / 83 行 | 0 |
| `docs/design/comms-param-fix-20261001.md` | 文案占位符漏出两处（工作文档） | 进行中（进行中） | 2026-10-01 | 6 KB / 73 行 | 0 |
| `docs/design/hud-industry-filter-20261001.md` | 工业 HUD 页：组装机书架筛选收口 ＋ 卡片溢出修复（工作文档） | 进行中（进行中） | 2026-10-01 | 8 KB / 89 行 | 0 |
| `docs/design/industry-line-parity-20261001.md` | 三条工业产线的逻辑对照 ＋ 生产两族口径落地（工作文档）· 2026-10-01 | 已确认/已实现（已落地） | 2026-10-01 | 24 KB / 288 行 | 2 |
| `docs/design/industry-manual-slot-guard-20261001.md` | 新工业 HUD 页：主控手动位守卫复原（工作文档） | 进行中（进行中） | 2026-10-01 | 6 KB / 75 行 | 0 |
| `docs/design/lab-comms-rewrite-20261001.md` | 首访实验室 · 黑市通讯正文重写（工作文档） | 进行中（进行中） | 2026-10-01 | 5 KB / 57 行 | 0 |
| `docs/design/voidcrystal-price-20261001.md` | 虚空晶一物一价（精炼面板修正）· 2026-10-01 | 未标注 | 2026-10-01 | 5 KB / 64 行 | 0 |
| `docs/design/weekend-faction-corona-20261001.md` | 设计案：入侵新敌对势力「光环科技 / Corona Systems」（参考远行星号 Remnants）（2026-10-01 · 二号） | 未标注 | 2026-10-01 | 131 KB / 1884 行 | 0 |
| `docs/design/weekend-family-name-20261001.md` | 入侵族名用正式称呼（R 族 = 光环）· 2026-10-01 | 未标注 | 2026-10-01 | 8 KB / 104 行 | 0 |
| `docs/design/announcement-draft-20260930.md` | 公告待审稿 · 2026-09-30 批次（实验室投产）（2026-09-30） | 未标注 | 2026-09-30 | 11 KB / 180 行 | 4 |
| `docs/design/beacon-parts-20260930.md` | 信号发射器配方改用零件（2026-09-30） | 未标注 | 2026-09-30 | 3 KB / 49 行 | 0 |
| `docs/design/copy-audit-20260930.md` | 文案审核批（全仓通讯与长文本 · 2026-09-30） | 进行中（进行中） | 2026-09-30 | 38 KB / 404 行 | 4 |
| `docs/design/fuel-activity-efficiency-20260930.md` | 各活动跃迁燃料效率体检（2026-09-30） | 未标注 | 2026-09-30 | 12 KB / 152 行 | 0 |
| `docs/design/fuel-cost-cap-20260930.md` | 燃料成本与罐容调整（2026-09-30） | 未标注 | 2026-09-30 | 7 KB / 96 行 | 1 |
| `docs/design/industry-console-design-20260930.md` | 工业模块 · HUD 设计案草稿（精炼炉 / 组装机 / 造船厂 / 实验室）（2026-09-30） | 未标注 | 2026-09-30 | 17 KB / 157 行 | 0 |
| `docs/design/lab-card-jump-20260930.md` | 实验室卡「去弄料」跳转 ＋ ⭐标记（工作文档） | 进行中（进行中） | 2026-09-30 | 4 KB / 55 行 | 1 |
| `docs/design/lab-consumables-20260930.md` | 实验室后续内容（信号发射器 · 突触加速剂）（2026-09-30） | 未标注（已上线） | 2026-09-30 | 19 KB / 227 行 | 4 |
| `docs/design/matter-tech-t5-20260930.md` | 谜质科技：精炼提速两支 ＋ T5 层首批（2026-09-30） | 未标注 | 2026-09-30 | 8 KB / 87 行 | 0 |
| `docs/design/wormhole-rarebox-mk2-20260930.md` | 虫洞稀有残骸高级箱：MK2 池被旧 MK3 回落池挡住（2026-09-30） | 未标注 | 2026-09-30 | 5 KB / 78 行 | 1 |
| `docs/design/announcement-draft-20260929.md` | 公告待审稿 · 2026-09-27 ~ 09-29 批次（2026-09-29） | 已确认/已实现（部分已批准并写入） | 2026-09-29 | 13 KB / 177 行 | 1 |
| `docs/design/drone-hit-gap-20260929.md` | 巨构导控塔效果改判：对方对机群的命中收窄 5%（2026-09-29） | 进行中（进行中） | 2026-09-29 | 6 KB / 101 行 | 0 |
| `docs/design/ecm-fleet-decay-20260929.md` | 墨潮电子舱 · 全队递减乘法（2026-09-29） | 已确认/已实现（已实现待验收） | 2026-09-29 | 5 KB / 75 行 | 1 |
| `docs/design/escort-drone-anchor-20260929.md` | 僚舰无人机锚点修复（2026-09-29） | 进行中（进行中） | 2026-09-29 | 8 KB / 117 行 | 0 |
| `docs/design/jump-fuel-20260929.md` | 跃迁燃料链（新精炼材料 · 实验室 · 返航加速）（2026-09-29） | 未标注 | 2026-09-29 | 13 KB / 120 行 | 3 |
| `docs/design/reclaim-share-20260929.md` | 夺回奖按投入比例结算（2026-09-29） | 未标注 | 2026-09-29 | 7 KB / 76 行 | 0 |
| `docs/design/t4-combat-price-20260929.md` | T4 战斗船价目对齐巨齿鲨（2026-09-29） | 进行中（进行中） | 2026-09-29 | 7 KB / 98 行 | 2 |
| `docs/design/whale-king-price-20260929.md` | 鲸王级价目对齐（2026-09-29） | 已确认/已实现（已实现待验收） | 2026-09-29 | 4 KB / 59 行 | 1 |
| `docs/design/bounty-ambush-20260928.md` | 入侵期悬赏照常 ＋ 取消遇袭抢信用点（2026-09-28） | 已确认/已实现（已实现） | 2026-09-28 | 5 KB / 61 行 | 1 |
| `docs/design/drone-range-20260928.md` | 无人机射程微调 ＋ 工作台 Excel 重导（2026-09-28） | 未标注（数值已改） | 2026-09-28 | 7 KB / 85 行 | 1 |
| `docs/design/encounter-sunk-ship-20260928.md` | 旗舰战沉船被撤退"复活"（2026-09-28 玩家报障） | 未标注（已修复） | 2026-09-28 | 5 KB / 63 行 | 1 |
| `docs/design/ironman-mobile-import-20260928.md` | 手机端换设备：铁人档导入被闸门拒 —— 存档重置 ＋ 模式框加「导入存档」（2026-09-28） | 未标注（已办） | 2026-09-28 | 5 KB / 73 行 | 1 |
| `docs/design/plug-slot-persist-20260928.md` | 扩槽插件上的装备"存不住"（2026-09-28 玩家报障） | 未标注（已修复） | 2026-09-28 | 4 KB / 49 行 | 1 |
| `docs/design/settlement-contract-desire-drone-20260928.md` | 结算口径契约 ＋ 期望距离记忆 ＋ 洞内机群战损读数（2026-09-28） | 未标注（前两件已办） | 2026-09-28 | 7 KB / 79 行 | 1 |
| `docs/design/coupling-audit-20260927.md` | 五大功能耦合性体检（2026-09-27 · 二号 · d2） | 未标注（待办 · 船长 2026-09-27） | 2026-09-27 | 7 KB / 88 行 | 0 |
| `docs/design/drone-deck-20260927.md` | 无人机储备甲板（新装备）— 工作文档 | 未标注 | 2026-09-27 | 13 KB / 181 行 | 1 |
| `docs/design/drone-rack-low-20260927.md` | 无人机扩舱件改归低槽 ＋ 掠袭机库 40 ＋ 两艘势力无人机调槽（2026-09-27） | 待裁定（已实现待船长验收） | 2026-09-27 | 6 KB / 83 行 | 1 |
| `docs/design/drone-range-20260927.md` | 无人机射程重排（2026-09-27） | 待裁定（已实现待船长验收） | 2026-09-27 | 5 KB / 74 行 | 1 |
| `docs/design/drone-shield-projector-20260927.md` | 新装备「无人机护盾投射仪」MK2 / MK3（2026-09-27） | 待裁定（已实现待船长验收） | 2026-09-27 | 7 KB / 78 行 | 2 |
| `docs/design/inventory-20260927.md` | 工作盘点：要做的 / 做一半的 / 没做完的（2026-09-27 · 三号 verify） | 进行中（进行中） | 2026-09-27 | 9 KB / 71 行 | 0 |
| `docs/design/l10n-core-zh-20260927.md` | 本地化批二：core 返回的裸中文 → id 制（虫洞链，2026-09-27 · 三号 verify） | 进行中（进行中） | 2026-09-27 | 7 KB / 93 行 | 0 |
| `docs/design/plug-blackbox-20260927.md` | 舰船插件进 Excel ＋ 章鱼人商店卖通用黑匣（2026-09-27 · 二号 · d2） | 已确认/已实现（已实现） | 2026-09-27 | 14 KB / 195 行 | 0 |
| `docs/design/plug-loss-20260927.md` | 插件两条缺陷（虫洞丢船的回收 · 装进低槽）— 工作文档 | 未标注 | 2026-09-27 | 4 KB / 63 行 | 0 |
| `docs/design/steam-packaging-20260927.md` | Steam 打包与上传（2026-09-27 · 一号 · main） | 未标注（第一步已落码并本机验证通过） | 2026-09-27 | 6 KB / 84 行 | 0 |
| `docs/design/wh-auto-loot-20260927.md` | 虫洞自动探索：产出种类不对（货柜只有安全柜 ＋ 不给谜质）— 工作文档 | 未标注 | 2026-09-27 | 9 KB / 152 行 | 0 |
| `docs/design/wreck-log-20260927.md` | 通讯「沉船记录」（2026-09-27） | 待裁定（已实现待船长验收） | 2026-09-27 | 3 KB / 43 行 | 1 |
| `docs/design/announcement-draft-20260926-battleships.md` | 公告待审稿 · 两艘新战列舰入列（2026-09-26） | 待裁定（待船长审核——按 AGENTS.md） | 2026-09-26 | 4 KB / 48 行 | 3 |
| `docs/design/ecm-stacking-copy-20260926.md` | 报障修正：墨潮电子舱卡面「全额叠加」＋ 缺最短射程 3,000 m（2026-09-26 · 二号 · d2） | 待裁定（已实现 · 待船长验收） | 2026-09-26 | 4 KB / 49 行 | 1 |
| `docs/design/industry-ui-opt-20260926.md` | 工业界面优化批 ＋ 组装机/造船厂筛选合并（2026-09-26 · 二号 · d2） | 已确认/已实现（已实现并合入的界面规则保留为现行入口） | 2026-09-26 | 9 KB / 95 行 | 0 |
| `docs/design/plug-cargo-and-fit-slot-20260926.md` | 报障两条：插件装货仓再卸货「不见了」＋ 所有船的插件显示成同一套（2026-09-26 · 二号 · d2） | 待裁定（已实现 · 待船长验收） | 2026-09-26 | 5 KB / 66 行 | 1 |
| `docs/design/ship-plug-20260926.md` | 舰船插件（2026-09-26） | 已确认/已实现（已实现并合入） | 2026-09-26 | 14 KB / 139 行 | 5 |
| `docs/design/ship-wreck-20260926.md` | 玩家舰船残骸（含加固结构插件回收接口）（2026-09-26） | 已确认/已实现（已实现并合入） | 2026-09-26 | 11 KB / 138 行 | 3 |
| `docs/design/spore-allfoes-gate-20260925.md` | 孢子导弹巢「全体攻击」：主目标未命中不再阻断副目标（2026-09-25） | 进行中（进行中 —— 改动已落码、六道闸门待） | 2026-09-25 | 4 KB / 67 行 | 0 |
| `docs/design/ui-shell-bottom-nav-20260925.md` | 界面外壳：双布局、导航与手机适配 | 已确认/已实现（两套外壳已实现并合入） | 2026-09-25 | 7 KB / 74 行 | 0 |
| `docs/design/copy-jargon-20260924.md` | 工作文档 · 玩家可见文案里的「开发字眼」清理（2026-09-24 · 三号） | 未标注（两批全部落码并过闸门） | 2026-09-24 | 8 KB / 67 行 | 0 |
| `docs/design/shield-field-cpu-20260924.md` | 护盾充能力场装置 MK2 / MK3 的 CPU 占用上调（2026-09-24） | 进行中（进行中 —— 改动已落码） | 2026-09-24 | 3 KB / 45 行 | 1 |
| `docs/design/weekend-invasion-m2-20260924.md` | 周末入侵 M2 · 三族入侵者与各自 T5 旗舰（2026-09-24 · 进行中） | 进行中（进行中 —— 逐族落地） | 2026-09-24 | 26 KB / 274 行 | 0 |
| `docs/design/skills-merge-20260923.md` | 技能页合并（旧目录 → 科技树页）· 2026-09-23 | 未标注（已落码） | 2026-09-23 | 8 KB / 79 行 | 1 |
| `docs/design/wh-spawn-layer7-20260923.md` | 虫洞：强度增幅上调 ＋ 第 7 层起「逐回合刷怪」（2026-09-23） | 进行中（进行中 —— ①数值回调已确认并落码） | 2026-09-23 | 10 KB / 98 行 | 1 |
| `docs/design/archived-window-embed-20260922.md` | 归档备用：窗口化 / 嵌入主区 这一整套界面改动（2026-09-22） | 未标注（已封存 · 备用） | 2026-09-22 | 9 KB / 104 行 | 0 |
| `docs/design/hold-ux-20260922.md` | 洞内货仓操作体验四条（2026-09-22） | 未标注（四条已全部落码） | 2026-09-22 | 9 KB / 99 行 | 1 |
| `docs/design/import-save-edge-20260922.md` | 网页版导入存档"没反应"：取消判定竞态（2026-09-22） | 进行中（进行中） | 2026-09-22 | 3 KB / 39 行 | 0 |
| `docs/design/offline-cap-skill-20260922.md` | 离线结算上限：技能加成与「超出上限」读数同源（2026-09-22） | 进行中（进行中） | 2026-09-22 | 2 KB / 36 行 | 0 |
| `docs/design/parts-hint-20260922.md` | (无一级标题) | 未标注 | 2026-09-22 | 3 KB / 39 行 | 0 |
| `docs/design/skilltree-prereq-adopt-20260922.md` | 技能树：补采用船长在 Excel 里改的「前置」关系（2026-09-22） | 进行中（进行中） | 2026-09-22 | 4 KB / 53 行 | 0 |
| `docs/design/achievements-20260920.md` | 成就系统（两批均已完成）— 设计稿（2026-09-20） | 已确认/已实现（两批都已完成并合入 main） | 2026-09-20 | 11 KB / 144 行 | 0 |
| `docs/design/battle-speed-20260919.md` | 战斗倍速（挂起）· 2026-09-19 | 未标注（挂起） | 2026-09-19 | 3 KB / 38 行 | 0 |
| `docs/design/blueprint-shelf-filter-20260919.md` | 报障修复：蓝图书架「选舰船蓝图 / 消耗品蓝图 ⇒ 卡片列表变空」 · 2026-09-19 | 进行中（进行中） | 2026-09-19 | 6 KB / 86 行 | 0 |
| `docs/design/dead-ship-revive-20260919.md` | 报障修复：阵亡（已损毁）单位被维修脉冲复活 · 2026-09-19 | 进行中（进行中） | 2026-09-19 | 5 KB / 56 行 | 0 |
| `docs/design/filters-audit-20260919.md` | 全仓筛选标签盘点（供船长审核与统一口径） · 2026-09-19 | 进行中（进行中） | 2026-09-19 | 38 KB / 403 行 | 0 |
| `docs/design/fit-hit-rate-20260919.md` | 装配页补「命中率」属性（2026-09-19） | 进行中（进行中） | 2026-09-19 | 4 KB / 45 行 | 0 |
| `docs/design/foe-de-retune-20260919.md` | D/E 族数值批：D 族远端 0.2 · E 族构成改爆炸 60/动能 40（2026-09-19 · 二号） | 进行中（进行中） | 2026-09-19 | 5 KB / 44 行 | 0 |
| `docs/design/foe-mount-entry-level-20260919.md` | 敌方挂载件「条目级」口径收敛 · A 族冲锋件与劫掠电子舰（2026-09-19） | 进行中（进行中） | 2026-09-19 | 3 KB / 45 行 | 0 |
| `docs/design/foe-support-call-20260919.md` | 支援呼叫装置 · 守墓王座舰（陵墓王庭）（2026-09-19） | 进行中（进行中） | 2026-09-19 | 9 KB / 111 行 | 0 |
| `docs/design/fragment-redeem-entry-20260919.md` | 碎片兑现入口：物品页「逆向解锁」（2026-09-19 · 二号 · 玩家报障修） | 进行中（进行中） | 2026-09-19 | 4 KB / 42 行 | 0 |
| `docs/design/wormhole-box-tier-nebula-20260919.md` | 图纸货柜按层分档 + 星云占比随层递增（2026-09-19） | 进行中（进行中） | 2026-09-19 | 5 KB / 88 行 | 0 |
| `docs/design/wreck-groups-20260919.md` | 残骸合并：按「来源种族 × 来源地区」（2026-09-19 · 二号） | 已确认/已实现（已实现并合入） | 2026-09-19 | 12 KB / 110 行 | 2 |
| `docs/design/wreck-rare-color-20260919.md` | 稀有残骸 / 普通残骸按图标颜色区分 · 2026-09-19 | 进行中（进行中） | 2026-09-19 | 3 KB / 44 行 | 0 |
| `docs/design/wh-descend-at-exit-20260918.md` | 虫洞「深入下一层」加位置门槛：必须站在下一层入口（船长 2026-09-18）· 工作文档 | 进行中（进行中） | 2026-09-18 | 4 KB / 56 行 | 0 |
| `docs/design/civilian-hp-20260915.md` | 非战斗舰血量提档（同档官方战斗舰总血中位 ×0.8） | 已确认/已实现（已确认） | 2026-09-15 | 5 KB / 92 行 | 0 |
| `docs/design/desire-band-20260915.md` | 默认期望交距：中段 → 射程带高位（星图与洞内统一 0.8；洞内近战开局另守中段 0.5） | 未标注 | 2026-09-15 | 7 KB / 85 行 | 2 |
| `docs/design/system-scan-unattended-20260915.md` | 星系扫描无人化（扫描艇 · 不占主控 · 完成待查看）—— 2026-09-15 船长定案 | 已确认/已实现（已确认 · 已落码） | 2026-09-15 | 7 KB / 84 行 | 0 |
| `docs/design/wormhole-foe-variety-20260915.md` | 洞内敌卡扩充（一族三档 + 新舰）· 2026-09-15 | 已确认/已实现（已确认） | 2026-09-15 | 28 KB / 298 行 | 0 |
| `docs/design/battle-arrival-window-20260914.md` | 战斗入场窗口（动画没结束不开火）— 2026-09-14 船长裁定 · 已确认 | 已确认/已实现（已确认） | 2026-09-14 | 10 KB / 143 行 | 0 |
| `docs/design/battle-report-20260914.md` | 战报改造（2026-09-14 · 状态：已确认） | 已确认/已实现（已确认） | 2026-09-14 | 7 KB / 90 行 | 0 |
| `docs/design/exclusive-market-20260914.md` | 专属内容上市场（只收不卖）＋ 专属无人机一次性图纸（2026-09-14 · 状态：已确认） | 已确认/已实现（已确认） | 2026-09-14 | 7 KB / 76 行 | 0 |
| `docs/design/fit-presets-20260914.md` | 装配方案（预设）：保存当前装配 / 套用预设（2026-09-14） | 未标注 | 2026-09-14 | 10 KB / 117 行 | 1 |
| `docs/design/foe-c-range-20260914.md` | C 族（虫子）全族射程 +1000 · 目标距离不变（2026-09-14） | 未标注 | 2026-09-14 | 13 KB / 181 行 | 2 |
| `docs/design/foe-charge-20260914.md` | 敌冲锋改判：逐单位 · 自身命中解除 · 倍率 3 / 1.5 · 冷却 10 秒（2026-09-14） | 未标注 | 2026-09-14 | 11 KB / 129 行 | 2 |
| `docs/design/handbook-market-jump-20260914.md` | 手册 · 图鉴详情加「↖ 查看市场」（2026-09-14） | 未标注 | 2026-09-14 | 5 KB / 69 行 | 0 |
| `docs/design/handbook-subnav-20260914.md` | 手册「玩法速览 / 航行须知」子页面导航 + 正文拆段 | 已确认/已实现（已确认） | 2026-09-14 | 5 KB / 78 行 | 0 |
| `docs/design/micro-warp-engine-20260914.md` | 微型跃迁引擎（中槽短爆发推进 · 2026-09-14 船长定 · 已确认 · 已落码） | 已确认/已实现（口径已确认） | 2026-09-14 | 8 KB / 93 行 | 0 |
| `docs/design/ore-mineral-rename-20260914.md` | 原矿 / 原材料改名：EVE 撞名脱钩（2026-09-14 · 二号 · d2） | 已确认/已实现（已确认） | 2026-09-14 | 7 KB / 83 行 | 0 |
| `docs/design/ship-warehouse-20260914.md` | 舰船仓库（2026-09-14 · 状态：已确认） | 已确认/已实现（已确认） | 2026-09-14 | 9 KB / 110 行 | 2 |
| `docs/design/skill-event-mysticism-20260914.md` | 技能改判：事件分红学 → 事件玄学（rank 2→5 · 移入探索组 · 新增「虫洞空白地点 −20%」） | 已确认/已实现（已确认） | 2026-09-14 | 6 KB / 78 行 | 0 |
| `docs/design/void-chain-20260914.md` | 洞内产出链：虚空母矿 / 虚空晶「只收不卖」＋ 虚空晶产出半量（2026-09-14） | 未标注 | 2026-09-14 | 6 KB / 78 行 | 0 |
| `docs/design/warp-computer-20260914.md` | 跃迁计算机（低槽支援件 · MK2 +20% / MK3 +35% · 多装递减）（2026-09-14） | 未标注 | 2026-09-14 | 8 KB / 101 行 | 0 |
| `docs/design/wormhole-ai-core-drop-20260914.md` | 虫洞 · 遗迹打捞掉落 AI 核心（2026-09-14 · 状态：已确认） | 已确认/已实现（已确认） | 2026-09-14 | 9 KB / 122 行 | 0 |
| `docs/design/wormhole-battle-view-20260914.md` | 洞内战斗视图：敌卡口径修（敌族图形/动画 · 开局机位）（2026-09-14） | 未标注 | 2026-09-14 | 5 KB / 60 行 | 0 |
| `docs/design/wormhole-bp-box-20260914.md` | 虫洞遗迹打捞新增「图纸货柜」（2026-09-14 · 二号 · d2） | 已确认/已实现（已确认） | 2026-09-14 | 7 KB / 87 行 | 1 |
| `docs/design/wormhole-discovery-scan-20260914.md` | 虫洞发现线：扫描虫洞 / 囤积 / 自动探索（2026-09-14 船长逐条定案 · 已确认 · 三批全落码） | 未标注（口径已全部确认） | 2026-09-14 | 34 KB / 335 行 | 0 |
| `docs/design/wormhole-launch-20260914.md` | 虫洞上线动作清单（2026-09-14 · 进行中） | 未标注 | 2026-09-14 | 7 KB / 68 行 | 1 |
| `docs/design/handbook-warehouse-filter-20260913.md` | 手册图鉴 / 物品页仓库 · 筛选（2026-09-13） | 已确认/已实现（已确认并实现） | 2026-09-13 | 8 KB / 89 行 | 0 |
| `docs/design/price-ladder-20260913.md` | 舰船价位阶梯重排（T3 起非战斗线 + 装甲线）· T5 旗舰基准 · 声望按档（2026-09-13 · 二号 · d2） | 已确认/已实现（已确认 · 已落码） | 2026-09-13 | 14 KB / 211 行 | 3 |
| `docs/design/scout-cruiser-20260913.md` | 鹦鹉螺级测绘巡洋舰（协会测绘处 · T3 侦察舰）· 设计稿（2026-09-13 · 二号 · d2） | 已确认/已实现（已确认 · 已落码） | 2026-09-13 | 11 KB / 147 行 | 0 |
| `docs/design/t4-battleship-20260913.md` | T4 战列舰「巨齿鲨级」定案 + T4 档价位与全舰工期阶梯重排（2026-09-13 · 二号 · d2） | 已确认/已实现（已确认 · 已落码） | 2026-09-13 | 16 KB / 216 行 | 1 |
| `docs/design/wormhole-exclusive-20260913.md` | 终局玩法「虫洞」· 掉落物设计（虫洞专属装备 / 舰船 / 一次性图纸）· 设计稿 | 未标注（设计稿 · 船长逐条裁定已并入 §0） | 2026-09-13 | 74 KB / 793 行 | 3 |
| `docs/design/wormhole-family-review-20260913.md` | 虫洞族专属内容 · 按族总览（装备 + 舰船） | 未标注（2026-09-13 全部已落码） | 2026-09-13 | 17 KB / 111 行 | 0 |
| `docs/design/wormhole-fleet-optimum-20260913.md` | 虫洞 · 最优配置探索（2026-09-13 · 二号） | 未标注 | 2026-09-13 | 34 KB / 494 行 | 2 |
| `docs/design/wormhole-grid-plan-nebula-20260913.md` | 虫洞 · 层间盘面（遗迹下限 / 空占比随层降）+ 星云机制（2026-09-13 · 二号） | 未标注（已按船长三条裁定落码） | 2026-09-13 | 13 KB / 168 行 | 0 |
| `docs/design/wormhole-ships-review-20260913.md` | 虫洞专属舰船 · 数值审查表（15 艘） | 未标注（数据上桌） | 2026-09-13 | 18 KB / 162 行 | 0 |
| `docs/design/haul-security-and-ambush-repair-20260912.md` | 低安运输批：长途运输报酬重标 + 遇袭后自动维修（2026-09-12 · 二号） | 已确认/已实现（已确认并实现） | 2026-09-12 | 10 KB / 124 行 | 0 |
| `docs/design/p0-ai-cargo-capacity-20260912.md` | P0 结案：采矿船「货仓没满就返航」——AI 副船满舱判定的漏技能副本（2026-09-12 · 二号） | 已确认/已实现（已确认） | 2026-09-12 | 5 KB / 60 行 | 0 |
| `docs/design/wormhole-extraction-endgame-20260912.md` | 终局玩法「虫洞」（搜打撤底层）· 设计稿 | 未标注 | 2026-09-12 | 198 KB / 1926 行 | 10 |
| `docs/design/comms-20260911.md` | 通讯（通讯录）系统 · 设计稿（2026-09-11） | 已确认/已实现（已确认） | 2026-09-11 | 66 KB / 668 行 | 2 |
| `docs/design/cpu-coprocessor-20260911.md` | 协处理器（低槽 CPU 预算扩容件）· 2026-09-11 | 已确认/已实现（已确认并已实现） | 2026-09-11 | 10 KB / 121 行 | 0 |
| `docs/design/foe-baseline-audit-20260911.md` | 敌人数值复核：多装配对照 + 标准复核配置集（2026-09-11 · 已确认口径） | 未标注（纯测量批 · 未改任何数值） | 2026-09-11 | 16 KB / 205 行 | 7 |
| `docs/design/foe-drone-system-20260911.md` | 敌方无人机（机群）系统 · 机制批设计稿（2026-09-11 · 待船长逐条裁） | 未标注 | 2026-09-11 | 36 KB / 418 行 | 2 |
| `docs/design/foe-faction-a-numbers-20260911.md` | A 族数值落地方案（2026-09-11 · 已确认） | 未标注 | 2026-09-11 | 58 KB / 683 行 | 8 |
| `docs/design/foe-faction-a-pirate-20260911.md` | A 族「海盗舰系」族特色 · 对账与调整方案（2026-09-11 · 讨论中） | 未标注 | 2026-09-11 | 7 KB / 99 行 | 0 |
| `docs/design/foe-faction-b-scavenger-20260911.md` | B 族设定卡 · 武装拾荒者（2026-09-11 · 已确认） | 已确认/已实现（已确认 · 已落码） | 2026-09-11 | 25 KB / 278 行 | 8 |
| `docs/design/foe-faction-c-alien-20260911.md` | C 族「异形生物」族格 · 现状对账与待裁清单（2026-09-11 · 第一步 + 第二批均已落码） | 未标注 | 2026-09-11 | 51 KB / 531 行 | 6 |
| `docs/design/foe-faction-d-gravekeeper-20260911.md` | D 族「守墓古舰」设定卡（2026-09-11 · 已确认） | 未标注 | 2026-09-11 | 16 KB / 207 行 | 7 |
| `docs/design/foe-faction-d-ships-20260911.md` | D 族「守墓古舰」舰船（舰级）设定稿（2026-09-11 · 已确认 · 已落码 · 已验收） | 未标注 | 2026-09-11 | 31 KB / 396 行 | 3 |
| `docs/design/foe-faction-e-titan-20260911.md` | E 族「泰坦巨构」设定卡（2026-09-11 · 已确认） | 未标注 | 2026-09-11 | 29 KB / 329 行 | 5 |
| `docs/design/foe-faction-f-retired-20260911.md` | F 族「制式巡逻」废弃与并入 A 族 · 记录件（2026-09-11 · 已确认） | 未标注 | 2026-09-11 | 9 KB / 131 行 | 4 |
| `docs/design/foe-faction-g-exiles-20260911.md` | G 族「鱿烬亡军」设定卡（2026-09-11 · 已确认） | 未标注 | 2026-09-11 | 24 KB / 276 行 | 4 |
| `docs/design/foe-pending-index-20260911.md` | 敌族待办统一总表（2026-09-11 · 全仓唯一入口） | 未标注 | 2026-09-11 | 29 KB / 128 行 | 11 |
| `docs/design/foe-reinforce-20260911.md` | 单波次内增援（2026-09-11） | 已确认/已实现（已实现 · 未启用） | 2026-09-11 | 10 KB / 145 行 | 1 |
| `docs/design/foe-ship-config-pilot-20260911.md` | 敌舰配置表 · A 族试点批次（2026-09-11 · 设计总结，待船长确认） | 已确认/已实现（已确认 · 已实现） | 2026-09-11 | 25 KB / 350 行 | 3 |
| `docs/design/foe-ship-config-table-20260911.md` | 敌舰配置表（舰级表）· 设计草案（2026-09-11 · 讨论中，未动工） | 未标注 | 2026-09-11 | 7 KB / 110 行 | 2 |
| `docs/design/npc-factions-20260911.md` | NPC 势力档案（协会侧）· 设定与口径（2026-09-11 船长定） | 已确认/已实现（已确认） | 2026-09-11 | 8 KB / 93 行 | 3 |
| `docs/design/p0-2-engagement-20260911.md` | P0-2「开战距离 / 先手」提案与预演（2026-09-11 · 二号） | 历史留档（提案部分为历史依据） | 2026-09-11 | 26 KB / 288 行 | 0 |
| `docs/design/p0-foe-desired-range-20260911.md` | P0 · 敌方期望交距改取「舰级自身射程带」（2026-09-11 · 已裁决 · 已落码） | 未标注（船长 2026-09-11 采纳） | 2026-09-11 | 19 KB / 243 行 | 6 |
| `docs/design/steam-store-draft-20260911.md` | Steam 商店页文案 · 终稿（2026-09-11，三号撰稿；口径已由船长裁决） | 已确认/已实现（口径已确认） | 2026-09-11 | 9 KB / 160 行 | 0 |
| `docs/design/ai-command-center-unified-20260910.md` | AI 指挥中心统一指派全部 AI 活动（状态：已确认，2026-09-10 船长拍板；一号实现） | 已确认/已实现（已确认） | 2026-09-10 | 7 KB / 77 行 | 0 |
| `docs/design/assembly-loop-card-level-20260910.md` | 组装机「循环制造」上移到卡片级（2026-09-10 船长定；状态：已确认并实现） | 已确认/已实现（已确认并实现） | 2026-09-10 | 8 KB / 97 行 | 1 |
| `docs/design/blueprint-rate-20260910.md` | 蓝图获取速率调整（碎片门槛下调 · 市场蓝图书权重 5% · 蓝图单寿命 6 小时） | 已确认/已实现（已确认） | 2026-09-10 | 8 KB / 107 行 | 0 |
| `docs/design/bounty-tasks-20260910.md` | 赏金任务 · 敌人窝点（2026-09-10 船长定稿） | 已确认/已实现（已确认） | 2026-09-10 | 33 KB / 344 行 | 4 |
| `docs/design/c6-drone-vs-gun-20260910.md` | C6 无人机流 vs 炮击流：高槽伤害比例评估（2026-09-10，大鲸鱼二号） | 未标注（评估完成 + 第一轮调整） | 2026-09-10 | 15 KB / 213 行 | 0 |
| `docs/design/drone-combat-animation-20260910.md` | 无人机战斗动画 + 损毁系统（2026-09-10 船长逐轮拍板，状态：已确认） | 已确认/已实现（已确认） | 2026-09-10 | 13 KB / 138 行 | 4 |
| `docs/design/drone-losses-20260910.md` | 无人机可被击落（2026-09-10，已确认并实施） | 已确认/已实现（船长已确认并实施） | 2026-09-10 | 24 KB / 269 行 | 5 |
| `docs/design/enemy-speed-retune-20260910.md` | 敌速重标（2026-09-10 · 状态：已确认并实现） | 已确认/已实现（已确认并实现） | 2026-09-10 | 27 KB / 410 行 | 0 |
| `docs/design/faction-tactic-20260910.md` | 族系战术改判 + 能量卡火力重标（2026-09-10 · 状态：已确认并实现） | 已确认/已实现（已确认并实现） | 2026-09-10 | 9 KB / 154 行 | 0 |
| `docs/design/foe-faction-identity-20260910.md` | 敌族特色 · 设定草案（2026-09-10 · 逐族商讨中） | 未标注 | 2026-09-10 | 24 KB / 203 行 | 7 |
| `docs/design/market-order-cross-20260910.md` | 挂单瞬间吃簿：与现有簿面对冲的挂单立即成交（状态：已确认，2026-09-10 船长拍板；一号实现） | 已确认/已实现（已确认） | 2026-09-10 | 5 KB / 57 行 | 0 |
| `docs/design/market-pool-liquidity-20260910.md` | 市场物品池按玩家产能标定（流通性体检）· 2026-09-10 · 状态：已确认并实现 | 已确认/已实现（已确认并实现） | 2026-09-10 | 9 KB / 117 行 | 0 |
| `docs/design/mixed-damage-20260910.md` | 敌方混伤（2026-09-10 · 状态：已确认并实现） | 已确认/已实现（已确认并实现） | 2026-09-10 | 4 KB / 53 行 | 1 |
| `docs/design/mixed-damage-review-20260910.md` | 敌方混伤副作用复核（2026-09-10 · 状态：复核完成，数值待船长裁决） | 未标注（复核完成） | 2026-09-10 | 28 KB / 389 行 | 6 |
| `docs/design/player-marks-20260910.md` | 玩家标记（收藏）· 默认排序置顶（状态：已确认，2026-09-10 船长拍板；一号实现） | 已确认/已实现（已确认） | 2026-09-10 | 5 KB / 76 行 | 0 |
| `docs/design/shipwin-scenes-20260910.md` | 舰船状态窗 · 场景背景系统（2026-09-10，含扩展接口约定） | 未标注 | 2026-09-10 | 3 KB / 42 行 | 0 |
| `docs/design/thruster-charge-20260910.md` | 推进器周期爆发 + 高威胁近战敌突进（2026-09-10 · 状态：已确认并实现） | 已确认/已实现（已确认并实现） | 2026-09-10 | 10 KB / 126 行 | 5 |
| `docs/design/timeout-defeat-20260910.md` | 战斗超时判负（2026-09-10 · 状态：已确认并实现） | 已确认/已实现（已确认并实现） | 2026-09-10 | 8 KB / 141 行 | 4 |
| `docs/design/ammo-mk2-20260909.md` | 弹药 MK2（高级弹药 + 出战选档）设计稿 | 已确认/已实现（已确认） | 2026-09-09 | 10 KB / 111 行 | 1 |
| `docs/design/departure-sort-20260909.md` | 出港三页排序下拉（状态：已确认，2026-09-09 船长拍板；二号实现） | 已确认/已实现（已确认） | 2026-09-09 | 2 KB / 32 行 | 0 |
| `docs/design/foe-unit-naming-20260909.md` | 敌舰单位显示名（舰种名 × 规格词缀） | 已确认/已实现（已确认·已实现） | 2026-09-09 | 3 KB / 43 行 | 1 |
| `docs/design/market-rarity-tier-20260909.md` | 市场数字稀有度（隐藏档 · 稀有订单分层）设计稿 | 已确认/已实现（已确认并落地） | 2026-09-09 | 5 KB / 65 行 | 0 |
| `docs/design/wave-battles-20260909.md` | 多波次敌人设定(低安顶段悬赏)设计稿(2026-09-09;已确认并实现·待验收/待发布) | 未标注 | 2026-09-09 | 12 KB / 131 行 | 3 |
| `docs/design/assets/stellar-samples-20261009/README.md` | PixelPlanets 三类天体样片 | 未标注（原静态审查样片保留） | — | 2 KB / 29 行 | 44 |
| `docs/design/b3-flavor-content.md` | B3.1 星系/敌群特色残骸产出 · 数值表（2026-09-08 已确认，收尾归档） | 已确认/已实现（已收尾归档） | — | 7 KB / 82 行 | 0 |
| `docs/design/b3-salvage.md` | B3 残骸打捞与回收系统（设计总结 · 已实现，2026-09-05 全链落地） | 未标注 | — | 12 KB / 122 行 | 3 |
| `docs/design/bounty-insurance.md` | 连续作战保险：带伤预警 + 战内自动撤退（已确认 2026-09-08） | 已确认/已实现（已确认并落地） | — | 5 KB / 65 行 | 0 |
| `docs/design/captain-skill-audit-batch.md` | 船长技能/UX 审核批次（2026-09-08 工作台审阅后问题单）— 全量映射与分批计划 | 进行中（分卷进行中） | — | 46 KB / 452 行 | 1 |
| `docs/design/deliver-trip-and-station-gating.md` | 建站交付航线 + 市场成交静默 + 市场蓝图标识 + 未建成副站彻底收口（2026-09-08 定稿） | 已确认/已实现（已确认） | — | 5 KB / 69 行 | 0 |
| `docs/design/human-revival-station.md` | 第二阶段：人类复苏与玩家空间站 | 待裁定（待审） | — | 32 KB / 293 行 | 35 |
| `docs/design/industry-ai-slot-expansion.md` | 工业产能扩容：AI 核心阶梯与工业专用工位（2026-09-08 定稿） | 已确认/已实现（已确认） | — | 5 KB / 62 行 | 1 |
| `docs/design/manufacture-refine-worker-econ.md` | 工业工位收益体检与展示（组装机 + 精炼炉，2026-09-08 定稿） | 已确认/已实现（已确认） | — | 6 KB / 93 行 | 0 |
| `docs/design/power-ladder-rework.md` | 战力阶梯拉长：威胁曲线重标 + 装备解锁闸门（设计稿 · 2026-09-06 立稿） | 未标注 | — | 41 KB / 484 行 | 10 |
| `docs/design/ship-size-tier-rework.md` | 舰船尺寸分级重构 + 巡洋舰线(设计定稿 v3,2026-09-09 船长逐轮拍板;状态:已确认并实现、已合入 main) | 已确认/已实现（已确认并实现、已合入 main） | — | 13 KB / 153 行 | 2 |
| `docs/design/station-discussions.md` | 人类复苏、空间站与结局讨论目录 | 未标注 | — | 22 KB / 115 行 | 52 |
| `docs/design/stock-exchange-events-64-catalog.md` | 64 事件目录（16 剧本 × 4 强度，实现用文案表） | 未标注 | — | 5 KB / 71 行 | 0 |
| `docs/design/substation-hub-return.md` | 已建成副空间站 = 母港镜像 + 自动返航最近站（状态：已确认） | 已确认/已实现（已确认） | — | 4 KB / 43 行 | 0 |
| `docs/design/t1-activity-window.md` | T1 顶部活动窗口（状态：已确认） | 已确认/已实现（已确认） | — | 4 KB / 55 行 | 0 |
| `docs/design/t2-skill-queue.md` | T2 技能队列改造（状态：已确认） | 已确认/已实现（已确认） | — | 5 KB / 61 行 | 0 |
| `docs/design/t3-cargo-ownership.md` | T3 货仓归属与副船查看（状态：已确认） | 已确认/已实现（已确认） | — | 3 KB / 47 行 | 0 |
| `docs/design/t5-sell-guard.md` | T5-A 舰队交互：卖船防护与船型配色（状态：已确认 · ⚠ 部分条款 2026-09-14 改判，见文末） | 已确认/已实现（已确认 · ⚠ 部分条款 2026-） | — | 5 KB / 70 行 | 1 |
| `docs/design/t5b-fleet-instances.md` | T5-B 重复舰船：舰队实例化（uid + 自动编号 + 自由改名）（状态：已确认并实现） | 已确认/已实现（已确认并实现） | — | 6 KB / 73 行 | 1 |
| `docs/design/t6-log-colors.md` | T6 事件日志分类修正与配色（状态：已确认） | 已确认/已实现（已确认） | — | 2 KB / 44 行 | 0 |
| `docs/design/t9-substations.md` | T9 副空间站 + 通讯对话系统（状态：已确认；2026-09-06 到站挂点改道） | 已确认/已实现（已确认） | — | 5 KB / 51 行 | 2 |
| `docs/design/task-board-v24.md` | 任务中心·时效任务板（资源 / 快递）设计收口（状态：已收尾） | 已确认/已实现（已收尾） | — | 3 KB / 40 行 | 0 |
| `docs/design/v11-random-events.md` | V11 设计：随机事件系统（已实现） | 未标注（用户 2026-09-04 逐条拍板） | — | 4 KB / 55 行 | 0 |
| `docs/design/v12-combat.md` | V12 设计：实时战斗引擎（统一状态机 · 编队单位模型） | 未标注 | — | 22 KB / 197 行 | 3 |
| `docs/design/v12a-starmap.md` | V12a 设计：星图 v2 定稿（20 星系 × 27 航线 + 布局编辑器） | 已确认/已实现（已确认） | — | 3 KB / 41 行 | 0 |
| `docs/design/v12b-travel-warp.md` | V12b 设计：星图航行跃迁（warp × 航行加速技能族） | 已确认/已实现（已确认） | — | 6 KB / 87 行 | 0 |
| `docs/design/v13-exploration.md` | V13 设计：星图探索系统（迷雾 · 点亮 · 扫描探索） | 已确认/已实现（已确认） | — | 7 KB / 97 行 | 0 |
| `docs/design/v15-debug.md` | V15 设计：调试模式（开发工具 · 1 秒化 + 离线快进） | 已确认/已实现（已确认） | — | 3 KB / 42 行 | 0 |
| `docs/design/v16-tiering.md` | V16 设计：星图空间分层 + 矿带复合化（悬赏/产出按空间难度重排） | 已确认/已实现（已确认） | — | 6 KB / 81 行 | 0 |
| `docs/design/v18.1-support.md` | V18.1 设计总结：支援装备 + 叠加收敛（取消同类唯一 · 已确认实施） | 已确认/已实现（已确认） | — | 9 KB / 103 行 | 0 |
| `docs/design/v18b2-lasers.md` | V18B-2 设计总结：激光炮武器族（能量系形态 · 已确认实施） | 已确认/已实现（已确认） | — | 5 KB / 80 行 | 0 |
| `docs/design/v9-market.md` | V9 设计：市场系统（已实现） | 未标注 | — | 22 KB / 201 行 | 1 |
| `docs/design/weekend-invasion.md` | 周末入侵活动（常设设计） | 未标注 | — | 71 KB / 484 行 | 17 |

## 二、其它（docs 根目录） —— 3 份

| 文档 | 标题 | 状态 | 日期 | 体量 | 被引（文档） |
|---|---|---|---|---|---|
| `docs/boot-codes.md` | 载入自检代号 | 未标注 | — | 7 KB / 52 行 | 5 |
| `docs/development-conventions-changelog.md` | 开发约定维护记录 | 未标注 | — | 23 KB / 184 行 | 6 |
| `docs/l10n-pending.md` | 英文本地化记录 | 未标注 | — | 443 KB / 5968 行 | 55 |

## 五、专题：战斗数据（design/battle-data） —— 1 份

| 文档 | 标题 | 状态 | 日期 | 体量 | 被引（文档） |
|---|---|---|---|---|---|
| `docs/design/battle-data/p41-drone-readings-20260912.md` | P-41 机群批标定轮 · 读数（2026-09-12 · 二号 d2） | 未标注 | 2026-09-12 | 7 KB / 88 行 | 1 |

## 八、测试档说明（test-saves） —— 2 份

| 文档 | 标题 | 状态 | 日期 | 体量 | 被引（文档） |
|---|---|---|---|---|---|
| `docs/test-saves/fleet-presets-20261107.md` | 编队预设验证档 | 未标注 | 2026-11-07 | 1 KB / 13 行 | 1 |
| `docs/test-saves/README.md` | 测试门槛存档（Test Saves） | 未标注 | — | 83 KB / 847 行 | 44 |

## 六、专题：舰船美术（design/ship-battle-art） —— 6 份

| 文档 | 标题 | 状态 | 日期 | 体量 | 被引（文档） |
|---|---|---|---|---|---|
| `docs/design/ship-battle-art/battle-arrival-flyin-20260913.md` | 战斗入场动画：舰船从屏幕外减速飞入（2026-09-13） | 已确认/已实现（已确认并实现） | 2026-09-13 | 6 KB / 71 行 | 1 |
| `docs/design/ship-battle-art/battle-formation-diamond-20260912.md` | 敌列阵形「斜向菱形」（2026-09-12 船长定；状态：已确认并实现） | 已确认/已实现（已确认并实现） | 2026-09-12 | 6 KB / 64 行 | 2 |
| `docs/design/ship-battle-art/battle-formation-20260911.md` | 敌列「错列雁阵」（敌人不再排成一行，2026-09-11 船长定；状态：已被 2026-09-12「斜向菱形」取代） | 未标注（已被 2026-09-12「斜向菱形） | 2026-09-11 | 10 KB / 115 行 | 3 |
| `docs/design/ship-battle-art/battle-sprite-tier-20260911.md` | 战斗画面「舰种体积」（舰身大小随舰种档，2026-09-11 船长定；状态：已实现，但按船长裁决暂时关闭 —— 显示还原、系统保留） | 已确认/已实现（已实现） | 2026-09-11 | 14 KB / 177 行 | 4 |
| `docs/design/ship-battle-art/mounts-20260910.md` | 舰船战斗图形·挂点对齐（引擎喷口 + 真实炮口）2026-09-10 | 已确认/已实现（已确认） | 2026-09-10 | 6 KB / 94 行 | 1 |
| `docs/design/ship-battle-art/README.md` | 舰船战斗图形重设计(三号 · 样稿阶段,2026-09-09) | 未标注 | — | 8 KB / 87 行 | 44 |

## 附：孤儿文档（0 引用，181 份）

> 仅表示没有其他收录文档提到本文件名，不能据此删除、归档或批准阅读历史。

- `docs/design/station-mining-routes-20261229.md`（2026-12-29 · 6 KB）—— 空间站采矿航路与人类巡逻
- `docs/design/station-first-lessons-20261228.md`（2026-12-28 · 2 KB）—— 新手与空间站基础教程
- `docs/design/stock-onboarding-20261227.md`（2026-12-27 · 4 KB）—— 股市新手引导与专业界面导览
- `docs/design/fleet-fit-file-20261123.md`（2026-11-23 · 4 KB）—— 舰队装配文件
- `docs/design/release-0.1.9-20261122.md`（2026-11-22 · 3 KB）—— 0.1.9 网页发布
- `docs/design/feedback-entry-20261118.md`（2026-11-18 · 3 KB）—— 游戏内反馈入口（反馈 → 自建服务器代发 GitHub Issue）
- `docs/design/fleet-distance-20261118.md`（2026-11-18 · 6 KB）—— 编队预设交战距离
- `docs/design/release-0.1.7-20261113.md`（2026-11-13 · 1 KB）—— 0.1.7 网页版发布
- `docs/design/release-0.1.8-20261113.md`（2026-11-13 · 2 KB）—— 0.1.8 网页版发布
- `docs/design/repair-drone-update-20261113.md`（2026-11-13 · 2 KB）—— 修理无人机受击与修理表现
- `docs/design/human-revival-station-implementation-20261110.md`（2026-11-10 · 31 KB）—— 第二阶段空间站：首批实施开工单
- `docs/design/signal-auto-ordinary-quota-20261109.md`（2026-11-09 · 6 KB）—— 信号空间自动探索普通资源额度修复
- `docs/design/stock-gameplay-integration-20261109.md`（2026-11-09 · 12 KB）—— 证券交易所 · 与整体玩法联动设计（正式版）
- `docs/design/stock-exchange-bet-orders-fix-20261108.md`（2026-11-08 · 9 KB）—— 交易所下注与委托修复（2026-11-08）
- `docs/design/black-market-coating-20261107.md`（2026-11-07 · 2 KB）—— 黑市名称裁切与护盾镀膜零盾
- `docs/design/courier-fleet-presets-20261107.md`（2026-11-07 · 3 KB）—— 快递免遇袭与编队预设
- `docs/design/faction-blueprint-hints-20261107.md`（2026-11-07 · 1 KB）—— 势力插件制造卡获取提示
- `docs/design/flagship-current-fleet-20261107.md`（2026-11-07 · 3 KB）—— 旗舰战沿用当前编队
- `docs/design/ship-tier-range-20261107.md`（2026-11-07 · 2 KB）—— 舰级额外武器射程
- `docs/design/exchange-intra-persona-trading-20261106.md`（2026-11-06 · 9 KB）—— 人格盘中主动交易：让市场靠真实成交“活”起来（2026-11-06 · 一号 · main）
- `docs/design/exchange-demand-adaptive-20261105.md`（2026-11-05 · 13 KB）—— 深空证券交易所 · 玩家需求自适应流动性（2026-11-05）
- `docs/design/fleet-command-compensation-20261105.md`（2026-11-05 · 4 KB）—— 旧存档编队协同指挥补偿
- `docs/design/l10n-exchange-and-en-20261105.md`（2026-11-05 · 7 KB）—— 交易所文案迁表与英文准备收口（2026-11-05）
- `docs/review/acceptance-20261105.md`（2026-11-05 · 15 KB）—— 待验收项批量验收台账 · 2026-11-05
- `docs/design/fleet-repair-all-20261104.md`（2026-11-04 · 2 KB）—— 舰队全部修理
- `docs/design/ui-ux-20-rounds-audit-20261104.md`（2026-11-04 · 33 KB）—— 全局 UI/UX 20 轮深度审核与自动化修复全记录（2026-11-04）
- `docs/design/activitybar-progress-smoothness-20261103.md`（2026-11-03 · 4 KB）—— 设计文档：左侧活动栏进度条刷新率与平滑度优化 (2026-11-03)
- `docs/design/deep-space-exchange-dual-mode-20261103.md`（2026-11-03 · 4 KB）—— 设计文档：深空证券交易所（DSSE）双模式 UI/UX 重构 (2026-11-03)
- `docs/design/stock-exchange-playtest-v2-20261103.md`（2026-11-03 · 12 KB）—— 证券交易所 · 可玩性验证 v2：赌桌级动力学验证
- `docs/design/stock-exchange-prototype-20261103.md`（2026-11-03 · 15 KB）—— 证券交易所 · 可点击原型（F0）工作文档
- `docs/design/ui-ux-ergonomics-audit-20261103.md`（2026-11-03 · 3 KB）—— 设计文档：UI/UX 工效学与视觉硬伤全面修复 (2026-11-03)
- `docs/design/carbon-icons-modern-layout-20261102.md`（2026-11-02 · 7 KB）—— 现代布局 Carbon Icons 升级方案（科幻未来专供 · 2026-11-02）
- `docs/design/d2-main-integration-20261102.md`（2026-11-02 · 6 KB）—— 二号与主树整合及上传核验
- `docs/design/encrypted-container-research-20261102.md`（2026-11-02 · 6 KB）—— 生产研究所与加密货柜
- `docs/design/manual-publish-20261102.md`（2026-11-02 · 3 KB）—— 统一手动发布
- `docs/design/modern-ui-industry-hud-20261102.md`（2026-11-02 · 9 KB）—— 设计工作文档：新版 UI 整体重塑 · 星际飞船控制台与航电 HUD（2026-11-02）
- `docs/design/signal-auto-yield-comparison-20261102.md`（2026-11-02 · 9 KB）—— 信号自动探索新旧收益对照
- `docs/design/ui-activitybar-and-bottom-nav-20261102.md`（2026-11-02 · 5 KB）—— 左侧活动栏排版重构与底部导航栏字号优化 · 2026-11-02
- `docs/design/ui-comms-chamfer-modern-20261102.md`（2026-11-02 · 3 KB）—— 通讯界面科幻未来 HUD 缺角风格统一改造 · 2026-11-02
- `docs/design/enemy-compact-trapezoid-20261101.md`（2026-11-01 · 11 KB）—— 敌舰紧凑梯形排列
- `docs/design/hauling-stop-lock-20261101.md`（2026-11-01 · 3 KB）—— 运输停止与在途货量锁定
- `docs/design/industrial-fleet-ambush-20261101.md`（2026-11-01 · 71 KB）—— 工业编队质量与随机遇袭
- `docs/design/oarfish-transport-readings-20261101.md`（2026-11-01 · 4 KB）—— 单皇带鱼满载运输遇袭读数
- `docs/design/d2-electron-startup-20261031.md`（2026-10-31 · 3 KB）—— 二号Electron开发启动修复
- `docs/design/desktop-background-pump-20261031.md`（2026-10-31 · 4 KB）—— 桌面熄屏后计时停滞
- `docs/design/enemy-fleet-comparison-20261031.md`（2026-10-31 · 41 KB）—— 敌卡新旧血量与输出逐卡对照
- `docs/design/fleet-command-deck-20261031.md`（2026-10-31 · 5 KB）—— 我的舰队卡牌与编队操作融合
- `docs/design/domain-folders-20261027.md`（2026-10-27 · 8 KB）—— 功能域分目录与战斗拆分
- `docs/design/support-and-plug-stacking-20261023.md`（2026-10-23 · 5 KB）—— 支援件与舰船插件多件惩罚
- `docs/design/final-quantity-ceiling-20261018.md`（2026-10-18 · 7 KB）—— 最终整数数量统一向上取整
- `docs/design/l10n-en-release-20261018.md`（2026-10-18 · 5 KB）—— 英文本地化批次：发射器、信号空间与守墓内容
- `docs/design/workspace-release-20261011.md`（2026-10-11 · 4 KB）—— 多工作区合并与推送
- `docs/design/alien-invasion-loot-20261009.md`（2026-10-09 · 16 KB）—— 异形入侵掉落装备设计
- `docs/design/drone-start-damage-range-20261009.md`（2026-10-09 · 10 KB）—— 无人机启动时间、伤害飘字与装配靶场
- `docs/design/faction-drone-permanent-blueprints-20261009.md`（2026-10-09 · 10 KB）—— 势力无人机永久蓝图报价
- `docs/design/pressure-chamber-cycle-fix-20261009.md`（2026-10-09 · 4 KB）—— 增压加速腔误接推进周期
- `docs/design/push-regression-contract-20261009.md`（2026-10-09 · 4 KB）—— 推送前回归契约修正
- `docs/design/zero-integration-20261009.md`（2026-10-09 · 5 KB）—— 零号技能与装配修复整合
- `docs/design/announcement-draft-shield-field-20261007.md`（2026-10-07 · 5 KB）—— 护盾力场、装备代价与一次性舰船蓝图调整公告待审
- `docs/design/announcement-draft-wreck-loot-buy-20261007.md`（2026-10-07 · 2 KB）—— 残骸回收与装备收购公告待审
- `docs/design/announcement-draft-signal-space-20261006.md`（2026-10-06 · 1 KB）—— 信号空间公告待审稿
- `docs/design/drone-launch-preview-20261005.md`（2026-10-05 · 5 KB）—— 无人机队列出击隔离预演
- `docs/design/real-playthrough-bug-test-20261005.md`（2026-10-05 · 5 KB）—— 三目标实机式全流程BUG测试
- `docs/design/small-ship-preview-20261005.md`（2026-10-05 · 11 KB）—— 插件小船混编与命中曲线隔离预演
- `docs/design/small-ship-survival-proposal-20261005.md`（2026-10-05 · 5 KB）—— 势力护卫与驱逐舰的生存优化方案
- `docs/design/beacon-target-highsec-20261003.md`（2026-10-03 · 5 KB）—— 信号发射器：高安判据改看「玩家选定的目标星系」
- `docs/design/corona-mounts-20261002.md`（2026-10-02 · 16 KB）—— R 族两件新挂载件：垂暮级「待机护盾阵列」· 旗舰「聚焦阵列」（2026-10-03 · 二号 · 已落码 · 待船长验收）
- `docs/design/corona-pd-laser-20261002.md`（2026-10-02 · 10 KB）—— R 族势力件「PD激光」（激光近防炮）（2026-10-02 · 二号 · 待船长验收）
- `docs/design/fit-hold-row-20261002.md`（2026-10-02 · 4 KB）—— 装配页属性表补「货舱容量（装后）」＋ 装配页标签比对改单点（工作文档 · 2026-10-02）
- `docs/design/mobile-wormhole-20261002.md`（2026-10-02 · 5 KB）—— 手机模式 · 虫洞探索界面全屏两栏 ＋ 货仓触摸拖拽（工作文档）
- `docs/design/player-bugfix-20261002.md`（2026-10-02 · 5 KB）—— 玩家报障三修（期望距离 · 技能加速自动续用）（工作文档）
- `docs/design/refactor-modularization-20261002.md`（2026-10-02 · 51 KB）—— 按功能模块拆分（重构蓝图与批次台账 · 工作文档 · 2026-10-02）
- `docs/design/salvage-wreck-unit-and-target-20261002.md`（2026-10-02 · 6 KB）—— 打捞「捞了等于没捞」两处修（尾部不足 1 件 ＋ 陈旧打捞对象）
- `docs/design/starmap-zoom-20261002.md`（2026-10-02 · 5 KB）—— 星图放大 ＋ 扩大星系判定范围（工作文档）
- `docs/design/weekend-family-rotation-20261002.md`（2026-10-02 · 4 KB）—— 入侵族的选择：本期设为 R ＋ 下周起循环敌对势力（2026-10-02 · 二号 · 待验收）
- `docs/design/blackbox-copy-fix-20261001.md`（2026-10-01 · 5 KB）—— 首发黑匣通讯「谜质 → 装备」用词修正（工作文档）
- `docs/design/boost-autorenew-20261001.md`（2026-10-01 · 6 KB）—— 技能加速「自动续用」开关 ＋ 工业页标签顺序（工作文档）
- `docs/design/comms-import-20261001.md`（2026-10-01 · 5 KB）—— 通讯文案工作台 · 回写（船长改稿落地）· 2026-10-01
- `docs/design/comms-param-fix-20261001.md`（2026-10-01 · 6 KB）—— 文案占位符漏出两处（工作文档）
- `docs/design/hud-industry-filter-20261001.md`（2026-10-01 · 8 KB）—— 工业 HUD 页：组装机书架筛选收口 ＋ 卡片溢出修复（工作文档）
- `docs/design/industry-manual-slot-guard-20261001.md`（2026-10-01 · 6 KB）—— 新工业 HUD 页：主控手动位守卫复原（工作文档）
- `docs/design/lab-comms-rewrite-20261001.md`（2026-10-01 · 5 KB）—— 首访实验室 · 黑市通讯正文重写（工作文档）
- `docs/design/voidcrystal-price-20261001.md`（2026-10-01 · 5 KB）—— 虚空晶一物一价（精炼面板修正）· 2026-10-01
- `docs/design/weekend-faction-corona-20261001.md`（2026-10-01 · 131 KB）—— 设计案：入侵新敌对势力「光环科技 / Corona Systems」（参考远行星号 Remnants）（2026-10-01 · 二号）
- `docs/design/weekend-family-name-20261001.md`（2026-10-01 · 8 KB）—— 入侵族名用正式称呼（R 族 = 光环）· 2026-10-01
- `docs/design/beacon-parts-20260930.md`（2026-09-30 · 3 KB）—— 信号发射器配方改用零件（2026-09-30）
- `docs/design/fuel-activity-efficiency-20260930.md`（2026-09-30 · 12 KB）—— 各活动跃迁燃料效率体检（2026-09-30）
- `docs/design/industry-console-design-20260930.md`（2026-09-30 · 17 KB）—— 工业模块 · HUD 设计案草稿（精炼炉 / 组装机 / 造船厂 / 实验室）（2026-09-30）
- `docs/design/matter-tech-t5-20260930.md`（2026-09-30 · 8 KB）—— 谜质科技：精炼提速两支 ＋ T5 层首批（2026-09-30）
- `docs/design/drone-hit-gap-20260929.md`（2026-09-29 · 6 KB）—— 巨构导控塔效果改判：对方对机群的命中收窄 5%（2026-09-29）
- `docs/design/escort-drone-anchor-20260929.md`（2026-09-29 · 8 KB）—— 僚舰无人机锚点修复（2026-09-29）
- `docs/design/reclaim-share-20260929.md`（2026-09-29 · 7 KB）—— 夺回奖按投入比例结算（2026-09-29）
- `docs/design/coupling-audit-20260927.md`（2026-09-27 · 7 KB）—— 五大功能耦合性体检（2026-09-27 · 二号 · d2）
- `docs/design/inventory-20260927.md`（2026-09-27 · 9 KB）—— 工作盘点：要做的 / 做一半的 / 没做完的（2026-09-27 · 三号 verify）
- `docs/design/l10n-core-zh-20260927.md`（2026-09-27 · 7 KB）—— 本地化批二：core 返回的裸中文 → id 制（虫洞链，2026-09-27 · 三号 verify）
- `docs/design/plug-blackbox-20260927.md`（2026-09-27 · 14 KB）—— 舰船插件进 Excel ＋ 章鱼人商店卖通用黑匣（2026-09-27 · 二号 · d2）
- `docs/design/plug-loss-20260927.md`（2026-09-27 · 4 KB）—— 插件两条缺陷（虫洞丢船的回收 · 装进低槽）— 工作文档
- `docs/design/steam-packaging-20260927.md`（2026-09-27 · 6 KB）—— Steam 打包与上传（2026-09-27 · 一号 · main）
- `docs/design/wh-auto-loot-20260927.md`（2026-09-27 · 9 KB）—— 虫洞自动探索：产出种类不对（货柜只有安全柜 ＋ 不给谜质）— 工作文档
- `docs/design/industry-ui-opt-20260926.md`（2026-09-26 · 9 KB）—— 工业界面优化批 ＋ 组装机/造船厂筛选合并（2026-09-26 · 二号 · d2）
- `docs/design/spore-allfoes-gate-20260925.md`（2026-09-25 · 4 KB）—— 孢子导弹巢「全体攻击」：主目标未命中不再阻断副目标（2026-09-25）
- `docs/design/ui-shell-bottom-nav-20260925.md`（2026-09-25 · 7 KB）—— 界面外壳：双布局、导航与手机适配
- `docs/design/copy-jargon-20260924.md`（2026-09-24 · 8 KB）—— 工作文档 · 玩家可见文案里的「开发字眼」清理（2026-09-24 · 三号）
- `docs/design/weekend-invasion-m2-20260924.md`（2026-09-24 · 26 KB）—— 周末入侵 M2 · 三族入侵者与各自 T5 旗舰（2026-09-24 · 进行中）
- `docs/design/archived-window-embed-20260922.md`（2026-09-22 · 9 KB）—— 归档备用：窗口化 / 嵌入主区 这一整套界面改动（2026-09-22）
- `docs/design/import-save-edge-20260922.md`（2026-09-22 · 3 KB）—— 网页版导入存档"没反应"：取消判定竞态（2026-09-22）
- `docs/design/offline-cap-skill-20260922.md`（2026-09-22 · 2 KB）—— 离线结算上限：技能加成与「超出上限」读数同源（2026-09-22）
- `docs/design/parts-hint-20260922.md`（2026-09-22 · 3 KB）—— (无一级标题)
- `docs/design/skilltree-prereq-adopt-20260922.md`（2026-09-22 · 4 KB）—— 技能树：补采用船长在 Excel 里改的「前置」关系（2026-09-22）
- `docs/design/achievements-20260920.md`（2026-09-20 · 11 KB）—— 成就系统（两批均已完成）— 设计稿（2026-09-20）
- `docs/design/battle-speed-20260919.md`（2026-09-19 · 3 KB）—— 战斗倍速（挂起）· 2026-09-19
- `docs/design/blueprint-shelf-filter-20260919.md`（2026-09-19 · 6 KB）—— 报障修复：蓝图书架「选舰船蓝图 / 消耗品蓝图 ⇒ 卡片列表变空」 · 2026-09-19
- `docs/design/dead-ship-revive-20260919.md`（2026-09-19 · 5 KB）—— 报障修复：阵亡（已损毁）单位被维修脉冲复活 · 2026-09-19
- `docs/design/filters-audit-20260919.md`（2026-09-19 · 38 KB）—— 全仓筛选标签盘点（供船长审核与统一口径） · 2026-09-19
- `docs/design/fit-hit-rate-20260919.md`（2026-09-19 · 4 KB）—— 装配页补「命中率」属性（2026-09-19）
- `docs/design/foe-de-retune-20260919.md`（2026-09-19 · 5 KB）—— D/E 族数值批：D 族远端 0.2 · E 族构成改爆炸 60/动能 40（2026-09-19 · 二号）
- `docs/design/foe-mount-entry-level-20260919.md`（2026-09-19 · 3 KB）—— 敌方挂载件「条目级」口径收敛 · A 族冲锋件与劫掠电子舰（2026-09-19）
- `docs/design/foe-support-call-20260919.md`（2026-09-19 · 9 KB）—— 支援呼叫装置 · 守墓王座舰（陵墓王庭）（2026-09-19）
- `docs/design/fragment-redeem-entry-20260919.md`（2026-09-19 · 4 KB）—— 碎片兑现入口：物品页「逆向解锁」（2026-09-19 · 二号 · 玩家报障修）
- `docs/design/wormhole-box-tier-nebula-20260919.md`（2026-09-19 · 5 KB）—— 图纸货柜按层分档 + 星云占比随层递增（2026-09-19）
- `docs/design/wreck-rare-color-20260919.md`（2026-09-19 · 3 KB）—— 稀有残骸 / 普通残骸按图标颜色区分 · 2026-09-19
- `docs/design/wh-descend-at-exit-20260918.md`（2026-09-18 · 4 KB）—— 虫洞「深入下一层」加位置门槛：必须站在下一层入口（船长 2026-09-18）· 工作文档
- `docs/design/civilian-hp-20260915.md`（2026-09-15 · 5 KB）—— 非战斗舰血量提档（同档官方战斗舰总血中位 ×0.8）
- `docs/design/system-scan-unattended-20260915.md`（2026-09-15 · 7 KB）—— 星系扫描无人化（扫描艇 · 不占主控 · 完成待查看）—— 2026-09-15 船长定案
- `docs/design/wormhole-foe-variety-20260915.md`（2026-09-15 · 28 KB）—— 洞内敌卡扩充（一族三档 + 新舰）· 2026-09-15
- `docs/design/battle-arrival-window-20260914.md`（2026-09-14 · 10 KB）—— 战斗入场窗口（动画没结束不开火）— 2026-09-14 船长裁定 · 已确认
- `docs/design/battle-report-20260914.md`（2026-09-14 · 7 KB）—— 战报改造（2026-09-14 · 状态：已确认）
- `docs/design/exclusive-market-20260914.md`（2026-09-14 · 7 KB）—— 专属内容上市场（只收不卖）＋ 专属无人机一次性图纸（2026-09-14 · 状态：已确认）
- `docs/design/handbook-market-jump-20260914.md`（2026-09-14 · 5 KB）—— 手册 · 图鉴详情加「↖ 查看市场」（2026-09-14）
- `docs/design/handbook-subnav-20260914.md`（2026-09-14 · 5 KB）—— 手册「玩法速览 / 航行须知」子页面导航 + 正文拆段
- `docs/design/micro-warp-engine-20260914.md`（2026-09-14 · 8 KB）—— 微型跃迁引擎（中槽短爆发推进 · 2026-09-14 船长定 · 已确认 · 已落码）
- `docs/design/ore-mineral-rename-20260914.md`（2026-09-14 · 7 KB）—— 原矿 / 原材料改名：EVE 撞名脱钩（2026-09-14 · 二号 · d2）
- `docs/design/skill-event-mysticism-20260914.md`（2026-09-14 · 6 KB）—— 技能改判：事件分红学 → 事件玄学（rank 2→5 · 移入探索组 · 新增「虫洞空白地点 −20%」）
- `docs/design/void-chain-20260914.md`（2026-09-14 · 6 KB）—— 洞内产出链：虚空母矿 / 虚空晶「只收不卖」＋ 虚空晶产出半量（2026-09-14）
- `docs/design/warp-computer-20260914.md`（2026-09-14 · 8 KB）—— 跃迁计算机（低槽支援件 · MK2 +20% / MK3 +35% · 多装递减）（2026-09-14）
- `docs/design/wormhole-ai-core-drop-20260914.md`（2026-09-14 · 9 KB）—— 虫洞 · 遗迹打捞掉落 AI 核心（2026-09-14 · 状态：已确认）
- `docs/design/wormhole-battle-view-20260914.md`（2026-09-14 · 5 KB）—— 洞内战斗视图：敌卡口径修（敌族图形/动画 · 开局机位）（2026-09-14）
- `docs/design/wormhole-discovery-scan-20260914.md`（2026-09-14 · 34 KB）—— 虫洞发现线：扫描虫洞 / 囤积 / 自动探索（2026-09-14 船长逐条定案 · 已确认 · 三批全落码）
- `docs/design/handbook-warehouse-filter-20260913.md`（2026-09-13 · 8 KB）—— 手册图鉴 / 物品页仓库 · 筛选（2026-09-13）
- `docs/design/scout-cruiser-20260913.md`（2026-09-13 · 11 KB）—— 鹦鹉螺级测绘巡洋舰（协会测绘处 · T3 侦察舰）· 设计稿（2026-09-13 · 二号 · d2）
- `docs/design/wormhole-family-review-20260913.md`（2026-09-13 · 17 KB）—— 虫洞族专属内容 · 按族总览（装备 + 舰船）
- `docs/design/wormhole-grid-plan-nebula-20260913.md`（2026-09-13 · 13 KB）—— 虫洞 · 层间盘面（遗迹下限 / 空占比随层降）+ 星云机制（2026-09-13 · 二号）
- `docs/design/wormhole-ships-review-20260913.md`（2026-09-13 · 18 KB）—— 虫洞专属舰船 · 数值审查表（15 艘）
- `docs/design/haul-security-and-ambush-repair-20260912.md`（2026-09-12 · 10 KB）—— 低安运输批：长途运输报酬重标 + 遇袭后自动维修（2026-09-12 · 二号）
- `docs/design/p0-ai-cargo-capacity-20260912.md`（2026-09-12 · 5 KB）—— P0 结案：采矿船「货仓没满就返航」——AI 副船满舱判定的漏技能副本（2026-09-12 · 二号）
- `docs/design/cpu-coprocessor-20260911.md`（2026-09-11 · 10 KB）—— 协处理器（低槽 CPU 预算扩容件）· 2026-09-11
- `docs/design/foe-faction-a-pirate-20260911.md`（2026-09-11 · 7 KB）—— A 族「海盗舰系」族特色 · 对账与调整方案（2026-09-11 · 讨论中）
- `docs/design/p0-2-engagement-20260911.md`（2026-09-11 · 26 KB）—— P0-2「开战距离 / 先手」提案与预演（2026-09-11 · 二号）
- `docs/design/steam-store-draft-20260911.md`（2026-09-11 · 9 KB）—— Steam 商店页文案 · 终稿（2026-09-11，三号撰稿；口径已由船长裁决）
- `docs/design/ai-command-center-unified-20260910.md`（2026-09-10 · 7 KB）—— AI 指挥中心统一指派全部 AI 活动（状态：已确认，2026-09-10 船长拍板；一号实现）
- `docs/design/blueprint-rate-20260910.md`（2026-09-10 · 8 KB）—— 蓝图获取速率调整（碎片门槛下调 · 市场蓝图书权重 5% · 蓝图单寿命 6 小时）
- `docs/design/c6-drone-vs-gun-20260910.md`（2026-09-10 · 15 KB）—— C6 无人机流 vs 炮击流：高槽伤害比例评估（2026-09-10，大鲸鱼二号）
- `docs/design/enemy-speed-retune-20260910.md`（2026-09-10 · 27 KB）—— 敌速重标（2026-09-10 · 状态：已确认并实现）
- `docs/design/faction-tactic-20260910.md`（2026-09-10 · 9 KB）—— 族系战术改判 + 能量卡火力重标（2026-09-10 · 状态：已确认并实现）
- `docs/design/market-order-cross-20260910.md`（2026-09-10 · 5 KB）—— 挂单瞬间吃簿：与现有簿面对冲的挂单立即成交（状态：已确认，2026-09-10 船长拍板；一号实现）
- `docs/design/market-pool-liquidity-20260910.md`（2026-09-10 · 9 KB）—— 市场物品池按玩家产能标定（流通性体检）· 2026-09-10 · 状态：已确认并实现
- `docs/design/player-marks-20260910.md`（2026-09-10 · 5 KB）—— 玩家标记（收藏）· 默认排序置顶（状态：已确认，2026-09-10 船长拍板；一号实现）
- `docs/design/shipwin-scenes-20260910.md`（2026-09-10 · 3 KB）—— 舰船状态窗 · 场景背景系统（2026-09-10，含扩展接口约定）
- `docs/design/departure-sort-20260909.md`（2026-09-09 · 2 KB）—— 出港三页排序下拉（状态：已确认，2026-09-09 船长拍板；二号实现）
- `docs/design/market-rarity-tier-20260909.md`（2026-09-09 · 5 KB）—— 市场数字稀有度（隐藏档 · 稀有订单分层）设计稿
- `docs/review/econ-activity-rates-20260905.md`（2026-09-05 · 6 KB）—— 各活动赚钱速率体检（2026-09-05，二号应船长要求产出）
- `docs/review/hull-p2-preview-20260905.md`（2026-09-05 · 3 KB）—— 承伤持久化 P2：数值与甲抗/盾抗流派平衡预览（2026-09-05，供船长拍板）
- `docs/design/b3-flavor-content.md`（无日期 · 7 KB）—— B3.1 星系/敌群特色残骸产出 · 数值表（2026-09-08 已确认，收尾归档）
- `docs/design/bounty-insurance.md`（无日期 · 5 KB）—— 连续作战保险：带伤预警 + 战内自动撤退（已确认 2026-09-08）
- `docs/design/deliver-trip-and-station-gating.md`（无日期 · 5 KB）—— 建站交付航线 + 市场成交静默 + 市场蓝图标识 + 未建成副站彻底收口（2026-09-08 定稿）
- `docs/design/manufacture-refine-worker-econ.md`（无日期 · 6 KB）—— 工业工位收益体检与展示（组装机 + 精炼炉，2026-09-08 定稿）
- `docs/design/stock-exchange-events-64-catalog.md`（无日期 · 5 KB）—— 64 事件目录（16 剧本 × 4 强度，实现用文案表）
- `docs/design/substation-hub-return.md`（无日期 · 4 KB）—— 已建成副空间站 = 母港镜像 + 自动返航最近站（状态：已确认）
- `docs/design/t1-activity-window.md`（无日期 · 4 KB）—— T1 顶部活动窗口（状态：已确认）
- `docs/design/t2-skill-queue.md`（无日期 · 5 KB）—— T2 技能队列改造（状态：已确认）
- `docs/design/t3-cargo-ownership.md`（无日期 · 3 KB）—— T3 货仓归属与副船查看（状态：已确认）
- `docs/design/t6-log-colors.md`（无日期 · 2 KB）—— T6 事件日志分类修正与配色（状态：已确认）
- `docs/design/task-board-v24.md`（无日期 · 3 KB）—— 任务中心·时效任务板（资源 / 快递）设计收口（状态：已收尾）
- `docs/design/v11-random-events.md`（无日期 · 4 KB）—— V11 设计：随机事件系统（已实现）
- `docs/design/v12a-starmap.md`（无日期 · 3 KB）—— V12a 设计：星图 v2 定稿（20 星系 × 27 航线 + 布局编辑器）
- `docs/design/v12b-travel-warp.md`（无日期 · 6 KB）—— V12b 设计：星图航行跃迁（warp × 航行加速技能族）
- `docs/design/v13-exploration.md`（无日期 · 7 KB）—— V13 设计：星图探索系统（迷雾 · 点亮 · 扫描探索）
- `docs/design/v15-debug.md`（无日期 · 3 KB）—— V15 设计：调试模式（开发工具 · 1 秒化 + 离线快进）
- `docs/design/v16-tiering.md`（无日期 · 6 KB）—— V16 设计：星图空间分层 + 矿带复合化（悬赏/产出按空间难度重排）
- `docs/design/v18.1-support.md`（无日期 · 9 KB）—— V18.1 设计总结：支援装备 + 叠加收敛（取消同类唯一 · 已确认实施）
- `docs/design/v18b2-lasers.md`（无日期 · 5 KB）—— V18B-2 设计总结：激光炮武器族（能量系形态 · 已确认实施）

## 附：状态未标注（242 份，待补一行 `状态：…`）

- `docs/design/station-mining-routes-20261229.md`（2026-12-29）—— 空间站采矿航路与人类巡逻
- `docs/design/station-defense-challenge-20261228.md`（2026-12-28）—— 清剿后的空间站攻防与分阶段战力验证
- `docs/design/station-first-lessons-20261228.md`（2026-12-28）—— 新手与空间站基础教程
- `docs/design/station-haul-20261228.md`（2026-12-28）—— 五个副船位要不要拿一个做矿区接驳
- `docs/design/station-regional-benchmark-20261228.md`（2026-12-28）—— 区域联防战斗强度、耗材与收益实测
- `docs/design/station-release-20261228.md`（2026-12-28）—— 空间站开放、玩家反馈与英文版
- `docs/design/station-resident-haul-20261228.md`（2026-12-28）—— 接驳由居民驾驶，运输船占外派指挥点
- `docs/design/station-siege-pause-20261228.md`（2026-12-28）—— 暂停正式攻城，保留日常防卫和交班演练
- `docs/design/station-theater-20261228.md`（2026-12-28）—— 大规模战斗改为战场指挥与居民自治
- `docs/design/station-war-preparation-20261228.md`（2026-12-28）—— 大规模战争的战前准备与自动作战
- `docs/design/station-domestic-work-20261227.md`（2026-12-27）—— P2 续谈 · 居民先给自己的空间站干活
- `docs/design/station-gaps-20261227.md`（2026-12-27）—— 空间站经营与结局缺口核对
- `docs/design/station-population-p2-20261227.md`（2026-12-27）—— P2 讨论 · 让居民接手商路
- `docs/design/station-recovery-20261227.md`（2026-12-27）—— 空站复玩后的交班、排程与整备修正
- `docs/design/station-replay-20261227.md`（2026-12-27）—— 同一座空站再走一遍 · 居民协作与科研版
- `docs/design/station-resident-operations-20261227.md`（2026-12-27）—— 居民协作生产、协会长期订单与回站诊断
- `docs/design/station-science-20261227.md`（2026-12-27）—— 空间站科研、备料、毕业协助与作业药
- `docs/design/stock-onboarding-20261227.md`（2026-12-27）—— 股市新手引导与专业界面导览
- `docs/design/exchange-raids-20261226.md`（2026-12-26）—— 深空证券交易所与夺股战重构
- `docs/design/station-empty-run-20261226.md`（2026-12-26）—— 新版空站至交班界面试玩
- `docs/design/station-handover-20261226.md`（2026-12-26）—— 空间站交班、片尾与单屏经营
- `docs/design/station-autonomous-defense-20261224.md`（2026-12-24）—— 自主防卫、激光与战损船插修复
- `docs/design/station-cost-20261224.md`（2026-12-24）—— 建站成本与发展周期重算
- `docs/design/station-crew-career-20261224.md`（2026-12-24）—— 舰员成长期间的训练、服役与交接
- `docs/design/station-crew-career-implementation-20261224.md`（2026-12-24）—— 舰员实战进阶与轮训
- `docs/design/station-crew-retraining-20261224.md`（2026-12-24）—— 舰员重组、训练机与选拔中心
- `docs/design/station-entry-20261224.md`（2026-12-24）—— 建站时机与第一次完成入侵
- `docs/design/station-frontier-20261224.md`（2026-12-24）—— 空间站协会班船、繁荣和沿线防卫
- `docs/design/station-month-20261224.md`（2026-12-24）—— 空间站月度发展与舰员培养重算
- `docs/design/station-operations-20261224.md`（2026-12-24）—— 空间站守备、整备和经营两阶段实装
- `docs/design/station-raid-calibration-20261224.md`（2026-12-24）—— 海盗袭击与正式攻城的实战校准
- `docs/design/station-research-links-20261224.md`（2026-12-24）—— 空间站科研树与建筑对应表
- `docs/design/station-siege-20261224.md`（2026-12-24）—— 空间站区域攻城、人口营救与建筑恢复
- `docs/design/station-release-20261223.md`（2026-12-23）—— 空间站主线与网页候选版（2026-12-23）
- `docs/design/station-supply-study-20261223.md`（2026-12-23）—— 网页收尾③ · 建站备料与首位居民
- `docs/design/fleet-fit-file-20261123.md`（2026-11-23）—— 舰队装配文件
- `docs/design/release-0.1.9-20261122.md`（2026-11-22）—— 0.1.9 网页发布
- `docs/design/player-station-game-integration-20261121.md`（2026-11-21）—— 第二阶段：调试游戏接入
- `docs/design/second-stage-crew-security-20261121.md`（2026-11-21）—— 第二阶段：舰员培养与区域安全
- `docs/design/player-station-preset-completion-20261120.md`（2026-11-20）—— 玩家空间站：独立经营预设交付
- `docs/design/feedback-entry-20261118.md`（2026-11-18）—— 游戏内反馈入口（反馈 → 自建服务器代发 GitHub Issue）
- `docs/design/fleet-distance-20261118.md`（2026-11-18）—— 编队预设交战距离
- `docs/design/release-0.1.7-20261113.md`（2026-11-13）—— 0.1.7 网页版发布
- `docs/design/release-0.1.8-20261113.md`（2026-11-13）—— 0.1.8 网页版发布
- `docs/design/release-0.1.6-20261112.md`（2026-11-12）—— 0.1.6 网页版发布
- `docs/design/work-fleet-production-20261111.md`（2026-11-11）—— 实际出勤编队采集与打捞
- `docs/design/human-revival-station-implementation-20261110.md`（2026-11-10）—— 第二阶段空间站：首批实施开工单
- `docs/design/signal-auto-guard-simulation-20261110.md`（2026-11-10）—— 自动探索守卫实战推演
- `docs/design/web-publish-signal-auto-20261110.md`（2026-11-10）—— 信号自动探索修复网页版发布
- `docs/design/release-0.1.5-20261109.md`（2026-11-09）—— 0.1.5 推送与部署
- `docs/design/signal-auto-ordinary-quota-20261109.md`（2026-11-09）—— 信号空间自动探索普通资源额度修复
- `docs/design/signal-auto-report-detail-20261109.md`（2026-11-09）—— 信号空间自动探索逐层报告
- `docs/design/stock-gameplay-integration-20261109.md`（2026-11-09）—— 证券交易所 · 与整体玩法联动设计（正式版）
- `docs/design/stock-exchange-bet-orders-fix-20261108.md`（2026-11-08）—— 交易所下注与委托修复（2026-11-08）
- `docs/design/exchange-savings-rate-20261107.md`（2026-11-07）—— 交易所理财收益率调整（2026-11-07）
- `docs/design/flagship-current-fleet-20261107.md`（2026-11-07）—— 旗舰战沿用当前编队
- `docs/test-saves/fleet-presets-20261107.md`（2026-11-07）—— 编队预设验证档
- `docs/design/exchange-intra-persona-trading-20261106.md`（2026-11-06）—— 人格盘中主动交易：让市场靠真实成交“活”起来（2026-11-06 · 一号 · main）
- `docs/design/exchange-pure-flow-pricing-20261106.md`（2026-11-06）—— 股市纯流量价：价格水平只由真实买卖盘决定（2026-11-06 · 一号 · main）
- `docs/design/announcement-draft-update-20261105.md`（2026-11-05）—— 本次更新公告修订稿
- `docs/design/cloud-8443-20261105.md`（2026-11-05）—— 云端入口切 8443（2026-11-05）
- `docs/design/exchange-demand-adaptive-20261105.md`（2026-11-05）—— 深空证券交易所 · 玩家需求自适应流动性（2026-11-05）
- `docs/design/exchange-feedback-20261105.md`（2026-11-05）—— 股市交易反馈与界面修复
- `docs/design/exchange-guest-readonly-20261105.md`（2026-11-05）—— 股市游客只读（移除模拟盘）· 2026-11-05
- `docs/design/exchange-ui-copy-20261105.md`（2026-11-05）—— 证券交易所界面文案与方向配色整改（2026-11-05）
- `docs/design/fleet-command-compensation-20261105.md`（2026-11-05）—— 旧存档编队协同指挥补偿
- `docs/review/acceptance-20261105.md`（2026-11-05）—— 待验收项批量验收台账 · 2026-11-05
- `docs/design/fleet-repair-all-20261104.md`（2026-11-04）—— 舰队全部修理
- `docs/design/stock-exchange-handoff-20261104.md`（2026-11-04）—— 股票交易所系统交接文档（Handoff）
- `docs/design/ui-ux-20-rounds-audit-20261104.md`（2026-11-04）—— 全局 UI/UX 20 轮深度审核与自动化修复全记录（2026-11-04）
- `docs/design/activitybar-progress-smoothness-20261103.md`（2026-11-03）—— 设计文档：左侧活动栏进度条刷新率与平滑度优化 (2026-11-03)
- `docs/design/cloud-settings-20261103.md`（2026-11-03）—— 账号与云存档设置（2026-11-03）
- `docs/design/deep-space-exchange-dual-mode-20261103.md`（2026-11-03）—— 设计文档：深空证券交易所（DSSE）双模式 UI/UX 重构 (2026-11-03)
- `docs/design/main-git-sync-20261103.md`（2026-11-03）—— 主树 Git 同步工作记录（2026-11-03）
- `docs/design/online-chat-20261103.md`（2026-11-03）—— 在线聊天接入（2026-11-03）
- `docs/design/settings-subpages-20261103.md`（2026-11-03）—— 设置子页面分类（2026-11-03）
- `docs/design/stock-exchange-ai-ecosystem-20261103.md`（2026-11-03）—— 证券交易所 · AI 市场生态设计（让市场「活」起来）
- `docs/design/stock-exchange-backend-spec-20261103.md`（2026-11-03）—— 证券交易所 · 后端契约级设计（P0 实施基线）
- `docs/design/stock-exchange-economy-pvp-20261103.md`（2026-11-03）—— 证券交易所 · 经济闭环与 PvP/AI 博弈设计
- `docs/design/stock-exchange-go-stack-20261103.md`（2026-11-03）—— 证券交易所 · Go 技术栈与开源参考调研
- `docs/design/stock-exchange-integration-20261103.md`（2026-11-03）—— 股市系统 · 联调部署契约（Go 交易所 ↔ Node 主服务 ↔ 桌面前端）
- `docs/design/stock-exchange-pacing-emotion-20261103.md`（2026-11-03）—— 证券交易所 · 节奏与情绪设计（Tension & Release）
- `docs/design/stock-exchange-parallel-20261103.md`（2026-11-03）—— 证券交易所 · 并行化架构决策（交易所计算线独立）
- `docs/design/stock-exchange-playtest-20261103.md`（2026-11-03）—— 证券交易所 · 可玩性算法验证（P0：建造前筛参数）
- `docs/design/stock-exchange-playtest-v2-20261103.md`（2026-11-03）—— 证券交易所 · 可玩性验证 v2：赌桌级动力学验证
- `docs/design/stock-exchange-prototype-20261103.md`（2026-11-03）—— 证券交易所 · 可点击原型（F0）工作文档
- `docs/design/stock-exchange-round-model-20261103.md`（2026-11-03）—— 股市 · 回合制行情与撮合模型（5 分钟一轮，可配）
- `docs/design/ui-ux-ergonomics-audit-20261103.md`（2026-11-03）—— 设计文档：UI/UX 工效学与视觉硬伤全面修复 (2026-11-03)
- `docs/design/whale-server-1000ccu-20261103.md`（2026-11-03）—— whale-server · 1000 人在线容量评估与重构方案
- `docs/design/carbon-icons-modern-layout-20261102.md`（2026-11-02）—— 现代布局 Carbon Icons 升级方案（科幻未来专供 · 2026-11-02）
- `docs/design/cosmic-hud-layout-20261102.md`（2026-11-02）—— 界面外壳：第三套可选布局「深空 HUD / Cosmic」设计方案
- `docs/design/d2-main-integration-20261102.md`（2026-11-02）—— 二号与主树整合及上传核验
- `docs/design/datadog-dashboard-ui-20261102.md`（2026-11-02）—— 深空数据看板与复杂后台监控大屏（DataDog / Mixpanel 风格）三轮 UX 审查与全量修复落地记录（2026-11-02）
- `docs/design/faction-plug-tuning-20261102.md`（2026-11-02）—— 势力舰船插件调整
- `docs/design/manual-publish-20261102.md`（2026-11-02）—— 统一手动发布
- `docs/design/repair-drone-market-20261102.md`（2026-11-02）—— 军用修理无人机市场与图纸
- `docs/design/signal-auto-estimate-20261102.md`（2026-11-02）—— 信号空间自动探索估算方案
- `docs/design/signal-auto-yield-comparison-20261102.md`（2026-11-02）—— 信号自动探索新旧收益对照
- `docs/design/sortie-departure-20261102.md`（2026-11-02）—— 主控离港与出击阶段
- `docs/design/sound-layers-20261102.md`（2026-11-02）—— 声音系统追加批：BGM / 环境音 / 战斗细分 / 音高随机 · 2026-11-02 工作文档
- `docs/design/ui-activitybar-and-bottom-nav-20261102.md`（2026-11-02）—— 左侧活动栏排版重构与底部导航栏字号优化 · 2026-11-02
- `docs/design/ui-comms-chamfer-modern-20261102.md`（2026-11-02）—— 通讯界面科幻未来 HUD 缺角风格统一改造 · 2026-11-02
- `docs/design/enemy-compact-trapezoid-20261101.md`（2026-11-01）—— 敌舰紧凑梯形排列
- `docs/design/fleet-support-final-20261101.md`（2026-11-01）—— 编队支援装备与离线简报收尾
- `docs/design/hauling-load-dialog-20261101.md`（2026-11-01）—— 运输承运弹窗与收益去重
- `docs/design/hauling-stop-lock-20261101.md`（2026-11-01）—— 运输停止与在途货量锁定
- `docs/design/industrial-fleet-ambush-20261101.md`（2026-11-01）—— 工业编队质量与随机遇袭
- `docs/design/oarfish-escort-readings-20261101.md`（2026-11-01）—— 皇带鱼满载多波遇袭与护航实测
- `docs/design/oarfish-support-calibration-20261101.md`（2026-11-01）—— 新版支援皇带鱼护航复测
- `docs/design/oarfish-transport-readings-20261101.md`（2026-11-01）—— 单皇带鱼满载运输遇袭读数
- `docs/design/command-fleet-all-ships-save-20261031.md`（2026-10-31）—— 满技能全舰船编队验收档
- `docs/design/d2-electron-startup-20261031.md`（2026-10-31）—— 二号Electron开发启动修复
- `docs/design/enemy-fleet-comparison-20261031.md`（2026-10-31）—— 敌卡新旧血量与输出逐卡对照
- `docs/design/enemy-fleet-sustain-20261031.md`（2026-10-31）—— 辅助混编与常驻完整循环校准
- `docs/design/enemy-fleet-vault-focus-20261031.md`（2026-10-31）—— 穹顶守卫持续作战重点复测
- `docs/design/fleet-command-deck-20261031.md`（2026-10-31）—— 我的舰队卡牌与编队操作融合
- `docs/design/fleet-command-license-standing-20261031.md`（2026-10-31）—— 编队技能训练许可与声望门槛
- `docs/design/fleet-command-standing-unlock-20261031.md`（2026-10-31）—— 编队技能分类与20声望解锁通讯
- `docs/design/range-ew-strength-proposal-20261031.md`（2026-10-31）—— 射程电子战强度统一方案
- `docs/design/refining-yield-params-20261031.md`（2026-10-31）—— 精炼所得日志参数修复
- `docs/design/combat-command-implementation-20261030.md`（2026-10-30）—— 统一指挥预算与12舰战斗实施
- `docs/design/d2-integration-20261030.md`（2026-10-30）—— 二号修复与声望调整合入
- `docs/design/industry-domain-folders-20261030.md`（2026-10-30）—— 工业功能域分目录与拆分
- `docs/design/market-domain-folders-20261030.md`（2026-10-30）—— 市场功能域分目录与拆分
- `docs/design/new-invasion-design-20261030.md`（2026-10-30）—— 新入侵方向与实施边界
- `docs/design/noncombat-domain-folders-20261030.md`（2026-10-30）—— 非战斗功能域分目录与拆分
- `docs/design/skills-domain-folders-20261030.md`（2026-10-30）—— 技能功能域分目录与拆分
- `docs/design/history-doc-cleanup-20261029.md`（2026-10-29）—— 常用文档历史内容清理
- `docs/design/domain-folders-20261027.md`（2026-10-27）—— 功能域分目录与战斗拆分
- `docs/design/signal-auto-tech-20261022.md`（2026-10-22）—— 信号空间自动探索科技与收益读数（2026-10-22）
- `docs/design/signal-beacon-siege-torpedo-20261019.md`（2026-10-19）—— 信标围剿核查与鱼雷舰加成调整
- `docs/design/gravekeeper-flagship-finish-20261018.md`（2026-10-18）—— 永陵舰级挂载与旗舰残余血池核查
- `docs/design/l10n-en-release-20261018.md`（2026-10-18）—— 英文本地化批次：发射器、信号空间与守墓内容
- `docs/design/scan-stacking-richtext-20261018.md`（2026-10-18）—— 扫描加成富文本同步
- `docs/design/workspace-release-20261011.md`（2026-10-11）—— 多工作区合并与推送
- `docs/design/drone-hull-start-fix-20261009.md`（2026-10-09）—— 无人机舰固有启动时间补齐
- `docs/design/pressure-chamber-cycle-fix-20261009.md`（2026-10-09）—— 增压加速腔误接推进周期
- `docs/design/announcement-draft-shield-field-20261007.md`（2026-10-07）—— 护盾力场、装备代价与一次性舰船蓝图调整公告待审
- `docs/design/real-playthrough-bug-test-20261005.md`（2026-10-05）—— 三目标实机式全流程BUG测试
- `docs/design/beacon-target-highsec-20261003.md`（2026-10-03）—— 信号发射器：高安判据改看「玩家选定的目标星系」
- `docs/design/trident-beam-cannon-20261003.md`（2026-10-03）—— 三叉戟光束炮（R 族势力能量武器 · 三连射）（2026-10-03 · 二号 · 进行中）
- `docs/design/corona-mounts-20261002.md`（2026-10-02）—— R 族两件新挂载件：垂暮级「待机护盾阵列」· 旗舰「聚焦阵列」（2026-10-03 · 二号 · 已落码 · 待船长验收）
- `docs/design/corona-pd-laser-20261002.md`（2026-10-02）—— R 族势力件「PD激光」（激光近防炮）（2026-10-02 · 二号 · 待船长验收）
- `docs/design/r-open-distance-20261002.md`（2026-10-02）—— 开场距离被 R 族族格顶掉（2026-10-03 · 二号 · 已落码 · 待验收）
- `docs/design/salvage-wreck-unit-and-target-20261002.md`（2026-10-02）—— 打捞「捞了等于没捞」两处修（尾部不足 1 件 ＋ 陈旧打捞对象）
- `docs/design/weekend-family-rotation-20261002.md`（2026-10-02）—— 入侵族的选择：本期设为 R ＋ 下周起循环敌对势力（2026-10-02 · 二号 · 待验收）
- `docs/design/activity-gate-registry-20261001.md`（2026-10-01）—— 主控活动登记表（实验室漏登记）· 2026-10-01
- `docs/design/comms-import-20261001.md`（2026-10-01）—— 通讯文案工作台 · 回写（船长改稿落地）· 2026-10-01
- `docs/design/voidcrystal-price-20261001.md`（2026-10-01）—— 虚空晶一物一价（精炼面板修正）· 2026-10-01
- `docs/design/weekend-faction-corona-20261001.md`（2026-10-01）—— 设计案：入侵新敌对势力「光环科技 / Corona Systems」（参考远行星号 Remnants）（2026-10-01 · 二号）
- `docs/design/weekend-family-name-20261001.md`（2026-10-01）—— 入侵族名用正式称呼（R 族 = 光环）· 2026-10-01
- `docs/design/announcement-draft-20260930.md`（2026-09-30）—— 公告待审稿 · 2026-09-30 批次（实验室投产）（2026-09-30）
- `docs/design/beacon-parts-20260930.md`（2026-09-30）—— 信号发射器配方改用零件（2026-09-30）
- `docs/design/fuel-activity-efficiency-20260930.md`（2026-09-30）—— 各活动跃迁燃料效率体检（2026-09-30）
- `docs/design/fuel-cost-cap-20260930.md`（2026-09-30）—— 燃料成本与罐容调整（2026-09-30）
- `docs/design/industry-console-design-20260930.md`（2026-09-30）—— 工业模块 · HUD 设计案草稿（精炼炉 / 组装机 / 造船厂 / 实验室）（2026-09-30）
- `docs/design/lab-consumables-20260930.md`（2026-09-30）—— 实验室后续内容（信号发射器 · 突触加速剂）（2026-09-30）
- `docs/design/matter-tech-t5-20260930.md`（2026-09-30）—— 谜质科技：精炼提速两支 ＋ T5 层首批（2026-09-30）
- `docs/design/wormhole-rarebox-mk2-20260930.md`（2026-09-30）—— 虫洞稀有残骸高级箱：MK2 池被旧 MK3 回落池挡住（2026-09-30）
- `docs/design/jump-fuel-20260929.md`（2026-09-29）—— 跃迁燃料链（新精炼材料 · 实验室 · 返航加速）（2026-09-29）
- `docs/design/reclaim-share-20260929.md`（2026-09-29）—— 夺回奖按投入比例结算（2026-09-29）
- `docs/design/drone-range-20260928.md`（2026-09-28）—— 无人机射程微调 ＋ 工作台 Excel 重导（2026-09-28）
- `docs/design/encounter-sunk-ship-20260928.md`（2026-09-28）—— 旗舰战沉船被撤退"复活"（2026-09-28 玩家报障）
- `docs/design/ironman-mobile-import-20260928.md`（2026-09-28）—— 手机端换设备：铁人档导入被闸门拒 —— 存档重置 ＋ 模式框加「导入存档」（2026-09-28）
- `docs/design/plug-slot-persist-20260928.md`（2026-09-28）—— 扩槽插件上的装备"存不住"（2026-09-28 玩家报障）
- `docs/design/settlement-contract-desire-drone-20260928.md`（2026-09-28）—— 结算口径契约 ＋ 期望距离记忆 ＋ 洞内机群战损读数（2026-09-28）
- `docs/design/coupling-audit-20260927.md`（2026-09-27）—— 五大功能耦合性体检（2026-09-27 · 二号 · d2）
- `docs/design/drone-deck-20260927.md`（2026-09-27）—— 无人机储备甲板（新装备）— 工作文档
- `docs/design/plug-loss-20260927.md`（2026-09-27）—— 插件两条缺陷（虫洞丢船的回收 · 装进低槽）— 工作文档
- `docs/design/steam-packaging-20260927.md`（2026-09-27）—— Steam 打包与上传（2026-09-27 · 一号 · main）
- `docs/design/wh-auto-loot-20260927.md`（2026-09-27）—— 虫洞自动探索：产出种类不对（货柜只有安全柜 ＋ 不给谜质）— 工作文档
- `docs/design/copy-jargon-20260924.md`（2026-09-24）—— 工作文档 · 玩家可见文案里的「开发字眼」清理（2026-09-24 · 三号）
- `docs/design/skills-merge-20260923.md`（2026-09-23）—— 技能页合并（旧目录 → 科技树页）· 2026-09-23
- `docs/design/archived-window-embed-20260922.md`（2026-09-22）—— 归档备用：窗口化 / 嵌入主区 这一整套界面改动（2026-09-22）
- `docs/design/hold-ux-20260922.md`（2026-09-22）—— 洞内货仓操作体验四条（2026-09-22）
- `docs/design/parts-hint-20260922.md`（2026-09-22）—— (无一级标题)
- `docs/design/battle-speed-20260919.md`（2026-09-19）—— 战斗倍速（挂起）· 2026-09-19
- `docs/design/desire-band-20260915.md`（2026-09-15）—— 默认期望交距：中段 → 射程带高位（星图与洞内统一 0.8；洞内近战开局另守中段 0.5）
- `docs/design/fit-presets-20260914.md`（2026-09-14）—— 装配方案（预设）：保存当前装配 / 套用预设（2026-09-14）
- `docs/design/foe-c-range-20260914.md`（2026-09-14）—— C 族（虫子）全族射程 +1000 · 目标距离不变（2026-09-14）
- `docs/design/foe-charge-20260914.md`（2026-09-14）—— 敌冲锋改判：逐单位 · 自身命中解除 · 倍率 3 / 1.5 · 冷却 10 秒（2026-09-14）
- `docs/design/handbook-market-jump-20260914.md`（2026-09-14）—— 手册 · 图鉴详情加「↖ 查看市场」（2026-09-14）
- `docs/design/void-chain-20260914.md`（2026-09-14）—— 洞内产出链：虚空母矿 / 虚空晶「只收不卖」＋ 虚空晶产出半量（2026-09-14）
- `docs/design/warp-computer-20260914.md`（2026-09-14）—— 跃迁计算机（低槽支援件 · MK2 +20% / MK3 +35% · 多装递减）（2026-09-14）
- `docs/design/wormhole-battle-view-20260914.md`（2026-09-14）—— 洞内战斗视图：敌卡口径修（敌族图形/动画 · 开局机位）（2026-09-14）
- `docs/design/wormhole-discovery-scan-20260914.md`（2026-09-14）—— 虫洞发现线：扫描虫洞 / 囤积 / 自动探索（2026-09-14 船长逐条定案 · 已确认 · 三批全落码）
- `docs/design/wormhole-launch-20260914.md`（2026-09-14）—— 虫洞上线动作清单（2026-09-14 · 进行中）
- `docs/design/wormhole-exclusive-20260913.md`（2026-09-13）—— 终局玩法「虫洞」· 掉落物设计（虫洞专属装备 / 舰船 / 一次性图纸）· 设计稿
- `docs/design/wormhole-family-review-20260913.md`（2026-09-13）—— 虫洞族专属内容 · 按族总览（装备 + 舰船）
- `docs/design/wormhole-fleet-optimum-20260913.md`（2026-09-13）—— 虫洞 · 最优配置探索（2026-09-13 · 二号）
- `docs/design/wormhole-grid-plan-nebula-20260913.md`（2026-09-13）—— 虫洞 · 层间盘面（遗迹下限 / 空占比随层降）+ 星云机制（2026-09-13 · 二号）
- `docs/design/wormhole-ships-review-20260913.md`（2026-09-13）—— 虫洞专属舰船 · 数值审查表（15 艘）
- `docs/design/battle-data/p41-drone-readings-20260912.md`（2026-09-12）—— P-41 机群批标定轮 · 读数（2026-09-12 · 二号 d2）
- `docs/design/wormhole-extraction-endgame-20260912.md`（2026-09-12）—— 终局玩法「虫洞」（搜打撤底层）· 设计稿
- `docs/design/foe-baseline-audit-20260911.md`（2026-09-11）—— 敌人数值复核：多装配对照 + 标准复核配置集（2026-09-11 · 已确认口径）
- `docs/design/foe-drone-system-20260911.md`（2026-09-11）—— 敌方无人机（机群）系统 · 机制批设计稿（2026-09-11 · 待船长逐条裁）
- `docs/design/foe-faction-a-numbers-20260911.md`（2026-09-11）—— A 族数值落地方案（2026-09-11 · 已确认）
- `docs/design/foe-faction-a-pirate-20260911.md`（2026-09-11）—— A 族「海盗舰系」族特色 · 对账与调整方案（2026-09-11 · 讨论中）
- `docs/design/foe-faction-c-alien-20260911.md`（2026-09-11）—— C 族「异形生物」族格 · 现状对账与待裁清单（2026-09-11 · 第一步 + 第二批均已落码）
- `docs/design/foe-faction-d-gravekeeper-20260911.md`（2026-09-11）—— D 族「守墓古舰」设定卡（2026-09-11 · 已确认）
- `docs/design/foe-faction-d-ships-20260911.md`（2026-09-11）—— D 族「守墓古舰」舰船（舰级）设定稿（2026-09-11 · 已确认 · 已落码 · 已验收）
- `docs/design/foe-faction-e-titan-20260911.md`（2026-09-11）—— E 族「泰坦巨构」设定卡（2026-09-11 · 已确认）
- `docs/design/foe-faction-f-retired-20260911.md`（2026-09-11）—— F 族「制式巡逻」废弃与并入 A 族 · 记录件（2026-09-11 · 已确认）
- `docs/design/foe-faction-g-exiles-20260911.md`（2026-09-11）—— G 族「鱿烬亡军」设定卡（2026-09-11 · 已确认）
- `docs/design/foe-pending-index-20260911.md`（2026-09-11）—— 敌族待办统一总表（2026-09-11 · 全仓唯一入口）
- `docs/design/foe-ship-config-table-20260911.md`（2026-09-11）—— 敌舰配置表（舰级表）· 设计草案（2026-09-11 · 讨论中，未动工）
- `docs/design/p0-foe-desired-range-20260911.md`（2026-09-11）—— P0 · 敌方期望交距改取「舰级自身射程带」（2026-09-11 · 已裁决 · 已落码）
- `docs/design/ship-battle-art/battle-formation-20260911.md`（2026-09-11）—— 敌列「错列雁阵」（敌人不再排成一行，2026-09-11 船长定；状态：已被 2026-09-12「斜向菱形」取代）
- `docs/design/c6-drone-vs-gun-20260910.md`（2026-09-10）—— C6 无人机流 vs 炮击流：高槽伤害比例评估（2026-09-10，大鲸鱼二号）
- `docs/design/foe-faction-identity-20260910.md`（2026-09-10）—— 敌族特色 · 设定草案（2026-09-10 · 逐族商讨中）
- `docs/design/mixed-damage-review-20260910.md`（2026-09-10）—— 敌方混伤副作用复核（2026-09-10 · 状态：复核完成，数值待船长裁决）
- `docs/design/shipwin-scenes-20260910.md`（2026-09-10）—— 舰船状态窗 · 场景背景系统（2026-09-10，含扩展接口约定）
- `docs/review/pending-decisions-20260910.md`（2026-09-10）—— 待船长裁决清单（2026-09-10 · 二号整理，供逐条审核）
- `docs/design/wave-battles-20260909.md`（2026-09-09）—— 多波次敌人设定(低安顶段悬赏)设计稿(2026-09-09;已确认并实现·待验收/待发布)
- `docs/review/econ-activity-rates-20260905.md`（2026-09-05）—— 各活动赚钱速率体检（2026-09-05，二号应船长要求产出）
- `docs/review/hull-p2-preview-20260905.md`（2026-09-05）—— 承伤持久化 P2：数值与甲抗/盾抗流派平衡预览（2026-09-05，供船长拍板）
- `AGENTS.md`（无日期）—— AGENTS.md — 大鲸鱼-深空放置 · 仓库级 AI 工作约定
- `docs/architecture.md`（无日期）—— 架构文档
- `docs/boot-codes.md`（无日期）—— 载入自检代号
- `docs/catalog.md`（无日期）—— 文档目录
- `docs/content-workbench.md`（无日期）—— 内容工作台
- `docs/data-editor.md`（无日期）—— 大鲸鱼数据编辑器
- `docs/data-map.md`（无日期）—— 数据速查页
- `docs/design/assets/stellar-samples-20261009/README.md`（无日期）—— PixelPlanets 三类天体样片
- `docs/design/b3-salvage.md`（无日期）—— B3 残骸打捞与回收系统（设计总结 · 已实现，2026-09-05 全链落地）
- `docs/design/power-ladder-rework.md`（无日期）—— 战力阶梯拉长：威胁曲线重标 + 装备解锁闸门（设计稿 · 2026-09-06 立稿）
- `docs/design/ship-battle-art/README.md`（无日期）—— 舰船战斗图形重设计(三号 · 样稿阶段,2026-09-09)
- `docs/design/station-discussions.md`（无日期）—— 人类复苏、空间站与结局讨论目录
- `docs/design/stock-exchange-events-64-catalog.md`（无日期）—— 64 事件目录（16 剧本 × 4 强度，实现用文案表）
- `docs/design/v11-random-events.md`（无日期）—— V11 设计：随机事件系统（已实现）
- `docs/design/v12-combat.md`（无日期）—— V12 设计：实时战斗引擎（统一状态机 · 编队单位模型）
- `docs/design/v9-market.md`（无日期）—— V9 设计：市场系统（已实现）
- `docs/design/weekend-invasion.md`（无日期）—— 周末入侵活动（常设设计）
- `docs/development-conventions-changelog.md`（无日期）—— 开发约定维护记录
- `docs/development-conventions.md`（无日期）—— 开发约定
- `docs/glossary-en.md`（无日期）—— 英文术语与专名译名表（English Glossary & Naming Table）
- `docs/glossary.md`（无日期）—— 术语词典
- `docs/l10n-pending.md`（无日期）—— 英文本地化记录
- `docs/review/guoqing-audit-followup.md`（无日期）—— 国庆节审查当前跟进
- `docs/roadmap.md`（无日期）—— 当前待办与实施边界
- `docs/single-source.md`（无日期）—— 单点索引（谁有权算、谁只能读）
- `docs/test-saves/README.md`（无日期）—— 测试门槛存档（Test Saves）

