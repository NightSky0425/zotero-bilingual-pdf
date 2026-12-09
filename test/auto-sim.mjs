import vm from "node:vm";
const HERE = new URL(".", import.meta.url).pathname;
import fs from "node:fs";
const code = fs.readFileSync(new URL("../addon/content/zbp.js", import.meta.url), "utf8");
const prefs = {
  "extensions.zotero-bilingual-pdf.provider": "chatgpt",
  "extensions.zotero-bilingual-pdf.openai.mode": "api",
  "extensions.zotero-bilingual-pdf.openai.apiKey": "sk",
  "extensions.zotero-bilingual-pdf.fontPath": "/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc",
  "extensions.zotero-bilingual-pdf.auto.enabled": true,
};
const items = new Map();
let nextId = 100;
const log = [];
const nowSql = (minAgo = 0) => new Date(Date.now() - minAgo * 60000).toISOString().replace("T", " ").slice(0, 19);
function mkAtt({ parent, title = "Full Text PDF", file, filename = "paper.pdf", minAgo = 0, fileDelayMs = 0 }) {
  const id = nextId++;
  const ready = Date.now() + fileDelayMs;
  const a = {
    id, parentItemID: parent, title, attachmentFilename: filename, dateAdded: nowSql(minAgo), attachmentLinkMode: 1,
    isAttachment: () => true, isPDFAttachment: () => true, isRegularItem: () => false,
    getField: (f) => (f === "title" ? a.title : ""), getDisplayTitle: () => a.title,
    getFilePathAsync: async () => (Date.now() >= ready ? file : false),
  };
  items.set(id, a);
  return a;
}
function mkParent(title) {
  const id = nextId++;
  const p = { id, title, children: [], isAttachment: () => false, isRegularItem: () => true, getDisplayTitle: () => title,
    getField: () => title, getAttachments: () => p.children };
  items.set(id, p);
  return p;
}
let notify;
const Zotero = {
  isLinux: true,
  Prefs: { get: (k) => prefs[k] },
  Date: { sqlToDate: (s) => new Date(s.replace(" ", "T") + "Z") },
  Items: { get: (x) => (Array.isArray(x) ? x.map((i) => items.get(i)) : items.get(x)) },
  Attachments: {
    LINK_MODE_LINKED_URL: 3,
    async importFromFile(o) {
      const a = mkAtt({ parent: o.parentItemID, title: o.title, filename: o.fileBaseName + ".pdf", file: o.file });
      if (o.parentItemID) items.get(o.parentItemID).children.push(a.id);
      log.push("輸出→" + (items.get(o.parentItemID)?.title || "standalone"));
      setTimeout(() => notify([a.id]), 10); // Zotero 會對新附件發 add 事件
      return a;
    },
  },
  HTTP: { async request(m, url, o) {
    const segs = JSON.parse(JSON.parse(o.body).messages[1].content).segments;
    return { status: 200, responseText: JSON.stringify({ choices: [{ message: { content: JSON.stringify({ t: segs.map((s) => "譯" + s.slice(0, 5)) }) } }] }) };
  } },
  getTempDirectory: () => ({ path: "/tmp" }),
  Reader: { open: () => log.push("open") },
  ProgressWindow: class { constructor() { this.ItemProgress = class { setText() {} setProgress() {} setError() { log.push("ERROR"); } }; } changeHeadline() {} show() {} startCloseTimer() {} addDescription(d) { log.push("DESC " + d); } },
  logError: (e) => log.push("logError " + e.message),
  debug: (m) => log.push("debug " + m),
};
const ctx = {
  Zotero, setTimeout, clearTimeout, TextDecoder, TextEncoder, URL, structuredClone, console, queueMicrotask, ReadableStream, Promise, Blob,
  AbortController, AbortSignal, DOMException, btoa, atob, performance, URLSearchParams, crypto, Intl, WebAssembly, MessageChannel, Event, EventTarget, setInterval, clearInterval,
  IOUtils: {
    exists: async (p) => fs.existsSync(p), read: async (p) => new Uint8Array(fs.readFileSync(p)),
    write: async (p, b) => fs.writeFileSync(p, b), remove: async (p) => fs.rmSync(p, { force: true }),
    stat: async (p) => ({ size: fs.statSync(p).size }),
  },
  PathUtils: { join: (...a) => a.join("/") },
};
ctx.globalThis = ctx; ctx.window = ctx;
vm.createContext(ctx);
vm.runInContext(code, ctx);
// 縮短等待：sleep 用 setTimeout，3 秒輪詢；測試時把延遲設很短
notify = (ids) => ctx.ZoteroBilingualPDF.onItemsAdded(ids);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const PDF = HERE + "sample.pdf";

const step = async (name, fn, ms) => { log.length = 0; await fn(); await wait(ms); console.log(`■ ${name}\n   `, log.filter((l) => !l.startsWith("debug [雙語 PDF] 等")).join(" | ") || "（沒有動作）"); };

prefs["extensions.zotero-bilingual-pdf.auto.enabled"] = false;
await step("1. 開關關閉時新增 PDF", () => { const p = mkParent("論文A"); const a = mkAtt({ parent: p.id, file: PDF }); p.children.push(a.id); notify([p.id, a.id]); }, 1500);
prefs["extensions.zotero-bilingual-pdf.auto.enabled"] = true;
await step("2. 新增論文 B（PDF 4 秒後才下載完成）", () => { const p = mkParent("論文B"); const a = mkAtt({ parent: p.id, file: PDF, fileDelayMs: 4000 }); p.children.push(a.id); notify([p.id, a.id]); }, 14000);
await step("3. 一次匯入 5 篇", () => { const ids = []; for (let i = 0; i < 5; i++) { const p = mkParent("批次" + i); const a = mkAtt({ parent: p.id, file: PDF }); p.children.push(a.id); ids.push(p.id, a.id); } notify(ids); }, 1500);
await step("4. 同步進來的舊條目（3 天前新增）", () => { const p = mkParent("同步C"); const a = mkAtt({ parent: p.id, file: PDF, minAgo: 4320 }); p.children.push(a.id); notify([a.id]); }, 1500);
await step("5. 論文 B 再加第二個 PDF（已有譯文）", () => { const p = [...items.values()].find((x) => x.title === "論文B"); const a = mkAtt({ parent: p.id, file: PDF, filename: "supp.pdf" }); p.children.push(a.id); notify([a.id]); }, 3000);
await step("6. 同一事件重複送兩次", () => { const p = mkParent("論文D"); const a = mkAtt({ parent: p.id, file: PDF }); p.children.push(a.id); notify([a.id]); notify([a.id]); }, 10000);
