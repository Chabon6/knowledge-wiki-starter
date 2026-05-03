# Getting Started

> 操作速查手冊。完整 schema 規則見 [schema/CLAUDE.md](schema/CLAUDE.md)。

## 第一週使用建議

1. **攝入 5 篇你長期關注的內容** — 啟動冷啟動模式，LLM 會為每篇建立 summary、抽出概念與實體、建立交叉連結。
2. **跑一次 `健檢`** — 看 LLM 是否識別出有意義的 wiki link 與概念缺口。
3. **試一個 query** — 例如「比較 A 和 B」或「X 是什麼？」LLM 會綜合多頁回答。
4. **檢視 `log.md` 與 `index.md`** — 知識結構是否如你預期？若不是，調整 schema/CLAUDE.md。

## 攝入指令範例

```
攝入 https://www.youtube.com/watch?v=xxx              # YouTube 逐字稿
攝入 https://arxiv.org/abs/2301.12345                 # arXiv 論文
攝入 https://github.com/karpathy/nanoGPT              # GitHub repo
攝入 https://twitter.com/user/status/123              # Twitter/X
攝入 raw/articles/your-clipped-article.md             # 本地檔案
```

## 查詢指令範例

```
查詢 什麼是 self-attention？
查詢 比較 RAG 和 LLM Wiki --table
查詢 LLM 推理優化方法 --slides
查詢 Transformer 演進史 --canvas
```

## 健檢

```
健檢          # 完整：結構檢查 + LLM 語意分析
健檢 --fast   # 快速：僅結構檢查
```

健檢項目：
1. 孤立頁面（無 backlink）
2. 矛盾資訊
3. 過時內容（>90 天）
4. 缺失連結
5. 建議交叉連結
6. 知識缺口
7. LLM 語意分析（跨頁矛盾、概念缺口、過期版本聲明）

## 自訂 schema

`schema/CLAUDE.md` 是 LLM 操作的真理來源。修改原則：
- 不破壞既有頁面格式
- 重大修改記入 `schema/changelog.md`
- 新規則先在小範圍試行（如 atomic-protocol.md 的 300 頁觸發）

## 進階：自動化攝入

- **Web Clipper**：瀏覽器擴充存到 `raw/articles/`，下次攝入會偵測。
- **Discord 自動攝入**：搭配 [claude-discord-bridge](https://github.com/<account>/claude-discord-bridge)，貼網址自動攝入。
- **每小時自動研究**：bridge 的 auto-intel addon 定時針對你關注的 topic 跑 web search 並摘要到 Discord 與 wiki。
