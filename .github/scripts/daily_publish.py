"""Offline checks for previous deployment records. No dispatch or provider access."""
import re

SHA = re.compile(r'^[0-9a-f]{40}$')

def verify_base(expected, actual):
    if not SHA.fullmatch(expected) or expected != actual:
        raise ValueError('main changed since validation; refusing publication')
    return actual

def find_ci_run(runs, sha, since):
    for run in runs:
        if (run.get('head_sha') == sha and run.get('head_branch') == 'main'
                and run.get('event') == 'push' and run.get('created_at', '') >= since
                and isinstance(run.get('id'), int)):
            return run['id']
    return None

def render_live(records, sha):
    return any(item.get('deploy', {}).get('status') == 'live'
               and item.get('deploy', {}).get('commit', {}).get('id') == sha for item in records)
