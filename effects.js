/* Original holiday UI effects. Kept on the shared screen to avoid audio from every phone. */
const CUES=['tap','correct','wrong','win'];
export class PartySound {
 constructor(){this.ctx=null;this.buffers={};this.loading=null;this.enabled=true;
  try{this.enabled=localStorage.getItem('snow-party-sound')!=='off'}catch{}
 }
 unlock(){
  if(!this.enabled)return;
  try{
   const AudioContext=window.AudioContext||window.webkitAudioContext;if(!AudioContext)return;
   if(!this.ctx)this.ctx=new AudioContext();
   if(this.ctx.state==='suspended')this.ctx.resume().catch(()=>{});
   if(!this.loading)this.loading=Promise.all(CUES.map(async name=>{
    try{const response=await fetch('assets/sfx/'+name+'.mp3');if(!response.ok)return;const buffer=await response.arrayBuffer();this.buffers[name]=await this.ctx.decodeAudioData(buffer)}catch{}
   }))
  }catch{}
 }
 toggle(){this.enabled=!this.enabled;try{localStorage.setItem('snow-party-sound',this.enabled?'on':'off')}catch{}if(this.enabled)this.unlock();return this.enabled}
 play(name){
  if(!this.enabled||!this.ctx||this.ctx.state!=='running')return;
  const buffer=this.buffers[name];if(!buffer)return;
  try{const sound=this.ctx.createBufferSource(),gain=this.ctx.createGain();sound.buffer=buffer;gain.gain.value=.65;sound.connect(gain);gain.connect(this.ctx.destination);sound.onended=()=>{try{sound.disconnect();gain.disconnect()}catch{}};sound.start()}catch{}
 }
}
export function celebrate(container,small=false){
 if(!container||window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)return;
 container.querySelector('.confetti-layer')?.remove();
 const layer=document.createElement('div');layer.className='confetti-layer';layer.setAttribute('aria-hidden','true');
 const colors=['#ffc86a','#f7f9ff','#71e2ce','#f59bac','#80b9fc'];
 for(let i=0;i<(small?32:70);i++){const el=document.createElement('i');el.style.setProperty('--x',Math.round(Math.random()*100)+'%');el.style.setProperty('--delay',(Math.random()*1.25).toFixed(2)+'s');el.style.setProperty('--duration',(2.4+Math.random()*2.2).toFixed(2)+'s');el.style.setProperty('--drift',(Math.random()*160-80).toFixed(0)+'px');el.style.setProperty('--spin',(Math.random()*900-450).toFixed(0)+'deg');el.style.background=colors[i%colors.length];layer.append(el)}
 container.append(layer);setTimeout(()=>layer.remove(),6500)
}
