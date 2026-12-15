// Appearance: palette, light/dark mode, accent, text size, density, motion.
// Loaded as a plain script in <head> so the right colors are on screen before the first paint.
(() => {
  const KEY = 'acm.theme';
  const THEMES = [
    { id: 'graphite', name: 'Than chì', scheme: 'dark', note: 'Tối trung tính', c: ['#141719', '#1B1F22', '#242A2E', '#F1F5F5', '#65D6C4'] },
    { id: 'midnight', name: 'Đêm xanh', scheme: 'dark', note: 'Tối navy', c: ['#101827', '#172236', '#202E45', '#EEF3FC', '#8AB9FF'] },
    { id: 'ink', name: 'Mực tím', scheme: 'dark', note: 'Tối tím than', c: ['#191622', '#211D2D', '#2D273B', '#F5F0FA', '#C5A3F5'] },
    { id: 'amber', name: 'Hổ phách', scheme: 'dark', note: 'Tối ấm', c: ['#201914', '#292019', '#35291F', '#FAF2E8', '#ECAF7D'] },
    { id: 'paper', name: 'Giấy', scheme: 'light', note: 'Sáng ấm', c: ['#F3F0E9', '#FAF8F3', '#FFFFFF', '#272B29', '#086F63'] },
    { id: 'mist', name: 'Sương', scheme: 'light', note: 'Sáng lạnh', c: ['#EEF2F6', '#F7F9FC', '#FFFFFF', '#202C3D', '#285EA8'] },
    { id: 'classic', name: 'Cổ điển', scheme: 'dark', note: 'Giao diện tối ban đầu của ACVX', c: ['#111315', '#16181b', '#1c1f23', '#e7e4dd', '#1d8a70'] },
  ];
  const ACCENTS = [
    { id: 'auto', name: 'Theo chủ đề' },
    { id: 'teal', name: 'Xanh ngọc', c: '#65d6c4' },
    { id: 'blue', name: 'Xanh dương', c: '#8ab9ff' },
    { id: 'violet', name: 'Tím', c: '#c5a3f5' },
    { id: 'orange', name: 'Cam đất', c: '#ecaf7d' },
    { id: 'rose', name: 'Hồng', c: '#f4a3be' },
    { id: 'gold', name: 'Vàng đồng', c: '#e6c25f' },
  ];
  const DEFAULTS = { mode: 'dark', dark: 'graphite', light: 'paper', accent: 'auto', size: 14, density: 'normal', motion: 'system' };
  const byId = (id) => THEMES.find((t) => t.id === id);
  const media = matchMedia('(prefers-color-scheme: light)');

  function read() {
    let v = {};
    try { v = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch { v = {}; }
    const s = { ...DEFAULTS, ...v };
    if (!['system', 'dark', 'light'].includes(s.mode)) s.mode = DEFAULTS.mode;
    if (byId(s.dark)?.scheme !== 'dark') s.dark = DEFAULTS.dark;
    if (byId(s.light)?.scheme !== 'light') s.light = DEFAULTS.light;
    if (!ACCENTS.some((a) => a.id === s.accent)) s.accent = 'auto';
    s.size = Math.min(17, Math.max(12, Number(s.size) || 14));
    if (!['compact', 'normal', 'comfy'].includes(s.density)) s.density = 'normal';
    if (!['system', 'reduce', 'full'].includes(s.motion)) s.motion = 'system';
    return s;
  }

  function apply(s = read()) {
    const scheme = s.mode === 'system' ? (media.matches ? 'light' : 'dark') : s.mode;
    const theme = scheme === 'light' ? s.light : s.dark;
    const root = document.documentElement;
    root.dataset.theme = theme;
    root.dataset.scheme = scheme;
    if (s.accent === 'auto') delete root.dataset.accent; else root.dataset.accent = s.accent;
    root.dataset.density = s.density;
    if (s.motion === 'reduce') root.dataset.motion = 'reduce'; else delete root.dataset.motion;
    root.style.setProperty('--ui-size', `${s.size}px`);
    root.style.colorScheme = scheme;
    // the installed app window paints its title-bar buttons on this colour
    const bar = document.querySelector('meta[name="theme-color"]');
    if (bar) bar.content = (byId(theme) ?? THEMES[0]).c[0];
    return { ...s, scheme, theme };
  }

  const announce = (out) => dispatchEvent(new CustomEvent('acm-theme', { detail: out }));

  function set(patch, { quiet = false } = {}) {
    const s = { ...read(), ...patch };
    try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* private mode: still applies for this window */ }
    // switch palettes without every transition in the app firing at once
    const root = document.documentElement;
    root.classList.add('theme-switching');
    const out = apply(s);
    requestAnimationFrame(() => requestAnimationFrame(() => root.classList.remove('theme-switching')));
    if (!quiet) announce(out);
    return out;
  }

  media.addEventListener?.('change', () => { if (read().mode === 'system') announce(apply()); });
  // another acm window changed the look: follow it
  addEventListener('storage', (e) => { if (e.key === KEY) announce(apply()); });

  apply();
  window.acmTheme = { THEMES, ACCENTS, DEFAULTS, read, set, apply };
})();
