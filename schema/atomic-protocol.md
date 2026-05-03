---
title: Atomic Layer Protocol
version: draft-0.1
status: design
created: 2026-04-19
trigger_threshold: 300 pages
---

# Atomic Layer Protocol

> 本文件設計於 wiki 擁有 54 頁時（2026-04-19）。
> **觸發條件：** wiki 總頁數達到 300 頁後，啟動原子化流程。
> 在此之前，本協定僅作為設計藍圖；新攝入內容可選擇性試行（見「試行流程」一節）。

## 設計哲學

### 為什麼需要原子化層

目前 wiki 以文章為單位（一篇文章 → 一至多個 concept/entity 頁面）。當知識庫擴大，跨文章的知識碎片化問題出現：

- 同一概念在多頁面重複描述，產生輕微矛盾
- 沒有明確機制確保「一個核心聲明只存在一個地方」
- Lint 的矛盾掃描負擔隨頁數增加而線性增長

原子化的核心承諾：**一個原子 = 一個不可分割的知識單元 = 一個明確的 source of truth**。

### 與 llm-atomic-wiki 的關係

本協定借鑒 [cablate/llm-atomic-wiki](https://github.com/cablate/llm-atomic-wiki) 的設計，但做出以下調整：

| llm-atomic-wiki | 本 wiki 調整 |
|----------------|-------------|
| 純原子結構，無摘要層 | 保留現有 summaries/ 層作為入口 |
| 分支即主題 | 保留 wiki/concepts/ + wiki/entities/ 目錄結構 |
| 六階段 pipeline | 簡化為三階段（分類 → 提取 → 驗證） |
| 不可變原子 | 原子允許 supersede（繼承鏈） |

## 原子定義

### 什麼是原子

一個原子是一個 Markdown 檔案，滿足以下條件：

1. **單一核心聲明**：每個原子只陳述一件事
2. **自洽**：不依賴同層其他原子即可理解
3. **可引用**：可作為其他頁面的 wikilink 目標
4. **有溯源**：必須指向至少一個 `raw/` 來源

### 原子 vs 概念頁

| 屬性 | 概念頁（現有） | 原子（新增） |
|------|------------|-----------|
| 粒度 | 主題層（一個概念的全貌） | 聲明層（一個核心事實） |
| 長度 | 200-800 字 | 50-200 字 |
| 目錄 | `wiki/concepts/` | `wiki/atoms/` |
| 目的 | 理解一個概念 | 引用一個聲明 |

### 原子的 frontmatter

```yaml
---
title: 聲明的一句話摘要
type: atom
atom_type: claim | definition | relation | example | metric
parent_concept: "[[相關概念頁]]"
sources: [raw/articles/xxx.md]
created: YYYY-MM-DD
confidence: high | medium | low
supersedes: null  # 若此原子取代舊原子，填入舊原子路徑
---
```

### atom_type 說明

| 類型 | 說明 | 範例 |
|------|------|------|
| `claim` | 可被驗證的事實陳述 | "TSMC Q1 2026 營收 839 億美元" |
| `definition` | 術語的精確定義 | "CoWoS 是 Chip-on-Wafer-on-Substrate 封裝技術" |
| `relation` | 兩實體/概念間的關係 | "Anthropic 是 Claude 的開發公司" |
| `example` | 具體案例或數據 | "vibe coding 案例：Cursor 用於 React 開發" |
| `metric` | 量化指標 | "Claude Sonnet 4.6 的上下文視窗為 200K tokens" |

## 三階段原子化流程

### 觸發條件

執行 `ingest <url>` 後，若 wiki 總頁數 ≥ 300，自動追加原子化階段。
若 wiki 頁數 < 300，僅在使用者輸入 `atomize <page>` 時手動觸發（試行模式）。

### 階段一：分類（Classify）

讀取新攝入的 summary 頁，識別可提取的知識單元：

```
對每個段落或事實性陳述，判斷：
  - 是否可被獨立引用？
  - 是否包含一個核心聲明？
  - 是否有明確來源？
如果三者皆是 → 標記為候選原子
```

輸出：候選原子清單（title + atom_type + 對應段落）

### 階段二：提取（Extract）

對每個候選原子：

1. 精煉為 50-200 字的自洽描述
2. 確認 parent_concept（若無對應概念頁，建議新增）
3. 檢查是否有已存在的相似原子（避免重複）
   - **重複判斷標準：** 若兩原子的 title 在語意上表達同一命題（主詞相同且謂詞可互換），視為重複 → 新原子 supersede 舊原子
   - **並列標準：** 主詞相同但時間點不同（如不同季度的數據）或訴諸不同面向 → 兩者並列存在
   - 若確認重複 → 新原子填入 `supersedes: <舊原子路徑>`，舊原子不刪除（供歷史溯源）
   - 若無重複 → 建立新原子

原子存放路徑：`wiki/atoms/<概念域>/<atom-id>.md`
命名規則：`<概念域>-<動詞>-<主詞>.md`（全小寫 kebab-case）

範例：
- `wiki/atoms/semiconductor/tsmc-reported-revenue-q1-2026.md`
- `wiki/atoms/ai-tooling/claude-context-window-200k.md`

### 階段三：驗證（Validate）

對每個新建原子執行雙重檢查：

**3a. 程式性驗證：**
- [ ] frontmatter 完整（title, type, atom_type, parent_concept, sources, created, confidence）
- [ ] sources 指向存在的 raw/ 檔案
- [ ] 字數在 50-200 字之間

**3b. 語意驗證（LLM）：**
- [ ] 是否真的只包含一個核心聲明？
- [ ] 是否與現有原子產生矛盾？（若有，插入 CONFLICT 標記）
- [ ] confidence 等級是否準確反映來源品質？

## 試行流程（300 頁前適用）

在達到 300 頁觸發門檻之前，可對**新攝入的高品質內容**選擇性試行：

### 觸發語句

```
atomize <wiki-page-path>
原子化 <wiki-page-path>
```

### 試行範圍

- 僅對該次指定的頁面執行
- 不修改現有原子（若有）
- 產出原子存放於 `wiki/atoms/` 目錄
- 在對應 summary/concept 頁面加入 `## 原子` 段落，列出提取的原子 wikilinks

### 試行回覆格式

```
原子化完成：<wiki-page-path>
- 提取原子：N 個
- 新建：N 個，跳過（重複）：N 個
- 建議補充概念頁：[[xxx]]（若發現缺口）
原子存放於 wiki/atoms/<概念域>/
```

## 300 頁後的完整整合

達到觸發門檻後，更新 `schema/CLAUDE.md` 的 ingest 流程，在步驟 8（更新 index.md / log.md）之後新增步驟 9：

```
9. 原子化（Atomize）：
   - 對 summary 頁面執行原子提取（三階段流程）
   - 產出原子加入 wiki/atoms/
   - 更新 index.md 的 Atoms 區塊
```

## 目錄結構（300 頁後）

```
wiki/
├── concepts/    # 概念頁（主題層，含 depth/reuse_score）
├── entities/    # 實體頁（含 depth/reuse_score）
├── summaries/   # 文章摘要（攝入入口）
├── atoms/       # 原子層（聲明層，300 頁後啟用）
│   ├── semiconductor/
│   ├── ai-tooling/
│   ├── career/
│   ├── finance/
│   └── mental-models/
├── comparisons/
├── overviews/
└── slides/
```

## Schema 演化觸發條件（本協定新增）

在 `schema/changelog.md` 的觸發條件表中，新增：

| 觸發條件 | 建議內容 |
|---------|---------|
| wiki 頁面超過 300 頁 | 啟動原子化層（`wiki/atoms/`），執行本協定 |
| 同一概念頁面被 3 篇以上文章更新 | 建議將核心聲明提取為原子 |
| Lint 7b 發現概念缺口 ≥ 5 個 | 優先補充高頻缺口概念頁，再評估原子化 |

## 待決定事項

`[blocking]` = 啟動 300 頁流程前必須解答；`[non-blocking]` = 可後續迭代。

- [ ] `wiki/atoms/` 的概念域分類是否與現有 tag taxonomy 對齊？`[blocking]` — 影響目錄結構，啟動前必須確認，避免重組成本
- [ ] 原子的命名規則是否需要更嚴格的驗證（例如 slug 格式 linter）？`[non-blocking]` — 可先以人工審查替代，啟動後再加入自動化
- [ ] Obsidian Dataview 查詢是否需要隨 atom_type 更新？`[non-blocking]` — 不影響原子化本身，可在 wiki/atoms/ 目錄建立後再設計
- [ ] 原子間的繼承鏈（supersedes）是否需要獨立的 lint 規則？`[non-blocking]` — 現有 lint 7a 可涵蓋基本矛盾偵測，supersedes 專屬規則可後續加入
