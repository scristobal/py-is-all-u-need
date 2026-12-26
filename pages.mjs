// Rebuild the local site from checkpoints without starting inference.
import fs from 'node:fs';
import {generatePage} from './report.mjs';
import {generateArticle} from './article.mjs';
import {issuePage} from './issue-page.mjs';
import {suitePage} from './suite-page.mjs';
import {fieldPage} from './field-page.mjs';
import {fieldConfig,fieldRows,fieldSchedule} from './field.mjs';
import {batchPath} from './matrix.mjs';

generatePage();
generateArticle();
issuePage();
suitePage(batchPath(fieldConfig),fieldConfig);
fieldPage();
if(fieldRows().length===fieldSchedule().length){
  await import('./study.mjs');
}else{
  for(const path of ['dashboard/is-python-all-you-need','dashboard/is-python-all-you-need/classic']){
    fs.mkdirSync(path,{recursive:true});
    const link=path.endsWith('classic')?'../../field/':'../field/';
    fs.writeFileSync(`${path}/index.html`,`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="refresh" content="60"><title>Is Python all you need?</title>
<style>body{background:#f8f6ed;color:#172640;margin:12vh auto;padding:0 6%;max-width:640px;font:18px/1.6 system-ui}h1{font:normal clamp(40px,7vw,74px)/1 Georgia}a{color:#00694f}</style>
<h1>Is Python all you need?</h1><p>Testing Python+uv, Bash only and four tools on five real bugs. The article will appear here once all 45 attempts have been graded.</p><a href="${link}">Follow the live results →</a>`);
  }
}
