---
name: claude-wrapped-chile
description: Arma un Claude Wrapped en español de Chile, estilo Spotify Wrapped, con el historial local de Claude Code (y con la exportación de claude.ai, si la persona la entrega). Úsala cuando alguien diga "claude wrapped", "mi claude wrapped", "wrapped chileno", "mi año con Claude", "/claude-wrapped-chile" o pida un resumen de cómo usó Claude en el año. Corre en segundo plano y entrega una página con música, un quiz para adivinar las horas, chilenómetro, personalidad Claude y una tarjeta de 1080x1920 para compartir. No sube nada.
argument-hint: "[ruta del zip de claude.ai] [--year 2026] [--name Cata]"
---

# Claude Wrapped Chile

Convierte el historial de Claude de una persona en una historia estilo Spotify Wrapped, en español de Chile: hasta 24 láminas con música y una tarjeta final para guardar y compartir. Todo corre en su computador. No necesita clave de API ni instalar paquetes.

Háblale en español de Chile, cercano y claro. Usa algún modismo si calza, sin caricatura.

## Cómo correrla

1. Revisa que haya Node 18 o superior:

   ```bash
   node --version
   ```

   Si no está, dile que instale la versión LTS desde nodejs.org y detente ahí.

2. Mira si hay una exportación de claude.ai para sumar:
   - Si te dio la ruta (un `.zip`, la carpeta descomprimida o el `conversations.json`), pásala con `--chat`. Si son varios zip, repite `--chat` por cada uno. Si es un `manifest.json`, solo trae los enlaces: pídele que descargue cada zip.
   - Si dice que la descargó pero no dónde, busca el `data-*.zip` más nuevo en Descargas (pueden ser varios de la misma exportación), dile cuál encontraste y pide confirmación antes de usarlo: ahí van sus chats privados.
   - Si no la menciona, corre sin `--chat` y no preguntes por ella, salvo que no haya historial de Claude Code.

3. Si puedes buscar en la web, busca el dólar observado de hoy en Chile y pásalo en pesos, sin puntos: `--dolar 1010`. Si no lo encuentras al tiro, sigue sin él: solo se omite el valor en pesos.

4. Corre el script **siempre en segundo plano** (en la herramienta Bash, con `run_in_background`). Avísale que está leyendo su historial y que puede seguir en lo suyo:

   ```bash
   node "<carpeta de esta skill>/scripts/wrapped.mjs" [--dolar 1010] [--chat "<ruta>"]
   ```

   - Suele tardar segundos. Con unos 30 GB de historial, un par de minutos.
   - El nombre sale de `git config user.name`. Si le falta la tilde o no es el suyo, pasa `--name "Tomás"`.
   - `--year 2025` arma otro año, si el historial llega hasta ahí; en enero, por defecto arma el año que terminó. `--out <carpeta>` cambia el destino (por defecto, `~/claude-wrapped-chile/`). `--no-open` no abre el navegador.
   - El avance sale por stderr y la ruta de la página por stdout. Al terminar, la página se abre en el navegador; en Mac, sin robarse la pantalla.
   - Si dice que no hay historial, la persona casi no ha usado Claude Code en ese computador, o sus sesiones ya se borraron. Si usa la app, guíala para exportar: en claude.ai o Claude Desktop, Configuración > Privacidad > Exportar datos. El enlace llega por correo, vence en 24 horas y no se puede pedir desde el celular. En planes Team y Enterprise, primero lo tiene que activar un propietario de la organización. Después corre de nuevo con `--chat`.
   - Si no pudo leer la exportación, igual arma la página con lo de Claude Code. Cuéntale qué falló.

5. Cuando termine, dale un adelanto corto **sin spoilers** con el aviso final del script, que trae los días que usó Claude. No abras el `.json` ni la página, salvo que te lo pida: llevan su primer prompt, sus carpetas y el título de su chat más largo, y lo que lees se envía al modelo. Dale la ruta de la página y dile que le suba el volumen y avance con clics o con las flechas.

6. Si el script avisa "Ojo: tus sesiones de Claude Code parten el...", cuéntaselo en una línea: por defecto, Claude Code borra las sesiones de la terminal y de VS Code que pasan de 30 días; las de Claude Desktop se guardan. Con `"cleanupPeriodDays": 400` en `~/.claude/settings.json` el próximo sale completo. No cambies su configuración si no te lo pide. Si también usa la app de Claude, la exportación puede completar los meses que faltan.

## Qué trae

Portada, primer prompt del año, días activos en doce calendarios (con guiño al 18), quiz de horas, horas con Claude, prompts y palabras, modelo regalón, proyectos, la app de Claude (solo con exportación), skills, herramientas, en qué se usó, lenguajes, reloj con hora de once, día más intenso, la boleta (por favor, gracias, garabatos, Esc), el chilenómetro, el valor a precio de API en dólares y completos, la tabla de posiciones, la personalidad Claude (12 tipos y un código de cuatro letras) y la tarjeta. Las láminas sin datos se saltan.

Controles: clic a la derecha avanza, a la izquierda retrocede y mantener apretado pausa. También sirven las flechas, espacio, `p` (pausa) y `m` (silencio). Con `?mute=1` en la dirección parte sin sonido y con `?demo=1` muestra datos de ejemplo.

## Privacidad

- Lee `~/.claude/projects/**.jsonl`, `~/.claude/history.jsonl` y `~/.claude/stats-cache.json` (o la carpeta de `CLAUDE_CONFIG_DIR`), más la exportación que le indiquen. El script no sube nada y la página solo descarga sus tipografías desde Google Fonts. Lo que tú lees sí se envía al modelo: por eso no abras el `.json` ni la página.
- La página muestra el primer prompt del año, los nombres de las carpetas de proyectos, el título del chat más largo y los modismos que usó la persona. La tarjeta no muestra nada de eso: lleva su nombre, su personalidad, sus modelos y skills más usados, los totales, su lugar estimado entre los usuarios de Claude Code, en qué lo usó más y cuántos prompts llevan modismos. Es la que conviene publicar.

## Archivos

- `scripts/wrapped.mjs`: recorre el historial, reparte la lectura en hilos, suma la exportación, calcula todo y escribe el JSON y la página.
- `scripts/scan-worker.mjs`: lee las sesiones de Claude Code.
- `scripts/chat-export.mjs`: lee la exportación de claude.ai.
- `scripts/common.mjs`: las reglas que comparten ambos lectores: categorías, boleta y modismos, en español e inglés. Para agregar un chilenismo, súmalo a `CHILENISMOS`.
- `assets/template.html`: las láminas, la música y la tarjeta. Los datos quedan dentro, así que la página es un solo archivo.

## Estimaciones

- Las horas son tiempo de reloj con Claude trabajando o recibiendo prompts. Una pausa de más de 10 minutos no cuenta, y las sesiones en paralelo se cuentan una vez.
- La boleta y el chilenómetro solo miran mensajes de hasta 300 palabras y se saltan los bloques largos que Claude Code marca como pegados, para no contar cómo habla otra persona en un acta o documento.
- El valor usa los precios de lista de Anthropic por modelo y los tokens de Claude Code. No es lo que pagó alguien con suscripción. El completo a $2.500 y el viaje de 30 horas en bus de Santiago a Arica son referencias aproximadas.
- El "top" sale de ajustar una curva a la cifra que publica Anthropic para Claude Code (unos US$13 por día activo en promedio, menos de US$30 para el 90%). Es una estimación, y la lámina lo dice.
- El formato de la exportación de claude.ai no está documentado. Si una exportación real sale con cero chats, compara su `conversations.json` con `chat-export.mjs`.
