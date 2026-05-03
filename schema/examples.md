# Schema Examples

> 本檔示範 schema/CLAUDE.md 中各操作的實際運用，使用通用範例而非真實專案資料。

## 範例 1：攝入一個技術部落格文章

**輸入：** 使用者貼上 `https://example.com/blog/transformer-architecture`

**LLM 流程：**
1. 啟動 `node .tools/extract.mjs` 取得 Markdown 並存入 `raw/articles/transformer-architecture-2026.md`
2. 在 `wiki/summaries/` 建立 `summary-transformer-architecture-2026.md`，frontmatter 為：

```yaml
---
title: Transformer Architecture Deep Dive
type: summary
tags: [transformer, deep-learning, attention]
sources: [raw/articles/transformer-architecture-2026.md]
created: 2026-01-15
updated: 2026-01-15
confidence: high
source_url: https://example.com/blog/transformer-architecture
source_type: Article
value_score: 8
intent: technical-implementation
priority: high-signal
why_it_matters: 用 mental model 解釋 self-attention 的計算流程，適合需要實作的工程師。
---
```

3. 識別新概念 `self-attention`、`multi-head-attention`，於 `wiki/concepts/` 建立對應頁。
4. 識別實體 `Transformer`，於 `wiki/entities/` 建立對應頁（type: model-architecture）。
5. 更新 `index.md` 與 `log.md`。

## 範例 2：跨頁矛盾偵測

`wiki/concepts/llm-context-window.md` 寫：「GPT-4 Turbo 的 context window 是 128K tokens」

`wiki/summaries/summary-2026-anthropic-blog.md` 寫：「Claude 4 系列預設 context window 200K，可擴展至 1M」

Lint 時 LLM 偵測這兩個聲明聚焦相同主題（context window）但無矛盾，僅在兩頁之間建立交叉引用 `[[llm-context-window]]`。

若改為「GPT-4 Turbo context window 為 32K」與「GPT-4 Turbo context window 為 128K」，則 lint 會在兩頁插入 `[CONFLICT]` block。

## 範例 3：原子化（atomize）

從 `wiki/summaries/summary-attention-paper.md` 中的核心聲明：

> 「Attention is all you need 提出 multi-head attention，使用 8 個 heads 在 base model 中。」

可原子化為：

```yaml
---
type: atom
claim_type: empirical-fact
source: raw/papers/attention-is-all-you-need.pdf
confidence: high
---

> Vaswani et al. (2017) base Transformer 模型使用 8 個 attention heads。

**支持來源：** Section 3.2.2, Table 3
```

存於 `atoms/transformer-base-model-uses-8-heads.md`。

## 範例 4：Slides 輸出

使用者：`查詢 解釋 self-attention 給後端工程師聽 --slides`

LLM：
1. 搜集 `wiki/concepts/self-attention.md` 與其引用頁
2. 用 `schema/templates/slides.md` 為骨架，輸出 5-7 頁 Marp 投影片
3. 存於 `wiki/slides/self-attention-for-backend-engineers.md`
