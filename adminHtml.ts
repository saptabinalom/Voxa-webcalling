function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function renderAdminHtml(groupName: string): string {
  const safeGroup = escapeHtml(groupName || 'Voxa Lounge');
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="robots" content="noindex,nofollow">
<meta name="theme-color" content="#07060b">
<title>Admin · ${safeGroup}</title>
<link rel="icon" type="image/png" href="/assets/aistudio/Voxa_Neon_Calling_App_Logo_77a899fe.png">
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap" rel="stylesheet">
<style>
:root{
  --bg:#07060b;--s1:#100d1b;--s2:#181329;--tx:#f5f3ff;--mu:#9c92bc;
  --ac:#a855f7;--ac2:#7c3aed;--rd:#ff4d6a;--grn:#2ee6a6;
  --g:linear-gradient(135deg,#7c3aed,#a855f7);--bd:#a855f72e;
}
*{box-sizing:border-box;margin:0;padding:0;-webkit-tap-highlight-color:transparent}
html,body{min-height:100%;font-family:Inter,system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:var(--bg);color:var(--tx)}
button{font:inherit;color:inherit;border:0;background:none;cursor:pointer}
input{font:inherit}
.i{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round;flex:none}
::-webkit-scrollbar{width:6px}::-webkit-scrollbar-thumb{background:#a855f733;border-radius:6px}

#login{position:fixed;inset:0;display:flex;align-items:center;justify-content:center;padding:18px;overflow-x:hidden;overflow-y:auto;background:var(--bg);z-index:5}
#login::before,#login::after,#login .orb{content:"";position:absolute;border-radius:50%;filter:blur(95px);opacity:.48;animation:float 15s ease-in-out infinite alternate}
#login::before{width:440px;height:440px;background:#7c3aed;left:-140px;top:-140px}
#login::after{width:440px;height:440px;background:#c026d3;right:-160px;bottom:-160px;animation-delay:-7s}
#login .orb{width:300px;height:300px;background:#6366f1;left:55%;top:8%;opacity:.26;animation-delay:-3s}
@keyframes float{to{transform:translate(80px,60px) scale(1.18)}}
#login .grid{position:absolute;inset:0;background-image:linear-gradient(#ffffff08 1px,transparent 1px),linear-gradient(90deg,#ffffff08 1px,transparent 1px);background-size:44px 44px;-webkit-mask-image:radial-gradient(circle at 50% 50%,#000 0,transparent 72%);mask-image:radial-gradient(circle at 50% 50%,#000 0,transparent 72%)}

.lc{position:relative;z-index:1;width:100%;max-width:400px;padding:36px 28px 26px;border-radius:28px;text-align:center;background:linear-gradient(160deg,#181329f0,#0d0a16f5);border:1px solid #a855f738;backdrop-filter:blur(28px) saturate(150%);-webkit-backdrop-filter:blur(28px) saturate(150%);box-shadow:0 40px 90px #000c,inset 0 1px 0 #ffffff1f;animation:rise .65s cubic-bezier(.2,.8,.2,1)}
.lc.shake{animation:shake .45s}
@keyframes rise{from{opacity:0;transform:translateY(24px) scale(.96)}}
@keyframes shake{20%,60%{transform:translateX(-9px)}40%,80%{transform:translateX(9px)}}
.shield{position:relative;width:80px;height:80px;margin:0 auto 20px;border-radius:24px;display:flex;align-items:center;justify-content:center;background:var(--g);color:#fff;box-shadow:0 14px 40px #7c3aed66;animation:bob 3.6s ease-in-out infinite}
.shield::after{content:"";position:absolute;inset:-7px;border-radius:30px;border:1px solid #a855f755;animation:ping 2.6s ease-out infinite}
@keyframes bob{50%{transform:translateY(-6px) rotate(-3deg)}}
@keyframes ping{0%{transform:scale(.92);opacity:.9}100%{transform:scale(1.22);opacity:0}}
.shield .i{width:38px;height:38px;stroke-width:2.2}
.lc h1{font-size:28px;font-weight:800;letter-spacing:-.5px;margin-bottom:6px;background:linear-gradient(90deg,#fff,#d8b4fe);-webkit-background-clip:text;background-clip:text;color:transparent}
.lc .sub{color:var(--mu);font-size:13.5px;line-height:1.5;margin-bottom:22px}
.lc .sub b{color:#f5f3ff;font-weight:600}
.fld{display:flex;align-items:center;gap:10px;background:#07060bcc;border:1px solid var(--bd);border-radius:16px;padding:0 8px 0 16px;margin-bottom:10px;color:var(--mu);transition:.2s}
.fld:focus-within{border-color:var(--ac);color:var(--ac);box-shadow:0 0 0 4px #8b5cf624}
.fld input{flex:1;min-width:0;background:none;border:0;outline:0;color:var(--tx);font-size:15px;padding:15px 0}
.fld input::placeholder{color:#6f678d}
.eye{width:38px;height:38px;border-radius:12px;display:flex;align-items:center;justify-content:center;color:var(--mu);transition:.2s}
.eye:hover{background:#ffffff14;color:var(--tx)}
.hint{min-height:20px;font-size:13px;margin:2px 0 8px;text-align:left;padding-left:4px}
.hint.err{color:#ff8a9c}.hint.warn{color:#ffd166}
.btn{position:relative;width:100%;padding:15px;border-radius:16px;background:var(--g);color:#fff;font-weight:700;font-size:15px;box-shadow:0 12px 30px #7c3aed4d;transition:.2s;display:flex;align-items:center;justify-content:center;gap:10px}
.btn:hover{filter:brightness(1.08);transform:translateY(-1px)}.btn:active{transform:scale(.98)}
.btn:disabled{opacity:.7;pointer-events:none}
.spin{width:18px;height:18px;border-radius:50%;border:2.5px solid #ffffff55;border-top-color:#fff;animation:sp .7s linear infinite;display:none}
.btn.load .spin{display:block}
@keyframes sp{to{transform:rotate(360deg)}}
.lf{margin-top:18px;color:#6f678d;font-size:12px;display:flex;align-items:center;justify-content:center;gap:6px}
.lf .i{width:13px;height:13px}

#dash{display:none;max-width:980px;margin:0 auto;padding:0 14px 90px}
.hdr{position:sticky;top:0;z-index:20;display:flex;align-items:center;gap:12px;padding:12px 4px;margin-bottom:6px;background:#07060be6;backdrop-filter:blur(16px);-webkit-backdrop-filter:blur(16px);border-bottom:1px solid #a855f722}
.hlogo{width:40px;height:40px;border-radius:13px;background:var(--g);color:#fff;display:flex;align-items:center;justify-content:center;box-shadow:0 6px 18px #7c3aed44}
.htx{flex:1;min-width:0}.htx b{display:block;font-size:16px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.htx small{color:var(--mu);font-size:12px;display:flex;align-items:center;gap:6px}
.live{width:7px;height:7px;border-radius:50%;background:var(--grn);box-shadow:0 0 0 0 #2ee6a680;animation:lv 1.8s infinite}
@keyframes lv{to{box-shadow:0 0 0 8px #2ee6a600}}
.ib{width:40px;height:40px;border-radius:12px;background:#ffffff10;display:flex;align-items:center;justify-content:center;color:#d8d1f2;transition:.18s}
.ib:hover{background:#a855f724;color:#d8b4fe}.ib.sp .i{animation:sp .7s linear infinite}

.tabs{display:flex;gap:6px;overflow-x:auto;padding:10px 2px 12px;scrollbar-width:none}
.tabs::-webkit-scrollbar{display:none}
.tab{flex:none;display:flex;align-items:center;gap:8px;padding:10px 16px;border-radius:14px;background:#ffffff0a;border:1px solid transparent;color:var(--mu);font-weight:600;font-size:14px;transition:.2s}
.tab:hover{color:var(--tx)}
.tab.on{background:linear-gradient(135deg,#7c3aed33,#a855f724);border-color:#a855f766;color:#e9d5ff}
.tab em{font-style:normal;font-size:11.5px;min-width:20px;padding:2px 7px;border-radius:10px;background:#ffffff18;color:var(--tx)}
.tab.on em{background:var(--g);color:#fff}
.pane{display:none;animation:rise .32s}.pane.on{display:block}
.stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px;margin-bottom:14px}
.st{position:relative;overflow:hidden;padding:16px;border-radius:18px;background:linear-gradient(160deg,#181329d9,#100d1bd9);border:1px solid var(--bd)}
.st::after{content:"";position:absolute;right:-24px;top:-24px;width:84px;height:84px;border-radius:50%;background:var(--c,#a855f7);opacity:.16;filter:blur(8px)}
.st b{display:block;font-size:28px;font-weight:800;letter-spacing:-.5px}
.st span{color:var(--mu);font-size:12.5px;font-weight:500}
.card{background:linear-gradient(160deg,#151125e0,#0e0b18e0);border:1px solid var(--bd);border-radius:20px;padding:16px;margin-bottom:14px}
.card h2{font-size:15px;font-weight:700;margin-bottom:12px;display:flex;align-items:center;gap:10px}
.card h2 span{flex:1}
.strip{display:flex;gap:14px;overflow-x:auto;padding-bottom:4px}
.chip{flex:none;width:64px;text-align:center;font-size:11.5px;color:var(--mu)}
.chip .av{margin:0 auto 6px}
.chip div:last-child{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.av{position:relative;flex:none;width:46px;height:46px;border-radius:50%;background:var(--g);color:#fff;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:18px}
.av img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;border-radius:50%}
.av.big{width:56px;height:56px;font-size:22px}
.av .dot{position:absolute;right:0;bottom:0;width:13px;height:13px;border-radius:50%;background:var(--grn);border:2.5px solid #100d1b}
.av.off{filter:grayscale(.9) brightness(.7)}
.tool{display:flex;gap:10px;margin-bottom:12px;flex-wrap:wrap}
.search{flex:1;min-width:180px;display:flex;align-items:center;gap:10px;background:#07060bcc;border:1px solid var(--bd);border-radius:14px;padding:0 14px;color:var(--mu)}
.search:focus-within{border-color:var(--ac);color:#e9d5ff}
.search input{flex:1;background:none;border:0;outline:0;color:var(--tx);padding:12px 0;font-size:14.5px;min-width:0}
.seg{display:flex;background:#07060bcc;border:1px solid var(--bd);border-radius:14px;padding:3px}
.seg button{padding:8px 14px;border-radius:11px;font-size:13px;font-weight:600;color:var(--mu)}
.seg .on{background:var(--g);color:#fff}
.row{display:flex;align-items:center;gap:12px;padding:11px 6px;border-bottom:1px solid #ffffff0d;animation:rise .28s}
.row:last-child{border:0}
.row .m{flex:1;min-width:0}
.row .nm{display:flex;align-items:center;gap:8px;font-weight:600;font-size:15px}
.row .nm span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.row small{display:block;color:var(--mu);font-size:12.5px;margin-top:2px}
.row p{font-size:14.5px;word-break:break-word;margin-top:3px;line-height:1.4}
.tag{flex:none;font-size:10.5px;font-weight:700;padding:2px 8px;border-radius:8px;text-transform:uppercase;letter-spacing:.3px}
.tag.on{background:#2ee6a61f;color:var(--grn)}.tag.bn{background:#ff4d6a26;color:#ff8a9c}
.bt{flex:none;padding:9px 15px;border-radius:12px;font-size:13.5px;font-weight:700;transition:.15s}
.bt:active{transform:scale(.94)}
.bt.red{background:#ff4d6a24;color:#ff8a9c}.bt.red:hover{background:#ff4d6a3d}
.bt.grn{background:#a855f724;color:#e9d5ff}.bt.grn:hover{background:#a855f73d}
.bt.solid{background:var(--rd);color:#fff;box-shadow:0 8px 22px #ff4d6a55}
.empty{color:var(--mu);text-align:center;padding:26px 8px;font-size:14px}
.addban{display:flex;gap:10px;margin-bottom:12px}
.addban .search{flex:1}

#mv{position:fixed;inset:0;z-index:60;display:none;align-items:center;justify-content:center;padding:18px;background:#000000b8;backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px)}
#mv.show{display:flex}
.md{width:100%;max-width:380px;padding:24px 22px 20px;border-radius:26px;text-align:center;background:linear-gradient(180deg,#1b1530,#100d1b);border:1px solid #a855f738;box-shadow:0 30px 80px #000c;animation:rise .28s cubic-bezier(.2,.9,.3,1.1)}
.md .av{margin:0 auto 12px}
.md .ic{width:60px;height:60px;border-radius:50%;background:#ff4d6a26;color:var(--rd);display:flex;align-items:center;justify-content:center;margin:0 auto 12px}
.md .ic .i{width:26px;height:26px}
.md h3{font-size:19px;font-weight:700;margin-bottom:6px}
.md p{color:var(--mu);font-size:14px;line-height:1.5;margin-bottom:16px}
.ck{display:flex;align-items:center;gap:10px;text-align:left;padding:12px 14px;margin-bottom:14px;border-radius:14px;background:#ffffff0d;font-size:14px;cursor:pointer}
.ck input{width:18px;height:18px;accent-color:var(--rd);flex:none}
.md .fld{padding:0 14px;margin-bottom:14px}.md .fld input{padding:13px 0}
.mb{display:flex;gap:10px}.mb button{flex:1;padding:14px;border-radius:15px;font-weight:700;background:#ffffff14}
#toast{position:fixed;left:50%;bottom:26px;transform:translateX(-50%) translateY(20px);opacity:0;pointer-events:none;background:#141024f7;border:1px solid #a855f744;padding:12px 22px;border-radius:24px;font-size:14px;font-weight:500;z-index:80;box-shadow:0 12px 34px #000b;transition:.3s}
#toast.show{opacity:1;transform:translateX(-50%)}
@media(max-width:520px){.lc{padding:32px 20px 22px}.bt{padding:9px 12px}}
</style></head><body>
<svg width="0" height="0" style="position:absolute"><defs>
<symbol id="i-shield" viewBox="0 0 24 24"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="M9 12l2 2 4-4"/></symbol>
<symbol id="i-lock" viewBox="0 0 24 24"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></symbol>
<symbol id="i-eye" viewBox="0 0 24 24"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></symbol>
<symbol id="i-eyeoff" viewBox="0 0 24 24"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/></symbol>
<symbol id="i-refresh" viewBox="0 0 24 24"><polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/></symbol>
<symbol id="i-out" viewBox="0 0 24 24"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></symbol>
<symbol id="i-search" viewBox="0 0 24 24"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></symbol>
<symbol id="i-ban" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><line x1="4.93" y1="4.93" x2="19.07" y2="19.07"/></symbol>
<symbol id="i-trash" viewBox="0 0 24 24"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/></symbol>
</defs></svg>

<div id="login"><div class="grid"></div><div class="orb"></div>
<div class="lc" id="lc">
<div class="shield"><svg class="i"><use href="#i-shield"/></svg></div>
<h1>Admin Login</h1>
<div class="sub" id="sub">Restricted area for <b>${safeGroup}</b><br>Enter your Render admin password to continue</div>
<form id="lform" autocomplete="off">
<div class="fld"><svg class="i"><use href="#i-lock"/></svg><input id="pw" type="password" placeholder="Admin password" autocomplete="current-password" autofocus><button type="button" class="eye" id="eye" aria-label="Show password"><svg class="i"><use href="#i-eye"/></svg></button></div>
<div class="hint" id="hint"></div>
<button type="submit" class="btn" id="go"><span class="spin"></span><span id="gt">Unlock Admin</span></button>
</form>
<div class="lf"><svg class="i"><use href="#i-lock"/></svg>Standalone Render Console · 8h encrypted session</div>
</div></div>

<div id="dash">
<div class="hdr"><div class="hlogo"><svg class="i"><use href="#i-shield"/></svg></div>
<div class="htx"><b id="gn">Admin · ${safeGroup}</b><small><i class="live"></i><span id="lv">Live</span></small></div>
<button class="ib" id="rf" aria-label="Refresh"><svg class="i"><use href="#i-refresh"/></svg></button>
<button class="ib" id="lo" aria-label="Log out"><svg class="i"><use href="#i-out"/></svg></button></div>
<div class="tabs" id="tabs">
<button class="tab on" data-p="ov">Overview</button>
<button class="tab" data-p="us">Users <em id="c-us">0</em></button>
<button class="tab" data-p="bn">Banned <em id="c-bn">0</em></button>
<button class="tab" data-p="ms">Messages <em id="c-ms">0</em></button></div>

<div class="pane on" id="p-ov">
<div class="stats" id="stats"></div>
<div class="card"><h2><span>Online now</span></h2><div class="strip" id="onl"></div></div>
<div class="card"><h2><span>Newest members</span></h2><div class="strip" id="newu"></div></div>
</div>

<div class="pane" id="p-us"><div class="card">
<div class="tool"><label class="search"><svg class="i"><use href="#i-search"/></svg><input id="q" placeholder="Search name or username"></label>
<div class="seg" id="seg"><button data-f="all" class="on">All</button><button data-f="on">Online</button><button data-f="off">Offline</button></div></div>
<div id="users"></div></div></div>

<div class="pane" id="p-bn"><div class="card">
<div class="addban"><label class="search"><svg class="i"><use href="#i-ban"/></svg><input id="bu" placeholder="Ban a username" maxlength="20" autocapitalize="off"></label><button class="bt solid" id="bb">Ban</button></div>
<div id="bans"></div></div></div>

<div class="pane" id="p-ms"><div class="card">
<h2><span>Latest messages</span><button class="bt red" id="clr">Delete all</button></h2>
<div id="msgs"></div></div></div>
</div>

<div id="mv"><div class="md" id="md"></div></div>
<div id="toast"></div>
<script>
const $=id=>document.getElementById(id);
let D=null,filt="all",busy=false,tm=null,admToken=null,isClaimed=true;
function mk(t,c,x){const e=document.createElement(t);if(c)e.className=c;if(x!=null)e.textContent=x;return e}
function ico(n){const s=document.createElementNS("http://www.w3.org/2000/svg","svg");s.setAttribute("class","i");const u=document.createElementNS("http://www.w3.org/2000/svg","use");u.setAttribute("href","#i-"+n);s.appendChild(u);return s}
function toast(t){const e=$("toast");e.textContent=t;e.classList.add("show");clearTimeout(e._t);e._t=setTimeout(()=>e.classList.remove("show"),2600)}
async function api(p,b,m){
  const headers={"Content-Type":"application/json","X-Requested-With":"XMLHttpRequest"};
  if(admToken)headers["Authorization"]="Bearer "+admToken;
  const method=m||(p==="data"||p==="status"?"GET":"POST");
  const r=await fetch("/admin/api/"+p,{
    method,
    headers,
    body:method==="GET"?undefined:JSON.stringify(b||{}),
    credentials:"same-origin",
    cache:"no-store"
  });
  const d=await r.json().catch(()=>({}));
  if(!r.ok){const e=new Error(d.error||"Error");e.code=r.status;throw e}
  return d;
}
function avatar(id,name,cls,on){
  const a=mk("div","av"+(cls?" "+cls:""),(name||"?")[0].toUpperCase());
  if(id){const i=new Image();i.alt="";i.onload=()=>a.appendChild(i);i.src="/avatar/"+id+"?v="+Math.floor(Date.now()/60000)}
  if(on===true){a.appendChild(mk("i","dot"))}
  return a;
}
function ago(ts){if(!ts)return"never";const s=Math.max(0,Math.floor(((D?D.now:Date.now())-ts)/1000));
  if(s<60)return"just now";if(s<3600)return Math.floor(s/60)+" min ago";if(s<86400)return Math.floor(s/3600)+" hr ago";
  if(s<2592000)return Math.floor(s/86400)+" days ago";return new Date(ts).toLocaleDateString()}
function dt(ts){return ts?new Date(ts).toLocaleString([],{day:"numeric",month:"short",year:"numeric",hour:"2-digit",minute:"2-digit"}):"unknown"}

function showLogin(){
  $("dash").style.display="none";
  $("login").style.display="flex";
  $("pw").value="";
  $("pw").focus();
  clearInterval(tm);
}
function hint(t,c){const h=$("hint");h.textContent=t||"";h.className="hint"+(c?" "+c:"")}
$("eye").onclick=()=>{
  const p=$("pw"),sh=p.type==="password";
  p.type=sh?"text":"password";
  $("eye").firstChild.firstChild.setAttribute("href",sh?"#i-eyeoff":"#i-eye");
  p.focus();
};
$("pw").addEventListener("keydown",e=>{
  if(e.getModifierState&&e.getModifierState("CapsLock"))hint("Caps Lock is on","warn");
  else if($("hint").classList.contains("warn"))hint("");
});
$("pw").addEventListener("input",()=>{if($("hint").classList.contains("err"))hint("")});
$("lform").onsubmit=async(e)=>{
  e.preventDefault();
  const b=$("go");
  if(!$("pw").value)return hint("Enter the admin password","err");
  hint("");b.classList.add("load");b.disabled=true;$("gt").textContent="Verifying...";
  try{
    const endpoint=isClaimed?"login":"claim";
    const res=await api(endpoint,{password:$("pw").value},"POST");
    if(res&&res.token)admToken=res.token;
    isClaimed=true;
    $("gt").textContent="Welcome";
    await load(true);
  }catch(err){
    hint(err.message,"err");
    const c=$("lc");c.classList.remove("shake");void c.offsetWidth;c.classList.add("shake");
    $("pw").select();
  }
  b.classList.remove("load");b.disabled=false;$("gt").textContent=isClaimed?"Unlock Admin":"Claim Access";
};
$("lo").onclick=async()=>{
  admToken=null;
  try{await api("logout",{},"POST")}catch(e){}
  showLogin();
};

document.querySelectorAll(".tab").forEach(t=>t.onclick=()=>{
  document.querySelectorAll(".tab").forEach(x=>x.classList.toggle("on",x===t));
  document.querySelectorAll(".pane").forEach(p=>p.classList.toggle("on",p.id==="p-"+t.dataset.p));
});
document.querySelectorAll("#seg button").forEach(b=>b.onclick=()=>{
  filt=b.dataset.f;
  document.querySelectorAll("#seg button").forEach(x=>x.classList.toggle("on",x===b));
  drawUsers();
});
$("q").oninput=drawUsers;

async function init(){
  try{
    const st=await api("status",undefined,"GET");
    isClaimed=!!st.claimed;
    if(!isClaimed){
      $("pw").placeholder="Create admin password (6+ chars)";
      $("gt").textContent="Claim Access";
      $("sub").innerHTML="No <b>ADMIN_PASS</b> set on Render yet.<br>Create a first-run admin password (6+ chars).";
    }else if(st.envConfigured){
      $("pw").placeholder="Enter Render ADMIN_PASS";
      $("gt").textContent="Unlock Admin";
      $("sub").innerHTML="Restricted area for <b>${safeGroup}</b><br>Enter your Render <b>ADMIN_PASS</b> to sign in";
    }
    if(st.authenticated){
      await load(true);
      return;
    }
  }catch(e){}
  showLogin();
}

async function load(first){
  if(busy)return;busy=true;$("rf").classList.add("sp");
  try{D=await api("data")}catch(e){
    busy=false;$("rf").classList.remove("sp");
    if(e.code===401){if(!first)toast("Session expired");return showLogin()}
    return toast(e.message);
  }
  busy=false;setTimeout(()=>$("rf").classList.remove("sp"),400);
  $("login").style.display="none";$("dash").style.display="block";
  $("gn").textContent="Admin · "+D.group;
  $("lv").textContent="Live · updated "+new Date().toLocaleTimeString([],{hour:"2-digit",minute:"2-digit",second:"2-digit"});
  $("c-us").textContent=D.users_total;$("c-bn").textContent=D.banned_total;$("c-ms").textContent=D.msgs_total;
  drawOv();drawUsers();drawBans();drawMsgs();
  clearInterval(tm);tm=setInterval(()=>{if(!document.hidden&&!$("mv").classList.contains("show"))load()},20000);
}
$("rf").onclick=()=>load();

function drawOv(){
  const st=$("stats");st.textContent="";
  [["Online now",D.online,"#2ee6a6"],["Total users",D.users_total,"#a855f7"],["Banned",D.banned_total,"#ff4d6a"],["Messages",D.msgs_total,"#6366f1"],["Voice messages",D.voice_total,"#ffb347"],["Database (MB)",D.db_mb,"#9c92bc"]].forEach(([k,v,c])=>{
    const s=mk("div","st");s.style.setProperty("--c",c);s.appendChild(mk("b",0,v));s.appendChild(mk("span",0,k));st.appendChild(s);
  });
  const fill=(el,list,empty)=>{
    el.textContent="";
    if(!list.length)return el.appendChild(mk("div","empty",empty));
    list.slice(0,20).forEach(u=>{const c=mk("div","chip");c.appendChild(avatar(u.id,u.name,"",u.online));c.appendChild(mk("div",0,u.name));el.appendChild(c)});
  };
  fill($("onl"),D.users.filter(u=>u.online),"Nobody is online right now");
  fill($("newu"),D.users.filter(u=>u.ts).sort((a,b)=>b.ts-a.ts),"No members yet");
}

function drawUsers(){
  const el=$("users");el.textContent="";const q=$("q").value.trim().toLowerCase();
  const l=D.users.filter(u=>(filt==="all"||(filt==="on")===u.online)&&(!q||u.name.toLowerCase().includes(q)||u.username.toLowerCase().includes(q)));
  if(!l.length)return el.appendChild(mk("div","empty",q||filt!=="all"?"No users match":"No users yet"));
  l.forEach(u=>{
    const r=mk("div","row");r.appendChild(avatar(u.id,u.name,u.banned?"off":"",u.online&&!u.banned));
    const m=mk("div","m"),n=mk("div","nm");n.appendChild(mk("span",0,u.name));
    if(u.banned)n.appendChild(mk("i","tag bn","Banned"));else if(u.online)n.appendChild(mk("i","tag on","Online"));
    m.appendChild(n);m.appendChild(mk("small",0,"@"+u.username+" · "+u.msgs+" messages"));
    m.appendChild(mk("small",0,"Joined "+dt(u.ts)+" · "+(u.online?"active now":"last seen "+ago(u.seen))));r.appendChild(m);
    const b=mk("button","bt "+(u.banned?"grn":"red"),u.banned?"Unban":"Ban");
    b.onclick=()=>u.banned?doUnban(u.username):askBan(u);r.appendChild(b);el.appendChild(r);
  });
}

function drawBans(){
  const el=$("bans");el.textContent="";
  if(!D.bans.length)return el.appendChild(mk("div","empty","Ban list is empty"));
  D.bans.forEach(b=>{
    const r=mk("div","row");r.appendChild(avatar(b.uid,b.name||b.uname,"off"));
    const m=mk("div","m"),n=mk("div","nm");n.appendChild(mk("span",0,b.name||b.uname));n.appendChild(mk("i","tag bn","Banned"));
    m.appendChild(n);m.appendChild(mk("small",0,"@"+b.uname+" · banned "+dt(b.ts)));r.appendChild(m);
    const x=mk("button","bt grn","Unban");x.onclick=()=>doUnban(b.uname);r.appendChild(x);el.appendChild(r);
  });
}

function drawMsgs(){
  const el=$("msgs");el.textContent="";
  if(!D.msgs.length)return el.appendChild(mk("div","empty","No messages"));
  D.msgs.forEach(x=>{
    const r=mk("div","row");r.appendChild(avatar(x.cid,x.name));
    const m=mk("div","m");m.appendChild(mk("div","nm",null)).appendChild(mk("span",0,x.name));
    m.appendChild(mk("small",0,x.room+" · "+dt(x.ts)));m.appendChild(mk("p",0,x.voice?"Voice message":x.text));r.appendChild(m);
    const b=mk("button","bt red");b.appendChild(ico("trash"));b.setAttribute("aria-label","Delete");
    b.onclick=async()=>{
      const a=await ask({icon:"trash",title:"Delete this message?",sub:"It will be removed for everyone.",btn:"Delete"});
      if(!a)return;
      try{await api("delete_msg",{mid:x.mid});toast("Message deleted");load()}catch(e){toast(e.message)}
    };
    r.appendChild(b);el.appendChild(r);
  });
}

function ask(o){return new Promise(res=>{
  const md=$("md");md.textContent="";
  if(o.user)md.appendChild(avatar(o.user.id,o.user.name,"big"));
  else{const i=mk("div","ic");i.appendChild(ico(o.icon||"ban"));md.appendChild(i)}
  md.appendChild(mk("h3",0,o.title));md.appendChild(mk("p",0,o.sub||""));
  let ck=null,ti=null;
  if(o.check){const l=mk("label","ck");ck=document.createElement("input");ck.type="checkbox";l.appendChild(ck);l.appendChild(mk("span",0,o.check));md.appendChild(l)}
  if(o.type){const f=mk("label","fld");ti=document.createElement("input");ti.placeholder="Type "+o.type;ti.autocomplete="off";f.appendChild(ti);md.appendChild(f)}
  const bar=mk("div","mb"),c=mk("button",0,"Cancel"),k=mk("button","bt solid",o.btn||"Confirm");bar.appendChild(c);bar.appendChild(k);md.appendChild(bar);
  const done=v=>{$("mv").classList.remove("show");res(v)};
  c.onclick=()=>done(false);$("mv").onclick=e=>{if(e.target===$("mv"))done(false)};
  k.onclick=()=>{if(ti&&ti.value!==o.type){ti.focus();return toast("Type "+o.type+" to confirm")}done(o.check?{del:ck.checked}:true)};
  $("mv").classList.add("show");if(ti)ti.focus();
})}

async function askBan(u){
  const a=await ask({user:u,title:"Ban "+u.name+"?",sub:"@"+u.username+" will be logged out immediately and blocked from logging in or signing up until unbanned.",check:"Also delete all their messages",btn:"Ban user"});
  if(a)doBan(u.username,a.del);
}
async function doBan(name,del){
  try{const d=await api("ban",{username:name,delete_msgs:!!del});toast("@"+name+" banned"+(d.deleted?" · "+d.deleted+" messages deleted":""));load()}
  catch(e){toast(e.message)}
}
async function doUnban(name){
  try{await api("unban",{username:name});toast("@"+name+" unbanned");load()}
  catch(e){toast(e.message)}
}
$("bb").onclick=async()=>{
  const v=$("bu").value.trim();if(!v)return;
  const a=await ask({icon:"ban",title:"Ban @"+v+"?",sub:"This username will be blocked from logging in or signing up.",check:"Also delete all their messages",btn:"Ban user"});
  if(a){await doBan(v,a.del);$("bu").value=""}
};
$("bu").onkeydown=e=>{if(e.key==="Enter")$("bb").click()};
$("clr").onclick=async()=>{
  const a=await ask({icon:"trash",title:"Delete ALL messages?",sub:"Every text and voice message will be erased for everyone. This cannot be undone.",type:"DELETE",btn:"Delete all"});
  if(!a)return;
  try{const d=await api("clear_msgs",{confirm:"DELETE"});toast(d.deleted+" messages deleted");load()}catch(e){toast(e.message)}
};
init();
</script></body></html>`;
}
