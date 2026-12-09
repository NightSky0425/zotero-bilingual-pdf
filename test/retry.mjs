import { translateAll, findOutputText } from "../src/translate/providers.js";
const sleep = () => Promise.resolve();
let n = 0;
const flaky = { async translateBatch(s) { n++; if (n === 1) { const e = new Error("HTTP 429"); e.status = 429; throw e; } if (s.length > 3) throw new Error("段落數不符"); return s.map(x => "Z" + x); } };
const out = await translateAll(flaky, Array.from({ length: 10 }, (_, i) => "seg" + i), "zh", { maxItems: 10, sleep });
console.log("retry ok:", out.join(","), "calls", n);
const bad = { async translateBatch() { const e = new Error("HTTP 401：Incorrect API key"); e.status = 401; throw e; } };
try { await translateAll(bad, ["a"], "zh", { sleep }); } catch (e) { console.log("401 stops:", e.message); }
console.log(findOutputText({ output_text: '{"t":["x"]}' }), findOutputText({ steps: [{ type: "model_output", content: [{ type: "text", text: '{"t":["y"]}' }] }] }));
