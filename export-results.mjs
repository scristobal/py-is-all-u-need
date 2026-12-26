// Export only measurements and reproducibility metadata, never model output.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {fieldRows,fieldSchedule} from './field.mjs';

const rows=fieldRows();
assert.equal(rows.length,fieldSchedule().length,'Complete the field study before exporting');
const keys=['task','mode','rep','model','effort','git','before','after','tools','deps',
  'input','cached','output','cost','seconds','steps','calls','errors',
  'upstreamPass','preserved','redGreen','pass'];
const lines=rows.map(row=>{
  const metrics=Object.fromEntries(keys.map(key=>[key,row[key]]));
  if(row.mode==='python'){
    const {launcher,toolDescription,wheels,project}=row;
    metrics.launcher=launcher;
    metrics.toolDescription=toolDescription;
    metrics.wheels=wheels;
    metrics.project={venv:project.venv,lock:project.lock};
    metrics.usedSubprocess=row.trace.some(t=>t.args.code?.includes('subprocess'));
  }
  return JSON.stringify(metrics);
});
fs.mkdirSync('results',{recursive:true});
fs.writeFileSync('results/trials.jsonl',lines.join('\n')+'\n');
