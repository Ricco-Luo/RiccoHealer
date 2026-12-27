/* =========================================================
   时间轴渲染（纯字符串模板）
   - Boss 读条开始 → 结束 / 生效点
   - 机制伤害按钮
   - 团队减伤实际叠层
   - 每名玩家按技能拆分的覆盖 / 冷却叠放条与施放图标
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

const PHASE_LANE_H = 34;
const BOSS_CAST_TOP = 8;
const BOSS_CAST_ROW_H = 30;
const MECH_TOP = 10;
const MECH_ROW_H = 28;
const PLAYER_HEAD_H = 32;
const SKILL_ROW_H = 36;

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

function buildSkillGroups(casts, gameData) {
  const groups = new Map();
  for (const cast of casts) {
    const action = gameData.actionsById.get(cast.abilityId);
    let group = groups.get(cast.abilityId);
    if (!group) {
      group = {
        actionId: cast.abilityId,
        action,
        name: action?.name || cast.name,
        icon: action?.icon || cast.icon,
        casts: [],
        firstTime: cast.time,
      };
      groups.set(cast.abilityId, group);
    }
    group.casts.push(cast);
  }
  return Array.from(groups.values()).sort(
    (a, b) =>
      a.firstTime - b.firstTime ||
      String(a.name).localeCompare(String(b.name), 'zh-CN')
  );
}

function skillBarsHtml(skill, pps, duration) {
  const action = skill.action;
  const coverage = action?.coverage !== false;
  const actionDuration = Number(action?.duration) || 0;
  const cooldown = Number(action?.cooldown) || 0;

  return skill.casts
    .map((cast) => {
      const castTime = Math.min(Math.max(0, cast.time), duration);
      const x = TL_PAD + castTime * pps;
      const coverageEnd = Math.min(duration, castTime + actionDuration);
      const cooldownEnd = Math.min(duration, castTime + cooldown);
      const coverageWidth = Math.max(0, (coverageEnd - castTime) * pps);
      const cooldownWidth = Math.max(0, (cooldownEnd - castTime) * pps);
      const parts = [];

      // 冷却作为底条，覆盖叠在其上：同一行即可同时看到两个终点。
      if (cooldownWidth > 0) {
        parts.push(
          `<div class="sk-cd" style="left:${x}px;width:${Math.max(2, cooldownWidth)}px"></div>`
        );
      }
      if (coverageWidth > 0) {
        parts.push(
          `<div class="sk-cover${coverage ? '' : ' is-support'}" style="left:${x}px;width:${Math.max(2, coverageWidth)}px"></div>`
        );
      }
      parts.push(
        `<span class="sk-icon" style="left:${x}px">${gameIcon(skill.icon, skill.name)}</span>`
      );
      return parts.join('');
    })
    .join('');
}

export function renderTimelineHtml(analysis, gameData, options) {
  const {
    pps,
    labelWidth,
    selectedIndex = null,
    selectedBossCastIndex = null,
  } = options;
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

  /* ---------- FF Logs 分P ---------- */
  const phases = analysis.phases || [];
  const phaseSegments = phases
    .map((phase, index) => {
      const start = Math.min(phase.time, duration);
      const end = Math.min(
        duration,
        phases[index + 1]?.time != null ? phases[index + 1].time : duration
      );
      const x = TL_PAD + start * pps;
      const width = Math.max(2, (end - start) * pps - 2);
      const title = `${fmtTime(start)}–${fmtTime(end)} · ${phase.name}${phase.isIntermission ? '（转场）' : ''}`;
      return `<div class="phase-seg phase-color-${index % 7}${phase.isIntermission ? ' is-intermission' : ''}" data-phase-id="${phase.id}" style="left:${x}px;width:${width}px" title="${escapeHtml(title)}">
        <span>${escapeHtml(phase.name)}</span>
      </div>`;
    })
    .join('');
  const phaseLabel = phases.length
    ? `<div class="tl-label tl-label-phase" style="height:${PHASE_LANE_H}px" title="阶段切换点来自 FF Logs 战报">
        <span class="lane-icon">${icon('flag', 16)}</span>
        <span class="lane-text">
          <span class="lane-title">战斗阶段</span>
          <span class="lane-sub">${phases.length} 个阶段 · 来自 FF Logs</span>
        </span>
      </div>`
    : '';
  const phaseLane = phases.length
    ? `<div class="tl-lane tl-lane-phase" style="height:${PHASE_LANE_H}px">${phaseSegments}</div>`
    : '';

  /* ---------- Boss 读条：开始 → 结束 / 生效点 ---------- */
  const bossCasts = analysis.bossCasts || [];
  const bossCastItems = bossCasts.map((cast) => {
    const name = cast.name || '未知技能';
    const startLabel = fmtTime(cast.start);
    const endLabel = fmtTime(cast.end);
    const x = TL_PAD + Math.min(cast.start, duration) * pps;
    const barWidth = Math.max(2, (cast.end - cast.start) * pps);
    const labelWidth = Math.ceil(
      textWidth(name, 11, 600) +
        textWidth(`读条开始 ${startLabel} → 生效 ${endLabel}`, 10.5, 600) +
        34
    );
    return {
      cast,
      name,
      startLabel,
      endLabel,
      x,
      barWidth,
      labelWidth,
      width: Math.max(labelWidth, barWidth),
    };
  });
  const bossCastRows = assignRows(bossCastItems);
  const bossCastHeight = bossCastItems.length
    ? Math.max(46, BOSS_CAST_TOP + bossCastRows * BOSS_CAST_ROW_H + 8)
    : 0;
  const bossCastLabel = bossCastItems.length
    ? `<div class="tl-label tl-label-boss-cast" style="height:${bossCastHeight}px" title="Boss 读条按 begincast → cast 配对；结束点即技能生效点。">
        <span class="lane-icon">${icon('clock', 16)}</span>
        <span class="lane-text">
          <span class="lane-title">Boss 读条</span>
          <span class="lane-sub">${bossCasts.length} 个读条 · 起止点</span>
        </span>
      </div>`
    : '';
  const bossCastLane = bossCastItems.length
    ? `<div class="tl-lane tl-lane-boss-cast" style="height:${bossCastHeight}px">
        ${bossCastItems
          .map((item, index) => {
            const top = BOSS_CAST_TOP + item.row * BOSS_CAST_ROW_H;
            const matched = Number.isInteger(item.cast.mechanicIndex);
            const selected =
              (matched && item.cast.mechanicIndex === selectedIndex) ||
              (!matched && index === selectedBossCastIndex);
            const clickAttr = matched
              ? `data-mechanic="${item.cast.mechanicIndex}"`
              : `data-boss-cast="${index}"`;
            const aria = `${item.name}，读条开始 ${item.startLabel}，生效 ${item.endLabel}`;
            return `<button type="button" class="boss-cast-item boss-cast-btn${selected ? ' is-selected' : ''}" style="left:${item.x}px;top:${top}px;width:${item.width}px" ${clickAttr} aria-label="${escapeHtml(aria)}">
              <span class="boss-cast-label">
                <span class="boss-cast-name">${escapeHtml(item.name)}</span>
                <span class="boss-cast-time">读条开始 ${item.startLabel} → 生效 ${item.endLabel}</span>
              </span>
              <span class="boss-cast-bar" style="width:${item.barWidth}px"></span>
            </button>`;
          })
          .join('')}
      </div>`
    : '';

  /* ---------- 玩家 / 技能行 ---------- */
  const labelRows = [];
  const trackRows = [];

  for (const player of analysis.party) {
    const casts = analysis.casts.filter((cast) => cast.sourceId === player.id);
    const skills = buildSkillGroups(casts, gameData);
    const headerText = `${player.name} · ${player.jobName} · ${skills.length} 技能 / ${casts.length} 次`;

    labelRows.push(
      `<div class="tl-label tl-label-player-head ${roleClass(player.role)}" data-hover="player" data-player-id="${player.id}" style="height:${PLAYER_HEAD_H}px">
        <span class="job-badge ${roleClass(player.role)}">${escapeHtml(player.job)}</span>
        <span class="lane-text">
          <span class="lane-title">${escapeHtml(player.name)}</span>
          <span class="lane-sub">${escapeHtml(player.jobName)} · ${skills.length} 技能 / ${casts.length} 次</span>
        </span>
      </div>`
    );

    trackRows.push(
      `<div class="tl-lane tl-lane-player-head" data-hover="player" data-player-id="${player.id}" style="height:${PLAYER_HEAD_H}px">${
        casts.length
          ? ''
          : '<span class="lane-empty">本场未检测到减伤技能施放</span>'
      }</div>`
    );

    for (const skill of skills) {
      const action = skill.action;
      const coverageText = action?.coverage === false ? '持续' : '覆盖';
      const durationText = fmtActionSeconds(action?.duration);
      const cooldownText = fmtActionSeconds(action?.cooldown);
      const subText = `${coverageText} ${durationText} · CD ${cooldownText}`;
      const title = `${player.name}（${player.jobName}）· ${skill.name} · ${subText}${action?.note ? ` · ${action.note}` : ''}`;

      labelRows.push(
        `<div class="tl-label tl-label-skill ${roleClass(player.role)}" data-hover="skill" data-action-id="${skill.actionId}" data-player-id="${player.id}" style="height:${SKILL_ROW_H}px" aria-label="${escapeHtml(title)}">
          ${gameIcon(skill.icon, skill.name)}
          <span class="lane-text">
            <span class="lane-title">${escapeHtml(skill.name)}</span>
            <span class="lane-sub">${escapeHtml(subText)}</span>
          </span>
        </div>`
      );

      trackRows.push(
        `<div class="tl-lane tl-lane-skill ${roleClass(player.role)}" data-hover="skill" data-action-id="${skill.actionId}" data-player-id="${player.id}" style="height:${SKILL_ROW_H}px;--skill-row-h:${SKILL_ROW_H}px">${skillBarsHtml(skill, pps, duration)}</div>`
      );
    }
  }

  const mechLabel = `<div class="tl-label tl-label-mechanic" style="height:${mechHeight}px" title="按技能与来源合并的伤害机制；点击任意机制查看减伤覆盖">
    <span class="lane-icon">${icon('timeline', 16)}</span>
    <span class="lane-text">
      <span class="lane-title">机制伤害</span>
      <span class="lane-sub">${analysis.mechanics.length} 个事件</span>
    </span>
  </div>`;

  const coverLabel = `<div class="tl-label tl-label-cover" data-hover="team" style="height:${coverHeight}px">
    <span class="lane-icon">${icon('shield', 16)}</span>
    <span class="lane-text">
      <span class="lane-title">团队减伤</span>
      <span class="lane-sub">${coverage.maxCount ? `实际生效叠层 · 最高 ${coverage.maxCount} 层` : '没有群体减伤覆盖'}</span>
    </span>
  </div>`;

  const selected = Number.isInteger(selectedIndex)
    ? analysis.mechanics[selectedIndex]
    : null;
  const selectedBossCast =
    selected == null && Number.isInteger(selectedBossCastIndex)
      ? bossCasts[selectedBossCastIndex]
      : null;
  const cursorTime = selected != null ? selected.time : selectedBossCast?.end;
  const cursor =
    cursorTime != null
      ? `<div class="tl-cursor" style="left:${TL_PAD + Math.min(cursorTime, duration) * pps}px" aria-hidden="true"></div>`
      : '';

  return `<div class="tl-frame" style="--tl-label-w:${labelWidth}px;--skill-row-h:${SKILL_ROW_H}px" role="group" aria-label="减伤时间轴">
    <div class="tl-pinned">
      <div class="tl-top">
        <div class="tl-corner">
          <span class="tl-corner-title">时间轴</span>
          <span class="tl-corner-sub">${fmtTime(duration)}</span>
        </div>
        <div class="tl-ruler-view" id="tl-ruler-view">
          <div class="tl-ruler" style="width:${innerWidth}px">${tickHtml}</div>
        </div>
      </div>
      <div class="tl-main tl-head-main">
        <div class="tl-labels tl-head-labels">
          ${phaseLabel}
          ${bossCastLabel}
          ${mechLabel}
          ${coverLabel}
        </div>
        <div class="tl-head-tracks-view" id="tl-head-tracks-view">
          <div class="tl-head-tracks" style="width:${innerWidth}px">
            <div class="tl-grid" aria-hidden="true">${gridHtml}</div>
            ${phaseLane}
            ${bossCastLane}
            <div class="tl-lane tl-lane-mechanic" style="height:${mechHeight}px">
              ${mechLines}
              ${mechButtons}
            </div>
            <div class="tl-lane tl-lane-cover" data-hover="team" style="height:${coverHeight}px">
              ${coverSegments}
            </div>
            <div class="tl-hover-line" id="tl-hover-line" hidden></div>
            ${cursor}
          </div>
        </div>
      </div>
    </div>
    <div class="tl-body" id="tl-body">
      <div class="tl-main tl-body-main">
        <div class="tl-labels tl-body-labels">
          ${labelRows.join('')}
        </div>
        <div class="tl-tracks-view" id="tl-tracks-view">
          <div class="tl-tracks" style="width:${innerWidth}px">
            <div class="tl-grid" aria-hidden="true">${gridHtml}</div>
            ${trackRows.join('')}
            <div class="tl-hover-line" id="tl-hover-line-body" hidden></div>
            ${cursor}
          </div>
        </div>
      </div>
    </div>
  </div>`;
}
