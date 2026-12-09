import { parseAgyOutput } from "../src/translate/providers.js";
const t = (r, n = 1) => { try { return JSON.stringify(parseAgyOutput(r, n)); } catch (e) { return `ERR(${e.status ?? "-"}) ${e.message}`; } };
console.log(t({ stdout: '{"status":"SUCCESS","response":"{\\"t\\":[\\"甲\\"]}"}' }));
console.log(t({ stdout: '{"status":"ERROR","error":"Quota exhausted for model gemini-4-neon"}', exitCode: 1 }));
console.log(t({ stdout: "", stderr: "authentication required", exitCode: 1 }));
console.log(t({ stdout: '{"status":"SUCCESS","structured_output":{"t":["a","b"]}}' }, 1));
