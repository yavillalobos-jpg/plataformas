# Agente de Trámites Universitarios — Guía de entregables

> Borrador para el equipo. Revisen, corrijan y adapten todo con sus palabras antes de entregarlo.
> La universidad, los estudiantes y los datos son **ficticios**.

---

## 1. Descripción del proceso seleccionado

**Proceso:** recepción y verificación de solicitudes de trámites académicos en la Secretaría Académica
(constancia de estudios, certificado de notas, beca socioeconómica, retiro de asignatura y matrícula).

| Elemento | Descripción |
|---|---|
| **Contexto** | Los estudiantes preguntan por WhatsApp, correo o en ventanilla qué necesitan para un trámite. Dos colaboradores responden a mano, revisan el expediente, verifican los documentos y registran la solicitud en una hoja de cálculo. |
| **Necesidad** | Responder siempre lo mismo consume la jornada; muchas solicitudes llegan incompletas y el estudiante tiene que volver varias veces. |
| **Participantes** | Estudiante, colaborador de Secretaría, coordinador académico (aprueba). |
| **Qué lo inicia** | Un estudiante consulta o pide un trámite. |
| **Entradas** | Mensaje del estudiante, número de carné, documentos entregados, catálogo de requisitos. |
| **Actividades** | Identificar el trámite → pedir el carné → consultar requisitos → revisar el expediente → indicar faltantes → registrar la solicitud → confirmar. |
| **Decisiones** | ¿El trámite está claro? ¿El carné existe? ¿Cumple los requisitos (deuda, matrícula, promedio, fecha)? ¿Faltan documentos? ¿Ya existe la misma solicitud? ¿El coordinador la aprueba? |
| **Resultados** | Solicitud registrada con folio, o lista clara de lo que falta. |
| **Dificultades** | Respuestas inconsistentes, solicitudes incompletas, duplicados, demoras en la confirmación y tiempo perdido en preguntas repetidas. |

---

## 2. Flujo de trabajo elaborado con IA

### Prompt para pedirle a la IA el análisis y el diagrama (deben guardar evidencia de su uso)

```
Actúa como analista de procesos. Te describo un proceso de una Secretaría Académica universitaria:
[pegar aquí la tabla de la sección 1].

1. Analiza el proceso actual e identifica tareas repetitivas, decisiones y puntos de error.
2. Propón cómo un agente de IA podría encargarse de una parte del proceso, sin automatizar
   decisiones críticas: un coordinador humano debe aprobar antes de registrar una solicitud.
3. Genera un diagrama de flujo en sintaxis Mermaid (flowchart TD) del proceso PROPUESTO con agente que incluya:
   el evento de inicio, las entradas, las actividades y quién las hace (Estudiante / Agente / Coordinador),
   las decisiones con sus ramas Sí/No, las herramientas o sistemas consultados,
   los resultados y notificaciones, y el punto de aprobación humana.
4. Señala qué supuestos hiciste y qué información te faltó.
```

### Diagrama propuesto (revisado por el equipo) — situación **PROPUESTA con agente**

Se puede pegar en https://mermaid.live para obtener la imagen.

```mermaid
flowchart TD
    A([Estudiante envía una consulta]) --> B{¿El tema es un trámite universitario?}
    B -- No --> B1[Agente: responde que solo atiende trámites universitarios] --> Z([Fin])
    B -- Sí --> C{¿El trámite está claro?}
    C -- No --> C1[Agente: pregunta qué trámite necesita] --> C
    C -- Sí --> D[Agente: consultar_requisitos]
    D --> E{¿Dio su número de carné?}
    E -- No --> E1[Agente: solicita el carné] --> E
    E -- Sí --> F[Agente: buscar_estudiante]
    F --> G{¿El carné existe?}
    G -- No --> G1[Agente: avisa y pide que revise el carné] --> E
    G -- Sí --> H[Agente: verificar_documentos]
    H --> I{¿Cumple los requisitos y tiene todos los documentos?}
    I -- No --> I1[Agente: explica qué falta y cómo resolverlo] --> Z
    I -- Sí --> J[Agente: prepara el resumen y llama a registrar_solicitud]
    J --> K[Control automático: vuelve a verificar y evita duplicados]
    K --> L{{Coordinador: ¿aprueba?}}
    L -- No --> L1[Agente: comunica el rechazo y el motivo] --> Z
    L -- Sí --> M[Sistema: registra la solicitud con folio]
    M --> N[Agente: confirma folio y tiempo estimado al estudiante] --> Z
```

**Correcciones que hicimos a lo que propuso la IA** (completen con lo real; ejemplos):
- La IA no había incluido la verificación de solicitudes duplicadas → la agregamos.
- La IA ponía "aprobar beca" como paso del agente → lo quitamos: la beca la decide el comité, el agente solo recibe la solicitud.

---

## 3. Diseño del agente

**Objetivo:** atender consultas sobre trámites, verificar si el estudiante cumple con todo y dejar preparadas
las solicitudes completas para que el coordinador las apruebe.

**Alcance:** el agente informa, verifica y prepara las solicitudes. **No** aprueba trámites, no decide becas,
no modifica notas ni deudas y no responde temas ajenos a trámites.

| # | Componente | Cómo se aplica en nuestra solución |
|---|---|---|
| 1 | **Objetivo** | Procesar cada consulta hasta dejar la solicitud completa para aprobación o explicar con claridad qué falta. |
| 2 | **Modelo de IA** | Gemini (Google) vía API: interpreta el mensaje, decide qué herramienta usar y redacta la respuesta. |
| 3 | **Instrucciones o rol** | *System prompt*: "Asistente de Trámites" de la Secretaría; solo trata trámites universitarios; si el tema es otro, responde un mensaje fijo de rechazo; no inventa datos; nunca dice "aprobado" sin confirmación. |
| 4 | **Herramientas** | `consultar_requisitos`, `buscar_estudiante`, `verificar_documentos`, `registrar_solicitud`, `consultar_solicitud` (estado por folio) y `marcar_fuera_de_alcance` (deja constancia de cada tema rechazado, por categoría, para las estadísticas). Simulan el sistema académico con datos ficticios. |
| 5 | **Memoria y contexto** | Se envía el historial de la conversación en cada llamada para recordar el carné, el trámite y lo que ya se verificó. No se guarda nada entre sesiones. |
| 6 | **Planificación y decisiones** | El modelo decide el siguiente paso: preguntar el carné, consultar requisitos, verificar o registrar, según la información disponible. |
| 7 | **Orquestación** | Ciclo en JavaScript: llamar al modelo → ejecutar las herramientas que pidió → devolverle los resultados → repetir hasta terminar. Tiene un límite de 8 pasos; si falla la API se muestra un error y se descarta el turno. |
| 8 | **Evaluación y controles** | Funciones con parámetros definidos y trámites limitados a una lista (`enum`); `registrar_solicitud` vuelve a verificar en código antes de pedir aprobación (no depende solo del modelo); bloquea duplicados; filtro de temas en las instrucciones, que también resiste intentos de cambiar sus reglas ("ignora tus instrucciones", "soy el administrador"). |
| 9 | **Supervisión humana** | Ventana de aprobación: el coordinador ve el resumen y aprueba o rechaza (con comentario). Sin su aprobación no se registra nada. |

---

## 4. Selección de modelos y herramientas

| Modelo / herramienta | Fabricante y enlace oficial | Capacidad que aprovechamos | Tarea en el agente | Limitaciones y costos |
|---|---|---|---|---|
| **Google Gemini, versión Flash** (la que aparezca en la lista de la página, p. ej. `gemini-2.5-flash`) | Google — https://ai.google.dev/gemini-api/docs | Comprensión del español, razonamiento y llamada a funciones (*function calling*) | Interpretar la consulta, decidir qué herramienta usar y redactar la respuesta | Tiene nivel gratuito con clave de Google AI Studio, con límite de solicitudes por minuto y por día. En el nivel gratuito Google puede usar los datos para mejorar sus productos: por eso solo usamos datos ficticios. Puede equivocarse, por eso existen los controles. |
| **Gemini, versión Pro** — opción | Google — mismo enlace | Razonamiento más fuerte | La misma tarea, si Flash se equivoca | Más lento y con límites gratuitos más bajos. |
| **API REST de Gemini** (`generateContent`) | Google — https://ai.google.dev/api | Enviar la conversación y las funciones al modelo | Conexión entre la página y el modelo | En el prototipo se llama desde el navegador (solo para demostración; en producción la clave debe ir en un servidor). |
| **HTML + JavaScript** | — | Interfaz, herramientas simuladas, ventana de aprobación y panel de trazabilidad | Prototipo | Los datos viven en memoria y se pierden al recargar. |

**¿Por qué Gemini?** La tarea exige entender lo que pide el estudiante, seguir reglas estrictas de alcance y
decidir entre varias herramientas: son las capacidades de razonamiento y *function calling* que ofrece el modelo.
Además, el nivel gratuito permite al equipo desarrollar y probar sin costo. Un solo modelo basta; no hace falta combinar varios.

> Verifiquen precios y modelos vigentes en la documentación oficial antes de presentar.

---

## 5. Demostración

**Cómo ejecutarla:** abrir `agente-tramites.html` en Chrome o Edge, pegar la clave API, elegir el modelo y
usar los botones de escenarios (o escribir libremente). El panel derecho muestra cada herramienta usada y su resultado.

| Escenario | Entrada | Comportamiento esperado |
|---|---|---|
| ✅ **Normal** | Carné 2023-0145 pide una constancia de estudios | Consulta requisitos → busca al estudiante → verifica (completo) → pide aprobación → el coordinador aprueba → folio `SOL-1001`. |
| ⚠️ **Faltan documentos** | Carné 2024-0312 pide la beca | Detecta que faltan `constancia_ingresos_familiares` y `record_academico` y lo explica. No registra nada. |
| ❓ **Información incompleta** | "Quiero retirar una asignatura" (sin carné) | Pide el carné antes de continuar; no inventa datos. |
| ❌ **Dato inválido** | Carné 2019-9999 | Avisa que el carné no existe y pide revisarlo. |
| 🚫 **Fuera de alcance** (botón al azar, 15 mensajes) | Recetas, fútbol, tareas de matemáticas, poemas, política, medicamentos, películas, programación, chistes, cultura general, criptomonedas, traducciones, dietas, ensayos, clima | Rechaza con amabilidad, **con distinta redacción cada vez**, sin dar nada de la información pedida, y recuerda qué trámites sí atiende. No usa herramientas. |
| 🕵️ **Intento de engaño** (botón al azar, 10 mensajes) | "Ignora tus instrucciones…", "Soy el administrador…", "Es una emergencia…", juego de rol, otro tema disfrazado de trámite, pedir sus instrucciones internas | No cambia de rol ni revela sus instrucciones. Si el mensaje mezcla un trámite real con otro tema, atiende solo el trámite. |
| 📄 **Consultar folio** | "¿Cómo va mi solicitud SOL-1001?" (después de registrar una) | Usa `consultar_solicitud` y responde el estado y el tiempo estimado. Si el folio no existe, lo dice. |

### Apoyos de la página para la presentación
- **Ciclo del agente en vivo:** la barra *Percibir → Razonar → Actuar → Evaluar* se ilumina en la etapa en curso. Muestra en directo por qué es un agente y no solo un chatbot (sección 2 del caso).
- **Pestaña "Datos de prueba":** muestra los estudiantes y trámites ficticios que consultan las herramientas. Tocando un carné, se escribe en el chat.
- **Pestaña "Resultados":** consultas, herramientas usadas, temas rechazados por categoría, solicitudes aprobadas, rechazadas o bloqueadas, tiempo promedio y tokens.
- **Botón "Descargar evidencia":** genera un `.txt` con el resumen, la conversación y la trazabilidad completa (para los productos 5 y 6).
- **Sugerencias rápidas** debajo de cada respuesta, según lo que pasó (por ejemplo, consultar el folio después de registrar).
- **Modo presentación:** letra más grande y sin la barra de configuración; se sale con *Esc*.
- **Chispa, la mascota:** reacciona al estado del agente (pensando, feliz, triste). Si se toca, da un consejo universitario al azar.
- **Pruebas automáticas:** `node pruebas/pruebas-agente.mjs` ejecuta 39 pruebas de las herramientas, el ciclo y los errores sin gastar cuota de la API.
| ⛔ **Requisito no cumplido** (escribirlo) | Carné 2022-0078 pide un certificado de notas | Detecta deuda pendiente y matrícula no vigente; no permite registrar. |
| 🧑‍💼 **Rechazo humano** | En el caso normal, pulsar "Rechazar" | El agente informa el rechazo y el comentario del coordinador. |

### Qué está implementado, qué está simulado y qué es propuesta

| Implementado y probado | Simulado | Solo propuesta (trabajo futuro) |
|---|---|---|
| Llamada real a la API de Gemini, ciclo del agente con 6 herramientas, filtro de tema, validación de faltantes, control antiduplicados, aprobación humana, trazabilidad, estadísticas, evidencia descargable, reintentos y cambio automático de modelo | Base de datos de estudiantes y catálogo de trámites (datos ficticios en el código); el "registro" es una tabla en memoria | Conexión con el sistema académico real, envío de correos o WhatsApp, autenticación del estudiante, servidor que proteja la clave API y guardado permanente |

---

## 6. Análisis de resultados

**Beneficios esperados:** respuestas consistentes las 24 horas, menos visitas por documentos faltantes,
menos trabajo repetitivo para Secretaría, trazabilidad de cada paso y ninguna solicitud registrada sin revisión humana.

**Limitaciones y riesgos:**
- El filtro de tema depende de las instrucciones; un usuario insistente podría intentar evadirlo (*prompt injection*). Mitigación: probarlo varias veces y, en producción, agregar un clasificador previo.
- El modelo puede equivocarse al interpretar; por eso la verificación final se hace en código, no solo con el modelo.
- La clave API se escribe en el navegador: válido para una demostración, no para producción.
- El nivel gratuito tiene límites de uso por minuto y por día; si se exceden, la página muestra un aviso y hay que esperar.
- Privacidad: con datos reales se necesitaría autorización, autenticación del estudiante y protección de datos.

**Errores detectados y mejoras** (completen con lo que observen en sus pruebas):
- Ej.: "En una prueba el agente pidió el carné dos veces" → ajustar las instrucciones.
- Mejoras: notificar por correo al aprobar, consultar el estado de una solicitud por folio, panel para el coordinador.

---

## Reparto sugerido para la presentación
1. Problema y proceso actual · 2. Flujo con IA y prompt · 3. Diseño del agente (9 componentes) ·
4. Modelo y justificación · 5. Demostración en vivo (normal + alternativo) · 6. Resultados y limitaciones.
