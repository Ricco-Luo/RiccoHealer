import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeFight } from '../js/analyze.js';
import { buildDemoRaw } from '../js/demo.js';
import { buildResources, resourcesAt, STATUS_OFFSET } from '../js/resources.js';
import { loadFullGameData } from './helpers.js';

const gameData = loadFullGameData();

function makeRaw({ casts = [], healing = [], buffs = [], actors = [] }) {
  return {
    report: { phases: [] },
    fight: { startTime: 0, endTime: 120_000, phaseTransitions: [] },
    actors,
    events: { casts, healing, buffs, debuffs: [], damage: [], combatantInfo: [] },
  };
}

const sch = {
  id: 1,
  name: 'Sora',
  job: 'SCH',
  jobName: '学者',
  role: 'healer',
};
const pld = {
  id: 2,
  name: 'Ricco',
  job: 'PLD',
  jobName: '骑士',
  role: 'tank',
};

test('演示战报为玩家行提供以太超流、异想以太、忠义值、兽魂与异想联结消耗', () => {
  const analysis = analyzeFight(buildDemoRaw(gameData), gameData);

  assert.deepEqual(
    resourcesAt(analysis.resources, 1, 82).gauges.map((gauge) => [
      gauge.name,
      gauge.value,
    ]),
    [
      ['以太超流', 2],
      ['异想以太', 40],
    ]
  );
  assert.deepEqual(
    resourcesAt(analysis.resources, 3, 82).gauges.map((gauge) => [
      gauge.name,
      gauge.value,
    ]),
    [['忠义值', 35]]
  );
  assert.deepEqual(
    resourcesAt(analysis.resources, 4, 82).gauges.map((gauge) => [
      gauge.name,
      gauge.value,
      gauge.max,
    ]),
    [['兽魂', 30, 100]]
  );
  assert.equal(resourcesAt(analysis.resources, 1, 100.5).gauges[1].value, 40);
  assert.equal(resourcesAt(analysis.resources, 1, 101.5).gauges[1].value, 30);
  assert.equal(resourcesAt(analysis.resources, 1, 102.5).gauges[1].value, 20);
});

test('白魔法师的 7.4+ 治疗百合/血百合从满层开始，并按 20 秒计时恢复', () => {
  const analysis = analyzeFight(buildDemoRaw(gameData), gameData);
  assert.deepEqual(
    resourcesAt(analysis.resources, 2, 82).gauges.map((gauge) => [
      gauge.name,
      gauge.value,
    ]),
    [
      ['治疗百合', 3],
      ['血百合', 2],
    ]
  );
  assert.equal(resourcesAt(analysis.resources, 2, 10).gauges[1].value, 0);
  assert.equal(resourcesAt(analysis.resources, 2, 130).gauges[1].value, 0);
});

test('贤者蛇胆从 3 层开始，消耗后 20 秒恢复，根素满层时重置计时', () => {
  const sge = {
    id: 4,
    name: 'Sage',
    job: 'SGE',
    jobName: '贤者',
    role: 'healer',
  };
  const raw = makeRaw({
    actors: [{ id: 4, name: 'Sage', type: 'Player', subType: 'Sage' }],
    casts: [
      { type: 'cast', timestamp: 5000, sourceID: 4, targetID: 1, abilityGameID: 24296 },
      { type: 'cast', timestamp: 50_000, sourceID: 4, targetID: 1, abilityGameID: 24298 },
      { type: 'cast', timestamp: 60_000, sourceID: 4, targetID: 4, abilityGameID: 24309 },
    ],
  });
  const resources = buildResources(raw, [sge], gameData);
  assert.equal(resourcesAt(resources, 4, 0).gauges[0].value, 3);
  assert.equal(resourcesAt(resources, 4, 6).gauges[0].value, 2);
  assert.equal(resourcesAt(resources, 4, 25).gauges[0].value, 3);
  assert.equal(resourcesAt(resources, 4, 50).gauges[0].value, 2);
  assert.equal(resourcesAt(resources, 4, 60).gauges[0].value, 3);
  assert.equal(resourcesAt(resources, 4, 80).gauges[0].value, 3);
});

test('学者的秘策会豁免一次深谋远虑之策的以太超流消耗', () => {
  const raw = makeRaw({
    actors: [{ id: 1, name: 'Sora', type: 'Player', subType: 'Scholar' }],
    casts: [
      { type: 'cast', timestamp: 1000, sourceID: 1, targetID: 1, abilityGameID: 166 },
      { type: 'cast', timestamp: 3000, sourceID: 1, targetID: 1, abilityGameID: 7434 },
      { type: 'cast', timestamp: 20_000, sourceID: 1, targetID: 1, abilityGameID: 7434 },
    ],
    buffs: [
      {
        type: 'applybuff',
        timestamp: 2000,
        sourceID: 1,
        targetID: 1,
        abilityGameID: STATUS_OFFSET + 1896,
      },
      {
        type: 'removebuff',
        timestamp: 17_000,
        sourceID: 1,
        targetID: 1,
        abilityGameID: STATUS_OFFSET + 1896,
      },
    ],
  });
  const resources = buildResources(raw, [sch], gameData);
  assert.equal(resourcesAt(resources, 1, 3).gauges[0].value, 3);
  assert.equal(resourcesAt(resources, 1, 20).gauges[0].value, 2);
});

test('学者异想以太按消耗技能 +10，并按宠物异想联结治疗 -10', () => {
  const raw = makeRaw({
    actors: [
      { id: 1, name: 'Sora', type: 'Player', subType: 'Scholar' },
      { id: 9101, name: 'Eos', type: 'Pet', subType: '', petOwner: 1 },
    ],
    casts: [
      { type: 'cast', timestamp: 1000, sourceID: 1, targetID: 1, abilityGameID: 166 },
      { type: 'cast', timestamp: 2000, sourceID: 1, targetID: 999, abilityGameID: 167 },
    ],
    healing: [
      {
        type: 'heal',
        timestamp: 3000,
        sourceID: 9101,
        targetID: 1,
        abilityGameID: STATUS_OFFSET + 1223,
        amount: 10000,
      },
      {
        type: 'heal',
        timestamp: 4000,
        sourceID: 9101,
        targetID: 1,
        abilityGameID: STATUS_OFFSET + 1223,
        amount: 10000,
      },
    ],
  });
  const resources = buildResources(raw, [sch], gameData);
  assert.equal(resourcesAt(resources, 1, 2).gauges[1].value, 10);
  assert.equal(resourcesAt(resources, 1, 3).gauges[1].value, 0);
  assert.equal(resourcesAt(resources, 1, 4).gauges[1].value, 0);
});

test('骑士普通攻击 +5 忠义值，圣盾阵消耗 50 并限制在 0-100', () => {
  const raw = makeRaw({
    actors: [{ id: 2, name: 'Ricco', type: 'Player', subType: 'Paladin' }],
    casts: [
      ...Array.from({ length: 30 }, (_, index) => ({
        type: 'cast',
        timestamp: (index + 1) * 1000,
        sourceID: 2,
        targetID: 999,
        abilityGameID: 7,
      })),
      { type: 'cast', timestamp: 35_000, sourceID: 2, targetID: 2, abilityGameID: 25746 },
    ],
  });
  const resources = buildResources(raw, [pld], gameData);
  assert.equal(resourcesAt(resources, 2, 30).gauges[0].value, 100);
  assert.equal(resourcesAt(resources, 2, 35).gauges[0].value, 50);
});

test('占星按抽卡/出卡技能模拟三张卡与王冠，初始手牌用近似状态', () => {
  const ast = {
    id: 3,
    name: 'Star',
    job: 'AST',
    jobName: '占星术士',
    role: 'healer',
  };
  const raw = makeRaw({
    actors: [{ id: 3, name: 'Star', type: 'Player', subType: 'Astrologian' }],
    casts: [
      { type: 'cast', timestamp: 10_000, sourceID: 3, targetID: 3, abilityGameID: 37018 },
      { type: 'cast', timestamp: 20_000, sourceID: 3, targetID: 3, abilityGameID: 37027 },
      { type: 'cast', timestamp: 30_000, sourceID: 3, targetID: 3, abilityGameID: 7445 },
    ],
  });
  const resources = buildResources(raw, [ast], gameData);
  assert.deepEqual(
    resourcesAt(resources, 3, 5).cards.map((card) => [
      card.label,
      card.filled ? card.name : '空',
    ]),
    [
      ['抽卡 1', '太阳神之衡'],
      ['抽卡 2', '放浪神之箭'],
      ['抽卡 3', '建筑神之塔'],
      ['王冠', '王冠之领主'],
    ]
  );
  assert.deepEqual(
    resourcesAt(resources, 3, 15).cards.map((card) =>
      card.filled ? card.name : '空'
    ),
    ['战争神之枪', '世界树之干', '河流神之瓶', '王冠之贵妇']
  );
  assert.deepEqual(
    resourcesAt(resources, 3, 25).cards.map((card) =>
      card.filled ? card.name : '空'
    ),
    ['战争神之枪', '空', '河流神之瓶', '王冠之贵妇']
  );
  assert.deepEqual(
    resourcesAt(resources, 3, 35).cards.map((card) =>
      card.filled ? card.name : '空'
    ),
    ['战争神之枪', '空', '河流神之瓶', '空']
  );
  assert.equal(resourcesAt(resources, 3, 5).supported, true);
});

test('战士兽魂按连击与战嚎累计，裂石飞环消耗 50，原初的解放期间免费', () => {
  const war = {
    id: 4,
    name: 'Mira',
    job: 'WAR',
    jobName: '战士',
    role: 'tank',
  };
  const raw = makeRaw({
    actors: [{ id: 4, name: 'Mira', type: 'Player', subType: 'Warrior' }],
    casts: [
      { type: 'cast', timestamp: 1000, sourceID: 4, targetID: 999, abilityGameID: 31 },
      { type: 'cast', timestamp: 2000, sourceID: 4, targetID: 999, abilityGameID: 37 },
      { type: 'cast', timestamp: 3000, sourceID: 4, targetID: 999, abilityGameID: 45 },
      { type: 'cast', timestamp: 4000, sourceID: 4, targetID: 4, abilityGameID: 52 },
      { type: 'cast', timestamp: 5000, sourceID: 4, targetID: 999, abilityGameID: 3549 },
      { type: 'cast', timestamp: 10_000, sourceID: 4, targetID: 999, abilityGameID: 31 },
      { type: 'cast', timestamp: 11_000, sourceID: 4, targetID: 999, abilityGameID: 37 },
      { type: 'cast', timestamp: 12_000, sourceID: 4, targetID: 999, abilityGameID: 42 },
      { type: 'cast', timestamp: 21_000, sourceID: 4, targetID: 999, abilityGameID: 3549 },
      { type: 'cast', timestamp: 22_000, sourceID: 4, targetID: 999, abilityGameID: 3549 },
      { type: 'cast', timestamp: 36_000, sourceID: 4, targetID: 999, abilityGameID: 3549 },
    ],
    buffs: [
      {
        type: 'applybuff',
        timestamp: 20_000,
        sourceID: 4,
        targetID: 4,
        abilityGameID: STATUS_OFFSET + 1177,
      },
      {
        type: 'removebuffstack',
        timestamp: 21_500,
        sourceID: 4,
        targetID: 4,
        abilityGameID: STATUS_OFFSET + 1177,
      },
      {
        type: 'removebuff',
        timestamp: 35_000,
        sourceID: 4,
        targetID: 4,
        abilityGameID: STATUS_OFFSET + 1177,
      },
    ],
  });
  const resources = buildResources(raw, [war], gameData);
  assert.equal(resourcesAt(resources, 4, 3.5).gauges[0].value, 20);
  assert.equal(resourcesAt(resources, 4, 4.5).gauges[0].value, 70);
  assert.equal(resourcesAt(resources, 4, 5.5).gauges[0].value, 20);
  assert.equal(resourcesAt(resources, 4, 12.5).gauges[0].value, 50);
  assert.equal(resourcesAt(resources, 4, 21.5).gauges[0].value, 50);
  assert.equal(resourcesAt(resources, 4, 22.5).gauges[0].value, 50);
  assert.equal(resourcesAt(resources, 4, 30.5).gauges[0].value, 50);
  assert.equal(resourcesAt(resources, 4, 36.5).gauges[0].value, 0);
});

test('坦克连击缺少前置动作时不发资源，保留连击的 GCD 不打断连击', () => {
  const war = {
    id: 4,
    name: 'Mira',
    job: 'WAR',
    jobName: '战士',
    role: 'tank',
  };
  const raw = makeRaw({
    actors: [{ id: 4, name: 'Mira', type: 'Player', subType: 'Warrior' }],
    casts: [
      { type: 'cast', timestamp: 1000, sourceID: 4, targetID: 999, abilityGameID: 37 },
      { type: 'cast', timestamp: 2000, sourceID: 4, targetID: 999, abilityGameID: 42 },
      { type: 'cast', timestamp: 3000, sourceID: 4, targetID: 999, abilityGameID: 31 },
      { type: 'cast', timestamp: 4000, sourceID: 4, targetID: 999, abilityGameID: 3549 },
      { type: 'cast', timestamp: 5000, sourceID: 4, targetID: 999, abilityGameID: 37 },
    ],
  });
  const resources = buildResources(raw, [war], gameData);
  assert.equal(resourcesAt(resources, 4, 2.5).gauges[0].value, 0);
  assert.equal(resourcesAt(resources, 4, 5.5).gauges[0].value, 10);
});

test('暗骑暗血按噬魂斩/刚魂连击 +20，血乱期间无需暗血且按 GCD 施法回 10', () => {
  const drk = {
    id: 5,
    name: 'Nox',
    job: 'DRK',
    jobName: '暗黑骑士',
    role: 'tank',
  };
  const raw = makeRaw({
    actors: [{ id: 5, name: 'Nox', type: 'Player', subType: 'DarkKnight' }],
    casts: [
      { type: 'cast', timestamp: 1000, sourceID: 5, targetID: 999, abilityGameID: 3617 },
      { type: 'cast', timestamp: 2000, sourceID: 5, targetID: 999, abilityGameID: 3623 },
      { type: 'cast', timestamp: 3000, sourceID: 5, targetID: 999, abilityGameID: 3632 },
      { type: 'cast', timestamp: 4000, sourceID: 5, targetID: 999, abilityGameID: 7392 },
      { type: 'cast', timestamp: 11_000, sourceID: 5, targetID: 999, abilityGameID: 7392 },
      { type: 'cast', timestamp: 12_000, sourceID: 5, targetID: 999, abilityGameID: 3617 },
      { type: 'cast', timestamp: 13_000, sourceID: 5, targetID: 999, abilityGameID: 3623 },
      { type: 'cast', timestamp: 14_000, sourceID: 5, targetID: 999, abilityGameID: 3632 },
    ],
    buffs: [
      {
        type: 'applybuff',
        timestamp: 10_000,
        sourceID: 5,
        targetID: 5,
        abilityGameID: STATUS_OFFSET + 742,
      },
      {
        type: 'applybuff',
        timestamp: 10_000,
        sourceID: 5,
        targetID: 5,
        abilityGameID: STATUS_OFFSET + 3836,
      },
      {
        type: 'removebuff',
        timestamp: 25_000,
        sourceID: 5,
        targetID: 5,
        abilityGameID: STATUS_OFFSET + 742,
      },
      {
        type: 'removebuff',
        timestamp: 25_000,
        sourceID: 5,
        targetID: 5,
        abilityGameID: STATUS_OFFSET + 3836,
      },
    ],
  });
  const resources = buildResources(raw, [drk], gameData);
  assert.equal(resourcesAt(resources, 5, 3.5).gauges[0].value, 20);
  assert.equal(resourcesAt(resources, 5, 4.5).gauges[0].value, 0);
  assert.equal(resourcesAt(resources, 5, 11.5).gauges[0].value, 10);
  assert.equal(resourcesAt(resources, 5, 14.5).gauges[0].value, 60);
});

test('绝枪 7.4+ 晶壤通过血壤状态提高上限到 6 并 +3，结束后回落到 3', () => {
  const gnb = {
    id: 6,
    name: 'Aria',
    job: 'GNB',
    jobName: '绝枪战士',
    role: 'tank',
  };
  const raw = makeRaw({
    actors: [{ id: 6, name: 'Aria', type: 'Player', subType: 'Gunbreaker' }],
    casts: [
      { type: 'cast', timestamp: 1000, sourceID: 6, targetID: 999, abilityGameID: 16137 },
      { type: 'cast', timestamp: 2000, sourceID: 6, targetID: 999, abilityGameID: 16139 },
      { type: 'cast', timestamp: 3000, sourceID: 6, targetID: 999, abilityGameID: 16145 },
      { type: 'cast', timestamp: 4000, sourceID: 6, targetID: 999, abilityGameID: 16162 },
      { type: 'cast', timestamp: 10_000, sourceID: 6, targetID: 6, abilityGameID: 16164 },
      { type: 'cast', timestamp: 12_000, sourceID: 6, targetID: 999, abilityGameID: 16137 },
      { type: 'cast', timestamp: 13_000, sourceID: 6, targetID: 999, abilityGameID: 16139 },
      { type: 'cast', timestamp: 14_000, sourceID: 6, targetID: 999, abilityGameID: 16145 },
      { type: 'cast', timestamp: 21_000, sourceID: 6, targetID: 999, abilityGameID: 25760 },
      { type: 'cast', timestamp: 22_000, sourceID: 6, targetID: 999, abilityGameID: 16162 },
    ],
    buffs: [
      {
        type: 'applybuff',
        timestamp: 10_500,
        sourceID: 6,
        targetID: 6,
        abilityGameID: STATUS_OFFSET + 5051,
      },
      {
        type: 'removebuff',
        timestamp: 20_000,
        sourceID: 6,
        targetID: 6,
        abilityGameID: STATUS_OFFSET + 5051,
      },
    ],
  });
  raw.report.startTime = 1_800_000_000_000;
  const resources = buildResources(raw, [gnb], gameData);
  assert.deepEqual(
    [
      resourcesAt(resources, 6, 10.25).gauges[0].value,
      resourcesAt(resources, 6, 10.25).gauges[0].max,
    ],
    [0, 3]
  );
  assert.deepEqual(
    [
      resourcesAt(resources, 6, 10.75).gauges[0].value,
      resourcesAt(resources, 6, 10.75).gauges[0].max,
    ],
    [3, 6]
  );
  assert.deepEqual(
    [
      resourcesAt(resources, 6, 14.5).gauges[0].value,
      resourcesAt(resources, 6, 14.5).gauges[0].max,
    ],
    [4, 6]
  );
  assert.deepEqual(
    [
      resourcesAt(resources, 6, 20.5).gauges[0].value,
      resourcesAt(resources, 6, 20.5).gauges[0].max,
    ],
    [3, 3]
  );
  assert.equal(resourcesAt(resources, 6, 21.5).gauges[0].value, 1);
  assert.equal(resourcesAt(resources, 6, 22.5).gauges[0].value, 0);
});

test('绝枪 7.1–7.3 的血壤直接 +3，倍攻只消耗 1 发', () => {
  const gnb = {
    id: 6,
    name: 'Aria',
    job: 'GNB',
    jobName: '绝枪战士',
    role: 'tank',
  };
  const raw = makeRaw({
    actors: [{ id: 6, name: 'Aria', type: 'Player', subType: 'Gunbreaker' }],
    casts: [
      { type: 'cast', timestamp: 10_000, sourceID: 6, targetID: 6, abilityGameID: 16164 },
      { type: 'cast', timestamp: 11_000, sourceID: 6, targetID: 999, abilityGameID: 25760 },
    ],
  });
  raw.report.startTime = Date.UTC(2025, 5, 1);
  const resources = buildResources(raw, [gnb], gameData);
  assert.equal(resourcesAt(resources, 6, 10.5).gauges[0].value, 3);
  assert.equal(resourcesAt(resources, 6, 10.5).gauges[0].max, 3);
  assert.equal(resourcesAt(resources, 6, 11.5).gauges[0].value, 2);
});
