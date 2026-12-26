// tests/originals.test.mjs
// assets/originals.js（SET LIST の「オリジナル」で作ったセトリを、引き継ぎリンク・バックアップで運ぶ処理）のテストです。

import test from "node:test";
import assert from "node:assert/strict";
import { packOriginals, cleanPacked, mergeOriginals, readOriginals, addOriginals, ORIGINALS_STORE, MAX_LISTS } from "../assets/originals.js";
import { encodeMarks, decodeMarks } from "../assets/transfer.js";
import { normalizeStore } from "../assets/setlist-original.js";

// 保存の中身の例（setlist-original.js が保存する形）
const saved = {
  v: 1, cur: "b2",
  lists: [
    { id: "a1", name: "わたしの RADWIMPS LIVE", mode: "name", items: [{ t: "前前前世", a: "" }, { t: "Hello, world", a: "illion" }] },
    { id: "b2", name: "", mode: "untitled", items: [{ t: "有心論", a: "" }] },
    { id: "c3", name: "", mode: "", items: [] } // 曲がないセトリは運ばない
  ]
};
// localStorage のまね
const fakeStorage = (init = {}) => {
  const m = new Map(Object.entries(init));
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), map: m };
};

test("オリジナル：保存の中身を、短い運ぶ形にする（id・選んでいるセトリ・空のセトリは運ばない）", () => {
  assert.deepEqual(packOriginals(saved), [
    { n: "わたしの RADWIMPS LIVE", m: "name", i: [["前前前世"], ["Hello, world", "illion"]] },
    { n: "", m: "untitled", i: [["有心論"]] }
  ]);
  assert.deepEqual(packOriginals(null), []);
  assert.deepEqual(packOriginals({ lists: "x" }), []);
});

test("オリジナル：引き継ぎリンクに入れて、別の端末で読むと同じセトリに戻る", async () => {
  const originals = packOriginals(saved);
  const back = await decodeMarks(await encodeMarks({ originals }));
  assert.deepEqual(back, { later: [], read: [], favorites: [], attended: [], originals });
});

test("オリジナル：セトリが入る前に作ったリンクも読める（originals は空）", async () => {
  const code = "u" + Buffer.from(JSON.stringify({ v: 1, l: ["x"], r: [], a: ["2018-06-20"] })).toString("base64url");
  assert.deepEqual((await decodeMarks(code)).originals, []);
});

test("オリジナル：運ばれてきた形がおかしくても落ちず、使える分だけ読む", () => {
  const bad = [
    null, "x", { n: "曲なし", i: [] }, { n: 5, m: "hack", i: [["  "], [3], "no", ["夢灯籠", 7], ["x".repeat(300)]] },
    { n: "<b>名前</b>".repeat(20), m: "name", i: [["DARMA GRAND PRIX"]] },
    { n: "<b>名前</b>".repeat(20), m: "name", i: [["DARMA GRAND PRIX"]] } // まったく同じものは1つに
  ];
  const out = cleanPacked(bad);
  assert.equal(out.length, 2);
  assert.deepEqual(out[0], { n: "", m: "", i: [["夢灯籠"], ["x".repeat(200)]] });
  assert.equal(out[1].n.length, 60, "ライブ名は60文字まで");
  assert.equal(out[1].n, "<b>名前</b>".repeat(20).slice(0, 60), "文字はそのまま（画面に出すときは文字として出す）");
  assert.deepEqual(cleanPacked("x"), []);
  const many = cleanPacked(Array.from({ length: 80 }, (_, k) => ({ n: `s${k}`, m: "name", i: [["a"]] })));
  assert.equal(many.length, MAX_LISTS, "50件まで");
  const long = cleanPacked([{ n: "", m: "none", i: Array.from({ length: 150 }, (_, k) => [`曲${k}`]) }]);
  assert.equal(long[0].i.length, 100, "1つのセトリは100曲まで");
});

test("オリジナル：受け取ったセトリは、今あるセトリのうしろに足す（今あるものは変えない・選んでいるセトリもそのまま）", () => {
  const mine = { v: 1, cur: "z9", lists: [{ id: "z9", name: "今ある", mode: "name", items: [{ t: "いいんですか?", a: "" }] }] };
  let n = 0;
  const r = mergeOriginals(mine, packOriginals(saved), () => `new${++n}`);
  assert.equal(r.added, 2);
  assert.equal(r.store.cur, "z9");
  assert.deepEqual(r.store.lists.map((l) => l.id), ["z9", "new1", "new2"]);
  assert.deepEqual(r.store.lists[1], { id: "new1", name: "わたしの RADWIMPS LIVE", mode: "name", items: [{ t: "前前前世", a: "" }, { t: "Hello, world", a: "illion" }] });
  // setlist-original.js が読み直しても、同じ中身のまま
  assert.deepEqual(normalizeStore(r.store), { cur: "z9", lists: r.store.lists });
});

test("オリジナル：同じリンクを2回開いても、同じセトリは二重に足さない", () => {
  const packed = packOriginals(saved);
  const first = mergeOriginals(null, packed);
  assert.equal(first.added, 2);
  assert.equal(first.store.cur, first.store.lists[0].id, "何もなかったときは、足した最初のセトリを選ぶ");
  const second = mergeOriginals(first.store, packed);
  assert.equal(second.added, 0);
  assert.equal(second.same, 2);
  assert.equal(second.store.lists.length, 2);
});

test("オリジナル：50件を超える分は足さず、その数を返す", () => {
  const full = { v: 1, cur: "", lists: Array.from({ length: 49 }, (_, k) => ({ id: `l${k}`, name: `${k}`, mode: "name", items: [{ t: "a", a: "" }] })) };
  const r = mergeOriginals(full, packOriginals(saved));
  assert.equal(r.added, 1);
  assert.equal(r.full, 1);
  assert.equal(r.store.lists.length, 50);
});

test("オリジナル：このブラウザの保存から読み、足して保存する", () => {
  const st = fakeStorage({ [ORIGINALS_STORE]: JSON.stringify(saved) });
  assert.deepEqual(readOriginals(st), packOriginals(saved));
  const other = fakeStorage();
  assert.deepEqual(readOriginals(other), []);
  const r = addOriginals(readOriginals(st), other);
  assert.equal(r.added, 2);
  assert.deepEqual(readOriginals(other), packOriginals(saved), "別の端末に同じセトリができる");
  assert.equal(addOriginals([], other).added, 0, "何もなければ保存し直さない");
  const broken = fakeStorage({ [ORIGINALS_STORE]: "{こわれた" });
  assert.deepEqual(readOriginals(broken), []);
  const cannot = { getItem: () => null, setItem: () => { throw new Error("full"); } };
  assert.deepEqual([addOriginals(packOriginals(saved), cannot).added, addOriginals(packOriginals(saved), cannot).error], [0, true]);
});
