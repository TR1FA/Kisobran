"""Provera aplikacije u Chrome-u: računica, radar unazad na stvarnim slikama, izgled na telefonu.
Pokretanje: py tools/test.py <folder za slike> [adresa]"""
import sys, threading, functools, http.server, json, time
from pathlib import Path
from playwright.sync_api import sync_playwright
ROOT = Path(__file__).resolve().parent.parent; OUT = Path(sys.argv[1]); URL = sys.argv[2] if len(sys.argv) > 2 else None
class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
if not URL:
    s = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Q, directory=str(ROOT))); threading.Thread(target=s.serve_forever, daemon=True).start()
    URL = f"http://127.0.0.1:{s.server_port}/"
UNIT = """()=>{const r=[],ok=(n,c)=>r.push([n,!!c]);const N=Core.N,mk=(cx,cy)=>{const g=new Float32Array(N*N);for(let y=0;y<N;y++)for(let x=0;x<N;x++){const d=Math.hypot((x-cx)/1.6,y-cy);if(d<9)g[y*N+x]=42-d*2.5}return g};
const fr=[0,1,2,3,4].map(i=>({t:i*600,g:mk(14+i*6,64)})),mv=Core.motion(fr);ok('kretanje '+JSON.stringify(mv),mv&&Math.abs(mv.vx-6)<.6&&Math.abs(mv.vy)<.6);
ok('stize',Core.sample(fr[4].g,mv,40).p>.8);ok('sada suvo',Core.sample(fr[4].g,mv,0).p===0);ok('prosla',Core.sample(fr[4].g,mv,80).p<.3);
const T=[...Array(48)].map((_,i)=>(i+1)*3600),M=v=>[...Array(8)].map(()=>({p:T.map(()=>v)})),d=Core.hourProbs(M(0),T,0),w=Core.hourProbs(M(1),T,0);
ok('suvo <3%',d[5].p<.03);ok('mokro >95%',w[5].p>.95);ok('prozor',Core.windowProb(M(0),T,d,0,43200,0).p<.05&&Core.windowProb(M(1),T,w,0,43200,0).p>.95);
const n=Core.nextTwoHours(2400,fr,true,T,d);ok('spoj: kisa za 30-50 min',(()=>{const s=n.steps.find(s=>s.p>=.5);return s&&s.m>=20&&s.m<=50})());ok('bez radara',Core.nextTwoHours(0,[],false,T,d).steps.every(s=>s.p<.05));
ok('boje',Core.dbz(0,163,224,255)===20&&Core.dbz(255,238,0,255)===35&&Core.dbz(206,192,135,150)===0);return r}"""
HIND = """async(pts)=>{const j=await getJSON('https://api.rainviewer.com/public/weather-maps.json');const res={};
for(const [la,lo] of pts){const [wx,wy]=world(la,lo),x0=Math.round(wx)-256,y0=Math.round(wy)-256;
const F=await Promise.all(j.radar.past.slice(-11).map(f=>crop((x,y)=>`${j.host}${f.path}/512/7/${x}/${y}/2/0_0.png`,x0,y0).then(p=>({t:f.time,g:Core.toGrid(p)}))));
const base=F.slice(0,5),mv=Core.motion(base),N=Core.N;for(const L of[1,3,6]){const o=F[4+L].g,k=res[L*10]=res[L*10]||{a:0,b:0,c:0,pa:0,pb:0,pc:0};
for(let y=34;y<94;y+=2)for(let x=34;x<94;x+=2){const s=Core.sample(base[4].g,mv,L*10,x,y);if(!s)continue;const f=s.p>=.5,w=!!o[y*N+x],p=!!base[4].g[y*N+x];if(f&&w)k.a++;if(f&&!w)k.b++;if(!f&&w)k.c++;if(p&&w)k.pa++;if(p&&!w)k.pb++;if(!p&&w)k.pc++}}}
return res}"""
WET = "https://api.rainviewer.com/public/weather-maps.json"
bad = 0
with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome")
    def page(lat, lon, w=390, geo=True):
        c = b.new_context(viewport={"width": w, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True, locale="sr-Latn-RS", service_workers="block", **({"geolocation": {"latitude": lat, "longitude": lon}, "permissions": ["geolocation"]} if geo else {}))
        g = c.new_page(); g.errs = []; g.on("pageerror", lambda e: g.errs.append(str(e))); g.on("console", lambda m: m.type == "error" and g.errs.append(m.text)); g.goto(URL); return g
    g = page(44.8, 20.45); g.wait_for_selector("#main:not([hidden])", timeout=30000); g.wait_for_function("radar&&layers.length", timeout=30000); g.wait_for_timeout(2500)
    for n, ok in g.evaluate(UNIT): bad += not ok; print("OK " if ok else "PAD", n)
    g.screenshot(path=OUT / "beograd.png", full_page=True); print(g.inner_text("#verdict")); print(g.inner_text("#two"))
    print("širina", g.evaluate("[document.documentElement.scrollWidth,innerWidth]"), "greške", g.errs); bad += len(g.errs)
    # tačke po Evropi gde sada pada, iz male radarske slike
    pts = g.evaluate("""async()=>{const j=await getJSON('https://api.rainviewer.com/public/weather-maps.json'),f=j.radar.past.at(-6),o=[];const cand=[];for(let la=38;la<60;la+=2.5)for(let lo=-8;lo<30;lo+=3)cand.push([la,lo]);
    const c=document.createElement('canvas');c.width=c.height=512;const x=c.getContext('2d');const tiles={};for(const[la,lo]of cand){const[wx,wy]=world(la,lo),k=8,px=wx/k,py=wy/k,key=(px/512|0)+'/'+(py/512|0);if(!tiles[key]){const i=await img(`${j.host}${f.path}/512/4/${key}/2/0_0.png`);x.clearRect(0,0,512,512);x.drawImage(i,0,0);tiles[key]=x.getImageData(0,0,512,512).data}
    let n=0;for(let a=-14;a<=14;a++)for(let e=-14;e<=14;e++){const X=(px%512|0)+a,Y=(py%512|0)+e;if(X>=0&&Y>=0&&X<512&&Y<512&&tiles[key][(Y*512+X)*4+3]>250)n++}o.push([n,la,lo])}return o.sort((a,b)=>b[0]-a[0]).slice(0,3).map(q=>[q[1],q[2]])}""")
    print("tačke sa kišom", pts); r = g.evaluate(HIND, pts)
    for L, k in r.items():
        f = lambda a, b, c: round(a / max(1, a + b + c), 3); print(f"radar +{L} min: CSI kretanje {f(k['a'],k['b'],k['c'])}  bez kretanja {f(k['pa'],k['pb'],k['pc'])}  mokrih {k['a']+k['c']}")
    g2 = page(*pts[0], w=360); g2.wait_for_selector("#main:not([hidden])", timeout=30000); g2.wait_for_function("radar&&layers.length", timeout=30000); g2.wait_for_timeout(2000); g2.click(".day:nth-child(2) summary")
    g2.screenshot(path=OUT / "kisa.png", full_page=True); print(g2.inner_text("#verdict")); print(g2.inner_text("#two")); print("širina", g2.evaluate("[document.documentElement.scrollWidth,innerWidth]"), g2.errs); bad += len(g2.errs)
    g3 = page(0, 0, geo=False); g3.wait_for_selector("#msg:not([hidden])", timeout=20000); print(g3.inner_text("#msg")); g3.click("#msg button"); g3.fill("#q", "Novi Sad"); g3.wait_for_selector("#found .row"); g3.screenshot(path=OUT / "pretraga.png"); g3.click("#found .row"); g3.wait_for_selector("#main:not([hidden])", timeout=30000); print("izabrano:", g3.inner_text("#pname"))
    g3.context.set_offline(True); g3.evaluate("load()"); g3.wait_for_selector("#msg:not([hidden])"); print("bez mreže:", g3.inner_text("#msg")); b.close()
print("NEUSPEHA:", bad); sys.exit(bool(bad))
