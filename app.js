(() => {
"use strict";
const screenEl=document.getElementById("screen");
const enc=new TextEncoder();
const params=new URLSearchParams(location.search);
let vm=null,version="",ready=false,saving=null,disabled=false;
let serial="",control="",seq=1,agentReady=false,chain=Promise.resolve();
let lastActivity=0,savedAt=0;
const pending=new Map();
window.fdech={started:0,ready:null,events:[]};

function b64(a){let s="";for(let i=0;i<a.length;i+=8192)s+=String.fromCharCode.apply(null,a.subarray(i,i+8192));return btoa(s);}
function unb64(s){return Uint8Array.from(atob(s),c=>c.charCodeAt(0));}

function db(){
 return new Promise((resolve,reject)=>{
  const r=indexedDB.open("fdech-x",1);
  r.onupgradeneeded=()=>r.result.createObjectStore("snapshots");
  r.onsuccess=()=>resolve(r.result);
  r.onerror=()=>reject(r.error);
 });
}
async function storage(mode,value){
 const d=await db();
 try{
  return await new Promise((resolve,reject)=>{
   const tx=d.transaction("snapshots",mode==="get"?"readonly":"readwrite");
   const s=tx.objectStore("snapshots");
   const r=mode==="get"?s.get("current"):mode==="delete"?s.delete("current"):s.put(value,"current");
   tx.oncomplete=()=>resolve(r.result);
   tx.onerror=()=>reject(tx.error);
   tx.onabort=()=>reject(tx.error);
  });
 }finally{d.close();}
}

async function decodeState(blob){
 if(!blob)return null;
 return await new Response(blob.stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
}

function rpc(command,timeout=120000){
 const run=()=>new Promise((resolve,reject)=>{
  if(!vm){reject(new Error("VM unavailable"));return;}
  const id=String(seq++);
  const timer=setTimeout(()=>{pending.delete(id);reject(new Error("Guest command timed out"));},timeout);
  pending.set(id,{resolve,reject,timer});
  const bytes=enc.encode(id+" "+b64(enc.encode(command))+"\n");
  vm.serial_send_bytes(0,bytes);
  try{vm.v86.cpu.stop_idling();}catch(_){}
 });
 if(saving)return saving.catch(()=>{}).then(()=>rpc(command,timeout));
 const result=chain.then(run,run);
 chain=result.catch(()=>{});
 return result;
}

async function save(){
 if(!vm||!ready||disabled||!agentReady||params.has("nosave"))return;
 if(saving)return saving;
 if(pending.size)return;
 const target=vm;
 saving=(async()=>{
  await chain;
  try{
   // Drop file cache before saving to keep the snapshot small.
   const state=await target.save_state();
   const blob=await new Response(new Blob([state]).stream().pipeThrough(new CompressionStream("gzip"))).blob();
   if(!disabled&&target===vm){
    await storage("put",{version,time:Date.now(),blob});
    savedAt=Date.now();
   }
  }catch(e){console.warn("Could not save VM",e);}
 })();
 try{await saving;}finally{saving=null;}
}

async function reset(){
 disabled=true;
 if(saving)await saving;
 await storage("delete").catch(()=>{});
 location.reload();
}

async function fetchBlob(url){
 const r=await fetch(url,{cache:"no-cache"});
 if(!r.ok)throw new Error(url+": "+r.status);
 return r;
}

let currentSize=[720,450,0];
function fit(){
 const layer=screenEl.querySelector(".vm-layer");
 if(!layer)return;
 const canvas=layer.querySelector("canvas");
 let w,h;
 if(canvas&&canvas.style.display!=="none"){
   w=canvas.width;h=canvas.height;
   canvas.style.width=w+"px";canvas.style.height=h+"px";
 }else{
   const text=layer.querySelector(".v86-screen");
   w=text?.offsetWidth||720;h=text?.offsetHeight||450;
 }
 if(!w||!h)return;
 const scale=Math.min(innerWidth/w,innerHeight/h);
 layer.style.width=w+"px";layer.style.height=h+"px";
 layer.style.transform="translate(-50%, -50%) scale("+scale+")";
}
window.addEventListener("resize",fit);

async function boot(){
 window.fdech.started=performance.now();
 const meta=await (await fetchBlob("./os/version.json")).json();
 version=meta.version;
 window.fdech.version=version;
 const q="?v="+encodeURIComponent(version);
 let initial=null,source="cold";
 const fresh=params.has("fresh");
 if(!fresh){
  try{
   const saved=await storage("get");
   if(saved&&saved.version===version){
    initial=await decodeState(saved.blob);source="saved";
   }
  }catch(e){console.warn(e);}
 }
 if(!initial&&!params.has("cold")&&!fresh&&meta.snapshot){
  try{
   let blob=null;
   const url=new URL("./os/"+meta.snapshot+q,location.href).href;
   let cache=null;
   try{cache=await caches.open("fdech-x-"+version);const hit=await cache.match(url);if(hit)blob=await hit.blob();}catch(_){}
   if(!blob){
    const r=await fetch(url);
    if(r.ok)blob=await r.blob();
    else{
     const parts=[];
     for(let i=0;i<4;i++){
      const pr=await fetch(url.replace(/\?.*$/, "")+".part"+i+(url.includes("?")?url.slice(url.indexOf("?")):""));
      if(!pr.ok)break;
      parts.push(await pr.arrayBuffer());
     }
     if(!parts.length)throw new Error("Snapshot: "+r.status);
     blob=new Blob(parts);
    }
    if(cache&&blob)cache.put(url,new Response(blob)).catch(()=>{});
   }
   initial=await decodeState(blob);source="snapshot";
  }catch(e){console.warn(e);}
 }
 layerSetup();
 const opts={
  wasm_path:"./v86/v86.wasm",
  memory_size:1024*1024*1024,
  vga_memory_size:8*1024*1024,
  bios:{url:"./v86/seabios.bin"},
  vga_bios:{url:"./v86/vgabios.bin"},
  screen_container:screenEl.firstElementChild,
  autostart:true,
  uart1:true,
  disable_jit:false,
  disable_keyboard:false,
  disable_mouse:false,
  disable_speaker:true,
  preserve_mac_from_state_image:true,
  net_device:{type:"virtio",relay_url:"wisps://wisp.mercurywork.shop/"},
  filesystem:{baseurl:"./os/flat/",basefs:"./os/fs.json"+q}
 };
 if(initial){
  opts.initial_state={buffer:initial};
 }else{
  opts.bzimage={url:"./os/vmlinuz"+q};
  opts.initrd={url:"./os/initramfs.img"+q};
  opts.cmdline="console=tty0 rw loglevel=5 video=1024x768 video=1280x720";
 }
 window.fdech.source=source;
 const V86=window.V86||window.V86Starter;
 vm=new V86(opts);
 window.__FDECH_VM=vm;

 const d0=new TextDecoder(),d1=new TextDecoder();
 let c0=[],c1=[],scheduled=false;
 function flush(){
  scheduled=false;
  if(c0.length){serial+=d0.decode(Uint8Array.from(c0),{stream:true});c0=[];}
  if(c1.length){control+=d1.decode(Uint8Array.from(c1),{stream:true});c1=[];}
  let i;
  while((i=serial.indexOf("\n"))>=0){
   const line=serial.slice(0,i);serial=serial.slice(i+1);
   if(line.includes("FDECH-AGENT-READY")){agentReady=true;continue;}
   const m=line.match(/\x1e(\d+) (\d+) ([A-Za-z0-9+/=]*)/);
   if(!m)continue;
   const p=pending.get(m[1]);if(!p)continue;
   clearTimeout(p.timer);pending.delete(m[1]);
   const out=new TextDecoder().decode(unb64(m[3]));
   if(+m[2]===0)p.resolve(out);else p.reject(new Error(out.trim()||("Exit "+m[2])));
  }
  while((i=control.indexOf("\n"))>=0){
   const line=control.slice(0,i).trim();control=control.slice(i+1);
   window.fdech.events.push(line);
   if(line==="FDECH-READY")markReady();
   if(line==="FDECH-RESET")reset();
   if(line==="FDECH-POWEROFF")powerOff();
  }
 }
 vm.add_listener("serial0-output-byte",b=>{c0.push(b&255);if(!scheduled){scheduled=true;setTimeout(flush,0);}});
 vm.add_listener("serial1-output-byte",b=>{c1.push(b&255);if(!scheduled){scheduled=true;setTimeout(flush,0);}});
 vm.bus.register("screen-set-size",s=>{currentSize=s;requestAnimationFrame(fit);});

 vm.add_listener("screen-set-size",s=>{currentSize=s;requestAnimationFrame(fit);});

 function markReady(){
  if(ready)return;
  ready=true;window.__FDECH_READY=true;
  window.fdech.ready=performance.now()-window.fdech.started;
  fit();
  focusScreen();
  if(initial)readGuestCaps();
  setTimeout(()=>{if(!initial){save();}},4000);
  try{
   caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith("fdech-x-")&&k!=="fdech-x-"+version).map(k=>caches.delete(k))));
  }catch(_){}
 }
 if(initial){
  vm.add_listener("emulator-started",()=>{
   agentReady=true;
   markReady();
   setTimeout(()=>{
    rpc("date -s @"+Math.floor(Date.now()/1000)+" >/dev/null 2>&1 || true").catch(()=>{});
   },1000);
  });
 }
}
function layerSetup(){
 const layer=document.createElement("div");layer.className="vm-layer";
 layer.tabIndex=0;
 screenEl.tabIndex=0;
 screenEl.appendChild(layer);
 setInterval(fit,500);
}
let off=false;
async function powerOff(){
 if(off)return;
 await save();
 ready=false;off=true;
 if(vm){await vm.stop();}
 screenEl.style.background="#000";
 screenEl.firstElementChild.style.visibility="hidden";
}
function focusScreen(){
 const canvas=screenEl.querySelector("canvas");
 const target=canvas||screenEl;
 try{target.tabIndex=0;target.focus({preventScroll:true});}catch(_){}
 try{window.focus();}catch(_){}
}
function syncPointer(e){
 if(e.__fdechSync||typeof e.clientX!=="number")return;
 const layer=screenEl.querySelector(".vm-layer")||screenEl;
 const ev=new MouseEvent("mousemove",{
  bubbles:true,cancelable:true,view:window,
  clientX:e.clientX,clientY:e.clientY,
  screenX:e.screenX,screenY:e.screenY,
  buttons:e.buttons||0
 });
 ev.__fdechSync=true;
 const dest=screenEl.querySelector("canvas")||layer;
 dest.dispatchEvent(ev);
 try{
  const d=vm&&vm.v86&&vm.v86.cpu&&vm.v86.cpu.devices;
  if(d&&d.vmware&&d.vmware.absolute&&d.vmware.queue.length){
   d.ps2.send_mouse_packet(0,0);
   vm.v86.cpu.stop_idling();
  }
 }catch(_){}
}
window.addEventListener("pointerdown",e=>{
 syncPointer(e);
 focusScreen();
 if(off){location.reload();return;}
 if(ready&&vm&&!document.pointerLockElement&&!vm.absolute_pointer_enabled){
   try{
    const p=screenEl.requestPointerLock();
    if(p&&p.catch)p.catch(()=>{});
   }catch(_){}
 }
},true);
window.addEventListener("mousedown",syncPointer,true);
window.addEventListener("load",focusScreen);
window.addEventListener("pageshow",focusScreen);

for(const type of ["keydown","pointerdown"]){
 window.addEventListener(type,e=>{
  lastActivity=Date.now();
 },{capture:true,passive:true});
}
// The emulator signals PS/2 before recording an absolute move.
// Send a final notification so a stationary pointer still reaches that position.
let mouseNotify=0;
window.addEventListener("mousemove",()=>{
 if(!vm||mouseNotify)return;
 mouseNotify=setTimeout(()=>{
  mouseNotify=0;
  try{
   const d=vm.v86.cpu.devices;
   if(d.vmware.absolute&&d.vmware.queue.length){
    d.ps2.send_mouse_packet(0,0);
    vm.v86.cpu.stop_idling();
   }
  }catch(_){}
 },16);
});

const keyCodeMap={8:14,9:15,13:28,16:42,17:29,18:56,20:58,27:1,32:57,33:57417,34:57425,35:57423,36:57415,37:57419,38:57416,39:57421,40:57424,45:57426,46:57427,48:11,49:2,50:3,51:4,52:5,53:6,54:7,55:8,56:9,57:10,65:30,66:48,67:46,68:32,69:18,70:33,71:34,72:35,73:23,74:36,75:37,76:38,77:50,78:49,79:24,80:25,81:16,82:19,83:31,84:20,85:22,86:47,87:17,88:45,89:21,90:44,91:57435,93:57436,186:39,187:13,188:51,189:12,190:52,191:53,192:41,219:26,220:43,221:27,222:40};
function sendScan(code,down){
 if(!vm||!code)return;
 const bytes=[];
 if(code>255)bytes.push(code>>8);
 bytes.push((code&255)|(down?0:128));
 try{vm.keyboard_send_scancodes(bytes);}catch(_){}
}
// macOS emits only keydown when Caps Lock turns on and only keyup when it turns off.
// Match the guest to the host lock state and always send a complete key press.
let guestCaps=false,hostCaps=null,capsChanges=0;
function toggleGuestCaps(){
 if(!vm||off)return;
 try{
  vm.keyboard_send_scancodes([0x3a,0xba]);
  guestCaps=!guestCaps;
  capsChanges++;
  try{vm.v86.cpu.stop_idling();}catch(_){}
 }catch(_){}
}
function syncCaps(){
 if(!vm||!ready||off||hostCaps===null)return;
 if(hostCaps!==guestCaps)toggleGuestCaps();
}
function readGuestCaps(){
 const target=vm,changes=capsChanges;
 rpc("cat /sys/class/leds/input0::capslock/brightness 2>/dev/null || true").then(v=>{
  if(target!==vm||changes!==capsChanges)return;
  const value=v.trim();
  if(!/^\d+$/.test(value))return;
  guestCaps=Number(value)!==0;
  syncCaps();
 }).catch(()=>{});
}
for(const type of ["keydown","keyup","pointerdown"]){
 window.addEventListener(type,e=>{
  const caps=type!=="pointerdown"&&(e.code==="CapsLock"||(!e.code&&(e.key==="CapsLock"||e.keyCode===20)));
  const editable=e.target&&(e.target.nodeName==="INPUT"||e.target.nodeName==="TEXTAREA");
  if(caps){
   lastActivity=Date.now();
   e.preventDefault();
   e.stopPropagation();
   e.stopImmediatePropagation();
   if(e.repeat)return;
  }
  if(editable)return;
  if(typeof e.getModifierState==="function"){
   hostCaps=!!e.getModifierState("CapsLock");
   syncCaps();
  }else if(caps){
   toggleGuestCaps();
  }
 },true);
}
window.addEventListener("focus",syncCaps);

window.addEventListener("keydown",e=>{
 if(e.code)return;
 if(e.target&&(e.target.nodeName==="INPUT"||e.target.nodeName==="TEXTAREA"))return;
 const code=keyCodeMap[e.keyCode||e.which];
 if(!code)return;
 e.preventDefault();
 sendScan(code,true);
},true);
window.addEventListener("keyup",e=>{
 if(e.code)return;
 const code=keyCodeMap[e.keyCode||e.which];
 if(!code)return;
 e.preventDefault();
 sendScan(code,false);
},true);
window.addEventListener("contextmenu",e=>e.preventDefault());
setInterval(()=>{
 if(ready&&lastActivity>savedAt&&Date.now()-lastActivity>15000)save();
},30000);
document.addEventListener("visibilitychange",()=>{
 if(document.visibilityState==="hidden"&&ready&&lastActivity>savedAt)save();
});

window.fdech.rpc=rpc;window.fdech.save=save;window.fdech.reset=reset;
boot().catch(e=>{console.error(e);window.fdech.error=String(e.stack||e);});
})();
