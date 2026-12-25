// assets/config.js
// サイトの設定です。必要なところだけ書き換えてください。

export default {
  // GitHub のリポジトリの URL（例："https://github.com/ユーザー名/radwimps-interview-index"）。
  // 空欄（""）のままでも、GitHub Pages の URL（○○.github.io）で公開しているときは自動で見つけます。
  // 独自ドメインで公開するときだけ、ここに書いてください。
  // フッターの「誤りやリンク切れを知らせる」リンクに使います。
  repoUrl: "https://github.com/radwimps-archive/radwimps-interview-index",

  // タワーレコードのアフィリエイト（バリューコマース）の設定。
  // 提携が承認されたら、バリューコマースの管理画面に出る sid と pid の数字を "" の中に書きます。
  // 空欄のあいだは、年表の作品名のリンク（タワーレコード）はふつうのリンク（広告ではないので「PR」も出ません）。
  // 書くと、年表の作品名のリンクがすべてアフィリエイトリンクになり、「PR」の表示と説明が出ます。
  towerAffiliate: { sid: "", pid: "" },

  // Amazon アソシエイトのトラッキング ID（例："radwimpsarchi-22"）。書くと、楽曲一覧の「CD を探す」（作品名を押すと開く）の Amazon がアフィリエイトリンクになり、「PR」が出ます。
  // 空欄のあいだは、ふつうのリンク（広告ではない）です。
  amazonTag: "",

  // 楽天アフィリエイトの ID（楽天アフィリエイトで作ったリンクの hb.afl.rakuten.co.jp/hgc/ のあとの「英数字.英数字.英数字.英数字」）。
  // 書くと、楽曲一覧の「CD を探す」の楽天（楽天市場の検索）がアフィリエイトリンクになり、「PR」が出ます。空欄のあいだは、ふつうのリンクです。
  rakutenAffiliate: "36c5bf74.44175142.36c5bf75.a5db70ca",

  // ベータ版の表示。true のあいだは、サイト名の横に「ベータ版」と、記事一覧・年表の上に閉じられる案内が出ます。
  // 正式に公開するときは false にします。
  beta: true,

  // ベータ版の公開を終える日時（日本時間。例："2026-11-30T23:59:00+09:00"）。
  // 書くと、beta が true のあいだ、ページ上部の案内が「この日時で公開を終えます」という予告に変わります。
  // その日時を過ぎると「公開を終了しました」に変わります（閉じるボタンなし）。必ずこの形（最後の +09:00 まで）で書いてください。
  // 空欄（""）のあいだは、いつもの「ベータ版です」の案内です。
  closing: "2026-11-30T23:59:00+09:00",

  // 正式版のプレビュー（github.io 以外のアドレス。Cloudflare）で、「歩み」の年表の管理が保存するブランチ（運営の決定 11/22）。
  // 保存すると .github/workflows/preview-sync.yml がチェックしてから preview/official にマージし、数分でプレビューに反映されます。
  // github.io のサイト（ベータ版）では使わず、いつものブランチ（main）に保存します。正式版を main に入れたら空欄（""）にします。
  previewSaveBranch: "design/blue-theme",

  // 新しいアドレス（https:// で始まり、/ で終わる形）。旧サイト（github.io のアドレス）の「新しいアドレスに移りました」の案内（moved.html）で、
  // 新しいサイトへのリンクと、保存データの引き継ぎ用のリンクの行き先に使います。
  movedTo: "https://radwimps-archives.com/",

  // お知らせ用の X（旧 Twitter）のアカウント名（@ のあと）。書くと、公開終了の予告に「公開日に関しては X にてお知らせしております」とリンクが出ます。
  x: "cameradic_man",

  // 公開のお知らせメールの登録欄（準備中の案内ページ closing.html で使います）。
  // action：メール配信サービスの登録フォームの送り先（https:// で始まる URL）。空欄のあいだは、登録欄を出しません。
  // field ：メールアドレスの欄の名前（サービスによって email・EMAIL など。空欄なら email）。
  // 書いたら、closing.html の CSP の form-action に、送り先のホスト名（送信後に別のホストへ移るなら、そのホストも）を足し、
  // tools/closing-switch.sh をもう一度実行して各ページに写し直してください。
  newsletter: { action: "https://buttondown.com/api/emails/embed-subscribe/archives", field: "email" }, // Buttondown（ユーザー名 archives）

  // ご意見・不具合をメールで受け取る設定（Web3Forms という無料のメール転送サービスを使います。マニュアル13-2）。
  // key：Web3Forms から届いた「Access Key」（英数字とハイフン）。書くと、サイトの中の送信フォームから運営者のメールに届きます。
  //      メールアドレスはサイトに出ません。空欄のあいだは、下の Google フォーム → GitHub の Issue の順に使います。
  mail: { key: "628ca03d-a20e-4519-87c5-05ffcd8de239" },

  // ご意見・不具合の受付先（Google フォーム）。
  // url：フォームの「送信」→ リンクの URL（https://docs.google.com/forms/… か https://forms.gle/…）。
  //      空欄（""）のあいだは、今までどおり GitHub の Issue に送る形になります（GitHub のアカウントが必要）。
  // kind・page・content・device：フォームの質問「種類」「記事やページ」「内容」「使っている端末・ブラウザ」の entry 番号。
  //      フォームの「︙」→「事前入力した URL を取得」で作ったリンクの「entry.123456789=」の数字です（わからなければ空欄でも動きます）。
  //      書くと、記事ごとの「誤りを知らせる」から開いたときに、記事のタイトルと URL・端末が最初から入ります。
  feedback: { url: "", kind: "", page: "", content: "", device: "" },

  // アクセス数の集計（Cloudflare Web Analytics という無料のサービスを使います。マニュアル13-5）。
  // cloudflare：Cloudflare の画面で出る「token」（英数字32文字）。書くと、記事一覧・年表・メンバー紹介のページが見られた回数を数え始めます。
  //      Cookie は使わず、個人情報も集めません。空欄（""）のあいだは、何も数えません。
  analytics: { cloudflare: "aa44802ff1184f02a35106a09d079ba2" }
};
