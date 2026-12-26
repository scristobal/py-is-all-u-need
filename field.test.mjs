import test from 'node:test';
import assert from 'node:assert/strict';
import {fieldConfig,fieldSchedule,repetitions,scenarios} from './field.mjs';
import {matchedWins} from './field-page.mjs';
import {interfaces,trialKey} from './matrix.mjs';

test('all projects get three matched, order-balanced rounds with Astra xhigh',()=>{
  assert.deepEqual(fieldConfig,{model:'gpt-6.3-astra',effort:'xhigh'});
  const jobs=fieldSchedule();
  assert.equal(jobs.length,45);
  assert.equal(new Set(jobs.map(trialKey)).size,45);
  assert.ok(jobs.every(r=>r.git));
  for(const s of scenarios){
    const group=jobs.filter(j=>j.task===s.name);
    for(let i=0;i<repetitions;i++){
      const modes=group.filter(r=>r.rep===i).map(r=>r.mode);
      assert.deepEqual(modes.sort(),[...interfaces].sort());
      assert.equal(new Set(group.filter((_,k)=>k%3===i).map(r=>r.mode)).size,3);
    }
  }
});

test('matched timing never compares different projects, rounds or failed fixes',()=>{
  const rows=fieldSchedule().map(r=>({...r,pass:true}));
  assert.equal(matchedWins(rows).length,45);
  rows[0].pass=false;
  assert.equal(matchedWins(rows).length,42);
  const subset=rows.slice(4).reverse();
  assert.equal(matchedWins(subset).length,39);
  assert.deepEqual(matchedWins([rows[1],rows[2],rows[3]]),[]);
  assert.deepEqual(matchedWins([rows[1],rows[2],rows[2]]),[]);
});

test('no pinned revision, source path or upstream test name in task prompts',()=>{
  for(const s of scenarios){
    assert.ok(!s.prompt.includes(s.pkg+'/'));
    assert.doesNotMatch(s.prompt,/\b[a-f0-9]{40}\b|github\.com|tests\/test_(?!reproduction\.py)/);
    assert.match(s.prompt,/tests\/test_reproduction\.py/);
  }
});
