"""Run the local Durable Object replay and confirm a clean process restart."""
from pathlib import Path
import argparse
import os
import shutil
import signal
import socket
import subprocess
import time

HERE = Path(__file__).resolve().parent
CLI = HERE / 'node_modules/wrangler/wrangler-dist/cli.js'


def require_closed(port):
    with socket.socket() as probe:
        if probe.connect_ex(('127.0.0.1', port)) == 0:
            raise RuntimeError('Previous loopback listener is still running')


def run_phase(output, env, port, *, name, test):
    log_path = output / (name + '.runtime.log')
    with log_path.open('x') as log:
        command = ['node', str(CLI), 'dev', '--local', '--ip', '127.0.0.1',
                   '--port', str(port), '--inspector-port', '0',
                   '--persist-to', str(output / 'sqlite'), '--var', 'LOCAL_FIXTURE:enabled']
        proc = subprocess.Popen(command, cwd=HERE, env=env, stdout=log, stderr=subprocess.STDOUT,
                                start_new_session=True)
        try:
            for _ in range(150):
                if proc.poll() is not None:
                    raise RuntimeError('Local workerd exited before becoming ready')
                if f'Ready on http://127.0.0.1:{port}' in log_path.read_text():
                    break
                time.sleep(0.1)
            else:
                raise RuntimeError('Local workerd did not become ready')
            with (output / (name + '.test.log')).open('x') as evidence:
                subprocess.run(['node', '--test', test], cwd=HERE, env=env, stdout=evidence,
                               stderr=subprocess.STDOUT, check=True, timeout=45)
        finally:
            if proc.poll() is None:
                os.killpg(proc.pid, signal.SIGTERM)
                try:
                    proc.wait(timeout=7)
                except subprocess.TimeoutExpired:
                    os.killpg(proc.pid, signal.SIGKILL)
                    proc.wait(timeout=5)
                    raise RuntimeError('Local workerd did not stop cleanly')
    require_closed(port)
    print((output / (name + '.test.log')).read_text().strip(), flush=True)
    print(name + ': loopback listener closed', flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--out', required=True, type=Path)
    args = parser.parse_args()
    output = args.out.resolve()
    if not CLI.is_file() or not shutil.which('node'):
        raise RuntimeError('Run npm ci inside PlatformSpike and use Node 24 first')
    output.mkdir()
    with socket.socket() as local:
        local.bind(('127.0.0.1', 0))
        port = local.getsockname()[1]
    env = dict(PATH=os.environ['PATH'], CI='true', WRANGLER_SEND_METRICS='false',
               CLOUDFLARE_CF_FETCH_ENABLED='false',
               XDG_CONFIG_HOME=str(output / 'config'), WRANGLER_LOG_PATH=str(output / 'logs'),
               POPPOP_REPLAY_URL=f'http://127.0.0.1:{port}')
    run_phase(output, env, port, name='replay', test='replay.mjs')
    run_phase(output, env, port, name='restart', test='reopen.mjs')


if __name__ == '__main__':
    main()
