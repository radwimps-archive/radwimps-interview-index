// assets/setlist-original.js
// 「RAD LIVE SET LIST」の「オリジナル」タブ：自分だけのセットリスト（曲順）を作る。
//   ・上の検索窓（ほかのタブと同じ窓）で曲を探し、曲の右の「＋」を押すと、セトリのいちばん下に足す
//   ・検索窓が空のときは、「おすすめの曲」として、ライブでよく演奏される曲（ランキングの上位）を出す
//   ・ライブ名は、曲を並べ終わってから「名前を付ける」「無題」「名前なし」から選ぶ（曲の一覧の下。選ぶまでは「名前未定」）
//     名前は入力して「決定」（キーボードの完了・Enter でも）を押したときに反映する
//   ・曲は「曲名・長さ」と名義だけを出す（作品名・アルバム名は出さない）
//   ・曲の長さ（data/songs.csv の「長さ」）から、合計の時間を出す。長さがわからない曲は合計に入れず、その数を出す
//   ・いくつでも作れる（「＋ 新しく作る」）。作ったセトリは、見ている人のブラウザの中だけに保存する（サーバーには送らない）
//   ・ほかの端末へは、記事一覧の「保存データの管理」の引き継ぎ用のリンクとファイルで運べる（処理は originals.js）
// 曲は data/songs.csv の全部（illion・野田洋次郎の名義の曲、野田洋次郎の提供曲、劇伴も）から選べる。曲名と名義で覚えるので、楽曲一覧の曲名を変えると、その曲は「楽曲一覧にない曲」になる。
// 同じブラウザでこのページを2つ開いていても消し合わないよう、変えるたびに保存してある最新を読み直してから当て、ほかのタブで変わったら読み直す。

import { parseSongs, lengthLabel } from "./data.js";
import { h as el } from "./ui.js";
import { looseMatchAll, fold } from "./search.js";
import { ORIGINALS_STORE as STORE, MAX_LISTS, MAX_ITEMS, MAX_NAME } from "./originals.js"; // 保存の場所と上限（引き継ぎリンク・バックアップと同じものを使う）

export { MAX_LISTS, MAX_ITEMS, MAX_NAME };
const MAX_HITS = 60, PICKS = 8;
export const NAME_MODES = [
  { value: "name", label: "名前を付ける" },
  { value: "untitled", label: "無題" },
  { value: "none", label: "名前なし" }
];

let box = null;          // #original
let live = null;         // 読み上げ用のお知らせ（ページに1つだけ置いて使い回す）
let catalog = [];        // 楽曲一覧：{ title, artist, work, kind, y, len, yomi, k, hay }
let byKey = new Map();   // 名義|曲名 → 曲
let byTitle = new Map(); // 曲名 → 曲（名義が変わったときの予備）
let pickTitles = () => []; // おすすめの曲名（ランキングの順。setlist.js から受け取る）
let store = { cur: "", lists: [] };
let query = "";
let confirm = "";        // 確かめ中の操作（"remove"：セトリを消す・"clear"：曲をすべて外す）
let notice = "";         // 画面に出しているお知らせ
let nameDraft = null;    // 入力したが、まだ「決定」していないライブ名 { id, value }

const keyOf = (artist, title) => `${fold(artist || "radwimps")}|${fold(title)}`;
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

/* ---------- 保存（このブラウザの中だけ） ---------- */

// 保存してあった中身を、使える形にそろえる（壊れていても落ちないように。id は英小文字と数字だけ・重なったら振り直す）
export function normalizeStore(raw) {
  const lists = [], ids = new Set();
  for (const l of Array.isArray(raw?.lists) ? raw.lists.slice(0, MAX_LISTS) : []) {
    if (!l || typeof l !== "object") continue;
    let id = typeof l.id === "string" && /^[a-z0-9]{1,40}$/.test(l.id) ? l.id : "";
    if (!id || ids.has(id)) do id = uid(); while (ids.has(id));
    ids.add(id);
    lists.push({
      id,
      name: typeof l.name === "string" ? l.name.slice(0, MAX_NAME) : "",
      mode: NAME_MODES.some((m) => m.value === l.mode) ? l.mode : "", // ""：まだ決めていない（セトリができてから決める）
      items: (Array.isArray(l.items) ? l.items : []).slice(0, MAX_ITEMS)
        .filter((x) => x && typeof x.t === "string" && x.t.trim())
        .map((x) => ({ t: x.t.slice(0, 200), a: typeof x.a === "string" ? x.a.slice(0, 40) : "" }))
    });
  }
  return { cur: lists.some((l) => l.id === raw?.cur) ? raw.cur : lists[0]?.id || "", lists };
}
function load() {
  let raw = null;
  try { raw = JSON.parse(localStorage.getItem(STORE)); } catch { raw = null; }
  const keep = store.cur;
  store = normalizeStore(raw);
  if (store.lists.some((l) => l.id === keep)) store.cur = keep; // このタブで選んでいるセトリは、そのまま
}
// 変える：最新を読み直してから当てて、保存する。戻り値：保存できたら true
function change(fn) {
  load();
  fn();
  try { localStorage.setItem(STORE, JSON.stringify({ v: 1, cur: store.cur, lists: store.lists })); return true; } catch { return false; }
}
const current = () => store.lists.find((l) => l.id === store.cur) || null;
function newList() {
  const l = { id: uid(), name: "", mode: "", items: [] };
  store.lists.unshift(l);
  store.lists.length = Math.min(store.lists.length, MAX_LISTS);
  store.cur = l.id;
  return l;
}

/* ---------- 曲と長さ ---------- */

const songOf = (item) => byKey.get(keyOf(item.a, item.t)) || byTitle.get(fold(item.t)) || null;
// 合計：{ sec: 長さがわかる曲の合計の秒, unknown: 長さがわからない曲の数 }
export function totalOf(items, lenOf) {
  let sec = 0, unknown = 0;
  for (const it of items) { const s = lenOf(it); if (s > 0) sec += s; else unknown++; }
  return { sec, unknown };
}
const totalFor = (l) => totalOf(l.items, (it) => songOf(it)?.len || 0);
// 秒 → 「52分30秒」「1時間02分30秒」
export function durationLabel(sec) {
  const hh = Math.floor(sec / 3600), mm = Math.floor((sec % 3600) / 60), ss = sec % 60;
  const p = (n) => String(n).padStart(2, "0");
  return hh ? `${hh}時間${p(mm)}分${p(ss)}秒` : `${mm}分${p(ss)}秒`;
}
// 名義：空欄は RADWIMPS。野田洋次郎がほかのアーティストに提供した曲は「Aimer（野田洋次郎 提供）」のように出す
const artistLabel = (s) => (s?.gift ? `${s.artist}（野田洋次郎 提供）` : s?.artist || "RADWIMPS");
// 見出し。曲が1曲もないときは名前欄も出さないので、見出しも出さない
const listTitle = (l) => (!l.items.length ? "" : l.mode === "name" ? l.name.trim() || "（名前を入れてください）" : l.mode === "untitled" ? "無題" : "");
// 作ったセトリを選ぶ一覧での名前（「名前を付ける」で名前が空のときは「無題」、まだ選んでいないときは「名前未定」）
const pickerName = (l, i) => (l.mode === "none" ? "名前なし" : l.mode === "name" ? l.name.trim() || "無題" : l.mode === "untitled" ? "無題" : "名前未定") + `（${l.items.length}曲）` + (store.lists.length > 1 ? ` #${store.lists.length - i}` : "");

/* ---------- 画面 ---------- */

// 曲の左の四角：曲名の最初の1文字（ジャケットの画像は使わない）。色は曲ごとに決まった6色のどれか
function tile(s) {
  const word = (s?.title || "?").replace(/^[\s「『(（'‘]+/, "");
  let n = 0;
  for (const c of s?.title || "") n = (n * 31 + c.codePointAt(0)) % 6;
  return el("span", { class: `og-tile og-c${n}`, "aria-hidden": "true", text: [...word][0] || "?" });
}
// 1行目：曲名と、そのすぐ右に長さ（わからなければ「長さ不明」）
function songLine(title, s) {
  return el("span", { class: "og-line" }, el("span", { class: "og-name-t", text: title }),
    el("span", { class: "og-len" + (s?.len ? "" : " og-len-none"), text: s?.len ? lengthLabel(s.len) : "長さ不明" }));
}
// 2行目：名義だけ（作品名・アルバム名は出さない）
function songSub(s, extra) {
  return el("span", { class: "og-sub" }, s ? artistLabel(s) : "楽曲一覧にない曲", extra || "");
}

// お知らせ：画面の文字と、読み上げ（ページに1つだけ置いた欄の中身を変える）
let noticeTimer = 0;
function say(text) {
  notice = text;
  paintStatus();
  if (live) { live.textContent = ""; requestAnimationFrame(() => { live.textContent = text; }); }
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => { notice = ""; paintStatus(); }, 5000);
}

function picker() {
  const sel = el("select", { class: "sl-cat-select og-picker", "aria-label": "作ったセトリを選ぶ" },
    ...store.lists.map((l, i) => el("option", { value: l.id, text: pickerName(l, i) })));
  sel.value = store.cur;
  sel.addEventListener("change", () => { const id = sel.value; change(() => { if (store.lists.some((l) => l.id === id)) store.cur = id; }); confirm = ""; render(); box.querySelector(".og-picker")?.focus(); });
  const add = el("button", { type: "button", class: "sl-clear og-new", "data-og": "new", text: "＋ 新しく作る" });
  add.disabled = store.lists.length >= MAX_LISTS;
  return el("div", { class: "og-pickbar" }, store.lists.length ? sel : null, add);
}

function nameBlock(l) {
  const group = el("div", { class: "og-modes" },
    ...NAME_MODES.map((m) => el("label", { class: "og-mode" },
      el("input", { type: "radio", name: "ogMode", value: m.value, checked: l.mode === m.value }), el("span", { text: m.label }))));
  const id = l.id;
  // 入力しただけでは反映しない。「決定」（またはキーボードの完了・Enter）で反映する（運営の希望 2027-01-02）。
  // 決定する前に曲を動かしたりして作り直しても、入力中の名前は消えないよう nameDraft に残す
  const typed = nameDraft && nameDraft.id === id ? nameDraft.value : l.name;
  const input = el("input", { type: "text", class: "og-name", maxlength: String(MAX_NAME), autocomplete: "off", enterkeyhint: "done", placeholder: "例：わたしの RADWIMPS LIVE 2026", "aria-label": "ライブ名", "aria-describedby": "ogNameState", value: typed });
  const ok = el("button", { type: "submit", class: "sl-clear og-name-ok", text: "決定" });
  const state = el("p", { class: "og-name-state", id: "ogNameState" });
  const saved = () => (store.lists.find((y) => y.id === id)?.name || "");
  const paint = (done) => {
    const dirty = input.value !== saved();
    state.textContent = dirty ? "まだ反映していません。「決定」を押すと反映されます。" : done ? "反映しました。" : "";
    state.classList.toggle("og-name-dirty", dirty);
  };
  const form = el("form", { class: "og-nameform", novalidate: true }, el("div", { class: "og-namerow" }, input, ok), state);
  form.hidden = l.mode !== "name";
  paint(false);
  group.addEventListener("change", (e) => {
    const r = e.target.closest("input[type=radio]");
    if (!r) return;
    change(() => { const x = store.lists.find((y) => y.id === id); if (x) x.mode = r.value; });
    form.hidden = r.value !== "name";
    updateHead();
    if (r.value === "name") input.focus();
  });
  input.addEventListener("input", () => {
    nameDraft = { id, value: input.value.slice(0, MAX_NAME) };
    paint(false);
  });
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const name = input.value.slice(0, MAX_NAME).trim();
    const stored = change(() => { const x = store.lists.find((y) => y.id === id); if (x) { x.name = name; x.mode = "name"; } });
    nameDraft = null;
    input.value = name;
    paint(true);
    updateHead();
    input.blur(); // スマホでは、キーボードを閉じて見出しが見えるように
    say((name ? `ライブ名を「${name}」にしました。` : "ライブ名を空にしました。") + (stored ? "" : "このブラウザでは保存できないため、ページを閉じると消えます。"));
  });
  return el("fieldset", { class: "og-namebox", "aria-describedby": "ogNameHint" }, el("legend", { text: "ライブ名" }),
    el("p", { class: "og-hint", id: "ogNameHint", text: "曲を並べ終わったら、名前を付けるかどうかを選んでください。名前は入力して「決定」を押すと反映されます（あとから何度でも変えられます）。" }), group, form);
}
// 名前・曲数・合計・選ぶ一覧の名前だけを書き換える（入力中の欄を作り直さないように）
function updateHead() {
  const l = current();
  if (!l) return;
  const t = box.querySelector(".og-title");
  if (t) { t.textContent = listTitle(l); t.hidden = !listTitle(l); t.classList.toggle("og-untitled", l.mode !== "name" || !l.name.trim()); }
  box.querySelector(".og-sum")?.replaceWith(summary(l));
  const i = store.lists.indexOf(l);
  const sel = box.querySelector(".og-picker");
  const opt = sel && [...sel.options].find((o) => o.value === l.id);
  if (opt) opt.textContent = pickerName(l, i);
}
function summary(l) {
  const { sec, unknown } = totalFor(l);
  const n = l.items.length;
  return el("div", { class: "og-sum" },
    el("p", { class: "og-total" }, el("b", { text: `${n}` }), " 曲", el("span", { class: "og-dot", "aria-hidden": "true", text: "·" }), "合計 ", el("b", { text: durationLabel(sec) })),
    unknown ? el("p", { class: "og-unknown", text: `長さがわからない曲が ${unknown} 曲あります（合計には入っていません）。` }) : null);
}

function itemRow(l, it, i) {
  const s = songOf(it);
  const n = l.items.length;
  const btn = (act, label, text, disabled) => el("button", { type: "button", class: `og-act og-${act}`, "data-og": act, "data-i": String(i), "aria-label": label, disabled: disabled || null, text });
  return el("li", { class: "og-item" },
    el("span", { class: "og-num", "aria-hidden": "true", text: String(i + 1) }),
    el("span", { class: "og-main" }, songLine(it.t, s), songSub(s)),
    el("span", { class: "og-acts" },
      btn("up", `「${it.t}」を1つ上へ（いま ${i + 1} 曲目）`, "↑", i === 0),
      btn("down", `「${it.t}」を1つ下へ（いま ${i + 1} 曲目）`, "↓", i === n - 1),
      btn("del", `「${it.t}」をセトリから外す`, "✕")));
}

// 消す・すべて外すの前の確かめ（文を読み上げられるよう、ボタンの説明として結ぶ）
function confirmBox(kind) {
  const text = kind === "remove" ? "このセトリを消します。消したセトリは、もとに戻せません。" : "このセトリの曲を、すべて外します。外した曲は、もとに戻せません。";
  return el("div", { class: "og-confirm", role: "group", "aria-labelledby": "ogConfirmText" },
    el("p", { id: "ogConfirmText", text }),
    el("div", { class: "og-confirm-btns" },
      el("button", { type: "button", class: "sl-clear", "data-og": "keep", "aria-describedby": "ogConfirmText", text: "やめる" }),
      el("button", { type: "button", class: "sl-clear og-danger", "data-og": kind === "remove" ? "remove" : "clearall", "aria-describedby": "ogConfirmText", text: kind === "remove" ? "消す" : "すべて外す" })));
}

// 画面に出すお知らせ（読み上げは live の欄で。同じ文を2回読まないよう、こちらは読ませない）。
// お知らせがないときは、使い方のひとことを薄く出す（空白のままにしない。消えても下の位置がずれないよう、いつも1行ぶんある）
const HINT = "曲の右の ↑ ↓ で曲順を変え、✕ で外せます。";
const statusLine = () => { const p = el("p", { class: "og-status", "aria-hidden": "true" }); paintStatus(p); return p; };
function paintStatus(p = box?.querySelector(".og-status")) {
  if (!p) return;
  const hint = !notice && (current()?.items.length || 0) > 0;
  p.textContent = notice || (hint ? HINT : "");
  p.classList.toggle("og-status-hint", !notice);
}

function setlistCard(l) {
  const card = el("section", { class: "og-card og-list", "aria-label": "作っているセトリ" });
  const title = el("h3", { class: "og-title" + (l.mode !== "name" || !l.name.trim() ? " og-untitled" : ""), tabindex: "-1", text: listTitle(l) });
  title.hidden = !listTitle(l);
  card.append(title, summary(l), statusLine()); // お知らせは、合計の時間のすぐ下（セトリを見ながら操作しても目に入るように）
  if (!l.items.length) card.append(el("p", { class: "og-empty", tabindex: "-1", text: "まだ曲がありません。上の検索窓で曲を探して、曲の右の「＋」を押すと、ここに足されます。" }));
  else card.append(el("ol", { class: "og-items" }, ...l.items.map((it, i) => itemRow(l, it, i))));
  // ライブ名は、曲を並べ終わってから決める（曲の一覧の下に置く。運営の希望 12/4）
  if (l.items.length) card.append(nameBlock(l));
  const foot = confirm
    ? confirmBox(confirm)
    : [l.items.length ? el("button", { type: "button", class: "sl-clear", "data-og": "askclear", text: "曲をすべて外す" }) : null,
      el("button", { type: "button", class: "sl-clear og-danger", "data-og": "askremove", text: "このセトリを消す" })];
  card.append(el("div", { class: "og-foot" }, ...[foot].flat()));
  return card;
}

// 検索：曲名・読み・作品名・アルバム・名義でゆるく探す。曲名の頭に合う曲を先に
export function searchSongs(list, q) {
  const f = fold(q);
  const seen = new Set(); // 同じ曲がシングルとアルバムの両方の行にあるときは、1つだけ出す
  const found = list.filter((s) => looseMatchAll(s.hay, q) && !seen.has(s.k) && seen.add(s.k));
  const rank = (s) => (fold(s.title).startsWith(f) || fold(s.yomi).startsWith(f) ? 0 : fold(s.title).includes(f) ? 1 : 2);
  return found.map((s, i) => ({ s, i, r: rank(s) })).sort((a, b) => a.r - b.r || a.i - b.i).map((x) => x.s);
}
// おすすめ：ランキングの上位の曲（setlist.js から曲名を受け取り、楽曲一覧の曲にする）
function picks() {
  const out = [], seen = new Set();
  for (const t of pickTitles()) {
    const s = catalog.find((c) => !c.artist && fold(c.title.replace(/\s*[(（]?feat\..*$/i, "")) === fold(t.replace(/\s*[(（]?feat\..*$/i, "")));
    if (s && !seen.has(s.k)) { seen.add(s.k); out.push(s); }
    if (out.length >= PICKS) break;
  }
  return out;
}
function resultsCard(l) {
  const q = query.trim();
  const all = q ? searchSongs(catalog, q) : picks();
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
      el("span", { class: "og-main" }, songLine(s.title, s), songSub(s, c ? el("span", { class: "og-in", text: c > 1 ? `セトリに ${c} 回` : "セトリに入っています" }) : null)),
      el("button", { type: "button", class: "og-add", "data-og": "add", "data-k": k, "aria-label": `「${s.title}」（${artistLabel(s)}）をセトリに追加` }, el("span", { "aria-hidden": "true", text: "＋" })));
  })));
  return card;
}

export function render() {
  if (!box) return;
  const l = current();
  const q = query.trim();
  const intro = el("p", { class: "hist-view sl-view" }, el("b", { text: "オリジナルのセトリ" }),
    el("span", { text: store.lists.length ? `作ったセトリ ${store.lists.length} 件` : "自分だけのセトリを作れます" }));
  const note = el("p", { class: "sl-song-sub og-note", text: "曲を探して「＋」で足すと、自分だけのセットリストが作れます。曲の長さから、合計の時間も出します（長さは配信されている版のもので、ライブでの長さとは違います）。作ったセトリは、このブラウザの中だけに保存されます。" });
  const listPart = l ? setlistCard(l) : el("section", { class: "og-card og-list" }, statusLine(), el("p", { class: "og-empty", tabindex: "-1", text: "まだセトリがありません。上の検索窓で曲を探して「＋」を押すと、新しいセトリができます。" }));
  // 検索しているときは、結果をすぐ下に出す（スマホで、検索窓の近くで選べるように）
  box.replaceChildren(intro, note, picker(), ...(q ? [resultsCard(l), listPart] : [listPart, resultsCard(l)]));
}

// 作り直したあと、押したボタン（なければ代わり）にフォーカスを戻し、押した場所が画面の同じ高さに残るようにする
function refocus(selectors, before) {
  const t = selectors.map((s) => s && box.querySelector(s)).find((x) => x && !x.disabled);
  if (!t) return;
  t.focus({ preventScroll: true });
  if (before != null) scrollBy(0, t.getBoundingClientRect().top - before);
  else t.scrollIntoView({ block: "nearest" });
}

function act(b) {
  const what = b.dataset.og;
  const before = b.getBoundingClientRect().top;
  if (what === "add") {
    const s = byKey.get(b.dataset.k);
    if (!s) return;
    let full = false, n = 0, sec = 0;
    const ok = change(() => {
      const l = current() || newList();
      if (l.items.length >= MAX_ITEMS) { full = true; return; }
      l.items.push({ t: s.title, a: s.artist || "" });
      n = l.items.length; sec = totalFor(l).sec;
    });
    confirm = "";
    render();
    say(full ? `1つのセトリに入れられるのは ${MAX_ITEMS} 曲までです。`
      : `「${s.title}」を ${n} 曲目に足しました（合計 ${durationLabel(sec)}）。` + (ok ? "" : "このブラウザでは保存できないため、ページを閉じると消えます。"));
    refocus([`.og-add[data-k="${CSS.escape(b.dataset.k)}"]`], before);
    return;
  }
  if (what === "new") {
    change(() => newList());
    confirm = ""; render();
    say("新しいセトリを作りました。検索窓で曲を探して、＋ で足してください。");
    refocus([".og-picker"], before);
    return;
  }
  const id = store.cur;
  const i = +b.dataset.i;
  const withList = (fn) => change(() => { const l = store.lists.find((x) => x.id === id); if (l) fn(l); });
  if (what === "up" || what === "down") {
    const j = what === "up" ? i - 1 : i + 1;
    let moved = "";
    withList((l) => { if (j < 0 || j >= l.items.length || i >= l.items.length) return; [l.items[i], l.items[j]] = [l.items[j], l.items[i]]; moved = l.items[j].t; });
    render();
    if (moved) say(`「${moved}」を ${j + 1} 曲目にしました。`);
    refocus([`.og-${what}[data-i="${j}"]`, `.og-${what === "up" ? "down" : "up"}[data-i="${j}"]`], before);
  } else if (what === "del") {
    let gone = "", left = 0;
    withList((l) => { const [it] = l.items.splice(i, 1); gone = it?.t || ""; left = l.items.length; });
    render();
    if (gone) say(`「${gone}」を外しました。`);
    refocus([`.og-del[data-i="${Math.min(i, left - 1)}"]`, ".og-empty", ".og-title"], left ? before : null);
  } else if (what === "askclear" || what === "askremove") {
    confirm = what === "askclear" ? "clear" : "remove"; render();
    refocus(['[data-og="keep"]']);
  } else if (what === "keep") {
    const was = confirm; confirm = ""; render();
    refocus([was === "clear" ? '[data-og="askclear"]' : '[data-og="askremove"]']);
  } else if (what === "clearall") {
    withList((l) => { l.items = []; });
    confirm = ""; render(); say("曲をすべて外しました。");
    refocus([".og-empty", ".og-title"]);
  } else if (what === "remove") {
    change(() => { store.lists = store.lists.filter((x) => x.id !== id); store.cur = store.lists[0]?.id || ""; });
    confirm = ""; render(); say("セトリを消しました。");
    refocus([".og-new"]);
  }
}

/* ---------- setlist.js から呼ぶ ---------- */

// 最初に1回：表示する場所と、おすすめの曲名（ランキングの順）を返す関数を受け取る
export function setupOriginal(el0, picksFn) {
  box = el0;
  if (picksFn) pickTitles = picksFn;
  // 最初に1回、そろえた形で保存し直す（id を振り直したときに、次に読み直すたび別の id にならないように）
  let raw = null;
  try { raw = localStorage.getItem(STORE); } catch { raw = null; }
  if (raw) change(() => {}); else load();
  live = el("p", { class: "sl-visually-hidden", role: "status", "aria-live": "polite" });
  document.body.append(live);
  box.addEventListener("click", (e) => { const b = e.target.closest("[data-og]"); if (b && box.contains(b)) act(b); });
  // ほかのタブ・ウィンドウでセトリが変わったら、読み直す（名前を入力している最中は、見出しなどだけ書き換える）
  addEventListener("storage", (e) => {
    if (e.key !== STORE && e.key !== null) return;
    load();
    if (box.hidden) return;
    // 入力中でも、曲の数が変わったら（一覧・名前欄が合わなくなるので）作り直す
    const shown = box.querySelectorAll(".og-items > li").length;
    if (box.contains(document.activeElement) && document.activeElement.matches(".og-name") && shown === (current()?.items.length || 0)) updateHead();
    else render();
  });
}
// 楽曲一覧（data/songs.csv）の中身を受け取る。戻り値：曲があれば true
export function setOriginalSongs(text) {
  const { songs } = parseSongs(text);
  catalog = songs.map((s) => ({ ...s, k: keyOf(s.artist, s.title),
    hay: [s.title, s.yomi, s.work, s.album, s.artist || "RADWIMPS", s.gift ? "野田洋次郎 提供曲" : "", s.tieup].filter(Boolean).join(" ") }));
  byKey = new Map(); byTitle = new Map();
  for (const s of catalog) {
    if (!byKey.has(s.k)) byKey.set(s.k, s);
    if (!byTitle.has(fold(s.title))) byTitle.set(fold(s.title), s);
  }
  return catalog.length > 0;
}
export function setOriginalQuery(q) { query = String(q || "").slice(0, 100); }
