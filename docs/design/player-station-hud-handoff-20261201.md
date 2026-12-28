# 空间站 HUD 优化交接卡

> 状态：已完成本轮交接。2026-12-23，按船长指示将零号内容整合至主树。后续以主树及[复验记录](save-station-fixes-20261223.md)为准，下文为 2026-12-01 零号交接时的工作区说明。
> 船长原话：「你写一张交接卡，我打算将HUD优化交给其他会话」。本卡交接现状和边界，不代表下面的优化建议已经过观感确认。

## 一、先接对工作区

- 当前代码在 `H:\大鲸鱼\Deepseek-EVE-zero`，HEAD 为 `2810d8a0d676fce175f9ff54d9b275deb3c87880`。
- **本轮养成收束和界面改动均未提交、未合入、未推送、未部署。只检出该提交或同名分支，拿不到这些改动。** 接手先核对实际路径、分支与 `git status --short`，读取工作区现状再编辑。
- 本会话本轮只新增交接卡并刷新索引，不继续改 HUD。另一个会话开始写之前，应确认双方不同时编辑空间站界面和样式。需要换工作树或搬运未提交内容时，先协调，不能自行重建一份旧版或覆写当前修改。
- 不自动提交、合入主树、推送或部署；不读取或覆盖个人存档。遵守主树 `AGENTS.md` 和 `docs/catalog.md`，不查归档、Git 历史正文或 `content-csv/`。

## 二、本次接手范围

默认承接**第二阶段空间站页的 HUD、信息层级与操作布局**。如果船长说的 HUD 还包括全游戏顶栏、底部导航、日志栏、缩放或旋转系统，先确认扩大的范围，不能凭本卡改全局外壳。

可先检查页面空间利用、状态读数是否足够集中、字号对比、区块密度、行动和阻塞原因是否易于扫描。下列是接手评估方向，不是已经定位的故障或批准的重做方案：

- 页头目前只有站名和居民容量，可评估如何展示玩家当前真正需要的电力、工程、用工及警戒状态；数据必须来自正式运行视图，不另写计算规则。
- 建设页串联运输、主体/地块、扩建升级、发展目标，人口与生产页各含多个子面板。可优化分组和主次，避免表单等权铺满、关键信息埋在页底。
- 已有两套全局布局和移动旋转，物理手机截图会呈侧向画面；这不是单凭截图就能断定的方向错误。应在实际输入、逻辑尺寸和当前方向模式下验证。

先查同域组件与取数，再按开发约定§九之八查询 `ui-ux-pro-max`，给出简短视觉方案后按规则确认。保持游戏现有美术和令牌，不擅自改成新的全局风格。知识库参考入口为 `.wiki/references/designing-interfaces-tidwell.md`（`confidence: verified`）；工具未接入时用定向 `rg`/读取并如实说明。

## 三、现有功能和不可退化的交互

正式流程已接通：古站发现、运料建站、复苏人口、工种培训、采矿/精炼/制造、六项科研、9格扩到16格、设施升级、舰员培养、护航守备和三处清剿，最后由玩家确认自主据点。功能闭环不等于长期舰员内容库已经做完。

- 保留建设、人口、生产、科研、舰员、安全六页签的功能可达性；一级页面不滚，内容在二级面板内完整可达，不硬裁切。
- **点击空地弹出建造轮盘，每种建筑一个按钮。** 当前有八种设施、固定八方位；桌面悬停看说明和耗材，触屏先点选详情，再确认建造。不同地块可同时施工，不能退回全站单工程。
- 主体完工后显示八项发展目标；未达成的跨页目标能直达对应页签，切换后面板回顶部、焦点转至页签。自主确认由玩家主动操作，不自动发奖或进入第三阶段。
- 舰员待回复通讯在页首，两个结果及其类型、说明直接可读，不仅靠悬停；普通工种课程和舰员训练/进修共用单席，禁用态与真实阻塞原因要保留。
- 导航与进入操作仍受调试门禁控制，全探索后的古站标记及详情保留现行行为。不要顺手开放正式入口。
- HUD 优化不改经济数值、材料、科研、成长、人口规模、船锁或存档格式。存档仍为 v32，最低可读 v31；所有写操作交回现有引擎命令，界面不能直写状态。
- 中文沿稳定 id 和唯一表；新增/改写玩家文案按 `whale-copy` 先审，不擅自准备英文或公告。未定稿的特殊战斗技能与百条级内容不归本次 HUD 工作。

## 四、代码入口

以下路径均相对零号仓库根。先读本域，不全文扫描大外壳。

| 路径 | 职责 |
|---|---|
| `apps/desktop/src/renderer/src/features/stations/PlayerStationGamePage.tsx` | 正式页入口、页头、六页签、反馈、二级滚动及引擎命令 |
| 同目录 `PlayerStationPanel.tsx`、`PlayerStationDetails.tsx` | 主体/地块、选中设施、工程列表、料单和参数 |
| 同目录 `PlayerStationWheel.tsx`、`PlayerStationWheelMenu.tsx` | 轮盘选项、定位、鼠标/触屏/键盘交互 |
| 同目录 `PlayerStationGameOperations.tsx` | 制造、进修、扩建升级和警戒 |
| 同目录 `PlayerStationGameCrew.tsx`、`PlayerStationGameSecurity.tsx` | 舰员、待答通讯、安全任务及发展目标 |
| 同目录 `PlayerStationPopulationPanel.tsx` 等 `*Panel.tsx` | 人口、基础培训、采矿、精炼、科研子面板 |
| 同目录 `playerStation.css` | 空间站域样式，优先把样式修改限制在这里 |
| 同目录 `PlayerStationGameSupport.ts` | 文本、错误原因及命令类型适配 |
| `packages/core/src/playerStation/gameRuntime.ts` | 正式宿主与各域运行视图，只读核对取数和门禁 |
| `packages/data/src/playerStationText.ts`、`packages/data/src/l10n/table.ts` | 空间站语义 id 映射及唯一中文表 |

全局悬停沿用 `ui/Tooltip.tsx`，旋转判定沿用 `ui/toyOrientation.ts`。当前自动档为窗口高度达到宽度的1.5倍时旋转，另有手动横屏/竖屏档；不要在空间站另做方向判定。需要动全局样式时先核对源文件和生成流程，`layout-css/styles-classic.css`、`styles-modern.css` 不直接手改，生成命令为 `npm run ui:layout-css`。

交接时已有修改：上述 `PlayerStationGamePage.tsx`、`PlayerStationGameCrew.tsx`、`PlayerStationGameSecurity.tsx`、`playerStation.css`；core 的 `crew.ts`、`gameRuntime.ts` 及对应专项；`tools/player-station-game/` 的夹具、生成器、冒烟、说明及新增 `growthJourney.ts`；两份本批工作文档和索引。**这些不是待清理的脏文件，不要回滚或覆盖。**

## 五、复现和验证入口

现有本机地址为 `http://127.0.0.1:5188/`，写卡时 HTTP 200；它服务 `tools/_ui-artifacts/player-station-game-dist`。端口可能随会话结束失效，先核对服务和产物，不关闭来源不明的进程。修改源码后必须重构建，不能继续用旧静态产物验收。

```powershell
# 在 H:\大鲸鱼\Deepseek-EVE-zero 执行
node node_modules/vite/bin/vite.js build --config tools/player-station-game/vite.config.ts
node tools/player-station-game/generate.cjs
node tools/player-station-game/smoke.cjs
```

生成器只写合成档，输出在 `tools/_ui-artifacts/player-station-game-saves/`。`ready` 看六页签，`crew` 看待答通讯，`growth` 看八项齐全但尚未确认自主的终点，`discovered` 看主体未建阶段；`wheel` 是冒烟内部的主体/电源刚完工断点。具体文件名和隔离 profile 的导入说明见 `tools/player-station-game/README.md`。不要在个人游玩 profile 覆盖存档。

接手前基线：空间站专项18个文件、351项通过；T1五项检查及正式Vite构建通过；浏览器28组、56张截图，异常和 `console.error` 均为0。报告与截图在 `tools/_ui-artifacts/player-station-game-smoke-1796105349817/`。这些是本轮改动前的基线，**不能替代新 HUD 的验证**；集中整库回归尚未执行，浏览器几何通过也不等于船长观感验收。

验收保留 classic/modern × 1366×768桌面/390×844触屏；方向另核手动竖屏与横屏。检查无重叠、横向溢出、截字或末端控件不可达；轮盘详情和二择在触屏仍完整可读；新状态须随真实命令和推进更新。冒烟依赖结构或选择器调整时同步适配，保留原业务断言，不能通过删除断言让新版通过。测试桥只用 `snapshot/persist`，不替代玩家点击或加速业务。

按实际修改运行 `npm run tier` / `npm run verify`，只改样式按T0-style；TSX改动按T1，涉及共享检查工具或跨域按规则升档。改行为补专项，不擅自跑集中整库回归。Windows 沙箱内 `tsx` 曾因 `uv_os_get_passwd ENOMEM` 失败，应申请沙箱外执行原命令，不改依赖绕过；Chrome也需执行权限。

## 六、交付要求

提交前核对 diff，保留本卡所列已有修改；提供最新构建、前后对照和可复跑结果，说明改动是否仍限空间站域。不要把本轮候选布局、长期内容缺口或截图主观感受写成船长已批准的结论。

当前功能与剩余内容见 `docs/design/player-station-growth-finish-20261201.md`；通讯正文待审见 `docs/design/player-station-crew-dispatch-20261201.md`。本卡不授予主动联系其他会话或创建新会话的权限，由船长指定接手会话。
