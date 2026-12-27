'use strict';
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const store = { get(k, d) { try { return JSON.parse(localStorage.getItem('kisobran.' + k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('kisobran.' + k, JSON.stringify(v)); } catch { } } };
let favs = store.get('favs', []), sel = store.get('sel', { here: true }), D = null, radar = null, map = null, run = 0, timer = null;

// ---------- pomoćno ----------
const CYR = { а:'a',б:'b',в:'v',г:'g',д:'d',ђ:'đ',е:'e',ж:'ž',з:'z',и:'i',ј:'j',к:'k',л:'l',љ:'lj',м:'m',н:'n',њ:'nj',о:'o',п:'p',р:'r',с:'s',т:'t',ћ:'ć',у:'u',ф:'f',х:'h',ц:'c',ч:'č',џ:'dž',ш:'š' };
const lat = s => String(s || '').replace(/[\u0400-\u04FF]/g, c => { const l = CYR[c.toLowerCase()]; return !l ? c : c === c.toLowerCase() ? l : l[0].toUpperCase() + l.slice(1); });
async function getJSON(u, ms = 15000) {
  const a = new AbortController(), t = setTimeout(() => a.abort(), ms);
  try { const r = await fetch(u, { signal: a.signal }); if (!r.ok) throw Error('HTTP ' + r.status); return await r.json(); } finally { clearTimeout(t); }
}
const loc = t => new Date((t + D.off) * 1000);                 // lokalno vreme mesta, čita se sa getUTC*
const hh = t => String(loc(t).getUTCHours()).padStart(2, '0');
const hm = t => hh(t) + ':' + String(loc(t).getUTCMinutes()).padStart(2, '0');
const DAN = ['ned', 'pon', 'uto', 'sre', 'čet', 'pet', 'sub'];
const pct = p => p == null ? '–' : (p < .03 ? '<5' : p > .97 ? '>95' : Math.round(p * 20) * 5) + '%';
const num = (v, d = 1) => v.toFixed(d).replace('.', ',');
const round = v => v == null ? '–' : (Math.round(v) || 0);

// ---------- ikonice ----------
const SUN = (x, y, r) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#ffd166"/><g stroke="#ffd166" stroke-width="3" stroke-linecap="round">${[...Array(8)].map((_, i) => { const a = i * Math.PI / 4, c = Math.cos(a), s = Math.sin(a); return `<path d="M${(x + c * (r + 4)).toFixed(1)} ${(y + s * (r + 4)).toFixed(1)}L${(x + c * (r + 9)).toFixed(1)} ${(y + s * (r + 9)).toFixed(1)}"/>`; }).join('')}</g>`;
const MOON = (x, y, k) => `<path transform="translate(${x} ${y}) scale(${k})" d="M6-15A15 15 0 1 0 15 6 12 12 0 0 1 6-15z" fill="#ffe9ad"/>`;
const CLOUD = (y, f = '#eef4f9') => `<path transform="translate(0 ${y})" d="M18 46a11 11 0 0 1 0-22 16 16 0 0 1 30-3 12.5 12.5 0 0 1 0 25z" fill="${f}"/>`;
const drops = (n, c = '#6fd3ff') => [...Array(n)].map((_, i) => `<path d="M${22 + i * 10} 49l-3 9" stroke="${c}" stroke-width="3.5" stroke-linecap="round"/>`).join('');
const flakes = [22, 33, 44].map((x, i) => `<circle cx="${x}" cy="${i % 2 ? 58 : 52}" r="3" fill="#fff"/>`).join('');
const ART = {
  clear: n => n ? MOON(32, 32, 1.25) : SUN(32, 32, 13), partly: n => (n ? MOON(43, 18, .8) : SUN(43, 20, 9)) + CLOUD(6),
  cloud: () => CLOUD(-4, '#b9c7d3') + CLOUD(6), fog: () => CLOUD(-6, '#cfd9e2') + '<path d="M12 48h40M18 56h28" stroke="#dfe8ef" stroke-width="3.5" stroke-linecap="round"/>',
  drizzle: () => CLOUD(-4) + drops(2), rain: () => CLOUD(-4, '#cfdbe5') + drops(3), snow: () => CLOUD(-4) + flakes,
  storm: () => CLOUD(-4, '#a9b8c6') + '<path d="M35 40l-9 12h7l-3 10 11-14h-7l4-8z" fill="#ffd166"/>' };
const icon = (k, n, c = '') => `<svg class="${c}" viewBox="0 0 64 64" aria-hidden="true">${ART[k](n)}</svg>`;
const NAME = { clear: 'Vedro', partly: 'Delimično oblačno', cloud: 'Oblačno', fog: 'Magla', drizzle: 'Slaba kiša', rain: 'Kiša', snow: 'Sneg', storm: 'Grmljavina' };
function kind(code) {
  return code >= 95 ? 'storm' : code >= 71 && code <= 77 || code === 85 || code === 86 ? 'snow' : code === 61 || code === 80 || code >= 51 && code <= 57 ? 'drizzle'
    : code >= 63 && code <= 82 ? 'rain' : code >= 45 ? 'fog' : code === 3 ? 'cloud' : code === 2 ? 'partly' : 'clear';
}
const WETK = ['drizzle', 'rain', 'snow', 'storm'];
// Ikonica mora da se slaže sa zajedničkom verovatnoćom, a ne sa jednim modelom.
function honest(code, p, mm, temp, cloud) {
  const k = kind(code), wet = WETK.includes(k);
  if (p == null) return k;
  if (wet && p < .3) return cloud > 80 ? 'cloud' : cloud > 30 ? 'partly' : 'clear';
  if (!wet && p >= .5) return temp <= .5 ? 'snow' : mm >= .8 ? 'rain' : 'drizzle';
  return k;
}

// ---------- učitavanje ----------
function position() {
  return new Promise((ok, no) => navigator.geolocation
    ? navigator.geolocation.getCurrentPosition(p => ok({ lat: p.coords.latitude, lon: p.coords.longitude }), no, { enableHighAccuracy: true, timeout: 12000, maximumAge: 120000 })
    : no(Error('nema')));
}
function say(html) { $('msg').hidden = !html; $('msg').innerHTML = html || ''; }
async function load() {
  const my = ++run; $('refresh').classList.add('busy'); say('');
  try {
    let pl = sel;
    if (sel.here) {
      const old = store.get('last');
      try { pl = { here: true, ...await position() }; bellMove(pl); }
      catch (e) {
        if (my !== run) return;
        if (!old) { $('pname').textContent = 'Izaberi mesto'; say('Telefon nije dao lokaciju. Dozvoli pristup lokaciji za ovu stranicu ili <button onclick="openDlg()">izaberi mesto ručno</button>.'); return; }
        pl = { here: true, ...old }; say('Nema nove lokacije, pa je prikazano mesto sa poslednje poznate: <b>' + esc(old.name || '') + '</b>.');
      }
      const near = old && Math.hypot(old.lat - pl.lat, (old.lon - pl.lon) * .7) < .01;
      if (!pl.name) pl.name = near && old.name ? old.name : await placeName(pl);
      if (my !== run) return;
      store.set('last', pl);
    }
    $('pname').textContent = pl.name; $('pin').textContent = pl.here ? '◎' : '●';
    // tri decimale = oko 100 m; tačnije nije potrebno prognozi
    const q = `latitude=${pl.lat.toFixed(3)}&longitude=${pl.lon.toFixed(3)}&timezone=auto&timeformat=unixtime`, F = 'https://api.open-meteo.com/v1/forecast?' + q + '&forecast_days=10';
    const rad = loadRadar(pl).catch(() => null);
    const [f, m, a] = await Promise.all([
      getJSON(F + '&current=temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,weather_code,cloud_cover,pressure_msl,wind_speed_10m,wind_direction_10m,wind_gusts_10m,dew_point_2m,visibility&hourly=temperature_2m,apparent_temperature,weather_code,wind_speed_10m,wind_gusts_10m,uv_index,is_day,cloud_cover,pressure_msl&daily=temperature_2m_max,temperature_2m_min,sunrise,sunset,uv_index_max,wind_gusts_10m_max'),
      getJSON(F + '&hourly=precipitation&models=' + Core.MODELS.flatMap(x => x.alt ? [x.id, x.alt] : [x.id]).join(',')),
      getJSON('https://air-quality-api.open-meteo.com/v1/air-quality?' + q + '&current=european_aqi,pm2_5,pm10,alder_pollen,birch_pollen,grass_pollen,ragweed_pollen').catch(() => null)]);
    if (my !== run) return;
    const data = { pl, f, m, a, at: Date.now() / 1000 };
    store.set('data', data); radar = null; setup(data); render();
    const r = await rad; if (my !== run) return;
    radar = r; render(); drawMap();
  } catch (e) {
    if (my !== run) return;
    const old = store.get('data'), same = old && (sel.here ? old.pl.here : old.pl.lat === sel.lat && old.pl.lon === sel.lon);
    if (same) { setup(old); radar = null; render(); say(`Nema veze sa serverom. Prikazana je prognoza od ${hm(old.at)}. <button onclick="load()">Pokušaj ponovo</button>`); }
    else { $('main').hidden = true; say('Prognoza nije stigla. Proveri internet. <button onclick="load()">Pokušaj ponovo</button>'); }
  } finally { if (my === run) $('refresh').classList.remove('busy'); }
}
async function placeName(p) {
  try {
    const r = await getJSON(`https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${p.lat.toFixed(3)}&longitude=${p.lon.toFixed(3)}&localityLanguage=sr`, 6000);
    const c = lat(r.city), l = lat(r.locality).replace(/^(gradska )?opština /i, '');
    return c && l && c !== l ? `${l}, ${c}` : c || l || 'Moja lokacija';
  } catch { return 'Moja lokacija'; }
}
function setup(d) {
  const times = d.m.hourly.time, models = Core.readModels(d.m.hourly);
  D = { ...d, off: d.f.utc_offset_seconds, times, models };
}

// ---------- radar ----------
const Z = 7, T = 512;
const world = (la, lo) => { const s = Math.sin(la * Math.PI / 180), k = T * 2 ** Z; return [(lo + 180) / 360 * k, (.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * k]; };
const img = u => new Promise((ok, no) => { const i = new Image(); i.crossOrigin = 'anonymous'; i.onload = () => ok(i); i.onerror = no; i.src = u; setTimeout(no, 12000); });
async function crop(make, x0, y0) {
  const c = document.createElement('canvas'); c.width = c.height = T; const g = c.getContext('2d', { willReadFrequently: true }), jobs = [], n = 2 ** Z;
  for (let ty = Math.floor(y0 / T); ty * T < y0 + T; ty++) for (let tx = Math.floor(x0 / T); tx * T < x0 + T; tx++)
    if (ty >= 0 && ty < n) jobs.push(img(make((tx + n) % n, ty)).then(i => g.drawImage(i, tx * T - x0, ty * T - y0)));
  await Promise.all(jobs); return g.getImageData(0, 0, T, T).data;
}
async function loadRadar(pl) {
  const j = await getJSON('https://api.rainviewer.com/public/weather-maps.json'), all = j.radar.past;
  const [wx, wy] = world(pl.lat, pl.lon), x0 = Math.round(wx) - T / 2, y0 = Math.round(wy) - T / 2;
  const [cov, ...g] = await Promise.all([crop((x, y) => `${j.host}/v2/coverage/0/512/${Z}/${x}/${y}/0/0_0.png`, x0, y0),
    ...all.slice(-5).map(f => crop((x, y) => `${j.host}${f.path}/512/${Z}/${x}/${y}/2/0_0.png`, x0, y0).then(px => ({ t: f.time, g: Core.toGrid(px) })))]);
  const covered = cov[(T / 2 * T + T / 2) * 4 + 3] < 128;   // crno na slici pokrivenosti = nema radara
  return { host: j.host, all, frames: g, covered, km: 40075 * Math.cos(pl.lat * Math.PI / 180) / (T * 2 ** Z) * 4, pl };
}
let layers = [], cur = 0, marker = null;
function drawMap() {
  stop(); layers.forEach(l => l.remove()); layers = [];
  if (!radar) { $('rhint').textContent = 'Radar trenutno nije dostupan.'; return; }
  const c = [radar.pl.lat, radar.pl.lon];
  if (!map) {
    map = L.map('map', { minZoom: 4, maxZoom: 11, zoomControl: true, scrollWheelZoom: false }).setView(c, 8);
    map.attributionControl.setPrefix(false);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { className: 'base', attribution: '© OpenStreetMap | RainViewer' }).addTo(map);
    marker = L.marker(c, { icon: L.divIcon({ className: '', html: '<div class="me"></div>', iconSize: [24, 24], iconAnchor: [12, 12] }), keyboard: false }).addTo(map);
  } else { map.setView(c, map.getZoom()); marker.setLatLng(c); }
  // samo 7 slika (sat vremena): štedi internet i poštuje ograničenje servisa
  const fr = radar.all.slice(-7);
  layers = fr.map(f => Object.assign(L.tileLayer(`${radar.host}${f.path}/512/{z}/{x}/{y}/2/1_1.png`, { tileSize: 512, zoomOffset: -1, maxNativeZoom: 8, maxZoom: 11, opacity: 0 }), { t: f.time }));
  $('slide').max = fr.length - 1; show(fr.length - 1);
  $('rhint').textContent = radar.covered ? 'Bež = vrlo slabo, plavo = kiša, žuto i crveno = pljusak.' : 'Ovo mesto nema radarsko pokrivanje, pa se računa samo po modelima.';
}
function show(i) {
  cur = i; if (!layers[i].added) { layers[i].addTo(map); layers[i].added = true; }
  layers.forEach((l, k) => l.setOpacity(k === i ? .6 : 0)); $('slide').value = i; $('rtime').textContent = hm(layers[i].t);
}
function stop() { clearInterval(timer); timer = null; $('playb').textContent = '▶'; }
$('playb').onclick = () => { if (timer) return stop(); if (!layers.length) return; $('playb').textContent = '❚❚'; timer = setInterval(() => show((cur + 1) % layers.length), 700); };
$('slide').oninput = e => { stop(); if (layers.length) show(+e.target.value); };

// ---------- prikaz ----------
function render() {
  const now = Date.now() / 1000, { f, times, models } = D, c = f.current, H = f.hourly, dd = f.daily;
  const P = Core.hourProbs(models, times, now);
  const two = Core.nextTwoHours(now, radar ? radar.frames : [], radar ? radar.covered : false, times, P);
  const W = (a, b) => Core.windowProb(models, times, P, a, b, now);
  const hourAt = i => { // sat koji POČINJE u times[i]
    const q = P[i + 1] || P[i];
    return { t: times[i], p: q.p, mm: q.mm, temp: H.temperature_2m[i], night: !H.is_day[i], k: honest(H.weather_code[i], q.p, q.mm, H.temperature_2m[i], H.cloud_cover[i]) };
  };
  const s0 = two.steps[0];
  const i0 = Math.max(0, times.findIndex(t => t > now) - 1);
  const day0 = Math.floor((now + D.off) / 86400), dayIx = n => times.map((_, i) => i).filter(i => Math.floor((times[i] + D.off) / 86400) === day0 + n);
  const ds = n => (day0 + n) * 86400 - D.off;
  const di = dd.time.findIndex(t => Math.floor((t + D.off) / 86400) === day0);

  // sada
  const snowy = c.temperature_2m <= .5 || kind(c.weather_code) === 'snow';
  const nowWet = s0.p >= .5;
  let k = kind(c.weather_code);
  if (nowWet && !WETK.includes(k)) k = snowy ? 'snow' : s0.mmh > 2 ? 'rain' : 'drizzle';
  if (!nowWet && WETK.includes(k)) k = c.cloud_cover > 80 ? 'cloud' : c.cloud_cover > 30 ? 'partly' : 'clear';
  document.body.className = WETK.includes(k) ? (k === 'snow' ? 'snow' : 'rain') : !c.is_day ? 'night' : k === 'clear' || k === 'partly' ? 'clear' : 'cloud';
  $('now').innerHTML = `<div><div class="t">${round(c.temperature_2m)}°</div><p><b>${NAME[k]}</b></p><p class="soft">Osećaj ${round(c.apparent_temperature)}° · najviša ${round(dd.temperature_2m_max[di])}°, najniža ${round(dd.temperature_2m_min[di])}°</p></div>${icon(k, !c.is_day)}`;

  // presuda
  const w12 = W(now, now + 43200), tom = W(ds(1), ds(2)), p2 = Math.max(...two.steps.map(s => s.p));
  const best12 = Math.max(w12 ? w12.p : 0, p2);
  const what = snowy ? 'sneg' : 'kiša', What = snowy ? 'Sneg' : 'Kiša';
  const start = two.steps.find(s => s.p >= .5), end = nowWet ? two.steps.find(s => s.p < .4) : null;
  const firstH = times.findIndex((t, i) => t > now + 3600 && t <= now + 46800 && P[i].p >= .5);
  // kad modeli i posle prekida daju padavine, ne obećavaj kraj
  const pause = end && (P[times.findIndex(t => t >= end.t + 3600)] || {}).p >= .5;
  let cls, h1, sub;
  if (nowWet) { cls = 'wet'; h1 = `${What} pada sada.`; sub = pause ? `Moguć je prekid za oko ${end.m} minuta, pa ponovo ${what}.` : end ? `Trebalo bi da stane za oko ${end.m} minuta.` : 'Neće stati u naredna dva sata.'; }
  else if (start) { cls = 'wet'; h1 = `${What} stiže za oko ${start.m} minuta.`; sub = snowy ? 'Obuci se toplo.' : 'Ponesi kišobran.'; }
  else if (firstH >= 0) { cls = 'wet'; h1 = `${What} se očekuje oko ${hh(times[firstH] - 3600)} h.`; sub = `Do tada najverovatnije suvo.`; }
  else if (best12 >= .5) { cls = 'wet'; h1 = `${What} je verovatna u narednih 12 sati.`; sub = 'Modeli se ne slažu oko tačnog sata.'; }
  else if (best12 >= .2) { cls = 'maybe'; h1 = `Moguća je ${what}, ali verovatnije ostaje suvo.`; if (snowy) h1 = 'Moguć je sneg, ali verovatnije ostaje suvo.'; sub = 'Pogledaj ponovo pre izlaska.'; }
  else if (best12 >= .1) { cls = ''; h1 = 'Verovatno neće padati u narednih 12 sati.'; sub = 'Mala mogućnost ipak postoji.'; }
  else { cls = ''; h1 = 'Neće padati u narednih 12 sati.'; sub = snowy ? 'Ne očekuje se ni kiša ni sneg.' : 'Kišobran ti ne treba.'; }
  if (cls === 'wet' && snowy) h1 = h1.replace('je verovatna', 'je verovatan');
  const agree = w12 && w12.n ? ` ${w12.wet ? w12.wet : 'Nijedan'} od ${w12.n} modela ${w12.wet > 1 && w12.wet < 5 ? 'daju' : w12.wet ? 'daje' : 'ne daje'} padavine u narednih 12 sati.` : '';
  const gust = Math.max(...H.wind_gusts_10m.slice(i0, i0 + 24)), hot = Math.max(...H.temperature_2m.slice(i0, i0 + 24)), cold = Math.min(...H.temperature_2m.slice(i0, i0 + 24));
  const storm = [...Array(24)].some((_, n) => H.weather_code[i0 + n] >= 95), W24 = W(now, now + 86400), warns = [];
  if (gust >= 65) warns.push(`Jak vetar, udari do ${round(gust)} km/h.`);
  if (storm) warns.push('Moguća grmljavina.');
  if (W24 && W24.mm >= 25) warns.push(`Obilne padavine, oko ${round(W24.mm)} mm.`);
  if (hot >= 35) warns.push(`Velika vrućina, do ${round(hot)}°.`);
  if (cold <= -10) warns.push(`Jak mraz, do ${round(cold)}°.`);
  $('verdict').className = 'card verdict ' + cls;
  $('verdict').innerHTML = `<h1>${h1}</h1><p>${sub}${agree}</p><div class="wins"><div><b>${pct(p2)}</b>naredna 2 sata</div><div><b>${pct(best12)}</b>narednih 12 sati</div><div><b>${pct(tom && tom.p)}</b>sutra</div></div>${warns.length ? `<p class="warn">U naredna 24 sata: ${warns.join(' ')}</p>` : ''}`;

  // dva sata
  const top = Math.max(2, ...two.steps.map(s => s.p >= .2 ? s.mmh : 0));
  let lead = p2 < .2 ? 'Bez padavina.' : nowWet ? (pause ? `Moguć prekid za oko ${end.m} minuta.` : end ? `Pada još oko ${end.m} minuta.` : 'Pada sve vreme.') : start ? `Počinje za oko ${start.m} minuta.` : 'Mala mogućnost padavina.';
  let src = 'Računato samo po modelima.';
  if (two.radar) {
    const kmh = two.mv ? Math.hypot(two.mv.vx, two.mv.vy) * radar.km * 6 : 0;
    src = `Radar od pre ${Math.max(1, Math.round(two.age))} min. ` + (two.near > 1e8 ? 'Nema padavina u krugu od oko 100 km.' : two.near < 1.5 ? 'Padavine su iznad tebe.' : `Najbliže padavine su na oko ${Math.max(1, Math.round(two.near * radar.km))} km` + (kmh >= 5 ? `, a kreću se brzinom od oko ${Math.round(kmh / 5) * 5} km/h.` : '.'));
  } else if (!radar) src = 'Radar se učitava ili nije dostupan. Računato po modelima.';
  $('two').innerHTML = `<p class="lead">${lead}</p><div class="bars" role="img" aria-label="${lead}">${two.steps.map(s => `<i style="height:${s.p < .1 ? 2 : Math.max(8, Math.min(100, Math.sqrt(s.mmh / top) * 100)).toFixed(0)}%;opacity:${Math.max(.25, Math.min(1, s.p)).toFixed(2)}"></i>`).join('')}</div><div class="axis"><span>sada</span><span>30 min</span><span>1 h</span><span>1,5 h</span><span>2 h</span></div><p class="hint">Visina = jačina, bledo = manje sigurno. ${src}</p>`;

  // sati
  const cell = (x, first, nd) => `<div class="h${nd ? ' new' : ''}"><span>${first ? 'sada' : nd ? DAN[loc(x.t).getUTCDay()] : hh(x.t)}</span>${icon(x.k, x.night)}<b>${round(x.temp)}°</b><span class="p${x.p < .2 ? ' dry' : ''}">${pct(x.p)}</span><span class="mm">${x.p >= .2 && x.mm >= .05 ? num(x.mm) + ' mm' : ''}</span></div>`;
  $('hours').innerHTML = [...Array(48)].map((_, n) => i0 + n).filter(i => i < times.length - 1).map((i, n) => cell(hourAt(i), !n, n && hh(times[i]) === '00')).join('');

  // slaganje modela
  const ix = [...Array(24)].map((_, n) => i0 + 1 + n);
  $('agree').innerHTML = models.map(m => {
    const v = ix.map(i => m.p[i]), sum = v.reduce((s, x) => s + (x || 0), 0);
    return `<div class="ag"><span title="${m.who}">${m.name}</span><div class="cells">${v.map(x => x == null ? '<i class="na"></i>' : x >= .1 ? `<i style="background:rgba(111,211,255,${Math.min(1, .4 + x / 4).toFixed(2)})"></i>` : '<i></i>').join('')}</div><small>${sum >= .1 ? num(sum) + ' mm' : 'suvo'}</small></div>`;
  }).join('') + `<div class="ag"><span></span><div class="axis"><span>${hh(times[i0])} h</span><span>${hh(times[i0 + 12])} h</span><span>${hh(times[i0 + 24])} h</span></div><small></small></div><p class="hint">Svaki red je jedna nezavisna prognoza za naredna 24 sata. Plavo = pada. Što se redovi više poklapaju, to je prognoza sigurnija. Najtačniji za Srbiju su na vrhu.</p>`;

  // dani
  const open = [...document.querySelectorAll('.day[open]')].map(e => e.dataset.n), nd = Math.min(10, dd.time.length - di);
  const lo = Math.min(...dd.temperature_2m_min.slice(di).filter(v => v != null)), hi = Math.max(...dd.temperature_2m_max.slice(di).filter(v => v != null));
  $('days').innerHTML = [...Array(nd)].map((_, n) => {
    const a = dd.temperature_2m_min[di + n], b = dd.temperature_2m_max[di + n]; if (a == null || b == null) return '';
    const from = n ? ds(n) : now, w = W(from, ds(n + 1)); let hs = dayIx(n).filter(i => n || i >= i0).map(hourAt);
    const lit = hs.filter(x => !x.night), use = lit.length > 2 ? lit : hs, cnt = {}; use.forEach(x => cnt[x.k] = (cnt[x.k] || 0) + 1);
    let dk = Object.keys(cnt).sort((x, y) => cnt[y] - cnt[x])[0] || 'cloud'; const p = w ? w.p : null;
    if (p >= .5 && !WETK.includes(dk)) dk = hs.map(x => x.k).find(x => x === 'storm') || (b <= 1.5 ? 'snow' : w.mm >= 4 ? 'rain' : 'drizzle');
    if (p < .3 && WETK.includes(dk)) dk = 'cloud';
    if (p >= .3 && dk === 'clear') dk = 'partly';
    const d = loc(ds(n) + 43200), nm = n === 0 ? 'danas' : n === 1 ? 'sutra' : `${DAN[d.getUTCDay()]} ${d.getUTCDate()}.`;
    return `<details class="day" data-n="${n}"${open.includes(String(n)) ? ' open' : ''}><summary><b>${nm}</b>${icon(dk, false, 'w')}<span class="p${p < .2 ? ' dry' : ''}">${pct(p)}</span><div class="rng"><span>${round(a)}°</span><div class="trk"><i style="left:${(a - lo) / (hi - lo || 1) * 100}%;right:${(hi - b) / (hi - lo || 1) * 100}%"></i></div><span>${round(b)}°</span></div></summary><div class="in">${NAME[dk]}. ${w && w.n >= 3 ? `Padavine daje ${w.wet} od ${w.n} modela, ${w.max < .1 ? 'količina 0 mm' : `od ${num(w.min)} do ${num(w.max)} mm`}. ` : ''}Udari vetra do ${round(dd.wind_gusts_10m_max[di + n])} km/h, UV ${round(dd.uv_index_max[di + n])}.${n >= 6 ? ' Ovako daleka prognoza je samo okvirna.' : ''}<div class="scroll">${hs.filter((_, i) => n === 0 || i % 2 === 0).map(x => cell(x, false, false)).join('')}</div></div></details>`;
  }).join('');

  // detalji
  const S = ['S', 'SI', 'I', 'JI', 'J', 'JZ', 'Z', 'SZ'][Math.round(c.wind_direction_10m / 45) % 8], uv = H.uv_index[i0] || 0, uvm = dd.uv_index_max[di] || 0;
  const uvt = v => v < 3 ? 'nizak' : v < 6 ? 'umeren' : v < 8 ? 'visok' : 'vrlo visok', dp = i0 >= 3 ? H.pressure_msl[i0] - H.pressure_msl[i0 - 3] : 0;
  const box = (t, b, p) => `<div class="card"><h2>${t}</h2><b>${b}</b><p>${p}</p></div>`;
  const q = D.a && D.a.current, aq = q && q.european_aqi, at = aq == null ? '' : aq <= 20 ? 'dobar' : aq <= 40 ? 'prihvatljiv' : aq <= 60 ? 'umereno zagađen' : aq <= 80 ? 'loš' : aq <= 100 ? 'vrlo loš' : 'izuzetno loš';
  const pol = q ? [['breza', q.birch_pollen, 10], ['trave', q.grass_pollen, 5], ['ambrozija', q.ragweed_pollen, 5], ['jova', q.alder_pollen, 10]].filter(x => x[1] >= x[2]) : [];
  $('grid').innerHTML = box('Vetar', `${round(c.wind_speed_10m)} km/h`, `${S}, udari do ${round(c.wind_gusts_10m)} km/h`)
    + (aq == null ? '' : box('Vazduh', at[0].toUpperCase() + at.slice(1), `Indeks ${round(aq)}, PM2.5 ${round(q.pm2_5)} µg/m³`))
    + box('UV indeks', round(uv), `Sada ${uvt(uv)}, danas najviše ${round(uvm)}`) + box('Vlažnost', round(c.relative_humidity_2m) + '%', `Tačka rose ${round(c.dew_point_2m)}°`)
    + box('Pritisak', round(c.pressure_msl) + ' hPa', dp > 1 ? 'Raste' : dp < -1 ? 'Pada' : 'Stabilan') + box('Vidljivost', c.visibility == null ? '–' : c.visibility >= 10000 ? '10+ km' : num(c.visibility / 1000) + ' km', c.visibility < 1000 ? 'Magla, vozi oprezno' : c.visibility < 5000 ? 'Smanjena' : 'Dobra')
    + box('Sunce', hm(dd.sunset[di]), `Zalazak. Izlazak u ${hm(dd.sunrise[di])}`) + (q ? box('Polen', pol.length ? 'Ima ga' : 'Nema', pol.length ? pol.map(x => x[0]).join(', ') : 'Nema značajnog polena') : '');
  $('ver').textContent = `Kišobran 1.1 · osveženo u ${hm(D.at)}`;
  $('main').hidden = false;
}

// ---------- mesta ----------
function openDlg() { $('q').value = ''; listFavs(); $('dlg').showModal(); }
const rowHtml = (p, i, x) => `<div class="fav"><button class="row" data-i="${i}"><span>●</span><span><b>${esc(p.name)}</b><small>${esc(p.sub || '')}</small></span></button>${x ? `<button class="x" data-x="${i}" aria-label="Ukloni ${esc(p.name)}">✕</button>` : ''}</div>`;
let shown = [];
function listFavs() { shown = favs; $('found').innerHTML = favs.map((p, i) => rowHtml(p, i, true)).join(''); }
let deb; $('q').oninput = () => {
  clearTimeout(deb); const s = $('q').value.trim(); if (s.length < 2) return listFavs();
  deb = setTimeout(async () => {
    try {
      const r = await getJSON('https://geocoding-api.open-meteo.com/v1/search?count=8&language=sr&name=' + encodeURIComponent(s)); if ($('q').value.trim() !== s) return;
      shown = (r.results || []).map(x => ({ lat: x.latitude, lon: x.longitude, name: lat(x.name), sub: [x.admin2 || x.admin1, x.country].filter(Boolean).map(lat).join(', ') }));
      $('found').innerHTML = shown.length ? shown.map((p, i) => rowHtml(p, i)).join('') : '<p class="hint">Nema takvog mesta. Proveri kako je napisano.</p>';
    } catch { $('found').innerHTML = '<p class="hint">Pretraga trenutno ne radi. Proveri internet.</p>'; }
  }, 300);
};
$('found').onclick = e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.x) { favs.splice(+b.dataset.x, 1); store.set('favs', favs); return listFavs(); }
  const p = shown[+b.dataset.i]; if (!favs.some(f => f.lat === p.lat && f.lon === p.lon)) { favs = [p, ...favs].slice(0, 12); store.set('favs', favs); }
  pick(p);
};
function pick(p) { sel = p; store.set('sel', p); $('dlg').close(); scrollTo(0, 0); load(); }
$('here').onclick = () => pick({ here: true }); $('place').onclick = openDlg; $('dclose').onclick = () => $('dlg').close(); $('refresh').onclick = load;
$('dlg').onclick = e => { if (e.target === $('dlg')) $('dlg').close(); };

// ---------- obaveštenje pre kiše ----------
const canPush = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const bell = t => { $('bh').textContent = t; };
const HOW = 'Radi i kad je aplikacija zatvorena. Važi za mesto gde si poslednji put otvorio aplikaciju, pa je na putu otvori jednom. Provera je na svakih 10 minuta.';
const bytes = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const within = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(Error('servis za obaveštenja ne odgovara')), ms))]);
async function bellSend(type, sub, extra = {}) {
  const r = await fetch(PUSH.url, { signal: AbortSignal.timeout(20000), method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type, sub: sub.toJSON(), ...extra }) });
  const j = await r.json().catch(() => ({})); if (!r.ok) throw Error(j.error || 'HTTP ' + r.status); return j;
}
const subNow = async () => { const r = await navigator.serviceWorker.getRegistration(); return r ? r.pushManager.getSubscription() : null; };
const where = p => ({ lat: +p.lat.toFixed(2), lon: +p.lon.toFixed(2), tz: Intl.DateTimeFormat().resolvedOptions().timeZone, night: $('bn').checked });
function bellShow(on) { $('bon').checked = on; $('bnr').hidden = !on; store.set('bell', on); }
async function bellInit() {
  $('bn').checked = store.get('night', false);
  if (!canPush) { $('bon').disabled = true; return bell(/iPhone|iPad/.test(navigator.userAgent) ? 'Prvo dodaj aplikaciju na početni ekran (Podeli → Dodaj na početni ekran), otvori je odatle, pa uključi ovde.' : 'Ovaj pregledač ne podržava obaveštenja.'); }
  const on = Notification.permission === 'granted' && !!await subNow();
  const lost = store.get('bell', false) && !on; bellShow(on);
  bell(lost ? 'Telefon je ugasio obaveštenja. Uključi ih ponovo.' : HOW);
}
// tiho javlja serveru novo mesto pri svakom otvaranju
async function bellMove(p) {
  try { if (!canPush || !store.get('bell', false)) return; const s = await subNow(); if (s) await bellSend('save', s, where(p)); }
  catch { bell('Nova lokacija nije stigla do servera. Obaveštenja važe za prethodno mesto.'); }
}
$('bon').onchange = async () => {
  const on = $('bon').checked; $('bon').disabled = true; let s;
  try {
    if (!on) { s = await subNow(); if (s) { await bellSend('off', s); await s.unsubscribe(); } bellShow(false); bell('Isključeno. Tvoja lokacija je obrisana sa servera.'); return; }
    bell('Uključujem…');
    if (await Notification.requestPermission() !== 'granted') { bellShow(false); return bell('Obaveštenja su zabranjena. Dozvoli ih u podešavanjima telefona za Kišobran.'); }
    let p; try { p = await position(); } catch { bellShow(false); return bell('Potrebna je lokacija. Dozvoli pristup, pa pokušaj ponovo.'); }
    const r = await within(navigator.serviceWorker.ready, 10000);
    s = await r.pushManager.getSubscription() || await within(r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(PUSH.key) }), 25000);
    const j = await bellSend('save', s, { ...where(p), hello: true }); bellShow(true);
    bell((j.hello ? 'Uključeno. Poslao sam ti probno obaveštenje. ' : 'Uključeno, ali probno obaveštenje nije poslato. ') + HOW);
  } catch (e) {
    if (on) { if (s) s.unsubscribe().catch(() => { }); bellShow(false); bell('Nije uspelo: ' + e.message + '. Pokušaj ponovo.'); }
    else { bellShow(true); bell('Nije isključeno, server ne odgovara. Pokušaj ponovo.'); }
  } finally { $('bon').disabled = false; }
};
$('bn').onchange = async () => {
  store.set('night', $('bn').checked); const p = store.get('last');
  try { const s = await subNow(); if (s && p) await bellSend('save', s, where(p)); bell('Sačuvano.'); }
  catch { $('bn').checked = !$('bn').checked; store.set('night', $('bn').checked); bell('Nije sačuvano. Proveri internet.'); }
};
bellInit().catch(() => { });

// ---------- pokretanje ----------
const stale = () => !D || Date.now() / 1000 - D.at > 300;
document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); else if (stale()) load(); });
setInterval(() => { if (!document.hidden && stale()) load(); }, 60000);
load();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => { });
