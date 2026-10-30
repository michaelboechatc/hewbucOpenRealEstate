// Casa Douro website. Data: live from the listing API when it answers, else the snapshot
// baked in at deploy time (data/*.json, exported from Salesforce by site/build.mjs).
const CFG = window.CASA_DOURO || {};
const API = (CFG.apiUrl || "").replace(/\/+$/, "");

const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const eur = (n) => (n == null ? "" : new Intl.NumberFormat("pt-PT", { style: "currency", currency: "EUR", maximumFractionDigits: 0 }).format(n));

const PT = {
  Apartment: "Apartamento", House: "Moradia", Land: "Terreno", Commercial: "Loja / Comércio", Garage: "Garagem",
  Pool: "Piscina", Garden: "Jardim", Parking: "Garagem", Elevator: "Elevador",
  "Air conditioning": "Ar condicionado", "Central heating": "Aquecimento central", "Terrace / balcony": "Terraço / varanda",
  Furnished: "Mobilado", "Sea / river view": "Vista mar / rio", "Equipped kitchen": "Cozinha equipada",
};
const pt = (v) => PT[v] || v || "";

const ENERGY = { "A+": "#0b8a3e", A: "#2aa549", B: "#8bc34a", "B-": "#c0d33a", C: "#ffd31a", D: "#f9a825", E: "#ef6c00", F: "#d32f2f", Exempt: "#777" };
const DARK_TEXT = new Set(["B", "B-", "C", "D"]); // light backgrounds need dark text
const energyBadge = (r) => (r ? `<span class="energy" style="background:${ENERGY[r] || "#777"};color:${DARK_TEXT.has(r) ? "#2a2522" : "#fff"}" title="Classe energética">${esc(r === "Exempt" ? "Isento" : r)}</span>` : "");

async function getJson(livePath, fallback) {
  if (API) {
    try {
      const r = await fetch(API + livePath, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(2500) });
      if (r.ok) return await r.json();
    } catch { /* fall back to snapshot */ }
  }
  const r = await fetch(fallback);
  return r.ok ? r.json() : [];
}
const listings = () => getJson("/public/listings", "data/listings.json");
const services = () => getJson("/public/services", "data/services.json");

// ---------- illustration (listings without approved photos get a drawn facade) ----------
function hash(s) { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; }
export function art(l, { big = false } = {}) {
  const h = hash(l.reference);
  const skies = [["#f6d9b8", "#f3eee6"], ["#cfe0ea", "#f3eee6"], ["#f2c7b5", "#f6efe6"], ["#d9d2ea", "#f3eee6"]];
  const walls = ["#efe3d0", "#e7d4c0", "#f3efe7", "#e9dccb", "#dfe6ea"];
  const [s1, s2] = skies[h % skies.length];
  const wall = walls[(h >> 3) % walls.length];
  const tile = ["#2f5d9e", "#1f4e5f", "#7a2e2e"][(h >> 5) % 3];
  const type = l.propertyType;
  let building = "";
  if (type === "House") {
    building = `<path d="M110 150 L200 80 L290 150 Z" fill="#7a2e2e"/><rect x="122" y="148" width="156" height="92" fill="${wall}"/>
      <rect x="185" y="190" width="30" height="50" rx="14" fill="${tile}"/>
      <rect x="138" y="168" width="30" height="26" fill="${tile}" opacity=".85"/><rect x="232" y="168" width="30" height="26" fill="${tile}" opacity=".85"/>
      <rect x="250" y="92" width="14" height="30" fill="#5d2323"/>`;
  } else if (type === "Commercial") {
    building = `<rect x="95" y="90" width="210" height="150" fill="${wall}"/><rect x="95" y="90" width="210" height="18" fill="${tile}"/>
      <rect x="110" y="170" width="180" height="70" fill="#2a2522" opacity=".85"/><rect x="120" y="178" width="76" height="54" fill="#cfe0ea"/>
      <rect x="204" y="178" width="76" height="54" fill="#cfe0ea"/>
      ${[0, 1, 2, 3, 4].map((i) => `<rect x="${112 + i * 38}" y="120" width="24" height="34" fill="${tile}" opacity=".7"/>`).join("")}`;
  } else {
    const floors = 4 + (h % 3);
    const top = 240 - floors * 30;
    let win = "";
    for (let f = 0; f < floors; f++) for (let c = 0; c < 3; c++) {
      win += `<rect x="${140 + c * 42}" y="${top + 10 + f * 30}" width="22" height="18" rx="2" fill="${tile}" opacity="${0.6 + ((h >> (f + c)) & 1) * 0.3}"/>`;
    }
    building = `<rect x="125" y="${top}" width="150" height="${floors * 30}" fill="${wall}"/>
      <rect x="125" y="${top - 8}" width="150" height="8" fill="#7a2e2e"/>${win}
      ${(l.features || []).includes("Terrace / balcony") ? `<rect x="134" y="${top + 52}" width="132" height="4" fill="#2a2522" opacity=".6"/>` : ""}`;
  }
  const river = (l.features || []).some((f) => /view/i.test(f)) || /Gaia|Ribeira|Foz|Cais/i.test(l.title || "");
  return `<svg viewBox="0 0 400 250" preserveAspectRatio="xMidYMid slice" role="img" aria-label="${esc(l.title)}">
    <defs><linearGradient id="g${h}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${s1}"/><stop offset="1" stop-color="${s2}"/></linearGradient></defs>
    <rect width="400" height="250" fill="url(#g${h})"/>
    <circle cx="${60 + (h % 80)}" cy="62" r="22" fill="#c9a24b" opacity=".55"/>
    <path d="M0 200 Q100 170 200 195 T400 185 V250 H0Z" fill="#d6cbbb" opacity=".6"/>
    ${building}
    <rect y="238" width="400" height="12" fill="${river ? "#2f5d9e" : "#bfb3a3"}" opacity="${river ? ".75" : ".6"}"/>
    ${river ? `<path d="M0 244 q25 -5 50 0 t50 0 t50 0 t50 0 t50 0 t50 0 t50 0 t50 0" stroke="#c9a24b" stroke-width="2" fill="none"/>` : ""}
    ${big ? `<text x="388" y="22" text-anchor="end" font-family="Inter, sans-serif" font-size="10" fill="#2a2522" opacity=".5">Ilustração · fotos reais no anúncio</text>` : ""}
  </svg>`;
}

// Approved photo (l.cover / l.photos come from photos/<ref>/index.json via the API), else the illustration
const photo = (src, alt, eager) => `<img src="${esc(src)}" alt="${esc(alt)}" ${eager ? 'fetchpriority="high"' : 'loading="lazy"'} decoding="async">`;
const media = (l, { big = false } = {}) => (l.cover ? photo(l.cover, l.title, big) : art(l, { big }));

// ---------- pieces ----------
const priceText = (l) => (l.operation === "rent" ? `${eur(l.price)}/mês` : eur(l.price));
const kindText = (l) => [pt(l.propertyType), l.typology].filter(Boolean).join(" ");

function card(l) {
  return `<a class="card" href="imovel.html?ref=${encodeURIComponent(l.reference)}">
    <div class="media">${media(l)}
      <div class="badges">${l.operation === "rent" ? `<span class="badge rent">Arrendar</span>` : `<span class="badge">Comprar</span>`}
      ${l.status === "Reserved" ? `<span class="badge reserved">Reservado</span>` : ""}</div></div>
    <div class="body">
      <div class="price">${esc(priceText(l))}</div>
      <strong>${esc(l.title)}</strong>
      <div class="meta">${esc(kindText(l))} · ${esc(l.netArea)} m² · ${esc(l.zone)} ${energyBadge(l.energyRating)}</div>
    </div></a>`;
}

export const meetUrl = (ref) => (API ? `${API}/meet${ref ? `?listing=${encodeURIComponent(ref)}` : ""}` : "#contacto");

// ---------- pages ----------
export async function homePage() {
  const all = await listings();
  const el = document.getElementById("featured");
  const featured = all.filter((l) => l.status !== "Reserved").slice(0, 6);
  el.innerHTML = featured.length ? featured.map(card).join("") : `<div class="empty">Novos imóveis em breve.</div>`;
  const hero = document.getElementById("hero-art");
  if (hero && all[0]) hero.innerHTML = media(all.find((l) => l.propertyType === "House") || all[0], { big: true });
  document.querySelectorAll("[data-meet]").forEach((a) => (a.href = meetUrl()));
}

export async function listPage() {
  const all = await listings();
  const params = new URLSearchParams(location.search);
  const state = { op: params.get("op") || "all", zone: "", typ: "" };
  const zones = [...new Set(all.map((l) => l.zone).filter(Boolean))].sort();
  const typs = [...new Set(all.map((l) => l.typology).filter(Boolean))].sort();
  const f = document.getElementById("filters");
  f.innerHTML = `
    ${[["all", "Todos"], ["sale", "Comprar"], ["rent", "Arrendar"]].map(([v, t]) => `<button data-op="${v}" aria-pressed="${state.op === v}">${t}</button>`).join("")}
    <select id="zone" aria-label="Zona"><option value="">Todas as zonas</option>${zones.map((z) => `<option>${esc(z)}</option>`).join("")}</select>
    <select id="typ" aria-label="Tipologia"><option value="">Todas as tipologias</option>${typs.map((t) => `<option>${esc(t)}</option>`).join("")}</select>`;
  const render = () => {
    const rows = all.filter((l) => (state.op === "all" || l.operation === state.op) && (!state.zone || l.zone === state.zone) && (!state.typ || l.typology === state.typ));
    document.getElementById("list").innerHTML = rows.length ? rows.map(card).join("") : `<div class="empty">Sem imóveis com estes filtros. <a href="${meetUrl()}">Fale connosco</a>: temos imóveis que ainda não estão online.</div>`;
    document.getElementById("count").textContent = `${rows.length} imóve${rows.length === 1 ? "l" : "is"}`;
  };
  f.addEventListener("click", (e) => {
    const b = e.target.closest("button[data-op]"); if (!b) return;
    state.op = b.dataset.op; f.querySelectorAll("button[data-op]").forEach((x) => x.setAttribute("aria-pressed", x === b)); render();
  });
  f.querySelector("#zone").addEventListener("change", (e) => { state.zone = e.target.value; render(); });
  f.querySelector("#typ").addEventListener("change", (e) => { state.typ = e.target.value; render(); });
  render();
}

export async function detailPage() {
  const ref = new URLSearchParams(location.search).get("ref");
  const l = (await listings()).find((x) => x.reference === ref);
  const el = document.getElementById("detail");
  if (!l) { el.innerHTML = `<div class="empty">Este imóvel já não está disponível. <a href="imoveis.html">Ver todos</a></div>`; return; }
  document.title = `${l.title} · Casa Douro Imóveis`;
  const facts = [
    ["Tipo", kindText(l)], ["Área útil", l.netArea && `${l.netArea} m²`],
    ["Casas de banho", l.bathrooms], ["Piso", l.floor], ["Zona", l.zone], ["Referência", l.reference],
  ].filter(([, v]) => v != null && v !== "");
  el.innerHTML = `
    <div>
      <div class="media" id="main-photo">${media(l, { big: true })}</div>
      ${l.photos?.length > 1 ? `<div class="thumbs" role="group" aria-label="Fotografias">${l.photos.map((u, i) =>
        `<button type="button" data-src="${esc(u)}" aria-label="Fotografia ${i + 1} de ${l.photos.length}" aria-pressed="${i === 0}">${photo(u, "", false)}</button>`).join("")}</div>` : ""}
      <h1 style="margin-top:20px">${esc(l.title)}</h1>
      <div class="meta">${esc(l.zone)} · Classe energética ${energyBadge(l.energyRating)}</div>
      <div class="facts">${facts.map(([k, v]) => `<div class="fact"><small>${esc(k)}</small><strong>${esc(v)}</strong></div>`).join("")}</div>
      <p id="desc">${esc(l.description?.pt)}</p>
      ${l.features?.length ? `<h3>Características</h3><ul class="tags">${l.features.map((f) => `<li>${esc(pt(f))}</li>`).join("")}</ul>` : ""}
    </div>
    <aside class="aside">
      <div class="price">${esc(priceText(l))}</div>
      <div class="meta">${l.operation === "rent" ? "Arrendamento" : "Venda"}${l.status === "Reserved" ? " · <strong>Reservado</strong>" : ""}</div>
      <a class="btn" href="${meetUrl(l.reference)}" target="_blank" rel="noopener">📅 Meet me: marcar chamada</a>
      <a class="btn ghost" href="servicos.html">Vender ou arrendar o seu imóvel?</a>
      <p class="meta" style="margin-top:14px">Escolha a hora; o agente liga-lhe ou envia link de vídeo. Recebe o convite para o calendário de imediato.</p>
    </aside>`;
  el.querySelector(".thumbs")?.addEventListener("click", (e) => {
    const b = e.target.closest("button[data-src]"); if (!b) return;
    el.querySelector("#main-photo").innerHTML = photo(b.dataset.src, l.title, true);
    el.querySelectorAll(".thumbs button").forEach((x) => x.setAttribute("aria-pressed", x === b));
  });
}

export async function servicesPage() {
  // Stripe redirects back with ?pago=1 after a successful payment
  if (new URLSearchParams(location.search).get("pago") === "1") {
    const ok = document.createElement("div");
    ok.className = "paid";
    ok.setAttribute("role", "status");
    ok.innerHTML = "<strong>Pagamento recebido, obrigado.</strong> Enviámos o recibo para o seu email e entramos em contacto em 1 dia útil.";
    document.querySelector("main .wrap")?.prepend(ok);
    history.replaceState(null, "", location.pathname);
  }
  const all = await services();
  const el = document.getElementById("services");
  el.innerHTML = all.length
    ? all.map((s) => `<div class="service">
        <h3>${esc(s.name)}</h3><div class="price">${eur(s.price)}</div><p>${esc(s.description)}</p>
        ${s.payUrl
          ? `<a class="btn" href="${esc(s.payUrl)}" rel="noopener">Pagar agora</a><span class="note">Pagamento seguro via Stripe · cartão, MB WAY, Multibanco</span>`
          : `<a class="btn ghost" href="${meetUrl()}" target="_blank" rel="noopener">Pedir este serviço</a><span class="note">Pagamento online em breve</span>`}
      </div>`).join("")
    : `<div class="empty">Serviços em breve.</div>`;
}
