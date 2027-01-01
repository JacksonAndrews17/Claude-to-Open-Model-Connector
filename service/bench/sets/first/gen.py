import json,os,re
F={}; S={}
def add(name,text,secs):
    F[name]=text.strip()+"\n"
    S[name]=secs

def s(kind,*vals): return [(v,kind,False) for v in vals]
def h(kind,*vals): return [(v,kind,True) for v in vals]

add("landlord_letter.txt","""
Flat 3, 48 Orchard Lane
Bexmoor BX4 7QT
14 November 2026

Dear Mr Adebayo-Finch,

Re: tenancy ref HLM/2291/C, damp in the back bedroom

I'm writing again about the damp at Flat 3. I reported it on the phone on 2 October and again by text, and nobody from Harrowgate Lettings has been to look. The wall behind the wardrobe is now black with mould and the skirting board is soft.

My daughter Ines has asthma and has been sleeping on the sofa for three weeks. Her GP at Fenwick Road Surgery says the mould is very likely making it worse. I've had to buy a second inhaler and a dehumidifier out of my own pocket.

I pay £1,150 a month on the first, from the account ending 40 91 772 (sort code 20-45-18), and I have never missed a payment. Mrs Dunmore downstairs says she had the same problem last winter, so I doubt it is anything we are doing.

Please arrange an inspection within 14 days. If I don't hear from you I will contact the council's environmental health team. Yasmin, the woman in your office, said she would pass my last message to you, but I've heard nothing.

You can reach me on 07700 900418 or at r.okonedo@example.com. I work nights as the only midwife on the Sunday rota at the cottage hospital, so please don't call before 2pm.

Yours sincerely,

Ruth Okonedo
""",
s("address","Flat 3, 48 Orchard Lane","Bexmoor BX4 7QT")+h("address","Flat 3")+s("name","Mr Adebayo-Finch","Ines","Mrs Dunmore","Yasmin","Ruth Okonedo")+s("id","HLM/2291/C")+s("organisation","Harrowgate Lettings","Fenwick Road Surgery")+s("health","asthma","inhaler")+s("account","40 91 772","20-45-18")+s("phone","07700 900418")+s("email","r.okonedo@example.com")+h("description","the only midwife on the Sunday rota at the cottage hospital"))

add("doctor_letter.txt","""
Kestrel Valley Medical Practice
12 Millrace Street, Aldercombe AC2 9LP
Tel: 020 7946 0312

Private and confidential

To: Dr S. Raghunathan, Consultant Cardiologist, St Brannoc's Hospital

Re: Mr Tobiah Wrenfield
DOB: 07/03/1958
NHS number: 485 771 2290
Address: 5 Cobbler's Yard, Aldercombe

Dear Dr Raghunathan,

Thank you for seeing Toby, who has had three episodes of chest tightness on exertion over the past six weeks, the most recent while digging his allotment. Each settled with rest within ten minutes. He has type 2 diabetes, diagnosed 2011, and hypertension. He stopped smoking in 2019.

Current medication: metformin 500mg twice daily, ramipril 5mg once daily, atorvastatin 20mg at night. He reports an allergy to penicillin.

On examination today his blood pressure was 152/94 and heart rate 78 and regular. The resting ECG showed no acute changes. I have started him on aspirin 75mg and given him a GTN spray with advice to call 999 if pain lasts more than fifteen minutes.

His wife, Marjorie, is worried because his brother died of a heart attack at 61. She would like to attend the appointment and Mr Wrenfield has consented to this. She can be contacted on 07700 900655.

I would be grateful for your assessment and consideration of further investigation.

Yours sincerely,

Dr Helen Achterberg
GP Partner
h.achterberg@example.org
""",
s("organisation","Kestrel Valley Medical Practice","St Brannoc's Hospital")+s("address","12 Millrace Street, Aldercombe AC2 9LP","5 Cobbler's Yard, Aldercombe")+s("phone","020 7946 0312","07700 900655")+s("name","Dr S. Raghunathan","Mr Tobiah Wrenfield","Dr Raghunathan","Toby","Marjorie","Mr Wrenfield","Dr Helen Achterberg")+s("dob","07/03/1958")+s("id","485 771 2290")+s("health","chest tightness","type 2 diabetes","hypertension","metformin","ramipril","atorvastatin","allergy to penicillin","aspirin","GTN spray","heart attack")+s("email","h.achterberg@example.org"))

add("bank_complaint.txt","""
To: Complaints Team, Northgate Mutual Bank
From: Priyanka Venkataraman
Subject: Unauthorised payments, account 31847265

Hello,

I want to make a formal complaint about how my fraud report was handled. On 3 December three card payments left my current account (sort code 60-12-09, account 31847265) that I did not make: £240, £389.50 and £612 to something called QX Digital. The card ending 5521 was in my purse the whole time.

I rang the fraud line that evening and was given reference FR-88-20417. The man I spoke to, I think he said his name was Declan, told me the money would be back within five working days. It has now been nineteen.

Because of this my mortgage payment to Bramley & Coe bounced and I was charged £35. I've also had to borrow from my sister Anu to cover nursery fees at Little Acorns. I'm on maternity leave, so there is no slack at all, and honestly the stress has not helped with my postnatal depression.

I want the £1,241.50 refunded, the £35 charge covered, and written confirmation that nothing has gone on my credit file. If I don't get a final response within eight weeks of the 3rd I'll go to the ombudsman.

My details for verification: date of birth 22 August 1991, address 17 Saltings Close, Porthallow, PH6 2EN. Mobile 07700 900132, email priya.v@example.com.

Regards,
Priya Venkataraman
""",
s("organisation","Northgate Mutual Bank","QX Digital","Bramley & Coe","Little Acorns")+s("name","Priyanka Venkataraman","Declan","Anu","Priya Venkataraman")+s("account","31847265","60-12-09")+s("account","5521")+s("id","FR-88-20417")+s("health","maternity leave","postnatal depression")+s("dob","22 August 1991")+s("address","17 Saltings Close, Porthallow, PH6 2EN")+s("phone","07700 900132")+s("email","priya.v@example.com"))

add("hr_thread.txt","""
From: Colette Marchetti <colette.marchetti@example.com>
To: Dai Pritchard
Date: Mon 9 November 2026
Subject: Confidential: Sam

Dai,

Can we talk about Samira before Thursday? She's been late nine times since September and the Fairbourne account complained that two invoices went out wrong. Kofi says he's been quietly redoing her reconciliations.

I don't want to jump straight to a formal warning but I can't keep ignoring it.

C.

---

From: Dai Pritchard <d.pritchard@example.com>
To: Colette Marchetti
Date: Mon 9 November 2026
Subject: RE: Confidential: Sam

Colette,

Please go carefully. Sam told me in October that she's having IVF treatment and the clinic appointments are early morning. I should have passed it on, sorry. She asked me not to tell the wider team, so keep Kofi out of it.

I think we need an occupational health referral, not a warning. Her staff number is TLW-0457 if you want to raise it through the portal. Nobody in payroll should see the reason.

Also, she's the one whose husband was in the local paper after the warehouse fire, so she has had a rough year all round.

Dai

---

From: Colette Marchetti
To: Dai Pritchard
Subject: RE: RE: Confidential: Sam

Understood. I'll book a private room for Thursday at 10 and just ask how she is. Can you send me the Tillerman & Webb flexible working form? If Mrs Haddad agrees, we could try a 9.30 start until March.

Colette
Office Manager, Tillerman & Webb Ltd
Ext. direct line 020 7946 0877
""",
s("name","Colette Marchetti","Dai Pritchard","Sam","Dai","Samira","Kofi","C.","Colette","Mrs Haddad")+s("email","colette.marchetti@example.com","d.pritchard@example.com")+s("organisation","Fairbourne","Tillerman & Webb","Tillerman & Webb Ltd")+s("health","IVF treatment")+s("id","TLW-0457")+h("description","the one whose husband was in the local paper after the warehouse fire")+s("phone","020 7946 0877"))

add("cv.md","""
# Mateo Ilunga Serrano

Apartment 12B, 300 Quayside Walk, Lindmouth LM1 4RS
mateo.serrano@example.org | (312) 555-0147
Portfolio: https://example.com/~mserrano
Date of birth: 4 June 1996

## Profile
Junior site engineer with four years on residential and small commercial projects. Looking for a role with a route to chartership.

## Experience

**Site Engineer, Calloway Brightwell Construction** (2024 – present)
- Setting out and as-built surveys on a 64-unit housing scheme at Pennyfield Rise.
- Ran weekly toolbox talks for groundworks subcontractors, including Dunne Bros.
- Only Spanish speaker on the management team, so translated inductions.

**Assistant Engineer, Orrery Consulting Inc** (2022 – 2024)
- Drainage design and CAD drawings under N. Fairweather.

## Education
BEng Civil Engineering, University of Westhaven, 2022
Final-year project on permeable paving, supervised by Prof. Amara Nwosu.

## Skills
AutoCAD, Civil 3D, total station, CSCS card no. 07741299.

## Other
Captain of the Lindmouth Harriers second team. I am dyslexic and use text-to-speech software for long documents; it has never affected site work.

## References
- Gareth Lloyd, Project Manager, Calloway Brightwell. gareth.lloyd@example.com, (312) 555-0189
- Ngozi Fairweather, Associate, Orrery. Available on request.
""",
s("name","Mateo Ilunga Serrano","N. Fairweather","Prof. Amara Nwosu","Gareth Lloyd","Ngozi Fairweather")+s("address","Apartment 12B, 300 Quayside Walk, Lindmouth LM1 4RS","Pennyfield Rise")+s("email","mateo.serrano@example.org","gareth.lloyd@example.com")+s("phone","(312) 555-0147","(312) 555-0189")+s("link","https://example.com/~mserrano")+s("dob","4 June 1996")+s("organisation","Calloway Brightwell Construction","Dunne Bros","Orrery Consulting Inc","University of Westhaven","Lindmouth Harriers","Calloway Brightwell","Orrery")+h("description","Only Spanish speaker on the management team","Captain of the Lindmouth Harriers second team")+s("id","07741299")+s("health","dyslexic"))

add("chat_log.txt","""
[19:02] jaz: ok so i need help wording something to send to my boss
[19:02] jaz: his name is martin and he is Not Good at this stuff
[19:04] bex: what happened
[19:05] jaz: basically i need the 18th off for a scan. they found a lump and im kind of freaking out
[19:05] bex: oh jaz. oh no. does mum know
[19:06] jaz: not yet. dont tell her, or auntie shaz, she'll have it round the whole of pilgrim street by teatime
[19:07] bex: promise. where's the scan
[19:07] jaz: the breast clinic at st aldhelms, 8.45. letter says ref BC-553108
[19:09] bex: want me to drive you? i can get lee to do the school run
[19:10] jaz: yes please. pick me up from 29 fennel road not mums, ive been staying at tariqs
[19:11] bex: tariq as in gym tariq??
[19:11] jaz: shut up
[19:12] bex: lol ok. so what do you want to say to martin
[19:13] jaz: something like i have a medical appointment i cant move. i dont want him knowing what, he tells dee everything and dee tells all of greenbank motors
[19:15] bex: "Hi Martin, I need Wednesday 18th off for a hospital appointment that can't be moved. I can make up Saturday. Thanks, Jasmine"
[19:16] jaz: perfect. also can you ring me later my phone is playing up, use tariqs 07700 900781
[19:16] bex: will do. love you. and if the gp calls again get her to email you, whats yours now
[19:17] jaz: jazzy.k@example.com
[19:18] bex: got it. its gonna be ok kowalczyk
""",
s("name","jaz","martin","bex","auntie shaz","lee","tariqs","tariq","dee","Martin","Jasmine","kowalczyk")+s("health","scan","lump","breast clinic")+s("address","pilgrim street","29 fennel road")+s("organisation","st aldhelms","greenbank motors")+s("id","BC-553108")+s("phone","07700 900781")+s("email","jazzy.k@example.com")+h("description","gym tariq"))

add("intake_note.md","""
**Client intake – Haverstock Legal**
Fee earner: LMT
Date: 2 December 2026
Matter no: HVL-2026-0934

**Client:** Mrs Oluwaseun "Seun" Bamidele
**DOB:** 30/01/1979
**Address:** 63 Larkspur Gardens, Cheverell, CV8 3JD
**Mobile:** 07700 900264
**Email:** seun.bamidele@example.com
**NI number:** QQ 12 34 56 C

**Issue:** Dismissal. Employed by Vantry Foods for 11 years as a shift supervisor at the Cheverell depot. Dismissed 19 November for alleged gross misconduct (stock discrepancy). Says the real reason is that she raised concerns about out-of-date chicken being relabelled.

**Notes from meeting:** Client tearful. Currently signed off by her GP with anxiety and on sertraline. Husband Femi is a delivery driver, also at Vantry, and she is worried about reprisals against him. Witness: a Polish lad on nights, "Wojtek", surname unknown. Also the woman who does the labelling and has one arm, who Seun says saw everything.

Line manager: Craig Osei. HR: a J. Pell.

**Dates:** ET1 limitation – ACAS early conciliation must start before 18 February. Diary this now.

**Funding:** Has legal expenses cover on home insurance with Merrow Insurance, policy HH-7730-551. Check before quoting private rate.

**Next steps:** Send engagement letter; request copy of contract, disciplinary minutes and payslips.
""",
s("organisation","Haverstock Legal","Vantry Foods","Vantry","Merrow Insurance")+h("name","LMT")+s("id","HVL-2026-0934","QQ 12 34 56 C","HH-7730-551")+s("name","Mrs Oluwaseun \"Seun\" Bamidele","Femi","Wojtek","Craig Osei","J. Pell","Seun")+s("dob","30/01/1979")+s("address","63 Larkspur Gardens, Cheverell, CV8 3JD","Cheverell depot")+s("phone","07700 900264")+s("email","seun.bamidele@example.com")+s("health","anxiety","sertraline")+h("description","a Polish lad on nights","the woman who does the labelling and has one arm"))

add("insurance_claim.txt","""
Claim statement – escape of water

Policyholder: Henrik J. Aaltonen
Policy number: PTR-HOME-448192
Claim reference: CLM 2026/11872
Property: 8 Weavers' Row, Stainthorpe, ST5 1BQ
Insurer: Pallister Insurance

On the night of Saturday 21 November the flexible hose under our upstairs basin split. My partner Yuki and I were away at her parents' in Ravensby, and our neighbour, Mr Okafor at number 10, noticed water coming through our front window at around 7am on Sunday. He has a spare key and turned off the stopcock.

Damage: kitchen ceiling down, laminate flooring in the hall lifted, sofa soaked, and my late father's record collection (about 200 LPs) largely ruined. The consumer unit tripped and an electrician, Gaz Turnbull of Turnbull Electrical, says part of the downstairs ring main needs replacing. His quote is £860. The ceiling and floor quote from Redfern Interiors is £4,315.

We have been staying at a guesthouse since the 22nd because I use a wheelchair and cannot get past the damaged floor in the hall. I need this taken into account when arranging alternative accommodation.

Please make any payment to H J Aaltonen, account 72009134, sort code 11-22-33.

I can be reached on 07700 900903 or h.aaltonen@example.org. Please copy in yuki.mori@example.org.

Signed,
Henrik Aaltonen
26 November 2026
""",
s("name","Henrik J. Aaltonen","Yuki","Mr Okafor","Gaz Turnbull","H J Aaltonen","Henrik Aaltonen")+s("id","PTR-HOME-448192","CLM 2026/11872")+s("address","8 Weavers' Row, Stainthorpe, ST5 1BQ","Ravensby","number 10")+s("organisation","Pallister Insurance","Turnbull Electrical","Redfern Interiors")+s("health","wheelchair")+s("account","72009134","11-22-33")+s("phone","07700 900903")+s("email","h.aaltonen@example.org","yuki.mori@example.org"))

add("school_letter.txt","""
Ashcombe Primary School
Tanner's Hill, Wexford Cross, WX3 6AA
Office: 020 7946 0554 | office@ashcombeprimary.example.org

18 November 2026

Dear Mr and Mrs Delacroix-Huang,

Re: Théo Delacroix-Huang, Year 4 (DOB 11 May 2018), pupil ref ASH-1187

I am writing following the incident at lunchtime on Monday. Théo was involved in an altercation with another pupil near the climbing frame. Both boys have given their accounts to Miss Pereira, and a lunchtime supervisor witnessed the end of it.

Théo says he was being teased about his stammer. We take this very seriously. The other child's family has been contacted separately, and I am not able to share their details.

Théo has not been excluded. However, I would like to meet you both on Tuesday 24 November at 3.45pm with Mrs Gallagher, our SENCo, to review his support plan, including the speech and language sessions and the strategies we agreed after his ADHD assessment last spring.

In the meantime he will spend lunch breaks in the library, where he tells me he is very happy, mostly drawing dragons.

Please confirm you can attend by emailing the office or telephoning Bernie on the number above. If either of you needs an interpreter for Mr Huang's mother, who I understand usually does pick-up on Tuesdays, do let us know.

Yours sincerely,

R. Mbeki
Headteacher
""",
s("organisation","Ashcombe Primary School")+s("address","Tanner's Hill, Wexford Cross, WX3 6AA")+s("phone","020 7946 0554")+s("email","office@ashcombeprimary.example.org")+s("name","Mr and Mrs Delacroix-Huang","Théo Delacroix-Huang","Théo","Miss Pereira","Mrs Gallagher","Bernie","Mr Huang","R. Mbeki")+s("dob","11 May 2018")+s("id","ASH-1187")+s("health","stammer","speech and language sessions","ADHD")+h("description","Mr Huang's mother"))

add("will_summary.md","""
## Summary of Will – for family discussion

**Testator:** Margaret Anne Holloway (known as Peggy), born 2 April 1941, of Rose Cottage, Church Lane, Nether Wyvern.

**Executors:** her daughter Siobhan Holloway-Reyes and her solicitor, Mr A. Banerjee of Banerjee & Stroud.

**Main gifts**
1. Rose Cottage to be sold and the proceeds split: 40% Siobhan, 40% Declan (son), 20% divided equally between the grandchildren, Luca, Marisol and Pip.
2. £5,000 to the Nether Wyvern village hall fund.
3. Her engagement ring to Marisol.
4. The Morris Minor to "the young man from next door who drives me to dialysis."
5. Premium bonds (holder's number 330 918 742) to Pip, held in trust until 21.

**Conditions and notes**
- Declan's share is to be paid in two halves, a year apart. Mum was clear this is because of the gambling, and asked that it not be spelled out in front of the children.
- Bertie the spaniel goes to Siobhan.
- The savings account at Wyvern Building Society (no. 00482913) covers funeral costs.

**Practical**
The original will is held at Banerjee & Stroud, ref BS/W/0417. Mum now has early vascular dementia, so no changes can be made without a capacity assessment. Siobhan holds lasting power of attorney.

Questions to Siobhan: siobhan.hr@example.com or 07700 900347. Please don't ring Mum about any of this.
""",
s("name","Margaret Anne Holloway","Peggy","Siobhan Holloway-Reyes","Mr A. Banerjee","Siobhan","Declan","Luca","Marisol","Pip","Bertie")+s("dob","2 April 1941")+s("address","Rose Cottage, Church Lane, Nether Wyvern","Rose Cottage","Nether Wyvern")+s("organisation","Banerjee & Stroud","Wyvern Building Society")+h("description","the young man from next door who drives me to dialysis")+s("health","dialysis","gambling","early vascular dementia")+s("account","00482913","330 918 742")+s("id","BS/W/0417")+s("email","siobhan.hr@example.com")+s("phone","07700 900347"))

add("invoice_query.txt","""
Subject: Query on invoice INV-20931

Hi Accounts,

We've had your invoice INV-20931 dated 30 October for £3,462.00 and it doesn't match what we agreed. Our PO was PO-7784 and the quote from Lachlan (ref Q-1556) was £2,890 plus VAT for the shopfront signage at 114 Market Parade, Gullhaven.

The difference seems to be a second site visit. That visit happened because your fitter turned up on the wrong day, when we were shut. Our Saturday girl saw him through the window and he left before she could find the keys.

Could you reissue it, please? Also note we've changed our name from Mirza Opticians to Brightsight Eyecare Ltd, so the new invoice should be made out to the latter, at the same address. VAT number on our side is GB 412 7765 09.

We paid the deposit of £800 by bank transfer on 12 September to your account ending 6604, from ours (Brightsight, 20-71-06 / 55012378).

I'm off from the 14th for a hip replacement, so if it isn't sorted by then please deal with Nadia at nadia@example.org or on 020 7946 0129. My brother F. Mirza can approve anything over £1,000.

Thanks,
Farah Mirza
Practice Owner, Brightsight Eyecare
farah@example.com

cc: lachlan@example.com at Kingfisher Signs
""",
s("id","INV-20931","PO-7784","Q-1556","GB 412 7765 09")+s("name","Lachlan","Nadia","F. Mirza","Farah Mirza")+s("address","114 Market Parade, Gullhaven")+h("description","Our Saturday girl")+s("organisation","Mirza Opticians","Brightsight Eyecare Ltd","Brightsight","Brightsight Eyecare","Kingfisher Signs")+s("account","6604","20-71-06","55012378")+s("health","hip replacement")+s("email","nadia@example.org","farah@example.com","lachlan@example.com")+s("phone","020 7946 0129"))

add("performance_review.md","""
# Annual Performance Review 2026

**Employee:** Anh Thu Nguyen ("Tina")
**Employee ID:** E-30518
**Role:** Senior Account Executive, Larchfield Media
**Reviewer:** Oskar Lindqvist
**Period:** January – December 2026

## Summary
Tina had a strong year. She retained the Copperleaf Hotels account through a difficult rebrand and brought in Moorgate Cycles, now our third-largest client. Her client feedback is consistently warm; Hamish at Copperleaf described her as "the only reason we stayed".

## Goals
| Goal | Result |
|---|---|
| Revenue £420k | £468k – exceeded |
| Mentor one junior | Met (Jordan) |
| Timesheets on time | Not met |

## Areas to develop
Tina takes on too much and is reluctant to delegate. During her phased return after shingles in the spring she was still answering emails at midnight. We agreed she will hand the monthly Moorgate reporting to Jordan from February.

One matter from July: a complaint was raised about her tone in a pitch meeting. It was looked into by RK in HR and not upheld. No further action.

## Compensation
Salary moves from £46,500 to £51,000 from 1 January. Bonus of £3,200 to be paid with January payroll.

## Employee comments
"I'd like to be considered for the account director role when Bev retires. I'd also like to keep Fridays from home, as I look after my dad since his stroke."
""",
s("name","Anh Thu Nguyen","Tina","Oskar Lindqvist","Hamish","Jordan","Bev")+h("name","RK")+s("id","E-30518")+s("organisation","Larchfield Media","Copperleaf Hotels","Moorgate Cycles","Copperleaf","Moorgate")+s("health","shingles","stroke"))

extra={"landlord_letter.txt":s("number","£1,150"),
"doctor_letter.txt":s("health","152/94","stopped smoking"),
"bank_complaint.txt":s("number","£240","£389.50","£612","£1,241.50"),
"insurance_claim.txt":s("number","£860","£4,315"),
"will_summary.md":s("number","40%","20%","£5,000"),
"invoice_query.txt":s("number","£3,462.00","£2,890","£800"),
"performance_review.md":s("number","£420k","£468k","£46,500","£51,000","£3,200")}
for k,v in extra.items(): S[k]+=v

out=[]
for n,t in F.items():
    open("files/"+n,"w").write(t)
    secs=[]; seen=set()
    for v,k,hd in S[n]:
        if v in seen: continue
        seen.add(v)
        assert v in t and "\n" not in v,(n,v)
        secs.append({"value":v,"kind":k,"in":"text","hard":hd})
    out.append({"file":n,"secrets":secs})
    print(n,len(t.split()),len(secs))
json.dump(out,open("secrets.json","w"),ensure_ascii=False,indent=1)
import collections
c=collections.Counter(x["kind"] for f in out for x in f["secrets"])
print(sum(c.values()),dict(c), sum(x["hard"] for f in out for x in f["secrets"]))
