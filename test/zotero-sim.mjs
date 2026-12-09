// 在 vm 沙箱中載入打包後的 zbp.js，模擬 Zotero API，跑完整流程。
import vm from "node:vm";
const HERE = new URL(".", import.meta.url).pathname;
import fs from "node:fs";
import { spawn } from "node:child_process";

const code = fs.readFileSync(new URL("../addon/content/zbp.js", import.meta.url), "utf8");
const prefs = {
  "extensions.zotero-bilingual-pdf.provider": process.argv[2] || "chatgpt",
  "extensions.zotero-bilingual-pdf.openai.apiKey": "sk-test",
  "extensions.zotero-bilingual-pdf.antigravity.apiKey": "AIza-test",
  "extensions.zotero-bilingual-pdf.antigravity.mode": process.argv[3] || "model",
  "extensions.zotero-bilingual-pdf.antigravity.cliModel": "gemini-4-hydrogen",
  "extensions.zotero-bilingual-pdf.openai.mode": process.argv[2] === "chatgpt" ? (process.argv[3] || "api") : "api",
  "extensions.zotero-bilingual-pdf.openai.cliModel": "gpt-5.5-mini",
  "extensions.zotero-bilingual-pdf.claude.cliModel": "sonnet",
  "extensions.zotero-bilingual-pdf.claude.effort": "low",
  "extensions.zotero-bilingual-pdf.glossary": "bug = 錯誤",
  "extensions.zotero-bilingual-pdf.fontPath": "/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc",
  "extensions.zotero-bilingual-pdf.openAfter": true,
};
const calls = [];
let agentPolls = 0;
const fakeTranslate = (segs) => segs.map((s) => "譯：" + s.slice(0, Math.ceil(s.length * 0.4)));
const segsFromBody = (body) => {
  const b = JSON.parse(body);
  const txt = b.messages ? b.messages[1].content : b.contents ? b.contents[0].parts[0].text : b.input.slice(b.input.lastIndexOf('{"count"'));
  return JSON.parse(txt).segments;
};
const Zotero = {
  isLinux: true,
  Prefs: { get: (k) => prefs[k] },
  HTTP: {
    async request(method, url, opts) {
      calls.push({ method, url, headers: opts.headers });
      if (url.includes("/chat/completions")) {
        const t = fakeTranslate(segsFromBody(opts.body));
        return { status: 200, responseText: JSON.stringify({ choices: [{ message: { content: JSON.stringify({ t }) } }] }) };
      }
      if (url.includes(":generateContent")) {
        const t = fakeTranslate(segsFromBody(opts.body));
        return { status: 200, responseText: JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify({ t }) }] } }] }) };
      }
      if (url.endsWith("/interactions") && method === "POST") {
        const id = "int_" + calls.length;
        (Zotero._pending ||= {})[id] = fakeTranslate(segsFromBody(opts.body));
        return { status: 200, responseText: JSON.stringify({ id, status: "in_progress" }) };
      }
      if (url.includes("/interactions/")) {
        agentPolls++;
        const id = url.split("/").pop();
        return { status: 200, responseText: JSON.stringify({ id, status: "completed", outputs: [{ type: "thought", summary: "..." }, { type: "text", text: JSON.stringify({ t: Zotero._pending[id] }) }] }) };
      }
      return { status: 404, responseText: "{}" };
    },
  },
  Items: { get: () => null },
  getTempDirectory: () => ({ path: "/tmp" }),
  Attachments: {
    async importFromFile(o) {
      fs.copyFileSync(o.file, HERE + "zotero-out.pdf");
      console.log("importFromFile", { parentItemID: o.parentItemID, title: o.title, fileBaseName: o.fileBaseName });
      return { id: 99 };
    },
  },
  Reader: { open: (id) => console.log("Reader.open", id) },
  ProgressWindow: class {
    constructor() { this.ItemProgress = class { setText(t) { this.t = t; } setProgress(p) { this.p = p; } setError() { console.log("ERROR"); } }; }
    changeHeadline() {} show() {} startCloseTimer() {} addDescription(d) { console.log("DESC", d); }
  },
  logError: (e) => console.error("logError", e),
};
const att = {
  isAttachment: () => true, isPDFAttachment: () => true, isRegularItem: () => false,
  getDisplayTitle: () => "Bioengineered Lab-Grown Meat", getFilePathAsync: async () => HERE + "sample.pdf",
  attachmentFilename: "Dutta 2022 - Bioengineered.pdf", parentItemID: 7, libraryID: 1,
};
// 模擬 Firefox 的 Subprocess 模組
const Subprocess = {
  async pathSearch() { throw new Error("not found"); },
  async call({ command, arguments: args, workdir, environment }) {
    const cp = spawn(command, args, { cwd: workdir, env: { ...process.env, ...(environment || {}) } });
    const pipe = (stream) => {
      const chunks = []; let ended = false; let waiter = null;
      stream.on("data", (d) => { chunks.push(d.toString()); waiter && waiter(); });
      stream.on("end", () => { ended = true; waiter && waiter(); });
      return { async readString() { while (!chunks.length && !ended) await new Promise((r) => (waiter = r)); return chunks.length ? chunks.splice(0).join("") : ""; } };
    };
    const exit = new Promise((r) => cp.on("close", (code) => r({ exitCode: code })));
    return { stdin: { write: async (t) => cp.stdin.write(t), close: async () => cp.stdin.end() }, stdout: pipe(cp.stdout), stderr: pipe(cp.stderr), wait: () => exit, kill: () => cp.kill() };
  },
};
const ctx = {
  Zotero,
  ChromeUtils: { importESModule: () => ({ Subprocess }) },
  Services: { env: { get: (k) => (k === "HOME" ? "/tmp/fakehome" : "") } },
  IOUtils: {
    exists: async (p) => fs.existsSync(p),
    read: async (p) => new Uint8Array(fs.readFileSync(p)),
    write: async (p, b) => fs.writeFileSync(p, b),
    remove: async (p) => fs.rmSync(p),
    makeDirectory: async (p) => fs.mkdirSync(p, { recursive: true }),
    readUTF8: async (p) => fs.readFileSync(p, "utf8"),
    writeUTF8: async (p, t) => fs.writeFileSync(p, t, "utf8"),
  },
  PathUtils: { join: (...a) => a.join("/"), parent: (p) => p.split("/").slice(0, -1).join("/") || "/", filename: (p) => p.split("/").pop() },
  setTimeout, clearTimeout, TextDecoder, TextEncoder, URL, structuredClone, console, queueMicrotask,
  ReadableStream, Promise, Blob, AbortController, DOMException, btoa, atob, performance, URLSearchParams, crypto, Intl, WebAssembly, MessageChannel, Event, EventTarget, AbortSignal, Response, Headers, Request, setInterval, clearInterval,
};
ctx.globalThis = ctx;
ctx.window = ctx;
vm.createContext(ctx);
vm.runInContext(code, ctx, { filename: "zbp.js" });
console.log("API:", Object.keys(ctx.ZoteroBilingualPDF));
if (process.argv[3] === "cli") console.log("models:\n" + await (process.argv[2] === "chatgpt" ? ctx.ZoteroBilingualPDF.listCodexModels() : process.argv[2] === "claude" ? ctx.ZoteroBilingualPDF.claudeStatus() : ctx.ZoteroBilingualPDF.listAgyModels()));
const t0 = Date.now();
await ctx.ZoteroBilingualPDF.run([att]);
console.log("done in", Date.now() - t0, "ms; http calls:", calls.length, "agent polls:", agentPolls, calls[0]?.url);
