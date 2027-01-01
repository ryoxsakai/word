# Vocabulary MCP

## 接続先

| 接続先 | 用途 | 認証 |
| --- | --- | --- |
| `https://vocab.lrnr.jp/mcp` | 単語帳の検索・閲覧・編集・監査 | 公開閲覧は認証不要、編集・監査はOAuth必須 |
| `https://vocab.lrnr.jp/mcp-write` | 単語帳の閲覧・編集・監査 | 全ツールの実行にOAuth必須 |

通常は `/mcp` だけを接続します。公開閲覧ツールは認証なしで利用でき、編集には `vocab:read` と `vocab:write`、監査には `vocab:read` のOAuth権限が必要です。`/mcp-write` は閲覧も含め、すべてのツール実行にOAuth認証が必要です。各ツールには互換性のため `vocab.` 接頭辞付きの別名もあります。接続初期化・ツール一覧は認証なしで取得でき、各ツールの必要権限を確認できます。

匿名編集の一時運用は終了しました。`MCP_ALLOW_ANONYMOUS_WRITES` はコードから撤去され、古い設定が `"true"` のままでも認証を省略できません。`wrangler.toml` には旧Dashboard設定を上書きするため `"false"` を明示しています。

## 編集接続の認証

以下は `/mcp-write` の全ツールと `/mcp` の編集・監査ツールに適用されます。認証方式は `works.lrnr.jp` と `exam.lrnr.jp` のMCPと同じです。Cloudflare Zero TrustやGitHub OAuthは使用しません。

1. `/mcp` または `/mcp-write` へ接続すると、ChatGPTが動的クライアント登録を行います。
2. Workerの認可画面で `VOCAB_MCP_API_KEY` を入力します。
3. WorkerがPKCE S256を検証し、認可コードを1回だけ交換します。
4. ChatGPTは有効期間12時間のHMAC署名済みBearerトークンを受け取ります。

APIキーは認可画面での照合にだけ使われ、ChatGPTへ返したりD1へ保存したりしません。認可コードは5分で失効し、正常な交換後に削除されます。

Cloudflare DashboardのWorker `vocab-app` に、次のSecretを設定します。

| Secret | 用途 |
| --- | --- |
| `VOCAB_MCP_API_KEY` | 認可画面で入力する本人確認用APIキー |
| `VOCAB_MCP_SESSION_SECRET` | トークンのHMAC署名鍵。32バイト以上のランダム値を推奨 |

`wrangler.toml` の `keep_vars = true` により、Dashboardで管理するSecretはGitHub Actionsからのデプロイでも保持されます。どちらかのSecretがない場合、認証は失敗して編集処理は実行されません。

## 認証ページの任意のログイン保持

`/oauth/authorize` に「このブラウザーでログイン状態を保持する（30日間）」を追加します。初回は未選択です。選択して正しいAPIキーで認証した場合だけ、次回からAPIキーの入力を省略します。接続先・権限の確認と「接続を許可」の送信は毎回必要です。共有端末では選択しないでください。

- APIキーやパスワードをlocalStorage・Cookie・D1に保存しません。ブラウザーには32バイトのランダムな識別子を `__Host-vocab-oauth-session` Cookieとして保存し、D1にはそのSHA-256ハッシュだけを保存します
- Cookieは `Secure; HttpOnly; SameSite=Lax; Path=/`、Domain指定なしです。HTTPSが必要です。保持期限は開始時から30日で、再利用しても延長しません
- 記憶済みの認証ページでチェックを外して続行すると、そのブラウザーの保持を解除します。認証ページの解除リンク、または `/oauth/logout` からも解除できます。GETは確認画面を表示し、CSRF検証付きPOSTでD1上のセッションを失効させます
- APIキーまたは既存の署名Secretを変更した場合も保持セッションは無効になります。新しいSecretの追加は不要です
- 送信フォームは10分間・1回限りです。ブラウザー、認可要求（接続先・PKCE・権限・state）、その時点の保持セッションに紐付けます。別タブのフォームはそれぞれ使えますが、送信済み・期限切れ・ログイン状態が変わったフォームは開き直してください
- POSTは同一オリジンのフォームのみ受け付けます。認証ページのReferrer-Policyは `same-origin` とし、クロスオリジンの接続先にはRefererを送りません
- このCookieはAPIやMCPのBearerトークンの代用になりません。MCPの12時間、編集ページの7日間の既存トークン有効期間・PKCE・権限は変更しません
- 解除後も発行済みのChatGPT・編集ページのBearerトークンは各有効期限まで有効です。編集ページの既存のトークン保存方法は変更しません。ログイン保持CookieだけではMCPを編集できません

### 反映前の条件

`migrations/0059_oauth_browser_sessions.sql` を適用してからWorkerをデプロイしてください。保持セッションと1回限りのフォーム用テーブルを追加するため、未適用では認証ページを利用できません。既存の `/oauth/*` Routeで解除画面も処理できます。マイグレーション・デプロイ・本番設定変更は別途承認された作業として行ってください。

ローカル検証は `npm run test:oauth` と `npm run test:mcp-write` で実行できます。前者は一時D1でチェックのオン・オフ、再利用、固定期限、解除、Secret変更、CSRF、Origin・接続先の検証、二重送信、失敗時の拒否と既存の編集トークン動作を確認します。

## Cloudflare Routes

GitHub Pagesで配信しているWeb画面を維持するため、ドメイン全体をWorkerへ向けません。Cloudflare Dashboardの **Workers & Pages → vocab-app → Settings → Domains & Routes** で、次の3つだけをWorker Routeとして設定します。

| Route | 用途 |
| --- | --- |
| `vocab.lrnr.jp/mcp*` | 公開MCPと編集MCP |
| `vocab.lrnr.jp/oauth/*` | 登録・認可・トークン発行 |
| `vocab.lrnr.jp/.well-known/oauth-*` | OAuthメタデータ |

## 権限と安全策

| Scope | 許可内容 |
| --- | --- |
| `vocab:read` | 編集接続での検索・閲覧・監査 |
| `vocab:write` | 作成・更新・並べ替え・単語帳からの取り外し |

単語マスターの完全削除は公開しません。`remove_words_from_notebook` は単語帳からの所属だけを外し、実行時には単語帳名の完全一致による確認が必要です。編集は `mcp_audit_log` に記録されます。

## 編集ツール

| 対象 | ツール |
| --- | --- |
| 単語帳 | `create_notebook`, `update_notebook`, `reorder_notebooks` |
| チャプター | `create_chapter`, `update_chapter`, `reorder_chapters` |
| セクション | `create_section`, `update_section`, `reorder_sections` |
| ラベル | `create_label`, `update_label`（`move_words` の `label_id` で語を割り当て） |
| 単語 | `create_words`, `update_word`, `add_words_to_notebook`, `move_words`, `remove_words_from_notebook` |
| 監査 | `list_recent_changes` |

現行Crossoverの定期監査による1語の修正には、`audit_crossover_words` の
`content_revision` と子行stable IDを用いて、`preview_crossover_content_change` →
本人の承認範囲・差分・影響範囲を確認 → 同じ引数・`proposal_hash`・`confirm:true` による
`apply_crossover_content_change` → `list_crossover_content_history`/再取得を使用します。
読取は `vocab:read`、実行は `vocab:read vocab:write`。既定モードは現行専用、共有語は拒否。
明確な既存の発音・語義・派生語訳・フレーズ訳の誤りに限る共有訂正は
`mode:"shared_objective"`・`evidence:{kind,source,finding}` を明示してプレビューし、
全所属（stable list ID・名前・掲載位置）を確認、実行に `confirm_shared:true` も必須です。
共有の所属、語revision、旧値の競合は拒否します。旧版・試作版・他のリストに同じマスターIDが存在する場合だけ影響します。
`shared_objective` の既存の許可欄は不変です。

現行版を基準とした教材最適化は別の `mode:"shared_editorial"`、
`evidence:{kind:"editorial_review",source,finding}`、`confirm_shared:true` を指定します。
メモ・語源・類対関連語・バッジ等の許可欄と、独立した `phrase_changes` の追加/削除/置換を
計5操作以内でプレビューします。別見出し・独立熟語との同文言やメモ内の平文は許容し、実際の既存参照の解決先が変わる場合・調査上限超過・競合を拒否します。同一見出し内の重複、既存IDの変更、所属変更は不可です。
IPA/音声・見出し語の削除・所属変更・配列置換・別見出しへのフレーズ移設は含みません。
純粋なフレーズ順変更には `phrase_order`（全既存 `type=phrase` 行IDの順列、2〜40件）を使います。
`mode:"shared_editorial"` と `patches:[]`、根拠、最新版の `expected_revision` を指定し、同時に他の変更は指定しません。
プレビューの `phrase_order.before_ids/after_ids/before_rows/after_rows` を確認し、同一引数・hash・両確認で適用します。
ID・英文・訳・type・answer・非フレーズ行を保持し、競合、重複ID、欠落/別語ID、曖昧な混在順位、再送は拒否します。
新しい引数が認証済み接続に公開されない間は該当操作を保留してください。
主見出しIPA訂正は自動音声生成を保留し、外部APIや音源削除は行いません。
詳細な制限・保留解除の扱いは [AUDIT.md](../AUDIT.md) を参照してください。

`create_words` は1回に30語まで作成でき、語義・例文・派生語・タグ・注意フラグ・派生語ファミリーを扱います。既存スペルは上書きせず、明示的な部分更新には `update_word` を使用します。

現行Crossoverの同一Section内でのラベル変更（`move_words`）は、
40語以下の連続した独立見出し語だけを対象に、所属revisionとラベル順序を照合し、
必要行だけを1つのD1 batchで更新します。対象外のSection・単語帳・マスターは不変です。
監査では `section_only:true` と最新の `expected_revision`（membership_revision）を指定し、対象語が別Sectionに移動済みの場合は拒否します。
結果の `scoped:true`、`renumberedCount`、監査ログの変更前後を確認してください。
別Sectionへの移動や他単語帳の操作は既存動作のままです。

## テスト

`worker` ディレクトリで次を実行します。

```sh
npm run test:mcp-write
```

テストは一時D1を使用し、OAuthメタデータ、動的クライアント登録、認可画面、APIキー拒否、PKCE、認可コードの再利用拒否、匿名アクセス拒否、全編集ツール、重複保護、派生語番号、確認操作、監査ログを検証します。

### 実ブラウザーでの合成HTTPS検証

`npm run test:oauth-browser` はPlaywrightのChromiumで認証画面を検証します。初回は `npx playwright install chromium` が必要です。全HTTPリクエストをテスト内で処理または拒否し、架空のHTTPSドメイン・ダミーAPIキー・一時D1だけを使います。本番への接続や本物のログイン保持は行いません。既定OFF、失敗時の再入力、Cookie属性、接続確認、固定期限、別タブ、キー変更、解除と古いフォームの拒否を確認します。PRの `OAuth browser authentication checks` がこの検証とWorker bundle確認を実行し、画面画像を保存します。

## 現行Crossoverの定期監査・安全なメモ編集・収録語の入替/差替

[クラウド監査・安全な編集の仕様](../AUDIT.md) を参照。監査・プレビュー・履歴取得はOAuthの読取権限、実行には読取＋書込権限が必要です。

### 未収録の共有マスター語をCrossoverへ追加する前の安全な準備

既存語義の追加は `update_word` の通常の配列置換を使わず、本人が選定・共有影響を承認した
現行Crossover未収録の既存マスター語に限り `preparation` を使う。追加専用で既存語義ID・例文・派生語・タグ・所属を維持する。
例：

```json
{"word_id":"fixture-id","preparation":{"phase":"preview","reason":"本人承認の収録候補","evidence":"確認した辞書・教材","senses":[{"pos":"接","meaning":"追加の語義"}],"primary_new_index":0,"fill_pronunciation":"/wen/"}}
```

`primary_new_index` は追加語義の0始まり番号で、必要な場合だけ指定する。既存語義ID・内容は保持し、主語義のフラグのみ変更する。空欄のIPAだけ `fill_pronunciation` で補完でき、既存のIPA・音声は変更しない。
プレビューで全所属・既存語義・変更内容・音声保留の影響を確認後、同一内容の `phase:"apply"` と
`proposal_hash`、`confirm_shared:true` で保存する。競合・ハッシュ不一致・処理中音声・既存IPAの上書き・現在Crossoverに既所属の場合は拒否。
新規収録時に有料音声ジョブが起動しないよう、音声なしの候補には準備時点で保留を設定する。
既存の汎用 `update_word` の配列置換はこの手順では使用しない。所属の差替は別の安全なスロット操作で実施し、公開・参照・番号を照合する。

既存の外部音声URLだけがありIPAが空欄の場合、辞書との照合と音声保全を目的として、先に音声保留のみの準備を完了した候補に限りIPAを補完できる。現在の生成済み音声がある場合は従来どおり拒否する。既存URL・登録済み音声・保留と無音声ジョブを保存後にも照合する。

### Crossover 英検EX収録級（タグだけの一括追加）

`update_word` の `eiken_assignment` は現行 `crossover-v3` の見出し語（branch=0）に限定し、Works単語Ⅰの英検EX準2級・2級・準1級の実データの完全一致照合による最低収録級を、既存の `tags.eiken` に追加する。既存級が異なれば拒否する。100件以内で `phase: preview`、照合台帳の SHA-256 `source_digest`、`items`（word_id・spelling・no・grade・source_numbers）を渡し、全所属・現行値・変更件数・proposal_hashを確認する。実行は同じ入力で `phase: apply` と `proposal_hash`、共有マスターへの明示承認 `confirm_shared: true` を渡す。単語・語義・派生語・フレーズ・他タグ・音声・所属は書き換えず、1トランザクションのrevisionガード・履歴・保存照合を行う。再試行前に必ず再プレビューし、既に同級なら変更しない。EX本の定義・全リストはリポジトリに保存しない。

同じ `eiken_assignment` で `kind: "estimate"` を指定すると、EX未収録語の `tags.eiken_estimate` のみを追加できる。各 item は word_id・spelling・no・grade・cefr・cefr_source（oxford5000 または cefr_provisional）を必須とし、実収録タグの有無、現行CEFR・出典をCASで検証してから追加する。学習目安の対応はA2→準2、B1→2、B2→準1、C1/C2→1。A1および明らかな基礎A2・基礎文法語は台帳で除く。実収録タグと目安タグは混同せず、実収録を表示優先。判定・除外理由は個別照合台帳と履歴に保持し、バッジの見た目は実収録と同じ実線。CEFRの改訂時は目安級も再点検する。

## Crossover 熟語編の一時選定

認証済みの読み取り専用 `get_crossover_idiom_selection_draft`（引数なし）は、本人が選定ページで保存・明示共有した採用/除外stable ID全件と件数を返します。公開・未認証経路では使えず、元熟語データは変更しません。詳細は [IDIOM_MCP.md](IDIOM_MCP.md) を参照してください。

本人承認済みのCrossover熟語500件構造再編は、認証済みの `preview_crossover_idiom_reorganization`（読み取り専用）、`apply_crossover_idiom_reorganization`、`rollback_crossover_idiom_reorganization` の専用CAS/一括トランザクションのみで実施できます。語義・メモ・既存参照・図版・全stable IDは保持し、古い共有版や後続変更の上書きを拒否します。詳細は [IDIOM_MCP.md](IDIOM_MCP.md) を参照してください。
