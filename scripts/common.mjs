// Claude Wrapped Chile: reglas que comparten el lector de Claude Code y el de la exportación de claude.ai.
// Reconoce español, con modismos chilenos, e inglés. Adaptado de claude-wrapped, de Nate Herk (MIT).

export const GAP_CAP_MS = 10 * 60 * 1000; // una pausa más larga no cuenta como tiempo activo; si Claude estaba trabajando, suma 10 minutos
const OWN_MAX_WORDS = 300; // los mensajes más largos casi siempre son actas o documentos pegados

// Minúsculas y sin tildes: "página" y "pagina" cuentan igual, y \b funciona con la ñ.
const norm = s => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

// Lo que la persona escribió, sin los bloques que pegó desde otra parte.
export const ownText = s => s.replace(/<pasted_content\b[^>]*>[\s\S]*?(?:<\/pasted_content\b[^>]*>|$)/g, ' ').trim();

// En qué se usó Claude, según los primeros prompts de cada sesión o chat. Se compara con texto normalizado (sin tildes).
export const OTHER = 'De todo un poco';
const CATEGORIES = [
  // La segunda lista son palabras que también se usan en la pega: solo suman si hay una clara de la U. Va primero para ganar los empates.
  ['Cosas de la U', /\b(universidad|paes|profe(sor|sora|sores)?|ayudantes?|ayudantias?|ramos?(?! de (flores|novia|rosas))|catedra|certamen(es)?|solemnes?|interrogacion(es)?|i[1-4]|(entrega|informe|lab|laboratorio|guia|tarea|prueba|control) \d|informe de lab\w*|rubrica|enunciado|apuntes?|tesis|capstone|examen(?! (de (sangre|orina)|medico|preocupacional))|estudiar|paper|bibliografia|(tengo|tuve|tenemos|rendir) (que rendir )?(la |una |un |el |mi )?(prueba|control)(?! (medico|dental|de concepto))|(prueba|control|tarea|ensayo|guia|ejercicios) de (lectura|mate\w*|lenguaje|historia|ingles|fisica|quimica|calculo|algebra|biologia|estadistica|programacion|economia)|que notas?)\b/g,
    /\b(tareas?|informes?|examenes|clases|curso|materia|guias?|estudio|evaluacion(es)?|pauta|laboratorio|lab|semestre)\b/g],
  ['Apps y páginas web', /\b(build|apps?|websites?|sites?|landing( page)?|components?|front-?end|react|next\.?js|ui|page|features?|implement|games?|prototypes?|mvp|extension|(?<!\b(?:en una|de una|media|\d+|dos|tres|cuatro|cinco|diez) )paginas?(?! \d)|sitios?|web|aplicacion(es)?|plataformas?|boton(es)?|pantallas?|componentes?|funcionalidad(es)?|implement(a|ar|alo|ado|emos)|prototipos?|juegos?|formularios?|pop ?up|portafolio|software|scripts?|codigo(?! (?:del trabajo|civil|penal|tributario|sanitario|postal))|sprints?|historias? de usuario|backlog|pull requests?|prs?|vercel|netlify|supabase)\b/g],
  ['Arreglar errores', /\b(bugs?|errors?|errores|fix|fixing|broken|crash\w*|failing|fails|doesn'?t work|not working|issue|traceback|exception|stack trace|debug|arregl\w+|corrig\w+|correg\w+|correccion(es)?|fall(a|as|o(?! (?:judicial|de(?:l| la) (?:corte|tribunal|juez|juzgado)))|ando|aron)|no (me )?(funciona|carga|abre|deja|aparece|sale|sirve)|se (cae|cayo|pego)|rot[oa]s?|solucion(a|ar|alo|emos))\b/g],
  ['Agentes y bots', /\b(automate|automation|workflows?|n8n|zapier|make\.com|agents?|cron|scheduled?|webhooks?|integrations?|mcp|pipeline|bots?|scrap(e|er|ing)|automatiz\w+|automatic\w+|agentes?|flujos? de trabajo|integrar|integracion(es)?|robots?|recordatorios?|cada (hora|lunes|manana)|(cada dia|todos los (dias|lunes)) a las?)\b/g],
  ['Textos y correos', /\b(write|writing|rewrite|posts?|linkedin|e-?mails?|copy|blog|article|caption|newsletter|youtube|outline|tweet|thread|hook|title|description|escrib\w+|redact\w+|reescrib\w+|textos?|correos?|mails?|gmail|mensajes?|whatsapp|guion(es)?|articulos?|cartas?|publicacion(es)?|instagram|tiktok|titulos?|resum\w+|copywriting|traduc\w+|parrafos?|borrador(es)?|cv|curriculum|ensayos?)\b/g],
  ['Datos y planillas', /\b(data|analy[sz]e|analysis|csv|spreadsheets?|sheets?|excels?|chart|report|metrics|sql|database|numbers|stats|forecast|datos|analiz\w+|analisis|planillas?|graficos?|metricas?|cifras|estadisticas?|calcul\w+|tablas?|regresion(es)?|dataset)\b/g],
  ['Investigar y aprender', /\b(research|explain|what is|how does|how do|learn|compare|summari[sz]e|understand|teach|why does|find out|investig\w+|explica\w*|que (es|son|significa)(?= [^.?!\n]{0,60}\?)|como (funciona|se hace|puedo)|por que|aprend\w+|compar\w+|averigu\w+|busca(r|me|lo)?|entender|ensena\w*|dime (como|que|cual|cuales))\b/g],
  ['Diseño y PPT', /\b(design|logos?|thumbnail|images?|videos?|animation|animate|colors?|fonts?|style|brand|branding|figma|render|edit|photos?|music|slides?|disen\w+|imagen(es)?|animacion(es)?|fotos?|fotografias?|colores|tipografias?|estilos?|canva|edita(r|lo|me)?|musica|presentacion(es)?|pptx?|power ?point|diapositivas?|laminas?|afiches?|banners?|3d|diagramas?|visual(es)?)\b/g],
  ['Instalar y configurar', /\b(deploy\w*|install|setup|set up|configure|server|docker|git|github|env|ssh|vps|aws|domain|dns|ci|instal\w+|configur\w+|servidor(es)?|dominio|despleg\w+|repositorio|repo|terminal|push|commits?|conect\w+|wi-?fi|router|permisos?|credencial(es)?|usb|arduino|drivers?|computador|compu|mac)\b/g],
  ['Ordenar la casa', /\b(refactor\w*|clean ?up|organi[sz]e|rename|simplify|restructure|reorgani[sz]e|migrat\w+|tidy|orden(ar|a|alo|ala|emos|ado)|limpi\w+|renombr\w+|simplific\w+|reestructur\w+|reorganiz\w+|organiz\w+|migra(r|cion)|borra(?!dor)\w*|elimin\w+|mueve|mover)\b/g],
  ['Revisar y probar', /\b(tests?|testing|review|audit\w*|verify|check|qa|lint|coverage|revis(?!ta)\w+|(?<!\b(?:tengo|tuve|tenemos|rendir|la|una|mi|esta|esa|otra|de|en|para) )prueba(lo|la)?(?! de(?! nuevo))|probar|probemos|verific\w+|chequea\w*|valida\w*|comprueb\w+|feedback|comentarios?)\b/g],
  ['Negocio y clientes', /\b(clients?|meetings?|invoices?|sales|business|proposals?|pitch|clientes?|reunion(es)?|propuestas?|cotiz\w+|factur\w+|boletas?|presupuestos?|empresas?|negocios?|ventas?|vender|marketing|contratos?|pagos?|pagaron|cobr\w+|socios?|gerentes?|finanzas|flujo de caja|precios?|comercial(es)?|crm|onboarding|sueldos?|rut|sii|dte|[\d.,]*\d ?uf|(en|la|valor) uf|informes?|jef[ea]s?|mercado|pyme|emprendimiento|guias? de despacho|proveedor(es)?|inversion(es)?|inversionistas?|startups?|kpis?|pendientes?|practicantes?|minuta)\b/g],
];

export function categorize(text) {
  if (!text) return OTHER;
  const t = norm(text);
  let cat = null, best = 0;
  for (const [name, re, debil] of CATEGORIES) { let n = (t.match(re) || []).length; if (n && debil) n += (t.match(debil) || []).length; if (n > best) { best = n; cat = name; } }
  return cat || OTHER;
}

// Modismos del chilenómetro. `re` se busca en el texto normalizado; `raw`, en el original,
// porque "PO" suele ser Product Owner y "Lucas" suele ser una persona.
const w = re => new RegExp(`(?<![a-z0-9])(?:${re})(?![a-z0-9])`);
const raw = re => new RegExp(`(?<![\\p{L}\\p{N}])(?:${re})(?![\\p{L}\\p{N}])`, 'u');
const WEON = '(?:a|re)?(?:we|wev|web|hue|huev|gue)on\\w*|wna?s?|(?:we|wev|web|huev|hue)(?:ea|ia)\\w+|we(?:ando|iando|is|ai)|we[bv]eo|hueveo';
const CHILENISMOS = [
  { name: 'cachai', re: w('cach(?:ai|ay|a[sn]?|o|amos|aste|ar|ando|ado|aba[ins]?|en)|no cache') },
  { name: 'al tiro', re: w('al tiro|altiro') },
  { name: 'weón', re: w(WEON) },
  { name: 'la weá', re: w('(?:we|wev|web|hue|huev)as?|(?:we|wev|web|hue|huev)adas?|(?:we|hue)a?itas?') },
  { name: 'po', raw: raw('(?<![./]|\\b(?:[Ee]l|[Aa]l|[Dd]el|[Uu]n|nuestro) )poh?|[Ss]ipo|[Nn]opo|(?<!\\b(?:en|de|por|a) )[Yy]apo(?!\\.cl)') }, // "el po" es Product Owner; "en yapo", el sitio de avisos
  { name: 'bacán', re: w('ba[ck]an(?:es|isim[oa])?|bkn') },
  { name: 'la raja', re: w('la raja') },
  { name: 'filete', re: w('(?:quedo|quedaron|esta|estan|estuvo|salio|anda|todo|super|bien|entero|ya|ok),? filete|^filete(?= *(?:$|[.,!]))') },
  { name: 'fome', re: w('fomes?|fomedad') },
  { name: 'pucha', re: w('puchas?|puchacay') },
  { name: 'caleta', re: w('(?<!\\b(?:la|las|una|esta|esa|en|a|de|desde|hacia|hasta|por) )caleta(?! de pesc)') },
  { name: 'la pega', re: w('(?<!(?:copi|cort)\\w* [^.\\n]{0,60})(?:las?|una|mis?|tus?|sus?|hartas?|muchas?|tanta|mas|poca|otra|nueva|buena|mala|esta|esa|de|sin|hay|tengo|tenia|tener|busco|buscar|buscando|encontre|encontrar|quiero) pegas?|pega nueva') },
  { name: 'lucas', re: w('(?:\\d[\\d.,]* ?|(?:una|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|quince|veinte|treinta|cuarenta|cincuenta|sesenta|setenta|ochenta|noventa|cien|mil|\\w+cientas|quinientas|unas|las|cuantas|hartas|muchas|pocas|tantas|buenas|mas|menos|juntar|ganar|gastar|faltan) )lucas?|luquitas?|todo a luca|a luca cada') },
  { name: 'compadre', re: w('compadres?') },
  { name: 'me tinca', re: w('tinca|tinco|tincar|tincaba|tincada') },
  { name: 'cuático', re: w('cuatic[oa]s?') },
  { name: 'brígido', re: w('brigid[oa]s?') },
  { name: 'piola', re: w('piolas?|piolita') },
  { name: 'penca', re: w('pencas?') },
  { name: 'charcha', re: w('charchas?') },
  { name: 'apañar', raw: raw('[Aa]p[aá]ñ\\p{L}*|apanai|apaname') },
  { name: 'qué lata', re: w('que lata|(?:da|dan|dio|dar|daba) (?:una |mucha |harta |tanta |caleta de )?lata|later[oa]s?') },
  { name: 'harto', re: w('(?<!\\b(?:estoy|estaba|estamos|quede|ando|tan|muy|(?:me|nos|te|lo|la) (?:tienen?|tenian?)) )hart[oa]s?(?! del?(?![a-z]))') }, // "harto" de mucho, no de aburrido
  { name: 'pololear', re: w('polol\\w+') },
  { name: 'chuta', re: w('chuta|chuata') },
  { name: 'wena', re: w('wen[ao]s?|wenisim[oa]') },
  { name: 'achuntar', re: w('achunt\\w+') },
  { name: 'carrete', re: w('carretes?(?! de (?:hilo|pesca|filamento|pla|cable|nylon|lana|fotos|pelicula))|carretea\\w*') },
  { name: 'estai, querís', re: w('(?:est|and|habl|pas|mand|dej|ayud|explic|revis|opin|pens|busc|mostr|fij|acord|llam|necesit|us|ocup|cambi|arregl|agreg|recomend|record|encontr|equivoc|pregunt|trabaj|cont|tir|qued|sac|pag|compr|demor|se|teng|hag|dig|pong|vay|quier|pued|teni|podi|queri|sabi|haci|estab|er|deberi|podri)ai|(?<!steve )vai|(?:me|te|le) dai|queris?|podis?|(?<!wabi[ -])sabis?|hacis?|decis?|teni|(?<!\\b(?:de|del|al|el|un|y|o|los|mis|jugar|jugando|jueg\\w+|mesa) )tenis (?:que|razon|idea|un|una|algun|alguna|mi|tu)|creis|eris') },
];
const GARABATOS = w(`mierda\\w*|put[ao]s?|putamadre|chuch(?:as?|eta\\w*)|ctm+|conchet\\w*|conches\\w*|concha (?:de )?(?:tu|su|la) \\w+|(?:re)?culia(?!can)\\w*|(?:re)?culea\\w*|q(?:l|lo|la|los|las|ls|liao|liaos|lia)|cag(?:a\\w*|o|ue|on\\w*)|(?<!\\b(?:el|la|un|una|del|al|como|los|rol|cargo|manager) \\(?)csm|${WEON}|wtf|wth|ffs|fuck\\w*|shit(?:s|ty|show)?|damn(?:ed|it)?|goddamn`);

// Reclamos y celebraciones: tienen que hablar de lo que hizo Claude, no de lo que la persona pide ("que quede perfecto")
// ni de otra cosa mala ("mi impresora no funciona").
const MALO = '(?:mal[oa]?s?|horribles?|pesim[oa]s?|fe[oa]s?|feisim[oa]s?|fomes?|pencas?|charchas?|peor(?:es)?|rar[oa]s?|incorrect[oa]s?|como las (?:weas|huevas))';
const RECLAMO = new RegExp([
  "\\bthat'?s wrong|\\bstill (?:not|broken|doesn'?t|isn'?t)|\\bnot what i (?:asked|wanted)|\\bdoesn'?t work|\\byou broke|\\bnope\\b",
  `\\b(?:quedo|quedaron|se ve|se ven|salio|lo encuentro|la encuentro|dejaste) (?:muy |super |bien |mas |todo )?${MALO}\\b`,
  `(?:^|[.,!\\n] *|\\b(?:eso|ahi|asi|todavia|aun|sigue|ahora|no) )esta (?:muy |super |bien |todo )?${MALO}\\b(?! (?:si|visto|que)\\b)`,
  '(?:^|[.,!\\n] *)(?:que|muy|super) (?:fe[oa]s?|fomes?|pencas?|charchas?|horribles?|pesim[oa]s?)\\b',
  '\\bsigue (?:sin|igual|mal[oa]?|fallando|saliendo|apareciendo|dando|tirando|pegad[oa]|con el mismo)\\b',
  '(?:^|[.,!\\n] *|\\b(?:sigue|todavia|aun|y|pero|asi|eso|ahora) )no (?:me )?(?:funcion[ao]|sirve|sirvio|carga|cargo|sale|convence|resulto|anda)\\b',
  '\\bno me gust[ao]\\b(?! (?:mi|\\w+[aei]r)\\b)',
  '\\beso no (?:es|era)\\b(?! (?:un|una|problema|necesario|importante|urgente|todo|tan)\\b)|\\bno (?:es|era) (?:eso|asi)\\b|\\bno es lo que (?:te |yo )?(?:pedi|queria|quiero|dije)\\b',
  '\\b(?:te equivoca(?:ste|i)|(?:te )?inventaste|te saltaste|te falto|no te pedi|te pedi otr[oa]|no (?:me )?entendiste|lo hiciste mal|la (?:cagaste|embarraste)|quedo la (?:caga|embarrada|escoba)|nada que ver|asi no(?= *(?:[.,!]|$|po\\b))|no me chamull\\w+)\\b',
  '\\b(?:el|lo) mismo error\\b|\\botra vez lo mismo\\b|\\bhazlo de nuevo\\b',
].join('|'));
const ELOGIO = '(?:wow|perfect[oa]?s?|excelentes?|genial(?:es)?|increibles?|amazing|awesome|incredible|beautiful|insane|ba[ck]an|bkn|la raja|filete|espectacular(?:es)?|impecables?|hermos[oa]s?|notable|buenisim[oa]s?)';
const YA = '(?:(?:ah|ya|ok|okey|si|uf+|wow|wena|buena|oye|listo|dale|eso|ahora si)\\W+)*'; // lo que suele ir antes: "ah, ya, perfecto"
const CELEBRA = new RegExp([
  `^\\W*${YA}${ELOGIO}\\b(?! (?:manejo|dominio|nivel|cliente|oportunidad|desconocid[oa]|para|de|en)\\b)`,
  `[.!?\\n] *${YA}${ELOGIO}(?= *(?:[.,!?\\n]|$))`,
  `(?<!\\b(?:no|que|si) )\\b(?:quedo|quedaron|esta|estan|estuvo|salio|se ven?|funciona|funciono|is|are|was|looks?|(?:it|that)'?s) (?:muy |super |bien |todo |re |just |so |absolutely )?${ELOGIO}\\b`,
  '\\b(?:love it|nailed it|me encant[ao]|te pasaste|la rompiste|la hiciste|le achuntaste|grande claude|wena|justo lo que (?:necesitaba|queria|buscaba)|eres (?:una? )?(?:crack|sec[oa]|geni[oa]|cap[oa]|maquina|lo maximo))\\b',
].join('|'));

// Comandos propios de Claude Code: no son prompts.
export const BUILTIN_SLASH = new Set(['/clear', '/compact', '/model', '/config', '/help', '/resume', '/login', '/logout', '/cost', '/status',
  '/exit', '/quit', '/memory', '/permissions', '/doctor', '/init', '/mcp', '/hooks', '/agents', '/context', '/usage', '/rewind',
  '/effort', '/fast', '/vim', '/theme', '/terminal-setup', '/ide', '/add-dir', '/export', '/bug', '/feedback', '/release-notes',
  '/statusline', '/upgrade', '/plugin', '/plugins', '/output-style', '/todos', '/tasks', '/bashes', '/privacy-settings', '/rename',
  '/stats', '/insights', '/goal', '/loop', '/sandbox', '/btw', '/copy', '/skills', '/remote-control', '/install-github-app', '/autocompact', '/rate-limit-options',
  '/new', '/reset', '/settings', '/continue', '/undo', '/checkpoint', '/rc', '/share', '/changelog', '/allowed-tools', '/branch', '/cd', '/diff', '/desktop', '/app',
  '/mobile', '/ios', '/android', '/usage-credits', '/chrome', '/color', '/focus', '/tui', '/scroll-speed', '/voice', '/keybindings', '/recap', '/stop', '/advisor', '/artifacts',
  '/notifications', '/list-agents', '/reload-plugins', '/reload-skills', '/remote-env', '/restart', '/update', '/tags', '/project', '/workflows', '/passes', '/powerup', '/radio', '/stickers', '/teleport']);

// Un trozo de regex o slice mantiene viva la línea completa de la que salió; esto lo copia aparte.
export const suelto = s => Buffer.from(s).toString();
// Contexto que la app o la extensión de VS Code pone antes de lo que escribió la persona.
const CONTEXTO = /^\s*<(system-reminder|ide_opened_file|ide_selection|artifact-view-context|terminal|terminal-selection|browser|browser_instruction|document|uploaded_files|sync_sources|refs|preview-annotation-context|launch-selected-element|mobile-simulator-selected-element|connected_office_files|slack_context|slack_message_context)\b[^>]*>[\s\S]*?<\/\1>\s*/;
export const sinContexto = s => { let t = s, n; while ((n = t.replace(CONTEXTO, '')) !== t) t = n; return t; };
export const pad = n => (n < 10 ? '0' + n : '' + n);
export const dayKey = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const inc = (o, k, n = 1) => { o[k] = (o[k] || 0) + n; };

export function wordCount(s) {
  let n = 0, inWord = false;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    const ws = c === 32 || c === 10 || c === 9 || c === 13;
    if (!ws && !inWord) { n++; inWord = true; } else if (ws) inWord = false;
  }
  return n;
}

export function newAgg() {
  return {
    files: 0, bytes: 0, subagentFiles: 0,
    models: {},               // modelo -> { msgs, input, output, cacheRead, cacheWrite, cacheWrite1h }
    tools: {}, skills: {}, slash: {}, langs: {},
    hours: new Array(24).fill(0), weekdays: new Array(7).fill(0),
    days: {},                 // AAAA-MM-DD -> { prompts, msgs, minutes, tokens, sessions }
    sessions: [],
    prompts: 0, promptWords: 0, slashPrompts: 0,
    please: 0, thanks: 0, sorry: 0, swears: 0, pushback: 0, allCaps: 0, questions: 0, wow: 0,
    ownPrompts: 0, chilenoPrompts: 0, chilenismos: {}, // solo mensajes cortos, escritos a mano
    interrupts: 0, absolutelyRight: 0, greatQuestion: 0, claudeWords: 0, assistantTurns: 0,
    gitCommits: 0, gitPushes: 0, webSearches: 0, webFetches: 0, subagentsSpawned: 0, todoUpdates: 0,
    linesWritten: 0, filesTouched: 0,
    versions: {}, sids: {},   // sids: sesiones que aparecen en los archivos, también las copiadas
    firstPrompt: null, longestPrompt: null,
  };
}

// Suma un prompt: palabras, la boleta (por favor, gracias, garabatos...), preguntas, MAYÚSCULAS y modismos.
// Devuelve el largo del prompt en palabras.
export function scorePrompt(A, prompt) {
  const words = wordCount(prompt);
  A.promptWords += words;
  const own = ownText(prompt);
  if (!own || wordCount(own) > OWN_MAX_WORDS) return words;
  A.ownPrompts++;
  const low = norm(own);
  if (/\b(please|pl[sz]|plis+|por ?favor+|porfa\w*|por fa|porfi+s*|x ?fa(?:vor)?|xfi)\b/.test(low)) A.please++;
  if (/\b(thank you|thanks|thx|appreciate it|gra[cs]ia+s+(?! al? (?!ti\b|usted))|grax|agradezco|se agradece)\b/.test(low)) A.thanks++;
  if (/\b(sorry|my bad|apologies|perdon|disculpa\w*|lo siento|me equivoque)\b/.test(low)) A.sorry++;
  if (GARABATOS.test(low)) A.swears++;
  if (RECLAMO.test(low)) A.pushback++;
  if (CELEBRA.test(low)) A.wow++;
  if (own.includes('?')) A.questions++;
  const letters = own.replace(/[^\p{L}]/gu, '');
  if (letters.length >= 12 && letters.replace(/[^\p{Lu}]/gu, '').length / letters.length > 0.75) A.allCaps++;
  let any = false;
  for (const c of CHILENISMOS) if (c.raw ? c.raw.test(own) : c.re.test(low)) { inc(A.chilenismos, c.name); any = true; }
  if (any) A.chilenoPrompts++;
  return words;
}

// Suma una respuesta de Claude: palabras y muletillas.
export function scoreReply(A, text) {
  A.claudeWords += wordCount(text);
  const low = norm(text);
  if (/absolutely right|tienes (toda )?(la |mucha )?razon/.test(low)) A.absolutelyRight++;
  if (/great question|(buena|excelente|gran) pregunta/.test(low)) A.greatQuestion++;
}
