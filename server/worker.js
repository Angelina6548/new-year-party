const ORIGIN='https://angelina6548.github.io';
const HEX=(x,n)=>typeof x==='string'&&x.length===n&&/^[a-f0-9]+$/.test(x);
const sid=x=>HEX(x,32);
const headers={'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','Access-Control-Allow-Origin':ORIGIN,'Access-Control-Allow-Methods':'GET, POST, OPTIONS','Access-Control-Allow-Headers':'Content-Type','Vary':'Origin'};
const json=(v,status=200)=>new Response(JSON.stringify(v),{status,headers});
const error=(message,status=400)=>json({ok:false,error:message},status);
const LIMIT=750000;
export default {async fetch(req,env,ctx){
 const url=new URL(req.url);
 if(req.method==='OPTIONS')return new Response(null,{status:204,headers});
 if(req.method==='GET'&&(url.pathname==='/'||url.pathname==='/api/health'))return json({ok:true,service:'snow-party-relay',version:4});
 if(req.method!=='POST'||!['/api/room','/api/exchange'].includes(url.pathname))return error('not-found',404);
 if(req.headers.get('Origin')&&req.headers.get('Origin')!==ORIGIN)return error('origin',403);
 if(Number(req.headers.get('Content-Length')||0)>LIMIT)return error('too-large',413);
 const raw=await req.text();if(raw.length>LIMIT)return error('too-large',413);
 let body;try{body=JSON.parse(raw)}catch{return error('bad-json')}
 if(!body||!HEX(body.room,40))return error('invalid-room');
 let db=env.DB,now=Date.now();
 try{
  if(url.pathname==='/api/room'){
   if(!sid(body.host))return error('invalid-host');
   await db.batch([db.prepare('DELETE FROM messages WHERE created < ?').bind(now-180000),db.prepare('DELETE FROM rooms WHERE expires < ?').bind(now),db.prepare('INSERT OR IGNORE INTO rooms(room,host,expires,seen) VALUES(?,?,?,?)').bind(body.room,body.host,now+12*3600000,now)]);
   let room=await db.prepare('SELECT host FROM rooms WHERE room=?').bind(body.room).first();
   if(room?.host!==body.host)return error('room-exists',409);
   return json({ok:true});
  }
  const {room,from,cursor,out=[]}=body;
  if((from!=='host'&&!sid(from))||!Number.isSafeInteger(cursor)||cursor<0||!Array.isArray(out)||out.length>64)return error('invalid-exchange');
  let r=await db.prepare('SELECT host,expires,seen FROM rooms WHERE room=?').bind(room).first();
  if(!r||r.expires<now||from!=='host'&&r.seen<now-90000)return error('room-offline',404);
  if(from==='host'&&body.host!==r.host)return error('unauthorized',403);
  const items=[];
  for(const item of out){
   if(!item||!sid(item.uid)||typeof item.payload!=='string'||item.payload.length>650000||!(/^[A-Za-z0-9+/]+={0,2}$/).test(item.payload)||(from==='host'?!sid(item.to):item.to!=='host'))return error('invalid-message');
   items.push(db.prepare('INSERT OR IGNORE INTO messages(room,sender,recipient,uid,payload,created) VALUES(?,?,?,?,?,?)').bind(room,from,item.to,item.uid,item.payload,now));
  }
  if(from==='host'&&r.seen<now-10000){
   items.push(db.prepare('UPDATE rooms SET seen=? WHERE room=? AND host=?').bind(now,room,r.host));
   items.push(db.prepare('DELETE FROM messages WHERE room=? AND created < ?').bind(room,now-180000));
  }
  if(cursor>0)items.push(db.prepare('DELETE FROM messages WHERE room=? AND recipient=? AND seq<=?').bind(room,from,cursor));
  if(items.length)await db.batch(items);
  const all=await db.prepare('SELECT seq,sender,uid,payload FROM messages WHERE room=? AND recipient=? AND seq>? ORDER BY seq LIMIT 64').bind(room,from,cursor).all();
  return json({ok:true,items:all.results||[]});
 }catch(e){console.error('relay DB error',e?.message||'unknown');return error('server-error',503)}
}};
