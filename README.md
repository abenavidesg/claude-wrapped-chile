# Claude Wrapped Chile

Tu año con Claude, contado como un Spotify Wrapped y en chileno. Escribes `/claude-wrapped-chile` en Claude Code y, con el historial que ya está en tu computador, te arma una historia con tus horas, tu modelo regalón, tu día más intenso, la boleta, tu chilenómetro y tu personalidad Claude. Trae música y una tarjeta para compartir.

Proyecto de fans no oficial, sin relación con Anthropic ni Spotify. Es una adaptación de [claude-wrapped](https://github.com/nateherkai/claude-wrapped), de Nate Herk.

| | | | |
|:---:|:---:|:---:|:---:|
| <img src="docs/portada.jpg" width="180" alt="Portada"> | <img src="docs/reloj.jpg" width="180" alt="Reloj con Claude: la hora de once"> | <img src="docs/boleta.jpg" width="180" alt="La boleta: por favor, Esc, garabatos y más"> | <img src="docs/chilenometro.jpg" width="180" alt="El chilenómetro"> |
| <img src="docs/valor.jpg" width="180" alt="El valor del año en dólares y completos"> | <img src="docs/personalidad.jpg" width="180" alt="Personalidad Claude"> | <img src="docs/tarjeta-chile.jpg" width="180" alt="Tarjeta para compartir, azul"> | <img src="docs/tarjeta-naranja.jpg" width="180" alt="Tarjeta para compartir, naranja"> |

Las capturas usan datos inventados. Tu historia sale con tus propios números.

## Instalar

Necesitas [Claude Code](https://claude.com/claude-code) y Node 18 o superior (`node --version`; si no lo tienes, está en [nodejs.org](https://nodejs.org)).

**Lo más fácil:** abre Claude Code y pega esto:

```
Instala la skill de https://github.com/abenavidesg/claude-wrapped-chile en mi carpeta ~/.claude/skills/claude-wrapped-chile
```

**A mano**, en Mac o Linux:

```bash
git clone https://github.com/abenavidesg/claude-wrapped-chile ~/.claude/skills/claude-wrapped-chile
```

En Windows (PowerShell):

```powershell
git clone https://github.com/abenavidesg/claude-wrapped-chile "$env:USERPROFILE\.claude\skills\claude-wrapped-chile"
```

## Usar

Abre un chat nuevo en Claude Code y escribe:

```
/claude-wrapped-chile
```

Corre en segundo plano, así que puedes seguir en lo tuyo. Cuando termina, abre la página en tu navegador: súbele el volumen y avanza con clics o con las flechas. Al final eliges un color y guardas tu tarjeta.

También funciona sin Claude. El comando es el mismo en Mac, Linux y PowerShell; cambia 1010 por el dólar de hoy:

```bash
node "$HOME/.claude/skills/claude-wrapped-chile/scripts/wrapped.mjs" --dolar 1010
```

| Opción | Para qué sirve |
|---|---|
| `--name Cata` | Cambia el nombre. Por defecto usa el de tu configuración de git. |
| `--dolar 1010` | Muestra el valor de tu año también en pesos y en completos. |
| `--year 2025` | Arma otro año, si tu historial llega hasta ahí. En enero, por defecto arma el año que terminó. |
| `--chat <zip>` | Suma tu exportación de claude.ai. Si viene en varios zip, repite `--chat` por cada uno. |
| `--out <carpeta>` | Cambia dónde se guarda. Por defecto, `~/claude-wrapped-chile/`. |
| `--no-open` | No abre el navegador al terminar. |

## ¿Usas la app de Claude?

El historial de Claude Code está en tu computador, pero los chats de la app viven en claude.ai. Para sumarlos:

1. En claude.ai o en Claude Desktop, entra a Configuración > Privacidad y elige "Exportar datos". Desde el celular no se puede.
2. Te llega un enlace por correo. Descarga todo pronto, porque vence en 24 horas. Si solo baja un `manifest.json`, ábrelo y descarga cada zip que aparece ahí.
3. Corre `/claude-wrapped-chile` y dile a Claude dónde quedó, por ejemplo: "usa mi exportación en ~/Downloads/data-2026-12-01.zip". Si son varios zip, nómbralos todos.

En planes Team y Enterprise, primero un propietario de la organización tiene que activar "Permitir que los miembros exporten sus propios datos".

## ¿Qué mide el chilenómetro?

Cuántos de tus prompts llevan un "cachai", un "al tiro", un "bacán", un "po" u otro modismo. Solo mira mensajes de hasta 300 palabras y se salta los bloques largos que pegaste. Un pegado corto cuenta como tuyo. ¿Falta algún modismo? Agrégalo a `CHILENISMOS` en [`scripts/common.mjs`](scripts/common.mjs).

## Privacidad

Todo corre en tu computador: el script no sube nada y la página solo descarga sus tipografías desde Google Fonts. Si lo corres desde Claude Code, Claude solo ve los avisos del script, como cuántos días lo usaste, y no tus prompts ni tus carpetas.

La página muestra tu primer prompt del año, los nombres de tus carpetas de proyectos, el título de tu chat más largo y tus modismos. La tarjeta no muestra nada de eso: lleva tu nombre, tu personalidad, tus modelos y skills más usados, tus totales, tu lugar estimado entre los usuarios de Claude Code, en qué lo usaste más y cuántos prompts llevan modismos. Si vas a publicar algo, que sea la tarjeta.

## Para que el próximo salga completo

Por defecto, Claude Code borra las sesiones de la terminal y de VS Code que pasan de 30 días; las de Claude Desktop se guardan. Para tener un año entero, pídele a Claude:

```
Pon cleanupPeriodDays en 400 en mi ~/.claude/settings.json
```

Si lo haces a mano, agrega `"cleanupPeriodDays": 400` dentro de las llaves que ya tiene el archivo.

## Licencia

MIT, igual que el original de Nate Herk. El aviso de copyright está en [LICENSE](LICENSE).
