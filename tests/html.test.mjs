// tests/html.test.mjs
// HTML のページが、安全のための決まり（CSP）を守っているかを確かめます（node --test で動きます）。
// CSP があると、HTML の中に直接書いたプログラム（<script>…</script>）・style="…"・onclick="…" などは動きません。
// ここで止まったときは、その部分を assets フォルダの js・css ファイルに移してください。

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, mkdtempSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { tmpdir } from "node:os";

const PAGES = ["index.html", "articles.html", "history.html", "songs.html", "shelf.html", "members.html", "setlist.html", "maker.html", "404.html"];
const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8").replace(/<!--[\s\S]*?-->/g, "");

for (const page of [...PAGES, "closing.html", "moved.html"]) { // closing.html・moved.html は公開しないが、写す元なので同じ決まりを確かめる
  test(`${page}：CSP が書かれている`, () => {
    const m = read(page).match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)">/);
    assert.ok(m, "CSP の <meta> がありません");
    assert.match(m[1], /script-src 'self'( https:\/\/static\.cloudflareinsights\.com)?(;|$)/, "script-src は 'self'（とアクセス集計の Cloudflare）だけにします");
    assert.doesNotMatch(m[1], /unsafe-inline|unsafe-eval/, "unsafe-inline・unsafe-eval は使いません");
  });
  test(`${page}：HTML の中に直接プログラムや style を書いていない`, () => {
    const html = read(page);
    for (const tag of html.match(/<script\b[^>]*>/g) || []) assert.match(tag, /\bsrc="/, `中身を直接書いた <script> があります：${tag}`);
    assert.doesNotMatch(html, /<style\b/, "<style> は assets の css に移してください");
    assert.doesNotMatch(html, /\sstyle="/, "style=\"…\" は assets の css に移してください");
    assert.doesNotMatch(html, /\son[a-z]+="/, "onclick=\"…\" などは assets の js に移してください");
    assert.doesNotMatch(html, /href="javascript:/i, "javascript: のリンクは使いません");
  });
}

test("history.html：検索窓は type=\"search\"・100文字まで・読み上げのラベルつき（RAD LIVE SET LIST と同じ形）", () => {
  const html = read("history.html");
  const input = (html.match(/<input id="histSearch"[^>]*>/) || [])[0];
  assert.ok(input, "#histSearch がありません");
  assert.match(input, /type="search"/);
  assert.match(input, /maxlength="100"/);
  assert.match(html, /<label class="sl-search-box">[\s\S]*?<span class="sl-visually-hidden">[^<]+<\/span>[\s\S]*?<input id="histSearch"/, "読み上げ用のラベルがありません");
});

test("tools/build.sh：すべてのページ（404.html も）をまとめ、読み込む js・css に版の番号を付ける。closing.html・moved.html は公開しない", () => {
  const out = mkdtempSync(join(tmpdir(), "build-"));
  try {
    execFileSync("sh", ["tools/build.sh"], { cwd: new URL("../", import.meta.url), env: { ...process.env, OUT: out, GITHUB_SHA: "abcdef1234567890" }, stdio: "pipe" });
    const built = readdirSync(out).filter((f) => f.endsWith(".html")).sort();
    assert.deepEqual(built, [...PAGES].sort());
    for (const f of built) {
      const html = readFileSync(join(out, f), "utf8");
      for (const m of html.matchAll(/assets\/[\w-]+\.(js|css)(\?v=\w+)?"/g)) assert.equal(m[2], "?v=abcdef12", `${f}：${m[0]} に版の番号がない`);
    }
    // js の中で読み込むほかの js にも、同じ番号が付く（shelf-data.js のようなハイフン入りの名前も）
    for (const f of readdirSync(join(out, "assets")).filter((x) => x.endsWith(".js"))) {
      for (const m of readFileSync(join(out, "assets", f), "utf8").matchAll(/"\.\/[\w-]+\.js(\?v=\w+)?"/g)) assert.equal(m[1], "?v=abcdef12", `assets/${f}：${m[0]} に版の番号がない`);
    }
  } finally { rmSync(out, { recursive: true, force: true }); }
  assert.match(read(".github/workflows/deploy.yml"), /sh tools\/build\.sh/, "GitHub Pages の公開でも同じものを使う");
});

test("ページの一覧（PAGES）が、いちばん上の階層の .html と同じ（足したページがテストから漏れないように。closing.html・moved.html は公開しないので除く）", () => {
  const files = readdirSync(new URL("../", import.meta.url)).filter((f) => f.endsWith(".html") && f !== "closing.html" && f !== "moved.html").sort();
  assert.deepEqual([...PAGES].sort(), files);
});

test("404.html の assets の読み込みは / から始まる（深い住所で開いても表示が崩れない）", () => {
  for (const m of read("404.html").matchAll(/(?:href|src)="([^"#][^"]*assets\/[^"]+)"/g)) assert.match(m[1], /^\//, `404.html の ${m[1]} は "/radwimps-interview-index/assets/…" の形にします`);
});

test("tools/build.sh：MOVED_NOTICE を付けると（GitHub Pages の旧サイトだけ）、すべてのページが「新しいアドレスに移りました」の案内になる", () => {
  const out = mkdtempSync(join(tmpdir(), "build-moved-"));
  try {
    execFileSync("sh", ["tools/build.sh"], { cwd: new URL("../", import.meta.url), env: { ...process.env, OUT: out, GITHUB_SHA: "abcdef1234567890", MOVED_NOTICE: "1" }, stdio: "pipe" });
    const built = readdirSync(out).filter((f) => f.endsWith(".html")).sort();
    assert.deepEqual(built, [...PAGES].sort(), "ページの数と名前は変わらない（古い住所がどれも案内になる）");
    for (const f of built) {
      const html = readFileSync(join(out, f), "utf8");
      assert.match(html, /新しいアドレスに移りました/, `${f} が案内になっていない`);
      assert.match(html, /assets\/moved\.js\?v=abcdef12"/, `${f}：moved.js に版の番号がない`);
      assert.match(html, /<meta name="robots" content="noindex">/, `${f}：古い住所は検索に載せない`);
    }
    for (const m of readFileSync(join(out, "404.html"), "utf8").matchAll(/(?:href|src)="([^"#][^"]*assets\/[^"]+)"/g)) assert.match(m[1], /^\/radwimps-interview-index\/assets\//, `404.html の ${m[1]}`);
  } finally { rmSync(out, { recursive: true, force: true }); }
  // MOVED_NOTICE を付けないとき（Cloudflare）は、ふつうのサイトのまま
  const out2 = mkdtempSync(join(tmpdir(), "build-normal-"));
  try {
    execFileSync("sh", ["tools/build.sh"], { cwd: new URL("../", import.meta.url), env: { ...process.env, OUT: out2, WORKERS_CI: "1", WORKERS_CI_COMMIT_SHA: "abcdef1234567890", MOVED_NOTICE: "" }, stdio: "pipe" });
    for (const f of readdirSync(out2).filter((x) => x.endsWith(".html"))) assert.doesNotMatch(readFileSync(join(out2, f), "utf8"), /新しいアドレスに移りました/, `${f} が案内になってしまっている`);
  } finally { rmSync(out2, { recursive: true, force: true }); }
  assert.match(read(".github/workflows/deploy.yml"), /MOVED_NOTICE: "1"/, "GitHub Pages の公開で案内に切り替える");
});
