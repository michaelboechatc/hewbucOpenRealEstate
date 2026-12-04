"""Generate Salesforce metadata for the Casa Douro real estate demo.

Usage: python3 -I gen.py <path to force-app/main/default>
"""
import os, re, sys
from xml.sax.saxutils import escape as esc

ROOT = sys.argv[1]
NS = 'xmlns="http://soap.sforce.com/2006/04/metadata"'
HEAD = '<?xml version="1.0" encoding="UTF-8"?>\n'


def write(rel, body):
    path = os.path.join(ROOT, rel)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        f.write(HEAD + body.strip() + "\n")


ALL_FIELDS = []  # (object, api, editable)


# ---------- fields ----------
def field(obj, api, label, ftype, help=None, **kw):
    x = [f"<fullName>{api}</fullName>", f"<label>{esc(label)}</label>"]
    if help:
        x.append(f"<inlineHelpText>{esc(help)}</inlineHelpText>")
    editable = True
    if ftype == "Picklist" or ftype == "MultiselectPicklist":
        vals = kw["values"]
        default = kw.get("default")
        x.append(f"<type>{ftype}</type>")
        if ftype == "MultiselectPicklist":
            x.append(f"<visibleLines>{kw.get('lines', 6)}</visibleLines>")
        vs = "".join(
            f"<value><fullName>{esc(v)}</fullName><default>{'true' if v == default else 'false'}</default><label>{esc(v)}</label></value>"
            for v in vals
        )
        x.append(f"<valueSet><restricted>true</restricted><valueSetDefinition><sorted>false</sorted>{vs}</valueSetDefinition></valueSet>")
    elif ftype == "Checkbox":
        x += ["<type>Checkbox</type>", "<defaultValue>false</defaultValue>"]
    elif ftype in ("Currency", "Number", "Percent"):
        x.append(f"<type>{ftype}</type>")
        x.append(f"<precision>{kw.get('precision', 12)}</precision><scale>{kw.get('scale', 0)}</scale>")
    elif ftype == "Text":
        x += ["<type>Text</type>", f"<length>{kw.get('length', 80)}</length>"]
        if kw.get("external_id"):
            x += ["<externalId>true</externalId>", "<unique>true</unique>", "<caseSensitive>false</caseSensitive>"]
    elif ftype == "LongTextArea":
        x += ["<type>LongTextArea</type>", f"<length>{kw.get('length', 5000)}</length>", "<visibleLines>8</visibleLines>"]
    elif ftype in ("Date", "Url", "DateTime"):
        x.append(f"<type>{ftype}</type>")
    elif ftype == "Lookup":
        x += ["<type>Lookup</type>", f"<referenceTo>{kw['to']}</referenceTo>",
              f"<relationshipName>{kw['rel']}</relationshipName>",
              f"<relationshipLabel>{esc(kw.get('rel_label', kw['rel']))}</relationshipLabel>",
              "<deleteConstraint>SetNull</deleteConstraint>"]
    elif ftype.startswith("Formula"):
        editable = False
        rtype = ftype.split(":")[1]
        x.append(f"<type>{rtype}</type>")
        x.append(f"<formula>{esc(kw['formula'])}</formula>")
        # BlankAsBlank so BLANKVALUE() fallbacks (e.g. default commission) work
        x.append("<formulaTreatBlanksAs>BlankAsBlank</formulaTreatBlanksAs>")
        if rtype in ("Currency", "Number", "Percent"):
            x.append(f"<precision>18</precision><scale>{kw.get('scale', 2)}</scale>")
    else:
        raise ValueError(ftype)
    write(f"objects/{obj}/fields/{api}.field-meta.xml", f"<CustomField {NS}>{''.join(x)}</CustomField>")
    ALL_FIELDS.append((obj, api, editable))


ZONES = ["Porto Centro", "Foz do Douro", "Boavista", "Matosinhos", "Vila Nova de Gaia", "Maia"]
PTYPES = ["Apartment", "House", "Land", "Commercial", "Garage"]
TYPOLOGY = ["T0", "T1", "T2", "T3", "T4", "T5+"]

# ---- Product2 = generic property type ("T1 Apartment", "T2 House", ...) ----
# Family = 'Property'. Agency services (Pay Now / Stripe) are Product2 too, Family = 'Agency Service'.
P = "Product2"
field(P, "Property_Type__c", "Property Type", "Picklist", values=PTYPES)
field(P, "Typology__c", "Typology", "Picklist", values=TYPOLOGY, help="Portuguese typology: T2 = 2 bedrooms.")

# ---- Asset = one property (top level) or one portal publication (child, ParentId = the property) ----
# Starter allows 25 custom fields per object and both share them, so standard fields carry a lot:
#   property:    Name = portal headline, Product2Id = property type, AccountId = owner, Price = sale price
#                or monthly rent, Status = listing status, Description = description (PT)
#   publication: Name = "Imovirtual · CD-2026-028", Status = portal status, SerialNumber = portal's advert id,
#                Description = last sync error
A = "Asset"
field(A, "Reference__c", "Reference", "Text", length=40, external_id=True,
      help="Property: agency reference (CD-2026-028). Publication: portal + reference (IMOVIRTUAL-CD-2026-028).")
field(A, "Listing_Type__c", "Listing Type", "Picklist", values=["Sale", "Rent"], default="Sale")
field(A, "Net_Area__c", "Area (m²)", "Number", precision=7, help="Net (useful) area. Portals show this one.")
field(A, "Bathrooms__c", "Bathrooms", "Number", precision=2)
field(A, "Floor__c", "Floor", "Text", length=10)
field(A, "Address__c", "Address", "Text", length=255, help="Street, number and postal code, e.g. Rua Brito Capelo 77, 4450-073")
field(A, "Zone__c", "Zone", "Picklist", values=ZONES)
field(A, "Energy_Rating__c", "Energy Rating", "Picklist", values=["A+", "A", "B", "B-", "C", "D", "E", "F", "Exempt"],
      help="Mandatory in every property ad in Portugal (DL 101-D/2020).")
# Key features: one checkbox each (api name, label shown on the site and portals)
FEATURES = [
    ("Pool__c", "Pool"), ("Garden__c", "Garden"), ("Parking__c", "Parking"), ("Elevator__c", "Elevator"),
    ("Air_Conditioning__c", "Air conditioning"), ("Central_Heating__c", "Central heating"),
    ("Terrace_Balcony__c", "Terrace / balcony"), ("Furnished__c", "Furnished"),
    ("Sea_River_View__c", "Sea / river view"), ("Equipped_Kitchen__c", "Equipped kitchen"),
]
for api, label in FEATURES:
    field(A, api, label, "Checkbox")
# Onboarding: documents and checks before the agency takes a property on.
ONBOARD_COMMON = [
    ("Owner ID and NIF checked", "Citizen card or passport and NIF of every owner. Companies: certidão comercial and RCBE. AML duty (Lei 83/2017)."),
    ("Mediation contract signed", "Contrato de mediação imobiliária with the owner, including the agreed commission. Required before advertising (Lei 15/2013)."),
    ("Caderneta Predial received", "Tax record from Finanças: article, area, typology and owner match what you advertise."),
    ("Energy certificate received", "Certificado Energético in date; the rating goes in Energy Rating. Tick it if the property is exempt."),
    ("Usage licence received", "Licença de Utilização from the Câmara. Tick it for land or pre-1951 buildings (exempt)."),
    ("Property visited and measured", "Agent visited, checked the condition and measured the rooms."),
    ("At least 6 photos uploaded", "Portals rank ads with fewer photos lower; Idealista asks for 6 or more."),
]
ONBOARD_SALE = [
    ("Certidão Permanente: no liens", "Land registry certificate: owner confirmed; mortgages, liens or seizures listed."),
    ("Ficha Técnica da Habitação", "Required for homes licensed after 2004. Tick it if not applicable."),
    ("Condominium no-debt declaration", "From the condominium administration: the unit has no debts."),
    ("Floor plans", "Approved plans from the Câmara, or the plans in the Ficha Técnica."),
    ("All owners / heirs agree", "Every co-owner (or every heir, with the habilitação de herdeiros) agrees to sell. Tick it if there is one owner."),
]
ONBOARD_RENT = [
    ("Landlord IBAN", "Account in the owner's name for rent and deposit transfers."),
    ("Condominium rules", "Regulamento do condomínio, to hand to the tenant."),
    ("Inventory of contents", "Furniture and appliances, with photos. Annexed to the lease."),
    ("Utility contracts and meter readings", "Water, power and gas: who holds each contract, readings at handover."),
    ("Multi-risk insurance", "Building and contents insurance in place (owner or condominium)."),
]
field(A, "Onboarding_Checks__c", "Onboarding Checks Done", "MultiselectPicklist",
      values=[l for l, _ in ONBOARD_COMMON + ONBOARD_SALE + ONBOARD_RENT], lines=9,
      help="Filled in by the Onboarding Checklist button. Sale and rent have different items.")


def open_items(items):
    return " + ".join(f'IF(INCLUDES(Onboarding_Checks__c, "{l}"), 0, 1)' for l, _ in items)


ONBOARD_OPEN = (f'({open_items(ONBOARD_COMMON)}) + IF(ISPICKVAL(Listing_Type__c, "Rent"), '
                f'{open_items(ONBOARD_RENT)}, {open_items(ONBOARD_SALE)})')
PORTALS = ["Idealista", "Imovirtual", "Casa SAPO", "SUPERCASA", "Website"]
field(A, "Portals__c", "Publish On", "MultiselectPicklist", values=PORTALS, lines=5)
MISSING = (
    'IF(NOT(ISBLANK(ParentId)), "", '
    'IF(ISBLANK(Product2Id), "Property type (Product); ", "") & '
    'IF(ISPICKVAL(Energy_Rating__c, ""), "Energy rating; ", "") & '
    'IF(ISBLANK(Price), "Price; ", "") & '
    'IF(ISBLANK(Net_Area__c), "Area; ", "") & '
    'IF(OR(ISBLANK(Address__c), ISPICKVAL(Zone__c, "")), "Address / zone; ", "") & '
    'IF(LEN(Name) > 70, "Headline (Name) over 70 characters; ", "") & '
    f'IF(({ONBOARD_OPEN}) > 0, "Onboarding checklist: " & TEXT({ONBOARD_OPEN}) & " open; ", ""))'
)
field(A, "Missing_for_Portals__c", "Missing for Portals", "Formula:Text", formula=MISSING,
      help="What still has to be done before the property can go to Idealista, Imovirtual, Casa SAPO or SUPERCASA.")
# Publication fields (child assets)
field(A, "Portal__c", "Portal", "Picklist", values=PORTALS)
field(A, "Listing_URL__c", "Listing URL", "Url", help="Public link to the ad on the portal.")
field(A, "Sync_Status__c", "Sync Status", "Picklist", values=["Pending", "Synced", "Error"], default="Pending",
      help="Pending = the listing API will (re)send this ad on its next run. Set automatically when the property changes.")
field(A, "Synced_Hash__c", "Synced Hash", "Text", length=64,
      help="Fingerprint of the listing as last sent. The API skips ads whose content did not change.")

# ---- Lead ----
L = "Lead"
field(L, "Interest_Type__c", "Interest Type", "Picklist", values=["Buy", "Rent", "Sell", "Let out", "Invest"])
field(L, "Budget__c", "Budget", "Currency", help="Purchase budget, or maximum monthly rent for tenants.")
field(L, "Preferred_Zone__c", "Preferred Zone", "Picklist", values=ZONES)
field(L, "Property_Type__c", "Property Type", "Picklist", values=PTYPES)
field(L, "Typology__c", "Typology", "Picklist", values=TYPOLOGY)
field(L, "Financing__c", "Financing", "Picklist", values=["Cash", "Mortgage pre-approved", "Mortgage needed", "Not applicable"])

field(L, "Property_of_Interest__c", "Property of Interest", "Lookup", to="Asset", rel="Interested_Leads", rel_label="Interested Leads",
      help="Set automatically when the lead comes from a portal ad or the website.")

# ---- Opportunity = Deal ----
O = "Opportunity"
field(O, "Deal_Type__c", "Deal Type", "Picklist", values=["Purchase", "Rental"],
      help="Purchase: Amount = sale price. Rental: Amount = monthly rent.")
field(O, "Property__c", "Property", "Lookup", to="Asset", rel="Deals", rel_label="Deals")
field(O, "Commission_Pct__c", "Commission % (sale)", "Percent", precision=5, scale=2,
      help="Leave blank for 5%.")
field(O, "Commission_Months__c", "Commission (months of rent)", "Number", precision=3, scale=1,
      help="Rentals only. Leave blank for 1 month of rent.")
COMM = ('IF(ISPICKVAL(Deal_Type__c, "Rental"), Amount * BLANKVALUE(Commission_Months__c, 1), '
        'Amount * BLANKVALUE(Commission_Pct__c, 0.05))')
field(O, "Commission_Amount__c", "Commission (excl. VAT)", "Formula:Currency", formula=COMM)
field(O, "Commission_VAT__c", "Commission VAT (23%)", "Formula:Currency", formula=f"({COMM}) * 0.23")
field(O, "Commission_Total__c", "Commission (incl. VAT)", "Formula:Currency", formula=f"({COMM}) * 1.23")
field(O, "Tenant_Net_Income__c", "Tenant Monthly Net Income", "Currency", scale=0)
field(O, "Effort_Rate__c", "Effort Rate", "Formula:Percent", scale=1,
      formula='IF(AND(ISPICKVAL(Deal_Type__c, "Rental"), Tenant_Net_Income__c > 0), Amount / Tenant_Net_Income__c, null)',
      help="Rent as a share of the tenant's net income. Most landlords want 35% or less.")

RENTAL = [
    ("Chk_R_Identity__c", "Tenant ID and NIF verified", "Citizen card or passport, plus NIF (tax number)."),
    ("Chk_R_Income__c", "Income proof received", "Last 3 payslips and last IRS declaration (or company accounts if self-employed)."),
    ("Chk_R_Employment__c", "Employment confirmed", "Employment contract or declaration from employer; type of contract (permanent / fixed-term)."),
    ("Chk_R_Effort_Rate__c", "Effort rate acceptable", "Rent at or below ~35% of net household income."),
    ("Chk_R_Guarantor__c", "Guarantor or rent insurance", "Fiador with own income proof, or rent insurance / bank guarantee."),
    ("Chk_R_References__c", "Previous landlord reference", "Call or written reference from the previous landlord."),
    ("Chk_R_Deposit__c", "Deposit and first rent received", "Caução (usually 1–2 months) and first month(s) of rent."),
    ("Chk_R_Contract_Registered__c", "Lease registered at Finanças", "Landlord communicates the lease to Autoridade Tributária (Modelo 2) and pays stamp duty."),
    ("Chk_R_Inventory__c", "Inventory and meter readings signed", "Photo inventory, keys handed, water/power/gas readings."),
]
PURCHASE = [
    ("Chk_P_KYC__c", "Buyer KYC / AML done", "Identity, NIF and AML form (Lei 83/2017). Agencies must report deals to IMPIC."),
    ("Chk_P_Funds__c", "Source of funds confirmed", "Bank statement or proof of the origin of the money."),
    ("Chk_P_Mortgage__c", "Mortgage approved (or cash buyer)", "Final approval letter from the bank, or confirmation of cash purchase."),
    ("Chk_P_Caderneta__c", "Caderneta Predial checked", "Tax record from Finanças: matches area, typology and owner."),
    ("Chk_P_Certidao__c", "Certidão Permanente: no liens", "Land registry certificate: owner confirmed, no mortgages, liens or seizures."),
    ("Chk_P_Licenca__c", "Usage license checked", "Licença de Utilização from the Câmara (or exemption for pre-1951 buildings)."),
    ("Chk_P_Energy__c", "Energy certificate valid", "Certificado Energético issued and in date."),
    ("Chk_P_Ficha_Tecnica__c", "Ficha Técnica da Habitação", "Required for homes licensed after 2004."),
    ("Chk_P_Condo__c", "No condominium debts", "Declaration from the condominium administration."),
    ("Chk_P_IMT__c", "IMT and stamp duty paid", "Buyer pays IMT and Imposto do Selo before the deed."),
    ("Chk_P_CPCV__c", "CPCV signed and deposit paid", "Promissory contract signed; sinal (deposit, usually 10–20%) received."),
]
field(O, "Rental_Checks__c", "Rental Checks Done", "MultiselectPicklist", values=[l for _, l, _ in RENTAL], lines=9,
      help="Filled in by the Verification Checklist button.")
field(O, "Purchase_Checks__c", "Purchase Checks Done", "MultiselectPicklist", values=[l for _, l, _ in PURCHASE], lines=9,
      help="Filled in by the Verification Checklist button.")
field(O, "Checklist_Notes__c", "Checklist Notes", "LongTextArea", length=2000)


def score(fld, items):
    return " + ".join(f'IF(INCLUDES({fld}, "{l}"), 1, 0)' for _, l, _ in items)


field(O, "Checklist_Progress__c", "Checklist Progress", "Formula:Percent", scale=0,
      formula=f'CASE(Deal_Type__c, "Rental", ({score("Rental_Checks__c", RENTAL)}) / {len(RENTAL)}, "Purchase", ({score("Purchase_Checks__c", PURCHASE)}) / {len(PURCHASE)}, 0)')
field(O, "Checklist_Complete__c", "Checklist Complete", "Formula:Checkbox", formula="Checklist_Progress__c >= 1")


# ---------- validation rules ----------
def vrule(obj, name, formula, msg, desc, errfield=None):
    ef = f"<errorDisplayField>{errfield}</errorDisplayField>" if errfield else ""
    write(f"objects/{obj}/validationRules/{name}.validationRule-meta.xml",
          f"<ValidationRule {NS}><fullName>{name}</fullName><active>true</active><description>{esc(desc)}</description>"
          f"<errorConditionFormula>{esc(formula)}</errorConditionFormula>{ef}<errorMessage>{esc(msg)}</errorMessage></ValidationRule>")


vrule(O, "Checklist_Required_To_Sign",
      'AND(OR(ISPICKVAL(StageName, "Contract Signed"), ISPICKVAL(StageName, "Closed Won")), NOT(Checklist_Complete__c))',
      "Finish the verification checklist first (click 'Verification Checklist' on this deal).",
      "Blocks signing or closing a deal until every tenant/buyer check is done.")
vrule(O, "Deal_Type_Required_After_Viewing",
      'AND(ISPICKVAL(Deal_Type__c, ""), NOT(ISPICKVAL(StageName, "New Enquiry")), NOT(ISPICKVAL(StageName, "Closed Lost")))',
      "Set the Deal Type (Purchase or Rental) before moving past New Enquiry.",
      "Deal type drives commission and the checklist.", "Deal_Type__c")
vrule(A, "Cannot_Publish_Incomplete",
      'AND(ISBLANK(ParentId), OR(ISPICKVAL(Status, "Ready to Publish"), ISPICKVAL(Status, "Published")), NOT(ISBLANK(Missing_for_Portals__c)))',
      "Property is not ready for the portals. Check the Missing for Portals field.",
      "Portals reject ads without energy rating, price, area, photos, etc.", "Status")


# ---------- picklist value sets ----------
STAGES = [
    ("New Enquiry", 10, "Pipeline", False, False),
    ("Viewing", 20, "Pipeline", False, False),
    ("Offer / Application", 40, "Pipeline", False, False),
    ("Verification", 60, "Pipeline", False, False),
    ("Negotiation", 75, "BestCase", False, False),
    ("Contract Signed", 90, "Forecast", False, False),
    ("Closed Won", 100, "Closed", True, True),
    ("Closed Lost", 0, "Omitted", True, False),
]
sv = "".join(
    f"<standardValue><fullName>{esc(n)}</fullName><default>{'true' if i == 0 else 'false'}</default><label>{esc(n)}</label>"
    f"<closed>{str(c).lower()}</closed><forecastCategory>{fc}</forecastCategory><probability>{p}</probability><won>{str(w).lower()}</won></standardValue>"
    for i, (n, p, fc, c, w) in enumerate(STAGES))
write("standardValueSets/OpportunityStage.standardValueSet-meta.xml", f"<StandardValueSet {NS}><sorted>false</sorted>{sv}</StandardValueSet>")

SOURCES = ["Idealista", "Imovirtual", "Casa SAPO", "SUPERCASA", "Website", "Referral", "Walk-in", "Phone", "Other"]
sv = "".join(f"<standardValue><fullName>{esc(s)}</fullName><default>false</default><label>{esc(s)}</label></standardValue>" for s in SOURCES)
write("standardValueSets/LeadSource.standardValueSet-meta.xml", f"<StandardValueSet {NS}><sorted>false</sorted>{sv}</StandardValueSet>")

# Property: Draft → Ready to Publish → Published → Reserved → Sold / Rented (or Withdrawn).
# Publication: Draft, Published, Paused, Rejected, Removed.
ASSET_STATUS = ["Draft", "Ready to Publish", "Published", "Reserved", "Sold", "Rented", "Withdrawn", "Paused", "Rejected", "Removed"]
sv = "".join(f"<standardValue><fullName>{esc(s)}</fullName><default>{'true' if s == 'Draft' else 'false'}</default><label>{esc(s)}</label></standardValue>" for s in ASSET_STATUS)
write("standardValueSets/AssetStatus.standardValueSet-meta.xml", f"<StandardValueSet {NS}><sorted>false</sorted>{sv}</StandardValueSet>")


# ---------- path with guidance ----------
# Property__c is not a Path key field: the deployed Path (and the org) has none since the move to Asset.
# The property is on the deal layout instead (Property and Commission section).
GUIDE = {
    "New Enquiry": ("Qualify fast. Call within 1 hour: budget, zone, typology, timing, financing. Set the Deal Type.",
                    ["Deal_Type__c", "Amount", "CloseDate"]),
    "Viewing": ("Book and confirm the viewing. Send the property sheet. After the visit, log feedback as a call.",
                ["NextStep"]),
    "Offer / Application": ("Purchase: get the written offer and proof of financing. Rental: collect the tenant application and income documents.",
                            ["Amount", "Tenant_Net_Income__c"]),
    "Verification": ("Open 'Verification Checklist' and tick every check. You cannot sign until it reaches 100%.",
                     ["Rental_Checks__c", "Purchase_Checks__c"]),
    "Negotiation": ("Agree price, dates and conditions with both sides. Confirm the commission with the owner.",
                    ["Amount", "Commission_Pct__c", "Commission_Months__c"]),
    "Contract Signed": ("Purchase: CPCV signed, deposit paid, deed booked with the notary. Rental: lease signed, deposit received. Property is now Reserved.",
                        ["CloseDate", "NextStep"]),
    "Closed Won": ("Deed signed or keys handed. Invoice the commission (plus VAT). Property is set to Sold / Rented automatically.",
                   ["Amount"]),
    "Closed Lost": ("Record why it was lost in Next Step or the description. Keep the contact for future listings.", ["NextStep"]),
}
steps = ""
for name, (info, fields) in GUIDE.items():
    fn = "".join(f"<fieldNames>{f}</fieldNames>" for f in fields)
    steps += f"<pathAssistantSteps>{fn}<info>{esc('<p>' + esc(info) + '</p>')}</info><picklistValueName>{esc(name)}</picklistValueName></pathAssistantSteps>"
write("pathAssistants/Default_Sales_Path.pathAssistant-meta.xml",
      f"<PathAssistant {NS}><active>true</active><entityName>Opportunity</entityName><fieldName>StageName</fieldName>"
      f"<masterLabel>Real Estate Deal</masterLabel>{steps}<recordTypeName>__MASTER__</recordTypeName></PathAssistant>")


# ---------- screen flow: verification checklist ----------
def loc(x, y):
    return f"<locationX>{x}</locationX><locationY>{y}</locationY>"


def choice_name(prefix, i):
    return f"{prefix}Choice_{i + 1}"


def choices(prefix, items):
    return "".join(
        f"<choices><name>{choice_name(prefix, i)}</name><choiceText>{esc(l)}</choiceText><dataType>String</dataType>"
        f"<value><stringValue>{esc(l)}</stringValue></value></choices>"
        for i, (_, l, _) in enumerate(items))


def guide_html(items):
    return "<ul>" + "".join(f"<li><b>{esc(l)}</b>: {esc(h)}</li>" for _, l, h in items) + "</ul>"


def checks_field(name, prefix, items, record_field, label):
    refs = "".join(f"<choiceReferences>{choice_name(prefix, i)}</choiceReferences>" for i in range(len(items)))
    return (f"<fields><name>{name}</name>{refs}<dataType>String</dataType>"
            f"<defaultValue><elementReference>Get_Deal.{record_field}</elementReference></defaultValue>"
            f"<fieldText>{esc(label)}</fieldText><fieldType>MultiSelectCheckboxes</fieldType><isRequired>false</isRequired></fields>")


def missing_formula(field_name, items):
    body = " & ".join(f'IF(CONTAINS({{!{field_name}}}, "{l}"), "", "• {l}  ")' for _, l, _ in items)
    return f'IF(LEN({body}) = 0, "nothing. All checks done ✅", {body})'


def screen(name, label, x, y, fields, nxt=None, finish_label=None):
    c = f"<connector><targetReference>{nxt}</targetReference></connector>" if nxt else ""
    return (f"<screens><name>{name}</name><label>{esc(label)}</label>{loc(x, y)}<allowBack>true</allowBack>"
            f"<allowFinish>true</allowFinish><allowPause>false</allowPause>{c}{fields}"
            f"<showFooter>true</showFooter><showHeader>true</showHeader></screens>")


def display(name, html):
    return f"<fields><name>{name}</name><fieldText>{esc(html)}</fieldText><fieldType>DisplayText</fieldType></fields>"


notes = ("<fields><name>{p}Notes</name><dataType>String</dataType><defaultValue><elementReference>Get_Deal.Checklist_Notes__c</elementReference></defaultValue>"
         "<fieldText>Notes</fieldText><fieldType>LargeTextArea</fieldType><isRequired>false</isRequired></fields>")

rental_screen = screen(
    "Rental_Checks", "Tenant verification", 300, 400,
    display("R_Intro", "<p><b>Rental: tenant checks</b></p><p>Tick what you have verified. You can save part of the list and come back later. The deal cannot move to <b>Contract Signed</b> until all checks are done.</p>")
    + "<fields><name>R_Income</name><dataType>Currency</dataType><defaultValue><elementReference>Get_Deal.Tenant_Net_Income__c</elementReference></defaultValue>"
      "<fieldText>Tenant monthly net income (€)</fieldText><fieldType>InputField</fieldType><isRequired>false</isRequired><scale>0</scale></fields>"
    + checks_field("R_Checks", "R_", RENTAL, "Rental_Checks__c", "Verified")
    + display("R_Guide", "<p><b>What to check</b></p>" + guide_html(RENTAL)) + notes.format(p="R_"),
    nxt="Assign_Rental")
purchase_screen = screen(
    "Purchase_Checks", "Buyer and property verification", 700, 400,
    display("P_Intro", "<p><b>Purchase: buyer and property checks</b></p><p>Tick what you have verified. The deal cannot move to <b>Contract Signed</b> (CPCV) until all checks are done.</p>")
    + checks_field("P_Checks", "P_", PURCHASE, "Purchase_Checks__c", "Verified")
    + display("P_Guide", "<p><b>What to check</b></p>" + guide_html(PURCHASE)) + notes.format(p="P_"),
    nxt="Assign_Purchase")
no_type = screen("No_Deal_Type", "Deal type missing", 1100, 400,
                 display("NT_Text", "<p>Set the <b>Deal Type</b> (Purchase or Rental) on this deal first, then open the checklist again.</p>"))
rental_done = screen("Rental_Done", "Saved", 300, 800,
                     display("RD_Text", "<p><b>Checklist saved.</b></p><p>Still to do: {!Missing_Rental}</p>"))
purchase_done = screen("Purchase_Done", "Saved", 700, 800,
                       display("PD_Text", "<p><b>Checklist saved.</b></p><p>Still to do: {!Missing_Purchase}</p>"))

flow = f"""
<Flow {NS}>
  <apiVersion>62.0</apiVersion>
  <assignments><name>Assign_Rental</name><label>Assign rental checks</label>{loc(300, 550)}
    <assignmentItems><assignToReference>Get_Deal.Rental_Checks__c</assignToReference><operator>Assign</operator><value><elementReference>R_Checks</elementReference></value></assignmentItems>
    <assignmentItems><assignToReference>Get_Deal.Tenant_Net_Income__c</assignToReference><operator>Assign</operator><value><elementReference>R_Income</elementReference></value></assignmentItems>
    <assignmentItems><assignToReference>Get_Deal.Checklist_Notes__c</assignToReference><operator>Assign</operator><value><elementReference>R_Notes</elementReference></value></assignmentItems>
    <connector><targetReference>Save_Rental</targetReference></connector></assignments>
  <assignments><name>Assign_Purchase</name><label>Assign purchase checks</label>{loc(700, 550)}
    <assignmentItems><assignToReference>Get_Deal.Purchase_Checks__c</assignToReference><operator>Assign</operator><value><elementReference>P_Checks</elementReference></value></assignmentItems>
    <assignmentItems><assignToReference>Get_Deal.Checklist_Notes__c</assignToReference><operator>Assign</operator><value><elementReference>P_Notes</elementReference></value></assignmentItems>
    <connector><targetReference>Save_Purchase</targetReference></connector></assignments>
  <decisions><name>Which_Deal_Type</name><label>Which deal type?</label>{loc(500, 250)}
    <defaultConnector><targetReference>No_Deal_Type</targetReference></defaultConnector><defaultConnectorLabel>Not set</defaultConnectorLabel>
    <rules><name>Is_Rental</name><conditionLogic>and</conditionLogic>
      <conditions><leftValueReference>Get_Deal.Deal_Type__c</leftValueReference><operator>EqualTo</operator><rightValue><stringValue>Rental</stringValue></rightValue></conditions>
      <connector><targetReference>Rental_Checks</targetReference></connector><label>Rental</label></rules>
    <rules><name>Is_Purchase</name><conditionLogic>and</conditionLogic>
      <conditions><leftValueReference>Get_Deal.Deal_Type__c</leftValueReference><operator>EqualTo</operator><rightValue><stringValue>Purchase</stringValue></rightValue></conditions>
      <connector><targetReference>Purchase_Checks</targetReference></connector><label>Purchase</label></rules>
  </decisions>
  <description>Guided tenant / buyer verification checklist for real estate deals. Launched from the Verification Checklist button on the deal.</description>
  {choices("R_", RENTAL)}{choices("P_", PURCHASE)}
  <formulas><name>Missing_Rental</name><dataType>String</dataType><expression>{esc(missing_formula("R_Checks", RENTAL))}</expression></formulas>
  <formulas><name>Missing_Purchase</name><dataType>String</dataType><expression>{esc(missing_formula("P_Checks", PURCHASE))}</expression></formulas>
  <interviewLabel>Verification Checklist {{!$Flow.CurrentDateTime}}</interviewLabel>
  <label>Deal Verification Checklist</label>
  <processMetadataValues><name>BuilderType</name><value><stringValue>LightningFlowBuilder</stringValue></value></processMetadataValues>
  <processMetadataValues><name>CanvasMode</name><value><stringValue>FREE_FORM_CANVAS</stringValue></value></processMetadataValues>
  <processType>Flow</processType>
  <recordLookups><name>Get_Deal</name><label>Get deal</label>{loc(500, 100)}
    <assignNullValuesIfNoRecordsFound>false</assignNullValuesIfNoRecordsFound>
    <connector><targetReference>Which_Deal_Type</targetReference></connector>
    <filterLogic>and</filterLogic>
    <filters><field>Id</field><operator>EqualTo</operator><value><elementReference>recordId</elementReference></value></filters>
    <getFirstRecordOnly>true</getFirstRecordOnly><object>Opportunity</object><storeOutputAutomatically>true</storeOutputAutomatically></recordLookups>
  <recordUpdates><name>Save_Rental</name><label>Save rental checks</label>{loc(300, 680)}<connector><targetReference>Rental_Done</targetReference></connector><inputReference>Get_Deal</inputReference></recordUpdates>
  <recordUpdates><name>Save_Purchase</name><label>Save purchase checks</label>{loc(700, 680)}<connector><targetReference>Purchase_Done</targetReference></connector><inputReference>Get_Deal</inputReference></recordUpdates>
  {rental_screen}{purchase_screen}{no_type}{rental_done}{purchase_done}
  <start>{loc(500, 0)}<connector><targetReference>Get_Deal</targetReference></connector></start>
  <status>Active</status>
  <variables><name>recordId</name><dataType>String</dataType><isCollection>false</isCollection><isInput>true</isInput><isOutput>false</isOutput></variables>
</Flow>"""
write("flows/Deal_Verification_Checklist.flow-meta.xml", flow)

# ---------- record-triggered flow: deal stage -> property status ----------
flow2 = f"""
<Flow {NS}>
  <apiVersion>62.0</apiVersion>
  <decisions><name>Status_Changed</name><label>New property status?</label>{loc(176, 300)}
    <defaultConnectorLabel>No change</defaultConnectorLabel>
    <rules><name>Has_Status</name><conditionLogic>and</conditionLogic>
      <conditions><leftValueReference>New_Property_Status</leftValueReference><operator>IsNull</operator><rightValue><booleanValue>false</booleanValue></rightValue></conditions>
      <conditions><leftValueReference>New_Property_Status</leftValueReference><operator>NotEqualTo</operator><rightValue><stringValue></stringValue></rightValue></conditions>
      <connector><targetReference>Update_Property</targetReference></connector><label>Has status</label></rules>
  </decisions>
  <description>When a deal reaches Contract Signed or Closed Won, mark its property Reserved, Sold or Rented.</description>
  <formulas><name>New_Property_Status</name><dataType>String</dataType>
    <expression>{esc('IF(ISPICKVAL({!$Record.StageName}, "Closed Won"), IF(ISPICKVAL({!$Record.Deal_Type__c}, "Rental"), "Rented", "Sold"), IF(ISPICKVAL({!$Record.StageName}, "Contract Signed"), "Reserved", ""))')}</expression></formulas>
  <interviewLabel>Deal stage to property status {{!$Flow.CurrentDateTime}}</interviewLabel>
  <label>Deal Stage Updates Property Status</label>
  <processMetadataValues><name>BuilderType</name><value><stringValue>LightningFlowBuilder</stringValue></value></processMetadataValues>
  <processMetadataValues><name>CanvasMode</name><value><stringValue>AUTO_LAYOUT_CANVAS</stringValue></value></processMetadataValues>
  <processType>AutoLaunchedFlow</processType>
  <recordUpdates><name>Update_Property</name><label>Update property</label>{loc(50, 420)}
    <filterLogic>and</filterLogic>
    <filters><field>Id</field><operator>EqualTo</operator><value><elementReference>$Record.Property__c</elementReference></value></filters>
    <inputAssignments><field>Status</field><value><elementReference>New_Property_Status</elementReference></value></inputAssignments>
    <object>Asset</object></recordUpdates>
  <start>{loc(50, 0)}<connector><targetReference>Status_Changed</targetReference></connector>
    <filterLogic>and</filterLogic>
    <filters><field>StageName</field><operator>IsChanged</operator><value><booleanValue>true</booleanValue></value></filters>
    <filters><field>Property__c</field><operator>IsNull</operator><value><booleanValue>false</booleanValue></value></filters>
    <object>Opportunity</object><recordTriggerType>Update</recordTriggerType><triggerType>RecordAfterSave</triggerType></start>
  <status>Active</status>
</Flow>"""
write("flows/Deal_Stage_Updates_Property_Status.flow-meta.xml", flow2)

flow3 = f"""
<Flow {NS}>
  <apiVersion>62.0</apiVersion>
  <description>When a property is edited, mark its portal publications Pending so the listing API re-sends them.</description>
  <interviewLabel>Property change marks publications pending {{!$Flow.CurrentDateTime}}</interviewLabel>
  <label>Property Change Marks Publications Pending</label>
  <processMetadataValues><name>BuilderType</name><value><stringValue>LightningFlowBuilder</stringValue></value></processMetadataValues>
  <processMetadataValues><name>CanvasMode</name><value><stringValue>AUTO_LAYOUT_CANVAS</stringValue></value></processMetadataValues>
  <processType>AutoLaunchedFlow</processType>
  <recordUpdates><name>Mark_Pending</name><label>Mark publications pending</label>{loc(50, 200)}
    <filterLogic>and</filterLogic>
    <filters><field>ParentId</field><operator>EqualTo</operator><value><elementReference>$Record.Id</elementReference></value></filters>
    <filters><field>Status</field><operator>NotEqualTo</operator><value><stringValue>Removed</stringValue></value></filters>
    <inputAssignments><field>Sync_Status__c</field><value><stringValue>Pending</stringValue></value></inputAssignments>
    <object>Asset</object></recordUpdates>
  <start>{loc(50, 0)}<connector><targetReference>Mark_Pending</targetReference></connector>
    <filterLogic>and</filterLogic>
    <filters><field>ParentId</field><operator>IsNull</operator><value><booleanValue>true</booleanValue></value></filters>
    <object>Asset</object><recordTriggerType>Update</recordTriggerType><triggerType>RecordAfterSave</triggerType></start>
  <status>Active</status>
</Flow>"""
write("flows/Property_Change_Marks_Publications_Pending.flow-meta.xml", flow3)

# ---------- screen flow: property onboarding checklist ----------
def ochoices(prefix, items):
    return "".join(
        f"<choices><name>{prefix}Choice_{i + 1}</name><choiceText>{esc(l)}</choiceText><dataType>String</dataType>"
        f"<value><stringValue>{esc(l)}</stringValue></value></choices>"
        for i, (l, _) in enumerate(items))


def ofield(prefix, items):
    refs = "".join(f"<choiceReferences>{prefix}Choice_{i + 1}</choiceReferences>" for i in range(len(items)))
    return (f"<fields><name>{prefix}Checks</name>{refs}<dataType>String</dataType>"
            f"<defaultValue><elementReference>Get_Property.Onboarding_Checks__c</elementReference></defaultValue>"
            f"<fieldText>Done</fieldText><fieldType>MultiSelectCheckboxes</fieldType><isRequired>false</isRequired></fields>")


def oguide(items):
    return "<ul>" + "".join(f"<li><b>{esc(l)}</b>: {esc(h)}</li>" for l, h in items) + "</ul>"


def omissing(var, items):
    body = " & ".join(f'IF(CONTAINS({{!{var}}}, "{l}"), "", "• {l}  ")' for l, _ in items)
    return f'IF(LEN({body}) = 0, "nothing. Onboarding complete ✅", {body})'


ALSO = ("<p><b>Also needed before publishing</b> (fields on the property): property type, energy rating, price, area, address and zone. "
        "Still missing now: {!Get_Property.Missing_for_Portals__c}</p>")
SALE_ITEMS, RENT_ITEMS = ONBOARD_COMMON + ONBOARD_SALE, ONBOARD_COMMON + ONBOARD_RENT
o_sale = screen("Sale_Onboarding", "Onboarding: property for sale", 300, 400,
                display("S_Intro", "<p><b>New property for sale</b></p><p>Tick what you have received or checked. You can save part of the list and come back. "
                                   "The property can't go to <b>Ready to Publish</b> until every item is done.</p>")
                + ofield("S_", SALE_ITEMS) + display("S_Guide", "<p><b>What to check</b></p>" + oguide(SALE_ITEMS)) + display("S_Also", ALSO),
                nxt="Assign_Sale")
o_rent = screen("Rent_Onboarding", "Onboarding: property for rent", 700, 400,
                display("T_Intro", "<p><b>New property for rent</b></p><p>Tick what you have received or checked. You can save part of the list and come back. "
                                   "The property can't go to <b>Ready to Publish</b> until every item is done.</p>")
                + ofield("T_", RENT_ITEMS) + display("T_Guide", "<p><b>What to check</b></p>" + oguide(RENT_ITEMS)) + display("T_Also", ALSO),
                nxt="Assign_Rent")
o_sale_done = screen("Sale_Done", "Saved", 300, 800, display("SD_Text", "<p><b>Onboarding saved.</b></p><p>Still to do: {!Missing_Sale}</p>"))
o_rent_done = screen("Rent_Done", "Saved", 700, 800, display("TD_Text", "<p><b>Onboarding saved.</b></p><p>Still to do: {!Missing_Rent}</p>"))

flow4 = f"""
<Flow {NS}>
  <apiVersion>62.0</apiVersion>
  <assignments><name>Assign_Sale</name><label>Assign sale checks</label>{loc(300, 550)}
    <assignmentItems><assignToReference>Get_Property.Onboarding_Checks__c</assignToReference><operator>Assign</operator><value><elementReference>S_Checks</elementReference></value></assignmentItems>
    <connector><targetReference>Save_Sale</targetReference></connector></assignments>
  <assignments><name>Assign_Rent</name><label>Assign rent checks</label>{loc(700, 550)}
    <assignmentItems><assignToReference>Get_Property.Onboarding_Checks__c</assignToReference><operator>Assign</operator><value><elementReference>T_Checks</elementReference></value></assignmentItems>
    <connector><targetReference>Save_Rent</targetReference></connector></assignments>
  <decisions><name>Which_Listing_Type</name><label>Sale or rent?</label>{loc(500, 250)}
    <defaultConnector><targetReference>Sale_Onboarding</targetReference></defaultConnector><defaultConnectorLabel>Sale</defaultConnectorLabel>
    <rules><name>Is_Rent</name><conditionLogic>and</conditionLogic>
      <conditions><leftValueReference>Get_Property.Listing_Type__c</leftValueReference><operator>EqualTo</operator><rightValue><stringValue>Rent</stringValue></rightValue></conditions>
      <connector><targetReference>Rent_Onboarding</targetReference></connector><label>Rent</label></rules>
  </decisions>
  <description>Checklist for taking on a new property: owner, documents and checks, different for sale and rent. Launched from the Onboarding Checklist button on the property.</description>
  {ochoices("S_", SALE_ITEMS)}{ochoices("T_", RENT_ITEMS)}
  <formulas><name>Missing_Sale</name><dataType>String</dataType><expression>{esc(omissing("S_Checks", SALE_ITEMS))}</expression></formulas>
  <formulas><name>Missing_Rent</name><dataType>String</dataType><expression>{esc(omissing("T_Checks", RENT_ITEMS))}</expression></formulas>
  <interviewLabel>Onboarding Checklist {{!$Flow.CurrentDateTime}}</interviewLabel>
  <label>Property Onboarding Checklist</label>
  <processMetadataValues><name>BuilderType</name><value><stringValue>LightningFlowBuilder</stringValue></value></processMetadataValues>
  <processMetadataValues><name>CanvasMode</name><value><stringValue>FREE_FORM_CANVAS</stringValue></value></processMetadataValues>
  <processType>Flow</processType>
  <recordLookups><name>Get_Property</name><label>Get property</label>{loc(500, 100)}
    <assignNullValuesIfNoRecordsFound>false</assignNullValuesIfNoRecordsFound>
    <connector><targetReference>Which_Listing_Type</targetReference></connector>
    <filterLogic>and</filterLogic>
    <filters><field>Id</field><operator>EqualTo</operator><value><elementReference>recordId</elementReference></value></filters>
    <getFirstRecordOnly>true</getFirstRecordOnly><object>Asset</object><storeOutputAutomatically>true</storeOutputAutomatically></recordLookups>
  <recordUpdates><name>Save_Sale</name><label>Save sale checks</label>{loc(300, 680)}<connector><targetReference>Sale_Done</targetReference></connector><inputReference>Get_Property</inputReference></recordUpdates>
  <recordUpdates><name>Save_Rent</name><label>Save rent checks</label>{loc(700, 680)}<connector><targetReference>Rent_Done</targetReference></connector><inputReference>Get_Property</inputReference></recordUpdates>
  {o_sale}{o_rent}{o_sale_done}{o_rent_done}
  <start>{loc(500, 0)}<connector><targetReference>Get_Property</targetReference></connector></start>
  <status>Active</status>
  <variables><name>recordId</name><dataType>String</dataType><isCollection>false</isCollection><isInput>true</isInput><isOutput>false</isOutput></variables>
</Flow>"""
write("flows/Property_Onboarding_Checklist.flow-meta.xml", flow4)
write("quickActions/Asset.Onboarding_Checklist.quickAction-meta.xml",
      f"<QuickAction {NS}><flowDefinition>Property_Onboarding_Checklist</flowDefinition><label>Onboarding Checklist</label>"
      f"<optionsCreateFeedItem>false</optionsCreateFeedItem><type>Flow</type></QuickAction>")
# Mediation contract e-signature (docs/e-signature.md): a Task the listing API picks up. The Subject is the
# key contracts.mjs looks for. A formula, not literalValue: Starter refuses literalValue on Task.Subject.
write("quickActions/Asset.Send_Mediation_Contract.quickAction-meta.xml",
      f"<QuickAction {NS}><description>Asks for the mediation contract to be sent for e-signature (altaFlow). The listing API "
      f"picks up the Task within 15 minutes and writes the signing link on it. See docs/e-signature.md.</description>"
      f"<fieldOverrides><field>Subject</field><formula>&quot;Send mediation contract&quot;</formula></fieldOverrides>"
      f"<fieldOverrides><field>ActivityDate</field><formula>TODAY() + 7</formula></fieldOverrides>"
      f"<label>Send Mediation Contract</label><optionsCreateFeedItem>false</optionsCreateFeedItem>"
      f"<quickActionLayout><layoutSectionStyle>TwoColumnsLeftToRight</layoutSectionStyle><quickActionLayoutColumns>"
      f"<quickActionLayoutItems><emptySpace>false</emptySpace><field>ActivityDate</field><uiBehavior>Edit</uiBehavior></quickActionLayoutItems>"
      f"</quickActionLayoutColumns><quickActionLayoutColumns/></quickActionLayout>"
      f"<successMessage>Requested. The signing link appears on the Task within 15 minutes.</successMessage>"
      f"<targetObject>Task</targetObject><targetParentField>What</targetParentField><type>Create</type></QuickAction>")

# ---------- quick action ----------
write("quickActions/Opportunity.Verification_Checklist.quickAction-meta.xml",
      f"<QuickAction {NS}><flowDefinition>Deal_Verification_Checklist</flowDefinition><label>Verification Checklist</label>"
      f"<optionsCreateFeedItem>false</optionsCreateFeedItem><type>Flow</type></QuickAction>")

# ---------- permission set ----------
fp = "".join(
    f"<fieldPermissions><editable>{'true' if e else 'false'}</editable><field>{o}.{a}</field><readable>true</readable></fieldPermissions>"
    for o, a, e in sorted(ALL_FIELDS))
write("permissionsets/Real_Estate_Agent.permissionset-meta.xml",
      f"<PermissionSet {NS}><description>Access to all Casa Douro real estate fields.</description>{fp}"
      f"<hasActivationRequired>false</hasActivationRequired><label>Real Estate Agent</label></PermissionSet>")


# ---------- layouts ----------
def section(label, cols):
    """cols: list of columns; each column is list of (field, behavior)."""
    lc = ""
    for col in cols:
        items = "".join(f"<layoutItems><behavior>{b}</behavior><field>{f}</field></layoutItems>" for f, b in col)
        lc += f"<layoutColumns>{items}</layoutColumns>"
    style = "TwoColumnsLeftToRight" if len(cols) == 2 else "OneColumn"
    return (f"<layoutSections><customLabel>true</customLabel><detailHeading>true</detailHeading><editHeading>true</editHeading>"
            f"<label>{esc(label)}</label>{lc}<style>{style}</style></layoutSections>")


def E(*fs):
    return [(f, "Edit") for f in fs]


def R(*fs):
    return [(f, "Readonly") for f in fs]


def split(lst):
    h = (len(lst) + 1) // 2
    return [lst[:h], lst[h:]]


def patch_layout(fname, sections, action=None, drop=(), drop_action=None):
    path = os.path.join(ROOT, "layouts", fname)
    xml = open(path, encoding="utf-8").read()
    if drop_action:
        xml = re.sub(r"<platformActionListItems><actionName>" + re.escape(drop_action) + r"</actionName>.*?</platformActionListItems>\s*", "", xml, flags=re.S)
    # drop sections we added before (idempotent)
    for lbl in [s[0] for s in sections] + list(drop):
        xml = re.sub(r"<layoutSections>(?:(?!</layoutSections>).)*?<label>" + re.escape(esc(lbl)) + r"</label>.*?</layoutSections>\s*", "", xml, flags=re.S)
    block = "".join(section(l, c) for l, c in sections)
    idx = xml.rfind("<layoutSections>", 0, xml.find("<style>CustomLinks</style>"))
    xml = xml[:idx] + block + "\n    " + xml[idx:]
    if action and action not in xml and "<platformActionList>" not in xml:
        std = "".join(f"<platformActionListItems><actionName>{a}</actionName><actionType>StandardButton</actionType><sortOrder>0</sortOrder></platformActionListItems>"
                      for a in ("Edit", "Clone", "Delete"))
        xml = xml.replace("<quickActionList>", f"<platformActionList><actionListContext>Record</actionListContext>{std}</platformActionList>\n    <quickActionList>", 1)
    if action and action not in xml:
        xml = xml.replace("<platformActionListItems>",
                          f"<platformActionListItems><actionName>{action}</actionName><actionType>QuickAction</actionType><sortOrder>0</sortOrder></platformActionListItems><platformActionListItems>", 1)
        n = iter(range(100))
        xml = re.sub(r"<sortOrder>\d+</sortOrder>", lambda m: f"<sortOrder>{next(n)}</sortOrder>", xml)
    open(path, "w", encoding="utf-8").write(xml)


# Product2: drop the old property sections, keep only the type fields
OLD_PRODUCT_SECTIONS = ["Listing", "Portal Readiness", "Onboarding", "Details", "Location", "Energy and Legal",
                        "Owner, Mediation and Commission", "Marketing"]
patch_layout("Product2-Product Layout.layout-meta.xml", [("Property Type", split(E("Property_Type__c", "Typology__c")))],
             drop=OLD_PRODUCT_SECTIONS, drop_action="Product2.Onboarding_Checklist")
patch_layout("Opportunity-Opportunity Layout.layout-meta.xml", [
    ("Property and Commission", [E("Deal_Type__c", "Property__c", "Commission_Pct__c", "Commission_Months__c"), R("Commission_Amount__c", "Commission_VAT__c", "Commission_Total__c")]),
    ("Verification", [R("Checklist_Progress__c", "Checklist_Complete__c", "Effort_Rate__c"), E("Tenant_Net_Income__c", "Rental_Checks__c", "Purchase_Checks__c", "Checklist_Notes__c")]),
], action="Opportunity.Verification_Checklist")
patch_layout("Lead-Lead Layout.layout-meta.xml", [
    ("Property Search", split(E("Interest_Type__c", "Budget__c", "Financing__c", "Preferred_Zone__c", "Property_Type__c", "Typology__c", "Property_of_Interest__c"))),
])


# Asset: written whole, the standard layout's sections don't fit a property
def asset_layout():
    std = [("Name", "Required"), ("Reference__c", "Edit"), ("Product2Id", "Edit"), ("AccountId", "Edit"),
           ("Listing_Type__c", "Edit"), ("Status", "Edit"), ("Price", "Edit"), ("ParentId", "Edit")]
    sections = [
        ("Property", [[x for i, x in enumerate(std) if i % 2 == 0], [x for i, x in enumerate(std) if i % 2 == 1]]),
        ("Portal Readiness", [R("Missing_for_Portals__c"), E("Portals__c")]),
        ("Onboarding", [E("Onboarding_Checks__c")]),
        ("Details", split(E("Net_Area__c", "Bathrooms__c", "Floor__c", "Energy_Rating__c", "Address__c", "Zone__c"))),
        ("Key Features", split(E(*[a for a, _ in FEATURES]))),
        ("Description", [E("Description")]),
        ("Portal Publication (child assets only)", split(E("Portal__c", "Listing_URL__c", "SerialNumber", "Sync_Status__c") + R("Synced_Hash__c"))),
        ("System Information", split(R("CreatedById", "LastModifiedById"))),
    ]
    body = "".join(section(l, c) for l, c in sections)
    acts = "".join(f"<platformActionListItems><actionName>{a}</actionName><actionType>{t}</actionType><sortOrder>{i}</sortOrder></platformActionListItems>"
                   for i, (a, t) in enumerate([("Asset.Onboarding_Checklist", "QuickAction"), ("Asset.Send_Mediation_Contract", "QuickAction"), ("Edit", "StandardButton"),
                                               ("Clone", "StandardButton"), ("Delete", "StandardButton")]))
    rl = "".join(f"<relatedLists>{x}</relatedLists>" for x in [
        "<fields>ASSET.NAME</fields><fields>Portal__c</fields><fields>ASSET.STATUS</fields><fields>Listing_URL__c</fields><fields>Sync_Status__c</fields>"
        "<relatedList>ChildAssets</relatedList>",
        "<fields>OPPORTUNITY.NAME</fields><fields>OPPORTUNITY.STAGE_NAME</fields><fields>OPPORTUNITY.AMOUNT</fields><relatedList>Opportunity.Property__c</relatedList>",
        "<fields>FULL_NAME</fields><fields>LEAD.STATUS</fields><fields>LEAD.LEAD_SOURCE</fields><relatedList>Lead.Property_of_Interest__c</relatedList>",
        "<relatedList>RelatedActivityList</relatedList>", "<relatedList>RelatedHistoryList</relatedList>"])
    write("layouts/Asset-Asset Layout.layout-meta.xml",
          f"<Layout {NS}>{body}<platformActionList><actionListContext>Record</actionListContext>{acts}</platformActionList>"
          f"{rl}<showEmailCheckbox>false</showEmailCheckbox><showHighlightsPanel>false</showHighlightsPanel>"
          f"<showInteractionLogPanel>false</showInteractionLogPanel><showRunAssignmentRulesCheckbox>false</showRunAssignmentRulesCheckbox>"
          f"<showSubmitAndAttachButton>false</showSubmitAndAttachButton></Layout>")


asset_layout()

print(f"{len(ALL_FIELDS)} fields generated")
