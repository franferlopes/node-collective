# Builds public/asket/parts.{json,bin} from the team's CAD.
# Sources: Max's Drive folder "3dp-catalogue" (STL), and peripheral-assembly.step + hull_isolated.stp
# meshed in Rhino 8 (web meshes/rh_export.py: raw float32 positions + uint32 triangles + a json index).
# Boat frame (Max's assembly, mm): x starboard, y forward, z up. Page frame: x forward, y up, z starboard.
import numpy as np, json, os
B=os.path.expanduser('~/Desktop/Desktop/Work/Engineering Club/NODE/Material/Design/ASKET parts from Drive (11 Dec)/3dp-catalogue/')
RH=os.path.join(os.path.dirname(B.rstrip('/')),'web meshes/')
OUT=os.path.join(os.path.dirname(os.path.abspath(__file__)),'../public/asket/')
def stl(f):
    b=open(B+f,'rb').read();n=int.from_bytes(b[80:84],'little')
    return np.frombuffer(b[84:],dtype=np.dtype([('n','<3f4'),('v','<9f4'),('a','<u2')]),count=n)['v'].reshape(-1,3).astype(float)
def rhino(tag):
    b=open(RH+tag+'.bin','rb').read()
    for o in json.load(open(RH+tag+'.json')):
        v=np.frombuffer(b,'<f4',o['nv'],o['off']).reshape(-1,3).astype(float); t=np.frombuffer(b,'<u4',o['ni'],o['off']+4*o['nv'])
        yield o['name'],v[t]
def merge(P,key):
    _,inv=np.unique(key,axis=0,return_inverse=True); inv=inv.ravel(); n=inv.max()+1
    c=np.zeros((n,3)); np.add.at(c,inv,P); c/=np.bincount(inv)[:,None]
    t=inv.reshape(-1,3); t=t[(t[:,0]!=t[:,1])&(t[:,1]!=t[:,2])&(t[:,0]!=t[:,2])]
    _,u=np.unique(np.sort(t,1),axis=0,return_index=True); return c,t[np.sort(u)]
def weld(P,g): return merge(P,np.round(P/g).astype(np.int64))
def weld_hull(P,g):
    v,t=weld(P,.05); e=np.sort(np.concatenate([t[:,[0,1]],t[:,[1,2]],t[:,[2,0]]]),axis=1)
    u,c=np.unique(e,axis=0,return_counts=True); edge=np.zeros(len(v),bool); edge[u[c==1].ravel()]=True   # keep the hatch edge crisp
    Q=v[t].reshape(-1,3); ed=edge[t].ravel(); gg=np.where(ed,2.5,g)[:,None]
    return merge(Q,np.concatenate([np.round(Q/gg).astype(np.int64),ed[:,None]],1))
asm={}
for n,P in rhino('asm'): asm.setdefault(n,[]).append(P)
def pick(*names): return np.concatenate([p for n in names for p in asm[n]])
K='Körper'
tubes=[n for n in asm if any(w in n.upper() for w in('BOOM','MAST','STAY','BRACE','JIB'))]
helix=[n for n in asm if n.startswith(K+'1 (') and n!=K+'1 (36)']
hull=next(rhino('hull'))[1]-np.array([476.85,1422,1697])
box=lambda P: np.stack([P[:,0],-268-P[:,2],P[:,1]+124.8],1)          # component-box prints -> boat
def at(P,x,y,z): c=(P.min(0)+P.max(0))/2; return P-np.array([c[0],c[1],P[:,2].min()])+np.array([x,y,z])  # placed by hand
pb=lambda P: np.stack([P[:,2],P[:,0],P[:,1]],1)
pw=np.concatenate([stl('power-box/power-box_level-1.stl'),stl('power-box/power-box_level-2.stl'),stl('power-box/terminal-bracket.stl')])
eth=stl('ethernet-box/Bottom_Boxe_Ethernet.stl'); el=stl('ethernet-box/lid.stl'); mm=stl('motor-mount/motor-mount_T200.stl')
parts={
 'lid':(pick('Lid (1)'),2.5),'brim':(pick('BRIM'),2),'box':(pick('Main-Box'),2),
 'tubes':(pick(*tubes),.3),'joints':(pick(K+'145',K+'158',K+'176',K+'171',K+'161',K+'162',K+'163',K+'167',K+'169'),1.5),
 'gnss':(pick('GPS-MODULE',*helix),1.2),'cam':(pick(K+'2 (1)',K+'1 (36)',K+'3'),2),
 'sonarMount':(pick('SONAR-MOUNT_STARBOARD','SONAR-MOUNT_PORT'),1.5),
 'trays':(np.concatenate([pick('Pixhawk-sled')]+[box(stl('component-box/%s.stl'%n)) for n in('jetson-bracket','12v-stud-base','sonar-fuse-holder','fuse-bridge')]),1.2),
 # no position in the assembly for these three: placed where the tracker says they go
 'power':(at(pb(pw),0,-640,166),1.5),'ethBox':(np.concatenate([at(eth,0,122,206),at(el,0,122,268)]),1.5),
 'mounts':(np.concatenate([at(mm,s*268,-700,84) for s in(-1,1)]),2.5),
}
blob=b'';meta={}
F=lambda P: np.stack([P[:,1],P[:,2]-191,P[:,0]],1)
def put(n,v,t):
    global blob
    q=np.round(v*20).astype('<i2'); i=t.astype('<u2' if len(v)<65536 else '<u4'); m={'v':len(blob),'nv':len(v)}
    blob+=q.tobytes(); blob+=b'\0'*(-len(blob)%4); m.update(i=len(blob),ni=int(t.size),w=i.itemsize); blob+=i.tobytes(); blob+=b'\0'*(-len(blob)%4); meta[n]=m
    print(n,len(t),v.min(0).round(),v.max(0).round())
put('hull',*weld_hull(F(hull),11))
for n,(P,g) in parts.items(): put(n,*weld(F(P),g))
H=F(hull).reshape(-1,3,3); seg=[]
for X in np.arange(-742,752,18):
    S=H[(H[:,:,0].min(1)<X)&(H[:,:,0].max(1)>X)]
    for t in S:
        p=[A+(C-A)*(X-A[0])/(C[0]-A[0]) for A,C in((t[0],t[1]),(t[1],t[2]),(t[2],t[0])) if (A[0]-X)*(C[0]-X)<0]
        if len(p)==2 and np.abs(p[0]-p[1]).sum()>.5: seg+=p
q=np.round(np.array(seg)*20).astype('<i2'); meta['hullLines']={'v':len(blob),'nv':len(q),'ni':0}; blob+=q.tobytes()
open(OUT+'parts.bin','wb').write(blob); json.dump(meta,open(OUT+'parts.json','w')); print(len(blob)//1024,'KB, contour',len(q))
