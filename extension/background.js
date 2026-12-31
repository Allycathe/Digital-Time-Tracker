const CADA_MS = 5000;
const sesiones = new Map(); // dominio -> sesión abierta

function dominio(url) {
  if (!url?.startsWith("http")) return null;
  return new URL(url).hostname.replace(/^(www|m)\./, "");
}

function bloquear(tabId, sitio) {
  browser.tabs.update(tabId, { url: `bloqueado.html?sitio=${encodeURIComponent(sitio)}` });
}

// Cuenta: la pestaña que estás mirando y las que suenan (video de fondo)
async function sitiosEnUso() {
  const sitios = new Set();
  const ventana = await browser.windows.getLastFocused();
  if (ventana.focused && (await browser.idle.queryState(60)) === "active") {
    const [activa] = await browser.tabs.query({ active: true, windowId: ventana.id });
    sitios.add(dominio(activa?.url));
  }
  for (const t of await browser.tabs.query({ audible: true })) sitios.add(dominio(t.url));
  sitios.delete(null);
  return sitios;
}

async function latido() {
  const ahora = new Date();
  const enUso = await sitiosEnUso();
  for (const sitio of new Set([...sesiones.keys(), ...enUso])) {
    let s = sesiones.get(sitio);
    if (s && ahora - new Date(s.fin) > 3 * CADA_MS) s = undefined; // hubo suspensión
    if (!s) {
      if (!enUso.has(sitio)) { sesiones.delete(sitio); continue; }
      s = { id: crypto.randomUUID(), dispositivo: "navegador", objetivo: sitio,
            inicio: ahora.toISOString() };
    }
    s.fin = ahora.toISOString();
    if (enUso.has(sitio)) sesiones.set(sitio, s);
    else sesiones.delete(sitio); // último envío y se cierra

    api("/sesiones", "PUT", s).then(async (r) => {
      if (!r.bloquear) return;
      sesiones.delete(sitio);
      for (const t of await browser.tabs.query({})) {
        if (dominio(t.url) === sitio) bloquear(t.id, sitio);
      }
    }).catch((e) => console.warn("Foco:", e.message));
  }
}

// Al entrar a un sitio, se consulta antes de contar
browser.tabs.onUpdated.addListener(async (tabId, cambio) => {
  const sitio = dominio(cambio.url);
  if (!sitio) return;
  try {
    const r = await api(`/estado?objetivo=${encodeURIComponent(sitio)}`);
    if (r.bloquear) bloquear(tabId, sitio);
  } catch (e) {
    console.warn("Foco:", e.message);
  }
});

setInterval(latido, CADA_MS);
