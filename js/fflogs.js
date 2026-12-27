/* =========================================================
   FF Logs API：URL 解析、OAuth、GraphQL 报告与事件分页
   ========================================================= */

const TOKEN_URL = 'https://www.fflogs.com/oauth/token';
const MAX_PAGES = 200;
const PAGE_LIMIT = 10000;

export const EVENT_DATA_TYPES = [
  {
    key: 'damage',
    dataType: 'DamageTaken',
    label: '伤害事件',
    preRollMs: 0,
    includeResources: true,
  },
  { key: 'casts', dataType: 'Casts', label: '我方施法', preRollMs: 0 },
  {
    key: 'enemyCasts',
    dataType: 'Casts',
    label: '敌方读条',
    preRollMs: 0,
    hostilityType: 'Enemies',
  },
  { key: 'buffs', dataType: 'Buffs', label: '增益状态', preRollMs: 30000 },
  { key: 'debuffs', dataType: 'Debuffs', label: '减益状态', preRollMs: 30000 },
  { key: 'healing', dataType: 'Healing', label: '治疗事件', preRollMs: 0 },
  {
    key: 'combatantInfo',
    dataType: 'CombatantInfo',
    label: '战斗员等级',
    preRollMs: 0,
  },
];

/**
 * 解析 FF Logs 战报链接。
 * 支持 ?fight=3 / ?fight=last，也兼容旧式 #fight=3。
 */
export function parseReportUrl(input) {
  const text = String(input ?? '').trim();
  if (!text) {
    throw new Error('请输入 FF Logs 战报链接。');
  }

  let url;
  try {
    url = new URL(text);
  } catch {
    throw new Error(
      '链接格式不正确。请粘贴形如 https://cn.fflogs.com/reports/AbCdEfGh?fight=3 的战报链接。'
    );
  }

  if (!/(^|\.)fflogs\.com$/i.test(url.hostname)) {
    throw new Error('这不是 FF Logs 的链接，请确认域名是 fflogs.com。');
  }

  const parts = url.pathname.split('/').filter(Boolean);
  if (parts.length < 2 || parts[0] !== 'reports') {
    throw new Error('无法从链接中识别战报编号，路径应形如 /reports/<reportCode>。');
  }

  const reportCode = decodeURIComponent(parts[1]);
  if (!/^[A-Za-z0-9_-]+$/.test(reportCode)) {
    throw new Error('战报编号格式不正确。');
  }

  let fightRaw = url.searchParams.get('fight');
  if (fightRaw == null && url.hash) {
    const hashParams = new URLSearchParams(url.hash.replace(/^#/, ''));
    fightRaw = hashParams.get('fight');
  }

  let fightId = null;
  if (fightRaw != null && fightRaw.trim() !== '') {
    const value = fightRaw.trim().toLowerCase();
    if (value === 'last') {
      fightId = 'last';
    } else if (/^\d+$/.test(value)) {
      fightId = Number(value);
    } else {
      throw new Error('fight 参数格式不正确，应为数字或 last。');
    }
  }

  return {
    reportCode,
    fightId,
    region: url.hostname.toLowerCase().startsWith('cn.') ? 'cn' : 'www',
    sourceUrl: url.toString(),
  };
}

/** 根据 URL 中的 fight 参数和战报战斗列表选出实际战斗 */
export function resolveFightSelection(report, fightParam) {
  const fights = [...(report.fights || [])].sort((a, b) => a.startTime - b.startTime);
  if (!fights.length) {
    throw new Error('这份战报里没有可用的战斗记录。');
  }

  if (fightParam == null) {
    const kills = fights.filter((fight) => fight.kill);
    const fight = kills.length ? kills[kills.length - 1] : fights[fights.length - 1];
    return { fight, auto: true, reason: kills.length ? '未指定 fight，已自动选择最后一场击杀' : '未指定 fight，已自动选择最后一场战斗' };
  }

  if (fightParam === 'last') {
    return { fight: fights[fights.length - 1], auto: false, reason: '' };
  }

  const fight = fights.find((item) => item.id === Number(fightParam));
  if (!fight) {
    throw new Error(`战报中不存在第 ${fightParam} 场战斗，请检查链接里的 fight 参数。`);
  }
  return { fight, auto: false, reason: '' };
}

function base64(text) {
  if (typeof btoa === 'function') return btoa(text);
  return Buffer.from(text, 'utf8').toString('base64');
}

function extractOAuthDetail(data) {
  if (!data || typeof data !== 'object') return '';
  return data.error_description || data.message || data.error || '';
}

function friendlyApiError(message) {
  const text = String(message || '');
  if (/rate\s*limit|too many requests/i.test(text)) {
    return 'FF Logs 请求过于频繁，已触发限流，请稍后再试。';
  }
  if (/invalid report|report not found|does not exist/i.test(text)) {
    return '未找到该战报，请确认链接正确并且你有查看权限。';
  }
  if (/not authorized|unauthorized|invalid token/i.test(text)) {
    return 'FF Logs 拒绝了请求，请检查 API 凭证是否有效。';
  }
  return text || '未知错误';
}

export class FFLogsClient {
  constructor({ region = 'www', clientId = '', clientSecret = '', fetchImpl } = {}) {
    this.region = region === 'cn' ? 'cn' : 'www';
    this.clientId = String(clientId || '').trim();
    this.clientSecret = String(clientSecret || '').trim();
    this.fetchImpl =
      fetchImpl || ((url, options) => globalThis.fetch(url, options));
    this.token = '';
    this.tokenExpiresAt = 0;
  }

  get apiUrl() {
    return `https://${this.region}.fflogs.com/api/v2/client`;
  }

  async getToken(force = false) {
    if (!force && this.token && Date.now() < this.tokenExpiresAt - 60000) {
      return this.token;
    }
    if (!this.clientId || !this.clientSecret) {
      throw new Error('尚未配置 FF Logs API 凭证，请先填写 Client ID 与 Client Secret。');
    }

    let response;
    try {
      response = await this.fetchImpl(TOKEN_URL, {
        method: 'POST',
        headers: {
          Authorization: `Basic ${base64(`${this.clientId}:${this.clientSecret}`)}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: 'grant_type=client_credentials',
      });
    } catch (error) {
      throw new Error(
        `无法连接 FF Logs 授权服务，请检查网络后重试（${error.message || '网络错误'}）。`
      );
    }

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const detail = extractOAuthDetail(data) || `HTTP ${response.status}`;
      if (response.status === 429) {
        throw new Error('FF Logs 请求过于频繁，请稍后再试。');
      }
      if (response.status === 400 || response.status === 401 || response.status === 403) {
        throw new Error(
          `FF Logs 鉴权失败：Client ID 或 Client Secret 可能不正确（${detail}）。`
        );
      }
      throw new Error(`FF Logs 鉴权失败：${detail}`);
    }
    if (!data.access_token) {
      throw new Error('FF Logs 响应中缺少 access_token，请检查 API 凭证是否正确。');
    }

    this.token = data.access_token;
    this.tokenExpiresAt =
      Date.now() + Number(data.expires_in || 3600) * 1000;
    return this.token;
  }

  async graphql(query, variables = {}) {
    const run = async (forceToken = false) => {
      const token = await this.getToken(forceToken);
      let response;
      try {
        response = await this.fetchImpl(this.apiUrl, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ query, variables }),
        });
      } catch (error) {
        throw new Error(
          `无法连接 FF Logs API，请检查网络后重试（${error.message || '网络错误'}）。`
        );
      }

      if (response.status === 401) return { retry: true };
      if (response.status === 429) {
        throw new Error('FF Logs 请求过于频繁，已触发限流，请稍后再试。');
      }
      if (!response.ok) {
        const text = await response.text().catch(() => '');
        throw new Error(
          `FF Logs API 请求失败（HTTP ${response.status}）${text ? `：${text.slice(0, 160)}` : ''}`
        );
      }

      const payload = await response.json().catch(() => null);
      if (!payload) {
        throw new Error('FF Logs API 返回了无法解析的数据。');
      }
      if (payload.errors && payload.errors.length) {
        const message = payload.errors.map((error) => error.message).join('；');
        throw new Error(`FF Logs API 返回错误：${friendlyApiError(message)}`);
      }
      return { data: payload.data };
    };

    let result = await run(false);
    if (result.retry) {
      result = await run(true);
      if (result.retry) {
        throw new Error('FF Logs 拒绝了访问令牌，请重新保存 API 凭证后再试。');
      }
    }
    return result.data;
  }

  async fetchReport(reportCode) {
    const query = `
      query Report($code: String!) {
        reportData {
          report(code: $code) {
            code
            title
            startTime
            endTime
            fights {
              id
              name
              difficulty
              kill
              startTime
              endTime
              encounterID
              phaseTransitions {
                id
                startTime
              }
            }
            phases {
              encounterID
              phases {
                id
                name
                isIntermission
              }
            }
            masterData(translate: false) {
              actors {
                id
                name
                type
                subType
                server
                petOwner
              }
              abilities {
                gameID
                name
                icon
                type
              }
            }
          }
        }
      }
    `;

    const data = await this.graphql(query, { code: reportCode });
    const report = data?.reportData?.report;
    if (!report) {
      throw new Error('未找到该战报，请确认链接正确并且你有查看权限。');
    }

    const fights = (report.fights || []).map((fight) => ({
      id: Number(fight.id),
      name: fight.name || '',
      difficulty: fight.difficulty,
      kill: Boolean(fight.kill),
      startTime: Number(fight.startTime) || 0,
      endTime: Number(fight.endTime) || 0,
      encounterID: fight.encounterID,
      phaseTransitions: (fight.phaseTransitions || [])
        .map((transition) => ({
          id: Number(transition.id),
          startTime: Number(transition.startTime) || 0,
        }))
        .filter((transition) => Number.isFinite(transition.id)),
    }));

    return {
      code: report.code || reportCode,
      title: report.title || reportCode,
      startTime: Number(report.startTime) || 0,
      endTime: Number(report.endTime) || 0,
      fights,
      phases: (report.phases || []).map((group) => ({
        encounterID: Number(group.encounterID),
        phases: (group.phases || []).map((phase) => ({
          id: Number(phase.id),
          name: phase.name || '',
          isIntermission: Boolean(phase.isIntermission),
        })),
      })),
      actors: (report.masterData?.actors || []).map((actor) => ({
        id: Number(actor.id),
        name: actor.name || '',
        type: actor.type || 'Player',
        subType: actor.subType || '',
        server: actor.server || '',
        petOwner: actor.petOwner != null ? Number(actor.petOwner) : null,
      })),
      abilities: (report.masterData?.abilities || []).map((ability) => ({
        gameID: Number(ability.gameID),
        name: ability.name || '',
        icon: ability.icon || '',
        type: ability.type,
      })),
    };
  }

  async fetchAllEvents(
    reportCode,
    fight,
    dataType,
    {
      preRollMs = 0,
      hostilityType = 'Friendlies',
      includeResources = false,
      onProgress,
    } = {}
  ) {
    const query = `
      query Events(
        $code: String!
        $startTime: Float
        $endTime: Float
        $dataType: EventDataType!
        $hostilityType: HostilityType
        $includeResources: Boolean
        $limit: Int
      ) {
        reportData {
          report(code: $code) {
            events(
              startTime: $startTime
              endTime: $endTime
              dataType: $dataType
              hostilityType: $hostilityType
              translate: false
              includeResources: $includeResources
              limit: $limit
            ) {
              data
              nextPageTimestamp
            }
          }
        }
      }
    `;

    const end = Number(fight.endTime) || 0;
    let currentStart = Math.max(0, (Number(fight.startTime) || 0) - preRollMs);
    const allEvents = [];
    let page = 0;

    while (page < MAX_PAGES) {
      const data = await this.graphql(query, {
        code: reportCode,
        startTime: currentStart,
        endTime: end,
        dataType,
        hostilityType,
        includeResources,
        limit: PAGE_LIMIT,
      });
      const block = data?.reportData?.report?.events;
      if (!block) break;

      if (Array.isArray(block.data)) {
        allEvents.push(...block.data);
      }
      page += 1;
      onProgress?.({ dataType, page, count: allEvents.length });

      const next = block.nextPageTimestamp;
      if (!next || next >= end || next <= currentStart) break;
      currentStart = next;
    }

    return allEvents;
  }

  async fetchFightEvents(report, fight, { onProgress } = {}) {
    const results = {
      damage: [],
      casts: [],
      enemyCasts: [],
      buffs: [],
      debuffs: [],
      healing: [],
      combatantInfo: [],
    };

    let completedTypes = 0;
    const tasks = EVENT_DATA_TYPES.map((spec) => async () => {
      const events = await this.fetchAllEvents(report.code, fight, spec.dataType, {
        preRollMs: spec.preRollMs,
        hostilityType: spec.hostilityType || 'Friendlies',
        includeResources: Boolean(spec.includeResources),
        onProgress: (progress) => {
          onProgress?.({
            key: spec.key,
            label: spec.label,
            page: progress.page,
            count: progress.count,
            completedTypes,
            totalTypes: EVENT_DATA_TYPES.length,
          });
        },
      });
      results[spec.key] = events;
      completedTypes += 1;
    });

    await mapLimit(tasks, 2, (task) => task());
    return results;
  }

  async loadFight({ reportCode, fightId, onProgress } = {}) {
    onProgress?.({ stage: 'report', text: '正在读取战报信息…' });
    const report = await this.fetchReport(reportCode);
    const selection = resolveFightSelection(report, fightId);
    const fight = selection.fight;

    onProgress?.({
      stage: 'events',
      text: `正在读取第 ${fight.id} 场战斗的事件…`,
    });
    const events = await this.fetchFightEvents(report, fight, {
      onProgress: (progress) => {
        onProgress?.({
          stage: 'events',
          text: `正在读取${progress.label}（第 ${progress.page} 页，已获取 ${progress.count} 条）…`,
        });
      },
    });

    return {
      report,
      fight,
      events,
      auto: selection.auto,
      autoReason: selection.reason,
    };
  }
}

async function mapLimit(items, limit, worker) {
  const results = new Array(items.length);
  let cursor = 0;
  const runners = Array.from(
    { length: Math.min(Math.max(1, limit), items.length || 1) },
    async () => {
      while (true) {
        const index = cursor;
        cursor += 1;
        if (index >= items.length) return;
        results[index] = await worker(items[index], index);
      }
    }
  );
  await Promise.all(runners);
  return results;
}
