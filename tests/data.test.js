import test from 'node:test';
import assert from 'node:assert/strict';
import { loadFullGameData } from './helpers.js';

test('内置数据表包含关键职业、技能与状态', () => {
  const gameData = loadFullGameData();

  assert.equal(gameData.jobs.SCH.role, 'healer');
  assert.equal(gameData.jobs.SCH.name, '学者');
  assert.equal(gameData.jobs.WHM.role, 'healer');
  assert.equal(gameData.jobs.PLD.role, 'tank');

  assert.equal(gameData.actionsById.get(7535).name, '雪仇');
  assert.equal(gameData.actionsById.get(16536).name, '节制');
  assert.equal(gameData.actionNames.get(16536), '节制');

  assert.equal(gameData.statusesById.get(1193).name, '雪仇');
  assert.equal(gameData.statusesById.get(1193).physical, 0.9);
  assert.equal(gameData.statusesById.get(1193).magical, 0.9);
  assert.equal(gameData.statusesById.get(1193).friendly, false);
  assert.equal(gameData.statusesById.get(299).name, '野战治疗阵');
  assert.equal(gameData.statusesById.get(2711).alias, '疾风怒涛之计');
  assert.equal(gameData.statusesById.get(3903).kind, 'shield');
});
