// Demo control bar: one-click scenes, time of day, sky and wind presets.
// The full lil-gui panel stays available for tree generation settings.
const TIMES = [
  ['🌅', 'Dawn', 6.3], ['☀️', 'Morning', 9], ['🌞', 'Noon', 12.5],
  ['🌇', 'Golden hour', 17.4], ['🌆', 'Dusk', 18.6], ['🌙', 'Night', 22],
];
const SKIES = [
  ['clear', 'Clear'], ['hazy', 'Humid haze'], ['mist', 'Mist'], ['overcast', 'Overcast'], ['rain', 'Rain'], ['storm', 'Thunderstorm'],
];
const WINDS = [['calm', 'Still'], ['breeze', 'Slow breeze'], ['windy', 'Fast breeze'], ['gale', 'Gale']];
const FOREST_TYPES = [
  ['rainforest', 'Tropical rainforest'], ['indian', 'Indian mixed forest'], ['himalayan', 'Himalayan hills'],
  ['coastal', 'Coastal Kerala'], ['arid', 'Arid Rajasthan'],
];
const VIEWS = [['Canopy flyover', 'Flyover'], ['Clearing', 'Clearing'], ['Edge', 'Forest edge'], ['Forest floor', 'Forest floor'], ['Aerial', 'Aerial']];

const css = `
#demo { position: fixed; left: 50%; bottom: 14px; transform: translateX(-50%); z-index: 20;
  display: flex; flex-wrap: wrap; gap: 6px 14px; align-items: center; justify-content: center;
  max-width: min(1180px, calc(100vw - 24px)); padding: 9px 14px; border-radius: 14px;
  background: rgba(16, 20, 16, 0.62); backdrop-filter: blur(8px); color: #eef3ea;
  font: 12px/1.2 ui-sans-serif, system-ui, -apple-system, sans-serif; box-shadow: 0 4px 24px rgba(0,0,0,0.25); }
#demo .grp { display: flex; align-items: center; gap: 4px; }
#demo .lbl { opacity: 0.6; margin-right: 2px; text-transform: uppercase; letter-spacing: 0.06em; font-size: 10px; }
#demo button, #demo select { font: inherit; color: inherit; background: rgba(255,255,255,0.08); border: 1px solid rgba(255,255,255,0.14);
  border-radius: 8px; padding: 5px 8px; cursor: pointer; }
#demo button:hover, #demo select:hover { background: rgba(255,255,255,0.16); }
#demo button.on { background: #e9f2dc; color: #17210f; border-color: #e9f2dc; }
#demo select option { color: #111; }
#demo .time-btn { padding: 4px 6px; font-size: 14px; }
#loading { position: fixed; inset: 0; display: none; align-items: center; justify-content: center; z-index: 15; pointer-events: none; }
#loading div { padding: 14px 20px; border-radius: 12px; background: rgba(16,20,16,0.7); color: #eef3ea; font: 14px ui-sans-serif, system-ui, sans-serif; }
#stats { bottom: auto !important; top: 14px; }
@media (max-width: 700px) { #demo { bottom: 8px; padding: 7px 8px; gap: 5px 8px; } #demo .lbl { display: none; } #stats { display: none; } }
`;

export function createDemoUI(api) {
  const style = document.createElement('style');
  style.textContent = css;
  document.head.appendChild(style);
  const bar = document.createElement('div');
  bar.id = 'demo';
  document.body.appendChild(bar);
  const loading = document.createElement('div');
  loading.id = 'loading';
  loading.innerHTML = '<div></div>';
  document.body.appendChild(loading);

  const el = (tag, props = {}, kids = []) => { const e = Object.assign(document.createElement(tag), props); kids.forEach((k) => e.append(k)); return e; };
  const group = (label, ...kids) => el('div', { className: 'grp' }, [el('span', { className: 'lbl', textContent: label }), ...kids]);
  const select = (opts, value, onChange) => {
    const s = el('select');
    for (const [v, t] of opts) s.append(el('option', { value: v, textContent: t }));
    s.value = value;
    s.onchange = () => onChange(s.value);
    return s;
  };
  const buttons = [];
  const btn = (text, title, onClick, isOn, cls = '') => {
    const b = el('button', { textContent: text, title, className: cls });
    b.onclick = () => { onClick(); refresh(); };
    buttons.push([b, isOn]);
    return b;
  };

  // scene: a forest type, or a single tree with the generator settings
  const sceneSel = select([...FOREST_TYPES, ['tree', '🌳 Single tree (generator)']], api.sceneValue(), (v) => {
    if (v === 'tree') api.showTree(); else api.showForest(v);
    refresh();
  });
  const speciesSel = select(api.speciesList(), api.state.species, (v) => api.setSpecies(v));
  const viewSel = select(VIEWS, 'Canopy flyover', (v) => api.cameraView(v));
  const settingsBtn = el('button', { textContent: '⚙ Tree settings', title: 'Show or hide the full generator panel' });
  settingsBtn.onclick = () => api.toggleGUI();

  const timeBtns = TIMES.map(([icon, name, h]) => btn(icon, `${name} (${String(Math.floor(h)).padStart(2, '0')}:${String(Math.round((h % 1) * 60)).padStart(2, '0')})`,
    () => api.setTime(h), () => Math.abs(api.state.hours - h) < 0.05 && !api.state.dayCycle, 'time-btn'));
  const cycleBtn = btn('⏵ day cycle', 'Let the sun move through the day', () => api.toggleCycle(), () => api.state.dayCycle);
  const skySel = select(SKIES, api.state.weather, (v) => { api.setWeather(v); refresh(); });
  const windBtns = WINDS.map(([k, name]) => btn(name, `Wind: ${name}`, () => api.setWind(k), () => api.state.windPreset === k));

  const sceneGrp = group('Scene', sceneSel, speciesSel, viewSel, settingsBtn);
  bar.append(sceneGrp, group('Time', ...timeBtns, cycleBtn), group('Sky', skySel), group('Wind', ...windBtns));

  function refresh() {
    const isTree = api.state.mode !== 'Jungle';
    sceneSel.value = api.sceneValue();
    speciesSel.style.display = isTree ? '' : 'none';
    settingsBtn.style.display = isTree ? '' : 'none';
    viewSel.style.display = isTree ? 'none' : '';
    if (!isTree) viewSel.value = api.state.tour ? 'Canopy flyover' : viewSel.value;
    speciesSel.value = api.state.species;
    skySel.value = api.state.weather;
    for (const [b, on] of buttons) b.classList.toggle('on', !!on());
  }
  setInterval(() => {
    const msg = api.loadingText();
    loading.style.display = msg ? 'flex' : 'none';
    if (msg) loading.firstChild.textContent = msg;
    if (api.state.dayCycle) refresh();
  }, 300);
  refresh();
  return { refresh };
}
