(function () {
  "use strict";

  const NEWS = (window.CURATED_NEWS || []).slice().sort((a, b) => b.date.localeCompare(a.date));
  const FEEDS = window.AUTO_FEEDS || { updated: null, items: {} };
  const T = window.TRAINING || {};
  const SRC = window.SOURCES || { sources: [] };
  const AUTO_EVENTS = window.AUTO_EVENTS || { items: [], checks: {} };
  const eventKey = e => e.kind === "live" ? (e.originalTitle || e.title).toLowerCase().replace(/\b20\d{2}\b/g, "").replace(/[^\p{L}\p{N}]/gu, "") + e.start.slice(0,10) : e.url;
  const eventMap = new Map();
  for (const event of [...(window.FREE_EVENTS || []), ...(AUTO_EVENTS.items || []), ...(window.DISCOVERED_EVENTS?.items || [])]) if (!eventMap.has(eventKey(event))) eventMap.set(eventKey(event), event);
  const EVENTS = [...eventMap.values()];
  const SRC_BY_ID = {};
  SRC.sources.forEach((s) => (SRC_BY_ID[s.id] = s));
  const TYPES = { wechat: "公众号", x: "X 博主", site: "网站", rss: "网站", query: "关键词检索" };
  const TIERS = { A: "官方/权威", B: "专业媒体", C: "博主/社区" };

  const REGIONS = {
    cn: { name: "国内", desc: "中国大陆化工与石化：事故、监管政策、产能结构调整。" },
    asia: { name: "亚洲", desc: "日本、韩国、印度、东南亚及港澳台：事故、市场与产能整合。" },
    intl: { name: "国际", desc: "欧美、中东及全球：重大事故、调查报告、产能再平衡与地缘冲击。" },
  };
  const CATS = {
    incident: "事故",
    investigation: "调查报告",
    policy: "政策法规",
    capacity: "产能",
    market: "市场",
  };

  const app = document.getElementById("app");
  const searchInput = document.getElementById("search");
  const filters = { cn: "all", asia: "all", intl: "all", cases: "all", sources: "all", events: "all" };
  let majorOnly = false;

  /* ---------- helpers ---------- */
  const esc = (s) =>
    String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const safeUrl = (u) => (/^https?:\/\//i.test(u || "") ? esc(u) : "#");
  const fmtDate = (d) => {
    if (!d) return "";
    const p = d.slice(0, 10).split("-");
    return p.length === 3 ? `${p[0]}年${+p[1]}月${+p[2]}日` : `${p[0]}年${+p[1]}月`;
  };
  const fmtIso = (iso) => {
    const d = new Date(iso);
    if (isNaN(d)) return "";
    return `${d.getMonth() + 1}月${d.getDate()}日`;
  };
  const regionBadge = (r) => `<span class="badge r-${r}">${REGIONS[r].name}</span>`;
  const catBadge = (c) => `<span class="badge c-${c}">${CATS[c] || c}</span>`;
  const lossModel = window.LossModel.create(NEWS, window.LOSS_INSIGHTS);
  const lossUI = window.createLossUI(lossModel, { esc, safeUrl });

  /* ---------- 起因分类（FM 风险划分） ---------- */
  const PERILS = window.PERILS || [];
  const PERIL = {};
  PERILS.forEach((p) => {
    PERIL[p.id] = p;
    p.causeMap = {};
    p.causes.forEach((c) => {
      p.causeMap[c.id] = c;
      c.re = new RegExp(c.keywords, "i");
    });
    p.genericRe = p.generic ? new RegExp(p.generic, "i") : null;
    p.impactRe = p.impact ? new RegExp(p.impact, "i") : null;
  });
  const causeName = (c) => (PERIL[c.peril] && PERIL[c.peril].causeMap[c.cause] ? PERIL[c.peril].causeMap[c.cause].name : "");
  const perilBadge = (c, primary) =>
    PERIL[c.peril]
      ? `<a class="peril p-${c.peril}${primary ? " primary" : ""}" href="#/peril/${c.peril}?c=${c.cause}" title="${primary ? "主因" : "次因"}：${esc(PERIL[c.peril].name)}">${esc(
          causeName(c) || PERIL[c.peril].name
        )}</a>`
      : "";
  const causeBadges = (n) => (n.causes || []).map((c, i) => perilBadge(c, i === 0)).join("");
  // 实时动态按标题关键词归类：火灾爆炸看通用词或细分词；设备与自然灾害还需同时出现“影响”类词，减少误判
  function classifyFeed(title) {
    const out = [];
    PERILS.forEach((p) => {
      const hits = p.causes.filter((c) => c.re.test(title));
      if (p.genericRe) {
        if (p.genericRe.test(title)) out.push(...(hits.length ? hits : [{ id: "" }]).map((c) => ({ peril: p.id, cause: c.id })));
      } else if (hits.length && p.impactRe.test(title)) {
        out.push(...hits.map((c) => ({ peril: p.id, cause: c.id })));
      }
    });
    return out;
  }
  // FM 速报（data/fm-notes.js，键为原文链接）；同一事件的多篇报道可共用 _shared 中的内容
  const NOTES = window.FM_NOTES || {};
  const noteOf = (i) => {
    const n = i.link && NOTES[i.link];
    if (!n) return null;
    return n.ref && NOTES._shared && NOTES._shared[n.ref] ? Object.assign({}, NOTES._shared[n.ref], n) : n;
  };
  // 判定为非财产损失事件（会议、网站通报、纯人身伤害等）的条目，不再标记为重大
  Object.values(FEEDS.items || {}).forEach((list) =>
    list.forEach((i) => {
      const n = noteOf(i);
      if (i.notLoss || (n && n.notLoss)) i.major = false;
    })
  );
  const FEED_ALL = Object.keys(FEEDS.items || {}).flatMap((r) => (FEEDS.items[r] || []).map((i) => Object.assign({ region: r, causes: classifyFeed(i.title) }, i)));

  // 一句话总结与事故经过流程图（FM 速报或精选新闻中的 brief / flow）
  const briefOf = (i) => {
    const n = noteOf(i);
    return (n && n.brief) || (i.fm && i.fm.brief) || "";
  };
  const flowOf = (i) => {
    const n = noteOf(i);
    return (n && n.flow) || (i.fm && i.fm.flow) || null;
  };
  const flowHtml = (steps, cls) =>
    steps && steps.length
      ? `<ol class="flow${cls ? " " + cls : ""}" aria-label="事故经过">${steps
          .map((t, k) => `<li class="${k === steps.length - 1 ? "end" : ""}"><span>${esc(t)}</span></li>`)
          .join("")}</ol>`
      : "";
  // 报道摘要中常见的无意义文字（网站口号、评论页提示等）不显示
  const junkDesc = (d, title) => !d || d.length < 30 || /for safety, health and hazardous|^网友对有关|版权所有|all rights reserved/i.test(d) || d === title;

  // 没有现场照片时的示意图：按起因选用 assets/art 中的插图，页面上注明“示意图”
  const ART = {
    "fire/runaway": "fire-runaway", "fire/gas": "fire-gas", "fire/liquid": "fire-liquid", "fire/reactive": "fire-reactive",
    "fire/dust": "fire-dust", "fire/general": "fire-general", fire: "fire-general",
    "equipment/electrical": "equipment-electrical", equipment: "equipment",
    "natural/flood": "natural-flood", "natural/wind": "natural-wind", "natural/quake": "natural-quake", "natural/lightning": "natural-lightning", natural: "natural-flood",
  };
  const artOf = (causes) => {
    // 优先用有具体起因的分类（如“管道爆炸”同时命中泛化的火灾与具体的管道破裂时，用后者）
    const c = (causes || []).find((x) => PERIL[x.peril] && x.cause) || (causes || []).find((x) => PERIL[x.peril]);
    const name = c ? ART[c.peril + "/" + c.cause] || ART[c.peril] : "default";
    return `${BASE}assets/art/${name || "default"}.svg`;
  };
  // 配图：有报道照片用照片，否则用示意图
  const mediaHtml = (src, causes, alt) =>
    src
      ? `<img src="${esc(BASE + src)}" alt="${esc(alt || "")}" loading="lazy" onerror="this.onerror=null;this.src='${esc(artOf(causes))}';this.nextElementSibling.hidden=false"><span class="art-tag" hidden>示意图</span>`
      : `<img src="${esc(artOf(causes))}" alt="${esc(alt ? alt + "（示意图）" : "示意图")}" loading="lazy"><span class="art-tag">示意图</span>`;
  const dsList = (refs) =>
    (refs || []).map((n) => `<a class="ds" href="#/training?ds=${esc(n)}" title="在 Data Sheet 速查中查看">DS ${esc(n)}</a>`).join("");

  const IMAGES = window.NEWS_IMAGES || {};
  // 托管在其他域名（如 Lovable 外壳从 jsDelivr 加载本仓库）时，由外壳设置图片等静态文件的根地址
  const BASE = window.DAILY_ASSET_BASE || window.SITE_BASE || "";
  const imgOf = (n) => {
    const im = IMAGES[n.id];
    return im && im.file ? im : null;
  };
  // 事故类精选新闻没有现场照片时，用起因示意图
  const useArt = (n) => !imgOf(n) && n.causes && n.causes.length;
  const thumb = (n, cls) => {
    const im = imgOf(n);
    if (!im && useArt(n)) return `<img class="${cls}" src="${esc(artOf(n.causes))}" alt="示意图" loading="lazy">`;
    return im ? `<img class="${cls}" src="${esc(BASE + (im.thumb || im.file))}" alt="${esc(n.title)}（${esc(im.credit)}报道图片）" loading="lazy" onerror="this.remove()">` : "";
  };
  function figure(n) {
    const im = IMAGES[n.id];
    if (useArt(n)) return `<figure class="photo art"><div class="mc-media">${mediaHtml(null, n.causes, n.title)}</div><figcaption>原报道未附现场图片，此为示意图</figcaption></figure>`;
    if (!im) return "";
    if (!im.file) return `<p class="no-photo">原报道未附现场图片。</p>`;
    return `<figure class="photo"><img src="${esc(BASE + im.file)}" alt="${esc(n.title)}" loading="lazy" onerror="this.parentNode.remove()"><figcaption>图片来源：<a href="${safeUrl(
      im.page
    )}" target="_blank" rel="noopener">${esc(im.credit)} 报道 ↗</a>，版权归原媒体所有</figcaption></figure>`;
  }

  // 报告类新闻（调查报告发布/更新）：概括报告本身的内容——发布机构、类型、主要发现、建议
  function reportBox(r) {
    if (!r) return "";
    const list = (title, arr) => (arr && arr.length ? `<h5>${title}</h5><ul>${arr.map((t) => `<li>${esc(t)}</li>`).join("")}</ul>` : "");
    return `<div class="report-box">
        <h4>报告要点 <span class="rb-type">${esc(r.type || "")}</span></h4>
        <div class="rb-meta">${esc(r.issuer || "")}${r.date ? " · " + esc(r.date) : ""}${r.about ? `<br>针对：${esc(r.about)}` : ""}</div>
        ${r.impact ? `<p class="rb-impact"><strong>损失：</strong>${esc(r.impact)}</p>` : ""}
        ${list("主要发现", r.findings)}
        ${list("建议", r.recommendations)}
        ${r.url ? `<a class="rb-link" href="${safeUrl(r.url)}" target="_blank" rel="noopener">查看报告原文 ↗</a>` : ""}
      </div>`;
  }
  const reportBadge = `<span class="badge report">报告</span>`;

  function card(n, open) {
    const refs = n.refs && n.refs.length ? `<div class="row"><span class="k">参考 Data Sheet：</span>${dsList(n.refs)}</div>` : "";
    const tags = n.tags && n.tags.length ? `<div class="row"><span class="k">标签：</span>${n.tags.map((t) => `<span class="badge">${esc(t)}</span>`).join("")}</div>` : "";
    const discuss = n.discuss ? `<div class="discuss"><strong>培训讨论：</strong>${esc(n.discuss)}</div>` : "";
    const sources = (n.sources || []).map((s) => `<a href="${safeUrl(s.url)}" target="_blank" rel="noopener">${esc(s.name)} ↗</a>`).join("");
    return `
      <details class="card" id="n-${esc(n.id)}" ${open ? "open" : ""}>
        <summary class="${imgOf(n) || useArt(n) ? "has-thumb" : ""}">
          <div class="sum-text">
            <div class="top">${regionBadge(n.region)}${catBadge(n.category)}${n.report ? reportBadge : ""}<span>${esc(n.country)}</span><span>·</span><time>${fmtDate(n.date)}</time></div>
            ${n.causes ? `<div class="causes">${causeBadges(n)}</div>` : ""}
            <h3>${esc(n.title)}</h3>
            <p class="lead">${esc(n.brief || n.summary)}</p>
          </div>
          ${thumb(n, "thumb")}
        </summary>
        <div class="body">
          ${lossUI.panel(n)}
          ${figure(n)}
          ${n.brief ? `<p class="nd-brief">${esc(n.brief)}</p>` : ""}
          ${flowHtml(n.flow)}
          ${n.brief ? `<details class="nd-detail"${n.flow ? "" : " open"}><summary>详细经过</summary><p>${esc(n.summary)}</p></details>` : `<p>${esc(n.summary)}</p>`}
          ${reportBox(n.report)}
          <div class="fm-box"><h4>FM 风险视角</h4><p>${esc(n.fm)}</p></div>
          ${discuss}${refs}${tags}
          <div class="row sources"><span class="k">来源：</span>${sources}</div>
        </div>
      </details>`;
  }

  const updatedText = () =>
    FEEDS.updated ? `更新于 ${new Date(FEEDS.updated).toLocaleString("zh-CN", { hour12: false })}` : "尚未抓取";

  function feedItem(i, showRegion) {
    const src = SRC_BY_ID[i.sid];
    const type = i.type ? `<span class="badge">${TYPES[i.type] || ""}</span> ` : "";
    return `<li class="${i.major ? "is-major" : ""}">${i.major ? `<span class="badge major">重大</span> ` : ""}${
      showRegion && REGIONS[i.region] ? regionBadge(i.region) + " " : ""
    }<a href="${safeUrl(i.link || i.url)}" target="_blank" rel="noopener">${esc(i.title)}</a><div class="meta">${type}${esc(i.source || (src && src.name))}${
      i.date ? " · " + fmtIso(i.date) : ""
    }</div></li>`;
  }

  // 重大动态卡片：配原文报道的头图，没有头图时用起因示意图；有速报时先显示一句话总结
  function majorCard(i) {
    const c = (i.causes || []).find((x) => PERIL[x.peril]);
    const p = c && PERIL[c.peril];
    const cause = p ? (p.causeMap[c.cause] ? p.causeMap[c.cause].name : p.name) : "";
    const brief = briefOf(i);
    return `<button type="button" class="major-card${p ? " p-" + p.id : ""}" data-fi="${FEED_ALL.indexOf(i)}">
        <div class="mc-media">${mediaHtml(i.img, i.causes)}</div>
        <div class="mc-body">
          <div class="mc-top"><span class="badge major">重大</span>${(noteOf(i) || {}).report || (i.fm && i.fm.report) ? reportBadge : ""}${REGIONS[i.region] ? regionBadge(i.region) : ""}${cause ? `<span class="mc-cause">${esc(cause)}</span>` : ""}</div>
          <h3>${esc(brief || i.title)}</h3>
          <div class="meta">${brief ? `<span class="orig">${esc(i.title)}</span>` : ""}${esc(i.source)}${i.date ? " · " + fmtIso(i.date) : ""}</div>
        </div>
      </button>`;
  }

  /* ---------- 重大动态弹窗：FM 防损角度的事故速报 + 原文链接 ---------- */
  const dialog = document.createElement("dialog");
  dialog.className = "news-dialog";
  document.body.appendChild(dialog);
  dialog.addEventListener("click", (e) => {
    if (e.target === dialog || e.target.closest("[data-close]")) dialog.close();
  });
  window.addEventListener("hashchange", () => dialog.open && dialog.close());

  function openMajor(i) {
    const c = (i.causes || []).find((x) => PERIL[x.peril]);
    const p = c && PERIL[c.peril];
    const sub = p && p.causeMap[c.cause];
    const note = noteOf(i);
    const fm = (note && note.summary ? note : null) || i.fm;
    const brief = briefOf(i);
    const flow = flowOf(i);
    const linkedCase = note?.caseId && lossModel.get(note.caseId);
    const lossRecord = linkedCase || { ...i, category: "incident", summary: fm?.summary || i.desc, brief: brief || i.title, sources: [{ name: i.source || "报道原文", url: i.link || i.url }] };
    // 先一句话、再流程图；详细经过折叠起来
    const lead = brief
      ? `<p class="nd-brief">${esc(brief)}</p>${flowHtml(flow, "v")}`
      : fm
      ? `<p class="nd-brief">${esc(fm.summary)}</p>`
      : !junkDesc(i.desc, i.title)
      ? `<p class="nd-brief">${esc(i.desc)}</p><p class="nd-note">报道原文摘要，尚无 FM 速报</p>`
      : `<p class="nd-empty">尚无速报，原文也未提供摘要，请阅读原文了解详情。</p>`;
    const detail =
      fm && brief
        ? `<details class="nd-detail"><summary>详细经过</summary><p>${esc(fm.summary)}</p><p class="nd-note">由 Claude 根据报道整理${fm.at ? `（${esc(fm.at)}）` : ""}，仅供培训参考</p></details>`
        : fm
        ? `<p class="nd-note">由 Claude 根据报道整理${fm.at ? `（${esc(fm.at)}）` : ""}，仅供培训参考</p>`
        : "";
    let points, basis, ds;
    if (fm && fm.points && fm.points.length) {
      points = fm.points;
      ds = fm.refs || [];
      basis = "针对本事故的分析";
    } else if (sub) {
      points = sub.guide || [];
      ds = sub.ds || [];
      basis = `按起因“${sub.name}”匹配的通用检查要点，非针对本事故的专门分析`;
    } else if (p) {
      points = [p.desc];
      ds = p.ds || [];
      basis = `按起因“${p.name}”匹配`;
    } else {
      points = ["未能从标题自动判断起因。建议阅读原文，确认事故装置、物料与起因后，对照案例库中的同类事故。"];
      ds = [];
      basis = "";
    }
    dialog.className = "news-dialog" + (p ? " p-" + p.id : "");
    dialog.innerHTML = `
      <div class="nd-inner">
        <button type="button" class="nd-close" data-close aria-label="关闭">×</button>
        <div class="nd-media mc-media">${mediaHtml(i.img, i.causes)}</div>
        <div class="nd-body">
          <div class="mc-top"><span class="badge major">重大</span>${(fm && fm.report) || (note && note.report) ? reportBadge : ""}${REGIONS[i.region] ? regionBadge(i.region) : ""}${sub ? `<span class="mc-cause">${esc(sub.name)}</span>` : ""}</div>
          <h2>${esc(brief || i.title)}</h2>
          <div class="meta">${brief ? `原标题：${esc(i.title)} · ` : ""}${esc(i.source)}${i.date ? " · " + fmtIso(i.date) : ""}</div>
          ${lossUI.panel(lossRecord, fm?.insights, { forceLoss: true })}
          ${brief ? flowHtml(flow, "v") : lead}
          ${detail}
          ${reportBox((fm && fm.report) || (note && note.report))}
          <div class="fm-box"><h4>FM 防损视角</h4>
            <ul>${points.map((t) => `<li>${esc(t)}</li>`).join("")}</ul>
            ${basis ? `<p class="nd-note">${esc(basis)}</p>` : ""}
            ${ds.length ? `<div class="row"><span class="k">参考 Data Sheet：</span>${dsList(ds)}</div>` : ""}
          </div>
          <div class="nd-actions">
            <a class="btn" href="${safeUrl(i.link || i.url)}" target="_blank" rel="noopener">阅读原文 ↗</a>
            ${note && note.caseId ? `<a class="btn ghost" href="#/news/${esc(note.caseId)}">查看案例详情</a>` : ""}
            ${p ? `<a class="btn ghost" href="#/peril/${p.id}${sub ? "?c=" + c.cause : ""}">查看同类事故</a>` : ""}
          </div>
        </div>
      </div>`;
    dialog.showModal();
    dialog.querySelector(".nd-close").focus();
  }

  function feedPanel(region) {
    const all = (FEEDS.items && FEEDS.items[region]) || [];
    const majors = all.filter((i) => i.major).length;
    const items = majorOnly ? all.filter((i) => i.major) : all;
    const toggle = all.length
      ? `<div class="toolbar"><button class="chip ${majorOnly ? "" : "active"}" data-major="0">全部<span class="n">${all.length}</span></button><button class="chip ${
          majorOnly ? "active" : ""
        }" data-major="1">只看重大<span class="n">${majors}</span></button></div>`
      : "";
    const list = items.length
      ? `<ul class="feed">${items.slice(0, 40).map((i) => feedItem(i)).join("")}</ul>`
      : all.length
      ? `<p class="hint">暂无重大动态。</p>`
      : `<p class="hint">暂无自动抓取的新闻。在 GitHub Actions 中运行“更新自动新闻源”工作流后将显示最新动态。</p>`;
    return `<aside class="panel"><h3>实时动态</h3><p class="hint">来自 <a href="#/sources">${SRC.sources.length} 个信息源</a>，未经人工审核 · ${esc(
      SRC.schedule || ""
    )} · ${updatedText()}</p>${toggle}${list}</aside>`;
  }

  // 一排筛选按钮：options 为 [值, 显示名, 数量]，首个固定为“全部”
  function chipRow(key, total, options) {
    const btn = (value, label, n) =>
      `<button class="chip ${filters[key] === value ? "active" : ""}" data-filter="${key}" data-value="${value}">${label}<span class="n">${n}</span></button>`;
    return btn("all", "全部", total) + options.filter((o) => o[2]).map((o) => btn(...o)).join("");
  }

  function chips(key, list) {
    const counts = {};
    list.forEach((n) => (counts[n.category] = (counts[n.category] || 0) + 1));
    return chipRow(key, list.length, Object.keys(CATS).map((c) => [c, CATS[c], counts[c]]));
  }

  /* ---------- views ---------- */
  // 近 7 天重大动态，同一事件（多家媒体报道）只保留一条：优先有配图的，其次分数高
  function recentMajors() {
    const weekAgo = Date.now() - 7 * 86400000;
    const recent = FEED_ALL.filter((i) => i.major && (!i.date || Date.parse(i.date) >= weekAgo));
    const bestOfEvent = {};
    recent.forEach((i) => {
      const ev = (noteOf(i) || {}).event;
      const cur = ev && bestOfEvent[ev];
      if (ev && (!cur || (!cur.img && i.img) || (!!cur.img === !!i.img && (i.score || 0) > (cur.score || 0)))) bestOfEvent[ev] = i;
    });
    // 同一事件的报道篇数，用于衡量关注度
    const reports = {};
    recent.forEach((i) => {
      const ev = (noteOf(i) || {}).event;
      if (ev) reports[ev] = (reports[ev] || 0) + 1;
    });
    return recent
      .filter((i) => {
        const ev = (noteOf(i) || {}).event;
        return !ev || bestOfEvent[ev] === i;
      })
      .map((i) => Object.assign(i, { reports: reports[(noteOf(i) || {}).event] || 1 }));
  }

  // 首页头条：人工指定（headline）优先；其次是已有 FM 速报的事故，按关注度（报道篇数）、重大分和时效排序
  function headlineRank(i) {
    const n = noteOf(i) || {};
    const ageDays = i.date ? (Date.now() - Date.parse(i.date)) / 86400000 : 7;
    // past：回顾旧事故的报道（如 CSB 旧视频、教育视频），不作为头条
    return (n.headline ? 100 : 0) - (n.past ? 100 : 0) + (briefOf(i) ? 10 : 0) + Math.min(i.reports || 1, 8) + (i.score || 0) + (i.img ? 1 : 0) - ageDays;
  }

  function headlineCard(i, big) {
    const c = (i.causes || []).find((x) => PERIL[x.peril]);
    const p = c && PERIL[c.peril];
    const cause = p ? (p.causeMap[c.cause] ? p.causeMap[c.cause].name : p.name) : "";
    const n = noteOf(i) || {};
    const brief = briefOf(i);
    const point = (n.points || (i.fm && i.fm.points) || [])[0];
    return `<article class="headline${big ? " big" : ""}${p ? " p-" + p.id : ""}">
        <button type="button" class="hl-media mc-media" data-fi="${FEED_ALL.indexOf(i)}" aria-label="查看速报">${mediaHtml(i.img, i.causes)}</button>
        <div class="hl-body">
          <div class="mc-top"><span class="badge major">头条</span>${REGIONS[i.region] ? regionBadge(i.region) : ""}${cause ? `<span class="mc-cause">${esc(cause)}</span>` : ""}${
      i.reports > 1 ? `<span class="hl-count">${i.reports} 家媒体报道</span>` : ""
    }</div>
          <h2>${esc(brief || i.title)}</h2>
          ${flowHtml(flowOf(i), big ? "" : "v")}
          ${point ? `<p class="hl-point"><strong>FM 关注：</strong>${esc(point)}</p>` : ""}
          <div class="meta">${brief ? `原标题：${esc(i.title)} · ` : ""}${esc(i.source)}${i.date ? " · " + fmtIso(i.date) : ""}</div>
          <div class="nd-actions">
            <button type="button" class="btn" data-fi="${FEED_ALL.indexOf(i)}">查看速报</button>
            <a class="btn ghost" href="${safeUrl(i.link || i.url)}" target="_blank" rel="noopener">阅读原文 ↗</a>
          </div>
        </div>
      </article>`;
  }

  // 首页：只放最关键的 1–3 条头条
  function viewHome() {
    const top = recentMajors()
      .sort((a, b) => headlineRank(b) - headlineRank(a))
      .slice(0, 3);
    const body = top.length
      ? top.map((i, k) => headlineCard(i, k === 0)).join("")
      : `<div class="empty">近 7 天没有重大事故。可以到 <a href="#/overview">总览</a> 查看行业动态，或到 <a href="#/cases">案例库</a> 复习典型事故。</div>`;
    return `<div class="front">
      <div class="page-head"><h1>今日头条</h1><p>近 7 天最值得关注的工商业事故，每条先给一句话结论和事故经过。${updatedText()}</p></div>
      <div class="headlines">${body}</div>
      <p class="front-more"><a href="#/overview">查看全部重大动态和三大板块 →</a></p>
      ${eventsTeaser()}
    </div>`;
  }

  function viewOverview() {
    const stats = Object.keys(REGIONS)
      .map((r) => {
        const list = NEWS.filter((n) => n.region === r);
        const inc = list.filter((n) => n.category === "incident").length;
        const auto = ((FEEDS.items && FEEDS.items[r]) || []).length;
        return `<a class="stat" href="#/${r}" style="--c: var(--${r})"><div class="label">${REGIONS[r].name}板块</div><div class="num">${list.length}</div><div class="sub">精选 · 其中事故 ${inc} 起${auto ? ` · 实时动态 ${auto} 条` : ""}</div></a>`;
      })
      .join("");
    const incidents = NEWS.filter((n) => n.category === "incident").length;
    const withDiscuss = NEWS.filter((n) => n.discuss).length;

    const cols = Object.keys(REGIONS)
      .map((r) => {
        const list = NEWS.filter((n) => n.region === r).slice(0, 5);
        return `<div class="col"><h3>${REGIONS[r].name}<a href="#/${r}">查看全部 →</a></h3><ul class="mini">${list
          .map(
            (n) =>
              `<li class="${imgOf(n) || useArt(n) ? "has-thumb" : ""}">${thumb(n, "mini-thumb")}<div><a href="#/news/${esc(n.id)}">${esc(n.title)}</a><div class="meta">${catBadge(n.category)} ${esc(n.country)} · ${fmtDate(n.date)}</div></div></li>`
          )
          .join("")}</ul></div>`;
      })
      .join("");

    const latestIncident = NEWS.find((n) => n.category === "incident" && n.discuss);

    const majors = recentMajors()
      .sort((a, b) => (b.score || 0) - (a.score || 0) || (b.date || "").localeCompare(a.date || ""))
      .slice(0, 9);
    const majorSection = `<div class="section"><h2>近 7 天重大动态 <small>自动识别 · ${esc(SRC.schedule || "")} · ${updatedText()}</small></h2>${
      majors.length
        ? `<div class="major-grid">${majors.map(majorCard).join("")}</div>`
        : `<div class="empty">暂无自动抓取数据。信息源每天自动抓取一次，首次运行后这里会显示来自官方、专业媒体、公众号与 X 博主的重大动态。</div>`
    }</div>`;

    // 各区块带 h-* 类名：桌面按书写顺序显示，手机上由 CSS 调整为“重大动态在前、分类在后”
    return `<div class="home">
      <div class="page-head h-head">
        <h1>行业实况总览</h1>
        <p>面向 FM 亚洲化工专家的资讯与培训中心。每条精选新闻都附有“FM 风险视角”解读与培训讨论题，把行业实况转化为损失预防能力。</p>
      </div>
      <div class="stats h-stats">
        ${stats}
        <a class="stat" href="#/cases"><div class="label">案例库</div><div class="num">${incidents}</div><div class="sub">事故案例 · ${withDiscuss} 个讨论题</div></a>
      </div>
      <div class="h-perils">${perilSection()}</div>
      <div class="h-major">${majorSection}</div>
      <div class="section h-boards"><h2>三大板块 <small>精选 · 按日期倒序</small></h2><div class="columns">${cols}</div></div>
      ${
        latestIncident
          ? `<div class="section h-case"><h2>本期案例研讨 <small>从最新事故中学习</small></h2>${card(latestIncident, true)}</div>`
          : ""
      }
    </div>`;
  }

  const INCIDENTS = NEWS.filter((n) => n.causes);
  const matches = (causes, peril, cause) => (causes || []).some((c) => c.peril === peril && (!cause || c.cause === cause));
  // 各起因的事故数只在加载时统计一次：键为 "fire" 或 "fire/runaway"，primary 为主因计数
  const COUNTS = { primary: {} };
  INCIDENTS.forEach((n) => {
    COUNTS.primary[n.causes[0].peril] = (COUNTS.primary[n.causes[0].peril] || 0) + 1;
    new Set(n.causes.flatMap((c) => [c.peril, `${c.peril}/${c.cause}`])).forEach((k) => (COUNTS[k] = (COUNTS[k] || 0) + 1));
  });
  const count = (peril, cause) => COUNTS[cause ? `${peril}/${cause}` : peril] || 0;

  function perilSection() {
    const tiles = PERILS.map((p) => {
      const auto = FEED_ALL.filter((i) => matches(i.causes, p.id)).length;
      const subs = p.causes
        .map((c) => {
          const k = count(p.id, c.id);
          return `<a class="sub${k ? "" : " zero"}" href="#/peril/${p.id}?c=${c.id}">${esc(c.name)}<span class="n">${k}</span></a>`;
        })
        .join("");
      return `<div class="peril-tile p-${p.id}">
          <a class="peril-head" href="#/peril/${p.id}">
            <span class="peril-en">${esc(p.en)}</span>
            <span class="peril-name">${esc(p.name)}</span>
            <span class="peril-count"><b>${count(p.id)}</b> 起精选事故（主因 ${COUNTS.primary[p.id] || 0}）${auto ? ` · 实时动态 ${auto} 条` : ""}</span>
          </a>
          <div class="subs">${subs}</div>
        </div>`;
    }).join("");
    return `<div class="section"><h2>按起因浏览 <small>参照 FM 风险分类 · 点击进入相关事故</small></h2><div class="peril-grid">${tiles}</div></div>`;
  }

  function viewPeril(id, cause) {
    const p = PERIL[id];
    if (!p) return null;
    if (cause && !p.causeMap[cause]) cause = null;
    const rel = INCIDENTS.filter((n) => matches(n.causes, id, cause)).sort(
      (a, b) => (b.causes[0].peril === id) - (a.causes[0].peril === id) || b.date.localeCompare(a.date)
    );
    const autos = FEED_ALL.filter((i) => matches(i.causes, id, cause));
    const chipsHtml =
      `<a class="chip ${!cause ? "active" : ""}" href="#/peril/${id}">全部<span class="n">${count(id)}</span></a>` +
      p.causes
        .map((c) => `<a class="chip ${cause === c.id ? "active" : ""}" href="#/peril/${id}?c=${c.id}">${esc(c.name)}<span class="n">${count(id, c.id)}</span></a>`)
        .join("");
    const other = PERILS.filter((x) => x.id !== id)
      .map((x) => `<a class="peril p-${x.id}" href="#/peril/${x.id}">${esc(x.name)} →</a>`)
      .join("");
    const ds = cause ? p.causeMap[cause].ds : p.ds;
    const cards = rel.length
      ? rel
          .map((n) => {
            const primary = n.causes[0].peril === id;
            return `<div class="peril-role">${primary ? "主因" : "次因（诱发或后果）"}</div>${card(n)}`;
          })
          .join("")
      : `<div class="empty">该起因下暂无精选事故。</div>`;
    const autoList = autos.length
      ? `<ul class="feed">${autos.slice(0, 40).map((i) => feedItem(i, true)).join("")}</ul>`
      : `<p class="hint">实时动态中暂无匹配的条目。</p>`;
    return `
      <div class="page-head peril-page p-${id}">
        <p class="peril-en">${esc(p.en)} · FM 风险分类</p>
        <h1>${esc(p.name)}${cause ? ` · ${esc(p.causeMap[cause].name)}` : ""}</h1>
        <p>${esc(p.desc)}</p>
        <div class="row"><span class="k">参考：</span>${esc(p.series)}${ds && ds.length ? " · " + dsList(ds) : ""}</div>
        <div class="row"><span class="k">其他起因：</span>${other}</div>
      </div>
      <div class="split">
        <div>
          <div class="toolbar">${chipsHtml}</div>
          <div class="cards">${cards}</div>
        </div>
        <aside class="panel"><h3>实时动态中的相关条目</h3><p class="hint">按标题关键词自动归类，未经人工审核 · ${autos.length} 条</p>${autoList}</aside>
      </div>`;
  }

  function viewRegion(r) {
    const all = NEWS.filter((n) => n.region === r);
    const list = filters[r] === "all" ? all : all.filter((n) => n.category === filters[r]);
    return `
      <div class="page-head"><h1>${REGIONS[r].name}板块</h1><p>${REGIONS[r].desc}</p></div>
      <div class="split">
        <div>
          <div class="toolbar">${chips(r, all)}</div>
          <div class="cards">${list.length ? list.map((n) => card(n)).join("") : `<div class="empty">该分类暂无内容</div>`}</div>
        </div>
        ${feedPanel(r)}
      </div>`;
  }

  function viewCases() {
    const all = NEWS.filter((n) => n.category === "incident" || n.category === "investigation");
    const byRegion = filters.cases === "all" ? all : all.filter((n) => n.region === filters.cases);
    const regionChips = chipRow(
      "cases",
      all.length,
      Object.keys(REGIONS).map((r) => [r, REGIONS[r].name, all.filter((n) => n.region === r).length])
    );
    const rows = byRegion
      .map(
        (n) =>
          `<tr><td>${fmtDate(n.date)}</td><td>${regionBadge(n.region)} ${esc(n.country)}</td><td><div class="case-title">${thumb(n, "mini-thumb")}<a href="#/news/${esc(n.id)}">${esc(n.title)}</a></div></td><td><div class="causes">${causeBadges(n) || "—"}</div></td><td>${dsList(n.refs)}</td></tr>`
      )
      .join("");
    return `
      <div class="page-head"><h1>案例库</h1><p>事故与调查报告汇总。建议用法：晨会“15 分钟案例”——直接原因 → 深层原因 → 对应的 Data Sheet 建议 → 我的客户有没有同样的问题？</p></div>
      <div class="toolbar">${regionChips}</div>
      <div class="table-wrap"><table>
        <thead><tr><th>日期</th><th>地区</th><th>事件</th><th>起因（首项为主因）</th><th>Data Sheet</th></tr></thead>
        <tbody>${rows || `<tr><td colspan="5">暂无</td></tr>`}</tbody>
      </table></div>
      <div class="section"><h2>案例详情</h2><div class="cards">${byRegion.map((n) => card(n)).join("")}</div></div>`;
  }

  function viewTraining(highlightDs) {
    const levels = (T.levels || [])
      .map(
        (l) =>
          `<div class="level"><h3>${esc(l.level)}</h3><div class="goal">${esc(l.goal)}</div>${l.modules
            .map((m) => `<h4>${esc(m.title)}</h4><ul>${m.points.map((p) => `<li>${esc(p)}</li>`).join("")}</ul>`)
            .join("")}</div>`
      )
      .join("");

    const dsRows = (T.datasheets || [])
      .map((d) => {
        const related = NEWS.filter((n) => (n.refs || []).includes(d.no));
        const rel = related.length
          ? related.map((n) => `<a href="#/news/${esc(n.id)}">${esc(n.country)} ${fmtDate(n.date)}</a>`).join("；")
          : `<span style="color:var(--muted)">—</span>`;
        const hl = highlightDs === d.no ? ` style="background:var(--fm-bg)" id="ds-hl"` : "";
        return `<tr${hl}><td class="mono">DS ${esc(d.no)}</td><td>${esc(d.title)}</td><td>${esc(d.use)}</td><td>${rel}</td></tr>`;
      })
      .join("");

    const regs = (T.regulations || [])
      .map((g) => `<div class="panel"><h3>${esc(g.region)}</h3><ul>${g.items.map((i) => `<li>${esc(i)}</li>`).join("")}</ul></div>`)
      .join("");

    const glossary = (T.glossary || [])
      .map((g) => `<tr><td class="mono">${esc(g[0])}</td><td>${esc(g[1])}</td><td>${esc(g[2])}</td></tr>`)
      .join("");

    const quiz = (T.quiz || [])
      .map(
        (q, qi) =>
          `<div class="q" data-q="${qi}"><p>${qi + 1}. ${esc(q.q)}</p>${q.options
            .map((o, oi) => `<label><input type="radio" name="q${qi}" value="${oi}"> ${esc(o)}</label>`)
            .join("")}<div class="explain">${esc(q.explain)}</div></div>`
      )
      .join("");

    return `
      <div class="page-head"><h1>培训基地</h1><p>分三级的学习路径，配合新闻案例、Data Sheet 速查、区域法规、术语表与自测题，帮助亚洲化工专家系统提升。</p></div>
      <div class="section"><h2>学习路径</h2><div class="levels">${levels}</div></div>
      <div class="section"><h2>Data Sheet 速查 <small>编号仅供索引，以 FM 官方最新版为准</small></h2>
        <div class="table-wrap"><table><thead><tr><th>编号</th><th>标题</th><th>典型用途</th><th>相关新闻案例</th></tr></thead><tbody>${dsRows}</tbody></table></div>
      </div>
      <div class="section"><h2>亚洲区域法规速览</h2><div class="regs">${regs}</div></div>
      <div class="section"><h2>术语表</h2>
        <div class="table-wrap"><table><thead><tr><th>缩写</th><th>中文</th><th>说明</th></tr></thead><tbody>${glossary}</tbody></table></div>
      </div>
      <div class="section" id="quiz"><h2>自测题 <small>选择后即时显示解析</small></h2>
        <div class="quiz">${quiz}</div>
        <div class="score" id="score"></div>
      </div>`;
  }

  /* ---------- 免费线上活动 ---------- */
  function eventState(e) {
    const now = Date.now();
    if ((AUTO_EVENTS.checks || {})[e.url]?.state === "unavailable") return "ended";
    if (e.replayUntil && now >= Date.parse(e.replayUntil)) return "ended";
    if (e.kind === "replay") return "replay";
    if (now < Date.parse(e.replayFrom || e.end)) return "live";
    return e.replayUrl ? "replay" : "ended";
  }
  const availableEvents = () => EVENTS.filter(e => eventState(e) !== "ended").sort((a, b) => {
    const aLive = eventState(a) === "live", bLive = eventState(b) === "live";
    return bLive - aLive || (aLive ? Date.parse(a.start) - Date.parse(b.start) : 0);
  });
  const eventTime = (iso) => new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai", year: "numeric", month: "long", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23"
  }).format(new Date(iso));
  const eventStatusLabel = (e) => eventState(e) === "replay" ? "随时回看" : Date.now() < Date.parse(e.start) ? "即将开始" : "直播 / 轮播中";

  function eventCard(e) {
    const replay = eventState(e) === "replay";
    const check = (AUTO_EVENTS.checks || {})[e.url];
    const checkedAt = check?.checkedAt || e.checkedAt;
    const url = replay ? e.replayUrl || e.url : e.url;
    return `<article class="event-card${replay ? "" : " event-featured"}" id="event-${esc(e.id)}">
      <div class="event-top"><span class="badge event-free">免费 · 在线</span><span class="badge">${eventStatusLabel(e)}</span></div>
      <h2>${esc(e.title)}</h2>
      ${e.originalTitle ? `<p class="event-original" lang="en">${esc(e.originalTitle)}</p>` : ""}
      <p class="event-organizer">${esc(e.organizer)}</p>
      <p class="event-summary">${esc(e.summary)}</p>
      <div class="event-top">${(e.topics || []).map(t => `<span class="badge">${esc(t)}</span>`).join("")}</div>
      <dl class="event-details">
        <div><dt>时间</dt><dd>${replay ? "点播回放，按自己的时间收听" : `${esc(eventTime(e.start))} — ${esc(eventTime(e.end))}（北京时间）`}</dd></div>
        <div><dt>语言</dt><dd>${esc(e.language || "以主办方说明为准")}</dd></div>
        <div><dt>参加方式</dt><dd>${esc(e.access)}</dd></div>
      </dl>
      ${!replay && e.timeNote ? `<p class="hint">${esc(e.timeNote)}</p>` : ""}
      ${e.replayNote ? `<p class="hint">${esc(e.replayNote)}${e.replaySourceUrl ? ` <a href="${safeUrl(e.replaySourceUrl)}" target="_blank" rel="noopener">回放说明 ↗</a>` : ""}</p>` : ""}
      <div class="event-actions"><a class="btn" href="${safeUrl(url)}" target="_blank" rel="noopener">${replay ? "免费听回放" : "免费报名 / 进入活动"} ↗</a>
        <a href="${safeUrl(e.sourceUrl)}" target="_blank" rel="noopener">官方说明 ↗</a>
        ${e.feeSourceUrl ? `<a href="${safeUrl(e.feeSourceUrl)}" target="_blank" rel="noopener">免费资格说明 ↗</a>` : ""}
      </div>
      <p class="event-checked">核验于 ${esc(checkedAt)}${check?.state === "error" ? " · 本次连接未成功，保留上次核验记录" : ""}</p>
    </article>`;
  }

  function eventsTeaser() {
    const all = availableEvents();
    if (!all.length) return "";
    const next = all.find(e => eventState(e) === "live");
    return `<aside class="events-teaser"><div><strong>免费论坛与讲座</strong>
      <p>${next ? `${esc(next.title)} · ${esc(eventTime(next.start))}（北京时间）` : `${all.length} 场行业讲座回放，随时在线听。`}</p></div>
      <a class="btn" href="#/events">${next ? "查看活动与免费报名" : "去听免费讲座"} →</a></aside>`;
  }

  function viewEvents() {
    const all = availableEvents();
    const live = all.filter(e => eventState(e) === "live");
    const replays = all.filter(e => eventState(e) === "replay");
    const section = (title, list, empty) => `<section class="section"><h2>${title}<small>${list.length} 场</small></h2>${list.length ? `<div class="events-grid">${list.map(eventCard).join("")}</div>` : `<div class="empty">${empty}</div>`}</section>`;
    return `<div class="page-head"><h1>免费论坛与讲座</h1><p>精选化工、过程安全与工业防损的线上论坛和讲座。先看即将举行的活动，也可以马上听免费回放。</p></div>
      <div class="events-note"><strong>免费在线听，无需付费会员</strong><p>部分活动需要免费注册。时间统一显示北京时间；语言和收听要求见每张卡片。每天同步回放并从官方目录发现免费线上活动。<a href="#/automation">查看两套自动化的试运行结果 →</a></p></div>
      <div class="toolbar" aria-label="活动类型筛选">${chipRow("events", all.length, [["live", "近期直播 / 论坛", live.length], ["replay", "随时回看", replays.length]])}</div>
      ${filters.events !== "replay" ? section("近期直播与论坛", live, "暂无已核实的免费线上直播，先听下方回放。") : ""}
      ${filters.events !== "live" ? section("现在就能听 · 免费回放", replays, "暂无可用回放，请稍后再来。") : ""}
      <p class="hint event-help">IChemE 页面的视频若未显示，可按主办方提示在其 Cookie 设置中启用 Analytics 后刷新；部分境外视频平台的可用性取决于你的网络。</p>
      ${AUTO_EVENTS.syncError ? `<p class="hint">回放目录本次同步未完成，当前保留上次核验的内容。</p>` : ""}`;
  }

  function viewAutomation() {
    const labels = { success: "成功", partial: "部分完成", failure: "失败", not_run: "尚未运行", skipped: "未执行" };
    const time = d => d ? eventTime(d) : "尚无记录";
    const panel = (id, run, history, hour, repo) => {
      const workflow = window.AUTOMATION_WORKFLOWS?.[id];
      const scheduled = (history || []).filter(r => r.trigger === "schedule");
      const succeeded = scheduled.filter(r => r.status === "success").length;
      const workflowText = !workflow ? "暂未取得运行状态" : workflow.status !== "completed" ? "运行中 / 排队中" : workflow.conclusion === "success" ? "成功" : `未成功（${workflow.conclusion || "未知"}）`;
      const stale = run?.finishedAt && Date.now() - Date.parse(run.finishedAt) > 36 * 3600000;
      return `<article class="event-card"><div class="event-top"><span class="badge event-free">方案 ${id}</span><span class="badge">${esc(run ? labels[run.status] || run.status : "尚无结果")}</span>${stale ? '<span class="badge c-incident">超过一天未更新</span>' : ""}</div>
        <h2>${id === "A" ? "原网站仓库扩展" : "独立自动化仓库"}</h2><p class="event-organizer">每天北京时间 ${hour}:17 · ${esc(repo)}</p>
        <dl class="event-details"><div><dt>最近执行</dt><dd>${esc(workflowText)}</dd></div><div><dt>完成时间</dt><dd>${esc(time(run?.finishedAt))}</dd></div><div><dt>新闻日期</dt><dd>${esc(time(run?.news?.updated))}</dd></div><div><dt>新闻</dt><dd>${run?.news?.count ?? "—"} 条；来源成功 ${run?.news?.sourcesOk ?? "—"}，失败 ${run?.news?.sourcesError ?? "—"}</dd></div><div><dt>活动</dt><dd>直播 ${run?.events?.live ?? "—"} 场，回放 ${run?.events?.replays ?? "—"} 场；自动发现 ${run?.events?.discovered ?? "—"} 场</dd></div><div><dt>定时记录</dt><dd>${scheduled.length ? `${succeeded}/${scheduled.length} 次完整成功` : "尚无定时运行，手动试跑单独记录"}</dd></div><div><dt>处理范围</dt><dd>${id === "A" ? "新闻、配图、免费回放与新活动" : "新闻文字、免费回放与新活动；不调用付费 AI"}</dd></div></dl>
        ${run ? `<p class="hint">新闻：${esc(labels[run.stages?.news] || run.stages?.news)} · 回放：${esc(labels[run.stages?.replays] || run.stages?.replays)} · 活动发现：${esc(labels[run.stages?.discovery] || run.stages?.discovery)}</p>` : ""}
        <div class="event-actions"><a class="btn" href="https://github.com/necrobiosis/${repo}/actions" target="_blank" rel="noopener">查看运行日志 ↗</a>${run?.runUrl ? `<a href="${safeUrl(run.runUrl)}" target="_blank" rel="noopener">这次运行 ↗</a>` : ""}<a href="https://github.com/necrobiosis/${repo}/blob/${id === "A" ? "claude/chemical-industry-news-hub-wpb91d" : "main"}/data/trial-summary.md" target="_blank" rel="noopener">结果报告 ↗</a></div>
      </article>`;
    };
    const b = window.AUTOMATION_B;
    const recent = (b?.eventItems || []).filter(e => e.kind === "replay" || Date.parse(e.end) > Date.now()).slice(0, 8);
    return `<div class="page-head"><h1>自动化试运行对比</h1><p>保留两套方案，各自每天运行一次，错开 12 小时。主站继续使用方案 A；方案 B 独立保存结果。</p></div>
      <div class="events-note"><strong>A：08:17 · B：20:17（北京时间）</strong><p>先看任务是否完成，再看实际数据日期和来源覆盖。GitHub 定时任务可能延迟；两次采集时点不同，数量差异不能直接判断内容质量。当前仅展示已有实测记录。</p></div>
      <div class="events-grid">${panel("A", window.AUTOMATION_RUN, window.AUTOMATION_HISTORY, "08", "chemical")}${panel("B", b, window.AUTOMATION_B_HISTORY, "20", "chemical-automations")}</div>
      ${window.AUTOMATION_B_READ_ERROR ? `<p class="hint">本次未读取到 B 的最新结果${b ? "，当前显示上次缓存" : "；可通过运行日志查看是否已完成首次试跑"}。</p>` : ""}
      ${recent.length ? `<section class="section"><h2>B 方案的活动样本</h2><div class="panel"><ul>${recent.map(e => `<li><a href="${safeUrl(e.url)}" target="_blank" rel="noopener">${esc(e.title)} ↗</a> · ${e.kind === "replay" ? "回放" : esc(eventTime(e.start)) + "（北京时间）"}</li>`).join("")}</ul></div></section>` : ""}`;
  }

  function viewSources() {
    const st = FEEDS.status || {};
    const groupNames = { ...TYPES, expertise: "过程安全权威源" };
    const groupOf = s => s.ipsdRole ? "expertise" : s.type;
    const typeOrder = ["expertise", "wechat", "x", "site", "query"];
    const counts = {};
    for (const s of SRC.sources) {
      const key = groupOf(s);
      counts[key] = (counts[key] || 0) + 1;
    }
    const f = filters.sources;
    const chipsHtml = chipRow("sources", SRC.sources.length, typeOrder.map((t) => [t, groupNames[t], counts[t]]));
    const stateOf = (s) => {
      const x = st[s.id];
      if (x && x.state === "ok") return `<span class="badge ok">已接入 · ${x.count} 条</span>`;
      if (x && x.state === "error") return `<span class="badge c-incident" title="${esc(x.error)}">抓取失败</span>`;
      if ((s.type === "wechat" && !s.rss) || (x && x.state === "unconfigured")) return `<span class="badge">待配置</span>`;
      return `<span class="badge">待首次抓取</span>`;
    };
    const linkOf = (s) => {
      if (s.type === "wechat") return `<a href="https://weixin.sogou.com/weixin?type=1&query=${encodeURIComponent(s.name)}" target="_blank" rel="noopener">搜狗微信搜索 ↗</a>`;
      if (s.type === "x") return `<a href="https://x.com/${esc(s.handle)}" target="_blank" rel="noopener">@${esc(s.handle)} ↗</a>`;
      if (s.home) return `<a href="${safeUrl(s.home)}" target="_blank" rel="noopener">${esc(s.site || "访问")} ↗</a>`;
      return "—";
    };
    const groups = typeOrder
      .filter((t) => (f === "all" || f === t) && counts[t])
      .map((t) => {
        const rows = SRC.sources
          .filter((s) => groupOf(s) === t)
          .sort((a, b) => a.tier.localeCompare(b.tier))
          .map(
            (s) =>
              `<tr><td><strong>${esc(s.name)}</strong>${s.ipsdRole ? `<br><small>IPSD ${esc(s.ipsdRole)}</small>` : ""}</td><td>${s.type === "query" ? `<span class="badge">补充检索</span>` : `<span class="badge tier-${s.tier}">${s.tier} · ${TIERS[s.tier]}</span>`}</td><td>${
                REGIONS[s.region] ? regionBadge(s.region) : `<span class="badge">自动归类</span>`
              }</td><td>${esc(s.focus || s.query || "")}</td><td>${linkOf(s)}</td><td>${stateOf(s)}</td></tr>`
          )
          .join("");
        const scope = t === "expertise" ? `<p>这组机构提供事故复盘、工程研究与技术讲座。个案根因、损失和赔付优先引用调查报告及当事方披露。<a href="https://www.icheme.org/training-events/whats-on-events-directory/international-process-safety-day/" target="_blank" rel="noopener">核对 IPSD 机构名单 ↗</a></p>` : "";
        return `<div class="section"><h2>${groupNames[t]} <small>${counts[t]} 个</small></h2>${scope}<div class="table-wrap"><table><thead><tr><th>名称</th><th>级别</th><th>板块</th><th>关注点</th><th>链接</th><th>状态</th></tr></thead><tbody>${rows}</tbody></table></div></div>`;
      })
      .join("");
    return `
      <div class="page-head"><h1>信息源</h1>
        <p>实时动态${esc(SRC.schedule || "")}自动抓取（${updatedText()}）。标题命中“死亡、爆炸、不可抗力、调查报告”等关键词，并结合来源级别（官方 &gt; 专业媒体 &gt; 博主）打分，达到阈值即标记为<span class="badge major">重大</span>。精选新闻与 FM 风险视角由人工整理。</p>
      </div>
      <div class="toolbar" style="margin-top:16px">${chipsHtml}</div>
      ${groups}
      <div class="panel note">
        <h3>公众号与 X 博主如何接入</h3>
        <ul>
          <li><strong>公众号</strong>：微信没有公开 RSS。可自建 <a href="https://github.com/cooderl/wewe-rss" target="_blank" rel="noopener">WeWe RSS</a>（或 RSSHub 等），在 <code>data/sources.js</code> 中为对应公众号填写 <code>rss</code> 地址，服务地址可写成 <code>\${WECHAT_RSS_BASE}</code> 并在 GitHub Secrets 中配置。未配置前仅在此列出，可点击“搜狗微信搜索”手动查看。</li>
          <li><strong>X 博主</strong>：X 已关闭免费 API。部署带 X 账号认证的 <a href="https://docs.rsshub.app/" target="_blank" rel="noopener">RSSHub</a> 实例后，在 GitHub Secrets 中设置 <code>RSSHUB_BASE</code> 即自动接入。</li>
          <li><strong>网站</strong>：通过官网 RSS 或 Google News 定向检索。过程安全权威源会核对发布域名。</li>
        </ul>
      </div>`;
  }

  function viewSearch(q) {
    const k = q.toLowerCase();
    const hit = (s) => String(s || "").toLowerCase().includes(k);
    const curated = NEWS.filter((n) => [n.title, n.summary, n.fm, n.country, (n.tags || []).join(" ")].some(hit));
    const auto = FEED_ALL.filter((i) => hit(i.title) || hit(i.source));
    const events = availableEvents().filter(e => [e.title, e.originalTitle, e.organizer, e.summary, ...(e.topics || [])].some(hit));
    return `
      <div class="page-head"><h1>搜索：“${esc(q)}”</h1><p>精选 ${curated.length} 条 · 实时动态 ${auto.length} 条 · 免费活动 ${events.length} 场</p></div>
      ${events.length ? `<section class="section"><h2>免费论坛与讲座</h2><div class="events-grid">${events.map(eventCard).join("")}</div></section>` : ""}
      <div class="cards">${curated.map((n) => card(n)).join("") || `<div class="empty">精选新闻中无匹配结果</div>`}</div>
      ${
        auto.length
          ? `<div class="section"><h2>实时动态</h2><div class="panel"><ul class="feed">${auto
              .map((i) => feedItem(i, true))
              .join("")}</ul></div></div>`
          : ""
      }`;
  }

  /* ---------- router ---------- */
  function route() {
    const hash = location.hash.replace(/^#\/?/, "");
    const [path, query] = hash.split("?");
    const params = new URLSearchParams(query || "");
    const parts = path.split("/");
    let view = parts[0] || "home";
    let html;
    let focus = null;

    if (view === "overview") {
      html = viewOverview();
    } else if (view === "loss-web") {
      const n = parts[1] === "feed" ? FEED_ALL.find(i => (i.link || i.url) === params.get("url")) : lossModel.get(parts[1] || "intl-geelong-refinery-2026-04");
      if (n) {
        const note = !n.id && noteOf(n);
        const canonical = note?.caseId && lossModel.get(note.caseId);
        const item = canonical || (!n.id ? { ...n, category: "incident", summary: note?.summary || n.fm?.summary || n.desc, brief: briefOf(n) || n.title, sources: [{ name: n.source || "报道原文", url: n.link || n.url }] } : n);
        html = lossUI.network(item, note?.insights || n.fm?.insights, params.get("dimension"));
      } else {
        html = `<div class="page-head"><h1>尚未找到该案例</h1><p>新闻可能已过保留期，可返回<a href="#/cases">案例库</a>选择已有案件。</p></div>`;
      }
    } else if (view === "search") {
      html = viewSearch(params.get("q") || "");
    } else if (view === "news" && parts[1]) {
      const n = NEWS.find((x) => x.id === parts[1]);
      if (n) {
        view = n.region;
        html = viewRegion(n.region);
        focus = "n-" + n.id;
      }
    } else if (REGIONS[view]) {
      html = viewRegion(view);
    } else if (view === "sources") {
      html = viewSources();
    } else if (view === "events") {
      html = viewEvents();
    } else if (view === "automation") {
      html = viewAutomation();
    } else if (view === "peril" && parts[1]) {
      html = viewPeril(parts[1], params.get("c"));
      view = "cases";
    } else if (view === "cases") {
      html = viewCases();
    } else if (view === "training") {
      html = viewTraining(params.get("ds"));
      if (params.get("ds")) focus = "ds-hl";
    }
    if (!html) {
      view = "home";
      html = viewHome();
    }

    app.innerHTML = html;
    document.querySelectorAll("#tabs a").forEach((a) => a.classList.toggle("active", a.dataset.view === view));
    document.querySelector("#tabs a.active")?.scrollIntoView({ block: "nearest", inline: "nearest" });

    if (focus) {
      if (filters[view] && filters[view] !== "all" && !document.getElementById(focus)) {
        filters[view] = "all";
        return route();
      }
      const el = document.getElementById(focus);
      if (el) {
        if (el.tagName === "DETAILS") el.open = true;
        el.scrollIntoView({ block: "start" }); // 顶部留白由 CSS scroll-margin-top 控制，避开吸顶导航
      }
    } else {
      window.scrollTo(0, 0);
    }
  }

  /* ---------- events ---------- */
  app.addEventListener("click", (e) => {
    const mc = e.target.closest(".major-card[data-fi], .headline [data-fi]");
    if (mc) {
      const item = FEED_ALL[+mc.dataset.fi];
      if (item) openMajor(item);
      return;
    }
    const mj = e.target.closest(".chip[data-major]");
    if (mj) {
      majorOnly = mj.dataset.major === "1";
      const y = window.scrollY;
      route();
      window.scrollTo(0, y);
      return;
    }
    const chip = e.target.closest(".chip[data-filter]");
    if (chip) {
      filters[chip.dataset.filter] = chip.dataset.value;
      route();
    }
  });

  app.addEventListener("change", (e) => {
    const input = e.target;
    if (input.type !== "radio") return;
    const box = input.closest(".q");
    const qi = +box.dataset.q;
    const q = T.quiz[qi];
    box.classList.add("done");
    box.querySelectorAll("label").forEach((l, i) => {
      l.classList.toggle("right", i === q.answer);
      l.classList.toggle("wrong", i === +input.value && i !== q.answer);
      l.querySelector("input").disabled = true;
    });
    box.dataset.correct = +input.value === q.answer ? "1" : "0";
    const done = app.querySelectorAll(".q.done");
    const right = app.querySelectorAll('.q[data-correct="1"]').length;
    document.getElementById("score").textContent = `已答 ${done.length}/${T.quiz.length}，答对 ${right} 题`;
  });

  let searchTimer;
  searchInput.addEventListener("input", () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      const q = searchInput.value.trim();
      location.hash = q ? "#/search?q=" + encodeURIComponent(q) : "#/";
    }, 250);
  });

  const themeBtn = document.getElementById("theme");
  themeBtn.addEventListener("click", () => {
    const cur = document.documentElement.dataset.theme || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
    const next = cur === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    try {
      localStorage.setItem("theme", next);
    } catch (e) {}
  });

  window.addEventListener("hashchange", route);
  matchMedia("(max-width: 600px)").addEventListener("change", () => {
    if (location.hash.startsWith("#/loss-web")) route();
  });
  if (window.DAILY_DATA_FALLBACK) {
    const message = document.createElement("p");
    message.textContent = "最新数据暂未读取成功，当前显示上次保存的内容；各板块保留真实更新日期。";
    document.querySelector(".site-footer").prepend(message);
  }
  route();
})();
