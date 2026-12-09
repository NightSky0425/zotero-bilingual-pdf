// 整體流程：讀 PDF → 版面分析 → 翻譯 → 回填 → 輸出雙語 PDF
import { extractLayout, isTranslatable } from "./pdf/extract.js";
import { composeTranslatedPdf } from "./pdf/compose.js";
import { prepareFontBytes } from "./pdf/font.js";
import { translateAll } from "./translate/providers.js";
import { buildAutoGlossary } from "./translate/terms.js";

/**
 * @param {object} p
 *  pdfjsLib, pdfBytes, fontBytes, provider, targetLang, layout, skipReferences,
 *  pageRange: [from,to] (1-based, optional), onStatus(text, pct), sleep, isCancelled
 */
export async function translatePdf(p) {
  const status = p.onStatus || (() => {});
  status("分析版面中…", 2);
  const pages = await extractLayout(p.pdfjsLib, p.pdfBytes, (i, n) => status(`分析版面 ${i}/${n}`, 2 + (i / n) * 8));

  const [from, to] = p.pageRange || [1, pages.length];
  const todo = [];
  // 參考文獻：找到「References」標題的位置，只跳過它「之後」的內容
  // （同頁的左欄結論仍然要翻；雙欄時以欄位判斷）
  const REF_RE = /^(references( and notes)?|bibliography|literature cited|參考文獻)\s*$/i;
  let refAt = null;
  if (p.skipReferences) {
    for (const pg of pages) {
      const hit = pg.blocks.find((b) => REF_RE.test(b.text.trim().replace(/^[\dIVX]+\.?\s+/, "")));
      if (hit) { refAt = { page: pg.index, col: hit.col, y: hit.y1 }; break; }
    }
  }
  const afterRefs = (pg, b) => {
    if (!refAt) return false;
    if (pg.index > refAt.page) return true;
    if (pg.index < refAt.page) return false;
    if (refAt.col === -1 || b.col === -1) return b.y1 <= refAt.y;
    if (b.col > refAt.col) return true;
    return b.col === refAt.col && b.y1 <= refAt.y;
  };
  for (const pg of pages) {
    const inRange = pg.index + 1 >= from && pg.index + 1 <= to;
    for (const b of pg.blocks) {
      if (!inRange || afterRefs(pg, b) || !isTranslatable(b, { translateGrid: p.translateGrid, page: pg })) continue;
      todo.push(b);
    }
  }
  if (!todo.length) throw new Error("找不到可翻譯的文字（可能是掃描檔，需要先 OCR）");

  // 自動統一術語：先把全文常見的專有名詞譯好，加進術語表（使用者自己填的優先）
  let autoTerms = null;
  if (p.autoTerms && p.provider.cfg) {
    status("整理全文術語中…", 9);
    try {
      autoTerms = await buildAutoGlossary(p.provider, todo.map((b) => b.text), p.targetLang, p.provider.cfg.glossary);
      if (autoTerms.count) p.provider.cfg.glossary = [p.provider.cfg.glossary, autoTerms.text].filter(Boolean).join("\n");
    } catch (e) {
      if (p.isCancelled && p.isCancelled()) throw e;
      autoTerms = { text: "", count: 0, error: e.message };
    }
  }

  status(`翻譯中（共 ${todo.length} 段）…`, 10);
  const out = await translateAll(p.provider, todo.map((b) => b.src || b.text), p.targetLang, {
    concurrency: p.concurrency || 3,
    maxChars: p.maxChars || 3500,
    sleep: p.sleep,
    isCancelled: p.isCancelled,
    onProgress: (d, n) => status(`翻譯中 ${d}/${n} 段`, 10 + (d / n) * 80),
  });
  todo.forEach((b, i) => { b.translation = b.grid ? keepNumbers(b.text, out[i]) : out[i]; });

  status("排版輸出 PDF…", 92);
  const font = prepareFontBytes(p.fontBytes, p.targetLang);
  const bytes = await composeTranslatedPdf(p.pdfBytes, pages, font, { layout: p.layout || "side" });
  status("完成", 100);
  return { bytes, segments: todo.length, pages: pages.length, stats: bytes.stats, autoTerms };
}

// 表格／圖表裡的數字（筆數、百分比、版本號）翻譯時偶爾會被模型省略：
// 結尾的數字補回去；中間的數字不見了 → 這格保留原文，確保資料正確
export function keepNumbers(src, tr) {
  if (!tr) return tr;
  const nums = (s) => (s.match(/\d+(?:[.,]\d+)*%?/g) || []);
  const have = nums(tr).join(" ");
  const missing = nums(src).filter((n) => !new RegExp("(^|[^\\d.,])" + n.replace(/[.]/g, "\\.") + "(?![\\d.,])").test(have.replace(/ /g, "  ")));
  if (!missing.length) return tr;
  const tail = (src.match(/(?:\s+\d+(?:[.,]\d+)*%?)+\s*$/) || [""])[0].trim().split(/\s+/).filter(Boolean);
  if (missing.every((n) => tail.includes(n))) return tr.replace(/\s+$/, "") + " " + missing.join(" ");
  return src;
}
