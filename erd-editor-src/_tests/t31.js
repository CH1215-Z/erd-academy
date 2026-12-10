const {chromium}=require('playwright');(async()=>{const S='/tmp/claude-0/s/276742416755/scratchpad/';const b=await chromium.launch();
const p=await b.newPage({viewport:{width:1400,height:880}});const errs=[];p.on('pageerror',e=>errs.push(e.message));
await p.goto('http://127.0.0.1:8769/d.html');await p.waitForTimeout(800);
for (const k of ['shapes','link','flow','uml']) {await p.click(`[data-sub=${k}]`);await p.waitForTimeout(150);console.log(k,await p.$$eval('#subbar [data-tool]',x=>x.length));await p.screenshot({path:S+`sub_${k}.png`,clip:{x:0,y:0,width:240,height:880}});}
await p.click('[data-sub=uml]');await p.click('[data-sub=shapes]');await p.click('#subbar [data-tool="shape:star"]');await p.mouse.click(700,450);await p.waitForTimeout(200);
console.log('shapes on canvas',await p.$$eval('.erd-shape',x=>x.length),'sub still open',await p.$eval('#subbar',e=>e.classList.contains('open')));
await p.click('[data-sub=shapes]');console.log('closed',!(await p.$eval('#subbar',e=>e.classList.contains('open'))));
console.log('ERR',errs);await b.close()})();
