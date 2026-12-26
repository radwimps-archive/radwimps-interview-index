// assets/originals.js
// SET LIST の「オリジナル」タブで作ったセトリ（作るのは assets/setlist-original.js）を、
// 引き継ぎ用のリンク（transfer.js）とバックアップファイル（記事一覧の「保存データの管理」・旧サイトの案内 moved.js）で運ぶための処理です。
//
// 運ぶ形（短くするため、名前は1文字）：
//   [{ n: ライブ名, m: 名前の付け方（"name"・"untitled"・"none"・""）, i: [[曲名], [曲名, 名義], …] }, …]
//   ・名義が空（RADWIMPS）の曲は [曲名] だけにします
//   ・セトリの id と「いま選んでいるセトリ」は運びません（受け取った側で新しく振ります）
//   ・曲が1曲もないセトリは運びません
// 受け取った側では、今あるセトリはそのまま残し、うしろに足します。名前・名前の付け方・曲順がまったく同じセトリは、二重に足しません。
// ※ 画面（ブラウザ）の部品は使わないので、node --test でもテストできます（tests/originals.test.mjs）。

export const ORIGINALS_STORE = "radwimps-interview-index:originals";
export const MAX_LISTS = 50, MAX_ITEMS = 100, MAX_NAME = 60;
const MODES = ["name", "untitled", "none"];
const MAX_TITLE = 200, MAX_ARTIST = 40;

const str = (v, max) => (typeof v === "string" ? v.slice(0, max) : "");
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const sameKey = (l) => JSON.stringify([l.n, l.m, l.i]);

// 運ばれてきた形を、使える形にそろえる（壊れていても落ちないように）。戻り値：[{ n, m, i }]
export function cleanPacked(v) {
  const out = [], seen = new Set();
  for (const l of Array.isArray(v) ? v.slice(0, MAX_LISTS * 2) : []) {
    if (!l || typeof l !== "object") continue;
    const i = [];
    for (const x of Array.isArray(l.i) ? l.i.slice(0, MAX_ITEMS) : []) {
      const t = Array.isArray(x) ? str(x[0], MAX_TITLE) : "";
      if (!t.trim()) continue;
      const a = str(x[1], MAX_ARTIST);
      i.push(a ? [t, a] : [t]);
    }
    if (!i.length) continue;
    const p = { n: str(l.n, MAX_NAME), m: MODES.includes(l.m) ? l.m : "", i };
    const k = sameKey(p);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(p);
    if (out.length >= MAX_LISTS) break;
  }
  return out;
}

// 保存してある中身（{ cur, lists: [{ id, name, mode, items: [{ t, a }] }] }）→ 運ぶ形
export function packOriginals(raw) {
  const lists = Array.isArray(raw?.lists) ? raw.lists : [];
  return cleanPacked(lists.map((l) => ({
    n: l?.name, m: l?.mode,
    i: (Array.isArray(l?.items) ? l.items : []).map((x) => [x?.t, x?.a])
  })));
}

// 今の保存（raw）に、運ばれてきたセトリ（packed）を足した中身を作る。
// 戻り値：{ store: 保存する中身, added: 足した数, same: 同じものがあって足さなかった数, full: いっぱいで足せなかった数 }
export function mergeOriginals(raw, packed, makeId = uid) {
  const lists = [], ids = new Set(), have = new Set();
  for (const l of Array.isArray(raw?.lists) ? raw.lists.slice(0, MAX_LISTS) : []) {
    if (!l || typeof l !== "object") continue;
    lists.push(l);
    if (typeof l.id === "string") ids.add(l.id);
    have.add(sameKey(packOriginals({ lists: [l] })[0] || { n: "", m: "", i: [] }));
  }
  let added = 0, same = 0, full = 0;
  for (const p of cleanPacked(packed)) {
    if (have.has(sameKey(p))) { same++; continue; }
    if (lists.length >= MAX_LISTS) { full++; continue; }
    let id;
    do id = makeId(); while (ids.has(id) || !/^[a-z0-9]{1,40}$/.test(id));
    ids.add(id);
    have.add(sameKey(p));
    lists.push({ id, name: p.n, mode: p.m, items: p.i.map(([t, a]) => ({ t, a: a || "" })) });
    added++;
  }
  const cur = lists.some((l) => l.id === raw?.cur) ? raw.cur : lists[0]?.id || "";
  return { store: { v: 1, cur, lists }, added, same, full };
}

// このブラウザに保存してあるセトリを、運ぶ形で読む（読めないときは []）
export function readOriginals(storage = globalThis.localStorage) {
  try { return packOriginals(JSON.parse(storage.getItem(ORIGINALS_STORE))); } catch { return []; }
}

// このブラウザに足す。戻り値は mergeOriginals と同じ（保存できなかったときは added: 0 と error: true）
export function addOriginals(packed, storage = globalThis.localStorage) {
  let raw = null;
  try { raw = JSON.parse(storage.getItem(ORIGINALS_STORE)); } catch { raw = null; }
  const r = mergeOriginals(raw, packed);
  if (!r.added) return r;
  try { storage.setItem(ORIGINALS_STORE, JSON.stringify(r.store)); return r; } catch { return { ...r, added: 0, error: true }; }
}
