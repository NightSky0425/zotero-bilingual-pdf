import fs from "node:fs";
import * as pdfjsLib from "pdfjs-dist/legacy/build/pdf.mjs";
import { extractLayout, isTranslatable } from "../src/pdf/extract.js";
const [, , file, pages = "1"] = process.argv;
const want = new Set(pages.split(",").map(Number));
const all = await extractLayout(pdfjsLib, new Uint8Array(fs.readFileSync(file)));
for (const pg of all) {
  if (!want.has(pg.index + 1)) continue;
  console.log(`===== page ${pg.index + 1}`);
  for (const b of pg.blocks) {
    const t = isTranslatable(b, { page: pg });
    console.log((t ? "T" : "-") + (b.grid ? "G" : b.code ? "C" : " ") + (b.align === "center" ? "^" : " ") + (b.bold ? "B" : b.italic ? "I" : " "),
      String(b.lineCount).padStart(2), b.size.toFixed(1), `[${b.x0.toFixed(0)}-${b.x1.toFixed(0)},${b.y0.toFixed(0)}-${b.y1.toFixed(0)}]`, (process.env.SRC ? b.src : b.text).slice(0, 95));
  }
}
