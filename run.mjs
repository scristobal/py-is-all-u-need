import fs from 'node:fs';
import os from 'node:os';
import {execFileSync, spawnSync} from 'node:child_process';
import {tasks} from './tasks.mjs';
const lib = process.env.PI_AI_DIR || `${os.homedir()}/.pi/agent/install/releases/1.12.0/node_modules/@earendil-works/pi-ai`;
const {builtinModels} = await import(`${lib}/dist/providers/all.js`);
const {normalizeContext} = await import(`${lib}/dist/utils/transcript.js`);
const {streamSimple} = await import(`${lib}/dist/api/openai-codex-responses.js`);
const models = builtinModels();
const model = models.getModel('openai-codex','gpt-6.3-astra');
const apiKey = execFileSync('pi',['auth','print-bearer-token','--provider',model.provider],{encoding:'utf8'}).trim();
function tool(name,description,...required){
  const properties = Object.fromEntries(required.map(k=>[k,{type:'string'}]));
  return {name,description,parameters:{type:'object',properties,required,additionalProperties:false}};
}
const bash = tool('bash','Run Bash commands, including reading, creating and editing files.','command');
const modes = {
  baseline:[bash,tool('read','Read a text file.','path'),tool('write','Create or overwrite a text file.','path','content'),tool('edit','Replace exactly one unique occurrence in a file.','path','oldText','newText')],
  bash:[bash], python:[tool('python','Run Python via uv, including reading, creating and editing files and running subprocesses.','code')]
};
// All model-controlled code, including verification commands, runs without home or network.
function run(dir,cmd,input=''){
  const r=spawnSync('bwrap',['--unshare-all','--die-with-parent','--ro-bind','/usr','/usr','--symlink','usr/bin','/bin','--symlink','usr/lib','/lib','--symlink','usr/lib64','/lib64','--dev','/dev','--proc','/proc','--tmpfs','/tmp','--bind',dir,'/work','--chdir','/work',...cmd],{input,encoding:'utf8',timeout:10000,env:{PATH:'/usr/bin',HOME:'/tmp',LANG:'C.UTF-8',PYTHONDONTWRITEBYTECODE:'1',UV_OFFLINE:'1'}});
  return {error:r.status!==0,text:(r.stdout+r.stderr+(r.error?.message||'')+(r.status?`\nexit ${r.status}`:'')).slice(0,16000)};
}
function invoke(dir,{name,arguments:a}){
  if(name==='bash') return run(dir,['bash','-c',a.command]);
  if(name==='python') return run(dir,['uv','run','--no-project','--script','-'],a.code);
  return run(dir,['python','-c',`import sys,json,pathlib
a=json.load(sys.stdin); p=pathlib.Path(a['path']); op=sys.argv[1]
if op=='read': print(p.read_bytes().decode(),end='')
if op=='write': p.parent.mkdir(parents=True,exist_ok=True); p.write_bytes(a['content'].encode())
if op=='edit':
 s=p.read_bytes().decode(); assert s.count(a['oldText'])==1,'expected unique match'; p.write_bytes(s.replace(a['oldText'],a['newText']).encode())`,name],JSON.stringify(a));
}
async function trial(task,mode,rep){
  const dir=fs.mkdtempSync('/tmp/one-tool-');
  try {
    for(const [path,s] of Object.entries(task.files)) fs.writeFileSync(`${dir}/${path}`,s);
    const git = process.env.GIT_FIXTURE==='1';
    if(git){
      for(const cmd of [['init','-q'],['add','.'],['-c','user.name=Test','-c','user.email=test@example.invalid','commit','-qm','Initial']]){
        const r=run(dir,['git',...cmd]); if(r.error) throw Error(r.text);
      }
    }
    const messages=[{role:'user',content:task.prompt,timestamp:Date.now()}];
    const context={systemPrompt:'Complete the coding task in the current directory. Use relative paths. Each call starts a new process. No network. Keep the final reply brief.',messages,tools:modes[mode]};
    const row={task:task.name,mode,rep,model:model.id,input:0,cached:0,output:0,cost:0,steps:0,calls:0,errors:0,trace:[]};
    const start=Date.now();
    while(row.steps<9){
      const m=await streamSimple(model,normalizeContext(context),{apiKey,reasoning:'medium',maxTokens:4096,signal:AbortSignal.timeout(90000)}).result();
      if(['error','aborted'].includes(m.stopReason)) throw Error(m.errorMessage||m.stopReason);
      messages.push(m); row.steps++;
      const u=m.usage; row.input+=u.input+u.cacheRead+u.cacheWrite; row.cached+=u.cacheRead; row.output+=u.output; row.cost+=u.cost.total;
      const calls=m.content.filter(b=>b.type==='toolCall');
      if(!calls.length){row.final=m.content.filter(b=>b.type==='text').map(b=>b.text).join('');break;}
      for(const call of calls){
        const {error,text}=invoke(dir,call); row.calls++; row.errors+=Number(error);
        row.trace.push({name:call.name,args:call.arguments,error,text});
        messages.push({role:'toolResult',toolCallId:call.id,toolName:call.name,isError:error,content:[{type:'text',text:text||'(no output)'}],timestamp:Date.now()});
      }
    }
    row.seconds=(Date.now()-start)/1000;
    if(git){row.git=true;fs.rmSync(`${dir}/.git`,{recursive:true,force:true});}
    row.pass=task.check(dir,(...args)=>run(dir,...args));
    console.log(JSON.stringify(row));
  } finally {fs.rmSync(dir,{recursive:true,force:true});}
}
const names=Object.keys(modes);
for(let r=0;r<Number(process.argv[2]||1);r++) for(const [i,t] of tasks.entries()){
  if(process.argv[3] && process.argv[3]!==t.name) continue;
  for(let j=0;j<3;j++) await trial(t,names[(i+j+r)%3],r);
}
