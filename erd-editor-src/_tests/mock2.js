(() => {
  const P='mockdb:';
  const read=(p)=>{const v=localStorage.getItem(P+p);return v?JSON.parse(v):null};
  const subs=new Set();
  const bc=new BroadcastChannel('mockdb');
  const notify=()=>subs.forEach(f=>f());
  bc.onmessage=()=>notify();
  const lat=()=>new Promise(r=>setTimeout(r,20+Math.random()*80));
  const snapDoc=(p,d)=>({id:p.split('/').pop(),exists:!!d,data:()=>d||undefined,metadata:{fromCache:false,hasPendingWrites:false}});
  const docRef=(p)=>({path:p,id:p.split('/').pop(),
    get:async()=>{await lat();return snapDoc(p,read(p))},
    set:async(b)=>{await lat();localStorage.setItem(P+p,JSON.stringify(b));bc.postMessage(1);notify()},
    delete:async()=>{await lat();localStorage.removeItem(P+p);bc.postMessage(1);notify()},
    onSnapshot:(next)=>{let last;const f=()=>{const v=localStorage.getItem(P+p);if(v!==last){last=v;next(snapDoc(p,v?JSON.parse(v):null))}};subs.add(f);setTimeout(f,30);return()=>subs.delete(f)}});
  const coll=(c)=>{let ord=null,lim=1000;const list=()=>{const pre=P+c+'/';let keys=Object.keys(localStorage).filter(k=>k.startsWith(pre)&&k.slice(pre.length).indexOf('/')<0);
      let docs=keys.map(k=>snapDoc(k.slice(P.length),JSON.parse(localStorage.getItem(k))));if(ord)docs.sort((a,b)=>(b.data()[ord[0]]||0)-(a.data()[ord[0]]||0));return docs.slice(0,lim)};
    const q={orderBy:(f,d)=>{ord=[f,d];return q},limit:(n)=>{lim=n;return q},
    get:async()=>{await lat();const docs=list();return{docs,size:docs.length,empty:!docs.length,docChanges:()=>[],metadata:{fromCache:false}}},
    onSnapshot:(next)=>{let prev=new Map();let first=true;const f=()=>{const docs=list();const cur=new Map(docs.map(d=>[d.id,JSON.stringify(d.data())]));
      const ch=[];for(const d of docs){const o=prev.get(d.id);if(o===undefined)ch.push({type:'added',doc:d});else if(o!==cur.get(d.id))ch.push({type:'modified',doc:d})}
      for(const [id,v] of prev)if(!cur.has(id))ch.push({type:'removed',doc:snapDoc(c+'/'+id,JSON.parse(v))});
      if(ch.length||first){first=false;prev=cur;next({docs,size:docs.length,empty:!docs.length,docChanges:()=>ch,metadata:{fromCache:false,hasPendingWrites:false}})}};
      subs.add(f);setTimeout(f,30);return()=>subs.delete(f)},
    doc:(id)=>docRef(c+'/'+id)};return q};
  const db={doc:docRef,collection:coll};
  // room
  const me=Math.random().toString(36).slice(2,8);const rb=new BroadcastChannel('mockroom');const peers=new Map();let myPres={};const pcb=[];const tcb={};
  const emitPeers=()=>{const list=[{peer:me,isMe:true,sameTab:true,kind:'viewer',presence:myPres},...[...peers.entries()].map(([id,p])=>({peer:id,isMe:false,sameTab:false,kind:'viewer',presence:p}))];pcb.forEach(f=>f({peers:list}))};
  rb.onmessage=(e)=>{const m=e.data;if(m.t==='pres'){peers.set(m.id,m.p);emitPeers();if(m.hello)rb.postMessage({t:'pres',id:me,p:myPres})}else if(m.t==='ev'){(tcb[m.topic]||[]).forEach(f=>f({data:m.data,from:m.id}))}};
  const room={presence:async(p)=>{myPres={...p};rb.postMessage({t:'pres',id:me,p:myPres});emitPeers()},onPeers:(f)=>{pcb.push(f);setTimeout(emitPeers,10);return()=>{}},
    emit:async(topic,data)=>{rb.postMessage({t:'ev',topic,data,id:me})},on:(topic,f)=>{(tcb[topic]||=[]).push(f);return()=>{}}};
  setTimeout(()=>rb.postMessage({t:'pres',id:me,p:myPres,hello:1}),50);
  const downloads={save:async({filename,data})=>{let b=data;if(typeof b==='string')b=new Blob([b]);const ab=new Uint8Array(await b.arrayBuffer());window.__saved=window.__saved||[];window.__saved.push({filename,bytes:Array.from(ab)});return {ok:true};}};
  window.claude={use:async(n)=>n==='db'?db:n==='room'?room:n==='downloads'?downloads:null};
})();
