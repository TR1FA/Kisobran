"""Kišobran — server za obaveštenja (Supabase projekat aplikacije Forma, zasebna tabela, funkcija i raspored).

Privatno, van repozitorijuma: %USERPROFILE%\\.kisobran\\server.json (ključevi). Tokeni se ne ispisuju.
  py tools/server.py setup            šema, tajne, funkcija, raspored na 10 min, config.js (bezbedno ponoviti)
  py tools/server.py deploy           samo funkcija
  py tools/server.py check LAT LON    šta server vidi za tačku
  py tools/server.py status           broj prijava i poslednje provere (bez lokacija)
"""
import base64, importlib.util, json, os, pathlib, secrets, sys, uuid
sys.stdout.reconfigure(encoding="utf-8")
ROOT = pathlib.Path(__file__).resolve().parent.parent; HOME = pathlib.Path(os.environ["USERPROFILE"])
sp = importlib.util.spec_from_file_location("forma_server", HOME / "Forma" / "tools" / "server.py"); F = importlib.util.module_from_spec(sp); sp.loader.exec_module(F)
PRIV = HOME / ".kisobran" / "server.json"; REF = F.state()["ref"]; FN = "kisobran"; URL = f"https://{REF}.supabase.co/functions/v1/{FN}"
def st(): return json.loads(PRIV.read_text(encoding="utf-8")) if PRIV.exists() else {}
def deploy():
    d = ROOT / "supabase" / "functions" / FN
    idx = "\n".join(l for l in (d / "index.ts").read_text(encoding="utf-8").splitlines() if "./webpush.ts" not in l)
    src = "\n".join(["// @ts-nocheck GENERISANO (tools/server.py)", (d / "webpush.ts").read_text(encoding="utf-8"), (ROOT / "core.js").read_text(encoding="utf-8"), idx]).encode()
    b = "----kisobran" + uuid.uuid4().hex; meta = json.dumps({"entrypoint_path": "index.ts", "name": FN, "verify_jwt": False})
    body = (f'--{b}\r\nContent-Disposition: form-data; name="metadata"\r\n\r\n{meta}\r\n--{b}\r\nContent-Disposition: form-data; name="file"; filename="index.ts"\r\n'
            "Content-Type: application/typescript\r\n\r\n").encode() + src + f"\r\n--{b}--\r\n".encode()
    c, r = F.http("POST", f"{F.API}/projects/{REF}/functions/deploy?slug={FN}", raw=body, headers={"Authorization": "Bearer " + F.token(), "Content-Type": f"multipart/form-data; boundary={b}"})
    if c not in (200, 201): sys.exit(f"objava funkcije: {c} {str(r)[:400]}")
    print("funkcija objavljena, verzija", r.get("version"))
def setup():
    s = st()
    if not s:
        from cryptography.hazmat.primitives.asymmetric import ec
        from cryptography.hazmat.primitives import serialization as z
        k = ec.generate_private_key(ec.SECP256R1())
        s = {"vapid_private": F.b64u(k.private_numbers().private_value.to_bytes(32, "big")), "vapid_public": F.b64u(k.public_key().public_bytes(z.Encoding.X962, z.PublicFormat.UncompressedPoint)), "secret": secrets.token_urlsafe(32)}
        PRIV.parent.mkdir(exist_ok=True); PRIV.write_text(json.dumps(s, indent=1), encoding="utf-8")
    F.sql((ROOT / "supabase" / "schema.sql").read_text(encoding="utf-8")); print("šema")
    F.mgmt("POST", f"/projects/{REF}/secrets", [{"name": "KISOBRAN_" + a, "value": v} for a, v in (("SERVICE_KEY", F.api_keys(REF)[1]), ("SECRET", s["secret"]), ("VAPID_PUBLIC", s["vapid_public"]), ("VAPID_PRIVATE", s["vapid_private"]))]); print("tajne")
    deploy()
    F.sql(f"insert into public.app_secrets (name, value) values ('kisobran_secret', {F.lit(s['secret'])}) on conflict (name) do update set value = excluded.value")
    F.sql("select cron.unschedule(jobid) from cron.job where jobname = 'kisobran-10min'")
    F.sql(f"""select cron.schedule('kisobran-10min', '3-59/10 * * * *', $job$
      select net.http_post(url := {F.lit(URL)}, body := jsonb_build_object('type', 'one', 'id', id),
        headers := jsonb_build_object('Content-Type', 'application/json', 'x-kisobran-secret', (select value from public.app_secrets where name = 'kisobran_secret')),
        timeout_milliseconds := 30000) from public.kisobran_subs $job$)"""); print("raspored na 10 minuta")
    (ROOT / "config.js").write_text(f"// javni podaci, pravi ih tools/server.py\nconst PUSH = {{ url: '{URL}', key: '{s['vapid_public']}' }};\n", encoding="utf-8", newline="\n")
def call(b, secret=True): return F.http("POST", URL, b, {"x-kisobran-secret": st()["secret"]} if secret else {})
if __name__ == "__main__":
    c = sys.argv[1] if len(sys.argv) > 1 else ""
    if c == "setup": setup()
    elif c == "deploy": deploy()
    elif c == "check": print(*call({"type": "check", "lat": float(sys.argv[2]), "lon": float(sys.argv[3])}))
    elif c == "status": print(F.sql("select count(*) as prijava, max(checked_at) as provera, max(last_alert) as obavestenje, max(fails) as gresaka from public.kisobran_subs"))
    else: print(__doc__)
