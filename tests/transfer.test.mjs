// tests/transfer.test.mjs
// assets/transfer.js（ほかの端末への引き継ぎリンク）のテストです。

import test from "node:test";
import assert from "node:assert/strict";
import { encodeMarks, decodeMarks } from "../assets/transfer.js";

test("引き継ぎ：作った文字を読むと、同じ記録に戻る", async () => {
  const later = ["2026-natalie-noda", "hirose-toyokeizai-961946"], read = ["a", "b", "日本語のid"];
  const code = await encodeMarks({ later, read });
  assert.match(code, /^[zu][A-Za-z0-9_-]+$/, "URL にそのまま使える文字だけ");
  assert.deepEqual(await decodeMarks(code), { later, read, favorites: [], attended: [], originals: [] });
});

test("引き継ぎ：お気に入りも一緒に引き継げる", async () => {
  const later = ["a"], read = ["b"], favorites = ["2026-natalie-noda", "c"];
  assert.deepEqual(await decodeMarks(await encodeMarks({ later, read, favorites })), { later, read, favorites, attended: [], originals: [] });
});

test("引き継ぎ：お気に入りが入る前に作ったリンクも読める", async () => {
  const code = "u" + btoa(JSON.stringify({ v: 1, l: ["x"], r: ["y"] })).replace(/=+$/, "");
  assert.deepEqual(await decodeMarks(code), { later: ["x"], read: ["y"], favorites: [], attended: [], originals: [] });
});

test("引き継ぎ：たくさんあっても短く縮む", async () => {
  const later = Array.from({ length: 60 }, (_, i) => `2025-natalie-noda-interview-${i}`);
  const code = await encodeMarks({ later, read: [] });
  assert.ok(code.length < JSON.stringify(later).length / 2, `縮んでいない：${code.length}`);
});

test("引き継ぎ：壊れた文字は読まない（null）", async () => {
  for (const bad of ["", "x123", "zあ", "z____", "u" + btoa('{"v":2}')]) assert.equal(await decodeMarks(bad), null);
});

test("引き継ぎ：おかしな id は取り除く", async () => {
  const code = "u" + btoa(JSON.stringify({ v: 1, l: ["ok", 5, "", "x".repeat(200), "ok"], r: "no" })).replace(/=+$/, "");
  assert.deepEqual(await decodeMarks(code), { later: ["ok"], read: [], favorites: [], attended: [], originals: [] });
});

test("引き継ぎ：参加した公演も一緒に引き継げる", async () => {
  const later = ["a"], read = [], favorites = ["b"], attended = ["2018-06-20", "2018-06-20#2", "2005", "2011-03"];
  assert.deepEqual(await decodeMarks(await encodeMarks({ later, read, favorites, attended, originals: [] })), { later, read, favorites, attended, originals: [] });
});

test("引き継ぎ：参加した公演だけでもリンクにできる", async () => {
  const attended = ["2023-11-04"];
  assert.deepEqual(await decodeMarks(await encodeMarks({ attended })), { later: [], read: [], favorites: [], attended, originals: [] });
});

test("引き継ぎ：参加した公演が入る前に作ったリンク（お気に入りあり）も読める", async () => {
  const code = "u" + btoa(JSON.stringify({ v: 1, l: ["x"], r: [], f: ["y"] })).replace(/=+$/, "");
  assert.deepEqual(await decodeMarks(code), { later: ["x"], read: [], favorites: ["y"], attended: [], originals: [] });
});

test("引き継ぎ：参加した公演の、形のおかしい名前は取り除く", async () => {
  const code = "u" + Buffer.from(JSON.stringify({ v: 1, l: [], r: [], a: ["2018-06-20", "2018-06-20", "記事のid", "2018-6-20", "2018-06-20#123", 2018, "<script>", "2018-06-20#2"] })).toString("base64url");
  assert.deepEqual((await decodeMarks(code)).attended, ["2018-06-20", "2018-06-20#2"]);
});

test("引き継ぎ：新しいリンクも、形の番号は 1 のまま（古い版のサイトで開いても、記事の記録は読み込める）", async () => {
  const code = await encodeMarks({ later: ["a"], attended: ["2018-06-20"] });
  let bytes = Uint8Array.from(atob(code.slice(1).replace(/-/g, "+").replace(/_/g, "/") + "===".slice((code.length + 2) % 4)), (c) => c.charCodeAt(0));
  if (code[0] === "z") bytes = new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).arrayBuffer());
  const data = JSON.parse(new TextDecoder().decode(bytes));
  assert.equal(data.v, 1);
  assert.deepEqual(data.l, ["a"]);
  assert.deepEqual(data.a, ["2018-06-20"]);
});
