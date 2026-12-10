const {chromium}=require('playwright');(async()=>{const b=await chromium.launch();
const p=await b.newPage({viewport:{width:1400,height:880}});
await p.goto('http://127.0.0.1:8766/dist/');await p.waitForTimeout(800);
const r=await p.evaluate(async()=>{
 const w=document.getElementById('world');const xml=new XMLSerializer().serializeToString(w.cloneNode(true));
 const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><foreignObject width="100" height="100"><div xmlns="http://www.w3.org/1999/xhtml">${xml}</div></foreignObject></svg>`;
 const img=new Image();const u=URL.createObjectURL(new Blob([svg],{type:'image/svg+xml'}));
 return await new Promise(res=>{img.onload=()=>res('ok');img.onerror=()=>res('err '+xml.slice(0,300));img.src=u;});
});console.log(r);await b.close()})();
