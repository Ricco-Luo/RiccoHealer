/* =========================================================
   游戏数据加载：职业、防御技能、减伤状态、技能中文名
   ========================================================= */

const DATA_URLS = {
  jobs: new URL('../data/jobs.json', import.meta.url),
  actions: new URL('../data/actions.json', import.meta.url),
  statuses: new URL('../data/statuses.json', import.meta.url),
  names: new URL('../data/action-names.json', import.meta.url),
};

async function fetchJson(url, label) {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`${label} 加载失败（HTTP ${response.status}）`);
  }
  return response.json();
}

/** 把原始 JSON 组装成运行时索引（测试可直接调用） */
export function buildGameData({ jobs, actions, statuses, names }) {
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
  };
}

export async function loadGameData() {
  let jobs;
  let actions;
  let statuses;
  let names;
  try {
    [jobs, actions, statuses, names] = await Promise.all([
      fetchJson(DATA_URLS.jobs, '职业数据'),
      fetchJson(DATA_URLS.actions, '技能数据'),
      fetchJson(DATA_URLS.statuses, '状态数据'),
      fetchJson(DATA_URLS.names, '技能名称表'),
    ]);
  } catch (error) {
    throw new Error(`游戏数据加载失败：${error.message}`);
  }
  return buildGameData({ jobs, actions, statuses, names });
}
