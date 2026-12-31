async function api(ruta, metodo = "GET", cuerpo) {
  const { url, clave } = await browser.storage.local.get(["url", "clave"]);
  if (!url || !clave) throw new Error("Configura la URL y la clave en las opciones");
  const r = await fetch(url + ruta, {
    method: metodo,
    headers: { "Content-Type": "application/json", "x-api-key": clave },
    body: cuerpo && JSON.stringify(cuerpo),
  });
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).detail || `Error ${r.status}`);
  return r.json();
}
