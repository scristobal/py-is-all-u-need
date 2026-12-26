import fs from 'node:fs';
import {readBatch} from './report.mjs';
import {interfaces,labels,expected} from './matrix.mjs';
import {issueRows,issueSchedule} from './issue.mjs';

// Standalone suites never overwrite the article or the main comparison.
export function suitePage(root,config){
  const {model,effort}=config;
  if(!/^[a-z0-9.-]+$/.test(model)||!/^[a-z]+$/.test(effort))throw Error('Invalid setting');
  const batch=readBatch(root,config),bug=issueRows(root,[config]);
  const sum=(rows,k)=>rows.reduce((s,r)=>s+Number(r[k]),0);
  function table(title,rows,total){
    const ready=rows.length===total;
    return `<h2>${title} · ${rows.length}/${total}</h2><table><thead><tr><th>Setup</th><th>Graded</th><th>Mean cost</th><th>Mean time</th><th>Passed</th></tr></thead><tbody>${interfaces.map(mode=>{
      const a=rows.filter(r=>r.mode===mode),n=a.length;
      return `<tr><th>${labels[mode]}</th><td>${n}/${total/interfaces.length}</td><td>${ready?'$'+(sum(a,'cost')/n).toFixed(5):'—'}</td><td>${ready?(sum(a,'seconds')/n).toFixed(2)+'s':'—'}</td><td>${ready?`${sum(a,'pass')}/${n}`:'—'}</td></tr>`;
    }).join('')}</tbody></table>`;
  }
  const dir=`dashboard/${model}-${effort}`;
  fs.mkdirSync(dir,{recursive:true});
  const temp=dir+`/.${process.pid}.tmp`;
  const count=issueSchedule([config]).length;
  fs.writeFileSync(temp,`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">${batch.ready&&bug.length===count?'':'<meta http-equiv="refresh" content="30">'}<title>Python+uv · ${model} · ${effort}</title>
<style>body{margin:5% auto;padding:0 4%;max-width:880px;background:#f8f6ed;color:#172640;font:17px/1.5 system-ui}a{color:inherit}h1{font:normal clamp(38px,6vw,68px)/1.1 Georgia,serif;letter-spacing:-.05em}h2{font-size:20px;margin-top:2em}table{width:100%;border-collapse:collapse;font:15px/1.5 monospace}td,th{text-align:right;border-bottom:1px solid #ccc;padding:12px 4px}th:first-child{text-align:left}tbody tr:last-child{color:#aa3519;font-weight:bold}p{max-width:680px}@media(max-width:600px){table{font-size:11px}td,th{padding:10px 1px}}</style>
<a href="../">← Toolbench</a><h1>Python+uv as the only tool</h1><p>${model} · ${effort} reasoning · two attempts per task and setup</p>
${table('Six coding tasks',batch.rows,expected.size)}${table('Real bug · more-itertools #1407',bug,count)}
<p>Each table shows comparisons once all its attempts are graded. Means include failures. Costs are catalog estimates. Python+uv runs in a private uv project for each attempt. Time includes its creation but excludes quota waits, checkout preparation and independent grading. The other setups ran separately, so service latency may differ.</p>`);
  fs.renameSync(temp,dir+'/index.html');
}
