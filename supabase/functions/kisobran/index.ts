// Kišobran — obaveštenje pre kiše. Ista računica kao u aplikaciji (core.js se dodaje pri objavi).
//  POST {type:'save', sub, lat, lon, tz, night, hello}   uključi / osveži lokaciju
//  POST {type:'off', sub}                                isključi i obriši lokaciju
//  POST {type:'one', id} | {type:'check', lat, lon} + x-kisobran-secret   ← pg_cron na 10 min / provera
import { send, type Vapid } from './webpush.ts';
import { decode } from 'npm:fast-png@6.2.0';

const SB = Deno.env.get('SUPABASE_URL')!, KEY = Deno.env.get('KISOBRAN_SERVICE_KEY')!, SECRET = Deno.env.get('KISOBRAN_SECRET') || '';
const VAPID: Vapid = { publicKey: Deno.env.get('KISOBRAN_VAPID_PUBLIC') || '', privateKey: Deno.env.get('KISOBRAN_VAPID_PRIVATE') || '', subject: 'https://tr1fa.github.io/Kisobran/' };
const ORIGINS = ['https://tr1fa.github.io'];
const MAX = 30;
// samo pravi servisi za obaveštenja, da funkcija ne može da se iskoristi za slanje na tuđe adrese
const PUSH = /^https:\/\/(web\.push\.apple\.com|fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|[a-z0-9-]+\.notify\.windows\.com)\//;
// deno-lint-ignore no-explicit-any
type Rec = Record<string, any>;

async function rest(path: string, method = 'GET', body?: unknown, prefer?: string) {
  const h: Record<string, string> = { apikey: KEY, 'Content-Type': 'application/json' };
  if (!KEY.startsWith('sb_')) h.Authorization = `Bearer ${KEY}`;
  if (prefer) h.Prefer = prefer;
  const r = await fetch(`${SB}/rest/v1/kisobran_subs${path}`, { method, headers: h, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text(); if (!r.ok) throw new Error(`baza ${r.status}: ${t.slice(0, 200)}`);
  return t ? JSON.parse(t) : null;
}
const get = async (u: string) => { const r = await fetch(u, { signal: AbortSignal.timeout(12000) }); if (!r.ok) throw new Error(`${new URL(u).host} ${r.status}`); return r; };

const Z = 7, T = 512;
async function crop(make: (x: number, y: number) => string, x0: number, y0: number) {
  const out = new Uint8ClampedArray(T * T * 4), n = 2 ** Z, jobs: Promise<void>[] = [];
  for (let ty = Math.floor(y0 / T); ty * T < y0 + T; ty++) for (let tx = Math.floor(x0 / T); tx * T < x0 + T; tx++) {
    if (ty < 0 || ty >= n) continue;
    jobs.push((async () => {
      const im: Rec = decode(new Uint8Array(await (await get(make((tx + n) % n, ty))).arrayBuffer()));
      if (im.width !== T || im.depth !== 8 || (im.channels !== 4 && !im.palette)) throw new Error('neočekivana radarska slika');
      const dx = tx * T - x0, dy = ty * T - y0;
      for (let y = Math.max(0, -dy); y < T && y + dy < T; y++) for (let x = Math.max(0, -dx); x < T && x + dx < T; x++) {
        const o = ((y + dy) * T + x + dx) * 4, i = y * T + x;
        if (im.palette) { const c = im.palette[im.data[i]]; out[o] = c[0]; out[o + 1] = c[1]; out[o + 2] = c[2]; out[o + 3] = c[3] ?? 255; }
        else for (let k = 0; k < 4; k++) out[o + k] = im.data[i * 4 + k];
      }
    })());
  }
  await Promise.all(jobs); return out;
}
async function radarAt(lat: number, lon: number) {
  const j = await (await get('https://api.rainviewer.com/public/weather-maps.json')).json();
  const s = Math.sin(lat * Math.PI / 180), k = T * 2 ** Z;
  const x0 = Math.round((lon + 180) / 360 * k) - T / 2, y0 = Math.round((.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * k) - T / 2;
  const cov = await crop((x, y) => `${j.host}/v2/coverage/0/512/${Z}/${x}/${y}/0/0_0.png`, x0, y0);
  if (cov[(T / 2 * T + T / 2) * 4 + 3] >= 128) return { frames: [], covered: false };
  const frames: Rec[] = [];
  for (const f of j.radar.past.slice(-5)) frames.push({ t: f.time, g: Core.toGrid(await crop((x, y) => `${j.host}${f.path}/512/${Z}/${x}/${y}/2/0_0.png`, x0, y0)) });
  return { frames, covered: true };
}
async function look(lat: number, lon: number) {
  const ids = Core.MODELS.flatMap((m: Rec) => m.alt ? [m.id, m.alt] : [m.id]).join(',');
  const [f, r] = await Promise.all([
    get(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&timezone=GMT&timeformat=unixtime&forecast_days=2&hourly=precipitation,temperature_2m&models=${ids}`).then(x => x.json()),
    radarAt(lat, lon).catch(e => { console.warn('radar', String(e)); return { frames: [], covered: false }; })]);
  const now = Date.now() / 1000, t = f.hourly.time, P = Core.hourProbs(Core.readModels(f.hourly), t, now);
  const two = Core.nextTwoHours(now, r.frames, r.covered, t, P), i = t.findIndex((x: number) => x > now);
  const temps = ids.split(',').map((m: string) => f.hourly['temperature_2m_' + m]?.[i]).filter((v: unknown) => v != null) as number[];
  const temp = temps.length ? temps.reduce((a, b) => a + b, 0) / temps.length : 10;
  return { two, snow: temp <= .5 };
}
// Odluka je odvojena da može da se proveri: suvo sada, a kiša stiže za 10–40 minuta.
function decide(steps: Rec[], s: Rec, now: number, hour: number) {
  if (steps[0].p >= .5) return { wet: true, at: null };
  const ago = (t: string | null) => t ? (now - Date.parse(t)) / 6e4 : 1e9;
  const hit = steps.find(x => x.p >= .55);
  const quiet = !s.night && (hour >= 22 || hour < 7);
  const go = hit && hit.m <= 40 && !quiet && ago(s.last_wet) > 60 && ago(s.last_alert) > 90;
  return { wet: false, at: go ? hit : null };
}
async function push(s: Rec, msg: Rec, ttl: number) {
  const at = `?id=eq.${s.id}`, r = await send({ endpoint: s.endpoint, p256dh: s.p256dh, auth: s.auth }, { ...msg, at: Date.now() }, VAPID, { ttl, urgency: 'high', topic: msg.tag });
  if (r.ok) await rest(at, 'PATCH', { last_ok: new Date().toISOString(), fails: 0 });
  else if (r.gone || s.fails >= 10) await rest(at, 'DELETE');
  else { console.warn('push', r.status, r.text); await rest(at, 'PATCH', { fails: (s.fails || 0) + 1 }); }
  return r.ok;
}
async function one(id: string) {
  const s = (await rest(`?select=*&id=eq.${id}`))[0]; if (!s) return { gone: true };
  const { two, snow } = await look(+s.lat, +s.lon), now = Date.now();
  const hour = +new Intl.DateTimeFormat('en-GB', { timeZone: s.tz, hour: '2-digit', hourCycle: 'h23' }).format(now);
  const d = decide(two.steps, s, now, hour), iso = new Date(now).toISOString();
  let sent = false;
  if (d.at) {
    const mm = d.at.mmh, how = snow ? 'Sneg' : mm >= 4 ? 'Jaka kiša' : mm >= 1 ? 'Kiša' : 'Slaba kiša';
    sent = await push(s, { title: `${how} stiže za oko ${d.at.m} minuta`, body: `${two.radar ? 'Prema radaru i modelima' : 'Prema modelima'}. ${snow ? 'Obuci se toplo.' : 'Ponesi kišobran.'}`, tag: 'kisa' }, 1800);
  }
  await rest(`?id=eq.${id}`, 'PATCH', { checked_at: iso, ...(d.wet ? { last_wet: iso } : {}), ...(sent ? { last_alert: iso } : {}) });
  return { wet: d.wet, at: d.at?.m ?? null, sent, radar: two.radar };
}

Deno.serve(async req => {
  const o = req.headers.get('origin') || '', okO = ORIGINS.includes(o) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(o);
  const H = { 'Access-Control-Allow-Origin': okO ? o : ORIGINS[0], 'Access-Control-Allow-Headers': 'content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS', Vary: 'Origin', 'Content-Type': 'application/json' };
  const json = (x: unknown, status = 200) => new Response(JSON.stringify(x), { status, headers: H });
  if (req.method === 'OPTIONS') return new Response(null, { headers: H });
  if (req.method !== 'POST') return json({ error: 'samo POST' }, 405);
  try {
    const b: Rec = await req.json().catch(() => ({}));
    if (b.type === 'one' || b.type === 'check') {
      if (!SECRET || req.headers.get('x-kisobran-secret') !== SECRET) return json({ error: 'zabranjeno' }, 403);
      if (b.type === 'one') return json(await one(String(b.id).replace(/[^0-9a-f-]/g, '')));
      const t0 = Date.now(), r = await look(+b.lat, +b.lon);
      return json({ ms: Date.now() - t0, snow: r.snow, radar: r.two.radar, mv: r.two.mv, near: r.two.near, p: r.two.steps.map((s: Rec) => +s.p.toFixed(2)) });
    }
    const s = b.sub || {}, k = s.keys || {}, tok = /^[A-Za-z0-9_-]+$/;
    if (typeof s.endpoint !== 'string' || s.endpoint.length > 1000 || !PUSH.test(s.endpoint) || !tok.test(k.p256dh || '') || !tok.test(k.auth || '') || k.p256dh.length !== 87 || k.auth.length !== 22) return json({ error: 'neispravna prijava' }, 400);
    const at = `?endpoint=eq.${encodeURIComponent(s.endpoint)}`, old = (await rest(at + '&select=*'))[0];
    if (old && old.auth !== k.auth) return json({ error: 'zabranjeno' }, 403);
    if (b.type === 'off') { if (old) await rest(at, 'DELETE'); return json({ ok: true }); }
    if (b.type !== 'save') return json({ error: 'nepoznato' }, 400);
    if (!Number.isFinite(b.lat) || !Number.isFinite(b.lon) || Math.abs(b.lat) > 80 || Math.abs(b.lon) > 180) return json({ error: 'neispravna lokacija' }, 400);
    let tz = 'Europe/Belgrade'; try { new Intl.DateTimeFormat('en', { timeZone: b.tz }); if (b.tz) tz = String(b.tz); } catch { /* ostaje Beograd */ }
    if (!old && (await rest('?select=id')).length >= MAX) return json({ error: 'dostignut najveći broj uređaja' }, 429);
    const row = { lat: +b.lat.toFixed(2), lon: +b.lon.toFixed(2), tz, night: !!b.night, loc_at: new Date().toISOString() };
    const saved = old ? (await rest(at, 'PATCH', row, 'return=representation'))[0]
      : (await rest('', 'POST', { ...row, endpoint: s.endpoint, p256dh: k.p256dh, auth: k.auth }, 'return=representation'))[0];
    const hello = b.hello ? await push(saved, { title: 'Obaveštenja su uključena', body: 'Javiću ti kad kiša krene ka tebi.', tag: 'proba' }, 600) : null;
    return json({ ok: true, hello });
  } catch (e) { console.error(e); return json({ error: 'greška na serveru' }, 500); }
});
