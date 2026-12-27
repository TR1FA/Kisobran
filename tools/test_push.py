"""Provera obaveštenja od početka do kraja (pravi Chrome, pravi server). py tools/test_push.py <prazan radni folder> [adresa]"""
import os, socket, subprocess, sys, time, threading, functools, http.server, tempfile, importlib.util
from pathlib import Path
from playwright.sync_api import sync_playwright
ROOT = Path(__file__).resolve().parent.parent; W = Path(sys.argv[1]); W.mkdir(parents=True, exist_ok=True); URL = sys.argv[2] if len(sys.argv) > 2 else None
sp = importlib.util.spec_from_file_location("srv", ROOT / "tools/server.py"); srv = importlib.util.module_from_spec(sp); sp.loader.exec_module(srv)
class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
if not URL:
    h = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Q, directory=str(ROOT))); threading.Thread(target=h.serve_forever, daemon=True).start(); URL = f"http://localhost:{h.server_port}/"
bad = 0
def ok(n, c, x=""):
    global bad; bad += not c; print("OK " if c else "PAD", n, x)
src = (ROOT / "supabase/functions/kisobran/index.ts").read_text(encoding="utf-8"); fn = src[src.index("function decide("):src.index("async function push(")]
fn = fn.replace("steps: Rec[], s: Rec, now: number, hour: number", "steps, s, now, hour").replace("(t: string | null)", "(t)")
RULES = "()=>{" + fn + """const now=Date.now(),mk=(at,dry=0)=>[...Array(13)].map((_,i)=>({m:i*10,p:i*10>=at?.9:dry})),a=m=>new Date(now-m*6e4).toISOString(),t=(st,s,h)=>decide(st,s,now,h).at?.m??null;
return [['stiže za 30',t(mk(30),{},12)===30],['stiže za 60 = još ne',t(mk(60),{},12)===null],['suvo',t(mk(999),{},12)===null],['već pada',decide(mk(0),{},now,12).wet&&t(mk(0),{},12)===null],['noć tiho',t(mk(20),{},23)===null&&t(mk(20),{},6)===null],['noć dozvoljena',t(mk(20),{night:true},3)===20],['već javljeno pre 30 min',t(mk(20),{last_alert:a(30)},12)===null],['javljeno pre 2 h',t(mk(20),{last_alert:a(120)},12)===20],['kratak prekid kiše',t(mk(20),{last_wet:a(20)},12)===null]]}"""
n = lambda: srv.F.sql("select id, lat, lon, night, checked_at, last_ok from public.kisobran_subs")
before = {r["id"] for r in n()}
with sync_playwright() as p:
    # običan Chrome sa praznim profilom: kad ga pokrene Playwright, puca pri prijavi za obaveštenja
    k = socket.socket(); k.bind(("127.0.0.1", 0)); port = k.getsockname()[1]; k.close()
    exe = os.environ.get("BROWSER_EXE", r"C:\Program Files\Google\Chrome\Application\chrome.exe")
    pr = subprocess.Popen([exe, f"--remote-debugging-port={port}", f"--user-data-dir={tempfile.mkdtemp(dir=W)}", "--no-first-run", "--no-default-browser-check", "--window-size=420,900", "--disable-backgrounding-occluded-windows", "--disable-renderer-backgrounding", "about:blank"])
    for _ in range(30):
        try: br = p.chromium.connect_over_cdp(f"http://127.0.0.1:{port}"); break
        except Exception: time.sleep(.5)
    c = br.contexts[0]; c.grant_permissions(["geolocation", "notifications"], origin=URL.rstrip("/") if URL.count("/") == 3 else "/".join(URL.split("/")[:3])); c.set_geolocation({"latitude": 44.8123, "longitude": 20.4567})
    g = c.pages[0]; errs = []; g.on("pageerror", lambda e: errs.append(str(e))); g.goto(URL); g.wait_for_selector("#main:not([hidden])", timeout=30000)
    ok("noćni prekidač sakriven dok je isključeno", not g.is_visible("#bnr"))
    for r in g.evaluate(RULES): ok("pravilo: " + r[0], r[1])
    try:
        g.wait_for_function("navigator.serviceWorker.controller", timeout=15000); g.click("#bon"); g.wait_for_function("!document.getElementById('bon').disabled", timeout=70000); print("  ", g.inner_text("#bh")); ok("uključeno", g.is_checked("#bon") and g.is_visible("#bnr"))
        new = [r for r in n() if r["id"] not in before]; ok("lokacija zaokružena", len(new) == 1 and str(new[0]["lat"]) == "44.81" and str(new[0]["lon"]) == "20.46")
        got = []
        for _ in range(20):
            got = g.evaluate("navigator.serviceWorker.ready.then(r=>r.getNotifications()).then(l=>l.map(x=>x.title+' | '+x.body))")
            if got: break
            time.sleep(1)
        ok("poruka stigla", bool(got), got)
        if new:
            st, r = srv.call({"type": "one", "id": new[0]["id"]}); ok("redovna provera", st == 200 and "wet" in r, r)
            g.click("#bn"); g.wait_for_function("document.getElementById('bh').textContent==='Sačuvano.'", timeout=15000); ok("noć sačuvana", [x for x in n() if x["id"] == new[0]["id"]][0]["night"])
        g.reload(); g.wait_for_selector("#main:not([hidden])", timeout=30000); g.wait_for_timeout(1500); ok("pamti posle otvaranja", g.is_checked("#bon") and g.is_checked("#bn"))
        g.click("#bon"); g.wait_for_function("!document.getElementById('bon').disabled", timeout=20000); print("  ", g.inner_text("#bh")); ok("obrisano sa servera", {r["id"] for r in n()} == before)
    finally:
        try: br.new_browser_cdp_session().send('Browser.close')
        except Exception: pr.terminate()
    ok("bez grešaka", not errs, errs)
print("NEUSPEHA:", bad); sys.exit(bool(bad))
