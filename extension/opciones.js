const $ = (id) => document.getElementById(id);
const avisar = (texto) => ($("aviso").textContent = texto);
const boton = (texto, accion) => {
  const b = document.createElement("button");
  b.textContent = texto;
  b.addEventListener("click", accion);
  return b;
};

async function listar() {
  const reglas = await api("/reglas");
  $("reglas").replaceChildren(...reglas.map((r) => {
    const li = document.createElement("li");
    li.append(`${r.nombre}: ${r.minutos} min (${r.objetivos.join(", ")}) `,
      boton("Editar", () => {
        $("nombre").value = r.nombre;
        $("minutos").value = r.minutos;
        $("objetivos").value = r.objetivos.join(", ");
      }),
      boton("Borrar", async () => {
        if (!confirm(`¿Borrar ${r.nombre}?`)) return;
        await api(`/reglas/${r.id}`, "DELETE");
        await listar();
      }));
    return li;
  }));
}

$("conectar").addEventListener("click", async () => {
  await browser.storage.local.set({
    url: $("url").value.trim().replace(/\/+$/, ""), clave: $("clave").value.trim() });
  listar().then(() => avisar("Conectado"), (e) => avisar(e.message));
});

$("guardar").addEventListener("click", async () => {
  try {
    await api("/reglas", "POST", {
      nombre: $("nombre").value,
      minutos: Number($("minutos").value),
      objetivos: $("objetivos").value.split(",").map((o) => o.trim()).filter(Boolean),
    });
    await listar();
    avisar("Regla guardada");
  } catch (e) {
    avisar(typeof e.message === "string" ? e.message : "Revisa los datos");
  }
});

browser.storage.local.get(["url", "clave"]).then(({ url, clave }) => {
  if (url) $("url").value = url;
  if (clave) $("clave").value = clave;
  listar().catch((e) => avisar(e.message));
});
