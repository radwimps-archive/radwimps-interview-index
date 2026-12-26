// tests/moved.test.mjs
// 旧サイト（github.io）の「新しいアドレスに移りました」の案内で使う、行き先の住所の決め方を確かめます（node --test で動きます）。

import { test } from "node:test";
import assert from "node:assert/strict";
import { okBase, movedPage, transferPage } from "../assets/moved-url.js";
import { encodeMarks, decodeMarks, PREFIX } from "../assets/transfer.js";
import config from "../assets/config.js";

const BASE = "https://radwimps-archives.com/";

test("config.js の movedTo は新しいアドレス（https:// で始まり / で終わる）", () => {
  assert.equal(config.movedTo, BASE);
  assert.ok(okBase(config.movedTo));
});

test("okBase：正しくない形のアドレスは使わない", () => {
  for (const bad of ["", "http://radwimps-archives.com/", "https://radwimps-archives.com", "javascript:alert(1)//", "https://a/", null]) assert.equal(okBase(bad), false, String(bad));
});

test("movedPage：新しいサイトにもあるページは同じページへ、それ以外はトップへ", () => {
  assert.equal(movedPage("/radwimps-interview-index/history.html", BASE), BASE + "history.html");
  assert.equal(movedPage("/radwimps-interview-index/members.html", BASE), BASE + "members.html");
  assert.equal(movedPage("/radwimps-interview-index/setlist.html", BASE), BASE + "setlist.html");
  assert.equal(movedPage("/radwimps-interview-index/", BASE), BASE);
  assert.equal(movedPage("/radwimps-interview-index/index.html", BASE), BASE);
  assert.equal(movedPage("/radwimps-interview-index/foo/bar", BASE), BASE);
  assert.equal(movedPage("/radwimps-interview-index/maker.html", BASE), BASE);
});

test("引き継ぎ用のリンク：記事一覧のページに #transfer= を付け、新しいサイトでそのまま読める", async () => {
  const marks = { later: ["a1", "b2"], read: ["c3"], favorites: ["d4"], attended: ["2018-06-20", "2023-11-04#2"], originals: [{ n: "わたしのセトリ", m: "name", i: [["前前前世"], ["Hello", "illion"]] }] };
  const url = transferPage(BASE) + PREFIX + await encodeMarks(marks);
  assert.ok(url.startsWith("https://radwimps-archives.com/articles.html#transfer="));
  const back = await decodeMarks(url.slice(url.indexOf(PREFIX) + PREFIX.length));
  assert.deepEqual(back, marks);
});
