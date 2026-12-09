// 從雙語 PDF 取回左半邊的原文頁，重建成原文 PDF（只保留第一個嵌入頁）
import fs from "node:fs";
import { PDFDocument, PDFName, PDFDict, decodePDFRawStream, PDFRawStream, PDFArray } from "pdf-lib";
const [, , inp, out] = process.argv;
const src = await PDFDocument.load(fs.readFileSync(inp));
const dst = await PDFDocument.create();
for (const p of src.getPages()) {
  const xo = p.node.Resources().lookup(PDFName.of("XObject"), PDFDict);
  const names = xo.keys().map((k) => k.asString());
  const c = p.node.Contents();
  const streams = c instanceof PDFArray ? c.asArray().map((r) => src.context.lookup(r)) : [c];
  const text = streams.map((s) => Buffer.from(s instanceof PDFRawStream ? decodePDFRawStream(s).decode() : s.getContents()).toString("latin1")).join("\n");
  if (!globalThis.shown) { console.log(names, text.slice(0, 300)); globalThis.shown = 1; }
  // 第一個 Do（x 平移 0）就是原文頁
  const m = [...text.matchAll(/([\d.\-\s]+)cm\s*(\/[^\s]+)\s+Do/g)];
  const first = m.find((x) => Math.abs(parseFloat(x[1].trim().split(/\s+/)[4])) < 1) || m[0];
  const formRef = xo.get(PDFName.of(first[2].slice(1)));
  const { width, height } = p.getSize();
  const np = dst.addPage([width / 2, height]);
  const copied = dst.context.register(await (async () => { const [o] = await dst.context.constructor ? [null] : [null]; return null; })() || dst.context.obj({}));
  globalThis._pairs = globalThis._pairs || [];
  globalThis._pairs.push({ np, formRef });
}
// 用 copyPages 會帶整頁；改用 PDFObjectCopier 複製表單物件
const { PDFObjectCopier } = await import("pdf-lib");
for (const { np, formRef } of globalThis._pairs) {
  const copier = PDFObjectCopier.for(src.context, dst.context);
  const form = copier.copy(src.context.lookup(formRef));
  const ref = dst.context.register(form);
  np.node.setXObject(PDFName.of("Orig"), ref);
  np.pushOperators(...[]);
  const cs = dst.context.flateStream(new TextEncoder().encode("q /Orig Do Q"));
  np.node.set(PDFName.of("Contents"), dst.context.register(cs));
}
fs.writeFileSync(out, await dst.save());
console.log("wrote", out, dst.getPageCount());
