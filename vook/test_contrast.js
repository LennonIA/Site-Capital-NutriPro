// Auditoria de contraste WCAG 2.2 AA em todas as telas (texto visível vs. fundo efetivo).
// Uso: node test_contrast.js http://127.0.0.1:8765   (servidor em modo demonstração)
const {chromium}=require(process.env.PLAYWRIGHT_PATH||'playwright');
const base=process.argv[2]||'http://127.0.0.1:8765';
const audit=()=>{const rgb=s=>{const m=s.match(/rgba?\(([^)]+)\)/);if(!m)return null;const p=m[1].split(/[ ,/]+/).filter(Boolean).map(Number);return {r:p[0],g:p[1],b:p[2],a:p[3]??1}};
 const lum=c=>{const f=v=>{v/=255;return v<=.03928?v/12.92:((v+.055)/1.055)**2.4};return .2126*f(c.r)+.7152*f(c.g)+.0722*f(c.b)};
 const bgOf=el=>{for(let e=el;e;e=e.parentElement){const cs=getComputedStyle(e);const g=cs.backgroundImage.match(/rgba?\([^)]+\)/);if(g)return rgb(g[0]);const c=rgb(cs.backgroundColor);if(c&&c.a>.5)return c;}return {r:255,g:255,b:255}};
 const out=[];const seen=new Set();
 for(const el of document.querySelectorAll('body *')){const own=[...el.childNodes].some(n=>n.nodeType===3&&n.textContent.trim());if(!own)continue;
  const r=el.getBoundingClientRect();const cs=getComputedStyle(el);if(!r.width||!r.height||cs.visibility==='hidden'||cs.display==='none'||el.closest('[hidden],.hp,option'))continue;
  const fg=rgb(cs.color),bg=bgOf(el);const L1=lum(fg),L2=lum(bg);const ratio=(Math.max(L1,L2)+.05)/(Math.min(L1,L2)+.05);
  const size=parseFloat(cs.fontSize),bold=parseInt(cs.fontWeight)>=700;const large=size>=24||(bold&&size>=18.66);const need=large?3:4.5;
  if(ratio<need){const k=el.tagName+el.className+cs.color+cs.backgroundColor;if(!seen.has(k)){seen.add(k);out.push(`${ratio.toFixed(2)}<${need} "${el.textContent.trim().slice(0,40)}" ${cs.color} on rgb(${bg.r},${bg.g},${bg.b})`)}}}
 return out;};
(async()=>{const b=await chromium.launch();const fails=[];let screens=0;
 for(const vp of [{width:1280,height:900},{width:390,height:844}]){const p=await (await b.newContext({viewport:vp})).newPage();
  for(const path of ['/','/curriculo','/legal/politica-de-privacidade','/legal/rh-aviso-de-privacidade']){await p.goto(base+path);await p.waitForTimeout(500);screens++;fails.push(...(await p.evaluate(audit)).map(x=>path+' '+x));}
  for(const role of ['Empresa','Profissional','Administração']){await p.goto(base+'/app');await p.waitForTimeout(300);await p.getByRole('button',{name:role,exact:true}).click();await p.waitForTimeout(600);
   for(const t of await p.locator('nav .tabs button').allTextContents()){await p.locator('nav .tabs button',{hasText:t}).first().click();await p.waitForTimeout(400);
    await p.evaluate(()=>document.querySelectorAll('details').forEach(d=>d.open=true));screens++;fails.push(...(await p.evaluate(audit)).map(x=>role+'/'+t+' '+x));}
   await p.getByRole('button',{name:'Sair'}).click();await p.waitForTimeout(300);}}
 const unique=[...new Set(fails)];console.log(`Telas auditadas: ${screens}. Falhas: ${unique.length}`);unique.slice(0,40).forEach(f=>console.log(' ✗',f));await b.close();process.exit(unique.length?1:0);})();
