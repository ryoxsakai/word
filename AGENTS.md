# Crossover / Vocab 開発・編集ガイド

作業を始める前に、この文書から該当する最新版の仕様書を読む。
個々の仕様・基準は以下の文書が正本であり、ここには重複記載しない。

| 作業 | 読む文書 |
| --- | --- |
| タグ・メモ・表示・レンダラー・旧記法互換 | [MARKUP.md](MARKUP.md) |
| 見出し語、語義、IPA、CEFR、派生語、語法、熟語・フレーズの編集 | [EDITORIAL.md](EDITORIAL.md) | 
| 独立熟語編の選定・類義/対義/別形・索引・メモ監査 | [IDIOM-EDITORIAL.md](IDIOM-EDITORIAL.md) |
| Crossover冊子印刷索引の代表形・逆引き整理・候補監査 | [INDEX.md](INDEX.md) |
| フレーズの採否・文型表記・品詞別基準・配列 | [PHRASES.md](PHRASES.md) |
| 見出し語の選定・重複・所属・学習順序の独立監査 | [STRUCTURE.md](STRUCTURE.md) |
| 定期監査、差分、変更対象、競合、差し替え・入れ替え、履歴・検証 | [AUDIT.md](AUDIT.md) |
| 第2巡・印刷前監査の実行順・毎回の確認項目 | [AUDIT-CHECKLIST.md](AUDIT-CHECKLIST.md) |
| MCP接続・権限・ツール仕様 | [worker/MCP.md](worker/MCP.md)、熟語APIは [worker/IDIOM_MCP.md](worker/IDIOM_MCP.md) |
| 単語イラストの画風参照・生成・承認後登録 | [worker/ILLUSTRATIONS.md](worker/ILLUSTRATIONS.md) |
| 閲覧型編集UI・操作・デザイン | [DESIGN.md](DESIGN.md)、[docs/](docs/) |

## 共通の作業手順

1. `main` の最新版と対象の単語帳・Section・stable ID・保存状態を確認する。
2. 作業の対象と要件に応じ、上表の文書を確認し、修正範囲を限定する。
3. データ編集は監査の手順に従い、共有語の全所属への影響を明示する。
   [EDITORIAL.md](EDITORIAL.md) の本人承認範囲に従い、確実な発音・訳の誤りは共有客観訂正、
   教材最適化は別の共有教材編集モードと専用MCPを用いる。旧版等の所属・別IDは維持する。
   コード変更は合成テストデータで検証し、実際の利用経路・表示・保存後状態を確認する。
4. 仕様変更は該当MDを更新する。PR・本番反映とデータの変更はそれぞれの許可範囲内で行う。
   資格情報や個人情報、実データのダンプ、署名付きURLはリポジトリに入れない。
5. 実施済み・未検証・保留を区別し、変更内容・根拠・検証結果を記録する。

このガイドの記載は、アカウントの権限や個別操作の承認を代替しない。
