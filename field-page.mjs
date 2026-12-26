import fs from 'node:fs';
import {pathToFileURL} from 'node:url';
import {fieldRows,fieldSchedule,scenarios,repetitions} from './field.mjs';
import {labels,interfaces} from './matrix.mjs';

const order=['python','baseline','bash'];
const sum=(a,key)=>a.reduce((s,r)=>s+Number(r[key]),0);
const money=x=>'$'+x.toFixed(3);
const text=x=>x.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const byMode=(rows,m)=>rows.filter(r=>r.mode===m);
export function matchedWins(rows){
  const blocks=new Map();
  for(const r of rows){
    const k=`${r.task}:${r.rep}`;
    if(!blocks.has(k))blocks.set(k,[]);
    blocks.get(k).push(r);
  }
  return [...blocks.values()].filter(b=>b.length===interfaces.length&&new Set(b.map(r=>r.mode)).size===interfaces.length&&b.every(r=>r.pass)).flat();
}
function table(rows,planned,ready){
  return `<div class="scroll"><table><thead><tr><th>Setup</th><th>Verified</th><th>Mean cost</th><th>Mean time</th><th>Cost / fix</th><th>Graded</th></tr></thead><tbody>${order.map(m=>{
    const a=byMode(rows,m),n=a.length,p=sum(a,'pass'),cost=sum(a,'cost');
    return `<tr><th>${labels[m]}</th><td>${n?`${p}/${n}`:'—'}</td><td>${ready&&n?money(cost/n):'—'}</td><td>${ready&&n?(sum(a,'seconds')/n).toFixed(1)+'s':'—'}</td><td>${ready&&p?money(cost/p):'—'}</td><td>${n}/${planned}</td></tr>`;
  }).join('')}</tbody></table></div>`;
}
function difference(value,other,lower,higher){
  if(!other)return 'not comparable';
  const d=100*(value/other-1);
  return Math.abs(d)<0.05?'unchanged':`${Math.abs(d).toFixed(1)}% ${d<0?lower:higher}`;
}
function verdict(rows){
  const py=byMode(rows,'python');
  return ['baseline','bash'].map(mode=>{
    const other=byMode(rows,mode);
    const worse=scenarios.filter(s=>sum(py.filter(r=>r.task===s.name),'pass')<sum(other.filter(r=>r.task===s.name),'pass'));
    const cost=difference(sum(py,'cost'),sum(other,'cost'),'lower','higher');
    const time=difference(sum(py,'seconds'),sum(other,'seconds'),'shorter','longer');
    return `<p><b>Python+uv vs. ${labels[mode]}.</b> Mean cost was ${cost} and mean time was ${time}. ${worse.length?'Python+uv had fewer verified fixes on '+worse.map(s=>s.label.toLowerCase()).join(', ')+'. The correctness requirement was not met.':'Python+uv matched or exceeded the verified fix count on each of the five bugs.'}</p>`;
  }).join('');
}
export function fieldPage(){
  const rows=fieldRows(),total=fieldSchedule().length,ready=rows.length===total;
  const scenariosHtml=scenarios.map(s=>{
    const a=rows.filter(r=>r.task===s.name),done=a.length===repetitions*interfaces.length;
    const source=s.repo?`<a href="https://github.com/${s.repo}/commit/${s.after}">Upstream fix ↗</a>`:'';
    return `<details><summary>${s.label} <span>${a.length}/${repetitions*interfaces.length}</span></summary><p>${text(s.description)}</p><p class="note">${s.name} · ${s.failures} failing checks before the fix · ${source}</p>${table(a,repetitions,done)}</details>`;
  }).join('');
  const paired=matchedWins(rows);
  const reports=ready?`<h2>When all three succeeded</h2><p>All three setups delivered verified fixes in ${paired.length/3} of ${total/3} matched rounds. This view excludes the other rounds, so it describes the cost of successful work, not the overall chance of success.</p>${table(paired,paired.length/3,true)}`:'';
  const template=fs.readFileSync(new URL('./field.html',import.meta.url),'utf8');
  const values={progress:`${rows.length} / ${total}`,percent:100*rows.length/total,cost:money(sum(rows,'cost')),refresh:ready?'':'<meta http-equiv="refresh" content="60">',status:ready?'Complete':'In progress',summary:table(rows,total/3,ready),projects:scenariosHtml,paired:reports,
    verdict:ready?verdict(rows):'<p>Cost and time appear for each bug when all nine attempts are graded. Overall comparisons wait for all 45 attempts, so no setup gets an easier mix of jobs.</p>',
    suite:sum(rows,'upstreamPass'),verified:sum(rows,'pass')};
  const html=template.replace(/@(\w+)@/g,(_,k)=>values[k]);
  const dir='dashboard/field';fs.mkdirSync(dir,{recursive:true});
  const tmp=`${dir}/.${process.pid}.tmp`;
  fs.writeFileSync(tmp,html);fs.renameSync(tmp,dir+'/index.html');
}
if(process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url)fieldPage();
