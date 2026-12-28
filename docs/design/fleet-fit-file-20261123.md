# 舰队装配文件

状态：实现完成，待船长验收；三号 / verify / 2026-11-23。方案已获船长确认，未授权合入、推送或部署。

## 授权与范围

船长要求舰队装配可导出为实际 JSON 文件，导入检查仓库缺货与缺插件，并在安装不可拆卸插件前提醒。2026-11-23 确认同型号匹配、缺货整套不应用、插件二次确认及提示文案。

- 导出当前作战编队的型号、顺序（首舰为旗舰）、高/中/低槽装备、无人机、插件、弹药档位。
- 不包含账号、完整存档、舰船实例 ID、个人船名、货仓数量；不增加随档字段。
- 导入先预览，同型号可选择目标；仅使用仓库和所选舰船可拆装备，不拆其他舰船。
- 缺船、缺件、插件冲突、槽位/CPU/机舱/指挥预算或停靠限制不满足时整套拒绝；应用重新检查。
- 插件只补装，不能卸除；列出新增插件并确认“本次将安装以下舰船插件。插件安装后无法拆卸，是否继续？”后才可提交。
- 不改变旧单舰方案的“尽力装配”行为，不增加预设管理、自动采购、制造或弹药预载。

## 实现边界

功能域：舰队装配。参照 fleetPresets、fitPresets 与 ships/fitting 正式命令，不跨玩法域。

- 文件格式与有界校验、导出归 ships/fitting/fleetFitFile.ts。
- 匹配、库存汇总、正式命令预演和一次提交归 ships/fitting/fleetFitPlan.ts。
- 界面归独立 FleetFitTransfer / FleetFitImport 组件；FleetPresets 只插入口。
- 超 800 行的 engine.ts 与 index.ts 不扩写功能体，仅增加薄命令桥接/公开导出；功能本体均拆到上述小文件，不重构其他引擎职责。
- table.ts 只定点登记本功能 ID；英文延期；不准备玩家公告，不修改发布配置。

## 依据与验证

- .wiki/projects/pitfall-combat-fleet.md，confidence: extracted；特别核对扩槽与插件归属。
- ui-ux-pro-max：error summary validation confirmation，ux 域；缺货表与错误摘要放预览内，非仅 toast；错误 role=alert，图标入口具备名称。
- 专项覆盖解析边界、跨舰库存守恒、缺货零副作用、插件同件复用/冲突/确认、停靠门禁、CPU/槽位/无人机与确认时重验。
- UI 沿既有弹层、表格、按钮与主题令牌；几何读数不替代船长观感验收。

## 验收入口与当前结果

- `npm run test -w @whale/core -- fleet-fit-file.test.ts fit-presets.test.ts fleet-presets-20261107.test.ts ship-plug.test.ts plug-slot-add-20260927.test.ts`：100 项通过，其中本功能 23 项。
- `npm run verify`：最终代码 T2 七项通过；`npm run l10n:params` 无明确漏参；`git diff --check` 通过。
- `npm run build`：最终桌面 main/preload/renderer 构建通过；`web` 下 `npm run build` 通过。已有大包及 perf 静态/动态混用提示不属本批。
- `node tools/fleet-fit-browser-check.cjs`：自有隐藏 Chrome / 桌面 renderer 构建作为静态网页；classic/modern × 1366×768/390×844，实际文件下载、文件选择导入、缺货禁用、不可拆卸插件确认、应用扣库及重载保持全部通过。只验证网页文件流程与几何，不等同 Electron 外壳或观感验收。
- 独立只读审查发现同型号贪心匹配误报插件冲突，已改为增广匹配并补确定性回归。

### 合成档与复跑

运行浏览器工具自动生成 `tools/_ui-artifacts/fleet-fit/test-save-fleet-fit.json`、`desired.json`、`short.json`；来源为 `tools/fleet-fit-fixture.ts` 全新合成，非个人档。用独立测试浏览器载入合成存档后，进入舰船页“我的舰队”，点击导入舰队装配，选择 `desired.json` 验证补装与插件确认，选择 `short.json` 验证缺货拒绝。`test-save-fleet-fit.json` 是完整合成存档，不能用舰队装配入口读取；装配 JSON 也不能当游戏存档。

工具产物的 `classic/modern-1366/390/whale-fleet-fit.json` 为实际浏览器下载文件；`readings.json` 为几何与操作读数，截图供船长验收。工具启动的浏览器与临时静态服务在结束时关闭；个人档、云端、服务端均未触碰。

## 待验收

本地实现与专项验证，不合入、不推送、不部署。整库 core 回归按仓库纪律留到船长集中验收。未新增本功能专用静态检查，仅登记已有架构单点。
