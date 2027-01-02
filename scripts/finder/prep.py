"""Training rows: text plus spans (start, end, class). Class -1 means: no opinion here."""
import json,random,re,ast,sys,collections
import pyarrow.parquet as pq
from cast import *
C=['name','organisation','address','contact','id','account','dob','code','health']
K={c:i for i,c in enumerate(C)}
MAP=dict(first_name='name',last_name='name',name='name',user_name='name',company_name='organisation',street_address='address',address='address',city='address',postcode='address',county='address',coordinate='address',email='contact',phone_number='contact',fax_number='contact',ipv4='id',ipv6='id',mac_address='id',customer_id='id',employee_id='id',medical_record_number='id',certificate_license_number='id',license_plate='id',vehicle_identifier='id',device_identifier='id',biometric_identifier='id',health_plan_beneficiary_number='id',unique_id='id',unique_identifier='id',ssn='id',national_id='id',tax_id='id',account_number='account',credit_debit_card='account',credit_card_number='account',bank_routing_number='account',swift_bic='account',cvv='account',password='code',pin='code',api_key='code',http_cookie='code',date_of_birth='dob')
SKIP={'state','country','race_ethnicity','religious_belief','sexuality','political_view','blood_type','url','age'}
DECOY=dict(date='date',date_time='date',time='time',occupation='work')  # class -2: never private. Swapped for other ordinary dates, times and jobs
def clean(sp):
    sp=sorted(sp,key=lambda x:x[:2]); out=[]
    for a,b,c,k in sp:
        if out and a<out[-1][1]: continue
        out.append((a,b,c,k))
    return out
def merge(t,sp):
    out=[]
    for a,b,c,k in clean(sp):
        if out and c==K['name'] and out[-1][2]==c and not k and re.fullmatch(r'[ \t]+',t[out[-1][1]:a]): out[-1]=(out[-1][0],b,c,None)
        else: out.append((a,b,c,k))
    return out
def repeats(t,sp):
    """The same name or place elsewhere in the text, which the makers sometimes left out."""
    have=[(a,b) for a,b,*_ in sp]; add=[]
    for v,c in {(t[a:b],c) for a,b,c,_ in sp if b-a>3 and c in (0,1,2) and t[a].isupper()}:
        for m in re.finditer(r'(?<!\w)'+re.escape(v)+r'(?!\w)',t):
            if not any(a<m.end() and m.start()<b for a,b in have): add.append((m.start(),m.end(),c,None)); have.append((m.start(),m.end()))
    return sp+add
BODY=re.compile(r"(?<![\w])(?:the )?(?:[A-Z][\w'’.-]+ (?:& |and |of )?){1,4}(?:Insurance|Bank|Inn|Hotel|Ltd|Limited|Inc|LLC|LLP|Corp|Corporation|Company|Group|Hospital|Clinic|Surgery|School|College|University|Academy|Heating|Plumbing|Motors|Garage|Coaches|Travel|Foods|Farms?|Bakery|Cafe|Café|Restaurant|Church|Trust|Foundation|Association|Society|Club|Partners|Solutions|Services|Systems|Technologies|Industries|Logistics|Energy|Pharmacy|Pharmaceuticals|Labs?|Laboratories|Consulting|Associates|Agency|Authority|Council|Union|Institute|Cent(?:re|er)|Shop|Store|Supplies|Builders|Construction|Properties|Lettings)\.?(?!\w)")
def unsaid(t,sp):
    """Businesses the makers left unmarked. They may be private, so nothing about businesses is learned from them."""
    return sp+[(m.start(),m.end(),-4,None) for m in BODY.finditer(t) if not any(a<m.end() and m.start()<b for a,b,*_ in sp)]
L=lambda s: ast.literal_eval(s) if isinstance(s,str) else s
def nemo():
    for r in pq.read_table('data/nemo.parquet').to_pylist():
        sp=[(s['start'],s['end'],K.get(MAP.get(s['label']),-1 if s['label'] in SKIP else -2 if s['label'] in DECOY else None),DECOY.get(s['label'])) for s in L(r['spans'])]
        sp=[s for s in sp if s[2] is not None]; yield dict(t=r['text'],s=merge(r['text'],unsaid(r['text'],repeats(r['text'],sp))),m=[],src='nemo')
def gretel():
    for r in pq.read_table('data/gretel.parquet').to_pylist():
        sp=[]
        for e in L(r['entities']):
            ks=[MAP.get(x) for x in e['types']]; k=next((x for x in ks if x),None); c=K[k] if k else -1 if set(e['types'])&SKIP else None
            if c is None or not e['entity'].strip(): continue
            for m in re.finditer(r'(?<!\w)'+re.escape(e['entity'])+r'(?!\w)',r['text']): sp.append((m.start(),m.end(),c,None))
        yield dict(t=r['text'],s=merge(r['text'],sp),m=[K['organisation'],K['address'],K['dob']],src='gretel')  # these two are often left unlabelled there
WD='Mon Tue Wed Thu Fri Sat Sun Monday Tuesday Wednesday Thursday Friday Saturday Sunday'.split()
JOBS='plumber electrician manager supervisor teacher nurse driver cleaner engineer accountant director secretary treasurer caretaker receptionist consultant officer technician paralegal chef coach builder carer solicitor landlord tenant'.split()
def plain(r,k):
    """An ordinary date, time or job, in the many ways people write them."""
    if k=='work': return r.choice([r.choice(JOBS),r.choice(JOBS).capitalize(),'the '+r.choice(JOBS),fk(r,'en_GB').job(),fk(r,'en_US').job().lower(),r.choice(['senior ','head ','assistant ','lead ','night '])+r.choice(JOBS)])
    h,m=r.randint(0,23),r.choice([0,15,30,45,r.randint(0,59)])
    if k=='time': return r.choice([f'{h:02d}:{m:02d}',f'{h%12+1}:{m:02d} {r.choice(["AM","PM","am","pm"])}',f'{h%12+1}{r.choice(["am","pm"])}',f'{h:02d}{m:02d}',f'{h:02d}.{m:02d}',f'half {r.randint(1,12)}',f'{r.randint(1,12)} o\'clock'])
    d,n,y=r.randint(1,28),r.randint(1,12),r.choice([2026,2027,2026,2027,2025,r.randint(1990,2031)]); ms=M[n-1]; w=r.choice(WD); e=d+r.randint(1,3)
    return r.choice([f'{w} {d} {ms[:3]}',f'{d} {ms[:3]}',f'{w} {d} {ms}',f'{d} {ms} {y}',f'{w} {o(d)}',f'the {o(d)}',f'{ms[:3]} {y}',f'{n:02d}/{y}',f'{d:02d}/{n:02d}/{y}',f'{n}/{d}/{y%100}',f'{d}/{n}',f'{y}-{n:02d}-{d:02d}',f'{ms} {d} to {e}',f'{d} to {e} {ms}',f'{ms} {y}',f'{w}',f'{ms} {d}, {y}',f'{d}.{n}.{y%100}',f'{o(d)} {ms}',f'{y}',f'week of {ms} {d}',f'by {w}',f'{w} {d}/{n}',f'before {d} {ms[:3]}'])
def lines(r,row):
    """One line in capitals or with a capital on each word, as in a heading."""
    t=row['t'].split('\n'); i=r.randrange(len(t)); u=t[i].upper() if r.random()<.6 else re.sub(r'(?<![\w\'’])[a-z]',lambda m:m[0].upper(),t[i])
    if len(u)!=len(t[i]) or len(u)>90: return row
    t[i]=u; return dict(row,t='\n'.join(t))
# swapping what is private for harder kinds of the same thing
def newname(r,v):
    if '@' in v or re.search(r'\d',v): return handle(r)
    x=r.random()
    if ' ' in v.strip(): return first(r)+' '+last(r) if x<.8 else nick(r) if x<.9 else initials(r)
    return first(r) if x<.45 else last(r) if x<.6 else nick(r) if x<.75 else famname(r) if x<.87 else initials(r)
def newaddr(r,v):
    x=r.random()
    if len(v)<14 and not re.search(r'\d',v): return city(r) if x<.6 else street(r) if x<.7 else described(r)
    if re.fullmatch(r'[A-Z0-9 -]{3,10}',v): return postcode(r)
    return street(r) if x<.45 else unit(r) if x<.7 else described(r)
NEW={0:newname,1:lambda r,v:org(r),2:newaddr,3:lambda r,v:email(r) if '@' in v else phone(r),4:lambda r,v:ident(r),5:lambda r,v:account(r),6:lambda r,v:dob(r) if r.random()<.75 else bday(r)}
def swap(r,row,p):
    t=row['t']; out=[]; sp=[]; at=0; memo={}
    for a,b,c,k in row['s']:
        v=t[a:b]; n=v
        if (c in NEW or k) and r.random()<p:
            n=memo.get((v,c)) or (plain(r,k) if c==-2 else GEN[k][1](r) if k else NEW[c](r,v)).strip() or v; memo[(v,c)]=n
        elif (v,c) in memo: n=memo[(v,c)]
        out.append(t[at:a]); s=sum(map(len,out)); out.append(n); sp.append((s,s+len(n),c,k)); at=b
    out.append(t[at:]); return dict(row,t=''.join(out),s=sp)
def rough(r,row):
    """Typed in a hurry: small letters, fewer stops, no blank lines. Positions are kept right."""
    t=row['t']; x=r.random()
    if x<.5: t2=t.lower()
    elif x<.6: t2=t.upper()
    else: t2=re.sub(r'(?<=[.!?] )[A-Z]|^[A-Z]',lambda m:m[0].lower(),t,flags=re.M)
    if len(t2)!=len(t): return row
    if r.random()<.5:
        keep=[i for i,ch in enumerate(t2) if not (ch in ".,'’" and r.random()<.7 and not any(a<=i<b for a,b,*_ in row['s']))]
        pos={}; n=0; ks=set(keep)
        for i in range(len(t2)+1): pos[i]=n; n+= i in ks
        return dict(row,t=''.join(t2[i] for i in keep),s=[(pos[a],pos[b],c,k) for a,b,c,k in row['s']])
    return dict(row,t=t2)
import os
LAB=json.load(open('data/health.json')) if os.path.exists('data/health.json') else {}
def health(row):
    """Adds what the small published model marked as health. Where it was unsure nothing is learned, and a text it never read teaches nothing about health."""
    l=LAB.get(row['t']); given=[x for x in row['s'] if x[2]==K['health']]
    if l is None: return dict(row,m=row['m']+([] if given else [K['health']]))
    sp=list(row['s'])
    for a,b,p in sorted(l,key=lambda x:-x[2]):
        if p<.3: continue
        if not any(a<y and x<b for x,y,*_ in sp): sp.append((a,b,K['health'] if p>=.7 else -3,None))
    return dict(row,s=clean(sp))
def qwen(path):
    """Texts an open model wrote around a given cast. What it was given is found again letter for letter."""
    bad=0
    for l in open(path):
        d=json.loads(l); t=d['text']
        if d['end']!='stop': t=t[:t.rfind('\n')] if '\n' in t else t
        t=re.sub(r'[*_]{1,2}(?=\S)|(?<=\S)[*_]{2}','',t); sp=[]
        for k,v in sorted(d['cast'],key=lambda x:-len(x[1])):
            c=GEN[k][0]
            for m in re.finditer(r'(?<![\w@])'+re.escape(v)+r'(?!\w)',t,0 if len(v)<4 else re.I): sp.append((m.end()-m.start(),m.start(),m.end(),K[c],k))
            if k in('full','last','nick'):  # parts of a name, used alone
                for w in re.split(r'[ .]+',v):
                    if len(w)>2 and w not in('Big','Little','Mrs','Miss'):
                        for m in re.finditer(r'(?<![\w@])'+re.escape(w)+r'(?!\w)',t): sp.append((m.end()-m.start(),m.start(),m.end(),0,None))
        got=[]
        for _,a,b,c,k in sorted(sp,key=lambda x:-x[0]):
            if not any(a<y and x<b for x,y,*_ in got): got.append((a,b,c,k))
        for m in re.finditer(r'(?<!\w)(?:'+'|'.join(FAM+JOB)+r')(?!\w)',t,re.I):
            if not any(m.start()<y and x<m.end() for x,y,*_ in got): got.append((m.start(),m.end(),-1,None))
        # A name the writer added by itself. It may be private, so nothing is learned from it.
        for m in re.finditer(r"(?<=[a-z,;] )(?!(?:Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day|(?:%s)\b)[A-Z][a-z'’]+(?: [A-Z][a-z]+)*|(?:Mr|Mrs|Ms|Miss|Dr)\.? [A-Z][a-z]+|(?<=^Dear )[A-Z][a-z]+|(?<=^Hi )[A-Z][a-z]+"%'|'.join(M),t,re.M):
            if not any(m.start()<y and x<m.end() for x,y,*_ in got): got.append((m.start(),m.end(),-1,None))
        if len({t[a:b].lower() for a,b,*_ in got})<len(d['cast'])*.4: bad+=1; continue
        got=[(a,b,-1,None) if re.search(r"(?i)\b(my|your|his|her|our|their) $",t[:a]) and k in('family','job') else (a,b,c,k) for a,b,c,k in got]
        yield dict(t=t,s=merge(t,got),m=[],src='qwen')
    print('left out',bad,file=sys.stderr)
def qhealth(path):
    """Texts in which the open model marked the health details itself."""
    for l in open(path):
        d=json.loads(l); t=d['text']
        if d['end']!='stop' or t.count('[[')!=t.count(']]') or '[[' not in t: continue
        out=''; sp=[]; at=0
        for m in re.finditer(r'\[\[(.+?)\]\]',t,re.S): out+=t[at:m.start()]; sp.append((len(out),len(out)+len(m[1]),K['health'],None)); out+=m[1]; at=m.end()
        t=out+t[at:]
        if '[[' in t or sum(b-a for a,b,*_ in sp)>.6*len(t): continue
        sp=[x for x in sp if x[1]-x[0]<90]
        for k,v in d['cast']:
            for m in re.finditer(r'(?<![\w@])'+re.escape(v)+r'(?!\w)',t,re.I): sp.insert(0,(m.start(),m.end(),0,k))
        def trim(a,b):
            m=re.match(r"(?i)(?:(?:i|he|she|it|they|we|you|who|that|and|but|who|still|just|also|has|have|had|is|am|are|was|were|been|being|having|get|got|gets|takes?|taking|needs?|feels?|feeling|on|with|my|his|her|their|a|an|the|some)(?:['’](?:ve|m|s|re|d|ll))?\s+)+",t[a:b]); return (a+m.end(),b) if m and b-a-m.end()>4 else (a,b)
        sp=[(*trim(x[0],x[1]),*x[2:]) if x[2]==K['health'] else x for x in sp]
        h=[x for x in sp if x[2]==K['health']]; n=[x for x in sp if x[2]==0]
        # a name inside a health detail splits it
        out=list(n)
        for a,b,c,k in h:
            for x,y,*_ in sorted(n):
                if a<y and x<b:
                    if x>a: out.append((a,x,c,k))
                    a=y
            if b>a: out.append((a,b,c,k))
        for m in re.finditer(r"(?<=[a-z,;] )(?!(?:Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day|(?:%s)\b|I['’])[A-Z][a-z]+(?: [A-Z][a-z]+)*|(?:Mr|Mrs|Ms|Miss|Dr)\.? [A-Z][a-z]+|(?<!\w)(?:%s)(?!\w)"%('|'.join(M),'|'.join(FAM+JOB)),t):
            if not any(m.start()<y and x<m.end() for x,y,*_ in out): out.append((m.start(),m.end(),-1,None))
        yield dict(t=t,s=clean(out),m=[],src='qwen')
