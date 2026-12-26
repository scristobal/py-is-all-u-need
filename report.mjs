import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {batchPath,complete,expected,interfaces,settings,trialKey} from './matrix.mjs';
import {tasks} from './tasks.mjs';
import {validSetup} from './uv-project.mjs';

// Read only the current suites. Old experiments with a subset of tools are not controls.
export function readBatch(root, config) {
  const rows=[];
  const seen=new Set();
  let identity;
  const dir=path.join(root,'results');
  if(fs.existsSync(dir)) {
    for(const file of fs.readdirSync(dir).filter(f=>f.endsWith('.jsonl')).sort()) {
      for(const line of fs.readFileSync(path.join(dir,file),'utf8').split('\n').filter(Boolean)) {
        const row=JSON.parse(line);
        const {model,effort,tools,task,mode,rep,git=false,pass,cost,seconds,input,output,steps,calls,errors}=row;
        identity??={model,effort,tools};
        if(model!==identity.model || effort!==identity.effort || tools!==identity.tools || !tools ||
            (config && (model!==config.model || effort!==config.effort))) throw Error(`Mixed settings in ${root}`);
        const key=trialKey(row);
        if(!validSetup(row) || !expected.has(key) || seen.has(key) || git!==true || file!==`${task}.jsonl` ||
            typeof pass!=='boolean' || ![cost,seconds,input,output,steps,calls,errors].every(Number.isFinite)) {
          throw Error(`Invalid checkpoint ${root}/${key}`);
        }
        seen.add(key);
        // Never embed prompts, replies, commands or raw tool output in the report.
        rows.push({task,mode,rep,git,pass,cost,seconds,input,output,steps,calls,errors});
      }
    }
  }
  return {...(identity??config),ready:complete(rows),rows};
}

export function generatePage(current) {
  const batches=settings.map(c=>readBatch(batchPath(c),c));
  if(current && !settings.some(c=>path.resolve(batchPath(c))===path.resolve(current))) {
    const extra=readBatch(current);
    if(extra.rows.length) batches.push(extra);
  }
  const environments=new Set(batches.map(b=>b.tools).filter(Boolean));
  if(environments.size>1) throw Error('Cannot compare different tool environments');
  const data={batches,interfaces,tasks:tasks.map(t=>t.name),size:expected.size};
  const html=fs.readFileSync(new URL('./explorer.html',import.meta.url),'utf8')
    .replace('/*TRIAL_DATA*/',()=>JSON.stringify(data).replaceAll('<','\\u003c'));
  fs.mkdirSync('dashboard',{recursive:true});
  const temp=`dashboard/.${process.pid}.tmp`;
  fs.writeFileSync(temp,html);
  fs.renameSync(temp,'dashboard/index.html');
}
if(process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url) generatePage(process.argv[2]);
