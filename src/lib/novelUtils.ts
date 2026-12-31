import {
  CHAPTER_LIMITS,
  CHARACTER_LIMITS,
  NOVEL_LIMITS,
  WORLD_LIMITS,
  type ChapterItem,
  type CharacterSheet,
  type Novel,
  type NovelBundle,
  type WorldEntry,
} from '../types/novel';

export function generateId(prefix = 'id'): string {
  const random = Math.random().toString(36).slice(2, 10);
  const time = Date.now().toString(36);
  const raw = `${prefix}_${time}_${random}`.replace(/[^a-zA-Z0-9_-]/g, '');
  return raw.slice(0, 64);
}

export function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).filter(Boolean).length;
}

export function clampInt(value: number, min: number, max: number): number {
  const rounded = Math.round(Number.isFinite(value) ? value : min);
  return Math.max(min, Math.min(max, rounded));
}

export function clampText(value: string, maxLen: number): string {
  return (value ?? '').slice(0, maxLen);
}

export function sanitizeNovelFields(novel: Novel, ownerId: string) {
  return {
    ownerId,
    title: clampText(novel.title.trim() || 'Novela sin título', NOVEL_LIMITS.TITLE_MAX),
    subtitle: clampText(novel.subtitle, NOVEL_LIMITS.SUBTITLE_MAX),
    genre: novel.genre,
    logline: clampText(novel.logline, NOVEL_LIMITS.LOGLINE_MAX),
    openingHook: clampText(novel.openingHook, NOVEL_LIMITS.HOOK_MAX),
    centralConflict: clampText(novel.centralConflict, NOVEL_LIMITS.CONFLICT_MAX),
    theme: clampText(novel.theme, NOVEL_LIMITS.THEME_MAX),
    wordGoal: clampInt(novel.wordGoal, NOVEL_LIMITS.WORD_GOAL_MIN, NOVEL_LIMITS.WORD_GOAL_MAX),
    coverPreset: novel.coverPreset,
    coverAccent: clampText(novel.coverAccent || '#C81E3A', 32),
    totalWords: clampInt(novel.totalWords, 0, 10_000_000),
    chapterCount: clampInt(novel.chapterCount, 0, NOVEL_LIMITS.MAX_CHAPTERS),
  };
}

export function sanitizeCharacterFields(
  char: CharacterSheet,
  ownerId: string,
  novelId: string,
) {
  return {
    ownerId,
    novelId,
    name: clampText(char.name.trim() || 'Personaje sin nombre', CHARACTER_LIMITS.NAME_MAX),
    role: char.role,
    ageAppearance: clampText(char.ageAppearance, CHARACTER_LIMITS.AGE_APPEARANCE_MAX),
    surfaceDesire: clampText(char.surfaceDesire, CHARACTER_LIMITS.DESIRE_MAX),
    internalNeed: clampText(char.internalNeed, CHARACTER_LIMITS.NEED_MAX),
    woundSecret: clampText(char.woundSecret, CHARACTER_LIMITS.WOUND_MAX),
    quirkTrait: clampText(char.quirkTrait, CHARACTER_LIMITS.QUIRK_MAX),
    ability: clampText(char.ability, CHARACTER_LIMITS.ABILITY_MAX),
    protagonistBond: clampText(char.protagonistBond, CHARACTER_LIMITS.BOND_MAX),
    order: clampInt(char.order, 0, 500),
  };
}

export function sanitizeWorldFields(
  entry: WorldEntry,
  ownerId: string,
  novelId: string,
) {
  return {
    ownerId,
    novelId,
    title: clampText(entry.title.trim() || 'Ficha de mundo', WORLD_LIMITS.TITLE_MAX),
    category: entry.category,
    sensoryDetails: clampText(entry.sensoryDetails, WORLD_LIMITS.SENSORY_MAX),
    rulesLimits: clampText(entry.rulesLimits, WORLD_LIMITS.RULES_MAX),
    plotImpact: clampText(entry.plotImpact, WORLD_LIMITS.IMPACT_MAX),
    order: clampInt(entry.order, 0, 500),
  };
}

export function sanitizeChapterFields(
  chapter: ChapterItem,
  ownerId: string,
  novelId: string,
) {
  const safeContent = clampText(chapter.content, CHAPTER_LIMITS.CONTENT_MAX);
  return {
    ownerId,
    novelId,
    actPhase: clampText(chapter.actPhase, CHAPTER_LIMITS.ACT_MAX),
    title: clampText(chapter.title.trim() || 'Capítulo sin título', CHAPTER_LIMITS.TITLE_MAX),
    povCharacterId: clampText(chapter.povCharacterId, 128),
    povCharacterName: clampText(chapter.povCharacterName, 120),
    sceneGoal: clampText(chapter.sceneGoal, CHAPTER_LIMITS.SCENE_GOAL_MAX),
    conflict: clampText(chapter.conflict, CHAPTER_LIMITS.CONFLICT_MAX),
    cliffhanger: clampText(chapter.cliffhanger, CHAPTER_LIMITS.CLIFFHANGER_MAX),
    status: chapter.status,
    wordGoal: clampInt(
      chapter.wordGoal,
      CHAPTER_LIMITS.WORD_GOAL_MIN,
      CHAPTER_LIMITS.WORD_GOAL_MAX,
    ),
    content: safeContent,
    wordCount: clampInt(countWords(safeContent), 0, 200_000),
    order: clampInt(chapter.order, 0, NOVEL_LIMITS.MAX_CHAPTERS),
  };
}

export function createBlankNovel(ownerId: string): NovelBundle {
  const now = Date.now();
  const novelId = generateId('nov');
  return {
    novel: {
      id: novelId,
      ownerId,
      title: 'Nueva Novela Ligera — Volumen 1',
      subtitle: 'Borrador de trabajo',
      genre: 'Fantasía / Isekai',
      logline: '',
      openingHook: '',
      centralConflict: '',
      theme: '',
      wordGoal: 55000,
      coverPreset: 'fantasy_twilight',
      coverAccent: '#C81E3A',
      totalWords: 0,
      chapterCount: 0,
      createdAt: now,
      updatedAt: now,
    },
    characters: [],
    world: [],
    chapters: [],
  };
}

export function createSampleNovel(ownerId: string): NovelBundle {
  const now = Date.now();
  const novelId = generateId('nov');
  const protaId = generateId('char');
  const deuteroId = generateId('char');
  const antagId = generateId('char');

  const chapters: ChapterItem[] = [
    {
      id: generateId('chap'),
      ownerId,
      novelId,
      actPhase: 'Prólogo',
      title: 'La última campanada del andén siete',
      povCharacterId: protaId,
      povCharacterName: 'Aoi Mizuno',
      sceneGoal:
        'Presentar la anomalía temporal de la estación cubierta de lluvia y el descubrimiento del reloj detenido.',
      conflict:
        'El último tren de la medianoche pasa de largo sin detenerse, pero deja tras de sí un libro sellado con tinta plateada.',
      cliffhanger:
        'Al abrir la primera página, Aoi escucha su propio nombre pronunciado desde las vías vacías.',
      status: 'borrador',
      wordGoal: 2500,
      content:
        'La lluvia de octubre no caía en línea recta sobre el andén siete; parecía quedar suspendida a medio metro del suelo, como si alguien hubiera olvidado darle cuerda a la noche.\n\nAoi ajustó la correa de su bolso y observó el reloj analógico colgado bajo el letrero metálico. Las agujas marcaban las once y cincuenta y nueve desde hacía tres días.\n\n— ¿Otra vez esperando el expreso que no figura en el horario? —preguntó una voz serena detrás de las columnas húmedas.\n\n* * *\n\nSobre el banco de madera descansaba un volumen encuadernado en tela carmesí. No tenía título en el lomo, pero sus páginas olían a ozono, té negro y papel recién impreso.',
      wordCount: 112,
      order: 0,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: generateId('chap'),
      ownerId,
      novelId,
      actPhase: 'Acto I · Descubrimiento',
      title: 'El archivo de los minutos perdidos',
      povCharacterId: protaId,
      povCharacterName: 'Aoi Mizuno',
      sceneGoal:
        'Aoi sigue las coordenadas del libro hasta la Torre del Archivo en las afueras del distrito antiguo.',
      conflict:
        'Renji intenta confiscarle el volumen antes de que rompa el sello de memoria.',
      cliffhanger:
        'El catálogo revela que el año en curso ha sido borrado de los registros públicos.',
      status: 'esquema',
      wordGoal: 4500,
      content: '',
      wordCount: 0,
      order: 1,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: generateId('chap'),
      ownerId,
      novelId,
      actPhase: 'Acto II · Prueba',
      title: 'Tinta sobre el cristal empañado',
      povCharacterId: deuteroId,
      povCharacterName: 'Renji Kurosawa',
      sceneGoal:
        'Negociar una tregua temporal para restaurar el distrito sumergido en la hora muerta.',
      conflict:
        'Cada corrección en el manuscrito borra un recuerdo personal de quien sostiene la pluma.',
      cliffhanger:
        'Aoi descubre que el nombre del autor original coincide con el de su hermana desaparecida.',
      status: 'idea',
      wordGoal: 5000,
      content: '',
      wordCount: 0,
      order: 2,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: generateId('chap'),
      ownerId,
      novelId,
      actPhase: 'Epílogo',
      title: 'Primera mañana sin neblina',
      povCharacterId: protaId,
      povCharacterName: 'Aoi Mizuno',
      sceneGoal:
        'Cerrar el arco del primer volumen mostrando el precio pagado y la apertura hacia la capital.',
      conflict:
        'El reloj de la estación vuelve a avanzar, pero un segundo tren azul aparece en el horizonte.',
      cliffhanger:
        'En el boleto sobrante aparece impreso «Volumen II: El Meridiano de Ceniza».',
      status: 'idea',
      wordGoal: 2200,
      content: '',
      wordCount: 0,
      order: 3,
      createdAt: now,
      updatedAt: now,
    },
  ];

  const totalWords = chapters.reduce((acc, c) => acc + c.wordCount, 0);

  return {
    novel: {
      id: novelId,
      ownerId,
      title: 'Crónica de los Relojes de Lluvia',
      subtitle: 'Volumen 1 · El archivo de la hora muerta',
      genre: 'Sobrenatural Urbano',
      logline:
        'Cuando los relojes de un barrio costero se detienen a las 23:59, una estudiante de archivo descubre un libro cuyas correcciones reescriben el tiempo a costa de sus propios recuerdos.',
      openingHook:
        'En un andén cubierto de lluvia inmóvil, un tren fantasma deja caer un volumen sin título que responde cuando lo llaman por su nombre.',
      centralConflict:
        'Aoi debe restaurar el flujo temporal antes de que el barrio entero se disuelva en la Hora Muerta, enfrentando a los censores del Gremio del Péndulo.',
      theme: 'El valor de recordar incluso aquello que duele perder.',
      wordGoal: 55000,
      coverPreset: 'urban_rain',
      coverAccent: '#C81E3A',
      totalWords,
      chapterCount: chapters.length,
      createdAt: now,
      updatedAt: now,
    },
    characters: [
      {
        id: protaId,
        ownerId,
        novelId,
        name: 'Aoi Mizuno',
        role: 'Protagonista',
        ageAppearance: '17 años · Cabello azabache recogido con horquilla de latón, abrigo gris largo.',
        surfaceDesire: 'Encontrar a su hermana mayor desaparecida durante la tormenta del invierno pasado.',
        internalNeed: 'Aceptar que no puede congelar el pasado para evitar nuevas pérdidas.',
        woundSecret: 'Conserva una carta sin abrir escrita con su propia caligrafía futura.',
        quirkTrait: 'Anota las horas exactas en el margen inferior de cada recibo o boleto.',
        ability: 'Lectura de Tinta Latente: percibe las enmiendas borradas en cualquier documento vinculado a la Hora Muerta.',
        protagonistBond: 'Protagonista de la historia.',
        order: 0,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: deuteroId,
        ownerId,
        novelId,
        name: 'Renji Kurosawa',
        role: 'Deuteragonista',
        ageAppearance: '18 años · Ojos ámbar cansados, bufanda color pizarra y guantes sin dedos.',
        surfaceDesire: 'Confiscar los tomos errantes para cumplir su cuota con el Gremio del Péndulo.',
        internalNeed: 'Atreverse a desobedecer una orden injusta para proteger a alguien real.',
        woundSecret: 'Ya sacrificó tres años de su infancia para sellar una grieta anterior.',
        quirkTrait: 'Golpea suavemente dos veces la tapa de su reloj de bolsillo antes de hablar.',
        ability: 'Ancla de Mercurio: congela un objeto durante doce segundos dibujando un trazo vertical en el aire.',
        protagonistBond: 'Rival inicial que se convierte en su aliado táctico en el Archivo.',
        order: 1,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: antagId,
        ownerId,
        novelId,
        name: 'Señora Kirishima',
        role: 'Antagonista',
        ageAppearance: '34 años · Traje sastre marfil impecable, lentes de montura fina sin patillas.',
        surfaceDesire: 'Preservar el equilibrio de la ciudad eliminando cualquier distrito contaminado.',
        internalNeed: 'Reconocer que las personas no son erratas descartables.',
        woundSecret: 'Fue quien redactó el primer edicto que aisló el barrio costero.',
        quirkTrait: 'Nunca pronuncia nombres propios; se refiere a cada persona por su número de folio.',
        ability: 'Tijera de Edición: corta el vínculo causal entre una escena y su consecuencia inmediata.',
        protagonistBond: 'Superior de Renji y principal obstáculo institucional para Aoi.',
        order: 2,
        createdAt: now,
        updatedAt: now,
      },
    ],
    world: [
      {
        id: generateId('wld'),
        ownerId,
        novelId,
        title: 'La Hora Muerta (23:59)',
        category: 'Sistema de Poder / Magia',
        sensoryDetails: 'Gotas suspendidas en el aire, olor metálico a lluvia fría y ecos graves cuando alguien camina sobre los charcos.',
        rulesLimits: 'Toda alteración escrita en el Códice Carmesí exige un recuerdo equivalente como pago irrevocable. No se puede resucitar a nadie.',
        plotImpact: 'Obliga a Aoi y Renji a elegir qué memoria están dispuestos a entregar en cada capítulo.',
        order: 0,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: generateId('wld'),
        ownerId,
        novelId,
        title: 'Estación Yunagi y Andén Siete',
        category: 'Lugar Clave',
        sensoryDetails: 'Faroles de papel tibio reflejados en los adoquines mojados, tablero mecánico que chasquea sin cambiar de destino.',
        rulesLimits: 'Solo resulta visible para quienes cargan un objeto desfasado del tiempo oficial.',
        plotImpact: 'Funciona como umbral recurrente entre la vida cotidiana y la trama sobrenatural.',
        order: 1,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: generateId('wld'),
        ownerId,
        novelId,
        title: 'Gremio del Péndulo',
        category: 'Facción o Gremio',
        sensoryDetails: 'Oficinas de madera oscura, archiveros con lámparas verdes y silencio absoluto.',
        rulesLimits: 'Sus inspectores tienen prohibido intervenir directamente ante civiles salvo autorización del Consejo de Folio.',
        plotImpact: 'Define las restricciones políticas y la tensión constante de ser descubiertos.',
        order: 2,
        createdAt: now,
        updatedAt: now,
      },
    ],
    chapters,
  };
}

export function build8ChapterTemplate(
  novelId: string,
  ownerId: string,
  characters: CharacterSheet[],
  startingOrder: number,
): ChapterItem[] {
  const now = Date.now();
  const lead = characters[0];
  const povId = lead ? lead.id : '';
  const povName = lead ? lead.name : 'Por asignar';

  const template: Array<{
    actPhase: string;
    title: string;
    sceneGoal: string;
    conflict: string;
    cliffhanger: string;
    wordGoal: number;
  }> = [
    {
      actPhase: 'Prólogo',
      title: 'El primer presagio',
      sceneGoal: 'Instalar el tono del volumen y mostrar la anomalía o promesa central en acción.',
      conflict: 'Algo irrumpe en el orden habitual antes de que el protagonista comprenda las reglas.',
      cliffhanger: 'Una revelación breve deja una pregunta abierta que conecta con el Capítulo 1.',
      wordGoal: 2200,
    },
    {
      actPhase: 'Acto I · Planteamiento',
      title: 'La rutina antes del umbral',
      sceneGoal: 'Presentar al protagonista, su deseo superficial y su entorno cotidiano.',
      conflict: 'El incidente incitador altera su equilibrio y lo obliga a tomar una decisión.',
      cliffhanger: 'Acepta o queda arrastrado hacia el mundo extraordinario sin marcha atrás.',
      wordGoal: 4500,
    },
    {
      actPhase: 'Acto I · Impulso',
      title: 'El encuentro inesperado',
      sceneGoal: 'Introducir al deuteragonista o aliado clave y las reglas básicas del conflicto.',
      conflict: 'Choque de métodos o desconfianza mutua ante una primera amenaza menor.',
      cliffhanger: 'Descubren que el problema es mucho mayor de lo que aparentaba.',
      wordGoal: 4800,
    },
    {
      actPhase: 'Acto II · Desarrollo',
      title: 'Las reglas del juego',
      sceneGoal: 'Explorar el mundo, poner a prueba las habilidades y profundizar el vínculo central.',
      conflict: 'El antagonista o sistema impone una restricción o fecha límite concreta.',
      cliffhanger: 'Una pista falsa o trampa expone la vulnerabilidad del protagonista.',
      wordGoal: 5200,
    },
    {
      actPhase: 'Acto II · Punto Medio',
      title: 'El giro del espejo',
      sceneGoal: 'Cambiar la comprensión del conflicto mediante una verdad oculta o traición.',
      conflict: 'Victoria pírrica o revelación que obliga a replantear la estrategia completa.',
      cliffhanger: 'Lo que el protagonista protegía entra en peligro directo.',
      wordGoal: 5500,
    },
    {
      actPhase: 'Acto II · Crisis',
      title: 'La hora más oscura',
      sceneGoal: 'Poner a prueba la necesidad interna del personaje frente a su herida o secreto.',
      conflict: 'Separación del grupo, pérdida temporal o coste emocional inevitable.',
      cliffhanger: 'Una decisión desesperada abre la ruta hacia el enfrentamiento final.',
      wordGoal: 5200,
    },
    {
      actPhase: 'Acto III · Clímax',
      title: 'El precio de la resolución',
      sceneGoal: 'Resolver el conflicto central del Volumen 1 uniendo estrategia, habilidad y arco interno.',
      conflict: 'Duelo definitivo contra el antagonista donde la regla del mundo se lleva al límite.',
      cliffhanger: 'Victoria con cicatriz: el problema local termina, pero algo mayor despierta.',
      wordGoal: 6000,
    },
    {
      actPhase: 'Epílogo',
      title: 'Ecos para el próximo volumen',
      sceneGoal: 'Mostrar las consecuencias cotidianas tras el clímax y el nuevo equilibrio.',
      conflict: 'Tensión latente o promesa silenciosa entre los personajes sobrevivientes.',
      cliffhanger: 'Semilla narrativa lista para abrir el Volumen 2.',
      wordGoal: 2400,
    },
  ];

  return template.map((item, idx) => ({
    id: generateId('chap'),
    ownerId,
    novelId,
    actPhase: item.actPhase,
    title: item.title,
    povCharacterId: povId,
    povCharacterName: povName,
    sceneGoal: item.sceneGoal,
    conflict: item.conflict,
    cliffhanger: item.cliffhanger,
    status: 'esquema',
    wordGoal: item.wordGoal,
    content: '',
    wordCount: 0,
    order: startingOrder + idx,
    createdAt: now + idx,
    updatedAt: now + idx,
  }));
}

export function exportNovelToMarkdown(bundle: NovelBundle): void {
  const { novel, characters, world, chapters } = bundle;
  const sortedChapters = [...chapters].sort((a, b) => a.order - b.order);
  const sortedChars = [...characters].sort((a, b) => a.order - b.order);
  const sortedWorld = [...world].sort((a, b) => a.order - b.order);

  const lines: string[] = [];
  lines.push(`# ${novel.title}`);
  if (novel.subtitle) {
    lines.push(`*${novel.subtitle}*`);
  }
  lines.push('');
  lines.push(`- **Género:** ${novel.genre}`);
  lines.push(`- **Meta del volumen:** ${novel.wordGoal.toLocaleString('es-ES')} palabras`);
  lines.push(
    `- **Progreso actual:** ${novel.totalWords.toLocaleString('es-ES')} palabras en ${sortedChapters.length} capítulos`,
  );
  lines.push('');

  lines.push('---');
  lines.push('## 1. Premisa Editorial');
  lines.push('');
  if (novel.logline) lines.push(`**Logline:** ${novel.logline}\n`);
  if (novel.openingHook) lines.push(`**Gancho inicial:** ${novel.openingHook}\n`);
  if (novel.centralConflict) lines.push(`**Conflicto central:** ${novel.centralConflict}\n`);
  if (novel.theme) lines.push(`**Tema:** ${novel.theme}\n`);

  lines.push('---');
  lines.push('## 2. Elenco de Personajes');
  lines.push('');
  if (sortedChars.length === 0) {
    lines.push('*Sin personajes registrados.*');
  } else {
    for (const char of sortedChars) {
      lines.push(`### ${char.name} (${char.role})`);
      if (char.ageAppearance) lines.push(`- **Edad y apariencia:** ${char.ageAppearance}`);
      if (char.surfaceDesire) lines.push(`- **Deseo superficial:** ${char.surfaceDesire}`);
      if (char.internalNeed) lines.push(`- **Necesidad interna:** ${char.internalNeed}`);
      if (char.woundSecret) lines.push(`- **Herida / Secreto:** ${char.woundSecret}`);
      if (char.quirkTrait) lines.push(`- **Manía / Rasgo:** ${char.quirkTrait}`);
      if (char.ability) lines.push(`- **Habilidad:** ${char.ability}`);
      if (char.protagonistBond)
        lines.push(`- **Vínculo con el protagonista:** ${char.protagonistBond}`);
      lines.push('');
    }
  }

  lines.push('---');
  lines.push('## 3. Mundo y Reglas');
  lines.push('');
  if (sortedWorld.length === 0) {
    lines.push('*Sin fichas de mundo registradas.*');
  } else {
    for (const item of sortedWorld) {
      lines.push(`### ${item.title} — ${item.category}`);
      if (item.sensoryDetails) lines.push(`- **Detalles sensoriales:** ${item.sensoryDetails}`);
      if (item.rulesLimits) lines.push(`- **Reglas y límites:** ${item.rulesLimits}`);
      if (item.plotImpact) lines.push(`- **Impacto en la trama:** ${item.plotImpact}`);
      lines.push('');
    }
  }

  lines.push('---');
  lines.push('## 4. Manuscrito Completo');
  lines.push('');
  if (sortedChapters.length === 0) {
    lines.push('*Aún no hay capítulos en el manuscrito.*');
  } else {
    sortedChapters.forEach((chap, idx) => {
      const num = idx + 1;
      const prefix = chap.actPhase ? `${chap.actPhase} · ` : '';
      lines.push(`### ${num}. ${prefix}${chap.title}`);
      lines.push(
        `*POV: ${chap.povCharacterName || 'Sin asignar'} · Palabras: ${chap.wordCount.toLocaleString('es-ES')} / ${chap.wordGoal.toLocaleString('es-ES')}*`,
      );
      lines.push('');
      if (chap.content.trim()) {
        lines.push(chap.content.trim());
      } else {
        lines.push('*(Capítulo pendiente de redacción)*');
      }
      lines.push('');
      lines.push('---');
      lines.push('');
    });
  }

  const blob = new Blob([lines.join('\n')], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const safeFile = novel.title
    .toLowerCase()
    .replace(/[^a-z0-9áéíóúñü]+/gi, '-')
    .replace(/^-|-$/g, '');
  a.href = url;
  a.download = `${safeFile || 'novela'}-bunkotaller.md`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function normalizeImportedGenre(raw: string): Novel['genre'] {
  const valid: Novel['genre'][] = [
    'Fantasía / Isekai',
    'Sobrenatural Urbano',
    'Comedia Romántica',
    'Misterio y Suspenso',
    'Ciencia Ficción',
    'Fantasía Oscura',
    'Slice of Life',
    'Acción y Aventura',
  ];
  const matched = valid.find(
    (g) => g.toLowerCase() === raw.trim().toLowerCase(),
  );
  return matched ?? 'Fantasía / Isekai';
}

function cleanPlaceholderBody(raw: string): string {
  const trimmed = raw
    .replace(/\n*---\s*$/, '')
    .trim();
  if (/^\*\(Capítulo pendiente de redacción\)\*$/i.test(trimmed)) {
    return '';
  }
  return trimmed;
}

export function parseMarkdownToNovelBundle(
  markdown: string,
  ownerId: string,
  fallbackFileName = 'Novela importada',
): NovelBundle {
  const normalized = markdown.replace(/\r\n/g, '\n');
  const now = Date.now();
  const novelId = generateId('nov');

  // Extract top-level metadata
  const titleMatch = normalized.match(/^#\s+(.+)$/m);
  const subtitleMatch = normalized.match(/^#\s+.+\n+\*([^*\n]+)\*/m);
  const genreMatch = normalized.match(/-\s*\*\*Género:\*\*\s*(.+)$/m);
  const goalMatch = normalized.match(/-\s*\*\*Meta del volumen:\*\*\s*([\d.,]+)/m);

  const cleanFallback = fallbackFileName
    .replace(/\.(md|markdown|txt)$/i, '')
    .replace(/[-_]+/g, ' ')
    .trim();

  const title = clampText(
    (titleMatch?.[1] ?? cleanFallback) || 'Novela importada',
    NOVEL_LIMITS.TITLE_MAX,
  );
  const subtitle = clampText(subtitleMatch?.[1]?.trim() ?? '', NOVEL_LIMITS.SUBTITLE_MAX);
  const genre = normalizeImportedGenre(genreMatch?.[1] ?? '');
  const parsedGoal = goalMatch
    ? parseInt(goalMatch[1].replace(/[.,]/g, ''), 10)
    : 55000;
  const wordGoal = clampInt(
    Number.isFinite(parsedGoal) ? parsedGoal : 55000,
    NOVEL_LIMITS.WORD_GOAL_MIN,
    NOVEL_LIMITS.WORD_GOAL_MAX,
  );

  // Extract Premise fields if present
  const loglineMatch = normalized.match(/\*\*Logline:\*\*\s*([\s\S]*?)(?=\n\*\*|\n---|\n##\s|$)/);
  const hookMatch = normalized.match(/\*\*Gancho inicial:\*\*\s*([\s\S]*?)(?=\n\*\*|\n---|\n##\s|$)/);
  const conflictMatch = normalized.match(/\*\*Conflicto central:\*\*\s*([\s\S]*?)(?=\n\*\*|\n---|\n##\s|$)/);
  const themeMatch = normalized.match(/\*\*Tema:\*\*\s*([\s\S]*?)(?=\n\*\*|\n---|\n##\s|$)/);

  // Extract Characters section
  const characters: CharacterSheet[] = [];
  const charSection = normalized.match(/##\s+2\.\s*Elenco de Personajes\s*\n([\s\S]*?)(?=\n---\s*\n##\s+3\.|\n##\s+3\.|$)/);
  if (charSection) {
    const blocks = charSection[1].split(/\n(?=###\s+)/).filter((b) => b.trim().startsWith('###'));
    blocks.forEach((block, idx) => {
      const header = block.match(/^###\s+(.+?)(?:\s+\(([^)]+)\))?\s*$/m);
      if (!header) return;
      const charName = clampText(header[1].trim(), CHARACTER_LIMITS.NAME_MAX);
      const rawRole = header[2]?.trim() ?? 'Secundario recurrente';
      const validRoles: CharacterSheet['role'][] = [
        'Protagonista',
        'Deuteragonista',
        'Antagonista',
        'Aliado clave',
        'Mentor',
        'Secundario recurrente',
      ];
      const role = validRoles.find((r) => r.toLowerCase() === rawRole.toLowerCase()) ?? 'Secundario recurrente';
      const grab = (label: string) =>
        block.match(new RegExp(`-\\s*\\*\\*${label}:\\*\\*\\s*(.+)`, 'm'))?.[1]?.trim() ?? '';

      characters.push({
        id: generateId('char'),
        ownerId,
        novelId,
        name: charName || `Personaje ${idx + 1}`,
        role,
        ageAppearance: clampText(grab('Edad y apariencia'), CHARACTER_LIMITS.AGE_APPEARANCE_MAX),
        surfaceDesire: clampText(grab('Deseo superficial'), CHARACTER_LIMITS.DESIRE_MAX),
        internalNeed: clampText(grab('Necesidad interna'), CHARACTER_LIMITS.NEED_MAX),
        woundSecret: clampText(grab('Herida / Secreto'), CHARACTER_LIMITS.WOUND_MAX),
        quirkTrait: clampText(grab('Manía / Rasgo'), CHARACTER_LIMITS.QUIRK_MAX),
        ability: clampText(grab('Habilidad'), CHARACTER_LIMITS.ABILITY_MAX),
        protagonistBond: clampText(grab('Vínculo con el protagonista'), CHARACTER_LIMITS.BOND_MAX),
        order: idx,
        createdAt: now + idx,
        updatedAt: now + idx,
      });
    });
  }

  // Extract World entries section
  const world: WorldEntry[] = [];
  const worldSection = normalized.match(/##\s+3\.\s*Mundo y Reglas\s*\n([\s\S]*?)(?=\n---\s*\n##\s+4\.|\n##\s+4\.|$)/);
  if (worldSection) {
    const blocks = worldSection[1].split(/\n(?=###\s+)/).filter((b) => b.trim().startsWith('###'));
    const validCats: WorldEntry['category'][] = [
      'Sistema de Poder / Magia',
      'Lugar Clave',
      'Facción o Gremio',
      'Regla Social / Política',
      'Objeto o Reliquia',
      'Historia / Leyenda',
    ];
    blocks.forEach((block, idx) => {
      const header = block.match(/^###\s+(.+?)(?:\s+—\s+(.+))?\s*$/m);
      if (!header) return;
      const cat =
        validCats.find((c) => c.toLowerCase() === (header[2]?.trim() ?? '').toLowerCase()) ??
        'Historia / Leyenda';
      const grab = (label: string) =>
        block.match(new RegExp(`-\\s*\\*\\*${label}:\\*\\*\\s*(.+)`, 'm'))?.[1]?.trim() ?? '';

      world.push({
        id: generateId('wld'),
        ownerId,
        novelId,
        title: clampText(header[1].trim() || `Ficha ${idx + 1}`, WORLD_LIMITS.TITLE_MAX),
        category: cat,
        sensoryDetails: clampText(grab('Detalles sensoriales'), WORLD_LIMITS.SENSORY_MAX),
        rulesLimits: clampText(grab('Reglas y límites'), WORLD_LIMITS.RULES_MAX),
        plotImpact: clampText(grab('Impacto en la trama'), WORLD_LIMITS.IMPACT_MAX),
        order: idx,
        createdAt: now + idx,
        updatedAt: now + idx,
      });
    });
  }

  // Extract Chapters (BunkoTaller section 4 or generic ### / ## chapter split)
  const chapters: ChapterItem[] = [];
  const manuscriptSection = normalized.match(/##\s+4\.\s*Manuscrito Completo\s*\n([\s\S]*)$/);
  const sourceForChapters = manuscriptSection ? manuscriptSection[1] : normalized;
  const splitPattern = manuscriptSection ? /\n(?=###\s+)/ : /\n(?=(?:##|###)\s+)/;
  const rawBlocks = sourceForChapters
    .split(splitPattern)
    .map((b) => b.trim())
    .filter(Boolean);

  const chapterBlocks = rawBlocks.filter((b) => /^#{2,3}\s+/.test(b));
  if (chapterBlocks.length > 0) {
    chapterBlocks.slice(0, NOVEL_LIMITS.MAX_CHAPTERS).forEach((block, idx) => {
      const firstLineEnd = block.indexOf('\n');
      const headingRaw = (firstLineEnd === -1 ? block : block.slice(0, firstLineEnd))
        .replace(/^#{2,3}\s+/, '')
        .trim();
      const rest = firstLineEnd === -1 ? '' : block.slice(firstLineEnd + 1).trim();

      // Clean numeric prefix like "1. "
      const withoutNum = headingRaw.replace(/^\d+\.\s*/, '');
      const parts = withoutNum.split(' · ').map((p) => p.trim()).filter(Boolean);
      const actPhase =
        parts.length >= 2 ? parts.slice(0, -1).join(' · ') : `Capítulo ${idx + 1}`;
      const chapTitle = parts.length >= 2 ? parts[parts.length - 1] : withoutNum;

      let povName = characters[0]?.name ?? '';
      let chapWordGoal = 2500;
      let body = rest;

      const metaMatch = rest.match(/^\*POV:\s*(.*?)\s*·\s*Palabras:\s*[\d.,]+\s*\/\s*([\d.,]+)\*\s*\n*/i);
      if (metaMatch) {
        povName = metaMatch[1].trim() === 'Sin asignar' ? '' : metaMatch[1].trim();
        const parsedMetaGoal = parseInt(metaMatch[2].replace(/[.,]/g, ''), 10);
        if (Number.isFinite(parsedMetaGoal) && parsedMetaGoal >= 100) {
          chapWordGoal = clampInt(
            parsedMetaGoal,
            CHAPTER_LIMITS.WORD_GOAL_MIN,
            CHAPTER_LIMITS.WORD_GOAL_MAX,
          );
        }
        body = rest.slice(metaMatch[0].length);
      }

      const content = clampText(cleanPlaceholderBody(body), CHAPTER_LIMITS.CONTENT_MAX);
      const wc = countWords(content);
      const matchedChar = characters.find(
        (c) => c.name.toLowerCase() === povName.toLowerCase(),
      );

      chapters.push({
        id: generateId('chap'),
        ownerId,
        novelId,
        actPhase: clampText(actPhase, CHAPTER_LIMITS.ACT_MAX),
        title: clampText(chapTitle || `Capítulo ${idx + 1}`, CHAPTER_LIMITS.TITLE_MAX),
        povCharacterId: matchedChar?.id ?? '',
        povCharacterName: clampText(povName, 120),
        sceneGoal: '',
        conflict: '',
        cliffhanger: '',
        status: wc > 0 ? 'borrador' : 'idea',
        wordGoal: chapWordGoal,
        content,
        wordCount: wc,
        order: idx,
        createdAt: now + idx,
        updatedAt: now + idx,
      });
    });
  } else if (sourceForChapters.trim()) {
    const content = clampText(cleanPlaceholderBody(sourceForChapters), CHAPTER_LIMITS.CONTENT_MAX);
    const wc = countWords(content);
    chapters.push({
      id: generateId('chap'),
      ownerId,
      novelId,
      actPhase: 'Capítulo 1',
      title: 'Capítulo importado',
      povCharacterId: characters[0]?.id ?? '',
      povCharacterName: characters[0]?.name ?? '',
      sceneGoal: '',
      conflict: '',
      cliffhanger: '',
      status: wc > 0 ? 'borrador' : 'idea',
      wordGoal: 2500,
      content,
      wordCount: wc,
      order: 0,
      createdAt: now,
      updatedAt: now,
    });
  }

  const totalWords = chapters.reduce((acc, ch) => acc + ch.wordCount, 0);

  return {
    novel: {
      id: novelId,
      ownerId,
      title,
      subtitle,
      genre,
      logline: clampText(loglineMatch?.[1]?.trim() ?? '', NOVEL_LIMITS.LOGLINE_MAX),
      openingHook: clampText(hookMatch?.[1]?.trim() ?? '', NOVEL_LIMITS.HOOK_MAX),
      centralConflict: clampText(conflictMatch?.[1]?.trim() ?? '', NOVEL_LIMITS.CONFLICT_MAX),
      theme: clampText(themeMatch?.[1]?.trim() ?? '', NOVEL_LIMITS.THEME_MAX),
      wordGoal,
      coverPreset: 'fantasy_twilight',
      coverAccent: '#C81E3A',
      totalWords,
      chapterCount: chapters.length,
      createdAt: now,
      updatedAt: now,
    },
    characters,
    world,
    chapters,
  };
}
