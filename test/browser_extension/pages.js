// Sign-in pages of the kinds found on real sites. u = user name, p = password.
const L = `<input id=u name=username><br><br><input id=p type=password name=password>`;
const component = (mode) => `<form><x-in id=u n=username></x-in><br><br><x-in id=p n=password t=password></x-in></form><script>
 customElements.define("x-in",class extends HTMLElement{constructor(){super();const r=this.attachShadow({mode:"${mode}"});
  r.innerHTML='<input style="width:200px;height:24px" name='+this.getAttribute("n")+' type='+(this.getAttribute("t")||"text")+'>';(window.R||(window.R={}))[this.id]=r.querySelector("input")}})</script>`;
module.exports = {
  "/plain": `<form>${L}</form>`,
  "/overlay": `<style>.w{position:relative;width:300px}.w input{width:300px;height:40px;box-sizing:border-box}.o{position:absolute;inset:0;background:#eee}.w.f .o{display:none}</style>
   <form><input id=u name=username><br><br><div class=w id=w><input id=p type=password name=password><div class=o id=o>Password</div></div></form>
   <script>o.addEventListener("mousedown",e=>{e.preventDefault();p.focus()});p.addEventListener("focus",()=>setTimeout(()=>w.classList.add("f"),60))</script>`,
  "/twostep": `<form id=f><input id=u name=username><button id=n type=button>Next</button></form>
   <script>n.onclick=()=>{f.innerHTML='<input id=p type=password name=password>';p.focus()}</script>`,
  "/nav1": `<form action="/nav2"><input id=u name=username><button id=n>Next</button></form>`,
  "/nav2": `<form><input id=p type=password name=password autofocus></form>`,
  "/navsignup": `<form><h1>Create account</h1><input id=p type=password name=password autocomplete=new-password></form>`,
  "/hiddenstep": `<form><input id=u name=username><input id=p type=password name=password style="opacity:0"></form>`,
  "/rerender": `<form id=f><input id=u name=username><br><br><span id=s><input id=p type=password name=password></span></form>
   <script>u.addEventListener("change",()=>{s.innerHTML='<input id=p type=password name=password>'})</script>`,
  "/lateclear": `<form>${L}</form><script>let d;p.addEventListener("change",()=>{if(!d){d=1;setTimeout(()=>{u.value="";p.value=""},350)}})</script>`,
  "/frame": `<div style="height:20px"></div><iframe id=fr src="/plain" width=500 height=200></iframe><div style="height:3000px"></div>`,
  "/shadow": `<x-login id=x></x-login><script>customElements.define("x-login",class extends HTMLElement{constructor(){super();this.attachShadow({mode:"open"}).innerHTML='<form>${L}</form>'}})</script>`,
  "/split": component("open"),
  "/closed": component("closed"),
  "/dialog": `<dialog id=d><form>${L}</form><div style="height:200px"></div></dialog><script>d.showModal()</script>`,
  "/outside": `<div id=m style="width:400px;height:90px;background:#eef"><form>${L}</form></div><script>document.addEventListener("pointerdown",e=>{if(!m.contains(e.target))m.remove()},true)</script>`,
  "/readonly": `<form><input id=u name=username readonly onfocus="this.removeAttribute('readonly')"><br><br><input id=p type=password name=password readonly onfocus="this.removeAttribute('readonly')"></form>`,
  "/company": `<form><input id=u name=username><br><input id=c name=branch placeholder="Branch"><br><input id=p type=password name=password></form>`,
  "/keyup": `<form>${L}<button id=b disabled>Go</button></form><script>p.onkeyup=()=>{b.disabled=!p.value}</script>`,
  "/shift": `<div id=t></div><form>${L}</form><script>p.addEventListener("focus",()=>setTimeout(()=>{t.style.height="120px"},900))</script>`,
  "/code": `<form><input id=c name=otp autocomplete=one-time-code></form>`,
  "/search": `<form role=search><input id=u name=account placeholder="Search accounts"></form>`,
  "/member": `<form><label for=u>Member number</label><input id=u name=f1></form>`,
  "/invisible": `<style>openbubbles-passwords{opacity:0!important}</style><form>${L}</form>`,
  "/faded": `<form>${L}</form><script>setTimeout(()=>document.documentElement.style.opacity="0.01",1300)</script>`,
  "/change": `<form><input id=p type=password name=current_password autocomplete=current-password><br><input id=p2 type=password autocomplete=new-password></form>`,
  "/ghostkeys": `<form>${L}</form><script>p.addEventListener("focus",()=>setTimeout(()=>{for(const key of ["ArrowDown","Enter"])p.dispatchEvent(new KeyboardEvent("keydown",{key,bubbles:true,composed:true}))},900))</script>`,
  "/savelogin": `<form onsubmit="return false">${L}<button id=go>Sign in</button></form>`,
  "/savedialog": `<dialog id=d><form onsubmit="return false">${L}<button id=go>Sign in</button></form></dialog><script>d.showModal()</script>`,
  "/passkey": `<script>function ask(){navigator.credentials.get({publicKey:{challenge:new Uint8Array(16),rpId:"localhost"}}).then(()=>outcome="ok",e=>outcome=e.name)}</script>`,
  "/nologin": `<p>Nothing to sign in to</p>`,
};
