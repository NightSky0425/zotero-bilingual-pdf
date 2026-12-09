/* global Zotero, ChromeUtils, document, window, MutationObserver */
// 新版 Zotero / Firefox 會擋掉 XHTML 裡的 oncommand="..." 這種行內事件，
// 所以全部改用 addEventListener，並用「事件委派」綁在整個設定視窗上，
// 不管設定頁何時插入畫面都能接到。
var ZBP_Prefs = window.ZBP_Prefs || {
  PREFIX: "extensions.zotero-bilingual-pdf.",
  bound: false,

  $(id) { return document.getElementById(id); },
  get(k) { return Zotero.Prefs.get(this.PREFIX + k, true); },

  // 讀取畫面上「目前的」值（選單剛改、偏好設定可能還沒寫入）
  current(id, prefKey, def) {
    const el = this.$(id);
    const v = el && (el.value || el.getAttribute("value"));
    return v || this.get(prefKey) || def;
  },

  refresh() {
    const $ = (id) => this.$(id);
    if (!$("zbp-prefs")) return;
    const provider = this.current("zbp-provider", "provider", "chatgpt");
    if ($("zbp-openai")) $("zbp-openai").style.opacity = provider === "chatgpt" ? "1" : "0.65";
    if ($("zbp-antigravity")) $("zbp-antigravity").style.opacity = provider === "antigravity" ? "1" : "0.65";
    if ($("zbp-claude")) $("zbp-claude").style.opacity = provider === "claude" ? "1" : "0.65";

    const om = this.current("zbp-oa-mode", "openai.mode", "cli");
    if ($("zbp-oa-cli")) $("zbp-oa-cli").hidden = om !== "cli";
    if ($("zbp-oa-api")) $("zbp-oa-api").hidden = om === "cli";

    const m = this.current("zbp-ag-mode", "antigravity.mode", "cli");
    if ($("zbp-ag-agent-row")) $("zbp-ag-agent-row").hidden = m !== "agent";
    for (const id of ["zbp-ag-key-row", "zbp-ag-model-row", "zbp-ag-api-note"]) if ($(id)) $(id).hidden = m === "cli";
    if ($("zbp-ag-cli")) $("zbp-ag-cli").hidden = m !== "cli";
  },

  api() {
    if (!Zotero.BilingualPDF) throw new Error("外掛還沒載入完成，請用 ⌘Q 完全結束 Zotero 後再開一次");
    return Zotero.BilingualPDF.api();
  },

  async runInto(outId, waiting, fn) {
    const out = this.$(outId);
    if (!out) return;
    out.textContent = waiting;
    try {
      out.textContent = await fn();
    } catch (e) {
      Zotero.logError(e);
      out.textContent = "失敗：" + (e && e.message ? e.message : e);
    }
  },

  async pickFont() {
    try {
      const { FilePicker } = ChromeUtils.importESModule("chrome://zotero/content/modules/filePicker.mjs");
      const fp = new FilePicker();
      fp.init(window, "選擇中文字型（.ttf / .ttc / .otf）", fp.modeOpen);
      fp.appendFilter("字型", "*.ttf; *.ttc; *.otf; *.otc");
      const rv = await fp.show();
      if (rv === fp.returnOK || rv === fp.returnReplace) {
        Zotero.Prefs.set(this.PREFIX + "fontPath", fp.file, true);
        const input = this.$("zbp-font");
        if (input) input.value = fp.file;
      }
    } catch (e) {
      Zotero.logError(e);
      window.alert("無法開啟檔案選擇器，請直接把字型路徑貼到欄位中。");
    }
  },

  onCommand(e) {
    const t = e.target;
    const id = t && (t.id || (t.closest && t.closest("[id]") && t.closest("[id]").id));
    switch (id) {
      case "zbp-btn-test-chatgpt":
        return this.runInto("zbp-test-result", "測試 ChatGPT 中…（CLI 模式約需 10–60 秒）", () => this.api().testConnection("chatgpt"));
      case "zbp-btn-test-antigravity":
        return this.runInto("zbp-test-result", "測試 Antigravity 中…（CLI 模式約需 10–60 秒）", () => this.api().testConnection("antigravity"));
      case "zbp-btn-test-claude":
        return this.runInto("zbp-test-result", "測試 Claude 中…（約需 10–60 秒）", () => this.api().testConnection("claude"));
      case "zbp-btn-claude-status":
        return this.runInto("zbp-claude-status", "執行 claude auth status 中…", () => this.api().claudeStatus());
      case "zbp-btn-codex-models":
        return this.runInto("zbp-codex-models", "讀取 Codex 模型清單中…", () => this.api().listCodexModels());
      case "zbp-btn-agy-models":
        return this.runInto("zbp-agy-models", "執行 agy models 中…", () => this.api().listAgyModels());
      case "zbp-btn-font":
        return this.pickFont();
      default:
        // 單選、下拉選單變動 → 重新顯示對應欄位（等偏好設定寫入後再讀）
        if (t.closest && t.closest("#zbp-provider, #zbp-oa-mode, #zbp-ag-mode")) setTimeout(() => this.refresh(), 0);
    }
  },

  bind() {
    if (this.bound) return;
    this.bound = true;
    document.addEventListener("command", (e) => {
      if (e.target && e.target.closest && e.target.closest("#zbp-prefs")) this.onCommand(e);
    }, true);
    // 設定頁可能晚一點才插入畫面：出現時就更新一次欄位顯示
    const tryRefresh = () => { if (this.$("zbp-prefs")) { this.refresh(); return true; } return false; };
    if (!tryRefresh()) {
      const mo = new MutationObserver(() => { if (tryRefresh()) mo.disconnect(); });
      mo.observe(document.documentElement, { childList: true, subtree: true });
    }
  },
};
window.ZBP_Prefs = ZBP_Prefs;
ZBP_Prefs.bind();
