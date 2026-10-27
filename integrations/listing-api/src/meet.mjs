// "Meet me" button: a visitor asks for a call about a listing.
//   GET  /meet?listing=CD-2026-011   public page with a short form (embed or link from the website / storefront)
//   GET  /meet/button.js             script that adds a "Meet me" button to any page
//   POST /meet                       finds or creates the Lead, books a Salesforce Event (call) for the agent,
//                                    and returns an .ics invite the visitor can add to their calendar
import { soqlString } from "./salesforce.mjs";
import { listingById } from "./listings.mjs";

const TZ = "Europe/Lisbon";
const CALL_MINUTES = 30;

const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

// "2026-11-03T15:00" in Lisbon time -> Date (UTC)
export function lisbonToUtc(local) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(local || "");
  if (!m) return null;
  const asUtc = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })
      .formatToParts(new Date(asUtc)).map((p) => [p.type, p.value])
  );
  const shown = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute);
  return new Date(asUtc - (shown - asUtc)); // subtract Lisbon's offset at that moment
}

const icsDate = (d) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");

export function buildIcs({ start, end, summary, description, organizerName, organizerEmail, attendeeEmail, uid }) {
  const line = (s) => s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\n/g, "\\n");
  return [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Casa Douro//Meet me//PT", "METHOD:REQUEST",
    "BEGIN:VEVENT",
    `UID:${uid}`,
    `DTSTAMP:${icsDate(new Date())}`,
    `DTSTART:${icsDate(start)}`,
    `DTEND:${icsDate(end)}`,
    `SUMMARY:${line(summary)}`,
    `DESCRIPTION:${line(description)}`,
    `ORGANIZER;CN=${line(organizerName)}:mailto:${organizerEmail}`,
    ...(attendeeEmail ? [`ATTENDEE;RSVP=TRUE:mailto:${attendeeEmail}`] : []),
    "END:VEVENT", "END:VCALENDAR", "",
  ].join("\r\n");
}

export async function meetPage(sf, ref, agency, apiBase) {
  const l = ref ? await listingById(sf, ref) : null;
  const title = l ? `${l.title} · ${l.reference}` : agency.name;
  return `<!doctype html><html lang="pt"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Meet me · ${esc(agency.name)}</title>
<style>
:root{--bg:#f6f3ee;--card:#fff;--ink:#222;--muted:#666;--brand:#7a2e2e}
@media (prefers-color-scheme:dark){:root{--bg:#161412;--card:#221f1c;--ink:#eee;--muted:#aaa;--brand:#e08a7a}}
body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.5 system-ui,sans-serif}
main{max-width:480px;margin:24px auto;padding:0 16px}
.card{background:var(--card);border-radius:12px;padding:24px;box-shadow:0 1px 3px #0002}
h1{font-size:20px;margin:0 0 4px}p.sub{color:var(--muted);margin:0 0 20px}
label{display:block;font-size:14px;margin:12px 0 4px}
input,select,textarea{width:100%;box-sizing:border-box;padding:10px;border:1px solid #8884;border-radius:8px;font:inherit;background:transparent;color:inherit}
button{margin-top:20px;width:100%;padding:12px;border:0;border-radius:8px;background:var(--brand);color:#fff;font:600 16px system-ui;cursor:pointer}
.hp{position:absolute;left:-9999px}#msg{margin-top:16px}
</style></head><body><main><div class="card">
<h1>Meet me</h1><p class="sub">${esc(title)}</p>
<form id="f">
<input type="hidden" name="listingRef" value="${esc(l?.reference || "")}">
<input class="hp" name="website" tabindex="-1" autocomplete="off">
<label>First name<input name="firstName" required></label>
<label>Last name<input name="lastName" required></label>
<label>Email<input name="email" type="email"></label>
<label>Phone<input name="phone" type="tel" placeholder="+351 9xx xxx xxx"></label>
<label>When suits you? (Lisbon time)<input name="when" type="datetime-local" required></label>
<label>How<select name="channel"><option value="phone">Phone call</option><option value="video">Video call</option></select></label>
<label>Anything we should know?<textarea name="message" rows="3"></textarea></label>
<button>Request a call</button>
</form><div id="msg" role="status"></div></div></main>
<script>
document.getElementById("f").addEventListener("submit", async (e) => {
  e.preventDefault();
  const data = Object.fromEntries(new FormData(e.target));
  if (!data.email && !data.phone) { msg.textContent = "Please give an email or a phone number."; return; }
  msg.textContent = "Booking…";
  const r = await fetch(${JSON.stringify(apiBase + "/meet")}, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(data) });
  const out = await r.json().catch(() => ({}));
  if (!r.ok) { msg.textContent = out.error || "Something went wrong. Please call us."; return; }
  e.target.remove();
  msg.innerHTML = "<p><b>Done.</b> " + out.agent + " will call you on " + out.whenText + ".</p>" +
    '<p><a href="data:text/calendar;charset=utf-8,' + encodeURIComponent(out.ics) + '" download="casa-douro-call.ics">Add to my calendar</a></p>';
});
</script></body></html>`;
}

// Drop-in button: <script src="https://…/meet/button.js" data-listing="CD-2026-011"></script>
export function buttonScript(apiBase) {
  return `(function(){var s=document.currentScript;var ref=s.getAttribute("data-listing")||"";
var a=document.createElement("a");a.href=${JSON.stringify(apiBase + "/meet?listing=")}+encodeURIComponent(ref);a.target="_blank";a.rel="noopener";
a.textContent=s.getAttribute("data-label")||"Meet me";
a.style.cssText="display:inline-block;padding:10px 18px;border-radius:8px;background:#7a2e2e;color:#fff;font:600 15px system-ui,sans-serif;text-decoration:none";
s.parentNode.insertBefore(a,s);})();`;
}

export async function bookMeeting(sf, req, agency) {
  if (req.website) return { status: 200, body: { ok: true } }; // honeypot: bots fill hidden field
  const firstName = String(req.firstName || "").trim().slice(0, 40);
  const lastName = String(req.lastName || "").trim().slice(0, 80);
  const email = String(req.email || "").trim().slice(0, 80);
  const phone = String(req.phone || "").trim().slice(0, 40);
  if (!lastName || !(email || phone)) return { status: 400, body: { error: "Name and an email or phone are required" } };
  if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { status: 400, body: { error: "Email looks wrong" } };

  const start = lisbonToUtc(req.when);
  if (!start || start < new Date(Date.now() + 30 * 60_000) || start > new Date(Date.now() + 60 * 86_400_000)) {
    return { status: 400, body: { error: "Pick a time between 30 minutes and 60 days from now" } };
  }
  const end = new Date(start.getTime() + CALL_MINUTES * 60_000);
  const channel = req.channel === "video" ? "Video call" : "Phone call";

  const listing = req.listingRef ? await listingById(sf, String(req.listingRef)) : null;

  // Existing lead (same email or phone, not converted) or a new one
  const match = [email && `Email = ${soqlString(email)}`, phone && `Phone = ${soqlString(phone)}`].filter(Boolean).join(" OR ");
  let lead = (await sf.query(`SELECT Id, OwnerId, Owner.Name, Owner.Email FROM Lead WHERE IsConverted = false AND (${match}) ORDER BY CreatedDate DESC LIMIT 1`))[0];
  if (!lead) {
    const created = await sf.create("Lead", {
      FirstName: firstName, LastName: lastName, Company: `${firstName} ${lastName}`.trim(),
      Email: email || null, Phone: phone || null, LeadSource: "Website",
      Description: String(req.message || "").slice(0, 2000) || null,
      Property_of_Interest__c: listing?.salesforceId ?? null,
    });
    lead = (await sf.query(`SELECT Id, OwnerId, Owner.Name, Owner.Email FROM Lead WHERE Id = ${soqlString(created.id)}`))[0];
  }

  const subject = `${channel}: ${firstName} ${lastName}${listing ? ` · ${listing.reference}` : ""}`.slice(0, 255);
  const description = [
    `Requested via Meet me (${channel.toLowerCase()}).`,
    listing && `Property: ${listing.title} (${listing.reference})`,
    phone && `Phone: ${phone}`, email && `Email: ${email}`,
    req.message && `Message: ${String(req.message).slice(0, 1000)}`,
  ].filter(Boolean).join("\n");

  const event = await sf.create("Event", {
    Subject: subject,
    StartDateTime: start.toISOString(),
    EndDateTime: end.toISOString(),
    WhoId: lead.Id,
    OwnerId: lead.OwnerId, // the lead owner (agent) gets the call in their calendar
    Description: description,
    Location: channel === "Video call" ? "Video call (link sent by the agent)" : phone || "Phone",
    ShowAs: "Busy",
  });

  const whenText = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, dateStyle: "full", timeStyle: "short" }).format(start) + " (Lisbon)";
  const agentName = lead.Owner?.Name || agency.name;
  const ics = buildIcs({
    start, end, uid: `${event.id}@casadouro`,
    summary: `${channel} with ${agency.name}${listing ? ` · ${listing.reference}` : ""}`,
    description: `${agentName} from ${agency.name} will contact you.${listing ? `\nProperty: ${listing.title}` : ""}\n${agency.phone}`,
    organizerName: agentName, organizerEmail: lead.Owner?.Email || agency.email, attendeeEmail: email || null,
  });
  return { status: 201, body: { ok: true, leadId: lead.Id, eventId: event.id, agent: agentName, whenText, ics } };
}
