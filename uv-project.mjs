import fs from 'node:fs';
import assert from 'node:assert/strict';

export const description='Run Python+uv, including reading, creating and editing files and running subprocesses.';
export const command=['uv','run','--project','/agent','python','-'];
const wheels=process.env.UV_WHEEL_MANIFEST?JSON.parse(fs.readFileSync(process.env.UV_WHEEL_MANIFEST,'utf8')):{};
const projects=new Map();
const config='[project]\nname = "agent"\nversion = "0.1.0"\nrequires-python = ">=3.14"\ndependencies = []\n';

export function openProject(dir){
  assert.ok(Object.keys(wheels).length,'Missing offline wheel manifest');
  const root=fs.mkdtempSync('/tmp/agent-project-');
  projects.set(dir,root);
  fs.writeFileSync(root+'/pyproject.toml',config);
  fs.mkdirSync(root+'/tools');
}
export function closeProject(dir){
  const root=projects.get(dir);
  if(root)fs.rmSync(root,{recursive:true,force:true});
  projects.delete(dir);
}
export function mountProject(dir,args,env){
  if(!projects.has(dir))return;
  args.push('--bind',projects.get(dir),'/agent');
  for(const [name,file] of Object.entries(wheels))args.push('--ro-bind',file,`/wheels/${name}`);
  Object.assign(env,{UV_NO_INDEX:'1',UV_FIND_LINKS:'/wheels',UV_CACHE_DIR:'/agent/.cache',UV_PYTHON_DOWNLOADS:'never',PYTHONPATH:(env.PYTHONPATH??'/work')+':/agent'});
}
// Inspect model-written files in the sandbox, not via host paths.
export async function inspectProject(dir,run){
  const r=await run(dir,['python','-I','-c',`from pathlib import Path
import tomllib,json
p=Path('/agent')
print(json.dumps(dict(dependencies=tomllib.loads((p/'pyproject.toml').read_text())['project']['dependencies'],lock=(p/'uv.lock').exists(),venv=(p/'.venv/bin/python').exists(),helpers=[str(x.relative_to(p)) for x in (p/'tools').rglob('*') if x.is_file()])))`]);
  try{return JSON.parse(r.text)}catch{return {inspectionFailed:true}}
}
export function validSetup(r){
  if(r.mode!=='python')return true;
  return r.launcher===command.join(' ')&&r.toolDescription===description&&!!r.project&&!!r.wheels&&
    (!process.env.UV_WHEEL_MANIFEST||r.wheels===process.env.UV_WHEEL_MANIFEST);
}
export async function checkProject(run,invoke){
  const dir=fs.mkdtempSync('/tmp/uv-check-');
  const script=async code=>{
    const r=await invoke(dir,{name:'python',arguments:{code}});
    assert.ok(!r.error,r.text);
  };
  try{
    fs.writeFileSync(dir+'/pyproject.toml','[project]\nname="fixture"\nversion="1"\n');
    fs.writeFileSync(dir+'/uv.lock','fixture');
    openProject(dir);
    await script(`import sys, pathlib, os, subprocess
assert sys.prefix=='/agent/.venv' and os.getcwd()=='/work'
pathlib.Path('/agent/tools/demo.py').write_text('answer = 42')
subprocess.run(['uv','add','--project','/agent','libcst','asttokens'],check=True)`);
    await script(`from tools.demo import answer
import libcst,asttokens
assert answer==42 and libcst.parse_module('x=1').code=='x=1'
assert 'subprocess' not in globals()`);
    const info=await inspectProject(dir,run);
    assert.ok(info.lock&&info.venv&&info.dependencies.length===2,JSON.stringify(info));
    closeProject(dir);
    const isolated=await run(dir,['bash','-ec',`test ! -e /agent; test ! -e /wheels; test ! -e .venv; test "$(cat uv.lock)" = fixture; grep -q '^name="fixture"' pyproject.toml`]);
    assert.ok(!isolated.error,isolated.text);
    console.log('Private project, offline dependencies, helper reuse and isolated grading verified.');
  }finally{closeProject(dir);fs.rmSync(dir,{recursive:true,force:true});}
}
