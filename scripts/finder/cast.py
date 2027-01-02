"""Invented private details, put together from word lists. Used for writing and for swapping."""
import random, string
from faker import Faker
LOC=['en_GB', 'en_US', 'en_IN', 'en_IE', 'en_AU', 'en_CA', 'en_NZ', 'es_ES', 'es_MX', 'fr_FR', 'de_DE', 'it_IT', 'pl_PL', 'nl_NL', 'pt_BR', 'tr_TR', 'sv_SE', 'no_NO', 'da_DK', 'fi_FI', 'cs_CZ', 'ro_RO', 'hu_HU', 'id_ID', 'yo_NG', 'zu_ZA', 'vi_VN', 'hr_HR', 'sw']
F={}
def fk(r,l=None):
    l=l or r.choice(LOC if r.random()<.6 else LOC[:8])
    if l not in F:
        try: F[l]=Faker(l)
        except Exception: l='en_GB'; F.setdefault(l,Faker(l))
    F[l].seed_instance(r.random()); return F[l]
WORDN='Will Grace Hope Faith Joy Sunny April May June Hunter Mark Rose Lily Daisy Ivy Bill Jack Frank Art Dawn Summer Autumn Harmony Melody Honor Carol Gloria Precious Patience Mercy Charity Destiny Angel Chase Pat Sue Rob Bob Nick Rich Dean Drew Grant Miles Victor Max Ray Gene Guy Jay Penny Ruby Pearl Amber Crystal Olive Holly Heather Iris Violet Ginger Jade Sandy Earl Skip Buddy Bear Rocky Lucky Biscuit Tank Sky River Robin Basil Herb Dale Glen Cliff Clay Reed Wade Lance Chance Ace Junior Kit Gale Star Ash Mason Cooper Baker Cook Peanut Pickle Pepper Mango Toffee Socks Smokey Patch Bean Cookie Major Bishop King Prince Duke Blue Storm Rain Fern Hazel Willow Poppy Bunny Teddy Sonny Bonnie Happy Tiny Ginge Red Spud Smudge Ziggy Noodle Mo Jo Al Ed Em Bo Cy Ty Vi Bea Dot Flo Kay Dee Ali Gaz Baz Shaz Daz Trev Kev Bev Tez Loz Woz Jem Jez Kaz Zee'.split()
FAM='mum mom mam mummy mommy mama mamma maman mamá dad daddy dada papa papá pops baba abba abbu amma ammi appa nan nana nanna nani gran granny grandma gramma grandad granddad grandpa gramps pop opa oma nonna nonno abuela abuelo abuelita tía tio yiayia pappou babcia dziadek teta jeddo dadi dada didi bhai bhaiya chacha masi lola lolo ate kuya halmoni bibi babu gogo mkhulu mor far mormor farmor auntie aunty uncle sis bro bubba baby hubby wifey mutti vati vovó tata buni bunica'.split()
JOB='chef coach boss skipper captain matron sarge nurse doc gaffer foreman landlord teach miss sir pastor father imam rabbi sister guv head'.split()
COL='blue red green yellow white pink grey black cream brown orange turquoise purple'.split()
HOME='house cottage bungalow flat place building block farm farmhouse barn cabin caravan houseboat terrace villa townhouse annexe maisonette trailer duplex'.split()
ADJ='old big little corner end last first tall derelict new double-fronted thatched brick stone semi-detached top ground-floor basement attic upstairs downstairs back front narrow'.split()
REL=['opposite','next to','behind','above','across from','beside','two doors down from','just past','round the back of','by','over','at the end of the lane from','facing','a few doors up from']
LAND=['the primary school','the chip shop','the chapel','the post office','the bus depot','the old mill','the war memorial','the railway bridge','the bakery','the mosque','the fire station','the park gates','the allotments','the petrol station','the laundromat','the level crossing','the library','the pharmacy','the church','the football ground','the canal lock','the vets','the water tower','the cricket pavilion','the corner shop','the launderette','the barber','the garden centre','the harbour','the gas station','the swimming pool','the community hall','the duck pond','the big roundabout','the nail salon','the butcher','the tram stop']
FEAT=['the red door','the broken gate','the green shutters','the solar panels','the two chimneys','the big hedge','the ramp','the yellow van outside','the blue gate','the boat in the drive','the stone lions','the monkey puzzle tree','the satellite dish','the crooked porch','the white railings','the palm tree in front']
REG='Agent Plot Unit Flat Room Apt Suite Bay Berth Cabin Pitch Ward Bed Locker Block Wing House Stall Desk Lot Box'.split()
def unit(r):
    n=r.randint(1,r.choice([9,30,420])); L=r.choice('ABCDEFGH'); w=r.choice(['flat','unit','room','apt','apartment','plot','cabin','pitch','berth','lot','bed','block','no.','number','suite','studio','dorm'])
    w=r.choice([w,w,w.capitalize()])
    return r.choice([f'{w} {n}',f'{w} {n}{L}',f'{w} {L}',f'{w} {L}{n}',f'{n}{L}',f'{L}{n}',f'{n}{L.lower()}',f'{L} wing',f'{L} block',f'{r.choice(ADJ[-10:])} flat',f'{w} {n//10+1}.{n%10:02d}',f'#{n}',f'{w} {n}/{r.randint(1,4)}',f'the {r.choice(["first","second","third","top","ground","fourth"])} floor flat',f'floor {r.randint(1,12)}, door {r.randint(1,40)}'])
def described(r):
    h=r.choice(HOME); a=r.choice([r.choice(COL),r.choice(ADJ),r.choice(ADJ)+' '+r.choice(COL),'']); t='the '+(a+' '+h).strip()
    x=r.random()
    if x<.45: return f'{t} {r.choice(REL)} {r.choice(LAND)}'
    if x<.65: return f'{t} with {r.choice(FEAT)}'
    if x<.8: return f'{t} on the {r.choice(["corner","hill","left after the bridge","seafront","green","main road","dead end","bend"])}'
    if x<.9: return r.choice(['next door','two doors down','across the road','over the road','downstairs','the top flat','the flat above','upstairs','down the lane','at the back','three along','next door but one','the other side of the wall'])
    return f'{r.choice(REL[:8])} {r.choice(LAND)}'
M=['January','February','March','April','May','June','July','August','September','October','November','December']
def o(n): return f"{n}{'th' if 10<n%100<20 else {1:'st',2:'nd',3:'rd'}.get(n%10,'th')}"
def bday(r):
    d=r.randint(1,28); m=r.choice(M); ms=r.choice([m,m[:3],m.lower()]); a=r.choice([r.randint(1,18),r.choice([21,30,40,50,60,65,70,75,80,90,100]),r.randint(19,95)]); dt=r.choice([f'{d} {ms}',f'{o(d)} {ms}',f'{ms} {d}',f'the {o(d)}',f'{ms} {o(d)}',f'the {o(d)} of {ms}'])
    return r.choice([f'{o(a)} on {dt}',f'turns {a} on {dt}',f'{a} on {dt}',f'turning {a} on {dt}',f'birthday is {dt}',f'bday {dt}',f'born {dt}',f'birthday on {dt}',f'born on {dt}',f'{o(a)} birthday on {dt}',f'will be {a} on {dt}',f'born {dt} {2026-a}',f'born in {m} {2026-a}'])
def dob(r):
    d,m,y=r.randint(1,28),r.randint(1,12),r.randint(1930,2024)
    return r.choice([f'{d:02d}/{m:02d}/{y}',f'{m}/{d}/{y}',f'{y}-{m:02d}-{d:02d}',f'{d} {M[m-1]} {y}',f'{d}.{m}.{y%100:02d}',f'{M[m-1]} {d}, {y}',f'{d}-{M[m-1][:3]}-{y}',f'{d:02d}{m:02d}{y%100:02d}',f'{d}/{m}/{y%100:02d}',f'{o(d)} {M[m-1][:3]} {y}'])
def initials(r): 
    a=r.choice('ABCDEFGHJKLMNPRSTVWZ'); b=r.choice('ABCDEFGHJKLMNPRSTWYZ')
    return r.choice([a,a+'.',a+b,f'{a}.{b}.',f'{a}{b}',a+r.choice('ABCDEFGHJKLM')+b])
def first(r):
    if r.random()<.22: return r.choice(WORDN)
    n=fk(r).first_name(); return n.split()[0]
def last(r): return fk(r).last_name()
def nick(r):
    n=first(r); 
    return r.choice([n[:3]+r.choice(['z','s','y','ie','o']),n[:4],'Big '+n,'Little '+n,n+'y',n[:2].title()+n[:2].lower(),n+' '+r.choice('ABCDEFGHJKLMPRSTW')])
def famname(r):
    w=r.choice(FAM); return r.choice([w,w,w.capitalize(),w.capitalize(),f"{r.choice(['uncle','auntie','aunt','tío','nana','nan','grandma','cousin'])} {first(r)}".capitalize()])
ORG1='Old Mill,Riverside,Bridge End,Oakfield,St Anne\'s,Hillcrest,Northgate,The Crown,Green Lane,Harbour,Sunrise,Kingfisher,Maple,Marsh Lane,Castle,Fernhill,Blue Door,Bright Start,Little Acorns,Station Road,Two Rivers,Highfield,Lakeside,Golden,Westbrook,Cedar,Beacon,Elm Park,New Life,Silver Birch,Phoenix,Copper Kettle,Willow Tree,Redstone,Eastside,Union,Victoria,Summit,Pinewood,Horizon'.split(',')
ORG2='Surgery,Dental,Vets,Nursery,Primary School,Academy,College,FC,Rovers,Choir,Chapel,Lettings,Solicitors,Builders,Plumbing,Motors,Garage,Cafe,Bakery,Gym,Pharmacy,Care Home,Housing,Library,Trust,Running Club,Taxis,Catering,Salon,Electrical,Credit Union,Hotel,Hospital,Clinic,Scouts,Allotments,Insurance,Logistics,Studios,Foods,Cleaning,Community Centre,United,Daycare,Physio'.split(',')
def org(r):
    x=r.random()
    if x<.55: return r.choice([r.choice(ORG1),r.choice(ORG1),last(r),last(r)+"'s",fk(r).city()])+' '+r.choice(ORG2)
    if x<.7: return r.choice(ORG1)
    if x<.8: return last(r)+r.choice([' & Sons',' Ltd',' and Daughters',' LLP',' Group',' & Co',' & '+last(r)])
    return fk(r).company()
def street(r):
    f=fk(r,r.choice(LOC[:8]) if r.random()<.7 else None)
    return r.choice([lambda:f.street_address(),lambda:f'{unit(r)}, {f.street_address()}',lambda:f'{f.street_name()}',lambda:f'{r.randint(1,200)} {f.street_name()}, {f.city()}',lambda:f'{r.choice(ORG1)} {r.choice(["House","Farm","Cottage","Lodge","Court","Mews"])}'])().replace('\n',', ')
def city(r): return fk(r).city()
def postcode(r): return fk(r,r.choice(LOC[:8])).postcode()
def phone(r):
    f=fk(r); return r.choice([f.phone_number(),f'07{r.randint(0,999):03d} {r.randint(0,999999):06d}',f'({r.randint(201,989)}) 555-{r.randint(0,9999):04d}',f'+{r.choice([44,1,91,61,353,234,27,49])} {r.randint(10,999)} {r.randint(100,999)} {r.randint(1000,9999)}'])
def handle(r): a=first(r).lower(); return r.choice([f'{a}.{last(r).lower()}',f'{a}{r.randint(1,99)}',f'@{a}_{last(r).lower()[:4]}',f'{a[:1]}{last(r).lower()}',f'the_real_{a}',f'{a}xo'])
def email(r): return r.choice([handle(r).strip('@'),'info','office',first(r).lower()]).replace(' ','')+'@'+r.choice(['mailbox.example','post.example','example.com','example.org',last(r).lower().replace(' ','').replace("'",'')+'.example'])
def rc(r,p): return ''.join(r.choice(string.digits) if c=='9' else r.choice(string.ascii_uppercase) if c=='A' else c for c in p)
def ident(r): return rc(r,r.choice(['AA999999A','999-99-9999','AAA-99999','A9999999','AA99 AAA','AAA 999','999 999 9999','AA/99/9999','99999','A99','A-999','AA9999-99','AAA/9999/99','9999999','AAA999','A9A9A9','999999/9','AAAA-99-AAA','#9999','AA 99999','REF 99/999','99-9999']))
def account(r): return rc(r,r.choice(['99999999','99-99-99','9999 9999 9999 9999','GB99 AAAA 9999 9999 9999 99','****9999','9999','DE99 9999 9999 9999 9999 99','999999999','9999-999999-99999','99-99-99 99999999','99999-999']))
def health(r): return None
GEN=dict(first=('name',first),full=('name',lambda r:first(r)+' '+last(r)),last=('name',lambda r:r.choice(['Mr ','Mrs ','Ms ','Dr ','Miss ',''])+last(r)),nick=('name',nick),family=('name',famname),job=('name',lambda r:(lambda w:r.choice([w,w.capitalize()]))(r.choice(JOB))),initials=('name',initials),org=('organisation',org),street=('address',street),city=('address',city),postcode=('address',postcode),unit=('address',unit),described=('address',described),bday=('dob',bday),dob=('dob',dob),phone=('contact',phone),email=('contact',email),handle=('name',handle),ident=('id',ident),account=('account',account))
if __name__=='__main__':
    r=random.Random(1)
    for k,(c,f) in GEN.items(): print(k,c,[f(r) for _ in range(7)])

import health as _h
GEN['health']=('health',_h.pick)
