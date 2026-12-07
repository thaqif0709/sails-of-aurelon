import { SKIN, HAIR, CLOTH, HATS, HAIR_STYLES, OUTFITS, DEFAULT_LOOK, randomLook, type CharacterLook } from '../entities/character';
import { HULL_COLORS, SAIL_COLORS, TRIM_COLORS, type ShipStyle } from '../entities/ship';

export interface Profile {
  name: string;
  sea: string;
  look: CharacterLook;
  ship: ShipStyle;
}

const KEY = 'soa.profile';

export function loadProfile(): Profile {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (raw && raw.look) return { name: raw.name || '', sea: raw.sea || '', look: { ...DEFAULT_LOOK, ...raw.look }, ship: { hull: 0, sail: 0, trim: 0, ...raw.ship } };
  } catch { /* ignore */ }
  return { name: '', sea: '', look: randomLook(), ship: { hull: Math.floor(Math.random() * 3), sail: 0, trim: Math.floor(Math.random() * TRIM_COLORS.length) } };
}

export function saveProfile(p: Profile) {
  localStorage.setItem(KEY, JSON.stringify(p));
}

type Row = { group?: 'ship' } & (
  | { label: string; kind: 'color'; colors: string[]; get: () => number; set: (v: number) => void }
  | { label: string; kind: 'list'; names: string[]; get: () => number; set: (v: number) => void });

export type CustomTab = 'sailor' | 'ship';

/**
 * Builds the customization pickers, in two tabs: the sailor and the ship. `onChange`
 * fires after every change, `onTab` when a tab is picked or a row in it is changed (so the
 * camera can turn to what is being dressed).
 */
export function buildCustomizer(root: HTMLElement, profile: Profile, onChange: () => void, onTab: (t: CustomTab) => void = () => {}) {
  const L = profile.look;
  const S = profile.ship;
  const rows: Row[] = [
    { label: 'Skin', kind: 'color', colors: SKIN, get: () => L.skin, set: (v) => (L.skin = v) },
    { label: 'Hair', kind: 'color', colors: HAIR, get: () => L.hair, set: (v) => (L.hair = v) },
    { label: 'Hair style', kind: 'list', names: HAIR_STYLES, get: () => L.style ?? 0, set: (v) => (L.style = v) },
    { label: 'Beard', kind: 'list', names: ['None', 'Beard'], get: () => L.beard, set: (v) => (L.beard = v) },
    { label: 'Hat', kind: 'list', names: HATS, get: () => L.hat, set: (v) => (L.hat = v) },
    { label: 'Hat colour', kind: 'color', colors: CLOTH, get: () => L.hatColor, set: (v) => (L.hatColor = v) },
    { label: 'Outfit', kind: 'list', names: OUTFITS, get: () => L.outfit ?? 0, set: (v) => (L.outfit = v) },
    { label: 'Main colour', kind: 'color', colors: CLOTH, get: () => L.coat, set: (v) => (L.coat = v) },
    { label: 'Accent', kind: 'color', colors: CLOTH, get: () => L.accent ?? 5, set: (v) => (L.accent = v) },
    { label: 'Sash & scarf', kind: 'color', colors: CLOTH, get: () => L.sash, set: (v) => (L.sash = v) },
    { label: 'Trousers', kind: 'color', colors: CLOTH, get: () => L.pants, set: (v) => (L.pants = v) },
    { group: 'ship', label: 'Hull paint', kind: 'color', colors: HULL_COLORS, get: () => S.hull, set: (v) => (S.hull = v) },
    { group: 'ship', label: 'Sails', kind: 'color', colors: SAIL_COLORS, get: () => S.sail, set: (v) => (S.sail = v) },
    { group: 'ship', label: 'Trim & flag', kind: 'color', colors: TRIM_COLORS, get: () => S.trim, set: (v) => (S.trim = v) },
  ];
  const refreshers: (() => void)[] = [];
  root.innerHTML = '';
  const tabs = document.createElement('div');
  tabs.className = 'custom-tabs';
  const sailorRows = document.createElement('div');
  const shipRows = document.createElement('div');
  shipRows.className = 'hidden';
  const tabBtn: Record<CustomTab, HTMLButtonElement> = { sailor: document.createElement('button'), ship: document.createElement('button') };
  let tab: CustomTab = 'sailor';
  const show = (t: CustomTab) => {
    tab = t;
    sailorRows.classList.toggle('hidden', t !== 'sailor');
    shipRows.classList.toggle('hidden', t !== 'ship');
    for (const k of ['sailor', 'ship'] as CustomTab[]) tabBtn[k].classList.toggle('on', k === t);
    onTab(t);
  };
  tabBtn.sailor.textContent = 'Your sailor';
  tabBtn.ship.textContent = 'Your ship';
  for (const k of ['sailor', 'ship'] as CustomTab[]) { tabBtn[k].onclick = () => show(k); tabs.appendChild(tabBtn[k]); }
  tabBtn.sailor.classList.add('on');
  const hint = document.createElement('div');
  hint.className = 'custom-hint';
  hint.textContent = 'Drag to turn · right-drag to move · wheel to zoom';
  root.append(tabs, sailorRows, shipRows, hint);
  for (const r of rows) {
    const row = document.createElement('div');
    row.className = 'custom-row';
    const label = document.createElement('span');
    label.textContent = r.label;
    const picker = document.createElement('div');
    picker.className = 'picker';
    const prev = document.createElement('button');
    prev.textContent = '<';
    const next = document.createElement('button');
    next.textContent = '>';
    const swatch = document.createElement('div');
    const n = r.kind === 'color' ? r.colors.length : r.names.length;
    const refresh = () => {
      const v = r.get() % n;
      if (r.kind === 'color') { swatch.className = 'swatch'; swatch.style.background = r.colors[v]; swatch.textContent = ''; }
      else { swatch.className = 'val'; swatch.textContent = r.names[v]; }
    };
    const t: CustomTab = r.group === 'ship' ? 'ship' : 'sailor';
    prev.onclick = () => { r.set((r.get() + n - 1) % n); refresh(); onTab(t); onChange(); };
    next.onclick = () => { r.set((r.get() + 1) % n); refresh(); onTab(t); onChange(); };
    picker.append(prev, swatch, next);
    row.append(label, picker);
    (t === 'ship' ? shipRows : sailorRows).appendChild(row);
    refresh();
    refreshers.push(refresh);
  }
  return {
    randomize() {
      Object.assign(L, randomLook());
      S.hull = Math.floor(Math.random() * HULL_COLORS.length);
      S.sail = Math.floor(Math.random() * SAIL_COLORS.length);
      S.trim = Math.floor(Math.random() * TRIM_COLORS.length);
      refreshers.forEach((f) => f());
      onChange();
    },
    refresh() { refreshers.forEach((f) => f()); },
    get tab() { return tab; },
  };
}
