// assets/moved.js
// 旧サイト（github.io のアドレス）に出す「新しいアドレスに移りました」の案内ページ（moved.html を写したもの）の動き。
//   1. 新しいサイトの同じページへのリンクを作る（新しいアドレスは config.js の movedTo）
//   2. このブラウザに残っている保存データ（お気に入り・あとで読む・既読・参加した公演・オリジナルのセトリ）の件数を出す
//   3. 保存データがあれば、引き継ぎ用のリンク（しくみは transfer.js。正式版の「ほかの端末に引き継ぐ」と同じ形）を作り、
//      「記録を持って新しいサイトへ」のボタンに付ける。新しいサイトが、追加してよいかを確かめてから読み込む
//   4. うまくいかないとき用に、ファイルにも書き出せるようにする（正式版の「保存データの管理」の書き出しと同じバージョン6の形。正式版で読み込めます）
//   5. フッターが画面に入っているあいだだけ、html に印（footer-in-view）を付ける（iPhone の下の帯の色合わせ。closing.js と同じ）
// 保存データは読むだけで、消したり書き換えたりはしません。引き継ぎ用のリンクの中身（# より後ろ）はサーバーに送られません。

import config from "./config.js";
import { encodeMarks, PREFIX as TRANSFER } from "./transfer.js";
import { okBase, movedPage, transferPage } from "./moved-url.js";
import { readOriginals } from "./originals.js";

const $ = (s) => document.querySelector(s);
const BASE = okBase(config.movedTo) ? config.movedTo : "https://radwimps-archives.com/";

// ---------- 新しいサイトへのリンク ----------
const page = movedPage(location.pathname, BASE);
$("#openBtn").href = page;
$("#newLink").href = BASE;
$("#newLink").textContent = BASE.replace(/^https:\/\//, "").replace(/\/$/, "");
$("#carryBtn").href = page;

// ---------- 保存データ ----------
const read = (key) => { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } };
const keysOf = (o) => (o && typeof o === "object" ? Object.keys(o).filter((k) => o[k] && k.length < 160) : []);
const marks = read("radwimps-interview-index:marks") || {};
const data = {
  app: "radwimps-interview-index", version: 6, exportedAt: "",
  bookmarks: [], favorites: keysOf(marks.fv),
  later: [...new Set([...keysOf(marks.lt), ...keysOf(marks.bm)])], // 以前の「お気に入り（★）」は、あとで読むとして扱う（記事一覧の読み込みと同じ）
  read: keysOf(marks.rd),
  attended: keysOf(read("radwimps-interview-index:attended")).filter((k) => /^\d{4}(-\d{2}){0,2}(#\d{1,2})?$/.test(k)).sort(),
  originals: readOriginals() // SET LIST の「オリジナル」で作ったセトリ（曲が1曲以上あるもの）
};
const counts = `お気に入り ${data.favorites.length} 件・あとで読む ${data.later.length} 件・既読 ${data.read.length} 件・参加した公演 ${data.attended.length} 件・オリジナルのセトリ ${data.originals.length} 件`;
const total = data.favorites.length + data.later.length + data.read.length + data.attended.length + data.originals.length;

$("#dataCount").textContent = total ? `このブラウザには、${counts}が残っています。` : "このブラウザには、保存データはありません。そのまま新しいサイトをご利用ください。";
$("#dataBox").hidden = !total;

if (total) {
  encodeMarks({ later: data.later, read: data.read, favorites: data.favorites, attended: data.attended, originals: data.originals })
    .then((code) => { $("#carryBtn").href = transferPage(BASE) + TRANSFER + code; })
    .catch(() => { $("#dataMsg").textContent = "引き継ぎ用のリンクを作れませんでした。下の「ファイルに書き出す」をお使いください。"; });
}

$("#exportBtn").addEventListener("click", () => {
  const d = new Date();
  data.exportedAt = d.toISOString();
  const name = `radwimps-archive-backup-${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}.json`;
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url; a.download = name;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  $("#dataMsg").textContent = `${counts}をファイルに書き出しました。新しいサイトの「保存データの管理」で読み込んでください。`;
});

// ---------- フッターが画面に入っているあいだだけ、印（footer-in-view）を付ける ----------
const footer = $(".cl-footer");
if (footer && typeof IntersectionObserver === "function") {
  new IntersectionObserver(([e]) => document.documentElement.classList.toggle("footer-in-view", e.isIntersecting)).observe(footer);
}
