{
const L=[
 {k:'surf',name:'Canopy',col:'#efe6ff',d:'0 to 0.7 m',t:'Kelp fronds spreading at the surface.',lo:-0.7,hi:1},
 {k:'kelp',name:'Kelp',col:'#c9a8ff',d:'0.7 to 6.9 m',t:'Tall columns rising from the netting modules toward the light.',lo:-6.9,hi:-0.7},
 {k:'grid',name:'Netting modules',col:'#9a63ff',d:'6.9 to 8.4 m',t:'A denser layer where the kelp is tied, held up by floats.',lo:-8.4,hi:-6.9},
 {k:'anch',name:'Anchors and lines',col:'#7436f0',d:'8.4 to 10.6 m',t:'Strong echoes near the bottom: possibly blocks and ropes.',lo:-10.6,hi:-8.4},
 {k:'bed',name:'Seabed',col:'#d8d6d0',d:'About 11.3 m',t:'The bottom as a surface, built from millions of echoes.'}
];
const $=id=>document.getElementById(id),keyEl=$('key'),fig=$('fig'),cv=$('cv'),lab=$('labels'),msg=$('msg');
keyEl.innerHTML=L.filter(l=>l.k!=='anch').map(l=>`<button type="button" aria-pressed="true" data-k="${l.k}"><i style="background:${l.col}"></i><b>${l.name}</b><em>${l.d}</em><span>${l.t}</span></button>`).join('');
const nb=document.querySelector('.draftbar button');if(nb)nb.onclick=()=>{const c=document.body.classList.toggle('clean');nb.textContent=c?'Show team notes':'Hide team notes'};
function dec(b64,s){const bin=atob(b64),u=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)u[i]=bin.charCodeAt(i);const q=new Int16Array(u.buffer),f=new Float32Array(q.length);for(let i=0;i<q.length;i+=3){f[i]=q[i]/s;f[i+1]=q[i+2]/s;f[i+2]=-q[i+1]/s}return f}
try{if(!window.THREE)throw new Error('3D library did not load');build(window.CUBE)}catch(e){msg.textContent='The 3D view could not start ('+e.message+').'}
function build(D){
 const H=D.half,T=THREE;let r;
 try{r=new T.WebGLRenderer({canvas:cv,antialias:true})}catch(e){throw new Error('WebGL is off in this browser')}
 r.setPixelRatio(Math.min(devicePixelRatio,2));r.setClearColor(0x0b1417);
 const scene=new T.Scene(),cam=new T.PerspectiveCamera(36,1,.1,600),tgt=new T.Vector3(0,-6,0);
 const groups={};L.forEach(l=>{groups[l.k]=new T.Group();scene.add(groups[l.k])});
 // purple by depth, as in the viewer: pale at the surface, deep violet near the seabed
 const PL=[.94,.9,1],PM=[.6,.39,1],PD=[.42,.18,.9],BED=[.56,.6,.6],mix=(a,b,t)=>a.map((v,i)=>v+(b[i]-v)*t),shade=d=>{const t=Math.min(1,Math.max(0,d/11));return t<.5?mix(PL,PM,t*2):mix(PM,PD,(t-.5)*2)};
 const buckets={};L.forEach(l=>buckets[l.k]=[]);
 [dec(D.water,D.scale)].forEach(f=>{for(let i=0;i<f.length;i+=3){const y=f[i+1];const l=L.find(l=>l.lo!==undefined&&y>=l.lo&&y<l.hi);if(l)buckets[l.k].push(f[i],y,f[i+2])}});
 L.forEach(l=>{if(l.lo===undefined)return;const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(buckets[l.k],3));
  const P=buckets[l.k],C=new Float32Array(P.length);for(let i=0;i<P.length;i+=3){const c=shade(-P[i+1]);C[i]=c[0];C[i+1]=c[1];C[i+2]=c[2]}g.setAttribute('color',new T.Float32BufferAttribute(C,3));
  groups[l.k].add(new T.Points(g,new T.PointsMaterial({vertexColors:true,size:.22,transparent:true,opacity:l.k==='surf'?.55:.95,depthWrite:false})))});
 // seabed mesh, as in the viewer: clay surface with a fine wire on top
 {const n=D.grid.n,q=new Int16Array(Uint8Array.from(atob(D.grid.z),c=>c.charCodeAt(0)).buffer),g=new T.PlaneGeometry(2*H,2*H,n-1,n-1);g.rotateX(-Math.PI/2);
  const pa=g.attributes.position;for(let j=0;j<n;j++)for(let i=0;i<n;i++){pa.setY((n-1-j)*n+i,q[j*n+i]/D.scale)}g.computeVertexNormals();
  groups.bed.add(new T.Mesh(g,new T.MeshStandardMaterial({color:0xd8d6d0,roughness:.95,metalness:0,flatShading:true,side:T.DoubleSide})));
  groups.bed.add(new T.Mesh(g,new T.MeshBasicMaterial({color:0x5c6a68,wireframe:true,transparent:true,opacity:.35})));
  scene.add(new T.HemisphereLight(0xffffff,0x40504e,.75));const sun=new T.DirectionalLight(0xffffff,.7);sun.position.set(8,20,6);scene.add(sun)}
 const edge=new T.LineBasicMaterial({color:0x7fc8c0,transparent:true,opacity:.45});
 const box=new T.LineSegments(new T.EdgesGeometry(new T.BoxGeometry(2*H,12,2*H)),edge);box.position.y=-6;scene.add(box);
 const water=new T.Mesh(new T.PlaneGeometry(2*H,2*H),new T.MeshBasicMaterial({color:0x7fc8c0,transparent:true,opacity:.12,side:T.DoubleSide,depthWrite:false}));water.rotation.x=-Math.PI/2;scene.add(water);
 const ticks=[0,3,6,9,12];
 lab.innerHTML=ticks.map(t=>`<div class="lbl tk">${t} m</div>`).join('');
 const lblEls=[...lab.querySelectorAll('.lbl:not(.tk)')],tkEls=[...lab.querySelectorAll('.tk')];
 const ys=L.map(l=>l.k==='bed'?D.bedMedian:(Math.max(l.lo,-12)+Math.min(l.hi,0))/2);
 // orbit: drag turns, wheel or pinch zooms
 let th=-.785,ph=1.5,dist=38,auto=false;const P=new Map();let pd=0;
 const stop=()=>{auto=false;$('hint').style.opacity=0};
 cv.addEventListener('pointerdown',e=>{cv.setPointerCapture(e.pointerId);P.set(e.pointerId,[e.clientX,e.clientY]);stop();if(P.size===2){const [a,b]=[...P.values()];pd=Math.hypot(a[0]-b[0],a[1]-b[1])}});
 cv.addEventListener('pointermove',e=>{if(!P.has(e.pointerId))return;const o=P.get(e.pointerId);P.set(e.pointerId,[e.clientX,e.clientY]);
  if(P.size===1){th-=(e.clientX-o[0])*.008;ph=Math.min(1.55,Math.max(.25,ph-(e.clientY-o[1])*.008))}
  else if(P.size===2){const [a,b]=[...P.values()],d=Math.hypot(a[0]-b[0],a[1]-b[1]);if(pd)dist=Math.min(90,Math.max(14,dist*pd/d));pd=d}});
 const up=e=>{P.delete(e.pointerId);pd=0};cv.addEventListener('pointerup',up);cv.addEventListener('pointercancel',up);
 cv.addEventListener('wheel',e=>{e.preventDefault();stop();dist=Math.min(90,Math.max(14,dist*Math.exp(e.deltaY*.0012)))},{passive:false});
 const v=new T.Vector3(),corners=[[H,H],[H,-H],[-H,H],[-H,-H]];
 const edgeX=(side)=>{let best=null;corners.forEach(([x,z])=>{v.set(x,-6,z).project(cam);if(!best||side*v.x>side*best.sx)best={x,z,sx:v.x}});return best};
 function place(W,Hh){const R=edgeX(1),Lf=edgeX(-1);let last=-99;
  const tp=ticks.map(t=>{v.set(Lf.x,-t,Lf.z).project(cam);return [(v.x+1)/2*W,(1-v.y)/2*Hh]}),crowd=Math.abs(tp[4][1]-tp[0][1])<70;
  ticks.forEach((t,i)=>{tkEls[i].style.left=Math.max(40,tp[i][0])+'px';tkEls[i].style.top=tp[i][1]+'px';tkEls[i].classList.toggle('off',crowd)})}
 let W=0,Hh=0;const rs=()=>{W=fig.clientWidth;Hh=fig.clientHeight;r.setSize(W,Hh,false);cam.aspect=W/Hh;cam.updateProjectionMatrix()};
 const ro=new ResizeObserver(rs);ro.observe(fig);rs();
 keyEl.querySelectorAll('button').forEach(b=>b.onclick=()=>{const g=groups[b.dataset.k];g.visible=!g.visible;b.setAttribute('aria-pressed',g.visible)});
 msg.remove();
 const gq=id=>document.getElementById(id);let goN=null;gq('globe').onclick=()=>{stop();goN={from:th,to:Math.round(th/(2*Math.PI))*2*Math.PI,t:0}};
 function globe(){const vx=cam.position.x-tgt.x,vy=cam.position.y-tgt.y,vz=cam.position.z-tgt.z,Ln=Math.hypot(vx,vy,vz)||1,pol=Math.acos(Math.max(-1,Math.min(1,vy/Ln))),az=Math.atan2(vx,vz),ry=21*Math.cos(pol),nx=-21*Math.sin(az),ny=-ry*Math.cos(az);
  gq('gEq').setAttribute('ry',Math.abs(ry).toFixed(2));gq('gN').setAttribute('cx',nx.toFixed(2));gq('gN').setAttribute('cy',ny.toFixed(2));gq('gNt').setAttribute('x',nx.toFixed(2));gq('gNt').setAttribute('y',(ny-5).toFixed(2));gq('gMer').setAttribute('rx',Math.abs(21*Math.sin(az)).toFixed(2))}
 (function loop(){requestAnimationFrame(loop);if(auto)th+=.0016;if(goN){goN.t=Math.min(1,goN.t+.04);const e=1-(1-goN.t)**3;th=goN.from+(goN.to-goN.from)*e;if(goN.t>=1)goN=null}const d=dist*(W<600?1.3:1);
  cam.position.set(tgt.x+d*Math.sin(ph)*Math.sin(th),tgt.y+d*Math.cos(ph),tgt.z+d*Math.sin(ph)*Math.cos(th));cam.lookAt(tgt);r.render(scene,cam);place(W,Hh);globe()})();
}
}
