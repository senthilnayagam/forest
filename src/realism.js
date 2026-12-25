import { speciesDefaults } from './species.js';
import { portrait } from './portrait.js';
import { referenceProfile, overlap } from './silhouette.js';
import { referenceOutlines } from './reference-outlines.js';

const species = {
  neem:['Neem','Azadirachta indica'], raintree:['Rain tree','Samanea saman'],
  coconut:['Coconut','Cocos nucifera'], mango:['Mango','Mangifera indica'],
  tamarind:['Tamarind','Tamarindus indica'], teak:['Teak','Tectona grandis'],
  banyan:['Banyan','Ficus benghalensis'], banana:['Banana','Musa spp.'],
  bamboo:['Bamboo','Bambusoideae'], palmyra:['Palmyra','Borassus flabellifer'],
};
const names = Object.keys(species);
const $ = id => document.getElementById(id);
const photo = $('reference'), trace = $('trace'), pane = $('photo').parentElement;
const manifest = await fetch('./references/manifest.json').then(r=>r.json()).catch(()=>({}));
const studio = portrait($('model'));
const query = new URLSearchParams(location.search);
const settings = {cinema:true, wind:false, floor:true, exposure:1, wetness:0, relief:1, light:'Daylight'};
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
    : custom ? 'Draw an outline to enable comparison.'
    : 'Partial or group view · use a full tree photo to score.';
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
    try { localStorage.setItem('forest-outline-'+key,JSON.stringify(points)); }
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
function setPhoto(file) {
  if (custom) URL.revokeObjectURL(custom);
  custom = file ? URL.createObjectURL(file) : null;
  reference = points = null;
  const ref = manifest[key];
  $('outline').disabled = true;
  photo.alt = species[key][0]+' reference';
  if (file) {
    photo.src = custom;
    $('credit').textContent = file.name+' · local photo';
  } else if (ref) {
    points = referenceOutlines[key];
    try { points = JSON.parse(localStorage.getItem('forest-outline-'+key)) || points; } catch {}
    photo.src = './references/'+ref.file;
    $('credit').replaceChildren('Photo by ',link(ref.source,ref.author,ref.title),' · ',link(ref.licenseUrl,ref.license,ref.license));
  } else {
    photo.removeAttribute('src');
    $('credit').textContent = 'Choose a local reference.';
  }
  show(false);
}
$('upload').onclick = () => $('input').click();
$('input').onchange = e => {
  if (e.target.files[0]) setPhoto(e.target.files[0]);
  e.target.value = '';
};

function build() {
  clearTimeout(timer);
  try {
    result = studio.build(params,settings);
    $('stats').textContent = result.height.toFixed(1)+' m tall · '+result.triangles.toLocaleString()+' tree triangles';
    history.replaceState(null,'','?species='+key+'&seed='+settings.seed);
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
function controls(data) {
  const p = params, saved = data.params || {};
  $('growth').replaceChildren();
  settings.age = key === 'banana' ? 5 : key === 'bamboo' ? 12 : 45;
  slider('growth',settings,'age','Age in years',1,key==='banana'?10:100,1,data.age,queue);
  function add(prop,label,min,max,step=.01,leaf=false) {
    slider('growth',leaf ? p.leaf : p,prop,label,min,max,step,(leaf?saved.leaf:saved)?.[prop],queue);
  }
  if (p.form === 'palm') {
    add('palmHeight','Mature height',1,35,.1);
    add('palmRadius','Stem radius',.05,.55,.005);
    add('lean','Lean angle',0,40,1);
  } else if (p.form === 'bamboo') {
    add('culms','Culms',2,55,1);
    add('culmHeight','Culm height',2,25,.1);
    add('culmArch','Arch',0,1);
  } else {
    add('thickness','Branch thickness',.4,2.5);
    add('branchAngle','Branch angle',10,85,1);
    add('irregularity','Irregularity',0,1);
    add('leafAge','Leafy seasons',1,8,1,true);
  }
  add('density','Leaf density',.2,2,.05,true);
  add('size','Leaf size',.01,Math.max(.5,p.leaf.size*2),.005,true);
  const lab = data.lab || {};
  $('look').replaceChildren();
  for (const [prop,label,min,max] of [['exposure','Exposure',.4,2],['relief','Bark relief',0,3],['wetness','Bark wetness',0,1]]) {
    slider('look',settings,prop,label,min,max,.05,lab[prop],()=>studio.look(settings));
  }
  if (Array.from($('light').options).some(o=>o.value===lab.light)) settings.light = lab.light;
  $('light').value = settings.light;
  for (const id of ['cinema','wind','floor']) {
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
  params = speciesDefaults(key);
  // Keep sprays further down the sunlit side branches of mature broadleaf trees.
  if (!params.form) {
    params.leaf.leafAge = Math.min(8,params.leaf.leafAge+2);
    params.leaf.density = 1.35;
    params.leaf.size *= 1.15;
  }
  params.showLeaves = true;
  params.leaf.blossom = params.leaf.flowers || null;
  const i = names.indexOf(key);
  [$('name').textContent,$('latin').textContent] = species[key];
  $('number').textContent = (i+1)+' / '+names.length;
  Array.from($('species').children).forEach((b,j)=>b.setAttribute('aria-pressed',String(i===j)));
  if (changed) setPhoto();
  seed(data.seed);
  controls(data);
  queue();
}
for (const name of names) {
  const button = document.createElement('button'), img = new Image();
  img.alt = '';
  if (manifest[name]) img.src = './references/'+manifest[name].file;
  button.append(img,species[name][0]);
  button.onclick = () => select(name);
  $('species').append(button);
}
$('previous').onclick = () => select(names[(names.indexOf(key)+names.length-1)%names.length]);
$('next').onclick = () => select(names[(names.indexOf(key)+1)%names.length]);
$('reset').onclick = () => select(key);
$('random').onclick = () => { seed(Math.floor(Math.random()*1e6)); queue(); };
$('seed').onchange = e => { seed(e.target.valueAsNumber); queue(); };
for (const id of ['light','cinema','floor','wind']) $(id).onchange = e => {
  settings[id] = id==='light' ? e.target.value : e.target.checked;
  if (id==='cinema') queue(); else studio.look(settings);
};
for (const button of document.querySelectorAll('[data-view]')) button.onclick = () => {
  for (const b of document.querySelectorAll('[data-view]')) b.setAttribute('aria-pressed',String(b===button));
  studio.frame(button.dataset.view);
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
$('render').onclick = () => locked(async () => {
  if (!result) build();
  if (result) download(await studio.still(),'png');
});
$('save').onclick = () => {
  const {age,seed,...lab} = settings;
  const data = {species:key,age,seed,season:'summer',params,lab};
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
  } catch { message('Choose a JSON preset for a benchmark species.'); }
};
select(names.includes(query.get('species')) ? query.get('species') : names[0],{seed:Number(query.get('seed') ?? 1234)});
