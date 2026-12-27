# Turns the cup's CAD assembly into cup-model.js, the light version the web page draws.
# Run it after changing the CAD file:  pip install cadquery-ocp-novtk trimesh embreex numpy  then  python tools/export_model.py
# Everything is in millimetres in the CAD frame (z up, front of the cup faces -y).
# The page gets small whole numbers (1/300 mm), stored as steps from one to the next, gzipped, then written as text.
import gzip, base64, json, pathlib, numpy as np
HERE=pathlib.Path(__file__).resolve().parent.parent
STEP=str(HERE/'design'/'self-heating-cup-assembly.step')
from OCP.STEPCAFControl import STEPCAFControl_Reader
from OCP.TDocStd import TDocStd_Document
from OCP.TCollection import TCollection_ExtendedString
from OCP.XCAFDoc import XCAFDoc_DocumentTool, XCAFDoc_ShapeTool
from OCP.collections import Sequence_TDF_Label
from OCP.TDataStd import TDataStd_Name
from OCP.BRepMesh import BRepMesh_IncrementalMesh
from OCP.TopExp import TopExp_Explorer
from OCP.TopAbs import TopAbs_FACE, TopAbs_REVERSED
from OCP.TopLoc import TopLoc_Location
from OCP.TopoDS import TopoDS
from OCP.BRep import BRep_Tool
from OCP.GeomLProp import GeomLProp_SLProps
import trimesh
from trimesh.ray.ray_pyembree import RayMeshIntersector

KEY={'Sip lid':'lid','Steam flap':'flap','Inner wall':'wall','Drink 355 mL':'drink','Sleeve':'sleeve','Jacket body':'body','Trigger water 55 mL':'water',
     'Pull strip':'strip','Quicklime pouch':'pouch','Heater tub':'tub','Base cap':'base'}
FINE={'sleeve':(.035,.4),'lid':(.03,.35),'body':(.04,.4),'tab':(.02,.35),'pouch':(.05,.5),'base':(.05,.5)}
doc=TDocStd_Document(TCollection_ExtendedString("x")); r=STEPCAFControl_Reader(); r.SetNameMode(True); r.ReadFile(STEP); r.Transfer(doc)
st=XCAFDoc_DocumentTool.ShapeTool_s(doc.Main()); free=Sequence_TDF_Label(); st.GetFreeShapes(free)
comps=Sequence_TDF_Label(); XCAFDoc_ShapeTool.GetComponents_s(free.Value(1),comps)

def tess(s,lin,ang):
    BRepMesh_IncrementalMesh(s,lin,False,ang,True)
    V=[];N=[];T=[];F=[];off=0;fi=0; ex=TopExp_Explorer(s,TopAbs_FACE)
    while ex.More():
        f=TopoDS.Face_s(ex.Current()) if hasattr(TopoDS,'Face_s') else TopoDS.Face(ex.Current())
        loc=TopLoc_Location(); t=BRep_Tool.Triangulation_s(f,loc); tr=loc.Transformation(); rev=f.Orientation()==TopAbs_REVERSED
        nn=t.NbNodes(); P=np.empty((nn,3)); M=np.zeros((nn,3)); surf=BRep_Tool.Surface_s(f); pr=GeomLProp_SLProps(surf,1,1e-7)
        for k in range(1,nn+1):
            p=t.Node(k).Transformed(tr); P[k-1]=(p.X(),p.Y(),p.Z())
            uv=t.UVNode(k); pr.SetParameters(uv.X(),uv.Y())
            if pr.IsNormalDefined():
                d=pr.Normal(); M[k-1]=(d.X(),d.Y(),d.Z())
        if rev: M=-M
        Q=np.empty((t.NbTriangles(),3),np.int64)
        for k in range(1,t.NbTriangles()+1):
            q=t.Triangle(k); x=(q.Value(1),q.Value(2),q.Value(3)); Q[k-1]=(x[0]-1,x[2]-1,x[1]-1) if rev else (x[0]-1,x[1]-1,x[2]-1)
        # check against the triangles and fill any undefined normals from them
        g=np.cross(P[Q[:,1]]-P[Q[:,0]],P[Q[:,2]]-P[Q[:,0]]); acc=np.zeros_like(P)
        for j in range(3): np.add.at(acc,Q[:,j],g)
        acc/=np.linalg.norm(acc,axis=1,keepdims=True)+1e-12
        bad=(np.linalg.norm(M,axis=1)<.5)|((M*acc).sum(1)<.3); M[bad]=acc[bad]
        V.append(P);N.append(M);T.append(Q+off);F.append(np.full(len(Q),fi)); off+=nn; fi+=1; ex.Next()
    return np.vstack(V),np.vstack(N),np.vstack(T),np.concatenate(F)

rng=np.random.default_rng(4)
def ao(V,N,T,reach=26.,rays=96):
    m=trimesh.Trimesh(V,T,process=False); ri=RayMeshIntersector(m,scale_to_box=True)
    u1,u2=rng.random((2,rays)); ct=np.sqrt(1-u1); stt=np.sqrt(u1); ph=2*np.pi*u2; loc=np.stack([stt*np.cos(ph),stt*np.sin(ph),ct],1)
    a=np.where(np.abs(N[:,2:3])<.9,np.array([[0,0,1.]]),np.array([[1.,0,0]])); tx=np.cross(a,N); tx/=np.linalg.norm(tx,axis=1,keepdims=True); ty=np.cross(N,tx)
    occ=np.zeros(len(V))
    for d in loc:
        D=tx*d[0]+ty*d[1]+N*d[2]; O=V+N*.03+D*.01
        tri,ray,pts=ri.intersects_id(O,D,multiple_hits=False,return_locations=True)
        dist=np.linalg.norm(pts-O[ray],axis=1); occ[ray]+=np.clip(1-dist/reach,0,1)
    return 1-occ/rays

COL={'lid':['#f4f1ea','#d8d2c4'],'flap':['#e2562a'],'wall':['#c9ccd0','#f6f4ee'],'drink':['#5e2c0f'],'sleeve':['#f4f1ea'],'body':['#e2562a'],'water':['#58aef0'],
     'tab':['#e2562a','#fff3e4'],'pouch':['#ece7da'],'tub':['#b4babf'],'base':['#eae5d9']}
parts=[];blob=b''
for i in range(1,comps.Length()+1):
    l=comps.Value(i); a=TDataStd_Name(); l.FindAttribute(TDataStd_Name.GetID_s(),a); n=a.Get().ToExtString()
    if n not in KEY: print('skip',n); continue
    k=KEY[n]; shape=XCAFDoc_ShapeTool.GetShape_s(l)
    if k=='strip':       # only the finger tab: the page moves the film itself
        from OCP.BRepPrimAPI import BRepPrimAPI_MakeCylinder
        from OCP.BRepAlgoAPI import BRepAlgoAPI_Cut
        from OCP.gp import gp_Ax2,gp_Pnt,gp_Dir
        shape=BRepAlgoAPI_Cut(shape,BRepPrimAPI_MakeCylinder(gp_Ax2(gp_Pnt(0,0,-5),gp_Dir(0,0,1)),38.03,100).Shape()).Shape()
        k='tab'
    V,N,T,F=tess(shape,*FINE.get(k,(.04,.35)))
    A=ao(V,N,T) if k not in('water','drink','flap') else np.ones(len(V))
    c=V[T].mean(1); rr=np.hypot(c[:,0],c[:,1]); ci=np.zeros(len(T),np.uint8)
    if k=='wall':
        R=np.hypot(V[:,0],V[:,1])+1e-9; nr=(N[:,0]*V[:,0]+N[:,1]*V[:,1])/R; ci=((-nr+N[:,2])[T].mean(1)>0).astype(np.uint8)
    if k=='tab':
        cone=37.9+(46.7-37.9)/164.1*(c[:,2]-.8)+.15+.9-.35
        for f in np.unique(F):
            q=F==f
            if c[q,1].max()<-30 and c[q,2].min()>5 and c[q,2].max()<22 and np.abs(rr[q]-cone[q]).max()<.06: ci[q]=1; A[np.unique(T[q])]=1.
    if k=='lid':
        top=180.5-1.6
        for f in np.unique(F):
            q=F==f
            if rr[q].max()<26 and abs(c[q,2].min()-(top+.3))<.02 and abs(c[q,2].max()-(top+.3))<.02: ci[q]=1
        flat=(V[:,2]>top-.05)&(np.hypot(V[:,0],V[:,1])<40); A[flat]=np.maximum(A[flat],.97)
    # a vertex on two colours is split so that each colour stays crisp
    key=T.ravel()*4+np.repeat(ci,3); uq,inv=np.unique(key,return_inverse=True); V,N,A=V[uq//4],N[uq//4],A[uq//4]; vc=(uq%4).astype(np.uint8); T=inv.reshape(-1,3)
    # merge exact repeats, then number the points in the order the triangles use them (packs far better)
    P=np.round(np.stack([V[:,0],V[:,1],V[:,2]-90],1)*300).astype(np.int32); Nq=np.round(N/np.linalg.norm(N,axis=1,keepdims=True)*127).astype(np.int32); Aq=np.round(np.clip(A,0,1)*63).astype(np.int32)
    rec=np.hstack([P,Nq,Aq[:,None],vc[:,None]]); uq,inv=np.unique(rec,axis=0,return_inverse=True); T=inv.ravel()[T]
    keep=(T[:,0]!=T[:,1])&(T[:,1]!=T[:,2])&(T[:,0]!=T[:,2]); T=T[keep]
    order=np.full(len(uq),-1); nx=0
    for t in T.ravel():
        if order[t]<0: order[t]=nx; nx+=1
    inv=np.argsort(np.where(order<0,1<<30,order))[:nx]; rec=uq[inv]; T=order[T]
    wide=nx>65535; assert not wide,(k,nx)
    d=lambda x:np.diff(x,axis=0,prepend=np.zeros((1,)+x.shape[1:],x.dtype))
    pos=d(rec[:,:3]).astype('<i2').T.copy(); nor=d(rec[:,3:6]).astype(np.int8).T.copy(); oc=rec[:,6].astype(np.uint8); cc=rec[:,7].astype(np.uint8); ix=d(T.ravel()).astype(np.int32).astype('<i2')
    raw=pos.tobytes()+ix.tobytes()+nor.tobytes()+oc.tobytes()+cc.tobytes()
    if len(raw)%2: raw+=b'\0'
    parts.append(dict(name=k,verts=int(nx),tris=int(len(T)),at=len(blob),colors=COL[k])); blob+=raw
    print(f'{k:7s} verts {nx:6d} tris {len(T):6d}  shade {A.min():.2f}..{A.max():.2f}')
gz=gzip.compress(blob,9,mtime=0); b64=base64.b64encode(gz).decode()
print('raw',len(blob)//1024,'KB  gzip',len(gz)//1024,'KB  base64',len(b64)//1024,'KB  tris',sum(p['tris'] for p in parts))
open(HERE/'cup-model.js','w').write('// The cup itself, exported from the project\'s CAD file (design/self-heating-cup-assembly.step).\n// Integer arrays in 1/300 mm, delta coded, gzipped and base64 encoded. cup.js unpacks them.\nwindow.CUP_MODEL='+json.dumps(dict(scale=300,lift=90,parts=parts,data=b64),separators=(',',':'))+';\n')
