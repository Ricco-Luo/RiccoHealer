import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeFight, collectActiveEffects } from '../js/analyze.js';
import { buildDemoRaw } from '../js/demo.js';
import { renderTimelineHtml } from '../js/timeline.js';
import { loadFullGameData } from './helpers.js';

const gameData = loadFullGameData();

test('每个玩家×技能单独一行，并绘制叠放覆盖/冷却条、施放图标与 Boss 读条', () => {
  const raw = buildDemoRaw(gameData);

  // 临时加一个辅助技能施法，验证“持续”标签与 support 条样式。
  raw.events.casts.push({
    type: 'cast',
    timestamp: 38000,
    sourceID: 1,
    targetID: 1,
    abilityGameID: 16542,
  });

  const analysis = analyzeFight(raw, gameData);
  const html = renderTimelineHtml(analysis, analysis.gameData, {
    pps: 2.2,
    labelWidth: 224,
  });

  const expectedSkillRows = analysis.party.reduce((sum, player) => {
    const ids = new Set(
      analysis.casts
        .filter((cast) => cast.sourceId === player.id)
        .map((cast) => cast.abilityId)
    );
    return sum + ids.size;
  }, 0);

  assert.equal(
    (html.match(/class="tl-lane tl-lane-skill/g) || []).length,
    expectedSkillRows
  );
  assert.equal(
    (html.match(/class="tl-label tl-label-player-head/g) || []).length,
    analysis.party.length
  );
  assert.equal((html.match(/class="sk-cover/g) || []).length, analysis.casts.length);
  assert.equal((html.match(/class="sk-cd/g) || []).length, analysis.casts.length);
  assert.equal((html.match(/class="sk-icon/g) || []).length, analysis.casts.length);
  assert.equal((html.match(/class="sk-cast/g) || []).length, 0);
  assert.match(html, /class="tl-pinned"/);
  assert.match(html, /class="tl-body"/);
  assert.match(html, /id="tl-head-tracks-view"/);
  assert.match(html, /data-hover="team"/);
  assert.match(html, /data-hover="player"/);
  assert.match(html, /data-hover="skill"/);

  // Boss 读条轨道：输出每个读条的起止点，且和读条配对数量一致。
  assert.equal(
    (html.match(/class="boss-cast-item/g) || []).length,
    analysis.bossCasts.length
  );
  assert.match(html, /class="tl-label tl-label-boss-cast"/);
  assert.match(html, /class="tl-lane tl-lane-boss-cast"/);
  assert.match(html, /读条开始 0:14 → 生效 0:18/);

  // 分P：取自 FF Logs，按阶段切换点铺开
  assert.equal(analysis.phases.length, 3);
  assert.match(html, /class="tl-label tl-label-phase"/);
  assert.match(html, /class="tl-lane tl-lane-phase"/);
  assert.equal((html.match(/class="phase-seg /g) || []).length, 3);
  assert.match(html, /P1: 起手/);
  assert.match(html, /P2: 中场/);
  assert.match(html, /P3: 终盘/);
  assert.equal(
    (html.match(/class="boss-cast-item boss-cast-btn/g) || []).length,
    analysis.bossCasts.length
  );
  assert.match(html, /class="boss-cast-item boss-cast-btn"[^>]*data-mechanic="0"/);

  assert.match(html, /覆盖 20s · CD 120s/);
  assert.match(html, /持续 15s · CD 60s/);
  assert.match(html, /class="sk-cover is-support"/);
  assert.match(html, /tl-hover-line/);

  // 备注仍保留在行的无障碍标签里，不占用行正文。
  assert.match(html, /技能描述为 15 秒；地面效果刷新时实际覆盖可能略长。/);
  assert.match(html, /覆盖 18s/);
});

test('90 级时间轴使用等级 CD / 持续时间，并隐藏未学习的技能', () => {
  const raw = buildDemoRaw(gameData);
  raw.events.combatantInfo.forEach((event) => {
    event.level = 90;
  });
  raw.events.casts.push({
    type: 'cast',
    timestamp: 38000,
    sourceID: 1,
    targetID: 1,
    abilityGameID: 16542,
  });

  const analysis = analyzeFight(raw, gameData);
  assert.equal(analysis.level, 90);
  const html = renderTimelineHtml(analysis, analysis.gameData, {
    pps: 2.2,
    labelWidth: 224,
  });

  assert.match(html, /持续 15s · CD 90s/);
  assert.match(html, /覆盖 10s · CD 60s/);
  assert.doesNotMatch(html, /意气轩昂之策/);

  const effects = collectActiveEffects(
    analysis.statusIntervals,
    new Set(analysis.party.map((player) => player.id)),
    80
  );
  const troubadour = effects.find((effect) => effect.meta.name === '行吟');
  assert.ok(troubadour);
  assert.equal(troubadour.meta.physical, 0.9);
});

test('collectActiveEffects 返回指定时刻的覆盖人数、来源方与效果', () => {
  const analysis = analyzeFight(buildDemoRaw(gameData), gameData);
  const partyIds = new Set(analysis.party.map((player) => player.id));

  const at18 = collectActiveEffects(analysis.statusIntervals, partyIds, 18);
  assert.equal(at18.length, 3);
  const byName = new Map(at18.map((effect) => [effect.meta.name, effect]));
  assert.equal(byName.get('节制').targetCount, 8);
  assert.equal(byName.get('野战治疗阵').targetCount, 8);
  assert.equal(byName.get('雪仇').scope, 'boss');
  assert.equal(byName.get('雪仇').targetCount, 8);

  const at46 = collectActiveEffects(analysis.statusIntervals, partyIds, 46);
  assert.ok(at46.length >= 5);
  assert.ok(at46.some((effect) => effect.targetCount === 1));
  assert.ok(at46.some((effect) => effect.scope === 'boss'));

  assert.equal(
    collectActiveEffects(analysis.statusIntervals, partyIds, 140).length,
    0
  );
});

test('演示战报中武装戍卫的演示时长与动作表一致', () => {
  const raw = buildDemoRaw(gameData);
  const passage = raw.events.buffs.filter(
    (event) =>
      event.type === 'applybuff' &&
      event.abilityGameID === 1000000 + 1176
  );
  assert.ok(passage.length > 0);
  for (const event of passage) {
    assert.equal(event.duration, 18000);
  }
});
