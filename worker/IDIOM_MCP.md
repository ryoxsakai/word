# 熟語MCP

熟語タブの独立DBを `/mcp` と `/mcp-write` に公開する。`/mcp` の閲覧は公開し、編集には `vocab:read` と `vocab:write` のOAuth権限を必須とする。`/mcp-write` は閲覧もOAuth認証を必要とする。データ・画面の収録方針は変更しない。

| 用途 | ツール |
|---|---|
| 目次・DBキー・表示番号・件数 | `get_idiom_structure` |
| 一覧・ページング | `list_idioms` |
| 表現・語義・別表記・メモの検索 | `search_idioms` |
| 全語義と語義別参照の取得 | `get_idiom` |
| 1〜30件の一括追加 | `create_idioms` |
| 部分更新・掲載/非表示 | `update_idiom` |
| Section移動 | `move_idioms` |
| Section内の並べ替え | `reorder_idioms` |
| Chapter/Group/Section追加・名称変更・所属変更・順序変更 | `update_idiom_structure` |
| 重複の統合 | `merge_idioms` |

全ツールに `vocab.` 接頭辞の別名もある。`list_id` は単語帳と共通だが、熟語の `idiom_id`、`section_key`、`chapter_key`、`group_key` は熟語専用。表示番号や単語用の数値IDを渡さない。

## 取得

`get_idiom_structure` は全Section（空・非表示のみのSectionを含む）、Chapter/Groupの対応、全件数と表示件数を返す。画面の番号は共通の `groupIdiomEntries` で計算し、検索・ページング前に付与する。非表示項目の `display_no`、画面に出ないSectionの `display` はnull。

`list_idioms` / `search_idioms` は既定50件、最大100件。`pagination.nextOffset` を次の `offset` に渡す。`include_hidden: true` で非表示項目も取得。`get_idiom` は `idiom_id` または完全一致 `phrase` のいずれかで取得する。別表記も完全一致検索に含み、複数候補時はIDを要求する。参照は各語義の `refs` に単語IDと出典を返し、必要なら `get_word` で単語詳細を読む。

## 編集・競合防止

取得応答の `revision` を全編集ツールの `expected_revision` へ渡す。成功後は再取得する。改訂番号はDB全体の熟語専用番号で、別単語帳への熟語編集でも更新される。既存の画面エディターからの変更もトリガーで検知する。

全入力を検証した後、revisionの一致検査・更新・監査履歴を1つのD1 batchで実行する。競合・参照切れ・SQL失敗時は全体がロールバックする。競合時は自動的に古い内容を再送せず読み直す。

`update_idiom` は省略項目を保持する。`meanings` を指定する場合だけ全語義配列を置換し、保持する語義には取得済みの `id` を渡す。各語義の `word_ids` を省略するとその語義の既存参照を保持し、空配列なら解除する。`notes` / `synonyms` / `antonyms` は空文字でクリアできる。掲載を外す場合は `hidden: true`。熟語画像は現在のDBに保存欄がないため、この変更には画像アップロードを含めない。

## 構成変更・統合

`update_idiom_structure.sections` に完成形を指定する。取得したSectionから `section_key, subtitle, chapter_key, chapter_subtitle, chapter_order, sort_order, group_key, group_subtitle, group_order, display_number` の入力フィールドだけを取り出す。既存キーは維持する。新しいキーは追加され、省略できるのは空Sectionだけ。Group/Chapterは各Sectionのメタデータで表現されるため、空のGroup/Chapterを単独では作らない。`sort_order` がSectionの実際の並びを決める。

`reorder_idioms` は指定Sectionの全ID（非表示も含む）を1回ずつ渡す。`move_idioms` は指定先の末尾へ移動する。

`merge_idioms` は全語義ID・参照を移動し、元の表現・IDをaliasesへ保存する。語義文が同じでも意味の違いを機械判定して削除せず、必要なら統合後に明示的に語義配列を編集する。元データは `list_recent_changes` で確認できる監査履歴に保存する。

## 検証・接続

`npm run test:idiom-mcp` で取得、ページング、部分更新、参照保持、別単語帳拒否、統合、構成、同時編集、ロールバック、OAuth経路を検証する。`npm run test:mcp-write` は実D1互換環境でOAuthを通すテストも含む。公開後は `node test/idiom-mcp.production.mjs` でツール一覧と公開熟語DBを読み取り照合する。

サーバーに新ツールが公開されても、チャット側が保持するツール一覧は別に更新が必要な場合がある。新しい接続のツール一覧に上記10種類があるか確認する。既存チャットのツール一覧が古いことと、サーバーでの実装・公開状況を区別する。

## 熟語Label

`update_idiom_structure.sections[].labels` に `[{key, name}, ...]` を指定する。配列順がLabel順。省略時は既存定義を保持する。使用中のLabelの削除、キー・名前の重複は拒否する。

`create_idioms`、`update_idiom`、`move_idioms` は `label_key` に対応。nullで解除、省略時は同じSectionなら保持し、別Sectionへ移動すると解除する。Labelは移動先Sectionで定義されたキーのみ指定できる。

取得APIはSectionの`labels`と熟語の`labelKey`（MCPでは`label_key`）を返す。Label順・内部登録順で表示し、遅延取得、検索、索引参照番号、編集画面、印刷で共通の順序を使用する。

0055は保存欄と整合性トリガーを追加する。0056はGroup 2を前置詞ごとのSectionへまとめ、元の細分類をLabelへ移す。元Section・熟語行は`idiom_group2_sections_backup`・`idiom_group2_entries_backup`に保存する。語義、単語参照、別形、画像、非表示設定には変更を加えない。

## Crossover 熟語編の一時選定下書き（2027-01-02）

- 本人用の画面: `/setting/idiom-selection.html`。既存OAuthの認証済み編集経路のみにAPIを追加する。既存サービスは単一所有者のAPIキーで認可し、OAuth `sub` / client_id は端末・接続ごとに異なるため、下書きは固定単一所有者名前空間（`crossover-owner`）に置く。未認証や公開閲覧APIからの取得は不可。別ユーザーアカウントを持つ将来の多人数環境では、安定した所有者IDに分離するまでこの機能を共有しない。
- `GET /mcp-editor/api/idiom-selection` （`vocab:read`）: `crossover-v3` の現行可視熟語を、Chapter/Section/Label順の番号・安定ID・英語・和訳・別形・短いメモとともに返す。既存の熟語版 `source_revision`、下書き `revision`（未作成0）、各状態の全件ID・集計も返す。隠し・別単語帳を除外。no-store/private。
- `PUT /mcp-editor/api/idiom-selection` （`vocab:read vocab:write`）：`{expected_revision,source_revision,changes:[{id,state:"include"|"exclude"|"pending"}],share:boolean}`。両revisionを条件付きSQL更新で検証し、競合は409、非可視ID・他リスト・重複・不正状態は400。元熟語のテーブル・リビジョン・所属・表示設定・公開スナップショットを変更しない。migration 0065 の独立行のみ更新し、`share:true` 時はその時点の選定を独立の共有スナップショットとして保持する。後から他端末で変更しても共有済み版は上書きしない（次の明示共有まで）。
- 読み取り専用認証MCP `get_crossover_idiom_selection_draft`（引数なし、`vocab:read`）: 現行可視対象について `included_ids`・`excluded_ids` 全件、`decisions`、`counts`、`revision` と、明示共有済みの `shared_revision`・`shared_at`・`shared` を返す。掲載から外れた過去判定は集計対象外とし、その件数を `no_longer_visible_count` に示す。教材への適用は別の本人承認・監査が必要。MCPツール更新時は接続側のツール一覧を再読み込みする。

- 選定URLを直接開いた場合、既存の同一origin編集tokenが有効ならそのまま使用し、未認証・401・キャンセル・古いcallbackの場合は明示ログインを案内する。通常のOAuth S256 PKCEと既存の read/write scope・正確なcallback URL・clientを使用。モバイルの別タブcallbackに限り、15分以内のstate別同一origin一時PKCEを復元し、state/URI/期限を照合する。成功・失敗・取消で該当の一時情報とOAuth queryを消し、再認証を可能にする。通常編集の自動認証挙動は変更しない。

## Crossover 熟語編500件の承認済み構造再編

選定下書きの共有・教材への反映は別操作とする。以下は認証済みMCP専用の一括再編であり、個別編集を繰り返さず原資料を保全する。実際の本人承認済みID一覧や内容をソース管理に格納しない。

- `preview_crossover_idiom_reorganization`（`vocab:read`）: 元熟語revision、本人が明示共有したrevision、可視1201のstable ID全順序、7章44節の配置500件、型付き関係44件を受け取り、現行全1657件と照合する。読み取り専用。共有選定との差分（採用維持458・入替42）、既存非表示456の保全、新規非表示701、節ごとの件数・最終ID順・関係内訳・内容ハッシュ・`preview_hash` を返す。
- `apply_crossover_idiom_reorganization`（`vocab:read vocab:write`）: 同一plan・preview_hash・`confirm:"APPLY_CROSSOVER_IDIOM_500"` が必要。元revisionと共有JSONを原子的に再検査し、構造追加・500件の所属/順序/Label解除・701件の非表示・関係追加・元構造履歴を単一D1 batchで実行する。全1657 stable ID、語義、参照、メモ、元の類反別形、alias、図版関連付け、更新時刻を変更しない。既存非表示456の配置は保持する。再実行時は同じ履歴を返し、再変更しない。反映後に全ID/内容/旧構造/新構造/関係/表示順を読み戻して照合する。
- `rollback_crossover_idiom_reorganization`（同書込み権限）: `history_id`、適用直後の `expected_revision`、`confirm:"ROLLBACK_CROSSOVER_IDIOM_500"` で元1201掲載へ戻す。この間に別の熟語編集や内容変更があれば拒否し、自動で上書きしない。履歴と再実行防止は残す。
- 関係は既存テキスト欄とは独立したmigration 0066の表に保存する。代表項目に非表示類義・別形をinbound、両方掲載する対義項目にoutboundで付加する。既存の `synonyms`/`antonyms`/`alternateForms` は消去しない。公開index/section/fullは `selectionRelations`（kind, sourceId, sourcePhrase, targetId, targetPhrase, relatedId, relatedPhrase, relatedMeaning, note, direction, sortOrder）、MCPは `selection_relations` を必要項目に返す。非表示alias stable IDの直接取得には `selection_canonical_id` も返すが、元の記録自体を保持する。選定再編で今回除外された701件だけ、未復元の専用履歴と現在のhidden状態から `selectionArchived: true`（MCPは `selection_archived`）を導出する。非alias項目は正規明示参照の場合のみ番号なし原記録へ解決し、通常検索・索引には含めない。従前からの非表示456件はflagを付けず、既存アクセス境界を維持する。既登録の別表記/aliasの曖昧衝突は従来通り自動参照を解決しない。対義項目は互いの独立番号を使用する。
- この操作は内容/メモ監査を開始する許可にはならない。後続編集は別に承認を得て行う。
