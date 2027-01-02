"""write.py <seed> <minutes> <out.jsonl> <at once> : an open model (Qwen3-4B in llama-server on port 8099) writes everyday texts around invented details."""
import json,random,sys,asyncio,aiohttp,time
from cast import *
# Ordinary things, for texts with nobody in them.
ORD='the words mum, dad, chef, coach, house, flat, room, next door and corner used in a general way that is about nobody in particular|dates, deadlines, ages of things and anniversaries of companies, with no birthday|common places in general, such as the shops, a school, the park, a hospital, upstairs, with no particular one meant|prices, sizes, times, room temperatures, page numbers and quantities|short capital abbreviations such as PDF, VAT, ASAP, AGM, MOT, TBC, and single letters such as plan B, vitamin D, section C, size M|tools, recipes, repairs and cleaning|rules, policies and instructions|weather, sport in general and television|words such as will, may, grace, hope, mark, rose, bill, art and frank used as ordinary words|product and software names, and everyday brands'.split('|')
import health
HF='carer handover notes|family group chat with sender names|text messages between two sisters|sick note email to a manager|school medical form notes|care plan|diary entry|letter from a clinic|doctor referral letter|message to a teacher|notes for a house sitter or babysitter|insurance or benefits claim description|hospital discharge summary|counselling notes|sports coach notes about players|occupational health report|recorded phone call summary|online forum post asking for advice|pharmacy note|table of residents separated by |  characters|shift handover in a care home|accident book entry|travel insurance form answers|complaint about a hospital visit'.split('|')
KIND='family group chat with sender names|text messages between two neighbours|flatmates chat, one line per message|voice note typed out|diary entry|carer handover notes|log book with short dated entries|note left for a house sitter|email to a landlord|reply from a letting agent|school newsletter item|sports club message|minutes of a small meeting|complaint letter|doctor referral letter|reminder list|shift rota with remarks|table of contacts separated by commas|table of visits separated by |  characters|witness statement|job reference|invoice from a small trader|delivery instructions|wedding or party plan|funeral plan|babysitter instructions|holiday plan for a group|insurance claim description|bank or utility letter|community notice|eulogy|site diary on a building job|pet care notes|church or mosque bulletin|scholarship application|counselling notes|police-style incident note|speech notes|thank-you letter|to-do list with names|apology email|online review|support ticket|moving house checklist|car share messages|choir or band messages|gossip between colleagues in a chat|recorded phone call summary|kitchen staff messages|hospital visit plan'.split('|')
STYLE=['all in small letters with little punctuation and text-message spelling','plain everyday English','formal','short, clipped notes','warm and chatty','with a few typing mistakes','Indian English','Irish or Scottish everyday English','American everyday English','Nigerian or Kenyan everyday English','English with a few words from another language','tired and hurried']
def job(r):
    hard=['family','initials','unit','described','bday','nick','job','handle']; easy=['full','last','org','street','city','postcode','dob','phone','email','ident','account']
    ks=['first']*r.randint(1,3)+r.sample(hard,r.randint(2,4))+(['described'] if r.random()<.4 else [])+r.sample(easy,r.randint(0,3))
    c=[]; sick=r.random()<.3
    if sick: ks=ks[:3]; c=[('health',v) for v in {health.pick(r) for _ in range(r.randint(2,5))}]
    for k in ks:
        v=GEN[k][1](r).strip()
        if v and v not in [x[1] for x in c]: c.append((k,v))
    what={'first':'person','full':'person','last':'person','nick':'person','family':'a relative, used as their name','job':'used in place of a name for one person','initials':'person, only these letters','handle':'username','org':'business, club or place','street':'address','city':'town','postcode':'postcode','unit':'where someone lives or stays','described':'where someone lives','bday':'a person\'s birthday','dob':'date of birth','phone':'phone','email':'email','ident':'reference','account':'account or card'}
    what['health']='a health detail of one of the people'
    kind=r.choice(HF if sick else KIND); style=r.choice(STYLE); n=r.choice([70,110,150])
    if not sick and r.random()<.25: return dict(prompt=HEAD0+f'Form: {kind}\nStyle: {style}\nLength: about {n} words\nIt must contain {r.choice(ORD)}.',cast=[],kind=kind,style=style)
    return dict(prompt=HEAD+f'Form: {kind}\nStyle: {style}\nLength: about {n} words\nDetails:\n'+'\n'.join(f'- {v} ({what[k]})' for k,v in c),cast=c,kind=kind,style=style)
HEAD='Write one realistic, invented text, the kind people write every day. Use every detail from the list exactly as written, letter for letter, in the middle of natural sentences, some of them twice. Use no other names of people, businesses, streets or towns, and no other birthdays. Add ordinary things too, such as times, dates, prices, food, tools and jobs to do. Reply with the text only.\n'
HEAD0='Write one realistic, invented text, the kind people write every day. It is about nobody in particular: no names of people, no businesses, no addresses. Reply with the text only.\n'
async def main(seed,minutes,out,par):
    r=random.Random(seed); end=time.time()+minutes*60; n=t=0; t0=time.time()
    async with aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=900)) as s:
        async def w():
            nonlocal n,t
            while time.time()<end:
                j=job(r)
                async with s.post('http://127.0.0.1:8099/v1/chat/completions',json=dict(messages=[dict(role='user',content=j['prompt'])],temperature=.9,top_p=.95,max_tokens=300,chat_template_kwargs=dict(enable_thinking=False))) as q: a=await q.json()
                j['text']=a['choices'][0]['message']['content'].strip(); j['end']=a['choices'][0]['finish_reason']; n+=1; t+=a['usage']['completion_tokens']
                with open(out,'a') as f: f.write(json.dumps(j,ensure_ascii=False)+'\n')
        await asyncio.gather(*[w() for _ in range(par)])
    print(n,'texts',t,'tokens',t/(time.time()-t0),'tok/s')
if __name__=="__main__": asyncio.run(main(int(sys.argv[1]),float(sys.argv[2]),sys.argv[3],int(sys.argv[4])))
