# Generates deal-flow.svg (hero of W2). Render: see plan.md
from html import escape as e
stages=[
 ("New Enquiry",["Call within","the hour: budget,","zone, timing"],["Arrives from a","portal, the website","or a booking,","linked to the","property"]),
 ("Viewing",["Book the visit,","send the sheet,","log feedback"],["Won't move on","until the deal","type is set"]),
 ("Offer / Application",["Offer and","financing, or","tenant application"],["Commission,","VAT 23%,","effort rate"]),
 ("Verification",["Open the","checklist, tick","the 20 checks"],["Shows progress","as a percentage"]),
 ("Negotiation",["Agree price,","dates and","conditions"],["—"]),
 ("Contract Signed",["CPCV or lease","signed, deposit","received"],["Blocked below","100%. Property","becomes Reserved"]),
 ("Closed Won",["Deed signed or","keys handed;","invoice"],["Property becomes","Sold or Rented"]),
]
LINES={"Offer / Application":["Offer /","Application"],"Contract Signed":["Contract","Signed"]}
X0,W,G=60,196,18
o=['''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 900" width="1600" height="900" font-family="Helvetica Neue, Arial, sans-serif">
<defs><style>
.zone{font-size:16px;font-weight:700;letter-spacing:2px;fill:#8a7f76}
.s{font-size:17px;fill:#2a2522}
.dim{font-size:17px;fill:#8a7f76}
.st{font-size:18px;font-weight:700;fill:#ffffff}
.n{font-size:13px;font-weight:700;letter-spacing:1.5px;fill:#9fc1cb}
.ng{font-size:13px;font-weight:700;letter-spacing:1.5px;fill:#fbf1dc}
</style></defs>
<rect width="1600" height="900" fill="#f4efe8"/>
<text x="60" y="62" font-size="34" font-weight="700" fill="#2a2522">One deal, end to end, on Salesforce Starter</text>
<text x="60" y="96" font-size="19" fill="#5b524c">Seven stages · guidance on every one · one gate you can't skip · three flows, no Apex</text>
<text x="60" y="150" class="zone">WHAT THE AGENT DOES</text>
<text x="60" y="512" class="zone">WHAT SALESFORCE DOES</text>''']
def colx(i): return X0+i*(W+G)+(14 if i>=5 else 0)
for i,(name,agent,sysl) in enumerate(stages):
    x=colx(i); gate=i==5; tx=x+(28 if i else 16)
    o.append(f'<rect x="{x}" y="168" width="{W}" height="132" rx="12" fill="#ffffff" stroke="#2a2522" stroke-width="2"/>')
    o+= [f'<text x="{x+16}" y="{202+j*26}" class="s">{e(l)}</text>' for j,l in enumerate(agent)]
    fill="#c9a24b" if gate else "#1F4E5F"
    notch="" if i==0 else f" {x+20},372"
    o.append(f'<polygon points="{x},322 {x+W-10},322 {x+W+10},372 {x+W-10},422 {x},422{notch}" fill="{fill}"/>')
    o.append(f'<text x="{tx}" y="352" class="{"ng" if gate else "n"}">STAGE {i+1}</text>')
    lines=LINES.get(name,[name])
    y0=378 if len(lines)==1 else 374
    o+= [f'<text x="{tx}" y="{y0+j*21}" class="st">{e(l)}</text>' for j,l in enumerate(lines)]
    st='fill="#fbf6ef" stroke="#c9a24b" stroke-width="3"' if gate else 'fill="#e7eef0" stroke="#1F4E5F" stroke-width="2"'
    o.append(f'<rect x="{x}" y="530" width="{W}" height="156" rx="12" {st}/>')
    o+= [f'<text x="{x+16}" y="{564+j*24}" class="{"dim" if l=="—" else "s"}">{e(l)}</text>' for j,l in enumerate(sysl)]
gx=colx(5)-9
o.append(f'<rect x="{gx-4}" y="150" width="8" height="540" rx="4" fill="#c9a24b"/>')
o.append(f'<rect x="{gx-120}" y="438" width="240" height="60" rx="10" fill="#2a2522"/>')
o.append(f'<text x="{gx-102}" y="462" font-size="14" font-weight="700" letter-spacing="1.5" fill="#c9a24b">THE GATE</text>')
o.append(f'<text x="{gx-102}" y="485" font-size="17" fill="#ffffff">Checklist must be 100%</text>')
o.append('<text x="60" y="732" class="zone">THE PROPERTY</text>')
x5,x6=colx(5),colx(6)
o.append(f'<rect x="60" y="748" width="{x5-60-24}" height="52" rx="10" fill="#e6ddd2"/><text x="80" y="781" font-size="19" font-weight="700" fill="#2a2522">Available: on the portals and the website</text>')
o.append(f'<rect x="{x5}" y="748" width="{W}" height="52" rx="10" fill="#c9a24b"/><text x="{x5+16}" y="781" font-size="19" font-weight="700" fill="#2a2522">Reserved</text>')
o.append(f'<rect x="{x6}" y="748" width="{W}" height="52" rx="10" fill="#1F4E5F"/><text x="{x6+16}" y="781" font-size="19" font-weight="700" fill="#ffffff">Sold / Rented</text>')
o.append('<text x="60" y="856" font-size="16" fill="#5b524c">Path guidance on every stage · 20 checks in 2 multi-select fields · one validation rule at Contract Signed · flows update the property</text>')
o.append('</svg>')
open('deal-flow.svg','w').write("\n".join(o))
