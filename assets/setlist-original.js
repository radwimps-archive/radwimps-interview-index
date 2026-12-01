// assets/setlist-original.js
// 「RAD LIVE SET LIST」の「オリジナル」タブ：自分だけのセットリスト（曲順）を作る。
//   ・上の検索窓（ほかのタブと同じ窓）で曲を探し、曲の右の「＋」を押すと、セトリのいちばん下に足す
//   ・検索窓が空のときは、「おすすめの曲」として、ライブでよく演奏される曲を出す
//   ・ライブ名は「名前を付ける」「無題」「名前なし」から選べる
//   ・曲の長さ（data/songs.csv の「長さ」）から、合計の時間を出す。長さがわからない曲は合計に入れず、その数を出す
//   ・いくつでも作れる（「＋ 新しく作る」）。作ったセトリは、見ている人のブラウザの中だけに保存する（サーバーには送らない）
// 曲は data/songs.csv の全部（illion の曲・劇伴も）から選べる。曲名と名義で覚えるので、楽曲一覧の曲名を変えると、その曲は「楽曲一覧にない曲」になる。

import { parseSongs, lengthLabel } from "./data.js";
import { h as el } from "./ui.js";
import { looseMatchAll, fold } from "./search.js";

const STORE = "radwimps-interview-index:originals";
const MAX_LISTS = 50, MAX_ITEMS = 100, MAX_NAME = 60, MAX_HITS = 60, PICKS = 8;
export const NAME_MODES = [
  { value: "name", label: "名前を付ける" },
  { value: "untitled", label: "無題" },
  { value: "none", label: "名前なし" }
];

let box = null;          // #original
let catalog = [];        // 楽曲一覧：{ title, artist, work, kind, y, len, yomi, k, hay }
let byKey = new Map();   // 名義|曲名 → 曲
let byTitle = new Map(); // 曲名 → 曲（名義が変わったときの予備）
let playsOf = () => 0;   // 曲名 → 演奏した公演の数（おすすめの並びに使う。setlist.js から受け取る）
let store = { cur: "", lists: [] };
let query = "";
let confirmDelete = false;

const keyOf = (artist, title) => `${fold(artist || "radwimps")}|${fold(title)}`;
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

/* ---------- 保存（このブラウザの中だけ） ---------- */

function load() {
  let raw = null;
  try { raw = JSON.parse(localStorage.getItem(STORE)); } catch { raw = null; }
  const lists = Array.isArray(raw?.lists) ? raw.lists : [];
  store.lists = lists.slice(0, MAX_LISTS).filter((l) => l && typeof l === "object").map((l) => ({
    id: typeof l.id === "string" && l.id ? l.id.slice(0, 40) : uid(),
    name: typeof l.name === "string" ? l.name.slice(0, MAX_NAME) : "",
    mode: NAME_MODES.some((m) => m.value === l.mode) ? l.mode : "untitled",
    items: (Array.isArray(l.items) ? l.items : []).slice(0, MAX_ITEMS)
      .filter((x) => x && typeof x.t === "string" && x.t.trim())
      .map((x) => ({ t: x.t.slice(0, 200), a: typeof x.a === "string" ? x.a.slice(0, 40) : "" }))
  }));
  store.cur = store.lists.some((l) => l.id === raw?.cur) ? raw.cur : store.lists[0]?.id || "";
}
function save() {
  try { localStorage.setItem(STORE, JSON.stringify({ v: 1, cur: store.cur, lists: store.lists })); return true; } catch { return false; }
}
const current = () => store.lists.find((l) => l.id === store.cur) || null;
function ensureList() {
  let l = current();
  if (!l) {
    l = { id: uid(), name: "", mode: "untitled", items: [] };
    store.lists.unshift(l);
    store.cur = l.id;
  }
  return l;
}

/* ---------- 曲と長さ ---------- */

const songOf = (item) => byKey.get(keyOf(item.a, item.t)) || byTitle.get(fold(item.t)) || null;
// 合計：{ sec: 長さがわかる曲の合計の秒, known, unknown }
function totalOf(list) {
  let sec = 0, known = 0;
  for (const it of list.items) { const s = songOf(it); if (s?.len) { sec += s.len; known++; } }
  return { sec, known, unknown: list.items.length - known };
}
// 秒 → 「52分30秒」「1時間02分30秒」
export function durationLabel(sec) {
  const hh = Math.floor(sec / 3600), mm = Math.floor((sec % 3600) / 60), ss = sec % 60;
  const p = (n) => String(n).padStart(2, "0");
  return hh ? `${hh}時間${p(mm)}分${p(ss)}秒` : `${mm}分${p(ss)}秒`;
}
const artistLabel = (s) => s?.artist || "RADWIMPS";
const listTitle = (l) => (l.mode === "name" ? l.name.trim() || "（名前を入れてください）" : l.mode === "untitled" ? "無題" : "");
// 作ったセトリを選ぶ一覧での名前
const pickerName = (l, i) => (l.mode === "name" && l.name.trim() ? l.name.trim() : l.mode === "untitled" ? "無題" : "名前なし") + `（${l.items.length}曲）` + (store.lists.length > 1 ? ` #${store.lists.length - i}` : "");

/* ---------- 画面 ---------- */

// 曲の左の四角：作品名の最初の1文字（ジャケットの画像は使わない）。色は作品ごとに決まった6色のどれか
function tile(s) {
  const word = (s?.work || s?.title || "?").replace(/^[\s「『(（]+/, "");
  let n = 0;
  for (const c of s?.work || s?.title || "") n = (n * 31 + c.codePointAt(0)) % 6;
  return el("span", { class: `og-tile og-c${n}`, "aria-hidden": "true", text: [...word][0] || "?" });
}
function songSub(s, extra) {
  const bits = [artistLabel(s), s?.work, s?.len ? lengthLabel(s.len) : "長さ不明"].filter(Boolean);
  return el("span", { class: "og-sub" }, bits.join(" · "), extra || "");
}

let statusTimer = 0;
function say(text) {
  const st = box?.querySelector(".og-status");
  if (!st) return;
  st.textContent = text;
  clearTimeout(statusTimer);
  statusTimer = setTimeout(() => { st.textContent = ""; }, 4000);
}

function picker() {
  const sel = el("select", { class: "sl-cat-select og-picker", "aria-label": "作ったセトリを選ぶ" },
    ...store.lists.map((l, i) => el("option", { value: l.id, text: pickerName(l, i) })));
  sel.value = store.cur;
  sel.addEventListener("change", () => { store.cur = sel.value; confirmDelete = false; save(); render(); box.querySelector(".og-picker")?.focus(); });
  const add = el("button", { type: "button", class: "sl-clear og-new", text: "＋ 新しく作る" });
  add.disabled = store.lists.length >= MAX_LISTS;
  add.addEventListener("click", () => {
    const l = { id: uid(), name: "", mode: "untitled", items: [] };
    store.lists.unshift(l); store.cur = l.id; confirmDelete = false; save(); render();
    say("新しいセトリを作りました。検索窓で曲を探して、＋ で足してください。");
    box.querySelector(".og-picker")?.focus();
  });
  return el("div", { class: "og-pickbar" }, store.lists.length ? sel : null, add);
}

function nameBlock(l) {
  const group = el("div", { class: "og-modes", role: "radiogroup", "aria-label": "ライブ名" },
    ...NAME_MODES.map((m) => el("label", { class: "og-mode" },
      el("input", { type: "radio", name: "ogMode", value: m.value, checked: l.mode === m.value }), el("span", { text: m.label }))));
  const input = el("input", { type: "text", class: "og-name", maxlength: String(MAX_NAME), autocomplete: "off", placeholder: "例：わたしの RADWIMPS LIVE 2026", "aria-label": "ライブ名", value: l.name });
  input.hidden = l.mode !== "name";
  group.addEventListener("change", (e) => {
    const r = e.target.closest("input[type=radio]");
    if (!r) return;
    l.mode = r.value; save();
    input.hidden = l.mode !== "name";
    updateHead(l);
    if (l.mode === "name") input.focus();
  });
  input.addEventListener("input", () => { l.name = input.value.slice(0, MAX_NAME); save(); updateHead(l); });
  return el("fieldset", { class: "og-namebox" }, el("legend", { text: "ライブ名" }), group, input);
}
// 名前・曲数・合計だけを書き換える（入力中の欄を作り直さないように）
function updateHead(l) {
  const t = box.querySelector(".og-title");
  if (t) { t.textContent = listTitle(l); t.hidden = !listTitle(l); t.classList.toggle("og-untitled", l.mode !== "name"); }
  const sum = box.querySelector(".og-sum");
  if (sum) sum.replaceWith(summary(l));
  const opt = box.querySelector(`.og-picker option[value="${l.id}"]`);
  if (opt) opt.textContent = pickerName(l, store.lists.indexOf(l));
}
function summary(l) {
  const { sec, unknown } = totalOf(l);
  const n = l.items.length;
  return el("div", { class: "og-sum" },
    el("p", { class: "og-total" }, el("b", { text: `${n}` }), " 曲", el("span", { class: "og-dot", "aria-hidden": "true", text: "·" }), "合計 ", el("b", { text: n ? durationLabel(sec) : "0分00秒" })),
    unknown ? el("p", { class: "og-unknown", text: `長さがわからない曲が ${unknown} 曲あります（合計には入っていません）。` }) : null);
}

function itemRow(l, it, i) {
  const s = songOf(it);
  const n = l.items.length;
  const btn = (act, label, text, disabled) => el("button", { type: "button", class: `og-act og-${act}`, "data-og": act, "data-i": String(i), "aria-label": label, disabled: disabled || null, text });
  return el("li", { class: "og-item" },
    el("span", { class: "og-num", "aria-hidden": "true", text: String(i + 1) }),
    el("span", { class: "og-main" }, el("span", { class: "og-name-t", text: it.t }), s ? songSub(s) : el("span", { class: "og-sub", text: "楽曲一覧にない曲（長さ不明）" })),
    el("span", { class: "og-acts" },
      btn("up", `「${it.t}」を1つ上へ（いま ${i + 1} 曲目）`, "↑", i === 0),
      btn("down", `「${it.t}」を1つ下へ（いま ${i + 1} 曲目）`, "↓", i === n - 1),
      btn("del", `「${it.t}」をセトリから外す`, "✕")));
}

function setlistCard(l) {
  const card = el("section", { class: "og-card og-list", "aria-label": "作っているセトリ" });
  const title = el("h3", { class: "og-title" + (l.mode !== "name" ? " og-untitled" : ""), text: listTitle(l) });
  title.hidden = !listTitle(l);
  card.append(title, summary(l), nameBlock(l));
  if (!l.items.length) card.append(el("p", { class: "og-empty", text: "まだ曲がありません。上の検索窓で曲を探して、曲の右の「＋」を押すと、ここに足されます。" }));
  else card.append(el("ol", { class: "og-items" }, ...l.items.map((it, i) => itemRow(l, it, i))));
  const del = confirmDelete
    ? el("div", { class: "og-confirm" }, el("p", { text: "このセトリを消します。消したセトリは、もとに戻せません。" }),
      el("div", { class: "og-confirm-btns" },
        el("button", { type: "button", class: "sl-clear", "data-og": "keep", text: "やめる" }),
        el("button", { type: "button", class: "sl-clear og-danger", "data-og": "remove", text: "消す" })))
    : el("button", { type: "button", class: "sl-clear og-danger", "data-og": "ask", text: "このセトリを消す" });
  card.append(el("div", { class: "og-foot" }, l.items.length ? el("button", { type: "button", class: "sl-clear", "data-og": "clear", text: "曲をすべて外す" }) : null, del));
  return card;
}

// 検索：曲名・読み・作品名・アルバム・名義でゆるく探す。曲名の頭に合う曲を先に
function hits(q) {
  const f = fold(q);
  const seen = new Set(); // 同じ曲がシングルとアルバムの両方の行にあるときは、1つだけ出す
  const found = catalog.filter((s) => looseMatchAll(s.hay, q) && !seen.has(s.k) && seen.add(s.k));
  const rank = (s) => (fold(s.title).startsWith(f) || fold(s.yomi).startsWith(f) ? 0 : fold(s.title).includes(f) ? 1 : 2);
  return found.map((s, i) => ({ s, i, r: rank(s) })).sort((a, b) => a.r - b.r || a.i - b.i).map((x) => x.s);
}
// おすすめ：ライブでよく演奏される曲（RADWIMPS の曲で、演奏した公演が多い順）
function picks() {
  const seen = new Set();
  return catalog.filter((s) => !s.artist && playsOf(s.title) > 0)
    .sort((a, b) => playsOf(b.title) - playsOf(a.title) || a.y - b.y)
    .filter((s) => (seen.has(s.k) ? false : seen.add(s.k))).slice(0, PICKS);
}
function resultsCard(l) {
  const q = query.trim();
  const all = q ? hits(q) : picks();
  const shown = all.slice(0, MAX_HITS);
  const inList = new Map();
  for (const it of l?.items || []) { const k = keyOf(it.a, it.t); inList.set(k, (inList.get(k) || 0) + 1); }
  const head = q ? `「${q}」の検索結果（${all.length}曲${all.length > shown.length ? `。はじめの ${shown.length} 曲を表示` : ""}）` : "おすすめの曲";
  const card = el("section", { class: "og-card og-results", "aria-label": q ? "検索結果" : "おすすめの曲" },
    el("h3", { class: "og-results-head", text: head }),
    q ? null : el("p", { class: "og-hint", text: "ライブでよく演奏されている曲です。ほかの曲は、上の検索窓で曲名・作品名から探せます（ひらがなでも探せます）。" }));
  if (!shown.length) { card.append(el("p", { class: "og-empty", text: q ? `「${q}」に合う曲は、見つかりませんでした。ひらがなや、作品名でも探せます。` : "おすすめの曲を読み込めませんでした。上の検索窓で曲を探してください。" })); return card; }
  card.append(el("ul", { class: "og-hits" }, ...shown.map((s) => {
    const k = keyOf(s.artist, s.title), c = inList.get(k) || 0;
    return el("li", { class: "og-hit" }, tile(s),
      el("span", { class: "og-main" }, el("span", { class: "og-name-t", text: s.title }), songSub(s, c ? el("span", { class: "og-in", text: c > 1 ? `セトリに ${c} 回` : "セトリに入っています" }) : null)),
      el("button", { type: "button", class: "og-add", "data-og": "add", "data-k": k, "aria-label": `「${s.title}」（${artistLabel(s)}）をセトリに追加` }, el("span", { "aria-hidden": "true", text: "＋" })));
  })));
  return card;
}

export function render() {
  if (!box) return;
  const l = current();
  const q = query.trim();
  const status = el("p", { class: "og-status", role: "status", "aria-live": "polite" });
  const intro = el("p", { class: "hist-view sl-view" }, el("b", { text: "オリジナルのセトリ" }),
    el("span", { text: store.lists.length ? `作ったセトリ ${store.lists.length} 件` : "自分だけのセトリを作れます" }));
  const note = el("p", { class: "sl-song-sub og-note", text: "曲を探して「＋」で足すと、自分だけのセットリストが作れます。曲の長さから、合計の時間も出します（長さは配信されている版のもので、ライブでの長さとは違います）。作ったセトリは、このブラウザの中だけに保存されます。" });
  const listPart = l ? setlistCard(l) : el("section", { class: "og-card og-list" }, el("p", { class: "og-empty", text: "まだセトリがありません。上の検索窓で曲を探して「＋」を押すと、新しいセトリができます。" }));
  // 検索しているときは、結果をすぐ下に出す（スマホで、検索窓の近くで選べるように）
  box.replaceChildren(intro, note, picker(), status, ...(q ? [resultsCard(l), listPart] : [listPart, resultsCard(l)]));
}

function act(b) {
  const what = b.dataset.og;
  if (what === "add") {
    const s = byKey.get(b.dataset.k);
    if (!s) return;
    const l = ensureList();
    if (l.items.length >= MAX_ITEMS) { say(`1つのセトリに入れられるのは ${MAX_ITEMS} 曲までです。`); return; }
    l.items.push({ t: s.title, a: s.artist || "" });
    const ok = save();
    const { sec } = totalOf(l);
    render();
    say(`「${s.title}」を ${l.items.length} 曲目に足しました（合計 ${durationLabel(sec)}）。` + (ok ? "" : "このブラウザでは保存できないため、ページを閉じると消えます。"));
    box.querySelector(`.og-add[data-k="${CSS.escape(b.dataset.k)}"]`)?.focus({ preventScroll: true });
    return;
  }
  const l = current();
  if (!l) return;
  const i = +b.dataset.i;
  if (what === "up" || what === "down") {
    const j = what === "up" ? i - 1 : i + 1;
    if (j < 0 || j >= l.items.length) return;
    [l.items[i], l.items[j]] = [l.items[j], l.items[i]];
    save(); render();
    say(`「${l.items[j].t}」を ${j + 1} 曲目にしました。`);
    const next = box.querySelector(`.og-${what}[data-i="${j}"]`);
    (next && !next.disabled ? next : box.querySelector(`.og-${what === "up" ? "down" : "up"}[data-i="${j}"]`))?.focus({ preventScroll: true });
  } else if (what === "del") {
    const [it] = l.items.splice(i, 1);
    save(); render();
    say(`「${it.t}」を外しました。`);
    (box.querySelector(`.og-del[data-i="${Math.min(i, l.items.length - 1)}"]`) || box.querySelector(".og-empty"))?.focus?.({ preventScroll: true });
  } else if (what === "clear") {
    l.items = []; save(); render(); say("曲をすべて外しました。");
  } else if (what === "ask" || what === "keep") {
    confirmDelete = what === "ask"; render();
    box.querySelector(what === "ask" ? '[data-og="keep"]' : '[data-og="ask"]')?.focus({ preventScroll: true });
  } else if (what === "remove") {
    store.lists = store.lists.filter((x) => x !== l);
    store.cur = store.lists[0]?.id || "";
    confirmDelete = false; save(); render();
    say("セトリを消しました。");
    box.querySelector(".og-new")?.focus({ preventScroll: true });
  }
}

/* ---------- setlist.js から呼ぶ ---------- */

// 最初に1回：表示する場所と、演奏回数を数える関数を受け取る
export function setupOriginal(el0, plays) {
  box = el0;
  if (plays) playsOf = plays;
  load();
  box.addEventListener("click", (e) => { const b = e.target.closest("[data-og]"); if (b && box.contains(b)) act(b); });
}
// 楽曲一覧（data/songs.csv）の中身を受け取る。戻り値：曲があれば true
export function setOriginalSongs(text) {
  const { songs } = parseSongs(text);
  catalog = songs.map((s) => ({ ...s, k: keyOf(s.artist, s.title),
    hay: [s.title, s.yomi, s.work, s.album, s.artist || "RADWIMPS", s.tieup].filter(Boolean).join(" ") }));
  byKey = new Map(); byTitle = new Map();
  for (const s of catalog) {
    if (!byKey.has(s.k)) byKey.set(s.k, s);
    if (!byTitle.has(fold(s.title))) byTitle.set(fold(s.title), s);
  }
  return catalog.length > 0;
}
export function setOriginalQuery(q) { query = String(q || "").slice(0, 100); }
