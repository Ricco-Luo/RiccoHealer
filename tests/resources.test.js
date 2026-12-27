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

test('演示战报为玩家行提供以太超流、异想以太、忠义值与异想联结消耗', () => {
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
