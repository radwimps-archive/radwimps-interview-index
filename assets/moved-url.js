// assets/moved-url.js
// 旧サイト（github.io）のどのページから来たかに合わせて、新しいサイトの行き先の住所を決めます（moved.js が使います）。
// ※ 画面（ブラウザ）の部品は使わないので、node --test でもテストできます（tests/moved.test.mjs）。

// 新しいサイトにも同じ名前であるページ。それ以外（index.html・404 など）は、新しいサイトのトップへ案内します。
const SAME_PAGES = new Set(["articles.html", "history.html", "songs.html", "shelf.html", "members.html", "setlist.html"]);

// 新しいアドレスの形（https:// で始まり、/ で終わる。例："https://radwimps-archives.com/"）
export const okBase = (base) => typeof base === "string" && /^https:\/\/[a-z0-9.-]+\.[a-z]{2,}\/$/.test(base);

// 今いる旧サイトの住所の最後の部分（例：/radwimps-interview-index/history.html → history.html）から、新しいサイトの同じページの住所を返します。
export function movedPage(pathname, base) {
  const name = String(pathname || "").split("/").pop();
  return base + (SAME_PAGES.has(name) ? name : "");
}

// 引き継ぎ用のリンクの行き先（新しいサイトで引き継ぎを受け取るのは記事一覧のページ。assets/app.js の receiveTransfer）
export const transferPage = (base) => base + "articles.html";
