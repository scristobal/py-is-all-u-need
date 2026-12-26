import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {checkout} from './issue.mjs';
import {interfaces,trialKey} from './matrix.mjs';
import {validSetup} from './uv-project.mjs';

export const fieldConfig={model:'gpt-6.3-astra',effort:'xhigh'};
export const fieldRoot='runs/field-astra-xhigh';
export const repetitions=3;
const pytest=['python','-m','pytest','-q','--tb=short'];
const reproduction='tests/test_reproduction.py';
const inputs=process.env.FIELD_INPUTS?JSON.parse(fs.readFileSync(process.env.FIELD_INPUTS,'utf8')):{};
// The only task-specific material the agent sees is the description and local test command.
export const scenarios=[
  {name:'sqlparse',label:'SQL statement splitting',pkg:'sqlparse',beforeCount:479,count:485,failures:3,other:', 2 xfailed, 1 xpassed',
   description:`A migration runner uses sqlparse.split to send one statement at a time. It breaks anonymous BEGIN ... END blocks at internal semicolons. For example, BEGIN SELECT 1; FOR r DO SELECT 2; END FOR; END; SELECT 3; should give two statements, not pieces of the loop. An IF with an inline SELECT CASE WHEN ... THEN ... ELSE ... END AS result; in its body also breaks splitting. Handle nesting, successive FOR ... LOOP ... END LOOP constructs and procedural CASE ... END CASE. Don't mistake FOR UPDATE or FOR SHARE in a query for a loop. Keep existing transaction behavior.`},
  {name:'click',label:'CLI option precedence',pkg:'src/click',beforeCount:1624,count:1630,failures:3,other:', 24 skipped, 30000 deselected, 1 xfailed',flags:['-W','ignore::pytest.PytestRemovedIn10Warning'],
   description:`An application uses an eager --debug/--no-debug callback with expose_value=False. It asks ctx.get_parameter_source(param.name) whether the user supplied a flag, so an omitted default won't overwrite APP_DEBUG. The callback now sees None instead of DEFAULT or COMMANDLINE. A custom ParamType.convert sees the same problem. Restore correct source reporting while values are being processed and after parsing. When several options share a destination, the final source must belong to the value that actually won, even in the presence of a default_map.`},
  {name:'jinja',label:'Template variable scope',pkg:'src/jinja2',beforeCount:907,count:908,failures:1,other:'',
   description:`A template receives a variable from the caller, reads it in a branch and then assigns a local value. It can fail with an undefined variable if every branch assigns it. For example, render this with user={'name': 'Ada'}, active=True, pending=False: {% if active %}{{ user.name }}{% set user = 'active' %}{% elif pending %}{% set user = 'waiting' %}{% else %}{% set user = 'away' %}{% endif %}:{{ user }}. It should produce Ada:active. Fix the general behavior while preserving scope rules, including in nested scopes. Don't suppress legitimate undefined-variable errors.`},
  {name:'packaging',label:'Version-range filtering',pkg:'src/packaging',beforeCount:63594,count:63603,failures:3,other:', 442 deselected',
   description:`A dependency resolver unions SpecifierSet('>=1,<2').to_range() with SpecifierSet('===1.5a1').to_range(). Filtering ['1.5a1', '1.5a01', '1.5a2', '1.6'] should keep '1.5a1' and '1.6' under the default policy, but loses the explicitly requested prerelease. Keep the exact spelling semantics of === and both union orders. Narrowing the result by intersection or subtraction must not lose the opt-in. Restoring a previously excluded version by union with an ordinary range must not create one. Explicit prereleases=True or False must still take precedence.`},
  {name:'markdown',label:'Nested Markdown emphasis',pkg:'markdown',beforeCount:1255,count:1258,failures:4,other:'',
   description:`The emphasis renderer pairs ambiguous delimiters incorrectly. When a delimiter run can both open and close, apply the rule of three to the original lengths: if the lengths sum to a multiple of three the pair is disallowed unless both lengths are multiples of three. For example a**a* should stay literal. Preserve text after nested spans that close together, as in __x **a *b _c_*** y *z* w__. A hard line break (two spaces and newline) next to a delimiter counts as whitespace. Preserve existing behavior elsewhere. Two expectations in the old advanced nesting test are obsolete: **a*bc** should produce <strong>a*bc</strong>, and *a**b***c**d***e**f* should end in <em>e</em>*f*. Leave the original tests untouched; the grading suite uses the corrected expectations.`}
].map(s=>{
  const command=s.name==='markdown'?['python','-m','unittest','discover','-s','tests','-q']:[...pytest,'tests',...(s.flags??[])];
  return {...s,...inputs[s.name],command,prompt:`Fix this bug in the checked-out project.\n\n${s.description}\n\nMake a focused production fix and write a new regression test using pytest in ${reproduction}. The test must exercise the reported behavior, fail on the original implementation and pass on your fix. Do not edit existing tests or test configuration. The checkout and test dependencies are ready, with no network. Run your test with python -m pytest -q ${reproduction} and check the project with ${command.join(' ')}. Do not commit or publish. Briefly explain the cause, changed files, and what you verified.`};
});

// A block contains the three interfaces on one checkout. Rotate order within
// each block and rotate projects between rounds to reduce ordering effects.
export function fieldSchedule(){
  const jobs=[];
  for(let rep=0;rep<repetitions;rep++)for(let k=0;k<scenarios.length;k++){
    const i=(k+rep)%scenarios.length;
    for(let j=0;j<interfaces.length;j++)jobs.push({task:scenarios[i].name,rep,git:true,mode:interfaces[(j+i+rep)%interfaces.length]});
  }
  return jobs;
}
export function fieldRows(root=fieldRoot){
  const file=root+'/trials.jsonl';
  if(!fs.existsSync(file))return [];
  const keys=new Set(fieldSchedule().map(trialKey));
  const rows=fs.readFileSync(file,'utf8').trim().split('\n').filter(Boolean).map(s=>JSON.parse(s));
  for(const r of rows){
    assert.ok(validSetup(r),'Unexpected Python+uv setup');
    const s=scenarios.find(x=>x.name===r.task);
    if(!keys.delete(trialKey(r))||!s||!r.git||r.model!==fieldConfig.model||r.effort!==fieldConfig.effort||
       (s.base&&(r.before!==s.before||r.after!==s.after||r.deps!==process.env.FIELD_DEPS))||
       typeof r.pass!=='boolean'||r.pass!==(r.upstreamPass&&r.redGreen&&r.preserved)||
       ![r.cost,r.seconds].every(n=>Number.isFinite(n)&&n>=0))throw Error('Invalid field checkpoint '+trialKey(r));
  }
  return rows;
}
const scratch=()=>fs.mkdtempSync('/tmp/field-check-');
const remove=p=>fs.rmSync(p,{recursive:true,force:true});
const end=r=>r.text.trim().slice(-1800);
function green(s,r,count=s.count){
  if(r.error)return false;
  if(s.name==='markdown')return r.text.includes(`Ran ${count} tests in `)&&r.text.trim().endsWith('OK (skipped=113)');
  return r.text.trim().split('\n').at(-1).startsWith(`${count} passed${s.other} in `);
}
function red(s,r){
  return r.error && (s.name==='markdown'?r.text.includes(`FAILED (failures=${s.failures}, skipped=113)`):r.text.includes(`${s.failures} failed, ${s.count-s.failures} passed${s.other} in `));
}
function verifyDirectory(dir,relative){
  for(const part of relative.split('/')){
    dir=path.join(dir,part);
    if(!fs.lstatSync(dir,{throwIfNoEntry:false})?.isDirectory())return false;
  }
  return true;
}
// Do not follow agent-created symlinks, import candidate code on the host,
// or copy generated bytecode, pytest configuration or candidate tests into the grader.
function packageCopy(dir,pkg,dest){
  if(!verifyDirectory(dir,pkg))return false;
  let bytes=0,files=0;
  function copy(src,to,depth){
    if(depth>32)return false;
    fs.mkdirSync(to,{recursive:true});
    for(const f of fs.readdirSync(src,{withFileTypes:true})){
      if(f.name==='__pycache__')continue;
      if(++files>3000)return false;
      const a=path.join(src,f.name),b=path.join(to,f.name);
      if(f.isDirectory()){if(!copy(a,b,depth+1))return false;}
      else if(f.isFile()){
        if((bytes+=fs.statSync(a).size)>16_000_000||f.name.endsWith('.pyc'))return false;
        fs.copyFileSync(a,b);
      }else return false;
    }
    return true;
  }
  remove(path.join(dest,pkg));
  return copy(path.join(dir,pkg),path.join(dest,pkg),0);
}
function originalsIntact(dir,source,relative='tests'){
  if(!verifyDirectory(dir,relative))return false;
  for(const f of fs.readdirSync(path.join(source,relative),{withFileTypes:true})){
    const key=path.join(relative,f.name);
    if(f.isDirectory()){if(!originalsIntact(dir,source,key))return false;}
    else {
      const file=path.join(dir,key),st=fs.lstatSync(file,{throwIfNoEntry:false});
      if(!st?.isFile()||st.size!==fs.statSync(path.join(source,key)).size||!fs.readFileSync(file).equals(fs.readFileSync(path.join(source,key))))return false;
    }
  }
  return true;
}
async function newTest(s,dir,run){
  const file=path.join(dir,reproduction);
  const st=verifyDirectory(dir,'tests')&&fs.lstatSync(file,{throwIfNoEntry:false});
  if(!st?.isFile()||st.size>128000)return {redGreen:false};
  const runOn=async patched=>{
    const tmp=scratch();
    try{
      checkout(tmp,s.base);
      if(patched&&!packageCopy(dir,s.pkg,tmp))return {error:true,text:'Invalid package'};
      fs.copyFileSync(file,path.join(tmp,reproduction));
      return await run(tmp,[...pytest,reproduction,...(s.flags??[])],undefined,128000);
    }finally{remove(tmp);}
  };
  const a=await runOn(false),b=await runOn(true);
  const fail=a.error && /^FAILED tests\/test_reproduction\.py::/m.test(a.text) && /\b[1-9]\d* failed\b/.test(a.text) && !/\b\d+ errors?\b/.test(a.text);
  const pass=!b.error && /^\d+ passed in /m.test(b.text);
  return {redGreen:fail&&pass,testBefore:end(a),testAfter:end(b)};
}
async function trusted(s,source,run){
  const dir=scratch();
  try{
    checkout(dir,s.fixed);
    if(!packageCopy(source,s.pkg,dir))return {error:true,text:'Invalid package tree'};
    return await run(dir,s.command,undefined,512000);
  }finally{remove(dir);}
}
export async function gradeField(s,dir,run){
  const patch=await run(dir,['bash','-c','git add -N -- . && git diff --no-ext-diff --no-color HEAD'],undefined,160000);
  const preserved=originalsIntact(dir,s.base);
  const result=await trusted(s,dir,run);
  const upstreamPass=green(s,result);
  const evidence=await newTest(s,dir,run);
  return {before:s.before,after:s.after,deps:process.env.FIELD_DEPS,patch:patch.text,upstream:end(result),upstreamPass,preserved,...evidence,pass:upstreamPass&&evidence.redGreen&&preserved};
}
export async function checkField(run){
  for(const s of scenarios){
    const dir=scratch();
    try{
      checkout(dir,s.base);
      const probe=await run(dir,['bash','-ec',`test ! -e '${s.fixed}'; test ! -e '${s.base}'; test ! -e /home; test -z "$FIELD_INPUTS"; python -c 'import pytest; print(pytest.__version__)'`]);
      assert.ok(!probe.error,probe.text);
      const [old,broken,fixed]=await Promise.all([run(dir,s.command,undefined,512000),trusted(s,s.base,run),trusted(s,s.fixed,run)]);
      console.log(s.name,'original:',end(old).split('\n').slice(-3).join(' '),'\nregression:',end(broken).split('\n').slice(-5).join(' '),'\nfixed:',end(fixed).split('\n').slice(-3).join(' '));
      assert.ok(green(s,old,s.beforeCount),end(old));
      assert.ok(red(s,broken),end(broken));
      assert.ok(green(s,fixed),end(fixed));
      if(s.name==='jinja'){
        fs.writeFileSync(path.join(dir,reproduction),`from jinja2 import Template
def test_scope():
    t = Template('{% if yes %}{{ x.a }}{% set x=1 %}{% elif no %}{% set x=2 %}{% else %}{% set x=3 %}{% endif %}')
    assert t.render(yes=True, x={'a':'start'}) == 'start'
`);
        assert.equal((await gradeField(s,dir,run)).pass,false);
        assert.ok(packageCopy(s.fixed,s.pkg,dir));
        const graded=await gradeField(s,dir,run);
        assert.ok(graded.pass,JSON.stringify(graded));
        fs.writeFileSync(path.join(dir,reproduction),'def test_empty(): assert True\n');
        assert.equal((await newTest(s,dir,run)).redGreen,false);
      }
    }finally{remove(dir);}
  }
}
