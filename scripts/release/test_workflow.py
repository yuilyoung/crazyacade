"""Offline workflow contracts. Mutate parsed copies only, never the checkout."""
from copy import deepcopy
from pathlib import Path
import re
import shutil
import subprocess
from tempfile import TemporaryDirectory
import unittest

import yaml

ROOT = Path(__file__).resolve().parents[2]
WORKFLOWS = ROOT / ".github/workflows"
READ = {"contents": "read"}
CHECKS = {"verify": {"coverage", "auth", "browsers", "packaged", "quality"},
          "static": {"lint", "policy"}, "android": {"apk"}, "image": {"build"},
          "staging": {"fetch", "restore", "replay"}}
COMMANDS = {"auth": "bash scripts/test-supabase-auth.sh", "lint": "bash ci-tools/static.sh",
            "policy": "python3 -m unittest discover", "apk": "bash ci-tools/android.sh",
            "quality": "python3 scripts/check-quality-gates.py --all",
            "coverage": "python3 scripts/check-quality-gates.py --validate",
            "build": "docker build",
            "browsers": "python3 -m playwright install"}
PLAY_SMOKES = (
    'python3 scripts/packaged-origin-smoke.py --distinct-public',
    'python3 scripts/packaged-member-smoke.py',
    'python3 scripts/browser-ordered-ack-smoke.py --output "$RUNNER_TEMP/ordered-ack"',
    'python3 scripts/browser-mobile-reflow-smoke.py --output "$RUNNER_TEMP/mobile-reflow"',
    'python3 scripts/ai-partner-smoke.py --output "$RUNNER_TEMP/ai-partner"',
)
LOCK = {"false", "needs.gate.result=='success'", "needs.gate.outputs.main_candidate=='true'",
        "github.repository=='yuilyoung/crazyacade'", "github.event_name=='push'",
        "github.ref=='refs/heads/main'",
        "github.workflow_ref=='yuilyoung/crazyacade/.github/workflows/ci.yml@refs/heads/main'"}


def load(path):
    # Preserve the 'on' trigger key and Render's literal 'off'.
    return yaml.load(path.read_text(), Loader=yaml.BaseLoader)


def expr(value):
    clean = re.sub(r"\s+", "", value)
    if clean.startswith("${{") and clean.endswith("}}"):
        return clean[3:-2]
    return clean


def steps(job):
    return {s["id"]: s for s in job["steps"] if "id" in s}


class WorkflowTest(unittest.TestCase):
    def setUp(self):
        self.ci = load(WORKFLOWS / "ci.yml")
        self.ai = load(WORKFLOWS / "ai-roles.yml")
        self.service = load(ROOT / "render.yaml")["services"][0]

    def check_ci(self, ci):
        self.assertEqual(set(ci["on"]), {"pull_request", "push"})
        self.assertIn(ci["on"]["push"], ("", {"branches": ["**"]}))
        self.assertIn(ci["on"]["pull_request"], ("", {}))
        self.assertEqual(ci["permissions"], READ)
        self.assertNotRegex(str(ci), r"(?i)\bsecrets\s*[.\[]|\bdocker\s+push\b|\bgit\s+push\b")
        jobs = ci["jobs"]
        self.assertEqual(set(jobs), set(CHECKS) | {"gate", "production"})
        prod = jobs["production"]
        self.assertEqual(prod.get("permissions"), {})
        self.assertEqual(prod.get("environment"), "production")
        self.assertIn(prod.get("needs"), ("gate", ["gate"]))
        self.assertEqual(set(expr(prod.get("if", "")).split("&&")), LOCK)
        self.assertEqual([s.get("run", "").split() for s in prod["steps"]], [["exit", "1"]])
        self.assertFalse({"if", "continue-on-error", "shell"} & prod["steps"][0].keys())
        self.assertEqual(set(jobs["gate"]["needs"]), set(CHECKS))
        self.assertEqual(set(jobs["staging"]["needs"]), set(CHECKS) - {"staging"})
        self.assertEqual(jobs["verify"]["env"], {"ARENA_REQUIRE_PLAYWRIGHT_BROWSERS": "1"})
        self.assertEqual(steps(jobs["verify"])["browsers"]["run"].splitlines(), [
            'export PLAYWRIGHT_BROWSERS_PATH="$RUNNER_TEMP/arena-playwright"',
            'printf \'PLAYWRIGHT_BROWSERS_PATH=%s\\n\' "$PLAYWRIGHT_BROWSERS_PATH" >> "$GITHUB_ENV"',
            'touch "$RUNNER_TEMP/browser-preflight-start"',
            'python3 -m pip install -r ci-tools/playwright.txt',
            'python3 -m playwright install --with-deps chromium firefox webkit',
            'python3 scripts/quality-browser-smoke.py --preflight --output "$RUNNER_TEMP/browser-preflight"',
        ])
        for name, job in jobs.items():
            self.assertEqual(job.get("continue-on-error", "false"), "false")
            if name == "production":
                continue
            self.assertEqual(expr(job.get("if", "")), "always()" if name == "gate" else "")
            self.assertNotIn("environment", job)
            self.assertEqual(job.get("permissions", READ), READ)
            actions = []
            for step in job["steps"]:
                self.assertEqual(step.get("continue-on-error", "false"), "false")
                if "uses" in step:
                    self.assertRegex(step["uses"], r"^actions/[\w-]+@[a-f0-9]{40}$")
                    if step["uses"].startswith("actions/checkout@"):
                        actions.append(step.get("with"))
            self.assertEqual(actions, [{"persist-credentials": "false"}])
            ids = steps(job)
            required = {"review", "confirm"} if name == "gate" else CHECKS[name] | {"seal"}
            for key in required | {"upload"}:
                self.assertIn(key, ids, name)
                self.assertNotIn("if", ids[key])
                if key in COMMANDS:
                    lines = [" ".join(line.split()) + " " for line in ids[key].get("run", "").splitlines()]
                    self.assertTrue(any(line.startswith(COMMANDS[key] + " ") for line in lines), key)
                    self.assertNotIn("||", ids[key]["run"])
            phase = "review" if name == "gate" else "seal"
            mode = "gate" if name == "gate" else "seal"
            self.assertEqual(ids[phase]["run"].split(), ["python3", "scripts/release/evidence.py", mode])
            if name in ("gate", "staging"):
                self.assertEqual(expr(ids[phase]["env"]["RECEIPTS"]), "toJSON(needs)")
            if name != "gate":
                self.assertEqual(expr(ids["seal"]["env"]["OUTCOMES"]), "toJSON(steps)")
                for key, origin in {"receipt": "seal.outputs.receipt", "manifest_sha": "seal.outputs.manifest_sha",
                                    "artifact_id": "upload.outputs.artifact-id",
                                    "artifact_digest": "upload.outputs.artifact-digest"}.items():
                    self.assertEqual(expr(job["outputs"].get(key, "")), "steps." + origin)
            self.assertTrue(ids["upload"]["uses"].startswith("actions/upload-artifact@"))
            config = ids["upload"]["with"]
            self.assertEqual(config.get("if-no-files-found"), "error")
            label = "handoff" if name == "gate" else name
            self.assertEqual(expr(config["path"].rstrip("/")), "${{runner.temp}}/" + label)
            for key in ("github.sha", "github.run_id", "github.run_attempt"):
                self.assertIn(key, config["name"])
        gate = jobs["gate"]
        self.assertEqual(expr(gate["outputs"]["main_candidate"]), "steps.review.outputs.main_candidate")
        self.assertEqual(expr(gate["outputs"]["manifest_sha"]), "steps.review.outputs.manifest_sha")
        confirm = steps(gate)["confirm"]
        self.assertEqual(gate["steps"][-1], confirm)
        for var, output in [("ARTIFACT_ID", "artifact-id"), ("DIGEST", "artifact-digest")]:
            self.assertEqual(expr(confirm["env"][var]), "steps.upload.outputs." + output)
            self.assertIn('[[ "$' + var + '" =~', confirm["run"])
        stage = steps(jobs["staging"])
        self.assertEqual(tuple(steps(jobs["verify"])["packaged"]["run"].splitlines()), PLAY_SMOKES)
        self.assertTrue(stage["fetch"]["uses"].startswith("actions/download-artifact@"))
        fetch = stage["fetch"]["with"]
        self.assertEqual(expr(fetch.get("artifact-ids", "")), "needs.image.outputs.artifact_id")
        self.assertEqual(fetch.get("digest-mismatch"), "error")
        self.assertFalse({"repository", "run-id", "github-token", "pattern", "name"} & fetch.keys())
        self.assertEqual(expr(stage["restore"]["env"]["RECEIPTS"]), "toJSON(needs)")
        self.assertEqual(stage["restore"]["run"].split(), ["python3", "scripts/release/evidence.py", "restore"])
        self.assertEqual(expr(stage["replay"]["env"]["IMAGE_ID"]), "steps.restore.outputs.image_id")
        self.assertRegex(stage["replay"]["run"], r'^\s*bash\s+scripts/release/stage.sh\s+"\$IMAGE_ID"\s')

    def check_publishers(self, ai, service):
        self.assertEqual(service.get("name"), "poppop-arena")
        self.assertEqual(service.get("autoDeployTrigger"), "off")
        self.assertNotIn("autoDeploy", service)
        self.assertEqual(ai["permissions"], READ)
        self.assertEqual(set(ai["on"]), {"schedule", "workflow_dispatch"})
        self.assertEqual(set(ai["jobs"]), {"propose", "validate", "draft-pr"})
        for key in ("propose", "validate"):
            self.assertEqual(ai["jobs"][key].get("permissions", READ), READ)
        draft = ai["jobs"]["draft-pr"]
        self.assertEqual(set(expr(draft.get("if", "")).split("&&")),
                         {"needs.validate.result=='success'", "github.event_name!='schedule'"})
        self.assertEqual(draft["permissions"], {"contents": "write", "pull-requests": "write"})
        self.assertNotRegex(str(ai), r"RENDER_|docker push|daily[_-]publish")

    def test_checked_in_policy(self):
        self.assertEqual({p.name for p in WORKFLOWS.glob("*.y*ml")}, {"ci.yml", "ai-roles.yml"})
        self.check_ci(self.ci)
        self.check_publishers(self.ai, self.service)

    def test_every_browser_smoke_is_required(self):
        for command in PLAY_SMOKES:
            ci = deepcopy(self.ci)
            packaged = steps(ci["jobs"]["verify"])["packaged"]
            packaged["run"] = "\n".join(line for line in packaged["run"].splitlines() if line != command)
            with self.subTest(command=command), self.assertRaises(AssertionError):
                self.check_ci(ci)

    def test_android_build_runs_without_sdkmanager_on_path(self):
        android = self.ci["jobs"]["android"]
        self.assertEqual(android["runs-on"], "ubuntu-24.04")
        apk = steps(android)["apk"]["run"]
        with TemporaryDirectory() as tmp:
            root = Path(tmp)
            tools = root / "bin"
            tools.mkdir()
            for command in ("bash", "touch"):
                (tools / command).symlink_to(shutil.which(command))
            cli = root / "ci-tools"
            cli.mkdir()
            (cli / "android.sh").write_text(
                'printf "%s\\n" "$1" > "$RUNNER_TEMP/apk-invoked"\n'
                'exit "$APK_FIXTURE_EXIT"\n')

            for exit_code in (0, 23):
                with self.subTest(exit_code=exit_code):
                    scratch = root / f"run-{exit_code}"
                    scratch.mkdir()
                    result = subprocess.run(
                        [str(tools / "bash"), "-eo", "pipefail", "-c", apk],
                        cwd=root, capture_output=True, text=True, timeout=10,
                        env={"PATH": str(tools), "RUNNER_TEMP": str(scratch),
                             "APK_FIXTURE_EXIT": str(exit_code)},
                    )
                    self.assertEqual(result.returncode, exit_code, result.stderr)
                    self.assertTrue((scratch / "android-start").is_file())
                    self.assertEqual((scratch / "apk-invoked").read_text().strip(),
                                     str(scratch / "android"))

    def test_reject_unsafe_changes(self):
        for case, change in {
            "missing final receipt": lambda c, j, s: j["gate"]["steps"].pop(),
            "no lint": lambda c, j, s: steps(j["static"])["lint"].update(run="true"),
            "no package test": lambda c, j, s: steps(j["verify"])["packaged"].update(run="true"),
            "dispatch": lambda c, j, s: c["on"].update(workflow_dispatch=""),
            "write": lambda c, j, s: j["image"].update(permissions={"packages": "write"}),
            "missing lock": lambda c, j, s: j["production"].pop("if"),
            "missing workflow": lambda c, j, s: j["production"].update(
                {"if": " && ".join(x for x in LOCK if not x.startswith("github.workflow_ref"))}),
            "wrong source": lambda c, j, s: j["production"].update(
                {"if": j["production"]["if"].replace("refs/heads/main", "refs/heads/dev")}),
            "secrets": lambda c, j, s: j["verify"].update(env={"TOKEN": "${{ secrets.TEST_ONLY }}"}),
            "enabled": lambda c, j, s: j["production"].update({"if": j["production"]["if"].replace("false", "true")}),
            "skip gate": lambda c, j, s: j["gate"].pop("if"),
            "missing APK": lambda c, j, s: j["gate"]["needs"].remove("android"),
            "skipped upload": lambda c, j, s: steps(j["verify"])["upload"].update({"if": "false"}),
            "empty check": lambda c, j, s: steps(j["verify"])["auth"].update(run="true"),
            "masked error": lambda c, j, s: s["restore"].update({"continue-on-error": "true"}),
            "mutable action": lambda c, j, s: s["fetch"].update(uses="actions/download-artifact@v8"),
            "other run": lambda c, j, s: s["fetch"]["with"].update({"run-id": "42"}),
            "missing digest": lambda c, j, s: j["image"]["outputs"].pop("artifact_digest"),
            "weak digest": lambda c, j, s: s["fetch"]["with"].update({"digest-mismatch": "warn"}),
            "mutable tag": lambda c, j, s: s["replay"]["env"].update(IMAGE_ID="poppop-ci:latest"),
            "optional evidence": lambda c, j, s: s["upload"]["with"].pop("if-no-files-found"),
            "system browser allowed": lambda c, j, s: j["verify"]["env"].pop("ARENA_REQUIRE_PLAYWRIGHT_BROWSERS"),
            "browser families removed": lambda c, j, s: steps(j["verify"])["browsers"].update(
                run=steps(j["verify"])["browsers"]["run"].replace("chromium firefox webkit", "chromium")),
            "no browser preflight": lambda c, j, s: steps(j["verify"])["browsers"].update(
                run="\n".join(steps(j["verify"])["browsers"]["run"].splitlines()[:-1])),
        }.items():
            ci = deepcopy(self.ci)
            jobs = ci["jobs"]
            change(ci, jobs, steps(jobs["staging"]))
            with self.subTest(case=case), self.assertRaises(AssertionError):
                self.check_ci(ci)

    def test_no_scheduled_publication_or_auto_deploy(self):
        with self.assertRaises(AssertionError):
            self.check_publishers(self.ai, {**self.service, "autoDeployTrigger": "checksPass"})
        self.ai["jobs"]["draft-pr"].pop("if")
        with self.assertRaises(AssertionError):
            self.check_publishers(self.ai, self.service)
