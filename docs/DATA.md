# 数据说明

`data/` 下的文件是运行时直接加载的静态数据快照，不依赖构建。当前快照生成于 2026-12-27，面向 100 级环境。

## 文件

| 文件 | 内容 | 数量 |
| --- | --- | --- |
| `jobs.json` | 战斗职业：中文名与职能（tank / healer / dps） | 22 |
| `actions.json` | 时间轴中展示的防御 / 护盾技能：ID、中文名、图标 ID、持续时间、冷却时间、覆盖标记 | 80 |
| `statuses.json` | 减伤 / 护盾状态：ID、中文名、图标、百分比倍率、友方标记 | 187 |
| `action-names.json` | `[技能 ID, 中文名]`，用于把 Boss 伤害技能与读条技能译成中文 | 45,490 |

## 数据来源

- 名称、图标 ID、职业、效果描述、基础复唱与特性：**InfSein/ffxiv-datamining-mixed** 的 `chs/Action.csv`、`chs/ActionTransient.csv`、`chs/Status.csv`、`chs/ClassJob.csv`、`chs/Trait.csv`、`chs/TraitTransient.csv`，提交 `920f9debf60fc3370824080f331b993d4b05584d`。
- 状态减伤倍率与友方标记：**Souma-Sumire/ff14-overlay-vue** 的 `src/resources/keigenn.ts`，提交 `1ad41a80a32d0be2b4c77bddc23fa0b02faf5119`，MIT 许可。
- 防御技能候选与减伤建模思路参考：**KawashiroNitori/healerbook**，提交 `4ec53a774a1a5c67d4aeb776a823e7312dc15bfd`。动作时长 / 冷却语义、等级覆盖与部分派生技能的等效冷却口径参考其执行器模型；未复制源码。

## 筛选规则

### statuses.json

从 `keigenn.ts` 中保留：

- `type = "multiplier"` 且物理 / 魔法 / 暗属性任意一项倍率小于 1 的状态；
- 或 `type = "absorbed"` 的状态。

名称与图标以解包 `Status.csv` 为准；`isFriendly` 用于区分友善 Buff 与敌方 Debuff。以下三个状态额外提供更便于玩家识别的显示别名：

| 状态 ID | 状态名 | 显示别名 |
| --- | --- | --- |
| 1219 | 告解 | 全大赦 |
| 1176 | 武装 | 武装戍卫 |
| 2711 | 怒涛之计 | 疾风怒涛之计 |

### actions.json

以 healerbook 技能表中带有 `percentage`、`shield` 或 `boss` 分类的防御技能为基础，排除纯回复类技能，并补充当前版本中与护盾 / 团队防御直接相关的单体或升级技能（如鼓舞激励之策、均衡诊断、显灵之章、意气轩昂之策等）。动作 ID 与中文名、图标均从解包的 `Action.csv` 重新核对。

#### 动作时间与覆盖标记

每个动作包含：

| 字段 | 含义 |
| --- | --- |
| `duration` | 100 级时主要减伤 / 护盾效果时长；辅助动作表示效果窗口 |
| `cooldown` | 当前版本的冷却时间；GCD 类护盾取基础复唱 |
| `coverage` | `true` 显示「覆盖」，`false` 显示「持续」 |
| `note` | 可选备注，在技能行标题和悬浮提示中展示 |

取值规则：

- 普通技能的冷却已对照 `Trait` / `TraitTransient` 修正（例如展开战术、行吟、策动、防守之桑巴的 88 级特性调整，以及秘策 98 级特性）。
- GCD 类护盾（如鼓舞激励之策、士气高扬之策、均衡诊断 / 预后、显灵之章、阳星合相）采用 `Action.csv` 的基础复唱时间，例如 1.5s / 2.5s。
- 辅助技能（`coverage: false`）：战栗、生命回生法、秘策、炽天召唤、炽天附体、中间学派。
- 与 healerbook 的基线或 `Action.csv` 存在有意差异的值：
  - 节制 20s（国服描述；healerbook 按光环刷新建模为 25s）
  - 野战治疗阵 15s（国服描述；healerbook 为 18s）
  - 武装戍卫 18s（国服描述；healerbook 为 5s；需要持续引导）
  - 即兴表演结束 30s（护盾持续时长；healerbook 动作 duration 为 0；复唱采用基础值）
  - 吉星相位 / 阳星相位 / 阳星合相：中间学派下才提供 30s 护盾，技能行标题备注已注明
  - 185 鼓舞激励之策、24291 均衡诊断、24305 输血、3595 吉星相位、37015 显灵之章：healerbook 未收录的补充动作
- 派生 / 组合技能（油性坦培拉涂层、建筑神之塔、世界树之干）采用参考工具的等效冷却口径，并在备注中注明。
- 图标与名称以外的动作数值均由上述来源核对；`npm test` 会检查每个动作都有有限的时长、冷却和覆盖标记。
- 技能行上的青绿色 / 琥珀色覆盖内条与蓝色冷却底条按这些基础时长绘制，并叠放在同一条轨道；鼠标悬浮读数和顶部团队减伤则使用实际 Buff / Debuff 状态区间计算。
- Boss 读条轨道不来自 `data/`：它在运行时从 FF Logs 敌方 `Casts` 的 `begincast` / `cast` 配对，技能名称使用 `action-names.json`（回退到 FF Logs `masterData.abilities`）。

### action-names.json

收录 `Action.csv` 中 ID 小于 1000000 且名称非空的全部动作，用于翻译 Boss 技能。Boss 技能 ID 在 FF Logs 与 `Action.csv` 中通常一致；未命中时回退到 FF Logs `masterData.abilities` 的原始名称。

## 维护提示

- 游戏大版本更新后，技能 ID、状态倍率、名称、图标、效果时长与冷却时间可能变化；需要从上述来源重新生成这些文件。
- `statuses.json` 的倍率假设为 100 级数值；低等级副本或国服尚未同步的版本可能不同。
- 图标 URL 由图标 ID 拼接为 `ui/icon/{XXXXXX}/{YYYYYY}_hr1.tex`，运行时从 XIVAPI CDN 获取。
- 若只需修正某个技能或状态，可以直接编辑对应的 JSON 文件并运行 `npm test`。
