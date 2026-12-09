// 解析 PDF 內容串流（content stream），把「位於待翻譯區塊內」的文字繪製指令設為隱形。
// 作法：在 Tj/TJ/'/" 前面插入 `3 Tr`（隱形文字模式），之後再恢復原本的 Tr。
// 這樣字距、行距都不受影響，底色、圖片、線條也完整保留。

import {
  PDFName, PDFDict, PDFArray, PDFRawStream, PDFRef, PDFNumber, decodePDFRawStream,
} from "pdf-lib";

const WS = new Set([0x00, 0x09, 0x0a, 0x0c, 0x0d, 0x20]);
const DELIM = new Set([0x28, 0x29, 0x3c, 0x3e, 0x5b, 0x5d, 0x7b, 0x7d, 0x2f, 0x25]);

/** 把內容串流切成「運算子 + 運算元」的列表，保留原始位元組範圍 */
export function tokenizeOps(bytes) {
  const ops = [];
  let i = 0;
  const n = bytes.length;
  let operands = [];
  let opStart = -1;

  const skipWS = () => {
    while (i < n) {
      const c = bytes[i];
      if (WS.has(c)) { i++; continue; }
      if (c === 0x25) { // % 註解
        while (i < n && bytes[i] !== 0x0a && bytes[i] !== 0x0d) i++;
        continue;
      }
      break;
    }
  };

  const readToken = () => {
    const c = bytes[i];
    // 字串 ( ... )
    if (c === 0x28) {
      let depth = 1; const s = i; i++;
      while (i < n && depth > 0) {
        const ch = bytes[i];
        if (ch === 0x5c) { i += 2; continue; }
        if (ch === 0x28) depth++;
        else if (ch === 0x29) depth--;
        i++;
      }
      return { t: "str", s, e: i };
    }
    if (c === 0x3c) {
      if (bytes[i + 1] === 0x3c) { i += 2; return { t: "dictStart" }; }
      const s = i; i++;
      while (i < n && bytes[i] !== 0x3e) i++;
      i++;
      return { t: "hex", s, e: i };
    }
    if (c === 0x3e && bytes[i + 1] === 0x3e) { i += 2; return { t: "dictEnd" }; }
    if (c === 0x5b) { i++; return { t: "arrStart" }; }
    if (c === 0x5d) { i++; return { t: "arrEnd" }; }
    if (c === 0x7b || c === 0x7d) { i++; return { t: "brace" }; }
    if (c === 0x2f) {
      const s = i; i++;
      while (i < n && !WS.has(bytes[i]) && !DELIM.has(bytes[i])) i++;
      return { t: "name", s, e: i, v: latin1(bytes, s + 1, i) };
    }
    // 數字或運算子
    const s = i;
    while (i < n && !WS.has(bytes[i]) && !DELIM.has(bytes[i])) i++;
    if (i === s) { i++; return { t: "junk" }; }
    const word = latin1(bytes, s, i);
    if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(word)) return { t: "num", v: parseFloat(word), s, e: i };
    if (word === "true" || word === "false" || word === "null") return { t: "kw", v: word, s, e: i };
    return { t: "op", v: word, s, e: i };
  };

  let nest = 0; // 陣列/字典巢狀深度
  while (true) {
    skipWS();
    if (i >= n) break;
    const tokStart = i;
    const tok = readToken();
    if (opStart < 0) opStart = tokStart;
    if (tok.t === "arrStart" || tok.t === "dictStart") { nest++; operands.push(tok); continue; }
    if (tok.t === "arrEnd" || tok.t === "dictEnd") { nest = Math.max(0, nest - 1); operands.push(tok); continue; }
    if (tok.t !== "op" || nest > 0) { operands.push(tok); continue; }

    if (tok.v === "BI") {
      // 行內圖片：一路讀到 ID，然後找 EI
      while (i < n) {
        skipWS();
        const t2s = i;
        const t2 = readToken();
        if (t2.t === "op" && t2.v === "ID") {
          i++; // ID 後面的單一空白
          // 找 EI：前面是空白、後面是空白或結尾
          let j = i;
          while (j < n - 1) {
            if (bytes[j] === 0x45 && bytes[j + 1] === 0x49 && WS.has(bytes[j - 1]) &&
                (j + 2 >= n || WS.has(bytes[j + 2]) || DELIM.has(bytes[j + 2]))) break;
            j++;
          }
          i = Math.min(n, j + 2);
          break;
        }
        if (i <= t2s) i++;
      }
      ops.push({ op: "BI", operands: [], s: opStart, e: i });
    } else {
      ops.push({ op: tok.v, operands, s: opStart, e: tok.e });
    }
    operands = [];
    opStart = -1;
  }
  return ops;
}

function latin1(bytes, s, e) {
  let out = "";
  for (let k = s; k < e; k++) out += String.fromCharCode(bytes[k]);
  return out;
}

const mul = (m1, m2) => [
  m1[0] * m2[0] + m1[1] * m2[2],
  m1[0] * m2[1] + m1[1] * m2[3],
  m1[2] * m2[0] + m1[3] * m2[2],
  m1[2] * m2[1] + m1[3] * m2[3],
  m1[4] * m2[0] + m1[5] * m2[2] + m2[4],
  m1[4] * m2[1] + m1[5] * m2[3] + m2[5],
];
const apply = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
const ID = [1, 0, 0, 1, 0, 0];

const TEXT_SHOW = new Set(["Tj", "TJ", "'", '"']);

/**
 * 處理一段內容串流。
 * @param {Uint8Array} bytes 解壓後的內容
 * @param {(x:number,y:number)=>boolean} shouldHide 給定文字原點（頁面座標）是否要隱藏
 * @param {object} ctx { ctm, formHandler(name, ctm) => newName|null }
 * @returns {{bytes: Uint8Array, hidden: number, changed: boolean}}
 */
export function processContent(bytes, shouldHide, ctx) {
  const ops = tokenizeOps(bytes);
  const enc = new TextEncoder();
  const pieces = [];
  let last = 0;
  let hidden = 0;
  let changed = false;

  let gs = { ctm: ctx.ctm || ID, Tr: 0, TL: 0, Ts: 0, fill: [0, 0, 0] };
  const stack = [];
  let tm = ID, tlm = ID;

  const num = (t) => (t && t.t === "num" ? t.v : 0);

  for (const o of ops) {
    const a = o.operands;
    switch (o.op) {
      case "q": stack.push({ ...gs }); break;
      case "Q": if (stack.length) gs = stack.pop(); break;
      case "cm": if (a.length >= 6) gs.ctm = mul(a.slice(-6).map(num), gs.ctm); break;
      case "BT": tm = ID; tlm = ID; break;
      case "Tm": if (a.length >= 6) { tm = tlm = a.slice(-6).map(num); } break;
      case "Td": if (a.length >= 2) { tlm = mul([1, 0, 0, 1, num(a[a.length - 2]), num(a[a.length - 1])], tlm); tm = tlm; } break;
      case "TD": if (a.length >= 2) { gs.TL = -num(a[a.length - 1]); tlm = mul([1, 0, 0, 1, num(a[a.length - 2]), num(a[a.length - 1])], tlm); tm = tlm; } break;
      case "T*": tlm = mul([1, 0, 0, 1, 0, -gs.TL], tlm); tm = tlm; break;
      case "TL": gs.TL = num(a[a.length - 1]); break;
      case "Ts": gs.Ts = num(a[a.length - 1]); break;
      case "Tr": gs.Tr = num(a[a.length - 1]); break;
      case "Tf": gs.fs = num(a[a.length - 1]); break;
      // 填色（文字顏色）：灰階 g、RGB rg、CMYK k、以及 sc/scn 依數字個數推斷
      case "g": gs.fill = [num(a[0]), num(a[0]), num(a[0])]; break;
      case "rg": if (a.length >= 3) gs.fill = a.slice(-3).map(num); break;
      case "k": if (a.length >= 4) gs.fill = cmyk(a.slice(-4).map(num)); break;
      case "sc": case "scn": {
        const ns = a.filter((t) => t.t === "num").map((t) => t.v);
        if (ns.length === 1) gs.fill = [ns[0], ns[0], ns[0]];
        else if (ns.length === 3) gs.fill = ns;
        else if (ns.length === 4) gs.fill = cmyk(ns);
        break;
      }
      case "Do": {
        if (ctx.formHandler && a.length && a[a.length - 1].t === "name") {
          const newName = ctx.formHandler(a[a.length - 1].v, gs.ctm);
          if (newName) {
            pieces.push(bytes.subarray(last, o.s));
            pieces.push(enc.encode(`/${newName} Do`));
            last = o.e;
            changed = true;
          }
        }
        break;
      }
      default: break;
    }
    if (TEXT_SHOW.has(o.op)) {
      if (o.op === "'" || o.op === '"') { tlm = mul([1, 0, 0, 1, 0, -gs.TL], tlm); tm = tlm; }
      const M = mul(tm, gs.ctm);
      const [x, y] = apply(M, 0, gs.Ts);
      // 粗估這段文字的結尾位置（每個字約 0.5 em；TJ 裡的數字是字距調整）
      const fs = gs.fs || 10;
      let w = 0;
      for (const t of a) {
        if (t.t === "str") w += Math.max(0, t.e - t.s - 2) * 0.5 * fs;
        else if (t.t === "hex") w += Math.max(0, (t.e - t.s - 2) / 2) * 0.5 * fs;
        else if (t.t === "num" && o.op === "TJ") w -= (t.v / 1000) * fs;
      }
      const [xEnd] = apply(M, w, gs.Ts);
      const hit = gs.Tr !== 3 ? shouldHide(x, y, xEnd) : -1;
      if (hit >= 0 && ctx.onHide) ctx.onHide(hit, gs.fill);
      if (hit >= 0) {
        // ' 與 " 會換行：先補上 T*，讓狀態一致
        pieces.push(bytes.subarray(last, o.s));
        pieces.push(enc.encode(" 3 Tr "));
        pieces.push(bytes.subarray(o.s, o.e));
        pieces.push(enc.encode(` ${gs.Tr} Tr `));
        last = o.e;
        hidden++;
        changed = true;
      }
    }
  }
  if (!changed) return { bytes, hidden: 0, changed: false };
  pieces.push(bytes.subarray(last));
  let total = 0;
  for (const p of pieces) total += p.length;
  const out = new Uint8Array(total);
  let off = 0;
  for (const p of pieces) { out.set(p, off); off += p.length; }
  return { bytes: out, hidden, changed: true };
}

const cmyk = ([c, m, y, k]) => [(1 - c) * (1 - k), (1 - m) * (1 - k), (1 - y) * (1 - k)];

function decodeStream(context, streamOrRef) {
  const s = streamOrRef instanceof PDFRef ? context.lookup(streamOrRef) : streamOrRef;
  if (s instanceof PDFRawStream) return decodePDFRawStream(s).decode();
  if (s && typeof s.getContents === "function") return s.getContents();
  if (s && typeof s.getUnencodedContents === "function") return s.getUnencodedContents();
  return new Uint8Array();
}

/**
 * 隱藏整頁中落在 rects 內的原文（含頁面內的 Form XObject）。
 * rects: [{x0,y0,x1,y1}]（PDF 使用者空間座標）
 * 回傳隱藏的文字指令數量。
 */
export function hideTextInPage(pdfDoc, page, rects, keepRects = []) {
  const perRect = rects.map(() => ({ count: 0, colors: new Map(), spill: false }));
  if (!rects.length) return { hidden: 0, perRect };
  const context = pdfDoc.context;
  const node = page.node;
  const pad = 1.5;
  // 回傳命中的區塊編號（沒命中 = -1）
  const shouldHide = (x, y, xEnd) => {
    for (let k = 0; k < rects.length; k++) {
      const r = rects[k];
      if (x >= r.x0 - pad && x <= r.x1 + pad && y >= r.y0 - pad && y <= r.y1 + pad) {
        // 同一段文字指令一路延伸到右邊「不翻譯」的格子（例如表格裡描述＋數字寫在同一串）：
        // 整段藏起來會連數字一起消失 → 不藏，改用白底蓋住這一塊
        if (r.grid && xEnd != null && xEnd > r.x1 + 3) {
          for (const kr of keepRects) {
            if (kr.x0 >= r.x1 - 1 && kr.x0 + 4 < xEnd && y >= kr.y0 - pad && y <= kr.y1 + pad) {
              perRect[k].spill = true;
              return -1;
            }
          }
        }
        return k;
      }
    }
    return -1;
  };
  const onHide = (k, fill) => {
    const pr = perRect[k];
    pr.count++;
    const key = fill.map((v) => Math.round(Math.min(1, Math.max(0, v)) * 255)).join(",");
    pr.colors.set(key, (pr.colors.get(key) || 0) + 1);
  };

  // 1) 讀出頁面內容（可能是陣列）
  const contents = node.get(PDFName.of("Contents"));
  const looked = context.lookup(contents);
  let streams = [];
  if (looked instanceof PDFArray) {
    for (let k = 0; k < looked.size(); k++) streams.push(looked.get(k));
  } else if (looked) {
    streams.push(contents);
  }
  const parts = streams.map((s) => decodeStream(context, s));
  let total = 0;
  for (const p of parts) total += p.length + 1;
  const merged = new Uint8Array(total);
  let off = 0;
  for (const p of parts) { merged.set(p, off); off += p.length; merged[off++] = 0x0a; }

  // 2) 準備可修改的 Resources（避免動到其他頁共用的字典）
  const resRaw = node.Resources();
  let resources = resRaw ? resRaw.clone(context) : context.obj({});
  let xobjDict = resources.lookupMaybe(PDFName.of("XObject"), PDFDict);
  if (xobjDict) { xobjDict = xobjDict.clone(context); resources.set(PDFName.of("XObject"), xobjDict); }

  let hiddenTotal = 0;
  let counter = 0;

  const makeFormHandler = (xdict, depth) => (name, ctm) => {
    if (!xdict || depth > 4) return null;
    const ref = xdict.get(PDFName.of(name));
    const form = context.lookup(ref);
    if (!(form instanceof PDFRawStream)) return null;
    const dict = form.dict;
    const sub = dict.lookupMaybe(PDFName.of("Subtype"), PDFName);
    if (!sub || sub.asString() !== "/Form") return null;
    let fm = ID;
    const mArr = dict.lookupMaybe(PDFName.of("Matrix"), PDFArray);
    if (mArr && mArr.size() === 6) {
      fm = [];
      for (let k = 0; k < 6; k++) fm.push(mArr.lookup(k, PDFNumber).asNumber());
    }
    let data;
    try { data = decodePDFRawStream(form).decode(); } catch (e) { return null; }
    // 表單自己的 Resources
    let fres = dict.lookupMaybe(PDFName.of("Resources"), PDFDict);
    let fxdict = null;
    if (fres) {
      fres = fres.clone(context);
      fxdict = fres.lookupMaybe(PDFName.of("XObject"), PDFDict);
      if (fxdict) { fxdict = fxdict.clone(context); fres.set(PDFName.of("XObject"), fxdict); }
    }
    const r = processContent(data, shouldHide, {
      onHide,
      ctm: mul(fm, ctm),
      formHandler: makeFormHandler(fxdict, depth + 1),
    });
    if (!r.changed) return null;
    hiddenTotal += r.hidden;
    const newDict = {};
    for (const [k, v] of dict.entries()) {
      const key = k.asString();
      if (key === "/Filter" || key === "/DecodeParms" || key === "/Length") continue;
      newDict[key.slice(1)] = v;
    }
    if (fres) newDict.Resources = fres;
    const newStream = context.flateStream(r.bytes, newDict);
    const newRef = context.register(newStream);
    const newName = `ZBP${depth}F${counter++}`;
    xdict.set(PDFName.of(newName), newRef);
    return newName;
  };

  const res = processContent(merged, shouldHide, {
    onHide,
    ctm: ID,
    formHandler: makeFormHandler(xobjDict, 1),
  });
  hiddenTotal += res.hidden;
  if (res.changed) {
    const newContent = context.flateStream(res.bytes);
    node.set(PDFName.of("Contents"), context.register(newContent));
    node.set(PDFName.of("Resources"), resources);
  }
  // 每個區塊最常見的文字顏色
  for (const pr of perRect) {
    let best = null, n = 0;
    for (const [k, c] of pr.colors) if (c > n) { n = c; best = k; }
    pr.color = best ? best.split(",").map((v) => Number(v) / 255) : null;
  }
  return { hidden: hiddenTotal, perRect };
}
