const {chromium}=require('playwright');(async()=>{const b=await chromium.launch();
const p=await b.newPage({viewport:{width:1300,height:850}});p.on('console',m=>console.log('console',m.text()));p.on('pageerror',e=>console.log('ERR',e.message));
await p.goto('http://127.0.0.1:8766/dist/');await p.waitForTimeout(1000);
await p.evaluate(()=>{for(const t of ['pointerdown','click','dblclick','focusin','focusout'])document.addEventListener(t,e=>console.log(t,e.target.tagName,e.target.className,document.querySelectorAll('.inline-edit').length),true);
 document.addEventListener('dblclick',e=>setTimeout(()=>console.log('after dbl inline=',document.querySelectorAll('.inline-edit').length,'tables',document.querySelectorAll('.erd-table').length),0));});
const el=await p.$('.erd-table:has(.t-phy:text-is("payments")) td[data-f=logical] >> nth=1');const bb=await el.boundingBox();
await p.mouse.dblclick(bb.x+bb.width/2,bb.y+bb.height/2);await p.waitForTimeout(300);
await b.close()})();
