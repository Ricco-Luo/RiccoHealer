/* =========================================================
   内置演示战报（虚构数据）
   用真实的技能/状态 ID 和当前版本数值，模拟一场 7 分钟战斗。
   伤害数值由当时的活跃状态反推，保证“覆盖”与“实际减伤”自洽。
   ========================================================= */

import {
  buildStatusIntervals,
  getActiveStatuses,
  indexIntervalsByTarget,
} from './analyze.js';

const BOSS_ID = 9000;
const FIGHT_DURATION = 420;
const FIGHT_START_MS = 0;
const DEMO_EPOCH = Date.UTC(2026, 11, 27, 12, 0, 0);
const STATUS_OFFSET = 1_000_000;
const SHIELD_ABSORB_PER_STATUS = 2500;

const PARTY = [
  { id: 1, name: 'Sora', subType: 'Scholar', job: 'SCH' },
  { id: 2, name: 'Yuki', subType: 'WhiteMage', job: 'WHM' },
  { id: 3, name: 'Ricco', subType: 'Paladin', job: 'PLD' },
  { id: 4, name: 'Mira', subType: 'Warrior', job: 'WAR' },
  { id: 5, name: 'Kaze', subType: 'Monk', job: 'MNK' },
  { id: 6, name: 'Aria', subType: 'Bard', job: 'BRD' },
  { id: 7, name: 'Nox', subType: 'BlackMage', job: 'BLM' },
  { id: 8, name: 'Pigment', subType: 'Pictomancer', job: 'PCT' },
];

const ALL = PARTY.map((member) => member.id);
const SORA = 1;
const YUKI = 2;
const RICCO = 3;
const MIRA = 4;
const KAZE = 5;
const ARIA = 6;
const NOX = 7;
const PIGMENT = 8;

// 当前版本（100 级）常用减伤/护盾技能。duration 单位为秒。
const SKILLS = {
  temperance: { actionId: 16536, statusId: 1873, duration: 20 }, // 节制
  plenary: { actionId: 7433, statusId: 1219, duration: 10 }, // 全大赦（告解）
  soil: { actionId: 188, statusId: 299, duration: 15 }, // 野战治疗阵
  expedient: { actionId: 25868, statusId: 2711, duration: 20 }, // 疾风怒涛之计（怒涛之计）
  fey: { actionId: 16538, statusId: 317, duration: 20 }, // 异想的幻光
  succor: { actionId: 37013, statusId: 297, duration: 30 }, // 意气轩昂之策（鼓舞）
  adlo: { actionId: 185, statusId: 297, duration: 30 }, // 鼓舞激励之策（鼓舞）
  benison: { actionId: 7432, statusId: 1218, duration: 15 }, // 神祝祷
  veil: { actionId: 3540, statusId: 1362, duration: 30 }, // 圣光幕帘
  pctShield: { actionId: 34686, statusId: 3687, duration: 10 }, // 油性坦培拉涂层
  passage: { actionId: 7385, statusId: 1176, duration: 18 }, // 武装戍卫（武装）；需要持续引导
  rampart: { actionId: 7531, statusId: 1191, duration: 20 }, // 铁壁
  sheltron: { actionId: 25746, statusId: 2674, duration: 8 }, // 圣盾阵
  reprisal: { actionId: 7535, statusId: 1193, duration: 15 }, // 雪仇
  feint: { actionId: 7549, statusId: 1195, duration: 15 }, // 牵制
  addle: { actionId: 7560, statusId: 1203, duration: 15 }, // 昏乱
  troubadour: { actionId: 7405, statusId: 1934, duration: 15 }, // 行吟
  tactician: { actionId: 16889, statusId: 1951, duration: 15 }, // 策动
  damnation: { actionId: 36923, statusId: 3832, duration: 15 }, // 戮罪
};

// Boss 读条（时间为秒）：读条开始 → 读条结束 / 伤害生效点
const BOSS_CASTS = [
  { id: 900001, start: 14, end: 18 },
  { id: 900002, start: 45, end: 48 },
  { id: 900003, start: 76, end: 82 },
  { id: 900004, start: 103.6, end: 110 },
  { id: 900005, start: 137, end: 140 },
  { id: 900006, start: 171, end: 175 },
  { id: 900007, start: 198, end: 205 },
  { id: 900008, start: 232, end: 240 },
  { id: 900009, start: 265, end: 270 },
  { id: 900010, start: 292, end: 300 },
  { id: 900011, start: 342, end: 350 },
  { id: 900012, start: 377, end: 385 },
];

// 伤害机制（时间为秒）
const MECHANICS = [
  { id: 900001, name: '开场冲击', type: 1024, time: 18, targets: ALL, raw: 52000 },
  { id: 900002, name: '双坦死刑', type: 128, time: 48, targets: [RICCO, MIRA], raw: 180000 },
  { id: 900003, name: '全屏冲击', type: 1024, time: 82, targets: ALL, raw: 65000 },
  {
    id: 900004,
    name: '二连全域冲击',
    type: 1024,
    time: 110,
    targets: ALL,
    raw: 32000,
    hitOffsetsMs: [0, 400],
  },
  { id: 900005, name: '散开冲击', type: 1024, time: 140, targets: ALL, raw: 60000 },
  { id: 900006, name: '双坦死刑·二', type: 128, time: 175, targets: [RICCO, MIRA], raw: 170000 },
  { id: 900007, name: '全屏冲击·二', type: 1024, time: 205, targets: ALL, raw: 68000 },
  { id: 900008, name: '全屏冲击·三', type: 1024, time: 240, targets: ALL, raw: 62000 },
  {
    id: 900009,
    name: '分摊伤害',
    type: 1024,
    time: 270,
    targets: [RICCO, MIRA, YUKI, SORA],
    raw: 90000,
  },
  { id: 900010, name: '全屏冲击·四', type: 1024, time: 300, targets: ALL, raw: 72000 },
  { id: 900011, name: '全屏冲击·五', type: 1024, time: 350, targets: ALL, raw: 60000 },
  { id: 900012, name: '终盘冲击', type: 1024, time: 385, targets: ALL, raw: 75000 },
];

/**
 * @param {object} gameData
 * @returns {object} 与 FF Logs 拉取结果结构一致的 raw fight
 */
export function buildDemoRaw(gameData) {
  const casts = [];
  const enemyCasts = [];
  const buffs = [];
  const debuffs = [];
  const healing = [];
  const EOS_ID = 9101;
  const combatantInfo = PARTY.map((member) => ({
    type: 'combatantinfo',
    timestamp: 0,
    sourceID: member.id,
    level: 100,
  }));

  const addBuff = (skillKey, sourceId, time, targets) => {
    const skill = SKILLS[skillKey];
    castEvent(sourceId, time, skill.actionId, targets[0] ?? sourceId);
    for (const targetId of targets) {
      applyAndRemoveBuff(sourceId, targetId, skill, time);
    }
  };

  const addSelfBuff = (skillKey, sourceId, time) => {
    addBuff(skillKey, sourceId, time, [sourceId]);
  };

  const addBossDebuff = (skillKey, sourceId, time) => {
    const skill = SKILLS[skillKey];
    castEvent(sourceId, time, skill.actionId, BOSS_ID);
    const startMs = Math.round(time * 1000);
    const endMs = Math.round((time + skill.duration) * 1000);
    const abilityGameID = STATUS_OFFSET + skill.statusId;
    debuffs.push({
      type: 'applydebuff',
      timestamp: startMs,
      sourceID: sourceId,
      targetID: BOSS_ID,
      abilityGameID,
      duration: skill.duration * 1000,
    });
    debuffs.push({
      type: 'removedebuff',
      timestamp: endMs,
      sourceID: sourceId,
      targetID: BOSS_ID,
      abilityGameID,
    });
  };

  const castEvent = (sourceId, time, actionId, targetId) => {
    casts.push({
      type: 'cast',
      timestamp: Math.round(time * 1000),
      sourceID: sourceId,
      targetID: targetId,
      abilityGameID: actionId,
    });
  };

  const applyAndRemoveBuff = (sourceId, targetId, skill, time) => {
    const startMs = Math.round(time * 1000);
    const endMs = Math.round((time + skill.duration) * 1000);
    const abilityGameID = STATUS_OFFSET + skill.statusId;
    buffs.push({
      type: 'applybuff',
      timestamp: startMs,
      sourceID: sourceId,
      targetID: targetId,
      abilityGameID,
      duration: skill.duration * 1000,
    });
    buffs.push({
      type: 'removebuff',
      timestamp: endMs,
      sourceID: sourceId,
      targetID: targetId,
      abilityGameID,
    });
  };

  for (const cast of BOSS_CASTS) {
    enemyCasts.push({
      type: 'begincast',
      timestamp: Math.round(cast.start * 1000),
      sourceID: BOSS_ID,
      targetID: 0,
      abilityGameID: cast.id,
      duration: Math.round((cast.end - cast.start) * 1000),
    });
    enemyCasts.push({
      type: 'cast',
      timestamp: Math.round(cast.end * 1000),
      sourceID: BOSS_ID,
      targetID: 0,
      abilityGameID: cast.id,
    });
  }

  /* ---------- 白魔法师 Yuki ---------- */
  addBuff('temperance', YUKI, 8, ALL);
  addBuff('temperance', YUKI, 200, ALL);
  addBuff('temperance', YUKI, 350, ALL);
  addBuff('plenary', YUKI, 298, ALL);
  addBuff('plenary', YUKI, 384, ALL);
  addBuff('benison', YUKI, 40, [RICCO]);
  addBuff('benison', YUKI, 165, [RICCO]);

  /* ---------- 学者 Sora ---------- */
  addBuff('soil', SORA, 12, ALL);
  addBuff('soil', SORA, 70, ALL);
  addBuff('soil', SORA, 105, ALL);
  addBuff('soil', SORA, 232, ALL);
  addBuff('soil', SORA, 262, ALL);
  addBuff('soil', SORA, 295, ALL);
  addBuff('soil', SORA, 380, ALL);

  addBuff('expedient', SORA, 70, ALL);
  addBuff('expedient', SORA, 195, ALL);
  addBuff('expedient', SORA, 345, ALL);

  addBuff('fey', SORA, 70, ALL);
  addBuff('fey', SORA, 192, ALL);
  addBuff('fey', SORA, 342, ALL);

  addBuff('succor', SORA, 76, ALL);
  addBuff('succor', SORA, 203, ALL);
  addBuff('succor', SORA, 267, ALL);
  addBuff('succor', SORA, 297, ALL);
  addBuff('succor', SORA, 382, ALL);

  addBuff('adlo', SORA, 42, [MIRA]);

  /* ---------- 骑士 Ricco ---------- */
  addBossDebuff('reprisal', RICCO, 42);
  addBossDebuff('reprisal', RICCO, 104);
  addBossDebuff('reprisal', RICCO, 265);
  addBossDebuff('reprisal', RICCO, 345);
  addSelfBuff('rampart', RICCO, 40);
  addSelfBuff('rampart', RICCO, 165);
  addSelfBuff('sheltron', RICCO, 46);
  addSelfBuff('sheltron', RICCO, 172);
  addBuff('passage', RICCO, 108, ALL);
  addBuff('veil', RICCO, 238, ALL);

  /* ---------- 战士 Mira ---------- */
  addBossDebuff('reprisal', MIRA, 10);
  addBossDebuff('reprisal', MIRA, 72);
  addBossDebuff('reprisal', MIRA, 232);
  addBossDebuff('reprisal', MIRA, 295);
  addBossDebuff('reprisal', MIRA, 378);
  addSelfBuff('damnation', MIRA, 44);

  /* ---------- 武僧 Kaze ---------- */
  addBossDebuff('feint', KAZE, 44);
  addBossDebuff('feint', KAZE, 236);
  addBossDebuff('feint', KAZE, 382);

  /* ---------- 吟游诗人 Aria ---------- */
  addBuff('troubadour', ARIA, 72, ALL);
  addBuff('troubadour', ARIA, 198, ALL);
  addBuff('troubadour', ARIA, 348, ALL);
  addBuff('tactician', ARIA, 236, ALL);

  /* ---------- 黑魔法师 Nox ---------- */
  addBossDebuff('addle', NOX, 236);
  addBossDebuff('addle', NOX, 380);

  /* ---------- 绘灵法师 Pigment ---------- */
  addBuff('pctShield', PIGMENT, 108, ALL);
  addBuff('pctShield', PIGMENT, 232, ALL);
  addBuff('pctShield', PIGMENT, 348, ALL);

  /* ---------- 职业资源示例（只驱动玩家名行的资源模拟，不进入减伤时间轴） ---------- */
  for (const time of [2, 62, 122, 182, 242, 302, 362]) {
    castEvent(SORA, time, 166, SORA); // 以太超流
  }
  for (const time of [4, 30, 90, 150, 210, 270, 330, 390]) {
    castEvent(SORA, time, 167, BOSS_ID); // 能量吸收（消耗一层并对异想以太 +10）
  }
  castEvent(EOS_ID, 100, 7438, RICCO); // 异想联结
  for (const time of [100, 101, 102]) {
    healing.push({
      type: 'heal',
      timestamp: time * 1000,
      sourceID: EOS_ID,
      targetID: RICCO,
      abilityGameID: STATUS_OFFSET + 1223,
      amount: 12000,
    });
  }
  for (let time = 5; time < FIGHT_DURATION; time += 5) {
    castEvent(RICCO, time, 7, BOSS_ID); // 骑士普通攻击，每击 +5 忠义值
  }
  castEvent(MIRA, 10, 31, BOSS_ID); // 重劈（连击起手）
  castEvent(MIRA, 12, 37, BOSS_ID); // 凶残裂：连击 +10 兽魂
  castEvent(MIRA, 14, 42, BOSS_ID); // 暴风斩：连击 +20 兽魂
  castEvent(MIRA, 18, 52, MIRA); // 战嚎：+50 兽魂
  castEvent(MIRA, 21, 3549, BOSS_ID); // 裂石飞环：-50 兽魂
  castEvent(MIRA, 70, 52, MIRA); // 战嚎
  castEvent(MIRA, 72, 3549, BOSS_ID); // 裂石飞环

  castEvent(YUKI, 10, 16535, BOSS_ID); // 苦难之心：消耗 3 层血百合
  castEvent(YUKI, 20, 16531, RICCO); // 安慰之心：治疗百合 -1，血百合 +1
  castEvent(YUKI, 60, 16534, YUKI); // 狂喜之心
  castEvent(YUKI, 100, 16531, RICCO); // 安慰之心
  castEvent(YUKI, 130, 16535, BOSS_ID); // 苦难之心

  const actors = [
    ...PARTY.map((member) => ({
      id: member.id,
      name: member.name,
      type: 'Player',
      subType: member.subType,
      server: '演示',
    })),
    { id: BOSS_ID, name: '演练目标', type: 'NPC', subType: '', server: '' },
    { id: EOS_ID, name: 'Eos', type: 'Pet', subType: '', server: '演示', petOwner: SORA },
  ];

  const abilities = MECHANICS.map((mechanic) => ({
    gameID: mechanic.id,
    name: mechanic.name,
    icon: '',
    type: mechanic.type,
  }));

  const raw = {
    demo: true,
    report: {
      code: 'DEMO',
      title: 'RiccoHealer 演示战报（虚构数据）',
      startTime: DEMO_EPOCH,
      endTime: DEMO_EPOCH + FIGHT_DURATION * 1000,
      phases: [
        {
          encounterID: 0,
          phases: [
            { id: 1, name: 'P1: 起手', isIntermission: false },
            { id: 2, name: 'P2: 中场', isIntermission: false },
            { id: 3, name: 'P3: 终盘', isIntermission: false },
          ],
        },
      ],
    },
    fight: {
      id: 1,
      name: '演练：零式共斗（示例）',
      difficulty: 5,
      kill: true,
      startTime: FIGHT_START_MS,
      endTime: FIGHT_DURATION * 1000,
      encounterID: 0,
      phaseTransitions: [
        { id: 1, startTime: 0 },
        { id: 2, startTime: 160_000 },
        { id: 3, startTime: 305_000 },
      ],
    },
    actors,
    abilities,
    events: {
      casts,
      enemyCasts,
      buffs,
      debuffs,
      healing,
      combatantInfo,
      damage: [],
    },
  };

  // 用与复盘完全相同的状态逻辑反推伤害，保证演示数据前后一致
  const partyIds = new Set(PARTY.map((member) => member.id));
  const intervals = buildStatusIntervals(raw, gameData, partyIds);
  const intervalIndex = indexIntervalsByTarget(intervals);
  const damage = [];
  const maxHpByPlayer = new Map(
    PARTY.map((member) => {
      const role = gameData.jobs[member.job]?.role;
      const maxHp = role === 'tank' ? 270000 : role === 'healer' ? 210000 : 195000;
      return [member.id, maxHp];
    })
  );

  for (const mechanic of MECHANICS) {
    const mechanicIndex = MECHANICS.indexOf(mechanic);
    const damageType = mechanic.type === 128 ? 'physical' : 'magical';
    const offsets = mechanic.hitOffsetsMs || [0];

    for (const targetId of mechanic.targets) {
      const active = getActiveStatuses(
        intervalIndex,
        partyIds,
        {
          time: mechanic.time,
          targetId,
          sourceId: BOSS_ID,
        },
        damageType
      );
      let multiplier = 1;
      let shieldCount = 0;
      for (const status of active) {
        if (status.meta.kind === 'percent') {
          multiplier *= Number(status.meta[damageType]) || 1;
        } else if (status.meta.kind === 'shield') {
          shieldCount += 1;
        }
      }
      multiplier = Math.max(0, Math.min(1, multiplier));

      const maxHp = maxHpByPlayer.get(targetId) || 200000;
      const preHpFactor = 0.75 + ((mechanicIndex * 7 + targetId * 11) % 20) / 100;
      let currentHp = Math.round(maxHp * preHpFactor);
      let remainingShield = shieldCount * SHIELD_ABSORB_PER_STATUS;

      for (const offset of offsets) {
        const mitigated = Math.round(mechanic.raw * multiplier);
        const absorbed = Math.min(mitigated, remainingShield);
        remainingShield -= absorbed;
        const amount = Math.max(0, mitigated - absorbed);
        currentHp = Math.max(0, currentHp - amount);
        damage.push({
          type: 'damage',
          timestamp: Math.round(mechanic.time * 1000) + offset,
          sourceID: BOSS_ID,
          targetID: targetId,
          abilityGameID: mechanic.id,
          unmitigatedAmount: mechanic.raw,
          amount,
          absorbed,
          multiplier,
          targetResources: {
            hitPoints: currentHp,
            maxHitPoints: maxHp,
            absorb: Number(((remainingShield / maxHp) * 100).toFixed(3)),
          },
        });
      }
    }
  }

  raw.events.damage = damage;
  raw.events.casts = casts;
  raw.events.enemyCasts = enemyCasts;
  raw.events.buffs = buffs;
  raw.events.debuffs = debuffs;

  return raw;
}
