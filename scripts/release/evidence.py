"""Fail closed on partial or mixed-run evidence. No publishing or deployment credentials."""
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[2]
CHECKS = ROOT / "scripts/quality-gates.json"
PLAYWRIGHT = ROOT / "ci-tools/playwright.txt"
REPO = "yuilyoung/crazyacade"
MAIN = "refs/heads/main"
JOBS = {
    "static": ["lint", "policy"],
    "verify": ["coverage", "auth", "browsers", "packaged", "quality"],
    "image": ["build"],
    "android": ["apk"],
    "staging": ["fetch", "restore", "replay"],
}
ENGINES = {"chromium", "firefox", "webkit"}
DIGEST = r"[0-9a-f]{64}"
IMAGE = "sha256:" + DIGEST


def require(condition, message):
    if not condition:
        raise ValueError(message)


def cmd(*args):
    return subprocess.check_output(args, text=True).strip()


def digest(path):
    require(path.is_file() and not path.is_symlink() and path.stat().st_size > 0, "missing or unsafe file")
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def write(path, obj):
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("x") as stream:
        json.dump(obj, stream, sort_keys=True, indent=2, allow_nan=False)
        stream.write("\n")


def emit(**outputs):
    with open(os.environ["GITHUB_OUTPUT"], "a") as stream:
        for key, value in outputs.items():
            print(f"{key}={value}", file=stream)


def source(env):
    ctx = {k: env["GITHUB_" + k.upper()] for k in (
        "repository", "sha", "ref", "event_name", "workflow_ref", "run_id", "run_attempt")}
    ref = ctx["ref"]
    require(ctx["repository"] == REPO, "wrong repository")
    require(ctx["workflow_ref"] == f"{REPO}/.github/workflows/ci.yml@{ref}", "wrong workflow")
    require(re.fullmatch("[0-9a-f]{40}", ctx["sha"]), "wrong revision")
    require(all(re.fullmatch("[1-9][0-9]*", ctx[k]) for k in ("run_id", "run_attempt")), "invalid run")
    require((ctx["event_name"] == "push" and ref.startswith("refs/heads/")) or
            (ctx["event_name"] == "pull_request" and re.fullmatch(r"refs/pull/[1-9][0-9]*/merge", ref)),
            "unsupported source")
    return ctx


def steps_ok(job, steps):
    for name in JOBS[job]:
        step = steps[name]
        require(step["outcome"] == step["conclusion"] == "success", "missing or failed step " + name)


def browser_versions(browsers, phase):
    pin = re.fullmatch(r"playwright==([0-9]+\.[0-9]+\.[0-9]+)\s*", PLAYWRIGHT.read_text())
    require(pin is not None, "invalid Playwright pin")
    require(len(browsers) == len(ENGINES) and {b["browser"] for b in browsers} == ENGINES
            and all(b.get("source") == "playwright" and b.get("playwrightVersion") == pin[1]
                    and b.get("phase") == phase and b.get("status") == "passed"
                    and re.fullmatch(r"[1-9][0-9]*(?:\.[0-9]+)*", b.get("version", ""))
                    for b in browsers), "missing or unpinned browser evidence")
    return {"playwright_version": pin[1], "engines": {b["browser"]: b["version"] for b in browsers}}


def check_quality(report, browsers, preflight, sha):
    checks = [c["id"] for c in json.loads(CHECKS.read_text())["checks"]]
    rows = report["results"]
    require(report["revision"] == sha and report["manifestSha256"] == digest(CHECKS)
            and report["mode"] == "full" and report["complete"] is True
            and report["workingTreeModified"] is False and report["quality"]["passed"] is True,
            "stale, partial or unsuccessful report")
    require(len(checks) == 13 and [r["id"] for r in rows] == checks
            and all(r["status"] == "passed" and type(r["returncode"]) is int
                    and r["returncode"] == 0 for r in rows), "missing or failed gate")
    engines = browser_versions(browsers, "scenario")
    require(engines == browser_versions(preflight, "preflight"), "browser changed after preflight")
    return {**engines, "checks": checks,
            "quality_manifest_sha256": digest(CHECKS), "passed": True}


def fresh_file(path, start):
    require(path.is_file() and not path.is_symlink()
            and path.stat().st_mtime_ns > start.stat().st_mtime_ns, "missing or stale results")


def fresh(path, start):
    fresh_file(path, start)
    return json.loads(path.read_text())


def inspect_image(tag, sha):
    info = json.loads(cmd("docker", "image", "inspect", tag))
    require(len(info) == 1 and re.fullmatch(IMAGE, info[0]["Id"]) and
            info[0]["Config"]["Labels"]["org.opencontainers.image.revision"] == sha, "wrong image label")
    return info[0]["Id"]


def image_meta(path, ctx, image_id):
    require(re.fullmatch(IMAGE, image_id), "invalid image ID")
    return dict(source=ctx, job="image", image_id=image_id, tag="poppop-ci:" + ctx["sha"],
                archive_sha256=digest(path / "server.tar.gz"), steps=JOBS["image"])


def read_receipts(needs, ctx, required):
    require(set(needs) == set(required), "unexpected or missing job")
    receipts = {}
    for name in required:
        item = needs[name]
        require(item["result"] == "success", name + " did not succeed")
        out = item["outputs"]
        require(re.fullmatch(r"[1-9][0-9]*", out["artifact_id"])
                and re.fullmatch(r"(?:sha256:)?" + DIGEST, out["artifact_digest"])
                and re.fullmatch(DIGEST, out["manifest_sha"]), "incomplete artifact receipt")
        data = json.loads(out["receipt"])
        require(data["source"] == ctx and data["job"] == name and data["steps"] == JOBS[name],
                "wrong job, source or attempt")
        raw = json.dumps(data, sort_keys=True, indent=2, allow_nan=False) + "\n"
        require(hashlib.sha256(raw.encode()).hexdigest() == out["manifest_sha"], "manifest mismatch")
        receipts[name] = dict(data=data, artifact_id=out["artifact_id"],
                              artifact_digest=out["artifact_digest"], manifest_sha=out["manifest_sha"])
    require(len({r["artifact_id"] for r in receipts.values()}) == len(required), "duplicate artifact")
    require(len({r["artifact_digest"].removeprefix("sha256:") for r in receipts.values()}) == len(required),
            "duplicate artifact digest")
    return receipts


def validate_download(path, receipt, ctx):
    require({p.name for p in path.iterdir()} == {"server.tar.gz", "manifest.json"}, "wrong bundle")
    require(digest(path / "manifest.json") == receipt["manifest_sha"], "wrong manifest")
    data = receipt["data"]
    require(data == image_meta(path, ctx, data["image_id"]), "wrong archive")
    return data


def load_image(path, receipt, ctx):
    data = validate_download(path, receipt, ctx)
    subprocess.run(["docker", "load", "--input", str(path / "server.tar.gz")], check=True)
    require(inspect_image(data["tag"], ctx["sha"]) == data["image_id"], "loaded image mismatch")
    emit(image_id=data["image_id"])


def check_replay(qa, image_id):
    require(re.fullmatch(IMAGE, image_id) and qa["image_id"] == image_id
            and qa["previous_production_rollback_verified"] is False
            and qa["rollback_scope"] == "same_image_clean_recreation" and qa["browser"] == "chromium"
            and all(qa[k] is True for k in ("passed", "health", "practice", "multiplayer",
                                            "reconnect", "rollback_rehearsal")), "partial staging QA")


def check_apk(path, ctx):
    data = json.loads((path / "android.json").read_text())
    sha = digest(path / "app-debug.apk")
    require(data["sha256"] == sha and data["bytes"] == (path / "app-debug.apk").stat().st_size
            and data["revision"] == ctx["sha"] and data["verified"] is True and data["variant"] == "debug"
            and data["package"] == "test.poppop.arena.internal" and data["webFiles"] > 0
            and data["loopback"] == dict(verified=True, httpsConfig=200, cors="https://localhost",
                                         devGuests=False, wss="playing", bots=7, sameSeat=True,
                                         sameMatch=True), "invalid internal APK")
    return sha


def seal(job, path, ctx, steps, tmp, needs):
    steps_ok(job, steps)
    data = dict(source=ctx, job=job, steps=JOBS[job])
    files = set()
    if job == "verify":
        start = tmp / "quality-start"
        result = check_quality(fresh(tmp / "quality/report.json", start),
                               fresh(Path("/tmp/crazyacade-quality-browsers/results.json"), start),
                               fresh(tmp / "browser-preflight/results.json", tmp / "browser-preflight-start"),
                               ctx["sha"])
        write(path / "results.json", result)
        files.add("results.json")
    if job == "image":
        fresh_file(path / "server.tar.gz", tmp / "image-start")
        image_id = inspect_image("poppop-ci:" + ctx["sha"], ctx["sha"])
        data = image_meta(path, ctx, image_id)
        files.add("server.tar.gz")
    if job == "android":
        for f in ("app-debug.apk", "android.json"):
            fresh_file(path / f, tmp / "android-start")
        data["apk_sha256"] = check_apk(path, ctx)
        files.update(["app-debug.apk", "android.json"])
    if job == "staging":
        image = read_receipts(needs, ctx, JOBS.keys() - {"staging"})["image"]
        qa = fresh(path / "qa.json", tmp / "staging-start")
        check_replay(qa, image["data"]["image_id"])
        data.update(image_id=qa["image_id"], image_manifest_sha=image["manifest_sha"],
                    image_artifact_id=image["artifact_id"], image_artifact_digest=image["artifact_digest"])
        files.add("qa.json")
    path.mkdir(parents=True, exist_ok=True)
    require({p.name for p in path.iterdir()} == files, "unexpected artifact files")
    if job != "image":
        data["files"] = {f: digest(path / f) for f in files}
    manifest = path / "manifest.json"
    write(manifest, data)
    emit(receipt=json.dumps(data, sort_keys=True, separators=(",", ":")), manifest_sha=digest(manifest))


def gate(ctx, needs, main_head):
    records = read_receipts(needs, ctx, JOBS)
    stage, image = records["staging"]["data"], records["image"]
    require(re.fullmatch(IMAGE, image["data"]["image_id"])
            and re.fullmatch(DIGEST, image["data"]["archive_sha256"])
            and image["data"]["tag"] == "poppop-ci:" + ctx["sha"]
            and stage["image_id"] == image["data"]["image_id"]
            and stage["image_manifest_sha"] == image["manifest_sha"]
            and stage["image_artifact_id"] == image["artifact_id"]
            and stage["image_artifact_digest"] == image["artifact_digest"], "QA covered a different build")
    require(records["android"]["data"]["apk_sha256"] == records["android"]["data"]["files"]["app-debug.apk"],
            "APK mismatch")
    for job, files in {"android": ["app-debug.apk", "android.json"], "verify": ["results.json"],
                       "staging": ["qa.json"], "static": []}.items():
        hashes = records[job]["data"]["files"]
        require(set(hashes) == set(files) and all(re.fullmatch(DIGEST, h) for h in hashes.values()),
                "missing evidence")
    trusted = ctx["event_name"] == "push" and ctx["ref"] == MAIN
    if trusted:
        require(main_head == ctx["sha"], "main advanced; review a fresh run")
    return dict(source=ctx, artifacts=records, main_candidate=trusted, deployment_allowed=False,
                production="locked", registry_published=False)


def diagnostics(tmp, ctx, steps):
    # Include only known step/check names and outcome categories. Never copy raw browser logs.
    states = {name: steps.get(name, {}).get("outcome", "missing") for name in JOBS["verify"]}
    require(all(s in {"success", "failure", "skipped", "cancelled", "missing"}
                for s in states.values()), "invalid outcome")
    summary = dict(source=ctx, steps=states, passed=False)
    try:
        report = fresh(tmp / "quality/report.json", tmp / "quality-start")
        require(report["revision"] == ctx["sha"], "wrong revision")
        passed = {r["id"] for r in report["results"] if r["status"] == "passed" and r["returncode"] == 0}
        summary["failed_or_missing"] = [r["id"] for r in json.loads(CHECKS.read_text())["checks"]
                                        if r["id"] not in passed]
    except (OSError, ValueError, KeyError, TypeError):
        summary["report"] = "unavailable"
    for key, report, timestamp in (
        ("browser_preflight", tmp / "browser-preflight/results.json", tmp / "browser-preflight-start"),
        ("browser_scenarios", Path("/tmp/crazyacade-quality-browsers/results.json"), tmp / "quality-start"),
    ):
        try:
            rows = fresh(report, timestamp)
            summary[key] = {
                row["browser"]: row["phase"] for row in rows
                if row["browser"] in ENGINES and row.get("status") == "failed"
                and row.get("phase") in {"missing-executable", "launch", "scenario"}
            }
        except (OSError, ValueError, KeyError, TypeError):
            summary[key] = "unavailable"
    write(tmp / "diagnostics.json", summary)


def main():
    mode = sys.argv[1]
    ctx = source(os.environ)
    require(cmd("git", "rev-parse", "HEAD") == ctx["sha"] and not cmd("git", "status", "--porcelain"),
            "checkout differs from source")
    job, tmp = os.environ["GITHUB_JOB"], Path(os.environ["RUNNER_TEMP"])
    needs = json.loads(os.getenv("RECEIPTS", "{}"))
    if mode == "diagnostics" and job == "verify":
        diagnostics(tmp, ctx, json.loads(os.environ["OUTCOMES"]))
    elif mode == "seal":
        seal(job, tmp / job, ctx, json.loads(os.environ["OUTCOMES"]), tmp, needs)
    elif mode == "restore" and job == "staging":
        records = read_receipts(needs, ctx, JOBS.keys() - {"staging"})
        (tmp / "staging-start").touch(exist_ok=False)
        load_image(tmp / "incoming", records["image"], ctx)
    elif mode == "gate" and job == "gate":
        head = None
        if ctx["ref"] == MAIN:
            head = cmd("git", "ls-remote", "--exit-code", "https://github.com/" + REPO + ".git", MAIN).split()[0]
        record = gate(ctx, needs, head)
        path = tmp / "handoff/manifest.json"
        write(path, record)
        emit(main_candidate=str(record["main_candidate"]).lower(), manifest_sha=digest(path))
        with open(os.environ["GITHUB_STEP_SUMMARY"], "a") as stream:
            print("QA verified", ctx["sha"], "handoff SHA256", digest(path), "Production locked.", file=stream)
    else:
        raise ValueError("invalid action or caller")


if __name__ == "__main__":
    main()
