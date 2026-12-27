# cashflow-app — Claude Code 向けの案内

個人向け支出管理・キャッシュフロー最適化アプリ。利用者は本人と、本人が許可した知人数人（iPhone の Safari / ホーム画面に追加した PWA）。データは利用者ごとに完全に分離（RLS + (user_id, id) の複合キー）。
要件は非公開リポジトリ `asih-collab/Cash-Flow-Optimization` の `docs/requirements/` にある（00〜07）。**このリポジトリは公開なので、家計の数字・メールアドレス・鍵・トークンを絶対に含めない。**

## 構成

| 層 | 技術 | 場所 |
|---|---|---|
| UI | HTML / CSS / TypeScript（フレームワークなし、依存最小） | `src/ui/`（`views/` に画面、`dom.ts` は小さなヘルパー） |
| ロジック | 純粋な TypeScript（テスト対象） | `src/lib/`（`period` 予算期間、`stats` 集計・日別、`budget` 予算と残額、`budgetPlan` 来月の予算の案、`recurring` 毎月の自動計上、`summary` 月次サマリ、`categories` 初期セットと並び、`store` データ操作、`sync` 同期、`supabase` 最小クライアント、`db` IndexedDB） |
| オフライン | 自前の Service Worker | `src/sw.js`（テンプレート）→ `scripts/build-sw.mjs` が `dist/sw.js` を生成 |
| データ | IndexedDB（端末が正）+ Supabase（Postgres, RLS） | `supabase/migrations/`、`supabase/README.md` |
| 通知 | Web プッシュ。Edge Function `notify`（`supabase/functions/notify/`、WebCrypto だけで暗号化と署名）を pg_cron が毎日呼ぶ。端末側は `src/lib/push.ts` と `src/sw.js` の push イベント | `scripts/setup-push.mjs` で鍵・配備・予定を反映 |
| 公開 | GitHub Pages（`main` への push で GitHub Actions が test → build → `gh-pages` ブランチへ配置。Pages はそのブランチを公開する） | `.github/workflows/deploy.yml` |
| ルーティング | ハッシュ（`#/` ホーム、`#/add` 記録、`#/edit?id=` 修正、`#/history?p=&d=&v=&f=` 履歴（カレンダー。`d` は選んだ日。`v=list` で一覧、`f=expense|income` で絞り込み）、`#/summary?p=` サマリ、`#/budget?p=` 予算、`#/recurring` 固定費・定期の収入、`#/debts?id=` リボ・分割の残高、`#/goals?id=&ch=` 貯金の目標・節約のチャレンジ（鍵付きの目標は `src/lib/privacy.ts`）、`#/receipt?text=` レシートの読み取り（アプリ内のカメラ + Tesseract（`src/lib/ocr.ts`、部品は `dist/ocr/`）、または iPhone の文字認識の文字）、`#/settings`、`#/categories`、`#/login`、`#/handoff`）。`p` は予算期間の初日。`#/add?amount=1200&cat=デート&save=1`（ショートカット用。`save=1` で開いた瞬間に保存）や `#/add?copy=<記録の ID>`（コピー）や `#/add?date=YYYY-MM-DD&type=income&ret=<戻り先>` で値を渡せる（`ret` は保存後の戻り先） | `src/main.ts` |

公開 URL: `https://asih-collab.github.io/cashflow-app/`（`vite.config.ts` の `base` と一致させる）

## コマンド

```bash
npm ci                 # 依存の入手（.npmrc で legacy-peer-deps）
npm run dev            # 開発サーバー（Service Worker は無効）
npm run typecheck      # 型チェック
npm run test:unit      # vitest（tests/unit）。予算期間・集計・カテゴリ順・同期・ストア
npm run test:e2e       # ビルド（--mode e2e。vite.config.ts のダミー接続先）→ Playwright（iPhone 14 のビューポート、Chromium）
npm test               # 上 2 つ
npm run test:coverage  # ユニットテストのカバレッジ（coverage/）
npm run test:e2e:coverage  # 自動操作テストでブラウザが実際に動かした範囲（ソースマップで元の .ts に戻して集計。coverage-e2e/）
npm run build          # 本番ビルド（dist/）。VITE_SUPABASE_URL / VITE_SUPABASE_PUBLISHABLE_KEY を環境変数で渡す
npm run icons          # アイコン PNG を作り直す（通常は不要）
```

Playwright は `@playwright/test` 1.56 系に固定。ローカルに Chromium が無い場合は `npx playwright install chromium`。
CI では `.github/workflows/deploy.yml` の `test` ジョブが同じことを行う。テストが落ちると公開されない。

## 環境変数（ビルド時）

| 変数 | 内容 | どこで設定するか |
|---|---|---|
| `VITE_SUPABASE_URL` | `https://<ref>.supabase.co` | GitHub の Variables `SUPABASE_URL` / ローカルは `.env.local`（`.env*` は全て gitignore） |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Publishable key（公開前提の鍵。それでもリポジトリには置かない） | GitHub の Variables `SUPABASE_PUBLISHABLE_KEY` / ローカルは `.env.local`（gitignore 済み） |

未設定でもビルド・動作はする（端末内のみに保存、ログイン画面に注意書きが出る）。値をリポジトリに置くことは環境の保護機能で拒否されるため、GitHub の Variables に本人が登録する。

## Supabase

- 反映手順とスキーマの説明は `supabase/README.md`
- Management API は `api.supabase.com`。プロジェクトの `*.supabase.co` には Claude のクラウド環境から直接つなげない（テストはフェイクで行う）
- Auth はメールの 6 桁コード（Brevo の SMTP 経由、文面は `supabase/auth-config.json`）。ログイン画面は 6 桁そろうと自動で検証。メールのリンクを Safari で開いた場合は `#/handoff` で「ログイン情報をコピー」→ PWA のログイン画面で貼り付け（`src/lib/handoff.ts`）
- 新規登録は `private.allowed_emails` にあるメールだけ（管理者が追加）。利用者を増やす手順と独自 SMTP の設定は `supabase/README.md`

## デザイン

- 方向性は「Night Ledger」（`docs/決定記録.md` 参照）。常にダーク、アクセントは朱色 1 色。色・角丸などは `src/app.css` の `:root` の CSS 変数で管理
- 数字は `.num` / `.amount` / `.big`（Anton）、ラベルは `.mono` / `h2`（JetBrains Mono、大文字）、日本語はヒラギノ角ゴの太字。フォントは `public/fonts/`
- アートワークは `src/ui/art.ts`（SVG 生成。ホームと初回画面は `ember`）、アイコンは `src/ui/icons.ts`
- 画面を変えたら iPhone 14 と iPhone SE のスクリーンショットで確認する（記録画面の保存ボタンがタブに隠れないこと）

## 設計上の決まり

- **記録は 3 タップ**（金額 → 中分類 → 保存）。これを超える入力は「詳細」に隠す。日付は今日、支払い手段は前回と同じ
- 金額は整数円。集計は発生日（使った日）ベース
- 端末内 IndexedDB が正。保存は即時、同期はあとから（`outbox` に未送信を残す）。衝突は `updated_at` が新しい方
- 初期データ（カテゴリ・支払い手段）は固定 UUID・固定の古い時刻。別端末で先に使っていた場合にそちらが勝つため
- 削除は論理削除（`deleted_at`）
- ホームは予算がある月は「あと使える額」、ない月は「今月の変動費合計」が主役
- テストの数字・名前は作り物にする（本人の残高・計画・目標の名前を公開リポジトリに入れない）
- 自動計上の記録 ID は「ルール ID + 年月」、予算の ID は「大分類 + 期間の初日」から決める（複数端末で重複させないため）。この仕組みを変えるときは二重計上のテスト（`tests/unit/recurring.test.ts`、`sync.test.ts`）を必ず通す

## 作業の記録

- **コミット・プッシュ（公開）の前、データベースのデータを変える前は、変更内容（何を・なぜ・画面の変化・テスト結果・リスク）を利用者に説明して承認を得る**（利用者の決まり。承認なしに進めない）
- 決定と変更は `docs/決定記録.md` に追記する
- 利用者向けの説明は `docs/使い方.md`（平易な日本語）
- 要件そのものを変える場合は、非公開リポジトリ側の該当ドキュメントの「決定事項と理由」にも追記する

## ロードマップ（07_MVPスコープ.md より）

段階 1（本リポジトリの現状）: F01 クイック記録、F04 カテゴリ、F02 ホーム（合計版）、F10 ログインと同期、ホーム画面追加の案内
段階 2（2026-10-03 実装済み）: F05 予算、F06 固定支出・給料の自動計上、F07 月次サマリ、F11 編集・過去日付・履歴
段階 3（2026-10-24 実装済み）: F08 リボ残高（`src/lib/debt.ts`）、F09 通知 C・E、iOS ショートカット（`save=1`）
段階 3.5（2026-10-25 実装済み）: F23 改善アドバイス（`src/lib/advice.ts` / ルールは `src/lib/adviceRules.ts`、見直しは `docs/アドバイスの見直し.md`）
追加（2026-10-26）: レシートの読み取り（`src/lib/receipt.ts`、精度は `tests/unit/receipt.test.ts` のサンプルで測る）
