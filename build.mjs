import * as esbuild from "esbuild";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { execSync } from "node:child_process";

await esbuild.build({
  entryPoints: ["src/zotero.js"],
  bundle: true,
  format: "iife",
  target: "firefox115",
  outfile: "addon/content/zbp.js",
  minify: true,
  legalComments: "none",
  // 不要在 Zotero 主視窗留下 pdfjsLib / pdfjsWorker 這種通用名稱
  define: { "globalThis.pdfjsLib": "__zbpPdfjsLib", "globalThis.pdfjsWorker": "__zbpPdfjsWorker" },
  banner: { js: "var __zbpPdfjsLib, __zbpPdfjsWorker;" },
  external: ["canvas", "path2d", "module", "fs", "url", "zlib", "http", "https"],
  logLevel: "warning",
});

const pkg = JSON.parse(fs.readFileSync("package.json", "utf8"));
const manifest = JSON.parse(fs.readFileSync("addon/manifest.json", "utf8"));

// GitHub 倉庫（owner/repo）：GitHub Actions 會自動提供 GITHUB_REPOSITORY，本機則讀 package.json 的 repository
const repo =
  process.env.GITHUB_REPOSITORY ||
  String(pkg.repository?.url || pkg.repository || "")
    .replace(/^github:/, "")
    .replace(/^.*github\.com[/:]/, "")
    .replace(/\.git$/, "");
if (repo && !repo.includes("NightSky0425")) {
  // Zotero 會定期讀這個網址檢查新版本（由 GitHub Actions 發布時一起上傳）
  manifest.applications.zotero.update_url = `https://github.com/${repo}/releases/latest/download/update.json`;
  manifest.homepage_url = `https://github.com/${repo}`;
}
if (pkg.author) manifest.author = typeof pkg.author === "string" ? pkg.author : pkg.author.name;

// 複製到暫存資料夾再打包，原始的 manifest.json 不會被改到
const stage = fs.mkdtempSync(path.join(os.tmpdir(), "zbp-"));
for (const f of ["bootstrap.js", "prefs.js", "content", "locale"]) {
  fs.cpSync(path.join("addon", f), path.join(stage, f), { recursive: true });
}
fs.writeFileSync(path.join(stage, "manifest.json"), JSON.stringify(manifest, null, 2));

fs.mkdirSync("dist", { recursive: true });
const name = `zotero-bilingual-pdf-${manifest.version}.xpi`;
const xpi = path.resolve("dist", name);
fs.rmSync(xpi, { force: true });
execSync(`zip -qr "${xpi}" manifest.json bootstrap.js prefs.js content locale`, { cwd: stage });
fs.rmSync(stage, { recursive: true, force: true });

// Zotero 自動更新用的 update.json
if (repo && !repo.includes("NightSky0425")) {
  const update = {
    addons: {
      [manifest.applications.zotero.id]: {
        updates: [
          {
            version: manifest.version,
            update_link: `https://github.com/${repo}/releases/download/v${manifest.version}/${name}`,
            applications: { zotero: { strict_min_version: manifest.applications.zotero.strict_min_version } },
          },
        ],
      },
    },
  };
  fs.writeFileSync("dist/update.json", JSON.stringify(update, null, 2));
}

console.log("built", path.relative(".", xpi), (fs.statSync(xpi).size / 1e6).toFixed(2), "MB", repo ? `(${repo})` : "");
