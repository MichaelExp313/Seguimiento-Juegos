"use strict";
/* =====================================================================
   Mapas de juego con anotaciones
   Cada juego puede tener varios mapas. Las marcas (puntos, trazos y
   textos) se guardan como datos aparte, en coordenadas de la imagen,
   así se pueden mover, editar o borrar cuando quieras.
   Este archivo se carga antes que app.js y usa sus utilidades
   (h, $, uid, norm, toast, commit, save, shareBlob) al ejecutarse.
   ===================================================================== */

const MAP_MAX = 2800;   // lado máximo de la imagen del mapa (px)
const THUMB_MAX = 480;  // lado máximo de la miniatura
const MAP_COLORS = ["#ff3b30", "#ff9500", "#ffcc00", "#34c759", "#00c7be", "#007aff", "#af52de", "#ff2d92", "#ffffff", "#1c1c1e"];
const PIN_ICONS = ["📍", "⭐", "❓", "❗", "💎", "🗝️", "⚔️", "👹", "💰", "📦", "🏠", "🚩", "🧪", "🔒"];
const MAP_TOOLS = [
  { id: "pan",   icon: "✋", label: "Mover" },
  { id: "pin",   icon: "📍", label: "Punto" },
  { id: "pen",   icon: "✏️", label: "Lápiz" },
  { id: "zone",  icon: "🖍️", label: "Zona" },
  { id: "text",  icon: "🔤", label: "Texto" },
  { id: "erase", icon: "🧽", label: "Borrar" }
];
const MAP_FONT = '"Bricolage Grotesque",system-ui,-apple-system,"Segoe UI",sans-serif';

/* ---------- Datos ---------- */
function normMark(a) {
  if (!a || typeof a !== "object") return null;
  const num = v => Number.isFinite(+v) ? +v : 0;
  const color = /^#[0-9a-f]{6}$/i.test(a.color) ? a.color : "#ff3b30";
  const id = String(a.id || uid());
  if (a.type === "pin") return { id, type: "pin", x: num(a.x), y: num(a.y), color,
    icon: typeof a.icon === "string" ? a.icon.slice(0, 8) : "📍", label: String(a.label || "").slice(0, 80),
    note: String(a.note || ""), done: !!a.done };
  if (a.type === "text") return { id, type: "text", x: num(a.x), y: num(a.y), color,
    text: String(a.text || ""), size: Math.max(1, num(a.size) || 24) };
  if (a.type === "stroke" && Array.isArray(a.pts) && a.pts.length >= 2) return { id, type: "stroke",
    kind: a.kind === "zone" ? "zone" : "pen", color, w: Math.max(0.2, num(a.w) || 4), pts: a.pts.map(num) };
  return null;
}
function normMap(m) {
  if (!m || typeof m !== "object" || typeof m.img !== "string" || !m.img.startsWith("data:image/")) return null;
  return {
    id: String(m.id || uid()),
    name: String(m.name || "Mapa").slice(0, 60),
    img: m.img,
    thumb: typeof m.thumb === "string" && m.thumb.startsWith("data:image/") ? m.thumb : null,
    w: Number(m.w) || 0, h: Number(m.h) || 0,
    marks: Array.isArray(m.marks) ? m.marks.map(normMark).filter(Boolean) : [],
    created: Number(m.created) || Date.now(),
    updated: Number(m.updated) || Date.now()
  };
}
function mapSearchText(g) {
  return (g.maps || []).map(m => [m.name, ...m.marks.map(a => [a.label, a.note, a.text].filter(Boolean).join(" "))].join(" ")).join(" ");
}

/* ---------- Imágenes ---------- */
function loadImg(src) {
  return new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });
}
async function shrinkMap(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await loadImg(url);
    const s = Math.min(1, MAP_MAX / Math.max(img.width, img.height));
    const c = document.createElement("canvas");
    c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, 0, 0, c.width, c.height);
    return { img: c.toDataURL("image/jpeg", 0.86), w: c.width, h: c.height };
  } finally { URL.revokeObjectURL(url); }
}
// Dibuja el mapa con sus marcas en un lienzo del tamaño que se pida
function renderMapCanvas(m, img, maxSide, quality) {
  const s = Math.min(1, maxSide / Math.max(m.w, m.h));
  const c = document.createElement("canvas");
  c.width = Math.round(m.w * s); c.height = Math.round(m.h * s);
  const ctx = c.getContext("2d");
  drawScene(ctx, img, m.marks, { s, tx: 0, ty: 0, k: 1 }, { pinR: Math.max(7, Math.max(c.width, c.height) / 70) });
  return c;
}
async function makeThumb(m, img) {
  img = img || await loadImg(m.img);
  return renderMapCanvas(m, img, THUMB_MAX).toDataURL("image/jpeg", 0.75);
}

/* ---------- Dibujo ---------- */
function isLight(hex) {
  const n = parseInt(hex.slice(1), 16), r = n >> 16, g = (n >> 8) & 255, b = n & 255;
  return (r * 299 + g * 587 + b * 114) / 1000 > 150;
}
function textLines(a) { return (a.text || " ").split("\n"); }
function textBox(ctx, a) {
  ctx.save();
  ctx.font = `800 ${a.size}px ${MAP_FONT}`;
  const lines = textLines(a);
  const w = Math.max(...lines.map(l => ctx.measureText(l).width), a.size * 0.5);
  ctx.restore();
  const hgt = lines.length * a.size * 1.15;
  return { x0: a.x - w / 2, x1: a.x + w / 2, y0: a.y - hgt / 2, y1: a.y + hgt / 2 };
}
function drawStroke(ctx, a) {
  const p = a.pts;
  ctx.save();
  ctx.globalAlpha = a.kind === "zone" ? 0.4 : 1;
  ctx.strokeStyle = a.color; ctx.lineWidth = a.w;
  ctx.lineCap = "round"; ctx.lineJoin = "round";
  ctx.beginPath(); ctx.moveTo(p[0], p[1]);
  if (p.length === 2) ctx.lineTo(p[0] + 0.01, p[1]);
  for (let i = 2; i < p.length; i += 2) ctx.lineTo(p[i], p[i + 1]);
  ctx.stroke();
  ctx.restore();
}
function drawText(ctx, a, selected) {
  ctx.save();
  ctx.font = `800 ${a.size}px ${MAP_FONT}`;
  ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.lineJoin = "round";
  ctx.lineWidth = a.size / 5;
  ctx.strokeStyle = isLight(a.color) ? "rgba(0,0,0,.85)" : "rgba(255,255,255,.92)";
  ctx.fillStyle = a.color;
  const lines = textLines(a);
  lines.forEach((l, i) => {
    const y = a.y + (i - (lines.length - 1) / 2) * a.size * 1.15;
    ctx.strokeText(l, a.x, y); ctx.fillText(l, a.x, y);
  });
  if (selected) {
    const b = textBox(ctx, a), pad = a.size * 0.2;
    ctx.setLineDash([a.size * 0.25, a.size * 0.2]); ctx.lineWidth = Math.max(1, a.size / 14);
    ctx.strokeStyle = "#fff"; ctx.strokeRect(b.x0 - pad, b.y0 - pad, b.x1 - b.x0 + 2 * pad, b.y1 - b.y0 + 2 * pad);
  }
  ctx.restore();
}
// Los puntos se dibujan siempre al mismo tamaño en pantalla (x, y en px de pantalla)
function drawPin(ctx, x, y, a, R, selected) {
  ctx.save();
  if (a.done) ctx.globalAlpha = 0.5;
  const cy = y - R * 1.55;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.bezierCurveTo(x - R * 0.35, y - R * 0.45, x - R, cy + R * 0.55, x - R, cy);
  ctx.arc(x, cy, R, Math.PI, 0);
  ctx.bezierCurveTo(x + R, cy + R * 0.55, x + R * 0.35, y - R * 0.45, x, y);
  ctx.closePath();
  ctx.shadowColor = "rgba(0,0,0,.45)"; ctx.shadowBlur = R * 0.5; ctx.shadowOffsetY = R * 0.12;
  ctx.fillStyle = a.color; ctx.fill();
  ctx.shadowColor = "transparent";
  ctx.lineWidth = Math.max(1.5, R * 0.16); ctx.strokeStyle = selected ? "#ffe066" : "#fff"; ctx.stroke();
  ctx.font = `${R * 1.05}px ${MAP_FONT}`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.fillStyle = "#fff";
  ctx.fillText(a.icon || "📍", x, cy + R * 0.06);
  if (a.done) {
    ctx.globalAlpha = 1;
    ctx.beginPath(); ctx.arc(x + R * 0.8, cy - R * 0.75, R * 0.48, 0, Math.PI * 2);
    ctx.fillStyle = "#34c759"; ctx.fill(); ctx.lineWidth = R * 0.1; ctx.strokeStyle = "#fff"; ctx.stroke();
    ctx.fillStyle = "#fff"; ctx.font = `800 ${R * 0.6}px ${MAP_FONT}`; ctx.fillText("✓", x + R * 0.8, cy - R * 0.72);
  }
  if (a.label) {
    const fs = Math.max(9, R * 0.78);
    ctx.font = `700 ${fs}px ${MAP_FONT}`;
    const txt = a.label.length > 28 ? a.label.slice(0, 27) + "…" : a.label;
    const w = ctx.measureText(txt).width + fs * 0.9, hh = fs * 1.5, ly = y + fs * 0.35;
    ctx.globalAlpha = a.done ? 0.6 : 0.92;
    ctx.fillStyle = "rgba(14,16,32,.85)";
    if (ctx.roundRect) { ctx.beginPath(); ctx.roundRect(x - w / 2, ly, w, hh, hh / 2); ctx.fill(); }
    else ctx.fillRect(x - w / 2, ly, w, hh);
    ctx.globalAlpha = a.done ? 0.7 : 1;
    ctx.fillStyle = "#fff"; ctx.fillText(txt, x, ly + hh / 2 + 0.5);
  }
  ctx.restore();
}
function drawScene(ctx, img, marks, v, o = {}) {
  const { s, tx, ty, k = 1 } = v;
  ctx.setTransform(k * s, 0, 0, k * s, k * tx, k * ty);
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = "high";
  if (img) ctx.drawImage(img, 0, 0);
  for (const a of marks) {
    if (a.type === "stroke") drawStroke(ctx, a);
    else if (a.type === "text") drawText(ctx, a, a.id === o.sel);
  }
  ctx.setTransform(k, 0, 0, k, 0, 0);
  for (const a of marks) {
    if (a.type !== "pin" || (o.hideDone && a.done && a.id !== o.sel)) continue;
    drawPin(ctx, a.x * s + tx, a.y * s + ty, a, o.pinR || 15, a.id === o.sel);
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
}

/* ---------- Sección de mapas en la tarjeta del juego ---------- */
function addMapButton(g) {
  const f = h("input", { type: "file", accept: "image/*", hidden: true });
  f.addEventListener("change", async () => {
    const file = f.files[0]; f.value = "";
    if (!file) return;
    toast("Preparando el mapa…");
    try {
      const r = await shrinkMap(file);
      const m = normMap({ id: uid(), name: `Mapa ${g.maps.length + 1}`, ...r, marks: [], created: Date.now() });
      m.thumb = await makeThumb(m);
      g.maps.push(m);
      commit(g);
      toast("Mapa añadido. Púlsalo para marcar puntos, dibujar o escribir.");
    } catch { toast("No se pudo leer esa imagen."); }
  });
  return h("label", { class: "smallbtn filelabel", title: "Añadir un mapa al juego" }, "🗺️ Añadir mapa", f);
}
function mapsSection(g) {
  if (!g.maps || !g.maps.length) return null;
  return h("div", { class: "maps" },
    h("div", { class: "mapshead" }, "🗺️ Mapas", h("span", { class: "hint" }, "Pulsa un mapa para editarlo")),
    h("div", { class: "mapgrid" }, g.maps.map(m => {
      const pins = m.marks.filter(a => a.type === "pin"), done = pins.filter(a => a.done).length;
      return h("button", { class: "mapthumb", type: "button", title: "Abrir el editor del mapa", onclick: () => openMapEditor(g, m) },
        h("img", { src: m.thumb || m.img, alt: m.name, loading: "lazy" }),
        h("span", { class: "mapname" }, hl(m.name)),
        pins.length ? h("span", { class: "mapbadge" }, `📍 ${done}/${pins.length}`) : null);
    })));
}

/* =====================================================================
   Editor de mapas
   ===================================================================== */
const ME = {
  open: false, g: null, m: null, img: null, marks: [], orig: null,
  tool: "pan", color: "#ff3b30", sizes: { pen: 5, zone: 34, text: 24 },
  s: 1, tx: 0, ty: 0, fitS: 1, dpr: 1, vw: 0, vh: 0,
  undo: [], redo: [], dirty: false, sel: null, hideDone: false,
  ptrs: new Map(), act: null, pinch: null, raf: 0, pushed: false, el: null, sheetClose: null
};
const PIN_R = 15;

function buildEditor() {
  if (ME.el) return;
  const el = ME.el = {};
  el.canvas = h("canvas", { class: "me-canvas" });
  el.ctx = el.canvas.getContext("2d");
  el.name = h("input", { type: "text", class: "me-name", maxlength: "60", "aria-label": "Nombre del mapa" });
  el.name.addEventListener("input", () => { ME.dirty = true; });
  el.undoBtn = h("button", { class: "me-btn", title: "Deshacer (Ctrl+Z)", "aria-label": "Deshacer", onclick: undoMap }, "↶");
  el.redoBtn = h("button", { class: "me-btn", title: "Rehacer (Ctrl+Y)", "aria-label": "Rehacer", onclick: redoMap }, "↷");
  el.listBtn = h("button", { class: "me-btn", title: "Lista de puntos", "aria-label": "Lista de puntos", onclick: openListSheet }, "📋");
  el.menu = h("div", { class: "me-menu", hidden: true },
    h("button", { onclick: () => { hideMenu(); shareMap(); } }, "📤 Compartir imagen del mapa"),
    h("button", { onclick: () => { hideMenu(); fitView(); } }, "⤢ Ajustar a la pantalla"),
    h("button", { onclick: () => { hideMenu(); discardMap(); } }, "↩️ Descartar cambios"),
    h("button", { class: "red", onclick: () => { hideMenu(); deleteMap(); } }, "🗑️ Borrar mapa"));
  const hideMenu = () => { el.menu.hidden = true; };
  el.moreBtn = h("button", { class: "me-btn", title: "Más opciones", "aria-label": "Más opciones",
    onclick: e => { e.stopPropagation(); el.menu.hidden = !el.menu.hidden; } }, "⋯");

  el.tools = h("div", { class: "me-tools", role: "toolbar", "aria-label": "Herramientas" },
    MAP_TOOLS.map(t => h("button", { class: "me-tool", "data-tool": t.id, title: t.label, onclick: () => setTool(t.id) },
      h("span", { class: "ti" }, t.icon), h("span", { class: "tl" }, t.label))));
  el.swatches = h("div", { class: "me-swatches" }, MAP_COLORS.map(c =>
    h("button", { class: "me-sw", "data-color": c, style: `background:${c}`, title: "Color", "aria-label": "Color " + c,
      onclick: () => { ME.color = c; updateToolbar(); } })));
  el.size = h("input", { type: "range", min: "1", max: "80", class: "me-size", "aria-label": "Grosor" });
  el.size.addEventListener("input", () => { if (ME.sizes[ME.tool] != null) ME.sizes[ME.tool] = +el.size.value; updateToolbar(); });
  el.sizeDot = h("span", { class: "me-dot" });
  el.opts = h("div", { class: "me-opts" }, el.swatches, h("div", { class: "me-sizebox" }, el.sizeDot, el.size));
  el.help = h("div", { class: "me-help" });

  el.sheet = h("div", { class: "me-sheet", hidden: true });
  el.stage = h("div", { class: "me-stage" }, el.canvas,
    h("div", { class: "me-zoom" },
      h("button", { class: "me-btn", title: "Acercar", "aria-label": "Acercar", onclick: () => zoomBy(1.4) }, "+"),
      h("button", { class: "me-btn", title: "Alejar", "aria-label": "Alejar", onclick: () => zoomBy(1 / 1.4) }, "−"),
      h("button", { class: "me-btn", title: "Ajustar", "aria-label": "Ajustar a la pantalla", onclick: fitView }, "⤢")),
    el.help, el.sheet);

  el.root = h("div", { class: "mapeditor", hidden: true, role: "dialog", "aria-modal": "true", "aria-label": "Editor de mapa" },
    h("div", { class: "me-top" },
      h("button", { class: "me-done", onclick: () => closeMapEditor(true) }, "✓ Listo"),
      el.name, el.undoBtn, el.redoBtn, el.listBtn,
      h("div", { class: "me-morewrap" }, el.moreBtn, el.menu)),
    el.stage,
    h("div", { class: "me-bottom" }, el.opts, el.tools));
  document.body.append(el.root);

  // Gestos
  const c = el.canvas;
  c.addEventListener("pointerdown", onDown);
  c.addEventListener("pointermove", onMove);
  c.addEventListener("pointerup", onUp);
  c.addEventListener("pointercancel", onUp);
  c.addEventListener("wheel", e => { e.preventDefault(); zoomAt(localPt(e), Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0018))); }, { passive: false });
  c.addEventListener("contextmenu", e => e.preventDefault());
  el.root.addEventListener("click", e => { if (!el.menu.hidden && !el.menu.contains(e.target)) el.menu.hidden = true; });
  new ResizeObserver(resizeCanvas).observe(el.stage);

  document.addEventListener("keydown", onEditorKey, true);
  window.addEventListener("popstate", () => { if (ME.open) closeMapEditor(true, true); });
  // Guarda en segundo plano si se cierra o se oculta la app con el editor abierto
  const persistSoon = () => { if (ME.open && ME.dirty) persistEditor(); };
  window.addEventListener("pagehide", persistSoon);
  window.onAndroidPause = persistSoon; // la app Android avisa al pasar a segundo plano
  document.addEventListener("visibilitychange", () => { if (document.hidden) persistSoon(); });
}

async function openMapEditor(g, m) {
  buildEditor();
  Object.assign(ME, {
    open: true, g, m, img: null, marks: JSON.parse(JSON.stringify(m.marks)),
    orig: JSON.stringify({ name: m.name, marks: m.marks }),
    undo: [], redo: [], dirty: false, sel: null, act: null, pinch: null
  });
  ME.ptrs.clear();
  ME.el.name.value = m.name;
  ME.el.root.hidden = false;
  ME.el.menu.hidden = true;
  closeSheet(true);
  document.documentElement.classList.add("me-lock");
  if (!ME.pushed) { history.pushState({ mapEditor: true }, ""); ME.pushed = true; }
  setTool(m.marks.length ? "pan" : "pin");
  resizeCanvas();
  try { ME.img = await loadImg(m.img); } catch { toast("No se pudo abrir el mapa."); return closeMapEditor(false); }
  if (!m.w || !m.h) { m.w = ME.img.naturalWidth; m.h = ME.img.naturalHeight; }
  fitView();
}

function persistEditor() {
  const { g, m } = ME;
  m.name = ME.el.name.value.trim() || m.name;
  m.marks = JSON.parse(JSON.stringify(ME.marks));
  m.updated = Date.now();
  if (g) touch(g);
  save();
}

async function closeMapEditor(keep, fromPop) {
  if (!ME.open) return;
  closeSheet();
  const { g, m } = ME;
  const changed = ME.dirty;
  ME.open = false;
  ME.el.root.hidden = true;
  document.documentElement.classList.remove("me-lock");
  if (ME.pushed) { ME.pushed = false; if (!fromPop) history.back(); }
  if (keep && changed) {
    persistEditor();
    try { m.thumb = await makeThumb(m, ME.img); } catch {}
    commit(g);
    toast("Mapa guardado");
  } else if (!keep) {
    render();
  }
}

function discardMap() {
  if (ME.dirty && !confirm("¿Descartar todos los cambios hechos en este mapa desde que lo abriste?")) return;
  const o = JSON.parse(ME.orig);
  ME.m.name = o.name; ME.m.marks = o.marks;
  save();
  closeMapEditor(false);
}

function deleteMap() {
  const { g, m } = ME;
  const idx = g.maps.indexOf(m);
  ME.dirty = false;
  closeMapEditor(false);
  if (idx < 0) return;
  g.maps.splice(idx, 1);
  commit(g);
  toast(`Mapa “${m.name}” borrado`, () => { g.maps.splice(Math.min(idx, g.maps.length), 0, m); commit(g); });
}

async function shareMap() {
  if (!ME.img) return;
  const m = { ...ME.m, marks: ME.marks };
  const c = renderMapCanvas(m, ME.img, MAP_MAX);
  const blob = await new Promise(r => c.toBlob(r, "image/jpeg", 0.9));
  if (!blob) return toast("No se pudo preparar la imagen.");
  const name = (ME.el.name.value.trim() || m.name);
  shareBlob(blob, `${safeName(ME.g.title)}-${safeName(name)}.jpg`, ME.g.title, `${ME.g.title} · ${name}`);
}

/* ---------- Vista: zoom y desplazamiento ---------- */
function resizeCanvas() {
  if (!ME.el) return;
  const r = ME.el.stage.getBoundingClientRect();
  const dpr = Math.min(window.devicePixelRatio || 1, 3);
  const prevW = ME.vw, prevH = ME.vh;
  ME.vw = r.width; ME.vh = r.height; ME.dpr = dpr;
  ME.el.canvas.width = Math.round(r.width * dpr);
  ME.el.canvas.height = Math.round(r.height * dpr);
  if (ME.img && prevW && prevH) { // mantener el centro al girar el móvil
    ME.tx += (r.width - prevW) / 2; ME.ty += (r.height - prevH) / 2;
    ME.fitS = computeFit();
  }
  draw();
}
function computeFit() {
  const m = ME.m; if (!m || !m.w) return 1;
  return Math.min(ME.vw / m.w, ME.vh / m.h) * 0.96;
}
function fitView() {
  if (!ME.img) return;
  ME.fitS = computeFit();
  ME.s = ME.fitS;
  ME.tx = (ME.vw - ME.m.w * ME.s) / 2;
  ME.ty = (ME.vh - ME.m.h * ME.s) / 2;
  draw();
}
function clampScale(s) { return Math.min(Math.max(s, ME.fitS * 0.5), Math.max(ME.fitS * 16, 6)); }
function clampView() {
  const m = ME.m, keep = 80;
  const w = m.w * ME.s, hh = m.h * ME.s;
  ME.tx = Math.min(Math.max(ME.tx, keep - w), ME.vw - keep);
  ME.ty = Math.min(Math.max(ME.ty, keep - hh), ME.vh - keep);
}
function zoomAt(p, f) {
  if (!ME.img) return;
  const ip = toImg(p);
  ME.s = clampScale(ME.s * f);
  ME.tx = p.x - ip.x * ME.s; ME.ty = p.y - ip.y * ME.s;
  clampView(); draw();
}
function zoomBy(f) { zoomAt({ x: ME.vw / 2, y: ME.vh / 2 }, f); }
function centerOn(x, y, minScale) {
  ME.s = clampScale(Math.max(ME.s, minScale || 0));
  ME.tx = ME.vw / 2 - x * ME.s; ME.ty = ME.vh / 2 - y * ME.s;
  clampView(); draw();
}
function clampImg(ip) { return { x: Math.min(Math.max(ip.x, 0), ME.m.w), y: Math.min(Math.max(ip.y, 0), ME.m.h) }; }
function toImg(p) { return { x: (p.x - ME.tx) / ME.s, y: (p.y - ME.ty) / ME.s }; }
function toScreen(x, y) { return { x: x * ME.s + ME.tx, y: y * ME.s + ME.ty }; }
function localPt(e) { const r = ME.el.canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }

function draw() {
  if (!ME.el || ME.raf) return;
  ME.raf = requestAnimationFrame(() => {
    ME.raf = 0;
    const ctx = ME.el.ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, ME.el.canvas.width, ME.el.canvas.height);
    if (!ME.img) return;
    drawScene(ctx, ME.img, ME.marks, { s: ME.s, tx: ME.tx, ty: ME.ty, k: ME.dpr }, { pinR: PIN_R, sel: ME.sel, hideDone: ME.hideDone });
  });
}

/* ---------- Herramientas ---------- */
const TOOL_HELP = {
  pan: "Arrastra para moverte · pellizca o usa la rueda para hacer zoom · arrastra un punto o texto para moverlo",
  pin: "Toca el mapa para poner un punto de interés · toca un punto para editarlo",
  pen: "Dibuja con el dedo o el ratón · usa dos dedos para moverte",
  zone: "Pinta encima para resaltar una zona · usa dos dedos para moverte",
  text: "Toca donde quieras escribir · toca un texto para editarlo",
  erase: "Pasa por encima de lo que quieras borrar"
};
function setTool(t) {
  ME.tool = t; ME.sel = null;
  updateToolbar(); draw();
}
function updateToolbar() {
  const el = ME.el, t = ME.tool;
  el.tools.querySelectorAll(".me-tool").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.tool === t)));
  el.swatches.querySelectorAll(".me-sw").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.color === ME.color)));
  el.opts.hidden = t === "pan" || t === "erase";
  const hasSize = ME.sizes[t] != null;
  el.size.parentElement.hidden = !hasSize;
  if (hasSize) {
    el.size.value = ME.sizes[t];
    const d = Math.min(ME.sizes[t], 34);
    Object.assign(el.sizeDot.style, { width: d + "px", height: d + "px", background: ME.color, opacity: t === "zone" ? 0.45 : 1 });
  }
  if (el.help.dataset.tool !== t) {
    el.help.dataset.tool = t;
    el.help.textContent = TOOL_HELP[t];
    el.help.classList.remove("fade");
    clearTimeout(ME.helpTimer);
    ME.helpTimer = setTimeout(() => el.help.classList.add("fade"), 4000);
  }
  el.canvas.dataset.tool = t;
  el.undoBtn.disabled = !ME.undo.length;
  el.redoBtn.disabled = !ME.redo.length;
  const pins = ME.marks.filter(a => a.type === "pin").length;
  el.listBtn.textContent = pins ? `📋 ${pins}` : "📋";
}

/* ---------- Historial ---------- */
function snapshot() { return JSON.stringify(ME.marks); }
function pushHistory(snap) {
  ME.undo.push(snap || snapshot());
  if (ME.undo.length > 80) ME.undo.shift();
  ME.redo = []; ME.dirty = true;
  updateToolbar();
}
function undoMap() {
  if (!ME.undo.length) return;
  closeSheet(true);
  ME.redo.push(snapshot()); ME.marks = JSON.parse(ME.undo.pop());
  ME.sel = null; ME.dirty = true; updateToolbar(); draw();
}
function redoMap() {
  if (!ME.redo.length) return;
  closeSheet(true);
  ME.undo.push(snapshot()); ME.marks = JSON.parse(ME.redo.pop());
  ME.sel = null; ME.dirty = true; updateToolbar(); draw();
}

/* ---------- Detección de elementos ---------- */
function pinAt(p) {
  for (let i = ME.marks.length - 1; i >= 0; i--) {
    const a = ME.marks[i];
    if (a.type !== "pin" || (ME.hideDone && a.done)) continue;
    const s = toScreen(a.x, a.y);
    if (Math.hypot(p.x - s.x, p.y - (s.y - PIN_R * 1.55)) < PIN_R * 1.35) return a;
  }
  return null;
}
function textAt(ip, tol = 0) {
  for (let i = ME.marks.length - 1; i >= 0; i--) {
    const a = ME.marks[i];
    if (a.type !== "text") continue;
    const b = textBox(ME.el.ctx, a);
    if (ip.x >= b.x0 - tol && ip.x <= b.x1 + tol && ip.y >= b.y0 - tol && ip.y <= b.y1 + tol) return a;
  }
  return null;
}
function segDist(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy;
  const t = l ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l)) : 0;
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
}
function strokeHit(a, ip, tol) {
  const p = a.pts, r = a.w / 2 + tol;
  if (p.length === 2) return Math.hypot(ip.x - p[0], ip.y - p[1]) < r;
  for (let i = 2; i < p.length; i += 2) if (segDist(ip.x, ip.y, p[i - 2], p[i - 1], p[i], p[i + 1]) < r) return true;
  return false;
}
function eraseAt(p) {
  const ip = toImg(p), tol = 12 / ME.s;
  const hitPin = pinAt(p);
  const keep = ME.marks.filter(a =>
    !(a === hitPin || (a.type === "text" && textAt(ip, tol) === a) || (a.type === "stroke" && strokeHit(a, ip, tol))));
  if (keep.length === ME.marks.length) return false;
  if (!ME.act.snap) ME.act.snap = snapshot();
  ME.marks = keep; draw();
  return true;
}

/* ---------- Gestos ---------- */
function onDown(e) {
  if (!ME.img) return;
  if (e.pointerType === "mouse" && e.button === 2) return;
  try { ME.el.canvas.setPointerCapture(e.pointerId); } catch {}
  const p = localPt(e);
  ME.ptrs.set(e.pointerId, p);
  if (!ME.el.sheet.hidden && ME.sheetKind !== "list" && ME.ptrs.size === 1) { closeSheet(); return; } // primer toque: cerrar el panel
  if (ME.ptrs.size === 2) { cancelAct(); startPinch(); return; }
  if (ME.ptrs.size > 2 || ME.pinch) return;

  const ip = toImg(p), t = ME.tool;
  const base = { start: p, moved: false, id: e.pointerId };
  if (e.pointerType === "mouse" && e.button === 1) { ME.act = { ...base, type: "pan", t0: { x: ME.tx, y: ME.ty } }; return; }

  const pin = (t === "pan" || t === "pin") ? pinAt(p) : null;
  const txt = !pin && (t === "pan" || t === "text") ? textAt(ip, 6 / ME.s) : null;
  if (pin) ME.act = { ...base, type: "drag", mark: pin, off: { x: ip.x - pin.x, y: ip.y - pin.y }, snap: snapshot() };
  else if (txt) ME.act = { ...base, type: "drag", mark: txt, off: { x: ip.x - txt.x, y: ip.y - txt.y }, snap: snapshot() };
  else if (t === "pen" || t === "zone") {
    const snap = snapshot();
    const stroke = { id: uid(), type: "stroke", kind: t, color: ME.color, w: ME.sizes[t] / ME.s, pts: [r1(ip.x), r1(ip.y)] };
    ME.marks.push(stroke);
    ME.act = { ...base, type: "draw", stroke, snap, last: p };
    draw();
  } else if (t === "erase") {
    ME.act = { ...base, type: "erase", snap: null };
    eraseAt(p);
  } else {
    ME.act = { ...base, type: "tap", t0: { x: ME.tx, y: ME.ty } }; // pan, punto o texto: tocar o arrastrar para moverse
  }
}
const r1 = v => Math.round(v * 10) / 10;

function onMove(e) {
  if (!ME.ptrs.has(e.pointerId)) return;
  const p = localPt(e);
  ME.ptrs.set(e.pointerId, p);
  if (ME.pinch) return doPinch();
  const a = ME.act; if (!a || a.id !== e.pointerId) return;
  const dist = Math.hypot(p.x - a.start.x, p.y - a.start.y);
  if (dist > 5) a.moved = true;
  if (a.type === "tap" || a.type === "pan") {
    if (!a.moved) return;
    ME.tx = a.t0.x + p.x - a.start.x; ME.ty = a.t0.y + p.y - a.start.y;
    clampView(); draw();
  } else if (a.type === "drag") {
    if (!a.moved) return;
    const ip = toImg(p);
    const q = clampImg({ x: ip.x - a.off.x, y: ip.y - a.off.y });
    a.mark.x = q.x; a.mark.y = q.y;
    ME.sel = a.mark.id; draw();
  } else if (a.type === "draw") {
    const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
    for (const ev of evs.length ? evs : [e]) {
      const q = localPt(ev);
      if (Math.hypot(q.x - a.last.x, q.y - a.last.y) < 1.5) continue;
      const ip = toImg(q);
      a.stroke.pts.push(r1(ip.x), r1(ip.y)); a.last = q;
    }
    draw();
  } else if (a.type === "erase") {
    eraseAt(p);
  }
}

function onUp(e) {
  if (!ME.ptrs.has(e.pointerId)) return;
  ME.ptrs.delete(e.pointerId);
  if (ME.pinch) { if (ME.ptrs.size < 2) ME.pinch = null; return; }
  const a = ME.act; if (!a || a.id !== e.pointerId) return;
  ME.act = null;
  const p = localPt(e), ip = clampImg(toImg(p));
  if (a.type === "drag") {
    if (a.moved) { pushHistory(a.snap); ME.sel = null; draw(); }
    else if (a.mark.type === "pin") openPinSheet(a.mark, null);
    else openTextSheet(a.mark, null);
  } else if (a.type === "draw") {
    pushHistory(a.snap);
  } else if (a.type === "erase") {
    if (a.snap) pushHistory(a.snap);
  } else if (a.type === "tap" && !a.moved && e.type !== "pointercancel") {
    if (ME.tool === "pin") {
      const snap = snapshot();
      const pin = { id: uid(), type: "pin", x: ip.x, y: ip.y, color: ME.color, icon: ME.lastIcon || "📍", label: "", note: "", done: false };
      ME.marks.push(pin); draw();
      openPinSheet(pin, snap);
    } else if (ME.tool === "text") {
      const snap = snapshot();
      const t = { id: uid(), type: "text", x: ip.x, y: ip.y, color: ME.color, text: "", size: ME.sizes.text / ME.s };
      ME.marks.push(t);
      openTextSheet(t, snap);
    }
  }
  updateToolbar();
}

function cancelAct() {
  const a = ME.act; ME.act = null;
  if (!a) return;
  if (a.type === "draw") {
    if (a.stroke.pts.length > 8) pushHistory(a.snap);     // ya había un trazo de verdad: se queda
    else ME.marks = ME.marks.filter(x => x !== a.stroke); // era el primer dedo de un pellizco
  } else if (a.type === "drag" && a.moved) pushHistory(a.snap);
  else if (a.type === "erase" && a.snap) pushHistory(a.snap);
  draw();
}
function startPinch() {
  const [a, b] = [...ME.ptrs.values()];
  ME.pinch = { d0: Math.hypot(a.x - b.x, a.y - b.y) || 1, m0: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, s0: ME.s, tx0: ME.tx, ty0: ME.ty };
}
function doPinch() {
  const P = ME.pinch, [a, b] = [...ME.ptrs.values()];
  if (!a || !b) return;
  const d = Math.hypot(a.x - b.x, a.y - b.y), m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  const ip = { x: (P.m0.x - P.tx0) / P.s0, y: (P.m0.y - P.ty0) / P.s0 };
  ME.s = clampScale(P.s0 * d / P.d0);
  ME.tx = m.x - ip.x * ME.s; ME.ty = m.y - ip.y * ME.s;
  clampView(); draw();
}

function onEditorKey(e) {
  if (!ME.open) return;
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement && document.activeElement.tagName);
  const mod = e.ctrlKey || e.metaKey;
  if (e.key === "Escape") {
    e.stopPropagation(); e.preventDefault();
    if (!ME.el.sheet.hidden) closeSheet(); else if (!ME.el.menu.hidden) ME.el.menu.hidden = true; else closeMapEditor(true);
    return;
  }
  if (typing) return;
  if (mod && e.key.toLowerCase() === "z") { e.preventDefault(); e.shiftKey ? redoMap() : undoMap(); }
  else if (mod && e.key.toLowerCase() === "y") { e.preventDefault(); redoMap(); }
  else if (!mod && (e.key === "+" || e.key === "=")) zoomBy(1.3);
  else if (!mod && e.key === "-") zoomBy(1 / 1.3);
  else if (!mod && e.key === "0") fitView();
  else if (!mod) {
    const i = "123456".indexOf(e.key);
    if (i >= 0) setTool(MAP_TOOLS[i].id);
  }
}

/* ---------- Paneles inferiores ---------- */
function openSheet(kind, content, onClose) {
  closeSheet(true);
  ME.sheetKind = kind;
  ME.sheetClose = onClose || null;
  ME.el.sheet.replaceChildren(content);
  ME.el.sheet.hidden = false;
}
function closeSheet(silent) {
  if (!ME.el || ME.el.sheet.hidden) return;
  const f = ME.sheetClose; ME.sheetClose = null;
  ME.el.sheet.hidden = true; ME.el.sheet.replaceChildren();
  ME.sel = null;
  if (f && !silent) f(); else if (f) f(true);
  updateToolbar(); draw();
}
function colorRow(get, set) {
  const row = h("div", { class: "me-swatches" });
  const paint = () => row.querySelectorAll(".me-sw").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.color === get())));
  MAP_COLORS.forEach(c => row.append(h("button", { class: "me-sw", "data-color": c, style: `background:${c}`, "aria-label": "Color " + c,
    onclick: () => { set(c); paint(); draw(); } })));
  paint();
  return row;
}
// snapNew: estado antes de crear el elemento (si es nuevo); si no, se compara con el de apertura
function finishEdit(snapNew, snapOpen, removeIfEmpty, mark) {
  if (removeIfEmpty) {
    ME.marks = ME.marks.filter(x => x !== mark);
    if (!snapNew) pushHistory(snapOpen); // era uno existente que se ha vaciado: se borra
  } else if (snapNew) pushHistory(snapNew);
  else if (snapshot() !== snapOpen) pushHistory(snapOpen);
  draw();
}

function openPinSheet(pin, snapNew) {
  const snapOpen = snapNew || snapshot();
  ME.sel = pin.id; draw();
  const label = h("input", { type: "text", value: pin.label, maxlength: "80", placeholder: "Nombre (ej. Cofre, Jefe, Llave…)", "aria-label": "Nombre del punto" });
  const note = h("textarea", { rows: "2", value: pin.note, placeholder: "Nota (opcional)", "aria-label": "Nota del punto" });
  const done = h("input", { type: "checkbox", checked: pin.done });
  label.addEventListener("input", () => { pin.label = label.value; draw(); });
  note.addEventListener("input", () => { pin.note = note.value; });
  done.addEventListener("change", () => { pin.done = done.checked; draw(); });
  const icons = h("div", { class: "me-icons" });
  const paintIcons = () => icons.querySelectorAll("button").forEach(b => b.setAttribute("aria-pressed", String(b.textContent === pin.icon)));
  PIN_ICONS.forEach(ic => icons.append(h("button", { type: "button", onclick: () => { pin.icon = ic; ME.lastIcon = ic; paintIcons(); draw(); } }, ic)));
  paintIcons();
  let removed = false;
  const del = () => { removed = true; closeSheet(); };
  const ok = () => closeSheet();
  [label].forEach(x => x.addEventListener("keydown", e => { if (e.key === "Enter") ok(); }));
  openSheet("pin", h("div", { class: "me-form" },
    h("div", { class: "me-formhead" }, h("b", {}, snapNew ? "Nuevo punto de interés" : "Punto de interés"),
      h("button", { class: "me-btn small", "aria-label": "Cerrar", onclick: ok }, "✕")),
    icons, label, note, colorRow(() => pin.color, c => { pin.color = c; ME.color = c; }),
    h("label", { class: "me-check" }, done, " Ya conseguido / hecho"),
    h("div", { class: "me-formacts" },
      h("button", { class: "smallbtn red", onclick: del }, "🗑️ Borrar punto"),
      h("span", { class: "spacer" }),
      h("button", { class: "primary", onclick: ok }, "Listo"))),
    () => finishEdit(snapNew, snapOpen, removed, pin));
  if (snapNew) setTimeout(() => label.focus({ preventScroll: true }), 30);
}

function openTextSheet(t, snapNew) {
  const snapOpen = snapNew || snapshot();
  ME.sel = t.id; draw();
  const ta = h("textarea", { rows: "2", value: t.text, placeholder: "Escribe aquí…", "aria-label": "Texto" });
  ta.addEventListener("input", () => { t.text = ta.value; draw(); });
  const size = h("input", { type: "range", min: "10", max: "90", value: String(Math.round(t.size * ME.s)), "aria-label": "Tamaño del texto" });
  size.addEventListener("input", () => { t.size = +size.value / ME.s; ME.sizes.text = +size.value; draw(); });
  let removed = false;
  const ok = () => closeSheet();
  ta.addEventListener("keydown", e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); ok(); } });
  openSheet("text", h("div", { class: "me-form" },
    h("div", { class: "me-formhead" }, h("b", {}, snapNew ? "Nuevo texto" : "Editar texto"),
      h("button", { class: "me-btn small", "aria-label": "Cerrar", onclick: ok }, "✕")),
    ta, colorRow(() => t.color, c => { t.color = c; ME.color = c; }),
    h("label", { class: "me-check" }, "Tamaño ", size),
    h("div", { class: "me-formacts" },
      h("button", { class: "smallbtn red", onclick: () => { removed = true; closeSheet(); } }, "🗑️ Borrar texto"),
      h("span", { class: "spacer" }),
      h("button", { class: "primary", onclick: ok }, "Listo"))),
    () => finishEdit(snapNew, snapOpen, removed || !t.text.trim(), t));
  setTimeout(() => ta.focus({ preventScroll: true }), 30);
}

function openListSheet() {
  const pins = ME.marks.filter(a => a.type === "pin");
  const hide = h("input", { type: "checkbox", checked: ME.hideDone });
  hide.addEventListener("change", () => { ME.hideDone = hide.checked; draw(); });
  const list = h("div", { class: "me-list" });
  if (!pins.length) list.append(h("p", { class: "hint" }, "Aún no hay puntos. Elige la herramienta 📍 Punto y toca el mapa."));
  const sorted = [...pins].sort((a, b) => (a.done - b.done) || (a.label || "").localeCompare(b.label || "", "es"));
  sorted.forEach(pin => {
    const chk = h("input", { type: "checkbox", checked: pin.done, "aria-label": "Hecho" });
    chk.addEventListener("change", () => { const s = snapshot(); pin.done = chk.checked; pushHistory(s); row.classList.toggle("done", pin.done); draw(); });
    const row = h("div", { class: "me-row" + (pin.done ? " done" : "") },
      chk,
      h("button", { class: "me-rowbtn", onclick: () => { closeSheet(); centerOn(pin.x, pin.y, ME.fitS * 3); ME.sel = pin.id; draw(); setTimeout(() => { ME.sel = null; draw(); }, 1400); } },
        h("span", { class: "me-rowicon", style: `background:${pin.color}` }, pin.icon),
        h("span", { class: "me-rowtxt" }, h("b", {}, pin.label || "Sin nombre"), pin.note ? h("small", {}, pin.note) : null)));
    list.append(row);
  });
  const done = pins.filter(p => p.done).length;
  openSheet("list", h("div", { class: "me-form" },
    h("div", { class: "me-formhead" }, h("b", {}, `Puntos de interés${pins.length ? ` · ${done}/${pins.length} hechos` : ""}`),
      h("button", { class: "me-btn small", "aria-label": "Cerrar", onclick: () => closeSheet() }, "✕")),
    pins.length ? h("label", { class: "me-check" }, hide, " Ocultar en el mapa los ya hechos") : null,
    list));
}
