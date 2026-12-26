import test from 'node:test';
import assert from 'node:assert/strict';
import {command,description,validSetup,mountProject} from './uv-project.mjs';

test('Python+uv checkpoints identify the private project and exact model-facing description',()=>{
  const row={mode:'python',launcher:command.join(' '),toolDescription:description,project:{venv:true,lock:true},wheels:process.env.UV_WHEEL_MANIFEST??'manifest'};
  assert.equal(row.launcher,'uv run --project /agent python -');
  assert.equal(description,'Run Python+uv, including reading, creating and editing files and running subprocesses.');
  assert.ok(validSetup(row));
  for(const key of ['project','wheels','launcher','toolDescription'])assert.ok(!validSetup({...row,[key]:undefined}));
  assert.ok(!validSetup({...row,toolDescription:'different'}));
  assert.ok(!validSetup({...row,launcher:'different'}));
});

test('controls and grading do not require or mount a private project',()=>{
  for(const mode of ['bash','baseline'])assert.ok(validSetup({mode}));
  const args=[],env={PYTHONPATH:'/work/src'};
  mountProject('/unregistered',args,env);
  assert.deepEqual(args,[]);
  assert.deepEqual(env,{PYTHONPATH:'/work/src'});
});
