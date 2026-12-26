import fs from 'node:fs';
import {pathToFileURL} from 'node:url';
import {issueRows,issueSchedule} from './issue.mjs';
import {interfaces,labels,settings} from './matrix.mjs';

export function issuePage(){
  const rows=issueRows(),total=issueSchedule().length;
  const sum=(data,key)=>data.reduce((s,r)=>s+Number(r[key]),0);
  const mean=(data,key,places)=>data.length?(sum(data,key)/data.length).toFixed(places):null;
  const summary=settings.flatMap(({model,effort})=>interfaces.map(mode=>{
    const group=rows.filter(r=>r.model===model && r.effort===effort && r.mode===mode);
    const n=group.length;
    return `<tr><th>${model.endsWith('luna')?'Luna':'Astra'} · ${effort}</th><td>${labels[mode]}</td><td>${n?'$'+mean(group,'cost',5):'—'}</td><td>${n?mean(group,'seconds',1)+'s':'—'}</td><td>${n?sum(group,'pass')+'/'+n:'—'}</td><td>${n?group.filter(r=>r.pass&&r.redGreen).length+'/'+n:'—'}</td><td>${n}/2</td></tr>`;
  })).join('');
  const html=fs.readFileSync(new URL('./issue.html',import.meta.url),'utf8')
    .replaceAll('@total',total).replaceAll('@graded',rows.length).replace('@passed',sum(rows,'pass'))
    .replace('@cost',sum(rows,'cost').toFixed(4)).replace('@time',mean(rows,'seconds',1)??'—')
    .replace('@summary',summary).replace('@reload',rows.length<total?'<meta http-equiv="refresh" content="45">':'');
  fs.mkdirSync('dashboard/seekable',{recursive:true});
  const tmp=`dashboard/seekable/.${process.pid}.tmp`;
  fs.writeFileSync(tmp,html);fs.renameSync(tmp,'dashboard/seekable/index.html');
}
if(process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url)issuePage();
