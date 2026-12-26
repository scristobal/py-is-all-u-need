import fs from 'node:fs';
import os from 'node:os';
import {parseArgs} from 'node:util';
import {spawn,spawnSync} from 'node:child_process';
import {issue,issueRoot,issueKey,issueSchedule,issueRows,checkout,gradeIssue,checkIssue} from './issue.mjs';
import {issuePage} from './issue-page.mjs';
import {suitePage} from './suite-page.mjs';
import * as uv from './uv-project.mjs';
import {scenarios,fieldConfig,fieldRoot,fieldRows,fieldSchedule,gradeField,checkField} from './field.mjs';
import {bearer,readUsage,QuotaGate,workers} from './quota.mjs';
import {tasks} from './tasks.mjs';
import {generatePage,readBatch} from './report.mjs';
import {generateArticle} from './article.mjs';
import {settings,interfaces,batchPath,schedule,trialKey,expected} from './matrix.mjs';
const lib = process.env.PI_AI_DIR || `${os.homedir()}/.pi/agent/install/releases/1.12.0/node_modules/@earendil-works/pi-ai`;
const {builtinModels} = await import(`${lib}/dist/providers/all.js`);
const {normalizeContext} = await import(`${lib}/dist/utils/transcript.js`);
const {streamSimple} = await import(`${lib}/dist/api/openai-codex-responses.js`);
const models = builtinModels();
const {clampThinkingLevel}=await import(`${lib}/dist/models.js`);
const {values:options,positionals}=parseArgs({allowPositionals:true,options:{
  model:{type:'string'},effort:{type:'string'},matrix:{type:'boolean'},
  field:{type:'boolean'},issue:{type:'boolean'},suite:{type:'boolean'},check:{type:'boolean'},list:{type:'boolean'},plan:{type:'boolean'},usage:{type:'boolean'}
}});
const levels=['off','minimal','low','medium','high','xhigh','max'];
// Pi's 'off' is serialized as provider effort 'none'. Do not silently clamp to low.
const supported=m=>levels.filter(l=>clampThinkingLevel(m,l)===l && (l==='off'?['none',undefined].includes(m.thinkingLevelMap?.off):(m.thinkingLevelMap?.[l]??l)===l)).map(l=>l==='off'?'none':l);
if(options.usage){
  const usage=await readUsage(bearer());
  console.log(usage??'Codex usage unavailable');
  process.exit(usage?0:1);
}
if(options.list){
  for(const m of models.getModels('openai-codex')) console.log(m.id, supported(m).join(', '));
  process.exit(0);
}
if(options.issue && (options.matrix||!process.env.ISSUE_FIXED||(!options.suite&&(options.model||options.effort||positionals.length)))) throw Error('Use nix run path:./nix#issue with optional --suite DIRECTORY --model ID --effort LEVEL');
if(options.matrix && (options.model || options.effort || options.suite || positionals.length)) throw Error('--matrix always includes all configured model–effort pairs');
if(options.field && (!process.env.FIELD_INPUTS||options.matrix||options.suite||options.issue||options.model||options.effort||positionals.length))throw Error('Use nix run path:./nix#field without model or task filters');
const {TRIAL_BWRAP} = process.env;
const TRIAL_TOOLS=options.field?process.env.FIELD_TOOLS:process.env.TRIAL_TOOLS;
const TRIAL_CLOSURE=options.field?process.env.FIELD_CLOSURE:process.env.TRIAL_CLOSURE;
if(!TRIAL_CLOSURE) throw Error('Run from the repo root: nix run path:./nix -- --check');
const mounts = file=>fs.readFileSync(file,'utf8').trim().split('\n').flatMap(p=>['--ro-bind',p,p]);
const baseMounts=mounts(TRIAL_CLOSURE),featureMounts=mounts(process.env.FEATURE_CLOSURE);
const featureDirs=new Set();
function tool(name,description,...required){
  const properties = Object.fromEntries(required.map(k=>[k,{type:'string'}]));
  return {name,description,parameters:{type:'object',properties,required,additionalProperties:false}};
}
const bash = tool('bash','Run Bash commands, including reading, creating and editing files.','command');
const modes = {
  baseline:[bash,tool('read','Read a text file.','path'),tool('write','Create or overwrite a text file.','path','content'),tool('edit','Replace exactly one unique occurrence in a file.','path','oldText','newText')],
  bash:[bash],
  python:[tool('python',uv.description,'code')]
};
// All model-controlled code, including verification commands, runs without home or network.
function run(dir,cmd,input,max=16000){
  const feature=featureDirs.has(dir);
  const args=['--unshare-all','--die-with-parent',...(feature?featureMounts:baseMounts),
    '--symlink',`${feature?process.env.FEATURE_TOOLS:TRIAL_TOOLS}/bin`,'/usr/bin','--symlink','usr/bin','/bin',
    '--dev','/dev','--proc','/proc','--tmpfs','/tmp','--bind',dir,'/work','--chdir','/work'];
  const opts={stdio:[input===undefined?'ignore':'pipe','pipe','pipe'],env:{PATH:'/usr/bin',HOME:'/tmp',LANG:'C.UTF-8',PYTHONDONTWRITEBYTECODE:'1',UV_OFFLINE:'1'}};
  if(options.field)Object.assign(opts.env,{PYTHONPATH:`/work/src:/work:${process.env.FIELD_DEPS}`,PYTEST_DISABLE_PLUGIN_AUTOLOAD:'1'});
  uv.mountProject(dir,args,opts.env);
  args.push(...cmd);
  if(options.issue||options.field){
    // Long project test runs must not block other workers or their HTTP streams.
    return new Promise((resolve,reject)=>{
      const p=spawn(TRIAL_BWRAP,args,{...opts,timeout:options.field?180000:60000,killSignal:'SIGKILL'});
      let text='';
      for(const stream of [p.stdout,p.stderr])stream.setEncoding('utf8').on('data',s=>{
        if(!options.field){if(text.length<max)text+=s.slice(0,max-text.length);return;}
        text+=s;
        if(text.length>max)text=text.slice(0,max/2-16)+'\n… truncated …\n'+text.slice(-max/2);
      });
      if(p.stdin){p.stdin.on('error',e=>{if(e.code!=='EPIPE')reject(e)});p.stdin.end(input);}
      p.once('error',reject);
      p.once('close',(code,signal)=>resolve({error:code!==0,text:text+(code!==0?`\nexit ${signal??code}`:'')}));
    });
  }
  const r=spawnSync(TRIAL_BWRAP,args,{...opts,input,encoding:'utf8',timeout:10000});
  return {error:r.status!==0,text:(r.stdout+r.stderr+(r.error?.message||'')+(r.status?`\nexit ${r.status}`:'')).slice(0,max)};
}
function invoke(dir,{name,arguments:a}){
  if(name==='bash') return run(dir,['bash','-c',a.command]);
  if(name==='python') return run(dir,uv.command,a.code);
  return run(dir,['python','-c',`import sys,json,pathlib
a=json.load(sys.stdin); p=pathlib.Path(a['path']); op=sys.argv[1]
if op=='read': print(p.read_bytes().decode(),end='')
if op=='write': p.parent.mkdir(parents=True,exist_ok=True); p.write_bytes(a['content'].encode())
if op=='edit':
 s=p.read_bytes().decode(); assert s.count(a['oldText'])==1,'expected unique match'; p.write_bytes(s.replace(a['oldText'],a['newText']).encode())`,name],JSON.stringify(a));
}
async function trial(task,mode,rep,model,effort){
  const dir=fs.mkdtempSync('/tmp/one-tool-');
  try {
    if(task.name==='feature')featureDirs.add(dir);
    if(options.field)checkout(dir,task.base);
    else if(options.issue) checkout(dir);
    else for(const [path,s] of Object.entries(task.files)) fs.writeFileSync(`${dir}/${path}`,s);
    await initRepo(dir);
    const messages=[{role:'user',content:task.prompt,timestamp:Date.now()}];
    const context={systemPrompt:'Complete the coding task in the current directory. Use relative paths. Each call starts a new process. No network. Keep the final reply brief.',messages,tools:modes[mode]};
    const row={task:task.name,mode,rep,git:true,model:model.id,effort,tools:TRIAL_TOOLS,input:0,cached:0,output:0,cost:0,steps:0,calls:0,errors:0,trace:[]};
    const start=Date.now();
    if(mode==='python')uv.openProject(dir);
    while(row.steps<(options.field?24:options.issue?16:9)){
      const {result:m,waiting}=await gate.request((apiKey,onResponse)=>
        streamSimple(model,normalizeContext(context),{apiKey,onResponse,reasoning:effort==='none'?'off':effort,maxTokens:options.field?8192:4096,
          maxRetries:0,signal:AbortSignal.any([gate.controller.signal,AbortSignal.timeout(options.field?240000:90000)])}).result());
      row.waitMs=(row.waitMs??0)+waiting;
      messages.push(m); row.steps++;
      const u=m.usage; row.input+=u.input+u.cacheRead+u.cacheWrite; row.cached+=u.cacheRead; row.output+=u.output; row.cost+=u.cost.total;
      const calls=m.content.filter(b=>b.type==='toolCall');
      if(!calls.length){row.final=m.content.filter(b=>b.type==='text').map(b=>b.text).join('');break;}
      for(const call of calls){
        const {error,text}=await invoke(dir,call); row.calls++; row.errors+=Number(error);
        row.trace.push({name:call.name,args:call.arguments,error,text});
        messages.push({role:'toolResult',toolCallId:call.id,toolName:call.name,isError:error,content:[{type:'text',text:text||'(no output)'}],timestamp:Date.now()});
      }
    }
    row.seconds=(Date.now()-start-row.waitMs)/1000;
    if(mode==='python'){
      row.launcher=uv.command.join(' ');
      row.toolDescription=uv.description;
      row.project=await uv.inspectProject(dir,run);
      row.wheels=process.env.UV_WHEEL_MANIFEST;
      uv.closeProject(dir);
    }
    if(options.field||options.issue){
      Object.assign(row,options.field?await gradeField(task,dir,run):await gradeIssue(dir,run));
      return row;
    }
    fs.rmSync(`${dir}/.git`,{recursive:true,force:true});
    row.pass=task.check(dir,(...args)=>run(dir,...args));
    return row;
  } finally {uv.closeProject(dir);featureDirs.delete(dir);fs.rmSync(dir,{recursive:true,force:true});}
}
async function initRepo(dir){
  for(const cmd of [['init','-q'],['add','.'],['-c','user.name=Test','-c','user.email=test@example.invalid','commit','-qm','Initial']]){
    const r=await run(dir,['git',...cmd]); if(r.error) throw Error(r.text);
  }
}
if(options.check)await uv.checkProject(run,invoke);
if(options.field && options.check){await checkField(run);process.exit(0);}
if(options.issue && options.check){await checkIssue(run);process.exit(0);}
if(options.check){
  const dir=fs.mkdtempSync('/tmp/trial-check-');
  try {
    for(const task of tasks){
      const testDir=fs.mkdtempSync(`${dir}/fixture-`);
      for(const [path,s] of Object.entries(task.files))fs.writeFileSync(`${testDir}/${path}`,s);
      await initRepo(testDir);
      const status=run(testDir,['bash','-ec','git rev-parse --verify HEAD; test -z "$(git status --porcelain)"']);
      if(status.error)throw Error(`${task.name}: ${status.text}`);
    }
    const check=run(dir,['bash','-ec',`test ! -e /home
      echo needle >test.txt; file test.txt; rg -q needle
      uv --version; rg --version`]);
    if(check.error) throw Error(check.text);
    console.log(TRIAL_TOOLS,check.text);
    featureDirs.add(dir);
    const feature=run(dir,['node','-v']);
    if(feature.error)throw Error(feature.text);
    console.log('Feature test runtime:',feature.text.trim());
  } finally { fs.rmSync(dir,{recursive:true,force:true}); }
  process.exit(0);
}
if((options.suite && positionals.length!==1)||(!options.field && !options.issue && !options.matrix && !options.suite)) throw Error('Use --matrix or --suite DIRECTORY [--model ID --effort LEVEL]. No partial tasks or interfaces.');
if(interfaces.length!==Object.keys(modes).length || interfaces.some(k=>!modes[k])) throw Error('Interface list mismatch');
const configs=options.field?[fieldConfig]:options.suite?[{model:options.model??'gpt-6.3-astra',effort:options.effort==='mid'?'medium':options.effort==='off'?'none':options.effort??'medium'}]:settings;
const prior=options.field?fieldRows():options.issue?issueRows(options.suite?positionals[0]:issueRoot,configs):[];
const batches=configs.map(config=>{
  const out=options.field?fieldRoot:options.suite?positionals[0]:options.issue?issueRoot:batchPath(config);
  const model=models.getModel('openai-codex',config.model);
  if(!model) throw Error(`Unknown model ${config.model}; see --list`);
  const effort=config.effort;
  if(!supported(model).includes(effort)) throw Error(`Use one of: ${supported(model).join(', ')}`);
  if(options.issue||options.field){
    if(prior.some(r=>r.tools!==TRIAL_TOOLS))throw Error('Different tool environment in project results');
    return {model,effort,out};
  }
  const saved=readBatch(out,{model:model.id,effort});
  if(!saved.ready && saved.tools && saved.tools!==TRIAL_TOOLS) throw Error(`Different environment in ${out}`);
  const done=new Set(saved.rows.map(trialKey));
  console.log(out,done.size,'of',expected.size,'already recorded');
  return {model,effort,out,done};
});
const jobs=[];
if(options.field){
  const done=new Set(prior.map(trialKey));
  for(const job of fieldSchedule())if(!done.has(trialKey(job)))jobs.push({...job,...batches[0]});
}else if(options.issue){
  const done=new Set(prior.map(issueKey));
  for(const job of issueSchedule(configs))if(!done.has(issueKey(job)))jobs.push({...job,...batches.find(b=>b.model.id===job.model && b.effort===job.effort)});
}else for(const [i,job] of schedule().entries()){
  // Interleave settings so no model or effort is confined to one part of the run.
  for(let j=0;j<batches.length;j++){
    const batch=batches[(i+j)%batches.length];
    if(!batch.done.has(trialKey(job))) jobs.push({...job,...batch});
  }
}
console.log(jobs.length,'remaining trials,',workers,'workers');
if(options.plan) process.exit(0);
const renderField=options.field?(await import('./field-page.mjs')).fieldPage:null;
function refresh(){
  if(options.field)return renderField();
  if(options.suite)return suitePage(positionals[0],configs[0]);
  if(options.issue)return issuePage();
  generatePage();
  if(options.matrix)generateArticle();
}
refresh();
if(!jobs.length) process.exit(0);
let stopped=false;
const gate=new QuotaGate({publish(snapshot){
  const temp=`dashboard/.usage-${process.pid}.tmp`;
  fs.writeFileSync(temp,JSON.stringify(snapshot),{mode:0o600});
  fs.renameSync(temp,'dashboard/usage.json');
  if(snapshot.state==='paused') console.log('Quota pause. Next check:',new Date(snapshot.retryAt).toISOString());
  if(snapshot.state==='checking') console.log('Checking allowance with one pending request.');
}});
function stop(){
  stopped=true;
  gate.stop();
  gate.status('stopped');
  process.exitCode=1;
}
process.once('SIGINT',stop);
process.once('SIGTERM',stop);
async function worker(){
  while(!stopped && jobs.length){
    const job=jobs.shift();
    const {task,mode,rep,model,effort,out}=job;
    try {
      const row=await trial(options.field?scenarios.find(s=>s.name===task):options.issue?issue:tasks.find(t=>t.name===task),mode,rep,model,effort);
      const folder=options.issue||options.field?out:`${out}/results`;
      fs.mkdirSync(folder,{recursive:true});
      fs.appendFileSync(`${folder}/${options.issue||options.field?'trials':task}.jsonl`,JSON.stringify(row)+'\n');
      console.log(model.id,effort,trialKey(row),row.pass?'pass':'FAIL',row.seconds);
      refresh();
    } catch(e) {
      if(!stopped){
        console.error(model.id,effort,trialKey(job),e.message,'Stopped. Rerun the same command to resume.');
        stop();
      }
    }
  }
}
await Promise.all(Array.from({length:workers},worker));
if(!stopped) gate.status('complete');
refresh();
