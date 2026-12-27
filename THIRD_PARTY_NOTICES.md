# Third-party notices / 第三方声明

RiccoHealer 是非官方粉丝工具，与 Square Enix、FF Logs、XIVAPI 均无关联。本文件记录项目中使用或参考的第三方作品。项目自身的源码尚未指定开源许可证。

## 游戏数据

以下数据文件来自社区解包资料，用于名称、图标与数值的展示：

- `data/actions.json`、`data/jobs.json`、`data/action-names.json`
- `data/statuses.json` 中的中文名称与图标 ID
- `data/actions.json` 中的学习等级、持续时间、冷却时间与覆盖标记；`data/levels.json` 中的等级特性覆盖（CD、持续时间、减伤百分比）；少量派生 / 组合技能的等效冷却口径参考 healerbook，详见 `docs/DATA.md`

来源：

- **InfSein/ffxiv-datamining-mixed**（`chs/Action.csv`、`chs/ActionTransient.csv`、`chs/Status.csv`、`chs/ClassJob.csv`、`chs/Trait.csv`、`chs/TraitTransient.csv`）
  - 参考版本提交：`920f9debf60fc3370824080f331b993d4b05584d`
  - 仓库：https://github.com/InfSein/ffxiv-datamining-mixed
- **XIVAPI / 游戏图标 CDN**：图标在运行时从 `https://xivapi-v2.xivcdn.com/` 获取，本项目不重新分发图标文件。
  - 站点：https://xivapi.com/

FINAL FANTASY XIV 及其名称、图标、文本与游戏数据归 Square Enix Holdings Co., Ltd. 所有。本工具仅用于玩家复盘与学习交流。

## 状态减伤倍率数据

`data/statuses.json` 中的 `physical` / `magical` / `darkness` 倍率与 `friendly` 标记来源于：

- **Souma-Sumire/ff14-overlay-vue** 的 `src/resources/keigenn.ts`
  - 参考版本提交：`1ad41a80a32d0be2b4c77bddc23fa0b02faf5119`
  - 仓库：https://github.com/Souma-Sumire/ff14-overlay-vue
  - 许可证：MIT

### MIT License

```text
MIT License

Copyright (c) 2023 Souma

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## 设计 / 逻辑参考项目

以下项目仅用于了解领域问题、数据组织方式与交互思路，**没有将源码复制到本仓库**：

- **KawashiroNitori/healerbook**
  - 参考版本提交：`4ec53a774a1a5c67d4aeb776a823e7312dc15bfd`
  - 许可证：AGPL-3.0
  - 借鉴内容：百分比减伤乘算、盾值后减、减伤状态与技能表的建模思路；防御技能候选集合的筛选参考；动作时长 / 冷却语义、等级覆盖与部分派生技能的等效冷却口径。
  - 仓库：https://github.com/KawashiroNitori/healerbook

- **SithF/xivtoolssf**
  - 参考版本提交：`f0973da3d7615afd01c816c85a67d6758cd969f9`
  - 参考内容：FF Logs 战报解析流程、按技能 / 玩家整理时间轴的交互方式。
  - 仓库：https://github.com/SithF/xivtoolssf

- **xivanalysis/xivanalysis**
  - 参考版本提交：`449ae54a6296c66d513c56b3e93de522b8dcddf9`
  - 许可证：MIT（Copyright (c) 2018 Saxon Landers & contributors）
  - 参考内容：学者、白魔、占星、贤者、骑士、战士、暗黑骑士、绝枪战士的量谱 / 资源模拟规则；FF Logs `gaugeUpdate` 只记录上传者本人的判断依据。
  - 仓库：https://github.com/xivanalysis/xivanalysis
  - 本项目按其规则重新实现了资源模拟，没有将 xivanalysis 应用源码引入页面。

### MIT License（xivanalysis）

```text
MIT License

Copyright (c) 2018 Saxon Landers & contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## FF Logs

- 数据与接口：https://www.fflogs.com/
- 本工具使用 FF Logs OAuth 2.0 Client Credentials 与 GraphQL API v2。
- 本项目与 FF Logs 没有关联，也未获得其背书。

## 演示战报

`js/demo.js` 中生成的所有角色名、战斗名称与伤害数值均为虚构示例，不代表任何真实玩家或真实战斗。
