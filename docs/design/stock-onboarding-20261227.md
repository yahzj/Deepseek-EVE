# 股市新手引导与专业界面导览

状态：已实施并本地验证通过，待船长验收与发布。2026-12-27，主树 `main`。

## 船长原话与确认

- 「现在我需要你做个股市游玩的流程引导，目标是12岁的用户，引导玩家怎么玩夺股战，怎么买股票参加夺股战，包括去专业界面买股票回来参加夺股战，还有专业界面的界面介绍，给第一次进界面的玩家看的，看过的就不用再看了。引导内容还有出入金，介绍游戏是PVP，玩家的行为会影响市场等。不过要留一个能手动回看引导的入口。引导内容的文字不要太AI太不像人写的。界面UI等要审美统一符合整个游戏的设计。」
- 2026-12-27 确认采用推荐方案：看过状态存浏览器本地；首次进入专业交易用遮罩高亮导览；回看入口收进「指南」弹窗；文案按短句大白话写。

## 范围

- 首次进入股市的 5 步欢迎引导：登录玩家、数据就绪后自动弹出，可跳过或关闭，看过即不再自动出现。内容覆盖玩家对抗、入金与出金、买第一只股票（新股申购 / 专业交易现货 / 快速买入）、夺股战规则、落单 10 秒由系统股东补位。
- 首次进入「专业交易」且处于上市状态时的 5 步界面导览：依次高亮并说明顶部界面切换、页签栏、资产与出入金、指南入口、夺股战切换按钮；看过即不再自动出现。
- 回看入口：顶栏「指南」弹窗顶部新增「重看新手引导」，上市后在专业界面还可「重看专业界面导览」。
- 新文案 28 条 `ui.stockWelcome.001`–`028`，只写中文，`en: ''`、`enDeferred: true`，已登记 `docs/l10n-pending.md`；复用已有按钮文案。
- 不做：不改后台、接口、数值、存档结构；不改现有「指南」九章和「首股路径」；游客不自动弹；旧服（`phase=disabled`）不弹。

## 实现模块

- `apps/desktop/src/renderer/src/features/exchange/onboarding.ts`：本地看过标记、自动弹出判据、导览高亮框与气泡位置的纯函数。
- `apps/desktop/src/renderer/src/features/exchange/components/StockOnboarding.tsx`、`exchangeOnboarding.css`：欢迎卡与专业界面导览组件及样式，沿用现有 `--wui-*` 主题变量、Carbon/lucide 图标与减少动态媒体查询。
- `apps/desktop/src/renderer/src/features/exchange/trading/ExchangeDesk.tsx`：首次触发、回看接线、`data-tour` 目标标记。
- `apps/desktop/src/renderer/src/features/exchange/trading/ExchangeHelp.tsx`：指南弹窗里的回看按钮。
- `packages/data/src/l10n/table.ts`、`docs/l10n-pending.md`：新增中文文案与待译登记。
- `apps/desktop/tests/exchange-onboarding.test.ts`：查看状态持久化、弹出判据、气泡定位与首屏渲染用例。

## 边界与已知取舍

- 「看过」记录存浏览器本地（`whale-idle:exch-onboard-welcome`、`whale-idle:exch-onboard-pro`），换设备或清缓存会再看一次；不写入游戏存档。
- 存储不可用或异常时按「未看过」处理且不抛错。
- 专业界面导览只在上市后首次进入专业交易时自动触发；申购期只弹欢迎引导，切到新股申购去操作。
- 观感与真机体验待船长验收；本次未改线上，未部署。

## 验证

- `npm run verify -- --tier=T1`：6 条命令通过（含 Go 交易所专项）。
- 相关客户端 Vitest：6 个文件 116 项全部通过（含新增 `exchange-onboarding.test.ts` 12 项）。
- `npm run typecheck` 通过。
- `cd web && MSYS_NO_PATHCONV=1 npx vite build --base=/` 构建通过（产物 undef/体积警告为既有现象）。
- 未做浏览器观感验收与线上部署。
