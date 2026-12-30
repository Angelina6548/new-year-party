export const POINTS=[10,20,30,40,50];
export const AVATARS=[['🎅','Дед Мороз'],['🤶','Снежная фея'],['🦌','Олень'],['⛄','Снеговик'],['🦊','Лисёнок'],['🐧','Пингвин'],['🐻‍❄️','Белый медведь'],['🦉','Полярная сова'],['🧝','Эльф'],['🐿️','Бельчонок'],['🐇','Заяц'],['🧸','Медвежонок']];
export const clean=s=>String(s??'').toLowerCase().replace(/ё/g,'е').replace(/[^а-яa-z0-9]+/g,' ').trim();
const matches=(q,s)=>[q.answer,...(q.aliases||[])].some(a=>clean(a)===clean(s));
const shuffle=a=>{let b=[...a];for(let i=b.length-1;i>0;i--){let j=Math.floor(Math.random()*(i+1));[b[i],b[j]]=[b[j],b[i]]}return b};
const random=a=>a[Math.floor(Math.random()*a.length)];
export class Game {
 constructor(categories,{code,limit=30,now=()=>Date.now(),onChange=()=>{}}={}){
  this.cats=categories;this.code=code;this.limit=limit;this.now=now;this.onChange=onChange;this.players=[];this.used=[];this.phase='lobby';this.turn=null;this.round=null;this.deadline=0;this.readyAt=0;this.history=[];this.lastArtist=null;
 }
 changed(){this.onChange();}
 active(){return this.players.filter(p=>p.online)}
 join({id,name,avatar}){
  if(typeof id!=='string'||id.length>80||!Number.isInteger(avatar)||!AVATARS[avatar])return 'Неверные данные игрока';
  let p=this.players.find(p=>p.id===id);
  if(p){p.online=true;if(this.phase==='board'&&!this.active().some(x=>x.id===this.turn)){this.turn=p.id;this.deadline=this.now()+30000}this.changed();return null}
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
  if(this.phase==='board'&&this.turn===id&&this.active().length)this.turn=this.active()[0].id;
  if(this.phase==='round'&&this.round.artist===id)this.finishRound();
  else if(this.phase==='round'&&this.allAnswered())this.finishRound();
  this.changed();
 }
 ready(id){if(this.phase!=='lobby')return;let p=this.players.find(p=>p.id===id&&p.online);if(!p)return;p.ready=!p.ready;this.readyAt=this.active().length>=2&&this.active().every(p=>p.ready)?this.now()+3000:0;this.changed();}
 start(){if(this.phase!=='lobby'||this.active().length<2)return;this.phase='board';this.turn=random(this.active()).id;this.deadline=this.now()+30000;this.changed();}
 choose(id,cat,level){
  if(this.phase!=='board'||id!==this.turn)return false;
  const c=this.cats.find(c=>c.id===cat),q=c?.rows[level];if(!q||this.used.includes(cat+':'+level))return false;
  const active=this.active();if(active.length<2)return false;
  this.used.push(cat+':'+level);
  let artist=null;
  if(q.kind==='draw'){let pool=active.filter(p=>p.id!==this.lastArtist);artist=random(pool.length?pool:active).id;this.lastArtist=artist;}
  this.round={cat,level,points:POINTS[level],q,artist,options:q.options?shuffle(q.options):[],answers:{},attempts:{},strokes:[],started:this.now(),awarded:{},winners:[]};
  this.phase='round';this.deadline=this.now()+(q.kind==='draw'?65000:(q.kind==='choice'?25000:35000));this.changed();return true;
 }
 answer(id,raw){
  if(this.phase!=='round'||this.now()>=this.deadline||!this.active().some(p=>p.id===id))return false;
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
  if(this.phase!=='round'||this.round.artist!==id||this.round.q.kind!=='draw'||this.now()>=this.deadline)return false;
  if(!seg||!['line','clear'].includes(seg.type))return false;
  if(seg.type==='clear'){this.round.strokes=[];return true}
  if(this.round.strokes.length>=2500)return false;
  if(!Array.isArray(seg.coords)||seg.coords.length!==4||!seg.coords.every(v=>Number.isFinite(v)&&v>=0&&v<=1))return false;
  if(!['#102338','#ed5b5b','#1762bd','#138958','#f4bd38','#8753be','#ffffff'].includes(seg.color))return false;
  this.round.strokes.push({type:'line',coords:seg.coords,color:seg.color,width:Math.max(2,Math.min(18,Number(seg.width)||5))});return true;
 }
 finishRound(){
  if(this.phase!=='round')return;
  const r=this.round;
  for(const p of this.players){if(r.answers[p.id]?.correct){p.score+=r.points;p.correct++;r.awarded[p.id]=r.points;}}
  if(r.artist&&r.winners.length){const a=this.players.find(p=>p.id===r.artist);if(a){a.score+=r.points;a.correct++;r.awarded[a.id]=r.points;}}
  this.history.push({cat:r.cat,level:r.level});this.phase='reveal';this.deadline=this.now()+6500;this.changed();
 }
 next(){
  if(this.phase!=='reveal')return;
  if(this.history.length>=this.limit||this.used.length>=this.cats.length*5){this.phase='end';this.deadline=0;this.changed();return}
  let a=this.active();this.phase='board';
  let ix=a.findIndex(p=>p.id===this.turn);this.turn=a.length?a[(ix+1)%a.length].id:null;this.round=null;this.deadline=this.now()+30000;this.changed();
 }
 tick(){
  const n=this.now();
  if(this.phase==='lobby'&&this.readyAt&&n>=this.readyAt)this.start();
  if(this.phase==='round'&&n>=this.deadline)this.finishRound();
  if(this.phase==='reveal'&&n>=this.deadline)this.next();
  if(this.phase==='board'&&n>=this.deadline&&this.active().length>=2){
   const choices=this.cats.flatMap(c=>c.rows.map((_,i)=>({c:c.id,i}))).filter(x=>!this.used.includes(x.c+':'+x.i));
   if(choices.length){let s=random(choices);this.choose(this.turn,s.c,s.i)}
  }
 }
 view(id=null){
  const r=this.round, q=r?.q;
  let round=r?{cat:r.cat,level:r.level,points:r.points,kind:q.kind,prompt:q.prompt,image:q.image,artist:r.artist,options:r.options,answered:Object.keys(r.answers),attempts:r.attempts[id]||0,myAnswer:r.answers[id]?.value??null,strokes:r.strokes,guessCount:r.winners.length}:null;
  if(round&&id===r.artist&&this.phase==='round')round.secret=q.answer;
  if(round&&this.phase==='reveal'){round.answer=q.answer;round.fact=q.fact;round.source=q.source;round.awarded=r.awarded;round.results=r.answers;}
  return {code:this.code,limit:this.limit,phase:this.phase,categories:this.cats.map(({id,name,icon,color})=>({id,name,icon,color})),players:this.players.map(({id,name,avatar,score,correct,ready,online})=>({id,name,avatar,score,correct,ready,online})),used:this.used,turn:this.turn,round,deadline:this.deadline,readyAt:this.readyAt,played:this.history.length};
 }
}
