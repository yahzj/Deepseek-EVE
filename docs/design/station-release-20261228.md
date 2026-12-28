# 空间站开放、玩家反馈与英文版

2026-12-28 · [讨论目录第 56 项](station-discussions.md) · [上一项，暂停海盗正式攻城](station-siege-pause-20261228.md)

## 船长确认的范围

- 在本次合并后推送游戏与后台两个仓库的 main。仅面向[自建站 7777](https://game.bajibaji.party:7777/)发布，其他网页入口和桌面包不随本次上线。
- 该站点正式开放空间站和配套药剂。保留全图、配方、库存与玩家授权条件。调试入口、实验星球和新虫洞仍按原规则隔离。
- 正式攻城停止动员，日常海盗与联合反扑保留，最多 36 艘。提前清剿者仍可用当前配置无损演练。已交班进度保留。
- 公告采用船长最终审过的五条《穹顶墓园的回讯》，标识 `ann-station-home-20261228`。不加运输、开局、存档或反馈条目。中文以 [公告词条](../../packages/data/src/l10n/table.ts) 为准。
- 船长要求完成英文准备。按[术语表](../glossary-en.md)补全当前已登记条目，沿用[翻译记录](../l10n-pending.md)的历史批次。中文公告不动。英文游戏中保留玩家起的名字、留言与旧档的原始文本。
- 界面、后台、英文与发布的联动依据为本轮船长直接授权。外部试玩、日常经济和整月留存仍须上线后观察。

## 玩家反馈

从设置底部进入，GitHub Issue 是唯一收集渠道。无需登录，BUG 与建议文字草稿分开存在本机，截图仅保留到关窗，提交时公开。故障诊断只自动附带必要的环境标识，启动失败页也需由玩家主动提交。旧版省略分类时按 BUG 处理。

标题选填，最多 80 字。正文必填，最多 4,000 字。复现步骤最多 1,500 字，期望结果最多 500 字，二者仅随 BUG 提交。最多 3 张截图，每张最多 5 MB，支持 PNG、JPEG、GIF、WebP。截图保存为公开原图，玩家需先清除敏感信息和图片元数据。反馈标题用「【BUG】」或「【建议】」区分。成功返回单号，链接须与 GitHub 仓库及单号一致。后台版本 `84fef6e`。

网页在游戏未完成加载时另有「公开提交到 GitHub」和「复制本地诊断」两项操作。公开提示为「反馈会在 GitHub 上公开，只包含自检代号、工序和耗时。」复制提示为「本地诊断含网页地址和浏览器信息，也可能包含错误详情。请勿公开分享。」

### 反馈界面中英对照

表内编号对应 `ui.feedback`。历史兼容词条一并保留。

| 编号 | 中文 | 英文 |
|---|---|---|
| 001 | BUG 与意见反馈 | Bug Reports & Suggestions |
| 002 | 文字草稿按分类保存在本机。关闭后需重新添加截图。 | Text drafts are saved on this device for each category. Attach screenshots again if you close the form. |
| 003 | 当时在做什么？遇到了什么问题？ | What were you doing? What went wrong? |
| 004 | 公开提交 | Post publicly |
| 005 | 关闭 | Close |
| 006 | 提交中… | Submitting… |
| 007 | 反馈已提交 | Feedback submitted |
| 008 | 提交失败：{p1} | Submission failed. {p1} |
| 009 | 请先写下反馈内容。 | Enter your feedback first. |
| 010 | 图片只支持 PNG / JPEG / GIF / WebP。 | Only PNG, JPEG, GIF and WebP images are supported. |
| 011 | 最多添加 {p1} 张截图。 | Attach up to {p1} screenshots. |
| 012 | 单张截图不能超过 {p1}MB。 | Each screenshot must be {p1} MB or smaller. |
| 013 | 反馈内容不能超过 {p1} 字。 | Keep your feedback within {p1} characters. |
| 014 | 版本 {p1} · {p2}（自动附带） | Version {p1} · {p2} (included automatically) |
| 015 | 删除这张截图 | Remove this screenshot |
| 016 | 报告 BUG | Report a bug |
| 017 | 提建议 | Suggest a change |
| 018 | 反馈和截图会在 GitHub 上公开。 | Your feedback and screenshots will be public on GitHub. |
| 019 | 请勿提交账号、密码、存档等隐私信息。请先遮住截图中的敏感内容。 | Keep account details, passwords, saves and other private information out of your report. Cover sensitive details in screenshots first. |
| 020 | 标题（选填） | Title (optional) |
| 021 | 留空时取正文第一行作为标题 | Defaults to the first line |
| 022 | 问题描述（必填） | Bug description (required) |
| 023 | 意见或建议（必填） | Suggestion (required) |
| 024 | 希望改进什么？ | What would you improve? |
| 025 | 复现步骤（选填） | Steps to reproduce (optional) |
| 026 | 期望结果（选填） | Expected result (optional) |
| 027 | 添加截图 | Add screenshots |
| 028 | 可拖放或粘贴截图，最多 {p1} 张，每张不超过 {p2} MB。 | Drop or paste up to {p1} screenshots, {p2} MB each. |
| 029 | 正在读取截图… | Reading screenshots… |
| 030 | 无法读取截图，请重新选择。 | Couldn’t read the screenshot. Select it again. |
| 031 | 截图 {p1} | Screenshot {p1} |
| 032 | 反馈单号 #{p1} | Feedback #{p1} |
| 033 | 在 GitHub 查看反馈 | View on GitHub |
| 034 | 复制链接 | Copy link |
| 035 | 请选中下方链接，手动复制。 | Select the link below and copy it manually. |
| 036 | 无法保存草稿，关闭前请先复制文字。 | Couldn’t save the draft. Copy your text before closing. |
| 037 | 反馈分类 | Feedback category |
| 038 | 请缩短到 {p1} 字以内。 | Shorten this to {p1} characters or fewer. |
| 039 | 无法确认是否提交成功，请检查网络连接。 | Couldn’t confirm submission. Check your connection. |
| 040 | 提交过于频繁，请在 {p1} 秒后再试。 | Too many reports. Try again in {p1} seconds. |
| 041 | 反馈通道暂不可用，请稍后再试。 | Feedback is unavailable. Try again later. |
| 042 | 暂时无法提交到 GitHub，请稍后再试。 | Couldn’t submit to GitHub. Please try again later. |
| 043 | 暂时无法上传截图，请移除截图后重试。 | Screenshots are unavailable. Remove them and try again. |
| 044 | 请检查填写的内容和截图后重试。 | Check your entries and screenshots, then try again. |
| 045 | 提交内容过大，请缩小截图后重试。 | Submission too large. Reduce the screenshot size and try again. |

## 发布验收与回退

1. 在独立浏览器配置中加载合成档。核对中文公告五条、英文公告、常规入口、两种布局、已清剿和未清剿的防务界面、无损演练与交班写档。
2. 分类切换、截图、失败重试、单号及链接使用模拟响应。线上仅验证无效请求，避免真实创建公开 Issue。后台回归包含旧客户端、内容校验与失败清理。
3. 静态清单按提交和文件哈希核对。备份旧清单、静态文件与两份反馈源码。先更新反馈服务并确认健康，再发布资源、清单和首页。保留老资源和玩家截图。按需从本次备份还原首页、清单和资源，后台单独恢复两份源码并重启。不得回滚玩家数据。
4. 发布工程沿用本地知识库 `pitfall-tooling-release` 记录的产物与来源核对方法，反馈表单参考 `designing-ux-forms-enders` 的分组与错误提示。
