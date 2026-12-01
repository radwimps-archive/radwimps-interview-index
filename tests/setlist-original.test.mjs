// オリジナル（自分で作るセトリ）：保存データの読み直し・合計の時間・曲の検索
import { test } from "node:test";
import assert from "node:assert/strict";
import { durationLabel, normalizeStore, totalOf, searchSongs, MAX_ITEMS } from "../assets/setlist-original.js";

test("durationLabel：1時間未満は「分・秒」、1時間からは「時間・分・秒」（分と秒は2けた）", () => {
  assert.equal(durationLabel(0), "0分00秒");
  assert.equal(durationLabel(1260), "21分00秒");
  assert.equal(durationLabel(3725), "1時間02分05秒");
});

test("normalizeStore：壊れた保存データでも落ちず、使える形にそろえる", () => {
  for (const raw of [null, 3, "x", {}, { lists: {} }, { lists: [null, 5, "a"] }]) assert.deepEqual(normalizeStore(raw), { cur: "", lists: [] });
  const r = normalizeStore({ cur: "b2", lists: [
    { id: "a1", name: "わたしのライブ", mode: "name", items: [{ t: "有心論", a: "" }, { t: "" }, null, { t: 5 }, { t: "MAHOROBA", a: "illion" }] },
    { id: "a1", mode: "???", items: "x" },           // id が重なる・知らない名前の形
    { id: 'b"2', name: 123, items: [] }               // 使えない文字の id
  ] });
  assert.equal(r.lists.length, 3);
  assert.deepEqual(r.lists[0].items, [{ t: "有心論", a: "" }, { t: "MAHOROBA", a: "illion" }]);
  assert.equal(r.lists[1].mode, "untitled");
  assert.notEqual(r.lists[1].id, "a1", "重なった id は振り直す");
  assert.match(r.lists[2].id, /^[a-z0-9]+$/);
  assert.equal(r.lists[2].name, "");
  assert.equal(r.cur, "a1", "選んでいたセトリが見つからなければ、いちばん上");
  const many = normalizeStore({ lists: [{ id: "z", items: Array.from({ length: MAX_ITEMS + 5 }, () => ({ t: "DADA" })) }] });
  assert.equal(many.lists[0].items.length, MAX_ITEMS);
});

test("totalOf：長さがわかる曲だけを足し、わからない曲の数を数える", () => {
  const len = { 有心論: 251, DADA: 225 };
  assert.deepEqual(totalOf([{ t: "有心論" }, { t: "夜泣き" }, { t: "DADA" }], (it) => len[it.t] || 0), { sec: 476, unknown: 1 });
  assert.deepEqual(totalOf([], () => 0), { sec: 0, unknown: 0 });
});

test("searchSongs：ひらがなでも探せ、曲名の頭に合う曲が先。同じ曲（シングルとアルバムの両方の行）は1つだけ", () => {
  const s = (title, yomi, work, k = title) => ({ title, yomi, work, k, hay: [title, yomi, work].join(" ") });
  const list = [s("ラバボー", "らばぼー", "ふたりごと"), s("ふたりごと", "ふたりごと", "ふたりごと"), s("ふたりごと", "ふたりごと", "RADWIMPS 4")];
  assert.deepEqual(searchSongs(list, "ふたりごと").map((x) => x.title), ["ふたりごと", "ラバボー"]);
  assert.deepEqual(searchSongs(list, "らばぼ").map((x) => x.title), ["ラバボー"]);
});
