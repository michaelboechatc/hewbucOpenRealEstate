// Owner photo upload (upload.html?ref=CD-…&t=<token>). The link comes from the agent (POST /photos/link).
// Each photo is decoded and redrawn on a canvas, max 2048 px, and saved as a new JPEG: the original
// file's EXIF (GPS position, camera, date) never leaves the device. Then it goes straight to S3 with a
// presigned URL from the listing API, into a private "incoming" area that the agent reviews.
const API = ((window.CASA_DOURO || {}).apiUrl || "").replace(/\/+$/, "");
const q = new URLSearchParams(location.search);
const REF = q.get("ref") || "";
const TOKEN = q.get("t") || "";
const MAX_EDGE = 2048;
const BATCH = 40; // files per upload-url request (API limit)
let maxBytes = 15 * 1024 * 1024;

const $ = (id) => document.getElementById(id);
const items = []; // {id, name, state: reading|ready|uploading|done|error, blob, thumb, progress, error}
let seq = 0;
let busy = false;

function problem(text) {
  $("problem").textContent = text;
  $("problem").hidden = !text;
}

async function api(path, init) {
  const r = await fetch(API + path, { ...init, headers: { "content-type": "application/json", ...(init?.headers || {}) } });
  const body = await r.json().catch(() => ({}));
  return { status: r.status, body };
}

const fmtDate = (iso) => new Intl.DateTimeFormat("pt-PT", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));

async function start() {
  if (!API || !REF || !TOKEN) {
    $("intro").textContent = "";
    return problem("Este link está incompleto. Use o link que a agência lhe enviou.");
  }
  let r;
  try {
    r = await api(`/photos/session?ref=${encodeURIComponent(REF)}&t=${encodeURIComponent(TOKEN)}`);
  } catch {
    $("intro").textContent = "";
    return problem("Sem ligação. Verifique a internet e recarregue a página.");
  }
  if (r.status !== 200) {
    $("intro").textContent = "";
    if (r.body.reason === "expired") return problem("Este link expirou. Peça um novo link à agência: +351 220 000 100.");
    if (r.status === 404) return problem("Não encontrámos este imóvel. Contacte a agência.");
    return problem("Este link não é válido. Use o link que a agência lhe enviou.");
  }
  maxBytes = r.body.maxBytes || maxBytes;
  $("intro").innerHTML = "";
  $("intro").append("Imóvel ", Object.assign(document.createElement("strong"), { textContent: r.body.title }), ` (${r.body.ref}). Link válido até ${fmtDate(r.body.expiresAt)}.`);
  $("picker").hidden = false;
}

// ---------- decode + resize + re-encode ----------
const isHeic = (f) => /hei[cf]/i.test(f.type) || /\.hei[cf]$/i.test(f.name);

async function decode(file) {
  // createImageBitmap applies the EXIF orientation ("from-image"), so the pixels are upright
  if ("createImageBitmap" in window) {
    try { return await createImageBitmap(file, { imageOrientation: "from-image" }); } catch { /* try <img> */ }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = "async";
    img.src = url;
    await img.decode(); // <img> also honours EXIF orientation in current browsers
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function toJpeg(file) {
  const src = await decode(file);
  const w = src.width || src.naturalWidth, h = src.height || src.naturalHeight;
  const scale = Math.min(1, MAX_EDGE / Math.max(w, h));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(h * scale);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fff"; // transparent PNGs get a white background
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(src, 0, 0, canvas.width, canvas.height);
  src.close?.();
  for (const quality of [0.85, 0.7, 0.55]) {
    const blob = await new Promise((res) => canvas.toBlob(res, "image/jpeg", quality));
    if (blob && blob.size <= maxBytes) return blob;
  }
  throw new Error("too big");
}

function readError(file) {
  if (isHeic(file)) return "Este navegador não abre fotos HEIC. No iPhone, use o Safari, ou mude em Definições → Câmara → Formatos → Mais compatível.";
  if (!/^image\//.test(file.type)) return "Não é uma fotografia.";
  return "Não foi possível abrir esta foto.";
}

// One photo at a time: phones run out of memory decoding many 12 MP photos at once
let chain = Promise.resolve();
function add(files) {
  for (const file of files) {
    const it = { id: ++seq, name: file.name, state: "reading", progress: 0 };
    items.push(it);
    render();
    chain = chain.then(async () => {
      if (!items.includes(it)) return;
      try {
        it.blob = await toJpeg(file);
        it.thumb = URL.createObjectURL(it.blob);
        it.state = "ready";
      } catch {
        it.state = "error";
        it.error = readError(file);
      }
      render();
    });
  }
}

// ---------- upload ----------
function put(url, headers, blob, onProgress) {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open("PUT", url);
    for (const [k, v] of Object.entries(headers)) x.setRequestHeader(k, v);
    x.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    x.onload = () => (x.status >= 200 && x.status < 300 ? resolve() : reject(new Error(`S3 ${x.status}`)));
    x.onerror = () => reject(new Error("network"));
    x.send(blob);
  });
}

async function send() {
  const ready = items.filter((i) => i.state === "ready");
  if (!ready.length || busy) return;
  busy = true;
  problem("");
  render();
  try {
    for (let b = 0; b < ready.length; b += BATCH) {
      const batch = ready.slice(b, b + BATCH);
      const r = await api("/photos/upload-url", {
        method: "POST",
        body: JSON.stringify({ ref: REF, t: TOKEN, files: batch.map((i) => ({ name: i.name, type: "image/jpeg", size: i.blob.size })) }),
      });
      if (r.status === 401) throw new Error(r.body.reason === "expired" ? "Este link expirou entretanto. Peça um novo link à agência." : "Este link não é válido.");
      if (r.status !== 200) throw new Error(r.body.error || "Não foi possível preparar o envio.");
      // 3 uploads in parallel
      let next = 0;
      await Promise.all([0, 1, 2].map(async () => {
        while (next < batch.length) {
          const k = next++;
          const it = batch[k], u = r.body.uploads[k];
          it.state = "uploading";
          render();
          try {
            await put(u.url, u.headers, it.blob, (p) => { it.progress = p; render(); });
            it.state = "done";
            it.failed = false;
          } catch {
            it.state = "ready"; // can be sent again
            it.failed = true;
          }
          render();
        }
      }));
    }
    if (items.some((i) => i.failed && i.state === "ready")) problem("Algumas fotos não foram enviadas. Verifique a ligação e carregue em Enviar fotos de novo.");
  } catch (e) {
    problem(e.message);
  } finally {
    busy = false;
    render();
  }
  const sent = items.filter((i) => i.state === "done").length;
  if (sent && !items.some((i) => ["ready", "reading", "uploading"].includes(i.state))) {
    $("done-text").textContent = `Recebemos ${sent} foto${sent === 1 ? "" : "s"}. A agência vai revê-las e avisa quando estiverem publicadas.`;
    $("picker").hidden = true;
    $("done").hidden = false;
  }
}

// ---------- view ----------
const LABEL = { reading: "A preparar…", ready: "Pronta", uploading: "A enviar…", done: "Enviada ✓" };
function render() {
  const ul = $("shots");
  ul.replaceChildren(...items.filter((i) => i.state !== "done" || !$("picker").hidden).map((it) => {
    const li = document.createElement("li");
    if (it.state === "error") {
      li.className = "error";
      li.innerHTML = `<span class="state"></span>`;
      li.querySelector(".state").textContent = `${it.name}: ${it.error}`;
    } else {
      if (it.thumb) li.append(Object.assign(document.createElement("img"), { src: it.thumb, alt: it.name }));
      const s = Object.assign(document.createElement("span"), { className: "state", textContent: it.failed && it.state === "ready" ? "Falhou, tentar de novo" : LABEL[it.state] });
      li.append(s);
      if (it.state === "uploading") li.append(Object.assign(document.createElement("span"), { className: "bar", style: `width:${Math.round(it.progress * 100)}%` }));
    }
    if (!busy && ["ready", "error"].includes(it.state)) {
      const rm = Object.assign(document.createElement("button"), { className: "rm", type: "button", textContent: "×", title: "Retirar" });
      rm.setAttribute("aria-label", `Retirar ${it.name}`);
      rm.onclick = () => { items.splice(items.indexOf(it), 1); if (it.thumb) URL.revokeObjectURL(it.thumb); render(); };
      li.append(rm);
    }
    return li;
  }));
  const ready = items.filter((i) => i.state === "ready").length;
  const reading = items.filter((i) => i.state === "reading").length;
  $("send").disabled = busy || !ready || reading > 0;
  $("send").textContent = ready ? `Enviar ${ready} foto${ready === 1 ? "" : "s"}` : "Enviar fotos";
  $("status").textContent = busy ? "A enviar, não feche esta página…" : reading ? `A preparar ${reading}…` : "";
}

// ---------- wire up ----------
$("files").addEventListener("change", (e) => { add([...e.target.files]); e.target.value = ""; });
const drop = $("drop");
drop.addEventListener("dragover", (e) => { e.preventDefault(); drop.classList.add("over"); });
drop.addEventListener("dragleave", () => drop.classList.remove("over"));
drop.addEventListener("drop", (e) => { e.preventDefault(); drop.classList.remove("over"); add([...e.dataTransfer.files]); });
$("send").addEventListener("click", send);
$("more").addEventListener("click", () => {
  for (const it of items.splice(0)) if (it.thumb) URL.revokeObjectURL(it.thumb);
  $("done").hidden = true;
  $("picker").hidden = false;
  render();
});
window.addEventListener("beforeunload", (e) => { if (busy) e.preventDefault(); });
start();
