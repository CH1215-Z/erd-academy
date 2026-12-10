const {chromium}=require('playwright');const fs=require('fs');(async()=>{const b=await chromium.launch();const S='/tmp/claude-0/s/276742416755/scratchpad/';
const c=await b.newContext({viewport:{width:1400,height:880}});await c.addInitScript({path:S+'mock2.js'});
const p=await c.newPage();const errs=[];p.on('pageerror',e=>errs.push(e.message));p.on('console',m=>{if(m.type()!=='log')errs.push('c:'+m.text())});
await p.goto('http://127.0.0.1:8766/dist/');await p.waitForTimeout(800);
await p.evaluate(()=>{const b=[...document.querySelectorAll('[data-cmd=export]')].find(x=>x.offsetParent);b.click()});await p.waitForTimeout(300);
console.log('dialects',await p.$$eval('#exDialect option',o=>o.map(x=>x.value).join(',')));
await p.selectOption('#exDialect','mssql');console.log((await p.inputValue('#exOut')).slice(0,200));
await p.click('[data-tab=ts]');console.log((await p.inputValue('#exTs')).slice(0,300));
await p.click('#exTsDl');await p.click('[data-tab=xls]');await p.click('#exXls');
await p.click('[data-tab=img]');await p.waitForTimeout(1500);
console.log('prev',await p.$eval('#exPrev',e=>e.innerHTML.slice(0,60)));
await p.click('#exPng');await p.waitForTimeout(2500);
const saved=await p.evaluate(()=>window.__saved.map(s=>({f:s.filename,b:s.bytes})));
for(const s of saved){console.log(s.f,s.b.length);fs.writeFileSync(S+'out_'+s.f.replace(/[^\w.]/g,'_'),Buffer.from(s.b));}
await p.screenshot({path:S+'ex.png'});
console.log('ERR',errs);await b.close()})();
