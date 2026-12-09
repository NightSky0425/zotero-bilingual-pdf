import fs from "node:fs";
import * as pdfjsLib from "pdfjs-dist/legacy/build/pdf.mjs";
import { extractLayout } from "../src/pdf/extract.js";
globalThis.__dbgReg = 1;
const all = await extractLayout(pdfjsLib, new Uint8Array(fs.readFileSync(process.argv[2])), (i) => console.log("page", i));
