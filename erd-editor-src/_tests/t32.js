const {chromium}=require('playwright');(async()=>{const S='/tmp/claude-0/s/276742416755/scratchpad/';const b=await chromium.launch();
const p=await b.newPage({viewport:{width:1400,height:880}});const errs=[];p.on('pageerror',e=>errs.push(e.message));
await p.goto('http://127.0.0.1:8769/d.html');await p.waitForTimeout(800);
await p.click('[data-cmd=settings] >> nth=0');await p.waitForTimeout(200);
await p.click('#stShot');await p.waitForTimeout(2500);
console.log('thumb img',await p.$eval('#stThumb img',e=>e.src.length).catch(()=>0));
await p.fill('#stCw','2000');await p.fill('#stCh','1200');await p.screenshot({path:S+'st4.png'});
await p.click('#stSave');await p.waitForTimeout(300);
console.log('bounds',await p.$$eval('.canvas-bounds',x=>x.length),'thumb saved',await p.evaluate(()=>JSON.parse(localStorage.getItem(Object.keys(localStorage).find(k=>k.startsWith('erd:diagram:')||k.startsWith('erd:d:'))||'{}')).thumb?.length||'?'));
// drag a table far right: should clamp to 2000
const t=p.locator('.erd-table >> nth=0');const bb=await t.boundingBox();await p.mouse.move(bb.x+30,bb.y+8);await p.mouse.down();await p.mouse.move(bb.x+3000,bb.y+8,{steps:5});await p.mouse.up();
console.log('table right edge (world)',await p.$eval('.erd-table',e=>parseFloat(e.style.left)+e.offsetWidth));
console.log('ERR',errs);await b.close()})();
