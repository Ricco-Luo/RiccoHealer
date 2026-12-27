/* =========================================================
   战报分析引擎（纯函数，无 DOM 依赖）
   - 机制聚合
   - Buff/Debuff 状态区间还原
   - 每次机制的减伤覆盖判定
   - 团队减伤覆盖条
   ========================================================= */

import { DEFAULT_LEVEL, resolveGameDataForLevel } from './data.js';
import { buildResources } from './resources.js';

export const STATUS_OFFSET = 1_000_000;
export const DEFAULT_WINDOW_MS = 900;
const AUTO_ATTACK_RE = /^(攻击|Attack|Attacke|Attaque|攻撃|공격|unknown_[0-9a-f]{4})$/i;
const ROLE_ORDER = { healer: 0, tank: 1, dps: 2 };
const EPS = 1e-4;

const JOB_ALIASES = {
  Paladin: 'PLD',
  Warrior: 'WAR',
  DarkKnight: 'DRK',
  Gunbreaker: 'GNB',
  WhiteMage: 'WHM',
  Scholar: 'SCH',
  Astrologian: 'AST',
  Sage: 'SGE',
  Monk: 'MNK',
  Dragoon: 'DRG',
  Ninja: 'NIN',
  Samurai: 'SAM',
  Reaper: 'RPR',
  Viper: 'VPR',
  Bard: 'BRD',
  Machinist: 'MCH',
  Dancer: 'DNC',
  BlackMage: 'BLM',
  Summoner: 'SMN',
  RedMage: 'RDM',
  Pictomancer: 'PCT',
  BlueMage: 'BLU',
  // 基础职业（低级副本日志兼容）
  Gladiator: 'PLD',
  Marauder: 'WAR',
  Conjurer: 'WHM',
  Arcanist: 'SCH',
  Pugilist: 'MNK',
  Lancer: 'DRG',
  Rogue: 'NIN',
  Archer: 'BRD',
  Thaumaturge: 'BLM',
};

export function toStatusId(abilityGameID) {
  const id = Number(abilityGameID) || 0;
  return id > STATUS_OFFSET ? id - STATUS_OFFSET : id;
}

export function detectDamageType(abilityType) {
  const numeric = Number(abilityType);
  if (numeric === 1024) return 'magical';
  if (numeric === 128) return 'physical';
  const text = String(abilityType ?? '').toLowerCase();
  if (text.includes('magic')) return 'magical';
  if (text.includes('phys')) return 'physical';
  return 'darkness';
}

function getJobInfo(actor, gameData) {
  const rawSubType = String(actor.subType || '').trim();
  let code = rawSubType.toUpperCase();
  if (!gameData.jobs[code] && JOB_ALIASES[rawSubType]) {
    code = JOB_ALIASES[rawSubType];
  }
  if (!gameData.jobs[code]) {
    const type = String(actor.type || '').trim();
    const typeUpper = type.toUpperCase();
    if (gameData.jobs[typeUpper]) code = typeUpper;
    else if (JOB_ALIASES[type]) code = JOB_ALIASES[type];
  }
  const info = gameData.jobs[code];
  return {
    jobCode: info ? code : rawSubType || '未知',
    jobName: info ? info.name : rawSubType || '未知职业',
    role: info ? info.role : 'dps',
    known: Boolean(info),
  };
}

function activePlayerIdsFromEvents(raw) {
  const ids = new Set();
  for (const event of raw.events?.casts || []) {
    if (event.type === 'cast' && event.sourceID) ids.add(Number(event.sourceID));
  }
  for (const event of raw.events?.damage || []) {
    if (event.type === 'damage' && event.targetID) ids.add(Number(event.targetID));
  }
  return ids;
}

/** 从战报 actor 中整理出本场实际参与的玩家，按 治疗 → 坦克 → 输出 排序 */
export function resolveParty(raw, gameData) {
  const actors = (raw.actors || []).filter(
    (actor) => String(actor.type || 'Player').toLowerCase() === 'player'
  );
  const active = activePlayerIdsFromEvents(raw);
  let selected = actors.filter((actor) => active.has(Number(actor.id)));
  if (!selected.length) selected = actors;

  return selected
    .map((actor) => {
      const job = getJobInfo(actor, gameData);
      return {
        id: Number(actor.id),
        name: actor.name || `玩家 ${actor.id}`,
        job: job.jobCode,
        jobName: job.jobName,
        role: job.role,
        server: actor.server || '',
      };
    })
    .sort((a, b) => {
      const roleDiff = (ROLE_ORDER[a.role] ?? 3) - (ROLE_ORDER[b.role] ?? 3);
      if (roleDiff !== 0) return roleDiff;
      return a.id - b.id;
    });
}

function roundMsToSeconds(value) {
  return Math.round(value * 1000) / 1000;
}

/**
 * 把 Buffs / Debuffs 事件还原成状态区间。
 * 返回的区间保留战斗时间轴上的秒数（允许负数，表示开战前已存在）。
 */
export function buildStatusIntervals(raw, gameData, partyIds) {
  const fightStartMs = Number(raw.fight?.startTime) || 0;
  const fightEndMs = Number(raw.fight?.endTime) || 0;
  const fightDuration = fightEndMs > fightStartMs ? (fightEndMs - fightStartMs) / 1000 : 0;
  const statusesById = gameData.statusesById;
  const intervals = [];
  const open = new Map();

  const streams = [
    {
      events: raw.events?.buffs || [],
      apply: 'applybuff',
      refresh: 'refreshbuff',
      remove: 'removebuff',
    },
    {
      events: raw.events?.debuffs || [],
      apply: 'applydebuff',
      refresh: 'refreshdebuff',
      remove: 'removedebuff',
    },
  ];

  const makeInterval = (event, statusId, meta, time) => ({
    statusId,
    sourceId: Number(event.sourceID),
    targetId: Number(event.targetID),
    start: roundMsToSeconds(time),
    end: null,
    predictedEnd: null,
    meta,
  });

  for (const stream of streams) {
    const sorted = [...stream.events].sort(
      (a, b) => (Number(a.timestamp) || 0) - (Number(b.timestamp) || 0)
    );

    for (const event of sorted) {
      if (!event.abilityGameID || !event.sourceID || !event.targetID) continue;
      if (!partyIds.has(Number(event.sourceID))) continue;

      const statusId = toStatusId(event.abilityGameID);
      const meta = statusesById.get(statusId);
      if (!meta) continue;

      const time = roundMsToSeconds(
        ((Number(event.timestamp) || 0) - fightStartMs) / 1000
      );
      const key = `${statusId}|${event.sourceID}|${event.targetID}`;
      const durationMs = Number(event.duration);

      if (event.type === stream.apply) {
        const existing = open.get(key);
        if (existing) {
          // 没有收到 remove 就再次 apply：按旧实例结束处理
          existing.end = Math.max(existing.start, time);
          existing.predictedEnd = null;
          intervals.push(existing);
          open.delete(key);
        }
        const interval = makeInterval(event, statusId, meta, time);
        interval.predictedEnd = durationMs > 0 ? time + durationMs / 1000 : null;
        open.set(key, interval);
      } else if (event.type === stream.refresh) {
        const existing = open.get(key);
        if (existing) {
          if (durationMs > 0) {
            existing.predictedEnd = time + durationMs / 1000;
          }
        } else {
          const interval = makeInterval(event, statusId, meta, time);
          interval.predictedEnd = durationMs > 0 ? time + durationMs / 1000 : null;
          open.set(key, interval);
        }
      } else if (event.type === stream.remove) {
        const existing = open.get(key);
        if (existing) {
          existing.end = Math.max(existing.start, time);
          existing.predictedEnd = null;
          intervals.push(existing);
          open.delete(key);
        }
      }
    }
  }

  for (const existing of open.values()) {
    const fallbackEnd = existing.predictedEnd ?? fightDuration;
    existing.end = Math.max(
      existing.start,
      fightDuration > 0 ? Math.min(fallbackEnd, fightDuration) : fallbackEnd
    );
    existing.predictedEnd = null;
    intervals.push(existing);
  }

  // 开战前就已经结束的状态与本场无关
  return intervals
    .filter((interval) => interval.end !== null && interval.end >= 0)
    .sort((a, b) => a.start - b.start);
}

export function indexIntervalsByTarget(intervals) {
  const map = new Map();
  for (const interval of intervals) {
    const list = map.get(interval.targetId);
    if (list) list.push(interval);
    else map.set(interval.targetId, [interval]);
  }
  return map;
}

function isEffectiveForDamage(meta, damageType) {
  if (meta.kind === 'shield') return true;
  if (meta.kind === 'percent') return Number(meta[damageType]) < 1;
  return false;
}

/**
 * 找出某次伤害（某个时间点、某个目标）身上生效的减伤状态。
 * - 目标玩家身上的 Buff
 * - 伤害来源（敌人）身上的玩家减益
 * 同名状态只保留最近生效的一份。
 */
export function getActiveStatuses(index, partyIds, hit, damageType) {
  const time = Number(hit.time);
  if (!Number.isFinite(time)) return [];
  const targetId = Number(hit.targetId);
  const sourceId = hit.sourceId != null ? Number(hit.sourceId) : null;
  const byStatus = new Map();

  const candidates = [];
  const targetIntervals = index.get(targetId);
  if (targetIntervals) candidates.push(...targetIntervals);
  if (sourceId !== null && sourceId !== targetId) {
    const sourceIntervals = index.get(sourceId);
    if (sourceIntervals) candidates.push(...sourceIntervals);
  }

  for (const interval of candidates) {
    if (time < interval.start - EPS || time > interval.end + EPS) continue;

    const onTarget = interval.targetId === targetId;
    const onSource =
      sourceId !== null &&
      interval.targetId === sourceId &&
      !partyIds.has(interval.targetId);
    if (!onTarget && !onSource) continue;

    const meta = interval.meta;
    if (!isEffectiveForDamage(meta, damageType)) continue;

    const previous = byStatus.get(interval.statusId);
    if (previous && previous.start >= interval.start) continue;

    byStatus.set(interval.statusId, {
      ...interval,
      meta,
      remaining: Math.max(0, interval.end - time),
      scope: onSource ? 'boss' : interval.targetId === interval.sourceId ? 'self' : 'ally',
      damageType,
    });
  }

  return Array.from(byStatus.values());
}

function isAutoAttack(name) {
  return AUTO_ATTACK_RE.test(String(name || '').trim());
}

function abilityNameFor(abilityId, abilityMap, actionNames) {
  const chinese = actionNames.get(abilityId);
  if (chinese) return chinese;
  const apiName = abilityMap.get(abilityId)?.name;
  if (apiName) return apiName;
  return `未知技能 #${abilityId}`;
}

/**
 * 把 Boss 读条与命中玩家的伤害机制按技能 ID（其次同名）及生效时间关联。
 * 未找到对应机制的读条仍保留，并记录技能元数据里的伤害类型供详情展示。
 */
function linkBossCastsToMechanics(bossCasts, mechanics, abilityMap) {
  for (const cast of bossCasts) {
    const nearby = mechanics
      .filter((mechanic) => Math.abs(mechanic.time - cast.end) <= 1.5)
      .sort(
        (a, b) =>
          Math.abs(a.time - cast.end) - Math.abs(b.time - cast.end)
      );
    const match =
      nearby.find((mechanic) => mechanic.abilityId === cast.abilityId) ||
      nearby.find((mechanic) => mechanic.name === cast.name) ||
      null;
    cast.mechanicIndex = match ? match.index : null;
    const ability = abilityMap.get(cast.abilityId);
    cast.damageType = match
      ? match.damageType
      : ability?.type
        ? detectDamageType(ability.type)
        : 'unknown';
  }
}

/**
 * 从 FF Logs 战报的 phaseTransitions / report.phases 还原战斗阶段。
 * 时间零点与伤害机制一致（fight.startTime），名称从 encounter 的阶段名称表读取。
 */
export function buildFightPhases(raw, durationValue) {
  const fight = raw.fight || {};
  const transitions = Array.isArray(fight.phaseTransitions)
    ? fight.phaseTransitions
    : [];
  if (!transitions.length) return [];

  const duration = Math.max(0, Number(durationValue) || 0);
  const fightStart = Number(fight.startTime) || 0;
  const encounterID = Number(fight.encounterID);
  const group = (raw.report?.phases || []).find(
    (entry) => Number(entry.encounterID) === encounterID
  );
  const metadata = new Map(
    (group?.phases || []).map((phase) => [Number(phase.id), phase])
  );

  const sorted = transitions
    .map((transition) => {
      const id = Number(transition.id);
      if (!Number.isFinite(id)) return null;
      const meta = metadata.get(id);
      const relative = (Number(transition.startTime) - fightStart) / 1000;
      return {
        id,
        name: meta?.name || `P${id}`,
        isIntermission: Boolean(meta?.isIntermission),
        time: Math.max(0, Math.min(duration, relative)),
      };
    })
    .filter(Boolean)
    .sort((a, b) => a.time - b.time);

  const result = [];
  for (const phase of sorted) {
    const last = result[result.length - 1];
    if (last && phase.time - last.time < 1) result[result.length - 1] = phase;
    else result.push(phase);
  }
  return result;
}

/**
 * 从战斗员信息事件识别战斗等级（取出现次数最多的玩家等级）。
 * 找不到 CombatantInfo 时退回 100 级，并在结果中标注来源。
 */
export function detectFightLevel(raw) {
  const counts = new Map();
  for (const event of raw.events?.combatantInfo || []) {
    if (event.type !== 'combatantinfo') continue;
    const level = Number(event.level);
    if (!Number.isFinite(level) || level < 1 || level > 100) continue;
    counts.set(level, (counts.get(level) || 0) + 1);
  }
  let bestLevel = null;
  let bestCount = 0;
  for (const [level, count] of counts) {
    if (count > bestCount) {
      bestLevel = level;
      bestCount = count;
    }
  }
  if (bestLevel != null) {
    return { level: bestLevel, source: 'combatantinfo' };
  }
  return { level: DEFAULT_LEVEL, source: 'default' };
}

/**
 * 从敌方 Casts 事件中配出 Boss 读条窗口。
 * begincast 是读条开始，cast 是读条结束 / 技能生效点；只有成对的读条类技能才会进入轨道。
 */
function buildBossCasts(raw, partyIds, duration, abilityMap, actionNames) {
  const source = Array.isArray(raw.events?.enemyCasts)
    ? raw.events.enemyCasts
    : raw.events?.casts || [];
  const events = [...source].sort(
    (a, b) => (Number(a.timestamp) || 0) - (Number(b.timestamp) || 0)
  );
  const fightStartMs = Number(raw.fight?.startTime) || 0;
  const pending = new Map();
  const bossCasts = [];

  for (const event of events) {
    if (event.type !== 'begincast' && event.type !== 'cast') continue;
    const abilityId = Number(event.abilityGameID);
    if (!abilityId) continue;
    const sourceId = event.sourceID != null ? Number(event.sourceID) : null;
    if (sourceId == null || partyIds.has(sourceId)) continue;
    const key = `${sourceId}:${abilityId}`;

    if (event.type === 'begincast') {
      pending.set(key, {
        timestampMs: Number(event.timestamp) || 0,
        durationMs: Number(event.duration) || 0,
      });
      continue;
    }

    const begin = pending.get(key);
    if (!begin) continue; // 只有 cast、没有读条开始 → 瞬发技能
    pending.delete(key);
    const endMs = Number(event.timestamp) || 0;
    if (endMs < begin.timestampMs) continue;
    // 被中断的读条可能一直悬挂，避免把之后同技能的瞬发 cast 误配给它。
    if (
      begin.durationMs > 0 &&
      endMs - begin.timestampMs > begin.durationMs * 1.5 + 1000
    ) {
      continue;
    }

    const start = roundMsToSeconds((begin.timestampMs - fightStartMs) / 1000);
    const end = roundMsToSeconds((endMs - fightStartMs) / 1000);
    if (end <= 0) continue;
    const clippedStart = Math.max(0, start);
    const clippedEnd = Math.min(duration, end);
    if (clippedEnd <= clippedStart) continue;

    bossCasts.push({
      start: clippedStart,
      end: clippedEnd,
      sourceId,
      abilityId,
      name: abilityNameFor(abilityId, abilityMap, actionNames),
    });
  }

  bossCasts.sort(
    (a, b) =>
      a.start - b.start ||
      a.end - b.end ||
      String(a.name).localeCompare(String(b.name), 'zh-CN')
  );
  return bossCasts;
}

function targetResourceData(event) {
  if (event.targetResources) {
    if (
      event.targetResources.absorb == null &&
      event.resourceActor === 2 &&
      event.absorb != null
    ) {
      return { ...event.targetResources, absorb: event.absorb };
    }
    return event.targetResources;
  }
  // 部分事件响应把资源快照平铺在事件顶层，用 resourceActor 标记归属（2 = 目标）。
  if (event.resourceActor === 2 && event.hitPoints != null) return event;
  if (event.resourceActor == null && event.type === 'damage' && event.hitPoints != null) {
    return event;
  }
  return null;
}

function detectTargetShieldUnit(raw) {
  let maxAbsorb = 0;
  for (const event of raw.events?.damage || []) {
    if (event.type !== 'damage') continue;
    const value = Math.abs(Number(targetResourceData(event)?.absorb));
    if (Number.isFinite(value)) maxAbsorb = Math.max(maxAbsorb, value);
  }
  // RPGLogs 文档将 ResourceData.absorb 描述为最大生命值百分比；
  // 兼容不同版本返回的 0–1 比例、0–100 百分比或绝对盾量。
  if (maxAbsorb > 100) return 'absolute';
  if (maxAbsorb > 1) return 'percent';
  return 'ratio';
}

function shieldAmount(resource, maxHitPoints, unit) {
  if (!resource) return null;
  const raw = Number(resource.absorb);
  if (!Number.isFinite(raw)) return null;
  if (raw <= 0) return 0;
  if (unit === 'absolute') return Math.round(raw);
  if (!(maxHitPoints > 0)) return null;
  return Math.round(unit === 'percent' ? (raw / 100) * maxHitPoints : raw * maxHitPoints);
}

function normalizeDamageEvents(raw, partyIds, abilityMap, actionNames, options) {
  const fightStartMs = Number(raw.fight?.startTime) || 0;
  const shieldUnit = detectTargetShieldUnit(raw);
  const result = [];

  for (const event of raw.events?.damage || []) {
    if (event.type !== 'damage') continue;
    if (!event.targetID || !event.abilityGameID) continue;
    const targetId = Number(event.targetID);
    if (!partyIds.has(targetId)) continue;

    const sourceId = event.sourceID != null ? Number(event.sourceID) : null;
    if (sourceId !== null && partyIds.has(sourceId)) continue;
    if (Number(event.abilityGameID) === 500000) continue;
    if (Number(event.abilityGameID) === 16152) continue; // 超火流星自伤

    const abilityMeta = abilityMap.get(Number(event.abilityGameID));
    const abilityName = abilityNameFor(
      Number(event.abilityGameID),
      abilityMap,
      actionNames
    );
    const apiName = abilityMeta?.name || '';

    if (!options.includeAutoAttacks && (isAutoAttack(abilityName) || isAutoAttack(apiName))) {
      continue;
    }
    if (!options.includeDotTicks && event.tick) continue;

    const time = roundMsToSeconds(
      ((Number(event.timestamp) || 0) - fightStartMs) / 1000
    );
    if (time < 0) continue;

    const amount = Number(event.amount) || 0;
    const absorbed = Number(event.absorbed) || 0;
    const multiplier =
      event.multiplier !== undefined && event.multiplier !== null
        ? Number(event.multiplier)
        : null;
    let rawAmount = Number(event.unmitigatedAmount) || 0;
    if (!(rawAmount > 0) && multiplier > 0 && amount + absorbed > 0) {
      rawAmount = Math.round((amount + absorbed) / multiplier);
    }
    if (!(rawAmount > 0) && !(amount > 0) && !(absorbed > 0)) continue;

    const resources = targetResourceData(event);
    const hitPointsAfter =
      resources?.hitPoints != null && Number.isFinite(Number(resources.hitPoints))
        ? Number(resources.hitPoints)
        : null;
    const maxHitPoints =
      resources?.maxHitPoints != null && Number.isFinite(Number(resources.maxHitPoints))
        ? Number(resources.maxHitPoints)
        : null;
    const shieldAfter = shieldAmount(resources, maxHitPoints, shieldUnit);
    const hitPointsBefore =
      hitPointsAfter != null
        ? Math.max(
            0,
            Math.min(
              maxHitPoints > 0 ? maxHitPoints : Infinity,
              hitPointsAfter + amount
            )
          )
        : null;

    result.push({
      timestampMs: Number(event.timestamp) || 0,
      time,
      abilityId: Number(event.abilityGameID),
      abilityName,
      abilityType: abilityMeta?.type,
      damageType: detectDamageType(abilityMeta?.type),
      sourceId,
      targetId,
      raw: rawAmount,
      actual: amount,
      absorbed,
      multiplier,
      tick: Boolean(event.tick),
      hitPointsBefore,
      hitPointsAfter,
      maxHitPoints,
      shieldBefore: shieldAfter != null ? shieldAfter + absorbed : null,
      shieldAfter,
    });
  }

  return result;
}

function groupDamageEvents(events, windowMs) {
  const sorted = [...events].sort((a, b) => a.timestampMs - b.timestampMs);
  const used = new Uint8Array(sorted.length);
  const groups = [];

  for (let i = 0; i < sorted.length; i += 1) {
    if (used[i]) continue;
    used[i] = 1;
    const base = sorted[i];
    const members = [base];

    for (let j = i + 1; j < sorted.length; j += 1) {
      if (used[j]) continue;
      const candidate = sorted[j];
      if (candidate.timestampMs - base.timestampMs > windowMs) break;
      if (
        candidate.abilityId === base.abilityId &&
        candidate.sourceId === base.sourceId
      ) {
        used[j] = 1;
        members.push(candidate);
      }
    }

    const targetMap = new Map();
    const resourceRanges = new Map();
    let raw = 0;
    let actual = 0;
    let absorbed = 0;
    for (const member of members) {
      raw += member.raw;
      actual += member.actual;
      absorbed += member.absorbed;
      let target = targetMap.get(member.targetId);
      if (!target) {
        target = {
          id: member.targetId,
          raw: 0,
          actual: 0,
          absorbed: 0,
          hits: 0,
          covered: false,
        };
        targetMap.set(member.targetId, target);
      }
      target.raw += member.raw;
      target.actual += member.actual;
      target.absorbed += member.absorbed;
      target.hits += 1;

      if (member.hitPointsAfter != null || member.shieldAfter != null) {
        let range = resourceRanges.get(member.targetId);
        if (!range) {
          range = { first: member, last: member };
          resourceRanges.set(member.targetId, range);
        } else {
          range.last = member;
        }
      }
    }

    const targets = Array.from(targetMap.values()).map((target) => {
      const range = resourceRanges.get(target.id);
      if (!range) return target;
      return {
        ...target,
        hitPointsBefore: range.first.hitPointsBefore,
        hitPointsAfter: range.last.hitPointsAfter,
        maxHitPoints: range.last.maxHitPoints ?? range.first.maxHitPoints,
        shieldBefore: range.first.shieldBefore,
        shieldAfter: range.last.shieldAfter,
        resourceKnown: true,
      };
    });

    groups.push({
      time: base.time,
      abilityId: base.abilityId,
      name: base.abilityName,
      damageType: base.damageType,
      sourceId: base.sourceId,
      raw,
      actual,
      absorbed,
      hits: members.length,
      targets,
    });
  }

  return groups;
}

function aggregateMitigations(mechanic, activeByTarget) {
  const aggregate = new Map();
  const covered = new Set();

  for (const target of mechanic.targets) {
    const active = activeByTarget.get(target.id) || [];
    target.covered = active.length > 0;
    target.activeStatusCount = active.length;
    if (target.covered) covered.add(target.id);

    for (const status of active) {
      const key = `${status.statusId}|${status.sourceId}|${status.scope === 'boss' ? 'boss' : 'player'}`;
      let item = aggregate.get(key);
      if (!item) {
        item = {
          statusId: status.statusId,
          name: status.meta.alias || status.meta.name,
          icon: status.meta.aliasIcon || status.meta.icon,
          kind: status.meta.kind,
          friendly: status.meta.friendly,
          sourceId: status.sourceId,
          scope: status.scope,
          targetIds: new Set(),
          remaining: status.remaining,
        };
        aggregate.set(key, item);
      }
      if (status.scope !== 'boss') item.targetIds.add(target.id);
      item.remaining = Math.min(item.remaining, status.remaining);
    }
  }

  mechanic.coveredTargets = covered.size;
  mechanic.targetCount = mechanic.targets.length;
  mechanic.coverageRatio = mechanic.targetCount
    ? mechanic.coveredTargets / mechanic.targetCount
    : 0;
  mechanic.hasCoverage = mechanic.coveredTargets > 0;
  mechanic.hasGap = mechanic.coveredTargets < mechanic.targetCount;
  mechanic.activeMitigations = Array.from(aggregate.values())
    .map((item) => ({
      ...item,
      targetCount: item.targetIds.size,
      targetIds: Array.from(item.targetIds),
    }))
    .sort((a, b) => {
      if (a.scope !== b.scope) return a.scope === 'boss' ? -1 : 1;
      return String(a.name).localeCompare(String(b.name), 'zh-CN');
    });
}

function mergeIntervals(intervals) {
  const sorted = [...intervals].sort((a, b) => a.start - b.start);
  const merged = [];
  for (const interval of sorted) {
    const last = merged[merged.length - 1];
    if (last && interval.start <= last.end + 0.02) {
      last.end = Math.max(last.end, interval.end);
    } else {
      merged.push({ start: interval.start, end: interval.end });
    }
  }
  return merged;
}

function playerBuffBars(groupIntervals, fightDuration) {
  const byTarget = new Map();
  for (const interval of groupIntervals) {
    const list = byTarget.get(interval.targetId);
    if (list) list.push(interval);
    else byTarget.set(interval.targetId, [interval]);
  }

  const events = [];
  for (const [targetId, intervals] of byTarget) {
    for (const merged of mergeIntervals(intervals)) {
      const start = Math.max(0, merged.start);
      const end = fightDuration > 0 ? Math.min(merged.end, fightDuration) : merged.end;
      if (end - start <= 0.02) continue;
      events.push({ time: start, kind: 'start', targetId });
      events.push({ time: end, kind: 'end', targetId });
    }
  }
  events.sort((a, b) => a.time - b.time || (a.kind === 'end' ? -1 : 1));

  const active = new Set();
  const segments = [];
  let previousTime = null;
  let index = 0;

  while (index < events.length) {
    const time = events[index].time;
    if (previousTime !== null && time > previousTime && active.size >= 2) {
      const previous = segments[segments.length - 1];
      if (previous && Math.abs(previous.end - previousTime) < EPS) {
        previous.end = time;
        previous.targetCount = Math.max(previous.targetCount, active.size);
      } else {
        segments.push({
          start: previousTime,
          end: time,
          targetCount: active.size,
        });
      }
    }

    const sameTime = [];
    while (index < events.length && Math.abs(events[index].time - time) < EPS) {
      sameTime.push(events[index]);
      index += 1;
    }
    for (const event of sameTime) {
      if (event.kind === 'end') active.delete(event.targetId);
    }
    for (const event of sameTime) {
      if (event.kind === 'start') active.add(event.targetId);
    }
    previousTime = time;
  }

  return segments;
}

/**
 * 某个时间点的实际生效效果（供时间轴悬浮读数使用）。
 * - 按状态合并多次来源，Boss 身上的玩家减益视为全队受益
 * - targetCount 表示在该时刻实际拥有该效果的队伍人数
 */
export function collectActiveEffects(intervals, partyIds, time) {
  const targetTime = Number(time);
  if (!Number.isFinite(targetTime)) return [];

  const party = partyIds instanceof Set ? partyIds : new Set(partyIds);
  const partySize = party.size;
  const grouped = new Map();

  for (const interval of intervals) {
    if (targetTime < interval.start - EPS || targetTime > interval.end + EPS) continue;
    const onParty = party.has(interval.targetId);
    if (!onParty && interval.meta.friendly) continue;

    const scope = onParty ? 'party' : 'boss';
    const key = `${interval.statusId}|${scope}`;
    let group = grouped.get(key);
    if (!group) {
      group = {
        statusId: interval.statusId,
        scope,
        meta: interval.meta,
        sourceIds: new Set(),
        targetIds: new Set(),
      };
      grouped.set(key, group);
    }
    group.sourceIds.add(interval.sourceId);
    group.targetIds.add(interval.targetId);
  }

  return Array.from(grouped.values())
    .map((group) => ({
      statusId: group.statusId,
      scope: group.scope,
      meta: group.meta,
      sourceIds: Array.from(group.sourceIds),
      targetIds: Array.from(group.targetIds),
      targetCount:
        group.scope === 'boss' ? partySize : group.targetIds.size,
    }))
    .sort((a, b) => {
      if (b.targetCount !== a.targetCount) return b.targetCount - a.targetCount;
      if (a.scope !== b.scope) return a.scope === 'boss' ? -1 : 1;
      return String(a.meta.alias || a.meta.name).localeCompare(
        String(b.meta.alias || b.meta.name),
        'zh-CN'
      );
    });
}

/**
 * 团队减伤覆盖条：只保留
 * - 对敌方目标的玩家减益（目标减）
 * - 同时作用于 2 名以上队员的 Buff
 */
export function buildCoverageBars(intervals, partyIds, fightDuration) {
  const playerGroups = new Map();
  const bossGroups = new Map();

  for (const interval of intervals) {
    const isPlayerTarget = partyIds.has(interval.targetId);
    if (isPlayerTarget) {
      const key = `${interval.statusId}|${interval.sourceId}`;
      const list = playerGroups.get(key);
      if (list) list.push(interval);
      else playerGroups.set(key, [interval]);
    } else if (!interval.meta.friendly) {
      const key = `${interval.statusId}|${interval.sourceId}|${interval.targetId}`;
      const list = bossGroups.get(key);
      if (list) list.push(interval);
      else bossGroups.set(key, [interval]);
    }
  }

  const bars = [];

  for (const [key, intervals] of bossGroups) {
    const [statusId, sourceId] = key.split('|').map(Number);
    for (const merged of mergeIntervals(intervals)) {
      const start = Math.max(0, merged.start);
      const end = fightDuration > 0 ? Math.min(merged.end, fightDuration) : merged.end;
      if (end - start <= 0.02) continue;
      bars.push({
        statusId,
        sourceId,
        scope: 'boss',
        start,
        end,
        targetCount: 1,
      });
    }
  }

  for (const [key, intervals] of playerGroups) {
    const [statusId, sourceId] = key.split('|').map(Number);
    const segments = playerBuffBars(intervals, fightDuration);
    for (const segment of segments) {
      bars.push({
        statusId,
        sourceId,
        scope: 'party',
        start: segment.start,
        end: segment.end,
        targetCount: segment.targetCount,
      });
    }
  }

  bars.sort((a, b) => a.start - b.start || a.statusId - b.statusId);
  return bars;
}

/**
 * 把覆盖条压成一条“叠加层数”时间线：
 * 每个区段记录此刻有多少个团队减伤 / 目标减在生效。
 */
export function buildCoverageTimeline(bars) {
  const events = [];
  bars.forEach((bar, index) => {
    events.push({ time: bar.start, kind: 'start', index });
    events.push({ time: bar.end, kind: 'end', index });
  });
  events.sort((a, b) => a.time - b.time || (a.kind === 'end' ? -1 : 1));

  const active = new Set();
  const segments = [];
  let previous = null;
  let i = 0;

  while (i < events.length) {
    const time = events[i].time;
    if (previous !== null && time > previous + EPS && active.size > 0) {
      const indices = Array.from(active).sort((a, b) => a - b);
      const key = indices.join(',');
      const last = segments[segments.length - 1];
      if (last && Math.abs(last.end - previous) < EPS && last.key === key) {
        last.end = time;
      } else {
        segments.push({
          start: previous,
          end: time,
          count: active.size,
          barIndices: indices,
          key,
        });
      }
    }

    const sameTime = [];
    while (i < events.length && Math.abs(events[i].time - time) < EPS) {
      sameTime.push(events[i]);
      i += 1;
    }
    for (const event of sameTime) {
      if (event.kind === 'end') active.delete(event.index);
    }
    for (const event of sameTime) {
      if (event.kind === 'start') active.add(event.index);
    }
    previous = time;
  }

  const maxCount = segments.reduce((max, segment) => Math.max(max, segment.count), 0);
  return {
    segments: segments.map(({ key, ...segment }) => segment),
    maxCount,
  };
}

function buildMeta(raw) {
  const report = raw.report || {};
  const fight = raw.fight || {};
  const start = Number(fight.startTime) || 0;
  const end = Number(fight.endTime) || 0;
  let duration = end > start ? (end - start) / 1000 : 0;

  if (!(duration > 0)) {
    const timestamps = [];
    for (const event of raw.events?.damage || []) timestamps.push(Number(event.timestamp) || 0);
    for (const event of raw.events?.casts || []) timestamps.push(Number(event.timestamp) || 0);
    const latest = timestamps.length ? Math.max(...timestamps) : start;
    duration = Math.max(1, (latest - start) / 1000 + 1);
  }

  return {
    reportCode: report.code || report.reportCode || '',
    reportTitle: report.title || 'FF Logs 战报',
    fightId: Number(fight.id) || 0,
    fightName: fight.name || `战斗 #${fight.id ?? '?'}`,
    kill: Boolean(fight.kill),
    duration,
    dateMs: (Number(report.startTime) || 0) + start,
  };
}

function buildStats(mechanics) {
  let totalRaw = 0;
  let totalActual = 0;
  let totalAbsorbed = 0;
  let fullyCovered = 0;
  let partial = 0;
  let uncovered = 0;

  for (const mechanic of mechanics) {
    totalRaw += mechanic.raw;
    totalActual += mechanic.actual;
    totalAbsorbed += mechanic.absorbed;
    if (mechanic.coveredTargets >= mechanic.targetCount && mechanic.targetCount > 0) {
      fullyCovered += 1;
    } else if (mechanic.coveredTargets > 0) {
      partial += 1;
    } else {
      uncovered += 1;
    }
  }

  return {
    mechanicCount: mechanics.length,
    fullyCovered,
    partial,
    uncovered,
    gapCount: partial + uncovered,
    totalRaw,
    totalActual,
    totalAbsorbed,
    overallReduction: totalRaw > 0 ? (totalRaw - totalActual) / totalRaw : null,
  };
}

export function analyzeFight(raw, gameData, options = {}) {
  const opts = {
    windowMs: DEFAULT_WINDOW_MS,
    includeAutoAttacks: false,
    includeDotTicks: false,
    ...options,
  };

  const abilityMap = new Map(
    (raw.abilities || []).map((ability) => [Number(ability.gameID), ability])
  );
  const levelInfo = detectFightLevel(raw);
  const levelGameData = resolveGameDataForLevel(gameData, levelInfo.level);
  const party = resolveParty(raw, levelGameData);
  const partyIds = new Set(party.map((player) => player.id));
  const meta = buildMeta(raw);
  const phases = buildFightPhases(raw, meta.duration);
  const resources = buildResources(raw, party, levelGameData);

  // 状态区间
  const intervals = buildStatusIntervals(raw, levelGameData, partyIds);
  const intervalIndex = indexIntervalsByTarget(intervals);

  // 伤害机制
  const normalizedDamage = normalizeDamageEvents(
    raw,
    partyIds,
    abilityMap,
    levelGameData.actionNames,
    opts
  );
  const mechanics = groupDamageEvents(normalizedDamage, opts.windowMs);

  // 每次机制按“首个伤害时点”判定各目标的覆盖
  for (const mechanic of mechanics) {
    const activeByTarget = new Map();
    for (const target of mechanic.targets) {
      activeByTarget.set(
        target.id,
        getActiveStatuses(
          intervalIndex,
          partyIds,
          {
            time: mechanic.time,
            targetId: target.id,
            sourceId: mechanic.sourceId,
          },
          mechanic.damageType
        )
      );
    }
    aggregateMitigations(mechanic, activeByTarget);
  }

  mechanics.sort((a, b) => a.time - b.time);
  mechanics.forEach((mechanic, index) => {
    mechanic.index = index;
  });

  // 施法：仅保留当前等级已学会的防御/护盾技能
  const casts = [];
  for (const event of raw.events?.casts || []) {
    if (event.type !== 'cast') continue;
    const sourceId = Number(event.sourceID);
    if (!partyIds.has(sourceId)) continue;
    const action = levelGameData.actionsById.get(Number(event.abilityGameID));
    if (!action) continue;
    if (Number(action.minLevel) > levelInfo.level) continue;
    const time = roundMsToSeconds(
      ((Number(event.timestamp) || 0) - (Number(raw.fight?.startTime) || 0)) / 1000
    );
    if (time < 0) continue;
    casts.push({
      time,
      sourceId,
      abilityId: Number(event.abilityGameID),
      name: action.name,
      icon: action.icon,
    });
  }
  casts.sort((a, b) => a.time - b.time);

  // Boss 读条（需要独立抓取 Enemies 阵营的 Casts 事件）
  const bossCasts = buildBossCasts(
    raw,
    partyIds,
    meta.duration,
    abilityMap,
    levelGameData.actionNames
  );
  linkBossCastsToMechanics(bossCasts, mechanics, abilityMap);

  const coverageBars = buildCoverageBars(intervals, partyIds, meta.duration);
  const coverageTimeline = buildCoverageTimeline(coverageBars);
  const stats = buildStats(mechanics);

  return {
    meta,
    party,
    phases,
    resources,
    mechanics,
    casts,
    bossCasts,
    level: levelInfo.level,
    levelSource: levelInfo.source,
    gameData: levelGameData,
    coverageBars,
    coverageTimeline,
    statusIntervals: intervals,
    stats,
    options: opts,
  };
}
