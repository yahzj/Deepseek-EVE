# 网页存档救援

状态：已实现，零号本机验证通过，船长已同意本地合入。2026-12-28。

船长原话「最低正式支持到 Chromium 111，旧版本暂时不做额外兼容。你先在零号工作区把存档救援功能实装了吧，注意不要影响现有玩家的存档安全。」

后续确认「中英文一起完成，集中审阅」「按此执行，只在零号本机交付」。同意在网页启动与存档界面提供独立救援入口，允许原样下载浏览器主档、手动备份及空间站升级前副本。只读、异常档、跨标签页变化和隐私检查进入现有 Vitest。不添加检查命令。

## 范围

- 以 Chromium 111 为正式支持下限。保留当前能力自检，不按浏览器版本封禁，不降级游戏主包。
- 救援页为同站静态文件。与预置启动页一样，独立提供中英文。游戏界面链接走 ui.boot.228。正常游戏启动不加载救援代码或扫描备份。
- 不启动游戏、运行离线结算、读取绑定文件、连接云端或操作铁人账本。不清理、修复、导入或修改存档。真正导入仍通过原有校验。
- 零号本机验收后，船长要求「将零号工作区的存档救援功能提交并合并到主树，注意不要覆盖主树正在进行的修改」。范围限本地合并，保留主树在制改动，不推送、不改公告、不部署。

## 依据

以 [启动自检](../boot-codes.md)、[存档边界](../architecture.md#存档与保存)、网页 storage.ts 和两处 stationBackup.ts 为准。知识库参考主树 .wiki/concepts/save-architecture.md 与 .wiki/projects/pitfall-save-data.md（均为 extracted）、.wiki/references/designing-interfaces-tidwell.md（verified）。工具未注入，改用目录与定点检索。界面参考现有首屏故障面板，ui-ux-pro-max 的 error recovery 查询建议指明下一步并让读屏器能获知错误。

## 入口与保护边界

- 网页静态首屏等待或失败时可打开「存档救援」。预置脚本和主包都不可用时，载入页等待 12 秒后显示独立链接。也可直接在原游戏目录打开 `rescue.html`。自建站路径为 `/rescue.html`，Pages 路径为 `/Deepseek-EVE/rescue.html`。请使用原应用、原浏览器、原网址，不能从本机双击文件读取线上存储。
- 游戏主包已接管后，可在启动错误、写锁不可用、或「设置 → 账户 → 存档管理」打开。新标签页与诊断、反馈分离，不把查询串、角色名、存档正文或异常信息送入反馈。不加载引擎或请求存档写锁。
- 主档精确匹配 `whale:idle:save`。仅按命名规则列出手动备份及空间站升级前副本。保留同一时刻的不同备份，按保存时间从新到旧排列。只额外读取语言偏好，切换本页语言不会改游戏设置。
- 只从原文提取展示时间，显示文件大小。未识别格式、截断数据也可尝试原样下载。没有正文或含无法原样编码的字符则告知原因。下载时复核原键全文，变化或删除后提示重新读取，禁止用旧列表静默下载新档。
- 下载只创建本机副本，浏览器可能拦截下载。显示已发起请求，仍需核对下载列表。页面首次打开需要能取得两份本地站点文件。已经打开的页面允许断网后继续下载。
- 救援不放宽原游戏的版本门禁、铁人校验和导入大小限制。导入会替换当前进度并按原规则结算离线，先备份目标浏览器已有进度。检测不到浏览器副本不代表绑定的本地文件或云存档已丢失。

## 中英文集中审阅

游戏内入口为 `ui.boot.228`，静态首屏入口和独立页使用同样的双语名称。预置页面在主包不可用时独立运行，文案沿用首屏静态方式。导入路径已按实际界面的「账户」标签核对。

| 位置 | 中文 | English |
| --- | --- | --- |
| `brand` | 大鲸鱼 · 深空放置 | Great Whale Idle |
| `title` | 存档救援 | Save Recovery |
| `intro` | 只读取本浏览器在当前网址保存的进度。不会修改原档，也不会上传。 | Download a copy of a save stored in this browser on this site. Nothing is changed or uploaded. |
| `scope` | 这里只列出浏览器里的副本。绑定的本地文件和云存档请另行核对。 | Only browser saves appear here. Check linked files and cloud saves separately. |
| `import` | 确认副本已下载后，在新版浏览器中打开「设置 → 账户 → 存档管理」。先备份已有进度，再选择「加载存档文件」。请勿公开分享存档。 | Check your downloads first. In an up-to-date browser, open Settings → Account → Save management. Back up your existing progress, then choose Load save file. Keep your save private. |
| `refresh` | 重新读取 | Refresh |
| `main` | 浏览器主档 | Main browser save |
| `backup` | 手动备份 | Manual backups |
| `station` | 空间站升级前副本 | Before station upgrades |
| `copy` | 副本 | Copy |
| `saved` | 保存于 | Saved |
| `download` | 下载原始副本 | Download original copy |
| `missing` | 未找到浏览器主档。请确认使用的是原来的浏览器和游戏网址，先不要清除网站数据。 | No main save found. Check that you are using the original browser and site. Keep your site data. |
| `denied` | 无法读取浏览器存储。请确认当前网址有权使用网站数据，再重新读取。请勿清除数据。 | Cannot read browser storage. Allow this site to use its stored data, then refresh the list. Do not clear site data. |
| `empty` | 文件为空，无法下载。请查看其他备份。 | This save is empty. Check for other backups. |
| `damaged` | 无法识别存档格式。仍可下载原文，但可能无法导入。 | Unrecognized save format. You can keep a copy, but it may not import. |
| `changed` | 这份存档已更改或移除。请重新读取，核对后再下载。 | This save has changed or was removed. Refresh the list and check it before downloading. |
| `blocked` | 无法下载副本。请保留网站数据，检查下载权限或更新原浏览器后重试。 | Cannot download the copy. Keep your site data and check download permissions or update the original browser, then try again. |
| `encoding` | 这份存档含有无法原样导出的字符。请保留网站数据，并查看其他备份。 | This save cannot be exported without changing some characters. Keep your site data and check the other backups. |
| `requested` | 已请求下载。请在下载列表中确认文件已保存。若没有文件，请检查下载权限。 | Download requested. Check your downloads to confirm the file was saved. If it is missing, check download permissions. |
| 脚本加载失败 | 若本页未能载入，请在原浏览器中重新打开，保留网站数据。 | If this page fails to load, reopen it in the original browser. Keep your site data. |

## 本机验收

- 零号基于 `2a477b54e`。双路径各自构建，检查版权与救援文件一致。没有对生产环境发请求。T2 七项验证、补充本地化检查通过。
- 现有 Vitest 增加 [救援测试](../../packages/core/tests/web-save-rescue-20261228.test.ts)。救援、启动及旧档拒读保护共 20 项通过。整库 672 个测试文件通过，9,472 项通过、12 项跳过。首次沙箱内目录联接创建被拒，重跑后编辑器 41 项全部通过。
- 桌面 Chrome 159 通过 Playwright 隔离上下文与合成档模拟自建站、Pages 目录。覆盖 1366×768 桌面、390×844 与 320×568 手机视口，关闭外部连接。缺少结构化复制时从 SG-03 进入，主脚本和启动脚本都被阻断时从静态链接进入。浏览器存储拒读或下载受阻时提示可用。双标签页模拟 SG-05，原写锁继续保留。无真实设备、旧内核、真实账号或玩家进度测试。
- 主档、手动备份、升级档和损坏样本逐字节比对一致，含 BOM 与换行。复核跨标签页变更、语言切换、缺档、空档、断网后下载。救援期间无存储写入、绑定文件访问或联网请求。使用游戏内「加载存档文件」从自建站路径导入 Pages 路径下载的合成副本，确认角色身份已换为预期记录。
- 本机证据放在零号 `tools/_ui-artifacts/rescue-20261228/`，包括 `browser2.log`、`resVerify2.log`、`resFull2.log`、`resTarget2.log` 和 `smoke-RpTkbC/`。证据目录不随代码发布。
