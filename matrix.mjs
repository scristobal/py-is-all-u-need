import {tasks} from './tasks.mjs';

export const interfaces=['baseline','bash','python'];
export const labels={baseline:'Four tools',bash:'Bash only',python:'Python+uv'};
export const models=['gpt-6.3-astra','gpt-6-luna'];
export const efforts=['low','medium','high'];
export const settings=[{model:'gpt-6-luna',effort:'none'},...models.flatMap(model=>efforts.map(effort=>({model,effort})))];
export const batchPath=({model,effort})=>`runs/git/${model}-${effort}`;
export const trialKey=({task,mode,rep})=>[task,mode,rep].join(':');

// Rotate the starting interface by task, reverse it for the second repetition.
export function schedule(){
  const cases=tasks.map(t=>t.name);
  const jobs=[];
  for(let rep=0;rep<2;rep++) for(let j=0;j<interfaces.length;j++) {
    for(const [i,task] of cases.entries()){
      const mode=interfaces[(i+(rep ? interfaces.length-1-j : j))%interfaces.length];
      jobs.push({task,mode,rep,git:true});
    }
  }
  return jobs;
}
export const expected=new Set(schedule().map(trialKey));
export function complete(rows){
  if(rows.length!==expected.size) return false;
  const keys=new Set(rows.map(trialKey));
  return keys.size===expected.size && [...keys].every(k=>expected.has(k));
}
