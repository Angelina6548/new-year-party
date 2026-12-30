import {Game,AVATARS,POINTS,stateKey} from './engine.js?v=6';
import {randomHex} from './relay.js?v=3';
import {startHttpHost,connectHttpPlayer} from './http-relay.js?v=5';
import {PartySound,celebrate} from './effects.js?v=6';
const $=s=>document.querySelector(s), app=$('#app');
const esc=s=>String(s??'').replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]));
const params=new URLSearchParams(location.search);
const local=params.has('local');
const roomParam=(params.get('room')||'').toUpperCase().replace(/[^A-Z0-9]/g,'').slice(0,6);
const base=()=>location.origin+location.pathname;
let roomSecret=new URLSearchParams(location.hash.slice(1)).get('k')||'';
if(!/^[a-f0-9]{32}$/i.test(roomSecret))roomSecret='';
const urlFor=code=>base()+'?v=6&room='+encodeURIComponent(code)+(local?'&local=1':'')+(roomSecret&&code===room?'#k='+roomSecret:'');
const peerName=code=>'snowparty-2027-'+code.toLowerCase();
const genCode=()=>Array.from(crypto.getRandomValues(new Uint8Array(6)),n=>'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[n%32]).join('');
const newId=()=>crypto.randomUUID?.()||Date.now().toString(36)+Math.random().toString(36).slice(2);
let role='home', game=null, room='', view=null, peer=null, playerConn=null, connected=false, connecting=false, profile=null, selectedAvatar=0, selectedLimit=40, peers=new Map(), localBus=null, offset=0, draft='', draftKey='', statusText='', serverUp=false, strokeColor='#102338',strokeWidth=5, ownCanvas=null, currentPointer=null, reconnectTimer=0, lastStrokeTime=0;
const partySound=new PartySound();let screenCueKey='',playerCueKey='';
function safeLocalStorage(){try{return localStorage}catch{return null}}
let connectionEpoch=0,relayAbort=null,relayHostStop=null,relayReady=false,attemptTimer=0,joinTimer=0;
let playerHealthy=true,everJoined=false,pendingAction=null,actionTimer=0,playerRenderKey='',screenRenderKey='',strokeBuffer=[],strokeTimer=0,hostStrokeBuffer=[],hostStrokeTimer=0,hostStrokeKey='',lastSync=0,wakeLock=null;
const playerStorage=()=> 'snow-player-'+room+(roomSecret?'-'+roomSecret:'');
const timeNow=()=>view?.pausedAt!=null?view.pausedAt:Date.now()+offset;
const pauseText=()=>view?.pauseReason==='network'?'Пауза: восстанавливаем интернет большого экрана…':view?.pauseReason==='players'?'Пауза: ждём возвращения второго игрока…':'';
async function keepAwake(){if(role==='screen'&&document.visibilityState==='visible'&&!wakeLock&&navigator.wakeLock)try{wakeLock=await navigator.wakeLock.request('screen');wakeLock.addEventListener('release',()=>wakeLock=null)}catch{}}
function savePlayer(){try{sessionStorage.setItem(playerStorage(),JSON.stringify(profile))}catch{}}
function clearAction(){clearTimeout(actionTimer);pendingAction=null;}
function currentRoundKey(){return view?.phase==='round'&&view.round?stateKey(view):''}
function requestSync(){if(!connected||!playerConn||Date.now()-lastSync<1000)return;lastSync=Date.now();try{playerConn.send({type:'sync'})}catch{}}
function statusBanner(){return '<div id="net-status" class="net-warning" role="status" hidden></div>'}
function updateStatus(){const banner=$('#net-status');if(!banner)return;const msg=role==='player'?(!connected||!playerHealthy?(statusText||'Восстанавливаем соединение…'):pauseText()):(!local&&!relayReady?'Восстанавливаем соединение с сервером…':pauseText());banner.hidden=!msg;banner.textContent=msg;}

function toast(message){$('#toast').textContent=message;$('#toast').classList.add('show');clearTimeout(toast.timer);toast.timer=setTimeout(()=>$('#toast').classList.remove('show'),3500)}
function brand(){return '<div class="brand"><span class="brand-icon">❄</span><span>СНЕЖНЫЙ<br><b>ПЕРЕПОЛОХ</b></span></div>'}
function avatar(p){return AVATARS[p?.avatar]?.[0]||'❄️'}
function person(id){return view?.players.find(p=>p.id===id)}
function seconds(){return Math.max(0,Math.ceil(((view?.phase==='lobby'?view?.readyAt:view?.deadline)||0)-timeNow())/1000)}
function clock(){let d=view?.phase==='lobby'?view.readyAt:view?.deadline;return d?Math.max(0,Math.ceil((d-timeNow())/1000)):0;}
function header(){return '<header>'+brand()+'<div class="header-right">'+(view?'<span class="roomtag">КОМНАТА <b>'+esc(view.code)+'</b></span>':'')+(role==='screen'?'<button class="mini" id="sound-toggle" aria-label="Звук игры" aria-pressed="'+partySound.enabled+'" title="Звук игры">'+(partySound.enabled?'🔊':'🔇')+'</button><button class="mini" id="fullscreen" title="На весь экран">⛶</button>':'')+'</div></header>'}
function home(){
 role='home';if(wakeLock){wakeLock.release().catch(()=>{});wakeLock=null}app.className='home';app.innerHTML=header()+`
 <section class="hero"><div class="hero-copy"><div class="eyebrow"><span class="dot"></span> НОВОГОДНЯЯ ИГРА ДЛЯ ДРУЗЕЙ</div>
 <h1>Праздник<br>начинается <em>здесь.</em></h1>
 <p class="lead">Большой экран. Телефоны вместо пультов. Восемь категорий, 120 секретных заданий и соревнование до последнего балла.</p>
 <div class="mode-label">ВЫБЕРИТЕ ФОРМАТ</div><div class="mode-set"><button data-mode="12" class="mode ${selectedLimit===12?'selected':''}"><b>⚡ Экспресс</b><span>12 заданий</span></button><button data-mode="40" class="mode ${selectedLimit===40?'selected':''}"><b>🎄 Полная игра</b><span>40 заданий</span></button></div>
 <button class="primary big" id="create">Создать комнату <span>→</span></button>
 <div class="join-inline"><input id="room-code" maxlength="6" placeholder="Код комнаты" aria-label="Код комнаты"><button class="secondary" id="join">Войти</button></div>
 <div class="micro">2–12 игроков · 120 заданий в банке · Версия 6</div></div>
 <div class="hero-art"><div class="halo"></div><div class="orb">🎁</div><div class="floating f1">❄️</div><div class="floating f2">🎄</div><div class="floating f3">⭐</div><div class="floating f4">🎨</div><div class="glass-card"><span>СОБЕРИТЕ КОМПАНИЮ</span><div>🎅 &nbsp; 🦌 &nbsp; ⛄</div><strong>Новогодний турнир</strong><small>Побеждает самый находчивый!</small></div></div></section>
 <div class="steps"><div><b>01</b><span>Откройте на телевизоре<br><small>Создайте комнату</small></span></div><div><b>02</b><span>Сканируйте QR-код<br><small>Выберите своего героя</small></span></div><div><b>03</b><span>Играйте вместе<br><small>Все раунды автоматические</small></span></div></div>`;
 document.querySelectorAll('[data-mode]').forEach(x=>x.onclick=()=>{selectedLimit=Number(x.dataset.mode);home()});
 $('#create').onclick=createRoom;
 $('#join').onclick=()=>{let code=$('#room-code').value.trim().toUpperCase();if(!/^[A-Z0-9]{6}$/.test(code)){toast('Введите 6 символов кода комнаты');return}location.href=urlFor(code)};
 $('#room-code').onkeydown=e=>{if(e.key==='Enter')$('#join').click()};
}
function setProfileFromStorage(){try{const p=JSON.parse(sessionStorage.getItem(playerStorage()));if(p?.id){profile=p;selectedAvatar=p.avatar}}catch{}}
function joinForm(message=''){
 role='player';playerRenderKey='';app.className='player';let savedName=profile?.name||'';
 app.innerHTML=header()+`<section class="join-panel card"><div class="eyebrow">КОМНАТА ${esc(room)}</div><h1>Выбери героя</h1><p class="muted">У каждого игрока — свой персонаж.</p><label for="name">Твоё имя</label><input id="name" maxlength="20" placeholder="Как тебя зовут?" value="${esc(savedName)}" autocomplete="nickname">
 <div class="avatars">${AVATARS.map(([icon,name],i)=>`<button class="avatar-choice ${i===selectedAvatar?'selected':''}" data-avatar="${i}"><span>${icon}</span><small>${name}</small></button>`).join('')}</div>
 <div class="error" id="join-error">${esc(message)}</div><button class="primary big" id="enter">Войти в игру →</button><a class="quiet" href="${base()}">Вернуться на главную</a></section>`;
 document.querySelectorAll('[data-avatar]').forEach(b=>b.onclick=()=>{selectedAvatar=Number(b.dataset.avatar);document.querySelectorAll('[data-avatar]').forEach(x=>x.classList.toggle('selected',x===b))});
 $('#enter').onclick=()=>{const name=$('#name').value.trim();if(!name){$('#join-error').textContent='Напиши имя игрока';return}profile={id:profile?.id||newId(),name,avatar:selectedAvatar};savePlayer();connectPlayer();};
 $('#name').onkeydown=e=>{if(e.key==='Enter')$('#enter').click()};
}
function showConnecting(){app.className='player';app.innerHTML=header()+`<section class="card center"><div class="spinner">❄</div><h2>Подключаемся к комнате</h2><p class="muted">Код: ${esc(room)}. Не закрывай страницу.</p><button class="secondary" id="cancel">Назад</button></section>`;$('#cancel').onclick=()=>{connecting=false;connected=false;teardownPlayer();joinForm()}}
function teardownPlayer(){
 connectionEpoch++;clearTimeout(reconnectTimer);clearTimeout(attemptTimer);clearInterval(joinTimer);
 const prev=playerConn,oldPeer=peer,oldBus=localBus,oldAbort=relayAbort;
 playerConn=null;peer=null;localBus=null;relayAbort=null;
 try{prev?.close?.()}catch{}try{oldAbort?.abort()}catch{}try{oldPeer?.destroy?.()}catch{}try{oldBus?.close?.()}catch{}
}
function connectPlayer(){
 if(connecting)return;teardownPlayer();connecting=true;connected=false;playerHealthy=false;if(everJoined&&view){statusText='Восстанавливаем соединение…';renderPlayer()}else showConnecting();
 const epoch=connectionEpoch,valid=()=>epoch===connectionEpoch;let directStarted=false,relayActive=false;
 const fail=message=>{if(!valid()||connected)return;connecting=false;teardownPlayer();if(everJoined&&view){statusText='Связь прервалась. Повторяем подключение…';renderPlayer();reconnectTimer=setTimeout(connectPlayer,2500)}else joinForm(message)};
 const onLost=()=>{if(!valid()||!connected)return;connected=false;connecting=false;playerHealthy=false;statusText='Связь потеряна. Переподключение…';renderPlayer();reconnectTimer=setTimeout(connectPlayer,1000)};
 const receive=msg=>{if(!valid()||!msg||typeof msg!=='object')return;
  if(msg.type==='error'){connected=false;connecting=false;everJoined=false;view=null;clearAction();teardownPlayer();joinForm(msg.message);return}
  if(msg.type==='state'){
   clearTimeout(attemptTimer);clearInterval(joinTimer);const rejoining=!connected;connected=true;connecting=false;playerHealthy=true;everJoined=true;statusText='';offset=(msg.serverNow||Date.now())-Date.now();
   const next=msg.state,previous=view,previousKey=previous?stateKey(previous):'';
   const sameRound=previous?.phase==='round'&&next.phase==='round'&&previousKey===stateKey(next);
   if(next.phase==='round'&&next.round.kind==='draw'&&!Array.isArray(next.round.strokes)){
    next.round.strokes=sameRound?(previous.round.strokes||[]):[];next.round.strokeSeq=sameRound?(previous.round.strokeSeq||0):0;
   }
   view=next;
   if(pendingAction&&pendingAction.key!==stateKey(view))clearAction();
   if(sameRound&&msg.full&&ownCanvas&&view.round.artist!==profile.id){paintSegment(ownCanvas,{type:'clear'});for(const seg of view.round.strokes)paintSegment(ownCanvas,seg)}
   if(sameRound&&msg.full&&view.round.artist===profile.id&&ownCanvas&&(rejoining||(!currentPointer&&!strokeBuffer.length))){if(rejoining)strokeBuffer=[];paintSegment(ownCanvas,{type:'clear'});for(const seg of view.round.strokes)paintSegment(ownCanvas,seg)}
   renderPlayer();
   if(rejoining&&pendingAction&&pendingAction.key===stateKey(view))retryAction();
   return
  }
  if(msg.type==='ack'&&pendingAction?.actionId===msg.actionId){
   const action=pendingAction;clearAction();if(!msg.ok){if(action.type==='answer'&&!draft&&!$('#answer')?.value){draft=action.value;const a=$('#answer');if(a)a.value=draft}toast(msg.reason==='paused'?'Игра на паузе. Повтори после восстановления связи.':'Команда не принята. Проверь текущий раунд.');requestSync()}
   refreshControls();return
  }
  if(msg.type==='strokes'&&currentRoundKey()===msg.key&&view.round.kind==='draw'){
   const seq=view.round.strokeSeq||0,first=msg.end-msg.segments.length+1;
   if(msg.end<=seq)return;if(first>seq+1){requestSync();return}
   for(let i=Math.max(0,seq-first+1);i<msg.segments.length;i++){const seg=msg.segments[i];if(seg.type==='clear')view.round.strokes=[];else view.round.strokes.push(seg);paintSegment(ownCanvas,seg)}
   view.round.strokeSeq=msg.end;return
  }
  if(msg.type==='stroke'&&view?.phase==='round'&&view.round?.kind==='draw'){if(msg.seg.type==='clear')view.round.strokes=[];else view.round.strokes.push(msg.seg);paintSegment(ownCanvas,msg.seg);}
 };
 const sendJoin=()=>{if(valid()&&!connected)try{playerConn?.send({type:'join',profile})}catch{}};
 function direct(){
  if(!valid()||directStarted||connected)return;directStarted=true;relayActive=false;clearInterval(joinTimer);
  const old=playerConn;playerConn=null;try{old?.close?.()}catch{}try{relayAbort?.abort()}catch{}relayAbort=null;
  if(!window.Peer){fail('Не удалось загрузить модуль прямого подключения. Обнови страницу.');return}
  try{peer=new Peer('sp-'+randomHex(12),{debug:0})}catch{fail('Этот браузер не поддерживает прямое соединение. Открой новую ссылку комнаты в Safari или Chrome.');return}
  const thisPeer=peer;thisPeer.on('open',()=>{if(!valid())return;const conn=thisPeer.connect(peerName(room),{reliable:true,serialization:'json'});playerConn=conn;conn.on('open',()=>{sendJoin();clearInterval(joinTimer);joinTimer=setInterval(sendJoin,1600)});conn.on('data',receive);conn.on('close',()=>{if(connected)onLost()});conn.on('error',()=>{if(!connected)fail('Прямое соединение не установлено. Проверь интернет, VPN и открой НОВЫЙ QR-код комнаты.')})});
  thisPeer.on('error',e=>{if(!valid())return;if(connected)return;const type=e?.type||'';fail(type==='peer-unavailable'?'Комната не найдена. Убедись, что большой экран открыт, и отсканируй новый QR-код.':'Соединение не установлено. Проверь интернет и VPN. Попробуй отсканировать новый QR-код ('+type+').')});
 }
 attemptTimer=setTimeout(()=>fail('Комната не отвечает. Оставь ноутбук с комнатой открытым, обнови сайт и отсканируй новый QR-код.'),38000);
 if(local){localBus=new BroadcastChannel('snow-demo-'+room);localBus.onmessage=e=>{if(e.data.to===profile.id)receive(e.data.msg)};playerConn={send:msg=>localBus.postMessage({from:profile.id,msg})};sendJoin();joinTimer=setInterval(sendJoin,1600);return}
 if(roomSecret){
  relayAbort=new AbortController();const signal=relayAbort.signal;
  connectHttpPlayer(roomSecret,{signal,onData:receive,onStatus:online=>{if(!valid()||!connected)return;playerHealthy=online;statusText=online?'':'Нестабильная связь. Подождите…';if(online){requestSync();if(pendingAction)retryAction()}updateStatus();refreshControls()},onClose:()=>{if(!valid())return;if(connected)onLost();else fail('Связь с сервером комнаты потеряна. Открой новую ссылку комнаты.')}}).then(conn=>{
   if(!valid()||directStarted){conn.close();return}relayActive=true;playerConn=conn;sendJoin();joinTimer=setInterval(sendJoin,1600);
   setTimeout(()=>{if(valid()&&relayActive&&!connected)fail('Сервер доступен, но экран не ответил. Убедись, что комната открыта на ноутбуке (версия 6).')},20000)
  }).catch(()=>{if(valid())fail('Не удалось связаться с HTTPS-сервером комнаты. Проверь, что на ноутбуке открыт новый QR-код (версия 6).')});
 }else direct();
}
function send(msg){if(!connected||!playerHealthy||!playerConn){toast('Связь восстанавливается. Подожди немного.');return false}try{playerConn.send(msg);return true}catch{toast('Не удалось отправить. Попробуй ещё раз.');return false}}
function retryAction(){if(!pendingAction||pendingAction.key!==stateKey(view))return;clearTimeout(actionTimer);if(connected&&playerHealthy)send(pendingAction);actionTimer=setTimeout(()=>{if(!pendingAction)return;requestSync();retryAction()},3500)}
function sendAction(msg){if(pendingAction||!connected||!playerHealthy||view?.pausedAt!=null)return false;pendingAction={...msg,actionId:newId(),key:stateKey(view)};retryAction();refreshControls();return true}
function refreshControls(){if(role!=='player'||!view)return;const p=person(profile?.id),blocked=!connected||!playerHealthy||!!pendingAction||view.pausedAt!=null;const ready=$('#ready');if(ready)ready.disabled=blocked;document.querySelectorAll('.mobile-board .tile').forEach(b=>b.disabled=blocked||view.turn!==p?.id||b.classList.contains('used'));document.querySelectorAll('[data-answer],#answer-form button,#clear-draw').forEach(b=>b.disabled=blocked);const feedback=$('#action-status');if(feedback){feedback.hidden=!pendingAction;feedback.textContent=pendingAction?'Отправляем…':''}}
function queueStroke(seg){if(!connected||!playerHealthy||!currentRoundKey()||view.pausedAt!=null)return;const key=currentRoundKey();strokeBuffer.push({key,seg});if(strokeBuffer.length>=20){flushStrokes();return}if(!strokeTimer)strokeTimer=setTimeout(flushStrokes,90)}
function flushStrokes(){clearTimeout(strokeTimer);strokeTimer=0;const items=strokeBuffer;strokeBuffer=[];const key=currentRoundKey();const segments=items.filter(x=>x.key===key).map(x=>x.seg);if(segments.length)send({type:'strokes',key,segments})}
function flushHostStrokes(){clearTimeout(hostStrokeTimer);hostStrokeTimer=0;if(!hostStrokeBuffer.length)return;const segments=hostStrokeBuffer;hostStrokeBuffer=[];if(game.phase!=='round'||stateKey(game)!==hostStrokeKey)return;for(const [id,p] of peers)if(id!==game.round.artist)try{p.send({type:'strokes',key:hostStrokeKey,end:game.round.strokeSeq,segments})}catch{}}
function relayStroke(id,segments,key){if(stateKey(game)!==key||game.phase!=='round'||!Array.isArray(segments)||segments.length>40)return;for(const seg of segments){if(!game.stroke(id,seg))continue;const valid=seg.type==='clear'?{type:'clear'}:game.round.strokes.at(-1);paintSegment(ownCanvas,valid);if(hostStrokeKey!==key){hostStrokeBuffer=[];hostStrokeKey=key}hostStrokeBuffer.push(valid)}if(hostStrokeBuffer.length&&!hostStrokeTimer)hostStrokeTimer=setTimeout(flushHostStrokes,90)}
async function createRoom(){
 role='screen';screenCueKey='';partySound.unlock();screenRenderKey='';hostStrokeBuffer=[];clearTimeout(hostStrokeTimer);hostStrokeTimer=0;room=genCode();keepAwake();roomSecret=local?'':randomHex(16);serverUp=false;relayReady=false;peers.clear();app.className='screen';app.innerHTML=header()+'<section class="card center"><div class="spinner">❄</div><h2>Создаём комнату…</h2><p class="muted">Подключение к игровой сети</p></section>';
 const {createDeck,recordSeen}=await import('./questions.js?v=6');
 const storage=local?null:safeLocalStorage();const categories=createDeck({storage});
 game=new Game(categories,{code:room,limit:selectedLimit,onChange:()=>broadcast(),onQuestion:q=>recordSeen(q,storage)});
 const sendState=(transport,id,full=false)=>{const state=game.view(id,{includeStrokes:full||game.phase!=='round'||game.round.q.kind!=='draw'});transport.send({type:'state',state,full,serverNow:Date.now()})};
 function register(transport){let boundId=null;transport.onData(msg=>{
  if(!msg||typeof msg!=='object')return;
  if(msg.type==='join'){
   if(boundId){if(msg.profile?.id===boundId&&peers.get(boundId)===transport)sendState(transport,boundId,true);return;}const p=msg.profile;if(!p||typeof p.id!=='string')return;
   const err=game.join(p);if(err){transport.send({type:'error',message:err});return}
   boundId=p.id;const old=peers.get(boundId);peers.set(boundId,transport);if(old&&old!==transport)try{old.close?.()}catch{}sendState(transport,boundId,true);broadcast();return;
  }
  if(!boundId||peers.get(boundId)!==transport)return;
  if(msg.type==='sync'){flushHostStrokes();sendState(transport,boundId,true);return}
  if(['ready','choose','answer'].includes(msg.type)){
   if(msg.actionId){const result=game.action(boundId,msg);transport.send({type:'ack',actionId:msg.actionId,...result})}
   else if(msg.type==='ready')game.ready(boundId);else if(msg.type==='choose')game.choose(boundId,msg.cat,msg.level);else game.answer(boundId,msg.value);
  }else if(msg.type==='strokes')relayStroke(boundId,msg.segments,msg.key);
  else if(msg.type==='stroke')relayStroke(boundId,[msg.seg],stateKey(game));
 });
 transport.onClose(()=>{if(boundId&&peers.get(boundId)===transport){peers.delete(boundId);game.disconnect(boundId)}});
 }
 if(local){localBus=new BroadcastChannel('snow-demo-'+room);let transports=new Map();localBus.onmessage=e=>{const {from,msg}=e.data;if(!from||!msg)return;let t=transports.get(from);if(!t){let onData;let close; t={send:m=>localBus.postMessage({to:from,msg:m}),onData:f=>onData=f,onClose:f=>close=f,dispatch:m=>onData?.(m),close:()=>close?.()};transports.set(from,t);register(t)}if(msg.type==='leave'){t.close();transports.delete(from)}else t.dispatch(msg)};serverUp=true;broadcast();return}
 const createdCode=room;
 const ready=()=>{if(role!=='screen'||room!==createdCode)return;clearTimeout(failTimer);if(!serverUp){serverUp=true;broadcast()}};
 const failTimer=setTimeout(()=>{if(!serverUp&&room===createdCode)roomFailure('Не удалось связаться с игровой сетью. Проверьте интернет.')},26000);
 startHttpHost(roomSecret,{register,onReady:()=>{
  if(role!=='screen'||room!==createdCode)return;const first=!relayReady;relayReady=true;game.setNetworkOnline(true);ready();if(first&&serverUp)broadcast()
 },onStatus:online=>{if(role!=='screen'||room!==createdCode)return;relayReady=online;game.setNetworkOnline(online);updateStatus()},onClose:()=>{if(role==='screen'&&room===createdCode){relayReady=false;game.setNetworkOnline(false);updateStatus()}}}).then(stop=>{if(role==='screen'&&room===createdCode)relayHostStop=stop;else stop()}).catch(()=>{if(role==='screen'&&room===createdCode&&!serverUp){clearTimeout(failTimer);roomFailure('HTTPS-сервер недоступен. Проверьте интернет или попробуйте ещё раз.')}});
 if(window.Peer){try{
  peer=new Peer(peerName(room),{debug:0});
  peer.on('open',()=>{});
  peer.on('connection',conn=>{
   const t={send:m=>{if(conn.open)conn.send(m)},onData:f=>conn.on('data',f),onClose:f=>conn.on('close',f),close:()=>conn.close()};
   register(t)
  });
  peer.on('error',e=>{if(serverUp&&!relayReady)toast('Прямое подключение: '+(e.type||'ошибка'))});
  peer.on('disconnected',()=>{try{peer.reconnect()}catch{}});
 }catch{}}
}
function roomFailure(msg){app.innerHTML=header()+`<section class="card center"><h2>Не удалось создать комнату</h2><p>${esc(msg)}</p><button class="primary" id="retry">На главную</button></section>`;$('#retry').onclick=()=>{relayHostStop?.();relayHostStop=null;peer?.destroy?.();serverUp=false;home()}}
function broadcast(){if(!game||!serverUp)return;flushHostStrokes();const next=game.view();const same=view?.phase==='round'&&next.phase==='round'&&stateKey(view)===stateKey(next);view=next;offset=0;renderScreen();for(const [id,p] of peers){try{p.send({type:'state',state:game.view(id,{includeStrokes:!same||game.phase!=='round'||game.round.q.kind!=='draw'}),full:!same,serverNow:Date.now()})}catch{}}}
function scoreStrip(){
 const ps=[...view.players].sort((a,b)=>b.score-a.score);return '<div class="score-strip">'+ps.map(p=>`<div class="score ${p.id===view.turn?'turn':''} ${!p.online?'offline':''}"><span class="score-avatar">${avatar(p)}</span><div><small>${esc(p.name)}</small><b>${p.score} <span>балл.</span></b></div></div>`).join('')+'</div>'
}
function progress(){return `<div class="progress-label"><span>РАУНД ${Math.min(view.played+(view.phase==='round'?1:0),view.limit)} / ${view.limit}</span><span>${view.phase==='board'?'Выбор задания':view.phase==='round'?'Играем!':'Результат'}</span></div><div class="progress"><div style="width:${view.played/view.limit*100}%"></div></div>`}
function timerHTML(){return '<div class="timer"><span>⏱</span><b data-clock>'+clock()+'</b><small>сек.</small></div>'}
function boardHTML(clickable=false){return '<div class="board">'+view.categories.map(c=>`<div class="board-row" style="--cat:${c.color}"><div class="category"><span>${c.icon}</span><b>${esc(c.name)}</b></div>${POINTS.map((p,i)=>{const used=view.used.includes(c.id+':'+i);return `<button class="tile ${used?'used':''}" data-cat="${c.id}" data-level="${i}" ${used||!clickable?'disabled':''} aria-label="${esc(c.name)} за ${p}">${used?'✓':p}</button>`}).join('')}</div>`).join('')+'</div>'}
function roundCat(){return view.categories.find(c=>c.id===view.round.cat)}
function progressPeople(){return '<div class="round-people">'+view.players.filter(p=>p.online).map(p=>`<span class="${view.round.answered.includes(p.id)?'done':''}">${avatar(p)} ${esc(p.name)} ${p.id===view.round.artist?'✏️':view.round.answered.includes(p.id)?'✓':'…'}</span>`).join('')+'</div>'}
function screenLobby(){
 app.innerHTML=header()+statusBanner()+`<section class="lobby"><div class="card room-card"><div class="eyebrow"><span class="dot"></span> КОМНАТА ОТКРЫТА</div><h1>Собираемся!</h1><p class="muted">Откройте камеру телефона и отсканируйте QR-код.</p><div class="qr-wrap" id="qr"></div><div class="room-code">${esc(room)}</div><div class="muted">С телефона лучше сканировать QR или открыть полную ссылку.</div><div class="micro">${local?'Локальная проверка':relayReady?'✓ Сервер комнаты подключён · версия 6':'Восстанавливаем связь с сервером…'}</div><div class="room-actions"><button class="secondary" id="copy">Копировать ссылку</button><a class="secondary" href="${esc(urlFor(room))}" target="_blank" rel="noopener">Пульт игрока ↗</a></div></div>
 <div class="card roster"><div class="roster-head"><h2>Герои вечеринки</h2><span>${view.players.length} / 12</span></div>
 <div class="roster-grid">${view.players.map(p=>`<div class="roster-player"><div>${avatar(p)}</div><b>${esc(p.name)}</b><span class="${p.ready?'ready':'muted'}">${p.ready?'✓ Готов':'Ожидаем'}</span></div>`).join('')||'<div class="empty"><span>🎁</span><p>Пока никого нет.<br>Первый герой уже в пути!</p></div>'}</div>
 <div class="lobby-footer"><b>${view.players.length<2?'Нужно минимум 2 игрока':view.readyAt?'Начинаем через <span data-clock>'+clock()+'</span>…':'Когда все нажмут «Готов», игра начнётся автоматически'}</b><span class="muted">${view.limit===12?'Экспресс · 12 заданий':'Полная игра · 40 заданий'}</span></div></div></section>`;
 const qr=$('#qr');if(window.QRCode){new QRCode(qr,{text:urlFor(room),width:240,height:240,colorDark:'#091c2a',colorLight:'#ffffff',correctLevel:QRCode.CorrectLevel.M})}else qr.textContent='QR недоступен — используйте ссылку';
 $('#copy').onclick=async()=>{try{await navigator.clipboard.writeText(urlFor(room));toast('Ссылка скопирована!')}catch{toast(urlFor(room))}};
}
function mediaHTML(r,mobile=false,whole=false){
 if(!r?.image)return '';
 const scale=whole?1:Math.max(1,Math.min(3,Number(r.crop)||1)),src=esc(r.image),alt=r.kind==='object'?(whole?'Предмет целиком':'Увеличенный фрагмент предмета'):'Кадр из фильма';
 if(whole)return '<img class="reveal-image" src="'+src+'" alt="'+alt+'">';
 if(scale>1||r.kind==='object')return '<div class="fragment-frame '+(r.kind==='film'?'film-crop':'object-crop')+'"><img src="'+src+'" style="--zoom:'+scale+'" alt="'+alt+'"></div>';
 return '<img class="'+(mobile?'phone-still':'film-still')+'" src="'+src+'" alt="'+alt+'">';
}
function screenRound(){
 const r=view.round,c=roundCat(),artist=person(r.artist);
 return `<section class="card round-card" style="--cat:${c.color}"><div class="round-top"><span class="category-pill">${c.icon} ${esc(c.name)} · ${r.points}</span>${timerHTML()}</div>
 <h1 class="${r.cat==='emoji'?'emoji-prompt':''}">${esc(r.prompt)}</h1>
 ${mediaHTML(r)}
 ${r.kind==='choice'?'<div class="screen-options">'+r.options.map((o,i)=>`<div><span>${String.fromCharCode(65+i)}</span>${esc(o)}</div>`).join('')+'</div>':''}
 ${r.kind==='draw'?'<p class="muted">Рисует '+avatar(artist)+' '+esc(artist?.name)+' · <span id="screen-guesses">'+r.guessCount+'</span> отгадали</p><div class="draw-frame"><canvas id="drawing" width="900" height="540"></canvas></div>':''}
 <div class="round-bottom">${progressPeople()}<span class="muted">Ответы — на телефонах</span></div></section>`
}
function revealHTML(isMobile=false){
 const r=view.round,c=roundCat(),my=profile&&r.awarded?.[profile.id];return `<section class="card reveal-card"><div class="category-pill" style="--cat:${c.color}">${c.icon} ${esc(c.name)} · ${r.points}</div><div class="eyebrow">ПРАВИЛЬНЫЙ ОТВЕТ</div><h1>${esc(r.answer)}</h1>${r.kind==='object'?mediaHTML(r,isMobile,true):''}${r.fact?'<p>'+esc(r.fact)+'</p>':''}${isMobile?'<div class="result-points '+(my?'positive':'')+'">'+(my?'+'+my+' баллов 🎉':'0 баллов')+'</div>':'<div class="reveal-scores">'+view.players.map(p=>`<div><span>${avatar(p)} ${esc(p.name)}</span><b class="${r.awarded?.[p.id]?'positive':'muted'}">${r.awarded?.[p.id]?'+'+r.awarded[p.id]:'0'}</b></div>`).join('')+'</div>'}${r.source?'<a class="source" href="'+esc(r.source)+'" target="_blank" rel="noopener">Источник изображения</a>':''}<p class="muted">Следующий ход через <b data-clock>${clock()}</b> сек.</p></section>`
}
function endHTML(){
 const sorted=[...view.players].sort((a,b)=>b.score-a.score);const top=sorted[0]?.score||0;const winners=sorted.filter(p=>p.score===top);return `<section class="card end-card"><div class="trophy">🏆</div><div class="eyebrow">ФИНАЛ НОВОГОДНЕЙ ИГРЫ</div><h1>${winners.length>1?'Ничья!':'Победитель!'}</h1><div class="champion">${winners.map(p=>avatar(p)+' '+esc(p.name)).join(' · ')}</div><div class="total">${top} баллов</div><div class="ranking">${sorted.map((p,i)=>`<div><span>${i+1}.</span><span>${avatar(p)} ${esc(p.name)}</span><b>${p.score}</b></div>`).join('')}</div><a class="primary big" href="${base()}">На главную</a></section>`
}
function showScreenEffects(){
 const key=stateKey(view);const btn=$('#sound-toggle');if(btn)btn.onclick=()=>{const enabled=partySound.toggle();btn.textContent=enabled?'🔊':'🔇';btn.setAttribute('aria-pressed',String(enabled));toast(enabled?'Звук включён':'Звук выключен')};
 if(screenCueKey===key)return;screenCueKey=key;
 if(view.phase==='round')partySound.play('tap');
 else if(view.phase==='reveal'){const won=Object.keys(view.round?.awarded||{}).length>0;partySound.play(won?'correct':'wrong');if(won)$('.reveal-card')?.classList.add('reward-reveal')}
 else if(view.phase==='end'){partySound.play('win');celebrate(app)}
}
function renderScreen(){
 if(role!=='screen'||!view)return;app.className='screen';
 const key=stateKey(view);if(view.phase==='round'&&screenRenderKey===key&&$('.round-card')){const score=$('.score-strip');if(score)score.outerHTML=scoreStrip();const people=$('.round-people');if(people)people.outerHTML=progressPeople();const guesses=$('#screen-guesses');if(guesses)guesses.textContent=view.round.guessCount;updateStatus();return}screenRenderKey=key;
 if(view.phase==='lobby')screenLobby();
 else if(view.phase==='end')app.innerHTML=header()+statusBanner()+endHTML();
 else{
  const turn=person(view.turn);
  app.innerHTML=header()+statusBanner()+scoreStrip()+progress()+(view.phase==='board'?`<section class="board-head"><div><h1>Выбери задание</h1><p>${avatar(turn)} <b>${esc(turn?.name)}</b> выбирает категорию на телефоне</p></div>${timerHTML()}</section>`+boardHTML():view.phase==='round'?screenRound():revealHTML());
  initCanvas(false);
 }
 updateStatus();showScreenEffects();const fs=$('#fullscreen');if(fs)fs.onclick=()=>{if(document.fullscreenElement)document.exitFullscreen?.();else document.documentElement.requestFullscreen?.().catch(()=>toast('Используйте полноэкранный режим браузера'))};
}
function readyUI(p){return `<section class="card center player-lobby"><div class="selected-hero">${avatar(p)}</div><h1>Привет, ${esc(p.name)}!</h1><p class="muted">Комната ${esc(view.code)} · ${view.players.length} игрока(ов)</p><div class="mini-roster">${view.players.map(x=>`<span>${avatar(x)} ${esc(x.name)} ${x.ready?'✓':''}</span>`).join('')}</div><button class="primary big ${p.ready?'ready-button':''}" id="ready">${p.ready?'✓ Готов! (отменить)':'Я готов!'}</button><p class="muted">${view.readyAt?'Начинаем через <b data-clock>'+clock()+'</b> сек.':view.players.length<2?'Ждём ещё хотя бы одного игрока':'Игра начнётся, когда все будут готовы.'}</p></section>`;}
function roundPlayer(p){
 const r=view.round,c=roundCat(),artist=person(r.artist),isArtist=r.artist===p.id,answered=r.answered.includes(p.id);
 let ui=`<section class="card mobile-round"><div class="round-top"><span class="category-pill" style="--cat:${c.color}">${c.icon} ${esc(c.name)} · ${r.points}</span>${timerHTML()}</div><h2 class="${r.cat==='emoji'?'emoji-prompt':''}">${esc(r.prompt)}</h2>`;
 if(r.image)ui+=mediaHTML(r,true);
 if(r.kind==='draw'){
  if(isArtist)ui+=`<div class="secret"><span>ТОЛЬКО ДЛЯ ТЕБЯ</span><b>${esc(r.secret)}</b><small>Рисуй без букв, цифр и подсказок!</small></div>`;
  else ui+='<p class="muted">Рисует '+avatar(artist)+' '+esc(artist?.name)+'</p>';
  ui+='<div class="draw-frame"><canvas id="drawing" width="900" height="540"></canvas></div>';
  if(isArtist)ui+='<div class="tools">'+['#102338','#ed5b5b','#1762bd','#138958','#f4bd38','#8753be','#ffffff'].map(x=>`<button class="swatch ${strokeColor===x?'selected':''}" style="--ink:${x}" data-ink="${x}" aria-label="Цвет ${x}"></button>`).join('')+'<button class="secondary small" id="clear-draw">Очистить</button></div><div class="muted"><span id="draw-guesses">'+r.guessCount+'</span> отгадали. За верный ответ хотя бы одного игрока ты тоже получишь баллы.</div>';
 }
 if(!isArtist){
  if(answered)ui+='<div class="submitted">✓ Ответ принят. Ждём остальных…</div>';
  else if(r.kind==='choice')ui+='<div class="phone-options">'+r.options.map(o=>`<button data-answer="${esc(o)}">${esc(o)}</button>`).join('')+'</div>';
  else ui+=`<form id="answer-form"><label for="answer">${r.kind==='draw'?'Твоя догадка':'Твой ответ'}</label><input id="answer" placeholder="Напиши ответ" autocomplete="off" maxlength="120" value="${esc(draft)}"><button class="primary big" type="submit">Ответить →</button></form>${r.kind==='draw'?'<small class="muted">Можно несколько попыток: <span id="attempts">'+r.attempts+'</span>/8</small>':''}`;
 }
 return ui+'</section>';
}
function renderPlayer(){
 if(role!=='player'||!view||!profile)return;
 const p=person(profile.id);if(!p){joinForm('Игрок не найден. Войди снова.');return}
 const k=currentRoundKey();if(k!==draftKey){draftKey=k;draft='';strokeBuffer=[];clearTimeout(strokeTimer);strokeTimer=0}
 const key=stateKey(view)+':'+(view.phase==='round'?view.round.answered.includes(p.id):view.phase==='board'?view.turn:'');
 if(view.phase==='round'&&playerRenderKey===key&&$('.mobile-round')){
  const guesses=$('#draw-guesses');if(guesses)guesses.textContent=view.round.guessCount;
  const attempts=$('#attempts');if(attempts)attempts.textContent=view.round.attempts;
  const score=$('#player-score');if(score)score.textContent=p.score+' балл.';
  updateStatus();refreshControls();return;
 }
 playerRenderKey=key;app.className='player';app.innerHTML=header()+'<div class="player-status"><span>'+avatar(p)+' <b>'+esc(p.name)+'</b></span><b id="player-score">'+p.score+' балл.</b></div>'+statusBanner()+'<div id="action-status" class="micro pending-status" role="status" hidden></div>'+(view.phase==='lobby'?readyUI(p):view.phase==='board'?'<section class="mobile-board"><h2>'+(view.turn===p.id?'Твой ход!':'Ход игрока '+esc(person(view.turn)?.name))+'</h2><p class="muted">'+(view.turn===p.id?'Выбери категорию и стоимость.':'Скоро начнётся новое задание.')+'</p>'+timerHTML()+boardHTML(view.turn===p.id)+'</section>':view.phase==='round'?roundPlayer(p):view.phase==='reveal'?revealHTML(true):endHTML());
 if($('#ready'))$('#ready').onclick=()=>sendAction({type:'ready',ready:!person(profile.id).ready});
 document.querySelectorAll('.tile').forEach(b=>b.onclick=()=>sendAction({type:'choose',cat:b.dataset.cat,level:Number(b.dataset.level)}));
 document.querySelectorAll('[data-answer]').forEach(b=>b.onclick=()=>sendAction({type:'answer',value:b.dataset.answer}));
 if($('#answer-form')){$('#answer').oninput=e=>draft=e.target.value;$('#answer-form').onsubmit=e=>{e.preventDefault();const a=$('#answer');if(!a.value.trim())return;if(sendAction({type:'answer',value:a.value})){draft='';a.value=''}}}
 initCanvas(view.phase==='round'&&view.round.kind==='draw'&&view.round.artist===p.id);
 document.querySelectorAll('[data-ink]').forEach(b=>b.onclick=()=>{strokeColor=b.dataset.ink;document.querySelectorAll('[data-ink]').forEach(x=>x.classList.toggle('selected',x===b))});
 if($('#clear-draw'))$('#clear-draw').onclick=()=>{if(!playerHealthy||!connected||view.pausedAt!=null)return;const seg={type:'clear'};paintSegment(ownCanvas,seg);view.round.strokes=[];queueStroke(seg)};
 updateStatus();refreshControls();const cue=stateKey(view);if(playerCueKey!==cue){playerCueKey=cue;if(view.phase==='reveal'&&view.round.awarded?.[profile.id])$('.reveal-card')?.classList.add('reward-reveal');if(view.phase==='end')celebrate(app,true)}
}
function paintSegment(canvas,seg){if(!canvas||!seg)return;let ctx=canvas.getContext('2d');if(seg.type==='clear'){ctx.clearRect(0,0,canvas.width,canvas.height);return}let [x,y,a,b]=seg.coords;ctx.strokeStyle=seg.color;ctx.lineWidth=seg.width*1.6;ctx.lineCap='round';ctx.lineJoin='round';ctx.beginPath();ctx.moveTo(x*canvas.width,y*canvas.height);ctx.lineTo(a*canvas.width,b*canvas.height);ctx.stroke()}
function initCanvas(artist){currentPointer=null;ownCanvas=$('#drawing');if(!ownCanvas)return;for(const seg of view.round.strokes||[])paintSegment(ownCanvas,seg);if(!artist)return;
 const coord=e=>{const r=ownCanvas.getBoundingClientRect();return [Math.max(0,Math.min(1,(e.clientX-r.left)/r.width)),Math.max(0,Math.min(1,(e.clientY-r.top)/r.height))]};
 ownCanvas.onpointerdown=e=>{if(!connected||!playerHealthy||view.pausedAt!=null||currentPointer)return;e.preventDefault();try{ownCanvas.setPointerCapture(e.pointerId)}catch{}currentPointer=coord(e);lastStrokeTime=0;const seg={type:'line',coords:[...currentPointer,...currentPointer.map((v,i)=>Math.min(1,v+(i===0?.0005:0)))],color:strokeColor,width:strokeColor==='#ffffff'?12:strokeWidth};paintSegment(ownCanvas,seg);view.round.strokes.push(seg);queueStroke(seg)};
 ownCanvas.onpointermove=e=>{if(!currentPointer||!connected||!playerHealthy||view.pausedAt!=null)return;e.preventDefault();if(performance.now()-lastStrokeTime<20)return;lastStrokeTime=performance.now();const pt=coord(e),seg={type:'line',coords:[...currentPointer,...pt],color:strokeColor,width:strokeColor==='#ffffff'?12:strokeWidth};currentPointer=pt;paintSegment(ownCanvas,seg);view.round.strokes.push(seg);queueStroke(seg)};
 const end=()=>{currentPointer=null;flushStrokes()};ownCanvas.onpointerup=end;ownCanvas.onpointercancel=end;ownCanvas.onlostpointercapture=end;
}
setInterval(()=>{if(role==='screen'&&game&&serverUp)game.tick();document.querySelectorAll('[data-clock]').forEach(e=>{e.textContent=clock();e.closest('.timer')?.classList.toggle('urgent',clock()<=5)});},250);
document.addEventListener('visibilitychange',()=>{if(document.visibilityState!=='visible')return;if(role==='screen')keepAwake();if(role==='player'&&everJoined){if(connected){playerConn?.wake?.();try{playerConn?.send({type:'join',profile})}catch{}requestSync()}else if(!connecting)connectPlayer()}});
window.addEventListener('online',()=>{if(role==='player'&&everJoined){if(connected){playerConn?.wake?.();try{playerConn?.send({type:'join',profile})}catch{}requestSync()}else if(!connecting)connectPlayer()}});
window.addEventListener('beforeunload',()=>{if(role==='screen')relayHostStop?.();if(role==='player'&&connected)try{if(local)playerConn.send({type:'leave'})}catch{}});
if(roomParam.length===6){room=roomParam;setProfileFromStorage();joinForm();if(profile?.id&&profile?.name){everJoined=true;connectPlayer()}}else home();
