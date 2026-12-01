// オリジナル（自分で作るセトリ）の合計の時間の書き方
import { test } from "node:test";
import assert from "node:assert/strict";
import { durationLabel } from "../assets/setlist-original.js";

test("durationLabel：1時間未満は「分・秒」、1時間からは「時間・分・秒」（分と秒は2けた）", () => {
  assert.equal(durationLabel(0), "0分00秒");
  assert.equal(durationLabel(1260), "21分00秒");
  assert.equal(durationLabel(3725), "1時間02分05秒");
});
