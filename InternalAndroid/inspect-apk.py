"""Inspect a finished debug APK. Needs Android build tools (aapt and apksigner) in PATH."""
from pathlib import Path
import hashlib, json, re, subprocess, sys, zipfile
apk = Path(sys.argv[1]).resolve(strict=True)
root = apk.parents[5]
def run(*args):
    return subprocess.check_output([*args, apk], text=True)
signature = run("apksigner", "verify", "--verbose")
assert "Verifies" in signature
tree = subprocess.check_output(["aapt", "dump", "xmltree", apk, "AndroidManifest.xml"],text=True)
for attr in ("allowBackup", "usesCleartextTraffic"):
    assert any("android:"+attr+"(" in line and line.endswith("0x0") for line in tree.splitlines()), attr
assert "android:networkSecurityConfig" in tree
meta = run("aapt", "dump", "badging")
assert "package: name='test.poppop.arena.internal'" in meta and "application-debuggable" in meta
permissions = re.findall(r"uses-permission: name='([^']+)'", meta)
assert "android.permission.INTERNET" in permissions and set(permissions) <= {
    "android.permission.INTERNET", "test.poppop.arena.internal.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION"
}, permissions
assert "billing" not in meta.lower()
with zipfile.ZipFile(apk) as bundle:
    assert not bundle.testzip()
    assert not any(name.endswith((".jks", ".keystore", ".key")) for name in bundle.namelist())
    cert = bundle.read('res/raw/apk_debug_ca.pem')
    assert b"BEGIN CERTIFICATE" in cert and b"PRIVATE KEY" not in cert
    conf = json.loads(bundle.read("assets/capacitor.config.json"))
    assert conf["server"] == {"hostname":"localhost", "androidScheme":"https", "cleartext":False}
    assert not conf["android"]["allowMixedContent"] and json.loads(bundle.read("assets/capacitor.plugins.json")) == []
    prefix = "assets/public/"
    deploy = bundle.read(prefix+"deployment.js").decode()
    origins = json.loads(deploy.split("Object.freeze(")[1].split(");")[0])
    assert origins == {
        "apiOrigin":"https://127.0.0.1:44103", "socketOrigin":"wss://127.0.0.1:44103",
        "publicOrigin":"https://127.0.0.1:44104", "emailReturnOrigin":"https://127.0.0.1:44105"
    }
    web = root.parent / "www"
    files = [f for f in web.rglob("*") if f.is_file()]
    assert (web / "app.js").is_file() and (web / "index.html").is_file()
    for f in files:
        assert bundle.read(prefix+f.relative_to(web).as_posix()) == f.read_bytes(), f.name
    print(json.dumps(dict(bytes=apk.stat().st_size,sha256=hashlib.sha256(apk.read_bytes()).hexdigest(),
                          permissions=permissions,verified=True,webFiles=len(files),origins=origins)))
