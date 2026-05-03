---
title: Schema Changelog
description: 追蹤 schema 規則的演化歷程，由人類與 LLM 共同維護
---

# Schema Changelog

> Schema 是活的文件，隨知識庫成長而演化。
> 此 changelog 記錄每次規則變更的原因與影響。

## 演化觸發條件

LLM 在以下情境應**主動建議** schema 修改（不可自行修改，須人類批准）：

| 觸發條件 | 建議內容 |
|---------|---------|
| wiki 頁面超過 10 頁 | 檢視 tag taxonomy 是否需要結構化，建議建立 tag 體系 |
| wiki 頁面超過 20 頁 | 建議安裝 Dataview 外掛，新增 frontmatter 查詢規範 |
| wiki 頁面超過 30 頁 | 檢視是否需要 domain-specific sub-schema（如投資、技術分開） |
| wiki 頁面超過 50 頁 | 建議安裝 qmd 本地搜尋，新增搜尋整合規範 |
| wiki 頁面超過 300 頁 | 啟動原子化層，執行 `schema/atomic-protocol.md` 完整流程 |
| 出現第 3 種以上的實體類型 | 建議新增專屬 entity 子範本 |
| 分類困難或搜尋失敗 | 檢視 taxonomy 是否需要新節點或合併 |
| 兩個主題開始重疊 | 建議建立交叉比較頁或合併 taxonomy |
| Lint 連續 3 次報告相同類型問題 | 建議修改 ingest 流程以預防該問題 |
| 使用者連續使用相同的 query 後綴 | 建議將該格式設為預設或新增快捷指令 |
| 新的 raw/ 子目錄出現 | 更新架構概覽中的目錄樹 |
| 使用者修正 LLM 產出的格式 | 將修正納入範本或頁面規範 |
| 同類 URL 擷取降級累積 3 次 | 更新路由表或新增擷取策略 |
| 新的 URL 來源類型出現 | 新增路由表條目與對應擷取流程 |
| 分類法（taxonomy）出現過多窄標籤 | 建議合併為更廣泛的類別 |
| known-issues.md 中同類問題超過 3 條 | 建議將解法固化為 schema 規則 |

## 修改流程

1. LLM 在 lint 報告或 ingest 過程中發現需要演化的部分
2. 在 log.md 記錄建議：`[schema-proposal] 建議內容`
3. 等待人類批准（人類可在 log.md 中回覆 `[approved]` 或 `[rejected]`）
4. 批准後，LLM 修改 schema/CLAUDE.md 並在此 changelog 記錄

## 變更紀錄

### [2026-05-02] v1.6.0 -- Phase 3 搜尋工具驗證

- **確認：** Obsidian Dataview 外掛 v0.5.68 已安裝並啟用（`.obsidian/plugins/dataview/`，列於 `community-plugins.json`）
  - 此安裝早於本次 session，於 Phase 3 審核時發現已完成
- **新增：** qmd v2.1.0 本地 Markdown 搜尋引擎（`npm install -g @tobilu/qmd`）
  - 功能：BM25 全文搜尋 + 向量語意搜尋 + LLM re-ranking，全程本地執行
  - 安裝指令：`npm install -g @tobilu/qmd`（需使用者手動執行，沙箱限制阻擋 global install）
  - 索引指令：`qmd index ./wiki`（指向你的 wiki 目錄）
  - 搜尋指令：`qmd search "查詢語句"`
  - 免安裝用：`npx @tobilu/qmd index wiki` + `npx @tobilu/qmd search "query"`
- **原因：** wiki 已達 258 頁（大幅超過 50 頁里程碑），Phase 3 搜尋工具安裝逾期

### [2026-04-19] v1.5.0 -- LLM 語意 Lint + depth/reuse_score + 原子化協定

- **新增（Phase 1）：** Lint 操作新增第 7 項「LLM 語意 Lint 階段」，包含三個子步驟：
  - `7a. 跨頁面矛盾掃描`：找出語意上互相矛盾的跨頁面陳述並插入 CONFLICT 標記
  - `7b. 概念缺口偵測`：找出被 ≥2 個頁面 wikilink 引用但缺少對應概念頁的術語
  - `7c. 過期版本聲明標記`：對距今超過 90 天的時效性陳述插入 stale-claim 警告
- **新增（Phase 2）：** concept 和 entity 頁面範本新增兩個 frontmatter 欄位：
  - `depth: primary | intermediate | advanced` — 概念的知識深度層次
  - `reuse_score: high | medium | low` — 預期被其他頁面引用的頻率
- **Backfill（Phase 2）：** 以語意判斷為全部 54 個現有 concept/entity 頁面補填以上兩欄位（由 `.tools/backfill-depth-reuse.py` 執行）
- **新增（Phase 3）：** `schema/atomic-protocol.md` — 原子化層完整設計協定，包含：
  - 原子定義、frontmatter 規範、atom_type 分類（claim/definition/relation/example/metric）
  - 三階段原子化流程（分類 → 提取 → 驗證）
  - 300 頁前的試行流程（`atomize <page>` 手動觸發）
  - 300 頁後的完整 ingest 整合方案
  - `wiki/atoms/<概念域>/` 目錄結構規劃
- **更新：** `schema/CLAUDE.md` Schema 共同演化段落新增 atomic-protocol.md 引用
- **更新：** `schema/changelog.md` 觸發條件表新增 300 頁里程碑
- **原因：** 研究 [cablate/llm-atomic-wiki](https://github.com/cablate/llm-atomic-wiki) 後，評估採用原子化架構的 ROI；以三階段 Phase 計畫漸進式導入，避免現有 wiki 結構被破壞

### [2026-04-10] v1.4.0 -- 社群貼文連結追蹤規則

- **新增：** 社群貼文連結追蹤規則，定義於 URL 類型偵測段落的「其他社群貼文擷取重點」之後
- **規則：** 當社群貼文（Twitter/X、Threads、Facebook 等）主要為推介/分享外部 URL（本文 < 500 字 + 推介語氣），LLM 必須自動對外部 URL 執行獨立 Tier 1 提取，建立兩份摘要頁並交叉引用
- **反面規則：** 原創觀點為主的長文貼文仍以貼文內容為主體
- **新增：** `schema/known-issues.md` 首筆記錄
- **原因：** 攝入 @AYi_AInotes 推介 prompts.chat 的 X 貼文時，LLM 僅記錄推文表面（value_score 4/10），未追蹤 GitHub repo 進行深度研究。使用者指正後補充攝入，value_score 提升至 7/10。此為首次 [workflow-issue] 觸發的 schema 演化。

### [2026-04-06] v1.3.0 -- 系統審核修復

- **修復：** `raw/` 不可變規則加入 URL 攝入和圖表生成的例外說明
- **修復：** `source_type` frontmatter 列舉補上 `Discussion` 和 `Newsletter`
- **修復：** `priority` 說明文字中的 `low-signal` 統一為 `optional`
- **新增：** log.md 標記規範表，定義 9 種 tag 的使用時機與放置位置
- **新增：** URL 最終兜底方案 `[manual-capture-needed]`，含自我進化反饋迴路
- **新增：** Session 啟動檢查流程（schema 讀取、wiki 狀態、待審批 proposal 掃描）
- **新增：** `archive` 歸檔指令與 `rename-tag` 標籤合併指令
- **新增：** SessionStart hook 實作 lint 計時器提醒（`.claude/hooks/check-wiki-lint.sh`）
- **改善：** summary 範本補上 URL 攝入擴充欄位和 Fact/Inference/TBD 備註區
- **改善：** concept 範本新增脈絡、核心原理、應用與範例等 section
- **改善：** entity 範本新增 `entity_type` frontmatter 和結構化資訊表
- **改善：** overview 範本新增現況、知識缺口等 section
- **修復：** Marp 投影片圖片語法例外說明（Marp 不支援 Obsidian 嵌入語法）
- **修復：** changelog 順序調整為最新在最上方
- **修復：** SessionStart hook settings.json 結構修正（移除無效 matcher）
- **原因：** 三方審核（schema 一致性、UX 工作流、自我進化機制）發現 12 項問題

### [2026-04-06] v1.2.0 -- URL 攝入路由與工作流自我進化

- **新增：** URL 類型偵測與路由表（GitHub repo/issue-PR、社群貼文、YouTube、技術文件、一般網頁）
- **新增：** GitHub 擷取流程（gh CLI 優先，WebFetch 備用）
- **新增：** 社群貼文擷取流程（含 partial-capture 標記）
- **新增：** Model-Based 分類原則（掃描現有分類法 → 重用優先 → 謹慎新增）
- **新增：** 攝入結構化擴充欄位（source_url, source_type, value_score, intent, priority, why_it_matters）
- **新增：** 攝入後回覆格式規範
- **擴充：** 自修復原則升級為「工作流自我進化機制」，包含：即時自修復、流程迭代、URL 擷取失敗降級策略
- **新增：** `schema/known-issues.md` -- 已知問題與解法清單
- **更新：** Schema 共同演化段落加入自我進化引用
- **原因：** 融合外部 knowledge-management 系統的 URL 處理經驗，讓知識攝入不繞彎路；新增自我進化機制確保工作流遇困難時能迭代改進

### [2026-04-05] v1.1.0 -- 補足 Karpathy Gist 缺口

- **新增：** Query 多格式輸出（Marp 投影片、Obsidian Canvas、圖表）
- **新增：** 圖片處理工作流（兩階段 LLM 處理、Obsidian 設定、命名慣例）
- **新增：** Marp 投影片範本 `schema/templates/slides.md`
- **新增：** Schema 共同演化機制（本檔案 `schema/changelog.md`）
- **新增：** `wiki/slides/` 目錄（投影片輸出）
- **新增：** `raw/images/charts/` 目錄（LLM 生成圖表）
- **原因：** 對照 Karpathy LLM Wiki Gist 盤點後發現的缺口

### [2026-04-05] v1.0.0 -- 初始化

- 建立三層架構（raw / wiki / schema）
- 定義 5 種頁面類型（concept / entity / summary / comparison / overview）
- 建立 ingest / query / lint 三大核心操作
- 定義冷啟動模式（wiki < 5 頁）
- 建立 YAML frontmatter 規範和信心等級系統
- 建立矛盾處理流程（CONFLICT 標記）
