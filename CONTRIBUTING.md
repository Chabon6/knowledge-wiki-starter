# Contributing

感謝你考慮對 knowledge-wiki-starter 做出貢獻。本專案是個人知識管理系統的「框架」，使用者在自己的 wiki 中累積的內容不在本 repo 範圍。

## 貢獻類型

歡迎以下類型的貢獻：

1. **新增 extractor** — 為新平台（例：Bilibili、Reddit、Mastodon）建立提取器
2. **改善 schema** — 提出 `schema/CLAUDE.md` 的規則改進
3. **修 bug** — 既有 extractor 失效、lint 報錯等
4. **i18n** — schema 與 templates 的英文版本
5. **範例** — 在 `schema/examples.md` 加入新的使用情境

## 不接受的 PR

- 包含個人筆記、測試資料、wiki 內容的 PR
- 只改 README 修飾性文字、無實際功能改動的 PR
- 引入新的 npm dependency 而沒說明必要性的 PR

## 開發流程

```bash
git clone https://github.com/<account>/knowledge-wiki-starter.git
cd knowledge-wiki-starter
cd .tools && npm install
```

### 新增 extractor

1. 在 `.tools/extractors/` 建立 `<platform>.mjs`，匯出 `extract(url, options)` 函式
2. 在 `.tools/extract.mjs` 的路由表加入新平台 URL 模式
3. 在 `schema/CLAUDE.md` 的「URL 類型偵測與路由表」加入新列
4. 提交 PR，在說明中附上：
   - 範例 URL（請使用公開、不需登入、不會過期的內容）
   - 提取輸出範例（前 100 行）

### 改 schema

1. 在 `schema/changelog.md` 開頭加入新版本說明
2. 修改 `schema/CLAUDE.md` 對應段落
3. 若是破壞性變更，附上 migration 指引
4. PR 必須說明驅動修改的 use case

## Code Style

- ESM (`.mjs`)，Node.js 18+
- 使用 `node:` 前綴的內建模組（如 `import { join } from 'node:path'`）
- 不引入新的 runtime dependency 除非必要
- 每個 extractor 都要有 SSRF 防護與大小限制

## License

提交 PR 即同意以 MIT 授權釋出你的貢獻。
