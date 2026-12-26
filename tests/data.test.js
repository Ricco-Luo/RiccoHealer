import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveGameDataForLevel } from '../js/data.js';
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

  assert.equal(gameData.actionsById.get(7535).duration, 15);
  assert.equal(gameData.actionsById.get(7535).cooldown, 60);
  assert.equal(gameData.actionsById.get(7535).coverage, true);
  assert.equal(gameData.actionsById.get(188).duration, 15);
  assert.equal(gameData.actionsById.get(188).cooldown, 30);
  assert.equal(gameData.actionsById.get(16536).duration, 20);
  assert.equal(gameData.actionsById.get(16542).duration, 15);
  assert.equal(gameData.actionsById.get(16542).cooldown, 60);
  assert.equal(gameData.actionsById.get(16542).coverage, false);
  assert.equal(gameData.actionsById.get(24291).cooldown, 1.5);

  for (const action of gameData.actions) {
    assert.ok(Number.isFinite(action.duration), `${action.name} duration`);
    assert.ok(Number.isFinite(action.cooldown), `${action.name} cooldown`);
    assert.ok(Number.isFinite(action.minLevel), `${action.name} minLevel`);
    assert.ok(action.minLevel >= 1 && action.minLevel <= 100, `${action.name} minLevel range`);
    assert.equal(typeof action.coverage, 'boolean', `${action.name} coverage`);
    assert.ok(action.duration > 0, `${action.name} duration > 0`);
    assert.ok(action.cooldown > 0, `${action.name} cooldown > 0`);
  }
});

test('resolveGameDataForLevel 按官方特性覆盖 CD、持续与减伤', () => {
  const gameData = loadFullGameData();
  const lv90 = resolveGameDataForLevel(gameData, 90);
  const lv100 = resolveGameDataForLevel(gameData, 100);

  assert.equal(lv90.level, 90);
  assert.equal(lv90.actionsById.get(16542).cooldown, 90);
  assert.equal(lv100.actionsById.get(16542).cooldown, 60);
  assert.equal(lv90.actionsById.get(16542).minLevel, 74);

  assert.equal(lv90.actionsById.get(7535).duration, 10);
  assert.equal(lv90.actionsById.get(7549).duration, 10);
  assert.equal(lv90.actionsById.get(7560).duration, 10);
  assert.equal(lv100.actionsById.get(7535).duration, 15);

  assert.equal(lv90.actionsById.get(3585).cooldown, 90);
  assert.equal(resolveGameDataForLevel(gameData, 87).actionsById.get(3585).cooldown, 120);
  assert.equal(lv90.actionsById.get(7405).cooldown, 90);
  assert.equal(resolveGameDataForLevel(gameData, 87).actionsById.get(7405).cooldown, 120);

  assert.equal(lv90.statusesById.get(1934).physical, 0.9);
  assert.equal(lv90.statusesById.get(1934).magical, 0.9);
  assert.equal(lv100.statusesById.get(1934).physical, 0.85);
  assert.equal(lv90.statusesById.get(1951).magical, 0.9);
  assert.equal(lv90.statusesById.get(1826).physical, 0.9);

  assert.equal(resolveGameDataForLevel(gameData, 73).actionsById.get(3542).duration, 4);
  assert.equal(resolveGameDataForLevel(gameData, 74).actionsById.get(3542).duration, 6);
  assert.equal(resolveGameDataForLevel(gameData, 81).actionsById.get(7382).duration, 6);
  assert.equal(resolveGameDataForLevel(gameData, 82).actionsById.get(7382).duration, 8);
  assert.equal(resolveGameDataForLevel(gameData, 81).actionsById.get(16464).duration, 6);

  // 未命中等级覆盖时回退，不修改原始满级数据
  assert.equal(resolveGameDataForLevel(gameData, 0).actionsById.get(16542).cooldown, 60);
  assert.notEqual(lv90.actionsById.get(16542), gameData.actionsById.get(16542));
});
