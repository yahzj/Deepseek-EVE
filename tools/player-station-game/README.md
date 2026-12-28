# 正式空间站浏览器冒烟

只验证正式本机构建，不使用独立空间站实验页，不读取个人存档。

## 运行

在当前工作树根目录运行。默认读取 `tools/_ui-artifacts/player-station-game-dist`，先由构建负责人更新构建。

```powershell
npm exec -- vite build --config tools/player-station-game/vite.config.ts
node tools/player-station-game/smoke.cjs
```

已有独立构建时，`--dist` 指向包含 `index.html` 的目录，可传绝对路径或相对当前工作目录的路径。也可设置 `WHALE_STATION_DIST`，命令行优先。冒烟只读取构建，不执行构建或清空该目录。

```powershell
node tools/player-station-game/smoke.cjs --preview --dist "tools/_ui-artifacts/station-candidate"
node tools/player-station-game/smoke.cjs --debug --dist "tools/_ui-artifacts/station-candidate"
```

六个模式选项互斥。普通试玩已包含交班和续运，完整回归只需运行一次 `--all`。

| 选项 | 组数 | 范围 |
|---|---:|---|
| 不指定模式 | 48 | 原有 `both`，普通试玩和调试 |
| `--all` | 52 | 普通试玩 20、调试 28、建站运输 4 |
| `--preview` | 20 | 交班、末次扫描、开关、续运、居民安置 |
| `--debug` | 28 | 每个视口 6 组，两种桌面布局各加 2 组发现检查 |
| `--transport` | 4 | 副船和主控舰队并行运料 |
| `--handover` | 4 | 普通试玩的交班部分 |
| `--supply` | 12 | 普通试玩的末次扫描、开关和续运部分 |

`--jobs` 可选 1 至 4，默认 2。设为 1 时串行。经典、现代布局各分桌面和触控两片。每片独立启动 Chrome、临时配置、页面和本机服务，使用随机端口，按顺序完成该片的存档、重开和后续操作。所有模式共享同一并发上限。

已有本次构建和运输合成档时，可在同一个 PowerShell 进程中运行以下命令。把两个路径换成本次目录。

```powershell
$env:WHALE_STATION_FIXTURE_DIR = (Resolve-Path 'tools/_ui-artifacts/station-transport-20261228').Path
$dist = (Resolve-Path 'tools/_ui-artifacts/station-transport-20261228/web').Path
node tools/player-station-game/smoke.cjs --all --jobs=4 --dist "$dist"
```

只验证调度与汇总时运行 `npm run test -w @whale/core -- tests/station-browser-parallel-20261228.test.ts`。该单测不启动浏览器。

## 交班专项

```powershell
node tools/player-station-game/smoke.cjs --handover --dist "tools/_ui-artifacts/station-candidate"
```

`--handover` 是 `--preview` 的交班部分。经典和新版各跑一遍桌面鼠标和手机触屏。只用合成档，在普通游戏页面操作。

1. 先打开 `growth`，核对成长纪事 8/8、繁荣度 250，仅生活条件达标。演练不可用，交班入口未开放，存档副本执行交班也应被拒绝。
2. 再打开 `handover`，核对生活、生产、协会往来、驻防已达标。点无损演练，等正式模拟完成并显示守城证明。先暂缓交班，核对资产和实战记录未变。
3. 再次进入并确认交班。核对协会呼号、模拟来袭数、击毁数和预计耗弹。经典桌面看完五幕，其他组合直接阅读。检查通讯、重开回放、重复交班拦截和资产守恒。

## 建站材料专项

```powershell
npm exec -- vite build --config tools/player-station-game/vite.config.ts --outDir "../tools/_ui-artifacts/station-transport-20261228/web"
npm exec -- tsx tools/player-station-game/generate-transport.ts
npm exec -- tsx tools/player-station-game/generate-transport.ts --smoke
node tools/player-station-game/smoke.cjs --transport --dist "tools/_ui-artifacts/station-transport-20261228/web"
node tools/player-station-game/smoke.cjs --supply --dist "tools/_ui-artifacts/station-transport-20261228/web"
```

- 生成器默认写入 `tools/_ui-artifacts/station-transport-20261228/test-save-station-transport-20261228.json`。全图已探索，站体已批准，尚未发船。请在独立测试配置下用本机构建打开 `/?station-preview=1`，从「设置 → 账户 → 存档管理 → 加载存档文件」导入合成档。进入「空间站 → 建设 → 运输」后，勾选旗鱼和海牛，把飞鱼留在鲣鱼的主控编队。先发任意一组，再发另一组。不要把合成档导入个人档所在的页面。
- 生成器的 `--smoke` 只在内存中试运，验证两种发船顺序、自带 10 件光学透镜组、仓库补货、在途存读、船只占用。附带六组计时，测试上下文中排除随机袭击，按正式时钟推进至全部返港并核对离线结果。
- 浏览器 `--transport` 使用上述合成档。经典与新版各跑桌面、竖屏触摸。实际点击多选副船及主控连续出航，重载后依次停一艘、全停、从活动栏折返。测试接口只用于读取快照和持久化。
- 浏览器 `--supply` 单独运行原有非调试的末次扫描、开关重载、批准主体、单艘鲸王续运与第二趟停运。两趟都以正式返港时点核对船锁、货单和入账。独立于交班与居民验收。

Chrome 启动需要执行权限。默认使用本机 Google Chrome，可通过 `CHROME_PATH` 指定其他 Chrome 可执行文件。
脚本复用 `wormhole-expedition-journey-shared.cjs` 的 `CdpConnection`、`JourneyPage`、`settingsScript`、`staticServer`。
静态服务器仅在运行期间存在；结束关闭本次服务器及自建 Chrome PID，并校验临时目录边界后清理自有 profile。

## 本机试玩

每次运行使用独立临时浏览器配置，各组从合成档开始。在经典与新版布局下分别检查 1366×768 鼠标和 390×844 触屏。工具只向 `127.0.0.1` 的临时端口导航。

- 首次访问 `/?station-preview=1` 由游戏写入 `whale:idle:station-preview`。无参数重开验证保留，`/?station-preview=0` 关闭后再次无参数重开。两种状态都检查调试导航、工具和测试接口未暴露。
- `lastScan.ts` 用正式命令推进首次任务与扫描，停在 19/20。桌面先领取造船任务，触屏在全图后领取。普通页面完成末次扫描，验证任务定位星图、古站卡进入、任务直达，以及关闭后看得到古站但不能进入。
- 真实点击批准主体、启动副船续运、第二趟在途停止。逐次用设置页存盘，重开核对航单、趟数、扣料、入账及船锁。两次返港和首次安置前，`fixture.ts` 在内存中对上一步合成存档调用正式引擎，生成距事件 5 秒的独立起点。页面按真实时间完成首趟返港后续运、第二趟返港后停运和首名居民安置。材料分别在每趟去程结束时入账。
- 从全图养成档进入六页签，逐页点击并核对页签与面板的关联、滚动和溢出。完整覆盖上方交班专项，交班后从结局区进入通讯。
- 网页保存只检查 `state.logs` 为空。发现、安置、生产和自主四封通讯不应弹窗。逐封点击，核对唯一标题、正文、列表和阅读页的投递时间，重开后核对已读状态和原始时间戳。

### 旋转触屏排查

遇到入侵警报时，先等警报结束，再按实际遮挡次序收起旗舰提示和普通通讯。站内四封通讯出现弹窗仍会报错。二级滚动检查包含展开的科研目录。

点按前先将控件滚入视口，等待位置和焦点稳定，再用 `elementFromPoint` 确认命中控件或其子元素。只有命中后才通过 CDP 发送触摸事件。保存按钮还要等账户面板的滚动位置连续五帧稳定。

保存超时时查看 `report.json` 的 `saveTouches`。对比 `before` 和 `last` 中的坐标、`scrollTop` 与 `focus`，再看 `events` 中是否收到可信的 `click`。若点击已送达，脚本会等待网页存档的 `savedAtWallMs` 超过 `stamp`。仅当没有收到点击且存盘时间未更新时，才重试一次保存。站内业务按钮不会自动重试。

## 调试回归

- 未全探索不显示古站标记。
- 全探索、调试开启有空间站导航，无旧 stellar 调试导航。
- 真实点击出港、普通星图古站标记、详情古站卡、进入正式空间站页。
- 真实点击激活、批准主体、运输；快照比较激活及批准不发资产，运输从原仓扣料并锁定原有副船。
- 使用正式存盘入口后读取、清洗存档并重载，核对物资、航单和副船锁。
- ready 合成夹具覆盖 classic/modern、1366x768/390x844、六页签、二级滚动与末端控件可达、水平溢出、本地化 ID 泄漏及浏览器异常。
- ready 档验证条件不足时无法交班，站内布局和运输分区可切换。点击发展目标跳转后，核对选中页签、分区焦点与面板滚动位置。
- wheel 内部夹具从主体和电源刚完工开始，桌面悬停与触屏点选分别检查设施说明和材料表。真实下单后核对两块地同时施工、按实际料单扣仓和存档重载。
- handover 档在两种布局和视口上点击无损演练和交班，核对原有资产、五幕记录、回执和保存重载。
- crew 合成夹具在两种布局和视口验证：待回复通讯显示于建队表单前，结果说明不靠悬停，两个分支分别用鼠标与触屏回复；只发所选结果，存盘重载不重发。
- 调试和本机试玩均关闭时无空间站导航和进入按钮，已发现标记与卡片保留。
- source夹具覆盖来源站受保护人口和停泊副船，通过真实按钮启动120000ms空返，核对返回航单、副船锁、资产守恒及source/return档正式加载；不等待两分钟，不推进测试时钟。

## 扩站与交班复测

在根目录运行以下两步。使用本地构建目录，每个起点仅监听本机的独立随机端口。只给空白来源写合成档。用临时浏览器配置打开打印出的完整地址，关闭通讯，点「出港」，在穹顶墓园点古代休眠站并进入空间站。按 Ctrl+C 结束本次服务。勿在个人存档页面导入。

```powershell
node tools/player-station-game/generate.cjs --expanded
node tools/player-station-game/local.cjs tools/_ui-artifacts/station-ops-rc
```

扩展生成写入 `tools/_ui-artifacts/player-station-expanded-saves/`，共 25 份。包括下方十个起点的现版副本和下列合成档。

- `wheel` 首次通电。选空位预览施工，`rebuild` 九电源满格时先停一座再原位改建，`blackout` 从停电恢复。
- `residents-7/10/11/165/201/220` 和 `outer` 经正常命令扩站。补仓后只推进到下一事件，每个节点保存再读。点选研究室，换位预览后取消或确认。
- `outage-0/1` 以 220 人在站、10 人在途，分别停一座电源、生命维持。检查保护和接收。`home` 是 230 人到站的对照。
- `growth` 仅完成八项成长纪事，保留作条件不足的样本。
- `handover` 在成长档基础上补齐科研、生产、交易、协会试单、维护交付和驻防。技能、蓝图、物资和市场报价由合成档提供。进站后先演练，通过后在本次游戏内确认交班。
- `completed` 由生成器运行正式演练并确认交班后保存，可回放并继续建设。

## 节奏与旧档复测

先保留旧版生成的十份合成档在 `tools/_ui-artifacts/player-station-game-saves/`。若要比较旧版迁移，不要用当前生成器默认输出覆盖这些样本。扩站参数 `--expanded` 使用另一个目录。下列脚本在根目录执行，不读取个人存档。

```powershell
node -r tsx/cjs tools/player-station-game/supplyStudy.ts | Set-Content -Encoding utf8 tools/_ui-artifacts/station-residents-supply-20261223.json
node -r tsx/cjs tools/player-station-game/residentCheckpoints.ts
node -r tsx/cjs tools/player-station-game/residentMatrix.ts
node tools/player-station-game/residentReport.mjs
```

四种物资起点分别搭配三条路线与三种回访间隔。每次离线独立套用时间上限。调度耗时不代表玩家操作时间。汇总写入 `tools/_ui-artifacts/station-residents-summary-20261223.json`。另看未提前给料的自然档卡在哪里。

## 合成档

运输和交班生成器默认沿用各自的输出目录。需隔离复测时，在当前进程把 `WHALE_STATION_FIXTURE_DIR` 设为独立临时目录的绝对路径。生成、扩展生成、运输 `--smoke` 及浏览器 `--transport`、`--all` 的运输组都使用这个目录。指定目录缺少运输合成档时直接报错。其他浏览器用例仍在内存中独立合成。

用 `loadSaveFile` 读取生成文件，在 `state.logs` 中按 `kind === 'system'` 核对起点。建站运输档记录补给前后，停在僚舰装货、尚未派船。交班反例 `growth` 标明条件不足，`handover` 记录补齐技能、蓝图、物资和报价前后，保留手动演练与交班。仅 `completed` 追加正式演练并交班后的回放说明。网页正式保存及本地试玩注入仍清空日志，核对生成记录请直接查看合成文件。

```powershell
node tools/player-station-game/generate.cjs
```

生成器只使用独立合成档和游戏引擎，不读取个人档。十份文件输出到 `tools/_ui-artifacts/player-station-game-saves/`。

| 文件 | 验收起点 |
|---|---|
| `test-save-player-station-last-scan-20261223.json` | 已领寻找人类任务。去星图继续扫描最后一处未知信号 |
| `test-save-player-station-late-claim-20261223.json` | 全图后再领第一次造船，检查任务能否追上 |
| `test-save-player-station-dispatch-20261223.json` | 主体已批准。选择鲸王级，比较单趟和续运 |
| `test-save-player-station-overnight-20261223.json` | 续运刚出发，合成时间提前八小时。核对一次离线结算和趟数 |
| `test-save-player-station-morning-20261223.json` | 主体已建成，亲自给电源选址，然后建生命维持和服务中心 |
| `test-save-player-station-unexplored-20261121.json` | 缺少穹顶墓园探索，不应显示古站标记 |
| `test-save-player-station-discovered-20261121.json` | 全图已探索、尚未激活；原仓具备主体建材及真实副船，验证激活、批准和运输 |
| `test-save-player-station-ready-20261121.json` | 已激活、主体及九座设施已建成、六名居民和设施所需科研，验证六页签 |
| `test-save-player-station-crew-20261201.json` | 一队舰员已完成考核和部分火控训练，保留一封待回复通讯；从空间站的舰员页开始 |
| `test-save-player-station-growth-20261201.json` | 正式引擎从空站经营至八项目标全部达成，交班条件仍不足 |

导入前先在原游戏“设置 → 存档 → 存档管理”中导出或备份当前档。建议在独立浏览器profile、同一本机构建地址验收；不要把合成档直接覆盖到正在玩的个人档。
在本地回环地址打开 `/?station-preview=1`，从“设置 → 账户 → 存档管理 → 加载存档文件”选择对应 JSON。全探索后可从“出港”的穹顶墓园标记进入古站详情，也可在重要任务里直达空间站。无需打开调试模式。
验收结束从同一入口恢复此前导出的个人档，或直接关闭并删除独立测试profile。导入不会自动备份原档。

`source` 仅为浏览器smoke的额外内部模式：它从ready建立一名 `protected/receiveMs=0`、五名 `resident/receiveMs=120000`、一个来源站停泊船及人口锁，并关闭生活保障保留等待计划。
包含调试组时，各分片还输出 `*-source-save.json` 和点击后 `*-return-save.json`，均经正式 `loadSaveFile` 验证。

页面业务操作通过 CDP 鼠标或触摸点击。调试组的 `__whExpeditionTest` 仅用于 `snapshot` 和 `persist`。普通组通过设置页手动保存，重开时不再注入夹具。两组都不调用测试时钟或测试业务命令。
`JourneyPage.text` 会在运行时 DOM 临时加 `data-wh-journey-action` 定位按钮，不修改应用源码；SVG 标记使用应用已有 `data-station-id`。
几何检查按逻辑 `clientWidth/scrollWidth` 判断，因此兼容手机旋转布局。浏览器读数不等于船长观感验收。

每次输出到 `tools/_ui-artifacts/player-station-game-smoke-<timestamp>/`。根目录 `report.json` 按布局和视口顺序汇总用例、截图绝对路径、触控记录和错误。`shards` 列出各片的地址、Chrome PID 和明细报告路径，根级 `url`、`ownedPid` 沿用第一片。每片在自己的子目录（如 `classic-1366`）保存 `report.json` 和逐页截图，页面失败时尽量保留错误阶段、界面文本和 `failure.png`。

逐片和总表的 `coverage` 均核对用例名称。缺失、重复、额外或错片都会导致失败。Chrome 提前退出、分片线程出错、控制台错误、浏览器异常和界面断言失败也会令总报告 `success` 为 `false`，命令退出码非零。其他分片继续执行。

## 2026-12-01 结果

当时的正式本机构建通过 28 组流程，输出 56 张截图。浏览器未捕获异常与 `console.error` 均为 0。报告位于 `tools/_ui-artifacts/player-station-game-smoke-1796105349817/report.json`。

四组轮盘测试均显示八种设施。桌面悬停或触屏点选能读到生命维持的六行料单和服务中心的七行料单，确认后两块地同时施工且按料单扣仓。四组养成终点测试均从正式推进产生的 `8 / 8` 存档完成自主确认。两类流程都通过正式加载和界面重载。

## 2026-11-21 结果

2026-11-21 最终正式本机构建已重新生成，包含穹顶墓园`galaxy-vault`地点修正、来源返航入口与舰员未绑定状态。
最终矩阵输出为 `tools/_ui-artifacts/player-station-game-smoke-1795246540498/`，16组流程、24个页签检查、44张截图，脚本退出码0。

- 两种布局的发现门槛、古站标记点击、详情卡、正式页进入、激活不发资产、主体批准不扣料、真实副船运输扣原仓、存盘重载均通过。
- classic/modern 的桌面与手机六页签均可达；二级面板滚动、末端控件可达、站内无水平溢出、无原始本地化ID均通过。
- 四组调试关闭场景均无空间站导航和进入按钮，已发现标记与卡片保留。
- 四组来源站场景均从人口页真实点击空船返航，核对两分钟时长、船锁不提前释放、计划停止、人口与资产不变，正式回读source/return存档通过。完整到达时序由core专项覆盖，浏览器没有加速时钟。
- 浏览器未捕获异常0条，`console.error` 0条。
- modern手机调试外壳的底部导航已修复：源CSS仅让组内普通按钮在78px基准上参与收缩，以完整内容宽度作下限，不裁切图标或文字。根 `clientWidth=1200`、`scrollWidth=1200`、`scrollLeft=0`。
- 新增导航可达断言：每个modern导航按钮完整位于导航/根容器内、中心命中自身、文字没有横向溢出；本次全部通过。先前22逻辑像素溢出的证据保留在 `player-station-game-smoke-1795243872801/`。

手机使用390x844物理视口、移动UA、触摸及竖屏方向，正式应用会旋转为1200逻辑宽度。不能仅缩小窗口而仍报告横屏。
ready夹具显式造九座设施、六名居民及高级设施所需科研，并经正式 `loadSaveFile` 校验；这些仅为合成验收前提，不代表游戏激活会发放设施或人口。
