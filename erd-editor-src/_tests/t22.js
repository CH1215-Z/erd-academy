const {chromium}=require('playwright');const fs=require('fs');(async()=>{const b=await chromium.launch();const S='/tmp/claude-0/s/276742416755/scratchpad/';
const c=await b.newContext({viewport:{width:1400,height:880}});await c.addInitScript({path:S+'mock2.js'});
const p=await c.newPage();const errs=[];p.on('pageerror',e=>errs.push(e.message));
await p.goto('http://127.0.0.1:8766/dist/');await p.waitForTimeout(800);
await p.click('[data-cmd=new]');await p.click('[data-tpl=shapes]');await p.waitForTimeout(400);
await p.click('.ed-rbar [data-cmd=panel]');
await p.click('.erd-shape >> nth=2');await p.click('[data-act=srot][data-deg="90"]');
await p.click('[data-cmd=export]');await p.click('[data-tab=img]');await p.waitForTimeout(1500);await p.click('#exPng');await p.waitForTimeout(2000);
const s=await p.evaluate(()=>window.__saved.map(x=>({f:x.filename,b:x.bytes})));fs.writeFileSync(S+'arch.png',Buffer.from(s[0].b));console.log(s[0].f,s[0].b.length,'ERR',errs);await b.close()})();
