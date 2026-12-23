// Deep Sea Tower Defence, selainversio. Säännöt, kentät, mallit ja valikkojen sisältö tulevat samasta
// C#-koodista kuin Unity-projektissa (käännetty WebAssemblyksi kansioon engine). Tämä tiedosto vain
// piirtää: varjostimet vastaavat tiedostoja Reef.shader ja Glow.shader, käyttöliittymä tiedostoa Hud.cs.
import * as THREE from 'three';
import { dotnet } from './engine/dotnet.js';

const $ = id => document.getElementById(id), KEY = 'deepsea-td';
const fail = e => { console.error(e); $('load').textContent = 'Peli ei käynnistynyt tässä selaimessa. The game could not start in this browser. ' + (e?.message || ''); };
addEventListener('unhandledrejection', e => $('load') && fail(e.reason));

// ---- C#-osan lataus ----
const runtime = await dotnet.withModuleConfig({ onDownloadResourceProgress: (n, all) => { $('bar').max = all; $('bar').value = n; } }).create();
const Host = (await runtime.getAssemblyExports('host')).Host;
const floats = (p, n) => new Float32Array(runtime.localHeapViewU8().buffer, p, n);
let saved = '';
try { saved = localStorage.getItem(KEY) || ''; } catch { }
const english = !/^fi/i.test(navigator.language);
const ptr = Host.Init(saved || (english ? 'en' : ''), Math.random() * 1e9 | 0);
const today = () => Host.Today(Math.floor((Date.now() - new Date().getTimezoneOffset() * 60000) / 864e5) - 18262); // päiviä vuodesta 2020 paikallista aikaa
today(); addEventListener('focus', today); addEventListener('pointerdown', today, true);
const [pPos, pCol, pUv, pViews, pBiome, MAXQ] = ptr;

// ---- Ääni: näytteet laskee C# (SoundBank.cs), tämä vain soittaa ne kuten Sounds.cs ----
let audio, audible = true, battle = 0, musicGain;
const buffers = [];
function sample(i) {
  const [p, n, rate] = Host.Audio(i), b = audio.createBuffer(1, n, rate);
  b.copyToChannel(floats(p, n).slice(), 0); Host.Free();
  return b;
}
async function startAudio() {
  if (navigator.audioSession) navigator.audioSession.type = 'playback'; // iPhonen äänettömyyskytkin ei mykistä peliä
  audio = new (window.AudioContext || window.webkitAudioContext)();
  const count = Host.Audio(0)[3]; Host.Free();
  const breathe = () => new Promise(r => setTimeout(r)); // peli ei pysähdy laskennan ajaksi
  for (let i = 0; i < count; i++) { buffers[i] = sample(i); if (i % 4 === 3) await breathe(); }
  const stems = [];
  for (let i = 0; i < 2; i++) { await breathe(); stems.push(sample(count + i)); }
  const at = audio.currentTime + .1;
  musicGain = stems.map(buffer => {
    const s = audio.createBufferSource(), g = audio.createGain();
    s.buffer = buffer; s.loop = true; g.gain.value = 0; s.connect(g).connect(audio.destination); s.start(at);
    return g.gain;
  });
}
function play(i) {
  if (!audible || !buffers[i] || audio.state !== 'running') return;
  const s = audio.createBufferSource();
  s.buffer = buffers[i]; s.playbackRate.value = .96 + Math.random() * .08; s.connect(audio.destination); s.start();
}
let musicNow = '';
function music(level) {
  if (!musicGain || level === musicNow) return;
  musicNow = level; battle = +level;
  musicGain[0].setTargetAtTime(battle < 0 ? 0 : 1, audio.currentTime, .5);
  musicGain[1].setTargetAtTime(Math.max(0, battle), audio.currentTime, .9);
}
const wake = () => { if (!audio) startAudio(); if (audio.state !== 'running' && !document.hidden) audio.resume(); };
for (const n of ['pointerup', 'touchend', 'click', 'keydown']) addEventListener(n, wake, true);
document.addEventListener('visibilitychange', () => { if (audio) document.hidden ? audio.suspend() : audio.resume(); });

// ---- Piirto ----
const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
document.body.prepend(renderer.domElement);
const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(34, 1, 1, 220);
scene.background = new THREE.Color();
// Lineaarinen kuva sRGB-puskuriin, jotta hehkut summautuvat samalla tavalla kuin Unityssä.
const target = new THREE.WebGLRenderTarget(4, 4, { samples: 4, colorSpace: THREE.SRGBColorSpace });
const postMaterial = m => new THREE.ShaderMaterial({ uniforms: { m: { value: m } }, depthTest: false, vertexShader: 'varying vec2 u;void main(){u=uv;gl_Position=vec4(position.xy,0.,1.);}', fragmentShader: 'varying vec2 u;uniform sampler2D m;void main(){gl_FragColor=vec4(pow(texture2D(m,u).rgb,vec3(1./2.2)),1.);}' });
const post = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), postMaterial(target.texture));
post.frustumCulled = false;
const postScene = new THREE.Scene(); postScene.add(post);
const clock = { value: 0 }, v3 = () => ({ value: new THREE.Vector3() });
const U = { t: clock, water: { value: null }, sun: v3(), wat: v3(), deep: v3(), field: { value: new THREE.Vector2(15, 10) }, caustics: { value: 1.9 } };
const reefMaterial = uniforms => new THREE.ShaderMaterial({
  uniforms,
  vertexShader: `attribute vec4 tint;attribute vec2 ext;uniform float t;varying vec3 w,n;varying vec4 c;varying float det;
  void main(){vec3 p=position;
    if(ext.x<-.5){float s=t*11.+(-ext.x-1.)*3.14159;p.y+=max(0.,sin(s))*.16;p.z-=cos(s)*.14;}
    vec4 q=modelMatrix*vec4(p,1.);float s=max(ext.x,0.);
    q.x+=sin(t*1.3+q.x*.5-q.z*.4)*s;q.z-=cos(t*1.1+q.x*.4)*s*.6;
    w=vec3(q.x,q.y,-q.z);vec3 m=mat3(modelMatrix)*normal;n=vec3(m.x,m.y,-m.z);
    c=vec4(tint.rgb*tint.rgb,tint.a);det=ext.y;gl_Position=projectionMatrix*viewMatrix*q;}`,
  fragmentShader: `uniform sampler2D water;uniform vec3 sun,wat,deep;uniform vec2 field;uniform float t,caustics;varying vec3 w,n;varying vec4 c;varying float det;
  void main(){vec3 N=normalize(n),eye=vec3(cameraPosition.xy,-cameraPosition.z),V=normalize(eye-w);
    vec2 uv=abs(N.y)>.5?w.xz*.15:vec2(w.x+w.z,w.y)*.15;vec3 st=texture2D(water,uv).rgb;
    vec3 al=c.rgb*mix(1.,(.5+.5*st.g)*(.55+.9*st.b),det);
    float c1=texture2D(water,w.xz*.085+vec2(t*.012,t*.008)).r,c2=texture2D(water,w.xz*.105+vec2(.4-t*.011,t*.013)).r;
    float ca=min(c1,c2)*clamp(N.y,0.,1.);
    float d=clamp(dot(N,vec3(-.503,.755,.423))*.65+.35,0.,1.);
    vec3 li=sun*(d*d*1.5+ca*caustics)+wat*(.55+.45*N.y);float r=1.-clamp(dot(N,V),0.,1.);
    vec3 o=al*li+wat*(r*r*r*.45)+c.rgb*c.a*1.7;
    gl_FragColor=vec4(mix(o,deep,smoothstep(0.,9.,length(max(abs(w.xz)-field,0.)))),1.);}`,
});
const reef = reefMaterial(U);

const gGeo = new THREE.BufferGeometry(), gIdx = [];
for (let i = 0; i < MAXQ; i++) gIdx.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3);
gGeo.setIndex(gIdx);
const glowData = [['position', pPos, 3], ['tint', pCol, 4], ['shape', pUv, 4]].map(([name, p, size]) => {
  const a = new THREE.BufferAttribute(new Float32Array(MAXQ * 4 * size), size).setUsage(THREE.DynamicDrawUsage);
  gGeo.setAttribute(name, a);
  return { a, p, size };
});
const glowMesh = new THREE.Mesh(gGeo, new THREE.ShaderMaterial({
  uniforms: { t: clock }, transparent: true, depthWrite: false, side: THREE.DoubleSide,
  blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
  vertexShader: 'attribute vec4 tint,shape;varying vec4 c,u;void main(){c=tint;u=shape;gl_Position=projectionMatrix*viewMatrix*vec4(position.xy,-position.z,1.);}',
  fragmentShader: `uniform float t;varying vec4 c,u;void main(){vec2 p=u.xy;float r=length(p),k=u.z,a;
    if(k<.5){a=clamp(1.-r,0.,1.);a*=a;}
    else if(k<1.5){float w=sin(p.x*17.-t*26.+u.w*40.)*.22+sin(p.x*41.-t*47.)*.12;float d=abs(p.y+w*(1.-p.x*p.x));a=clamp(1.-d*5.,0.,1.)+.35*pow(clamp(1.-abs(p.y),0.,1.),3.);}
    else if(k<2.5)a=smoothstep(.7,.86,r)*(1.-smoothstep(.9,1.,r))+.14*step(r,.86);
    else if(k<3.5)a=1.;
    else if(k<4.5)a=smoothstep(.55,.92,r)*(1.-smoothstep(.93,1.,r))*.7+clamp(1.-length(p-vec2(-.35,.4))*4.,0.,1.);
    else a=pow(clamp(1.-abs(p.x),0.,1.),2.)*smoothstep(-1.,.4,p.y)*(.75+.25*sin(t*.6+u.w*9.));
    gl_FragColor=c*a;}` }));
glowMesh.frustumCulled = false; glowMesh.renderOrder = 1; scene.add(glowMesh);

{
  const [p] = Host.Water(), tex = new THREE.DataTexture(runtime.localHeapViewU8().slice(p, p + 256 * 256 * 4), 256, 256);
  Host.Free();
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearMipmapLinearFilter; tex.generateMipmaps = true; tex.needsUpdate = true;
  U.water.value = tex;
}

// ---- Mallit: C# rakentaa ne pyynnöstä, tässä ne muutetaan three.js:n oikeakätisiin koordinaatteihin ----
const geometries = new Map(), pools = new Map();
function geometry(key) {
  let g = geometries.get(key);
  if (g) return g;
  const [nv, ni, pp, pn, pc, pu, pi] = Host.Mesh(key);
  const pos = floats(pp, nv * 3).slice(), nor = floats(pn, nv * 3).slice(), col = Uint8Array.from(floats(pc, nv * 4), (v, i) => Math.min(1, i % 4 === 3 ? v : Math.sqrt(Math.max(v, 0))) * 255 + .5);
  const ext = floats(pu, nv * 2).slice(), idx = new (nv > 65535 ? Uint32Array : Uint16Array)(new Int32Array(runtime.localHeapViewU8().buffer, pi, ni));
  Host.Free();
  for (let i = 2; i < nv * 3; i += 3) { pos[i] = -pos[i]; nor[i] = -nor[i]; }
  for (let i = 0; i < ni; i += 3) { const a = idx[i]; idx[i] = idx[i + 1]; idx[i + 1] = a; }
  g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('tint', new THREE.BufferAttribute(col, 4, true)); g.setAttribute('ext', new THREE.BufferAttribute(ext, 2));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  geometries.set(key, g);
  return g;
}
function place(count) {
  const v = floats(pViews, count * 6);
  for (const p of pools.values()) p.used = 0;
  for (let i = 0; i < count * 6; i += 6) {
    const key = v[i];
    let p = pools.get(key);
    if (!p) { pools.set(key, p = { list: [], used: 0 }); }
    let m = p.list[p.used];
    if (!m) { const at = [v[i + 1], v[i + 2], v[i + 3], v[i + 4], v[i + 5]]; m = new THREE.Mesh(geometry(key), reef); p.list.push(m); scene.add(m); p.used++; set3(m, ...at); return place(count); }
    p.used++; set3(m, v[i + 1], v[i + 2], v[i + 3], v[i + 4], v[i + 5]);
  }
  for (const p of pools.values()) p.list.forEach((m, i) => m.visible = i < p.used);
}
function set3(m, x, y, z, yaw, s) { m.position.set(x, y, -z); m.rotation.y = -yaw * Math.PI / 180; m.scale.setScalar(Math.max(s, .001)); }
let shownWorld = -1;
function newWorld() {
  for (let key = 0; key < 100; key++) { const p = pools.get(key); if (p) p.list.forEach(m => scene.remove(m)); pools.delete(key); geometries.get(key)?.dispose(); geometries.delete(key); }
}

// ---- Tornien ja vihollisten pikkukuvat valikkoihin ----
const icons = new Map(), ICON = 112;
const iconUniforms = { ...U, t: { value: 0 }, sun: { value: new THREE.Vector3(1.9, 1.7, 1.35) }, wat: { value: new THREE.Vector3(.35, .75, .95) }, field: { value: new THREE.Vector2(99, 99) }, caustics: { value: 0 } };
const iconScene = new THREE.Scene(), iconCam = new THREE.PerspectiveCamera(24, 1, .5, 30), iconBase = new THREE.Mesh(undefined, reefMaterial(iconUniforms)), iconHead = new THREE.Mesh(undefined, iconBase.material);
iconScene.add(iconBase, iconHead); iconScene.background = new THREE.Color(0x07263d);
const iconTarget = new THREE.WebGLRenderTarget(ICON, ICON, { samples: 4, colorSpace: THREE.SRGBColorSpace }), iconOut = new THREE.WebGLRenderTarget(ICON, ICON);
const iconPost = new THREE.Scene(); iconPost.add(new THREE.Mesh(post.geometry, postMaterial(iconTarget.texture))); iconPost.children[0].frustumCulled = false;
function icon(id) {
  if (icons.has(id)) return icons.get(id);
  const tower = id < 300, size = tower ? 1.3 : (geometry(id).boundingSphere ?? (geometry(id).computeBoundingSphere(), geometry(id).boundingSphere)).radius * .88, mid = tower ? .85 : geometry(id).boundingSphere.center.y;
  iconBase.geometry = geometry(id); iconHead.visible = tower; if (tower) iconHead.geometry = geometry(id + 1);
  iconHead.position.y = 1.22; iconHead.rotation.y = iconBase.rotation.y = tower ? .5 : Math.PI - .7;
  iconCam.position.set(0, mid + size * 2.6, size * 3.9); iconCam.lookAt(0, mid, 0);
  renderer.setRenderTarget(iconTarget); renderer.render(iconScene, iconCam); renderer.setRenderTarget(iconOut); renderer.render(iconPost, iconCam);
  const px = new Uint8Array(ICON * ICON * 4); renderer.readRenderTargetPixels(iconOut, 0, 0, ICON, ICON, px); renderer.setRenderTarget(null);
  const c = document.createElement('canvas'); c.width = c.height = ICON;
  const x = c.getContext('2d'), d = x.createImageData(ICON, ICON);
  for (let y = 0; y < ICON; y++) d.data.set(px.subarray((ICON - 1 - y) * ICON * 4, (ICON - y) * ICON * 4), y * ICON * 4);
  x.putImageData(d, 0, 0);
  const url = c.toDataURL(); icons.set(id, url);
  return url;
}

// ---- Käyttöliittymä ----
const set = (el, s) => { if (el.textContent !== s) el.textContent = s; };
let shownMenu = -1, menuId = '', menuNote = '', shownRows = [];
function hud() {
  const [lives, money, coins, wave, speed, low, go, hint, shop, pause, sound, tune, setup, hero] = Host.Texts().split('\n');
  set($('lives'), lives); $('lives').classList.toggle('low', !!low); set($('money'), money); set($('coins'), coins); set($('wavenow'), wave); set($('setup'), setup);
  set($('speed'), speed); set($('shop'), shop); set($('pause'), pause); audible = !!sound; music(tune); set($('hint'), hint); $('heroes').hidden = !hero || !$('menu').hidden; set($('heroes'), hero); $('go').hidden = !go; set($('go'), go);
  const told = $('hud').hidden && !!hint; // koko ruudun sivulla ilmoitus näkyy otsikon alla
  set($('menutext'), told ? hint : menuNote); $('menutext').hidden = !told && !menuNote; $('menutext').classList.toggle('told', told);
}
// Kampasimpukat: ansaitut vaaleanpunaisina, puuttuvat tummina
const shells = (n, of = 3) => Array.from({ length: of }, (_, i) => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), u = document.createElementNS('http://www.w3.org/2000/svg', 'use'); u.setAttribute('href', '#shell'); if (i < n) s.setAttribute('class', 'on'); s.append(u); return s; });
// Uran kenttäpolku: rivi vasemmalta oikealle ja seuraava takaisin, muut rivit alareunaan
function trail(rows, list) {
  const make = (tag, name, ...parts) => { const e = document.createElement(tag); e.className = name; e.append(...parts); return e; };
  const press = (id, name, ...parts) => { const b = make('button', name, ...parts); b.dataset.id = id; return b; };
  const sea = make('li', 'sea'), deck = make('li', 'deck'), nodes = rows.filter(r => +r[12]), lines = Math.ceil(nodes.length / 10);
  const at = i => { const line = Math.floor(i / 10), k = line % 2 ? 9 - i % 10 : i % 10; return [5.5 + k * 9.9, (line + .47) / lines * 100 + Math.sin(k * 1.25 + line * 2) * 14 / lines]; };
  nodes.forEach(([key, name, note, , enabled, done, , picture, , , , , , stars, marks], i) => {
    const [x, y] = at(i), boss = marks.includes('b');
    if (i + 1 < nodes.length) for (let [u, v] = at(i + 1), k = 1; k < 7; k++) { const s = document.createElement('s'); s.style.cssText = `left:${x + (u - x) * k / 7}%;top:${y + (v - y) * k / 7}%`; sea.append(s); }
    const b = press(key, `node ${enabled ? done ? 'done' : 'open' : 'shut'}${boss ? ' boss' : ''}${marks.includes('n') ? ' next' : ''}${marks.includes('p') ? ' picked' : ''}`);
    b.style.left = x + '%'; b.style.top = y + '%'; b.disabled = !enabled;
    if (+picture >= 0) { const p = make('img', ''); p.src = icon(+picture); p.alt = ''; b.append(p); } else b.append(name);
    if (boss) b.append(make('small', '', +picture >= 0 ? name : document.documentElement.lang === 'en' ? 'BOSS' : 'POMO'));
    if (enabled) b.append(make('span', 'shells', ...shells(+stars)));
    if (note) b.append(make('em', '', note));
    b.setAttribute('aria-label', `${name}${boss ? ' boss' : ''}, ${stars}/3${note ? ', ' + note : ''}`);
    sea.append(b);
  });
  for (const [key, name, note, button, , , , , choices, chosen] of rows.filter(r => !+r[12])) {
    if (choices) {
      const back = press(`${key}:${+chosen - 1}`, 'quiet', '‹'), on = press(`${key}:${+chosen + 1}`, 'quiet', '›');
      back.disabled = +chosen === 0; on.disabled = +chosen === choices.split('|').length - 1;
      back.style.visibility = back.disabled ? 'hidden' : ''; on.style.visibility = on.disabled ? 'hidden' : '';
      deck.append(make('div', 'turner', back, make('span', '', name), on));
    } else if (button) deck.append(make('div', 'pick', make('div', '', make('b', '', name), make('small', '', note)), press(key, '', button)));
    else deck.append(press(key, 'quiet', name, make('small', '', note)));
  }
  list.replaceChildren(sea, deck);
}
function menu() {
  const text = Host.Menu(), box = $('menu');
  $('hud').classList.toggle('beside', !!text);
  if (!text) { menuId = ''; box.hidden = true; $('hud').hidden = false; return; }
  const [head, ...rows] = text.split('\n').map(r => r.split('\t')), [id, title, note, closable, close, footer, beside, path, tint, shade, won, tally] = head, list = $('items');
  const side = !!beside, fresh = id !== menuId, scroll = id === menuId ? list.scrollTop : 0, focus = document.activeElement?.dataset?.id;
  menuId = id; box.hidden = false; $('hud').hidden = !side;
  if (side) box.style.setProperty('--under', $('pause').getBoundingClientRect().bottom + 8 + 'px'); // paneeli alkaa tilarivin alta
  box.className = (side ? 'side' : id === 'main' ? 'full title' : ['setup', 'bonus', 'daily', 'records', 'career', 'world'].includes(id) ? 'full setup' : 'full') + (['main', 'pause', 'settings', 'reset', 'info', 'setup', 'end', 'bonus', 'daily', 'records', 'career', 'world', 'quick'].includes(id) ? ' short' : '');
  if (path) { box.className = 'full path'; box.style.setProperty('--tint', tint); box.style.setProperty('--shade', shade); }
  $('won').hidden = +won < 0; if (+won >= 0) $('won').replaceChildren(...shells(+won));
  $('tally').hidden = !tally; if (tally) $('tally').replaceChildren(...shells(1, 1), tally);
  set($('title'), title); set($('version'), footer); menuNote = note.replace('\v', '\n'); $('close').hidden = !closable; set($('close'), close);
  document.documentElement.lang = $('shop').textContent === 'Shop' ? 'en' : 'fi';
  list.classList.toggle('pair', id === 'daily' || id === 'bonus' || id === 'career' || id === 'world');
  const make = ([key, name, about, button, enabled, done, color, picture, choices, chosen, warning, open]) => {
    const li = document.createElement('li'), text = document.createElement('div'), b = document.createElement('b'), small = document.createElement('small');
    if (id === 'main') { // aloitussivulla koko rivi on yksi painike
      const b = document.createElement('button'), detail = document.createElement('small'), first = key === rows[0][0], half = ['career', 'levels'].includes(key), small = !half && !/^(resume|next|playcareer)/.test(key);
      b.dataset.id = key; b.textContent = name; b.className = first ? '' : 'quiet';
      if (!small) { detail.textContent = about; b.append(detail); }
      li.className = small ? 'small' : half ? 'half' : ''; li.append(b);
      return li;
    }
    const pic = document.createElement(+picture >= 0 ? 'img' : 'i');
    if (pic.tagName === 'IMG') { pic.src = icon(+picture); pic.alt = ''; } else pic.style.setProperty('--c', color);
    if (+picture < 0 && color === '#ffc95c') pic.hidden = true;
    b.textContent = name; small.textContent = about.replaceAll(' %', '\u00a0%'); text.append(b, small); li.append(pic, text);
    if (warning) { const w = document.createElement('small'); w.className = 'warn'; w.textContent = warning.replaceAll(' %', '\u00a0%'); text.append(w); }
    if (choices) { // vaihtoehdot rinnakkain, valittu on kultainen
      const group = document.createElement('div'); group.className = 'choices'; group.setAttribute('role', 'group'); group.setAttribute('aria-label', name);
      group.append(...choices.split('|').map((label, i) => {
        const b = document.createElement('button');
        b.textContent = label; b.dataset.id = key + ':' + i; b.className = i === +chosen ? '' : i < +open ? 'quiet' : 'quiet locked'; b.setAttribute('aria-pressed', i === +chosen);
        return b;
      }));
      li.className = 'choice'; li.append(group);
      return li;
    }
    if (!button) return li;
    const end = document.createElement(done ? 'span' : 'button'); end.textContent = button;
    if (!done) { end.dataset.id = key; end.setAttribute('aria-disabled', !enabled); if (!/^(bonus|playdaily|build|levelup|install|buytower|buymod|buyweapon|equip|opentower|openmod|play|playcareer|resume|next|levels)/.test(key)) end.className = 'quiet'; }
    li.append(end);
    return li;
  };
  if (path) { trail(rows, list); shownRows = []; if (focus) list.querySelector(`[data-id="${CSS.escape(focus)}"]`)?.focus(); return; }
  // Vain muuttuneet rivit vaihdetaan, jotta painallus ei katoa, kun luettelo päivittyy kesken aallon.
  if (!fresh && list.children.length === rows.length) rows.forEach((r, i) => { if (r.join('\t') !== shownRows[i]) list.children[i].replaceWith(make(r)); });
  else list.replaceChildren(...rows.map(make));
  shownRows = rows.map(r => r.join('\t'));
  list.scrollTop = scroll;
  if (side) $('hud').style.setProperty('--sheet', box.offsetWidth + 'px');
  if (fresh && id === 'daily') list.querySelector('button')?.closest('li').scrollIntoView({ block: 'nearest' }); // pelattava kenttä näkyviin
  if (focus) list.querySelector(`[data-id="${CSS.escape(focus)}"]`)?.focus();
}
$('items').addEventListener('click', e => { const b = e.target.closest('button'); if (b) Host.Press(b.dataset.id); });
$('close').onclick = () => Host.Press('close');
$('go').onclick = () => Host.Wave();
$('speed').onclick = () => Host.Speed();
$('heroes').onclick = () => Host.Hero();
$('pause').onclick = () => Host.Pause();
$('shop').onclick = () => Host.Shop();

// ---- Kosketus: yksi sormi napauttaa, kaksi sormea liikuttaa ja zoomaa. Hiirellä vedetään ja rullataan. ----
const fingers = new Map(), canvas = renderer.domElement;
let tapAt = null;
const nx = x => x / innerWidth * 2 - 1, ny = y => 1 - y / innerHeight * 2;
const grip = () => { const p = [...fingers.values()].slice(0, 2), [a, b] = [p[0], p[1] ?? p[0]]; return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) }; };
canvas.addEventListener('pointerdown', e => {
  canvas.setPointerCapture(e.pointerId); fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  tapAt = fingers.size === 1 ? { x: e.clientX, y: e.clientY } : null;
});
canvas.addEventListener('pointermove', e => {
  const f = fingers.get(e.pointerId);
  if (!f) return;
  if (tapAt && Math.hypot(e.clientX - tapAt.x, e.clientY - tapAt.y) > 12) tapAt = null;
  const before = grip(); f.x = e.clientX; f.y = e.clientY;
  if (fingers.size < 2 && e.pointerType !== 'mouse' || tapAt) return;
  const now = grip();
  Host.Pan((now.x - before.x) / innerWidth * 2, -(now.y - before.y) / innerHeight * 2);
  if (fingers.size > 1 && before.d > 20) Host.Zoom(now.d / before.d, nx(now.x), ny(now.y));
});
const lift = e => { fingers.delete(e.pointerId); if (tapAt && e.type === 'pointerup') Host.Tap(nx(tapAt.x), ny(tapAt.y)); tapAt = null; };
canvas.addEventListener('pointerup', lift); canvas.addEventListener('pointercancel', lift);
canvas.addEventListener('wheel', e => { e.preventDefault(); Host.Zoom(Math.exp(-e.deltaY * .0015), nx(e.clientX), ny(e.clientY)); }, { passive: false });
canvas.addEventListener('contextmenu', e => e.preventDefault());
for (const n of ['gesturestart', 'dblclick']) document.addEventListener(n, e => e.preventDefault());
addEventListener('keydown', e => { if (e.key === 'Escape') $('menu').hidden ? Host.Pause() : Host.Press('close'); const d = { ArrowLeft: [.2, 0], ArrowRight: [-.2, 0], ArrowUp: [0, -.2], ArrowDown: [0, .2] }[e.key]; if (d && $('menu').hidden) Host.Pan(...d); });

function fit() {
  const dpr = Math.min(devicePixelRatio || 1, 2);
  renderer.setPixelRatio(dpr); renderer.setSize(innerWidth, innerHeight, false); target.setSize(Math.round(innerWidth * dpr), Math.round(innerHeight * dpr));
  cam.aspect = innerWidth / innerHeight; cam.rotation.set(-56 * Math.PI / 180, 0, 0); cam.updateProjectionMatrix();
}
addEventListener('resize', fit);

// ---- Vaakataso: pystyssä olevalla puhelimella peli odottaa ja pyytää kääntämään ruudun ----
const portrait = matchMedia('(orientation:portrait) and (pointer:coarse)');
let stay = false;
const upright = () => portrait.matches && !stay;
const turned = () => document.body.classList.toggle('upright', upright());
portrait.addEventListener('change', turned); turned();
$('wide').hidden = !(document.fullscreenEnabled && screen.orientation?.lock);
$('wide').onclick = async () => { try { await document.documentElement.requestFullscreen(); await screen.orientation.lock('landscape'); } catch { } };
$('stay').hidden = window.top === window; // upotettu sivu ei aina voi kääntyä
$('stay').onclick = () => { stay = true; turned(); };

// ---- Pelisilmukka ----
function step(dt) {
  clock.value += dt;
  const [views, quads, world, version, sounds, save] = Host.Step(dt, cam.aspect);
  if (world !== shownWorld) { shownWorld = world; newWorld(); }
  place(views);
  const b = floats(pBiome, 15);
  cam.position.set(b[0], b[1], -b[2]); U.field.value.set(b[3], b[4]); U.caustics.value = b[5];
  U.sun.value.fromArray(b, 6); U.wat.value.fromArray(b, 9); U.deep.value.fromArray(b, 12); scene.background.setRGB(b[12], b[13], b[14], THREE.LinearSRGBColorSpace);
  for (const { a, p, size } of glowData) { const n = quads * 4 * size; a.array.set(floats(p, n)); a.clearUpdateRanges(); a.addUpdateRange(0, n); a.needsUpdate = true; }
  gGeo.setDrawRange(0, quads * 6);
  for (let i = 0; sounds >> i; i++) if (sounds >> i & 1) play(i);
  if (version !== shownMenu) { shownMenu = version; menu(); }
  hud();
  if (save) { const s = Host.Save(); try { localStorage.setItem(KEY, s); } catch { } }
}
function draw() { renderer.setRenderTarget(target); renderer.render(scene, cam); renderer.setRenderTarget(null); renderer.render(postScene, cam); }
fit(); step(0); $('load').remove();
let last = performance.now();
if (location.hash === '#test') Object.assign(window, { step, draw, Host, icon, THREE, geometry, reefMaterial, renderer, U, wake, audioState: () => ({ state: audio?.state, n: buffers.filter(Boolean).length, gains: musicGain?.map(g => g.value) }), info: () => renderer.info.render });
else renderer.setAnimationLoop(now => { const dt = Math.min((now - last) / 1000, .05); last = now; if (upright()) return; step(dt); draw(); });
