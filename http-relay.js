/* HTTPS transport. Game state stays on the screen; the server queues encrypted messages. */
import {makeCipher,randomHex} from './relay.js?v=3';
export const HTTPS_RELAY='https://snow-party-room-relay.edgyferret256.chatgpt.site';
async function request(endpoint,path,body,fetcher,signal){
 const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),8000);
 const abort=()=>controller.abort();
 if(signal?.aborted)controller.abort();else signal?.addEventListener('abort',abort,{once:true});
 try {
  const res=await fetcher(endpoint+path,{method:'POST',headers:{'Content-Type':'text/plain;charset=UTF-8'},body:JSON.stringify(body),cache:'no-store',credentials:'omit',signal:controller.signal});
  const data=await res.json();
  if(!res.ok||!data?.ok)throw new Error(data?.error||'http-'+res.status);
  return data;
 }finally{clearTimeout(timeout);signal?.removeEventListener('abort',abort)}
}
function channel(cipher,{endpoint,fetcher,room,from,host,onData,onReady,onClose,onStatus,signal}){
 let stopped=false, busy=false,timer, cursor=0,lastSuccess=Date.now(),first=true,queue=[],serial=Promise.resolve(),seen=new Set(),pendingClose=false,healthy=true,lastTraffic=Date.now(),failures=0,watchdog;
 const controller=new AbortController();
 const stop=(notify=false)=>{if(stopped)return;stopped=true;clearTimeout(timer);clearInterval(watchdog);controller.abort();signal?.removeEventListener('abort',abort);if(notify)onClose?.()};
 const abort=()=>stop(false);
 const status=online=>{if(healthy!==online){healthy=online;onStatus?.(online)}};
 signal?.addEventListener('abort',abort,{once:true});
 function schedule(delay){if(stopped)return;clearTimeout(timer);timer=setTimeout(loop,delay)}
 function send(to,msg){
  if(stopped||pendingClose)return;
  lastTraffic=Date.now();
  serial=serial.then(async()=>{if(stopped)return;const payload=await cipher.seal(msg);if(stopped)return;queue.push({uid:randomHex(),to,payload});if(!busy)schedule(20)}).catch(()=>{});
 }
 async function loop(){
  if(stopped||busy)return;busy=true;
  const batch=[];let size=0;
  for(const item of queue){if(batch.length>=64||size+item.payload.length>650000)break;batch.push(item);size+=item.payload.length+150}
  try{
   const data=await request(endpoint,'/api/exchange',{room,from,host,cursor,out:batch},fetcher,controller.signal);
   if(stopped)return;
   lastSuccess=Date.now();failures=0;status(true);queue.splice(0,batch.length);
   if(batch.length||data.items?.length)lastTraffic=lastSuccess;
   for(const item of data.items||[]){
    cursor=Math.max(cursor,item.seq);
    if(seen.has(item.uid))continue;
    seen.add(item.uid);if(seen.size>4000)seen.delete(seen.values().next().value);
    try{const msg=await cipher.open(item.payload);await onData?.(item.sender,msg)}catch{}
   }
   if(first){first=false;onReady?.()}
   if(pendingClose&&!queue.length){stop(false);return}
   const active=Date.now()-lastTraffic<5000;
   schedule(queue.length?30:data.items?.length===64?20:from==='host'?(active?180:450):(active?280:850));
  }catch(e){
   if(stopped)return;
   failures++;if(Date.now()-lastSuccess>4000)status(false);
   // A screen is authoritative: never discard its room during a temporary VPN outage.
   if(from!=='host'&&(Date.now()-lastSuccess>32000||e.message==='room-offline')){stop(true);return}
   schedule(Math.min(3000,350*2**Math.min(3,failures)));
  }finally{busy=false}
 }
 watchdog=setInterval(()=>{if(!stopped&&Date.now()-lastSuccess>5000)status(false)},1000);
 schedule(0);
 return {send,stop,wake(){if(!busy)schedule(0)},close(){pendingClose=true;serial.then(()=>{if(!queue.length)stop();else if(!busy)schedule(10)});setTimeout(()=>stop(false),2500)}};
}
export async function startHttpHost(secret,{register,onReady,onClose,onStatus,endpoint=HTTPS_RELAY,fetcher=globalThis.fetch,signal}={}){
 const cipher=await makeCipher(secret),room=cipher.prefix.split('/').pop(),host=randomHex();
 await request(endpoint,'/api/room',{room,host},fetcher,signal);
 let channelRef,closed=false,entries=new Map(),lease,networkHealthy=true,downAt=0;
 const closeAll=()=>{clearInterval(lease);for(const entry of entries.values())entry.transport.close();entries.clear()};
 const dispatch=(sender,v)=>{
  if(!/^[a-f0-9]{32}$/.test(sender)||v?.sid!==sender)return;
  let entry=entries.get(sender);
  if(v.t==='join'&&!entry&&v.msg?.type==='join'&&entries.size<48){
   let dataHandler,closeHandler;
   const transport={send:msg=>channelRef.send(sender,{t:'data',sid:sender,msg}),onData:f=>dataHandler=f,onClose:f=>closeHandler=f,close:()=>{entries.delete(sender);closeHandler?.()}};
   entry={transport,dispatch:m=>dataHandler?.(m),last:Date.now()};entries.set(sender,entry);register(transport)
  }
  if(!entry)return;
  entry.last=Date.now();
  if(v.t==='leave'){entry.transport.close();return}
  if(v.t==='join'||v.t==='data')entry.dispatch(v.msg);
 };
 channelRef=channel(cipher,{endpoint,fetcher,room,from:'host',host,signal,onReady,onData:dispatch,onStatus:online=>{networkHealthy=online;if(!online)downAt=Date.now();else{const gap=Date.now()-downAt;for(const e of entries.values())e.last+=gap;}onStatus?.(online)},onClose:()=>{if(!closed){closed=true;closeAll();onClose?.()}}});
 lease=setInterval(()=>{if(!networkHealthy)return;for(const entry of entries.values())if(Date.now()-entry.last>45000)entry.transport.close()},5000);
 return ()=>{closed=true;channelRef.stop();closeAll()};
}
export async function connectHttpPlayer(secret,{onData,onClose,onStatus,signal,endpoint=HTTPS_RELAY,fetcher=globalThis.fetch}={}){
 const cipher=await makeCipher(secret),room=cipher.prefix.split('/').pop(),sid=randomHex();
 if(signal?.aborted)throw Error('Cancelled');
 return new Promise((resolve,reject)=>{
  let ready=false,heart,conn,timer;
  const cleanup=()=>{clearInterval(heart);clearTimeout(timer);signal?.removeEventListener('abort',abort)};
  const abort=()=>{cleanup();conn.stop();if(!ready)reject(Error('Cancelled'))};
  signal?.addEventListener('abort',abort,{once:true});
  conn=channel(cipher,{endpoint,fetcher,room,from:sid,signal,onStatus,onReady:()=>{
   if(ready)return;ready=true;clearTimeout(timer);
   heart=setInterval(()=>conn.send('host',{t:'ping',sid}),6000);
   resolve({kind:'https',wake:()=>conn.wake(),send:msg=>conn.send('host',{t:msg.type==='join'?'join':'data',sid,msg}),close:()=>{cleanup();conn.send('host',{t:'leave',sid});conn.close()}})
  },onData:(sender,v)=>{if(sender==='host'&&v?.sid===sid&&v.t==='data')onData?.(v.msg)},onClose:()=>{cleanup();if(ready)onClose?.();else reject(Error('Сервер комнаты не ответил'))}});
  timer=setTimeout(()=>{if(!ready){cleanup();conn.stop();reject(Error('Сервер комнаты недоступен'))}},17000);
 })
}
