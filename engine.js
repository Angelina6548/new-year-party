export const POINTS=[10,20,30,40,50];
export const AVATARS=[['🎅','Дед Мороз'],['🤶','Снежная фея'],['🦌','Олень'],['⛄','Снеговик'],['🦊','Лисёнок'],['🐧','Пингвин'],['🐻‍❄️','Белый медведь'],['🦉','Полярная сова'],['🧝','Эльф'],['🐿️','Бельчонок'],['🐇','Заяц'],['🧸','Медвежонок']];
export const clean=s=>String(s??'').toLowerCase().replace(/ё/g,'е').replace(/[^а-яa-z0-9]+/g,' ').trim();
// Exact aliases first. Then tolerate a small insertion, deletion, substitution or
// adjacent transposition in longer typed answers, never in choice/number answers.
function typoDistance(a,b,max){
 if(Math.abs(a.length-b.length)>max)return max+1;
 let prev2=null,prev=Array.from({length:b.length+1},(_,i)=>i);
 for(let i=1;i<=a.length;i++){
  const row=[i];
  for(let j=1;j<=b.length;j++){
   let x=Math.min(row[j-1]+1,prev[j]+1,prev[j-1]+(a[i-1]===b[j-1]?0:1));
   if(i>1&&j>1&&a[i-1]===b[j-2]&&a[i-2]===b[j-1])x=Math.min(x,prev2[j-2]+1);
   row[j]=x;
  }
  prev2=prev;prev=row;
 }
 return prev[b.length]
}
export function matchesAnswer(q,s){
 const value=clean(s);if(!value)return false;
 return [q.answer,...(q.aliases||[])].some(raw=>{
  const target=clean(raw);
  if(target===value)return true;
  if(q.kind==='choice'||!target)return false;
  const a=target.replace(/ /g,''),b=value.replace(/ /g,'');
  if(a===b)return true;
  if(/\d/.test(a+b)&&(a.match(/\d+/g)||[]).join(':')!==(b.match(/\d+/g)||[]).join(':'))return false;
  if(/^\d+$/.test(a)||/^\d+$/.test(b))return false;
  const length=Math.max(a.length,b.length),allowed=length>=14?2:length>=5?1:0;
  if(!allowed||Math.min(a.length,b.length)<4)return false;
  return typoDistance(a,b,allowed)<=allowed;
 })
}
const matches=matchesAnswer;
const shuffle=a=>{let b=[...a];for(let i=b.length-1;i>0;i--){let j=Math.floor(Math.random()*(i+1));[b[i],b[j]]=[b[j],b[i]]}return b};
const random=a=>a[Math.floor(Math.random()*a.length)];
const NETWORK_GRACE=1200;
export const stateKey=v=>v.phase+':'+(v.played??v.history?.length??0)+':'+(v.round?.cat??'')+':'+(v.round?.level??'');
export class Game {
 constructor(categories,{code,limit=40,now=()=>Date.now(),onChange=()=>{},onQuestion=()=>{}}={}){
  this.cats=categories;this.code=code;this.limit=limit;this.now=now;this.onChange=onChange;this.onQuestion=onQuestion;this.players=[];this.used=[];this.phase='lobby';this.turn=null;this.round=null;this.deadline=0;this.readyAt=0;this.history=[];this.lastArtist=null;this.networkOnline=true;this.pausedAt=null;this.pauseReason='';this.actionLog=new Map();
 }
 changed(){this.onChange();}
 active(){return this.players.filter(p=>p.online)}
 updatePause(){
  const reason=!this.networkOnline?'network':(['board','round','reveal'].includes(this.phase)&&this.active().length<2?'players':'');
  if(reason){if(this.pausedAt===null)this.pausedAt=this.now();this.pauseReason=reason;return}
  if(this.pausedAt!==null){const elapsed=Math.max(0,this.now()-this.pausedAt);if(this.deadline)this.deadline+=elapsed;if(this.readyAt)this.readyAt+=elapsed;this.pausedAt=null}
  this.pauseReason='';
 }
 setNetworkOnline(online){if(this.networkOnline===online)return;this.networkOnline=online;this.updatePause();this.changed()}
 action(id,msg){
  const token=msg?.actionId;
  if(typeof token!=='string'||token.length>80)return {ok:false,reason:'invalid'};
  const key=id+':'+token,prev=this.actionLog.get(key);if(prev)return prev;
  let ok=false,reason='stale';
  if(msg.key===stateKey(this)&&this.pausedAt===null){
   reason='invalid';
   if(msg.type==='ready')ok=this.ready(id,msg.ready);
   else if(msg.type==='choose')ok=this.choose(id,msg.cat,msg.level);
   else if(msg.type==='answer')ok=this.answer(id,msg.value);
  }else if(this.pausedAt!==null)reason='paused';
  const result={ok:!!ok,reason:ok?'':reason};this.actionLog.set(key,result);if(this.actionLog.size>1500)this.actionLog.delete(this.actionLog.keys().next().value);return result;
 }
 join({id,name,avatar}){
  if(typeof id!=='string'||id.length>80||!Number.isInteger(avatar)||!AVATARS[avatar])return 'Неверные данные игрока';
  let p=this.players.find(p=>p.id===id);
  if(p){const wasOnline=p.online;p.online=true;if(this.phase==='board'&&!this.active().some(x=>x.id===this.turn)){this.turn=p.id;if(this.pausedAt===null)this.deadline=this.now()+30000}this.updatePause();if(!wasOnline)this.changed();return null}
  if(this.phase!=='lobby')return 'Игра уже началась. Новые игроки — в следующей партии.';
  if(this.players.length>=12)return 'Комната заполнена (12 игроков).';
  if(this.active().some(p=>p.avatar===avatar))return 'Этот персонаж уже занят.';
  name=String(name??'').trim().slice(0,20);if(!name)return 'Введите имя.';
  this.players.push({id,name,avatar,score:0,correct:0,ready:false,online:true});
  this.readyAt=0;this.changed();return null;
 }
 disconnect(id){
  const p=this.players.find(p=>p.id===id);if(!p)return;
  p.online=false;p.ready=false;this.readyAt=0;
  if(this.phase==='lobby'){this.players=this.players.filter(x=>x.id!==id)}
  if(this.phase==='board'&&this.turn===id&&this.active().length>=2){this.turn=this.active()[0].id;this.deadline=this.now()+30000}
  this.updatePause();
  if(this.pausedAt===null&&this.phase==='round'&&this.round.artist===id)this.finishRound();
  else if(this.pausedAt===null&&this.phase==='round'&&this.allAnswered())this.finishRound();
  this.changed();
 }
 ready(id,desired){if(this.phase!=='lobby'||this.pausedAt!==null)return false;let p=this.players.find(p=>p.id===id&&p.online);if(!p)return false;const next=typeof desired==='boolean'?desired:!p.ready;if(p.ready===next)return true;p.ready=next;this.readyAt=this.active().length>=2&&this.active().every(p=>p.ready)?this.now()+3000:0;this.changed();return true;}
 start(){if(this.phase!=='lobby'||this.active().length<2||this.pausedAt!==null)return;this.phase='board';this.turn=random(this.active()).id;this.deadline=this.now()+30000;this.changed();}
 choose(id,cat,level,automatic=false){
  if(this.phase!=='board'||id!==this.turn||this.pausedAt!==null||(!automatic&&this.now()>this.deadline+NETWORK_GRACE))return false;
  const c=this.cats.find(c=>c.id===cat),q=c?.rows[level];if(!q||this.used.includes(cat+':'+level))return false;
  const active=this.active();if(active.length<2)return false;
  this.used.push(cat+':'+level);try{this.onQuestion(q)}catch{}
  let artist=null;
  if(q.kind==='draw'){let pool=active.filter(p=>p.id!==this.lastArtist);artist=random(pool.length?pool:active).id;this.lastArtist=artist;}
  this.round={cat,level,points:POINTS[level],q,artist,options:q.options?shuffle(q.options):[],answers:{},attempts:{},strokes:[],strokeSeq:0,started:this.now(),awarded:{},winners:[]};
  this.phase='round';this.deadline=this.now()+(q.kind==='draw'?65000:(q.kind==='choice'?25000:35000));this.changed();return true;
 }
 answer(id,raw){
  if(this.phase!=='round'||this.pausedAt!==null||this.now()>this.deadline+NETWORK_GRACE||!this.active().some(p=>p.id===id))return false;
  const r=this.round,q=r.q;if(id===r.artist||r.answers[id])return false;
  let value=String(raw??'').trim().slice(0,120);if(!value)return false;
  if(q.kind==='choice'&&!r.options.includes(value))return false;
  if(q.kind==='draw'){
   const n=r.attempts[id]||0;if(n>=8)return false;r.attempts[id]=n+1;
   if(matches(q,value)){r.answers[id]={value,correct:true};r.winners.push(id);}
   else if(r.attempts[id]>=8)r.answers[id]={value,correct:false};
  }else{const correct=matches(q,value);r.answers[id]={value,correct};if(correct)r.winners.push(id);}
  if(this.allAnswered())this.finishRound();else this.changed();
  return true;
 }
 allAnswered(){return this.round&&this.active().filter(p=>p.id!==this.round.artist).every(p=>!!this.round.answers[p.id])}
 stroke(id,seg){
  if(this.phase!=='round'||this.round.artist!==id||this.round.q.kind!=='draw'||this.pausedAt!==null||this.now()>this.deadline+NETWORK_GRACE)return false;
  if(!seg||!['line','clear'].includes(seg.type))return false;
  if(seg.type==='clear'){this.round.strokes=[];this.round.strokeSeq++;return true}
  if(this.round.strokes.length>=2500)return false;
  if(!Array.isArray(seg.coords)||seg.coords.length!==4||!seg.coords.every(v=>Number.isFinite(v)&&v>=0&&v<=1))return false;
  if(!['#102338','#ed5b5b','#1762bd','#138958','#f4bd38','#8753be','#ffffff'].includes(seg.color))return false;
  this.round.strokes.push({type:'line',coords:seg.coords,color:seg.color,width:Math.max(2,Math.min(18,Number(seg.width)||5))});this.round.strokeSeq++;return true;
 }
 finishRound(){
  if(this.phase!=='round'||this.pausedAt!==null)return;
  const r=this.round;
  for(const p of this.players){if(r.answers[p.id]?.correct){p.score+=r.points;p.correct++;r.awarded[p.id]=r.points;}}
  if(r.artist&&r.winners.length){const a=this.players.find(p=>p.id===r.artist);if(a){a.score+=r.points;a.correct++;r.awarded[a.id]=r.points;}}
  this.history.push({cat:r.cat,level:r.level});this.phase='reveal';this.deadline=this.now()+6500;this.changed();
 }
 next(){
  if(this.phase!=='reveal'||this.pausedAt!==null)return;
  if(this.history.length>=this.limit||this.used.length>=this.cats.length*5){this.phase='end';this.deadline=0;this.changed();return}
  let a=this.active();this.phase='board';
  let ix=a.findIndex(p=>p.id===this.turn);this.turn=a.length?a[(ix+1)%a.length].id:null;this.round=null;this.deadline=this.now()+30000;this.changed();
 }
 tick(){
  if(this.pausedAt!==null)return;const n=this.now();
  if(this.phase==='lobby'&&this.readyAt&&n>=this.readyAt)this.start();
  if(this.phase==='round'&&n>=this.deadline+NETWORK_GRACE)this.finishRound();
  if(this.phase==='reveal'&&n>=this.deadline)this.next();
  if(this.phase==='board'&&n>=this.deadline+NETWORK_GRACE&&this.active().length>=2){
   const choices=this.cats.flatMap(c=>c.rows.map((_,i)=>({c:c.id,i}))).filter(x=>!this.used.includes(x.c+':'+x.i));
   if(choices.length){let s=random(choices);this.choose(this.turn,s.c,s.i,true)}
  }
 }
 view(id=null,{includeStrokes=true}={}){
  const r=this.round, q=r?.q;
  let round=r?{cat:r.cat,level:r.level,points:r.points,kind:q.kind,prompt:q.prompt,image:q.image,crop:q.crop,artist:r.artist,options:r.options,answered:Object.keys(r.answers),attempts:r.attempts[id]||0,myAnswer:r.answers[id]?.value??null,...(includeStrokes?{strokes:r.strokes.slice()}:{}),strokeSeq:r.strokeSeq,guessCount:r.winners.length}:null;
  if(round&&id===r.artist&&this.phase==='round')round.secret=q.answer;
  if(round&&this.phase==='reveal'){round.answer=q.answer;round.fact=q.fact;round.source=q.source;round.awarded=r.awarded;round.results=r.answers;}
  return {code:this.code,limit:this.limit,phase:this.phase,categories:this.cats.map(({id,name,icon,color})=>({id,name,icon,color})),players:this.players.map(({id,name,avatar,score,correct,ready,online})=>({id,name,avatar,score,correct,ready,online})),used:this.used.slice(),turn:this.turn,round,deadline:this.deadline,readyAt:this.readyAt,pausedAt:this.pausedAt,pauseReason:this.pauseReason,played:this.history.length};
 }
}
