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
| 开工、协作、验证、提交 | `AGENTS.md`、`docs/development-conventions.md` |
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
| 载入首屏、真实进度与自检代号 | `docs/boot-codes.md`；实现：`web/index.html`、`web/public/boot.js`、`web/src/bootScreen.tsx`、`apps/desktop/src/renderer/src/game/bootProgress.ts` |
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
| 第二阶段空间站 | `docs/design/player-station-game-integration-20261121.md`看零号正式游戏接线与验证状态；`docs/design/human-revival-station.md`及`docs/design/human-revival-station-research-20261018.md`保留设计框架与分题依据。已实现不等于验收合入，未决方案不能当已实现 |
| 第三方审查跟进 | `docs/review/guoqing-audit-followup.md`；旧报告需船长点名查阅 |
| 复现门槛与合成档 | `docs/test-saves/README.md`（现行手册 + 32 份外迁说明索引表）；149 个 .json 夹具原位不动 |
| 找当前文档 | `npm run docs:index`生成的`docs/INDEX.md`；索引不授予实施或历史阅读权限 |

## 维护

- 常用文档只留现行规则、定义、实现入口和未决事项；不再累积批次流水、旧参数、验收读数与交接过程。
- 本批过程先写`docs/design/<主题>-<日期>.md`。收尾时将有效结论并入现行文档，原过程移入旧记录目录，从常用入口移除；未决事项留下摘要。
- 历史档案只在明确查阅授权内读取。归档维护可按明确清单复制、校验字节和登记路径，不因维护而自动通读既有档案。
- 设计稿是否现行取决于内容和实现状态，不按文件日期或是否已实现一刀切；尚在实施、待裁决或承载现行契约的设计继续保留。
- `docs/development-conventions-changelog.md`只记录当前规则维护入口；历史变更流水归旧记录区，不列为日常必读。
