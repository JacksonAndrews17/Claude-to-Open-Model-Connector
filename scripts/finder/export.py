"""export.py <weights.pt> <init> <out.onnx> [bits for weights: 16|12|8|4, where 12 is the word list in 8 and the rest in 16]. Weights are stored small and widened when the model loads, so it runs as exact 32-bit maths."""
import sys,torch,onnx,numpy as np
from onnx import numpy_helper as N, helper as H, TensorProto as T
from tagger import Tagger
class Out(torch.nn.Module):
    def __init__(s,m): super().__init__(); s.m=m
    def forward(s,input_ids,attention_mask): return s.m(input_ids,attention_mask).sigmoid()
def shrink(m,bits):
    g=m.graph; new=[]; nodes=[]
    for i in list(g.initializer):
        a=N.to_array(i)
        if a.dtype!=np.float32 or a.size<2000 or a.ndim!=2: new.append(i); continue
        n=i.name
        b_=bits
        if bits==12: b_=8 if 50000<a.shape[0]<51000 else 16  # the word list in 8 bits, the rest in 16
        if b_==16: new.append(N.from_array(a.astype(np.float16),n+'_s')); nodes.append(H.make_node('Cast',[n+'_s'],[n],to=T.FLOAT)); continue
        if b_==8:  # one scale for each row (each word piece, each input of a layer) 
            s=np.maximum(np.abs(a).max(1),1e-9)/127; q=np.clip(np.round(a/s[:,None]),-127,127).astype(np.int8); new+= [N.from_array(q,n+'_q'),N.from_array(s.astype(np.float32),n+'_c')]; nodes.append(H.make_node('DequantizeLinear',[n+'_q',n+'_c'],[n],axis=0))
        if bits==4:  # blocks of 32 along the longer side, each with its own scale
            B=32; R,Cc=a.shape; pad=(-Cc)%B; A=np.pad(a,((0,0),(0,pad))); b=A.reshape(R,-1,B); k=np.take_along_axis(b,np.abs(b).argmax(2)[...,None],2)[...,0]; s=np.where(np.abs(k)<1e-9,1e-9,k/-8); best=None
            for f in (1,.92,.85):  # a slightly smaller scale often fits better than one that covers the largest value
                q=np.clip(np.round(b/(s*f)[...,None]),-8,7); e=((q*(s*f)[...,None]-b)**2).sum(2)
                if best is None: best,Q,S=e,q,s*f
                else: w=e<best; Q=np.where(w[...,None],q,Q); S=np.where(w,s*f,S); best=np.minimum(e,best)
            q=Q.reshape(R,-1)[:,:Cc].astype(np.int8)
            new+=[H.make_tensor(n+'_q',T.INT4,[R,Cc],q.flatten().tolist()),N.from_array(S.astype(np.float32),n+'_c')]; nodes.append(H.make_node('DequantizeLinear',[n+'_q',n+'_c'],[n],axis=1,block_size=B))
    del g.initializer[:]; g.initializer.extend(new); old=list(g.node); del g.node[:]; g.node.extend(nodes+old)
if __name__=='__main__':
    w,init,out=sys.argv[1:4]; m=Tagger(init).float(); m.load_state_dict(torch.load(w)); m.eval(); x=torch.randint(100,40000,(1,37))
    torch.onnx.export(Out(m),(x,torch.ones_like(x)),out+'.full',input_names=['input_ids','attention_mask'],output_names=['scores'],dynamic_axes={'input_ids':{0:'b',1:'n'},'attention_mask':{0:'b',1:'n'},'scores':{0:'b',1:'n'}},opset_version=21,dynamo=False)
    for b in map(int,sys.argv[4:] or ['8']):
        q=onnx.load(out+'.full'); shrink(q,b); p=out.replace('.onnx',f'-{b}.onnx'); onnx.save(q,p)
        import onnxruntime as ort,os; s=ort.InferenceSession(p); z=torch.randint(100,40000,(1,300)); r=s.run(None,{'input_ids':z.numpy(),'attention_mask':np.ones((1,300),np.int64)})[0]
        with torch.no_grad(): t=Out(m)(z,torch.ones_like(z)).numpy()
        print(p,round(os.path.getsize(p)/1e6,1),'MB, largest change in a score',np.abs(r-t).max(),'mean',np.abs(r-t).mean())
