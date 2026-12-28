"""Offline contracts for release evidence. No Docker daemon or GitHub account required."""
import hashlib
import json
from pathlib import Path
import tempfile
import unittest

import evidence as ev

SHA = 'a' * 40
IMAGE = 'sha256:' + 'b' * 64
HASH = 'c' * 64
STEPS = {
    'static': ['lint', 'policy'],
    'verify': ['coverage', 'auth', 'browsers', 'packaged', 'quality'],
    'image': ['build'],
    'android': ['apk'],
    'staging': ['fetch', 'restore', 'replay'],
}


def source(event='push', ref='refs/heads/main', **overrides):
    env = dict(GITHUB_REPOSITORY='yuilyoung/crazyacade', GITHUB_SHA=SHA, GITHUB_REF=ref,
               GITHUB_EVENT_NAME=event, GITHUB_RUN_ID='8732', GITHUB_RUN_ATTEMPT='2',
               GITHUB_WORKFLOW_REF=f'yuilyoung/crazyacade/.github/workflows/ci.yml@{ref}')
    return ev.source({**env, **overrides})


def seal_outputs(outputs, data):
    # Recalculate the manifest independently so negative cases exercise provenance,
    # not just JSON checksum failure.
    raw = json.dumps(data, sort_keys=True, indent=2) + '\n'
    outputs.update(receipt=json.dumps(data), manifest_sha=hashlib.sha256(raw.encode()).hexdigest())


def receipts(ctx):
    jobs = {}
    for number, job in enumerate(STEPS, 1):
        out = dict(artifact_id=str(number), artifact_digest=f'sha256:{number:064x}')
        jobs[job] = dict(result='success', outputs=out)
        data = dict(source=ctx, job=job, steps=STEPS[job])
        if job == 'image':
            data.update(tag='poppop-ci:' + ctx['sha'], image_id=IMAGE, archive_sha256=HASH)
        else:
            data['files'] = {name: HASH for name in {
                'static': (), 'verify': ('results.json',), 'android': ('app-debug.apk', 'android.json'),
                'staging': ('qa.json',)}[job]}
        if job == 'android':
            data['apk_sha256'] = HASH
        if job == 'staging':
            image = jobs['image']['outputs']
            data.update(image_id=IMAGE, image_manifest_sha=image['manifest_sha'],
                        image_artifact_id=image['artifact_id'], image_artifact_digest=image['artifact_digest'])
        seal_outputs(out, data)
    return jobs


class EvidenceTest(unittest.TestCase):
    def test_candidate_never_unlocks_production(self):
        for ctx, expected in [(source('pull_request', 'refs/pull/37/merge'), False),
                              (source(ref='refs/heads/topic'), False), (source(), True)]:
            with self.subTest(ref=ctx['ref']):
                record = ev.gate(ctx, receipts(ctx), SHA if expected else None)
                self.assertIs(record['main_candidate'], expected)
                self.assertIs(record['deployment_allowed'], False)
                self.assertIs(record['registry_published'], False)
                self.assertEqual(record['production'], 'locked')

    def test_invalid_trigger_and_stale_main(self):
        for change in [dict(GITHUB_WORKFLOW_REF='other/ci.yml@refs/heads/main'),
                       dict(GITHUB_RUN_ATTEMPT='0'), dict(GITHUB_SHA='a' * 39),
                       dict(event='pull_request'), dict(ref='refs/tags/v1')]:
            with self.subTest(change=change), self.assertRaises(ValueError):
                source(**change)
        with self.assertRaises(ValueError):
            ev.gate(source(), receipts(source()), 'd' * 40)

    def test_every_job_is_required(self):
        for job in STEPS:
            for result in ('skipped', 'cancelled', 'failure', None):
                jobs = receipts(source())
                if result:
                    jobs[job]['result'] = result
                else:
                    del jobs[job]
                with self.subTest(job=job, result=result), self.assertRaises(ValueError):
                    ev.gate(source(), jobs, SHA)

    def test_mixed_runs_even_with_recomputed_manifest(self):
        for field, wrong in [('sha', 'f' * 40), ('ref', 'refs/heads/topic'), ('run_attempt', '1'),
                             ('run_id', '777'), ('workflow_ref', 'unrelated.yml')]:
            jobs = receipts(source())
            out = jobs['verify']['outputs']
            data = json.loads(out['receipt'])
            data['source'][field] = wrong
            seal_outputs(out, data)
            with self.subTest(field=field), self.assertRaises(ValueError):
                ev.gate(source(), jobs, SHA)

    def test_incomplete_duplicate_or_corrupt_artifact_receipt(self):
        for field, bad in [('artifact_id', ''), ('artifact_digest', ''), ('manifest_sha', ''),
                           ('artifact_digest', 'sha256:bad'), ('artifact_digest', f'{1:064x}'), ('artifact_id', '1'),
                           ('manifest_sha', '0' * 64)]:
            jobs = receipts(source())
            jobs['verify']['outputs'][field] = bad
            with self.subTest(field=field, bad=bad), self.assertRaises(ValueError):
                ev.gate(source(), jobs, SHA)

    def test_skipped_missing_or_masked_release_steps(self):
        for job, names in STEPS.items():
            for name in names:
                for outcome in ('skipped', 'failure', None):
                    steps = {n: dict(outcome='success', conclusion='success') for n in names}
                    if outcome:
                        steps[name]['outcome'] = outcome
                        if outcome == 'skipped':
                            steps[name]['conclusion'] = outcome
                    else:
                        del steps[name]
                    with self.subTest(job=job, step=name, result=outcome), self.assertRaises((KeyError, ValueError)):
                        ev.steps_ok(job, steps)

    def test_quality_requires_zero_exit_and_all_three_browsers(self):
        rows = [dict(id=c['id'], status='passed', returncode=0)
                for c in json.loads(ev.CHECKS.read_text())['checks']]
        report = dict(revision=SHA, manifestSha256=ev.digest(ev.CHECKS), mode='full', complete=True,
                      workingTreeModified=False, quality={'passed': True}, results=rows)
        playwright = ev.PLAYWRIGHT.read_text().strip().removeprefix('playwright==')
        engines = [dict(browser=engine, status='passed', version='125.0.1',
                        source='playwright', playwrightVersion=playwright, phase='scenario')
                   for engine in ('chromium', 'firefox', 'webkit')]
        preflight = [dict(engine, phase='preflight') for engine in engines]
        result = ev.check_quality(report, engines, preflight, SHA)
        self.assertTrue(result['passed'])
        self.assertEqual(result['playwright_version'], playwright)
        for bad in [engines[:-1], engines[:2] + engines[:1],
                    [dict(engines[0], status='failed'), *engines[1:]],
                    [dict(engines[0], version='..'), *engines[1:]],
                    [dict(engines[0], version='0'), *engines[1:]],
                    [dict(engines[0], source='system'), *engines[1:]],
                    [dict(engines[0], playwrightVersion='1.0.0'), *engines[1:]],
                    [{key: value for key, value in engines[0].items() if key != 'source'}, *engines[1:]],
                    [dict(engines[0], phase='preflight'), *engines[1:]]]:
            with self.subTest(engines=bad), self.assertRaises(ValueError):
                ev.check_quality(report, bad, preflight, SHA)
        with self.assertRaisesRegex(ValueError, 'browser changed after preflight'):
            ev.check_quality(report, engines, [dict(preflight[0], version='124.0.1'), *preflight[1:]], SHA)
        with self.assertRaises(ValueError):
            ev.check_quality(report, engines, preflight[:-1], SHA)
        with self.assertRaises(ValueError):
            ev.check_quality(dict(report, results=rows[:-1]), engines, preflight, SHA)
        for code in (1, -1, False):
            rows[0]['returncode'] = code
            with self.subTest(code=code), self.assertRaises(ValueError):
                ev.check_quality(report, engines, preflight, SHA)

    def test_download_rejects_changed_archive_and_manifest(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder)
            archive, manifest = path / 'server.tar.gz', path / 'manifest.json'
            archive.write_bytes(b'local fixture')
            data = ev.image_meta(path, source(), IMAGE)
            ev.write(manifest, data)
            receipt = dict(data=data, manifest_sha=ev.digest(manifest))
            self.assertEqual(ev.validate_download(path, receipt, source()), data)
            for file in (archive, manifest):
                original = file.read_bytes()
                file.write_bytes(original + b' ')
                with self.subTest(file=file.name), self.assertRaises(ValueError):
                    ev.validate_download(path, receipt, source())
                file.write_bytes(original)

    def test_gate_rejects_different_upload_digest(self):
        jobs = receipts(source())
        jobs["image"]["outputs"]["artifact_digest"] = HASH
        with self.assertRaises(ValueError):
            ev.gate(source(), jobs, SHA)

    def test_older_outputs_are_rejected(self):
        import os
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder)
            old, marker = path / 'old.json', path / 'start'
            old.write_text('{}')
            os.utime(old, (1, 1))
            marker.touch()
            with self.assertRaises(ValueError):
                ev.fresh(old, marker)
            with self.assertRaises(ValueError):
                ev.fresh(path / 'missing', marker)

    def test_staging_must_replay_exact_build(self):
        other = 'sha256:' + 'd' * 64
        qa = dict(image_id=IMAGE, browser='chromium', previous_production_rollback_verified=False,
                  rollback_scope='same_image_clean_recreation', passed=True, health=True, practice=True,
                  multiplayer=True, reconnect=True, rollback_rehearsal=True)
        ev.check_replay(qa, IMAGE)
        for change in [dict(image_id=other), dict(reconnect=False), dict(rollback_rehearsal=False),
                       dict(previous_production_rollback_verified=True)]:
            with self.subTest(change=change), self.assertRaises(ValueError):
                ev.check_replay({**qa, **change}, IMAGE)
        for field, bad in [('image_id', other), ('image_artifact_id', '99'), ('image_manifest_sha', HASH),
                           ('image_artifact_digest', HASH)]:
            jobs = receipts(source())
            out = jobs['staging']['outputs']
            seal_outputs(out, {**json.loads(out['receipt']), field: bad})
            with self.subTest(field=field), self.assertRaises(ValueError):
                ev.gate(source(), jobs, SHA)
