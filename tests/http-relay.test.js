import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {startHttpHost,connectHttpPlayer,HTTPS_RELAY} from '../http-relay.js';
import {randomHex} from '../relay.js';
import worker from '../server/worker.js';

const waitUntil=async(fn,ms=12000)=>{const end=Date.now()+ms;while(Date.now()<end){if(fn())return;await new Promise(r=>setTimeout(r,50))}assert.fail('Timeout waiting for messages')};
function mockD1(){
 const sql=new DatabaseSync(':memory:');
 sql.exec(readFileSync(new URL('../server/schema.sql',import.meta.url),'utf8'));
 const db={prepare(query){return {bind(...args){const s=sql.prepare(query);return {first:async()=>s.get(...args),all:async()=>({results:s.all(...args)}),run:async()=>s.run(...args)}}}},batch:async(list)=>{sql.exec('BEGIN');try{for(const s of list)await s.run();sql.exec('COMMIT')}catch(e){sql.exec('ROLLBACK');throw e}}};
 return {db,close:()=>sql.close()};
}
async function runTransport(fetcher,endpoint,timeout=14000){
 const secret=randomHex(),connections=[],players=[],received=[],commands=[];
 let ready=false,stop;
 try{
  stop=await startHttpHost(secret,{fetcher,endpoint,onReady:()=>ready=true,register:t=>{connections.push(t);t.onData(m=>{commands.push(m);if(m.type==='join')t.send({type:'state',state:{name:m.profile.name}});else t.send({type:'ack',value:m.value})});t.onClose(()=>{})}});
  await waitUntil(()=>ready,timeout);
  const a=await connectHttpPlayer(secret,{fetcher,endpoint,onData:m=>received.push(['a',m])});players.push(a);
  const b=await connectHttpPlayer(secret,{fetcher,endpoint,onData:m=>received.push(['b',m])});players.push(b);
  a.send({type:'join',profile:{name:'A'}});b.send({type:'join',profile:{name:'B'}});
  await waitUntil(()=>received.length>=2,timeout);
  assert.equal(connections.length,2);
  assert.deepEqual(received.find(x=>x[0]==='a')[1],{type:'state',state:{name:'A'}});
  assert.deepEqual(received.find(x=>x[0]==='b')[1],{type:'state',state:{name:'B'}});
  a.send({type:'answer',value:'test'});b.send({type:'stroke',value:'line'});
  await waitUntil(()=>received.filter(x=>x[1].type==='ack').length===2,timeout);
  assert.equal(commands.filter(x=>x.type==='answer').length,1);
 }finally{for(const p of players)p.close();await new Promise(r=>setTimeout(r,700));stop?.()}
}
test('HTTPS server with SQL: two independent phones can join and exchange messages',async()=>{
 const {db,close}=mockD1();
 try{await runTransport((url,init)=>worker.fetch(new Request(url,init),{DB:db}), 'https://local.test')}finally{close()}
});
test('Live public HTTPS relay: two independent clients can join and exchange messages',{skip:!process.env.SNOW_RELAY_LIVE&&!process.env.GITHUB_ACTIONS,timeout:65000},async()=>{
 const fetcher=(url,init)=>fetch(url,{...init,headers:{...init?.headers,Origin:'https://angelina6548.github.io'}});
 const health=await fetch(HTTPS_RELAY+'/api/health',{headers:{Origin:'https://angelina6548.github.io'},signal:AbortSignal.timeout(10000)});
 assert.equal(health.status,200);assert.equal(health.headers.get('access-control-allow-origin'),'https://angelina6548.github.io');
 assert.equal((await health.json()).version,4);
 await runTransport(fetcher,HTTPS_RELAY,25000);
});
test('Screen keeps the same room and queued messages through a temporary internet outage',{timeout:26000},async()=>{
 const {db,close}=mockD1(),secret=randomHex(),endpoint='https://local.test',status=[],received=[];
 let offline=false,stop,player,transport;
 const direct=(url,init)=>worker.fetch(new Request(url,init),{DB:db});
 const unreliable=(url,init)=>{if(offline)throw Error('simulated outage');return direct(url,init)};
 try{
  stop=await startHttpHost(secret,{fetcher:unreliable,endpoint,onStatus:x=>status.push(x),register:t=>{transport=t;t.onData(m=>{if(m.type==='join')t.send({type:'state'});else t.send({type:'ack',value:m.value})});t.onClose(()=>{})}});
  player=await connectHttpPlayer(secret,{fetcher:direct,endpoint,onData:m=>received.push(m)});
  player.send({type:'join',profile:{name:'A'}});
  await waitUntil(()=>received.some(x=>x.type==='state'));
  offline=true;
  await waitUntil(()=>status.includes(false),12000);
  player.send({type:'answer',value:'kept'});
  offline=false;
  await waitUntil(()=>status.includes(true)&&received.some(x=>x.value==='kept'),12000);
  assert.ok(transport);
 }finally{player?.close();await new Promise(r=>setTimeout(r,500));stop?.();close()}
});
test('Twelve independent clients receive their own state without duplicated commands',{timeout:30000},async()=>{
 const {db,close}=mockD1(),secret=randomHex(),endpoint='https://local.test',players=[],got=new Map(),commands=[];
 const fetcher=(url,init)=>worker.fetch(new Request(url,init),{DB:db});let stop;
 try{
  stop=await startHttpHost(secret,{fetcher,endpoint,register:t=>{t.onData(m=>{if(m.type==='join')t.send({type:'state',name:m.profile.name});else{commands.push(m.value);t.send({type:'ack',value:m.value})}});t.onClose(()=>{})}});
  await Promise.all(Array.from({length:12},async(_,i)=>{const a=await connectHttpPlayer(secret,{fetcher,endpoint,onData:m=>{const list=got.get(i)||[];list.push(m);got.set(i,list)}});players[i]=a;a.send({type:'join',profile:{name:'Tester'+i}})}));
  await waitUntil(()=>got.size===12,15000);
  for(let i=0;i<12;i++){assert.equal(got.get(i)[0].name,'Tester'+i);players[i].send({type:'answer',value:String(i)})}
  await waitUntil(()=>[...got.values()].every(list=>list.length>=2),15000);
  assert.equal(commands.length,12);assert.equal(new Set(commands).size,12)
 }finally{for(const p of players)p?.close();await new Promise(r=>setTimeout(r,600));stop?.();close()}
});
