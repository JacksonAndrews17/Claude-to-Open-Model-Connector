"""label.py out.json minutes : lets GLiNER Edge say what is about health in the training texts. Keyed by text."""
import sys,json,time,random,torch,prep
from gliner import GLiNER
torch.set_num_threads(4); m=GLiNER.from_pretrained('edge',local_files_only=True); m.eval()
r=random.Random(5); q=[x['t'] for x in prep.qwen('data/w1.jsonl')]; import pyarrow.parquet as pq
n=[(x['domain'],x['text']) for x in pq.read_table('data/nemo.parquet',columns=['domain','text']).to_pylist() if len(x['text'])<3500]; r.shuffle(n)
H=[t for d,t in n if d in('Healthcare','Pharmaceuticals','Insurance','Biotechnology')][:2600]; O=[t for d,t in n if d not in('Healthcare','Pharmaceuticals','Insurance','Biotechnology')][:3400]
T=q+[t for p in zip(H,O) for t in p]+O[len(H):]; out={}; t0=time.time(); L=['condition','drug','medical process']
for i in range(0,len(T),16):
    b=T[i:i+16]
    with torch.no_grad(),torch.autocast('cpu',torch.bfloat16): R=m.inference(b,L,threshold=.15,batch_size=16)
    for t,e in zip(b,R): out[t]=[(x['start'],x['end'],round(x['score'],3)) for x in e]
    if i%320==0: print(i,len(T),round(time.time()-t0),flush=True)
    if time.time()-t0>float(sys.argv[2])*60: break
json.dump(out,open(sys.argv[1],'w'))
