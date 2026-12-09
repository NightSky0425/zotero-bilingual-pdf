// 字型處理：支援 .ttf / .otf，以及 .ttc（字型集合，例如微軟正黑體 msjh.ttc）。
import fontkit from "@pdf-lib/fontkit";

export const DEFAULT_FONT_CANDIDATES = {
  win: [
    "C:\\Windows\\Fonts\\msjh.ttc",
    "C:\\Windows\\Fonts\\msjh.ttf",
    "C:\\Windows\\Fonts\\mingliu.ttc",
    "C:\\Windows\\Fonts\\kaiu.ttf",
    "C:\\Windows\\Fonts\\msyh.ttc",
    "C:\\Windows\\Fonts\\simsun.ttc",
  ],
  mac: [
    "/System/Library/Fonts/PingFang.ttc",
    "/System/Library/Fonts/STHeiti Medium.ttc",
    "/System/Library/Fonts/Supplemental/Arial Unicode.ttf",
    "/Library/Fonts/Arial Unicode.ttf",
    "/System/Library/Fonts/Hiragino Sans GB.ttc",
  ],
  linux: [
    "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc",
    "/usr/share/fonts/noto-cjk/NotoSansCJK-Regular.ttc",
    "/usr/share/fonts/google-noto-cjk/NotoSansCJK-Regular.ttc",
    "/usr/share/fonts/truetype/wqy/wqy-microhei.ttc",
    "/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc",
  ],
};

const isTTC = (b) => b[0] === 0x74 && b[1] === 0x74 && b[2] === 0x63 && b[3] === 0x66; // 'ttcf'

/** 依目標語言挑選 TTC 內最合適的字型索引 */
export function pickFaceIndex(bytes, targetLang) {
  if (!isTTC(bytes)) return 0;
  let coll;
  try { coll = fontkit.create(bytes); } catch (e) { return 0; }
  const fonts = coll.fonts || [];
  const names = fonts.map((f) => `${f.familyName || ""} ${f.postscriptName || ""}`);
  const lang = (targetLang || "").toLowerCase();
  const prefs = lang.includes("繁") || /tw|hk|hant|traditional/.test(lang)
    ? [/\bTC\b|JhengHei(?! UI)|PingFang TC|MingLiU|Traditional|\bHK\b/i]
    : lang.includes("简") || lang.includes("簡") || /cn|hans|simplified/.test(lang)
      ? [/\bSC\b|YaHei(?! UI)|PingFang SC|SimSun|Simplified/i]
      : lang.includes("日") || /ja/.test(lang) ? [/\bJP\b|Gothic|Hiragino/i]
        : lang.includes("韓") || /ko/.test(lang) ? [/\bKR\b|Gothic/i] : [];
  for (const re of prefs) {
    const idx = names.findIndex((n) => re.test(n) && !/UI\b/.test(n));
    if (idx >= 0) return idx;
  }
  return 0;
}

/** 從 TTC 抽出單一字型，組成獨立的 sfnt（.ttf/.otf） */
export function extractFromTTC(bytes, index = 0) {
  if (!isTTC(bytes)) return bytes;
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const numFonts = dv.getUint32(8);
  if (index >= numFonts) index = 0;
  const off = dv.getUint32(12 + 4 * index);
  const numTables = dv.getUint16(off + 4);
  const tables = [];
  for (let t = 0; t < numTables; t++) {
    const rec = off + 12 + 16 * t;
    tables.push({
      tag: dv.getUint32(rec),
      checksum: dv.getUint32(rec + 4),
      offset: dv.getUint32(rec + 8),
      length: dv.getUint32(rec + 12),
    });
  }
  const headerLen = 12 + 16 * numTables;
  let total = headerLen;
  for (const t of tables) total += (t.length + 3) & ~3;
  const out = new Uint8Array(total);
  const odv = new DataView(out.buffer);
  out.set(bytes.subarray(off, off + 12), 0); // sfntVersion + numTables + searchRange...
  let cursor = headerLen;
  tables.forEach((t, k) => {
    const rec = 12 + 16 * k;
    odv.setUint32(rec, t.tag);
    odv.setUint32(rec + 4, t.checksum);
    odv.setUint32(rec + 8, cursor);
    odv.setUint32(rec + 12, t.length);
    out.set(bytes.subarray(t.offset, t.offset + t.length), cursor);
    cursor += (t.length + 3) & ~3;
  });
  return out;
}

/** 讀取 sfnt 表格標籤，判斷 CFF / 可變字型 */
export function inspectFont(bytes) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = dv.getUint32(0);
  const n = dv.getUint16(4);
  const tags = new Set();
  for (let t = 0; t < n; t++) {
    const v = dv.getUint32(12 + 16 * t);
    tags.add(String.fromCharCode(v >>> 24, (v >>> 16) & 255, (v >>> 8) & 255, v & 255));
  }
  return { isCFF: tag === 0x4f54544f, isVariable: tags.has("fvar"), tags };
}

export function prepareFontBytes(bytes, targetLang) {
  const idx = pickFaceIndex(bytes, targetLang);
  const out = extractFromTTC(bytes, idx);
  const info = inspectFont(out);
  if (info.isVariable) {
    throw new Error("這是「可變字型」（variable font），PDF 內嵌時會缺字。請在設定中改選一般的 .ttf / .ttc 字型（例如微軟正黑體 msjh.ttc）。");
  }
  return out;
}

export { fontkit };
