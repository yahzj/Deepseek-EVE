# 文档目录

> 本页负责按任务指路；`docs/INDEX.md`是机器生成的现行文档清册。
> **归档区** = `H:\大鲸鱼\_docs-archive-20261105\Deepseek-EVE\`（2026-11-05 外迁，独立 git 仓库，默认禁读）；文中「归档区/…」与历史文档里的旧 `docs/archive/`、`docs/design/archive/` 都指该处对应路径。
> 旧记录集中在`归档区/docs/archive/`与`归档区/docs/design/archive/`。**没有船长明确的查阅要求，平时工作禁止阅读、检索、批量扫描或自动载入旧记录，也不得转查Git历史绕过。**历史链接、普通开发请求和会话续接不授予查阅权限。
> 2026-11-05 第二批外迁的 11 份历史验收/基线文档见 `归档区/README.md`；37 个已清理测试档见 `docs/test-saves/README.md`。

## 工作入口

1. 读`AGENTS.md`，再按本页选择当前任务需要的文档。
2. 默认搜索：`rg --glob '*.md' --glob '!**/archive/**' <关键词> docs`。不要先搜旧记录再过滤输出。
3. 当前资料与代码不一致时核对现行实现、记录差异；资料不足不能自行解禁历史。
4. 只有船长明确要求查阅历史时，才在指定主题或文件范围内查看；历史内容仍不是新的实施授权。

## 按任务查阅

| 任务 | 当前入口 |
|---|---|
| 开工、协作、验证、提交 | `AGENTS.md`、`docs/development-conventions.md`、[验证分档与浏览器并行](design/verification-workflow-20261228.md) |
| 版权、AI授权提示与发布声明 | 根目录`LICENSE.txt`、`tools/release-rights/README.md` |
| 当前待办与续接 | `docs/roadmap.md` |
| 架构与存档边界 | `docs/architecture.md` |
| 定位某件事的唯一实现 | `docs/single-source.md`、`tools/arch-guard.ts` |
| 中文术语、机制名 | `docs/glossary.md` |
| 已获授权的英文工作 | `docs/glossary-en.md`、`docs/l10n-pending.md` |
| 静态参数与内容编辑 | `docs/data-map.md`、`docs/data-editor.md`、`docs/content-workbench.md` |
| 改动判档与验证（提交前） | `npm run tier` 看档位 → `npm run verify` 按档执行；`--tier=T1/T2` 只能升档 |
| 数据微调（改既有价格 / 下架市场卡） | `AGENTS.md` §2.2 T0-data → `npm run data:quick`；不改 `content-csv/` |
| 页面、表现与动画 | 开发约定§九、§十四，再读本域实现与对应现行设计稿 |
| 载入首屏、真实进度与自检代号 | [自检代号](boot-codes.md) · `web/index.html`、`web/public/boot.js`、`apps/desktop/src/renderer/src/boot/BootGate.tsx` 与 `apps/desktop/src/renderer/src/game/bootProgress.ts` |
| 股市重构、夺股战与本地试玩 | `docs/design/exchange-raids-20261226.md`。新版开关、合成账户、清算预演及验收范围 |
| 夺股复盘、托管挑战大厅、个人战绩和股东榜 | `docs/design/exchange-challenge-hall-20261228.md`。含合成账户和多公司后续方案 |
| 深空证券交易所（极简双向/专业重构/标准K线） | `docs/design/deep-space-exchange-pro-refinement-20261103.md`；现行设计稿与视觉/交互规范 |
| 设置子页面分类 | `docs/design/settings-subpages-20261103.md`；仅重组现有设置项，实施期间为现行工作稿 |
| 账号与手动云存档设置 | `docs/design/cloud-settings-20261103.md`；本批仅本地合入、不推送；端到端桌面 smoke、全量回归、观感验收未完成，首次注册令牌撤销尚未验证；公网 HTTPS 入口 2026-11-05 起走 8443（见下条） |
| 股市游客只读（模拟盘移除） | `docs/design/exchange-guest-readonly-20261105.md`；现行口径：未登录＝匿名公开行情只读，操作入口禁用并跳「设置 → 账户」 |
| 云端入口 8443（绕过腾讯云未备案拦截） | `docs/design/cloud-8443-20261105.md`；现行部署拓扑、验证读数与回滚方式 |
| 交易所理财收益率调整 | `docs/design/exchange-savings-rate-20261107.md`；方案已确认、实施中：前 1 亿高息 + 超出部分低息 + 每日正收益封顶 |
| 独立在线聊天 | `docs/design/online-chat-20261103.md`；独立导航、只显示聊天记录与在线总人数，桌面/网页端本机验证已完成；后端增强在 `H:\大鲸鱼\deepseek-EVE-Background\docs\chat-deploy-handoff-20261103.md`，待玩家验收与服务器部署联调 |
| 数值与经济 | 开发约定§一、§二，对应设计稿及校准工具 |
| 玩家文案与公告 | 开发约定§十一、§十二、§十三；公告待审稿未经批准不落库 |
| 第二阶段协会与沿线防卫 | [章鱼人协会、贸易班船、繁荣和海盗行动](design/station-frontier-20261224.md) · [中文集中审阅](l10n-pending.md#空间站协会班船繁荣与海盗2026-12-24) |
| 第二阶段区域攻城与恢复 | [攻城、掠夺营救、建筑损管与离线验证](design/station-siege-20261224.md) · [中文集中审阅](l10n-pending.md#空间站攻城营救与损管2026-12-24) |
| 第二阶段交班与片尾 | [自主守城、军需经济、离线性能与分区界面](design/station-handover-20261226.md) · [中文集中审阅](l10n-pending.md#空间站交班军需补给与分区2026-12-26) |
| 第二阶段空站全程试玩 | [从空站到提前清剿交班](design/station-empty-run-20261226.md) · 资源与战报、舰员轮训、发展节奏、卡点和改进优先级 |
| 第二阶段人口分工讨论 | [空间站居民怎样接手经营](design/station-resident-work-20261226.md) · [建筑升级与并行工位](design/station-resident-work-20261226.md#六升级建筑让更多工人同时开工) · 试玩用工核对、自家备料、工业吞吐与用电试算，待定 |
| 第二阶段后期工业讨论 | [清场后的工业生产与协会长期订单](design/station-industry-orders-20261226.md) · 来料翻修、配套件收益、班船容量和离线排程试算，待定 |
| 第二阶段科研扩充讨论 | [空间站科研扩充与研究员的长期工作](design/station-research-work-20261226.md) · 现版 19 项、可选研究路线、应用岗位与早清档校准试算，待定 |
| 第二阶段科研长期成长 | [技能毕业后的科研协助与精研](design/station-research-mastery-20261227.md) · 普通档毕业范围和首轮试算，后续修订见下一项 |
| 第二阶段舰队精研与药剂 | [舰队精研、研究员用药与临时增益](design/station-fleet-research-boosts-20261227.md) · 五段收益与矿队对照，药剂已修订 |
| 第二阶段高价药剂与乘区 | [整枚突触加速剂与非主控作业增益](design/station-premium-boosts-20261227.md) · 主控、AI、居民产线，毕业舰队和材料库存试算，待定 |
| 第二阶段科研排程 | [科研的开放时机与长期排程](design/station-research-planning-20261227.md) · 小站精研、扩站取舍、计划接续与单项研究节奏，待定 |
| 第二阶段科研耗材 | [空间站科研的实验材料与离线备料](design/station-research-materials-20261227.md) · 七种基础件、各方向消耗、库存保护、工业补制和长期离线试算，待定 |
| 第二阶段空间站缺口 | [空间站经营与结局缺口核对](design/station-gaps-20261227.md) · 早清与换弹对照、居民续单、和平期需求、长期科研和验收次序 |
| 第二阶段空间站经营 | [居民协作生产、协会长期订单与回站诊断](design/station-resident-operations-20261227.md) · 诊断与战报、按需派工、和平期收益和离线核对 |
| 第二阶段空间站科研 | [科研、备料、毕业协助与作业药](design/station-science-20261227.md) · 研究室排程、真实消耗、自动化与本机验证 |
| 第二阶段空站复玩 | [协作与科研版从空站到交班](design/station-replay-20261227.md) · 两局对照、六次关页离线、人口与产耗、交班阻塞和改进验收建议 |
| 空站复玩后的本机修正 | [交班、排程与整备](design/station-recovery-20261227.md) · 复玩 P0、P1 逐项验收、操作路径、旧档备份与中文审阅 |
| 空间站 P2 人口讨论 | [让居民接手商路](design/station-population-p2-20261227.md) · 两次空站留档、有限续签、沿线服务和长期用工试算，后续修订见下一项 |
| 空间站 P2 自用岗位 | [居民优先服务玩家](design/station-domestic-work-20261227.md) · 工业备料、翻修实验件、研究协助与舰队后勤，讨论中 |
| 空间站 P2 矿区接驳 | [第五艘矿船与货船](design/station-haul-20261228.md) · 17 处往返、五船编制、货舱、燃料与入库对照，讨论中 |
| 空间站 P2 居民接驳 | [自有货舰与外派指挥点](design/station-resident-haul-20261228.md) · 五艘 AI 矿船之外另派居民驾驶货舰，含指挥占用、航程与回报试算 |
| 空间站建站运输扩展 | [多副船并行与主控舰队送材料](design/station-construction-transport-20261228.md) · 共享缺口、逐舰实物、去返程、战沉接任和旧档兼容已实现，待验收 |
| 空间站攻防续谈 | [清剿后的攻防与战力验证](design/station-defense-challenge-20261228.md) · 两次实机对照、分档演练与自选区域联防，讨论稿 |
| 区域联防实测 | [分档战力、毕业舰队与收益](design/station-regional-benchmark-20261228.md) · 703 组对照、正式调度核验和长期委托试价 |
| 空间站战场指挥 | [战场大地图与居民自治](design/station-theater-20261228.md) · 玩家舰队、人类军队、战区路线和简单指令，备选思路 |
| 空间站战争准备 | [战前准备与自动作战](design/station-war-preparation-20261228.md) · 挂机优先、决策时机、商路与截援冲突、自治验收，暂缓 |
| 空间站攻城开关 | [暂停正式攻城](design/station-siege-pause-20261228.md) · 日常行动、交班演练与内部测试档的处理 |
| 空间站开放与反馈 | [自建站 7777、英文版与 GitHub 反馈](design/station-release-20261228.md) · 开放范围、表单文案、验收与回退 |
| GitHub 反馈 P0 与 P1 修复 | [零号工作树核查和中英文审阅](design/issues-p01-20261228.md) · 账号恢复、启动兼容、无人机、古站引导和日志遮挡 |
| 网页存档救援 | [只读下载与验证](design/save-rescue-20261228.md) · 主档、手动备份与空间站升级副本 |
| 第二阶段守备与经营 | [守备、演习、战损修复与经营实装](design/station-operations-20261224.md) · [中文集中审阅](l10n-pending.md#空间站守备演习整备与经营2026-12-24) |
| 第二阶段讨论续接 | [舰员实战进阶与轮训](design/station-crew-career-implementation-20261224.md) · [纯培训和实战队的差别](design/station-crew-career-20261224.md#七同样满练实战队多会什么) · [舰员训练、服役与交接](design/station-crew-career-20261224.md) · [空间站月度发展与舰员培养](design/station-month-20261224.md) · [建站成本与发展周期](design/station-cost-20261224.md) · [建站时机与入侵参照](design/station-entry-20261224.md) · [科研与建筑对应表](design/station-research-links-20261224.md) · [自主防卫与战损修复设计](design/station-autonomous-defense-20261224.md) · [海盗与攻城实测及收益方案](design/station-raid-calibration-20261224.md) · [整队重组、定向选拔与 5×5 经营](design/station-crew-retraining-20261224.md) · [舰员实装、中文审阅与平衡复核](design/station-crew-traits-implementation-20261224.md) · [特性修正与叠加](design/station-crew-skills-traits-20261224.md#六特性里数值修正应占多少) · [舰员技能与永久特性](design/station-crew-skills-traits-20261224.md) · [满练后的主职责差距](design/station-crew-growth-20261223.md#满练后的主职责差距) · [潜力品质与自动重组](design/station-crew-growth-20261223.md#九潜力品质与自动重组) · [天赋、特性与成长潜力](design/station-crew-growth-20261223.md#八天赋特性与成长潜力) · [团队重组与作战资料硬盘](design/station-crew-growth-20261223.md#七团队重组与作战资料硬盘) · [人口单位与团队天赋](design/station-crew-growth-20261223.md#六人口单位与团队天赋) · [舰员基础养成、技能与特性](design/station-crew-growth-20261223.md) · [战斗回报与舰员养成](design/station-defense-rewards-20261223.md) · [海盗试探、小规模入侵与攻城](design/station-pirate-campaign-20261223.md) · [当前玩法方案](design/station-trade-independence-20261223.md) · [攻城、营救和离线保护](design/station-siege-recovery-20261223.md) · [人类复苏与结局讨论目录](design/station-discussions.md) · [章鱼人外交与首次接触](design/station-diplomacy-20261223.md) · [繁荣值、结局判定与防务](design/station-prosperity-20261223.md)。[海盗侦察与袭击升级](design/station-trade-independence-20261223.md#三海盗侦察与袭击升级)从早期活动开始，独立于协会交接 |
| 第二阶段空间站 | 核查 6 单位人口通关和等待体验见[空站至片尾连续实机试玩](design/station-playthrough-20261223.md)。当前见[经营与结局实施、试玩和回退](design/station-implementation-20261223.md)，仅本机。[完善计划](design/station-management-plan-20261223.md)、[内容及分镜](design/station-content-and-finale-20261223.md)、[人口与面积测算](design/station-capacity-20261223.md)对照[设计手稿](design/human-revival-station.md)与[分题裁定](design/human-revival-station-research-20261018.md)。此前的[候选版和已批公告](design/station-release-20261223.md)、[供料和回访](design/station-supply-study-20261223.md)、[零号接线](design/player-station-game-integration-20261121.md) |
| 第三方审查跟进 | `docs/review/guoqing-audit-followup.md`；旧报告需船长点名查阅 |
| 复现门槛与合成档 | `docs/test-saves/README.md`（现行手册 + 32 份外迁说明索引表）；149 个 .json 夹具原位不动 |
| 找当前文档 | `npm run docs:index`生成的`docs/INDEX.md`；索引不授予实施或历史阅读权限 |

## 维护

- 常用文档只留现行规则、定义、实现入口和未决事项；不再累积批次流水、旧参数、验收读数与交接过程。
- 本批过程先写`docs/design/<主题>-<日期>.md`。收尾时将有效结论并入现行文档，原过程移入旧记录目录，从常用入口移除；未决事项留下摘要。
- 历史档案只在明确查阅授权内读取。归档维护可按明确清单复制、校验字节和登记路径，不因维护而自动通读既有档案。
- 设计稿是否现行取决于内容和实现状态，不按文件日期或是否已实现一刀切；尚在实施、待裁决或承载现行契约的设计继续保留。
- `docs/development-conventions-changelog.md`只记录当前规则维护入口；历史变更流水归旧记录区，不列为日常必读。
