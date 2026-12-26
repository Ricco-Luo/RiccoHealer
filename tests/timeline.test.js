import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeFight } from '../js/analyze.js';
import { buildDemoRaw } from '../js/demo.js';
import { renderTimelineHtml } from '../js/timeline.js';
import { loadFullGameData } from './helpers.js';

const gameData = loadFullGameData();

test('施法卡片同时标注覆盖 / 持续时间和冷却时间', () => {
  const raw = buildDemoRaw(gameData);

  // 临时加一个辅助技能施法，验证“持续”标签与 support 样式。
  raw.events.casts.push({
    type: 'cast',
    timestamp: 38000,
    sourceID: 1,
    targetID: 1,
    abilityGameID: 16542,
  });

  const analysis = analyzeFight(raw, gameData);
  const html = renderTimelineHtml(analysis, gameData, {
    pps: 2.2,
    labelWidth: 224,
  });

  assert.equal((html.match(/class="cast-pill/g) || []).length, analysis.casts.length);
  assert.match(html, /覆盖 20s/);
  assert.match(html, /冷却 120s/);
  assert.match(html, /覆盖 15s/);
  assert.match(html, /冷却 60s/);
  assert.match(html, /class="cast-coverage is-support">持续 15s/);

  // 备注进入悬浮提示，不占用卡片正文
  assert.match(html, /技能描述为 15 秒；地面效果刷新时实际覆盖可能略长。/);
  assert.match(html, /覆盖 18s/);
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
