// 自動統一術語：翻譯前先從全文挑出反覆出現的專有名詞，請 AI 一次譯好，
// 再當成術語表套用到每一批，避免同一個詞在不同頁被翻成不同說法。
import { parseGlossary } from "./providers.js";

const STOP = new Set(`a about above across after again against all almost also although always am among an and another any are as at
be because been before being below between both but by can cannot could did do does doing done down during each either else even
ever every few for from further had has have having he her here hers him his how however i if in into is it its itself just
least less many may might more most much must my neither no nor not now of off often on once one only or other others otherwise
our ours out over own per rather same shall she should since so some such than that the their theirs them themselves then there
these they this those though through thus to too under until up upon us very via was we were what when where whether which while
who whom whose why will with within without would yet you your
able according actually additional already among approach approaches based become becomes best better case cases certain
clear clearly common consider considered contain contains current currently describe described detail details different
directly due e eg et etc example examples fact far fig figure figures first following found further given good great high
higher however i.e ie important including increase increased instead large larger last later like likely little long low lower
main make makes making mean means method methods more most new next number numbers often order other overall paper part
particular possible present presented previous prior provide provides recent related respectively result results same second
section see several show shown shows significant significantly similar simple since small specific still study studies such
table tables take terms third three thus time times total two type types use used uses using usually various way ways well
whole work works yet year years include includes including propose proposes proposed require requires required involve involves exhibited reach expected fulfill article owing largely find finds run runs remain remains enable enables hard cause causes challenge challenges expose exposes observe observes help helps need needs allow allows keep keeps lead leads become provide introduce apply perform achieve support ensure ensures address addresses fail fails`.split(/\s+/));

const singular = (w) => {
  if (w.length > 4 && /ies$/.test(w)) return w.slice(0, -3) + "y";
  if (w.length > 4 && /(ses|xes|ches|shes)$/.test(w)) return w.slice(0, -2);
  if (w.length > 3 && /[^su]s$/.test(w)) return w.slice(0, -1);
  return w;
};

// 歸併詞形用的粗略詞幹：dequeue / dequeued / dequeues、balance / balancing 算同一個詞
const stem = (w) => {
  let s = singular(w.toLowerCase());
  if (s.length > 6 && /ing$/.test(s)) s = s.slice(0, -3);
  else if (s.length > 5 && /ied$/.test(s)) s = s.slice(0, -3) + "y";
  else if (s.length > 5 && /ed$/.test(s)) s = s.slice(0, -2);
  if (s.length > 4 && /e$/.test(s)) s = s.slice(0, -1);
  return s;
};
// 呈現時優先用原形（不是 -ed / -ing / 複數）
const baseLike = (f) => !/(ed|ing|[^su]s)$/i.test(f.split(" ").pop());

/** 從段落文字挑出候選術語（1–3 個字的片語），依出現次數排序 */
export function extractTermCandidates(texts, max = 200) {
  const counts = new Map(); // key(詞幹小寫) → { n, forms: Map(原形 → 次數) }
  // 記一次 n 個字的片語；含停用字、太短或全大寫縮寫時回傳 false（更長的片語也不必再看）
  const count = (ws, n, midSentence = false) => {
    if (ws.some((w) => STOP.has(w.toLowerCase()) || w.length < 3)) return false;
    if (n === 1 && /^[A-Z0-9-]+$/.test(ws[0])) return false;
    const key = ws.map((w, k) => (k === n - 1 ? stem(w) : w.toLowerCase())).join(" ");
    const form = ws.join(" ");
    let e = counts.get(key);
    if (!e) counts.set(key, (e = { n: 0, words: n, capMid: 0, forms: new Map() }));
    e.n++;
    // 句中大寫開頭（Core、Fair、Topology）：多半是元件或產品名稱
    if (midSentence && /^[A-Z][a-z]/.test(ws[0])) e.capMid = (e.capMid || 0) + 1;
    e.forms.set(form, (e.forms.get(form) || 0) + 1);
    return true;
  };
  for (const raw of texts) {
    const text = String(raw).replace(/<[^>]+>/g, "").replace(/\[[\d,\s–-]+\]/g, " ");
    for (const sentence of text.split(/[.,;:!?()"“”\[\]{}]|\s[–—-]\s/)) {
      const toks = sentence.match(/[A-Za-z][A-Za-z-]*[A-Za-z]|[A-Za-z]/g) || [];
      // 連字號複合字（delayed-dequeued）裡的單字也各自計一次，讓 dequeue 這類詞被挑到
      for (const w of toks) if (w.includes("-")) for (const part of w.split("-")) count([part], 1);
      const words = toks;
      for (let i = 0; i < words.length; i++) {
        for (let n = 1; n <= 3 && i + n <= words.length; n++) {
          if (!count(words.slice(i, i + n), n, i > 0)) break;
        }
      }
    }
  }
  const minCount = { 1: 6, 2: 3, 3: 3 };
  let list = [...counts.entries()]
    .filter(([, e]) => e.n >= minCount[e.words])
    // 同一個字常以句中大寫出現（例如元件名稱 Core 和一般字 core 並存）：交給 AI 判斷反而容易把名稱也翻掉，不列入
    .filter(([, e]) => !(e.words === 1 && e.capMid >= Math.max(2, 0.25 * e.n)))
    .map(([key, e]) => {
      // 以最常見的寫法呈現；句首大寫的一般字改回小寫
      const forms = [...e.forms.entries()].sort((a, b) => b[1] - a[1]);
      const form = (forms.find(([f, c]) => baseLike(f) && c >= 0.2 * forms[0][1]) || forms[0])[0];
      return { key, n: e.n, words: e.words, term: /^[A-Z][a-z]+(\s|$)/.test(form) && e.words === 1 ? form.toLowerCase() : form };
    });
  // 被更長片語完全包含、而且幾乎都出現在那個片語裡的短詞，留長的就好
  list = list.filter((a) => !list.some((b) => b.words > a.words && b.n >= 0.8 * a.n && (" " + b.key + " ").includes(" " + a.key + " ")));
  list.sort((a, b) => b.n * b.words ** 1.5 - a.n * a.words ** 1.5);
  return list.slice(0, max).map((x) => x.term);
}

/** 標題＋摘要開頭，給 AI 判斷這篇論文的領域與用語 */
function paperContext(texts) {
  let s = "";
  for (const t of texts) {
    if (s.length > 900) break;
    s += String(t).replace(/<[^>]+>/g, "") + "\n";
  }
  return s.slice(0, 1000);
}

/**
 * 呼叫一次 AI，把候選術語譯好，回傳術語表文字（每行「原文 = 譯文」）。
 * 使用者自己填的術語表優先，重複的詞不會被覆蓋。
 */
export async function buildAutoGlossary(provider, texts, targetLang, userGlossary = "") {
  const have = new Set(parseGlossary(userGlossary).map(([a]) => a.toLowerCase().split(/\s+/).map((w, i, arr) => (i === arr.length - 1 ? stem(w) : w)).join(" ")));
  const terms = extractTermCandidates(texts).filter((t) => !have.has(t.toLowerCase().split(/\s+/).map((w, i, arr) => (i === arr.length - 1 ? stem(w) : w)).join(" ")));
  if (!terms.length || !provider.cfg) return { text: "", count: 0 };
  const cfg = provider.cfg;
  const savedExtra = cfg.extraPrompt;
  cfg.extraPrompt = [
    "This request is NOT a passage: it is a terminology list taken from the paper excerpted below. Each segment is one term (a word or short phrase) as it appears in the paper.",
    `For each term, give the standard ${targetLang} term that a specialist in this paper's field would use, in the sense the paper uses it.`,
    "If a term is an everyday word or phrase that needs no fixed translation, is a name/identifier that should stay in the original form, or is used in this paper in more than one sense (e.g. 'process' as an OS process and as a workflow), return an empty string for it.",
    "Return only the term itself, without explanations or the English in parentheses.",
    "Paper excerpt:\n" + paperContext(texts),
    savedExtra || "",
  ].filter(Boolean).join("\n");
  try {
    const out = await provider.translateBatch(terms, targetLang);
    const lines = [];
    terms.forEach((t, i) => {
      const tr = String(out[i] || "").replace(/<[^>]+>/g, "").trim();
      if (!tr || tr.toLowerCase() === t.toLowerCase() || tr.length > 30 || /[=\n]/.test(tr)) return;
      lines.push(`${t} = ${tr}`);
    });
    return { text: lines.join("\n"), count: lines.length };
  } finally {
    cfg.extraPrompt = savedExtra;
  }
}
