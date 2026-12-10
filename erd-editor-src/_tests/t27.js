const {chromium}=require('playwright');(async()=>{const S='/tmp/claude-0/s/276742416755/scratchpad/';const b=await chromium.launch();
const p=await b.newPage({viewport:{width:1400,height:880}});
await p.goto('http://127.0.0.1:8769/d.html');await p.waitForTimeout(800);
await p.click('[data-cmd=settings] >> nth=0');await p.click('.chip[data-v=light]');await p.click('#stSave');await p.waitForTimeout(300);
await p.screenshot({path:S+'st3.png'});await b.close()})();
