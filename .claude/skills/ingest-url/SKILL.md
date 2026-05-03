---
name: ingest-url
description: 從 URL 攝入內容至知識管理系統。三層提取策略：Tier1 平台最佳實踐、Tier2 NotebookLM、Tier3 playwright-cli skill。支援 YouTube 逐字稿、Twitter/X、PDF、GitHub、arXiv、一般文章。
user-invocable: true
disable-model-invocation: false
argument-hint: "<url> [附加說明]"
allowed-tools: WebFetch Read Write Edit Bash Grep Glob
---

# /ingest-url — URL 攝入至知識管理系統

> 此 skill 屬於 knowledge-wiki 知識管理系統的一部分。
> 完整系統規則請見 `schema/CLAUDE.md`，系統教學請見 `HOME.md`。
> 提取工具位於 `.tools/`，安全模組位於 `.tools/lib/security.mjs`。

## 參數

- `$ARGUMENTS`：一段文字，其中包含一或多個 URL，可能夾帶使用者的附加說明

## 觸發情境

1. **手動呼叫**：使用者在 Claude Code 中輸入 `/ingest-url <URL>`
2. **Discord 自動觸發**：從頻道 `1490368914742448128` 收到含 URL 的訊息
3. **對話中提及**：使用者說「攝入 https://...」時，Claude 可自動調用此 skill

## 三層提取策略

### Tier 1：平台最佳實踐（主力）

使用 `.tools/extract.mjs` CLI 工具，零瀏覽器、高效率：

```bash
cd ~/knowledge-wiki
node .tools/extract.mjs "<url>" --output raw/articles/<filename>.md
```

| 類型 | 判斷條件 | 提取方法 | 備註 |
|------|---------|---------|------|
| **YouTube** | `youtube.com/watch`, `youtu.be/` | Innertube API 取逐字稿 + oEmbed metadata | 零依賴，含時間戳 |
| **Twitter/X** | `twitter.com`, `x.com` + `/status/` | FxTwitter API → Jina Reader fallback | 含互動數據 |
| **GitHub** | `github.com/owner/repo` | GitHub API + raw.githubusercontent.com | README + repo metadata |
| **arXiv** | `arxiv.org/abs/`, `arxiv.org/pdf/` | Atom API + pdfjs-dist PDF 全文 | 含作者、摘要、分類 |
| **PDF** | URL 以 `.pdf` 結尾 | pdfjs-dist (Mozilla) | 50MB/500 頁上限 |
| **一般文章** | 以上皆非 | Jina Reader → @mozilla/readability fallback | 含 SSRF 防護 |

### Tier 2：NotebookLM（備案）

當 Tier 1 失敗時，可考慮使用 NotebookLM：

- **何時使用**：Tier 1 完全無法提取有效內容、或需要多來源綜合分析
- **工具**：`notebooklm-py`（Python，需 Google 帳號 cookie）
- **限制**：消費者版無官方 API、每日 50 次查詢、需認證
- **目前狀態**：未安裝，待累積足夠 Tier 1 失敗案例後再評估

### Tier 3：playwright-cli skill（最後手段）

使用 `playwright-cli` skill（`@playwright/cli` CLI wrapper）進行瀏覽器自動化：

- **何時使用**：JS 渲染的 SPA 頁面、需登入的社群媒體、Tier 1+2 皆失敗
- **Skill 路徑**：`~/.claude/skills/playwright-cli/SKILL.md`（必讀）
- **核心指令**：`playwright-cli -s=<session> open <url>` → `snapshot` → `click/fill/...`
- **缺點**：速度慢、資源消耗大、可能觸發反爬機制
- **歷史備註**：原本使用 Playwright MCP（`mcp__plugin_playwright_playwright__*`），2026-05-02 移除改用 CLI + skill 模式

### 層級選擇規則

```
1. 嘗試 Tier 1（node .tools/extract.mjs）
2. 若 exit code = 2（提取失敗）→ 記錄 [url-fetch-fallback] → 嘗試 Tier 3
3. 若 Tier 3 也失敗 → 記錄 [manual-capture-needed] → 建立書籤條目
```

## 執行流程

### Step 1：提取 URL

從 `$ARGUMENTS` 中提取所有 URL（支援 http/https）。
附加文字作為「使用者備註」保留，後續寫入摘要頁的備註欄位。

### Step 2：使用 .tools/extract.mjs 提取內容

```bash
cd ~/knowledge-wiki
node .tools/extract.mjs "<url>" --output raw/articles/<filename>.md
```

- 工具自動偵測類型（YouTube/Twitter/GitHub/arXiv/PDF/Article）
- 輸出含 YAML frontmatter 的 Markdown 檔案
- 若失敗（exit code 2），進入 Tier 3 流程

### Step 3：驗證提取結果

- 讀取產出的 raw 檔案，確認內容有效（>100 字）
- YouTube 必須包含逐字稿（非僅標題描述）
- 社群貼文確認是否需要留言內容（貼主可能把重點放在留言處，由 Claude 判斷）

### Step 4：更新 manifest

在 `raw/.manifest.json` 新增條目：

```json
{
  "articles/<filename>.md": {
    "ingested": false,
    "added": "YYYY-MM-DD",
    "title": "來源標題",
    "source_url": "原始 URL",
    "content_type": "youtube"
  }
}
```

### Step 5：觸發標準 ingest 流程

依照 `schema/CLAUDE.md` 中定義的 Ingest 標準流程執行：

1. 讀取來源內容
2. 建立 `wiki/summaries/summary-<filename>.md`
3. 掃描現有 wiki 頁面，更新相關頁面（冷啟動時建立概念/實體/overview 頁）
4. 標記矛盾（`[CONFLICT]` 格式）
5. 更新 `index.md`
6. 更新 `log.md`（含提取方法標記）
7. 將 manifest 中該來源標記為 `ingested: true`

### Step 6：回報結果

依照 `schema/CLAUDE.md` 中定義的「攝入後回覆格式」回報。

## 攝入紀錄與自我優化

每次攝入都在 `log.md` 記錄提取方法與結果，供定期檢討：

```markdown
## [YYYY-MM-DD] ingest | <title>
- 操作類型：ingest
- 來源類型：<content_type>
- 提取方法：tier1-extract.mjs | tier3-playwright-cli | manual
- 影響頁面：<頁面清單>
- 標記：[相關標記]
- 備註：提取耗時、是否降級、特殊狀況
```

定期檢討觸發條件（由 lint 或 Claude 主動執行）：
- 同類降級累積 3 次 → 提出 `[schema-proposal]` 更新路由表
- 同類失敗累積 2 次 → 提出新提取策略建議
- 記錄在 `schema/known-issues.md`

## Discord 整合

當此 skill 由 Discord 頻道 `1490368914742448128` 的訊息觸發時：

1. Bridge addon (`wiki-ingest`) 偵測 URL → 注入攝入指令到 prompt
2. Claude 使用本 skill 流程執行攝入
3. 完成後透過 bridge 原生回覆機制回報結果

## 錯誤處理

- URL 無法存取 → Tier 1 失敗碼 2 → 嘗試 Tier 3 → 回報錯誤
- 內容為空或過短（< 100 字） → 警告使用者，仍然存檔但標記 `confidence: low`
- 重複 URL（manifest 中已存在相同 source_url） → 提示使用者，詢問是否要重新攝入
- YouTube 無字幕 → 標記 `[no-transcript]`，僅保留標題與描述

## 阻礙升級規則（Advisor 呼叫）

當攝入過程遇到嚴重阻礙、同一問題重複失敗時，**必須主動呼叫 `advisor` 工具**，不可無限重試：

**觸發條件（滿足其一即呼叫）：**
- 同一 URL 或同一提取步驟失敗 **2 次以上**（Tier 1 + Tier 3 均失敗，且 Tier 3 重試一次後仍失敗）
- 遇到不在路由表中的新型 URL 格式，無法判斷提取策略
- 工具錯誤或 MCP 工具呼叫持續拋出異常（非內容問題，而是工具本身不可用）
- 攝入流程中出現邏輯矛盾（如 manifest 結構異常、schema 無法套用）

**呼叫方式：**
```
advisor()  # 無需任何參數，advisor 自動看到完整操作歷史
```

**呼叫前必須做：**
1. 在 `log.md` 記錄當前失敗狀態與已嘗試的方法
2. 整理問題描述（目標 URL、已試策略、錯誤訊息），放入 log 供 advisor 參考
3. 呼叫 advisor 後，依其建議調整策略或放棄並標記 `[manual-capture-needed]`

## 安全機制

- SSRF 防護：`.tools/lib/security.mjs` 阻擋私有 IP 範圍
- 回應大小限制：所有 fetch 限制 10 MB
- PDF 限制：50 MB / 500 頁
- 路徑遍歷防護：`--output` 路徑限制在 `raw/articles/` 內
- Prompt injection 防護：Discord 備註長度限 80 字，移除特殊字元

## 擴充指南

新增內容類型時：
1. 在 `.tools/extractors/` 建立新的 extractor 模組
2. 在 `.tools/extract.mjs` 的 `TYPE_PATTERNS` 和 `EXTRACTORS` 註冊
3. 更新 `.tools/lib/security.mjs` 的 `ALLOWED_HOSTS`（若有新的 API 端點）
4. 更新此 SKILL.md 的類型表
5. 更新 `HOME.md` 的 skill 文件區段
6. 更新 `schema/CLAUDE.md` 的攝入流程（若需要）
