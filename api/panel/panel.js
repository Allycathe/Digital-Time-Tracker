const $ = (id) => document.getElementById(id);
const PAUSA_MS = 5 * 60000; // menos que esto entre reproducciones = misma sesión
const graficos = {};
let datos = [];

// --- fechas (zona horaria del navegador) ---
const inicioDe = {
  dia: (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()),
  semana: (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7)),
  mes: (d) => new Date(d.getFullYear(), d.getMonth(), 1),
};
function anterior(fecha, tipo) {
  const d = new Date(fecha);
  if (tipo === "mes") {
    const ultimo = new Date(d.getFullYear(), d.getMonth(), 0).getDate();
    d.setMonth(d.getMonth() - 1, Math.min(d.getDate(), ultimo));
  } else d.setDate(d.getDate() - (tipo === "semana" ? 7 : 1));
  return d;
}

// --- cálculos ---
const segundos = (lista, desde, hasta) =>
  lista.reduce((t, s) => t + Math.max(0, Math.min(s.fin, hasta) - Math.max(s.inicio, desde)) / 1000, 0);
const texto = (s) => `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min`;
const agrupar = (lista, campo) => Object.groupBy(lista, (s) => s[campo]);

// Une reproducciones cercanas de la misma app y dispositivo
function unir(lista) {
  const ultimas = {}, salida = [];
  for (const s of lista) {
    const k = s.app + "|" + s.dispositivo, u = ultimas[k];
    if (u && s.inicio - u.fin < PAUSA_MS) {
      u.fin = Math.max(u.fin, s.fin);
      u.activo += (s.fin - s.inicio) / 1000;
    } else salida.push((ultimas[k] = { ...s, activo: (s.fin - s.inicio) / 1000 }));
  }
  return salida;
}

function porHora(lista, desde) {
  const horas = Array(24).fill(0);
  for (const s of lista) {
    let t = Math.max(s.inicio, desde);
    while (t < s.fin) {
      const d = new Date(t);
      const corte = Math.min(s.fin, t + 3600000 - (d.getMinutes() * 60000 + d.getSeconds() * 1000 + d.getMilliseconds()));
      horas[d.getHours()] += (corte - t) / 60000;
      t = corte;
    }
  }
  return horas;
}

// --- pantalla ---
function dibujar(id, type, labels, datasets, apilado = false) {
  graficos[id]?.destroy();
  const options = apilado ? { scales: { x: { stacked: true }, y: { stacked: true } } } : {};
  graficos[id] = new Chart($(id), { type, data: { labels, datasets }, options });
}
function tabla(id, filas) {
  $(id).replaceChildren(...filas.map((fila) => {
    const tr = document.createElement("tr");
    tr.append(...fila.map((v) => Object.assign(document.createElement("td"), { textContent: v })));
    return tr;
  }));
}

function mostrar() {
  const ahora = new Date();
  $("resumen").innerHTML = [["dia", "Hoy", "ayer"], ["semana", "Esta semana", "la semana pasada"], ["mes", "Este mes", "el mes pasado"]]
    .map(([tipo, titulo, previo]) => {
      const desde = inicioDe[tipo](ahora);
      const actual = segundos(datos, desde, ahora);
      // se compara hasta el mismo momento del periodo anterior
      const hasta = anterior(ahora, tipo);
      const antes = segundos(datos, inicioDe[tipo](hasta), hasta);
      const cambio = antes ? `${actual > antes ? "▲ subió" : "▼ bajó"} ${texto(Math.abs(actual - antes))} vs. ${previo}` : `Sin datos de ${previo}`;
      return `<section><h2>${titulo}</h2><div class="num">${texto(actual)}</div><div>${cambio}</div></section>`;
    }).join("");

  const desde = +inicioDe[$("periodo").value](ahora);
  const delPeriodo = datos.filter((s) => s.fin > desde);
  const apps = Object.entries(agrupar(delPeriodo, "app"));
  dibujar("torta", "pie", apps.map(([a]) => a), [{ data: apps.map(([, l]) => segundos(l, desde, ahora) / 60) }]);
  dibujar("horas", "bar", [...Array(24).keys()], [{ label: "min", data: porHora(delPeriodo, desde) }]);
  tabla("apps", [["App", "Tiempo", "Veces"], ...apps.map(([a, l]) => [a, texto(segundos(l, desde, ahora)), unir(l).length])]);

  const dias = [...Array(30)].map((_, i) => new Date(ahora.getFullYear(), ahora.getMonth(), ahora.getDate() - 29 + i));
  dibujar("dias", "bar", dias.map((d) => `${d.getDate()}/${d.getMonth() + 1}`),
    Object.entries(agrupar(datos, "dispositivo")).map(([label, l]) => ({
      label, data: dias.map((d) => segundos(l, d, new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)) / 60),
    })), true);

  const hoy = inicioDe.dia(ahora);
  const hora = (t) => new Date(t).toLocaleTimeString("es-CL", { hour: "2-digit", minute: "2-digit" });
  tabla("sesiones", [["Inicio", "App", "Dispositivo", "Min"],
    ...unir(datos.filter((s) => s.fin > hoy)).map((s) => [hora(s.inicio), s.app, s.dispositivo, Math.round(s.activo / 60)])]);
}

async function cargar() {
  let clave = localStorage.getItem("clave") || prompt("API key de Foco");
  const r = await fetch("/historial", { headers: { "x-api-key": clave || "" } });
  if (!r.ok) {
    localStorage.removeItem("clave");
    $("resumen").textContent = `Error ${r.status}. Recarga para reintentar.`;
    return;
  }
  localStorage.setItem("clave", clave);
  datos = (await r.json()).map((s) => ({ ...s, inicio: Date.parse(s.inicio), fin: Date.parse(s.fin) }));
  mostrar();
}

$("periodo").addEventListener("change", mostrar);
cargar();