import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeFight,
  buildFightPhases,
  detectDamageType,
  detectFightLevel,
  toStatusId,
} from '../js/analyze.js';
import { buildDemoRaw } from '../js/demo.js';
import { loadFullGameData } from './helpers.js';

const gameData = loadFullGameData();

function makeRaw() {
  return {
    report: { code: 'TEST', title: '测试战报', startTime: 1000000 },
    fight: {
      id: 1,
      name: '测试战斗',
      kill: true,
      startTime: 0,
      endTime: 30000,
    },
    actors: [
      { id: 1, name: 'Tank', type: 'Player', subType: 'Paladin', server: '' },
      { id: 2, name: 'Healer', type: 'Player', subType: 'WhiteMage', server: '' },
    ],
    abilities: [
      { gameID: 900001, name: '模拟AOE', icon: '', type: 1024 },
      { gameID: 900002, name: '模拟死刑', icon: '', type: 128 },
      { gameID: 900003, name: 'Attack', icon: '', type: 128 },
    ],
    events: {
      buffs: [
        // 节制：只有 duration，没有 removebuff，验证 predictedEnd 回退
        {
          type: 'applybuff',
          timestamp: 9000,
          sourceID: 2,
          targetID: 1,
          abilityGameID: 1001873,
          duration: 6000,
        },
        {
          type: 'applybuff',
          timestamp: 9000,
          sourceID: 2,
          targetID: 2,
          abilityGameID: 1001873,
          duration: 6000,
        },
        // 铁壁：单目标、提前 remove
        {
          type: 'applybuff',
          timestamp: 9000,
          sourceID: 1,
          targetID: 1,
          abilityGameID: 1001191,
          duration: 20000,
        },
        {
          type: 'removebuff',
          timestamp: 14000,
          sourceID: 1,
          targetID: 1,
          abilityGameID: 1001191,
        },
        // 神祝祷：单体盾
        {
          type: 'applybuff',
          timestamp: 9000,
          sourceID: 2,
          targetID: 1,
          abilityGameID: 1001218,
          duration: 20000,
        },
        {
          type: 'removebuff',
          timestamp: 14000,
          sourceID: 2,
          targetID: 1,
          abilityGameID: 1001218,
        },
        // 非队伍来源的 Buff 应该被忽略
        {
          type: 'applybuff',
          timestamp: 9000,
          sourceID: 50,
          targetID: 1,
          abilityGameID: 1001873,
          duration: 20000,
        },
        // 未知状态（不在状态表中的减速/治疗状态）应该被忽略
        {
          type: 'applybuff',
          timestamp: 9000,
          sourceID: 1,
          targetID: 1,
          abilityGameID: 1999999,
          duration: 20000,
        },
      ],
      debuffs: [
        // 雪仇：Boss 身上的目标减
        {
          type: 'applydebuff',
          timestamp: 9000,
          sourceID: 1,
          targetID: 99,
          abilityGameID: 1001193,
          duration: 20000,
        },
        {
          type: 'removedebuff',
          timestamp: 14000,
          sourceID: 1,
          targetID: 99,
          abilityGameID: 1001193,
        },
      ],
      casts: [
        {
          type: 'cast',
          timestamp: 9000,
          sourceID: 1,
          targetID: 1,
          abilityGameID: 7531,
        },
        {
          type: 'cast',
          timestamp: 9000,
          sourceID: 2,
          targetID: 1,
          abilityGameID: 16536,
        },
        { type: 'cast', timestamp: 8500, sourceID: 1, targetID: 1, abilityGameID: 1 },
        { type: 'cast', timestamp: 8000, sourceID: 99, targetID: 1, abilityGameID: 7531 },
        { type: 'begincast', timestamp: 8000, sourceID: 2, abilityGameID: 188 },
      ],
      damage: [
        {
          type: 'damage',
          timestamp: 10000,
          sourceID: 99,
          targetID: 1,
          abilityGameID: 900001,
          unmitigatedAmount: 1000,
          amount: 900,
          absorbed: 0,
        },
        {
          type: 'damage',
          timestamp: 10000,
          sourceID: 99,
          targetID: 2,
          abilityGameID: 900001,
          unmitigatedAmount: 1000,
          amount: 900,
          absorbed: 0,
        },
        {
          type: 'damage',
          timestamp: 20000,
          sourceID: 99,
          targetID: 1,
          abilityGameID: 900002,
          unmitigatedAmount: 1000,
          amount: 1000,
          absorbed: 0,
        },
        // 自动攻击
        {
          type: 'damage',
          timestamp: 11000,
          sourceID: 99,
          targetID: 1,
          abilityGameID: 900003,
          unmitigatedAmount: 200,
          amount: 200,
        },
        // DoT tick
        {
          type: 'damage',
          timestamp: 12000,
          sourceID: 99,
          targetID: 1,
          abilityGameID: 900001,
          unmitigatedAmount: 50,
          amount: 50,
          tick: true,
        },
        // calculateddamage 不应重复计入
        {
          type: 'calculateddamage',
          timestamp: 13000,
          sourceID: 99,
          targetID: 1,
          abilityGameID: 900001,
          amount: 50,
        },
        // 玩家来源的伤害（反伤 / 误伤）应被排除
        {
          type: 'damage',
          timestamp: 13500,
          sourceID: 2,
          targetID: 1,
          abilityGameID: 900001,
          unmitigatedAmount: 50,
          amount: 50,
        },
      ],
    },
  };
}

test('状态 ID 与伤害类型辅助函数', () => {
  assert.equal(toStatusId(1001193), 1193);
  assert.equal(toStatusId(1193), 1193);
  assert.equal(detectDamageType(1024), 'magical');
  assert.equal(detectDamageType(128), 'physical');
  assert.equal(detectDamageType(0), 'darkness');
  assert.equal(detectDamageType('Spell'), 'darkness');
});

test('analyzeFight：机制聚合、减伤覆盖、自动攻击/DoT 排除与施法过滤', () => {
  const analysis = analyzeFight(makeRaw(), gameData);

  assert.equal(analysis.meta.duration, 30);
  assert.equal(analysis.meta.dateMs, 1000000);
  assert.equal(analysis.party.length, 2);
  assert.equal(analysis.party[0].id, 2);
  assert.equal(analysis.party[0].role, 'healer');
  assert.equal(analysis.party[0].jobName, '白魔法师');
  assert.equal(analysis.party[1].role, 'tank');

  assert.equal(analysis.mechanics.length, 2);

  const first = analysis.mechanics[0];
  assert.equal(first.time, 10);
  assert.equal(first.name, '模拟AOE');
  assert.equal(first.damageType, 'magical');
  assert.equal(first.targetCount, 2);
  assert.equal(first.coveredTargets, 2);
  assert.equal(first.raw, 2000);
  assert.equal(first.actual, 1800);
  assert.ok(first.targets.every((target) => target.covered));

  const firstNames = first.activeMitigations.map((item) => item.name);
  assert.ok(firstNames.includes('雪仇'));
  assert.ok(firstNames.includes('节制'));
  assert.ok(firstNames.includes('铁壁'));
  assert.ok(firstNames.includes('神祝祷'));

  const temperance = first.activeMitigations.find((item) => item.name === '节制');
  assert.equal(temperance.scope, 'ally');
  assert.equal(temperance.targetCount, 2);
  assert.equal(temperance.remaining, 5);

  const reprisal = first.activeMitigations.find((item) => item.name === '雪仇');
  assert.equal(reprisal.scope, 'boss');
  assert.equal(reprisal.kind, 'percent');

  const benison = first.activeMitigations.find((item) => item.name === '神祝祷');
  assert.equal(benison.kind, 'shield');
  assert.deepEqual(benison.targetIds, [1]);

  const second = analysis.mechanics[1];
  assert.equal(second.time, 20);
  assert.equal(second.targetCount, 1);
  assert.equal(second.coveredTargets, 0);
  assert.equal(second.activeMitigations.length, 0);

  // 未知动作、非队伍来源施法、begincast 都被过滤
  assert.equal(analysis.casts.length, 2);
  assert.deepEqual(
    analysis.casts.map((cast) => cast.name).sort(),
    ['铁壁', '节制'].sort()
  );

  // 覆盖条只保留群体 Buff 与 Boss 目标减
  assert.ok(
    analysis.coverageBars.some(
      (bar) => bar.statusId === 1873 && bar.scope === 'party' && bar.targetCount === 2
    )
  );
  assert.ok(analysis.coverageBars.some((bar) => bar.statusId === 1193 && bar.scope === 'boss'));
  assert.ok(!analysis.coverageBars.some((bar) => bar.statusId === 1191));
  assert.ok(!analysis.coverageBars.some((bar) => bar.statusId === 1218));

  assert.equal(analysis.coverageTimeline.maxCount, 2);
  assert.equal(analysis.coverageTimeline.segments[0].start, 9);
  assert.equal(analysis.coverageTimeline.segments[0].end, 14);
  assert.equal(analysis.coverageTimeline.segments[0].count, 2);
  assert.equal(analysis.coverageTimeline.segments[1].start, 14);
  assert.equal(analysis.coverageTimeline.segments[1].end, 15);
  assert.equal(analysis.coverageTimeline.segments[1].count, 1);

  const stats = analysis.stats;
  assert.equal(stats.mechanicCount, 2);
  assert.equal(stats.fullyCovered, 1);
  assert.equal(stats.partial, 0);
  assert.equal(stats.uncovered, 1);
  assert.equal(stats.totalRaw, 3000);
  assert.equal(stats.totalActual, 2800);
  assert.ok(Math.abs(stats.overallReduction - 200 / 3000) < 1e-9);
});

test('同技能伤害按 0.9s 窗口聚合，可用 windowMs 调整', () => {
  const raw = makeRaw();
  raw.events.buffs = [];
  raw.events.debuffs = [];
  raw.events.casts = [];
  raw.events.damage = [
    {
      type: 'damage',
      timestamp: 1000,
      sourceID: 99,
      targetID: 1,
      abilityGameID: 900001,
      unmitigatedAmount: 100,
      amount: 100,
    },
    {
      type: 'damage',
      timestamp: 1400,
      sourceID: 99,
      targetID: 1,
      abilityGameID: 900001,
      unmitigatedAmount: 100,
      amount: 100,
    },
    {
      type: 'damage',
      timestamp: 5000,
      sourceID: 99,
      targetID: 1,
      abilityGameID: 900001,
      unmitigatedAmount: 100,
      amount: 100,
    },
  ];

  const grouped = analyzeFight(raw, gameData);
  assert.equal(grouped.mechanics.length, 2);
  assert.equal(grouped.mechanics[0].targets[0].hits, 2);
  assert.equal(grouped.mechanics[0].raw, 200);
  assert.equal(grouped.mechanics[1].time, 5);

  const split = analyzeFight(raw, gameData, { windowMs: 300 });
  assert.equal(split.mechanics.length, 3);
});

test('战斗等级从 CombatantInfo 取众数，缺失时回退 100 级', () => {
  assert.deepEqual(
    detectFightLevel({
      events: {
        combatantInfo: [
          { type: 'combatantinfo', sourceID: 1, level: 100 },
          { type: 'combatantinfo', sourceID: 2, level: 90 },
          { type: 'combatantinfo', sourceID: 3, level: 90 },
        ],
      },
    }),
    { level: 90, source: 'combatantinfo' }
  );
  assert.deepEqual(detectFightLevel({ events: {} }), {
    level: 100,
    source: 'default',
  });
});

test('90 级战报按等级降低 CD、缩短持续时间并过滤未学习技能', () => {
  const raw = makeRaw();
  raw.events.combatantInfo = [
    { type: 'combatantinfo', timestamp: 0, sourceID: 1, level: 90 },
    { type: 'combatantinfo', timestamp: 0, sourceID: 2, level: 90 },
  ];
  raw.events.casts = [
    { type: 'cast', timestamp: 9000, sourceID: 1, targetID: 1, abilityGameID: 7535 },
    { type: 'cast', timestamp: 9000, sourceID: 2, targetID: 1, abilityGameID: 16542 },
    { type: 'cast', timestamp: 9000, sourceID: 2, targetID: 1, abilityGameID: 37013 },
  ];
  const analysis = analyzeFight(raw, gameData);
  assert.equal(analysis.level, 90);
  assert.equal(analysis.levelSource, 'combatantinfo');

  assert.deepEqual(
    analysis.casts.map((cast) => cast.abilityId).sort((a, b) => a - b),
    [7535, 16542]
  );
  assert.equal(analysis.gameData.actionsById.get(16542).cooldown, 90);
  assert.equal(analysis.gameData.actionsById.get(7535).duration, 10);
  assert.equal(analysis.gameData.statusesById.get(1934).physical, 0.9);
});

test('战报阶段按 phaseTransitions 还原、钳到零点并合并 1 秒内切换', () => {
  const raw = {
    report: {
      phases: [
        {
          encounterID: 0,
          phases: [
            { id: 1, name: 'P1: A', isIntermission: false },
            { id: 2, name: 'P2: B', isIntermission: false },
            { id: 3, name: 'P3: C', isIntermission: true },
          ],
        },
      ],
    },
    fight: {
      startTime: 0,
      encounterID: 0,
      phaseTransitions: [
        { id: 1, startTime: -1000 },
        { id: 2, startTime: 10000 },
        { id: 3, startTime: 10400 },
        { id: 4, startTime: 20000 },
      ],
    },
  };
  const phases = buildFightPhases(raw, 30);
  assert.deepEqual(
    phases.map((phase) => [phase.id, phase.name, phase.time]),
    [
      [1, 'P1: A', 0],
      [3, 'P3: C', 10.4],
      [4, 'P4', 20],
    ]
  );
  assert.equal(phases[1].isIntermission, true);
});

test('伤害事件保留目标生命与护盾快照，并按多段首尾汇总', () => {
  const raw = makeRaw();
  raw.events.buffs = [];
  raw.events.debuffs = [];
  raw.events.casts = [];
  raw.events.enemyCasts = [];
  raw.events.damage = [
    {
      type: 'damage',
      timestamp: 10000,
      sourceID: 99,
      targetID: 1,
      abilityGameID: 900001,
      amount: 300,
      unmitigatedAmount: 1000,
      absorbed: 200,
      multiplier: 0.5,
      targetResources: { hitPoints: 50000, maxHitPoints: 200000, absorb: 10 },
    },
    {
      type: 'damage',
      timestamp: 10500,
      sourceID: 99,
      targetID: 1,
      abilityGameID: 900001,
      amount: 100,
      unmitigatedAmount: 500,
      absorbed: 200,
      multiplier: 0.4,
      targetResources: { hitPoints: 49700, maxHitPoints: 200000, absorb: 9.9 },
    },
  ];

  const analysis = analyzeFight(raw, gameData);
  const mechanic = analysis.mechanics.find((item) => item.abilityId === 900001);
  assert.ok(mechanic);
  assert.equal(mechanic.targets[0].hits, 2);
  assert.equal(mechanic.targets[0].hitPointsBefore, 50300);
  assert.equal(mechanic.targets[0].hitPointsAfter, 49700);
  assert.equal(mechanic.targets[0].maxHitPoints, 200000);
  assert.equal(mechanic.targets[0].shieldBefore, 20200);
  assert.equal(mechanic.targets[0].shieldAfter, 19800);
  assert.equal(mechanic.targets[0].resourceKnown, true);
});

test('缺失资源快照时血量与盾量保持未知，绝对盾量也能读取', () => {
  const raw = makeRaw();
  raw.events.buffs = [];
  raw.events.debuffs = [];
  raw.events.casts = [];
  raw.events.enemyCasts = [];
  raw.events.damage = [
    {
      type: 'damage',
      timestamp: 10000,
      sourceID: 99,
      targetID: 1,
      abilityGameID: 900001,
      amount: 1000,
      unmitigatedAmount: 1000,
      absorbed: 0,
    },
    {
      type: 'damage',
      timestamp: 10400,
      sourceID: 99,
      targetID: 2,
      abilityGameID: 900001,
      amount: 1000,
      unmitigatedAmount: 1000,
      absorbed: 500,
      targetResources: { hitPoints: 80000, maxHitPoints: 200000, absorb: 12000 },
    },
  ];

  const analysis = analyzeFight(raw, gameData);
  const mechanic = analysis.mechanics.find((item) => item.abilityId === 900001);
  const [unknownTarget, knownTarget] = mechanic.targets;
  assert.equal(unknownTarget.hitPointsBefore, undefined);
  assert.equal(unknownTarget.shieldBefore, undefined);
  assert.equal(unknownTarget.resourceKnown, undefined);
  assert.equal(knownTarget.hitPointsBefore, 81000);
  assert.equal(knownTarget.hitPointsAfter, 80000);
  assert.equal(knownTarget.shieldBefore, 12500);
  assert.equal(knownTarget.shieldAfter, 12000);
});

test('兼容比例盾量与顶层资源快照格式', () => {
  const make = (resource) => {
    const raw = makeRaw();
    raw.events.buffs = [];
    raw.events.debuffs = [];
    raw.events.casts = [];
    raw.events.enemyCasts = [];
    raw.events.damage = [
      {
        type: 'damage',
        timestamp: 10000,
        sourceID: 99,
        targetID: 1,
        abilityGameID: 900001,
        amount: 1000,
        unmitigatedAmount: 1000,
        absorbed: 500,
        ...resource,
      },
    ];
    return analyzeFight(raw, gameData).mechanics[0].targets[0];
  };

  const ratio = make({
    targetResources: { hitPoints: 50000, maxHitPoints: 200000, absorb: 0.1 },
  });
  assert.equal(ratio.shieldAfter, 20000);
  assert.equal(ratio.shieldBefore, 20500);

  const topLevel = make({
    resourceActor: 2,
    hitPoints: 50000,
    maxHitPoints: 200000,
    absorb: 10,
  });
  assert.equal(topLevel.shieldAfter, 20000);
  assert.equal(topLevel.shieldBefore, 20500);
  assert.equal(topLevel.hitPointsBefore, 51000);
});

test('Boss 读条：成对 begincast/cast 生成起止点，忽略瞬发、中断与过期读条', () => {
  const raw = makeRaw();
  raw.events.enemyCasts = [
    { type: 'begincast', timestamp: 14000, sourceID: 99, abilityGameID: 900001, duration: 4000 },
    { type: 'cast', timestamp: 18000, sourceID: 99, abilityGameID: 900001 },
    // 只有 cast、没有读条开始：瞬发技能
    { type: 'cast', timestamp: 20000, sourceID: 99, abilityGameID: 900002 },
    // 中断的读条 + 之后同技能的瞬发 cast：不能误配
    { type: 'begincast', timestamp: 25000, sourceID: 99, abilityGameID: 900002, duration: 3000 },
    { type: 'begincast', timestamp: 31000, sourceID: 99, abilityGameID: 900002, duration: 1000 },
    { type: 'cast', timestamp: 40000, sourceID: 99, abilityGameID: 900002 },
    // 玩家源的 begincast/cast 不属于 Boss 读条
    { type: 'begincast', timestamp: 5000, sourceID: 1, abilityGameID: 900001, duration: 3000 },
    { type: 'cast', timestamp: 8000, sourceID: 1, abilityGameID: 900001 },
  ];

  const analysis = analyzeFight(raw, gameData);
  assert.equal(analysis.bossCasts.length, 1);
  assert.equal(analysis.bossCasts[0].name, '模拟AOE');
  assert.equal(analysis.bossCasts[0].start, 14);
  assert.equal(analysis.bossCasts[0].end, 18);
  assert.equal(analysis.bossCasts[0].sourceId, 99);
  // 本 fixture 的伤害在 10s，读条在 14–18s，不应错误关联；类型回退到技能元数据。
  assert.equal(analysis.bossCasts[0].mechanicIndex, null);
  assert.equal(analysis.bossCasts[0].damageType, 'magical');
});

test('内置演示战报的关键结果稳定', () => {
  const raw = buildDemoRaw(gameData);
  const analysis = analyzeFight(raw, gameData);

  assert.equal(analysis.level, 100);
  assert.equal(analysis.levelSource, 'combatantinfo');
  assert.equal(analysis.mechanics.length, 12);
  assert.equal(analysis.stats.fullyCovered, 10);
  assert.equal(analysis.stats.partial, 1);
  assert.equal(analysis.stats.uncovered, 1);
  assert.equal(analysis.stats.gapCount, 2);
  assert.deepEqual(
    analysis.phases.map((phase) => [phase.name, phase.time]),
    [
      ['P1: 起手', 0],
      ['P2: 中场', 160],
      ['P3: 终盘', 305],
    ]
  );
  assert.ok(
    analysis.mechanics[0].targets.every(
      (target) =>
        Number.isFinite(target.hitPointsBefore) &&
        Number.isFinite(target.hitPointsAfter) &&
        Number.isFinite(target.shieldBefore) &&
        Number.isFinite(target.shieldAfter)
    )
  );

  assert.equal(analysis.mechanics[4].time, 140);
  assert.equal(analysis.mechanics[4].coveredTargets, 0);
  assert.equal(analysis.mechanics[5].time, 175);
  assert.equal(analysis.mechanics[5].targetCount, 2);
  assert.equal(analysis.mechanics[5].coveredTargets, 1);

  assert.ok(analysis.casts.length >= 50);
  assert.equal(analysis.bossCasts.length, 12);
  assert.equal(analysis.bossCasts[0].start, 14);
  assert.equal(analysis.bossCasts[0].end, 18);
  assert.equal(analysis.bossCasts[0].mechanicIndex, 0);
  assert.equal(analysis.bossCasts[0].damageType, 'magical');
  assert.ok(
    analysis.bossCasts.every((cast) => Number.isInteger(cast.mechanicIndex))
  );
  assert.ok(analysis.coverageBars.length > 0);
  assert.ok(analysis.coverageTimeline.maxCount >= 5);
  assert.equal(analysis.party[0].job, 'SCH');
});
