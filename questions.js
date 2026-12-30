/* Банк «Снежного переполоха». Не открывайте перед игрой. */
import {CATEGORIES as BASE} from './questions-base.js';
import {EXTRA} from './questions-extra.js';
import {MEDIA} from './media-questions.js';

const makeLevels=(c)=>c.rows.map((q,i)=>[q,...EXTRA[c.id][i]]);
const oldFilm=BASE.find(c=>c.id==='film');
const mediaLevels=cat=>Array.from({length:5},(_,i)=>MEDIA.filter(x=>x.cat===cat&&x.level===i).map(x=>x.question));
const domestic=mediaLevels('film_ru'),international=mediaLevels('film_world'),objects=mediaLevels('object');
// Ранее выбранные кадры включены в новые группы, без повторного использования в других ячейках.
domestic[0].unshift({...oldFilm.rows[2],crop:1},{...oldFilm.rows[3],crop:1});
domestic[1].unshift({...oldFilm.rows[4],crop:1.04});
international[0].unshift({...oldFilm.rows[0],crop:1},{...oldFilm.rows[1],crop:1});

const meta=id=>BASE.find(c=>c.id===id);
const standard=id=>{const {rows,...c}=meta(id);return {...c,levels:makeLevels(meta(id))}};
const raw=[
 standard('know'),standard('riddle'),standard('draw'),
 {id:'film_ru',name:'Советское и российское кино',icon:'🎬',color:'#f5c46e',levels:domestic},
 {id:'film_world',name:'Зарубежное кино',icon:'🎞️',color:'#ffaa8d',levels:international},
 {id:'object',name:'Предмет по фрагменту',icon:'🔍',color:'#91d6e8',levels:objects},
 standard('emoji'),standard('truth')
];
export const BANK=raw.map(c=>({...c,levels:c.levels.map((items,l)=>items.map((q,i)=>({...q,uid:c.id+':'+l+':'+i,cell:c.id+':'+l}))) }));
export const BANK_SIZE=BANK.reduce((n,c)=>n+c.levels.flat().length,0);
export const BOARD_SIZE=BANK.length*5;
const HISTORY_KEY='snow-party-seen-v6';
function loadHistory(storage){
 try{const x=JSON.parse(storage?.getItem(HISTORY_KEY)||'{}');return x&&typeof x==='object'&&!Array.isArray(x)?x:{}}catch{return {}}
}
export function createDeck({storage=null,random=Math.random}={}){
 const history=loadHistory(storage);
 return BANK.map(({levels,...c})=>({...c,rows:levels.map((items,l)=>{
  const seen=Array.isArray(history[c.id+':'+l])?history[c.id+':'+l]:[];
  const available=items.filter(q=>!seen.includes(q.uid));
  const pool=available.length?available:items;
  return pool[Math.max(0,Math.min(pool.length-1,Math.floor(random()*pool.length)))];
 })}));
}
export function recordSeen(question,storage=null){
 if(!question?.uid||!question?.cell||!storage)return;
 const [cat,l]=question.cell.split(':'),choices=BANK.find(c=>c.id===cat)?.levels[Number(l)];
 if(!choices?.some(x=>x.uid===question.uid))return;
 const history=loadHistory(storage);
 let items=(Array.isArray(history[question.cell])?history[question.cell]:[]).filter(id=>choices.some(q=>q.uid===id));
 if(items.length===choices.length)items=[];
 if(!items.includes(question.uid))items.push(question.uid);
 history[question.cell]=items;
 try{storage.setItem(HISTORY_KEY,JSON.stringify(history))}catch{}
}
// Deterministic representative deck for validation and offline engine tests.
export const CATEGORIES=createDeck({random:()=>0});
