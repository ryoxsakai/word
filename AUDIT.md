# Crossover のクラウド定期監査 MCP

現行の単語帳 ID は `crossover-v3`。単語マスター全体や他単語帳に共有されている語を一括・無断編集しない。`crossover legacy` は保持版として変更しない。編集方針はルートの [EDITORIAL.md](EDITORIAL.md)、メモ記法は [MARKUP.md](MARKUP.md) を参照。

## 認証と接続

既存の `https://vocab.lrnr.jp/mcp-write` または `https://vocab.lrnr.jp/mcp` の OAuth を利用する。新機能のうち監査・差分確認・履歴照会は `vocab:read`、実行は `vocab:read vocab:write`。匿名では一切実行できない。従来の公開閲覧は変更しない。OAuthの接続・更新トークンに関しては [MCP.md](worker/MCP.md)、[OAUTH_REFRESH.md](worker/OAUTH_REFRESH.md) を参照。旧匿名接続は現在読取のみであり、OAuth再接続が必要。Mac、手動ブラウザ操作、本物の API キーのログへの記録は不要。

## 監査

| ツール | 用途 |
| --- | --- |
| `audit_crossover_words` | 現行 Crossover の収録語を固定DB ID順で取得。番号、章/Section/Label、メモリビジョン、所属変更リビジョン、別単語帳との共有、語義、派生語、フレーズ、CEFRタグを返す。 |
| `audit_crossover_idioms` | 現行 Crossover の独立熟語・定型構文を固定DB ID順で取得。語義、別表記、参照先、熟語全体revisionとメモ診断を返す。非表示は明示指定時のみ。 |
| `preview_crossover_note_change` | 単語メモの変更前後全文、revision、共同利用の有無を確認し、実行に必要な `proposal_hash` を返す。書き込みは行わない。 |
| `apply_crossover_note_change` | 直前のプレビューと完全に一致する単語メモ1件の保存と履歴記録。 |
| `list_crossover_note_history` | 当該単語の専用メモ変更履歴（変更前後全文・revision・理由）。 |
| `preview_crossover_slot_change` | 単独見出し語2語の入替、または既存マスター未掲載語への差替前後を確認。 |
| `apply_crossover_slot_change` | 直前のプレビューと一致する入替・差替のみ、一括トランザクションで実行。 |
| `list_crossover_slot_history` | 専用入替・差替履歴。 |

1ページは10件標準、最大20件。単語は `section_id`、熟語は `section_key` を指定して現行Crossoverの特定Sectionを点検できる。章・Section順の巡回とDB ID順ページングを組み合わせる。 `next_after_id` を次の `after_id` に指定し、`null` が終端。表示番号でなくDB IDを使うので並替によるページのずれを避けられる。ただし点検中の追加・除外を含め全ページを同一時点に固定する仕組みではない。次回の全周開始時に最新一覧を読み直す。各ページは一つのSQLで最新のD1から取得。画面用R2スナップショットの更新待ちと区別する。

機械診断は、未入力IPA/CEFR、確認が必要なCEFR二重登録、語義の重複・主義語義・区切り、派生語・フレーズの欠落/重複、活用注意バッジと活用欄の不一致、メモの記法（sharedの `validateMarkup`）、熟語の語義・参照先の整合。メモでは `markup.valid`、`markup.issues`、`markup.refs`、`markup.has_legacy` を返す。旧記法は互換表示されるので、それだけで誤りとはみなさない。 `markup.refs` は参照候補の列挙であり、語義の妥当性や参照先すべての実際の解決を保証しない。学術的な意味・発音・CEFR・教育的選定の正しさは別途根拠を確認する。診断だけを根拠に自動修正しない。

定期監査は毎日、章・Section順で1回最大5 Section・100見出し語を目安に行う。各回の対象ID・revision・カーソル・判定・保留理由と次回位置を記録する。通常は読み取り・提案を優先し、業務上重大な誤り、本人の判断が必要な事項、一巡結果のみ通知する。一巡後は変更箇所・保留箇所を優先して再点検する。既存の `get_word`、`get_idiom`、一覧・coverage・音声状態確認等も必要な範囲のみ併用。学習内容の追加・削除、語義変更、教材構成変更は本人に判断を求める。明確で承認範囲内の修正のみ一件ずつプレビュー、差分確認、保存、D1再取得、公開表示で確認。HTTPエラーや結果不明の場合は履歴と最新revisionを照合し、無条件に再送しない。必要ない外部API・音声/画像生成・課金を行わない。

## 単語メモの安全な修正・復元

```json
{
  "word_id": "example-word",
  "expected_revision": 0,
  "notes": "[bold]重要[/bold]。 [ref headword=\"related-word\" /]",
  "reason": "旧記法を意味を変えず標準化"
}
```

`preview_crossover_note_change` にこの引数を送り、承認範囲と差分を確認する。同じ引数に応答の `proposal_hash` を追加して `apply_crossover_note_change` を呼ぶ。プレビューのhashはOAuth実行主体に紐付く。同時編集、対象IDや候補の変更、同じ変更の再送、Crossoverにない語、別の単語帳にも所属する共有語は拒否される。メモ以外の語義・派生語・フレーズ・タグは一切変更しない。共有語に対して通常の `update_word` を使用してこの制限を迂回しない。

`list_crossover_note_history` は `word_id` 必須、最新から最大20件、`next_before_change_id` で続行。復元は `notes` の代わりに対象の `restore_change_id` を指定し、同じプレビュー→確認→保存手順。復元前に、現在のメモが対象変更直後の値とrevisionの両方に一致する場合だけ受理する。後続編集を上書きしない。

## 入替・差替（所属だけ変更）

```json
{
  "kind": "swap",
  "word_id": "example-a",
  "other_word_id": "example-b",
  "expected_revision": 0,
  "reason": "単語の配置順を見直す"
}
```

`expected_revision` は `audit_crossover_words` の `membership_revision`。単語メモのrevisionとは別の値。swap は2語とも掲載済み、replace は `word_id` が掲載済みで `other_word_id` が既存マスターにある未掲載語の場合のみ。番号・Section・Labelの枠を維持し、そこに所属する語だけ入れ替える。プレビュー、差分確認、同じ引数+ `proposal_hash` で保存する。replace は本人が外す語IDを確認した後、`confirm_remove_word_id` にその `word_id` を完全一致で指定する。語彙マスターの内容や他単語帳の所属は変更も削除もしない。派生ファミリー、枝番号、現行Crossoverに残る熟語の明示的なDB参照のある差替元は禁止。差替プレビューでは、現行のレンダラーと同じ参照解決によってメモ・語義・関連語・フレーズ・派生語・熟語中の、外す語へ向く実際のリンクを調べる。単純な文字列一致だけをリンクとみなさない。検出されたリンクは `reference_review.references` に表示する。差替後にリンクが無効になる場合があるので、参照先への影響・修正方針まで本人が確認したときだけ `confirm_reference_review: true` を指定する。候補欄が300件を超える場合は未確認範囲が残るため差替を拒否する。非表示熟語の本文は対象外。参照関連の内容revisionも照合して競合を防ぐ。 `reference_review.coverage_tags` は直接タグの増減の資料であり全体の語彙カバー率ではない。未登録の候補語については既存の作成・編集ツールを本人の同意のもと先に利用する。

`list_crossover_slot_history` の変更前後を使えば、単独語の入替・差替を逆方向の新規プレビューで復元できる。新たなrevision・差分・本人確認が必要。枝番号を含む構成変更は別の編集計画で扱い、無理にこのツールを適用しない。

フレーズの掲載先を変更・統合する場合は、掲載先・元のフレーズID/訳・重複・参照を両方の `get_word` で確認し、本人に変更案を提示する。現段階の `update_word` はフレーズ配列全体の置換であり競合保護つきの移動ツールではないため、定期監査から自動移動・削除・統合しない。必要な場合は専用の原子的変更を別途整備する。

## 実装・検証

`0062_crossover_note_revisions.sql` は新規テーブルとトリガだけを追加する。既存の単語・熟語・所属内容は変更しない。メモrevisionは直接編集/API/インポートも含め変更時に単調増加し、同じ値に戻しても古いプレビューを受理しない。所属revisionは現行Crossoverの所属行を変更したときのみ増加。差替の参照・タグ照合用に独立した内容revisionを用いる。D1のトランザクションとCHECK guardにより、照合・保存・履歴の途中状態を残さない。既存のスナップショット更新トリガはそのまま利用する。

`npm run test:crossover-audit` は架空データの一時D1を使い、OAuthスコープ、IDページング、記法診断、旧/新差分、CAS競合、再送拒否、共有語拒否、履歴復元、枠入替・差替、派生/熟語参照保護、原子的ロールバックを確認する。実際のスナップショット公開処理を一時D1/R2で稼働させ、メモ更新と入替でジャーナル作成・公開の呼出し・別Chapterの型付き参照/フレーズ親/派生語リンクのID保持と番号更新も検証する。本番への書込みは含まない。
