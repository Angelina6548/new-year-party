import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Game,clean,matchesAnswer} from '../engine.js';
import {CATEGORIES,BANK,BANK_SIZE,BOARD_SIZE,createDeck,recordSeen} from '../questions.js';
const setup=()=>{let t=1000;let g=new Game(CATEGORIES,{code:'TEST12',limit:12,now:()=>t});assert.equal(g.join({id:'a',name:'A',avatar:0}),null);assert.equal(g.join({id:'b',name:'B',avatar:1}),null);return {g,advance:n=>{t+=n;g.tick()}}}
test('Eight packs have five difficulty levels and valid answers',()=>{assert.equal(CATEGORIES.length,8);for(const c of CATEGORIES){assert.equal(c.rows.length,5);for(const q of c.rows){assert.ok(q.answer);assert.ok(q.prompt)}}});
test('Minimum two players, ready countdown and automatic start',()=>{let {g,advance}=setup();g.ready('a');advance(4000);assert.equal(g.phase,'lobby');g.ready('b');advance(2999);assert.equal(g.phase,'lobby');advance(1);assert.equal(g.phase,'board');assert.ok(g.turn)});
test('Only the active player selects; both can answer; scores and next turn',()=>{let {g,advance}=setup();g.start();let turn=g.turn,other=turn==='a'?'b':'a';assert.equal(g.choose(other,'know',0),false);assert.equal(g.choose(turn,'know',0),true);assert.equal(g.view('a').round.answer,undefined);assert.equal(g.answer('a',g.round.q.answer),true);assert.equal(g.answer('a',g.round.q.answer),false);assert.equal(g.answer('b',g.round.options.find(x=>x!==g.round.q.answer)),true);assert.equal(g.phase,'reveal');assert.equal(g.players[0].score,10);assert.equal(g.players[1].score,0);advance(6500);assert.equal(g.phase,'board');assert.equal(g.turn,other);assert.equal(g.choose(other,'know',0),false)});
test('Drawing: private secret, validated strokes, repeat guessing, artist reward with two',()=>{let {g}=setup();g.start();g.choose(g.turn,'draw',2);let artist=g.round.artist,guess=artist==='a'?'b':'a';assert.equal(g.view(guess).round.secret,undefined);assert.ok(g.view(artist).round.secret);assert.equal(g.stroke(guess,{type:'clear'}),false);assert.equal(g.stroke(artist,{type:'line',coords:[0,0,.4,.8],color:'#102338',width:5}),true);assert.equal(g.answer(artist,g.round.q.answer),false);assert.equal(g.answer(guess,'не знаю'),true);assert.equal(g.phase,'round');assert.equal(g.answer(guess,g.round.q.answer),true);assert.equal(g.phase,'reveal');assert.deepEqual(g.players.map(p=>p.score),[30,30])});
test('Timeout and short game finalization',()=>{let {g,advance}=setup();g.start();for(let i=0;i<12;i++){let c=CATEGORIES[Math.floor(i/5)],level=i%5;g.choose(g.turn,c.id,level);advance(70000);assert.equal(g.phase,'reveal');advance(6500)}assert.equal(g.phase,'end');assert.equal(g.history.length,12)});
test('Player reconnects, and nickname processing/normalization works',()=>{let {g}=setup();g.start();g.disconnect('a');assert.equal(g.join({id:'a',name:'A',avatar:0}),null);assert.ok(g.active().find(x=>x.id==='a'));assert.equal(clean('  Ёлки! '),'елки');assert.ok(g.join({id:'c',name:'C',avatar:2}))});
test('Duplicate ready and draw guess commands are idempotent and stale answers cannot affect next question',()=>{
 let {g,advance}=setup();const cmd={type:'ready',ready:true,actionId:'same-ready',key:'lobby:0::'};
 assert.equal(g.action('a',cmd).ok,true);assert.equal(g.action('a',cmd).ok,true);assert.equal(g.players[0].ready,true);
 g.ready('b',true);advance(3000);assert.equal(g.phase,'board');
 let choose={type:'choose',cat:'draw',level:0,actionId:'choose',key:'board:0::'};
 assert.equal(g.action(g.turn,choose).ok,true);
 const guess=g.round.artist==='a'?'b':'a',miss={type:'answer',value:'неверный ответ',actionId:'guess',key:'round:0:draw:0'};
 assert.equal(g.action(guess,miss).ok,true);assert.equal(g.action(guess,miss).ok,true);assert.equal(g.round.attempts[guess],1);
 advance(70000);advance(6500);assert.equal(g.phase,'board');assert.equal(g.action(guess,{...miss,actionId:'stale'}).ok,false);
});
test('Screen network loss freezes round timer; reconnect continues with the same question and score',()=>{
 let {g,advance}=setup();g.start();g.choose(g.turn,'know',0);const deadline=g.deadline;
 advance(3000);g.setNetworkOnline(false);const frozen=g.pausedAt;advance(90000);
 assert.equal(g.phase,'round');assert.equal(g.pausedAt,frozen);
 g.setNetworkOnline(true);assert.equal(g.deadline,deadline+90000);assert.equal(g.phase,'round');
 assert.equal(g.answer('a',g.round.q.answer),true);
});
test('Two-player game pauses rather than ending the drawing when a phone disconnects',()=>{
 let {g,advance}=setup();g.start();g.choose(g.turn,'draw',0);
 const artist=g.round.artist,guess=artist==='a'?'b':'a',answer=g.round.q.answer,before=g.deadline;
 g.disconnect(artist);assert.equal(g.phase,'round');assert.equal(g.pauseReason,'players');
 advance(60000);assert.equal(g.phase,'round');
 const p=g.players.find(x=>x.id===artist);g.join({id:artist,name:p.name,avatar:p.avatar});assert.equal(g.pausedAt,null);assert.equal(g.deadline,before+60000);
 assert.equal(g.answer(guess,answer),true);assert.equal(g.phase,'reveal');
});
test('Drawing state can omit unchanged strokes; sequence remains ordered across clearing',()=>{
 let {g}=setup();g.start();g.choose(g.turn,'draw',0);const artist=g.round.artist;
 const seg={type:'line',coords:[0,0,.4,.8],color:'#102338',width:5};
 assert.equal(g.stroke(artist,seg),true);let copy=g.view(artist);
 assert.equal(g.stroke(artist,{type:'clear'}),true);assert.equal(g.stroke(artist,seg),true);
 assert.equal(copy.round.strokes.length,1);assert.equal(g.view(artist).round.strokeSeq,3);
 assert.equal(g.view(artist,{includeStrokes:false}).round.strokes,undefined);
});
test('Automatic board choice still activates after the network grace period',()=>{
 let {g,advance}=setup();g.start();advance(31201);assert.equal(g.phase,'round');assert.equal(g.used.length,1);
});

import {existsSync,readFileSync} from 'node:fs';
test('120 distinct bank entries, 40 cells, three variants per level and 45 valid JPEG media files',()=>{
 assert.equal(BANK_SIZE,120);assert.equal(BOARD_SIZE,40);
 const ids=new Set(),pictures=new Set();
 for(const c of BANK){assert.equal(c.levels.length,5);const titles=new Set();for(const level of c.levels){assert.equal(level.length,3);for(const q of level){assert.ok(!ids.has(q.uid));ids.add(q.uid);assert.ok(q.prompt&&q.answer);if(q.image){assert.ok(!pictures.has(q.image));pictures.add(q.image);const file=new URL('../'+q.image,import.meta.url);assert.ok(existsSync(file));const bytes=readFileSync(file);assert.equal(bytes[0],255);assert.equal(bytes[1],216);assert.ok(q.source);assert.ok(!titles.has(q.answer));titles.add(q.answer)}}}}
 assert.equal(pictures.size,45);
});
test('Three full games on the same browser have no repeats, next game cycles',()=>{
 const map=new Map(),storage={getItem:k=>map.get(k),setItem:(k,v)=>map.set(k,v)},ids=new Set();
 for(let game=0;game<3;game++){const deck=createDeck({storage,random:()=>0});for(const c of deck)for(const q of c.rows){assert.ok(!ids.has(q.uid));ids.add(q.uid);recordSeen(q,storage)}}
 assert.equal(ids.size,120);assert.equal(createDeck({storage,random:()=>0}).flatMap(c=>c.rows).length,40);
});
test('Tolerant typed answers but no fuzzy choice, short-word or number guessing',()=>{
 const q={kind:'film',answer:'Зимняя сказочная история',aliases:['Зимняя история']};
 assert.ok(matchesAnswer(q,'Зимняя сказочня исотрия'));assert.ok(matchesAnswer(q,'ЗИМНЯЯ ИСТОРИЯ!'));
 assert.ok(matchesAnswer({kind:'text',answer:'северный'},'севреный'));assert.ok(!matchesAnswer({kind:'text',answer:'кот'},'кит'));
 assert.ok(!matchesAnswer({kind:'text',answer:'2027'},'2026'));assert.ok(!matchesAnswer({kind:'choice',answer:'северный'},'севреный'));
 assert.ok(!matchesAnswer({kind:'film',answer:'Фильм 2'},'Фильм 3'));
});
test('Full game has exactly 40 rounds and records each played cell',()=>{
 let time=1000,seen=new Set();const g=new Game(CATEGORIES,{code:'FULL40',now:()=>time,onQuestion:q=>seen.add(q.uid)});
 g.join({id:'a',name:'A',avatar:0});g.join({id:'b',name:'B',avatar:1});g.start();
 for(const c of CATEGORIES)for(let l=0;l<5;l++){assert.ok(g.choose(g.turn,c.id,l));if(c.id==='object')assert.ok(g.view('a').round.crop>=1);time+=70000;g.tick();time+=6500;g.tick()}
 assert.equal(g.phase,'end');assert.equal(g.history.length,40);assert.equal(seen.size,40);
});
