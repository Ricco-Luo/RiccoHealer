import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FFLogsClient,
  parseReportUrl,
  resolveFightSelection,
} from '../js/fflogs.js';

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

test('parseReportUrl 支持 fight 参数、last 与旧式 hash', () => {
  assert.deepEqual(
    parseReportUrl('https://www.fflogs.com/reports/AbCdEf12?fight=3'),
    {
      reportCode: 'AbCdEf12',
      fightId: 3,
      region: 'www',
      sourceUrl: 'https://www.fflogs.com/reports/AbCdEf12?fight=3',
    }
  );

  const cnLast = parseReportUrl('https://cn.fflogs.com/reports/AbCdEf12?fight=last');
  assert.equal(cnLast.region, 'cn');
  assert.equal(cnLast.fightId, 'last');

  const hash = parseReportUrl('https://www.fflogs.com/reports/AbCdEf12#fight=5&type=damage-done');
  assert.equal(hash.fightId, 5);

  const noFight = parseReportUrl('https://www.fflogs.com/reports/AbCdEf12');
  assert.equal(noFight.fightId, null);
});

test('parseReportUrl 拒绝非法链接', () => {
  assert.throws(() => parseReportUrl(''), /请输入/);
  assert.throws(() => parseReportUrl('https://example.com/reports/abc'), /FF Logs/);
  assert.throws(() => parseReportUrl('https://www.fflogs.com/abc'), /战报编号/);
  assert.throws(
    () => parseReportUrl('https://www.fflogs.com/reports/abc?fight=first'),
    /fight/
  );
});

test('resolveFightSelection 支持 last、自动与显式选择', () => {
  const report = {
    fights: [
      { id: 1, startTime: 0, endTime: 1000, kill: false },
      { id: 2, startTime: 2000, endTime: 3000, kill: true },
      { id: 3, startTime: 4000, endTime: 5000, kill: false },
    ],
  };

  const auto = resolveFightSelection(report, null);
  assert.equal(auto.fight.id, 2);
  assert.equal(auto.auto, true);
  assert.match(auto.reason, /最后一场击杀/);

  const last = resolveFightSelection(report, 'last');
  assert.equal(last.fight.id, 3);
  assert.equal(last.auto, false);

  const explicit = resolveFightSelection(report, 1);
  assert.equal(explicit.fight.id, 1);

  assert.throws(() => resolveFightSelection(report, 99), /不存在第 99 场/);
  assert.throws(() => resolveFightSelection({ fights: [] }, null), /没有可用/);
});

test('FFLogsClient 使用 OAuth + GraphQL 并正确分页事件', async () => {
  const calls = [];
  const fight = { id: 7, startTime: 10000, endTime: 20000 };

  const mockFetch = async (url, options = {}) => {
    calls.push({ url, options });

    if (url === 'https://www.fflogs.com/oauth/token') {
      assert.equal(options.method, 'POST');
      assert.equal(options.headers['Content-Type'], 'application/x-www-form-urlencoded');
      assert.equal(options.body, 'grant_type=client_credentials');
      assert.match(options.headers.Authorization, /^Basic /);
      return jsonResponse({ access_token: 'mock-token', expires_in: 3600 });
    }

    if (url === 'https://cn.fflogs.com/api/v2/client') {
      assert.equal(options.method, 'POST');
      assert.equal(options.headers.Authorization, 'Bearer mock-token');
      const body = JSON.parse(options.body);
      assert.match(body.query, /query Events/);
      const variables = body.variables;
      assert.equal(variables.dataType, 'Buffs');
      assert.equal(variables.hostilityType, 'Friendlies');

      if (variables.startTime === 0) {
        return jsonResponse({
          data: {
            reportData: {
              report: {
                events: {
                  data: [{ type: 'applybuff', timestamp: 1 }],
                  nextPageTimestamp: 5000,
                },
              },
            },
          },
        });
      }
      if (variables.startTime === 5000) {
        return jsonResponse({
          data: {
            reportData: {
              report: {
                events: {
                  data: [{ type: 'applybuff', timestamp: 6000 }],
                  nextPageTimestamp: null,
                },
              },
            },
          },
        });
      }
    }

    throw new Error(`Unexpected fetch: ${url}`);
  };

  const client = new FFLogsClient({
    region: 'cn',
    clientId: 'client-id',
    clientSecret: 'client-secret',
    fetchImpl: mockFetch,
  });

  const events = await client.fetchAllEvents('REPORT', fight, 'Buffs', {
    preRollMs: 30000,
  });

  assert.equal(events.length, 2);
  assert.equal(calls.filter((call) => call.url.includes('/oauth/token')).length, 1);

  const graphqlCalls = calls.filter((call) => call.url.includes('/api/v2/client'));
  assert.equal(graphqlCalls.length, 2);

  const first = JSON.parse(graphqlCalls[0].options.body);
  // startTime = max(0, fight.startTime - 30s)
  assert.equal(first.variables.startTime, 0);
  assert.equal(first.variables.endTime, 20000);

  const second = JSON.parse(graphqlCalls[1].options.body);
  assert.equal(second.variables.startTime, 5000);
});

test('FFLogsClient.fetchFightEvents 同时抓取我方施法、敌方读条、治疗与战斗员等级', async () => {
  const testFight = { id: 7, startTime: 1000, endTime: 60000 };
  const eventRequests = [];
  let tokenCalls = 0;

  const mockFetch = async (url, options = {}) => {
    if (url === 'https://www.fflogs.com/oauth/token') {
      tokenCalls += 1;
      return jsonResponse({ access_token: 'mock-token', expires_in: 3600 });
    }
    if (url === 'https://www.fflogs.com/api/v2/client') {
      const body = JSON.parse(options.body);
      assert.match(body.query, /query Events/);
      const variables = body.variables;
      eventRequests.push(variables);
      let data = [];
      if (variables.dataType === 'Casts' && variables.hostilityType === 'Enemies') {
        data = [
          { type: 'begincast', timestamp: 2000, sourceID: 99, abilityGameID: 900001, duration: 4000 },
          { type: 'cast', timestamp: 6000, sourceID: 99, abilityGameID: 900001 },
        ];
      } else if (variables.dataType === 'Casts' && variables.hostilityType === 'Friendlies') {
        data = [{ type: 'cast', timestamp: 3000, sourceID: 1, abilityGameID: 7531 }];
      } else if (variables.dataType === 'CombatantInfo') {
        data = [{ type: 'combatantinfo', timestamp: 0, sourceID: 1, level: 100 }];
      } else if (variables.dataType === 'Healing') {
        data = [
          {
            type: 'heal',
            timestamp: 4000,
            sourceID: 9101,
            targetID: 1,
            abilityGameID: 1001223,
            amount: 10000,
          },
        ];
      } else if (variables.dataType === 'DamageTaken') {
        data = [
          {
            type: 'damage',
            timestamp: 3000,
            sourceID: 99,
            targetID: 1,
            abilityGameID: 900001,
            amount: 1000,
            absorbed: 500,
            targetResources: {
              hitPoints: 50000,
              maxHitPoints: 200000,
              absorb: 10,
            },
          },
        ];
      }
      return jsonResponse({
        data: {
          reportData: {
            report: { events: { data, nextPageTimestamp: null } },
          },
        },
      });
    }
    throw new Error(`Unexpected fetch: ${url}`);
  };

  const client = new FFLogsClient({
    clientId: 'id',
    clientSecret: 'secret',
    fetchImpl: mockFetch,
  });

  const events = await client.fetchFightEvents({ code: 'REPORT' }, testFight);
  const castRequests = eventRequests.filter((item) => item.dataType === 'Casts');
  assert.deepEqual(
    castRequests.map((item) => item.hostilityType).sort(),
    ['Enemies', 'Friendlies']
  );
  assert.equal(events.casts.length, 1);
  assert.equal(events.casts[0].sourceID, 1);
  assert.equal(events.enemyCasts.length, 2);
  assert.equal(events.enemyCasts[0].type, 'begincast');
  assert.equal(events.combatantInfo.length, 1);
  assert.equal(events.combatantInfo[0].level, 100);
  assert.equal(events.damage.length, 1);
  assert.equal(events.damage[0].targetResources.hitPoints, 50000);
  assert.equal(events.healing.length, 1);
  assert.equal(events.healing[0].abilityGameID, 1001223);
  assert.equal(
    eventRequests.find((item) => item.dataType === 'DamageTaken')?.includeResources,
    true
  );
  assert.ok(eventRequests.some((item) => item.dataType === 'Healing'));
  assert.ok(eventRequests.some((item) => item.dataType === 'CombatantInfo'));
  assert.ok(tokenCalls >= 1);
});

test('FFLogsClient 在 401 时刷新令牌并重试一次', async () => {
  let tokenCalls = 0;
  let apiCalls = 0;

  const mockFetch = async (url, options = {}) => {
    if (url === 'https://www.fflogs.com/oauth/token') {
      tokenCalls += 1;
      return jsonResponse({ access_token: `token-${tokenCalls}`, expires_in: 3600 });
    }
    if (url === 'https://www.fflogs.com/api/v2/client') {
      apiCalls += 1;
      if (apiCalls === 1) {
        assert.equal(options.headers.Authorization, 'Bearer token-1');
        return jsonResponse({}, 401);
      }
      assert.equal(options.headers.Authorization, 'Bearer token-2');
      return jsonResponse({ data: { ok: true } });
    }
    throw new Error(`Unexpected fetch: ${url}`);
  };

  const client = new FFLogsClient({
    region: 'www',
    clientId: 'id',
    clientSecret: 'secret',
    fetchImpl: mockFetch,
  });

  const data = await client.graphql('query Ping { ping }', {});
  assert.deepEqual(data, { ok: true });
  assert.equal(tokenCalls, 2);
  assert.equal(apiCalls, 2);
});

test('FFLogsClient.fetchReport 归一化战报、战斗、阶段与含宠物归属的 masterData', async () => {
  const mockFetch = async (url, options = {}) => {
    if (url === 'https://www.fflogs.com/oauth/token') {
      return jsonResponse({ access_token: 'token', expires_in: 3600 });
    }
    if (url === 'https://cn.fflogs.com/api/v2/client') {
      const body = JSON.parse(options.body);
      assert.match(body.query, /query Report/);
      assert.match(body.query, /petOwner/);
      return jsonResponse({
        data: {
          reportData: {
            report: {
              code: 'REPORT',
              title: '测试报告',
              startTime: 1700000000000,
              endTime: 1700000600000,
              fights: [
                {
                  id: 1,
                  name: 'Boss',
                  difficulty: 5,
                  kill: true,
                  startTime: 10000,
                  endTime: 310000,
                  encounterID: 90,
                  phaseTransitions: [
                    { id: 1, startTime: 10000 },
                    { id: 2, startTime: 160000 },
                  ],
                },
              ],
              phases: [
                {
                  encounterID: 90,
                  phases: [
                    { id: 1, name: 'P1: Start', isIntermission: false },
                    { id: 2, name: 'P2: End', isIntermission: true },
                  ],
                },
              ],
              masterData: {
                actors: [
                  {
                    id: 1,
                    name: 'Tank',
                    type: 'Player',
                    subType: 'Paladin',
                    server: 'Test',
                  },
                  {
                    id: 9101,
                    name: 'Eos',
                    type: 'Pet',
                    subType: '',
                    server: '',
                    petOwner: 1,
                  },
                ],
                abilities: [
                  {
                    gameID: 185,
                    name: 'Adloquium',
                    icon: 'i/000000/002801.png',
                    type: 5,
                  },
                ],
              },
            },
          },
        },
      });
    }
    throw new Error(`Unexpected fetch: ${url}`);
  };

  const client = new FFLogsClient({
    region: 'cn',
    clientId: 'id',
    clientSecret: 'secret',
    fetchImpl: mockFetch,
  });

  const report = await client.fetchReport('REPORT');
  assert.equal(report.code, 'REPORT');
  assert.equal(report.title, '测试报告');
  assert.equal(report.fights[0].kill, true);
  assert.equal(report.fights[0].startTime, 10000);
  assert.deepEqual(report.fights[0].phaseTransitions, [
    { id: 1, startTime: 10000 },
    { id: 2, startTime: 160000 },
  ]);
  assert.deepEqual(report.phases, [
    {
      encounterID: 90,
      phases: [
        { id: 1, name: 'P1: Start', isIntermission: false },
        { id: 2, name: 'P2: End', isIntermission: true },
      ],
    },
  ]);
  assert.equal(report.actors[0].subType, 'Paladin');
  assert.equal(report.actors[1].petOwner, 1);
  assert.equal(report.actors[1].type, 'Pet');
  assert.equal(report.abilities[0].gameID, 185);
});
