"""write_health.py seed minutes out at-once : texts in which the open model marks the health details itself, so they come in everyday words and not from a list"""
import json,random,sys,asyncio,aiohttp,time
from cast import *
from write import HF,STYLE
import health
HF=[k for k in HF if k.strip()==k and not k.endswith('separated by')]
WHO='a grandparent living alone|two children at a nursery|a worker coming back after sick leave|a teenager and school|a new baby and a tired parent|a neighbour everyone helps|an athlete before a match|someone in a care home|a couple planning a trip|a colleague covering shifts|a pet owner who had an accident|a student asking for more time|a patient going home|a person applying for support|a man who will not see a doctor|a choir singer losing their voice|a driver renewing a licence|somebody after an operation|a friend going through a hard time|a family meal with special diets'.split('|')
def job(r):
    c=[('first',GEN['first'][1](r)) for _ in range(r.randint(1,2))]; hint=[health.pick(r) for _ in range(r.randint(0,2))]; kind=r.choice(HF); style=r.choice(STYLE); n=r.choice([70,110,150])
    p=f"""Write one realistic, invented text, the kind people write every day.
Form: {kind}
Style: {style}
About: {r.choice(WHO)}
Length: about {n} words
People: {' and '.join(v for _,v in c)}{'. It also mentions '+' and '.join(hint) if hint else ''}
At least half of the text is about ordinary things that are not about health, such as {r.choice(ORDIN)}, {r.choice(ORDIN)} and {r.choice(ORDIN)}. In between, it says three to six things about somebody's health, in the words people really use, and each in its own way.
Put only the words for the health detail itself between [[ and ]]. Examples from other texts:
{chr(10).join(r.sample(EX,3))}
Don't mark ordinary food, work, travel, feelings about plans, or names, and don't reuse the examples. Reply with the text only."""
    return dict(prompt=p,cast=c,kind=kind,style=style)
EX='Dropped Sam at football, then back for the plumber. He still has [[that rash behind his knees]] so no swimming till Friday.|Rang about the boiler. Mum has been [[off her food]] and [[they upped her water tablets]], otherwise fine. Bring milk.|The bus was late again. Lifting is out for now, [[my shoulder went]] in June and I [[had the keyhole op]].|Table for six at eight, no nuts anywhere near Leo please, [[he swells up]]. Cake is in the boot.|I missed the meeting because of [[one of my heads]]. Slides are in the shared folder.|She signed the lease on Monday. [[Her sugars were 14 this morning]], the nurse is coming at ten.|Dad drove the whole way. [[He gets muddled in the evenings]] so we stopped early and had chips.|Order more printer paper. Priya is back part time, [[the chemo finished]] last week.'.split('|')
ORDIN='the weather|a late bus|a broken boiler|shopping and prices|a football match|homework|a birthday cake|a parking ticket|the garden|a work rota|a dinner that went wrong|a delivery|a film|paint colours|a noisy neighbour|keys and doors|a train ticket|the cat|a meeting|money owed|a phone that will not charge|the school gate|rubbish day|a recipe'.split('|')
async def main(seed,minutes,out,par):
    r=random.Random(seed); end=time.time()+minutes*60
    async with aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=900)) as s:
        async def w():
            while time.time()<end:
                j=job(r)
                async with s.post('http://127.0.0.1:8099/v1/chat/completions',json=dict(messages=[dict(role='user',content=j['prompt'])],temperature=.9,top_p=.95,max_tokens=330,chat_template_kwargs=dict(enable_thinking=False))) as q: a=await q.json()
                j['text']=a['choices'][0]['message']['content'].strip(); j['end']=a['choices'][0]['finish_reason']
                with open(out,'a') as f: f.write(json.dumps(j,ensure_ascii=False)+'\n')
        await asyncio.gather(*[w() for _ in range(par)])
if __name__=='__main__': asyncio.run(main(int(sys.argv[1]),float(sys.argv[2]),sys.argv[3],int(sys.argv[4])))
