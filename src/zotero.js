/* global Zotero, IOUtils, PathUtils, ChromeUtils, Services */
// Zotero 端的入口：讀偏好設定、找 PDF、跑流程、把結果存成附件。
import * as pdfjsLib from "pdfjs-dist/legacy/build/pdf.mjs";
import * as pdfjsWorker from "pdfjs-dist/legacy/build/pdf.worker.mjs";
import { translatePdf } from "./pipeline.js";
import { createChatGPTAny, createAntigravity, createClaude, codexLeanArgs } from "./translate/providers.js";
import { DEFAULT_FONT_CANDIDATES, prepareFontBytes } from "./pdf/font.js";

// 讓 pdf.js 在主執行緒執行（不另開 Worker）
globalThis.pdfjsWorker = pdfjsWorker;

const PREFIX = "extensions.zotero-bilingual-pdf.";
const pref = (k, def) => {
  const v = Zotero.Prefs.get(PREFIX + k, true);
  return v === undefined || v === null || v === "" ? def : v;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const http = {
  async post(url, headers, body) {
    const xhr = await Zotero.HTTP.request("POST", url, {
      headers, body: JSON.stringify(body), responseType: "text", successCodes: false, timeout: 300000,
    });
    return { status: xhr.status, text: xhr.responseText };
  },
  async get(url, headers) {
    const xhr = await Zotero.HTTP.request("GET", url, { headers, responseType: "text", successCodes: false, timeout: 120000 });
    return { status: xhr.status, text: xhr.responseText };
  },
};

// ---------- 執行外部程式（agy / codex）----------
const env = (k) => { try { return Services.env.get(k); } catch (e) { return ""; } };
const home = () => env("HOME") || env("USERPROFILE");
const SEP = () => (Zotero.isWin ? ";" : ":");

// 從 Dock / 開始選單打開的 Zotero 常常拿不到終端機的 PATH，
// 導致 codex（Node 程式）找不到 node。這裡補上常見的安裝位置。
function augmentedPath(command) {
  const parts = [PathUtils.parent(command)];
  const h = home();
  if (Zotero.isWin) {
    parts.push(env("APPDATA") && PathUtils.join(env("APPDATA"), "npm"), "C:\\Program Files\\nodejs");
  } else {
    parts.push("/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin",
      h && PathUtils.join(h, ".local", "bin"), h && PathUtils.join(h, ".npm-global", "bin"), h && PathUtils.join(h, ".volta", "bin"));
  }
  return parts.filter(Boolean).concat((env("PATH") || "").split(SEP())).filter((v, i, a) => v && a.indexOf(v) === i).join(SEP());
}

async function runCommand(command, args, { workdir, timeoutMs = 600000, stdin = null } = {}) {
  const { Subprocess } = ChromeUtils.importESModule("resource://gre/modules/Subprocess.sys.mjs");
  let cmd = command, argv = args;
  if (Zotero.isWin && /\.(cmd|bat)$/i.test(command)) {
    // npm 裝的 codex.cmd 要透過 cmd.exe 執行
    cmd = env("ComSpec") || "C:\\Windows\\System32\\cmd.exe";
    argv = ["/d", "/s", "/c", command, ...args];
  }
  const proc = await Subprocess.call({
    command: cmd, arguments: argv, workdir, stderr: "pipe",
    environment: { PATH: augmentedPath(command) }, environmentAppend: true,
  });
  try {
    if (stdin != null) await proc.stdin.write(stdin);
    await proc.stdin.close();
  } catch (e) { /* ignore */ }
  const readAll = async (pipe) => {
    let s = "", chunk;
    while ((chunk = await pipe.readString())) s += chunk;
    return s;
  };
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; proc.kill(); }, timeoutMs);
  try {
    const [stdout, stderr] = await Promise.all([readAll(proc.stdout), readAll(proc.stderr)]);
    const { exitCode } = await proc.wait();
    if (timedOut) throw new Error(`${PathUtils.filename(command)} 執行逾時`);
    return { exitCode, stdout, stderr };
  } finally {
    clearTimeout(timer);
  }
}

async function firstExisting(list) {
  for (const p of list.filter(Boolean)) {
    try { if (await IOUtils.exists(p)) return p; } catch (e) { /* ignore */ }
  }
  return "";
}

async function pathSearch(name) {
  try {
    const { Subprocess } = ChromeUtils.importESModule("resource://gre/modules/Subprocess.sys.mjs");
    return await Subprocess.pathSearch(name, { PATH: augmentedPath("/") });
  } catch (e) {
    return "";
  }
}

async function findAgy() {
  const custom = pref("antigravity.agyPath", "");
  if (custom) return custom;
  const h = home(), local = env("LOCALAPPDATA");
  return (await firstExisting(Zotero.isWin
    ? [local && PathUtils.join(local, "agy", "bin", "agy.exe"), local && PathUtils.join(local, "agy", "bin", "agy.cmd")]
    : [h && PathUtils.join(h, ".local", "bin", "agy"), "/opt/homebrew/bin/agy", "/usr/local/bin/agy", "/usr/bin/agy"]))
    || (await pathSearch(Zotero.isWin ? "agy.exe" : "agy"));
}

async function findCodex() {
  const custom = pref("openai.codexPath", "");
  if (custom) return custom;
  const h = home(), appdata = env("APPDATA");
  if (Zotero.isWin) {
    // 優先用 npm 套件內附的原生 codex.exe（不必經過 cmd.exe）
    const vend = appdata && PathUtils.join(appdata, "npm", "node_modules", "@openai", "codex", "vendor");
    return (await firstExisting([
      vend && PathUtils.join(vend, "x86_64-pc-windows-msvc", "codex", "codex.exe"),
      vend && PathUtils.join(vend, "aarch64-pc-windows-msvc", "codex", "codex.exe"),
      appdata && PathUtils.join(appdata, "npm", "codex.cmd"),
    ])) || (await pathSearch("codex.exe")) || (await pathSearch("codex.cmd"));
  }
  return (await firstExisting(["/opt/homebrew/bin/codex", "/usr/local/bin/codex",
    h && PathUtils.join(h, ".local", "bin", "codex"), h && PathUtils.join(h, ".npm-global", "bin", "codex"),
    h && PathUtils.join(h, ".volta", "bin", "codex"), "/usr/bin/codex"])) || (await pathSearch("codex"));
}

async function findClaude() {
  const custom = pref("claude.claudePath", "");
  if (custom) return custom;
  const h = home(), appdata = env("APPDATA"), up = env("USERPROFILE");
  if (Zotero.isWin) {
    return (await firstExisting([
      up && PathUtils.join(up, ".local", "bin", "claude.exe"),
      appdata && PathUtils.join(appdata, "npm", "claude.cmd"),
    ])) || (await pathSearch("claude.exe")) || (await pathSearch("claude.cmd"));
  }
  return (await firstExisting([
    h && PathUtils.join(h, ".local", "bin", "claude"), h && PathUtils.join(h, ".claude", "local", "claude"),
    "/opt/homebrew/bin/claude", "/usr/local/bin/claude",
    h && PathUtils.join(h, ".npm-global", "bin", "claude"), h && PathUtils.join(h, ".volta", "bin", "claude"), "/usr/bin/claude",
  ])) || (await pathSearch("claude"));
}

export async function claudeStatus() {
  const claude = await findClaude();
  if (!claude) throw new Error("找不到 claude。請先安裝 Claude Code，或在設定中填入 claude 的完整路徑。");
  const r = await runCommand(claude, ["auth", "status", "--text"], { workdir: await cliWorkdir(), timeoutMs: 60000 });
  const text = ((r.stdout || "") + "\n" + (r.stderr || "")).replace(/\x1b\[[0-9;]*m/g, "").trim();
  const head = `claude 位置：${claude}\n`;
  if (r.exitCode === 0) return head + (text || "已登入");
  return head + (text ? text + "\n\n" : "") + "尚未登入：請在終端機執行 claude，輸入 /login 用 Claude 帳號登入。";
}

const codexHome = () => env("CODEX_HOME") || PathUtils.join(home(), ".codex");

async function readTextSafe(p) {
  try { return await IOUtils.readUTF8(p); } catch (e) { return ""; }
}

async function cliWorkdir() {
  // 給 CLI 一個空資料夾當工作區，避免它碰到你的其他檔案
  const dir = PathUtils.join(Zotero.getTempDirectory().path, "zbp-cli-workspace");
  await IOUtils.makeDirectory(dir, { ignoreExisting: true });
  return dir;
}

export async function listAgyModels() {
  const agy = await findAgy();
  if (!agy) throw new Error("找不到 agy。請先安裝 Antigravity CLI，或在設定中填入 agy 的完整路徑。");
  const r = await runCommand(agy, ["models"], { workdir: await cliWorkdir(), timeoutMs: 60000 });
  const text = (r.stdout || r.stderr || "").replace(/\x1b\[[0-9;]*m/g, "").trim();
  return text || `（沒有輸出，結束碼 ${r.exitCode}）`;
}

export async function listCodexModels() {
  // Codex 自己從伺服器抓下來的模型清單（和 /model 看到的一樣）
  const raw = await readTextSafe(PathUtils.join(codexHome(), "models_cache.json"));
  const cfgText = await readTextSafe(PathUtils.join(codexHome(), "config.toml"));
  const def = (cfgText.split(/\n\s*\[/)[0].match(/^\s*model\s*=\s*["']([^"']+)["']/m) || [])[1] || "";
  let lines = [];
  try {
    const ms = (JSON.parse(raw).models || []).filter((m) => m.visibility === "list" && m.slug)
      .sort((a, b) => (a.priority ?? 99) - (b.priority ?? 99));
    lines = ms.map((m) => {
      const lv = (m.supported_reasoning_levels || []).map((r) => r.effort).filter(Boolean).join("/");
      return `${m.slug}${m.display_name && m.display_name !== m.slug ? "  " + m.display_name : ""}${lv ? "  [" + lv + "]" : ""}`;
    });
  } catch (e) { /* ignore */ }
  if (!lines.length) {
    if (!(await findCodex())) throw new Error("找不到 codex。請先安裝 Codex CLI（npm i -g @openai/codex），再執行 codex login。");
    return "還沒有模型清單：請先在終端機執行一次 codex（登入後它會下載清單），再按一次。";
  }
  return (def ? `目前 Codex 預設：${def}\n\n` : "") + lines.join("\n");
}

// 讓流程可以在翻譯前補上自動整理的術語（provider 每次讀 cfg.glossary）
function wrap(fn, cfg, ...rest) {
  const p = fn(cfg, ...rest);
  p.cfg = cfg;
  return p;
}

export async function makeProvider(name) {
  const which = name || pref("provider", "chatgpt");
  const extraPrompt = pref("extraPrompt", "");
  const glossary = pref("glossary", "");
  if (which === "claude") {
    return wrap(createClaude, {
      claudePath: await findClaude(),
      cliModel: pref("claude.cliModel", ""),
      effort: pref("claude.effort", "low"),
      workdir: await cliWorkdir(),
      runCommand,
      extraPrompt,
      glossary,
      tempFile: async () => PathUtils.join(Zotero.getTempDirectory().path, `zbp-claude-${Date.now()}-${Math.random().toString(36).slice(2)}.txt`),
      writeText: (p, t) => IOUtils.writeUTF8(p, t),
      removeFile: async (p) => { try { await IOUtils.remove(p); } catch (e) { /* ignore */ } },
    });
  }
  if (which === "antigravity") {
    const mode = pref("antigravity.mode", "cli");
    return wrap(createAntigravity, {
      agyPath: mode === "cli" ? await findAgy() : "",
      cliModel: pref("antigravity.cliModel", ""),
      effort: pref("antigravity.effort", "low"),
      workdir: mode === "cli" ? await cliWorkdir() : undefined,
      runCommand,
      apiKey: pref("antigravity.apiKey", ""),
      mode,
      model: pref("antigravity.model", "gemini-flash-latest"),
      agent: pref("antigravity.agent", "antigravity-preview-09-2026"),
      extraPrompt,
      glossary,
    }, http, sleep);
  }
  const mode = pref("openai.mode", "cli");
  return wrap(createChatGPTAny, {
    mode,
    apiKey: pref("openai.apiKey", ""),
    model: pref("openai.model", "gpt-5-mini"),
    baseURL: pref("openai.baseURL", "https://api.openai.com/v1"),
    extraPrompt,
    glossary,
    codexPath: mode === "cli" ? await findCodex() : "",
    cliModel: pref("openai.cliModel", ""),
    effort: pref("openai.effort", "low"),
    workdir: mode === "cli" ? await cliWorkdir() : undefined,
    runCommand,
    leanArgs: async () => codexLeanArgs(await readTextSafe(PathUtils.join(codexHome(), "config.toml"))),
    tempFile: async () => PathUtils.join(Zotero.getTempDirectory().path, `zbp-codex-${Date.now()}-${Math.random().toString(36).slice(2)}.txt`),
    readText: readTextSafe,
    removeFile: async (p) => { try { await IOUtils.remove(p); } catch (e) { /* ignore */ } },
  }, http);
}

async function loadFont(targetLang) {
  const custom = pref("fontPath", "");
  const list = custom ? [custom]
    : Zotero.isWin ? DEFAULT_FONT_CANDIDATES.win
      : Zotero.isMac ? DEFAULT_FONT_CANDIDATES.mac : DEFAULT_FONT_CANDIDATES.linux;
  let lastErr = null;
  for (const p of list) {
    try {
      if (!(await IOUtils.exists(p))) continue;
      const bytes = new Uint8Array(await IOUtils.read(p));
      prepareFontBytes(bytes, targetLang); // 先檢查能不能用
      return bytes;
    } catch (e) { lastErr = e; }
  }
  throw lastErr || new Error("找不到可用的中文字型。請到「設定 → 雙語 PDF 翻譯」選擇一個 .ttf 或 .ttc 字型檔（例如 C:\\Windows\\Fonts\\msjh.ttc）。");
}

async function findPdf(item) {
  if (item.isAttachment()) return item.isPDFAttachment() ? item : null;
  if (!item.isRegularItem()) return null;
  const best = await item.getBestAttachment();
  if (best && best.isPDFAttachment()) return best;
  for (const id of item.getAttachments()) {
    const a = Zotero.Items.get(id);
    if (a && a.isPDFAttachment()) return a;
  }
  return null;
}

function progress(title) {
  const pw = new Zotero.ProgressWindow({ closeOnClick: false });
  pw.changeHeadline("雙語 PDF 翻譯");
  const line = new pw.ItemProgress("attachmentPDF", title);
  pw.show();
  return {
    set(text, pct) { line.setText(`${title}：${text}`); if (pct != null) line.setProgress(Math.round(pct)); },
    done(text) { line.setText(text); line.setProgress(100); pw.startCloseTimer(5000); },
    fail(msg) {
      line.setError();
      line.setText(`${title}：失敗`);
      pw.addDescription(String(msg).slice(0, 400));
      pw.startCloseTimer(15000);
    },
  };
}

// 外掛自己產生的譯文附件，不要再拿去翻譯
const OUTPUT_TITLE_RE = /^(雙語|譯文)對照 \(/;
const OUTPUT_FILE_RE = / - (雙語|譯文)\.pdf$/i;
const ownOutputIDs = new Set();
function isOwnOutput(att) {
  return ownOutputIDs.has(att.id) ||
    OUTPUT_TITLE_RE.test((att.getField && att.getField("title")) || "") ||
    OUTPUT_FILE_RE.test(att.attachmentFilename || "");
}

async function translateOne(item, providerName, { auto = false, attachment = null } = {}) {
  const att = attachment || await findPdf(item);
  const title = (item.getDisplayTitle ? item.getDisplayTitle() : item.getField("title")) || "PDF";
  const short = title.length > 40 ? title.slice(0, 40) + "…" : title;
  const ui = progress(short);
  try {
    if (!att) throw new Error("這個項目沒有 PDF 附件");
    if (isOwnOutput(att)) throw new Error("這已經是翻譯好的 PDF，請選原文 PDF");
    const path = await att.getFilePathAsync();
    if (!path) throw new Error("找不到 PDF 檔案（可能尚未下載到本機）");
    const targetLang = pref("targetLang", "繁體中文（台灣）");
    const provider = await makeProvider(providerName);
    const isCli = !!provider.isCli;
    ui.set(`使用 ${provider.name}`, 1);
    // 複製成本視窗的 Uint8Array，避免跨 realm 的型別檢查失敗
    const [pdfRaw, fontRaw] = await Promise.all([IOUtils.read(path), loadFont(targetLang)]);
    const pdfBytes = new Uint8Array(pdfRaw);
    const fontBytes = new Uint8Array(fontRaw);
    const pr = String(pref("pageRange", "")).match(/^\s*(\d+)\s*[-–~]\s*(\d+)\s*$/);
    const result = await translatePdf({
      pdfjsLib, pdfBytes, fontBytes, provider, targetLang,
      layout: pref("layout", "side"),
      skipReferences: pref("skipReferences", true),
      translateGrid: pref("translateGrid", false),
      autoTerms: pref("autoGlossary", true),
      concurrency: isCli ? Math.min(2, Number(pref("concurrency", 3)) || 1) : Number(pref("concurrency", 3)) || 3,
      maxChars: isCli ? 6000 : 3500, // agy 每次啟動有固定開銷，批次大一點比較划算
      pageRange: pr ? [Number(pr[1]), Number(pr[2])] : null,
      sleep,
      onStatus: (t, p) => ui.set(t, p),
    });

    const base = (att.attachmentFilename || "paper.pdf").replace(/\.pdf$/i, "");
    const layout = pref("layout", "side");
    const suffix = layout === "mono" ? "譯文" : "雙語";
    const fileName = `${base} - ${suffix}.pdf`.replace(/[\\/:*?"<>|]/g, "_");
    const tmp = PathUtils.join(Zotero.getTempDirectory().path, `zbp-${Date.now()}-${fileName}`);
    await IOUtils.write(tmp, result.bytes);
    const parentItemID = att.parentItemID || undefined;
    const newAtt = await Zotero.Attachments.importFromFile({
      file: tmp,
      parentItemID,
      libraryID: parentItemID ? undefined : att.libraryID,
      title: `${suffix}對照 (${provider.name})`,
      fileBaseName: fileName.replace(/\.pdf$/, ""),
    });
    ownOutputIDs.add(newAtt.id);
    try { await IOUtils.remove(tmp); } catch (e) { /* ignore */ }
    if (result.autoTerms?.text && typeof Zotero.debug === "function") Zotero.debug("[雙語翻譯] 自動術語：\n" + result.autoTerms.text);
    const termNote = result.autoTerms?.count ? `，統一 ${result.autoTerms.count} 個術語` : "";
    ui.done(`${short}：${auto ? "自動翻譯" : ""}完成（${result.segments} 段${termNote}）`);
    if (auto ? pref("auto.openAfter", false) : pref("openAfter", true)) Zotero.Reader.open(newAtt.id);
  } catch (e) {
    Zotero.logError(e);
    ui.fail(e.message || e);
  }
}

// 所有翻譯（手動＋自動）排成一列，一次一篇，避免同時打爆額度
let queue = Promise.resolve();
function enqueue(job) {
  const p = queue.then(job, job);
  queue = p.catch(() => {});
  return p;
}

export function run(items, providerName) {
  const list = (items || []).filter(Boolean);
  return Promise.all(list.map((it) => enqueue(() => translateOne(it, providerName))));
}

// ---------- 新增條目時自動翻譯 ----------
const autoSeen = new Set();

async function waitForFile(att, timeoutMs = 5 * 60 * 1000) {
  // 「找到 PDF」下載時，附件條目常常比檔案先出現：等檔案到齊且大小穩定
  const start = Date.now();
  let lastSize = -1;
  while (Date.now() - start < timeoutMs) {
    const path = await att.getFilePathAsync();
    if (path) {
      try {
        const { size } = await IOUtils.stat(path);
        if (size > 0 && size === lastSize) return path;
        lastSize = size;
      } catch (e) { /* 還沒寫完 */ }
    }
    await sleep(3000);
  }
  return null;
}

function addedRecently(item, minutes = 10) {
  try {
    const d = Zotero.Date.sqlToDate(item.dateAdded, true);
    return d && Date.now() - d.getTime() < minutes * 60 * 1000;
  } catch (e) {
    return true;
  }
}

async function hasTranslation(parentID) {
  if (!parentID) return false;
  const parent = Zotero.Items.get(parentID);
  if (!parent) return false;
  return parent.getAttachments().some((id) => {
    const a = Zotero.Items.get(id);
    return a && a !== null && (ownOutputIDs.has(id) || OUTPUT_TITLE_RE.test(a.getField("title") || ""));
  });
}

export async function onItemsAdded(ids) {
  if (!pref("auto.enabled", false)) return;
  const items = Zotero.Items.get(ids).filter(Boolean);
  const pdfs = items.filter((it) =>
    it.isAttachment() && it.isPDFAttachment() && !autoSeen.has(it.id) &&
    !isOwnOutput(it) && addedRecently(it) &&
    it.attachmentLinkMode !== Zotero.Attachments.LINK_MODE_LINKED_URL);
  if (!pdfs.length) return;
  // 一次匯入一大批（例如匯入整個資料夾、同步）時不要自動翻譯，避免一口氣用光額度
  const max = Number(pref("auto.maxBatch", 3)) || 3;
  if (pdfs.length > max) {
    Zotero.debug(`[雙語 PDF] 一次新增 ${pdfs.length} 個 PDF，超過 ${max}，略過自動翻譯`);
    return;
  }
  const provider = pref("auto.provider", "") || undefined; // 空白 = 預設服務
  for (const att of pdfs) {
    autoSeen.add(att.id);
    enqueue(async () => {
      if (await hasTranslation(att.parentItemID)) return;
      const path = await waitForFile(att);
      if (!path) { Zotero.debug(`[雙語 PDF] 等不到 PDF 檔案，略過 ${att.id}`); return; }
      const parent = att.parentItemID ? Zotero.Items.get(att.parentItemID) : att;
      await translateOne(parent, provider, { auto: true, attachment: att });
    });
  }
}

export async function testConnection(providerName) {
  const p = await makeProvider(providerName);
  const out = await p.translateBatch(["Cultured meat is an effective alternative to reduce global climate change."], pref("targetLang", "繁體中文（台灣）"));
  return `${p.name} 連線成功：${out[0]}`;
}

globalThis.ZoteroBilingualPDF = { run, testConnection, listAgyModels, listCodexModels, claudeStatus, onItemsAdded };
