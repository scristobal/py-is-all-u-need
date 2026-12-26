// Build a standalone article. Only aggregate values and the original SVG go into the page.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {fieldRows,fieldSchedule,scenarios,repetitions} from './field.mjs';
import {matchedWins} from './field-page.mjs';
import {labels} from './matrix.mjs';

const live=fieldRows();
const rows=live.length?live:fieldRows('results');
const modes=['python','bash','baseline'];
const names={click:'Click',jinja:'Jinja',markdown:'Markdown',packaging:'Packaging',sqlparse:'sqlparse'};
const repos={click:'pallets/click',jinja:'pallets/jinja',markdown:'Python-Markdown/markdown',packaging:'pypa/packaging',sqlparse:'andialbrecht/sqlparse'};
const sum=(a,k)=>a.reduce((s,r)=>s+Number(r[k]),0);
const mean=(a,k)=>sum(a,k)/a.length;
const cost=n=>`$${n.toFixed(2)}`;
const time=n=>`${n.toFixed(1)}s`;
function difference(a,b,low='lower',high='higher'){
  const d=100*(a/b-1);
  return Math.abs(d)<0.05?'about the same':`${Math.abs(d).toFixed(1)}% ${d<0?low:high}`;
}
const list=items=>new Intl.ListFormat('en').format(items);
function stats(group){
  return modes.map(mode=>{
    const a=group.filter(r=>r.mode===mode);
    assert.equal(a.length,group.length/3);
    return {mode,label:labels[mode],n:a.length,pass:sum(a,'pass'),total:sum(a,'cost'),cost:mean(a,'cost'),seconds:mean(a,'seconds'),calls:sum(a,'calls')};
  });
}
assert.equal(rows.length,fieldSchedule().length,'Requires all field trials');
assert.equal(new Set(rows.map(r=>r.tools)).size,1);
const all=stats(rows),[py,bash,four]=all;
const common=stats(matchedWins(rows));
const byTask=scenarios.map(({name})=>{
  const a=rows.filter(r=>r.task===name);
  assert.equal(a.length,3*repetitions);
  assert.equal(new Set(a.map(r=>`${r.before}/${r.after}`)).size,1);
  assert.match(a[0].after,/^[a-f0-9]{40}$/);
  return {name,values:stats(a),url:`https://github.com/${repos[name]}/commit/${a[0].after}`};
});
assert.ok(common[0].n>0&&all.every(s=>s.pass>0),'Matched comparison and cost per fix require successful rounds');
const click=byTask.find(t=>t.name==='click').values;
const winners=key=>byTask.filter(t=>t.values[0][key]===Math.min(...t.values.map(x=>x[key]))).map(t=>names[t.name]);
const missed=byTask.filter(t=>t.values[0].pass<Math.max(...t.values.map(s=>s.pass))).map(t=>names[t.name]);
const failed=rows.filter(r=>!r.pass);
const biggest=byTask.reduce((a,b)=>Math.abs(a.values[2].total-a.values[0].total)>Math.abs(b.values[2].total-b.values[0].total)?a:b);
const gap=difference(py.total-biggest.values[0].total,four.total-biggest.values[2].total);
const pyRows=rows.filter(r=>r.mode==='python');
function summary(group){
  const max=Math.max(...group.map(s=>s.cost));
  return group.map(s=>`<tr class="${s.mode}"><th scope="row">${s.label}</th><td><div class="value"><span class="track" aria-hidden="true"><i style="width:${100*s.cost/max}%"></i></span>${cost(s.cost)}</div></td><td>${time(s.seconds)}</td><td>${s.pass}/${s.n}</td></tr>`).join('');
}
function projects(key){
  return byTask.map(t=>{
    const best=Math.min(...t.values.map(s=>s[key]));
    const fmt=key==='cost'?cost:time;
    return `<tr><th scope="row"><a href="${t.url}" aria-label="${names[t.name]} upstream fix">${names[t.name]} <span aria-hidden="true">↗</span></a></th>${t.values.map(s=>`<td>${key==='pass'?`${s.pass}/${s.n}`:s[key]===best?`<strong>${fmt(s[key])}</strong>`:fmt(s[key])}</td>`).join('')}</tr>`;
  }).join('');
}
const read=file=>fs.readFileSync(new URL(file,import.meta.url),'utf8');
const data={all:summary(all),shared:summary(common),
  lead:`With Python+uv as its only tool, the agent delivered <strong>${py.pass} verified fixes in ${py.n} attempts</strong>, compared with ${four.pass} for four tools. Mean cost was ${difference(py.cost,four.cost)} and mean time was ${difference(py.seconds,four.seconds,'shorter','longer')}.`,
  matched:`All three setups succeeded in ${common[0].n} rounds. In those rounds, mean cost for Python+uv was ${difference(common[0].cost,common[2].cost)} compared with four tools.`,
  comparison:`Bash only delivered ${bash.pass} verified fixes in ${bash.n} attempts. Compared with Bash only, Python+uv cost <strong>${difference(py.cost,bash.cost,'less','more')}</strong> per attempt and took ${time(py.seconds)} on average versus ${time(bash.seconds)}.`,
  failures:failed.length?`Of ${rows.length} patches, ${sum(rows,'upstreamPass')} passed the upstream suite and ${sum(rows,'pass')} met all three requirements. ${failed.map(r=>`${labels[r.mode]} missed ${names[r.task]} on attempt ${r.rep+1}: ${!r.upstreamPass?'the upstream suite failed':!r.preserved?'existing tests changed':'the new test did not demonstrate the fix'}.`).join(' ')}`:'All patches passed every check.',
  click:`On Click, Python+uv averaged ${cost(click[0].cost)} per attempt, compared with ${cost(click[1].cost)} for Bash only and ${cost(click[2].cost)} for four tools.`,
  projects:`Python+uv had the lowest mean cost on ${list(winners('cost'))||'none of the five projects'}. It had the shortest mean time on ${list(winners('seconds'))||'none of the five projects'}.`,
  sensitivity:`The largest cost gap between Python+uv and four tools was on ${names[biggest.name]}. Across the other four projects, mean cost for Python+uv was ${gap} compared with four tools.`,
  answer:missed.length?`Not consistently. Python+uv delivered fewer verified fixes than at least one other setup on ${list(missed)}.`:'For these bugs, yes. Python+uv matched or exceeded both alternatives’ verified fix counts on every project. One interface still gave the agent access to many programs.',
  cost:projects('cost'),time:projects('seconds'),passes:projects('pass'),
  subprocess:pyRows.filter(r=>r.usedSubprocess??r.trace.some(t=>t.args.code?.includes('subprocess'))).length,
  pyFix:cost(py.total/py.pass),bashFix:cost(bash.total/bash.pass),fourFix:cost(four.total/four.pass),pyCalls:py.calls,bashCalls:bash.calls,fourCalls:four.calls};
const dir='dashboard/is-python-all-you-need';
if(fs.existsSync('study.html')&&fs.existsSync('article-header.html')){
  data.art=read('article-header.html').match(/<svg viewBox="0 0 520 435"[\s\S]*?<\/svg>/)?.[0];
  assert.ok(data.art,'Missing original hero illustration');
  const html=read('study.html').replace(/@@(\w+)@@/g,(_,key)=>{assert.ok(key in data,key);return data[key]});
  fs.mkdirSync(dir,{recursive:true});
  fs.writeFileSync(`${dir}/index.html`,html);
}
console.log(`${rows.length} attempts · ${sum(rows,'pass')} verified fixes`);

const classicRows=[four,bash,py];
const maxCost=Math.ceil(Math.max(...all.map(s=>s.cost)));
const classic={...data,css:read('classic.css'),snake:read('snake.svg'),maxCost,
  maxTime:100*Math.ceil(Math.max(...all.map(s=>s.seconds))/100),maxFix:Math.ceil(Math.max(...all.map(s=>s.total/s.pass))),
  chart:classicRows.map(s=>`<div class="bar${s===py?' py':''}" data-cost="${s.cost}" data-seconds="${s.seconds}" data-fix="${s.total/s.pass}">${s.label}<i style="--w:${s.cost/maxCost*100}%"></i><strong>${cost(s.cost)}</strong></div>`).join(''),
  table:classicRows.map(s=>`<tr><td>${s.label}</td><td>${s.pass}/${s.n}</td><td>${cost(s.cost)}</td><td>${time(s.seconds)}</td><td>${cost(s.total/s.pass)}</td></tr>`).join('')};
const compact=read('classic.html').replace(/@@(\w+)@@/g,(_,key)=>{assert.ok(key in classic,key);return classic[key]});
fs.mkdirSync(`${dir}/classic`,{recursive:true});
fs.writeFileSync(`${dir}/classic/index.html`,compact);
console.log(`${dir}/classic/index.html`);
// Only the self-contained classic homepage belongs in the publication directory.
fs.mkdirSync('site',{recursive:true});
fs.writeFileSync('site/index.html',compact);
console.log('site/index.html');
