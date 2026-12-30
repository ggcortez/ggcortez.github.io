const root=self.registration.scope,size=863797827,unit=1048576;
let probe;
self.addEventListener('install',e=>e.waitUntil(self.skipWaiting()));
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));
self.addEventListener('message',e=>{
  if(!e.source||new URL(e.source.url).pathname!=='/receiver.html'||!e.ports[0])return;
  const {id,phase,seek}=e.data;
  if(phase!=='10Y'||!/^[a-f0-9]{32}$/.test(id))return;
  const port=e.ports[0];
  let waiting,chain=Promise.resolve(),seq=0;
  const send=(kind,at=0,gen=0)=>port.postMessage({id,kind,at,gen});
  port.onmessage=e=>{
    const m=e.data;
    if(!waiting||m.id!==id||m.gen!==waiting.gen||m.at!==waiting.at||!(m.b instanceof ArrayBuffer)||m.b.byteLength!==Math.min(size-m.at,unit))return send('error');
    const w=waiting;waiting=null;clearTimeout(w.timer);w.ok(new Uint8Array(m.b));
  };
  probe={id,seek,send,next:()=>++seq,read:(at,g)=>{
    const result=chain.then(()=>g.dead?null:new Promise((ok,fail)=>{
      const timer=setTimeout(()=>{waiting=null;send('error',at,g.n);fail(Error());},20000);
      waiting={ok,at,gen:g.n,timer};send('need',at,g.n);
    }));
    chain=result.then(()=>{},()=>{});return result;
  }};
  send('armed');
});
self.addEventListener('fetch',e=>{
  if(!probe)return;
  const p=probe,url=e.request.url;
  if(url===root){
    const html=`<style>body{margin:0}video{width:100%;height:100%}</style><video muted playsinline></video><script>
    const v=document.querySelector('video'),targets=${p.seek===true?'[213,35,276]':'[]'};
    let index=0,goal=0,prev=-1,threshold=10;
    const tell=step=>{
      const q=v.getVideoPlaybackQuality?v.getVideoPlaybackQuality():{};
      parent.postMessage({step,id:'${p.id}',pos:v.currentTime,frames:q.totalVideoFrames||v.webkitDecodedFrameCount,dropped:q.droppedVideoFrames,goal,index,code:v.error?v.error.code:0},location.origin);
    };
    v.onplaying=()=>tell('playing');
    v.onended=()=>tell(v.currentTime>=299.5&&index===targets.length?'ended':'failed');
    v.onerror=()=>tell('failed');
    v.onwaiting=()=>tell('waiting');
    v.onseeked=()=>tell('seeked');
    v.ontimeupdate=()=>{
      if(v.seeking||v.paused)return;
      if(Math.abs(v.currentTime-prev)>=3){prev=v.currentTime;tell('progress');}
      if(index<targets.length&&v.currentTime>=threshold){
        goal=targets[index++];threshold=goal+9;tell('seek');v.currentTime=goal;
      }
    };
    if(navigator.serviceWorker.controller)tell('controlled');
    v.muted=true;v.src='./clip';v.play().catch(()=>tell('failed'));
    </script>`;
    e.respondWith(new Response(html,{headers:{'Content-Type':'text/html','Cache-Control':'no-store'}}));
  }else if(url===root+'clip'){
    const range=e.request.headers.get('Range'),m=/^bytes=(\d+)-(\d*)$/.exec(range);
    let at=m?+m[1]:0;
    const end=m&&m[2]?Math.min(size,+m[2]+1):size;
    if((range&&!m)||at>=end)return e.respondWith(new Response(null,{status:416,headers:{'Content-Range':'bytes */'+size}}));
    const g={n:p.next(),dead:false};
    const headers={'Content-Type':'video/mp4','Content-Length':String(end-at),'Cache-Control':'no-store','Accept-Ranges':'bytes'};
    if(m)headers['Content-Range']='bytes '+at+'-'+(end-1)+'/'+size;
    p.send('clip',at,g.n);
    const stream=new ReadableStream({async pull(c){
      const offset=at-at%unit;
      const b=await p.read(offset,g);
      if(g.dead)return;
      const part=b.subarray(at-offset,Math.min(end-offset,b.length));
      at+=part.length;c.enqueue(part);
      if(at===end){c.close();p.send('received',at,g.n);}
    },cancel(){g.dead=true;p.send('cancel',at,g.n);}});
    e.respondWith(new Response(e.request.method==='HEAD'?null:stream,{status:m?206:200,headers}));
  }
});
