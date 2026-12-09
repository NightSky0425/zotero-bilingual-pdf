import { buildAutoGlossary } from "../src/translate/terms.js";
const texts = Array(8).fill("Policy bugs break the scheduler policy. The scheduler runs tasks. Policy bugs matter for the Linux scheduler and the policy bug count.");
const cfg = { glossary: "scheduler = 排程程式", extraPrompt: "保持正式" };
let seenExtra = "";
const prov = { cfg, translateBatch: async (segs) => { seenExtra = cfg.extraPrompt; return segs.map((s) => ({ "policy bug": "策略錯誤", policy: "策略", task: "" }[s.toLowerCase()] ?? s)); } };
const r = await buildAutoGlossary(prov, texts, "繁體中文", cfg.glossary);
console.log(r, "\nextra restored:", cfg.extraPrompt, "\nterm prompt has excerpt:", seenExtra.includes("Paper excerpt"), seenExtra.includes("保持正式"));
const bad = { cfg, translateBatch: async () => { throw new Error("boom"); } };
try { await buildAutoGlossary(bad, texts, "繁體中文", ""); } catch (e) { console.log("throws:", e.message, "extra restored:", cfg.extraPrompt); }
