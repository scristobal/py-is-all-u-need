"""Usage: python summarize.py [results-directory]"""
import json, re, sys
from collections import Counter
from pathlib import Path
from statistics import mean, median

folder = Path(sys.argv[1] if len(sys.argv)>1 else 'results')
rows = [json.loads(line) for path in sorted(folder.glob('*.jsonl')) for line in path.read_text().splitlines()]
modes = ['baseline', 'bash', 'python']
keys = [(r['task'],r['rep'],r['mode']) for r in rows]
assert len(set(keys)) == len(keys)
print('mode        passed  avg in  avg out  steps  calls  errors  mean s  med s   total $  cached')
for m in modes:
    group = [r for r in rows if r['mode']==m]
    if not group: continue
    def avg(k): return mean(r[k] for r in group)
    def total(k): return sum(r[k] for r in group)
    print(f"{m:10} {total('pass'):3}/{len(group):<3} {avg('input'):6.0f} {avg('output'):8.1f} {avg('steps'):6.2f} {avg('calls'):6.2f} {total('errors'):7} {avg('seconds'):7.2f} {median(r['seconds'] for r in group):6.2f} {total('cost'):9.4f} {total('cached'):7}")
print('\nMean list cost per task (USD cents)')
print('task      ', *[f'{m:>9}' for m in modes])
for task in sorted(set(r['task'] for r in rows)):
    values = [[r['cost']*100 for r in rows if r['task']==task and r['mode']==m] for m in modes]
    print(f'{task:10}', *[f'{mean(v):9.3f}' if v else '        -' for v in values])
for m in modes:
    group = [r for r in rows if r['mode']==m]
    calls = Counter(c['name'] for r in group for c in r['trace'])
    embedded = sum(any(re.search(r'\bpython3?\b', c['args'].get('command','')) for c in r['trace']) for r in group)
    git_failures = sum('fatal: not a git repository' in c['text'] for r in group for c in r['trace'])
    print(m, dict(calls), 'runs mentioning python via bash:',embedded, 'failed Git calls:',git_failures)
for r in rows:
    if not r['pass'] or r['errors']: print('Inspect:',r['task'],r['rep'],r['mode'],'pass:',r['pass'],'tool errors:',r['errors'])
print('Total estimated USD:',round(sum(r['cost'] for r in rows),4))
if folder.name=='results' and (folder.parent/'git-control/rename.jsonl').exists():
    control = list(map(json.loads,(folder.parent/'git-control/rename.jsonl').read_text().splitlines()))
    if len(control)==6 and len(rows)==36:
        print('Sensitivity: replace rename with Git version')
        adjusted = [r for r in rows if r['task']!='rename'] + control
        for m in modes:
            sample = [r for r in adjusted if r['mode']==m]
            print(m, 'passes',sum(r['pass'] for r in sample), 'mean input',round(mean(r['input'] for r in sample)), 'total $',round(sum(r['cost'] for r in sample),4))
