"""train.py --init enc/32m --out small --minutes 60 --qwen data/texts.jsonl : writes small.pt. On a processor, no graphics card needed."""
import json,random,sys,time,math,argparse,torch,torch.nn as nn
from transformers import AutoConfig,AutoModel,AutoTokenizer,PreTrainedTokenizerFast
import prep
from prep import C,swap,rough,lines
from tagger import Tagger,tok
p=argparse.ArgumentParser(); p.add_argument('--init',default='enc/32m'); p.add_argument('--out'); p.add_argument('--minutes',type=float,default=10); p.add_argument('--lr',type=float,default=5e-5)
p.add_argument('--tokens',type=int,default=4096); p.add_argument('--mix',default='nemo:20000,gretel:10000'); p.add_argument('--qwen',default=''); p.add_argument('--health',default=''); p.add_argument('--qshare',type=float,default=.4); p.add_argument('--seed',type=int,default=0); p.add_argument('--from_',default='')
a=p.parse_args(); torch.set_num_threads(4); torch.manual_seed(a.seed); r=random.Random(a.seed)
def rows():
    want=dict(x.split(':') for x in a.mix.split(',')); out=[]
    for n,c in want.items():
        g=[x for x in getattr(prep,n)() if len(x['t'])<6000]; r.shuffle(g); g.sort(key=lambda x:x['t'] not in prep.LAB); out.append([prep.health(x) for x in g[:int(c)]])
    return out
def enc(row):
    """Whole text, or a window of it. Labels for every piece of a word: inside, and where a detail starts."""
    e=tok(row['t'],return_offsets_mapping=True,add_special_tokens=False); ids,off=e['input_ids'],e['offset_mapping']
    if len(ids)>500: s=r.randrange(len(ids)-480); ids,off=ids[s:s+480],off[s:s+480]
    y=torch.zeros(len(ids)+2,2*len(C)); w=torch.ones_like(y)
    for m in row['m']: w[:,[m,m+len(C)]]=0
    sp=row['s']; j=0
    for i,(b,e_) in enumerate(off):
        while b<e_ and row['t'][b].isspace(): b+=1
        for s,t,c,_ in sp:
            if b<t and s<e_ and b<e_:
                if c==-2: pass
                elif c==-4: w[i+1,[1,1+len(C)]]=0
                elif c==-3: w[i+1,[8,8+len(C)]]=0
                elif c<0: w[i+1]=0
                else:
                    y[i+1,c]=1; w[i+1,c]=1
                    if b<=s: y[i+1,c+len(C)]=1
                    w[i+1,c+len(C)]=1
                break
    w[0]=w[-1]=0
    return [50281]+ids+[50282],y,w
def main():
    groups=rows(); q=[prep.health(x) for x in prep.qwen(a.qwen)] if a.qwen else []; q+=list(prep.qhealth(a.health)) if a.health else []; base=[x for g in groups for x in g]
    print('texts',[len(g) for g in groups],len(q),flush=True)
    m=Tagger(a.init)
    if a.from_: m.load_state_dict(torch.load(a.from_))
    dec=[x for n,x in m.named_parameters() if x.ndim>1]; rest=[x for n,x in m.named_parameters() if x.ndim<2]
    o=torch.optim.AdamW([dict(params=dec,weight_decay=.01),dict(params=rest,weight_decay=0)],a.lr,betas=(.9,.98))
    t0=time.time(); step=0; run=0; L=a.minutes*60; seen=0
    while (el:=time.time()-t0)<L:
        f=el/L; lr=a.lr*min(1,step/100+.01)*(1-f)**1 ; [g.__setitem__('lr',max(lr,a.lr*.01)) for g in o.param_groups]
        pool=[]
        while sum(len(x[0]) for x in pool)<a.tokens*4:
            row=r.choice(q) if q and r.random()<a.qshare else r.choice(base)
            row=swap(r,row,r.choice([0,.5,1]))
            if r.random()<(.15 if row['src']=='qwen' else .25): row=rough(r,row)
            if r.random()<.3: row=lines(r,row)
            pool.append(enc(row))
        pool.sort(key=lambda x:len(x[0])); bs=[]; cur=[]
        for x in pool:
            if cur and len(x[0])*(len(cur)+1)>a.tokens: bs.append(cur); cur=[]
            cur.append(x)
        bs.append(cur); r.shuffle(bs)
        for b in bs:
            n=max(len(x[0]) for x in b); ids=torch.full((len(b),n),50283); mk=torch.zeros(len(b),n,dtype=torch.long); y=torch.zeros(len(b),n,2*len(C)); w=torch.zeros_like(y)
            for i,(u,v,z) in enumerate(b): ids[i,:len(u)]=torch.tensor(u); mk[i,:len(u)]=1; y[i,:len(u)]=v; w[i,:len(u)]=z
            with torch.autocast('cpu',torch.bfloat16): l=m(ids,mk)
            bce=nn.functional.binary_cross_entropy_with_logits(l.float(),y,reduction='none')*(1+y)  # a miss costs twice what a false alarm does
            loss=(bce*w).sum()/w[...,0].sum().clamp(min=1); loss.backward(); torch.nn.utils.clip_grad_norm_(m.parameters(),1.); o.step(); o.zero_grad(); step+=1; run+=loss.item(); seen+=len(b)
            if step%200==0: torch.save(m.state_dict(),a.out+'-part.pt')
            if step%50==0: print(f'{step} {time.time()-t0:.0f}s texts {seen} loss {run/50:.4f}',flush=True); run=0
    torch.save(m.state_dict(),a.out+'.pt'); print('done',step,seen)
if __name__=='__main__': main()
