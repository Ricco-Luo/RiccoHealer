/* =========================================================
   RiccoHealer 应用控制器
   - 首页 / 导入 / 复盘视图
   - FF Logs 导入
   - 时间轴交互、详情面板、事件表
   - 设置对话框与本地凭证
   ========================================================= */

import { loadGameData } from './data.js';
import { parseReportUrl, FFLogsClient } from './fflogs.js';
import { analyzeFight, collectActiveEffects } from './analyze.js';
import { buildDemoRaw } from './demo.js';
import { renderTimelineHtml, TL_PAD, TL_RIGHT_TAIL } from './timeline.js';
import { resourcesAt } from './resources.js';
import {
  clamp,
  debounce,
  escapeHtml,
  fmtCompact,
  fmtNumber,
  fmtPercent,
  fmtSeconds,
  fmtTime,
  gameIcon,
  icon,
  roleClass,
  statusDisplayIcon,
  statusDisplayName,
  statusEffectText,
} from './utils.js';

const CREDENTIALS_KEY = 'riccohealer.fflogs.credentials.v1';
const GITHUB_URL = 'https://github.com/Ricco-Luo/RiccoHealer';
const MIN_PPS = 0.2;
const MAX_PPS = 40;
const LABEL_BREAKPOINT = 760;
const LABEL_DESKTOP = 224;
const LABEL_MOBILE = 132;

let hoverRaf = 0;
let lastHoverPoint = null;

const state = {
  gameData: null,
  view: 'boot',
  credentials: { clientId: '', clientSecret: '' },
  landingUrl: '',
  error: '',
  report: null,
  rawFight: null,
  analysis: null,
  client: null,
  clientSignature: '',
  isDemo: false,
  selectedFightId: null,
  selection: null,
  bossCastSelection: null,
  zoom: { pps: 0, mode: 'default' },
  fitPps: 0,
  timelineScroll: 0,
  tableFilter: 'all',
  tableQuery: '',
  requestSeq: 0,
  busy: false,
};

const appEl = document.getElementById('app');
const loadingOverlay = document.getElementById('loading-overlay');
const loadingTextEl = document.getElementById('loading-text');
const toastRoot = document.getElementById('toast-root');
const settingsDialog = document.getElementById('settings-dialog');
const settingsForm = document.getElementById('settings-form');
const clientIdInput = document.getElementById('client-id');
const clientSecretInput = document.getElementById('client-secret');
const settingsMessage = document.getElementById('settings-message');
const secretToggle = document.getElementById('secret-toggle');
const clearCredsButton = document.getElementById('clear-creds');

/* =========================================================
   启动
   ========================================================= */

async function init() {
  bindGlobalEvents();
  state.credentials = readCredentials();
  try {
    state.gameData = await loadGameData();
  } catch (error) {
    renderBootError(error);
    return;
  }
  renderLanding();
}

function bindGlobalEvents() {
  document.addEventListener('click', onDocumentClick);
  document.addEventListener('submit', onDocumentSubmit);
  document.addEventListener('input', onDocumentInput);
  document.addEventListener('change', onDocumentChange);
  document.addEventListener('keydown', onDocumentKeydown);
  window.addEventListener('resize', debounce(handleResize, 160));
  window.addEventListener('scroll', hideTimelineHover, { passive: true });

  if (secretToggle) {
    secretToggle.addEventListener('click', toggleSecretVisibility);
  }
  if (clearCredsButton) {
    clearCredsButton.addEventListener('click', clearCredentials);
  }
  if (settingsDialog) {
    settingsDialog.addEventListener('click', (event) => {
      if (event.target === settingsDialog) closeSettings();
    });
    settingsDialog.addEventListener('close', () => {
      resetSecretVisibility();
    });
  }
}

function renderBootError(error) {
  state.view = 'boot';
  appEl.innerHTML = `<div class="boot boot-error">
    <img class="boot-logo" src="./assets/logo.svg" alt="" width="56" height="56">
    <p class="boot-title">无法载入 RiccoHealer</p>
    <p class="boot-message">${escapeHtml(error?.message || '未知错误')}</p>
    <button type="button" class="btn btn-primary" data-action="reload">${icon('refresh', 16)} 重新加载</button>
  </div>`;
}

/* =========================================================
   通用 UI 工具
   ========================================================= */

function readCredentials() {
  try {
    const raw = localStorage.getItem(CREDENTIALS_KEY);
    if (!raw) return { clientId: '', clientSecret: '' };
    const data = JSON.parse(raw);
    return {
      clientId: String(data?.clientId || ''),
      clientSecret: String(data?.clientSecret || ''),
    };
  } catch {
    return { clientId: '', clientSecret: '' };
  }
}

function writeCredentials(credentials) {
  try {
    localStorage.setItem(CREDENTIALS_KEY, JSON.stringify(credentials));
    return true;
  } catch {
    return false;
  }
}

function hasCredentials() {
  return Boolean(state.credentials.clientId && state.credentials.clientSecret);
}

function credentialStatusHtml() {
  const ok = hasCredentials();
  return `<span class="status-dot${ok ? ' is-on' : ''}" aria-hidden="true"></span><span>${ok ? '已配置 API 凭证' : '尚未配置 API 凭证'}</span>`;
}

function updateCredentialUi() {
  document.querySelectorAll('[data-cred-status]').forEach((element) => {
    element.innerHTML = credentialStatusHtml();
  });
}

function toast(message, type = 'info', duration = 3600) {
  if (!toastRoot) return;
  const element = document.createElement('div');
  element.className = `toast toast-${type}`;
  const iconName = type === 'error' ? 'alert' : type === 'success' ? 'check' : 'info';
  element.innerHTML = `${icon(iconName, 16)}<span>${escapeHtml(message)}</span>`;
  toastRoot.appendChild(element);
  requestAnimationFrame(() => element.classList.add('is-visible'));
  window.setTimeout(() => {
    element.classList.remove('is-visible');
    window.setTimeout(() => element.remove(), 260);
  }, duration);
}

function showLoading(text) {
  if (loadingTextEl) loadingTextEl.textContent = text || '正在解析战报…';
  if (loadingOverlay) loadingOverlay.hidden = false;
  document.body.classList.add('is-busy');
}

function hideLoading() {
  if (loadingOverlay) loadingOverlay.hidden = true;
  document.body.classList.remove('is-busy');
}

function setLoadingText(text) {
  if (loadingTextEl) loadingTextEl.textContent = text;
}

function formatDate(ms) {
  if (!ms) return '';
  const date = new Date(ms);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (value) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function damageTypeLabel(type) {
  if (type === 'physical') return '物理伤害';
  if (type === 'magical') return '魔法伤害';
  if (type === 'unknown') return '未知类型';
  return '暗属性 / 未知';
}

function coverageTone(mechanic) {
  if (!mechanic || !mechanic.targetCount) return 'none';
  if (mechanic.coveredTargets >= mechanic.targetCount) return 'full';
  if (mechanic.coveredTargets > 0) return 'partial';
  return 'none';
}

/* =========================================================
   凭证对话框
   ========================================================= */

function openSettings() {
  if (!settingsDialog) return;
  if (clientIdInput) clientIdInput.value = state.credentials.clientId || '';
  if (clientSecretInput) clientSecretInput.value = state.credentials.clientSecret || '';
  resetSecretVisibility();
  setSettingsMessage('');
  const help = settingsDialog.querySelector('details');
  if (help) help.open = !hasCredentials();
  if (typeof settingsDialog.showModal === 'function') {
    if (!settingsDialog.open) settingsDialog.showModal();
  } else {
    settingsDialog.setAttribute('open', '');
  }
  if (clientIdInput) clientIdInput.focus();
}

function closeSettings() {
  if (settingsDialog && settingsDialog.open) settingsDialog.close();
}

function resetSecretVisibility() {
  if (clientSecretInput) clientSecretInput.type = 'password';
  if (secretToggle) {
    secretToggle.textContent = '显示';
    secretToggle.setAttribute('aria-pressed', 'false');
    secretToggle.setAttribute('aria-label', '显示 Client Secret');
  }
}

function toggleSecretVisibility() {
  if (!clientSecretInput || !secretToggle) return;
  const show = clientSecretInput.type === 'password';
  clientSecretInput.type = show ? 'text' : 'password';
  secretToggle.textContent = show ? '隐藏' : '显示';
  secretToggle.setAttribute('aria-pressed', String(show));
  secretToggle.setAttribute('aria-label', show ? '隐藏 Client Secret' : '显示 Client Secret');
}

function setSettingsMessage(text, isError = false) {
  if (!settingsMessage) return;
  settingsMessage.textContent = text;
  settingsMessage.classList.toggle('is-error', isError);
}

function handleSettingsSave() {
  const clientId = (clientIdInput?.value || '').trim();
  const clientSecret = (clientSecretInput?.value || '').trim();
  if (!clientId || !clientSecret) {
    setSettingsMessage('请同时填写 Client ID 与 Client Secret。', true);
    return;
  }

  state.credentials = { clientId, clientSecret };
  const stored = writeCredentials(state.credentials);
  state.client = null;
  state.clientSignature = '';
  updateCredentialUi();
  closeSettings();
  toast(
    stored
      ? 'API 凭证已保存'
      : '凭证已在本次会话生效，但浏览器阻止了本地存储，刷新后需要重新填写',
    stored ? 'success' : 'error',
    stored ? 3200 : 5200
  );

  if (state.view === 'landing' && state.error && state.error.includes('凭证')) {
    state.error = '';
    renderLanding();
  }
}

function clearCredentials() {
  state.credentials = { clientId: '', clientSecret: '' };
  state.client = null;
  state.clientSignature = '';
  try {
    localStorage.removeItem(CREDENTIALS_KEY);
  } catch {
    /* 忽略浏览器限制 */
  }
  if (clientIdInput) clientIdInput.value = '';
  if (clientSecretInput) clientSecretInput.value = '';
  updateCredentialUi();
  setSettingsMessage('已清除本机保存的 API 凭证。', false);
  toast('API 凭证已清除', 'info');
}

/* =========================================================
   首页
   ========================================================= */

function topbarHtml() {
  return `<header class="topbar">
    <div class="topbar-inner">
      <a class="brand" href="#" data-action="home" aria-label="RiccoHealer 首页">
        <img class="brand-logo" src="./assets/logo.svg" alt="" width="34" height="34">
        <span class="brand-name">Ricco<span>Healer</span></span>
      </a>
      <div class="topbar-actions">
        <a class="topbar-link" href="${GITHUB_URL}" target="_blank" rel="noopener noreferrer">GitHub ${icon('external', 14)}</a>
        <button type="button" class="btn btn-soft btn-sm" data-action="open-settings">${icon('settings', 16)}<span class="hide-sm">API 凭证</span></button>
      </div>
    </div>
  </header>`;
}

function footerHtml() {
  return `<footer class="site-footer">
    <div class="footer-inner">
      <p>RiccoHealer v0.7.1 · 非官方 FFXIV 复盘工具 · 与 Square Enix / FF Logs 无关联</p>
      <p class="footer-links">
        <a href="${GITHUB_URL}" target="_blank" rel="noopener noreferrer">GitHub</a>
        <a href="${GITHUB_URL}/blob/main/README.md" target="_blank" rel="noopener noreferrer">使用说明</a>
        <a href="https://www.fflogs.com/" target="_blank" rel="noopener noreferrer">FF Logs</a>
      </p>
    </div>
  </footer>`;
}

function renderLanding() {
  hideTimelineHover();
  if (!state.gameData) return;
  state.view = 'landing';
  document.title = 'RiccoHealer · FF14 减伤复盘';
  appEl.innerHTML = `${topbarHtml()}
    <main class="landing" id="main">
      <section class="landing-hero">
        <div class="hero-copy">
          <p class="kicker"><span class="kicker-dot" aria-hidden="true"></span>FFXIV · FF LOGS REVIEW</p>
          <h1>把一场战报，<br>读成清晰的<span class="text-gradient">减伤时间轴</span>。</h1>
          <p class="lead">导入 FF Logs 链接，自动汇总 Boss 读条、分P与伤害机制、团队减伤覆盖与每位玩家的技能轨道；点击机制查看逐人状态减伤、技能前后血量与盾量，悬停玩家行看职业资源。</p>
          <ul class="hero-points">
            <li>${icon('timeline', 17)}<span>Boss 读条、分P、机制与技能覆盖同屏</span></li>
            <li>${icon('clock', 17)}<span>按战报等级应用 CD、减伤与持续时间</span></li>
            <li>${icon('shield', 17)}<span>每次机制显示逐人减伤、血量与盾量</span></li>
            <li>${icon('users', 17)}<span>按玩家复盘，定位漏减伤的人</span></li>
          </ul>
          <div class="hero-cta">
            <button type="button" class="btn btn-primary btn-lg" data-action="demo">${icon('play', 18)} 先看演示战报</button>
            <a class="btn btn-ghost btn-lg" href="${GITHUB_URL}" target="_blank" rel="noopener noreferrer">${icon('code', 18)} GitHub 仓库</a>
          </div>
          <p class="hero-note">${icon('lock', 14)} 纯前端工具：凭证与战报数据只在你的浏览器中处理</p>
        </div>

        <div class="import-card card">
          <div class="import-glow" aria-hidden="true"></div>
          <div class="import-head">
            <p class="eyebrow">IMPORT</p>
            <h2>导入 FF Logs 战报</h2>
            <p class="muted">粘贴包含战斗编号的战报链接，开始复盘。</p>
          </div>
          ${
            state.analysis
              ? `<button type="button" class="continue-banner" data-action="continue-review">${icon('arrowRight', 15)}<span>继续上次复盘：${escapeHtml(state.rawFight?.fight?.name || state.report?.title || '战报')}</span></button>`
              : ''
          }
          <form id="import-form" class="import-form" novalidate>
            <label class="field-label" for="report-url">战报链接</label>
            <div class="url-row">
              <input id="report-url" name="url" type="url" inputmode="url" spellcheck="false" autocomplete="off" placeholder="https://cn.fflogs.com/reports/AbCdEfGh?fight=last" value="${escapeHtml(state.landingUrl)}">
              <button type="submit" class="btn btn-primary" id="import-submit">${icon('upload', 17)} 解析战报</button>
            </div>
            <p class="field-hint">支持 <code>cn.fflogs.com</code> 与 <code>www.fflogs.com</code>。链接可带 <code>?fight=编号</code> 或 <code>?fight=last</code>；省略 fight 时会自动选择最后一场击杀。</p>
          </form>
          <div class="import-api">
            <div class="api-status" data-cred-status>${credentialStatusHtml()}</div>
            <button type="button" class="btn btn-soft btn-sm" data-action="open-settings">${icon('settings', 15)} 配置凭证</button>
          </div>
          ${state.error ? `<div class="alert alert-danger import-error" role="alert">${icon('alert', 18)}<div>${escapeHtml(state.error)}</div></div>` : ''}
          <div class="import-foot">
            <span>${icon('lock', 13)} 凭证仅保存在本机</span>
            <span>${icon('info', 13)} 支持国服 / 国际服</span>
          </div>
        </div>
      </section>

      <section class="feature-grid" aria-label="功能">
        <article class="feature-card card">
          <div class="feature-icon feature-icon-gold">${icon('timeline', 21)}</div>
          <h3>机制时间轴</h3>
          <p>Boss 的读条、分P与伤害机制按真实时间铺开，缩放浏览全程；点击机制或 Boss 读条，立即查看逐人血量、盾量与减伤安排。</p>
        </article>
        <article class="feature-card card">
          <div class="feature-icon feature-icon-teal">${icon('shield', 21)}</div>
          <h3>减伤覆盖</h3>
          <p>读取 Buff / Debuff 与战斗员等级事件，按战报等级应用数值，自动判断每个机制生效的团队减伤与护盾。</p>
        </article>
        <article class="feature-card card">
          <div class="feature-icon feature-icon-rose">${icon('users', 21)}</div>
          <h3>逐人复盘</h3>
          <p>每位玩家的每个技能各占一行，方形图标为行高减 2px 并盖在施放起点，覆盖叠在冷却底条上；页面滚动到玩家技能区时，阶段 / 读条 / 机制 / 团队减伤固定在导航栏下方。</p>
        </article>
      </section>
    </main>
    ${footerHtml()}`;
}

/* =========================================================
   导入与加载
   ========================================================= */

function handleImportSubmit() {
  if (state.busy) return;
  const input = document.getElementById('report-url');
  const url = (input?.value || '').trim();
  state.landingUrl = url;

  let parsed;
  try {
    parsed = parseReportUrl(url);
    state.error = '';
  } catch (error) {
    state.error = error instanceof Error ? error.message : String(error);
    renderLanding();
    return;
  }

  if (!hasCredentials()) {
    state.error = '请先配置 FF Logs API 凭证，或先使用演示战报。';
    renderLanding();
    openSettings();
    return;
  }

  loadRealReport(parsed);
}

function getClient(region) {
  if (!hasCredentials()) {
    throw new Error('尚未配置 FF Logs API 凭证，请先配置后再导入。');
  }
  const signature = `${region}|${state.credentials.clientId}|${state.credentials.clientSecret}`;
  if (!state.client || state.clientSignature !== signature) {
    state.client = new FFLogsClient({
      region,
      clientId: state.credentials.clientId,
      clientSecret: state.credentials.clientSecret,
    });
    state.clientSignature = signature;
  }
  return state.client;
}

function resetViewState() {
  state.selection = null;
  state.bossCastSelection = null;
  state.zoom = { pps: 0, mode: 'default' };
  state.fitPps = 0;
  state.timelineScroll = 0;
  state.tableFilter = 'all';
  state.tableQuery = '';
}

function applyLoadedReport(result, parsed) {
  const report = {
    ...result.report,
    region: parsed.region,
    reportCode: parsed.reportCode,
    sourceUrl: parsed.sourceUrl,
  };
  state.report = report;
  state.rawFight = {
    report,
    fight: result.fight,
    actors: report.actors,
    abilities: report.abilities,
    events: result.events,
  };
  state.analysis = analyzeFight(state.rawFight, state.gameData);
  state.isDemo = false;
  state.selectedFightId = result.fight.id;
  resetViewState();
  document.title = `${report.title || 'FF Logs 战报'} · RiccoHealer`;
}

async function loadRealReport(parsed) {
  const sequence = ++state.requestSeq;
  state.busy = true;
  state.error = '';
  state.landingUrl = parsed.sourceUrl;
  showLoading('正在连接 FF Logs…');

  try {
    const client = getClient(parsed.region);
    const result = await client.loadFight({
      reportCode: parsed.reportCode,
      fightId: parsed.fightId,
      onProgress: (progress) => {
        if (sequence !== state.requestSeq) return;
        if (progress.text) setLoadingText(progress.text);
      },
    });
    if (sequence !== state.requestSeq) return;

    setLoadingText('正在整理时间轴…');
    applyLoadedReport(result, parsed);
    renderReview();
    window.scrollTo({ top: 0, behavior: 'auto' });
    if (result.autoReason) toast(result.autoReason, 'info', 4200);
  } catch (error) {
    if (sequence !== state.requestSeq) return;
    state.error = error instanceof Error ? error.message : String(error);
    renderLanding();
    window.scrollTo({ top: 0, behavior: 'auto' });
  } finally {
    if (sequence === state.requestSeq) {
      state.busy = false;
      hideLoading();
    }
  }
}

async function changeFight(fightId) {
  if (state.busy || !state.report || state.isDemo) return;
  const fight = state.report.fights.find((item) => Number(item.id) === Number(fightId));
  if (!fight) return;

  const previous = state.selectedFightId;
  const sequence = ++state.requestSeq;
  state.busy = true;
  showLoading(`正在读取第 ${fightId} 场战斗…`);

  try {
    const client = getClient(state.report.region || 'www');
    const events = await client.fetchFightEvents(state.report, fight, {
      onProgress: (progress) => {
        if (sequence !== state.requestSeq) return;
        setLoadingText(
          `正在读取${progress.label}（第 ${progress.page} 页，已获取 ${progress.count} 条）…`
        );
      },
    });
    if (sequence !== state.requestSeq) return;

    const raw = {
      report: state.report,
      fight,
      actors: state.report.actors,
      abilities: state.report.abilities,
      events,
    };
    state.rawFight = raw;
    state.analysis = analyzeFight(raw, state.gameData);
    state.selectedFightId = Number(fightId);
    state.isDemo = false;
    resetViewState();
    renderReview();
    window.scrollTo({ top: 0, behavior: 'auto' });
    document.title = `${state.report.title || 'FF Logs 战报'} · RiccoHealer`;
    toast(`已切换到第 ${fightId} 场战斗`, 'success');
  } catch (error) {
    if (sequence !== state.requestSeq) return;
    toast(
      `切换战斗失败：${error instanceof Error ? error.message : String(error)}`,
      'error',
      5200
    );
    const select = document.getElementById('fight-select');
    if (select) select.value = String(previous);
  } finally {
    if (sequence === state.requestSeq) {
      state.busy = false;
      hideLoading();
    }
  }
}

function loadDemo() {
  if (state.busy || !state.gameData) return;
  state.error = '';
  try {
    const raw = buildDemoRaw(state.gameData);
    const analysis = analyzeFight(raw, state.gameData);
    state.report = {
      code: raw.report.code,
      title: raw.report.title,
      startTime: raw.report.startTime,
      endTime: raw.report.endTime,
      fights: [raw.fight],
      actors: raw.actors,
      abilities: raw.abilities,
      region: null,
      reportCode: raw.report.code,
      sourceUrl: '',
    };
    state.rawFight = raw;
    state.analysis = analysis;
    state.isDemo = true;
    state.selectedFightId = raw.fight.id;
    resetViewState();
    document.title = '演示战报 · RiccoHealer';
    renderReview();
    window.scrollTo({ top: 0, behavior: 'auto' });
  } catch (error) {
    toast(`演示数据加载失败：${error instanceof Error ? error.message : String(error)}`, 'error');
  }
}

function goHome() {
  state.requestSeq += 1;
  state.busy = false;
  hideLoading();
  state.view = 'landing';
  state.error = '';
  renderLanding();
  window.scrollTo({ top: 0, behavior: 'auto' });
}

function continueReview() {
  if (!state.analysis) return;
  renderReview();
  window.scrollTo({ top: 0, behavior: 'auto' });
}

/* =========================================================
   复盘视图
   ========================================================= */

function reviewHeroHtml() {
  const analysis = state.analysis;
  const report = state.report;
  const fight = state.rawFight?.fight || report.fights.find((item) => item.id === state.selectedFightId);
  if (!fight) return '';

  const isDemo = state.isDemo;
  const title = fight.name || report.title || 'FF Logs 战报';
  const subtitle = report.title && report.title !== title ? report.title : '';
  const date = formatDate(analysis.meta.dateMs);
  const reportCode = report.reportCode || report.code;
  const host = report.region === 'cn' ? 'https://cn.fflogs.com' : 'https://www.fflogs.com';
  const fflogsUrl =
    !isDemo && reportCode
      ? `${host}/reports/${encodeURIComponent(reportCode)}?fight=${fight.id}`
      : '';
  const showFightSelect = !isDemo && report.fights.length > 1;
  const fightOptions = showFightSelect
    ? `<label class="fight-picker" title="切换战报中的其他战斗">
        <span class="fight-picker-label">战斗</span>
        <span class="select-wrap">
          <select id="fight-select" aria-label="切换战斗">
            ${report.fights
              .map(
                (item) =>
                  `<option value="${item.id}"${item.id === state.selectedFightId ? ' selected' : ''}>#${item.id} ${escapeHtml(item.name || '战斗')} · ${item.kill ? '击杀' : '团灭'} · ${fmtTime((item.endTime - item.startTime) / 1000)}</option>`
              )
              .join('')}
          </select>
          ${icon('chevronDown', 14)}
        </span>
      </label>`
    : '';

  const level = Number(analysis.level) || 100;
  const levelFromInfo = analysis.levelSource === 'combatantinfo';
  const levelTitle = levelFromInfo
    ? `按战斗员信息识别为 ${level} 级；技能数据按该等级计算`
    : `未检测到战斗员等级，技能数据按 ${level} 级默认值计算`;

  return `<section class="review-hero">
    <div class="review-hero-main">
      <div class="hero-tags">
        <span class="badge ${isDemo ? 'badge-gold' : 'badge-muted'}">${isDemo ? '演示战报 · 虚构数据' : 'FF LOGS 复盘'}</span>
        <span class="badge ${fight.kill ? 'badge-good' : 'badge-danger'}">${fight.kill ? '击杀' : '团灭'}</span>
        <span class="badge badge-muted">第 ${fight.id} 场</span>
        <span class="badge badge-muted" data-level="${level}" title="${escapeHtml(levelTitle)}">Lv.${level}${levelFromInfo ? '' : '（默认）'}</span>
      </div>
      <h1 class="review-title">${escapeHtml(title)}</h1>
      ${subtitle ? `<p class="review-subtitle">${escapeHtml(subtitle)}</p>` : ''}
      <div class="review-meta">
        <span>${icon('clock', 14)} ${fmtTime(analysis.meta.duration)}</span>
        <span>${icon('users', 14)} ${analysis.party.length} 人</span>
        ${date ? `<span>${escapeHtml(date)}</span>` : ''}
        <span class="review-meta-note">${analysis.party.map((player) => player.job).join(' / ')}</span>
      </div>
    </div>
    <div class="review-hero-actions">
      ${fightOptions}
      ${
        fflogsUrl
          ? `<a class="btn btn-ghost btn-sm" href="${escapeHtml(fflogsUrl)}" target="_blank" rel="noopener noreferrer">${icon('external', 14)} FF Logs 战报</a>`
          : ''
      }
      <button type="button" class="btn btn-ghost btn-sm" data-action="home">${icon('arrowLeft', 15)} 返回导入</button>
    </div>
  </section>`;
}

function statsHtml() {
  const stats = state.analysis.stats;
  const cards = [
    {
      label: '机制数量',
      value: String(stats.mechanicCount),
      sub: '已排除自动攻击 / DoT',
      tone: '',
    },
    {
      label: '整体减伤率',
      value: fmtPercent(stats.overallReduction, 1),
      sub: `原始 ${fmtCompact(stats.totalRaw)} → 实际 ${fmtCompact(stats.totalActual)}`,
      tone: '',
    },
    {
      label: '完全覆盖',
      value: `${stats.fullyCovered}/${stats.mechanicCount}`,
      sub: '所有命中目标都有覆盖',
      tone: stats.mechanicCount > 0 && stats.fullyCovered === stats.mechanicCount ? 'good' : '',
    },
    {
      label: '存在缺口',
      value: String(stats.gapCount),
      sub: `部分 ${stats.partial} · 无覆盖 ${stats.uncovered}`,
      tone: stats.gapCount > 0 ? 'warn' : 'good',
    },
    {
      label: '无减伤',
      value: String(stats.uncovered),
      sub: '完全没有减伤覆盖的机制',
      tone: stats.uncovered > 0 ? 'danger' : 'good',
    },
    {
      label: '护盾吸收',
      value: fmtCompact(stats.totalAbsorbed),
      sub: `实际受伤 ${fmtCompact(stats.totalActual)}`,
      tone: '',
    },
  ];

  return `<section class="stats-grid" aria-label="战报概览">
    ${cards
      .map(
        (card) => `<div class="stat-card card${card.tone ? ` stat-${card.tone}` : ''}">
          <span class="stat-label">${escapeHtml(card.label)}</span>
          <strong class="stat-value">${escapeHtml(card.value)}</strong>
          <span class="stat-sub">${escapeHtml(card.sub)}</span>
        </div>`
      )
      .join('')}
  </section>`;
}

function renderReview() {
  if (!state.analysis) return;
  state.view = 'review';
  const stats = state.analysis.stats;

  appEl.innerHTML = `${topbarHtml()}
    <main class="review" id="main">
      ${reviewHeroHtml()}
      ${statsHtml()}
      <div class="review-grid">
        <section class="card timeline-card" id="timeline-card" aria-label="减伤时间轴">
          <div class="card-head timeline-head">
            <div class="card-title-wrap">
              <p class="eyebrow">TIMELINE</p>
              <h2>减伤时间轴</h2>
            </div>
            <div class="timeline-tools">
              <div class="zoom-group" role="group" aria-label="时间轴缩放">
                <button type="button" class="icon-btn" data-action="zoom-out" aria-label="缩小时间轴">${icon('minus', 16)}</button>
                <input id="zoom-range" type="range" min="0.5" max="40" step="0.5" value="3" aria-label="时间轴缩放">
                <button type="button" class="icon-btn" data-action="zoom-in" aria-label="放大时间轴">${icon('plus', 16)}</button>
                <button type="button" class="btn btn-soft btn-xs" data-action="zoom-fit">${icon('fit', 14)} 适应</button>
                <span class="zoom-value" id="zoom-value" title="相对「适应」缩放的倍率">—</span>
              </div>
            </div>
          </div>
          <div id="timeline-mount" class="timeline-mount"></div>
          <div class="timeline-foot">
            <span class="foot-hint foot-hint-hover">${icon('info', 14)} 悬停团队减伤行看生效减伤，悬停玩家行看职业资源，悬停技能行看技能详情</span>
            <span class="foot-hint foot-hint-touch">${icon('info', 14)} 每个技能一行；点按机制或 Boss 读条查看逐人血量、盾量与减伤</span>
            <span class="tl-legend" aria-hidden="true" title="Boss 读条按 begincast → cast 配对；技能行方形图标盖在施放起点，技能数据的基础时长绘制覆盖内条与冷却底条（青绿 / 琥珀 = 覆盖 / 持续，蓝色 = 冷却）；顶部团队减伤的悬浮读数按实际 Buff / Debuff 事件计算，玩家行资源按施法 / 状态事件模拟。">
              <span><i class="lg lg-mech"></i>机制伤害</span>
              <span><i class="lg lg-cover"></i>实际团队减伤</span>
              <span><i class="lg lg-skill-cover"></i>技能覆盖</span>
              <span><i class="lg lg-skill-cd"></i>技能冷却</span>
              <span><i class="lg lg-cast"></i>施放图标</span>
            </span>
          </div>
        </section>

        <aside class="card detail-card" id="detail-card" aria-label="机制详情">
          <div id="detail-mount"></div>
        </aside>

        <section class="card table-card" id="table-card" aria-label="伤害事件列表">
          <div class="card-head table-head">
            <div class="card-title-wrap">
              <p class="eyebrow">EVENTS</p>
              <h2>伤害事件</h2>
            </div>
            <div class="table-tools">
              <div class="filter-chips" role="group" aria-label="筛选伤害事件">
                <button type="button" class="chip-filter${state.tableFilter === 'all' ? ' is-active' : ''}" data-action="table-filter" data-filter="all" aria-pressed="${state.tableFilter === 'all'}">全部 <span>${state.analysis.mechanics.length}</span></button>
                <button type="button" class="chip-filter${state.tableFilter === 'gap' ? ' is-active' : ''}" data-action="table-filter" data-filter="gap" aria-pressed="${state.tableFilter === 'gap'}">有缺口 <span>${stats.gapCount}</span></button>
                <button type="button" class="chip-filter${state.tableFilter === 'none' ? ' is-active' : ''}" data-action="table-filter" data-filter="none" aria-pressed="${state.tableFilter === 'none'}">无覆盖 <span>${stats.uncovered}</span></button>
              </div>
              <div class="search-wrap">
                ${icon('search', 16)}
                <input id="table-search" type="search" placeholder="搜索机制" aria-label="搜索机制名称" value="${escapeHtml(state.tableQuery)}">
              </div>
            </div>
          </div>
          <p class="table-summary" id="table-summary"></p>
          <div id="table-mount"></div>
        </section>
      </div>
    </main>
    ${footerHtml()}`;

  mountTimeline();
  renderDetail();
  renderTableBody();
  updateTableControls();
}

/* =========================================================
   时间轴
   ========================================================= */

function computeFitPps(mountWidth, labelWidth, duration) {
  const trackWidth = Math.max(120, mountWidth - labelWidth - 2);
  const usable = Math.max(120, trackWidth - TL_PAD * 2 - TL_RIGHT_TAIL);
  return clamp(usable / Math.max(1, duration), 0.1, MAX_PPS);
}

function mountTimeline({ preserveScroll = false, centerTime = null } = {}) {
  const mount = document.getElementById('timeline-mount');
  if (!mount || !state.analysis) return;
  hideTimelineHover();
  const mountWidth = mount.clientWidth;
  if (!mountWidth) return;

  const labelWidth = window.matchMedia(`(max-width: ${LABEL_BREAKPOINT}px)`).matches
    ? LABEL_MOBILE
    : LABEL_DESKTOP;
  const duration = state.analysis.meta.duration;
  const fitPps = computeFitPps(mountWidth, labelWidth, duration);
  state.fitPps = fitPps;

  let pps = Number(state.zoom.pps) || 0;
  if (state.zoom.mode === 'fit') {
    pps = fitPps;
  } else if (state.zoom.mode === 'default' || !(pps > 0)) {
    pps = clamp(Math.max(fitPps, 2.2), MIN_PPS, MAX_PPS);
  }
  pps = clamp(pps, MIN_PPS, MAX_PPS);
  state.zoom.pps = pps;

  mount.innerHTML = renderTimelineHtml(
    state.analysis,
    state.analysis.gameData || state.gameData,
    {
      pps,
      labelWidth,
      selectedIndex: state.selection,
      selectedBossCastIndex: state.bossCastSelection,
    }
  );

  const tracksView = document.getElementById('tl-tracks-view');
  const headTracksView = document.getElementById('tl-head-tracks-view');
  const rulerView = document.getElementById('tl-ruler-view');
  const frame = mount.querySelector('.tl-frame');
  if (!tracksView) return;

  if (centerTime !== null) {
    const target = TL_PAD + centerTime * pps - tracksView.clientWidth / 2;
    const maxScroll = Math.max(0, tracksView.scrollWidth - tracksView.clientWidth);
    tracksView.scrollLeft = clamp(target, 0, maxScroll);
  } else if (preserveScroll) {
    tracksView.scrollLeft = Math.max(0, state.timelineScroll || 0);
  } else {
    tracksView.scrollLeft = 0;
  }

  const syncScroll = () => {
    if (rulerView) rulerView.scrollLeft = tracksView.scrollLeft;
    if (headTracksView) headTracksView.scrollLeft = tracksView.scrollLeft;
    state.timelineScroll = tracksView.scrollLeft;
    hideTimelineHover();
  };
  tracksView.addEventListener('scroll', syncScroll, { passive: true });
  if (frame) {
    frame.addEventListener('mousemove', scheduleTimelineHover);
    frame.addEventListener('mouseleave', hideTimelineHover);
  }
  syncScroll();
  updateZoomControls();
}

function hideTimelineHover() {
  if (hoverRaf) {
    window.cancelAnimationFrame(hoverRaf);
    hoverRaf = 0;
  }
  lastHoverPoint = null;
  for (const id of ['tl-hover-line', 'tl-hover-line-body']) {
    const line = document.getElementById(id);
    if (line) line.hidden = true;
  }
  const tip = document.getElementById('timeline-hover-tip');
  if (tip) {
    tip.hidden = true;
    tip.innerHTML = '';
    tip.classList.remove('is-resource', 'is-skill', 'is-team');
  }
}

function scheduleTimelineHover(event) {
  lastHoverPoint = { clientX: event.clientX, clientY: event.clientY };
  if (hoverRaf) return;
  hoverRaf = window.requestAnimationFrame(() => {
    hoverRaf = 0;
    if (!lastHoverPoint) return;
    updateTimelineHover(lastHoverPoint);
  });
}

function timelineHoverHtml(time, effects, partySize, partyById, contextNote = '') {
  const visible = effects.slice(0, 12);
  const rows = visible
    .map((effect) => {
      const meta = effect.meta;
      const name = statusDisplayName(meta);
      const iconId = statusDisplayIcon(meta);
      const sources = effect.sourceIds
        .map((id) => partyById.get(id)?.name || '未知玩家')
        .join('、');
      const effectText = statusEffectText(meta);
      const scopeTag =
        effect.scope === 'boss'
          ? '<span class="tl-hover-tag">Boss 目标减</span>'
          : '';
      return `<div class="tl-hover-item">
        ${gameIcon(iconId, name)}
        <div class="tl-hover-body">
          <div class="tl-hover-title">
            <strong>${escapeHtml(name)}</strong>
            ${scopeTag}
            <span class="tl-hover-count${effect.scope === 'boss' ? ' is-boss' : ''}">${effect.targetCount}/${partySize} 人</span>
          </div>
          <div class="tl-hover-meta">${escapeHtml(sources || '未知来源')} · ${escapeHtml(effectText)}</div>
        </div>
      </div>`;
    })
    .join('');
  const remaining =
    effects.length > visible.length
      ? `<div class="tl-hover-more">另有 ${effects.length - visible.length} 个效果</div>`
      : '';
  const empty = effects.length
    ? ''
    : '<div class="tl-hover-empty">该时刻没有生效中的减伤。</div>';
  const countText = effects.length
    ? `${effects.length} 个实际生效效果`
    : '无减伤生效';
  const countLabel = `${contextNote ? `${contextNote} · ` : ''}${countText}`;
  return `<div class="tl-hover-head">
      <strong>${fmtTime(time)}</strong>
      <span>${escapeHtml(countLabel)}</span>
    </div>
    <div class="tl-hover-list">${rows}${empty}</div>
    ${remaining}`;
}

function skillHoverHtml(player, action, time, contextNote = '') {
  const name = action?.name || '未知技能';
  const coverage = action?.coverage !== false;
  const duration = Number(action?.duration) || 0;
  const cooldown = Number(action?.cooldown) || 0;
  const allCasts = (state.analysis?.casts || [])
    .filter(
      (cast) => cast.sourceId === player.id && cast.abilityId === action?.id
    )
    .sort((a, b) => a.time - b.time);
  const casts = allCasts.filter((cast) => cast.time <= time + 1e-6);
  const latest = casts[casts.length - 1];
  const coverageEnd = latest ? latest.time + duration : null;
  const cooldownEnd = latest ? latest.time + cooldown : null;

  let stateLabel = '此刻尚未施放';
  let stateClass = 'is-idle';
  if (latest) {
    if (duration > 0 && time <= coverageEnd) {
      stateLabel = `${coverage ? '覆盖中' : '持续中'} · 剩余 ${fmtSeconds(coverageEnd - time)}`;
      stateClass = 'is-active';
    } else if (cooldown > 0 && time <= cooldownEnd) {
      stateLabel = `冷却中 · 剩余 ${fmtSeconds(cooldownEnd - time)}`;
      stateClass = 'is-cd';
    } else {
      stateLabel = '已转好 / 可用';
      stateClass = 'is-ready';
    }
  }

  const latestHtml = latest
    ? `<div class="tl-skill-recent">
        <span>最近施放 ${fmtTime(latest.time)}</span>
        <span>${duration > 0 ? `至 ${fmtTime(coverageEnd)}` : ''}${duration > 0 && cooldown > 0 ? ' · ' : ''}${cooldown > 0 ? `CD 至 ${fmtTime(cooldownEnd)}` : ''}</span>
      </div>`
    : '';

  const noteHtml = action?.note
    ? `<p class="tl-skill-note">${escapeHtml(action.note)}</p>`
    : '';

  return `<div class="tl-hover-head">
      <strong>${fmtTime(time)}</strong>
      <span>${escapeHtml(`${contextNote ? `${contextNote} · ` : ''}技能详情`)}</span>
    </div>
    <div class="tl-skill-head">
      <span class="tl-skill-icon">${gameIcon(action?.icon, name)}</span>
      <div class="tl-skill-title">
        <strong>${escapeHtml(name)}</strong>
        <span>${escapeHtml(player.name)} · ${escapeHtml(player.jobName)}</span>
      </div>
      <span class="job-badge ${roleClass(player.role)}">${escapeHtml(player.job)}</span>
    </div>
    <div class="tl-skill-grid">
      <div class="tl-skill-metric">
        <span>${coverage ? '覆盖' : '持续'}</span>
        <strong>${fmtSeconds(duration)}</strong>
      </div>
      <div class="tl-skill-metric">
        <span>冷却</span>
        <strong>${fmtSeconds(cooldown)}</strong>
      </div>
      <div class="tl-skill-metric">
        <span>本场施放</span>
        <strong>${allCasts.length} 次</strong>
      </div>
    </div>
    <div class="tl-skill-state ${stateClass}">${escapeHtml(stateLabel)}</div>
    ${latestHtml}
    ${noteHtml}`;
}

function playerHoverHtml(player, time, contextNote = '') {
  const snapshot = resourcesAt(state.analysis?.resources, player.id, time);
  const gaugeHtml = snapshot.gauges
    .map((gauge) => {
      const max = Number(gauge.max) > 0 ? Number(gauge.max) : 0;
      const value = Number.isFinite(Number(gauge.value))
        ? Math.max(0, Number(gauge.value))
        : null;
      const percent =
        value != null && max > 0
          ? Math.max(0, Math.min(100, (value / max) * 100))
          : 0;
      const valueText =
        value == null ? '—' : max > 0 ? `${value}/${max}` : String(value);
      return `<div class="tl-resource-row">
        <span class="tl-resource-name">${escapeHtml(gauge.name)}</span>
        <span class="tl-resource-value">${escapeHtml(valueText)}</span>
        <span class="tl-resource-bar" aria-hidden="true"><i style="width:${percent}%"></i></span>
      </div>`;
    })
    .join('');

  const chipsHtml = snapshot.statuses
    .map(
      (status) => `<span class="tl-resource-chip" title="${escapeHtml(
        status.fullName || status.name
      )}">${gameIcon(status.icon, status.name)}<span>${escapeHtml(
        status.name
      )}</span></span>`
    )
    .join('');
  const cardsHtml = (snapshot.cards || [])
    .map((card) => {
      const label = card.filled ? card.name : '空';
      return `<span class="tl-resource-chip${card.filled ? '' : ' is-empty'}" title="${escapeHtml(
        `${card.label}${card.filled ? ` · ${card.fullName}` : ''}`
      )}">${card.filled ? gameIcon(card.icon, card.name) : ''}<span>${escapeHtml(
        `${card.label} · ${label}`
      )}</span></span>`;
    })
    .join('');

  const sections = [];
  if (snapshot.gauges.length) {
    sections.push(`<section class="tl-resource-section">
      <div class="tl-resource-section-head">
        <span>量谱</span>
        <small>按技能模拟</small>
      </div>
      <div class="tl-resource-list">${gaugeHtml}</div>
    </section>`);
  }
  if (snapshot.cards?.length) {
    sections.push(`<section class="tl-resource-section">
      <div class="tl-resource-section-head">
        <span>奥秘卡</span>
        <small>按抽卡 / 出卡模拟</small>
      </div>
      <div class="tl-resource-chips">${cardsHtml}</div>
    </section>`);
  }
  if (snapshot.statuses.length) {
    sections.push(`<section class="tl-resource-section">
      <div class="tl-resource-section-head">
        <span>资源状态</span>
        <small>来自 FF Logs 状态</small>
      </div>
      <div class="tl-resource-chips">${chipsHtml}</div>
    </section>`);
  }

  const unsupported =
    !snapshot.gauges.length && !snapshot.cards?.length && !snapshot.statuses.length;
  const tankNote =
    player.job === 'WAR'
      ? '兽魂按施法顺序与 Buff 模拟；FF Logs 也不会返回队友的精确量谱。'
      : player.job === 'DRK'
        ? '暗血按施法顺序与 Buff 模拟；嗜血期间按 GCD 施法近似 +10；FF Logs 也不会返回队友的精确量谱。'
        : player.job === 'GNB'
          ? '晶壤按施法 / 状态事件模拟；7.4+ 血壤期间上限为 6；FF Logs 也不会返回队友的精确量谱。'
          : '';
  const note = unsupported
    ? '该职业的资源模拟暂未覆盖；FF Logs 也不会返回队友的精确量谱。'
    : player.job === 'AST'
      ? '奥秘卡按抽卡 / 出卡技能模拟；初始手牌为近似值。'
      : tankNote ||
        '量谱来自施法 / 治疗事件模拟；FF Logs 也不会返回队友的精确量谱。';

  return `<div class="tl-hover-head">
      <strong>${fmtTime(time)}</strong>
      <span>${escapeHtml(`${contextNote ? `${contextNote} · ` : ''}职业资源`)}</span>
    </div>
    <div class="tl-skill-head">
      <span class="job-badge ${roleClass(player.role)}">${escapeHtml(player.job)}</span>
      <div class="tl-skill-title">
        <strong>${escapeHtml(player.name)}</strong>
        <span>${escapeHtml(player.jobName)}</span>
      </div>
    </div>
    ${sections.join('')}
    ${unsupported ? '<div class="tl-hover-empty">当前没有可显示的资源。</div>' : ''}
    <p class="tl-resource-note">${escapeHtml(note)}</p>`;
}

function timelineAnchorTime() {
  const pps = state.zoom.pps || state.fitPps;
  const tracksView = document.getElementById('tl-tracks-view');
  if (state.selection != null) {
    const mechanic = state.analysis?.mechanics?.[state.selection];
    if (mechanic) return { time: mechanic.time, note: '选中机制' };
  }
  if (state.bossCastSelection != null) {
    const bossCast = state.analysis?.bossCasts?.[state.bossCastSelection];
    if (bossCast) return { time: bossCast.end, note: '选中读条' };
  }
  const center = tracksView && pps > 0
    ? (tracksView.scrollLeft + tracksView.clientWidth / 2 - TL_PAD) / pps
    : 0;
  const duration = Math.max(0, Number(state.analysis?.meta?.duration) || 0);
  return { time: clamp(center, 0, duration), note: '时间轴中心' };
}

function updateTimelineHover(point) {
  if (state.view !== 'review' || !state.analysis) {
    hideTimelineHover();
    return;
  }
  const tip = document.getElementById('timeline-hover-tip');
  if (!tip) return;

  const pps = state.zoom.pps || state.fitPps;
  if (!(pps > 0)) {
    hideTimelineHover();
    return;
  }

  const element = document.elementFromPoint(point.clientX, point.clientY);
  const row = element?.closest?.('[data-hover]');
  if (!row || !element.closest('.tl-frame')) {
    hideTimelineHover();
    return;
  }

  const kind = row.dataset.hover;
  const trackView = row.closest('.tl-head-tracks-view, .tl-tracks-view');
  const duration = state.analysis.meta.duration;
  let time;
  let contextNote = '';

  if (trackView) {
    const rect = trackView.getBoundingClientRect();
    const contentX = point.clientX - rect.left + trackView.scrollLeft;
    time = (contentX - TL_PAD) / pps;
    if (time < 0 || time > duration) {
      hideTimelineHover();
      return;
    }
  } else {
    const anchor = timelineAnchorTime();
    time = anchor.time;
    contextNote = anchor.note;
  }
  if (!Number.isFinite(time)) {
    hideTimelineHover();
    return;
  }

  const partyById = new Map(
    state.analysis.party.map((player) => [player.id, player])
  );
  const playerId = Number(row.dataset.playerId);
  const player = partyById.get(playerId);
  const actionId = Number(row.dataset.actionId);
  const analysisGameData = state.analysis.gameData || state.gameData;
  let html = '';
  let tipClass = '';

  if (kind === 'team') {
    const partyIds = new Set(partyById.keys());
    const effects = collectActiveEffects(
      state.analysis.statusIntervals || [],
      partyIds,
      time
    );
    html = timelineHoverHtml(
      time,
      effects,
      partyIds.size,
      partyById,
      contextNote
    );
    tipClass = 'is-team';
  } else if (kind === 'player') {
    if (!player) {
      hideTimelineHover();
      return;
    }
    html = playerHoverHtml(player, time, contextNote);
    tipClass = 'is-resource';
  } else if (kind === 'skill') {
    const action = analysisGameData?.actionsById?.get(actionId);
    if (!player || !action) {
      hideTimelineHover();
      return;
    }
    html = skillHoverHtml(player, action, time, contextNote);
    tipClass = 'is-skill';
  } else {
    hideTimelineHover();
    return;
  }

  for (const id of ['tl-hover-line', 'tl-hover-line-body']) {
    const line = document.getElementById(id);
    if (!line) continue;
    line.hidden = false;
    line.style.left = `${TL_PAD + time * pps}px`;
  }

  tip.classList.remove('is-resource', 'is-skill', 'is-team');
  if (tipClass) tip.classList.add(tipClass);
  tip.innerHTML = html;
  tip.hidden = false;

  const offset = 18;
  const viewportPadding = 8;
  let left = point.clientX + offset;
  let top = point.clientY + offset;
  if (left + tip.offsetWidth > window.innerWidth - viewportPadding) {
    left = point.clientX - tip.offsetWidth - offset;
  }
  if (top + tip.offsetHeight > window.innerHeight - viewportPadding) {
    top = window.innerHeight - tip.offsetHeight - viewportPadding;
  }
  tip.style.left = `${Math.max(viewportPadding, left)}px`;
  tip.style.top = `${Math.max(viewportPadding, top)}px`;
}

function captureCenterTime() {
  const view = document.getElementById('tl-tracks-view');
  if (!view || !(state.zoom.pps > 0)) return null;
  return (view.scrollLeft + view.clientWidth / 2 - TL_PAD) / state.zoom.pps;
}

function zoomTo(nextPps, mode = 'manual') {
  if (!state.analysis) return;
  const centerTime = captureCenterTime();
  state.zoom.pps = clamp(nextPps, MIN_PPS, MAX_PPS);
  state.zoom.mode = mode;
  mountTimeline({ centerTime });
}

function zoomBy(factor) {
  if (!state.analysis) return;
  const current = state.zoom.pps || state.fitPps || 2.5;
  zoomTo(current * factor, 'manual');
}

function zoomToFit() {
  if (!state.analysis) return;
  const centerTime = captureCenterTime();
  state.zoom.mode = 'fit';
  mountTimeline({ centerTime });
}

function updateZoomControls() {
  const range = document.getElementById('zoom-range');
  const label = document.getElementById('zoom-value');
  if (range) {
    const rounded = Math.round((state.zoom.pps || 0) * 2) / 2;
    range.value = String(clamp(rounded, Number(range.min) || 0.5, Number(range.max) || 40));
  }
  if (label) {
    const factor = state.fitPps > 0 ? state.zoom.pps / state.fitPps : 1;
    label.textContent = state.zoom.pps > 0 ? `×${factor.toFixed(1)}` : '—';
  }
}

function handleResize() {
  if (state.view !== 'review' || !state.analysis) return;
  mountTimeline({ preserveScroll: true });
}

function revealMechanicInTimeline(index) {
  const mechanic = state.analysis?.mechanics[index];
  const view = document.getElementById('tl-tracks-view');
  if (!mechanic || !view) return;
  const x = TL_PAD + Math.min(mechanic.time, state.analysis.meta.duration) * state.zoom.pps;
  const left = view.scrollLeft;
  const right = left + view.clientWidth;
  if (x < left + 60 || x > right - 90) {
    const target = clamp(x - view.clientWidth * 0.32, 0, Math.max(0, view.scrollWidth - view.clientWidth));
    view.scrollTo({ left: target, behavior: 'smooth' });
  }
}

/* =========================================================
   详情面板
   ========================================================= */

function gapItemHtml(mechanic) {
  const tone = coverageTone(mechanic);
  return `<button type="button" class="gap-item" data-mechanic="${mechanic.index}">
    <span class="gap-time">${fmtTime(mechanic.time)}</span>
    <span class="gap-main">
      <span class="gap-name">${escapeHtml(mechanic.name)}</span>
      <span class="gap-sub">命中 ${mechanic.targetCount} 人 · 原始 ${fmtCompact(mechanic.raw)}</span>
    </span>
    <span class="cov-pill cov-${tone}">${mechanic.coveredTargets}/${mechanic.targetCount}</span>
  </button>`;
}

function detailOverviewHtml(analysis) {
  const gaps = analysis.mechanics.filter((mechanic) => mechanic.hasGap);
  const visibleGaps = gaps.slice(0, 7);
  const remaining = gaps.length - visibleGaps.length;

  let focusHtml = '';
  if (!analysis.mechanics.length) {
    focusHtml = `<div class="empty-box">${icon('info', 18)}<div><strong>没有检测到伤害机制</strong><p>这份战报在当前的伤害筛选条件下没有可分析的事件。</p></div></div>`;
  } else if (!gaps.length) {
    focusHtml = `<div class="ok-box">${icon('check', 18)}<div><strong>所有机制都有覆盖</strong><p>每个机制的所有命中目标都检测到了至少一层减伤或护盾。</p></div></div>`;
  } else {
    focusHtml = `<section class="gap-section">
      <div class="section-headline">
        <h3>优先关注</h3>
        <span class="section-note">${gaps.length} 个有缺口的机制</span>
      </div>
      <div class="gap-list">${visibleGaps.map(gapItemHtml).join('')}</div>
      ${remaining > 0 ? `<p class="muted small">还有 ${remaining} 个缺口，可在下方表格中筛选查看。</p>` : ''}
    </section>`;
  }

  return `<div class="detail-inner detail-overview">
    <div class="detail-head">
      <div>
        <p class="eyebrow">DETAILS</p>
        <h2>机制详情</h2>
      </div>
    </div>
    <p class="detail-lead">点击时间轴上的机制或 Boss 读条，或在下方伤害事件中选中一行，查看伤害类型、逐人血量 / 盾量、状态减伤与团队减伤。</p>
    ${focusHtml}
    <section class="detail-guide">
      <h3>如何看覆盖</h3>
      <ul>
        <li>覆盖按机制<strong>首个伤害时点</strong>判定，只看当时真正生效的减伤与护盾。</li>
        <li>战斗等级由战斗员信息（CombatantInfo）识别；CD、持续时间、减伤百分比和技能可学习等级按该等级计算。</li>
        <li>时间轴顶部会同步 FF Logs 的分P（阶段切换点与阶段名称）。Boss 读条轨道显示读条类技能的开始与生效时间，也可点击：关联到命中玩家伤害事件时打开机制详情，否则打开读条详情。</li>
        <li>技能行左侧图标与条形上的图标同为行高减 2px 的方形，条形上的图标盖在每次施放条形的起点。</li>
        <li>点击机制后，右侧按命中玩家列出状态减伤、技能前后血量与盾量；血量 / 盾量来自 FF Logs 资源快照，技能前数值由技能后快照加回本次伤害与盾吸收得到。</li>
        <li>悬停团队减伤行查看该时刻实际生效的减伤与覆盖人数；悬停玩家名行查看职业资源，悬停技能行查看技能详情与当前覆盖 / 冷却状态。</li>
        <li>页面滚动到玩家技能区时，顶部战斗阶段、Boss 读条、机制伤害、团队减伤固定在导航栏下方，不会随表格滚走。</li>
        <li>职业资源模拟目前覆盖学者（以太超流 / 异想以太）、白魔（治疗百合 / 血百合）、占星（卡牌 / 王冠）、贤者（蛇胆）；坦克覆盖骑士（忠义值）、战士（兽魂）、暗黑骑士（暗血）与绝枪战士（晶壤）；其他输出职业会显示未覆盖提示。</li>
        <li>技能行条形按战报等级对应数据绘制覆盖 / 持续与冷却时间。</li>
        <li>Boss 身上的玩家减益（如雪仇、牵制、昏乱）会算作全体覆盖。</li>
        <li>实际减伤率 =（原始伤害 − 实际伤害）/ 原始伤害，包含护盾吸收。</li>
        <li>自动攻击与 DoT 默认不计入机制。</li>
      </ul>
    </section>
  </div>`;
}

function mitigationItemHtml(item, analysis, gameData) {
  const partyById = new Map(analysis.party.map((player) => [player.id, player]));
  const source = partyById.get(item.sourceId);
  const meta = gameData.statusesById.get(item.statusId);
  const role = source?.role || 'dps';
  const sourceName = source?.name || '未知玩家';
  const sourceJob = source?.jobName || '';

  let targetText = '目标减益 · 全体';
  if (item.scope !== 'boss') {
    if (item.targetIds.length > 1) {
      targetText = `作用于 ${item.targetIds.length} 人`;
    } else if (item.targetIds.length === 1) {
      const targetId = item.targetIds[0];
      targetText =
        targetId === item.sourceId
          ? '自身'
          : `→ ${partyById.get(targetId)?.name || '目标'}`;
    } else {
      targetText = '覆盖中';
    }
  }

  return `<li class="mit-item ${roleClass(role)}">
    <span class="mit-icon">${gameIcon(item.icon, item.name)}</span>
    <div class="mit-body">
      <div class="mit-head">
        <strong>${escapeHtml(item.name)}</strong>
        <span class="mit-tag">${item.kind === 'shield' ? '护盾' : '减伤'}</span>
      </div>
      <div class="mit-source">${escapeHtml(sourceName)}${sourceJob ? ` · ${escapeHtml(sourceJob)}` : ''} · ${escapeHtml(targetText)}</div>
      <div class="mit-effect">${escapeHtml(statusEffectText(meta))}</div>
    </div>
    <span class="mit-remain" title="机制发生时剩余持续时间">${fmtSeconds(item.remaining)}</span>
  </li>`;
}

function detailBossCastHtml(cast) {
  const duration = Math.max(0, cast.end - cast.start);
  return `<div class="detail-inner">
    <div class="detail-head">
      <div>
        <p class="eyebrow">BOSS CAST · ${fmtTime(cast.end)}</p>
        <h2>${escapeHtml(cast.name)}</h2>
      </div>
      <button type="button" class="icon-btn" data-action="clear-selection" aria-label="取消选中 Boss 读条">${icon('close', 18)}</button>
    </div>
    <div class="detail-tags">
      <span class="time-badge">${fmtTime(cast.start)} → ${fmtTime(cast.end)}</span>
      <span class="badge badge-muted">${damageTypeLabel(cast.damageType)}</span>
      <span class="badge badge-muted">读条 ${fmtSeconds(duration)}</span>
    </div>
    <div class="metric-grid">
      <div class="metric"><span>读条开始</span><strong>${fmtTime(cast.start)}</strong></div>
      <div class="metric"><span>生效</span><strong>${fmtTime(cast.end)}</strong></div>
      <div class="metric"><span>读条时间</span><strong>${fmtSeconds(duration)}</strong></div>
    </div>
    <section class="detail-section">
      <div class="section-headline"><h3>读条信息</h3></div>
      <p class="detail-lead">这条读条没有匹配到本场战斗的玩家伤害事件，可能是非伤害技能、未命中或未造成伤害。伤害类型来自 FF Logs 技能数据。</p>
    </section>
    <p class="detail-note">${icon('info', 14)} Boss 读条由敌方 Casts 的 begincast → cast 配对；生效点按 cast 时间标记。</p>
  </div>`;
}

function targetMitigationInfo(mechanic, target, gameData) {
  const seen = new Set();
  const items = [];
  for (const item of mechanic.activeMitigations || []) {
    if (item.scope !== 'boss' && !(item.targetIds || []).includes(target.id)) {
      continue;
    }
    if (seen.has(item.statusId)) continue;
    seen.add(item.statusId);
    items.push(item);
  }

  let multiplier = 1;
  let percentCount = 0;
  for (const item of items) {
    if (item.kind !== 'percent') continue;
    const meta = gameData.statusesById.get(item.statusId);
    const value = Number(meta?.[mechanic.damageType]);
    if (Number.isFinite(value) && value < 1) {
      multiplier *= Math.max(0, value);
      percentCount += 1;
    }
  }
  return { items, percentCount, reduction: Math.max(0, 1 - multiplier) };
}

function mitigationChipHtml(item, mechanic, gameData, partyById) {
  const meta = gameData.statusesById.get(item.statusId);
  const source = partyById.get(item.sourceId);
  const value = Number(meta?.[mechanic.damageType]);
  const short =
    item.kind === 'shield'
      ? '盾'
      : Number.isFinite(value) && value < 1
        ? `-${fmtPercent(1 - value, 0)}`
        : '减伤';
  const titleParts = [item.name, statusEffectText(meta)];
  if (item.scope === 'boss') titleParts.push('Boss 目标减');
  if (source) titleParts.push(`${source.name}（${source.jobName}）`);
  titleParts.push(`剩余 ${fmtSeconds(item.remaining)}`);
  return `<span class="mit-chip${item.kind === 'shield' ? ' is-shield' : ''}" title="${escapeHtml(titleParts.join(' · '))}">${escapeHtml(item.name)} <b>${short}</b></span>`;
}

function victimVitalHtml(label, hp, shield, maxHp) {
  const hpTitle = maxHp > 0 ? `最大生命值 ${fmtNumber(maxHp)}` : '';
  return `<div class="victim-vital">
    <span class="vital-label">${label}</span>
    <span class="vital-hp" title="${escapeHtml(hpTitle)}">血 <strong>${hp == null ? '—' : fmtNumber(hp)}</strong></span>
    <span class="vital-shield">盾 <strong>${shield == null ? '—' : fmtNumber(shield)}</strong></span>
  </div>`;
}

function victimCardHtml(target, mechanic, analysis, gameData, partyById) {
  const player = partyById.get(target.id);
  const role = player?.role || 'dps';
  const job = player?.job || '??';
  const name = player?.name || `玩家 ${target.id}`;
  const info = targetMitigationInfo(mechanic, target, gameData);
  const sorted = [...info.items].sort((a, b) => {
    const kindOrder = (item) => (item.kind === 'shield' ? 1 : 0);
    return kindOrder(a) - kindOrder(b) || String(a.name).localeCompare(String(b.name), 'zh-CN');
  });
  const chips = sorted
    .map((item) => mitigationChipHtml(item, mechanic, gameData, partyById))
    .join('');
  const damageTitle = `${name} · 命中 ${target.hits} 次 · 原始 ${fmtNumber(target.raw)} · 实际 ${fmtNumber(target.actual)} · 护盾吸收 ${fmtNumber(target.absorbed)}`;
  const totalText = info.percentCount
    ? `合计 ${fmtPercent(info.reduction, 0)}`
    : sorted.length
      ? '仅护盾'
      : '无减伤';
  return `<li class="victim-card ${target.covered ? 'is-covered' : 'is-missed'}">
    <div class="victim-head">
      <span class="job-badge ${roleClass(role)}">${escapeHtml(job)}</span>
      <span class="victim-name">${escapeHtml(name)}</span>
      <span class="cov-pill ${target.covered ? 'cov-full' : 'cov-none'}">${target.covered ? '覆盖' : '缺口'}</span>
      <span class="victim-damage" title="${escapeHtml(damageTitle)}">承伤 ${fmtCompact(target.raw)} → ${fmtCompact(target.actual)}</span>
    </div>
    <div class="victim-vitals">
      ${victimVitalHtml('技能前', target.hitPointsBefore, target.shieldBefore, target.maxHitPoints)}
      <span class="vital-arrow" aria-hidden="true">→</span>
      ${victimVitalHtml('技能后', target.hitPointsAfter, target.shieldAfter, target.maxHitPoints)}
    </div>
    <div class="victim-mits">
      <span class="victim-mit-label">状态减伤</span>
      <span class="victim-mit-total">${totalText}</span>
      ${chips}
    </div>
  </li>`;
}

function detailMechanicHtml(mechanic, analysis, gameData) {
  const partyById = new Map(analysis.party.map((player) => [player.id, player]));
  const order = new Map(analysis.party.map((player, index) => [player.id, index]));
  const tone = coverageTone(mechanic);
  const reduction = mechanic.raw > 0 ? (mechanic.raw - mechanic.actual) / mechanic.raw : null;
  const rateWidth = reduction === null ? 0 : clamp(reduction * 100, 0, 100);

  const victimCards = [...mechanic.targets]
    .sort((a, b) => (order.get(a.id) ?? 99) - (order.get(b.id) ?? 99))
    .map((target) => victimCardHtml(target, mechanic, analysis, gameData, partyById))
    .join('');
  const missingResources = mechanic.targets.filter(
    (target) => target.hitPointsBefore == null && target.hitPointsAfter == null
  ).length;

  const activeHtml = mechanic.activeMitigations.length
    ? `<ul class="mitigation-list">${mechanic.activeMitigations
        .map((item) => mitigationItemHtml(item, analysis, gameData))
        .join('')}</ul>`
    : `<div class="alert alert-danger">${icon('alert', 18)}<div>没有检测到覆盖到目标的减伤或护盾。</div></div>`;

  return `<div class="detail-inner">
    <div class="detail-head">
      <div>
        <p class="eyebrow">MECHANIC · ${fmtTime(mechanic.time)}</p>
        <h2>${escapeHtml(mechanic.name)}</h2>
      </div>
      <button type="button" class="icon-btn" data-action="clear-selection" aria-label="取消选中机制">${icon('close', 18)}</button>
    </div>
    <div class="detail-tags">
      <span class="time-badge">${fmtTime(mechanic.time)}</span>
      <span class="badge badge-muted">${damageTypeLabel(mechanic.damageType)}</span>
      <span class="badge badge-muted">命中 ${mechanic.targetCount} 人</span>
      <span class="cov-pill cov-${tone}">覆盖 ${mechanic.coveredTargets}/${mechanic.targetCount}</span>
    </div>

    <div class="metric-grid">
      <div class="metric" title="${fmtNumber(mechanic.raw)}"><span>原始伤害</span><strong>${fmtCompact(mechanic.raw)}</strong></div>
      <div class="metric" title="${fmtNumber(mechanic.actual)}"><span>实际伤害</span><strong>${fmtCompact(mechanic.actual)}</strong></div>
      <div class="metric" title="${fmtNumber(mechanic.absorbed)}"><span>护盾吸收</span><strong>${fmtCompact(mechanic.absorbed)}</strong></div>
    </div>

    <div class="rate-block">
      <div class="rate-head">
        <span>实际减伤率</span>
        <strong>${fmtPercent(reduction, 1)}</strong>
      </div>
      <div class="rate-bar"><i style="width:${rateWidth.toFixed(1)}%"></i></div>
      <p class="rate-sub">含护盾吸收；原始 ${fmtNumber(mechanic.raw)} → 实际 ${fmtNumber(mechanic.actual)}</p>
    </div>

    <section class="detail-section">
      <div class="section-headline">
        <h3>逐人承伤与减伤</h3>
        <span class="section-note">${mechanic.coveredTargets}/${mechanic.targetCount} 人覆盖</span>
      </div>
      <ul class="victim-list">${victimCards}</ul>
      <p class="victim-footnote">技能前 / 后取该机制内该玩家首次 / 最后一次伤害的资源快照（多段机制取首尾）；技能前数值由技能后快照加回本次伤害与盾吸收得到。${missingResources ? `有 ${missingResources} 名玩家未返回资源快照，血量 / 盾量显示为 —。` : ''}</p>
    </section>

    <section class="detail-section">
      <div class="section-headline">
        <h3>团队减伤一览</h3>
        <span class="section-note">${mechanic.activeMitigations.length} 个效果</span>
      </div>
      ${activeHtml}
    </section>

    <p class="detail-note">${icon('info', 14)} 覆盖按机制首个伤害时点判定；同名状态不叠加，实际减伤率来自 FF Logs 的原始 / 实际伤害。「状态减伤」按目标当时生效的百分比减伤状态乘算，不含护盾、格挡、招架等结果。</p>
  </div>`;
}

function renderDetail() {
  const mount = document.getElementById('detail-mount');
  if (!mount || !state.analysis) return;

  if (state.bossCastSelection != null) {
    const cast = state.analysis.bossCasts?.[state.bossCastSelection];
    if (cast) {
      mount.innerHTML = detailBossCastHtml(cast);
      const card = document.getElementById('detail-card');
      if (card) card.scrollTop = 0;
      return;
    }
    state.bossCastSelection = null;
  }

  if (state.selection == null || !state.analysis.mechanics[state.selection]) {
    if (state.selection != null) state.selection = null;
    mount.innerHTML = detailOverviewHtml(state.analysis);
  } else {
    mount.innerHTML = detailMechanicHtml(
      state.analysis.mechanics[state.selection],
      state.analysis,
      state.analysis.gameData || state.gameData
    );
  }

  const card = document.getElementById('detail-card');
  if (card) card.scrollTop = 0;
}

/* =========================================================
   事件表
   ========================================================= */

function renderTableBody() {
  const mount = document.getElementById('table-mount');
  if (!mount || !state.analysis) return;
  const analysis = state.analysis;
  const summary = document.getElementById('table-summary');

  let filtered = analysis.mechanics;
  if (state.tableFilter === 'gap') {
    filtered = filtered.filter((mechanic) => mechanic.hasGap);
  } else if (state.tableFilter === 'none') {
    filtered = filtered.filter((mechanic) => mechanic.coveredTargets === 0);
  }

  const query = state.tableQuery.trim().toLowerCase();
  if (query) {
    filtered = filtered.filter((mechanic) =>
      `${fmtTime(mechanic.time)} ${mechanic.name}`.toLowerCase().includes(query)
    );
  }

  if (summary) {
    summary.textContent = analysis.mechanics.length
      ? `共 ${analysis.mechanics.length} 个机制，当前显示 ${filtered.length} 个`
      : '本场战斗没有检测到伤害机制。';
  }

  if (!analysis.mechanics.length) {
    mount.innerHTML = `<div class="empty-state">
      <div class="empty-icon">${icon('info', 22)}</div>
      <p>本场战斗没有检测到伤害机制。</p>
    </div>`;
    return;
  }

  if (!filtered.length) {
    mount.innerHTML = `<div class="empty-state">
      <div class="empty-icon">${icon('search', 22)}</div>
      <p>没有符合当前筛选条件的机制。</p>
      <button type="button" class="btn btn-soft btn-sm" data-action="table-reset">清除筛选</button>
    </div>`;
    return;
  }

  const rows = filtered
    .map((mechanic) => {
      const tone = coverageTone(mechanic);
      const reduction = mechanic.raw > 0 ? (mechanic.raw - mechanic.actual) / mechanic.raw : null;
      const rateWidth = reduction === null ? 0 : clamp(reduction * 100, 0, 100);
      const selected = Number.isInteger(state.selection) && state.selection === mechanic.index;
      const rowClass = [
        'event-row',
        tone === 'partial' ? 'is-partial' : '',
        tone === 'none' ? 'is-uncovered' : '',
        selected ? 'is-selected' : '',
      ]
        .filter(Boolean)
        .join(' ');
      return `<tr class="${rowClass}" data-mechanic="${mechanic.index}" tabindex="0" aria-label="${escapeHtml(`${fmtTime(mechanic.time)} ${mechanic.name}，覆盖 ${mechanic.coveredTargets}/${mechanic.targetCount}`)}">
        <td class="cell-time">${fmtTime(mechanic.time)}</td>
        <td class="cell-name"><span class="mech-bullet ${mechanic.targetCount >= 3 ? 'is-aoe' : 'is-single'}" aria-hidden="true"></span><span class="cell-name-text">${escapeHtml(mechanic.name)}</span></td>
        <td class="num">${mechanic.targetCount} 人</td>
        <td class="num">${fmtNumber(mechanic.raw)}</td>
        <td class="num">${fmtNumber(mechanic.actual)}</td>
        <td class="num">${fmtNumber(mechanic.absorbed)}</td>
        <td>
          <div class="table-rate">
            <span class="table-rate-track"><i style="width:${rateWidth.toFixed(1)}%"></i></span>
            <span class="table-rate-text">${fmtPercent(reduction, 0)}</span>
          </div>
        </td>
        <td><span class="cov-pill cov-${tone}">${mechanic.coveredTargets}/${mechanic.targetCount}</span></td>
      </tr>`;
    })
    .join('');

  mount.innerHTML = `<div class="table-scroll">
    <table class="event-table">
      <thead>
        <tr>
          <th>时间</th>
          <th>机制</th>
          <th class="num">目标</th>
          <th class="num">原始</th>
          <th class="num">实际</th>
          <th class="num">吸收</th>
          <th>减伤率</th>
          <th>覆盖</th>
        </tr>
      </thead>
      <tbody>${rows}</tbody>
    </table>
  </div>`;
}

function updateTableSelection() {
  const selected = Number.isInteger(state.selection);
  document.querySelectorAll('#table-mount .event-row').forEach((row) => {
    row.classList.toggle('is-selected', selected && Number(row.dataset.mechanic) === state.selection);
  });
}

function updateTableControls() {
  document.querySelectorAll('[data-action="table-filter"]').forEach((button) => {
    const active = button.dataset.filter === state.tableFilter;
    button.classList.toggle('is-active', active);
    button.setAttribute('aria-pressed', String(active));
  });
}

function setTableFilter(filter) {
  if (!['all', 'gap', 'none'].includes(filter)) return;
  state.tableFilter = filter;
  updateTableControls();
  renderTableBody();
}

function resetTableFilters() {
  state.tableFilter = 'all';
  state.tableQuery = '';
  const input = document.getElementById('table-search');
  if (input) input.value = '';
  updateTableControls();
  renderTableBody();
}

/* =========================================================
   交互
   ========================================================= */

function selectMechanic(index, { reveal = false, focusDetail = false } = {}) {
  if (!state.analysis) return;
  if (!Number.isInteger(index) || !state.analysis.mechanics[index]) return;
  state.selection = index;
  state.bossCastSelection = null;
  mountTimeline({ preserveScroll: true });
  renderDetail();
  updateTableSelection();
  if (reveal) {
    requestAnimationFrame(() => revealMechanicInTimeline(index));
  }
  if (focusDetail && window.matchMedia('(max-width: 1100px)').matches) {
    const card = document.getElementById('detail-card');
    if (card) card.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}

function selectBossCast(index) {
  if (!state.analysis) return;
  const cast = state.analysis.bossCasts?.[index];
  if (!cast) return;
  if (Number.isInteger(cast.mechanicIndex)) {
    selectMechanic(cast.mechanicIndex);
    return;
  }
  state.selection = null;
  state.bossCastSelection = index;
  mountTimeline({ preserveScroll: true });
  renderDetail();
  updateTableSelection();
}

function clearSelection() {
  if (!state.analysis) return;
  state.selection = null;
  state.bossCastSelection = null;
  mountTimeline({ preserveScroll: true });
  renderDetail();
  updateTableSelection();
}

function onDocumentClick(event) {
  const target = event.target instanceof Element ? event.target : null;
  if (!target) return;

  const closeButton = target.closest('[data-close-dialog]');
  if (closeButton) {
    event.preventDefault();
    closeSettings();
    return;
  }

  const actionEl = target.closest('[data-action]');
  if (actionEl) {
    const action = actionEl.dataset.action;
    switch (action) {
      case 'home':
        event.preventDefault();
        goHome();
        return;
      case 'continue-review':
        event.preventDefault();
        continueReview();
        return;
      case 'demo':
        event.preventDefault();
        loadDemo();
        return;
      case 'open-settings':
        event.preventDefault();
        openSettings();
        return;
      case 'zoom-in':
        event.preventDefault();
        zoomBy(1.25);
        return;
      case 'zoom-out':
        event.preventDefault();
        zoomBy(0.8);
        return;
      case 'zoom-fit':
        event.preventDefault();
        zoomToFit();
        return;
      case 'clear-selection':
        event.preventDefault();
        clearSelection();
        return;
      case 'table-filter':
        setTableFilter(actionEl.dataset.filter);
        return;
      case 'table-reset':
        resetTableFilters();
        return;
      case 'reload':
        window.location.reload();
        return;
      default:
        break;
    }
  }

  const mechanicEl = target.closest('[data-mechanic]');
  if (mechanicEl) {
    const index = Number(mechanicEl.dataset.mechanic);
    const fromTimeline = Boolean(target.closest('#timeline-mount'));
    const fromTable = Boolean(target.closest('#table-mount'));
    selectMechanic(index, { reveal: !fromTimeline, focusDetail: fromTable });
    if (mechanicEl.tagName === 'BUTTON' || mechanicEl.tagName === 'A') {
      event.preventDefault();
    }
    return;
  }

  const bossCastEl = target.closest('[data-boss-cast]');
  if (bossCastEl) {
    const index = Number(bossCastEl.dataset.bossCast);
    if (Number.isInteger(index)) selectBossCast(index);
    if (bossCastEl.tagName === 'BUTTON' || bossCastEl.tagName === 'A') {
      event.preventDefault();
    }
  }
}

function onDocumentSubmit(event) {
  const form = event.target;
  if (!(form instanceof HTMLFormElement)) return;
  if (form.id === 'import-form') {
    event.preventDefault();
    handleImportSubmit();
  } else if (form.id === 'settings-form') {
    event.preventDefault();
    handleSettingsSave();
  }
}

function onDocumentInput(event) {
  const target = event.target;
  if (!(target instanceof HTMLElement)) return;
  if (target.id === 'table-search') {
    state.tableQuery = target.value;
    renderTableBody();
  } else if (target.id === 'zoom-range') {
    const nextPps = Number(target.value);
    if (Number.isFinite(nextPps)) zoomTo(nextPps, 'manual');
  }
}

function onDocumentChange(event) {
  const target = event.target;
  if (target instanceof HTMLSelectElement && target.id === 'fight-select') {
    const nextId = Number(target.value);
    if (Number.isFinite(nextId) && nextId !== state.selectedFightId) {
      changeFight(nextId);
    }
  }
}

function onDocumentKeydown(event) {
  if (event.key !== 'Enter' && event.key !== ' ') return;
  const target = event.target instanceof Element ? event.target : null;
  if (!target) return;
  const row = target.closest('tr[data-mechanic]');
  if (!row) return;
  event.preventDefault();
  selectMechanic(Number(row.dataset.mechanic), { reveal: true, focusDetail: true });
}

/* =========================================================
   启动
   ========================================================= */

init();
