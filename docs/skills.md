# 開發 Skills 參考（sirius-skills）

來源：Threads @wu.sirius 分享的 agentic engineering 工作流，
skills 本體在 https://github.com/sirius-cc-wu/sirius-skills （50 個 skills）。

注意：該 repo 目前**沒有 LICENSE**，所以不把 skill 內容複製進本 repo；
改以安裝指令引用，開發者在本機安裝到專案的 .claude/skills（不提交）。

## 與本專案最相關的 skills

對應「三債」框架（技術債 / 認知債 / 意圖債）：

| Skill | 用途 | 本專案使用時機 |
|---|---|---|
| vision | 產生願景文件 | 新遊戲模式立項 |
| feature-mapping | 流程與變化探索 | 排隊模式、多人流程設計 |
| example-mapping | 規則與範例釐清 | 每款遊戲的計分規則（對照 game-design.md GDD） |
| architecture | 系統分析與設計文件 | 引擎/橋接/畫面分層變更 |
| system-behavior | 系統行為規格 | 回合管理、斷線處理等狀態行為 |
| code-smell | 程式碼壞味道清除 | 每個里程碑後檢視 |
| design-smell | 設計壞味道清除 | 引擎介面膨脹時 |
| test-design | 測試設計 | 新遊戲 reducer 的測試矩陣 |

## 安裝（本機，不提交）

```bash
npx -y skills add sirius-cc-wu/sirius-skills --skill example-mapping --agent claude-code
npx -y skills add sirius-cc-wu/sirius-skills --skill feature-mapping --agent claude-code
npx -y skills add sirius-cc-wu/sirius-skills --skill vision --agent claude-code
npx -y skills add sirius-cc-wu/sirius-skills --skill architecture --agent claude-code
npx -y skills add sirius-cc-wu/sirius-skills --skill system-behavior --agent claude-code
npx -y skills add sirius-cc-wu/sirius-skills --skill code-smell --agent claude-code
npx -y skills add sirius-cc-wu/sirius-skills --skill design-smell --agent claude-code
npx -y skills add sirius-cc-wu/sirius-skills --skill test-design --agent claude-code
```

若作者之後補上授權（例如 MIT），再評估把選定 skills vendoring 進 repo。
