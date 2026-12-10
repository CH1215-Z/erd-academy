const {chromium}=require('playwright');(async()=>{const b=await chromium.launch();const p=await b.newPage({viewport:{width:1440,height:900}});
for(const [u,f] of [['https://www.erdcloud.com/d/A2soSyPB2aE2CwXWR','e1.png'],['https://www.erdcloud.com/','e0.png']]){
try{await p.goto(u,{waitUntil:'networkidle',timeout:60000});}catch(e){console.log('nav',e.message)}await p.waitForTimeout(4000);console.log(u,p.url(),await p.title());await p.screenshot({path:f});}
await b.close()})();
