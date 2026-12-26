import { defaults, effectLabels } from './finish.js';
import { physicsControls, physicsOptions } from './tree-physics.js';
import { speciesDefaults, SPECIES_LIST } from './species.js';
import { appearance, seasons } from './seasonal-foliage.js';
import { portrait } from './portrait.js';
import { referenceProfile, overlap } from './silhouette.js';
import { referencesFor } from './reference-outlines.js';

// Keep the original ten first and preserve their saved growth defaults.
const benchmarks = ['neem','raintree','coconut','mango','tamarind','teak','banyan','banana','bamboo','palmyra'];
const names = [...benchmarks,...SPECIES_LIST.filter(key=>!benchmarks.includes(key))];
const $ = id => document.getElementById(id);
const photo = $('reference'), trace = $('trace'), pane = $('photo').parentElement;
const picker = $('referencePicker');
const [manifest, gallery] = await Promise.all([
  fetch('./references/manifest.json').then(r=>r.json()).catch(()=>({})),
  fetch('./reference-outlines/manifest.json').then(r=>r.json()).catch(()=>[]),
]);
let photos, activePhoto;
const species = Object.fromEntries(names.map(name => {
  const label = speciesDefaults(name).label;
  const short = name === 'raintree' ? 'Rain tree' : name[0].toUpperCase()+name.slice(1);
  return [name, [benchmarks.includes(name) ? short : label, manifest[name]?.taxon ?? '']];
}));
const studio = portrait($('model'));
const query = new URLSearchParams(location.search);
const effects = Object.keys(effectLabels);
for (const id of effects) {
  const label = document.createElement('label');
  label.className = 'check';
  const input = document.createElement('input');
  input.type = 'checkbox';
  input.id = id;
  label.append(input,' '+effectLabels[id]);
  $('wind').parentElement.parentElement.append(label);
}
const settings = {...defaults(matchMedia('(pointer: coarse)').matches),cinema:true, wind:false, floor:true, exposure:1, wetness:0, relief:1, light:'Daylight'};
const motionAllowed = !matchMedia('(prefers-reduced-motion: reduce)').matches;
const seasonalOptions = ['fruit','flowers','leafFall'];
settings.season = 'summer';
settings.leafFall = motionAllowed;
let view = 'Front';
let key, params, result, reference, points, drawing, custom, timer, messageTimer;
function message(text) {
  $('status').textContent = text;
  $('status').hidden = false;
  clearTimeout(messageTimer);
  messageTimer = setTimeout(()=> $('status').hidden = true, 4500);
}
function score() {
  const n = overlap(reference, result?.shape);
  $('score').value = n == null ? '—' : Math.round(n)+'%';
  $('meter').value = n ?? 0;
  $('fit').disabled = n == null || !!drawing;
  $('detail').textContent = drawing ? 'Click along the outer edge and include the trunk base.'
    : reference ? 'Approximate outline · fixed front view'
    : !custom && !manifest[key] ? 'Choose a full-tree photo to compare.'
    : custom ? 'Draw an outline to enable comparison.'
    : 'No saved outline · trace a complete tree to score.';
  return n;
}
function paint() {
  const data = drawing ?? points ?? [];
  trace.firstElementChild.setAttribute('points',data.map(([x,y])=>[1000*x,1000*y].join(',')).join(' '));
  $('undo').disabled = !drawing?.length;
  $('finish').disabled = !drawing || drawing.length < 3;
}
function show(showOutline, edit = false) {
  drawing = edit ? [] : null;
  trace.classList.toggle('show',showOutline);
  trace.classList.toggle('editing',edit);
  $('outline').setAttribute('aria-pressed',String(showOutline));
  $('outline').textContent = points ? 'Outline' : 'Draw outline';
  $('redraw').hidden = !showOutline;
  $('drawing').hidden = !edit;
  picker.hidden = edit;
  pane.querySelector('.tools').hidden = edit;
  paint();
  score();
}
trace.setAttribute('viewBox','0 0 1000 1000');
trace.onclick = e => {
  if (!drawing) return;
  const b = trace.getBoundingClientRect();
  drawing.push([(e.clientX-b.x)/b.width,(e.clientY-b.y)/b.height]);
  paint();
};
$('outline').onclick = () => show(!trace.classList.contains('show'),!points);
$('redraw').onclick = () => show(true,true);
$('cancel').onclick = () => show(false);
$('undo').onclick = () => { drawing.pop(); paint(); };
$('finish').onclick = () => {
  const profile = referenceProfile(drawing,photo.naturalWidth/photo.naturalHeight);
  if (!profile) return message('Trace a wider, taller shape.');
  reference = profile;
  points = drawing;
  if (!custom) {
    try { localStorage.setItem(activePhoto.storage,JSON.stringify(points)); }
    catch { message('Outline available for this session only.'); }
  }
  show(true);
};
function sizePhoto() {
  const aspect = photo.naturalWidth/photo.naturalHeight;
  if (!aspect) return;
  const width = Math.min(pane.clientWidth,pane.clientHeight*aspect);
  $('photo').style.width = width+'px';
  $('photo').style.height = width/aspect+'px';
}
new ResizeObserver(sizePhoto).observe(pane);
photo.onload = () => {
  sizePhoto();
  reference = referenceProfile(points,photo.naturalWidth/photo.naturalHeight);
  $('outline').disabled = false;
  score();
};
photo.onerror = () => message('Reference unavailable. Choose a local photo.');
function link(url,label,title) {
  const a = document.createElement('a');
  a.href = url; a.textContent = label; a.target = '_blank'; a.rel = 'noopener'; a.title = title;
  return a;
}
function chooseReference(id) {
  photos = referencesFor(key,manifest[key],gallery);
  picker.replaceChildren(...photos.map((ref,i)=>new Option(
    ref.points ? 'Reference '+(i+1)+' · scored' : 'Original photo',ref.id
  )));
  const saved = photos.find(ref=>{
    try { return localStorage.getItem(ref.storage); } catch { return false; }
  });
  setPhoto(null,photos.find(ref=>ref.id===id) ?? saved ?? photos[0]);
}
picker.onchange = () => {
  setPhoto(null,photos.find(ref=>ref.id===picker.value));
  updateUrl();
};
function setPhoto(file,ref) {
  activePhoto = ref;
  picker.querySelector('[value="local"]')?.remove();
  if (file) picker.add(new Option('Local photo','local'));
  picker.value = file ? 'local' : ref?.id ?? '';
  picker.disabled = picker.length < 2;
  if (custom) URL.revokeObjectURL(custom);
  custom = file ? URL.createObjectURL(file) : null;
  reference = points = null;
  const missing = !file && !ref;
  $('choosePhoto').hidden = !missing;
  $('photo').hidden = missing;
  $('outline').disabled = true;
  photo.alt = species[key][0]+' reference';
  if (file) {
    photo.src = custom;
    $('credit').textContent = file.name+' · local photo';
  } else if (ref) {
    points = ref.points;
    try { points = JSON.parse(localStorage.getItem(ref.storage)) || points; } catch {}
    photo.src = ref.src;
    $('credit').replaceChildren('Photo by ',link(ref.source,ref.author,ref.title),' · ',link(ref.licenseUrl,ref.license,ref.license));
  } else {
    photo.removeAttribute('src');
    $('credit').textContent = 'Local references stay in your browser.';
  }
  show(false);
}
$('choosePhoto').onclick = $('upload').onclick = () => $('input').click();
$('input').onchange = e => {
  if (e.target.files[0]) { setPhoto(e.target.files[0]); updateUrl(); }
  e.target.value = '';
};

function build() {
  clearTimeout(timer);
  try {
    result = studio.build(params,settings);
    $('flowerView').hidden = !result.canFrameFlowers;
    if (view==='Flowers' && !result.canFrameFlowers) document.querySelector('[data-view="Front"]').click();
    $('fruitView').hidden = !result.canFrameFruit;
    if (view==='Fruit' && !result.canFrameFruit) document.querySelector('[data-view="Front"]').click();
    const load = result.physics;
    $('loadStats').textContent = load
      ? 'Estimated mass '+Math.round(load.mass).toLocaleString()+' kg · maximum drop '+load.maxDrop.toFixed(2)+' m'
      : 'No gravity load';
    $('stats').textContent = result.height.toFixed(1)+' m tall · '+result.triangles.toLocaleString()+' tree triangles';
    updateUrl();
  } catch (e) {
    result = null;
    console.error(e);
    $('stats').textContent = 'Model unavailable';
    message(e.message);
  }
  $('busy').hidden = true;
  return score();
}
function queue() {
  clearTimeout(timer);
  result = null;
  score();
  $('busy').textContent = 'Growing…';
  $('busy').hidden = false;
  timer = setTimeout(build,150);
}
function slider(section, obj, prop, label, min, max, step, value, callback) {
  const row = document.createElement('label');
  row.className = 'slider';
  row.innerHTML = '<span class="row"><span></span><output></output></span><input type="range">';
  row.querySelector('span span').textContent = label;
  const input = row.lastElementChild;
  Object.assign(input,{min,max,step,value:Number.isFinite(value) ? value : obj[prop]});
  function sync() {
    obj[prop] = input.valueAsNumber;
    row.querySelector('output').value = input.value;
  }
  input.oninput = () => { sync(); callback(); };
  sync();
  $(section).append(row);
}
$('physics').onchange = () => {
  params.physics.enabled = $('physics').checked;
  $('physicsPanel').hidden = !params.physics.enabled;
  queue();
};
function syncSeason() {
  const {p,canFruit,canBloom,fall,bare} = appearance(params,settings);
  $('season').value = settings.season;
  $('fruit').disabled = !canFruit;
  $('fruit').checked = p.showFruit;
  $('flowers').disabled = !canBloom;
  $('flowers').checked = !!p.leaf.blossom;
  $('leafFall').disabled = !fall;
  $('leafFall').checked = fall && settings.leafFall;
  const notes = [];
  if (bare) notes.push('Bare winter branches.');
  else {
    if (!canFruit || !canBloom) notes.push('Dimmed fruit or flower options are unavailable for this species.');
    if (!fall) notes.push('Leaf fall is available on broadleaf trees in autumn.');
  }
  $('seasonNote').textContent = notes.join(' ');
}
$('season').onchange = () => {
  settings.season = $('season').value;
  syncSeason();
  queue();
};
for (const id of seasonalOptions) $(id).onchange = () => {
  settings[id] = $(id).checked;
  if (id==='leafFall') { studio.look(settings); updateUrl(); }
  else queue();
};
function controls(data) {
  const p = params, saved = data.params || {};
  $('physics').checked = p.physics.enabled;
  $('physicsPanel').hidden = !p.physics.enabled;
  $('physicsSliders').replaceChildren();
  for (const [id,[label,min,max,step]] of Object.entries(physicsControls)) {
    if (id === 'reinforcement' && p.form) continue;
    slider('physicsSliders',p.physics,id,label,min,max,step,p.physics[id],queue);
  }
  $('growth').replaceChildren();
  settings.age = ({areca:25,fern:8,papaya:5,bamboo:12,coffee:12,banana:5,tea:12})[key] ?? 45;
  slider('growth',settings,'age','Age in years',1,key==='banana'?10:100,1,data.age,queue);
  function add(prop,label,min,max,step=.01,leaf=false) {
    slider('growth',leaf ? p.leaf : p,prop,label,min,max,step,(leaf?saved.leaf:saved)?.[prop],queue);
  }
  if (p.form === 'palm') {
    add('palmHeight','Mature height',.05,35,.05);
    add('palmRadius','Stem radius',.05,.55,.005);
    add('lean','Lean angle',0,40,1);
  } else if (p.form === 'bamboo') {
    add('culms','Culms',2,55,1);
    add('culmHeight','Culm height',2,25,.1);
    add('culmArch','Arch',0,1);
  } else {
    add('thickness','Branch thickness',.4,2.5);
    add('branchAngle','Branch angle',5,100,1);
    add('irregularity','Irregularity',0,1);
    add('leafAge','Leafy seasons',1,8,1,true);
  }
  add('density','Leaf density',.2,2,.05,true);
  add('size','Leaf size',.01,Math.max(.5,p.leaf.size*2),.005,true);
  const lab = data.lab || {};
  if (seasons.includes(data.season)) settings.season = data.season;
  for (const id of seasonalOptions) {
    if (typeof lab[id]==='boolean') settings[id] = lab[id];
    else if (id!=='leafFall' || data.lab) settings[id] = id==='leafFall' ? motionAllowed : undefined;
  }
  syncSeason();
  $('look').replaceChildren();
  for (const [prop,label,min,max] of [['exposure','Exposure',.4,2],['relief','Bark relief',0,3],['wetness','Bark wetness',0,1]]) {
    slider('look',settings,prop,label,min,max,.05,lab[prop],()=>studio.look(settings));
  }
  if (Array.from($('light').options).some(o=>o.value===lab.light)) settings.light = lab.light;
  $('light').value = settings.light;
  for (const id of ['cinema','wind','floor',...effects]) {
    if (typeof lab[id]==='boolean') settings[id] = lab[id];
    $(id).checked = settings[id];
  }
}
function seed(n) {
  settings.seed = Number.isInteger(n) && n>=0 && n<=999999 ? n : 1234;
  $('seed').value = settings.seed;
}
function select(name,data={}) {
  const changed = key !== name;
  key = name;
  const previous = {...params?.physics};
  if (changed) {
    delete previous.density;
    delete previous.stiffness;
  }
  params = speciesDefaults(key);
  params.physics = physicsOptions(data.params ? data.params.physics : previous,key);
  $('picker').value = key;
  // Keep sprays further down the sunlit side branches of mature broadleaf trees.
  if (benchmarks.includes(key) && !params.form) {
    params.leaf.leafAge = Math.min(8,params.leaf.leafAge+2);
    params.leaf.density = 1.35;
    params.leaf.size *= 1.15;
  }
  params.showLeaves = true;

  const i = names.indexOf(key);
  [$('name').textContent,$('latin').textContent] = species[key];
  $('number').textContent = (i+1)+' / '+names.length;
  if (cards.get(key).hidden) {
    $('search').value = '';
    filterLibrary();
  }
  for (const [name,button] of cards) button.setAttribute('aria-pressed',String(name===key));
  revealSelection();
  if (changed || data.reference) chooseReference(data.reference);
  seed(data.seed);
  controls(data);
  queue();
}
for (const name of [...names].sort((a,b)=>species[a][0].localeCompare(species[b][0]))) {
  $('picker').add(new Option(species[name][0],name));
}
$('picker').onchange = e => select(e.target.value);
const cards = new Map();
function revealSelection() {
  const card = cards.get(key), grid = $('species');
  if (!card || card.hidden) return;
  if (card.offsetTop < grid.scrollTop || card.offsetTop+card.offsetHeight > grid.scrollTop+grid.clientHeight)
    grid.scrollTop = card.offsetTop - (grid.clientHeight-card.offsetHeight)/2;
}
function filterLibrary() {
  const q = $('search').value.trim().toLowerCase();
  let count = 0;
  for (const [name,card] of cards) {
    card.hidden = !card.title.toLowerCase().includes(q) && !name.includes(q);
    if (!card.hidden) count++;
  }
  if (q) $('species').scrollTop = 0;
  else revealSelection();
  $('matches').textContent = count ? count+' / '+names.length : 'No matches';
}
$('search').oninput = filterLibrary;
for (const name of names) {
  const button = document.createElement('button'), img = new Image();
  cards.set(name, button);
  button.title = species[name].join(' · ');
  button.setAttribute('aria-label',species[name][0]);
  img.alt = '';
  img.loading = 'lazy';
  if (manifest[name]) img.src = './references/thumbs/'+manifest[name].file;
  const label = document.createElement('span');
  label.textContent = name === 'saraca' ? 'Saraca' : species[name][0].replace(/ \(.*\)$/, '');
  button.append(img,label);
  button.onclick = () => select(name);
  $('species').append(button);
}
filterLibrary();
$('previous').onclick = () => select(names[(names.indexOf(key)+names.length-1)%names.length]);
$('next').onclick = () => select(names[(names.indexOf(key)+1)%names.length]);
$('reset').onclick = () => select(key,{season:'summer',lab:{},params:{}});
$('random').onclick = () => { seed(Math.floor(Math.random()*1e6)); queue(); };
$('seed').onchange = e => { seed(e.target.valueAsNumber); queue(); };
for (const id of ['light','cinema','floor','wind',...effects]) $(id).onchange = e => {
  settings[id] = id==='light' ? e.target.value : e.target.checked;
  if (id==='cinema') queue(); else studio.look(settings);
};
for (const button of document.querySelectorAll('[data-view]')) button.onclick = () => {
  for (const b of document.querySelectorAll('[data-view]')) b.setAttribute('aria-pressed',String(b===button));
  view = button.dataset.view;
  studio.frame(view);
  updateUrl();
};
$('orbit').onclick = e => {
  const on = e.target.getAttribute('aria-pressed') !== 'true';
  studio.rotate(on);
  e.target.setAttribute('aria-pressed',String(on));
};
async function locked(fn) {
  const panels = document.querySelectorAll('main,header');
  panels.forEach(p=>p.inert=true);
  try { await fn(); } catch (e) { message(e.message); console.error(e); }
  finally { panels.forEach(p=>p.inert=false); }
}
$('fit').onclick = () => locked(async () => {
  const start = settings.seed, initial = score();
  let best = initial, winner = start;
  for (let i=1;i<5;i++) {
    $('busy').textContent = 'Comparing '+(i+1)+' / 5';
    $('busy').hidden = false;
    await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
    seed((start+i)%1000000);
    const n = build();
    if (n>best) { best=n; winner=settings.seed; }
  }
  seed(winner);
  build();
  $('detail').textContent = 'Best of five · seed '+winner+' · '+Math.round(initial)+'% → '+Math.round(best)+'%';
});
function download(blob,ext) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = key+'-'+settings.seed+'.'+ext;
  a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),30000);
}
for (const button of document.querySelectorAll('[data-export]')) {
  button.onclick = () => locked(async () => {
    $('exports').hidePopover();
    if (!result) build();
    if (!result) return;
    const format = button.dataset.export;
    $('busy').textContent = 'Preparing export…';
    $('busy').hidden = false;
    try {
      const blob = await studio.exportAsset(format, key+'-'+settings.seed);
      download(blob, {glb:'glb', ground:'ground.glb', obj:'obj.zip', textures:'textures.zip'}[format]);
    } finally {
      $('busy').hidden = true;
    }
  });
}
$('render').onclick = () => locked(async () => {
  $('exports').hidePopover();
  if (!result) build();
  if (result) download(await studio.still(),'png');
});
$('save').onclick = () => {
  const {age,seed,season,...lab} = settings;
  const data = {species:key,age,seed,season,params,lab,reference:activePhoto?.id};
  download(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}),'json');
};
$('load').onclick = () => $('file').click();
$('file').onchange = async e => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    if (!names.includes(data.species)) throw Error();
    select(data.species,data);
  } catch { message('Choose a JSON preset for a supported tree.'); }
};
const physics = {enabled:query.get('physics')==='1'};
for (const id of Object.keys(physicsControls)) {
  if (query.get(id)) physics[id] = Number(query.get(id));
}
const initialLab = {};
for (const id of seasonalOptions) {
  if (['0','1'].includes(query.get(id))) initialLab[id] = query.get(id)==='1';
}
select(names.includes(query.get('species')) ? query.get('species') : names[0],{seed:Number(query.get('seed') ?? 1234),reference:query.get('ref'),season:query.get('season'),lab:initialLab,params:{physics}});
for (const button of document.querySelectorAll('[data-view]')) {
  if (button.dataset.view === query.get('view')) button.click();
}
function updateUrl() {
  const url = new URL(location.href);
  url.search = new URLSearchParams({species:key,seed:settings.seed});
  if (params.physics.enabled) url.searchParams.set('physics','1');
  const defaults = physicsOptions({},key);
  for (const id of Object.keys(physicsControls))
    if (params.physics[id]!==defaults[id]) url.searchParams.set(id,params.physics[id]);
  if (settings.season!=='summer') url.searchParams.set('season',settings.season);
  for (const id of seasonalOptions) {
    if (id==='leafFall' && settings.leafFall===motionAllowed) continue;
    if (typeof settings[id]==='boolean') url.searchParams.set(id,settings[id]?'1':'0');
  }
  if (activePhoto && photos.length>1) url.searchParams.set('ref',activePhoto.id);
  if (view !== 'Front') url.searchParams.set('view',view);
  history.replaceState(null,'',url);
}
