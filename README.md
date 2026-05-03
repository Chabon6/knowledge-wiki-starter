# knowledge-wiki-starter

> 「維護知識庫最無聊的部分不是閱讀或思考 — 而是記帳。LLM 不會覺得無聊、不會忘記更新交叉引用、一次能觸及 15 個檔案。」 — Andrej Karpathy

基於 [Karpathy LLM Wiki](https://gist.github.com/karpathy/442a6bf555914893e9891c11519de94f) 架構的個人知識管理 starter，內建 LLM 攝入引擎、schema 演化機制與 Obsidian 整合。

## 為什麼？

傳統 RAG 每次查詢都從零檢索推理 — 知識**不會累積**。LLM Wiki 把知識「編譯」成持久化 Markdown，每次攝入新來源都觸發級聯更新，知識庫**複利式成長**。

```
RAG：  問題 → 檢索 → 推理 → 答案（下次重來）
Wiki： 來源 → 編譯 → 累積 → 問題 → 秒答（知識持續疊加）
```

## 角色分工

| 你（策展人） | LLM Agent（圖書館員） |
|-------------|----------------------|
| 挑選高品質來源 | 讀取、摘要、分類 |
| 存入 `raw/` | 建立交叉連結 |
| 提問探索 | 更新索引與日誌 |
| 質疑 AI 產出 | 定期健檢維護 |

## 架構

```
knowledge-wiki-starter/
├── raw/              原始資料（LLM 只讀不寫）
├── wiki/             LLM 編譯的知識頁面
│   ├── concepts/     概念定義
│   ├── entities/     人物/組織/工具
│   ├── summaries/    來源摘要
│   ├── comparisons/  A vs B 比較
│   ├── overviews/    主題總覽
│   └── slides/       Marp 投影片
├── schema/           系統規則（CLAUDE.md 為核心）
├── .tools/           攝入引擎（extract.mjs + 8 個 extractors）
└── .claude/          LLM agent 指令與 hook
```

## 安裝

```bash
git clone https://github.com/<your-account>/knowledge-wiki-starter.git my-wiki
cd my-wiki
cd .tools && npm install && cd ..
```

需求：
- Node.js 18+
- Claude Code（或同等支援 skills 的 LLM agent）
- 選用：Obsidian 用於瀏覽

## 第一次使用

1. 在 Obsidian 中開啟此目錄為 vault
2. 啟動 Claude Code，於 prompt 輸入：
   ```
   攝入 https://example.com/some-article
   ```
   或對本地檔案：
   ```
   攝入 raw/articles/your-file.md
   ```
3. LLM 會：
   - 提取內容（社群貼文、PDF、YouTube、GitHub repo 等都支援）
   - 建立摘要頁
   - 識別概念與實體並建立對應頁
   - 更新 `index.md` 與 `log.md`

## 核心操作

| 指令 | 用途 |
|------|------|
| `攝入 <URL或檔案>` | 攝入新來源，觸發級聯更新 |
| `查詢 <問題>` | 對 wiki 提問 |
| `健檢` 或 `lint` | 結構檢查 + LLM 語意分析 |
| `歸檔 <page>` | 歸檔頁面並更新反向連結 |
| `原子化 <page>` | 將 wiki 頁拆解為原子聲明（300 頁後啟用） |

完整 schema 規範見 [schema/CLAUDE.md](schema/CLAUDE.md)。

## 進階：搭配 Discord 自動攝入

若要把網址貼到 Discord 自動攝入到此 wiki，搭配 [claude-discord-bridge](https://github.com/<account>/claude-discord-bridge) 使用：

1. 安裝 bridge 並啟動 Discord bot
2. 在 bridge 的 `.env` 設定：
   ```
   WIKI_INGEST_CHANNEL_ID=<your-channel-id>
   WIKI_DIR=/path/to/this/repo
   ```
3. 在指定頻道貼網址即可自動攝入

## 工具鏈

| 工具 | 角色 |
|------|------|
| Obsidian | 瀏覽 wiki、Graph View 視覺化 |
| Claude Code | LLM agent（攝入 / 查詢 / 健檢） |
| Git + GitHub | 版控與雲端備份 |
| Web Clipper | 瀏覽器一鍵存文章到 raw/ |

## 品質控制

- 每個聲明可追溯到 `raw/` 中的原始來源
- 明確區分：事實（Fact）/ 推論（Inference）/ 待確認（TBD）
- 矛盾標記 `[CONFLICT]`，LLM 不選邊，等待人類決定
- 信心等級：`high`（直接引用）/ `medium`（多來源推論）/ `low`（間接）

## 參考資源

- [Karpathy LLM Wiki Gist](https://gist.github.com/karpathy/442a6bf555914893e9891c11519de94f)
- [Karpathy's LLM Knowledge Bases](https://antigravity.codes/blog/karpathy-llm-knowledge-bases)
- [VentureBeat 報導](https://venturebeat.com/data/karpathy-shares-llm-knowledge-base-architecture-that-bypasses-rag-with-an)

## License

MIT

---

> 靈感來自 Vannevar Bush 的 Memex（1945）— 個人化知識存儲的願景。80 年後，LLM 補上了維護自動化這塊最後的拼圖。
