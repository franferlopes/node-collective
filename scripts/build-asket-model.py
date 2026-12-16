# Builds public/asket/parts.{json,bin} from the team's CAD.
# Main source: Saad's layered Rhino model of ASKET as used in Namibia (14 Dec 2026), meshed in Rhino 8 by
# "web meshes/rh_export.py" (float32 positions + uint32 triangles + float32 normals, json index with layer and block path).
# Electronics are not in that model yet, so Max's printed power box, Ethernet box and component trays from the
# 3dp-catalogue (11 Dec) fill in, at estimated positions (power box inside the square box at the front, per Francisco 14 Dec).
# Saad frame (mm): x starboard, y forward, z up. Page frame: x forward, y up, z starboard.
import numpy as np, json, os
D=os.path.expanduser('~/Desktop/Desktop/Work/Engineering Club/NODE/Material/Design/')
RH=D+'ASKET website model (14 Dec)/web meshes/'
B=D+'ASKET parts from Drive (11 Dec)/3dp-catalogue/'
OUT=os.path.join(os.path.dirname(os.path.abspath(__file__)),'../public/asket/')
raw=open(RH+'model.bin','rb').read(); items=json.load(open(RH+'model.json'))
C=np.array([-19.5,523.5,188.0])                      # hull centre in Saad's frame
def to_page(P): P=P-C; return np.stack([P[:,1],P[:,2],P[:,0]],1)
def item(o):
    v=np.frombuffer(raw,'<f4',o['nv'],o['off']).reshape(-1,3).astype(float)
    t=np.frombuffer(raw,'<u4',o['ni'],o['off']+4*o['nv']).reshape(-1,3)
    n=np.frombuffer(raw,'<f4',o['nv'],o['off']+4*(o['nv']+o['ni'])).reshape(-1,3).astype(float)
    return to_page(v),t,np.stack([n[:,1],n[:,2],n[:,0]],1)
def sel(f):
    V,T,N=[],[],[];k=0
    for o in items:
        if f(o['layer'].split('::')[-1],o['path']):
            v,t,n=item(o); V.append(v);T.append(t+k);N.append(n);k+=len(v)
    assert V, 'nothing matched'
    return np.concatenate(V),np.concatenate(T),np.concatenate(N)
L=lambda *names: (lambda l,p: l in names and not p)
parts={
 'hull':sel(lambda l,p: p[:1]==['hull']),
 'box':sel(lambda l,p: p[:1]==['lower box']),
 'lid':sel(L('lid')),'brim':sel(L('Lower brim')),
 'fittings':sel(L('water proof stops','switch button','Temperature regulator')),
 'plate':sel(L('Inner box')),
 'sonar':sel(L('sonar machine')),'sonarMount':sel(L('solar bracket 1')),            # one sonar in Namibia, starboard: its bracket only
 'thrusters':sel(lambda l,p: l in('thruster 1','thruster 2')),'mounts':sel(L('thruster holder 1','thruster holder 2')),
 'tower':sel(L('Antenna tower bar','Antenna tower bar branch','antenna tower branch split','antenna tower L connections','Antenna tower connector component')),
 'antennas':sel(L('Antennas')),
}
# Max's prints, placed as in the first version of the page (page frame already)
def stl(f):
    b=open(B+f,'rb').read();n=int.from_bytes(b[80:84],'little')
    return np.frombuffer(b[84:],dtype=np.dtype([('n','<3f4'),('v','<9f4'),('a','<u2')]),count=n)['v'].reshape(-1,3).astype(float)
def at(P,x,y,z): c=(P.min(0)+P.max(0))/2; return P-np.array([c[0],c[1],P[:,2].min()])+np.array([x,y,z])
def flat(P):  # triangle soup -> welded, flat-shaded later in the browser
    _,inv=np.unique(np.round(P/.05).astype(np.int64),axis=0,return_inverse=True); inv=inv.ravel()
    c=np.zeros((inv.max()+1,3)); np.add.at(c,inv,P); c/=np.bincount(inv)[:,None]; t=inv.reshape(-1,3)
    return c,t[(t[:,0]!=t[:,1])&(t[:,1]!=t[:,2])&(t[:,0]!=t[:,2])],None
F=lambda P: np.stack([P[:,1],P[:,2]-191,P[:,0]],1)     # Max's assembly frame -> page (first version)
box=lambda P: np.stack([P[:,0],-268-P[:,2],P[:,1]+124.8],1)
pb=lambda P: np.stack([P[:,2],P[:,0],P[:,1]],1)
pw=np.concatenate([stl('power-box/power-box_level-1.stl'),stl('power-box/power-box_level-2.stl'),stl('power-box/terminal-bracket.stl')])
eth=stl('ethernet-box/Bottom_Boxe_Ethernet.stl'); el=stl('ethernet-box/lid.stl')
parts['trays']=flat(F(np.concatenate([box(stl('component-box/%s.stl'%n)) for n in('jetson-bracket','12v-stud-base','sonar-fuse-holder','fuse-bridge')])))
parts['ethBox']=flat(F(np.concatenate([at(eth,0,122,206),at(el,0,122,268)])))
P=F(pb(pw)); E=parts['ethBox'][0]; lo,hi=E.min(0),E.max(0)       # inside the square box at the front (Francisco, 14 Dec)
k=min(1,.92*(hi[0]-lo[0])/np.ptp(P[:,0]),.92*(hi[2]-lo[2])/np.ptp(P[:,2]),.92*(hi[1]-lo[1])/np.ptp(P[:,1]))   # stand-in, shrunk to fit
c=(P.min(0)+P.max(0))/2; P=(P-c)*k; parts['power']=flat(P+np.array([(lo[0]+hi[0])/2,lo[1]+2-P[:,1].min(),(lo[2]+hi[2])/2]))
# Max's motherboard v2 (KiCad STEP, sent 16 Dec), meshed in Rhino 8 by "Motherboard v2 (16 Dec)/web meshes/mb_export.py".
# Replaces the green stand-in box in the main box. Silkscreen left out (half the triangles, invisible at this size).
MB=D+'Motherboard v2 (16 Dec)/web meshes/'
mraw=open(MB+'mb.bin','rb').read(); mitems=json.load(open(MB+'mb.json'))
def mb(keep):
    V=[]
    for o in mitems:
        if o['path'] and 'silkscreen' in o['path'][-1]: continue
        if not keep(tuple(o['color'])): continue
        v=np.frombuffer(mraw,'<f4',o['nv'],o['off']).reshape(-1,3).astype(float)
        t=np.frombuffer(mraw,'<u4',o['ni'],o['off']+4*o['nv']).reshape(-1,3)
        V.append(v[t].reshape(-1,3))
    return np.concatenate(V)
allb=mb(lambda c: True); mc=(allb.min(0)+allb.max(0))/2
MBP=lambda P: np.stack([P[:,0]-mc[0],P[:,2]+60,-(P[:,1]-mc[1])],1)   # KiCad (x, y, z up) -> page; board lies flat, bottom at y=60, centred under the old stand-in
GREEN=(80,124,105); GOLD={(255,171,0),(255,255,128)}
cx=-180
def place(P): P=MBP(P); P[:,0]+=cx; return P
parts['board']=flat(place(mb(lambda c: c==GREEN)))
parts['boardParts']=flat(place(mb(lambda c: c==(0,0,0))))
parts['boardMetal']=flat(place(mb(lambda c: c in {(212,212,212),(255,255,255)})))
parts['boardGold']=flat(place(mb(lambda c: c in GOLD)))
blob=b'';meta={}
def pad():
    global blob; blob+=b'\0'*(-len(blob)%4)
for name,(v,t,n) in parts.items():
    q=np.round(v*20).astype('<i2'); i=t.astype('<u2' if len(v)<65536 else '<u4')
    m={'v':len(blob),'nv':len(v)}; blob+=q.tobytes(); pad()
    if n is not None:
        n=n/np.maximum(np.linalg.norm(n,axis=1,keepdims=True),1e-9); m['n']=len(blob); blob+=np.round(n*127).astype('i1').tobytes(); pad()
    m.update(i=len(blob),ni=int(t.size),w=i.itemsize); blob+=i.tobytes(); pad(); meta[name]=m
    print(f'{name:11} tris {len(t):7}  {v.min(0).round()} {v.max(0).round()}')
open(OUT+'parts.bin','wb').write(blob); json.dump(meta,open(OUT+'parts.json','w'))
print('bytes',len(blob))
