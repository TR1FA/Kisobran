// Kišobran — računica: zajednička verovatnoća kiše iz više modela + kretanje kiše sa radara.
// Čiste funkcije, bez DOM-a, da mogu da se testiraju (tools/test.py).
const Core = (() => {
  // redosled = tačnost za Srbiju u 2026. (provera sa osmatranjima LYBE i LYNI, vidi README)
  const MODELS = [
    { id: 'italia_meteo_arpae_icon_2i', name: 'ICON-2I', who: 'Italija, 2 km' },
    { id: 'icon_eu', alt: 'icon_seamless', name: 'ICON-EU', who: 'Nemačka, DWD' },
    { id: 'meteofrance_seamless', name: 'ARPEGE', who: 'Meteo-France' },
    { id: 'gem_seamless', name: 'GEM', who: 'Kanada' },
    { id: 'ecmwf_ifs', name: 'ECMWF', who: 'Evropski centar' },
    { id: 'ecmwf_aifs025_single', name: 'ECMWF AI', who: 'veštačka inteligencija' },
    { id: 'ukmo_seamless', name: 'UKMO', who: 'Velika Britanija' },
    { id: 'gfs_seamless', name: 'GFS', who: 'SAD, NOAA' }
  ];
  // koeficijenti [a, b1, b2, b3] po starosti prognoze u danima, iz podataka jan–dec 2026.
  const LEADS = [0, 1, 3, 5];
  const CAL = {
    hour: [[-4.335, 3.251, 4.993, -.508], [-4.239, 2.32, 5.62, -.635], [-3.71, 1.095, 5.005, -.085], [-3.297, -.354, 4.384, .76]],
    win: [[-3.47, 1.949, 5.994, -.161], [-3.264, 2.461, 4.429, -.076], [-2.992, 2.074, 3.72, .188], [-2.733, 2.218, 2.387, .371]],
    day: [[-3.376, 3.062, 4.782, -.146], [-3.009, 2.334, 3.446, .601], [-2.759, 2.483, 2.517, .676], [-2.737, 1.417, 3.89, .292]]
  };
  const sig = z => 1 / (1 + Math.exp(-z));
  function calibrated(kind, leadDays, x) {
    const d = Math.max(0, Math.min(5, leadDays));
    let i = 0; while (i < LEADS.length - 2 && d > LEADS[i + 1]) i++;
    const t = (d - LEADS[i]) / (LEADS[i + 1] - LEADS[i]);
    const p = w => sig(w[0] + w[1] * x[0] + w[2] * x[1] + w[3] * x[2]);
    return p(CAL[kind][i]) * (1 - t) + p(CAL[kind][i + 1]) * t;
  }
  // završno doterivanje procenata za prozore (unakrsna provera po mesecima)
  const FIX = { win: [[0, 0], [.05, .03], [.14, .24], [.24, .34], [.36, .51], [.51, .58], [.68, .67], [.86, .74], [.96, .94], [1, 1]],
    day: [[0, 0], [.05, .03], [.14, .2], [.24, .37], [.36, .48], [.51, .59], [.7, .7], [.86, .75], [.97, .95], [1, 1]] };
  function fix(kind, p) {
    const T = FIX[kind]; let i = 0; while (i < T.length - 2 && p > T[i + 1][0]) i++;
    return T[i][1] + (T[i + 1][1] - T[i][1]) * (p - T[i][0]) / (T[i + 1][0] - T[i][0]);
  }
  const mean = a => a.reduce((s, v) => s + v, 0) / a.length;

  // Iz odgovora API-ja pravi niz modela sa satnim padavinama (null = model ne ide dotle).
  function readModels(hourly) {
    return MODELS.map(m => {
      let p = hourly['precipitation_' + m.id];
      if ((!p || p.every(v => v == null)) && m.alt) p = hourly['precipitation_' + m.alt];
      return { ...m, p: p || [] };
    }).filter(m => m.p.some(v => v != null));
  }
  // Verovatnoća po satima. Vrednost [i] važi za sat koji se ZAVRŠAVA u times[i].
  function hourProbs(models, times, now) {
    const at = i => models.map(m => m.p[i]).filter(v => v != null);
    const v = times.map((_, i) => { const a = at(i); return a.length ? mean(a.map(x => x >= .1 ? 1 : 0)) : 0; });
    return times.map((t, i) => {
      const a = at(i); if (!a.length) return { p: null, mm: null, wet: 0, n: 0 };
      const nb = ((v[i - 1] ?? v[i]) + (v[i + 1] ?? v[i])) / 2;
      const L = mean(a.map(x => Math.log1p(5 * x)));
      return { p: calibrated('hour', (t - now) / 86400 - .25, [v[i], nb, L]), mm: mean(a), v: v[i],
        wet: a.filter(x => x >= .1).length, n: a.length };
    });
  }
  // Verovatnoća da u prozoru [from, to) bude ikakvih padavina.
  function windowProb(models, times, probs, from, to, now) {
    const ix = times.map((_, i) => i).filter(i => times[i] > from && times[i] <= to && probs[i].p != null);
    if (!ix.length) return null;
    const S = models.filter(m => ix.every(i => m.p[i] != null)).map(m => ix.reduce((s, i) => s + m.p[i], 0));
    const top = Math.max(...ix.map(i => probs[i].p));
    if (S.length < 3) return { p: top, mm: null, wet: 0, n: S.length };
    const x = [mean(S.map(s => s >= .3 ? 1 : 0)), Math.max(...ix.map(i => probs[i].v)), mean(S.map(Math.log1p))];
    const hours = (to - from) / 3600, lead = (from - now) / 86400;
    // kratak prozor (< 6 h) nije kalibrisan posebno: koristi najkišovitiji sat
    const kind = hours <= 18 ? 'win' : 'day';
    const p = hours < 6 ? top : fix(kind, calibrated(kind, lead, x));
    return { p, mm: mean(S), min: Math.min(...S), max: Math.max(...S), wet: S.filter(s => s >= .3).length, n: S.length };
  }

  // ---------- radar ----------
  const N = 128, C = 64;               // mreža 128×128, korisnik u sredini
  const WET = 15;                       // dBZ: slabija jeka uglavnom ne stiže do tla
  // RainViewer „Universal Blue": boja -> dBZ (službena tabela)
  const TABLE = [[15, 136, 221, 238], [20, 0, 163, 224], [25, 0, 119, 170], [30, 0, 85, 136], [35, 255, 238, 0],
    [40, 255, 170, 0], [45, 255, 68, 0], [50, 193, 0, 0], [55, 255, 170, 255], [60, 255, 119, 255], [65, 255, 255, 255]];
  function dbz(r, g, b, a) {
    if (a < 250) return 0;              // providne bež nijanse = ispod 15 dBZ
    let best = 0, bd = 1e9;
    for (let i = 0; i < TABLE.length; i++) {
      const A = TABLE[i], B = TABLE[i + 1];
      const steps = B && B[0] <= 35 && A[0] < 30 ? 5 : 1; // plave nijanse su prelivi
      for (let k = 0; k < steps; k++) {
        const f = k / steps, q = j => B ? A[j] + (B[j] - A[j]) * f : A[j];
        const d = (r - q(1)) ** 2 + (g - q(2)) ** 2 + (b - q(3)) ** 2;
        if (d < bd) { bd = d; best = A[0] + 5 * f; }
      }
    }
    return best;
  }
  const rate = z => z < WET ? 0 : Math.pow(Math.pow(10, z / 10) / 200, 1 / 1.6); // Marshall–Palmer, mm/h
  // 512×512 RGBA piksela -> 128×128 (najjača jeka u ćeliji ako je bar 1/4 ćelije mokra)
  function toGrid(px) {
    const g = new Float32Array(N * N);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      let s = 0, n = 0;
      for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) {
        const o = ((y * 4 + j) * 512 + x * 4 + i) * 4, z = px[o + 3] ? dbz(px[o], px[o + 1], px[o + 2], px[o + 3]) : 0;
        if (z >= WET) { s += z; n++; }
      }
      g[y * N + x] = n >= 4 ? s / n : 0;
    }
    return g;
  }
  // Pomeraj kiše (ćelija na 10 min): koji pomeraj najbolje poklapa stariju sliku sa novijom.
  function motion(frames) {
    const n = frames.length; if (n < 3) return null;
    const pairs = [[n - 3, n - 1]]; if (n >= 5) pairs.push([n - 5, n - 3]);
    const R = 22, W = 2 * R + 1, score = new Float64Array(W * W); let used = 0;
    for (const [ia, ib] of pairs) {
      const a = frames[ia].g, b = frames[ib].g, cells = [];
      for (let i = 0; i < a.length; i++) if (a[i]) cells.push(i);
      if (cells.length < 25) continue; used++;
      const step = Math.ceil(cells.length / 2500);
      let bn = 0; for (const v of b) if (v) bn++;
      for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
        let hit = 0, tot = 0;
        for (let k = 0; k < cells.length; k += step) {
          const x = cells[k] % N + dx, y = (cells[k] / N | 0) + dy;
          if (x < 0 || y < 0 || x >= N || y >= N) continue;
          const va = a[cells[k]], vb = b[y * N + x]; tot += va;
          if (vb) hit += Math.min(va, vb) - Math.abs(va - vb) * .5;
        }
        if (tot && tot > cells.length / step * 7) score[(dy + R) * W + dx + R] += hit / tot - .0015 * Math.hypot(dx, dy);
      }
    }
    if (!used) return null;
    let bi = 0; for (let i = 1; i < score.length; i++) if (score[i] > score[bi]) bi = i;
    const q = score[bi] / used;
    // težište oko maksimuma: finije od jedne ćelije
    let sx = 0, sy = 0, sw = 0; const bx = bi % W, by = bi / W | 0;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const x = bx + i, y = by + j; if (x < 0 || y < 0 || x >= W || y >= W) continue;
      const w = Math.max(0, score[y * W + x] - score[bi] * .8); sx += w * x; sy += w * y; sw += w;
    }
    const vx = (sw ? sx / sw : bx) - R, vy = (sw ? sy / sw : by) - R;
    return q < .15 ? null : { vx: vx / 2, vy: vy / 2, q };
  }
  // Kiša u tački (px,py) za `min` minuta posle poslednje slike: udeo mokrih ćelija + jačina.
  function sample(g, mv, min, px = C, py = C) {
    const vx = mv ? mv.vx : 0, vy = mv ? mv.vy : 0;
    const cx = px - vx * min / 10, cy = py - vy * min / 10, r = 1.2 + min / 22;
    let wet = 0, n = 0, s = 0;
    for (let y = Math.floor(cy - r); y <= cy + r + 1; y++) for (let x = Math.floor(cx - r); x <= cx + r + 1; x++) {
      if (Math.hypot(x - cx, y - cy) > r) continue;
      if (x < 0 || y < 0 || x >= N || y >= N) continue;
      n++; const z = g[y * N + x]; if (z) { wet++; s += rate(z); }
    }
    return n < 3 ? null : { p: wet / n, mmh: wet ? s / wet : 0 };
  }
  const nearest = g => { let d = 1e9; for (let i = 0; i < g.length; i++) if (g[i]) d = Math.min(d, Math.hypot(i % N - C, (i / N | 0) - C)); return d; };

  // Spoj radara i modela za narednih 120 min, korak 10. Radar vodi na početku, modeli preuzimaju kasnije.
  function nextTwoHours(now, frames, covered, times, probs) {
    const ok = covered && frames.length && now - frames[frames.length - 1].t < 2700;
    const last = ok ? frames[frames.length - 1] : null, mv = ok ? motion(frames) : null;
    const out = [];
    for (let m = 0; m <= 120; m += 10) {
      const t = now + m * 60, i = times.findIndex(x => x >= t), h = probs[i] || { p: 0, mm: 0 };
      const r = ok ? sample(last.g, mv, Math.max(0, (t - last.t) / 60)) : null;
      const w = r ? (mv || nearest(last.g) > 60 ? .95 - .5 * m / 120 : .9 - .65 * m / 120) : 0;
      const mp = h.p ?? 0, mmh = h.p ? (h.mm || 0) / Math.max(h.p, .3) : 0;
      const p = w * (r ? r.p : 0) + (1 - w) * mp;
      out.push({ m, t, p, mmh: r && r.p > .2 ? r.mmh : Math.max(.2, mmh), radar: !!r });
    }
    return { steps: out, radar: !!ok, mv, near: ok ? nearest(last.g) : null, age: ok ? (now - last.t) / 60 : null };
  }
  return { MODELS, N, WET, readModels, hourProbs, windowProb, calibrated, toGrid, dbz, rate, motion, sample, nearest, nextTwoHours };
})();
