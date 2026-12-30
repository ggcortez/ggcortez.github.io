const root=self.registration.scope,size=28613319;
let probe;
self.addEventListener('install',e=>e.waitUntil(self.skipWaiting()));
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));
self.addEventListener('message',e=>{
  if(!e.source||new URL(e.source.url).pathname!=='/receiver.html'||!e.ports[0])return;
  const {id,phase,blob}=e.data;
  if(phase!=='10X'||!/^[a-f0-9]{32}$/.test(id))return;
  const port=e.ports[0];
  let at=0,waiting;
  const send=kind=>port.postMessage({id,kind,at});
  port.onmessage=e=>{
    const m=e.data;
    if(!waiting||m.id!==id||m.at!==at||!(m.b instanceof ArrayBuffer)||m.b.byteLength!==Math.min(size-at,1048576))return send('error');
    at+=m.b.byteLength;
    if(at===size||at===1048576||at%8388608===0)send('received');
    const done=waiting;waiting=null;done(new Uint8Array(m.b));
  };
  probe={id,blob,send,read:()=>new Promise((ok,fail)=>{
    const timer=setTimeout(()=>{waiting=null;send('error');fail(Error());},18000);
    waiting=b=>{clearTimeout(timer);ok(b);};send('need');
  })};
  send('armed');
});
self.addEventListener('fetch',e=>{
  if(!probe)return;
  const p=probe,url=e.request.url;
  if(url===root){
    const html=`<style>body{margin:0}video{width:100%;height:100%}</style><video muted playsinline></video><script>
    const v=document.querySelector('video');
    const tell=step=>parent.postMessage({step,id:'${p.id}',pos:v.currentTime,frames:v.getVideoPlaybackQuality?v.getVideoPlaybackQuality().totalVideoFrames:v.webkitDecodedFrameCount,code:v.error?v.error.code:0},location.origin);
    (async()=>{
      if(!navigator.serviceWorker.controller)throw Error();
      tell('controlled');
      if((await (await fetch('./prime')).text())!=='ready')throw Error();
      v.onplaying=()=>tell('playing');
      v.onended=()=>tell('ended');
      v.onerror=()=>tell('failed');
      let last=0;
      v.ontimeupdate=()=>{if(v.currentTime-last>2){last=v.currentTime;tell('progress');}};
      v.muted=true;
      if(${p.blob===true}){
        const b=await (await fetch('./clip')).arrayBuffer();
        const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b)),x=>x.toString(16).padStart(2,'0')).join('');
        if(hash!=='6323b0470fae460e239d5a8ce24fa85d817259375111233969aa8e376ff94d88')throw Error();
        tell('verified');
        v.src=URL.createObjectURL(new Blob([b],{type:'video/mp4'}));
      }else v.src='./clip';
      await v.play();
    })().catch(()=>tell('failed'));
    </script>`;
    e.respondWith(new Response(html,{headers:{'Content-Type':'text/html','Cache-Control':'no-store'}}));
  }else if(url===root+'prime'&&!p.started){
    p.started=true;
    e.respondWith(p.read().then(b=>{p.first=b;return new Response('ready');}));
  }else if(url===root+'clip'&&p.first&&!p.used){
    p.used=true;p.send('clip');
    let n=0;
    const stream=new ReadableStream({async pull(c){
      const b=p.first||await p.read();p.first=null;
      n+=b.byteLength;c.enqueue(b);
      if(n===size)c.close();
    },cancel(){p.send('cancel');}});
    const partial=e.request.headers.get('Range')==='bytes=0-';
    const headers={'Content-Type':'video/mp4','Content-Length':String(size),'Cache-Control':'no-store'};
    if(partial)headers['Content-Range']='bytes 0-'+(size-1)+'/'+size;
    e.respondWith(new Response(stream,{status:partial?206:200,headers}));
  }
});
