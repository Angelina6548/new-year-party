import {test} from 'node:test';
import assert from 'node:assert/strict';
import {MqttSocket,makeCipher,randomHex,startRelayHost,connectRelayPlayer} from '../relay.js';
const wait=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn){for(let i=0;i<200;i++){if(fn())return;await wait(5)}assert.fail('Timed out')}
test('Room encryption hides names and rejects a different secret',async()=>{
 const a=await makeCipher(randomHex()),b=await makeCipher(randomHex());
 const payload={type:'join',name:'Private player'};
 const sealed=await a.seal(payload);assert.ok(!sealed.includes(payload.name));assert.deepEqual(await a.open(sealed),payload);
 await assert.rejects(b.open(sealed));assert.notEqual(a.prefix,b.prefix);
});
test('MQTT WebSocket handshake, subscription and binary publishing',async()=>{
 class FakeWS {
  constructor(url,protocol){this.url=url;this.protocol=protocol;this.readyState=1;this.sent=[];queueMicrotask(()=>this.onopen())}
  send(data){this.sent.push(new Uint8Array(data))}
  receive(data){this.onmessage({data:Uint8Array.from(data).buffer})}
  close(){this.readyState=3}
 }
 let ready=false,messages=[];const s=new MqttSocket('wss://test.invalid/mqtt','snow/test',{WebSocketClass:FakeWS,onReady:()=>ready=true,onMessage:(topic,data)=>messages.push([topic,data])});
 await wait(5);assert.equal(s.ws.sent[0][0],0x10);assert.equal(s.ws.protocol,'mqtt');
 s.ws.receive([0x20,2,0,0]);assert.equal(s.ws.sent[1][0],0x82);
 s.ws.receive([0x90,3,0,1,0]);assert.ok(ready);
 assert.ok(s.publish('snow/test','hello'));const pub=s.ws.sent[2];s.ws.receive(pub.subarray(0,4));s.ws.receive(pub.subarray(4));assert.deepEqual(messages,[['snow/test','hello']]);s.close()
});
test('Encrypted relay joins two phones, supports game messages and disconnects',async()=>{
 const wires=new Set(),captured=[];
 class TestSocket{
  constructor(url,topic,handlers){this.url=url;this.topic=topic;this.h=handlers;this.closed=false;this.ready=false;wires.add(this);queueMicrotask(()=>{this.ready=true;handlers.onReady?.()})}
  publish(topic,payload){if(this.closed||!this.ready)return false;captured.push(payload);for(const socket of wires)if(socket!==this&&!socket.closed&&socket.url===this.url&&socket.topic===topic)queueMicrotask(()=>socket.h.onMessage?.(topic,payload));return true}
  close(){if(this.closed)return;this.closed=true;this.ready=false;wires.delete(this);this.h.onClose?.()}
 }
 const secret=randomHex(),connections=[],messages=[],responses=[[],[]],urls=['wss://mock-a.invalid/mqtt','wss://mock-b.invalid/mqtt'];
 const stop=await startRelayHost(secret,{urls,Socket:TestSocket,onReady:()=>{},register:t=>{connections.push(t);t.onData(m=>{messages.push(m);if(m.type==='join')t.send({type:'state',name:m.profile.name});else t.send({type:'echo',value:m.value})});t.onClose(()=>{})}});
 let a,b;try{
  [a,b]=await Promise.all([0,1].map(i=>connectRelayPlayer(secret,{urls,Socket:TestSocket,timeoutMs:1000,onData:m=>responses[i].push(m)})));
  a.send({type:'join',profile:{id:'a',name:'Player A'}});b.send({type:'join',profile:{id:'b',name:'Player B'}});
  await until(()=>responses[0].length&&responses[1].length);assert.equal(connections.length,2);
  assert.deepEqual(responses[0][0],{type:'state',name:'Player A'});assert.deepEqual(responses[1][0],{type:'state',name:'Player B'});
  a.send({type:'answer',value:'snow'});await until(()=>responses[0].length===2);assert.equal(responses[0][1].value,'snow');assert.ok(captured.every(s=>!s.includes('Player A')&&!s.includes('Player B')));
 }finally{a?.close();b?.close();await wait(250);stop()}
});
