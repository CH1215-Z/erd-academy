const {chromium}=require('playwright');(async()=>{const S='/tmp/claude-0/s/276742416755/scratchpad/';const b=await chromium.launch();
const p=await b.newPage({viewport:{width:1400,height:880}});const errs=[];p.on('pageerror',e=>errs.push(e.message));p.on('dialog',d=>d.accept());
await p.goto('http://127.0.0.1:8769/d.html');await p.waitForTimeout(800);
await p.click('[data-cmd=new]');await p.waitForTimeout(200);await p.click('[data-tpl=blankFlow]');await p.waitForTimeout(400);
await p.click('[data-cmd=palette]');await p.click('[data-pal=shapes]');await p.waitForTimeout(200);
await p.click('.more-btn');await p.waitForTimeout(200);
console.log('cells',await p.$$eval('.more-grid button',x=>x.length));await p.screenshot({path:S+'pal.png'});
await p.click('.more-grid button >> nth=5');await p.mouse.click(900,400);await p.waitForTimeout(200);console.log('shapes',await p.$$eval('.erd-shape',x=>x.length));
console.log('ERR',errs);await b.close()})();
