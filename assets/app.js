// assets/app.js
// 画面の動きを担当するプログラムです。
//   1. data/articles.csv（記事）と data/releases.csv（年ごとの主なリリース）を読み込む
//   2. 探す入口（人・曲や作品・年代・ライブ）、検索、種類のタブ、「さらに絞り込む」で記事一覧を絞り込む
//   3. 記事をカードで表示する（最初は12件。「続きを表示」を押すと、残りをすべて出す）
//   4. 「お気に入り」「あとで読む」「既読」を、このブラウザに保存する（「保存データの管理」でファイルへの書き出し・読み込み・引き継ぎも。引き継ぎには「参加した公演」も入る）
//   5. 運営管理（URL の末尾に #admin）：記事の追加・修正を GitHub に保存する（中身は assets/admin.js）
// 記事を増やしたり直したりするときは、このファイルではなく data/articles.csv を編集します。
// 絞り込みの状態は URL（例：?person=野田洋次郎&format=all）に入るので、そのままブックマークや共有ができます。

import { norm, hasName } from "./text.js";
import { analyticsOn, DASHBOARD_URL } from "./analytics.js";
import config from "./config.js";
import {
  parseArticles, parseReleases, parseHistory, historyTagIndex, tagsForArticle, tagSearchWords, KIND_ORDER, MEMBERS, MEMBER_ORDER, CATEGORIES, SUPPORT_MEMBERS, WORKS, QUICK_WORKS,
  VIDEO_KIND, RADIO_KIND, LIVE_KIND, INTERVIEW_KIND, OTHERS_KIND, LANG_BADGE, youtubeId, formatOf
} from "./data.js";
import { h, isAdminDevice, setAdminDevice, setupMenu, downloadFile, watchScrollFade, watchStuck } from "./ui.js";
import { encodeMarks, decodeMarks, PREFIX as TRANSFER } from "./transfer.js";
import { readOriginals, addOriginals, cleanPacked, MAX_LISTS as MAX_ORIGINALS } from "./originals.js";
import { attended } from "./attended.js";
// 公開直後は、ほかのページで読み込んだ古い attended.js がキャッシュに残っていることがある（keys・addMany がない）。そのときも小窓は開けるように
const attKeys = () => (typeof attended.keys === "function" ? attended.keys() : []);
const attAdd = (list) => (typeof attended.addMany === "function" ? attended.addMany(list) : 0);
import { feedbackUrl, hasFeedback, usesForm, repoUrl, setupBeta, KIND } from "./feedback.js";

/* ---------- 共通の道具 ---------- */

const STORE_MARKS = "radwimps-interview-index:marks"; // お気に入り・あとで読む・既読の保存場所の名前
const PAGE_SIZE = 12;                                 // 一覧に一度に出す件数

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const reduceMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

// 画面の部品を作る h()、メニュー、管理者モード、ファイルの書き出しは、ほかのページと共通（assets/ui.js）
// HTML に文字を入れるときの安全な書き方（< や " をそのまま入れない）
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

function load(key) { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } }
function save(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* 保存できない環境では何もしない */ } }

// 検索用に文字をそろえる（assets/text.js。「あなたの棚」と同じもの）
// 日付を「2026.10.24」「2026.10」「2026」の形にする
const dotDate = (d) => (d ? d.replaceAll("-", ".") : "");

/* ---------- 状態 ---------- */

// 絞り込みの条件（空欄は「条件なし」）。この名前のまま URL に入ります。
const F_DEFAULT = {
  entry: "",    // 開いている入口：people / works / years / live
  person: "",   // 人の名前
  scope: "",    // 人の記事の範囲：""＝本人が語る記事　any＝本人の取材とその人についての話　about＝ほかの人がこの人について語った記事
  work: "",     // 曲・作品の名前
  year: "",     // 記事が公開された年
  tour: "",     // ライブ名（ツアー・イベント）
  q: "",        // キーワード
  format: "text", // 種類のタブ：text＝記事　video＝動画　radio＝ラジオ　all＝すべて（リリース情報は「すべて」にだけ出る）
  cat: "",      // 内容（カテゴリ）
  media: "",    // 掲載メディア
  lang: "",     // 言語（ja / en / es / other）
  kind: "",     // 資料の種類（「種類」列の値）
  status: "",   // 読書の状態：fav＝お気に入り　later＝あとで読む　unread＝未読　read＝既読
  sort: "new"   // 並び順：new / old / media
};
const F = { ...F_DEFAULT };

const S = {
  items: [],      // 表示する記事（状態が「公開」のもの）
  parsed: null,   // 記事データを読んだ結果（運営管理で、非表示の行や書式の問題を数えるため）
  releases: {},   // 年ごとの主なリリース
  works: [],      // 「曲・作品から探す」に出す作品（記事があるものだけ）
  people: { members: [], support: [], former: [], others: [] },
  page: "list",   // list：記事一覧　admin：運営管理
  lastEntry: "",  // 最後に開いた入口（パネルを閉じても覚えておき、別の入口に切り替えたときに、前の入口で選んだものを外すため）
  limit: PAGE_SIZE,
  marks: cleanMarks(load(STORE_MARKS)),
  admin: isAdminDevice(),
  loaded: false,
  updated: ""     // 記事データの最終更新日
};

function cleanMarks(m) {
  const out = { bm: {}, lt: {}, rd: {}, fv: {} }; // fv：お気に入り（何度でも読み返す）　lt：あとで読む　rd：既読　bm：以前の「お気に入り（★）」
  for (const key of ["bm", "lt", "rd", "fv"]) {
    const src = m && m[key];
    if (src && typeof src === "object") for (const id of Object.keys(src)) if (src[id] && id.length < 160) out[key][id] = 1;
  }
  // 以前の「お気に入り（★）」は、デザインの変更で「あとで読む」にまとめました（今の「お気に入り」は fv で、別のものです）
  for (const id of Object.keys(out.bm)) out.lt[id] = 1;
  out.bm = {};
  return out;
}
const saveMarks = () => save(STORE_MARKS, S.marks);

/* ---------- URL と絞り込みの条件 ---------- */

const VALID = {
  entry: ["", "people", "works", "years", "live"], scope: ["", "any", "about"], format: ["text", "video", "radio", "all"],
  status: ["", "fav", "later", "unread", "read"], sort: ["new", "old", "media"]
};
function readURL() {
  const p = new URLSearchParams(location.search);
  for (const k of Object.keys(F_DEFAULT)) {
    let v = p.has(k) ? String(p.get(k)).slice(0, 200) : F_DEFAULT[k];
    if (k === "format" && v === "release") v = "all"; // 以前の「リリース情報」タブのリンクは「すべて」で開く
    if (VALID[k] && !VALID[k].includes(v)) v = F_DEFAULT[k];
    F[k] = v;
  }
}
function writeURL() {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(F)) if (v && v !== F_DEFAULT[k]) p.set(k, v);
  const qs = p.toString();
  const hash = S.page === "admin" ? location.hash : "";
  try { history.replaceState(null, "", location.pathname + (qs ? "?" + qs : "") + hash); } catch { /* 変えられない環境 */ }
}
function resetFilters() { Object.assign(F, F_DEFAULT); S.limit = PAGE_SIZE; S.lastEntry = ""; }

// 入口ごとの「選んだもの」。別の入口に切り替えたら、前の入口で選んだものは外します（探し方は一度に1つ）。
// 「さらに絞り込む」で選んだ内容・メディア・言語・資料の種類・読書の状態と、検索の言葉はそのまま残ります。
const ENTRY_KEYS = { people: ["person", "scope"], works: ["work"], years: ["year"], live: ["tour"] };
// URL から開いたときなど、どの入口で選んだ状態かを条件から決める
const entryOfState = () => F.entry || (F.tour ? "live" : F.person ? "people" : F.work ? "works" : F.year ? "years" : "");

// 以前のサイトの URL（#later・#videos・#c-○○ など）も、そのまま使えるようにする
// （URL の末尾が「#%E3」のように壊れていても止まらないよう、読めないときはそのままの文字で扱う）
function readHash() {
  const raw = location.hash.replace(/^#/, "");
  let key;
  try { key = decodeURIComponent(raw); } catch { key = raw; }
  if (key === "admin" || key === "admin-add") return { page: "admin", openNew: key === "admin-add" };
  if (key === "later" || key === "favorites") { resetFilters(); F.status = key === "later" ? "later" : "fav"; F.format = "all"; }
  else if (key === "videos") { resetFilters(); F.format = "video"; }
  else if (key.startsWith("c-")) {
    const c = CATEGORIES.find((x) => x.slug === key.slice(2));
    if (c) { resetFilters(); F.cat = c.name; }
  } else if (key === "add") return { page: "list", dialog: "add" };
  else if (key === "mypage") return { page: "list", dialog: "backup" };
  return { page: "list", clear: ["later", "favorites", "videos", "articles"].includes(key) || key.startsWith("c-") };
}

/* ---------- データの読み込み ---------- */

const MEMBER_NAME = Object.fromEntries(MEMBER_ORDER.map((k) => [MEMBERS[k].name, k]));

function prep(it, i) {
  it._i = i;
  it._y = it.date ? it.date.slice(0, 4) : "";
  it._k = it.date ? (it.date + "-00-00").slice(0, 10) : "0000-00-00";
  it._ek = it.eventDate ? (it.eventDate + "-00-00").slice(0, 10) : "";
  const names = it.members.map((k) => [MEMBERS[k].name, MEMBERS[k].romaji, MEMBERS[k].kana].join(" ")).join(" ");
  it._h = norm(["radwimps らっどうぃんぷす", it.title, it.media, names, it.guests.join(" "), it.tags.join(" "), it.categories.join(" "),
    it.note, it.summary, it.kind, it.date, it.eventName, it.venue].join(" "));
  it._w = norm([it.title, it.summary, it.tags.join(" "), it.eventName].join(" "));
  it._tags = new Set(it.tags.map(norm));
  return it;
}

// 記事データ（CSV の文字列）を読んで、表示に使う形にする
function ingest(text) {
  const parsed = parseArticles(text);
  if (parsed.errors.length) console.warn("記事データに書式の問題がある行があります（その行は表示していません）", parsed.errors);
  S.parsed = parsed;
  S.items = parsed.items.filter((it) => it.state === "公開").map(prep);
  buildChoices();
  // メンバー紹介などから ?person=… で開いたとき（タブの指定がなければ）、記事のあるタブに合わせる
  if (!new URLSearchParams(location.search).has("format") && (F.person || F.work || F.year)) fitFormat();
}

async function loadData() {
  try {
    // 年表（data/history.csv）：「RADWIMPSの歩み」の関連リンクでつないだ記事に、その出来事へのリンクを出すため。
    // 記事を先に出し、届いたらカードに足す（8 秒で届かなければあきらめる）
    const hLoad = fetch("data/history.csv", { cache: "no-cache", signal: AbortSignal.timeout ? AbortSignal.timeout(8000) : undefined })
      .then((r) => (r.ok ? r.text() : "")).catch(() => "");
    const [aRes, rRes] = await Promise.all([
      fetch("data/articles.csv", { cache: "no-cache" }),
      fetch("data/releases.csv", { cache: "no-cache" }).catch(() => null)
    ]);
    if (!aRes.ok) throw new Error("articles.csv: HTTP " + aRes.status);
    ingest(await aRes.text());
    if (rRes && rRes.ok) S.releases = parseReleases(await rRes.text()).byYear;
    const lm = aRes.headers.get("Last-Modified");
    const dt = lm ? new Date(lm) : null;
    if (dt && !isNaN(dt)) S.updated = `${dt.getFullYear()}.${String(dt.getMonth() + 1).padStart(2, "0")}.${String(dt.getDate()).padStart(2, "0")}`;
    $("#updated").textContent = S.updated ? `最終更新 ${S.updated} / 手動更新` : "";
    S.loaded = true;
    $("#loading").hidden = true;
    render();
    // 年表は、記事を出したあとで足す（記事より先に届いても、記事を読み込んでからにする）
    hLoad.then((hText) => {
      if (!hText) return;
      try {
        const map = new Map();
        const hEvents = parseHistory(hText).events;
        for (const e of hEvents) for (const l of e.links || []) {
          if (l.type !== "article") continue;
          const list = map.get(l.id) || map.set(l.id, []).get(l.id);
          if (!list.some((x) => x.title === e.title && x.y === e.y)) list.push({ title: e.title, y: e.y });
        }
        S.histByArticle = map;
        addHistoryLines();
        S.histTagIndex = historyTagIndex(hEvents);
        // 検索中なら探し直す（検索窓に入力している最中は、打った文字を戻さないよう、次の入力に任せる）
        if (applyHistTags() && F.q && document.activeElement !== $("#q")) render();
      } catch (err) { console.warn("年表を読めませんでした", err); }
    });
  } catch (e) {
    console.error(e);
    $("#loading").textContent = "記事データを読み込めませんでした。時間をおいて、ページを開き直してください。";
  }
}

/* ---------- 選択肢（入口と「さらに絞り込む」） ---------- */

const ja = (a, b) => a.localeCompare(b, "ja");
function buildChoices() {
  // 人：メンバー・サポートメンバー・脱退したメンバー・そのほか（共演者・監督・音楽仲間など）
  const has = (name) => S.items.some((it) => personMatch(it, name, "any"));
  const guests = new Set();
  for (const it of S.items) for (const g of it.guests) guests.add(g);
  S.people.members = MEMBER_ORDER.filter((k) => MEMBERS[k].group === "member").map((k) => MEMBERS[k].name).filter(has);
  S.people.former = MEMBER_ORDER.filter((k) => MEMBERS[k].group === "former").map((k) => MEMBERS[k].name).filter(has);
  S.people.support = SUPPORT_MEMBERS.filter((n) => guests.has(n));
  S.people.others = [...guests].filter((n) => !SUPPORT_MEMBERS.includes(n) && !MEMBER_NAME[n]).sort(ja);
  // 曲・作品：記事が1つ以上あるものだけ
  const seen = new Set();
  S.works = WORKS.filter((w) => {
    if (seen.has(w.name)) return false;
    seen.add(w.name);
    return S.items.some((it) => workMatch(it, w.name));
  });
}

// options は [値, 表示] の並び。{ label, options: [[値, 表示]…] } を入れると、見出しつきのグループになる（選択肢が多いとき用）
function fillSelect(sel, first, options, value) {
  const opt = ([v, label]) => h("option", { value: v, text: label });
  const flat = options.flatMap((o) => (o.options ? o.options : [o]));
  sel.replaceChildren(h("option", { value: "", text: first }), ...options.map((o) => (o.options ? h("optgroup", { label: o.label }, ...o.options.map(opt)) : opt(o))));
  sel.value = flat.some(([v]) => v === value) ? value : "";
}

const LANG_LABEL = { ja: "日本語", en: "英語", es: "スペイン語", other: "その他の言語" };
const STATUS_LABEL = { fav: "お気に入り", later: "あとで読む", unread: "未読", read: "既読" };
function renderSelects() {
  const present = (fn) => [...new Set(S.items.map(fn).flat().filter(Boolean))];
  const cats = present((it) => it.categories);
  fillSelect($("#fCat"), "すべての記事", [...CATEGORIES.map((c) => c.name).filter((n) => cats.includes(n)), ...cats.filter((n) => !CATEGORIES.some((c) => c.name === n))].map((n) => [n, n]), F.cat);
  const pair = (n) => [n, n];
  fillSelect($("#fPerson"), "すべての人物", [
    { label: "メンバー", options: ["RADWIMPS", ...S.people.members].map(pair) },
    ...(S.people.support.length ? [{ label: "サポートメンバー", options: S.people.support.map(pair) }] : []),
    ...(S.people.former.length ? [{ label: "脱退したメンバー", options: S.people.former.map(pair) }] : []),
    ...(S.people.others.length ? [{ label: "共演者・監督・音楽仲間など", options: S.people.others.map(pair) }] : [])
  ], F.person);
  fillSelect($("#fYear"), "すべての年", present((it) => it._y).sort().reverse().map((y) => [y, y + "年"]), F.year);
  // メディアは数が多いので、記事の多いものを「よく使うメディア」として上にまとめ、残りを「そのほか」に並べる
  const mediaCount = new Map();
  for (const it of S.items) if (it.media) mediaCount.set(it.media, (mediaCount.get(it.media) || 0) + 1);
  const common = [...mediaCount].filter(([, n]) => n >= 5).sort((a, b) => b[1] - a[1] || ja(a[0], b[0])).map(([m]) => m);
  const rest = [...mediaCount.keys()].filter((m) => !common.includes(m)).sort(ja);
  fillSelect($("#fMedia"), "すべてのメディア", [...(common.length ? [{ label: "よく使うメディア", options: common.map(pair) }] : []), { label: "そのほか（五十音・ABC順）", options: rest.map(pair) }], F.media);
  const langs = present((it) => it.lang);
  fillSelect($("#fLang"), "すべての言語", ["ja", "en", "es", "other"].filter((l) => langs.includes(l)).map((l) => [l, LANG_LABEL[l]]), F.lang);
  const kinds = present((it) => it.kind);
  fillSelect($("#fKind"), "すべての種類", [...KIND_ORDER.filter((k) => kinds.includes(k)), ...kinds.filter((k) => !KIND_ORDER.includes(k))].map((k) => [k, k]), F.kind);
  // 「お気に入り」「あとで読む」は上のタブで選ぶので、ここでは「未読」「既読」だけ
  fillSelect($("#fStatus"), "すべて", Object.entries(STATUS_LABEL).filter(([k]) => k === "unread" || k === "read"), F.status);
  $("#sort").value = F.sort;
}

/* ---------- 絞り込み ---------- */

// 人の記事か：本人が語る（メンバー列・対談相手列にいる）／ほかの人がこの人について語る
function personMatch(it, name, scope) {
  const key = MEMBER_NAME[name];
  const self = key ? it.members.includes(key) : it.guests.includes(name);
  if (scope === "" || !scope) return self;
  const mentioned = it._tags.has(norm(name)) || it._h.includes(norm(name)) || (key && it._h.includes(norm(MEMBERS[key].kana)));
  const about = !self && (key ? it.kind === OTHERS_KIND && mentioned : mentioned);
  return scope === "about" ? about : self || about;
}

// 曲・作品の記事か：タグにその名前がある、タイトルや説明に「」『』付きで出てくる、または長めの名前がそのまま出てくる
const reEsc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
function workMatch(it, name) {
  const n = norm(name);
  if (!n) return false;
  if (it._tags.has(n)) return true;
  const quoted = new RegExp(`[「『“"]${reEsc(name)}[」』”"]`);
  if (quoted.test(it.title) || quoted.test(it.summary)) return true;
  return [...n].length >= 4 && hasName(it._w, n);
}

const terms = () => F.q.split(/[\s　]+/).map(norm).filter(Boolean);
const isLiveView = () => F.entry === "live" || !!F.tour || F.kind === LIVE_KIND;

function passes(it, ts) {
  if (F.format !== "all" && it.format !== F.format && !isLiveView()) return false;
  if (isLiveView() && it.kind !== LIVE_KIND) return false;
  if (F.status === "fav" && !S.marks.fv[it.id]) return false;
  if (F.status === "later" && !S.marks.lt[it.id]) return false;
  if (F.status === "unread" && S.marks.rd[it.id]) return false;
  if (F.status === "read" && !S.marks.rd[it.id]) return false;
  if (F.person && !personMatch(it, F.person, F.scope)) return false;
  if (F.work && !workMatch(it, F.work)) return false;
  if (F.year && it._y !== F.year) return false;
  if (F.tour && it.eventName !== F.tour) return false;
  if (F.cat && !it.categories.includes(F.cat)) return false;
  if (F.media && it.media !== F.media) return false;
  if (F.lang && it.lang !== F.lang) return false;
  if (F.kind && it.kind !== F.kind) return false;
  for (const t of ts) if (!it._h.includes(t) && !(it._ht && it._ht.includes(t))) return false;
  return true;
}

// 種類のタブごとの件数（今のタブ以外の条件はそのまま）。今のタブに1件もないときに、ほかのタブへ案内するのに使います
//   リリース情報はタブがないので、「すべて」の件数にだけ数えます
const FORMAT_NAMES = { text: "記事", video: "動画", radio: "ラジオ", all: "すべて" };
const FORMAT_TABS = ["text", "video", "radio"];
function formatCounts() {
  const keep = F.format, ts = terms(), counts = { text: 0, video: 0, radio: 0, all: 0 };
  F.format = "all";
  for (const it of S.items) if (passes(it, ts)) { counts.all++; if (FORMAT_TABS.includes(it.format)) counts[it.format]++; }
  F.format = keep;
  return counts;
}
// 人・作品・年を選んだとき、今のタブに1件もなければ、記事のあるタブに切り替える（1つのタブだけならそのタブ、いくつか・リリース情報だけなら「すべて」）
//   ここで切り替えたタブは、次に選び直したとき「記事」に戻してから合わせ直す（自分で選んだタブはそのまま）
let autoFormat = "";
function fitFormat() {
  if (autoFormat && F.format === autoFormat) F.format = "text";
  autoFormat = "";
  if (F.format === "all" || isLiveView()) return;
  const c = formatCounts();
  if (c[F.format]) return;
  const has = FORMAT_TABS.filter((k) => c[k]);
  if (has.length === 1) F.format = autoFormat = has[0];
  else if (c.all) F.format = autoFormat = "all";
}

function filtered() {
  const ts = terms();
  const list = S.items.filter((it) => passes(it, ts));
  const dir = F.sort === "old" ? 1 : -1;
  const byDate = (a, b) => (a._k < b._k ? -1 : a._k > b._k ? 1 : 0) * dir || a._i - b._i;
  if (F.sort === "media") return list.sort((a, b) => ja(a.media, b.media) || (a._k < b._k ? 1 : a._k > b._k ? -1 : 0) || a._i - b._i);
  if (isLiveView()) {
    // ライブは公演日の順（公演日がわからない記事は最後に、記事の公開日順）
    return list.sort((a, b) => {
      if (!a._ek !== !b._ek) return a._ek ? -1 : 1;
      if (a._ek !== b._ek) return (a._ek < b._ek ? -1 : 1) * dir;
      return byDate(a, b);
    });
  }
  return list.sort(byDate);
}

/* ---------- 描画：入口のパネル ---------- */

const ENTRY_NOTES = {
  works: "曲の話、制作の裏側、共演者の言葉をまとめて探せます。",
  years: "記事が公開された年で探します。ライブレポートは「ライブから探す」で公演日ごとに読めます。",
  live: "公演日ごとにレポートをまとめています。並び順と「さらに絞り込む」でも絞り込めます。"
};
function chip(attr, value, label, on) {
  return `<button type="button" class="person-chip" ${attr}="${esc(value)}" aria-pressed="${on}">${esc(label ?? value)}</button>`;
}
function renderEntry() {
  for (const b of $$("#entryTabs [data-entry]")) b.setAttribute("aria-expanded", String(F.entry === b.dataset.entry));
  const panel = $("#entryPanel");
  panel.hidden = !F.entry;
  if (!F.entry) { panel.replaceChildren(); return; }
  const keepSearch = panel.querySelector("#personSearch")?.value || "";
  let html = "";
  if (F.entry === "people") {
    const group = (title, names) => names.length ? `<section><h3>${title}</h3><div class="person-chips">${names.map((n) => chip("data-pick-person", n, n, F.person === n)).join("")}</div></section>` : "";
    html = `<label class="panel-label">名前を探す<input type="search" id="personSearch" enterkeyhint="search" autocomplete="off" placeholder="例：十明、新海誠、北村匠海" value="${esc(keepSearch)}"></label>`
      + `<p class="browse-note">下の名前を押すと、その人の記事を表示します（名前を入れて検索キーを押しても選べます）。記事の言葉で探すときは、下の「キーワードで検索」へ。</p>`
      + `<div class="person-chips">${chip("data-pick-person", "RADWIMPS", "RADWIMPS", F.person === "RADWIMPS")}</div>`
      + `<div class="person-groups">${group("メンバー", S.people.members)}${group("サポートメンバー", S.people.support)}${group("脱退したメンバー", S.people.former)}`
      + (S.people.others.length ? `<section><details id="otherPeople"${keepSearch || S.people.others.includes(F.person) ? " open" : ""}><summary>共演者・監督・音楽仲間などから選ぶ</summary><div class="person-chips">${S.people.others.map((n) => chip("data-pick-person", n, n, F.person === n)).join("")}</div></details></section>` : "")
      + `</div><p class="panel-empty" id="personNone" hidden>その名前の人は、まだ見つかりません。</p>`
      + (F.person ? `<label class="panel-label">読みたい内容<select id="personScope"><option value="any"${F.scope === "any" ? " selected" : ""}>本人の取材と、その人についての話</option><option value=""${F.scope === "" ? " selected" : ""}>本人が語っている記事</option><option value="about"${F.scope === "about" ? " selected" : ""}>ほかの人がこの人について語った記事</option></select></label>` : "");
  } else if (F.entry === "works") {
    const groups = [...new Set(S.works.map((w) => w.group))];
    const quick = QUICK_WORKS.filter((n) => S.works.some((w) => w.name === n));
    html = `<label class="panel-label">曲・アルバム・映画を選ぶ<select id="workChoice"><option value="">作品を選んでください</option>${groups.map((g) => `<optgroup label="${esc(g)}">${S.works.filter((w) => w.group === g).map((w) => `<option${F.work === w.name ? " selected" : ""}>${esc(w.name)}</option>`).join("")}</optgroup>`).join("")}</select></label>`
      + `<p class="browse-note">${ENTRY_NOTES.works}</p><div class="person-chips">${quick.map((n) => chip("data-pick-work", n, n, F.work === n)).join("")}</div>`;
  } else if (F.entry === "years") {
    const years = [...new Set(S.items.map((it) => it._y).filter(Boolean))].sort().reverse();
    const rel = F.year && S.releases[F.year] ? S.releases[F.year] : [];
    html = `<label class="panel-label">記事が公開された年<select id="yearChoice"><option value="">すべての年</option>${years.map((y) => `<option value="${y}"${F.year === y ? " selected" : ""}>${y}年</option>`).join("")}</select></label>`
      + (rel.length ? `<p class="browse-note">${esc(F.year)}年の主なリリース：${rel.map((r) => esc((r.label ? r.label + " " : "") + r.name)).join(" ／ ")}</p>` : "")
      + `<p class="browse-note">${ENTRY_NOTES.years}</p>`;
  } else if (F.entry === "live") {
    const tours = new Map();
    for (const it of S.items) if (it.kind === LIVE_KIND && it.eventName) {
      const last = tours.get(it.eventName) || "";
      if (it._ek > last) tours.set(it.eventName, it._ek);
    }
    const list = [...tours.entries()].sort((a, b) => (a[1] < b[1] ? 1 : a[1] > b[1] ? -1 : ja(a[0], b[0])));
    html = `<label class="panel-label">ツアー・イベントを選ぶ<select id="tourChoice"><option value="">すべてのツアー・イベント</option>${list.map(([n]) => `<option${F.tour === n ? " selected" : ""}>${esc(n)}</option>`).join("")}</select></label>`
      + `<p class="browse-note">${ENTRY_NOTES.live}</p>`
      + `<p class="browse-note"><a href="setlist.html">ライブで演奏した曲（セットリスト）を見る →</a></p>`;
  }
  panel.innerHTML = html;
  if (keepSearch) filterPeople(keepSearch);
}
function filterPeople(text) {
  const n = norm(text);
  let any = false;
  for (const b of $$("#entryPanel [data-pick-person]")) {
    const show = !n || norm(b.dataset.pickPerson).includes(n);
    b.hidden = !show;
    if (show) any = true;
  }
  for (const sec of $$("#entryPanel .person-groups section")) sec.hidden = !!n && !sec.querySelector("[data-pick-person]:not([hidden])");
  const other = $("#otherPeople");
  if (other && n) other.open = true;
  $("#personNone").hidden = any;
}

/* ---------- 描画：記事カード ---------- */

const BOOKMARK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6.5 3.8h11v16.4L12 16.1l-5.5 4.1z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>';
const HEART = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20.2s-7.6-4.6-7.6-10.1A4.3 4.3 0 0 1 12 7.6a4.3 4.3 0 0 1 7.6 2.5c0 5.5-7.6 10.1-7.6 10.1z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>';
const WORK_NAMES = new Set(WORKS.map((w) => w.name));

// カードの左の四角に出す短い言葉：曲名・作品名のタグがあればそれ、なければ資料の種類（インタビュー・対談・ライブレポートなど）
function thumbLabel(it) {
  return it.tags.find((t) => WORK_NAMES.has(t)) || it.kind || it.media;
}
function thumbnail(it) {
  const yt = youtubeId(it.url);
  const label = thumbLabel(it);
  const long = [...label].length > 9 ? " long" : "";
  const img = yt ? `<img src="https://i.ytimg.com/vi/${encodeURIComponent(yt)}/mqdefault.jpg" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" data-thumb>` : "";
  return `<div class="card-thumbnail" aria-hidden="true"><div class="thumbnail-fallback${long}"><strong>${esc(label)}</strong></div>${img}</div>`;
}
function linkify(text) {
  return esc(text).replace(/https?:\/\/[^\s<>"']+/g, (u) => `<a href="${u}" target="_blank" rel="noopener noreferrer">${u.length > 48 ? u.slice(0, 46) + "…" : u}</a>`);
}
function whoLine(it) {
  const names = (list) => esc(list.join("・"));
  if (it.kind === OTHERS_KIND && it.guests.length) return `<p class="mention-context"><span>語り手</span>${names(it.guests)}</p>`;
  if (it.kind === "対談・鼎談" && it.guests.length) return `<p class="mention-context"><span>対談</span>${names([...it.members.filter((k) => k !== "band").map((k) => MEMBERS[k].name), ...it.guests])}</p>`;
  if (it.kind === LIVE_KIND && it.guests.length) return `<p class="mention-context"><span>共演</span>${names(it.guests)}</p>`;
  if (it.kind === RADIO_KIND && it.guests.length) return `<p class="mention-context"><span>出演</span>${names([...it.members.filter((k) => k !== "band").map((k) => MEMBERS[k].name), ...it.guests])}</p>`;
  return "";
}
// タグの共通化：歩みのタグでも記事が見つかるように、記事ごとの「歩みのタグ」の検索の文字（it._ht）を作る
//   （関連リンクでつないだ記事と、出来事の「」の名前が記事のタグ・ライブ名・タイトルに入っている記事）。
//   人の絞り込み（personMatch は it._h を見る）には効かせず、検索窓の言葉にだけ使う。戻り値：足した記事があれば true
function applyHistTags() {
  if (!S.histTagIndex) return false;
  let changed = false;
  for (const it of S.items) {
    const tags = tagsForArticle(S.histTagIndex, it);
    it._ht = tags.length ? norm(tagSearchWords(tags)) : "";
    if (tags.length) changed = true;
  }
  return changed;
}
// 「RADWIMPSの歩み」の関連リンクでこの記事をつないだ出来事（押すと、歩みでその出来事を検索した状態で開く）
function historyLine(it) {
  const list = S.histByArticle?.get(it.id);
  if (!list?.length) return "";
  return `<p class="card-history">歩み：${list.map((x) => `<a href="history.html?q=${encodeURIComponent(x.title)}">${esc(x.y)}年 ${esc(x.title)}</a>`).join("、")}</p>`;
}
// 年表があとから届いたとき：表示中のカードに「歩み：」の行を足す（作り直さないので、開いている説明や位置はそのまま）
function addHistoryLines() {
  for (const el of document.querySelectorAll(".article-card[data-id]")) {
    if (el.querySelector(".card-history")) continue;
    const it = S.items.find((x) => x.id === el.dataset.id);
    const html = it ? historyLine(it) : "";
    if (!html) continue;
    const after = el.querySelector(".event-meta") || el.querySelector(".card-main");
    after?.insertAdjacentHTML("afterend", html);
  }
}

function card(it) {
  const saved = !!S.marks.lt[it.id], read = !!S.marks.rd[it.id], fav = !!S.marks.fv[it.id];
  const isVideo = it.kind === VIDEO_KIND, isRadio = it.kind === RADIO_KIND, isLive = it.kind === LIVE_KIND;
  const category = [isVideo ? "▶ 動画" : isRadio ? "ラジオ" : "", it.categories.join("・"), it.kind !== INTERVIEW_KIND && !isVideo && !isRadio ? it.kind : ""].filter(Boolean).join(" · ");
  const verb = isVideo ? "見る" : isRadio ? "聴く" : "読む"; // 掲載元のリンクの読み上げ（○○で見る・聴く・読む）
  const date = it.date ? dotDate(it.date) : "日付不明";
  const hasMore = it.summary || it.note || it.tags.length;
  const isReference = /^参考資料/.test(it.note);
  const report = hasFeedback ? `<a class="card-report" href="${esc(feedbackUrl({ kind: KIND.error, title: "記事の誤り・リンク切れ：" + it.title, page: `${it.title}\n${it.url}\n（id：${it.id}）` }))}" target="_blank" rel="noopener noreferrer">この記事の誤り・リンク切れを知らせる ↗</a>` : "";
  return `<article class="article-card${isVideo ? " is-video" : isRadio ? " is-radio" : ""}${read ? " is-read" : ""}" data-id="${esc(it.id)}" aria-label="${esc(it.title)}">`
    + (read ? '<span class="read-label">✓ 既読</span>' : "")
    + `<div class="card-top"><time class="card-date"${it.date ? ` datetime="${esc(it.date)}"` : ""}>${isLive && it.date ? "記事公開：" : ""}${esc(date)}</time>`
    + `<div class="card-actions"><button type="button" class="save-button fav-button" data-act="fav" aria-pressed="${fav}" aria-label="${esc(it.title)}を${fav ? "お気に入りから外す" : "お気に入りに追加"}">${HEART}</button>`
    + `<button type="button" class="save-button" data-act="later" aria-pressed="${saved}" aria-label="${esc(it.title)}を${saved ? "あとで読むから外す" : "あとで読むに保存"}">${BOOKMARK}</button></div></div>`
    + `<div class="card-main">${thumbnail(it)}<div class="card-copy">`
    + (category ? `<p class="card-category">${esc(category)}</p>` : "")
    + `<h3 class="card-title"><a href="${esc(it.url)}" target="_blank" rel="noopener noreferrer" data-open>${esc(it.title)}<span class="sr">（新しいタブで開きます）</span></a></h3>`
    + whoLine(it) + `</div></div>`
    + (it.eventDate ? `<p class="event-meta">公演 ${esc(dotDate(it.eventDate))}${it.venue ? " · " + esc(it.venue) : ""}</p>` : "")
    // 「RADWIMPSの歩み」の関連リンクでこの記事をつないだ出来事（押すと、歩みでその出来事を検索した状態で開く）
    + historyLine(it)
    + (hasMore ? `<details class="card-description"><summary><span class="description-toggle"><span class="when-closed">説明を開く</span><span class="when-open">説明を閉じる</span><span class="chev" aria-hidden="true">⌄</span></span></summary><div class="card-description-body">`
      + (it.summary ? `<p class="card-summary">${esc(it.summary)}</p>` : "")
      + (it.note ? `<p class="${isReference ? "reference-note" : "card-note"}">${linkify(it.note)}</p>` : "")
      + (it.tags.length ? `<ul class="card-tags" aria-label="タグ">${it.tags.map((t) => `<li><button type="button" data-tag="${esc(t)}">#${esc(t)}</button></li>`).join("")}</ul>` : "")
      + report + `</div></details>` : "")
    // 管理者モードの端末だけ：その場で記事の編集の画面を開く「直す」（歩みの年表の管理と同じ形。運営の希望 11/23）
    + (S.admin && !FRAMED ? `<p class="card-edit-line"><button type="button" class="hist-edit card-edit" data-act="edit" aria-label="${esc(it.title)}を直す">直す</button></p>` : "")
    + `<div class="card-bottom"><button type="button" class="read-button" data-act="read" aria-pressed="${read}"><span aria-hidden="true">${read ? "✓" : "○"}</span>${read ? "既読" : "既読にする"}</button>`
    + `<a class="source-link" href="${esc(it.url)}" target="_blank" rel="noopener noreferrer" data-open aria-label="${esc(it.media)}で${verb}（新しいタブで開きます）"><span class="source-name">${esc(it.media)}</span>${LANG_BADGE[it.lang] ? `<span class="lang-tag">${LANG_BADGE[it.lang]}</span>` : ""}<span class="arrow" aria-hidden="true">↗</span></a></div>`
    + `</article>`;
}

/* ---------- 描画：一覧 ---------- */

function liveGroups(list) {
  const groups = [];
  const byKey = new Map();
  for (const it of list) {
    const key = it.eventDate ? [it.eventDate, it.eventName, it.venue].join("|") : "?";
    if (!byKey.has(key)) { const g = { key, items: [] }; byKey.set(key, g); groups.push(g); }
    byKey.get(key).items.push(it);
  }
  return groups;
}
function groupHtml(g) {
  const a = g.items[0];
  const head = g.key === "?"
    ? `<time>公演日を確認中</time><div><h3>公演情報がまだない記事</h3><p>公演日・会場がわかったら、記事データに書き足します（記事の公開日順）。</p></div>`
    : `<time datetime="${esc(a.eventDate)}">${esc(dotDate(a.eventDate))}</time><div><h3>${esc(a.eventName || "ライブ名を確認中")}</h3><p>${esc(a.venue || "")}${a.guests.length ? " ／ 共演：" + esc(a.guests.join("・")) : ""}</p></div>`;
  return `<section class="live-event" aria-label="${esc((a.eventDate ? dotDate(a.eventDate) + " " : "") + (a.eventName || "公演情報がまだない記事"))}"><div class="live-event-heading">${head}</div><div class="article-grid">${g.items.map(card).join("")}</div></section>`;
}

function headingText() {
  if (F.status === "fav") return "お気に入り";
  if (F.status === "later") return "あとで読む";
  if (isLiveView()) return F.tour || "ライブレポート";
  if (F.person) return `${F.person}の記事`;
  if (F.work) return `「${F.work}」の記事`;
  if (F.year) return `${F.year}年の記事`;
  if (F.cat) return F.cat;
  if (F.q) return `「${F.q}」の検索結果`;
  if (F.format === "video") return "動画インタビュー";
  if (F.format === "radio") return "ラジオ";
  return "記事を探す";
}
function viewNote() {
  if (F.status === "fav") return "何度でも読み返したい記事です。読んでも消えません。このブラウザに保存しています。";
  if (F.status === "later") return "「あとで読む」に保存した記事です。このブラウザに保存しています。";
  if (F.cat) return CATEGORIES.find((c) => c.name === F.cat)?.desc || "";
  if (F.format === "video" && !isLiveView()) return "インタビュー・対談の映像です。リンクから YouTube などを新しいタブで開きます。";
  if (F.format === "radio" && !isLiveView()) return "メンバーが出演したラジオ番組の放送回です。リンクから YouTube などを新しいタブで開いて聴けます。";
  return "";
}

function activeChips() {
  const out = [];
  const add = (key, label) => out.push(`<button type="button" data-clear="${key}" aria-label="${esc(label)}の条件を外す">${esc(label)} ×</button>`);
  if (F.q) add("q", `“${F.q}”`);
  if (F.person) add("person", F.person + (F.scope === "about" ? "（ほかの人が語る）" : F.scope === "any" ? "（について語る話も）" : ""));
  if (F.work) add("work", F.work);
  if (F.year) add("year", F.year + "年");
  if (F.tour) add("tour", F.tour);
  if (F.cat) add("cat", F.cat);
  if (F.media) add("media", F.media);
  if (F.lang) add("lang", LANG_LABEL[F.lang] || F.lang);
  if (F.kind) add("kind", F.kind);
  if (F.status) add("status", STATUS_LABEL[F.status]);
  return out.join("");
}

function render() {
  const listMode = S.page === "list";
  $("#listView").hidden = !listMode;
  $("#page-admin").hidden = listMode;
  renderMenu();
  if (!listMode) { renderAdmin(); writeURL(); return; }

  // 上の部品の状態を、条件に合わせる
  // 「お気に入り」「あとで読む」のタブは、読書の状態（F.status）で選ばれる。それ以外のタブは、状態が「お気に入り」「あとで読む」でないときに選ばれる
  const marked = F.status === "fav" || F.status === "later";
  for (const b of $$("#formatTabs [data-format]")) {
    const f = b.dataset.format;
    const on = isLiveView() ? false : f === "fav" || f === "later" ? F.status === f : !marked && F.format === f;
    b.setAttribute("aria-pressed", String(on));
  }
  // 入りきらないときは左右にスクロールできる。選んでいるタブが見える位置まで動かす
  const tabs = $("#formatTabs"), cur = tabs.querySelector('[aria-pressed="true"]');
  if (cur && tabs.scrollWidth > tabs.clientWidth) tabs.scrollTo({ left: cur.offsetLeft - (tabs.clientWidth - cur.offsetWidth) / 2, behavior: "auto" });
  if ($("#q").value !== F.q) $("#q").value = F.q;
  $("#qclear").hidden = !F.q;
  if (!S.loaded) return;
  renderEntry();
  renderSelects();
  const n = ["cat", "person", "year", "media", "lang", "kind", "status"].filter((k) => F[k]).length;
  $("#filterNumber").textContent = n ? String(n) : "";
  $("#archiveTitle").textContent = headingText();
  const note = viewNote();
  $("#viewNote").textContent = note;
  $("#viewNote").hidden = !note;
  $("#activeFilters").innerHTML = activeChips();
  $("#liveControls").hidden = !isLiveView();

  // 一覧
  const list = filtered();
  const grid = $("#grid");
  let shown = 0;
  if (isLiveView() && F.sort !== "media") {
    const groups = liveGroups(list);
    const parts = [];
    for (const g of groups) {
      if (shown >= S.limit) break; // 公演の途中で切らないよう、まとまりごとに出す
      parts.push(groupHtml(g));
      shown += g.items.length;
    }
    grid.className = "live-list";
    grid.innerHTML = parts.join("");
  } else {
    grid.className = "article-grid";
    const page = list.slice(0, S.limit);
    shown = page.length;
    grid.innerHTML = page.map(card).join("");
  }
  for (const img of grid.querySelectorAll("img[data-thumb]")) img.addEventListener("error", () => img.remove(), { once: true });
  $("#loadMore").hidden = shown >= list.length;
  $("#loadMore").textContent = `続きを表示（残り ${list.length - shown} 件）`;
  $("#empty").hidden = list.length > 0;
  $("#emptyText").textContent = F.status === "fav" && !list.length && !F.q
    ? "まだ「お気に入り」の記事はありません。カードの右上のハートを押すと、ここに集まります。"
    : F.status === "later" && !list.length && !F.q
    ? "まだ「あとで読む」に保存した記事はありません。カードの右上のしおりを押すと、ここに集まります。"
    : "条件を変えて、もう一度探してみてください。";
  // 今のタブには無くても、ほかのタブにあるときは、そのタブへのボタンを出す
  const alt = $("#emptyAlt");
  alt.replaceChildren();
  if (!list.length && F.format !== "all" && !isLiveView()) {
    const c = formatCounts();
    for (const k of Object.keys(c)) if (c[k] && k !== F.format) alt.append(h("button", { type: "button", class: "btn", "data-format-jump": k, text: `「${FORMAT_NAMES[k]}」に ${c[k]} 件あります` }));
    if (alt.children.length) $("#emptyText").textContent = "このタブにはありませんが、ほかのタブにあります。";
  }
  $("#resultCount").textContent = `${list.length} 件の記事`;
  writeURL();
}

// 条件を変えたときの共通の処理（表示件数を最初に戻して描き直す）
function apply() { S.limit = PAGE_SIZE; render(); }
function scrollToList() {
  const el = $("#archiveTitle");
  el.scrollIntoView({ behavior: reduceMotion() ? "auto" : "smooth", block: "start" });
  el.focus({ preventScroll: true });
}

/* ---------- メニュー ---------- */

function renderMenu() {
  const shownCount = (k) => String(Object.keys(S.marks[k]).filter((id) => S.items.some((it) => it.id === id)).length || Object.keys(S.marks[k]).length);
  // 数は、「お気に入り」「あとで読む」のタブに小さく出す（0 のときは出さない）
  for (const [id, k] of [["laterCount", "lt"], ["favCount", "fv"]]) {
    const n = shownCount(k);
    $("#" + id).textContent = n;
    $("#" + id).hidden = n === "0";
  }
  $("#adminLink").hidden = !S.admin;
  const cur = S.page === "admin" ? "admin" : F.status === "later" ? "later" : F.status === "fav" ? "fav" : "list";
  for (const a of $$("#menuClip [data-go]")) {
    if (a.dataset.go === cur) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
  }
  if (cur === "admin") $("#adminLink").setAttribute("aria-current", "page"); else $("#adminLink").removeAttribute("aria-current");
}
// 開け閉め・外を押したとき・Esc キーで閉じる動きは、ほかのページと共通（ui.js）
const setMenuOpen = setupMenu();
watchScrollFade($("#formatTabs"));
watchStuck($("#formatTabs")); // 上に貼りついたときだけ、帯に暗い地を敷く
$("#menuClip").addEventListener("click", (e) => {
  const go = e.target.closest("[data-go]");
  if (!go) return;
  e.preventDefault();
  setMenuOpen(false, { focusBack: false });
  goList();
});
$("#adminLink").addEventListener("click", () => setMenuOpen(false, { focusBack: false }));

// 記事一覧に戻る（条件はいったん空にしてから、change で必要な条件を入れる）
function goList(change) {
  resetFilters();
  if (change) change();
  S.page = "list";
  listPendingBar(adminEditor ? adminEditor.pending() : 0); // 運営管理からメニューで戻ったときも、帯を出し直す
  if (location.hash) history.replaceState(null, "", location.pathname + location.search);
  render();
  window.scrollTo({ top: 0, behavior: "auto" });
}
// 左上のロゴは、玄関（トップ）へ移る（ふつうのリンク。以前は記事一覧の先頭に戻る役目だったが、トップが玄関になったので横取りしない）

/* ---------- 入口・検索・タブ・絞り込みの操作 ---------- */

$("#entryTabs").addEventListener("click", (e) => {
  const b = e.target.closest("[data-entry]");
  if (!b) return;
  const entry = b.dataset.entry;
  // 開いている入口をもう一度押すと、パネルを閉じるだけ（選んだものはそのまま）
  if (F.entry === entry) { F.entry = ""; apply(); return; }
  const prev = F.entry || S.lastEntry;
  if (prev && prev !== entry) for (const key of ENTRY_KEYS[prev]) F[key] = F_DEFAULT[key];
  F.entry = S.lastEntry = entry;
  apply();
});
$("#entryPanel").addEventListener("click", (e) => {
  const p = e.target.closest("[data-pick-person]"), w = e.target.closest("[data-pick-work]");
  if (p) { const v = p.dataset.pickPerson; F.person = F.person === v ? "" : v; if (!F.person) F.scope = ""; fitFormat(); apply(); }
  else if (w) { const v = w.dataset.pickWork; F.work = F.work === v ? "" : v; fitFormat(); apply(); }
});
$("#entryPanel").addEventListener("change", (e) => {
  const t = e.target;
  if (t.id === "personScope") F.scope = t.value;
  else if (t.id === "workChoice") F.work = t.value;
  else if (t.id === "yearChoice") F.year = t.value;
  else if (t.id === "tourChoice") F.tour = t.value;
  else return;
  fitFormat();
  apply();
});
$("#entryPanel").addEventListener("input", (e) => { if (e.target.id === "personSearch") filterPeople(e.target.value); });
// 名前を入れて検索キー（Enter）：名前がぴったり合う人か、候補が1人だけならその人を選び、記事の一覧を見せる
// （候補が何人もいるときは、名前を押して選んでもらう）
$("#entryPanel").addEventListener("keydown", (e) => {
  if (e.target.id !== "personSearch" || e.key !== "Enter" || e.isComposing) return;
  e.preventDefault();
  const n = norm(e.target.value);
  if (!n) return;
  const chips = $$("#entryPanel [data-pick-person]:not([hidden])");
  const pick = chips.find((b) => norm(b.dataset.pickPerson) === n) || (chips.length === 1 ? chips[0] : null);
  if (!pick) return;
  if (F.person !== pick.dataset.pickPerson) { F.person = pick.dataset.pickPerson; fitFormat(); apply(); }
  $("#personSearch")?.blur();
  scrollToList();
});

let qTimer = null;
$("#q").addEventListener("input", () => {
  clearTimeout(qTimer);
  qTimer = setTimeout(() => { F.q = $("#q").value.trim().slice(0, 200); apply(); }, 180);
});
// 「検索」ボタンとキーボードの検索キー：入力した言葉ですぐに絞り込み、一覧を見せる（記事は開かない。キーボードは閉じる）
function runSearch() {
  clearTimeout(qTimer);
  F.q = $("#q").value.trim().slice(0, 200);
  apply();
  $("#q").blur();
  scrollToList();
}
$("#q").addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); runSearch(); } });
$("#qgo").addEventListener("click", runSearch);
$("#qclear").addEventListener("click", () => { F.q = ""; apply(); $("#q").focus(); });
// 「/」キーで検索欄へ（ほかの入力欄に書いているときは何もしない）
document.addEventListener("keydown", (e) => {
  if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey || S.page !== "list") return;
  const t = e.target;
  if (t.closest("input, textarea, select, [contenteditable='true']") || $("#modal").open) return;
  e.preventDefault();
  $("#q").focus();
});

$("#emptyAlt").addEventListener("click", (e) => {
  const b = e.target.closest("[data-format-jump]");
  if (b) { F.format = b.dataset.formatJump; apply(); }
});
$("#formatTabs").addEventListener("click", (e) => {
  const b = e.target.closest("[data-format]");
  if (!b) return;
  const f = b.dataset.format;
  if (f === "fav" || f === "later") { F.status = f; F.format = "all"; } // 種類は問わず、印をつけた記事だけを出す
  else { if (F.status === "fav" || F.status === "later") F.status = ""; F.format = f; }
  if (isLiveView()) { F.entry = F.entry === "live" ? "" : F.entry; F.tour = ""; if (F.kind === LIVE_KIND) F.kind = ""; }
  apply();
});

const SELECT_KEYS = { fCat: "cat", fPerson: "person", fYear: "year", fMedia: "media", fLang: "lang", fKind: "kind", fStatus: "status", sort: "sort" };
for (const [id, key] of Object.entries(SELECT_KEYS)) {
  $("#" + id).addEventListener("change", (e) => {
    F[key] = e.target.value;
    if (key === "person" && !F.person) F.scope = "";
    // 資料の種類で「動画」「ラジオ」などを選んだら、その種類が出るタブに切り替える（「すべて」のタブのときはそのまま）
    if (key === "kind" && F.kind && F.format !== "all" && F.kind !== LIVE_KIND) F.format = FORMAT_TABS.includes(formatOf(F.kind)) ? formatOf(F.kind) : "all";
    apply();
  });
}
$("#activeFilters").addEventListener("click", (e) => {
  const b = e.target.closest("[data-clear]");
  if (!b) return;
  const key = b.dataset.clear;
  F[key] = F_DEFAULT[key];
  if (key === "person") F.scope = "";
  apply();
});
$("#loadMore").addEventListener("click", () => {
  const before = $$("#grid .article-card").length;
  S.limit = Infinity; // 一度押せば、残りをすべて出す（何度も押さなくてよいように）
  render();
  $$("#grid .article-card")[before]?.querySelector("a")?.focus({ preventScroll: true });
});

// 「さらに絞り込む」は検索窓のすぐ下にあり、最初はたたんでおく（押すと開く。スマホでもパソコンでも同じ）

/* ---------- お気に入り・あとで読む・既読 ---------- */

function setMark(kind, id, on) {
  // 書く直前に読み直す（「あなたの棚」など別のタブで変えた印を、手元の古い記録で上書きしないように）
  S.marks = cleanMarks(load(STORE_MARKS));
  if (on) S.marks[kind][id] = 1; else delete S.marks[kind][id];
  saveMarks();
  renderMenu();
  const needsRedraw = (kind === "fv" && F.status === "fav") || (kind === "lt" && F.status === "later") || (kind === "rd" && (F.status === "unread" || F.status === "read"));
  if (needsRedraw) { render(); return; }
  // カードだけをその場で直す（一覧が動かないように）
  for (const el of $$(`#grid .article-card[data-id="${CSS.escape(id)}"]`)) {
    const it = S.items.find((x) => x.id === id);
    if (!it) continue;
    const open = el.querySelector(".card-description")?.open;
    el.outerHTML = card(it);
    if (open) $(`#grid .article-card[data-id="${CSS.escape(id)}"] .card-description`).open = true;
  }
}
$("#grid").addEventListener("click", (e) => {
  const cardEl = e.target.closest(".article-card");
  if (!cardEl) return;
  const id = cardEl.dataset.id;
  const act = e.target.closest("[data-act]");
  const tag = e.target.closest("[data-tag]");
  if (act && act.dataset.act === "later") { const on = !S.marks.lt[id]; setMark("lt", id, on); toast(on ? "あとで読むに保存しました" : "あとで読むから外しました"); return; }
  if (act && act.dataset.act === "fav") { const on = !S.marks.fv[id]; setMark("fv", id, on); toast(on ? "お気に入りに追加しました" : "お気に入りから外しました"); return; }
  if (act && act.dataset.act === "read") { setMark("rd", id, !S.marks.rd[id]); return; }
  if (act && act.dataset.act === "edit") { loadAdmin().then((ed) => ed?.editById(id)); return; }
  if (tag) { F.q = tag.dataset.tag; apply(); scrollToList(); return; }
  // 記事を開いたら、既読にする
  if (e.target.closest("[data-open]") && !S.marks.rd[id]) setTimeout(() => setMark("rd", id, true), 0);
});
// 別のタブ（「あなたの棚」や、もう1つの記事一覧）で印が変わったら、読み直して表示をそろえる
addEventListener("storage", (e) => {
  if (e.key !== STORE_MARKS && e.key !== null) return;
  S.marks = cleanMarks(load(STORE_MARKS));
  renderMenu();
  if (S.loaded) render();
});
// 中ボタンで開いたときも既読にする
$("#grid").addEventListener("auxclick", (e) => {
  const cardEl = e.target.closest(".article-card");
  if (e.button === 1 && cardEl && e.target.closest("[data-open]") && !S.marks.rd[cardEl.dataset.id]) setMark("rd", cardEl.dataset.id, true);
});

// ランダムに読む：いまの条件に合う記事から1つを、新しいタブで開いて既読にする
// （ボタンは本物のリンク。押した瞬間に行き先を差し替えるので、ポップアップを止める設定のブラウザでも開けます）
function openRandom(e, link) {
  const list = filtered();
  if (!list.length) { e.preventDefault(); toast("いまの条件に合う記事がありません"); return; }
  const it = list[Math.floor(Math.random() * list.length)];
  link.href = it.url;
  setTimeout(() => link.setAttribute("href", "#"), 0);
  setMark("rd", it.id, true);
  toast(`開きました：${it.title.length > 28 ? it.title.slice(0, 27) + "…" : it.title}`);
}

// 「収録方針」の、アクセス解析についての文を、集計しているかどうかで切り替える
for (const p of $("#aboutText").content.querySelectorAll("[data-analytics]")) p.hidden = (p.dataset.analytics === "on") !== analyticsOn;

/* ---------- 小窓（保存データの管理・収録方針・記事を追加） ---------- */

let modalBack = null;
function openModal(nodes) {
  modalBack = document.activeElement;
  $("#modalBody").replaceChildren(...nodes);
  const m = $("#modal");
  if (!m.open) m.showModal();
  $("#modalClose").focus();
}
function closeModal() { const m = $("#modal"); if (m.open) m.close(); }
$("#modalClose").addEventListener("click", closeModal);
$("#modal").addEventListener("click", (e) => { if (e.target === $("#modal")) closeModal(); });
$("#modal").addEventListener("close", () => { if (modalBack && document.contains(modalBack)) modalBack.focus(); modalBack = null; });

// 保存データの件数（小窓の上の5つ。オリジナルのセトリは、曲が1曲以上あるものだけ数える）。読み込んだあとや、別のタブで変わったときに書き直す
function countItems() {
  const count = (k) => Object.keys(S.marks[k]).length;
  return [["お気に入り", count("fv")], ["あとで読む", count("lt")], ["既読", count("rd")], ["参加した公演", attKeys().length], ["オリジナルのセトリ", readOriginals().length]]
    .map(([l, n]) => h("li", null, h("span", { text: l }), h("b", { text: `${n} 件` })));
}
function refreshCounts() { const ul = document.getElementById("backupCounts"); if (ul) ul.replaceChildren(...countItems()); }
attended.onChange(refreshCounts);

function showBackup() {
  const msg = h("p", { class: "msg", role: "status", id: "backupMsg" });
  const file = h("input", { type: "file", accept: ".json,application/json", hidden: true });
  const exportBtn = h("button", { type: "button", class: "btn primary", text: "ファイルに書き出す" });
  const importBtn = h("button", { type: "button", class: "btn", text: "ファイルから読み込む" });
  exportBtn.addEventListener("click", () => exportMarks(msg));
  importBtn.addEventListener("click", () => file.click());
  file.addEventListener("change", () => { if (file.files[0]) importMarks(file.files[0], msg); file.value = ""; });
  const nodes = [
    h("p", { class: "modal-eyebrow", text: "MY DATA" }),
    h("h2", { id: "modalTitle", text: "保存データの管理" }),
    h("ul", { class: "counts", id: "backupCounts" }, ...countItems()),
    h("p", { text: "「お気に入り」「あとで読む」「既読」「参加した公演」と、SET LIST で作った「オリジナルのセトリ」は、このブラウザだけに保存しています。機種変更やブラウザのデータ消去の前に、ファイルに書き出しておくことができます（5つとも書き出せます）。ほかの端末で使いたいときは、下の「ほかの端末に引き継ぐ」でリンク（QR コード）を作ってください（リンクでも5つとも引き継げます）。" }),
    h("div", { class: "panelbtns" }, exportBtn, importBtn), file, msg,
    transferBox()
  ];
  if (S.admin) {
    const off = h("button", { type: "button", class: "btn plain", text: "管理者モードをオフにする" });
    off.addEventListener("click", () => { setAdmin(false); closeModal(); });
    nodes.push(h("p", { class: "small-note", text: "この端末は管理者モードです。メニューに「運営管理」が出ています。" }), off);
  }
  openModal(nodes);
}

/* ---------- ほかの端末に引き継ぐ（リンク・QR コード。会員登録なし。しくみは transfer.js） ---------- */

function transferBox() {
  const make = h("button", { type: "button", class: "btn primary", text: "引き継ぎ用のリンクを作る" });
  const out = h("div", { class: "transfer-out", hidden: true });
  const tmsg = h("p", { class: "msg", role: "status" });
  make.addEventListener("click", async () => {
    const later = Object.keys(S.marks.lt), read = Object.keys(S.marks.rd), favorites = Object.keys(S.marks.fv), lives = attKeys(), originals = readOriginals();
    tmsg.classList.remove("err");
    if (!later.length && !read.length && !favorites.length && !lives.length && !originals.length) { tmsg.textContent = "まだ「お気に入り」も「あとで読む」も「既読」も「参加した公演」も「オリジナルのセトリ」もありません。"; return; }
    const url = location.origin + location.pathname + TRANSFER + await encodeMarks({ later, read, favorites, attended: lives, originals });
    const copy = h("button", { type: "button", class: "btn", text: "リンクをコピー" });
    const field = h("input", { type: "text", readonly: true, class: "transfer-url", "aria-label": "引き継ぎ用のリンク", value: url });
    copy.addEventListener("click", async () => {
      try { await navigator.clipboard.writeText(url); tmsg.textContent = "コピーしました。メモやメールで、引き継ぎたい端末に送ってください。"; }
      catch { field.select(); tmsg.textContent = "上のリンクを長押しして、コピーしてください。"; }
    });
    const kids = [];
    if (url.length <= 2200) {
      try {
        const { qrcode } = await import("./qrcode.js");
        const qr = qrcode(0, "L");
        qr.addData(url);
        qr.make();
        kids.push(h("img", { class: "transfer-qr", src: qr.createDataURL(4, 4), alt: "引き継ぎ用の QR コード" }),
          h("p", { class: "hint", text: "引き継ぎたい端末のカメラで、この QR コードを読み取ってください。" }));
      } catch { /* QR コードが作れなくても、リンクは使える */ }
    } else {
      kids.push(h("p", { class: "hint", text: "記録が多いので、QR コードは出せません。リンクをコピーして送ってください。" }));
    }
    kids.push(field, h("div", { class: "panelbtns" }, copy));
    out.replaceChildren(...kids);
    out.hidden = false;
    tmsg.textContent = `お気に入り ${favorites.length} 件・あとで読む ${later.length} 件・既読 ${read.length} 件・参加した公演 ${lives.length} 件・オリジナルのセトリ ${originals.length} 件のリンクを作りました。`;
  });
  return h("section", { class: "transfer" },
    h("h3", { text: "ほかの端末に引き継ぐ" }),
    h("p", { text: "スマホとパソコンなど、ほかの端末でも同じ記録を使いたいときに。リンク（QR コード）を作って、引き継ぎたい端末で開くと、そのブラウザに追加されます。会員登録は不要です。" }),
    h("p", { class: "small-note", text: "リンクに入っているのは記事の番号と、参加した公演の日付と、自分で作ったセトリ（ライブ名と曲名）だけで、名前などの個人情報は入っていません。リンクの中身はサーバーに送られず、運営にも記録されません。ただし、リンクを知っている人は同じ記録を読み込めます。" }),
    h("div", { class: "panelbtns" }, make), tmsg, out);
}

// 引き継ぎ用のリンクから開いたとき：このブラウザに追加してよいかを確かめてから読み込む
async function receiveTransfer() {
  const code = location.hash.slice(TRANSFER.length);
  history.replaceState(null, "", location.pathname + location.search);
  const data = await decodeMarks(code);
  if (!data) {
    openModal([h("p", { class: "modal-eyebrow", text: "TRANSFER" }), h("h2", { id: "modalTitle", text: "引き継ぎ" }),
      h("p", { text: "このリンクは読み込めませんでした。リンクが途中で切れていないか確かめてください。古いブラウザでは読み込めないことがあります。" })]);
    return;
  }
  const yes = h("button", { type: "button", class: "btn primary", text: "このブラウザに追加する" });
  const no = h("button", { type: "button", class: "btn", text: "やめる" });
  const msg = h("p", { class: "msg", role: "status" });
  no.addEventListener("click", closeModal);
  yes.addEventListener("click", () => {
    const add = (kind, list) => { let n = 0; for (const id of list) if (!S.marks[kind][id]) { S.marks[kind][id] = 1; n++; } return n; };
    const nf = add("fv", data.favorites), nl = add("lt", data.later), nr = add("rd", data.read);
    const na = attAdd(data.attended); // 参加した公演（リンクに入っていれば）
    const og = addOriginals(data.originals); // オリジナルのセトリ（リンクに入っていれば。同じものは二重に足さない）
    saveMarks();
    renderMenu();
    render();
    yes.remove(); no.textContent = "閉じる";
    msg.textContent = `追加しました（お気に入り ${nf} 件・あとで読む ${nl} 件・既読 ${nr} 件・参加した公演 ${na} 件・オリジナルのセトリ ${og.added} 件）。今ある記録はそのまま残ります。` + originalsNote(og);
  });
  openModal([
    h("p", { class: "modal-eyebrow", text: "TRANSFER" }),
    h("h2", { id: "modalTitle", text: "記録を引き継ぐ" }),
    h("ul", { class: "counts" },
      h("li", null, h("span", { text: "お気に入り" }), h("b", { text: `${data.favorites.length} 件` })),
      h("li", null, h("span", { text: "あとで読む" }), h("b", { text: `${data.later.length} 件` })),
      h("li", null, h("span", { text: "既読" }), h("b", { text: `${data.read.length} 件` })),
      h("li", null, h("span", { text: "参加した公演" }), h("b", { text: `${data.attended.length} 件` })),
      h("li", null, h("span", { text: "オリジナルのセトリ" }), h("b", { text: `${data.originals.length} 件` }))),
    h("p", { text: "ほかの端末の「お気に入り」「あとで読む」「既読」「参加した公演」「オリジナルのセトリ」を、このブラウザに追加しますか？ 今ある記録は消えません。" }),
    h("div", { class: "panelbtns" }, yes, no), msg
  ]);
}

// オリジナルのセトリを足したときの、ひとこと（足せなかったものがあるときだけ）
function originalsNote(r) {
  if (r.error) return " オリジナルのセトリは、このブラウザに保存できませんでした。";
  return (r.same ? ` 同じオリジナルのセトリ ${r.same} 件は、もうあるので足していません。` : "")
    + (r.full ? ` オリジナルのセトリは ${MAX_ORIGINALS} 件までなので、${r.full} 件は足せませんでした（SET LIST の「オリジナル」で、いらないセトリを消してからもう一度開いてください）。` : "");
}

function exportMarks(msg) {
  // バージョン5から、参加した公演（attended。公演日の印の名前）も入る
  // バージョン6から、オリジナルのセトリ（originals。形は originals.js の「運ぶ形」）も入る
  const data = { app: "radwimps-interview-index", version: 6, exportedAt: new Date().toISOString(), bookmarks: [], favorites: Object.keys(S.marks.fv), later: Object.keys(S.marks.lt), read: Object.keys(S.marks.rd), attended: attKeys(), originals: readOriginals() };
  const d = new Date();
  const name = `radwimps-archive-backup-${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}.json`;
  downloadFile(name, JSON.stringify(data, null, 2), "application/json");
  msg.classList.remove("err");
  msg.textContent = `お気に入り ${data.favorites.length} 件・あとで読む ${data.later.length} 件・既読 ${data.read.length} 件・参加した公演 ${data.attended.length} 件・オリジナルのセトリ ${data.originals.length} 件をファイルに書き出しました。`;
}
async function importMarks(file, msg) {
  try {
    const data = JSON.parse(await file.text());
    if (!data || data.app !== "radwimps-interview-index") throw new Error("not a backup");
    const ids = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === "string" && x.length < 160) : []);
    const add = (kind, list) => { let n = 0; for (const id of ids(list)) if (!S.marks[kind][id]) { S.marks[kind][id] = 1; n++; } return n; };
    const nf = add("fv", data.favorites); // 今の「お気に入り」（バージョン4から）
    const nl = add("lt", [...ids(data.later), ...ids(data.bookmarks)]), nr = add("rd", data.read); // 以前の「お気に入り（★）」は、あとで読むへ
    const na = attAdd(data.attended); // バージョン5から
    const og = addOriginals(cleanPacked(data.originals)); // バージョン6から
    saveMarks();
    render();
    msg.classList.remove("err");
    msg.textContent = `読み込みました（お気に入り ${nf} 件・あとで読む ${nl} 件・既読 ${nr} 件・参加した公演 ${na} 件・オリジナルのセトリ ${og.added} 件を追加）。今ある記録はそのまま残ります。` + originalsNote(og);
    refreshCounts();
  } catch {
    msg.classList.add("err");
    msg.textContent = "このファイルは読み込めませんでした。このサイトで書き出したバックアップファイルを選んでください。";
  }
}

function showAbout() {
  const nodes = [
    h("p", { class: "modal-eyebrow", text: "ABOUT" }),
    h("h2", { id: "modalTitle", text: "収録方針と出典について" }),
    ...$("#aboutText").content.cloneNode(true).children // 文章は articles.html の <template id="aboutText"> にあります
  ];
  if (hasFeedback) nodes.push(h("p", null, "記事の誤りやリンク切れ、掲載についてのお問い合わせ（削除のご依頼など）は、", h("a", { href: feedbackUrl({ kind: KIND.error, title: "記事の誤り・リンク切れのお知らせ" }), target: "_blank", rel: "noopener noreferrer", text: "こちらから知らせてください" }), usesForm ? "（アカウントは不要です）。" : "（GitHub のアカウントが必要です）。"));
  if (S.updated) nodes.push(h("p", { class: "small-note", text: `最終更新：${S.updated}` }));
  openModal(nodes);
}

function showAdd() {
  if (S.admin) { closeModal(); location.hash = "admin-add"; return; }
  const url = h("input", { id: "addUrl", type: "url", inputmode: "url", autocomplete: "off", placeholder: "https://" });
  const title = h("input", { id: "addTitle", type: "text", autocomplete: "off" });
  const note = h("textarea", { id: "addNote", rows: "3" });
  const send = h("a", { class: "btn primary", target: "_blank", rel: "noopener noreferrer", "aria-disabled": "true", text: usesForm ? "フォームで送る" : "GitHub で送る" });
  const hint = h("p", { class: "hint" });
  const update = () => {
    const u = url.value.trim(), t = title.value.trim(), n = note.value.trim();
    send.removeAttribute("href");
    send.setAttribute("aria-disabled", "true");
    if (!hasFeedback) { hint.textContent = "このページから送るには、サイトを GitHub Pages で公開している必要があります。"; return; }
    if (!/^https?:\/\/\S+$/i.test(u)) { hint.textContent = u ? "URL は https:// から始まる形で入れてください。" : usesForm ? "記事の URL を入れると、送れるようになります。" : "記事の URL を入れると、送れるようになります。送るには GitHub のアカウント（無料）が必要です。"; return; }
    send.href = feedbackUrl({ kind: KIND.add, title: "記事の追加のお願い：" + (t || u), page: `${t || "（タイトル不明）"}\n${u}`, content: n });
    send.removeAttribute("aria-disabled");
    hint.textContent = usesForm ? "押すとフォームが開きます。内容を確かめて「送信」を押すと送られます（アカウントは不要です）。" : "押すと GitHub の画面が開きます。内容を確かめて「Submit new issue」を押すと送られます（GitHub のアカウントが必要です）。";
  };
  for (const el of [url, title, note]) el.addEventListener("input", update);
  send.addEventListener("click", (e) => { if (send.getAttribute("aria-disabled") === "true") e.preventDefault(); });
  const form = h("form", { class: "addform", novalidate: true },
    h("label", { for: "addUrl" }, "記事の URL（必須）", url),
    h("label", { for: "addTitle" }, "タイトル（わかれば）", title),
    h("label", { for: "addNote" }, "ひとこと（任意）", note),
    send, hint);
  form.addEventListener("submit", (e) => e.preventDefault());
  update();
  openModal([
    h("p", { class: "modal-eyebrow", text: "ADD AN ARTICLE" }),
    h("h2", { id: "modalTitle", text: "記事を追加する" }),
    h("p", { text: "この索引に載っていないインタビューやライブレポートを見つけたら、教えてください。運営が中身を確かめてから追加します。" }),
    form
  ]);
}

/* ---------- 運営管理（#admin） ---------- */

// GitHub のリポジトリの URL（運営管理のリンクに使います。見つけ方は feedback.js の repoUrl）
const REPO = repoUrl();

// ほかのサイトの中に埋め込まれて（iframe で）表示されているか。
// そのときは運営管理を動かしません（見えない枠の上から、保存のボタンを押させる手口を防ぐため）。
const FRAMED = (() => { try { return window.self !== window.top; } catch { return true; } })();

let adminEditor = null, adminLoading = null, adminOpenNew = false;
// 記事の管理（assets/admin.js）を読み込む。運営管理を開いたときと、記事のカードの「直す」を押したときだけ
function loadAdmin() {
  if (adminEditor) return Promise.resolve(adminEditor);
  if (!adminLoading) adminLoading = import("./admin.js").then((m) => {
    adminEditor = m.mountAdmin($("#adminEditor"), { repo: REPO, toast, onSaved: (text) => { ingest(text); applyHistTags(); render(); }, onChange: listPendingBar });
    return adminEditor;
  }).catch(() => {
    $("#adminEditor").replaceChildren(h("p", { class: "msg err", text: "記事の管理を読み込めませんでした。ページを開き直してください。" }));
    toast("記事の管理を読み込めませんでした。ページを開き直してください");
    adminLoading = null;
    return null;
  });
  return adminLoading;
}
// 記事一覧で「直す」から直したとき：保存していない変更があれば、画面の下に帯を出す（保存は運営管理の「GitHub に保存」で）
let pendingMode = "github";
function listPendingBar(n, mode) {
  if (mode) pendingMode = mode;
  let bar = $("#listPending");
  document.body.classList.toggle("has-pending", !!n && S.page !== "admin");
  if (!n || S.page === "admin") { if (bar) bar.hidden = true; return; }
  if (!bar) {
    bar = h("div", { class: "list-pending", id: "listPending", role: "region", "aria-label": "保存していない記事の変更" });
    document.body.append(bar);
  }
  // 保存せずに試しているときは、GitHub には保存できないので、ファイルに書き出す案内にする
  bar.replaceChildren(h("span", { text: pendingMode === "practice" ? `保存せずに試している記事の変更 ${n} 件` : `保存していない記事の変更 ${n} 件` }),
    h("a", { class: "btn primary", href: "#admin", text: pendingMode === "practice" ? "運営管理で書き出す →" : "運営管理で保存する →" }));
  bar.hidden = false;
}
function renderAdmin() {
  if (FRAMED) {
    $("#adminOnView").hidden = true;
    $("#adminOffView").hidden = false;
    $("#adminOffView").replaceChildren(h("p", { class: "msg err", text: "運営管理は、ほかのサイトの中に表示されているときは使えません。このサイトを直接開いてください。" }));
    return;
  }
  $("#adminOffView").hidden = S.admin;
  $("#adminOnView").hidden = !S.admin;
  if (!S.admin) return;
  // 記事の管理（assets/admin.js）は、運営管理を開いたときだけ読み込む
  const wantNew = adminOpenNew;
  adminOpenNew = false;
  if (wantNew) history.replaceState(null, "", location.pathname + location.search + "#admin");
  loadAdmin().then((ed) => { if (wantNew) ed?.openNew(); });
  const stats = $("#admStats"), issuesBox = $("#admIssues"), links = $("#admLinks");
  if (!S.parsed) { stats.replaceChildren(h("li", { text: "記事データを読み込んでいます…" })); return; }
  const all = S.parsed.items;
  const n = (state) => all.filter((it) => it.state === state).length;
  const pub = S.items.length, vids = S.items.filter((it) => it.kind === VIDEO_KIND).length, radio = S.items.filter((it) => it.kind === RADIO_KIND).length;
  const withSummary = S.items.filter((it) => it.summary).length;
  stats.replaceChildren(
    h("li", null, h("span", { text: "公開" }), h("b", { text: `${pub} 件` }), h("small", { text: `記事 ${pub - vids - radio}・動画 ${vids}・ラジオ ${radio}` })),
    h("li", null, h("span", { text: "非表示" }), h("b", { text: `${n("非表示")} 件` })),
    h("li", null, h("span", { text: "リンク切れ" }), h("b", { text: `${n("リンク切れ")} 件` })),
    h("li", null, h("span", { text: "説明あり" }), h("b", { text: `${withSummary} 件` }), h("small", { text: `公開中の記事のうち` })));
  const { errors, warnings } = S.parsed;
  const lines = (list, label, cls) => list.slice(0, 30).map((e) => h("li", { class: cls, text: `${label}（${e.line} 行目）${e.msg}` }));
  issuesBox.replaceChildren(errors.length || warnings.length
    ? h("div", { class: "admissues" },
        h("p", { class: "hint", text: `書式チェック：直す必要がある問題 ${errors.length} 件・注意 ${warnings.length} 件（行の番号は articles.csv の行です）` }),
        h("ul", null, ...lines(errors, "直してください", "e"), ...lines(warnings, "注意", "w")))
    : h("p", { class: "ok", text: "書式チェック：問題はありません。" }));
  const L = (href, label, sub, external) => h("li", null, h("a", { href, target: external ? "_blank" : null, rel: external ? "noopener noreferrer" : null },
    h("span", { text: label }), sub ? h("small", { text: sub }) : null));
  links.replaceChildren(...[
    L("maker.html", "記事データ作成ツール", "articles.csv に貼り付ける1行だけを作ります（GitHub で直接編集するとき用）"),
    REPO ? L(`${REPO}/edit/main/data/articles.csv`, "記事データを GitHub で編集する", "articles.csv を開いて、行を貼り付け・修正します", true) : null,
    REPO ? L(`${REPO}/issues`, "届いた依頼・お知らせを見る", "記事の追加のお願いや、リンク切れのお知らせ（GitHub の Issues）", true) : null,
    REPO ? L(`${REPO}/actions`, "サイトの更新とリンク確認の結果", "GitHub の Actions", true) : null,
    REPO ? L(`${REPO}/blob/main/docs/manual.md`, "運用マニュアル", "記事の追加や、困ったときの手順", true) : null
  ].filter(Boolean));
  $("#admRepoNote").hidden = !!REPO;
  renderAnalytics();
}
// 運営管理の「アクセス状況」（集計のしくみは assets/analytics.js。グラフは assets/stats.js を、開いたときだけ読み込みます）
let statsView = null, statsLoading = false;
function renderAnalytics() {
  const box = $("#admAnalytics");
  if (analyticsOn) {
    if (statsView || statsLoading) return;
    statsLoading = true;
    box.replaceChildren(h("p", { class: "hint", text: "読み込んでいます…" }));
    import("./stats.js").then((m) => { statsView = m.mountStats(box, { dashboardUrl: DASHBOARD_URL }); })
      .catch(() => {
        box.replaceChildren(h("p", { class: "msg err", text: "アクセス状況を読み込めませんでした。ページを開き直してください。" }),
          h("ul", { class: "admlinks" }, h("li", null, h("a", { href: DASHBOARD_URL, target: "_blank", rel: "noopener noreferrer" }, h("span", { text: "Cloudflare の画面で見る" })))));
      })
      .finally(() => { statsLoading = false; });
  } else {
    box.replaceChildren(
      h("p", { text: "まだ集計していません。無料の Cloudflare Web Analytics に登録して、出てきた「token」を assets/config.js の analytics に書くと、集計が始まります（Cookie は使わず、個人情報も集めません）。" }),
      REPO ? h("ul", { class: "admlinks" }, h("li", null, h("a", { href: `${REPO}/blob/main/docs/manual.md#13-5-アクセス数を集計するcloudflare-web-analytics`, target: "_blank", rel: "noopener noreferrer" },
        h("span", { text: "集計の始め方（マニュアル13-5）" }), h("small", { text: "登録から設定まで、10分ほどです" })))) : null);
  }
}
function setAdmin(on) {
  S.admin = on;
  setAdminDevice(on);
  render();
  toast(on ? "この端末を管理者モードにしました" : "管理者モードをオフにしました");
}

/* ---------- ボタン（data-act）の共通の受け口 ---------- */

document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-act]");
  if (!b || b.closest("#grid")) return;
  const act = b.dataset.act;
  if (act === "reset") { resetFilters(); render(); scrollToList(); }
  else if (act === "random") openRandom(e, b);
  else if (act === "backup") { setMenuOpen(false, { focusBack: false }); showBackup(); }
  else if (act === "about") showAbout();
  else if (act === "add") { setMenuOpen(false, { focusBack: false }); showAdd(); }
  else if (act === "admin-on") setAdmin(true);
  else if (act === "admin-off") setAdmin(false);
});

/* ---------- 通知 ---------- */

let toastTimer = null;
function toast(msg) {
  const t = $("#toast");
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("show"), 1800);
}

/* ---------- はじめに ---------- */

function onHash() {
  const r = readHash();
  S.page = r.page;
  listPendingBar(adminEditor ? adminEditor.pending() : 0); // 運営管理では帯を出さない（運営管理の画面に、保存のボタンがあるため）
  if (r.openNew) adminOpenNew = true;
  if (r.clear) history.replaceState(null, "", location.pathname + location.search);
  render();
  if (r.page === "admin") { window.scrollTo(0, 0); $("#adminTitle").focus({ preventScroll: true }); }
  if (r.dialog === "add") { history.replaceState(null, "", location.pathname + location.search); showAdd(); }
  if (r.dialog === "backup") { history.replaceState(null, "", location.pathname + location.search); showBackup(); }
}
window.addEventListener("hashchange", () => { if (location.hash.startsWith(TRANSFER)) receiveTransfer(); else if (location.hash !== "#archive") onHash(); });

if (hasFeedback) {
  $("#report").href = feedbackUrl({ kind: KIND.error, title: "記事の誤り・リンク切れのお知らせ" });
  $("#report").hidden = false;
}
setupBeta($("#listView"));
saveMarks(); // 以前の「お気に入り」を「あとで読む」にまとめた結果を保存
const transferOpen = location.hash.startsWith(TRANSFER);
readURL();
S.lastEntry = entryOfState();
if (transferOpen) { render(); receiveTransfer(); } else onHash();
loadData();
