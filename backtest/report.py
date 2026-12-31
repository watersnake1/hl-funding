"""Build report.html (self-contained) from results/results.json and findings.html."""
import json
from engine import HERE

R = json.loads((HERE / "results" / "results.json").read_text())
SH = R.pop("_shifts")
MAIN = {n: r for n, r in R.items() if n.count("_") == 2}
data = {}
for n, r in MAIN.items():
    data[n] = dict(s=r["stats"], d=[[x["date"], x["long"], x["short"], x["funding_usd"], x["price_usd"], x["equity_end"],
                                     x["funding_apy_on_equity"], x["pair_funding_apy"]] for x in r["daily"]],
                   t=[[x[k] for k in ("trade", "entry", "exit", "days", "long", "short", "signal_apy_30d", "correlation",
                                      "leg_notional", "long_entry", "long_exit", "short_entry", "short_exit",
                                      "long_move_pct", "short_move_pct", "funding_usd", "price_usd", "fees_usd",
                                      "net_usd", "exit_reason")] for x in r["trades"]])
allstats = {n: r["stats"] for n, r in R.items()}
find = (HERE / "findings.html").read_text() if (HERE / "findings.html").exists() else "<!--lead--><h1>Pair trade backtest</h1><!--notes-->"
lead, notes = find.split("<!--notes-->")

PAGE = r"""<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Hyperliquid pair trade backtest</title>
<meta name="claude:search" content="Backtest report for a funding-rate pair trading strategy on Hyperliquid perps over 180 and 90 days with $10,000. Interactive equity curves, daily annualized funding yield, a scenario comparison table and a full trade log, with controls for window, pair rule and leverage.">
<meta name="viewport" content="width=device-width,initial-scale=1">
<link href="https://fonts.googleapis.com/css2?family=Manrope:wght@400;600;700&display=swap" rel="stylesheet">
<style>
:root{color-scheme:light dark;--bg:light-dark(#fff,#101418);--ink:light-dark(#101418,#eef1f4);--mut:light-dark(#56606a,#a3adb7);
--line:light-dark(#dfe3e7,#2b333b);--key:#ffd84a;--s1:light-dark(#257de0,#338ced);--s2:light-dark(#f47230,#e76624);--s3:light-dark(#00b894,#00a888);--s4:light-dark(#f2a600,#d28e05);--neg:light-dark(#b92c2d,#f08a8b)}
:root[data-theme=light]{color-scheme:light}:root[data-theme=dark]{color-scheme:dark}
*{box-sizing:border-box;min-width:0}
body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.55 Manrope,system-ui,sans-serif;overflow-x:clip}
main{max-width:1240px;margin:auto;padding:32px 16px 64px}
h1{font-size:clamp(30px,5vw,46px);line-height:1.08;margin:0 0 16px;max-width:22ch;text-wrap:balance}
h2{font-size:24px;line-height:1.2;margin:48px 0 8px}p,li{max-width:70ch}
.lead{display:grid;grid-template-columns:minmax(0,3fr) minmax(0,2fr);gap:32px;align-items:end}
.key{background:var(--key);color:#101418;padding:24px}.key b{display:block;font-size:clamp(34px,6vw,56px);line-height:1.05}
@media(max-width:800px){.lead{grid-template-columns:minmax(0,1fr)}}
.ctl{display:flex;flex-wrap:wrap;gap:12px 24px;margin:20px 0}fieldset{border:0;margin:0;padding:0;display:flex;flex-wrap:wrap;align-items:center;gap:0}
legend{float:left;margin-right:10px;color:var(--mut);font-size:14px}
fieldset label{cursor:pointer}fieldset input{position:absolute;opacity:0}
fieldset span{display:flex;align-items:center;min-height:44px;padding:0 14px;border:1px solid var(--line);margin-left:-1px;font-size:15px}
fieldset input:checked+span{background:var(--ink);color:var(--bg)}fieldset input:focus-visible+span{outline:3px solid var(--s1);outline-offset:2px}
.kp{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:16px;margin:16px 0 8px}.kp b{display:block;font-size:26px;line-height:1.2}.kp span{font-size:14px;color:var(--mut)}
svg{display:block;width:100%;height:320px;touch-action:pan-y}svg text{fill:var(--mut);font-size:13px}
.lg{display:flex;flex-wrap:wrap;gap:16px;font-size:14px;color:var(--mut)}.lg i{display:inline-block;width:14px;height:3px;vertical-align:middle;margin-right:6px}
.ch{position:relative}.tip{position:absolute;pointer-events:none;background:var(--ink);color:var(--bg);padding:8px 10px;font-size:13px;line-height:1.45;white-space:nowrap;display:none;z-index:2}
table{border-collapse:collapse;width:100%;font-size:14px;font-variant-numeric:tabular-nums}th,td{padding:7px 10px;text-align:right;border-bottom:1px solid var(--line);white-space:nowrap}
th{color:var(--mut);font-weight:600}th:first-child,td:first-child,.l{text-align:left}.scroll{overflow-x:auto}.n{color:var(--neg)}tr.hi td{font-weight:700}
.sub{color:var(--mut);margin:0 0 12px}
</style></head><body><main>
__LEAD__
<h2>Explore the simulations</h2>
<p class="sub">Window and rule change every chart. Leverage selects the run shown in the figures, the yield chart and the trade log. Leverage is both legs added together, divided by equity.</p>
<div class="ctl" id="ctl"></div>
<div class="kp" id="kp"></div>
<h2>Account value</h2><p class="sub">Dollars, marked at 00:00 UTC each day, after taker fees</p>
<div class="lg" id="lg"></div><div class="ch"><svg id="eq" role="img" aria-label="Account value by day"></svg><div class="tip"></div></div>
<h2>Daily funding yield, annualized</h2><p class="sub">Funding collected that day as a share of equity, times 365. Excludes price gains and losses. The line stays at zero once an account is liquidated.</p>
<div class="ch"><svg id="ap" role="img" aria-label="Daily annualized funding yield"></svg><div class="tip"></div></div>
<h2>Every scenario</h2><p class="sub">For the window and rule selected above, starting from $10,000 each time</p><div class="scroll"><table id="sc"></table></div>
<h2>Trade log</h2><p class="sub" id="tn"></p><div class="scroll"><table id="tl"></table></div>
__NOTES__
</main><script>{
const D=__DATA__,A=__ALL__,$=i=>document.getElementById(i),NS='http://www.w3.org/2000/svg';
const st={w:'180',r:'app',v:'1'},LV=['0.5','1','2','3'],C={'0.5':'var(--s1)',1:'var(--s2)',2:'var(--s3)',3:'var(--s4)'};
const usd=(x,d=0)=>(x<0?'−$':'$')+Math.abs(x).toLocaleString('en-US',{minimumFractionDigits:d,maximumFractionDigits:d});
const pc=(x,d=1)=>(x<0?'−':'')+Math.abs(x).toLocaleString('en-US',{minimumFractionDigits:d,maximumFractionDigits:d})+'%';
const opts={w:['Window',{180:'180 days',90:'90 days'}],r:['Pair rule',{app:'App rule (inverse correlation)',hedged:'Hedged (positive correlation)'}],v:['Leverage',{'0.5':'0.5x',1:'1x',2:'2x',3:'3x'}]};
$('ctl').innerHTML=Object.entries(opts).map(([k,[n,o]])=>`<fieldset><legend>${n}</legend>${Object.keys(o).sort((a,b)=>k=='w'?b-a:k=='v'?a-b:0).map(x=>`<label><input type="radio" name="${k}" id="${k}-${x}" value="${x}"${st[k]==x?' checked':''}><span>${o[x]}</span></label>`).join('')}</fieldset>`).join('');
const key=v=>`${st.r}_${v||st.v}x_${st.w}d`;
const el=(p,t,a,txt)=>{const e=document.createElementNS(NS,t);for(const k in a)e.setAttribute(k,a[k]);if(txt!=null)e.textContent=txt;p.append(e);return e};
const ticks=(lo,hi)=>{const s=(hi-lo)/5||1,m=10**Math.floor(Math.log10(s)),q=[1,2,2.5,5,10].find(x=>x*m>=s)*m,o=[];for(let t=Math.ceil(lo/q)*q;t<=hi+1e-9;t+=q)o.push(t);return o};
function frame(svg,n,lo,hi,fmt,dates){svg.replaceChildren();const W=svg.clientWidth,H=320,l=64,r=14,t=12,b=28;
 const x=i=>l+(W-l-r)*(i+.5)/n,y=v=>t+(H-t-b)*(1-(v-lo)/(hi-lo||1));
 for(const k of ticks(lo,hi)){el(svg,'line',{x1:l,x2:W-r,y1:y(k),y2:y(k),stroke:'var(--line)'});el(svg,'text',{x:l-8,y:y(k)+4,'text-anchor':'end'},fmt(k))}
 const m=Math.max(1,Math.ceil(n/(W/110)));for(let i=Math.floor(m/2);i<n;i+=m)el(svg,'text',{x:x(i),y:H-6,'text-anchor':'middle'},new Date(dates[i]+'T12:00').toLocaleDateString('en-US',{month:'short',day:'numeric'}));
 return{x,y,W,l,r,H}}
function hover(svg,f,n,rows){const tip=svg.nextElementSibling,c=el(svg,'line',{y1:12,y2:292,stroke:'var(--mut)',visibility:'hidden'});
 svg.onpointermove=e=>{const b=svg.getBoundingClientRect(),i=Math.max(0,Math.min(n-1,Math.floor((e.clientX-b.left-f.l)/(f.W-f.l-f.r)*n)));
  c.setAttribute('x1',f.x(i));c.setAttribute('x2',f.x(i));c.setAttribute('visibility','visible');tip.replaceChildren(...rows(i).map(s=>{const d=document.createElement('div');d.textContent=s;return d}));
  tip.style.display='block';const w=tip.offsetWidth;tip.style.left=Math.max(0,Math.min(f.W-w,f.x(i)+(f.x(i)>f.W/2?-w-12:12)))+'px';tip.style.top='16px'};
 svg.onpointerleave=()=>{tip.style.display='none';c.setAttribute('visibility','hidden')}}
function draw(){const runs=LV.map(v=>[v,D[key(v)]]),cur=D[key()],n=cur.d.length,dates=cur.d.map(d=>d[0]);
 let all=runs.flatMap(([,r])=>r.d.map(d=>d[5])).concat(10000),lo=Math.min(...all),hi=Math.max(...all),p=(hi-lo)*.06;
 let f=frame($('eq'),n,Math.max(0,lo-p),hi+p,v=>usd(v),dates);
 el($('eq'),'line',{x1:f.l,x2:f.W-f.r,y1:f.y(10000),y2:f.y(10000),stroke:'var(--mut)'});
 for(const[v,r]of runs)el($('eq'),'path',{d:r.d.map((d,i)=>(i?'L':'M')+f.x(i)+' '+f.y(d[5])).join(''),fill:'none',stroke:C[v],'stroke-width':v==st.v?3:2,'stroke-linejoin':'round',opacity:v==st.v?1:.75});
 hover($('eq'),f,n,i=>[dates[i],...runs.map(([v,r])=>`${v}x: ${usd(r.d[i][5])}`),cur.d[i][1]?`Long ${cur.d[i][1]} / short ${cur.d[i][2]}`:'Cash']);
 const ys=cur.d.map(d=>d[6]);lo=Math.min(0,...ys);hi=Math.max(10,...ys);f=frame($('ap'),n,lo,hi*1.05,v=>pc(v,0),dates);
 const bw=Math.max(1.5,(f.W-f.l-f.r)/n-2);ys.forEach((v,i)=>{if(v)el($('ap'),'rect',{x:f.x(i)-bw/2,width:bw,y:Math.min(f.y(v),f.y(0)),height:Math.max(1,Math.abs(f.y(v)-f.y(0))),fill:C[st.v],rx:Math.min(2,bw/2)})});
 el($('ap'),'line',{x1:f.l,x2:f.W-f.r,y1:f.y(0),y2:f.y(0),stroke:'var(--mut)'});
 hover($('ap'),f,n,i=>{const d=cur.d[i];return d[1]?[dates[i],`Long ${d[1]} / short ${d[2]}`,`Yield on equity: ${pc(d[6])}`,`Pair APY: ${pc(d[7])}`,`Funding: ${usd(d[3],2)}`,`Price: ${usd(d[4],2)}`]:[dates[i],'Cash']})}
const neg=(x,s)=>`<td${x<0?' class="n"':''}>${s}</td>`;
function text(){const{s,t}=D[key()];
 $('kp').innerHTML=[['Final value',usd(s.final)],['Total return',usd(s.pnl)+' ('+pc(s.ret*100)+')'],['Funding collected',usd(s.funding)],['Price gains and losses',usd(s.price)],['Fees',usd(-s.fees)],['Largest drawdown',pc(s.mdd*100)],['Average daily funding APY',pc(s.avg_funding_apy)]].map(([a,b])=>`<div><b>${b}</b><span>${a}</span></div>`).join('');
 $('lg').innerHTML=LV.map(v=>`<span><i style="background:${C[v]}"></i>${v}x leverage</span>`).join('');
 $('tn').textContent=`${t.length} trades, ${s.wins} profitable: ${opts.r[1][st.r]}, ${st.v}x, ${st.w} days. Amounts in dollars. A pair that is picked again rolls over and pays fees only on the change in size.`;
 $('tl').innerHTML='<thead><tr>'+['#','Entry','Exit','Days','Long','Short','Signal APY','Corr.','Each leg','Long in','Long out','Short in','Short out','Long move','Short move','Funding','Price','Fees','Net','Exit reason'].map(h=>`<th>${h}</th>`).join('')+'</tr></thead><tbody>'+
 t.map(r=>`<tr><td>${r[0]}</td><td>${r[1]}</td><td>${r[2]}</td><td>${r[3]}</td><td>${r[4]}</td><td>${r[5]}</td><td>${pc(r[6])}</td><td>${r[7].toFixed(2)}</td><td>${usd(r[8])}</td>${[9,10,11,12].map(i=>`<td>${r[i]}</td>`).join('')}<td>${pc(r[13])}</td><td>${pc(r[14])}</td>${[15,16].map(i=>neg(r[i],usd(r[i],2))).join('')}<td>${usd(r[17],2)}</td>${neg(r[18],usd(r[18],2))}<td class="l">${r[19]}</td></tr>`).join('')+'</tbody>';
 const V={nocost:'no fees',slip30bp:'plus 0.30% slippage per fill',liquid:'only coins trading over $1M/day',liqkeep:'milder liquidation',waitcycle:'wait in cash after an early exit',ascoded:'app exactly as coded'};
 $('sc').innerHTML='<thead><tr>'+['Scenario','Final value','Return','Funding','Price','Fees','Max drawdown','Avg funding APY','Trades','Won','Days invested','Liquidated'].map(h=>`<th>${h}</th>`).join('')+'</tr></thead><tbody>'+
 Object.entries(A).filter(([k])=>k.includes(`_${st.w}d`)&&k.startsWith(st.r+'_')).map(([k,s])=>{const[r,v,,x]=k.split('_');return`<tr${k==key()?' class="hi"':''}><td>${r=='app'?'App rule':'Hedged'}, ${v}${x?', '+V[x]:''}</td><td>${usd(s.final)}</td>${neg(s.ret,pc(s.ret*100))}<td>${usd(s.funding)}</td>${neg(s.price,usd(s.price))}<td>${usd(s.fees)}</td><td>${pc(s.mdd*100)}</td><td>${pc(s.avg_funding_apy)}</td><td>${s.trades}</td><td>${s.wins}</td><td>${s.days_in}</td><td>${s.liquidations?'Yes':'No'}</td></tr>`}).join('')+'</tbody>'}
const all=()=>{text();draw()};$('ctl').addEventListener('change',e=>{st[e.target.name]=e.target.value;all()});all();
const ro=new ResizeObserver(draw);ro.observe($('eq'));
}</script></body></html>"""
(HERE / "report.html").write_text(PAGE.replace("__LEAD__", lead).replace("__NOTES__", notes)
                                 .replace("__DATA__", json.dumps(data)).replace("__ALL__", json.dumps(allstats)))
print("report.html", (HERE / "report.html").stat().st_size // 1024, "KB")
