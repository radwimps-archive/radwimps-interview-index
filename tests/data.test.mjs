// tests/data.test.mjs
// assets/data.js（CSV の読み取り）のテストです。プログラムを直したときに、読み取りが変わっていないかを確かめます。
// ・GitHub に変更を保存すると、サイトを公開する前に自動で実行されます（失敗すると公開を止めます）。
// ・自分のパソコンで動かす場合（Node.js が必要。追加のインストールは不要）：
//     node --test
// ※ データ（data フォルダの CSV）の書き間違いは、ここではなく tools/validate.mjs がチェックします。

import test from "node:test";
import assert from "node:assert/strict";
import { parseCSV, youtubeId, parseVideos, parseHistory, parseArticles, parseSetlists, splitSong, songKey, toCSVLine } from "../assets/data.js";

const HISTORY_HEAD = "年,月,日,終了年,終了月,終了日,カテゴリ,出来事,補足,特設サイト,タワーレコード,動画";
const history = (...rows) => parseHistory([HISTORY_HEAD, ...rows].join("\n"));

test("parseCSV：BOM・引用符・項目の中の改行と、行番号", () => {
  const { rows, lines, unclosedQuote } = parseCSV('﻿a,b\n"x, y","1行目\n2行目"\n"say ""hi""",z\n');
  assert.deepEqual(rows, [["a", "b"], ["x, y", "1行目\n2行目"], ['say "hi"', "z"]]);
  assert.deepEqual(lines, [1, 2, 4]);
  assert.equal(unclosedQuote, false);
  assert.equal(parseCSV('a,"b\n').unclosedQuote, true);
});

test("toCSVLine：カンマや引用符を含む項目を囲む", () => {
  assert.equal(toCSVLine(["a", "b,c", 'd"e', ""]), 'a,"b,c","d""e",');
});

test("youtubeId：いろいろな形の URL から、動画の id を取り出す", () => {
  const id = "XRnX65LDRoU";
  for (const url of [
    `https://www.youtube.com/watch?v=${id}`, `https://youtube.com/watch?v=${id}&t=30s`, `https://m.youtube.com/watch?v=${id}`,
    `https://music.youtube.com/watch?v=${id}`, `https://youtu.be/${id}?si=abc`, `https://www.youtube.com/shorts/${id}`,
    `https://www.youtube.com/embed/${id}`, `https://www.youtube-nocookie.com/embed/${id}`, `https://www.youtube.com/live/${id}`
  ]) assert.equal(youtubeId(url), id, url);
});

test("youtubeId：YouTube の動画でないものは null", () => {
  for (const v of ["", "https://example.com/watch?v=XRnX65LDRoU", "https://www.youtube.com/@radwimps", "https://youtu.be/short", "not a url"]) {
    assert.equal(youtubeId(v), null, v);
  }
  // id だけの書き方は、allowId を付けたときだけ受け付ける（記事の URL 欄では受け付けない）
  assert.equal(youtubeId("XRnX65LDRoU"), null);
  assert.equal(youtubeId("XRnX65LDRoU", { allowId: true }), "XRnX65LDRoU");
});

test("parseVideos：ラベルを省くと MV。読めない部分は bad に入る", () => {
  const { videos, bad } = parseVideos("XRnX65LDRoU | MV「光」=WuU6C8oXzIA | 予告編=https://www.youtube.com/watch?v=k4xGqY5IDBE | ライブ映像=abc");
  assert.deepEqual(videos, [
    { label: "MV", id: "XRnX65LDRoU" }, { label: "MV「光」", id: "WuU6C8oXzIA" }, { label: "予告編", id: "k4xGqY5IDBE" }
  ]);
  assert.deepEqual(bad, ["ライブ映像=abc"]);
  assert.deepEqual(parseVideos(""), { videos: [], bad: [] });
});

test("parseHistory：古い順に並べ、2つ以上のカテゴリを読む", () => {
  const r = history(
    "2016,8,26,,,,映画・タイアップ,映画公開,,https://www.kiminona.com/,,",
    "2015,9,23,,,,バンドの出来事、山口智史・VXD,休養を発表,,,,",
    "2015,,,,,,リリース,年だけの出来事,,,,",
    "2015,10,9,2015,10,23,ライブ・ツアー,ツアー,,,,MV=XRnX65LDRoU"
  );
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.warnings, []);
  assert.deepEqual(r.events.map((e) => e.title), ["年だけの出来事", "休養を発表", "ツアー", "映画公開"]);
  const [, rest, tour, movie] = r.events;
  assert.deepEqual(rest.cats.map((c) => c.slug), ["band", "vxd"]);
  assert.deepEqual([tour.y, tour.m, tour.d, tour.ey, tour.em, tour.ed], [2015, 10, 9, 2015, 10, 23]);
  assert.deepEqual(tour.videos, [{ label: "MV", id: "XRnX65LDRoU" }]);
  assert.equal(movie.site, "https://www.kiminona.com/");
  assert.equal(rest.line, 3); // CSV の3行目
});

test("parseHistory：カテゴリの書き間違いはエラー（表示は「バンドの出来事」）、空欄は注意", () => {
  const r = history("2020,1,1,,,,バンドのできごと,まちがい,,,,", "2020,1,2,,,,,空欄,,,,");
  assert.equal(r.errors.length, 1);
  assert.match(r.errors[0].msg, /カテゴリ「バンドのできごと」は使えません/);
  assert.equal(r.warnings.length, 1);
  assert.match(r.warnings[0].msg, /カテゴリが空欄/);
  assert.deepEqual(r.events.map((e) => e.cats[0].slug), ["band", "band"]);
});

test("parseHistory：関連リンク（記事:id と ラベル=URL）を読み、書き間違いはエラー。formatHistoryLinks で書き戻せる", async () => {
  const { formatHistoryLinks, parseHistoryLinks, checkHistoryLinks } = await import("../assets/data.js");
  const head = HISTORY_HEAD + ",関連リンク";
  const r = parseHistory([head,
    "2020,1,1,,,,リリース,リンクあり,,,,,記事:na-001 | 公式ニュース=https://radwimps.jp/news/1",
    "2020,1,2,,,,リリース,書き間違い,,,,,公式=http://example.com | ただの文字"].join("\n"));
  assert.deepEqual(r.events[0].links, [{ type: "article", id: "na-001" }, { type: "url", label: "公式ニュース", url: "https://radwimps.jp/news/1" }]);
  assert.equal(r.errors.length, 2, "http:// と、形のちがう文字はエラー");
  assert.equal(r.events.length, 2, "出来事は残す");
  assert.equal(formatHistoryLinks(r.events[0].links), "記事:na-001 | 公式ニュース=https://radwimps.jp/news/1");
  assert.deepEqual(parseHistoryLinks(formatHistoryLinks([{ type: "url", label: "A|B", url: "https://x.jp/" }])).links, [{ type: "url", label: "A B", url: "https://x.jp/" }]);
  const w = checkHistoryLinks(r.events, [{ id: "zz", state: "公開", title: "x" }]);
  assert.equal(w.length, 1);
  assert.match(w[0].msg, /na-001/);
  assert.equal(checkHistoryLinks(r.events, [{ id: "na-001", state: "非表示", title: "記事A" }])[0].msg.includes("非表示"), true);
});

test("parseHistory：タグ（#区切り・「、」区切り）を読み、検索の文字に入れる。長すぎるタグはエラー", async () => {
  const { parseHistoryTags, formatHistoryTags, historySearchText } = await import("../assets/data.js");
  const head = HISTORY_HEAD + ",関連リンク,タグ";
  const r = parseHistory([head,
    "2015,10,9,,,,ライブ・ツアー,10周年ツアー開催,,,,,,#胎盤ツアー #対バン",
    `2015,10,10,,,,ライブ・ツアー,長いタグ,,,,,,#${"あ".repeat(41)}`].join("\n"));
  assert.deepEqual(r.events[0].tags, ["胎盤ツアー", "対バン"]);
  assert.equal(r.errors.length, 1);
  assert.match(historySearchText(r.events[0]), /胎盤ツアー/);
  assert.deepEqual(parseHistoryTags("胎盤、対バン、胎盤").tags, ["胎盤", "対バン"]);
  assert.equal(formatHistoryTags(["胎盤 ツアー", "#横浜"]), "#胎盤 ツアー #横浜");
  assert.deepEqual(parseHistoryTags("#a、#b").tags, ["a", "b"], "# と「、」を混ぜて書いても分ける");
  const { matchHistory } = await import("../assets/data.js");
  const t = parseHistory([head, "2015,10,9,,,,ライブ・ツアー,ライブ,,,,,,#1月公演"].join("\n")).events[0];
  assert.equal(matchHistory(t, "1月公演", (txt, q) => txt.includes(q)), true, "日付の形を含むタグでも見つかる");
});

test("historyShows・historySiteLinks：歩みのライブの出来事に入る公演と、特設サイトのリンク（SET LIST と共通）", async () => {
  const { historyShows, historySiteLinks, linkHistorySites } = await import("../assets/data.js");
  const head = HISTORY_HEAD + ",関連リンク,タグ";
  const ev = parseHistory([head,
    "2017,2,25,2017,5,10,ライブ・ツアー,「Human Bloom Tour 2017」開催,,https://radwimps.jp/live/9128/,,,,#HBT",
    "2017,3,1,,,,リリース,シングル,,,,,,"].join("\n")).events;
  const lives = [{ y: 2017, m: 2, d: 25, name: "Human Bloom Tour 2017" }, { y: 2017, m: 3, d: 2, name: "Human Bloom Tour 2017" },
    { y: 2017, m: 3, d: 5, name: "フェス" }, { y: 2017, m: 6, d: 1, name: "別" }];
  assert.deepEqual(historyShows(ev[0], lives).map((l) => l.d), [25, 2], "期間の中でいちばん公演が多いツアーだけ");
  assert.deepEqual(historyShows(ev[1], lives), [], "ライブ・ツアーでない出来事は公演につながない");
  const sites = [{ state: "公開", y: 2017, m: 2, d: 25, name: "Human Bloom Tour 2017", kind: "ライブ・ツアー", url: "https://radwimps.jp/hbt/", closed: true, archive: "https://web.archive.org/web/2017/https://radwimps.jp/hbt/" }];
  const linked = linkHistorySites(ev, sites);
  const links = historySiteLinks(linked[0]);
  assert.equal(links[0].label, "公式ページ");
  assert.ok(links.some((x) => x.label.includes("保存版") && x.href.startsWith("https://web.archive.org/")), "公開終了の特設サイトは保存版へ");
  // 見出しのリンクが「非表示」の特設サイトと同じなら、見出しのリンクも出さない
  const hiddenLinked = linkHistorySites(ev, [{ state: "非表示", y: 2017, m: 2, d: 25, name: "x", kind: "ライブ・ツアー", url: "https://radwimps.jp/live/9128/" }]);
  assert.equal(hiddenLinked[0].site, "");
  // 関連リンク：記事は公開している記事だけ、ほかのページはそのまま
  const { historyLinkItems } = await import("../assets/data.js");
  const items = historyLinkItems({ links: [{ type: "article", id: "a1" }, { type: "article", id: "nai" }, { type: "url", label: "公式", url: "https://radwimps.jp/" }] },
    new Map([["a1", { id: "a1", url: "https://example.com/a1", title: "記事A", media: "媒体", format: "video" }]]));
  assert.deepEqual(items.map((x) => [x.kind, x.title]), [["動画", "記事A"], ["", "公式"]]);
});

test("タグの共通化：出来事の「」の名前と、関連リンクの記事にタグを結びつける", async () => {
  const { historyTagIndex, tagsForNames, tagsForArticle, tagSearchWords } = await import("../assets/data.js");
  const head = HISTORY_HEAD + ",関連リンク,タグ";
  const ev = parseHistory([head,
    "2017,10,18,,,,リリース,映像作品「Human Bloom Tour 2017」リリース,,,,,記事:a1,#HBT",
    "2025,3,31,,,,映画・タイアップ,『あんぱん』放送開始,,,,,,#朝ドラ"].join("\n")).events;
  const idx = historyTagIndex(ev);
  assert.deepEqual(tagsForNames(idx, ["Human Bloom Tour 2017"]), ["HBT"], "ツアー名と同じ名前（大文字小文字・空白のちがいは気にしない）");
  assert.deepEqual(tagsForNames(idx, ["humanbloom tour2017"]), ["HBT"]);
  assert.deepEqual(tagsForNames(idx, ["Human Bloom"]), [], "名前の一部だけでは結びつけない");
  assert.deepEqual(tagsForArticle(idx, { id: "a1", tags: [], title: "x" }), ["HBT"], "関連リンクでつないだ記事");
  assert.deepEqual(tagsForArticle(idx, { id: "b", tags: ["あんぱん"], title: "y" }), ["朝ドラ"], "記事のタグが名前と同じ");
  assert.deepEqual(tagsForArticle(idx, { id: "c", tags: [], title: "全国ツアー『Human Bloom Tour 2017』開幕" }), ["HBT"], "タイトルの『』の名前");
  assert.equal(tagSearchWords(["HBT"]), "HBT #HBT");
});

test("parseHistory：年や出来事がない行はエラーになり、年表に入らない", () => {
  const r = history(",5,1,,,,リリース,年がない,,,,", "2020,5,1,,,,リリース,,,,,", "2020,13,1,,,,リリース,月がおかしい,,,,");
  assert.equal(r.errors.length, 3);
  assert.equal(r.events.length, 0);
});

test("parseHistory：動画の書き間違いはエラー（出来事は残す）。リンクの書き間違いは注意", () => {
  const r = history(
    "2020,1,1,,,,リリース,動画まちがい,,,,MV=xyz",
    "2020,1,2,,,,リリース,サイトが http,,http://example.com/,,",
    "2020,1,3,,,,リリース,タワレコの列にほかのサイト,,,https://www.universal-music.co.jp/radwimps/,"
  );
  assert.equal(r.errors.length, 1);
  assert.match(r.errors[0].msg, /動画「MV=xyz」の書き方が正しくありません/);
  assert.equal(r.warnings.length, 2);
  assert.equal(r.events.length, 3);
  assert.equal(r.events[1].site, ""); // https でないリンクは使わない
});

test("parseHistory：見出しに必要な列がないとエラー", () => {
  const r = parseHistory("年,月,日\n2020,1,1");
  assert.ok(r.errors.some((e) => /「出来事」の列がありません/.test(e.msg)));
  assert.equal(r.events.length, 0);
});

test("parseArticles：最小限の行を読み、YouTube の URL には種類の注意を出す", () => {
  const head = "状態,年,月,日,媒体,種類,カテゴリ,タイトル,URL";
  const r = parseArticles([head,
    "公開,2024,5,1,音楽ナタリー,インタビュー,,タイトルA,https://natalie.mu/music/interview/1",
    "公開,2024,5,2,YouTube,インタビュー,,タイトルB,https://www.youtube.com/watch?v=XRnX65LDRoU"
  ].join("\n"));
  assert.deepEqual(r.errors, []);
  assert.equal(r.items.length, 2);
  assert.equal(r.items[0].format, "text");
  assert.ok(r.warnings.some((w) => w.line === 3 && /YouTube の URL です/.test(w.msg)));
});

test("parseArticles：種類で、どのタブに出るかが決まる（ラジオは YouTube の URL でも注意を出さない）", () => {
  const head = "状態,年,月,日,媒体,種類,カテゴリ,タイトル,URL";
  const r = parseArticles([head,
    "公開,2025,11,15,TOKYO FM / YouTube,ラジオ,人物・素顔,ラジオの放送回,https://www.youtube.com/watch?v=pt_KQPp1MIc",
    "公開,2025,11,16,YouTube,動画,人物・素顔,動画,https://youtu.be/XRnX65LDRoU",
    "公開,2025,11,17,TOKYO FM,番組・会見,人物・素顔,放送の文字のレポート,https://www.tfm.co.jp/",
    "公開,2025,11,18,RADWIMPS公式,お知らせ,新作リリース,発売のお知らせ,https://radwimps.jp/"
  ].join("\n"));
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.warnings, []);
  assert.deepEqual(r.items.map((it) => [it.kind, it.format]), [["ラジオ", "radio"], ["動画", "video"], ["番組・会見", "text"], ["リリース情報", "release"]]);
});

test("parseArticles：見出しに必要な列がないとエラー", () => {
  const r = parseArticles("状態,年\n公開,2024");
  assert.ok(r.errors.some((e) => /「タイトル」の列がありません/.test(e.msg)));
});

/* ---------- 楽曲一覧（songs.csv） ---------- */
import { parseSongs } from "../assets/data.js";
const SONG_HEAD = "曲名,初めて出た作品,種類,年,月,日,アルバム,タイアップ,歌詞URL,メモ";
const songsOf = (...rows) => parseSongs([SONG_HEAD, ...rows].join("\n"));

test("parseSongs：発売日の順に並べ、歌詞サイトの URL だけをリンクにする", () => {
  const r = songsOf(
    "賜物,賜物,配信,2025,4,18,あにゅー,NHK 連続テレビ小説『あんぱん』主題歌,https://www.uta-net.com/song/1/,",
    "有心論,有心論,シングル,2006,7,26,,,https://example.com/lyrics/yushinron,");
  assert.deepEqual(r.songs.map((s) => s.title), ["有心論", "賜物"]);
  assert.equal(r.songs[1].lyrics, "https://www.uta-net.com/song/1/");
  assert.equal(r.songs[0].lyrics, "", "許諾の確かでないサイトの URL はリンクにしない");
  assert.equal(r.errors.length, 0);
  assert.equal(r.warnings.length, 1);
});

test("parseSongs：長いメモ（歌詞の書き写しを防ぐ）・使えない種類・曲名の重複", () => {
  const r = songsOf(`テスト,テスト,アルバム,2020,,,,,,${"あ".repeat(121)}`, "テスト2,x,LP,2020,,,,,,", "テスト2,x,配信,2021,,,,,,");
  assert.equal(r.errors.length, 2);
  assert.match(r.errors[0].msg, /歌詞の本文/);
  assert.match(r.errors[1].msg, /種類「LP」/);
  assert.equal(r.songs.length, 1);
});

test("parseSongs：「名義」の列（空欄と RADWIMPS は RADWIMPS の曲、illion はソロの曲、ほかは使えない）", () => {
  const r = parseSongs([`${SONG_HEAD},名義`,
    "有心論,有心論,シングル,2006,7,26,,,,,",
    "おしゃかしゃま,アルトコロニーの定理,アルバム,2009,3,11,,,,,RADWIMPS",
    "MAHOROBA,MAHOROBA,配信,2013,2,6,UBU,,,,ILLION",
    "有心論,x,配信,2013,3,6,,,,,illion",
    "テスト,x,配信,2020,,,,,,,野田"].join("\n"));
  assert.deepEqual(r.songs.map((s) => s.artist), ["", "", "illion", "illion"]);
  assert.equal(r.errors.length, 1);
  assert.match(r.errors[0].msg, /名義「野田」/);
  assert.equal(r.warnings.length, 0, "名義がちがえば、同じ曲名でも重複にしない");
});

test("parseSongs：野田洋次郎の名義の曲と、野田洋次郎の提供曲（「提供」の列）", () => {
  const r = parseSongs([`${SONG_HEAD},名義,長さ,提供`,
    "PAIN KILLER,PAIN KILLER,配信,2024,9,13,,,,,野田洋次郎,,",
    "蝶々結び,蝶々結び,シングル,2016,8,17,,,,,Aimer,,作詞・作曲",
    "テスト1,x,配信,2020,,,,,,,,,作詞",
    "テスト2,x,配信,2020,,,,,,,illion,,作曲",
    "テスト3,x,配信,2020,,,,,,,Aimer,,"].join("\n"));
  assert.deepEqual(r.songs.map((s) => [s.title, s.artist, s.gift]), [["蝶々結び", "Aimer", "作詞・作曲"], ["PAIN KILLER", "野田洋次郎", ""]]);
  assert.equal(r.errors.length, 3);
  assert.match(r.errors[0].msg, /歌ったアーティスト/, "提供曲なのに名義が空");
  assert.match(r.errors[1].msg, /名義「illion」の曲には書きません/);
  assert.match(r.errors[2].msg, /名義「Aimer」は使えません.*「提供」の列/, "提供の列がないと、ほかのアーティストの名義は使えない");
});

test("data/songs.csv：書式の問題がない", async () => {
  const { readFileSync } = await import("node:fs");
  const r = parseSongs(readFileSync(new URL("../data/songs.csv", import.meta.url), "utf8"));
  assert.deepEqual(r.errors, []);
  assert.ok(r.songs.length > 100);
});

const SETLIST_HEAD = "公演日,ライブ名,会場,本編,アンコール,ゲスト,確かさ,出典,出典URL,メモ";
const setlists = (...rows) => parseSetlists([SETLIST_HEAD, ...rows].join("\n"));

test("splitSong・songKey：曲名とメモを分け、同じ曲を同じ名前にする", () => {
  assert.deepEqual(splitSong("25コ目の染色体（アコースティック）"), { title: "25コ目の染色体", memo: "アコースティック" });
  assert.deepEqual(splitSong("05410-(ん)"), { title: "05410-(ん)", memo: "" });
  assert.equal(songKey("いいんですか？"), songKey("いいんですか?"));
  assert.equal(songKey("One man live"), songKey("one man  live"));
});

test("parseSetlists：曲の区切り・アンコール・並び順", () => {
  const { lives, errors, warnings } = setlists(
    "2019-08-29,B,横浜アリーナ,正解／DADA,有心論（with X）,あいみょん、Awich,確認済み,ぴあ,https://example.com/,",
    "2007-03,A,全国,ふたりごと,,,映像,生春巻き,,");
  assert.deepEqual(errors, []);
  assert.deepEqual(warnings, []);
  assert.deepEqual(lives.map((l) => l.name), ["A", "B"]);
  assert.deepEqual(lives[1].main.map((s) => s.title), ["正解", "DADA"]);
  assert.deepEqual(lives[1].encore, [{ title: "有心論", memo: "with X" }]);
  assert.deepEqual(lives[1].guests, ["あいみょん", "Awich"]);
  assert.equal(lives[0].m, 3);
  assert.equal(lives[0].d, 0);
});

test("parseSetlists：【 】の見出しは、そのあとの曲を歌った人になる（曲には数えない）", () => {
  const { lives, errors } = setlists("2024-09-27,A,会場,【kZm】／Aquarius Heaven／【野田洋次郎】／SHEETA／PIPE DREAM,,,一部,出典,https://example.com/,");
  assert.deepEqual(errors, []);
  assert.deepEqual(lives[0].main.map((s) => [s.title, s.part]), [["Aquarius Heaven", "kZm"], ["SHEETA", "野田洋次郎"], ["PIPE DREAM", "野田洋次郎"]]);
});

test("parseSetlists：【 】の見出しのすぐあとに「／」がないと知らせる", () => {
  const bad = setlists("2006-04-09,A,会場,曲A,【アンコール1】／曲B／【アンコール2】曲C,,一部,出典,https://example.com/,");
  assert.ok(bad.warnings.some((w) => /【 】の見出しのすぐあと/.test(w.msg)));
  const ok = setlists("2006-04-09,A,会場,曲A,【アンコール1】／曲B／【アンコール2】／曲C,,一部,出典,https://example.com/,");
  assert.ok(!ok.warnings.some((w) => /【 】の見出しのすぐあと/.test(w.msg)));
});

test("parseSetlists：書き間違いを知らせる", () => {
  const { lives, errors, warnings } = setlists(
    "2019-13-01,B,,DADA,,,確認済み,,https://example.com/,",
    "2019-08-29,C,,,,,確認済み,,https://example.com/,",
    "2019-08-29,D,,DADA,,,たぶん,,https://example.com/,",
    "2019-08-29,E,,DADA/有心論,,,未確認,,http://example.com/,");
  assert.equal(errors.length, 3);
  assert.equal(lives.length, 1);
  assert.equal(warnings.length, 3); // 半角の「/」・http の URL・URL が空になった
});

test("parseSetlists：区分（国内ツアー・海外ツアー・フェス・単発ライブ）", () => {
  const head = SETLIST_HEAD + ",区分";
  const { lives, warnings } = parseSetlists([head,
    "2019-08-29,A,,DADA,,,確認済み,,https://example.com/,,フェス",
    "2019-08-30,B,,DADA,,,確認済み,,https://example.com/,,ライブ"].join("\n"));
  assert.deepEqual(lives.map((l) => l.cat), ["フェス", ""]);
  assert.equal(warnings.length, 1);
});

import { songSeconds, lengthLabel } from "../assets/data.js";
test("parseSongs：「長さ」の列（分:秒。全角の数字・コロンも読む。形がちがえば注意を出して使わない）", () => {
  const r = parseSongs([`${SONG_HEAD},名義,長さ`,
    "有心論,有心論,シングル,2006,7,26,,,,,,4:10",
    "賜物,賜物,配信,2025,4,18,,,,,,４：４９",
    "テスト,x,配信,2020,,,,,,,,4分10秒",
    "空,x,配信,2021,,,,,,,,"].join("\n"));
  assert.deepEqual(r.songs.map((s) => [s.title, s.len]), [["有心論", 250], ["テスト", 0], ["空", 0], ["賜物", 289]]); // 発売日の順に並ぶ
  assert.equal(r.errors.length, 0);
  assert.equal(r.warnings.length, 1);
  assert.match(r.warnings[0].msg, /長さ「4分10秒」/);
  assert.equal(songSeconds("12:61"), 0);
  assert.equal(lengthLabel(65), "1:05");
});

test("normalizeSongLength：iPhone の数字のキーボードでも曲の長さを入れられる", async () => {
  const { normalizeSongLength, songSeconds } = await import("../assets/data.js");
  const cases = {
    "405": "4:05", "1005": "10:05", "042": "0:42", "4:05": "4:05", "４：０５": "4:05", " 4:05 ": "4:05",
    "4分5秒": "4:05", "4分05秒": "4:05", "4分": "4:00", "45秒": "0:45", "4.05": "4:05", "4 05": "4:05", "4'05": "4:05",
    "": "", "45": "45", "999": "999", "4:5": "4:5", "4:75": "4:75", "abc": "abc"
  };
  for (const [input, want] of Object.entries(cases)) assert.equal(normalizeSongLength(input), want, input);
  // そろえた形は、サイトの決まり（songSeconds）でそのまま読める
  assert.equal(songSeconds(normalizeSongLength("405")), 245);
  assert.equal(songSeconds(normalizeSongLength("45秒")), 45);
  assert.equal(songSeconds(normalizeSongLength("45")), 0); // 2けた以下は分か秒かわからないので、注意が出る
});

test("楽曲の管理の長さの欄は、「:」を打てるキーボードを出す（数字だけのキーボードにしない）", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("../assets/admin-songs.js", import.meta.url), "utf8");
  const line = src.split("\n").find((l) => l.includes("F.len = h(\"input\""));
  assert.ok(line, "長さの欄が見つかりません");
  assert.doesNotMatch(line, /inputmode:\s*"(numeric|decimal|tel)"/, "iPhone では「:」のないキーボードになります");
});
