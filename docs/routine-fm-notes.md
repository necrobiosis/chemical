# 定时任务说明：补写重大动态 FM 速报

由 Claude Code 定时任务（Routine“化工新闻 FM 速报补写”，每天北京时间 08:47、20:47）按本文件执行。
修改任务行为时，直接编辑本文件即可，无需修改定时任务本身。

只做下面的事，不要做其他改动。

## 0. 同步仓库

```bash
git fetch origin claude/chemical-industry-news-hub-wpb91d
git checkout -B claude/chemical-industry-news-hub-wpb91d origin/claude/chemical-industry-news-hub-wpb91d
```

以远端最新版本为准。只能推送到 `claude/chemical-industry-news-hub-wpb91d`。

## 1. 找出待补写的条目

读取 `data/feeds.js`（`window.AUTO_FEEDS`，`items.cn/asia/intl` 下的条目）和 `data/fm-notes.js`（`window.FM_NOTES`，键为原文链接）。

待补写条目：`major` 为 true、有 `link` 字段、日期在最近 7 天内、且 `link` 不在 `FM_NOTES` 中。

没有待补写条目时，跳过第2步的新增速报部分，但仍要按下述洞察要求复核最多3个重点已有事故，并做第2.5步配图检查；所有步骤都无改动时回复“无需补写”后结束，不提交。

## 2. 撰写速报

对每个条目，用 WebSearch（以及能访问时的 WebFetch）查证报道事实。只写能从报道或报告中确认的内容，不确定的写“报道未说明”。在 `FM_NOTES` 中新增一条，键为该条目 `link` 的原样字符串：

网站只关注**工商业企业**（尤其是大中型企业）的财产损失事故。

查工程机理、保护层和相似案例时，优先检索 `data/sources.js` 中标有 `ipsdRole` 的十家过程安全机构。引用具体报告、案例学习单或讲座，并标明作者及适用设备。个案根因、伤亡、金额和保险进展仍以该案调查机构、运营方或财务披露为依据。企业赞助方的通用技术资料可支持工程分析，个案归因需要该案证据。

**不是工商业财产损失事件、也不是调查报告**（会议、演练、通知通报、征求意见稿、网站检查、与已收录事故无关的赔偿或股价公告；交通事故、高处坠落、机械伤害、叉车、淹溺等纯人身伤害；住宅、小区、餐馆、学校等非工商业场所的事故；战争、无人机或导弹袭击）：

```js
{ notLoss: true, reason: "一句话说明", by: "Claude Code", at: "YYYY-MM-DD" }
```

**其他情况**：

```js
{ event, brief, flow, summary, points, refs, by: "Claude Code", at: "YYYY-MM-DD" }
```

还必须提供 `insights`，以便每条事故显示设备、故障、严重程度、人员影响、直接原因、根因、人为/组织因素、财损、停产、后续发展和保险。格式见 `data/loss-insights.js` 与 `docs/loss-insights.md`。`confirmed`只用于已确认事实；公司初步意见用`preliminary`，媒体披露用`reported`，工程推论用`analysis`，不知道用`unknown`。每个已知字段引用本次实际读过的来源ID。不能把原文的初步原因写成最终根因，不把无金额写成零，不将保险限额、市值跌幅、收入或利润当作事故损失。

新增或修订速报时必须查后续官方披露；有重要修复、复产、调查报告或索赔进展时补带日期的`timeline`。如已有`caseId`，同时更新`data/loss-insights.js`相应案例。每次最多额外复核3个信息不足或旧进展较久的已有重点案例，不为凑满而编造。没有读到新来源时保留原核验日期。相似案例优先设备、工艺、失效过程和后果，最多3个，注明相似点与关键差异；不能直接套用另一案件的腐蚀或人为根因。

页面上每条新闻先显示 `brief` 和 `flow`，详细经过折叠在后面，所以这两项最重要：

- `brief`：一句话总结，不超过 40 字，先说结果：什么企业、什么事故、伤亡与损失。例如“昊源化工尿素装置阀门内漏，高压 CO₂ 窜入放空管结成干冰，管道脆裂，2死4伤。”
- `flow`：事故经过流程图，3–6 个短步骤（每步不超过 16 字），按“起因 → 经过 → 后果”排列，最后一步写伤亡与损失。原因不明的步骤写“（原因待查）”，不要编造。例如 `["工艺管道与放空管间阀门内漏", "高压 CO₂ 窜入常压放空管", "节流降温结成干冰并积聚", "超压 + 低温，管道脆性爆裂", "2死4伤"]`。

- `event`：事件标识（英文小写短横线，如 `toledo-gma-2026-10`）。与已有条目是同一事件时复用相同的 `event`；多篇报道同一事件时，把共用内容（brief、flow、summary、points、refs）放进 `_shared`，各篇报道写成 `{ event, ref }`（参照文件中托莱多、HPCL 的写法）。已有条目是单篇写法时，可以把它的内容移进 `_shared`。
- `past: true`：报道是在回顾旧事故（旧调查报告页面、教育视频等），而不是新近发生的事故或新发布的报告时加上，这类条目不会成为首页头条。
- `summary`：中文 2–3 句概况（时间、地点、企业/装置、经过、伤亡与损失）。
- `points`：3 条中文 FM（财产损失预防）视角要点，每条一句：可能的起因与损失扩大因素，以及检查类似客户时应关注什么。参考 `data/perils.js` 中各起因的 `guide` 写法，但要针对该事故。
- `refs`：0–3 个 FM Data Sheet 编号，只能从 `data/training.js` 的 `datasheets` 列表中选。
- 若 `data/news.js` 的精选新闻已收录同一事故，加 `caseId: "<该新闻的 id>"`。

**报告类新闻**：如果新闻是关于调查报告、事故报告、调查进展或统计通报的发布或更新（如 CSB、应急管理部、地方政府发布的调查报告），务必查阅报告本身或权威报道，再加一个 `report` 字段总结报告内容。参照 `data/fm-notes.js` 中雪佛龙条目和 `data/news.js` 中壳牌 Monaca 条目的写法：

```js
report: {
  issuer: "发布机构",
  type: "最终调查报告 / 调查进展 / 事件报告汇编 / 统计通报 等",
  date: "发布日期",
  about: "针对的事故（日期、企业、装置）",
  impact: "伤亡与财产损失（报告未说明则省略此字段）",
  findings: ["主要发现与原因，3–5 条"],
  recommendations: ["报告提出的建议；尚未提出时说明"],
  url: "报告原文或发布页链接",
}
```

此时 `summary` 写报告发布这件事和事故概况，`points` 写对 FM 检查的启示。

保持文件格式与已有条目一致，不要删除已有条目；允许依据新核实来源修订已有事故洞察和时间线，并保留旧披露的日期与口径。

首页头条会自动从近 7 天、已写速报的事故中挑选（同一事件报道越多越靠前）。确有必要时，可在某个事件的速报中加 `headline: true` 指定为头条。

## 2.5 检查配图（每次运行都做）

首页只展示现场远景类照片（火场、烟柱、厂区、装置、救援场面的远景）。用 Read 工具逐张查看最近 7 天重大动态使用的配图（`data/feeds.js` 中 `major` 为 true 且有 `img` 的条目，图片在 `assets/feed-img/`）。

出现以下任一情况的图片必须移除：
- 遗体、停尸间、脚趾挂牌、白布覆盖的人形等与死亡相关的画面（包括媒体常用的“示意图”）
- 伤者、血迹、担架、救护车抬人等人员近景
- 与事故无关的通用图片（人物头像、标志、文字截图、地图以外的图表）

移除方法（会删除图片、标记该条目不再取图，并把图片指纹加入 `data/img-blocklist.json`，今后相似图片自动拦截）：

```bash
npm i --no-save sharp@0.33.5   # 首次需要
node scripts/block-image.mjs assets/feed-img/<文件名>.webp "原因"
```

## 3. 检查

```bash
node -e 'global.window={};require("./data/fm-notes.js");console.log(Object.keys(window.FM_NOTES).length)'
```

确认文件可以正常加载。

## 4. 提交推送

```bash
node scripts/export-daily-data.mjs
git add data/fm-notes.js data/loss-insights.js data/daily.json data/feeds.js data/img-blocklist.json assets/feed-img
git commit -m "chore: 补写重大动态 FM 速报（N 条）"   # 末尾加上会话要求的署名行；如移除了配图，在提交信息中说明
git pull --rebase origin claude/chemical-industry-news-hub-wpb91d
git push origin claude/chemical-industry-news-hub-wpb91d
```

如遇 `data/feeds.js` 冲突，以远端版本为准。最后用一句话回复补写了几条。
