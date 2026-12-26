/* =========================================================
   通用工具：转义、时间/数字格式化、图标与游戏图标 URL
   ========================================================= */

const ICONS = {
  play: '<path d="M8 5.5v13l11-6.5z" fill="currentColor" stroke="none"/>',
  upload:
    '<path d="M12 16V4M7.5 8.5L12 4l4.5 4.5M5 20h14"/>',
  download:
    '<path d="M12 4v12M7.5 11.5L12 16l4.5-4.5M5 20h14"/>',
  shield:
    '<path d="M12 3l7 3v5c0 4.5-2.9 8.2-7 10-4.1-1.8-7-5.5-7-10V6l7-3Z"/>',
  timeline:
    '<path d="M4 7h9M4 12h16M4 17h6"/><circle cx="16" cy="7" r="1.5" fill="currentColor" stroke="none"/><circle cx="13" cy="17" r="1.5" fill="currentColor" stroke="none"/>',
  users:
    '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13A4 4 0 0 1 16 11"/>',
  lock:
    '<rect x="4" y="10" width="16" height="10" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',
  check: '<path d="M20 6L9 17l-5-5"/>',
  alert:
    '<path d="M12 9v4M12 17h.01"/><path d="M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.2 2"/>',
  flag: '<path d="M5 21V4M5 4h10l-2.5 4L15 12H5"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  fit: '<path d="M8 3H5a2 2 0 0 0-2 2v3M21 8V5a2 2 0 0 0-2-2h-3M3 16v3a2 2 0 0 0 2 2h3M16 21h3a2 2 0 0 0 2-2v-3"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>',
  settings:
    '<circle cx="12" cy="12" r="3"/><path d="M12 2.5v3M12 18.5v3M4.9 4.9L7 7M17 17l2.1 2.1M2.5 12h3M18.5 12h3M4.9 19.1L7 17M17 7l2.1-2.1"/>',
  external:
    '<path d="M14 4h6v6M20 4l-9 9"/><path d="M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4"/>',
  eye: '<path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12Z"/><circle cx="12" cy="12" r="2.8"/>',
  eyeOff:
    '<path d="M3 3l18 18M10.6 5.7A10.9 10.9 0 0 1 12 5.5C18.4 5.5 22 12 22 12a20.7 20.7 0 0 1-3.2 3.9M6.3 6.8C3.5 8.8 2 12 2 12s3.6 6.5 10 6.5c1.6 0 3-.4 4.3-1"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/>',
  trash:
    '<path d="M4 7h16M9 7V4h6v3M6.5 7l.8 13h9.4l.8-13M10 11v5M14 11v5"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
  refresh:
    '<path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/>',
  chevronDown: '<path d="M6 9l6 6 6-6"/>',
  target:
    '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/>',
  spark:
    '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3Z" fill="currentColor" stroke="none"/>',
  arrowLeft: '<path d="M19 12H5M12 19l-7-7 7-7"/>',
  arrowRight: '<path d="M5 12h14M12 5l7 7-7 7"/>',
  code: '<path d="M8 8l-4 4 4 4M16 8l4 4-4 4M13.5 5l-3 14"/>',
};

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function icon(name, size = 18, className = '') {
  const content = ICONS[name] || '';
  return `<svg class="icon ${className}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${content}</svg>`;
}

export function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

/** 秒 → m:ss（时间轴、表格使用） */
export function fmtTime(seconds) {
  const total = Math.max(0, Math.round(Number(seconds) * 1000));
  const minutes = Math.floor(total / 60000);
  const secs = Math.floor((total % 60000) / 1000);
  return `${minutes}:${String(secs).padStart(2, '0')}`;
}

/** 秒 → 保留一位小数，用于剩余时间 */
export function fmtSeconds(seconds) {
  const value = Math.max(0, Number(seconds) || 0);
  return `${value.toFixed(1)}s`;
}

export function fmtNumber(value) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) {
    return '—';
  }
  return Math.round(Number(value)).toLocaleString('en-US');
}

export function fmtCompact(value) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) {
    return '—';
  }
  const n = Number(value);
  if (Math.abs(n) < 100000) {
    return Math.round(n).toLocaleString('en-US');
  }
  return new Intl.NumberFormat('en-US', {
    notation: 'compact',
    maximumFractionDigits: 2,
  }).format(n);
}

/** 传入比例（0.9 → 90%） */
export function fmtPercent(value, digits = 0) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) {
    return '—';
  }
  return `${(Number(value) * 100).toFixed(digits)}%`;
}

export function roleClass(role) {
  if (role === 'tank') return 'role-tank';
  if (role === 'healer') return 'role-healer';
  return 'role-dps';
}

export function roleName(role) {
  if (role === 'tank') return '坦克';
  if (role === 'healer') return '治疗';
  return '输出';
}

/* ---------- 游戏图标（XIVAPI CDN，失败时回退到文字） ---------- */

export function gameIconUrl(iconId) {
  const id = Number(iconId);
  if (!Number.isFinite(id) || id <= 0) return '';
  const file = String(id).padStart(6, '0');
  const folder = String(Math.floor(id / 1000) * 1000).padStart(6, '0');
  return `https://xivapi-v2.xivcdn.com/api/asset?path=ui/icon/${folder}/${file}_hr1.tex`;
}

export function gameIcon(iconId, fallbackText = '', extraClass = '') {
  const url = gameIconUrl(iconId);
  const fallback = escapeHtml(Array.from(String(fallbackText || '技')).slice(0, 2).join(''));
  return `<span class="gi ${extraClass}" aria-hidden="true">${
    url
      ? `<img src="${url}" alt="" loading="lazy" decoding="async" onerror="this.remove()">`
      : ''
  }<span class="gi-fallback">${fallback}</span></span>`;
}

/* ---------- 状态效果文案 ---------- */

export function statusEffectText(meta) {
  if (!meta) return '减伤';
  if (meta.kind === 'shield') return '护盾 / 吸收';
  if (
    Number(meta.physical) === 0 &&
    Number(meta.magical) === 0 &&
    Number(meta.darkness) === 0
  ) {
    return '完全免疫';
  }
  const parts = [];
  if (meta.physical < 1) parts.push(`物理 -${fmtPercent(1 - meta.physical)}`);
  if (meta.magical < 1) parts.push(`魔法 -${fmtPercent(1 - meta.magical)}`);
  if (meta.darkness < 1) parts.push(`暗属性 -${fmtPercent(1 - meta.darkness)}`);
  return parts.length ? parts.join(' / ') : '减伤';
}

export function statusDisplayName(meta) {
  return meta?.alias || meta?.name || '未知状态';
}

export function statusDisplayIcon(meta) {
  return meta?.aliasIcon || meta?.icon || 0;
}

/* ---------- 文本宽度估算（布局用） ---------- */

let measureContext = null;

export function textWidth(text, fontSize = 12, fontWeight = 500) {
  const str = String(text ?? '');
  if (typeof document !== 'undefined') {
    try {
      if (!measureContext) {
        measureContext = document.createElement('canvas').getContext('2d');
      }
      measureContext.font = `${fontWeight} ${fontSize}px "Segoe UI", "PingFang SC", "Microsoft YaHei", "Noto Sans SC", sans-serif`;
      return measureContext.measureText(str).width;
    } catch {
      /* 回退到估算 */
    }
  }
  let width = 0;
  for (const ch of Array.from(str)) {
    width += ch.codePointAt(0) > 0x2e7f ? fontSize : fontSize * 0.58;
  }
  return width;
}

export function debounce(fn, wait = 120) {
  let timer = null;
  return function debounced(...args) {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => fn.apply(this, args), wait);
  };
}
