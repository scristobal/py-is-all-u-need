"""Verify the Git-backed benchmark and compare time and cost within each setting."""
import argparse
import json
from collections import Counter
from itertools import product
from pathlib import Path
from statistics import mean, median

LABELS = {'baseline': 'Four tools', 'bash': 'Bash only', 'python': 'Python+uv'}
TASKS = ('crlf', 'logs', 'rename', 'bug', 'config', 'feature')
SETTINGS = [('gpt-6-luna', 'none'), *product(('gpt-6.3-astra', 'gpt-6-luna'), ('low', 'medium', 'high'))]
EXPECTED = Counter(product(TASKS, range(2), LABELS))


def load(folder, setting, verify):
    rows = []
    for path in sorted(folder.glob('*.jsonl')):
        for line in path.read_text().splitlines():
            r = json.loads(line)
            if not r.get('git') or path.stem != r['task'] or (r['model'], r['effort']) != setting:
                raise SystemExit(f'Wrong task, model, effort or repository in {path}')
            if r['mode'] == 'python' and (r.get('launcher') != 'uv run --project /agent python -'
                                         or not r.get('project') or not r.get('wheels')):
                raise SystemExit(f'Unexpected Python+uv setup in {path}')
            if verify:
                allowed = {'read', 'write', 'edit', 'bash'} if r['mode'] == 'baseline' else {r['mode']}
                if (r['calls'] != len(r['trace']) or r['errors'] != sum(c['error'] for c in r['trace'])
                        or any(c['name'] not in allowed for c in r['trace'])):
                    raise SystemExit(f'Invalid tool trace in {path}')
            rows.append(r)
    keys = Counter((r['task'], r['rep'], r['mode']) for r in rows)
    if keys - EXPECTED:
        raise SystemExit(f'Duplicate or unexpected trials in {folder}')
    return rows


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--verify', action='store_true')
    args = parser.parse_args()
    batches = {}
    for model, effort in SETTINGS:
        folder = Path('runs/git') / f'{model}-{effort}' / 'results'
        rows = load(folder, (model, effort), args.verify)
        batches[model, effort] = rows
        print(f'{model:14} {effort:6} {len(rows):2}/{len(EXPECTED)} graded')
    if len({r['tools'] for rows in batches.values() for r in rows}) > 1:
        raise SystemExit('Tool environment changed across settings')
    if any(len(rows) != len(EXPECTED) for rows in batches.values()):
        print('Incomplete matrix; no rankings. Resume with nix run path:./nix -- --matrix')
        return int(args.verify)
    print('\nModel          Effort Setup        Mean USD  Mean s Median s Passed')
    for (model, effort), rows in batches.items():
        for mode, label in LABELS.items():
            group = [r for r in rows if r['mode'] == mode]
            times = [r['seconds'] for r in group]
            cost = mean(r['cost'] for r in group)
            passed = sum(r['pass'] for r in group)
            print(f'{model:14} {effort:6} {label:10} {cost:10.6f} {mean(times):7.2f} {median(times):8.2f} {passed:3}/{len(group)}')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
