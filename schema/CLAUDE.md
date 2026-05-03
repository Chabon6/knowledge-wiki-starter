# LLM Wiki Schema

> 此檔案定義 knowledge-wiki 的結構、慣例與工作流程。
> LLM Agent 在操作此 wiki 時必須遵循以下規則。

## 架構概覽

```
knowledge-wiki/
├── raw/              # 原始資料（LLM 只讀不寫；URL 攝入與圖表生成自動寫入除外）
│   ├── articles/     # 網頁文章（Markdown）
│   ├── papers/       # 研究論文（PDF/Markdown）
│   ├── data/         # 結構化資料（CSV/JSON）
│   └── images/       # 圖片資料
│       ├── articles/     # 隨文章攝入的圖片
│       ├── charts/       # LLM 生成的圖表
│       └── screenshots/  # 手動截圖
├── wiki/             # LLM 編譯的知識頁面
│   ├── concepts/     # 概念頁（定義、解釋、原理）
│   ├── entities/     # 實體頁（人物、組織、產品、工具）
│   ├── summaries/    # 來源摘要（每份 raw source 一頁）
│   ├── comparisons/  # 比較分析（A vs B）
│   ├── overviews/    # 主題總覽（綜合多份來源）
│   ├── slides/       # Marp 投影片
│   └── archived/     # 歸檔頁面（archive 指令移入）
├── schema/           # 配置與規則（本檔案所在）
│   └── changelog.md  # Schema 演化紀錄
├── index.md          # 知識目錄索引
└── log.md            # 操作日誌（純追加）
```

## 頁面格式

所有 wiki 頁面必須包含 YAML frontmatter：

```yaml
---
title: 頁面標題
type: concept | entity | summary | comparison | overview
tags: [tag1, tag2]
sources: [raw/articles/filename.md]
created: YYYY-MM-DD
updated: YYYY-MM-DD
confidence: high | medium | low
---
```

concept 和 entity 頁面額外包含以下欄位（其他類型不需要）：

```yaml
depth: primary | intermediate | advanced
reuse_score: high | medium | low
```

**`depth` 判斷標準：**
- `primary`：無需前置知識，直接可讀（基礎概念、人物介紹、工具說明）
- `intermediate`：需理解至少一個相關概念才能充分理解（應用模式、跨領域概念）
- `advanced`：需多個前置概念頁知識作為基礎（深度技術、複合架構）

**`reuse_score` 判斷標準：**
- `high`：預期被 5 個以上頁面 wikilink 引用（核心心智模型、高頻實體、基礎框架）
- `medium`：預期被 2-4 個頁面引用（領域通用概念、中等知名度實體）
- `low`：高度特定，預期少於 2 個引用（時事、小眾工具、個人帳號）

### 頁面內容規範

- 使用繁體中文撰寫，專有名詞可保留英文
- 每頁聚焦單一主題，200-800 字為宜
- 使用 `[[wiki-link]]` 語法建立內部連結
- 引用原始來源時使用 `> [source: raw/articles/xxx.md]` 格式
- 明確區分：事實（Fact）、推論（Inference）、待確認（TBD）

## 核心操作

### 1. Ingest（攝入）

#### 來源取得

- **本地檔案：** 使用者已將檔案存入 `raw/` → 直接讀取
- **URL 攝入：** 使用者提供網址 → 依來源類型路由（見下方）→ 轉換為 Markdown → 以 kebab-case 命名存入 `raw/articles/` → 接續標準 ingest 流程
  - 詳細 skill 定義：`.claude/skills/ingest-url/SKILL.md`
- **Discord 自動攝入：** `claude-discord-bridge` 的 `wiki-ingest` addon 偵測頻道 URL → 自動以 `claude -p` 觸發本系統的攝入流程（見 `CLAUDE.md` Discord 區段）
- **批次攝入：** 比對 `raw/.manifest.json` 找出所有 `ingested: false` 的檔案 → 逐一 ingest

#### URL 類型偵測與路由

當使用者傳入 URL 時，LLM 必須先偵測來源類型，再選擇對應的擷取策略。

**觸發規則：** 若使用者訊息主要是一個 URL，直接啟動攝入流程，不需等待額外指令。

**來源類型與路由表：**

| 來源類型 | URL 特徵 | Tier 1 擷取策略 | source_type 標記 |
|---------|---------|---------|-----------------|
| YouTube | `youtube.com/watch`, `youtu.be/` | `.tools/extract.mjs` — Innertube API 取逐字稿 + oEmbed metadata | `YouTube` |
| Twitter/X | `x.com`, `twitter.com` + `/status/` | `.tools/extract.mjs` — FxTwitter → Syndication → fixupx → Jina Reader | `Social post` |
| GitHub repo | `github.com/<owner>/<repo>` (無 /issues, /pull) | `.tools/extract.mjs` — GitHub API + raw content | `GitHub repo` |
| GitHub issue/PR | `github.com/<owner>/<repo>/issues/` 或 `/pull/` | `gh issue view` / `gh pr view` | `GitHub issue-PR` |
| arXiv | `arxiv.org/abs/`, `arxiv.org/pdf/` | `.tools/extract.mjs` — Atom API + pdfjs-dist PDF 全文 | `arXiv` |
| PDF | URL 以 `.pdf` 結尾 | `.tools/extract.mjs` — pdfjs-dist（50MB/500頁上限） | `PDF` |
| Threads | `threads.net`, `threads.com` | `.tools/extract.mjs` — SSR JSON 解析（含作者回覆），需 browser-like headers | `Social post` |
| Facebook | `facebook.com`, `fb.watch`, `m.facebook.com` | `.tools/extract.mjs` — SSR JSON → og:meta → Jina Reader（公開粉專貼文） | `Social post` |
| 社群貼文 | `linkedin.com` | `.tools/extract.mjs` (article mode) — Jina Reader → Readability | `Social post` |
| 討論串 | `reddit.com`, `news.ycombinator.com` | Jina Reader → Readability | `Discussion` |
| 電子報/Blog | `substack.com`, `medium.com` 等 | `.tools/extract.mjs` (article mode) | `Newsletter` |
| 技術文件 | `docs.*`, `developer.*`, MDN, MSDN 等 | Context7 優先，`.tools/extract.mjs` 備用 | `Docs` |
| 一般網頁 | 以上皆非 | `.tools/extract.mjs` — Jina Reader → @mozilla/readability | `Article` |

**三層提取策略（詳見 `.claude/skills/ingest-url/SKILL.md`）：**

1. **Tier 1（主力）**：`node .tools/extract.mjs "<url>" --output raw/articles/<filename>.md`
   - 零瀏覽器、高效率、含 SSRF 防護和回應大小限制
2. **Tier 2（備案）**：NotebookLM（目前未啟用，待累積 Tier 1 失敗案例後評估）
3. **Tier 3（最後手段）**：`playwright-cli` skill 瀏覽器自動化（JS 渲染頁面、需登入的社群媒體；skill 位於 `~/.claude/skills/playwright-cli/SKILL.md`）

**YouTube 擷取重點：**
- 必須取得逐字稿（含時間戳），不可只取標題和描述
- 使用 Innertube API（Android client 優先 → Web page fallback）
- 若無字幕，標記 `[no-transcript]`

**Threads 擷取重點：**
- `.tools/extract.mjs --type threads` 使用 SSR JSON 解析，可取得主貼文 + 作者回覆（留言接續）
- 需要 browser-like headers（Sec-Fetch-*、Accept-Encoding）才能取得完整 SSR HTML
- 貼主常把重點放在留言處（如分三大點，第二、三點在留言中），SSR JSON 會自動收集所有作者回覆
- 若 SSR JSON 取不到（auth-wall），提取器會回報 `[auth-wall]` 錯誤，此時進入 Tier 3 `playwright-cli` skill

**Facebook 擷取重點：**
- `.tools/extract.mjs --type facebook` 使用 SSR JSON 解析，可取得公開粉絲專頁貼文的完整內容
- 資料路徑：`<script data-sjs>` -> `result.data.creation_story.message.text`
- 公開粉專貼文（如 NASA、企業粉專）可正常擷取，包含內文、作者、互動數
- 個人檔案貼文（如 facebook.com/zuck/posts/...）被 auth-wall 阻擋，GraphQL 回傳 null
- pfbid 格式 URL 可能回傳 500 錯誤，numeric post ID 格式較穩定
- auth-wall 偵測：title 為 "Facebook"、無 og:meta、USER_ID 為 "0"
- 若 auth-wall 觸發，提取器回報 `[auth-wall]` 錯誤，此時進入 Tier 3 `playwright-cli` skill

**其他社群貼文擷取重點：**
- 貼主可能把重點放在留言處，Claude 須自行判斷是否需要取得留言
- 若 Tier 1 內容不完整（如需登入），進入 Tier 3 或標註 `[partial-capture]`

**社群貼文連結追蹤規則（2026-04-10 新增）：**

社群貼文（Twitter/X、Threads、Facebook 等）經常以「推介/分享」為主要目的，其核心價值在於所指向的外部資源而非貼文本身。LLM 在攝入社群貼文時，必須判斷是否需要追蹤外部連結：

1. **判斷標準：** 同時滿足以下條件時，觸發連結追蹤：
   - 貼文包含外部 URL（非社群平台內部連結）
   - 貼文本身字數 < 500 字
   - 貼文語氣為推介、分享、推薦性質（而非引用後發表原創觀點）
2. **執行方式：** 對外部 URL 執行獨立的 Tier 1 提取，作為第二份 raw source 存入 `raw/articles/`
3. **摘要處理：** 建立兩份摘要頁——貼文摘要（含推文本身的 metadata 與互動數據）+ 外部資源深度摘要，並在貼文摘要中加入 `## 深度研究` 段落交叉引用
4. **value_score 判定：** 以外部資源的資訊密度為主要評分依據，而非貼文本身

此規則的反面：若貼文本身包含大量原創觀點（如長 thread、個人分析），即使附帶外部連結，仍以貼文內容為主體攝入，外部連結僅作為補充參考。

**GitHub 擷取流程：**
1. Tier 1 `.tools/extract.mjs` 取 README + repo metadata（Stars、語言、License）
2. 若為 issue/PR：`gh issue view` / `gh pr view` 取結構化資料
3. 降級：若 `gh` CLI 不可用，改用 `.tools/extract.mjs`

#### Model-Based 分類原則

分類與標記是 **LLM 判斷**，不是規則引擎：

1. **掃描現有分類法：** 讀取 `index.md` 和現有 wiki 頁面的 tags/frontmatter，了解目前的分類體系
2. **重用優先：** 若現有 tag 或概念能準確描述，直接重用
3. **謹慎新增：** 僅當現有分類確實無法涵蓋時，才建立新 tag，且偏好廣泛可重用的標籤而非一次性的窄標籤
4. **不可靜默降級：** 若無法自信分類，明確推理後選擇最不具誤導性的廣泛類別，在 summary 中說明分類理由

#### 攝入結構化欄位

每次 URL 攝入時，LLM 須在 summary 頁面的 frontmatter 中填寫以下擴充欄位：

```yaml
---
title: 頁面標題
type: summary
tags: [tag1, tag2]
sources: [raw/articles/source-filename.md]
created: YYYY-MM-DD
updated: YYYY-MM-DD
confidence: high | medium | low
# -- 以下為 URL 攝入擴充欄位 --
source_url: https://...
source_type: Article | GitHub repo | GitHub issue-PR | Social post | Discussion | Newsletter | YouTube | Docs
value_score: 0-10
intent: trend | tactic | product-insight | technical-implementation | workflow | opinion | benchmark | reference | news
priority: high-signal | useful | optional
why_it_matters: 一句話說明為何值得保留
---
```

- `value_score`：0-10，由 LLM 根據資訊密度、時效性、可操作性綜合判斷
- `intent`：該來源的知識意圖，用於後續查詢和篩選
- `priority`：優先級，`optional` 的來源可在 lint 時建議歸檔或移除
- `why_it_matters`：一句話解釋此來源對使用者的價值

#### 攝入後回覆格式

URL 攝入完成後，回覆使用者時遵循以下格式：

```
<簡短摘要，50-100 字>
評分：N/10
來源類型：<source_type>
已存入：wiki/summaries/<filename>.md
```

#### 標準流程

當新來源加入 `raw/` 時：

1. 讀取來源內容
2. 在 `wiki/summaries/` 建立來源摘要頁（使用 `schema/templates/summary.md` 範本）
3. 掃描現有 wiki 頁面，找出相關頁面並更新
4. 若來源中包含新概念或實體，建立對應頁面
5. 標記任何矛盾或衝突（使用結構化 CONFLICT 格式）
6. 更新 `index.md` 索引（含 frontmatter 的 `total_pages` 數值）
7. 在 `log.md` 記錄操作
8. 更新 `raw/.manifest.json` 將該來源標記為 `ingested: true`

#### 冷啟動模式（wiki 頁面少於 5 個時）

判斷基準：計算 `wiki/` 目錄下所有 `.md` 檔案數量（含子目錄，不含 `.gitkeep`）。少於 5 個時啟用冷啟動模式。若單次 ingest 過程中跨過 5 頁門檻，該次 ingest 仍以冷啟動模式完成，下次 ingest 起切換為標準流程。

首次使用或 wiki 內容極少時，無法「掃描相關頁面」。改用以下流程：

1. 建立來源摘要頁
2. 從來源中提取所有關鍵概念，為每個概念建立獨立的 `wiki/concepts/` 頁面
3. 從來源中提取所有實體（人物、組織、工具），為每個建立 `wiki/entities/` 頁面
4. 建立一個 `wiki/overviews/` 主題入口頁，串連所有新建頁面
5. 更新 `index.md` 和 `log.md`
6. 更新 `raw/.manifest.json`

當 wiki 累積超過 5 頁後，自動切換回標準 ingest 流程。

觸發語句：`ingest <filename>` 或 `攝入 <filename>` 或 `攝入 <URL>`

### 2. Query（查詢）

對 wiki 提問時：

1. 搜尋相關 wiki 頁面
2. 綜合多頁資訊回答
3. 附上引用來源
4. 若發現有價值的新綜合，存回為新頁面

#### 輸出格式

預設輸出 Markdown 頁面。使用者可透過指令後綴指定其他格式：

| 格式 | 指令範例 | 輸出位置 |
|------|---------|---------|
| **Markdown 頁面**（預設） | `查詢 什麼是 X？` | `wiki/` 對應子目錄 |
| **Marp 投影片** | `查詢 X 的重點 --slides` | `wiki/slides/` |
| **Obsidian Canvas** | `查詢 X 和 Y 的關聯 --canvas` | 根目錄 `.canvas` 檔 |
| **比較表** | `查詢 比較 A 和 B --table` | `wiki/comparisons/` |
| **圖表** | `查詢 X 的趨勢 --chart` | `raw/images/charts/` + wiki 頁面引用 |

**Marp 投影片規則：**
- 使用 `schema/templates/slides.md` 範本
- 前三頁：標題頁 + 摘要 + 目錄
- 每頁一個重點，不超過 5 個要點
- 最後一頁：來源引用
- 存入 `wiki/slides/<topic>.md`

**Obsidian Canvas 規則：**
- 每個 wiki 頁面作為一個節點（type: `file`）
- 依概念關聯建立邊（edges）
- 節點位置：中心為主題，概念在左、實體在右、來源在下
- 存為根目錄 `<topic>.canvas`（JSON 格式）
- **尺寸限制：** 建議節點數不超過 30 個。若相關頁面超過 30 個，提示使用者縮小查詢範圍或指定篩選條件（如 `--canvas` 僅限 concepts）

Canvas JSON 結構：
```json
{
  "nodes": [
    {"id": "n1", "type": "file", "file": "wiki/concepts/xxx.md",
     "x": 0, "y": 0, "width": 300, "height": 120}
  ],
  "edges": [
    {"id": "e1", "fromNode": "n1", "toNode": "n2",
     "fromSide": "right", "toSide": "left", "label": "關聯描述"}
  ]
}
```

**圖表規則：**
- 使用 Python matplotlib 生成（需系統有 Python 環境）
- 圖表存入 `raw/images/charts/<chart-name>.png`
- 在對應 wiki 頁面插入 `![[raw/images/charts/<chart-name>.png]]`
- 適用於：趨勢圖、長條圖、圓餅圖、散佈圖
- **降級與自修復：** 若 matplotlib 不可用，先嘗試自動安裝（`pip install matplotlib`）。安裝成功則繼續生成圖表；安裝失敗才降級為 Markdown 表格呈現資料，並附註 `[chart-fallback: matplotlib unavailable]`。在 log.md 記錄修復結果，避免每次重複降級。

觸發語句：`query <question>` 或 `查詢 <question>`

### 3. Lint（健檢）

定期維護 wiki 健康：

1. 檢查孤立頁面（無 backlink）
2. 檢查矛盾資訊
3. 檢查過時內容（超過 90 天未更新）
4. 檢查缺失連結（引用了不存在的頁面）
5. 建議新的交叉連結
6. 報告知識缺口
7. **LLM 語意 Lint**（跨頁面語意品質分析，見下方）

#### LLM 語意 Lint 階段

在完成 1-6 項結構性檢查後，執行以下 LLM 驅動的語意分析（順序執行）：

**7a. 跨頁面矛盾掃描**
掃描所有 wiki/concepts/ 與 wiki/entities/ 頁面，找出語意上互相矛盾的陳述。此步驟針對跨頁面的隱性矛盾（有別於 item 2 的同頁面 CONFLICT 標記）。發現時在兩頁面均插入 `CONFLICT` 標記並說明矛盾點與來源頁面。

**7b. 概念缺口偵測**
掃描所有 wiki 頁面，找出被多個頁面引用（wikilink 出現 ≥ 2 次）但缺少對應 `wiki/concepts/` 頁面的概念詞。輸出缺口清單並依引用次數排序，建議優先補充哪些概念頁。

**7c. 過期版本聲明標記**
掃描所有頁面中含有明確版本號（如 `v1.2`）、具體日期、或帶有「目前」「現在」「最新」等時效性措辭的陳述。若聲明距今超過 90 天，在對應段落後插入：
```
> [stale-claim] 此聲明建立於 YYYY-MM-DD，可能已過期，建議驗證。
```

觸發語句：`lint` 或 `健檢`（執行 1-7 項）
略過語意分析：`lint --fast` 或 `健檢 --fast`（僅執行 1-6 項結構性檢查）

完成 lint 後，必須更新時間戳以重置自動提醒計時器：

```bash
echo "$(date +%s)" > .git/wiki-last-lint
```

**提醒機制：** 透過 Claude Code SessionStart hook 實現。hook 腳本（`.claude/hooks/check-wiki-lint.sh`）在每次 session 啟動時讀取 `.git/wiki-last-lint`，若距離上次 lint 超過 7 天則輸出提醒。此提醒會以 system reminder 形式注入 LLM 上下文。

## 索引規範（index.md）

按類別組織，每個條目一行：

```markdown
## Concepts
- [[concept-name]] — 一句話描述（N 個來源）

## Entities
- [[entity-name]] — 一句話描述（類型）
```

## 日誌規範（log.md）

純追加，最新在最上面：

```markdown
## [YYYY-MM-DD] operation | Title
- 操作類型：ingest / query / lint / update
- 影響頁面：列出被修改的頁面
- 標記：[tag1] [tag2]（選填，用於自我進化計數）
- 備註：任何值得記錄的觀察
```

**標記規範：** 工作流降級或異常時，在「標記」欄位放置對應 tag，供後續 Grep 計數：

| 標記 | 使用時機 |
|------|---------|
| `[url-fetch-fallback]` | WebFetch 失敗，改用瀏覽器工具 |
| `[gh-cli-fallback]` | GitHub CLI 不可用，改用 WebFetch |
| `[auth-wall]` | 社群貼文需登入，僅擷取部分 |
| `[js-render-fallback]` | JS 渲染頁面，改用瀏覽器工具 |
| `[context7-miss]` | Context7 查無文件 |
| `[chart-fallback]` | matplotlib 不可用，降級為表格 |
| `[workflow-issue]` | 流程層級問題（非單次降級） |
| `[schema-proposal]` | 提出 schema 修改建議 |
| `[manual-capture-needed]` | 所有自動方案均失敗，需人類介入 |

## 工作流自我進化機制

知識管理工作流不是靜態的。當任何工作流步驟遭遇困難時，LLM 除了解決當下問題，還須迭代改進流程本身。

### 即時自修復（解決眼前問題）

當工作流中遇到工具缺失、依賴不足、或擷取失敗時：

1. **嘗試自動修復** -- 安裝缺少的依賴（如 `pip install matplotlib`、`npm install marp-cli`）
2. **記錄修復結果** -- 在 `log.md` 記錄修復成功或失敗，避免每次重複嘗試
3. **僅在修復失敗時降級** -- 改用替代方案（如 Markdown 表格替代圖表）
4. **通知人類** -- 降級時在輸出中明確標註，讓人類知道未使用最佳方案

此原則適用於所有工作流（chart、slides export、lint、URL 擷取等），而非僅限特定功能。

### 流程迭代（防止問題重複發生）

每次修復完成後，LLM 須評估是否需要迭代流程：

**觸發條件：**
- 同一類問題出現 2 次以上
- 某個 URL 類型的擷取成功率低於預期
- 使用者手動修正了 LLM 的分類或格式
- 降級方案被使用超過 3 次

**計數方式：** 每次修復後，LLM 須用 Grep 搜尋 `log.md` 中對應標記（如 `[url-fetch-fallback]`、`[workflow-issue]`）的出現次數，以判斷是否達到觸發門檻。此搜尋在每次寫入 log 後立即執行，不依賴跨 session 記憶。

**迭代動作：**

1. **記錄問題模式** -- 在 `log.md` 新增 `[workflow-issue]` 條目，描述：
   - 什麼失敗了
   - 根因分析
   - 採用的修復方式
   - 建議的流程改進

2. **提出 Schema 修改建議** -- 在 `log.md` 新增 `[schema-proposal]` 條目：
   - 明確指出 schema/CLAUDE.md 中需要修改的段落
   - 說明修改原因（why）
   - 提供具體的修改建議

3. **累積改進知識** -- 在 `schema/known-issues.md` 維護已知問題與解法清單：
   ```markdown
   ## <問題類別>
   - **問題：** 描述
   - **根因：** 分析
   - **解法：** 步驟
   - **狀態：** 已修復 / 需人類介入 / 已納入 schema
   - **日期：** YYYY-MM-DD
   ```

4. **人類批准後更新 Schema** -- 流程同「Schema 共同演化」：LLM 建議 → 人類批准 → LLM 執行 → 記錄 changelog

### URL 擷取失敗處理

針對 URL 攝入的特殊降級策略：

| 失敗情境 | 降級方案 | 記錄 |
|---------|---------|------|
| WebFetch 取得空白或錯誤 | 改用瀏覽器工具（chrome-devtools MCP / `playwright-cli` skill）重試 | `[url-fetch-fallback]` |
| GitHub CLI 不可用 | 改用 WebFetch 抓取 GitHub 頁面 | `[gh-cli-fallback]` |
| 社群貼文需登入 | 標記 `[partial-capture]`，保留可見部分 | `[auth-wall]` |
| 頁面為純 JavaScript 渲染 | 改用瀏覽器工具取得渲染後內容 | `[js-render-fallback]` |
| Context7 查無文件 | 改用 WebFetch 直接抓取文件頁面 | `[context7-miss]` |
| **所有方案均失敗** | 保存 URL 書籤條目至 `wiki/summaries/`，僅含 URL 和失敗原因，標記 `[manual-capture-needed]`，由人類手動補充內容 | `[manual-capture-needed]` |

每次降級都在 `log.md` 記錄（放入「標記」欄位），累積 3 次同類降級時，自動在 log 中插入 `[schema-proposal]` 建議更新路由表。

**自我進化原則：** 最終兜底不是終點。每次觸發 `[manual-capture-needed]` 後，LLM 須分析失敗原因並在 `schema/known-issues.md` 記錄，以便下次遇到同類 URL 時能改進策略。若同類失敗累積 2 次，須主動提出新的擷取策略建議。

## 品質控制

### 來源追溯
- 每個事實聲明必須可追溯到 `raw/` 中的原始來源
- 不得憑空生成「事實」

### 矛盾處理

發現矛盾時，在兩個相關頁面都插入以下結構化區塊：

```markdown
> **[CONFLICT]** 來源 A 說 X，來源 B 說 Y。
> - 來源：[[raw/articles/a.md]], [[raw/articles/b.md]]
> - 狀態：待人類決定
> - 發現日期：YYYY-MM-DD
```

- 在 log.md 記錄矛盾
- LLM 不主動選邊，等待人類決定
- 人類在區塊下方寫入決定後，下次 lint 時 LLM 讀取決定並更新頁面、移除 CONFLICT 標記

### 信心等級

判斷邏輯：
- `high`：頁面內容直接引用單一原始來源的明確陳述，無需推論
- `medium`：跨兩個以上來源做綜合推論，或對單一來源做合理延伸
- `low`：僅有間接相關的來源支持，或基於單一來源的推測性結論

## 圖片處理

### Obsidian 設定

在 Obsidian 中設定圖片本地儲存：
- Settings > Files & Links > Default location for new attachments > `In the folder specified below`
- Attachment folder path: `raw/images`

### 圖片組織

```
raw/images/
├── articles/     # 隨文章攝入的圖片（以來源名稱為子資料夾）
├── charts/       # LLM 生成的圖表（matplotlib 等）
└── screenshots/  # 手動截圖
```

命名慣例：`<來源或主題>-<描述>.png`（kebab-case）

### LLM 處理圖片的流程

LLM 無法在一次讀取中同時處理 Markdown 文字和內嵌圖片。使用兩階段處理：

1. **第一階段：** 讀取 Markdown 文字內容，提取所有圖片引用路徑
2. **第二階段：** 逐一讀取（Read tool）引用的圖片檔案，記錄視覺資訊
3. **合併：** 將文字摘要與圖片描述合併寫入 wiki 頁面

### Wiki 頁面中引用圖片

統一使用 Obsidian 嵌入語法，搭配下一行 caption：

```markdown
![[raw/images/articles/source-name/figure-1.png]]
*圖 1：圖片描述（來自 [source: raw/articles/xxx.md]）*
```

- 務必加上圖片描述（caption），這是 LLM 在純文字模式下理解圖片的唯一線索
- Caption 應包含圖片關鍵資訊，例如：`*Attention 機制圖：展示 Q/K/V 矩陣運算流程*`
- 圖片描述由 LLM 在第二階段生成
- 圖表類圖片同時記錄資料來源和生成參數
- **注意：** 一律使用 `![[path]]` 語法（Obsidian 嵌入），不使用標準 Markdown `![alt](path)` 語法
- **例外：** Marp 投影片（`wiki/slides/`）中使用標準 Markdown `![alt](path)` 語法，因 Marp 不支援 Obsidian 嵌入語法

## 頁面範本

建立新 wiki 頁面時，參考 `schema/templates/` 目錄中的範本：

- `schema/templates/concept.md` -- 概念頁範本
- `schema/templates/entity.md` -- 實體頁範本
- `schema/templates/summary.md` -- 摘要頁範本
- `schema/templates/comparison.md` -- 比較頁範本
- `schema/templates/overview.md` -- 總覽頁範本
- `schema/templates/slides.md` -- Marp 投影片範本

## 攝入追蹤（raw/.manifest.json）

`raw/.manifest.json` 記錄每個原始來源的攝入狀態：

```json
{
  "sources": {
    "articles/filename.md": {
      "ingested": true,
      "added": "2026-04-05",
      "title": "來源標題"
    }
  }
}
```

- 新來源加入 raw/ 時，手動或由 LLM 新增條目（`ingested: false`）
- Ingest 完成後，LLM 將 `ingested` 設為 `true`
- `ingest all new` 指令會比對此 manifest 找出所有未處理的來源

## 命名慣例

- 檔名：kebab-case（如 `llm-wiki-architecture.md`）
- 概念頁：名詞或名詞短語
- 實體頁：正式名稱
- 摘要頁：`summary-<source-filename>.md`
- 比較頁：`compare-<a>-vs-<b>.md`
- 總覽頁：`overview-<topic>.md`
- 投影片：`<topic>.md`（存於 `wiki/slides/`）
- Canvas：`<topic>.canvas`（存於根目錄）

## Session 啟動檢查

每次新 session 開始操作前，LLM 必須執行以下檢查（不需使用者指示）：

1. **讀取 schema：** 完整讀取 `schema/CLAUDE.md`
2. **確認 wiki 狀態：** 讀取 `index.md` frontmatter 的 `total_pages`，判斷是否為冷啟動模式
3. **掃描待審批 proposal：** Grep `log.md` 搜尋 `[schema-proposal]`，檢查是否有尚未標記 `[approved]` 或 `[rejected]` 的待審批建議。若有，在回覆中提醒使用者
4. **檢查攝入狀態：** 讀取 `raw/.manifest.json`，確認是否有未處理的來源

此檢查由 Claude Code SessionStart hook 觸發提醒，但 LLM 仍須主動執行上述步驟。

### 4. Archive（歸檔）

移除或歸檔不再需要的 wiki 頁面：

1. 將目標頁面移至 `wiki/archived/<original-subdir>/`（保留子目錄結構）
2. 掃描所有 wiki 頁面，找出引用了被歸檔頁面的 `[[連結]]`，加上 `(archived)` 標記
3. 從 `index.md` 移除對應條目
4. 若歸檔的是 summary 頁，在 `raw/.manifest.json` 中將對應來源的 `ingested` 改為 `"archived"`
5. 在 `log.md` 記錄歸檔操作
6. 更新 `index.md` frontmatter 的 `total_pages`

觸發語句：`archive <page>` 或 `歸檔 <page>`

### 5. Rename-Tag（標籤重新命名）

合併或重新命名 tag：

1. Grep 所有 wiki 頁面的 frontmatter，找出使用舊 tag 的頁面
2. 將舊 tag 替換為新 tag
3. 在 `log.md` 記錄變更

觸發語句：`rename-tag <old> <new>` 或 `合併標籤 <old> <new>`

### 6. Atomize（試行原子化）

將一個 wiki 頁面（通常是 summary）的核心聲明提取為獨立的原子單元。

**適用時機：**
- wiki 頁數 < 300 頁：手動觸發（試行模式，選擇性執行）
- wiki 頁數 ≥ 300 頁：自動整合至 ingest 流程步驟 9（完整模式）

**完整流程詳見 `schema/atomic-protocol.md`，包含原子定義、三階段流程與目錄結構規劃。**

觸發語句：`atomize <wiki-page-path>` 或 `原子化 <wiki-page-path>`

## Schema 共同演化

此 schema 不是靜態文件，而是隨知識庫成長而持續演化的活文件。

- **變更紀錄：** 參見 `schema/changelog.md`
- **已知問題：** 參見 `schema/known-issues.md`
- **原子化協定：** 參見 `schema/atomic-protocol.md`（300 頁觸發，含試行流程）
- **誰可以修改：** LLM 建議 → 人類批准 → LLM 執行修改
- **演化觸發：** wiki 規模里程碑、重複出現的問題模式、使用者習慣變化、工作流降級累積
- **原則：** 每次修改必須記錄原因（why），不可無聲變更
- **自我進化：** 工作流遭遇困難時，除了解決問題，還須評估是否需要更新本 schema（詳見「工作流自我進化機制」段落）
