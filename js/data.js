/* =========================================================
   游戏数据加载：职业、防御技能、减伤状态、技能中文名
   ========================================================= */

const DATA_URLS = {
  jobs: new URL('../data/jobs.json', import.meta.url),
  actions: new URL('../data/actions.json', import.meta.url),
  statuses: new URL('../data/statuses.json', import.meta.url),
  names: new URL('../data/action-names.json', import.meta.url),
  levels: new URL('../data/levels.json', import.meta.url),
};

export const DEFAULT_LEVEL = 100;

export function normalizeLevel(value) {
  const level = Number(value);
  if (!Number.isFinite(level)) return DEFAULT_LEVEL;
  const rounded = Math.round(level);
  if (rounded < 1 || rounded > 100) return DEFAULT_LEVEL;
  return rounded;
}

function levelPatch(entry, rules, level) {
  if (!Array.isArray(rules) || !rules.length) return entry;
  const rule = [...rules]
    .sort((a, b) => Number(a.maxLevel) - Number(b.maxLevel))
    .find((item) => level <= Number(item.maxLevel));
  if (!rule) return entry;
  const { maxLevel, ...patch } = rule;
  return { ...entry, ...patch };
}

async function fetchJson(url, label) {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`${label} 加载失败（HTTP ${response.status}）`);
  }
  return response.json();
}

/** 把原始 JSON 组装成运行时索引（测试可直接调用） */
export function buildGameData({ jobs, actions, statuses, names, levels }) {
  const actionNames = new Map();
  for (const pair of names || []) {
    if (Array.isArray(pair) && pair.length >= 2) {
      actionNames.set(Number(pair[0]), String(pair[1]));
    }
  }

  return {
    jobs: jobs || {},
    actions: actions || [],
    actionsById: new Map((actions || []).map((action) => [Number(action.id), action])),
    statuses: statuses || [],
    statusesById: new Map((statuses || []).map((status) => [Number(status.id), status])),
    actionNames,
    levels: levels || { actions: {}, statuses: {} },
  };
}

/** 按战报等级套用动作 / 状态的等级覆盖，未命中时使用满级数据。 */
export function resolveGameDataForLevel(gameData, levelValue) {
  const level = normalizeLevel(levelValue);
  const actionRules = gameData.levels?.actions || {};
  const statusRules = gameData.levels?.statuses || {};
  const actions = gameData.actions.map((action) =>
    levelPatch(action, actionRules[String(action.id)], level)
  );
  const statuses = gameData.statuses.map((status) =>
    levelPatch(status, statusRules[String(status.id)], level)
  );
  return {
    ...gameData,
    level,
    actions,
    actionsById: new Map(actions.map((action) => [Number(action.id), action])),
    statuses,
    statusesById: new Map(statuses.map((status) => [Number(status.id), status])),
  };
}

export async function loadGameData() {
  let jobs;
  let actions;
  let statuses;
  let names;
  let levels;
  try {
    [jobs, actions, statuses, names, levels] = await Promise.all([
      fetchJson(DATA_URLS.jobs, '职业数据'),
      fetchJson(DATA_URLS.actions, '技能数据'),
      fetchJson(DATA_URLS.statuses, '状态数据'),
      fetchJson(DATA_URLS.names, '技能名称表'),
      fetchJson(DATA_URLS.levels, '等级覆盖数据'),
    ]);
  } catch (error) {
    throw new Error(`游戏数据加载失败：${error.message}`);
  }
  return buildGameData({ jobs, actions, statuses, names, levels });
}
