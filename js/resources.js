/* =========================================================
   玩家职业资源模拟
   - FF Logs 的量谱事件只记录上传者，队友量谱需要从施法 / 状态事件推导
   - 当前覆盖：学者（以太超流 / 异想以太）、白魔（治疗百合 / 血百合）、
     占星（三张卡 + 王冠）、贤者（蛇胆），以及骑士（忠义值）、
     战士（兽魂）、暗黑骑士（暗血）、绝枪战士（弹药）
   - 其他职业后续继续补充；未知职业返回空资源
   ========================================================= */

export const STATUS_OFFSET = 1_000_000;

const AUTO_ATTACK_ID = 7;
const COMBO_WINDOW_SECONDS = 30;
const PATCH_7_1_START_MS = 1_731_369_600_000;
const PATCH_7_4_START_MS = 1_765_872_000_000;

const SCH = {
  aetherflow: 166,
  dissipation: 3587,
  recitation: 16542,
  lustrate: 189,
  excogitation: 7434,
  indomitability: 3583,
  sacredSoil: 188,
  energyDrain: 167,
  feyUnion: 7438,
  recitationStatus: 1896,
  dissipationStatus: 791,
  feyUnionStatuses: [1222, 1223],
  recitationConsumers: new Set([7434, 3583]),
  generators: new Set([166, 3587]),
  consumers: new Set([189, 7434, 3583, 188, 167]),
};

const PLD = {
  oathGenerators: new Set([AUTO_ATTACK_ID]),
  oathSpenders: new Set([3542, 7382, 27, 25746]),
};

const WHM = {
  solace: 16531,
  rapture: 16534,
  misery: 16535,
  lilySpenders: new Set([16531, 16534]),
  lilyInterval: 20,
};

const SGE = {
  addersgallSpenders: new Set([24296, 24299, 24298, 24303]),
  rhizomata: 24309,
  interval: 20,
};

const WAR = {
  combo: new Map([
    [31, { start: true }],
    [37, { from: 31 }],
    [42, { from: 37, end: true }],
    [45, { from: 37, end: true }],
    [41, { start: true }],
    [16462, { from: 41, end: true }],
  ]),
  gains: new Map([
    [37, 10],
    [42, 20],
    [45, 10],
    [16462, 20],
  ]),
  infuriate: 52,
  spenders: new Set([3549, 3550, 16463, 16465]),
  innerReleaseStatus: 1177,
  max: 100,
};

const DRK = {
  combo: new Map([
    [3617, { start: true }],
    [3623, { from: 3617 }],
    [3632, { from: 3623, end: true }],
    [3621, { start: true }],
    [16468, { from: 3621, end: true }],
  ]),
  gains: new Map([
    [3632, 20],
    [16468, 20],
  ]),
  spenders: new Set([7391, 7392]),
  bloodWeaponStatus: 742,
  deliriumStatus: 3836,
  onGcd: new Set([
    3617, 3623, 3621, 3624, 3632, 16468, 7392, 7391, 36928, 36929, 36930,
    36931, 36932,
  ]),
  max: 100,
};

const GNB = {
  combo: new Map([
    [16137, { start: true }],
    [16139, { from: 16137 }],
    [16145, { from: 16139, end: true }],
    [16141, { start: true }],
    [16149, { from: 16141, end: true }],
  ]),
  gains: new Map([
    [16145, 1],
    [16149, 1],
  ]),
  spenders: new Map([
    [16162, 1],
    [16163, 1],
    [16146, 1],
  ]),
  doubleDown: 25760,
  bloodfest: 16164,
  bloodfestStatus: 5051,
  max: 3,
  bloodfestMax: 6,
};

const AST_CARDS = new Map([
  [913, { name: '太阳神之衡（抽卡）', short: '太阳神之衡', icon: 213229 }],
  [914, { name: '世界树之干（抽卡）', short: '世界树之干', icon: 213230 }],
  [915, { name: '放浪神之箭（抽卡）', short: '放浪神之箭', icon: 213231 }],
  [916, { name: '战争神之枪（抽卡）', short: '战争神之枪', icon: 213232 }],
  [917, { name: '河流神之瓶（抽卡）', short: '河流神之瓶', icon: 213233 }],
  [918, { name: '建筑神之塔（抽卡）', short: '建筑神之塔', icon: 213234 }],
  [2054, { name: '王冠之领主（抽卡）', short: '王冠之领主', icon: 213256 }],
  [2055, { name: '王冠之贵妇（抽卡）', short: '王冠之贵妇', icon: 213257 }],
]);

const AST_DRAW = {
  astral: 37017,
  umbral: 37018,
};

const AST_CARD_ACTIONS = new Map([
  [37023, { slot: 'slot1', set: 'astral' }],
  [37026, { slot: 'slot1', set: 'umbral' }],
  [37024, { slot: 'slot2', set: 'astral' }],
  [37027, { slot: 'slot2', set: 'umbral' }],
  [37025, { slot: 'slot3', set: 'astral' }],
  [37028, { slot: 'slot3', set: 'umbral' }],
]);

const AST_CROWN_ACTIONS = new Map([
  [7444, { slot: 'crown', set: 'astral' }],
  [7445, { slot: 'crown', set: 'umbral' }],
]);

const AST_CARD_SETS = {
  astral: {
    slot1: 913,
    slot2: 915,
    slot3: 918,
    crown: 2054,
  },
  umbral: {
    slot1: 916,
    slot2: 914,
    slot3: 917,
    crown: 2055,
  },
};

function buffStatusId(event) {
  const id = Number(event.abilityGameID);
  if (!Number.isFinite(id)) return null;
  return id > STATUS_OFFSET ? id - STATUS_OFFSET : id;
}

function fightTime(raw, timestamp) {
  return ((Number(timestamp) || 0) - (Number(raw.fight?.startTime) || 0)) / 1000;
}

function sortedEvents(events) {
  return [...(events || [])].sort(
    (a, b) => (Number(a.timestamp) || 0) - (Number(b.timestamp) || 0)
  );
}

function makePoints(initialValue, changes) {
  const points = [{ time: 0, value: initialValue }];
  const sorted = [...changes].sort((a, b) => a.time - b.time);
  for (const change of sorted) {
    const last = points[points.length - 1];
    if (change.time <= 0) {
      points[0].value = change.value;
      continue;
    }
    if (last.time === change.time) {
      last.value = change.value;
      continue;
    }
    points.push({ time: change.time, value: change.value });
  }
  return points;
}

function valueAt(points, time) {
  if (!points?.length) return null;
  let low = 0;
  let high = points.length - 1;
  let result = points[0];
  while (low <= high) {
    const mid = (low + high) >> 1;
    const point = points[mid];
    if (point.time <= time + 1e-6) {
      result = point;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }
  return result.value;
}

/**
 * 从 Buff 事件中找出指定状态的活动区间。
 * 返回 statusId -> [{ targetId, start, end }]。
 */
function buildBuffIntervals(raw, statusIds) {
  const wanted = new Set(
    [...statusIds].map(Number).filter((id) => Number.isFinite(id))
  );
  if (!wanted.size) return new Map();
  const duration = Math.max(
    1,
    ((Number(raw.fight?.endTime) || 0) - (Number(raw.fight?.startTime) || 0)) /
      1000 +
      1
  );
  const open = new Map();
  const result = new Map();

  const close = (key, end) => {
    const interval = open.get(key);
    if (!interval) return;
    open.delete(key);
    if (end > interval.start) {
      let list = result.get(interval.statusId);
      if (!list) {
        list = [];
        result.set(interval.statusId, list);
      }
      list.push({ ...interval, end });
    }
  };

  for (const event of sortedEvents(raw.events?.buffs)) {
    const statusId = buffStatusId(event);
    if (!wanted.has(statusId)) continue;
    const targetId = Number(event.targetID);
    const key = `${statusId}:${targetId}`;
    const time = fightTime(raw, event.timestamp);
    const type = String(event.type || '');
    if (type === 'applybuff' || type === 'applybuffstack') {
      if (!open.has(key)) {
        open.set(key, { statusId, targetId, start: time });
      }
    } else if (type === 'refreshbuff') {
      if (!open.has(key)) {
        open.set(key, { statusId, targetId, start: time });
      }
    } else if (type === 'removebuffstack') {
      // FF Logs 会把层数减少回报为 removebuffstack；状态本身仍然存在。
      // 对资源判定来说，把它当作 apply 事件而不是 remove 事件。
      if (!open.has(key)) {
        open.set(key, { statusId, targetId, start: time });
      }
    } else if (type === 'removebuff') {
      close(key, time);
    }
  }
  for (const [key, interval] of open) {
    close(key, Math.max(duration, Number(interval.start) || 0));
  }
  return result;
}

function isInIntervals(intervals, targetId, time) {
  if (!intervals) return false;
  return intervals.some(
    (interval) =>
      interval.targetId === targetId &&
      interval.start <= time + 1e-6 &&
      interval.end > time + 1e-6
  );
}

function reportStartTime(raw) {
  return Number(raw.report?.startTime) || 0;
}

function isBeforePatch74(raw) {
  const start = reportStartTime(raw);
  return start > 0 && start < PATCH_7_4_START_MS;
}

function clampValue(value, max) {
  return Math.max(0, Math.min(max, value));
}

/**
 * 复刻 xivanalysis 的 combo 链：只跟踪有 combo 定义的 GCD，其他 GCD 不打断连击。
 * 返回值只表示这次施放是否构成了连击；起手式也算成功，但调用方不会给起手式加资源。
 */
function createComboTracker(combo) {
  let lastAction = null;
  let lastTime = -Infinity;

  return (actionId, time) => {
    const entry = combo.get(actionId);
    if (!entry) return false;

    if (entry.start) {
      lastAction = actionId;
      lastTime = time;
      return true;
    }

    const inWindow = time - lastTime <= COMBO_WINDOW_SECONDS + 1e-6;
    const success = inWindow && lastAction === entry.from;
    if (!success) {
      lastAction = null;
      lastTime = time;
      return false;
    }

    if (entry.end) {
      lastAction = null;
    } else {
      lastAction = actionId;
    }
    lastTime = time;
    return true;
  };
}

function recordValue(points, time, value) {
  const last = points[points.length - 1];
  if (last.time === time) {
    last.value = value;
  } else if (last.value !== value) {
    points.push({ time, value });
  }
}

function generateAetherflow(raw, duration) {
  const recitationIntervals = buildBuffIntervals(raw, [SCH.recitationStatus]).get(
    SCH.recitationStatus
  );
  const dissipationIntervals = buildBuffIntervals(raw, [SCH.dissipationStatus]).get(
    SCH.dissipationStatus
  );
  const points = [];
  let current = 0;

  const handOut = (time, amount) => {
    if (time < 0 || time > duration) return;
    const next = Math.max(0, Math.min(3, current + amount));
    if (next !== current || !points.length) {
      current = next;
      points.push({ time, value: current });
    }
  };

  const events = sortedEvents(raw.events?.casts).filter(
    (event) =>
      String(event.type) === 'cast' &&
      (SCH.generators.has(Number(event.abilityGameID)) ||
        SCH.consumers.has(Number(event.abilityGameID)))
  );
  for (const event of events) {
    const id = Number(event.abilityGameID);
    const time = fightTime(raw, event.timestamp);
    if (SCH.generators.has(id)) {
      handOut(time, 3);
    } else if (SCH.consumers.has(id)) {
      const targetId = Number(event.sourceID);
      if (
        SCH.recitationConsumers.has(id) &&
        isInIntervals(recitationIntervals, targetId, time)
      ) {
        continue;
      }
      handOut(time, -1);
    }
  }

  return makePoints(0, points);
}

function generateFaerieGauge(raw, duration) {
  const recitationIntervals = buildBuffIntervals(raw, [SCH.recitationStatus]).get(
    SCH.recitationStatus
  );
  const dissipationIntervals = buildBuffIntervals(raw, [SCH.dissipationStatus]).get(
    SCH.dissipationStatus
  );
  const deltas = [];

  for (const event of sortedEvents(raw.events?.casts)) {
    if (String(event.type) !== 'cast') continue;
    const id = Number(event.abilityGameID);
    if (!SCH.consumers.has(id)) continue;
    const sourceId = Number(event.sourceID);
    const time = fightTime(raw, event.timestamp);
    if (
      SCH.recitationConsumers.has(id) &&
      isInIntervals(recitationIntervals, sourceId, time)
    ) {
      continue;
    }
    if (isInIntervals(dissipationIntervals, sourceId, time)) continue;
    if (time >= 0 && time <= duration) deltas.push({ time, delta: 10 });
  }

  for (const event of sortedEvents(raw.events?.healing)) {
    if (String(event.type) !== 'heal') continue;
    const abilityId = Number(event.abilityGameID);
    const isFeyUnion =
      abilityId === SCH.feyUnion ||
      SCH.feyUnionStatuses.includes(
        abilityId > STATUS_OFFSET ? abilityId - STATUS_OFFSET : abilityId
      );
    if (!isFeyUnion) continue;
    const time = fightTime(raw, event.timestamp);
    if (time >= 0 && time <= duration) deltas.push({ time, delta: -10 });
  }

  deltas.sort((a, b) => a.time - b.time);
  let current = 0;
  const points = [];
  for (const { time, delta } of deltas) {
    const next = Math.max(0, Math.min(100, current + delta));
    if (next !== current || !points.length) {
      current = next;
      points.push({ time, value: current });
    }
  }
  return makePoints(0, points);
}

function generateOath(raw, duration) {
  const points = [];
  let current = 0;
  const change = (time, amount) => {
    if (time < 0 || time > duration) return;
    const next = Math.max(0, Math.min(100, current + amount));
    if (next !== current || !points.length) {
      current = next;
      points.push({ time, value: current });
    }
  };

  for (const event of sortedEvents(raw.events?.casts)) {
    if (String(event.type) !== 'cast') continue;
    const id = Number(event.abilityGameID);
    const time = fightTime(raw, event.timestamp);
    if (PLD.oathGenerators.has(id)) change(time, 5);
    else if (PLD.oathSpenders.has(id)) change(time, -50);
  }
  return makePoints(0, points);
}

function generateWarBeast(raw, playerId, duration) {
  const combo = createComboTracker(WAR.combo);
  const innerRelease = buildBuffIntervals(raw, [WAR.innerReleaseStatus]).get(
    WAR.innerReleaseStatus
  );
  let value = 0;
  const points = [];
  const change = (time, amount) => {
    if (time < 0 || time > duration) return;
    const next = clampValue(value + amount, WAR.max);
    if (next !== value || !points.length) {
      value = next;
      points.push({ time, value });
    }
  };

  for (const event of sortedEvents(raw.events?.casts)) {
    if (String(event.type) !== 'cast') continue;
    const id = Number(event.abilityGameID);
    const time = fightTime(raw, event.timestamp);
    const comboSuccess = combo(id, time);

    if (comboSuccess && WAR.gains.has(id)) {
      change(time, WAR.gains.get(id));
    } else if (id === WAR.infuriate) {
      change(time, 50);
    } else if (
      WAR.spenders.has(id) &&
      !isInIntervals(innerRelease, playerId, time)
    ) {
      change(time, -50);
    }
  }

  return makePoints(0, points);
}

function generateDrkBlood(raw, playerId, duration) {
  const combo = createComboTracker(DRK.combo);
  const bloodWeapon = buildBuffIntervals(raw, [DRK.bloodWeaponStatus]).get(
    DRK.bloodWeaponStatus
  );
  const delirium = buildBuffIntervals(raw, [DRK.deliriumStatus]).get(
    DRK.deliriumStatus
  );
  let value = 0;
  const points = [];
  const change = (time, amount) => {
    if (time < 0 || time > duration) return;
    const next = clampValue(value + amount, DRK.max);
    if (next !== value || !points.length) {
      value = next;
      points.push({ time, value });
    }
  };

  for (const event of sortedEvents(raw.events?.casts)) {
    if (String(event.type) !== 'cast') continue;
    const id = Number(event.abilityGameID);
    const time = fightTime(raw, event.timestamp);
    const comboSuccess = combo(id, time);

    if (
      DRK.spenders.has(id) &&
      !isInIntervals(delirium, playerId, time)
    ) {
      change(time, -50);
    }
    if (comboSuccess && DRK.gains.has(id)) {
      change(time, DRK.gains.get(id));
    }
    // 目前用 GCD 施法次数近似嗜血（Blood Weapon）的命中增加暗血；不读取 DamageDone。
    if (DRK.onGcd.has(id) && isInIntervals(bloodWeapon, playerId, time)) {
      change(time, 10);
    }
  }

  return makePoints(0, points);
}

function generateGnbAmmo(raw, playerId, duration) {
  const before74 = isBeforePatch74(raw);
  const reportStart = reportStartTime(raw);
  const doubleDownCost =
    reportStart >= PATCH_7_1_START_MS && reportStart < PATCH_7_4_START_MS
      ? 1
      : 2;
  const combo = createComboTracker(GNB.combo);
  const events = [];

  for (const event of sortedEvents(raw.events?.casts)) {
    if (String(event.type) !== 'cast') continue;
    events.push({
      order: 0,
      type: 'cast',
      time: fightTime(raw, event.timestamp),
      id: Number(event.abilityGameID),
    });
  }

  // 7.4 起血壤（Bloodfest）不再由动作直接 +3，而是通过同名状态把上限提升到 6 并 +3。
  if (!before74) {
    for (const event of sortedEvents(raw.events?.buffs)) {
      if (buffStatusId(event) !== GNB.bloodfestStatus) continue;
      if (Number(event.targetID) !== playerId) continue;
      const type = String(event.type);
      if (type === 'applybuff') {
        events.push({
          order: 1,
          type: 'buff',
          time: fightTime(raw, event.timestamp),
          apply: true,
        });
      } else if (type === 'removebuff') {
        events.push({
          order: 1,
          type: 'buff',
          time: fightTime(raw, event.timestamp),
          apply: false,
        });
      }
    }
  }

  events.sort((a, b) => a.time - b.time || a.order - b.order);

  let ammo = 0;
  let max = GNB.max;
  const ammoPoints = [{ time: 0, value: 0 }];
  const maxPoints = [{ time: 0, value: GNB.max }];
  const record = (points, time, value) => {
    if (time > duration) return;
    recordValue(points, time, value);
  };
  const setAmmo = (time, next) => {
    const clamped = clampValue(next, max);
    if (clamped !== ammo) {
      ammo = clamped;
      record(ammoPoints, time, ammo);
    }
  };

  for (const event of events) {
    if (event.type === 'buff') {
      if (event.apply) {
        if (max !== GNB.bloodfestMax) {
          max = GNB.bloodfestMax;
          record(maxPoints, event.time, max);
        }
        setAmmo(event.time, ammo + 3);
      } else {
        if (max !== GNB.max) {
          max = GNB.max;
          record(maxPoints, event.time, max);
        }
        setAmmo(event.time, ammo);
      }
      continue;
    }

    const id = event.id;
    const comboSuccess = combo(id, event.time);

    if (id === GNB.bloodfest && before74) {
      setAmmo(event.time, ammo + 3);
    } else if (GNB.spenders.has(id)) {
      setAmmo(event.time, ammo - GNB.spenders.get(id));
    } else if (id === GNB.doubleDown) {
      setAmmo(event.time, ammo - doubleDownCost);
    }

    if (comboSuccess && GNB.gains.has(id)) {
      setAmmo(event.time, ammo + GNB.gains.get(id));
    }
  }

  return {
    points: makePoints(0, ammoPoints),
    maxPoints: makePoints(GNB.max, maxPoints),
  };
}

function generateWhmLilies(raw, duration) {
  const before74 = isBeforePatch74(raw);
  let lily = before74 ? 0 : 3;
  let blood = before74 ? 0 : 3;
  let timerEnd = before74 ? WHM.lilyInterval : null;
  const lilyPoints = [{ time: 0, value: lily }];
  const bloodPoints = [{ time: 0, value: blood }];

  const record = (points, time, value) => {
    const last = points[points.length - 1];
    if (last.time === time) last.value = value;
    else if (last.value !== value) points.push({ time, value });
  };

  const casts = sortedEvents(raw.events?.casts).filter(
    (event) =>
      String(event.type) === 'cast' &&
      (WHM.lilySpenders.has(Number(event.abilityGameID)) ||
        Number(event.abilityGameID) === WHM.misery)
  );
  let index = 0;

  while (index < casts.length || timerEnd != null) {
    const nextCast =
      index < casts.length ? fightTime(raw, casts[index].timestamp) : Infinity;
    const nextTimer = timerEnd == null ? Infinity : timerEnd;
    const time = Math.min(nextCast, nextTimer);
    if (!(time <= duration)) break;

    if (nextTimer <= nextCast + 1e-9) {
      if (lily < 3) {
        lily += 1;
        record(lilyPoints, time, lily);
      }
      timerEnd = lily < 3 ? time + WHM.lilyInterval : null;
      continue;
    }

    const id = Number(casts[index].abilityGameID);
    if (WHM.lilySpenders.has(id)) {
      if (lily > 0) {
        lily -= 1;
        record(lilyPoints, time, lily);
      }
      blood = Math.min(3, blood + 1);
      record(bloodPoints, time, blood);
      if (timerEnd == null) timerEnd = time + WHM.lilyInterval;
    } else if (id === WHM.misery) {
      blood = Math.max(0, blood - 3);
      record(bloodPoints, time, blood);
    }
    index += 1;
  }

  return { lilyPoints, bloodPoints, before74 };
}

function makeAstCardState(cardSet) {
  const labels = {
    slot1: '抽卡 1',
    slot2: '抽卡 2',
    slot3: '抽卡 3',
    crown: '王冠',
  };
  const set = AST_CARD_SETS[cardSet];
  return Object.entries(labels).map(([slot, label]) => {
    const statusId = set[slot];
    const meta = AST_CARDS.get(statusId);
    return {
      slot,
      label,
      set: cardSet,
      statusId,
      name: meta.short,
      fullName: meta.name,
      icon: meta.icon,
      filled: true,
    };
  });
}

function generateAstCards(raw, duration) {
  const events = sortedEvents(raw.events?.casts).filter((event) => {
    if (String(event.type) !== 'cast') return false;
    const id = Number(event.abilityGameID);
    return (
      id === AST_DRAW.astral ||
      id === AST_DRAW.umbral ||
      AST_CARD_ACTIONS.has(id) ||
      AST_CROWN_ACTIONS.has(id)
    );
  });

  let initialSet = 'astral';
  if (events.length) {
    const firstId = Number(events[0].abilityGameID);
    if (firstId === AST_DRAW.astral) initialSet = 'umbral';
    else if (firstId === AST_DRAW.umbral) initialSet = 'astral';
    else if (AST_CARD_ACTIONS.has(firstId)) {
      initialSet = AST_CARD_ACTIONS.get(firstId).set;
    } else if (AST_CROWN_ACTIONS.has(firstId)) {
      initialSet = AST_CROWN_ACTIONS.get(firstId).set;
    }
  }

  let state = makeAstCardState(initialSet);
  const history = [{ time: 0, cards: state }];

  for (const event of events) {
    const id = Number(event.abilityGameID);
    const time = fightTime(raw, event.timestamp);
    if (time < 0 || time > duration) continue;
    let next = null;

    if (id === AST_DRAW.astral || id === AST_DRAW.umbral) {
      next = makeAstCardState(id === AST_DRAW.astral ? 'astral' : 'umbral');
    } else if (AST_CARD_ACTIONS.has(id)) {
      const slot = AST_CARD_ACTIONS.get(id).slot;
      next = state.map((card) =>
        card.slot === slot ? { ...card, filled: false } : { ...card }
      );
    } else if (AST_CROWN_ACTIONS.has(id)) {
      next = state.map((card) =>
        card.slot === 'crown' ? { ...card, filled: false } : { ...card }
      );
    }

    if (!next) continue;
    state = next;
    const last = history[history.length - 1];
    if (last.time === time) last.cards = state;
    else history.push({ time, cards: state });
  }

  return history;
}

function cardStateAt(history, time) {
  if (!history?.length) return null;
  let low = 0;
  let high = history.length - 1;
  let result = history[0];
  while (low <= high) {
    const mid = (low + high) >> 1;
    if (history[mid].time <= time + 1e-6) {
      result = history[mid];
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }
  return result.cards.map((card) => ({ ...card }));
}

function generateSgeAddersgall(raw, duration) {
  let stacks = 3;
  let timerEnd = null;
  const points = [{ time: 0, value: stacks }];
  const record = (time, value) => {
    const last = points[points.length - 1];
    if (last.time === time) last.value = value;
    else if (last.value !== value) points.push({ time, value });
  };

  const casts = sortedEvents(raw.events?.casts).filter(
    (event) =>
      String(event.type) === 'cast' &&
      (SGE.addersgallSpenders.has(Number(event.abilityGameID)) ||
        Number(event.abilityGameID) === SGE.rhizomata)
  );
  let index = 0;

  while (index < casts.length || timerEnd != null) {
    const nextCast =
      index < casts.length ? fightTime(raw, casts[index].timestamp) : Infinity;
    const nextTimer = timerEnd == null ? Infinity : timerEnd;
    const time = Math.min(nextCast, nextTimer);
    if (!(time <= duration)) break;

    if (nextTimer <= nextCast + 1e-9) {
      if (stacks < 3) {
        stacks += 1;
        record(time, stacks);
      }
      timerEnd = stacks < 3 ? time + SGE.interval : null;
      continue;
    }

    const id = Number(casts[index].abilityGameID);
    if (SGE.addersgallSpenders.has(id)) {
      if (stacks > 0) {
        stacks -= 1;
        record(time, stacks);
        if (timerEnd == null) timerEnd = time + SGE.interval;
      }
    } else if (id === SGE.rhizomata) {
      if (stacks < 3) {
        stacks += 1;
        record(time, stacks);
      }
      if (stacks >= 3) timerEnd = null;
    }
    index += 1;
  }

  return points;
}

/**
 * 构造所有玩家的资源时间轴。
 * @param {object} raw FF Logs 原始战报（需要 events.casts / buffs / healing）
 * @param {Array} party 已解析的小队成员
 * @param {object} gameData 运行时游戏数据
 */
export function buildResources(raw, party, gameData) {
  const duration = Math.max(
    1,
    ((Number(raw.fight?.endTime) || 0) - (Number(raw.fight?.startTime) || 0)) /
      1000
  );
  const petOwners = new Map();
  for (const actor of raw.actors || []) {
    if (actor.petOwner != null) {
      petOwners.set(Number(actor.id), Number(actor.petOwner));
    }
  }

  const level = Number(gameData?.level) || 100;
  const players = {};
  for (const player of party || []) {
    const entry = {
      job: player.job,
      gauges: [],
      statuses: [],
      cardHistory: null,
    };
    const ownRaw = {
      ...raw,
      events: {
        ...raw.events,
        casts: (raw.events?.casts || []).filter(
          (event) => Number(event.sourceID) === player.id
        ),
        healing: (raw.events?.healing || []).filter((event) => {
          const sourceId = Number(event.sourceID);
          return (petOwners.get(sourceId) || sourceId) === player.id;
        }),
      },
    };

    if (player.job === 'SCH') {
      entry.gauges.push({
        id: 'sch-aetherflow',
        name: '以太超流',
        unit: 'stacks',
        max: 3,
        points: generateAetherflow(ownRaw, duration),
      });
      entry.gauges.push({
        id: 'sch-faerie',
        name: '异想以太',
        unit: 'number',
        max: 100,
        points: generateFaerieGauge(ownRaw, duration),
      });
    } else if (player.job === 'PLD') {
      entry.gauges.push({
        id: 'pld-oath',
        name: '忠义值',
        unit: 'number',
        max: 100,
        points: generateOath(ownRaw, duration),
      });
    } else if (player.job === 'WAR') {
      entry.gauges.push({
        id: 'war-beast',
        name: '兽魂',
        unit: 'number',
        max: WAR.max,
        points: generateWarBeast(ownRaw, player.id, duration),
      });
    } else if (player.job === 'DRK') {
      entry.gauges.push({
        id: 'drk-blood',
        name: '暗血',
        unit: 'number',
        max: DRK.max,
        points: generateDrkBlood(ownRaw, player.id, duration),
      });
    } else if (player.job === 'GNB') {
      const gnb = generateGnbAmmo(ownRaw, player.id, duration);
      entry.gauges.push({
        id: 'gnb-ammo',
        name: '晶壤',
        unit: 'stacks',
        max: GNB.max,
        points: gnb.points,
        maxPoints: gnb.maxPoints,
      });
    } else if (player.job === 'WHM') {
      const whm = generateWhmLilies(ownRaw, duration);
      entry.gauges.push({
        id: 'whm-lily',
        name: '治疗百合',
        unit: 'stacks',
        max: 3,
        points: whm.lilyPoints,
      });
      if (level >= 74) {
        entry.gauges.push({
          id: 'whm-blood-lily',
          name: '血百合',
          unit: 'stacks',
          max: 3,
          points: whm.bloodPoints,
        });
      }
    } else if (player.job === 'SGE') {
      entry.gauges.push({
        id: 'sge-addersgall',
        name: '蛇胆',
        unit: 'stacks',
        max: 3,
        points: generateSgeAddersgall(ownRaw, duration),
      });
    }

    if (player.job === 'AST') {
      entry.cardHistory = generateAstCards(ownRaw, duration);
    }

    players[player.id] = entry;
  }

  return {
    duration,
    players,
  };
}

/**
 * 查询某位玩家在指定时刻的资源快照。
 * gauges 为根据施法推导的模拟值；statuses 为日志中真实记录的状态。
 */
export function resourcesAt(resources, playerId, time) {
  const entry = resources?.players?.[playerId];
  if (!entry) return { gauges: [], statuses: [], cards: [], supported: false };

  const gauges = entry.gauges.map((gauge) => ({
    id: gauge.id,
    name: gauge.name,
    unit: gauge.unit,
    max: gauge.maxPoints
      ? valueAt(gauge.maxPoints, time) ?? gauge.max
      : gauge.max,
    value: valueAt(gauge.points, time),
  }));
  const statuses = entry.statuses
    .filter(
      (status) => status.start <= time + 1e-6 && status.end > time + 1e-6
    )
    .map((status) => ({
      id: status.id,
      name: status.name,
      fullName: status.fullName,
      icon: status.icon,
    }));

  const cards =
    entry.job === 'AST' ? cardStateAt(entry.cardHistory, time) : [];

  return {
    gauges,
    statuses,
    cards,
    supported: gauges.length > 0 || entry.job === 'AST',
  };
}
