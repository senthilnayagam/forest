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
#demo .tabs { display: flex; gap: 2px; padding: 2px; border-radius: 10px; background: rgba(0,0,0,0.25); }
#demo .tabs button { border: none; background: transparent; padding: 5px 10px; }
#demo .tabs button.on { background: #e9f2dc; color: #17210f; }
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
@media (max-width: 700px) { #demo { bottom: 8px; padding: 7px 8px; gap: 5px 8px;
    box-sizing: border-box; width: calc(100vw - 12px); max-width: 100%; max-height: 42vh; overflow: auto; }
  #demo .grp { max-width: 100%; flex-wrap: wrap; justify-content: center; }
  #demo select { max-width: 39vw; min-width: 0; }
  #demo select, #demo button { padding: 5px; }
  .lil-gui.root { max-height: 56vh; }
  #demo .lbl { display: none; } #stats { display: none; } }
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

  // two tabs: Trees (forests and the single-tree generator) and
  // Plants & farms (the garden showcase and crop fields)
  const tab = () => (['Garden', 'Farm'].includes(api.state.mode) ? 'plants' : 'trees');
  const tabs = el('div', { className: 'tabs' });
  const tabBtn = (id, text) => {
    const b = el('button', { textContent: text });
    b.onclick = () => { if (tab() === id) return; if (id === 'plants') api.showGarden(); else api.showForest(api.state.forestType); refresh(); };
    b.dataset.tab = id;
    tabs.append(b);
    return b;
  };
  tabBtn('trees', '🌳 Trees'); tabBtn('plants', '🌾 Plants & farms');
  const sceneSel = select([...FOREST_TYPES, ['tree', '🌳 Single tree (generator)']], api.sceneValue(), (v) => {
    if (v === 'tree') api.showTree(); else api.showForest(v);
    refresh();
  });
  const plantSel = select([['garden', '🌿 Plants garden (all species)'], ...api.farms().map(([k, label]) => ['farm:' + k, '🌾 ' + label])], api.sceneValue(), (v) => {
    if (v === 'garden') api.showGarden(); else api.showFarm(v.slice(5));
    refresh();
  });
  const stageSel = select([['ripe', 'Ripe, ready to harvest'], ['green', 'Growing (green)']], api.state.cropStage, (v) => api.showFarm(api.state.crop, v));
  const PLANT_VIEWS = { Garden: [['Garden tour', 'Orbit'], ['Overview', 'Overview'], ['Hibiscus', 'Hibiscus flowers'], ['Jasmine', 'Jasmine flowers'], ['Bougainvillea', 'Bougainvillea'], ['Oleander', 'Oleander flowers'], ['Lantana', 'Lantana flowers']], Farm: [['Over the crop', 'Fly over the crop'], ['Walk the field', 'Walk the rows'], ['Field edge', 'Field edge'], ['Aerial', 'Aerial']] };
  const plantView = el('select');
  plantView.onchange = () => api.cameraView(plantView.value);
  const speciesSel = select(api.speciesList(), api.state.species, (v) => api.setSpecies(v));
  const viewSel = select(VIEWS, 'Canopy flyover', (v) => api.cameraView(v));
  const settingsBtn = el('button', { textContent: '⚙ Tree settings', title: 'Show or hide the full generator panel' });
  settingsBtn.onclick = () => api.toggleGUI();

  const timeBtns = TIMES.map(([icon, name, h]) => btn(icon, `${name} (${String(Math.floor(h)).padStart(2, '0')}:${String(Math.round((h % 1) * 60)).padStart(2, '0')})`,
    () => api.setTime(h), () => Math.abs(api.state.hours - h) < 0.05 && !api.state.dayCycle, 'time-btn'));
  const cycleBtn = btn('⏵ day cycle', 'Let the sun move through the day', () => api.toggleCycle(), () => api.state.dayCycle);
  const skySel = select(SKIES, api.state.weather, (v) => { api.setWeather(v); refresh(); });
  const windBtns = WINDS.map(([k, name]) => btn(name, `Wind: ${name}`, () => api.setWind(k), () => api.state.windPreset === k));

  const sceneGrp = group('Scene', sceneSel, speciesSel, viewSel, settingsBtn, plantSel, stageSel, plantView);
  const lab = el('a', { textContent: 'Realism lab ↗', href: './realism.html' });
  lab.style.color = '#c2e692';
  bar.append(tabs, lab, sceneGrp, group('Time', ...timeBtns, cycleBtn), group('Sky', skySel), group('Wind', ...windBtns));

  let lastPlantMode = null;
  function refresh() {
    const plants = tab() === 'plants';
    for (const b of tabs.children) b.classList.toggle('on', b.dataset.tab === tab());
    const isTree = !plants && api.state.mode !== 'Jungle';
    sceneSel.style.display = plants ? 'none' : '';
    plantSel.style.display = plantView.style.display = plants ? '' : 'none';
    if (plants) {
      plantSel.value = api.sceneValue();
      const farm = api.state.mode === 'Farm';
      stageSel.style.display = farm && api.farms().find((f) => f[0] === api.state.crop)?.[2] ? '' : 'none';
      stageSel.value = api.state.cropStage;
      if (lastPlantMode !== api.state.mode) {
        plantView.replaceChildren(...PLANT_VIEWS[api.state.mode].map(([v, t]) => el('option', { value: v, textContent: t })));
        lastPlantMode = api.state.mode;
      }
      if (PLANT_VIEWS[api.state.mode].some(([v])=>v===api.state.cameraView)) {
        plantView.value = api.state.cameraView;
      }
    } else { stageSel.style.display = 'none'; lastPlantMode = null; }
    if (!plants) sceneSel.value = api.sceneValue();
    speciesSel.style.display = isTree ? '' : 'none';
    settingsBtn.textContent = isTree ? '⚙ Tree settings' : '⚙ Render';
    viewSel.style.display = isTree || plants ? 'none' : '';
    if (!isTree && !plants) viewSel.value = api.state.cameraView || 'Canopy flyover';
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
