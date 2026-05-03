---
title: Known Issues & Solutions
description: 工作流已知問題與解法清單，由 LLM 在修復過程中自動維護
---

# Known Issues & Solutions

> 此檔案記錄工作流中遭遇的問題、根因分析、解法，以及是否已納入 schema。
> LLM 在每次修復後應更新此檔案，作為未來遇到類似問題時的查詢依據。

## 社群貼文攝入未追蹤外部連結進行深度研究

- **問題：** 攝入 Twitter/X 社群貼文時，LLM 僅記錄貼文表層內容（「某人分享了一個 GitHub repo」），未跟隨貼文中的外部連結（GitHub repo URL）進行深度提取與研究。產出的摘要頁 value_score 僅 4/10，資訊密度極低，本質上只是重複了原始推文的內容。
- **根因：** schema/CLAUDE.md 的 Ingest 流程將社群貼文視為獨立的最終內容，缺乏「當貼文核心價值在於指向外部資源時，應自動追蹤該連結進行二次攝入」的明確規則。LLM 將「提取原始來源內容」等同於「提取推文本身」，未判斷推文的本質是「資源分享/推介」而非「原創觀點」。
- **解法：**
  1. 在 schema/CLAUDE.md 的 Ingest 流程中新增「社群貼文連結追蹤規則」
  2. 規則定義：當社群貼文（Twitter/X、Threads、Facebook 等）的主要內容是推介/分享一個外部 URL 時，LLM 必須自動對該外部 URL 執行獨立的 Tier 1 提取，將其作為第二份 raw source 攝入，並在摘要中建立交叉引用
  3. 判斷標準：貼文是否包含外部 URL + 貼文本身字數 < 500 字 + 貼文語氣為推介/分享性質
- **狀態：** 已修復，待納入 schema（schema-proposal 已提出）
- **日期：** 2026-04-10
