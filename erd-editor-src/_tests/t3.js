const {chromium}=require('playwright');(async()=>{const b=await chromium.launch();
const m=await b.newPage({viewport:{width:390,height:800}});await m.goto('file:///home/user/erd-studio/index.html');await m.waitForTimeout(500);
console.log(await m.evaluate(()=>[document.querySelector('#cv').getBoundingClientRect().toJSON(),document.querySelector('#world').style.transform]));
await m.screenshot({path:'/tmp/claude-0/s/276742416755/scratchpad/m0.png'});await b.close()})();
