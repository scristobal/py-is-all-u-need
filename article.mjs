import fs from 'node:fs';
import {pathToFileURL} from 'node:url';
import {readBatch} from './report.mjs';
import {settings,batchPath,labels,interfaces,expected} from './matrix.mjs';

const sum=(a,k)=>a.reduce((s,r)=>s+Number(r[k]),0);
const mean=(a,k)=>sum(a,k)/a.length;
const tasks={all:'All six tasks',config:'JSON edit',crlf:'Line endings',rename:'Rename',logs:'Logs',bug:'Bug fix',feature:'CLI feature'};
function comparison(records){
  const options=Object.values(tasks).map(title=>`<option>${title}</option>`).join('');
  const tables=Object.entries(tasks).map(([task,title],i)=>{
    const group=records.filter(r=>task==='all'||r.task===task);
    const rows=['python',...interfaces.filter(m=>m!=='python')].map(mode=>{
      const a=group.filter(r=>r.mode===mode);
      return `<tr><th scope="row">${labels[mode]}</th><td>$${mean(a,'cost').toFixed(6)}</td><td>${mean(a,'seconds').toFixed(2)}s</td><td>${sum(a,'pass')}/${a.length}</td></tr>`;
    }).join('');
    return `<div data-task ${i?'hidden':''}><div class="scroll" tabindex="0" role="region" aria-label="${title}"><table><thead><tr><th>Setup</th><th>Mean cost</th><th>Mean time</th><th>Passed</th></tr></thead><tbody>${rows}</tbody></table></div></div>`;
  }).join('');
  return `<figure><div class="row"><h3>Cost, time and passes</h3><select style="font:inherit;max-width:100%" aria-label="Coding task" id="task">${options}</select></div>${tables}<figcaption>84 attempts per setup, 14 per task. Select a task to see where the trade-offs change.</figcaption></figure>`;
}
export function generateArticle(){
  if(!fs.existsSync('article.html')||!fs.existsSync('article-header.html'))return false;
  const batches=settings.map(c=>readBatch(batchPath(c),c));
  if(new Set(batches.map(b=>b.tools).filter(Boolean)).size>1)throw Error('Different tool environments');
  const rows=batches.flatMap(b=>b.rows),complete=batches.every(b=>b.ready);
  const template=['article-header.html','article.html'].map(f=>fs.readFileSync(new URL(f,import.meta.url),'utf8')).join('');
  const results=complete?comparison(rows):`<figure><h3>Experiment in progress</h3><p>${rows.length} of ${expected.size*batches.length} trials graded. <a href="../">View live progress</a>. Matched cost and time comparisons will appear here when all three setups have completed the same work.</p></figure>`;
  const byMode=['python','bash','baseline'].map(mode=>rows.filter(r=>r.mode===mode));
  const list=new Intl.ListFormat('en');
  const failures=byMode.filter(a=>a.length).map(a=>{
    const missed=Object.entries(tasks).filter(([task])=>a.some(r=>!r.pass&&r.task===task));
    const counts=missed.map(([task,title])=>`${title} (${a.filter(r=>r.task===task&&!r.pass).length})`);
    return `${labels[a[0].mode]} ${counts.length?'missed '+list.format(counts):'passed every task'}.`;
  });
  const findings=complete?`<p>${failures.join(' ')}</p>`:'';
  const logs=complete?`<p>${byMode.map(a=>{
    const log=a.filter(r=>r.task==='logs');
    return `${labels[a[0].mode]} averaged ${Math.round(mean(log,'input')).toLocaleString('en-US')} input tokens and ${mean(log,'seconds').toFixed(2)} seconds per attempt.`;
  }).join(' ')}</p>`:'';
  const html=template.replace('@count',rows.length).replace('@cost',sum(rows,'cost').toFixed(2)).replace('@results',()=>results).replace('@findings',findings).replace('@logs',logs);
  const dir='dashboard/python-is-all-you-need';
  fs.mkdirSync(dir,{recursive:true});
  const tmp=`${dir}/.${process.pid}.tmp`;
  fs.writeFileSync(tmp,html);fs.renameSync(tmp,`${dir}/index.html`);
  return complete;
}
if(process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url)generateArticle();
