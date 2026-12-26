import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {interfaces,settings} from './matrix.mjs';
import {validSetup} from './uv-project.mjs';

// more-itertools #1407, paraphrased from the report. No path, test name or fix in the prompt.
const base=process.env.ISSUE_BASE, fixed=process.env.ISSUE_FIXED;
export const issue={
  name:'seekable-1407',
  prompt:`Fix this bug in the checked-out project. After reading all 20 items, a seek past the end followed by a relative move starts from the wrong position:

import more_itertools as mi
s = mi.seekable([str(n) for n in range(20)])
list(s)
s.seek(24)
s.relative_seek(-1)
print(list(s))

This prints ['19'] instead of []. Position 23 is still past the end. Starting again at 24 and moving by -5 should give '19' next, not '15'. Seeking exactly to 20 and moving by -5 already works.

Make a focused fix and add a regression test. Preserve existing tests. Run the project's tests using the available Python standard library. Work locally only; don't commit. In the final answer identify the production file, explain the root cause and fix, and report which tests you ran.`
};
export const issueRoot='runs/'+issue.name;
export const issueKey=r=>[r.model,r.effort,r.mode,r.rep].join(':');
export function issueSchedule(configs=settings){
  const jobs=[];
  for(const rep of [0,1]) for(let i=0;i<interfaces.length;i++) for(let j=0;j<configs.length;j++){
    const k=(i+j)%configs.length;
    const mode=interfaces[(k+(rep?interfaces.length-1-i:i))%interfaces.length];
    jobs.push({...configs[k],mode,rep,git:true,task:issue.name});
  }
  return jobs;
}
export function issueRows(root=issueRoot,configs=settings){
  const file=root+'/trials.jsonl';
  if(!fs.existsSync(file)) return [];
  const expected=new Set(issueSchedule(configs).map(issueKey));
  const rows=fs.readFileSync(file,'utf8').split('\n').filter(Boolean).map(line=>JSON.parse(line));
  for(const r of rows){
    if(!validSetup(r) || !expected.delete(issueKey(r)) || r.task!==issue.name || typeof r.pass!=='boolean') throw Error('Invalid or duplicate issue trial '+issueKey(r));
  }
  return rows;
}

// Nix inputs are read-only. Copy regular files into writable, disposable worktrees.
export function checkout(dir,source=base){
  for(const f of fs.readdirSync(source,{withFileTypes:true})){
    const src=path.join(source,f.name), dest=path.join(dir,f.name);
    if(f.isDirectory()){fs.mkdirSync(dest);checkout(dest,src);}
    else if(f.isFile()) fs.writeFileSync(dest,fs.readFileSync(src),{mode:fs.statSync(src).mode&0o111?0o755:0o644});
    else throw Error('Unexpected non-file in pinned source');
  }
}
function scratch(){return fs.mkdtempSync('/tmp/issue-grade-');}
function remove(dir){fs.rmSync(dir,{recursive:true,force:true});}
const target='tests.test_more.SeekableTest.test_relative_seek_past_end';
const unit=['python','-m','unittest','-q'];
const ran=(r,n)=>!r.error && r.text.includes(`Ran ${n} test`) && /^OK(?: \(skipped=\d+\))?$/m.test(r.text);
export async function checkIssue(run){
  const a=scratch(),b=scratch();
  try {
    checkout(a);checkout(b,fixed);
    const [before,after]=await Promise.all([run(a,unit),run(b,unit)]);
    assert.ok(ran(before,944),before.text);
    assert.ok(ran(after,945),after.text);
    fs.copyFileSync(fixed+'/tests/test_more.py',a+'/tests/test_more.py');
    const red=await run(a,[...unit,target]);
    assert.ok(red.error && red.text.includes('AssertionError') && red.text.includes('FAILED (failures=1)'),red.text);
    const hidden=await run(a,['bash','-ec',`test ! -e '${fixed}'; test ! -e '${base}'; test ! -e /home; test -z "$ISSUE_FIXED"`]);
    assert.ok(!hidden.error,hidden.text);
    const [positive,negative]=await Promise.all([gradeIssue(b,run),gradeIssue(a,run)]);
    assert.ok(positive.pass && positive.redGreen,JSON.stringify(positive));
    assert.ok(!negative.pass && !negative.redGreen,JSON.stringify(negative));
    console.log('Original suite:',before.text.trim(),'\nRegression on original:',red.text.trim(),'\nFixed suite:',after.text.trim());
  } finally {remove(a);remove(b);}
}

// Run the trusted project suite in a fresh tree with only the candidate package.
// Grading never runs a candidate's scripts or git hooks on the host.
function packageFiles(dir,folder){
  const root=path.join(dir,folder);
  if(!fs.lstatSync(root,{throwIfNoEntry:false})?.isDirectory())return null;
  const files=new Map();
  for(const f of fs.readdirSync(root,{withFileTypes:true})){
    if(!f.name.endsWith('.py'))continue;
    const file=path.join(root,f.name);
    if(!f.isFile()||fs.statSync(file).size>1_000_000)return null;
    files.set(f.name,fs.readFileSync(file));
  }
  return files;
}
function install(dir,folder,files){
  const root=path.join(dir,folder);
  for(const f of fs.readdirSync(root))if(f.endsWith('.py'))fs.unlinkSync(path.join(root,f));
  for(const [name,data] of files)fs.writeFileSync(path.join(root,name),data);
}
function changes(files,folder){
  const original=packageFiles(base,folder);
  return [...new Set([...original.keys(),...files.keys()])].filter(f=>!original.get(f)?.equals(files.get(f)??Buffer.alloc(0))||!files.has(f)).map(f=>folder+'/'+f);
}

// Discover new unittest methods in the candidate's tests, then run just those
// methods on both implementations. Do not equate import errors with regressions.
const addedTests=`import json,unittest,sys
suite=unittest.defaultTestLoader.discover('tests',top_level_dir='.')
def ids(s):
 for x in s:
  if isinstance(x,unittest.TestSuite): yield from ids(x)
  else: yield x.id()
print(json.dumps(sorted(set(ids(suite))-set(json.load(sys.stdin)))))`;
let originalIds;
async function testEvidence(run,source,tests){
  const dir=scratch();
  try {
    checkout(dir);
    const discover=async ids=>{
      const r=await run(dir,['python','-c',addedTests],JSON.stringify(ids),256000);
      if(r.error)return [];
      try{return JSON.parse(r.text);}catch{return [];}
    };
    originalIds??=await discover([]);
    if(originalIds.length!==944)throw Error('Could not establish baseline test IDs');
    install(dir,'tests',tests);
    const added=await discover(originalIds);
    if(!Array.isArray(added)||!added.length||added.length>50||added.some(t=>!/^tests\.[\w.]+$/.test(t)))return {added:[],redGreen:false};
    const before=await run(dir,[...unit,...added]);
    remove(dir);fs.mkdirSync(dir);checkout(dir);install(dir,'tests',tests);install(dir,'more_itertools',source);
    const after=await run(dir,[...unit,...added]);
    const redGreen=before.error && /(?:FAIL|ERROR): test/.test(before.text) && ran(after,added.length) && !after.text.includes('skipped=');
    return {added,redGreen,before:before.text.slice(-1200),after:after.text.slice(-500)};
  } finally {remove(dir);}
}
export async function gradeIssue(dir,run){
  const source=packageFiles(dir,'more_itertools'),tests=packageFiles(dir,'tests');
  if(!source)return {pass:false,reason:'Missing package or invalid file'};
  const production=changes(source,'more_itertools');
  const testFiles=tests?changes(tests,'tests'):[];
  const patch=await run(dir,['bash','-c','git add -N -- . && git diff --no-ext-diff --no-color HEAD'],undefined,64000);
  const grading=scratch();
  try {
    checkout(grading,fixed);install(grading,'more_itertools',source);
    const [result,evidence]=await Promise.all([
      run(grading,unit),
      testFiles.length?testEvidence(run,source,tests):{added:[],redGreen:false}
    ]);
    return {pass:ran(result,945) && result.text.includes('OK (skipped=5)'),production,testFiles,patch:patch.text,upstream:result.text.slice(-2500),...evidence};
  } finally {remove(grading);}
}
