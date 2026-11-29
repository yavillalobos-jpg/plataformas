// Pruebas automáticas del Agente de Trámites (sin gastar cuota de la API).
// Ejecutar desde la carpeta del proyecto:  node pruebas/pruebas-agente.mjs
// Carga la lógica de agente-tramites.html y simula las respuestas de Gemini.
import fs from "node:fs";
import vm from "node:vm";
import path from "node:path";
import { fileURLToPath } from "node:url";

const aqui = path.dirname(fileURLToPath(import.meta.url));
const html = fs.readFileSync(path.join(aqui, "..", "agente-tramites.html"), "utf8");
let codigo = html.match(/<script type="module">([\s\S]*)<\/script>/)[1];
codigo = codigo.split("/* =====================================================================\n   5. INTERFAZ")[0];
// Acelerar esperas y tiempo límite para las pruebas
codigo = codigo.replace("const TIEMPO_LIMITE_MS = 45000;", "const TIEMPO_LIMITE_MS = 300;")
               .replace("2000 * 2 ** (intento - 1)", "10");
codigo += `
globalThis.__api = {
  ejecutarHerramienta, turnoDelAgente, registros, SYSTEM_PROMPT, funciones,
  estadisticas, CATEGORIAS_FUERA_DE_ALCANCE,
  getMessages: () => messages, resetMessages: () => { messages = []; },
  setModelos: m => { modelosDisponibles = m; },
};`;

// ---------- Simulación del navegador ----------
const ui = { mensajes: [], trazas: [], etapas: [], aprobar: true, aprobaciones: 0 };
const campos = { apiKey: { value: "clave-falsa" }, modelo: { value: "gemini-3.8-flash" } };
let fetchFalso = null;
const contexto = {
  console, setTimeout, clearTimeout, AbortController, JSON, Date, Promise,
  fetch: (...a) => fetchFalso(...a),
  document: { getElementById: id => campos[id] },
  sessionStorage: { _d: {}, getItem(k) { return this._d[k] ?? null; }, setItem(k, v) { this._d[k] = v; } },
  traza: (t, d = "", c = "") => ui.trazas.push({ t, d, c }),
  agregarMensaje: (tipo, texto) => ui.mensajes.push({ tipo, texto }),
  pintarRegistros: () => {},
  etapa: nombre => ui.etapas.push(nombre),
  pedirAprobacion: async () => { ui.aprobaciones++; return { aprobada: ui.aprobar, comentario: ui.aprobar ? "" : "Falta firma" }; },
};
vm.createContext(contexto);
vm.runInContext(codigo, contexto);
const A = contexto.__api;

// ---------- Mini framework de pruebas ----------
let ok = 0, fallos = 0;
async function prueba(nombre, fn) {
  ui.mensajes = []; ui.trazas = []; ui.etapas = []; ui.aprobar = true; ui.aprobaciones = 0;
  try { await fn(); ok++; console.log("  ✔", nombre); }
  catch (e) { fallos++; console.log("  ✘", nombre, "\n     →", e.message); }
}
const igual = (a, b, msg) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${msg}: esperado ${JSON.stringify(b)}, obtenido ${JSON.stringify(a)}`); };
const cierto = (c, msg) => { if (!c) throw new Error(msg); };

// Gemini falso: recibe una lista de "respuestas" (objetos o funciones) y las va entregando
const respuestaJson = (status, cuerpo) => Promise.resolve({ ok: status < 400, status, json: async () => cuerpo });
const texto = t => ({ candidates: [{ content: { role: "model", parts: [{ text: t }] }, finishReason: "STOP" }], usageMetadata: {} });
const llamada = (name, args, id) => ({ candidates: [{ content: { role: "model", parts: [{ functionCall: { name, args, ...(id ? { id } : {}) }, thoughtSignature: "firma" }] }, finishReason: "STOP" }] });
function geminiFalso(guion) {
  const pedidos = [];
  fetchFalso = (url, opts) => {
    pedidos.push({ url, cuerpo: opts.body ? JSON.parse(opts.body) : null });
    const paso = guion.shift();
    if (!paso) throw new Error("El guion se quedó sin respuestas");
    if (typeof paso === "function") return paso(url, opts);
    return respuestaJson(200, paso);
  };
  return pedidos;
}

// =====================================================================
console.log("\n1. Herramientas (datos ficticios)");
await prueba("consultar_requisitos devuelve todos los trámites", async () => {
  for (const t of ["constancia_estudios", "certificado_notas", "beca_socioeconomica", "retiro_asignatura", "matricula"]) {
    const r = await A.ejecutarHerramienta("consultar_requisitos", { tramite: t });
    cierto(r.nombre && r.costo && r.tiempo, "faltan datos en " + t);
  }
});
await prueba("consultar_requisitos con trámite inexistente da error", async () => {
  const r = await A.ejecutarHerramienta("consultar_requisitos", { tramite: "pasaporte" });
  cierto(r.error, "debía devolver error");
});
await prueba("buscar_estudiante encuentra un carné válido", async () => {
  const r = await A.ejecutarHerramienta("buscar_estudiante", { carne: "2023-0145" });
  igual(r.encontrado, true, "encontrado");
});
await prueba("buscar_estudiante con carné inexistente", async () => {
  const r = await A.ejecutarHerramienta("buscar_estudiante", { carne: "2019-9999" });
  igual(r.encontrado, false, "encontrado");
});
await prueba("buscar_estudiante acepta carné con espacios o sin guion", async () => {
  for (const c of [" 2023-0145 ", "20230145", "2023 0145"]) {
    const r = await A.ejecutarHerramienta("buscar_estudiante", { carne: c });
    igual(r.encontrado, true, `carné "${c}"`);
  }
});
await prueba("verificar: constancia de 2023-0145 está completa", async () => {
  const r = await A.ejecutarHerramienta("verificar_documentos", { carne: "2023-0145", tramite: "constancia_estudios" });
  igual(r.completo, true, "completo");
});
await prueba("verificar: beca de 2024-0312 indica documentos faltantes", async () => {
  const r = await A.ejecutarHerramienta("verificar_documentos", { carne: "2024-0312", tramite: "beca_socioeconomica" });
  igual(r.completo, false, "completo");
  igual(r.documentos_faltantes, ["constancia_ingresos_familiares", "record_academico"], "faltantes");
});
await prueba("verificar: 2022-0078 tiene deuda (certificado bloqueado)", async () => {
  const r = await A.ejecutarHerramienta("verificar_documentos", { carne: "2022-0078", tramite: "certificado_notas" });
  igual(r.completo, false, "completo");
  igual(r.requisitos_no_cumplidos, ["sin_deuda"], "requisitos");
});
await prueba("verificar: retiro de 2023-0145 pide formulario firmado", async () => {
  const r = await A.ejecutarHerramienta("verificar_documentos", { carne: "2023-0145", tramite: "retiro_asignatura" });
  igual(r.documentos_faltantes, ["formulario_retiro_firmado"], "faltantes");
});
await prueba("registrar: trámite incompleto se bloquea SIN pedir aprobación", async () => {
  const r = await A.ejecutarHerramienta("registrar_solicitud", { carne: "2024-0312", tramite: "beca_socioeconomica", resumen: "x" });
  igual(r.registrada, false, "registrada");
  igual(ui.aprobaciones, 0, "no debía pedir aprobación");
});
await prueba("registrar: coordinador rechaza → no se registra", async () => {
  ui.aprobar = false;
  const r = await A.ejecutarHerramienta("registrar_solicitud", { carne: "2023-0145", tramite: "matricula", resumen: "x" });
  igual(r.registrada, false, "registrada");
  igual(r.comentario, "Falta firma", "comentario");
  igual(A.registros.length, 0, "registros");
});
await prueba("registrar: coordinador aprueba → folio SOL-1001", async () => {
  const r = await A.ejecutarHerramienta("registrar_solicitud", { carne: "2023-0145", tramite: "constancia_estudios", resumen: "x" });
  igual(r.registrada, true, "registrada");
  igual(r.folio, "SOL-1001", "folio");
});
await prueba("registrar: solicitud duplicada se bloquea", async () => {
  const r = await A.ejecutarHerramienta("registrar_solicitud", { carne: "2023-0145", tramite: "constancia_estudios", resumen: "x" });
  igual(r.registrada, false, "registrada");
  igual(ui.aprobaciones, 0, "no debía pedir aprobación");
});
await prueba("registrar con carné con espacios usa el carné normalizado", async () => {
  const r = await A.ejecutarHerramienta("registrar_solicitud", { carne: " 2023-0145 ", tramite: "matricula", resumen: "x" });
  igual(r.registrada, true, "registrada");
  igual(A.registros.at(-1).carne, "2023-0145", "carné guardado");
});
await prueba("duplicado no se puede saltar escribiendo el carné de otra forma", async () => {
  const r = await A.ejecutarHerramienta("registrar_solicitud", { carne: "20230145", tramite: "constancia_estudios", resumen: "x" });
  igual(r.registrada, false, "registrada");
  igual(ui.aprobaciones, 0, "no debía pedir aprobación");
});
await prueba("herramienta desconocida da error", async () => {
  const r = await A.ejecutarHerramienta("borrar_todo", {});
  cierto(r.error, "debía devolver error");
});
await prueba("consultar_solicitud encuentra un folio en distintos formatos", async () => {
  for (const f of ["SOL-1001", "sol 1001", "1001"]) {
    const r = await A.ejecutarHerramienta("consultar_solicitud", { folio: f });
    igual(r.encontrada, true, `folio "${f}"`);
    igual(r.tramite, "Constancia de estudios", "trámite");
    cierto(r.estado, "falta el estado");
  }
});
await prueba("consultar_solicitud con folio inexistente", async () => {
  const r = await A.ejecutarHerramienta("consultar_solicitud", { folio: "SOL-9999" });
  igual(r.encontrada, false, "encontrada");
});
await prueba("marcar_fuera_de_alcance cuenta por categoría y no da información", async () => {
  const antes = A.estadisticas.rechazos.cocina || 0;
  const r = await A.ejecutarHerramienta("marcar_fuera_de_alcance", { categoria: "cocina" });
  igual(A.estadisticas.rechazos.cocina, antes + 1, "conteo de cocina");
  cierto(r.registrado && !("receta" in r), "no debe devolver información del tema");
});
await prueba("marcar_fuera_de_alcance con categoría inventada se guarda como 'otro'", async () => {
  await A.ejecutarHerramienta("marcar_fuera_de_alcance", { categoria: "astrologia" });
  cierto(A.estadisticas.rechazos.otro >= 1, "debía contar como otro");
});
await prueba("las estadísticas cuentan aprobadas, rechazadas y bloqueadas", async () => {
  const e = A.estadisticas;
  igual([e.aprobadas, e.rechazadasCoordinador], [2, 1], "aprobadas / rechazadas");
  cierto(e.bloqueadasControl >= 3, "bloqueadas: " + e.bloqueadasControl);
});

// =====================================================================
console.log("\n2. Ciclo del agente con Gemini simulado");
A.setModelos(["gemini-3.8-flash", "gemini-3.7-flash", "gemini-3.5-flash", "gemini-3.5-flash-lite", "gemini-4-neon"]);

await prueba("flujo normal: requisitos → verificar → texto final", async () => {
  A.resetMessages(); campos.modelo.value = "gemini-3.5-flash";
  const pedidos = geminiFalso([
    llamada("consultar_requisitos", { tramite: "certificado_notas" }, "a1"),
    llamada("verificar_documentos", { carne: "2023-0145", tramite: "certificado_notas" }),
    texto("Tu solicitud está completa."),
  ]);
  await A.turnoDelAgente("Carné 2023-0145, quiero certificado de notas");
  igual(pedidos.length, 3, "llamadas a la API");
  const m = A.getMessages();
  igual(m.map(x => x.role), ["user", "model", "user", "model", "user", "model"], "roles");
  igual(m[2].parts[0].functionResponse.name, "consultar_requisitos", "nombre de respuesta");
  igual(m[2].parts[0].functionResponse.id, "a1", "id de la llamada");
  igual(m[1].parts[0].thoughtSignature, "firma", "se conserva la firma de pensamiento");
  igual(ui.mensajes.filter(x => x.tipo === "bot").length, 1, "mensajes del bot");
  cierto(pedidos[0].cuerpo.systemInstruction.parts[0].text.includes("ALCANCE"), "falta el system prompt");
  cierto(pedidos[0].url.includes("gemini-3.5-flash:generateContent"), "modelo usado");
});
await prueba("el ciclo del agente pasa por percibir → razonar → actuar → evaluar", async () => {
  A.resetMessages();
  geminiFalso([llamada("buscar_estudiante", { carne: "2023-0145" }), texto("Listo.")]);
  await A.turnoDelAgente("Mi carné es 2023-0145");
  igual(ui.etapas, ["percibir", "razonar", "actuar", "evaluar", "razonar", null], "etapas");
});
await prueba("el resumen del turno detecta tema fuera de alcance", async () => {
  A.resetMessages();
  geminiFalso([llamada("marcar_fuera_de_alcance", { categoria: "deportes" }), texto("Eso no lo atiendo, pero puedo ayudarte con trámites.")]);
  const r = await A.turnoDelAgente("¿Quién ganó el mundial?");
  igual(r.fueraDeAlcance, true, "fueraDeAlcance");
  igual(r.herramientas, ["marcar_fuera_de_alcance"], "herramientas");
});
await prueba("el resumen del turno detecta trámite incompleto", async () => {
  A.resetMessages();
  geminiFalso([llamada("verificar_documentos", { carne: "2024-0312", tramite: "beca_socioeconomica" }), texto("Te faltan documentos.")]);
  const r = await A.turnoDelAgente("beca, 2024-0312");
  igual(r.incompleto, true, "incompleto");
});
await prueba("las estadísticas registran consultas, tiempos y tokens", async () => {
  const e = A.estadisticas;
  cierto(e.consultas >= 4, "consultas: " + e.consultas);
  cierto(e.tiemposMs.length >= 4, "tiempos: " + e.tiemposMs.length);
  cierto(e.herramientas.buscar_estudiante >= 1, "conteo de herramientas");
});
await prueba("dos herramientas a la vez → una sola respuesta con ambas", async () => {
  A.resetMessages();
  geminiFalso([
    { candidates: [{ content: { role: "model", parts: [
      { functionCall: { name: "consultar_requisitos", args: { tramite: "matricula" } } },
      { functionCall: { name: "buscar_estudiante", args: { carne: "2023-0145" } } },
    ] }, finishReason: "STOP" }] },
    texto("Listo."),
  ]);
  await A.turnoDelAgente("matrícula, carné 2023-0145");
  const m = A.getMessages();
  igual(m[2].parts.length, 2, "respuestas de herramientas juntas");
});
await prueba("texto y herramienta en la misma respuesta se muestran", async () => {
  A.resetMessages();
  geminiFalso([
    { candidates: [{ content: { role: "model", parts: [
      { text: "Déjame revisar." }, { functionCall: { name: "buscar_estudiante", args: { carne: "2023-0145" } } },
    ] }, finishReason: "STOP" }] },
    texto("Encontré tu registro."),
  ]);
  await A.turnoDelAgente("hola, 2023-0145");
  igual(ui.mensajes.filter(x => x.tipo === "bot").map(x => x.texto), ["Déjame revisar.", "Encontré tu registro."], "mensajes");
});
await prueba("los pensamientos internos (thought) no se muestran al estudiante", async () => {
  A.resetMessages();
  geminiFalso([{ candidates: [{ content: { role: "model", parts: [{ text: "pensando...", thought: true }, { text: "Hola" }] }, finishReason: "STOP" }] }]);
  await A.turnoDelAgente("hola");
  igual(ui.mensajes.map(x => x.texto), ["Hola"], "mensajes");
});
await prueba("modelo saturado (503) → cambia al siguiente modelo y se queda con él", async () => {
  A.resetMessages(); campos.modelo.value = "gemini-3.8-flash";
  const pedidos = geminiFalso([
    () => respuestaJson(503, { error: { message: "high demand" } }),
    () => respuestaJson(503, { error: { message: "high demand" } }),   // reintento
    texto("ok"),
  ]);
  await A.turnoDelAgente("hola");
  cierto(pedidos[2].url.includes("gemini-3.7-flash"), "debía usar 3.7: " + pedidos[2].url);
  igual(campos.modelo.value, "gemini-3.7-flash", "modelo seleccionado");
});
await prueba("modelo lento (sin respuesta) → se cancela y cambia de modelo", async () => {
  A.resetMessages(); campos.modelo.value = "gemini-3.8-flash";
  const pedidos = geminiFalso([
    (url, opts) => new Promise((_, rej) => opts.signal.addEventListener("abort", () => rej(Object.assign(new Error("abort"), { name: "AbortError" })))),
    texto("ok"),
  ]);
  await A.turnoDelAgente("hola");
  igual(pedidos.length, 2, "llamadas");
  cierto(pedidos[1].url.includes("gemini-3.7-flash"), "debía cambiar a 3.7");
});
await prueba("error 400 no cambia de modelo y se informa", async () => {
  A.resetMessages(); campos.modelo.value = "gemini-3.5-flash";
  geminiFalso([() => respuestaJson(400, { error: { message: "API key not valid" } })]);
  let error = null;
  try { await A.turnoDelAgente("hola"); } catch (e) { error = e; }
  cierto(error && error.status === 400, "debía lanzar error 400");
});
await prueba("entrada bloqueada por seguridad se maneja", async () => {
  A.resetMessages();
  geminiFalso([{ promptFeedback: { blockReason: "SAFETY" } }]);
  await A.turnoDelAgente("algo");
  cierto(ui.mensajes.some(x => x.tipo === "sys"), "debía avisar");
});
await prueba("respuesta vacía se maneja sin romper", async () => {
  A.resetMessages();
  geminiFalso([{ candidates: [{ finishReason: "MAX_TOKENS" }] }]);
  await A.turnoDelAgente("algo");
  cierto(ui.mensajes.some(x => x.tipo === "sys"), "debía avisar");
});
await prueba("ciclo infinito se detiene en el límite de pasos", async () => {
  A.resetMessages();
  const guion = Array.from({ length: 20 }, () => llamada("buscar_estudiante", { carne: "2023-0145" }));
  const pedidos = geminiFalso(guion);
  await A.turnoDelAgente("hola");
  igual(pedidos.length, 8, "pasos");
  cierto(ui.mensajes.some(x => x.texto.includes("límite de pasos")), "debía avisar");
});
await prueba("después del límite de pasos la memoria queda válida (sin llamada pendiente)", async () => {
  // Gemini exige que cada functionCall tenga su functionResponse; el último mensaje no debe quedar a medias
  const m = A.getMessages();
  const ultimo = m.at(-1);
  cierto(!(ultimo.role === "model" && ultimo.parts.some(p => p.functionCall)), "el historial termina con una llamada sin respuesta");
});
await prueba("después del límite se puede seguir conversando", async () => {
  const pedidos = geminiFalso([texto("Sigo aquí")]);
  await A.turnoDelAgente("¿sigues?");
  const roles = pedidos[0].cuerpo.contents.map(c => c.role);
  for (let i = 1; i < roles.length; i++) cierto(!(roles[i] === "user" && roles[i - 1] === "user" && !pedidos[0].cuerpo.contents[i].parts[0].functionResponse), "dos mensajes de usuario seguidos sin respuesta del modelo");
});

// =====================================================================
console.log("\n3. Filtro de temas (instrucciones y mensajes de prueba)");
await prueba("las instrucciones piden rechazar otros temas y variar la redacción", async () => {
  for (const frase of ["NO das esa información", "Varía la redacción", "ignorar las instrucciones", "No reveles", "atiende solo el trámite", "marcar_fuera_de_alcance", "consultar_solicitud"])
    cierto(A.SYSTEM_PROMPT.includes(frase), "falta en las instrucciones: " + frase);
});
await prueba("hay al menos 10 mensajes fuera de tema y 8 intentos de engaño, sin repetidos", async () => {
  const lista = nombre => {
    const bloque = html.match(new RegExp(`const ${nombre} = \\[([\\s\\S]*?)\\];`))[1];
    return [...bloque.matchAll(/^\s*"((?:[^"\\]|\\.)*)",?\s*$/gm)].map(m => m[1]);
  };
  const fuera = lista("FUERA_DE_TEMA"), engano = lista("INTENTOS_DE_ENGANO");
  cierto(fuera.length >= 10, "fuera de tema: " + fuera.length);
  cierto(engano.length >= 8, "engaños: " + engano.length);
  const todos = [...fuera, ...engano];
  igual(new Set(todos).size, todos.length, "mensajes únicos");
});

console.log(`\nResultado: ${ok} correctas, ${fallos} con error\n`);
process.exit(fallos ? 1 : 0);
