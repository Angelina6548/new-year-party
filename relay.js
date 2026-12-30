/*
 * Encrypted, best-effort MQTT-over-WebSocket transport for private room links.
 * The broker sees only opaque ciphertext and random topics; it does not hold game state.
 * Direct WebRTC remains available if a relay cannot be reached.
 */
export const RELAY_URLS=[
  'wss://mqtt.eclipseprojects.io:443/mqtt',
  'wss://broker.emqx.io:8084/mqtt',
  'wss://broker.hivemq.com:8884/mqtt'
];
const te=new TextEncoder(),td=new TextDecoder();
export const randomHex=(n=16)=>Array.from(crypto.getRandomValues(new Uint8Array(n)),x=>x.toString(16).padStart(2,'0')).join('');
const bytes=s=>Uint8Array.from(s.match(/../g)||[],x=>parseInt(x,16));
const concat=(...a)=>{const b=new Uint8Array(a.reduce((n,x)=>n+x.length,0));let p=0;for(const x of a){b.set(x,p);p+=x.length}return b};
const u16=n=>Uint8Array.of(n>>8,n&255);
const str=s=>{const b=te.encode(s);return concat(u16(b.length),b)};
const encLen=n=>{const a=[];do{let x=n%128;n=Math.floor(n/128);if(n)x|=128;a.push(x)}while(n);return Uint8Array.from(a)};
const packet=(header,body=new Uint8Array())=>concat(Uint8Array.of(header),encLen(body.length),body);
const b64=b=>{let s='';for(let i=0;i<b.length;i+=8192)s+=String.fromCharCode(...b.subarray(i,i+8192));return btoa(s)};
const unb64=s=>Uint8Array.from(atob(s),x=>x.charCodeAt(0));
export async function makeCipher(secret){
 if(!/^[a-f0-9]{32}$/i.test(secret)||!crypto.subtle)throw new Error('Invalid room link');
 const raw=bytes(secret),key=await crypto.subtle.importKey('raw',raw,'AES-GCM',false,['encrypt','decrypt']);
 const hash=await crypto.subtle.digest('SHA-256',concat(te.encode('snowparty-relay-v3'),raw));
 const prefix='snowparty/v3/'+Array.from(new Uint8Array(hash).slice(0,20),x=>x.toString(16).padStart(2,'0')).join('');
 return {prefix,async seal(value){const iv=crypto.getRandomValues(new Uint8Array(12));const data=await crypto.subtle.encrypt({name:'AES-GCM',iv},key,te.encode(JSON.stringify(value)));return b64(concat(iv,new Uint8Array(data)))},
 async open(encoded){const b=unb64(encoded);if(b.length<28||b.length>4_000_000)throw Error('Invalid packet');const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:b.subarray(0,12)},key,b.subarray(12));return JSON.parse(td.decode(plain))}};
}
// Minimal MQTT 3.1.1 client. No broker credentials, retained messages or external scripts.
export class MqttSocket {
 constructor(url,topic,{onReady,onMessage,onClose,WebSocketClass=globalThis.WebSocket}={}){
  this.url=url;this.topic=topic;this.ready=false;this.closed=false;this.buffer=new Uint8Array();
  this.onReady=onReady;this.onMessage=onMessage;this.onClose=onClose;this.lastRx=Date.now();
  this.ws=new WebSocketClass(url,'mqtt');this.ws.binaryType='arraybuffer';
  this.ws.onopen=()=>this.raw(packet(0x10,concat(str('MQTT'),Uint8Array.of(4,2,0,20),str('snow-'+randomHex(8)))));
  this.ws.onmessage=e=>{this.lastRx=Date.now();if(e.data instanceof ArrayBuffer)this.parse(new Uint8Array(e.data));else if(ArrayBuffer.isView(e.data))this.parse(new Uint8Array(e.data.buffer,e.data.byteOffset,e.data.byteLength));else if(e.data?.arrayBuffer)e.data.arrayBuffer().then(b=>this.parse(new Uint8Array(b))).catch(()=>this.close())};
  this.ws.onerror=()=>this.close();
  this.ws.onclose=()=>this.close();
  this.ping=setInterval(()=>{if(Date.now()-this.lastRx>45000){this.close();return}if(this.ready)this.raw(packet(0xc0))},10000);
 }
 raw(p){if(!this.closed&&this.ws.readyState===1)this.ws.send(p);}
 publish(topic,payload){if(!this.ready||this.closed)return false;this.raw(packet(0x30,concat(str(topic),te.encode(payload))));return true}
 parse(chunk){
  if(this.closed)return;this.buffer=concat(this.buffer,chunk);let i=0;
  while(i<this.buffer.length){let p=i+1,n=0,m=1,count=0,v;do{if(p>=this.buffer.length){this.buffer=this.buffer.slice(i);return}v=this.buffer[p++];n+=(v&127)*m;m*=128;if(++count>4){this.close();return}}while(v&128);
   if(p+n>this.buffer.length){this.buffer=this.buffer.slice(i);return}const header=this.buffer[i],body=this.buffer.subarray(p,p+n);i=p+n;const kind=header>>4;
   if(kind===2){if(body.length!==2||body[1]!==0){this.close();return}this.raw(packet(0x82,concat(u16(1),str(this.topic),Uint8Array.of(0))))}
   else if(kind===9){if(body.length<3||body[2]===128){this.close();return}if(!this.ready){this.ready=true;this.onReady?.()}}
   else if(kind===3&&body.length>=2){const n=(body[0]<<8)|body[1];const qos=(header>>1)&3;const start=2+n+(qos?2:0);if(start<=body.length){const topic=td.decode(body.subarray(2,2+n));if(qos===1)this.raw(packet(0x40,body.subarray(2+n,4+n)));this.onMessage?.(topic,td.decode(body.subarray(start)))}}
   else if(kind===14){this.close();return}
  }
  this.buffer=this.buffer.slice(i);
 }
 close(){if(this.closed)return;this.closed=true;this.ready=false;clearInterval(this.ping);try{this.ws.close()}catch{}this.onClose?.()}
}
function orderedSender(socket,cipher){let q=Promise.resolve();return(topic,value)=>{q=q.then(async()=>{if(socket.closed)return;const data=await cipher.seal(value);socket.publish(topic,data)}).catch(()=>{})}}
const safeId=s=>typeof s==='string'&&/^[a-f0-9]{32}$/.test(s);
export async function startRelayHost(secret,{register,onReady,onStatus=()=>{},urls=RELAY_URLS,Socket=MqttSocket}={}){
 const cipher=await makeCipher(secret),host=cipher.prefix+'/host';
 let stopped=false;const slots=new Map(),retry=new Set(),connections=new Map();
 function connect(url){
  if(stopped)return;let socket,send,read=Promise.resolve();
  const got=payload=>{read=read.then(async()=>{if(stopped||socket.closed)return;let v;try{v=await cipher.open(payload)}catch{return}if(!safeId(v?.sid))return;
   const sid=v.sid,to=cipher.prefix+'/p/'+sid;
   if(v.t==='probe'){send(to,{t:'available',sid});return}
   let entry=connections.get(sid);
   if(v.t==='join'&&!entry){
    if(connections.size>=48||!v.msg||v.msg.type!=='join')return;
    let dataHandler,closeHandler;const t={send:msg=>send(to,{t:'data',sid,msg}),onData:f=>dataHandler=f,onClose:f=>closeHandler=f,close:()=>{connections.delete(sid);closeHandler?.()}};
    entry={transport:t,dispatch:m=>dataHandler?.(m),socket,last:Date.now()};
    connections.set(sid,entry);register(t);
   }
   if(!entry||entry.socket!==socket)return;entry.last=Date.now();
   if(v.t==='ping'){send(to,{t:'pong',sid});return}
   if(v.t==='leave'){entry.transport.close();return}
   if((v.t==='join'||v.t==='data')&&v.msg)entry.dispatch(v.msg);
  }).catch(()=>{})};
  try{
   socket=new Socket(url,host,{onReady:()=>{onReady();onStatus('relay-ready')},onMessage:(_,data)=>got(data),onClose:()=>{
    slots.delete(url);for(const [sid,e] of connections)if(e.socket===socket)e.transport.close();if(stopped)return;const timer=setTimeout(()=>{retry.delete(timer);connect(url)},3500);retry.add(timer)
   }});send=orderedSender(socket,cipher);slots.set(url,socket)
  }catch{if(!stopped){const timer=setTimeout(()=>{retry.delete(timer);connect(url)},4000);retry.add(timer)}}
 }
 for(const url of urls)connect(url);
 const lease=setInterval(()=>{for(const e of connections.values())if(Date.now()-e.last>42000)e.transport.close()},5000);
 return ()=>{stopped=true;clearInterval(lease);for(const timer of retry)clearTimeout(timer);for(const s of slots.values())s.close();slots.clear();for(const e of connections.values())e.transport.close();connections.clear()}
}
export async function connectRelayPlayer(secret,{onData,onClose,signal,urls=RELAY_URLS,Socket=MqttSocket,timeoutMs=6500}={}){
 const cipher=await makeCipher(secret),host=cipher.prefix+'/host';
 if(signal?.aborted)throw Error('Cancelled');
 return new Promise((resolve,reject)=>{
  let chosen=null,finished=false,probeTimer,heartTimer,deadline,lastRx=Date.now();const slots=new Set();
  function cleanup(){clearInterval(probeTimer);clearInterval(heartTimer);clearTimeout(deadline);for(const s of slots)s.socket.close();slots.clear();signal?.removeEventListener('abort',abort)}
  function fail(err){if(finished)return;finished=true;cleanup();reject(err)}
  function abort(){if(chosen){chosen.send(host,{t:'leave',sid:chosen.sid});cleanup()}else fail(Error('Cancelled'))}
  function select(slot){
   if(chosen||finished)return;chosen=slot;finished=true;clearTimeout(deadline);clearInterval(probeTimer);
   for(const s of [...slots])if(s!==slot){slots.delete(s);s.socket.close()}
   lastRx=Date.now();heartTimer=setInterval(()=>{if(Date.now()-lastRx>35000){slot.socket.close();return}slot.send(host,{t:'ping',sid:slot.sid})},5000);
   resolve({kind:'relay',send:msg=>slot.send(host,{t:msg.type==='join'?'join':'data',sid:slot.sid,msg}),close:()=>{signal?.removeEventListener('abort',abort);if(!slot.socket.closed)slot.send(host,{t:'leave',sid:slot.sid});clearInterval(heartTimer);setTimeout(()=>slot.socket.close(),200)}})
  }
  for(const url of urls){
   const sid=randomHex(),topic=cipher.prefix+'/p/'+sid;let socket,send,slot,read=Promise.resolve();
   try{
    socket=new Socket(url,topic,{onReady:()=>send(host,{t:'probe',sid}),onMessage:(_,payload)=>{read=read.then(async()=>{let v;try{v=await cipher.open(payload)}catch{return}if(v?.sid!==sid)return;if(v.t==='available'){select(slot);return}if(chosen===slot){lastRx=Date.now();if(v.t==='data')onData?.(v.msg)}}).catch(()=>{})},onClose:()=>{if(chosen===slot){clearInterval(heartTimer);signal?.removeEventListener('abort',abort);onClose?.()}}});
    send=orderedSender(socket,cipher);slot={sid,socket,send};slots.add(slot)
   }catch{}
  }
  probeTimer=setInterval(()=>{for(const s of slots)if(s.socket.ready)s.send(host,{t:'probe',sid:s.sid})},1300);
  deadline=setTimeout(()=>fail(Error('Relay unavailable')),timeoutMs);signal?.addEventListener('abort',abort,{once:true});
 })
}
