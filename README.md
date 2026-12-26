# RiccoHealer

基于 FF Logs 的 FF14 **减伤时间轴与减伤覆盖复盘工具**。纯静态、零依赖，直接托管在 GitHub Pages 即可访问。

**在线体验：** [ricco-luo.github.io/RiccoHealer](https://ricco-luo.github.io/RiccoHealer/)  
打开后点击「先看演示战报」即可，无需 API 凭证。

![RiccoHealer 时间轴：Boss 读条、技能图标与叠放条形](docs/preview.png)

> 截图来自内置演示战报（虚构数据）。

## 目前能做什么

- 粘贴 FF Logs 战报链接，读取一场战斗的伤害、施法、Buff、Debuff 与战斗员等级事件（支持国服 `cn.fflogs.com` 与国际服 `www.fflogs.com`）。
- 把 Boss 伤害机制按时间铺开，自动聚合同一机制的多段 / 多目标伤害。
- 每个机制给出：原始伤害、实际伤害、护盾吸收、实际减伤率、命中的玩家，以及覆盖到多少人。
- 详情面板列出该机制时点真正生效的减伤与护盾：来源玩家、作用于谁、效果数值、剩余时间。
- 时间轴按「Boss → 玩家 → 技能」展开：
  - **Boss 读条**：额外抓取敌方 `Casts`，把 `begincast → cast` 配对成读条区间；标签直接写明「读条开始 → 生效」两个时间点，下方短条标出读条区间与红色生效点。标签可点击：有对应伤害事件时打开机制详情，没有对应伤害事件时显示读条详情与技能数据里的伤害类型。
  - **机制伤害**：时间点 + 伤害技能；
  - **团队减伤**：按实际 Buff / Debuff 事件计算的同时生效叠层；
  - **玩家 × 技能行**：每位玩家实际使用的每个技能单独一行，默认全部展开。左侧技能标签图标与条形上的施放图标同为 36×36 方形；每次施放图标盖在条形起点；蓝色冷却底条与青绿色 / 琥珀色覆盖内条叠放在同一条轨道，条形在行内上下各留 4px，辅助类技能标记为「持续」。
- **按战报等级解析**：读取 `CombatantInfo` 的玩家等级，按等级应用 CD、持续时间、减伤百分比等官方特性覆盖；未达到学习等级的技能会被忽略。
- **宽屏布局**：页面、顶部栏、复盘时间轴和页脚使用完整窗口宽度，不再限制最大宽度。
- **时间轴悬浮读数**：鼠标停在时间轴上任意位置，按时间点显示实际生效的减伤、来源玩家、覆盖人数（x/y 人）和效果数值。
- **日间主题**：暖白底色、金色与青绿点缀；桌面端和移动端均可阅读。
- 事件表支持「全部 / 有缺口 / 无覆盖」筛选和机制名称搜索。
- 内置一场 7 分钟的演示战报，无需 FF Logs 凭证即可体验。
- API 凭证只保存在当前浏览器的 `localStorage` 中；战报请求直接从浏览器发往 FF Logs API，本项目没有后端服务。

## 快速开始

不需要构建、不需要安装依赖。**请不要直接双击 `index.html`**：ES Module 和 `fetch` 会被 `file://` 拦截。

```powershell
npm run dev
# http://127.0.0.1:5173/
```

或者使用任意静态文件服务器：

```powershell
python -m http.server 8000
# http://localhost:8000/
```

也可以直接访问部署后的 GitHub Pages 地址。

### 配置 FF Logs API 凭证

1. 登录 [FF Logs](https://www.fflogs.com/)（国服使用 [cn.fflogs.com](https://cn.fflogs.com/)）。
2. 进入账号设置 → **Web API / 网页 API** → **Manage Your Clients**（[fflogs.com/api/clients/](https://www.fflogs.com/api/clients/)）。
3. 点击 **Create Client**：应用名称随意，Redirect URL 填 `http://localhost`，保持 Public Client 不勾选。
4. 创建后复制 **Client ID** 与 **Client Secret**（Secret 通常只显示一次）。
5. 回到页面，点击右上角 **API 凭证**，粘贴并保存。

> 凭证仅用于浏览器向 FF Logs 官方 OAuth 接口换取访问令牌。纯前端工具无法对保存在浏览器中的密钥加密，请只在个人设备上使用。

### 导入链接

支持以下形式：

```text
https://cn.fflogs.com/reports/<reportCode>?fight=3
https://cn.fflogs.com/reports/<reportCode>?fight=last
https://www.fflogs.com/reports/<reportCode>?fight=1
```

- `?fight=数字`：指定第几场战斗。
- `?fight=last`：最后一场战斗（包括团灭场）。
- **不写 fight 参数**：自动选择最后一场**击杀**；如果没有击杀，则选择最后一场战斗。
- 战报包含多场战斗时，复盘页右上角可以切换战斗。

## 覆盖是怎么判定的

1. 通过 OAuth Client Credentials 获取访问令牌，读取所选战斗的 `DamageTaken`、`Casts`（我方）、`Casts`（敌方，用于 Boss 读条）、`Buffs`、`Debuffs` 与 `CombatantInfo` 事件。
2. **机制聚合**：同一技能 ID、同一伤害来源、相隔不超过 0.9 秒的伤害事件合并为一个机制；默认排除：
   - 自动攻击（`Attack` / `攻击` 等）；
   - DoT tick（`tick: true`）；
   - `calculateddamage` 与玩家来源的伤害；
   - FF Logs 的合成事件（abilityID `500000`）。
3. **状态区间**：只保留来源玩家属于本场队伍的状态；状态 ID 从 `abilityGameID - 1000000` 还原。处理 apply / refresh / remove，移除缺失时按事件 `duration` 或战斗结束兜底。Buff / Debuff 拉取会额外向前多取 30 秒，以覆盖开战前已存在的状态。
4. **覆盖判定**：按机制**首个伤害时点**，检查每个命中目标身上的百分比减伤 / 护盾，并检查伤害来源（Boss）身上的玩家目标减。百分比状态只在该伤害类型确实被降低时计入（物理 / 魔法 / 暗属性）。同名状态不叠加。
5. **实际减伤率** =（原始伤害 − 实际伤害）/ 原始伤害，包含护盾吸收；原始伤害优先取 `unmitigatedAmount`，缺失时按 `amount + absorbed` 与 `multiplier` 推算。
6. **覆盖 X / Y** 表示机制命中的 Y 个玩家中，有多少人至少被一层有效减伤或护盾覆盖。

Boss 读条轨道使用单独抓取的敌方 `Casts` 事件，将同一来源 / 技能 ID 的 `begincast` 与 `cast` 配对，分别作为读条开始和结束 / 生效点；没有读条开始的瞬发技能不会进入该轨道。读条结束 / 生效点使用 `cast` 事件的时间戳。

战斗等级取本场 `CombatantInfo` 玩家等级的众数；没有 `CombatantInfo` 时按 100 级默认。导入后先按 `data/levels.json` 套用官方特性覆盖，再计算 CD、持续时间、减伤百分比和可学习等级。例如：

- 秘策：97 级及以下 90s，98 级起 60s；
- 雪仇、牵制、昏乱：97 级及以下持续 10s，98 级起 15s；
- 行吟、策动、防守之桑巴：97 级及以下 10% 减伤，98 级起 15%；
- 展开战术、行吟、策动、防守之桑巴：87 级及以下复唱 120s，88 级起 90s。

低于动作学习等级的施法会被忽略。等级覆盖目前只处理本工具建模的字段；详细核对表见 [docs/DATA.md](docs/DATA.md)。

技能行上的条形按 `actions.json` 的 100 级基准值，加上 `levels.json` 按战斗等级覆盖后的**持续时间 / 冷却时间**绘制；实际生效的 Buff、护盾、刷新与提前结束以顶部团队减伤、机制详情和悬浮读数为准。部分技能存在刷新、引导、条件护盾或特殊冷却，技能行标题和悬浮提示会列出备注。

## 时间轴怎么读

- 顶部的 `Lv.xx` 徽章显示识别到的战斗等级；CD、持续时间和减伤百分比按该等级计算（未检测到等级时会显示 `Lv.100（默认）`）。
- 最上方「Boss 读条」：只显示有读条时间的 Boss 技能。每个标签写明 `读条开始 0:14 → 生效 0:18` 这样的两个时间点，标签下方的短条是读条区间，条右端的红色短竖线是生效点。瞬发技能、被中断的读条或没有配对 `cast` 的读条不会显示。
- 点击 Boss 读条：能匹配到命中玩家伤害事件的读条会打开对应机制详情（伤害类型、原始 / 实际伤害、覆盖等）；没有匹配到伤害事件的读条会打开读条详情，显示读条开始、生效时间、读条时长和技能数据里的伤害类型。
- 左侧按玩家分组；每个玩家组以玩家标题行开始，下面按首次使用时间排列该玩家本场实际施放过的防御 / 辅助技能；所有技能行默认全部展开。
- 每个技能行：
  - **方形游戏图标**：技能标签左侧和条形施放起点的图标同为 36×36，条形上的图标盖在每次施放条形的起点；
  - **蓝色底条**：从施放开始到冷却结束，条形在行内上下各留 4px（行高 36px 时条高 28px）；
  - **青绿色 / 琥珀色内条**：覆盖 / 持续时间，叠在蓝色冷却底条上；辅助类技能显示为**琥珀色「持续」内条**；
  - 蓝色底条右端就是 CD 转好，内条右端就是覆盖 / 持续结束。
- 顶部「团队减伤」叠层按实际 Buff / Debuff 计算。
- 鼠标悬停任意时间点会出现竖线与悬浮读数，按状态合并来源，列出该时刻实际生效的效果、来源玩家、覆盖人数（x/y 人）和效果数值。Boss 身上的玩家目标减按全队覆盖计数。
- 悬浮读数最多展开 12 个效果；更多效果会在底部显示剩余数量。效果来自已收录的减伤状态，辅助 Buff（如秘策）不会出现在悬浮读数中。

![时间轴悬浮读数：Boss 读条、技能图标与覆盖/冷却叠放条](docs/preview-hover.png)

## 已知限制

- 这是第一版复盘工具，不是规划器：还没有治疗时间轴、HP 曲线、拖拽编辑、自动排轴、导出 / 分享链接等功能。
- 玩家 × 技能行展示的是一份**精选防御 / 护盾技能表**（当前 80 个动作），不是所有技能；治疗技能和多数常规输出技能不会显示。
- 技能行的蓝色底条与覆盖内条按 100 级基准值，加 `levels.json` 等级覆盖后的效果时长与冷却时间绘制；实际 Buff / 护盾可能因提前消耗或状态刷新而不同，悬浮读数和顶部团队减伤会反映实际事件。GCD 护盾显示基础复唱时间，部分派生技能的冷却按组合等效值标注，具体以行标题备注和实际战斗为准。
- 战斗等级取 `CombatantInfo` 玩家等级的众数；未检测到等级时使用 `Lv.100（默认）`。队伍内玩家等级不一致、或日志缺少 `CombatantInfo` 时，个别玩家的 CD / 减伤仍可能不准确。
- 等级覆盖目前覆盖本工具建模的动作 / 状态字段（CD、持续时间、减伤百分比和可学习等级）；护盾量、治疗量、充能层数、条件型效果（例如干预在铁壁 / 预警期间提高效果）仍按简化口径显示。
- 护盾按「Buff 是否在生效」计入覆盖，没有逐盾归属剩余盾量；同一个玩家身上多个盾也不会按吸收量拆分。
- 部分防御机制（如格挡、招架、免死）没有完整建模；无敌类状态使用状态数据中的 0 倍率参与覆盖。悬浮读数也只包含已收录的减伤状态。
- `CombatantInfo` 当前只用于识别战斗等级，不用于重建开战前状态；开战前 30 秒以前施加且仍在持续的状态可能缺失。
- 伤害类型来自 FF Logs `masterData.abilities.type`：`128` 物理、`1024` 魔法，其余回退为暗属性 / 未知；未知类型可能导致某些百分比减伤不被计入。
- 状态倍率、技能名、图标与等级覆盖是当前资料版本（国服解包数据）的快照，游戏更新后可能过时，需要重新生成数据文件。
- Boss 读条轨道只显示可配对的敌方 `begincast → cast`；瞬发、被中断、没有配对或缺少技能 ID 的事件不会显示。读条结束 / 生效点按 `cast` 时间戳标记；若机制在 cast 完成后延迟生效，读条轨道与伤害机制的时间可能略有差异。轨道会列出所有成对的敌方读条，不与下方伤害机制强制匹配。
- 导入时会额外请求敌方 `Casts`（Boss 读条）与 `CombatantInfo`（战斗等级），因此比初版多两次事件请求，首次加载和切换战斗的等待时间会略长。
- 没做玩家隐藏 / 轨道筛选、事件导出、本地缓存战报（只缓存访问令牌）。FF Logs API 也有限流。

## 本地开发与测试

需要 Node.js 18 或更高版本。项目没有运行时依赖。

```powershell
npm run dev    # 本地静态服务器，默认 http://127.0.0.1:5173/
npm test       # Node 内置测试运行器，覆盖 URL 解析、OAuth/分页、分析引擎、等级覆盖、Boss 读条配对与时间轴渲染
```

也可以直接使用 Python 的静态服务器；改完后刷新即可，没有构建步骤。

## 部署到 GitHub Pages

仓库根目录就是可发布的静态站点，不需要 GitHub Actions 构建：

1. 将本项目推送到 GitHub 的 `main` 分支。
2. 仓库 **Settings → Pages → Build and deployment**。
3. **Source** 选择 `Deploy from a branch`。
4. **Branch** 选择 `main`，目录选择 `/ (root)`，保存。
5. 等待 1–3 分钟，访问：
   - 仓库名为 `my-homepage` 这类项目仓库：`https://<你的用户名>.github.io/<仓库名>/`
   - 仓库名为 `<你的用户名>.github.io`：`https://<你的用户名>.github.io/`

如果仓库是私有的，需要 GitHub 账号支持私有仓库 Pages；免费账号请使用 Public 仓库。自定义域名可在 Pages 设置里继续配置。

## 项目结构

```text
index.html                 页面壳与静态对话框
assets/                    样式、Logo、图标
js/
  app.js                   应用控制器、视图模板、时间轴悬浮读数、Boss 读条详情、事件委托
  fflogs.js                URL 解析、OAuth、GraphQL、事件分页（含敌方读条与战斗员等级）
  analyze.js               等级识别、机制聚合、状态区间、覆盖判定、Boss 读条关联（纯函数）
  timeline.js              每玩家×技能行布局、叠放条形、施放图标、Boss 读条与 HTML 渲染
  demo.js                  内置演示战报生成
  data.js                  游戏数据加载、等级覆盖解析
  utils.js                 格式化、图标、文本宽度等工具
data/
  jobs.json                22 个战斗职业
  actions.json             防御 / 护盾技能表（含学习等级、持续时间、冷却与覆盖标记）
  levels.json              官方特性等级覆盖（CD / 持续时间 / 减伤百分比）
  statuses.json            减伤 / 护盾状态及其倍率
  action-names.json        4.5 万条技能中文名（用于翻译 Boss 机制）
tests/                     Node 单元测试
scripts/serve.mjs          零依赖本地静态服务器
docs/                      README 截图与数据说明
```

## 数据来源与致谢

- **FF Logs API**：战报、事件与伤害数据。
- **InfSein/ffxiv-datamining-mixed**：国服 `Action.csv`、`ActionTransient.csv`、`Status.csv`、`ClassJob.csv`、`Trait.csv`、`TraitTransient.csv`（技能 / 状态名称、图标 ID、职业信息、效果时长与特性冷却调整）。
- **[ff14-overlay-vue](https://github.com/Souma-Sumire/ff14-overlay-vue)**：`keigenn.ts` 状态减伤倍率与友方标记（MIT），详见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
- **[KawashiroNitori/healerbook](https://github.com/KawashiroNitori/healerbook)**（AGPL-3.0）：减伤建模思路、技能表组织方式、等级覆盖与冷却 / 持续时间语义的参考；未复制其源码。
- **[SithF/xivtoolssf](https://github.com/SithF/xivtoolssf)**：时间轴交互与 FF Logs 工作流的参考；未复制其源码。
- 游戏图标在运行时从 XIVAPI CDN 获取；CDN 不可用时回退为文字图标。

具体版本、筛选规则与条目数量见 [docs/DATA.md](docs/DATA.md)。

## 声明

RiccoHealer 是非官方粉丝工具，与 Square Enix、FF Logs、XIVAPI 均无关联。FINAL FANTASY XIV 及相关名称、图标、数据的权利归 Square Enix 所有。

## Roadmap

- 治疗技能轨道与 HP / 治疗量时间轴
- 按玩家 / 职业隐藏轨道与排列预设
- 基于 `absorbed` 事件做逐盾吸收归属
- 使用 `CombatantInfo` 补全开战前状态（当前已读取，但只用于识别等级）
- 事件导出 JSON / CSV、分享链接与预设
- 可配置的伤害类型覆盖表，处理特殊机制
- 数据文件自动更新脚本
