const {chromium}=require('playwright');(async()=>{const S='/tmp/claude-0/s/276742416755/scratchpad/';const b=await chromium.launch();
const p=await b.newPage({viewport:{width:1400,height:880}});const errs=[];p.on('pageerror',e=>errs.push(e.message));
await p.goto('http://127.0.0.1:8769/d.html');await p.waitForTimeout(800);
await p.click('[data-cmd=settings] >> nth=0');await p.waitForTimeout(200);await p.screenshot({path:S+'st1.png'});
await p.click('.chip[data-v=def]');await p.click('.chip[data-v=cmt]');await p.click('.chip[data-v=light]');await p.fill('#stTags','쇼핑몰, 과제');
await p.click('#stSave');await p.waitForTimeout(300);await p.screenshot({path:S+'st2.png'});
console.log('cells per row',await p.$eval('.erd-table tr[data-col]',e=>e.querySelectorAll('td').length));
await p.reload();await p.waitForTimeout(800);console.log('after reload light',await p.$eval('#canvas',e=>e.classList.contains('light')));
console.log('ERR',errs);await b.close()})();
