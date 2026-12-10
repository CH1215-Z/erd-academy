const {chromium}=require('playwright');(async()=>{const b=await chromium.launch();
const p=await b.newPage({viewport:{width:1400,height:880}});p.on('console',m=>console.log('C',m.text()));
await p.goto('http://127.0.0.1:8766/dist/');await p.waitForTimeout(800);
const r=await p.evaluate(async()=>{
 const out=[];for(const sh of document.styleSheets){try{out.push(sh.href+' '+sh.cssRules.length)}catch(e){out.push('ERR '+sh.href+e.message)}}
 return out;});console.log(r);
const r2=await p.evaluate(async()=>{const orig=window.Image;let svgText='';const OB=window.Blob;
 return 'x'});
await b.close()})();
