#!/usr/bin/env node
// 按 data/sources.js 抓取各信息源，归类到 cn/asia/intl 三大板块，标记“重大”动态，
// 与上一次结果合并去重后写入 data/feeds.js。无第三方依赖，需 Node 18+。
// 用法：node scripts/fetch-feeds.mjs
// 可选环境变量：RSSHUB_BASE（X 博主）、以及 sources.js 中 ${...} 引用的任意变量（如公众号 RSS 服务地址）
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { resolveLinks, resetStaleLinks, enrichMajors, pruneImages } from "./lib/feed-images.mjs";
import * as fmSummary from "./lib/fm-summary.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outFile = path.join(root, "data/feeds.js");

const readAssigned = async (file) => {
  const text = await readFile(path.join(root, file), "utf8");
  const start = text.search(/window\.\w+\s*=/);
  return JSON.parse(text.slice(text.indexOf("=", start) + 1, text.lastIndexOf(";")));
};
const config = await readAssigned("data/sources.js");
const previous = await readAssigned("data/feeds.js").catch(() => ({ items: {} }));

/* ---------- 地址构造 ---------- */
const gnews = (q, lang) => {
  const loc = lang === "zh" ? "hl=zh-CN&gl=CN&ceid=CN:zh-Hans" : "hl=en-US&gl=US&ceid=US:en";
  return `https://news.google.com/rss/search?q=${encodeURIComponent(q)}&${loc}`;
};
const fillEnv = (s) => {
  let missing = false;
  const out = s.replace(/\$\{(\w+)\}/g, (_, k) => {
    if (!process.env[k]) missing = true;
    return (process.env[k] || "").replace(/\/$/, "");
  });
  return missing ? "" : out;
};
function feedUrl(src) {
  if (src.type === "site") return gnews(`site:${src.site}${src.query ? ` (${src.query})` : ""} when:7d`, src.lang);
  if (src.type === "query") return gnews(`${src.query} when:7d`, src.lang);
  return src.rss ? fillEnv(src.rss) : "";
}

/* ---------- RSS / Atom 解析 ---------- */
const decode = (s) =>
  s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/<[^>]+>/g, " ")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'").replace(/&nbsp;/g, " ")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
const tag = (xml, name) => {
  const m = xml.match(new RegExp(`<${name}\\b[^>]*>([\\s\\S]*?)</${name}>`, "i"));
  return m ? decode(m[1]) : "";
};
const atomLink = (xml) => {
  const m = xml.match(/<link\b[^>]*rel=["']alternate["'][^>]*>/i) || xml.match(/<link\b[^>]*href=[^>]*>/i);
  const h = m && m[0].match(/href=["']([^"']+)["']/i);
  return h ? decode(h[1]) : "";
};

function parse(xml, src) {
  const blocks = [...xml.matchAll(/<item\b[\s\S]*?<\/item>|<entry\b[\s\S]*?<\/entry>/gi)].map((m) => m[0]);
  return blocks
    .filter(b => {
      if (!src.ipsdRole) return true;
      // Site searches may return a third party mentioning the institution.
      const publisher = src.type === "rss" ? tag(b, "link") : b.match(/<source\b[^>]*\burl=["']([^"']+)["']/i)?.[1];
      try {
        const host = new URL(publisher).hostname;
        return host === src.site || host.endsWith("." + src.site);
      } catch { return false; }
    })
    .map((b) => {
      const isAtom = /^<entry/i.test(b);
      let title = tag(b, "title");
      let source = tag(b, "source");
      // Google News 标题末尾带 " - 来源"
      if (source && title.endsWith(` - ${source}`)) title = title.slice(0, -(source.length + 3));
      if (src.type === "x" && title.length > 140) title = title.slice(0, 138) + "…";
      const date = new Date(tag(b, "pubDate") || tag(b, "published") || tag(b, "updated") || tag(b, "dc:date"));
      return {
        title,
        url: isAtom ? atomLink(b) : tag(b, "link") || atomLink(b),
        source: src.type === "site" || src.type === "query" ? source || src.name : src.name,
        date: isNaN(date) ? null : date.toISOString(),
      };
    })
    .filter((i) => i.title && /^https?:\/\//.test(i.url));
}

/* ---------- 板块归类与重大标记 ---------- */
const ASIA = /印度|日本|韩国|新加坡|泰国|印尼|印度尼西亚|马来西亚|越南|菲律宾|台湾|香港|巴基斯坦|孟加拉|India|Indian|Japan|Japanese|Korea|Korean|Singapore|Thailand|Thai|Indonesia|Malaysia|Vietnam|Philippine|Taiwan|Hong Kong|Pakistan|Bangladesh|Gujarat|Telangana|Andhra|Maharashtra|Ulsan|Yeosu|Daesan|Jurong|Map Ta Phut/i;
const CN = /China|Chinese|Sinopec|PetroChina|CNOOC|Rongsheng|Hengli|Wanhua|Shandong|Jiangsu|Zhejiang|Guangdong|Fujian|Shanghai|Beijing|Tianjin|Inner Mongolia|Ningxia|Xinjiang|Shaanxi|Hubei|Sichuan|Liaoning|Yulin/i;
const INTL_ZH = /美国|欧洲|德国|英国|法国|荷兰|比利时|意大利|中东|沙特|伊朗|墨西哥|巴西|俄罗斯|加拿大|澳大利亚/;
function classify(src, title) {
  if (src.region !== "auto") return src.region;
  if (/[一-龥]/.test(title)) return ASIA.test(title) ? "asia" : INTL_ZH.test(title) ? "intl" : "cn";
  if (CN.test(title)) return "cn";
  if (ASIA.test(title)) return "asia";
  return "intl";
}
// 相关性过滤：综合性网站（路透、经济时报等）的检索结果需命中行业关键词，官方来源（A 级）不过滤
const REL = new RegExp(config.relevant.map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"), "i");
// 排除词：枪击、恐袭、山火等与工业事故无关的“火”“爆炸”（命中即剔除，官方来源也不例外）
const EXC = new RegExp((config.exclude || []).map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|") || "$^", "i");
// 排除规则（正则）：一般级别的人身伤害、交通、住宅等事故，以及评论页、演练、征求意见稿——网站只关注工商业企业的财产损失
const EXC_RE = (config.excludePatterns || []).map((p) => new RegExp(p, "i"));
const relevant = (item) => !EXC.test(item.title) && !EXC_RE.some((re) => re.test(item.title)) && (item.tier === "A" || REL.test(item.title));
const M = config.major;
function score(src, title) {
  const t = title.toLowerCase();
  if (src.ipsdRole && /\b(webinar|conference|workshop|training|course|seminar)s?\b/i.test(title)) return 0;
  let s = M.tierWeight[src.tier] || 0;
  const hit = (list, w) => list.forEach((k) => t.includes(k.toLowerCase()) && (s += w));
  hit(M.strong, 2);
  hit(M.medium, 1);
  return s;
}

/* ---------- 抓取 ---------- */
async function fetchText(url) {
  const res = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0 chem-news-hub/1.0" }, signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.text();
}

const status = {};
const fresh = [];
const queue = config.sources.slice();
const workers = Array.from({ length: 4 }, async () => {
  for (let src; (src = queue.shift()); ) {
    const url = feedUrl(src);
    if (!url) {
      status[src.id] = { state: "unconfigured" };
      continue;
    }
    try {
      const items = parse(await fetchText(url), src);
      items.forEach((i) => {
        const region = classify(src, i.title);
        const sc = score(src, i.title);
        fresh.push({ ...i, region, sid: src.id, type: src.type, tier: src.tier, score: sc, major: sc >= M.threshold });
      });
      status[src.id] = { state: "ok", count: items.length, at: new Date().toISOString() };
      console.log(`✓ ${src.name}: ${items.length}`);
    } catch (e) {
      status[src.id] = { state: "error", error: e.message, at: new Date().toISOString() };
      console.warn(`✗ ${src.name}: ${e.message}`);
    }
  }
});
await Promise.all(workers);

const okCount = Object.values(status).filter((s) => s.state === "ok").length;
if (okCount === 0) {
  console.error("没有任何信息源抓取成功，保留原有 data/feeds.js");
  process.exit(1);
}

/* ---------- 合并去重 ---------- */
const cutoff = Date.now() - config.maxAgeDays * 86400000;
const norm = (t) => t.toLowerCase().replace(/[\s\p{P}\p{S}]/gu, "").slice(0, 60);
const items = { cn: [], asia: [], intl: [] };
const seen = new Set();
const prevItems = Object.values(previous.items || {}).flat();
// 新抓到的条目沿用上次已解析的原文链接与配图，避免重复处理
const prevByKey = new Map(prevItems.map((i) => [norm(i.title), i]));
fresh.forEach((i) => {
  const p = prevByKey.get(norm(i.title));
  if (p) for (const k of ["link", "linkV", "img", "imgV", "imgTried", "imgBlocked", "desc", "descV", "fm", "fmTried", "notLoss"]) if (p[k] !== undefined) i[k] = p[k];
});
[...fresh, ...prevItems]
  .filter((i) => items[i.region] && relevant(i) && (!i.date || Date.parse(i.date) >= cutoff))
  .sort((a, b) => (b.date || "").localeCompare(a.date || ""))
  .forEach((i) => {
    const k = norm(i.title);
    if (seen.has(k)) return;
    seen.add(k);
    items[i.region].push(i);
  });
for (const r of Object.keys(items)) items[r] = items[r].slice(0, config.maxPerRegion);

// 旧版本错配的原文链接（及其配图、摘要）全部清空，重新解析
const stale = resetStaleLinks(Object.values(items).flat());
if (stale) console.log(`清空旧版本解析的原文链接 ${stale} 条，重新解析`);
// 重大动态：解析原文链接并取报道头图作缩略图
const majorsList = Object.values(items).flat().filter((i) => i.major);
if (process.env.AUTOMATION_TEXT_ONLY !== "1") {
const linked = await resolveLinks(majorsList).catch((e) => (console.warn("链接解析失败：", e.message), 0));
const st = await enrichMajors(majorsList, root, { summarize: fmSummary.enabled() ? fmSummary.summarize : null }).catch(
  (e) => (console.warn("补充信息失败：", e.message), {})
);
const pruned = await pruneImages(Object.values(items).flat(), root);
console.log(
  `重大动态：新解析原文链接 ${linked} 条，新配图 ${st.img || 0} 张（拦截不合适图片 ${st.rejected || 0} 张），摘要 ${st.desc || 0} 条，` +
    `FM 速报 ${fmSummary.enabled() ? (st.fm || 0) + " 条（其中非事故 " + (st.notLoss || 0) + " 条）" : "未启用（未配置 ANTHROPIC_API_KEY）"}，清理旧图 ${pruned} 张`
);
}

const payload = { updated: new Date().toISOString(), status, items };
await writeFile(outFile, `// 由 scripts/fetch-feeds.mjs 自动生成，请勿手工编辑\nwindow.AUTO_FEEDS = ${JSON.stringify(payload)};\n`);
const majors = Object.values(items).flat().filter((i) => i.major).length;
console.log(`成功 ${okCount}/${config.sources.length} 个信息源；重大 ${majors} 条；已写入 data/feeds.js`);
