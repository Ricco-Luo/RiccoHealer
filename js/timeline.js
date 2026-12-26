/* =========================================================
   时间轴渲染（纯字符串模板）
   - 机制伤害按钮
   - 团队减伤覆盖条
   - 每名玩家的防御技能施法
   ========================================================= */

import {
  escapeHtml,
  fmtNumber,
  fmtTime,
  gameIcon,
  icon,
  roleClass,
  statusDisplayName,
  textWidth,
} from './utils.js';

export const TL_PAD = 16;
export const TL_RIGHT_TAIL = 200;

const MECH_TOP = 10;
const MECH_ROW_H = 28;
const CAST_TOP = 4;
const CAST_ROW_H = 38;

function fmtActionSeconds(value) {
  const seconds = Number(value);
  if (!Number.isFinite(seconds)) return '—';
  return `${Number.isInteger(seconds) ? seconds : seconds.toFixed(1)}s`;
}

function assignRows(items, gap = 2) {
  const rowEnds = [];
  for (const item of items) {
    let row = -1;
    for (let index = 0; index < rowEnds.length; index += 1) {
      if (rowEnds[index] + gap <= item.x) {
        row = index;
        break;
      }
    }
    if (row === -1) {
      row = rowEnds.length;
      rowEnds.push(0);
    }
    item.row = row;
    rowEnds[row] = Math.max(rowEnds[row], item.x + item.width);
  }
  return rowEnds.length;
}

function chooseTickStep(pps) {
  const steps = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600];
  for (const step of steps) {
    if (step * pps >= 44) return step;
  }
  return 600;
}

export function renderTimelineHtml(analysis, gameData, options) {
  const { pps, labelWidth, selectedIndex = null } = options;
  const duration = Math.max(1, Number(analysis.meta.duration) || 1);
  const innerWidth = Math.ceil(TL_PAD + duration * pps + TL_RIGHT_TAIL);
  const statusesById = gameData.statusesById;

  /* ---------- 时间刻度 ---------- */
  const tickStep = chooseTickStep(pps);
  const tickValues = [];
  for (let t = 0; t <= duration + 1e-6; t += tickStep) {
    tickValues.push(Math.round(t * 1000) / 1000);
  }
  const tickHtml = tickValues
    .map((t) => {
      const x = TL_PAD + t * pps;
      return `<i class="tl-tick" style="left:${x}px"><span>${fmtTime(t)}</span></i>`;
    })
    .join('');
  const gridHtml = tickValues
    .map((t) => `<i style="left:${TL_PAD + t * pps}px"></i>`)
    .join('');

  /* ---------- 机制 ---------- */
  const mechItems = analysis.mechanics.map((mechanic) => {
    const timeLabel = fmtTime(mechanic.time);
    const width = Math.ceil(
      52 + textWidth(timeLabel, 11, 600) + textWidth(mechanic.name, 12, 600)
    );
    const x = TL_PAD + Math.min(mechanic.time, duration) * pps;
    const coveredText = `${mechanic.coveredTargets}/${mechanic.targetCount}`;
    return {
      mechanic,
      x,
      width,
      timeLabel,
      title: `${timeLabel} ${mechanic.name} · 命中 ${mechanic.targetCount} 人 · 覆盖 ${coveredText} · 原始 ${fmtNumber(mechanic.raw)}`,
    };
  });
  const mechRows = assignRows(mechItems);
  const mechHeight = Math.max(50, MECH_TOP + mechRows * MECH_ROW_H + 8);

  const mechLines = mechItems
    .map((item) => `<i class="mech-line" style="left:${item.x}px"></i>`)
    .join('');

  const mechButtons = mechItems
    .map((item) => {
      const selected = item.mechanic.index === selectedIndex;
      const top = MECH_TOP + item.row * MECH_ROW_H;
      return `<button type="button" class="mech-btn${selected ? ' is-selected' : ''}" style="left:${item.x}px;top:${top}px" data-mechanic="${item.mechanic.index}" title="${escapeHtml(item.title)}" aria-label="${escapeHtml(item.title)}">
        <span class="mech-dot" aria-hidden="true"></span>
        <span class="mech-time">${escapeHtml(item.timeLabel)}</span>
        <span class="mech-name">${escapeHtml(item.mechanic.name)}</span>
      </button>`;
    })
    .join('');

  /* ---------- 团队减伤覆盖（叠加层数） ---------- */
  const coverage = analysis.coverageTimeline || { segments: [], maxCount: 0 };
  const coverHeight = 70;
  const maxCoverCount = Math.max(1, coverage.maxCount);
  const coverSegments = coverage.segments
    .map((segment) => {
      const names = new Set();
      for (const index of segment.barIndices || []) {
        const bar = analysis.coverageBars[index];
        if (!bar) continue;
        const meta = statusesById.get(bar.statusId);
        if (meta) names.add(statusDisplayName(meta));
      }
      const nameList = Array.from(names);
      const nameText =
        nameList.slice(0, 6).join('、') + (nameList.length > 6 ? ' 等' : '');
      const x = TL_PAD + Math.min(segment.start, duration) * pps;
      const width = Math.max(2, (segment.end - segment.start) * pps);
      const height = 10 + Math.round((segment.count / maxCoverCount) * 30);
      const title = `${fmtTime(segment.start)}–${fmtTime(segment.end)} · ${segment.count} 层覆盖${nameText ? ` · ${nameText}` : ''}`;
      return `<div class="cov-seg" style="left:${x}px;width:${width}px;height:${height}px" title="${escapeHtml(title)}"></div>`;
    })
    .join('');

  /* ---------- 玩家施法轨道 ---------- */
  const playerLanes = analysis.party.map((player) => {
    const casts = analysis.casts.filter((cast) => cast.sourceId === player.id);
    const items = casts.map((cast) => {
      const action = gameData.actionsById.get(cast.abilityId);
      const coverageText = action?.coverage === false ? '持续' : '覆盖';
      const durationText = fmtActionSeconds(action?.duration);
      const cooldownText = fmtActionSeconds(action?.cooldown);
      const mainWidth = Math.ceil(textWidth(cast.name, 11, 600) + 45);
      const metaWidth = Math.ceil(
        textWidth(`${coverageText} ${durationText}`, 10, 600) +
          textWidth(`冷却 ${cooldownText}`, 10, 600) +
          24
      );
      const x = TL_PAD + Math.min(cast.time, duration) * pps;
      const timingText = `${coverageText} ${durationText} · 冷却 ${cooldownText}`;
      return {
        cast,
        action,
        coverageText,
        durationText,
        cooldownText,
        x,
        width: Math.max(mainWidth, metaWidth),
        title: `${fmtTime(cast.time)} · ${player.name}（${player.jobName}）施放 ${cast.name} · ${timingText}${action?.note ? ` · ${action.note}` : ''}`,
      };
    });
    const rows = items.length ? assignRows(items) : 0;
    const height = items.length
      ? Math.max(40, CAST_TOP + rows * CAST_ROW_H + 6)
      : 36;

    const pills = items
      .map((item) => {
        const top = CAST_TOP + item.row * CAST_ROW_H;
        const supportClass = item.action?.coverage === false ? ' is-support' : '';
        return `<div class="cast-pill ${roleClass(player.role)}" style="left:${item.x}px;top:${top}px;min-width:${item.width}px" title="${escapeHtml(item.title)}">
          <span class="cast-main">${gameIcon(item.cast.icon, item.action?.name || item.cast.name)}<span class="cast-name">${escapeHtml(item.cast.name)}</span></span>
          <span class="cast-meta"><span class="cast-coverage${supportClass}">${escapeHtml(item.coverageText)} ${escapeHtml(item.durationText)}</span><span class="cast-cooldown">冷却 ${escapeHtml(item.cooldownText)}</span></span>
        </div>`;
      })
      .join('');

    return {
      player,
      height,
      pills,
      count: casts.length,
    };
  });

  /* ---------- 标签 ---------- */
  const mechLabel = `<div class="tl-label tl-label-mechanic" style="height:${mechHeight}px" title="按技能与来源合并的伤害机制；点击任意机制查看减伤覆盖">
    <span class="lane-icon">${icon('timeline', 16)}</span>
    <span class="lane-text">
      <span class="lane-title">机制伤害</span>
      <span class="lane-sub">${analysis.mechanics.length} 个事件</span>
    </span>
  </div>`;

  const coverLabel = `<div class="tl-label tl-label-cover" style="height:${coverHeight}px" title="团队减伤叠层：对 2 名以上队员生效的减伤/护盾，以及 Boss 身上的目标减。">
    <span class="lane-icon">${icon('shield', 16)}</span>
    <span class="lane-text">
      <span class="lane-title">团队减伤</span>
      <span class="lane-sub">${coverage.maxCount ? `叠加层数 · 最高 ${coverage.maxCount} 层` : '没有群体减伤覆盖'}</span>
    </span>
  </div>`;

  const playerLabels = playerLanes
    .map(
      (lane) => `<div class="tl-label tl-label-player" style="height:${lane.height}px" title="${escapeHtml(`${lane.player.name} · ${lane.player.jobName}`)}">
        <span class="job-badge ${roleClass(lane.player.role)}">${escapeHtml(lane.player.job)}</span>
        <span class="lane-text">
          <span class="lane-title">${escapeHtml(lane.player.name)}</span>
          <span class="lane-sub">${escapeHtml(lane.player.jobName)}</span>
        </span>
      </div>`
    )
    .join('');

  /* ---------- 轨道 ---------- */
  const playerTracks = playerLanes
    .map(
      (lane) => `<div class="tl-lane tl-lane-player" style="height:${lane.height}px">${
        lane.count ? lane.pills : '<span class="lane-empty">本场未检测到减伤技能施放</span>'
      }</div>`
    )
    .join('');

  const selected = Number.isInteger(selectedIndex)
    ? analysis.mechanics[selectedIndex]
    : null;
  const cursor =
    selected != null
      ? `<div class="tl-cursor" style="left:${TL_PAD + Math.min(selected.time, duration) * pps}px" aria-hidden="true"></div>`
      : '';

  return `<div class="tl-frame" style="--tl-label-w:${labelWidth}px" role="group" aria-label="减伤时间轴">
    <div class="tl-top">
      <div class="tl-corner">
        <span class="tl-corner-title">时间轴</span>
        <span class="tl-corner-sub">${fmtTime(duration)}</span>
      </div>
      <div class="tl-ruler-view" id="tl-ruler-view">
        <div class="tl-ruler" style="width:${innerWidth}px">${tickHtml}</div>
      </div>
    </div>
    <div class="tl-main">
      <div class="tl-labels">
        ${mechLabel}
        ${coverLabel}
        ${playerLabels}
      </div>
      <div class="tl-tracks-view" id="tl-tracks-view">
        <div class="tl-tracks" style="width:${innerWidth}px">
          <div class="tl-grid" aria-hidden="true">${gridHtml}</div>
          <div class="tl-lane tl-lane-mechanic" style="height:${mechHeight}px">
            ${mechLines}
            ${mechButtons}
          </div>
          <div class="tl-lane tl-lane-cover" style="height:${coverHeight}px">
            ${coverSegments}
          </div>
          ${playerTracks}
          ${cursor}
        </div>
      </div>
    </div>
  </div>`;
}
