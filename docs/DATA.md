# 数据说明

`data/` 下的文件是运行时直接加载的静态数据快照，不依赖构建。当前快照生成于 2026-12-27，面向 100 级环境。

## 文件

| 文件 | 内容 | 数量 |
| --- | --- | --- |
| `jobs.json` | 战斗职业：中文名与职能（tank / healer / dps） | 22 |
| `actions.json` | 时间轴中展示的防御 / 护盾技能：ID、中文名、图标 ID | 80 |
| `statuses.json` | 减伤 / 护盾状态：ID、中文名、图标、百分比倍率、友方标记 | 187 |
| `action-names.json` | `[技能 ID, 中文名]`，用于把 Boss 伤害技能译成中文 | 45,490 |

## 数据来源

- 名称、图标 ID、职业：**InfSein/ffxiv-datamining-mixed** 的 `chs/Action.csv`、`chs/Status.csv`、`chs/ClassJob.csv`，提交 `920f9debf60fc3370824080f331b993d4b05584d`。
- 状态减伤倍率与友方标记：**Souma-Sumire/ff14-overlay-vue** 的 `src/resources/keigenn.ts`，提交 `1ad41a80a32d0be2b4c77bddc23fa0b02faf5119`，MIT 许可。
- 防御技能候选与减伤建模思路参考：**KawashiroNitori/healerbook**，提交 `4ec53a774a1a5c67d4aeb776a823e7312dc15bfd`。未复制源码。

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

### action-names.json

收录 `Action.csv` 中 ID 小于 1000000 且名称非空的全部动作，用于翻译 Boss 技能。Boss 技能 ID 在 FF Logs 与 `Action.csv` 中通常一致；未命中时回退到 FF Logs `masterData.abilities` 的原始名称。

## 维护提示

- 游戏大版本更新后，技能 ID、状态倍率、名称与图标可能变化；需要从上述来源重新生成这些文件。
- `statuses.json` 的倍率假设为 100 级数值；低等级副本或国服尚未同步的版本可能不同。
- 图标 URL 由图标 ID 拼接为 `ui/icon/{XXXXXX}/{YYYYYY}_hr1.tex`，运行时从 XIVAPI CDN 获取。
- 若只需修正某个技能或状态，可以直接编辑对应的 JSON 文件并运行 `npm test`。
