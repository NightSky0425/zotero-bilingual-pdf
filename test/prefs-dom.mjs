import { JSDOM } from "jsdom";
import fs from "node:fs";
const dom = new JSDOM("<!DOCTYPE html><html><body><div id='pane-host'></div></body></html>", { runScripts: "outside-only" });
const w = dom.window;
const prefs = { "extensions.zotero-bilingual-pdf.openai.mode": "cli", "extensions.zotero-bilingual-pdf.antigravity.mode": "cli" };
w.Zotero = {
  Prefs: { get: (k) => prefs[k], set: (k, v) => (prefs[k] = v) },
  logError: () => {},
  BilingualPDF: { api: () => ({
    testConnection: async (p) => `${p} 連線成功：測試譯文`,
    listCodexModels: async () => "gpt-5.5\ngpt-5.5-mini",
    listAgyModels: async () => "gemini-4-neon",
  }) },
};
w.ChromeUtils = {};
// 1) 先載入腳本（此時設定頁還沒插入）
w.eval(fs.readFileSync("addon/content/preferences.js", "utf8"));
// 2) 再插入設定頁片段（把 XUL 標籤當一般元素）
const x = fs.readFileSync("addon/content/preferences.xhtml", "utf8").replace(/html:/g, "").replace(/<(\w+)([^>]*)\/>/g, "<$1$2></$1>");
w.document.getElementById("pane-host").innerHTML = x;
await new Promise((r) => setTimeout(r, 20));
const $ = (id) => w.document.getElementById(id);
console.log("init: oa-api hidden =", $("zbp-oa-api").hidden, " oa-cli hidden =", $("zbp-oa-cli").hidden);
const fire = (id) => $(id).dispatchEvent(new w.Event("command", { bubbles: true }));
fire("zbp-btn-test-chatgpt");
console.log("立即:", $("zbp-test-result").textContent);
await new Promise((r) => setTimeout(r, 20));
console.log("完成:", $("zbp-test-result").textContent);
fire("zbp-btn-codex-models"); await new Promise((r) => setTimeout(r, 20));
console.log("模型:", JSON.stringify($("zbp-codex-models").textContent));
prefs["extensions.zotero-bilingual-pdf.openai.mode"] = "api";
$("zbp-oa-mode").setAttribute("value", "api");
fire("zbp-oa-mode"); await new Promise((r) => setTimeout(r, 20));
console.log("切到 API: oa-api hidden =", $("zbp-oa-api").hidden, " oa-cli hidden =", $("zbp-oa-cli").hidden);
delete w.Zotero.BilingualPDF;
fire("zbp-btn-test-antigravity"); await new Promise((r) => setTimeout(r, 20));
console.log("未載入:", $("zbp-test-result").textContent);
