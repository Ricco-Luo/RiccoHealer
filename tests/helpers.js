import { readFileSync } from 'node:fs';
import { buildGameData } from '../js/data.js';

let cached = null;

/** 读取项目内置的数据表，供 Node 测试直接构造运行时索引 */
export function loadFullGameData() {
  if (cached) return cached;
  const read = (name) =>
    JSON.parse(readFileSync(new URL(`../data/${name}`, import.meta.url), 'utf8'));
  cached = buildGameData({
    jobs: read('jobs.json'),
    actions: read('actions.json'),
    statuses: read('statuses.json'),
    names: read('action-names.json'),
    levels: read('levels.json'),
  });
  return cached;
}
