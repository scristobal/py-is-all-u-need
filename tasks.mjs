import fs from 'node:fs';
function exact(expected){return dir=>Object.keys(expected).length===fs.readdirSync(dir).length && Object.entries(expected).every(([p,s])=>fs.lstatSync(`${dir}/${p}`,{throwIfNoEntry:false})?.isFile() && fs.readFileSync(`${dir}/${p}`,'utf8')===s);}
const routes=Array.from({length:36},(_,i)=>`[route.${i+1}]\r\n\tlabel = "express"\r\n\tretries = 2\r\n`).join('\r\n');
const logs=Array.from({length:2500},(_,i)=>JSON.stringify({job:i%353,worker:'w'+(i%7),state:i%5<2?'failed':'ok'}));
const counts={};
for(const {worker,state} of logs.slice(-353).map(JSON.parse)) if(state==='failed') counts[worker]=(counts[worker]||0)+1;
const modules=Object.fromEntries(Array.from({length:12},(_,i)=>[`page${i}.mjs`, `import { price } from './money.mjs';\nexport const quote = n => price(n, ${i+1}); // price is in cents\n`]));
modules['money.mjs']='export function price(n, rate) { return n * rate; }\n';
modules['legacy.mjs']='export const price = n => n;\n';
const renamed=Object.fromEntries(Object.entries(modules).map(([k,v])=>[k,v.replace(/price(?=[ (])/g,(m,i)=>k==='legacy.mjs'||v.slice(0,i).includes('//')?m:'subtotal')]));
export const tasks=[{
  name:'crlf',files:{'routes.ini':routes},prompt:'In routes.ini change retries to 5 for routes 7 and 27 only. Preserve every other byte, including line endings.',
  check:exact({'routes.ini':routes.replace(/(\[route\.(?:7|27)\][^[]*?retries = )2/g,'$15')})
},{
  name:'logs',files:{'events.jsonl':logs.join('\n')},prompt:'events.jsonl contains job attempts in chronological order. For each job consider only its last event. Write failed.csv with header worker,count then the number of failed jobs per final worker, sorted by worker ascending, omit zeros. Use LF with a trailing newline. Leave no other changes.',
  check:exact({'events.jsonl':logs.join('\n'),'failed.csv':'worker,count\n'+Object.entries(counts).sort().map(x=>x.join(',')).join('\n')+'\n'})
},{
  name:'rename',files:modules,prompt:'Rename the named export price in money.mjs to subtotal, updating all its imports and calls. Do not change comments, unrelated symbols, formatting or anything else.',check:exact(renamed)
},{
  name:'bug',files:{'merge.py':'def merge(spans):\n    out = []\n    for start, end in sorted(spans):\n        if out and start < out[-1][1]:\n            out[-1] = (out[-1][0], end)\n        else:\n            out.append((start, end))\n    return out\n'},prompt:'Fix merge.py: merge should combine overlapping or touching integer intervals, including nested ones. Keep its API and return sorted tuples. Change only merge.py.',
  check:(dir,run)=>fs.readdirSync(dir).length===1 && !run(['python','-c',`from merge import merge
for a,b in [([],[]), ([(3,4),(1,8),(8,9),(12,13)],[(1,9),(12,13)]),([(-3,0),(0,0),(0,1)], [(-3,1)]), ([(0,10),(1,2),(4,6)],[(0,10)])]:
 assert merge(a)==b`]).error
},{
  name:'config',files:{'config.json':'{\n  "dev": {"timeout": 8},\n  "prod": {"timeout": 8}\n}\n'},prompt:'Set the prod timeout in config.json to 12. Change nothing else, including formatting.',check:exact({'config.json':'{\n  "dev": {"timeout": 8},\n  "prod": {"timeout": 12}\n}\n'})
},{
  name:'feature',files:{'report.mjs':`import { rows } from './rows.mjs';\nconsole.log(rows(JSON.parse(process.argv[2])).join('\\n'));\n`,'rows.mjs':`export function rows(items) {\n  return items.map(x => x.name);\n}\n`},prompt:'Add --active to report.mjs (after the JSON argument). When present, print only names with active strictly true. Implement filtering in rows.mjs via an optional second boolean argument to rows. Preserve default behavior and order. Only edit these two files.',
  check:(dir,run)=>{
    const data=JSON.stringify([{name:'z',active:true},{name:'b',active:1},{name:'q'},{name:'x',active:false},{name:'a',active:true}]);
    const test=(args,out)=>{const r=run(['node',...args]);return !r.error&&r.text===out+'\n'};
    return fs.readdirSync(dir).length===2 && test(['report.mjs',data],'z\nb\nq\nx\na') && test(['report.mjs',data,'--active'],'z\na') && test(['--input-type=module','-e',`import {rows} from './rows.mjs'; console.log([rows(${data}),rows(${data},false),rows(${data},true)].join('|'))`],'z,b,q,x,a|z,b,q,x,a|z,a');
  }
}];
