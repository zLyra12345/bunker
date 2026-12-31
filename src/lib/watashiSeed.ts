import type { CanonEntry, CanonLedger } from './continuity';
import { generateId } from './novelUtils';
import type { CharacterSheet, Novel, WorldEntry } from '../types/novel';

export const WATASHI_PDF_URL =
  '/assets/aistudio/Watashi_wa_Tenshi_1_a_22_revisado_bee84530.pdf';
export const WATASHI_BIBLE_URL =
  '/assets/aistudio/Paste_December_30__2026_-_5_27PM_3b9fc587';
export const WATASHI_STUDIO_CFG_KEY_PREFIX = 'bunkotaller_studio_cfg_v2_';

export const WATASHI_META: Pick<
  Novel,
  'title' | 'subtitle' | 'genre' | 'logline' | 'openingHook' | 'centralConflict' | 'theme' | 'wordGoal'
> = {
  title: 'Watashi wa Tenshi ni Tensei Shita',
  subtitle: 'Volumen 1: Del Asfalto de Neón a los Outversos',
  genre: 'Fantasía / Isekai',
  logline:
    'Tras morir atropellado en Japón mientras iba por un café para Mio, Ren renace en el Año 736 del fruto dorado de un sexto Árbol del Glind como Zeken: un ángel real, completo y libre de la Ley de Neutralidad que aprenderá que observar y controlar no siempre es lo mismo que proteger.',
  openingHook:
    'En una avenida iluminada por neón bajo la lluvia, unos faros cegadores interrumpen el cruce de Ren antes de que una luz totalmente blanca lo engulla y lo despierte dentro de un fruto dorado en el Planeta Sagrado de los Kaio-shin.',
  centralConflict:
    'Al intervenir por primera vez en el Torneo del Poder, Zeken abre una grieta en el tiempo que permite la entrada de reliquias y amenazas ajenas a los doce universos; junto a Shin, Merus, Goku, Vegeta y un disciplinado Freezer, deberá cerrar las fracturas sin convertirse en otro Zeno-sama.',
  theme: 'Comprender la diferencia entre controlar el mundo desde la distancia y protegerlo aceptando contrapesos.',
  wordGoal: 2200000,
};

export function buildWatashiCharacters(novelId: string, ownerId: string): CharacterSheet[] {
  const now = Date.now();
  const defs: Array<Omit<CharacterSheet, 'id' | 'ownerId' | 'novelId' | 'order' | 'createdAt' | 'updatedAt'>> = [
    {
      name: 'Zeken',
      role: 'Protagonista',
      ageAppearance:
        'Adulto (Caps. 5–800): alto, atlético, cabello blanco lavanda en capas con mechón curvo, ojos dorados afilados. Abrigo blanco de cuello alto abierto con bordados dorados y forro azul real, brazaletes blancos, faja azul con broche solar de 8 puntas y gema azul, pantalón crema, botas altas.',
      surfaceDesire: 'Mantener el equilibrio y cerrar las grietas temporales sin perder el control.',
      internalNeed: 'Entender que observar y controlar no equivale a proteger, y aceptar contrapesos.',
      woundSecret: 'El error de lectura en Vampa (Cap. 10: no averiguar la causa antes de actuar) y el borrado de Orvel (Cap. 15) calibraron su método.',
      quirkTrait: 'Mechón curvo rebelde en la coronilla; Zeken no se lamenta, corrige — cada error es un dato.',
      ability: 'Esfera Cian de Origen (ángel real del 6.º Árbol del Glind, sin alas ni Ley de Neutralidad).',
      protagonistBond: 'Protagonista en primera persona ("yo") desde el Capítulo 2.',
    },
    {
      name: 'Shin',
      role: 'Deuteragonista',
      ageAppearance: 'Kaio-shin del Este, túnica ceremonial y pendientes Pothala. Testigo del nacimiento de Zeken.',
      surfaceDesire: 'Llevar el registro exacto de cada paso de Zeken tras el acuerdo de los 7 días con Daishinkan.',
      internalNeed: 'Proteger a su hogar y atreverse a frenar a Zeken cuando decide solo.',
      woundSecret: 'Nunca imaginó que su planeta custodiara un sexto Árbol del Glind capaz de dar vida a un ángel libre.',
      quirkTrait: 'Anota cada movimiento y promesa en sus tablillas y se atreve a decirle «no» a Zeken.',
      ability: 'Kai Kai y vínculo de vida con Beerus; energía de creación de los Kaio-shin.',
      protagonistBond: 'Conciencia moral y figura familiar más cercana a Zeken.',
    },
    {
      name: 'Merus',
      role: 'Aliado clave',
      ageAppearance: 'Exángel aprendiz sin halo; brazo izquierdo de cristal cian translúcido con vetas doradas ligadas al 6.º árbol. Uniforme de la Patrulla Galáctica.',
      surfaceDesire: 'Seguir protegiendo a los mortales de frente junto a la Patrulla Galáctica y apoyar a Zeken.',
      internalNeed: 'Aprender a vivir con un cuerpo mortal que siente frío, hambre, cansancio y sueño.',
      woundSecret: 'Iba a borrarse por romper la Ley de Neutralidad en Nuevo Namek (Cap. 19–20) hasta que Zeken lo reescribió.',
      quirkTrait: 'Cálculo táctico de policía galáctico; triangula fracturas con campanillas de cristal.',
      ability: 'Sin halo ni poder de combate: no puede pelear, solo enseña y calcula. Resiste ~1,5 días lejos del 6.º Árbol del Glind antes de que se apaguen sus vetas doradas.',
      protagonistBond: 'Aliado estratégico y vínculo entre el mundo angelical y Zeken; agradeció que le preguntaran antes de salvarlo.',
    },
    {
      name: 'Freezer / Black Freezer',
      role: 'Aliado clave',
      ageAppearance: 'Emperador galáctico. En el Cap. 13 entra a la cámara oculta (1 año = 10) para evolucionar de Golden a Black Freezer (obsidiana y violeta metálico).',
      surfaceDesire: 'Conservar su ambición y su imperio sin volver a repetir una derrota humillante.',
      internalNeed: 'Comprender que la disciplina fría supera al caos y al orgullo impulsivo.',
      woundSecret: 'Selló un pacto con Zeken en el Infierno (Cap. 9) y usó su 3.er deseo (Cap. 13) para poder abrir la puerta desde dentro cuando decida.',
      quirkTrait: 'Cumple la letra exacta del acuerdo («ni un inocente sin mi permiso»). No es traidor ni villano final.',
      ability: 'Evolución imperial silenciosa; futuro Black Freezer mano derecha y ejecutor.',
      protagonistBond: 'Pacto frío y respetuoso de estrategia mutua con Zeken.',
    },
    {
      name: 'Son Goku',
      role: 'Aliado clave',
      ageAppearance: 'Saiyajin criado en la Tierra, dogi naranja. Perfecciona el Ultra Instinto en el lago del Planeta Sagrado junto a Merus y Zeken.',
      surfaceDesire: 'Superar sus límites y aprender a sostener el Ultra Instinto sin depender del accidente del torneo.',
      internalNeed: 'Equilibrar su instinto de combate con el peso de proteger universos.',
      woundSecret: 'Percibe a Zeken como un igual incómodo y teme que sus amigos dependan demasiado de él.',
      quirkTrait: 'Come en cantidades imposibles; dejó mensajes 6 días para entrenar con Merus.',
      ability: 'Ultra Instinto en perfeccionamiento; futuro Dios de la Creación (Arco 7).',
      protagonistBond: 'Rival de práctica y futuro contrapeso principal de Zeken.',
    },
    {
      name: 'Vegeta',
      role: 'Aliado clave',
      ageAppearance: 'Príncipe saiyajin. Actualmente entrenando en el planeta Yardrat con el anciano Pybara (Cap. 21).',
      surfaceDesire: 'Aprender el control del espíritu para separar la energía robada por Moro.',
      internalNeed: 'Dominar su orgullo y canalizarlo en estrategia y destrucción concentrada.',
      woundSecret: 'Se negó a depender de una retirada fácil en Nuevo Namek.',
      quirkTrait: 'Seco, directo y táctico; entrena lejos de todos para no quedarse atrás.',
      ability: 'Partición del espíritu en aprendizaje; futuro Ultra Ego (Arco 3) y Dios de la Destrucción (Arco 7).',
      protagonistBond: 'Respeto distante y vigilante hacia Zeken y Freezer.',
    },
    {
      name: 'Gohan y Piccolo',
      role: 'Aliado clave',
      ageAppearance: 'Defensores activos de la Tierra (Cap. 22). Gohan en traje de combate; Piccolo coordinando la defensa terrestre.',
      surfaceDesire: 'Demostrar que la Tierra puede sostener su propio frente sin depender de Zeken ni de Goku.',
      internalNeed: 'Prepararse para asumir el relevo definitivo en el Arco 4.',
      woundSecret: 'Ya saben por Zeken que el cielo de la Tierra tiene una grieta que se abre.',
      quirkTrait: 'Piccolo corta los enlaces mentales en cuanto obtiene los datos suficientes.',
      ability: 'Coordinación táctica impecable; futuros Gohan Bestia y Piccolo Naranja (Arco 4).',
      protagonistBond: 'Zeken aprende a confiar en su capacidad defensiva.',
    },
    {
      name: 'Beerus y Whis',
      role: 'Secundario recurrente',
      ageAppearance: 'Dios de la Destrucción del Universo 7 (Beerus — NUNCA "Bills") y su ángel asistente Whis.',
      surfaceDesire: 'Beerus exige que la grieta no toque la Tierra ni provoque a Zeno-sama; Whis observa sin violar la neutralidad.',
      internalNeed: 'Adaptarse a un ángel libre que no rinde cuentas al linaje del Gran Sacerdote.',
      woundSecret: 'Whis percibió la energía cian de Zeken antes del torneo sin informarle a Beerus.',
      quirkTrait: 'Beerus advierte a Zeken de forma directa mientras come tortas en el Planeta Sagrado.',
      ability: 'Energía de destrucción (Beerus) y viaje en cubo celestial / neutralidad angelical (Whis).',
      protagonistBond: 'Tensión vigilante pero pragmática.',
    },
    {
      name: 'Daishinkan y los dos Zeno-sama',
      role: 'Antagonista',
      ageAppearance: 'Gran Sacerdote sereno y dos reyes infantiles de poder absoluto en el Palacio de Zeno.',
      surfaceDesire: 'Mantener el orden de los 12 universos y el entretenimiento de los reyes.',
      internalNeed: 'Evitar que la existencia de un ángel sin ley rompa el equilibrio establecido.',
      woundSecret: 'Daishinkan teme la combinación de un ángel libre con todo perdido. Zeno borró Orvel (U6) y 6 universos originales (U13–U18).',
      quirkTrait: 'Zeno llama a Zeken «el del crac». Daishinkan impuso la regla de 7 días desde que una grieta sea visible.',
      ability: 'Autoridad angelical suprema y borrado instantáneo por capricho.',
      protagonistBond: 'Antiguo orden que vigila cada movimiento de Zeken.',
    },
    {
      name: 'Moro',
      role: 'Antagonista',
      ageAppearance: 'Hechicero anciano con rostro de cabra y cuernos, ahora con una astilla de piedra oscura soldada en el pecho (Cap. 19–22).',
      surfaceDesire: 'Absorber la vida de planetas enteros y derrotar a Zeken, Goku y Vegeta.',
      internalNeed: 'Servir (aun sin saberlo del todo) como vehículo de la voz paciente detrás de las grietas.',
      woundSecret: 'Fue liberado de la Prisión Galáctica por una astilla foránea empujada desde la grieta (Cap. 17) y porta una voz que conoce el ritmo exacto de Zeken.',
      quirkTrait: 'Bebe la energía vital y absorbe ataques de ki; actualmente acaba de estrellar su nave robada en la Tierra (fin del Cap. 22).',
      ability: 'Magia absorbente restaurada por Porunga + astilla dimensional de signos oscuros.',
      protagonistBond: 'Enemigo activo inmediato para el Capítulo 23.',
    },
    {
      name: 'Anciano Kaio-shin y Kibito',
      role: 'Mentor',
      ageAppearance: 'Anciano sabio con bastón y asistente devoto en el Planeta Sagrado de los Kaio-shin.',
      surfaceDesire: 'Proteger el 6.º Árbol del Glind y evitar que Zeken se convierta en un arma o en un ermitaño soberbio.',
      internalNeed: 'Acompañar a Zeken y a Merus en su aprendizaje.',
      woundSecret: 'El Anciano sabía que existía una raíz del sexto árbol, aunque nunca supo si daría fruto.',
      quirkTrait: 'El Anciano obliga a comer caldo caliente; Kibito ordena las tablillas por tamaño.',
      ability: 'Sabiduría milenaria y asistencia ceremonial.',
      protagonistBond: 'Familia adoptiva de Zeken en el Planeta Sagrado.',
    },
    {
      name: 'Vharos (futuro · no revelar aún)',
      role: 'Antagonista',
      ageAppearance: 'Aún SIN nombre ni rostro en los Caps. 21–80; solo se manifiesta como una presencia paciente tras la astilla oscura y las grietas.',
      surfaceDesire: 'Aprovechar las fracturas creadas por Zeken mediante reliquias y deseos prohibidos.',
      internalNeed: 'Imponer su propio orden tras ver morir su universo borrado (U13–U18).',
      woundSecret: 'Superviviente de los seis universos borrados; espejo oscuro de Zeken.',
      quirkTrait: 'Estudia y copia el ritmo de cierre de Zeken (ya lo imitó en el Cap. 22).',
      ability: 'Manipulación dimensional y reliquias ajenas a los 12 universos (Arcos 5 y 6).',
      protagonistBond: 'No revelar su nombre ni rostro hasta el Arco 5.',
    },
  ];

  return defs.map((d, idx) => ({
    ...d,
    id: generateId('char'),
    ownerId,
    novelId,
    order: idx,
    createdAt: now + idx,
    updatedAt: now + idx,
  }));
}

export function buildWatashiWorld(novelId: string, ownerId: string): WorldEntry[] {
  const now = Date.now();
  const defs: Array<Omit<WorldEntry, 'id' | 'ownerId' | 'novelId' | 'order' | 'createdAt' | 'updatedAt'>> = [
    {
      title: 'Esfera Cian de Origen',
      category: 'Sistema de Poder / Magia',
      sensoryDetails: 'Luz cian compacta y silenciosa que gira en espiral sobre la palma derecha de Zeken.',
      rulesLimits: 'Energía angelical real libre (ajena al linaje de Daishinkan). Desde el Cap. 12 presenta una grieta que Zeken cose poco a poco con un pulso lento idéntico al del fruto dorado.',
      plotImpact: 'Permite abrir rasgaduras, crear escudos, curar y coser grietas temporales; su ritmo fue aprendido por la voz tras la astilla oscura.',
    },
    {
      title: 'Sexto Árbol del Glind',
      category: 'Lugar Clave',
      sensoryDetails: 'Tronco pálido y ancho en una colina apartada del Planeta Sagrado, raíces profundas con vetas doradas.',
      rulesLimits: 'Los 5 árboles conocidos pertenecen al Reino Demoníaco; este es un 6.º brote olvidado. Ahora sostiene el brazo de cristal de Merus (Cap. 21), quien debe regresar periódicamente (~cada día y medio).',
      plotImpact: 'Origen de Zeken y futuro eje de la revelación del Arco 5 (contrapeso contra el borrado arbitrario).',
    },
    {
      title: 'La Perla Cristalina Foránea',
      category: 'Objeto o Reliquia',
      sensoryDetails: 'Transparente como cristal de lago, fría hasta doler, con puntos de luz móviles en su interior.',
      rulesLimits: 'Carece del sello vibratorio de cualquiera de los 12 universos. Salió de la primera grieta del Planeta Sagrado (Cap. 17) y apuntó hacia la Prisión Galáctica y la Tierra.',
      plotImpact: 'Prueba física de que alguien fuera del sistema conocido está empujando objetos a través de las grietas.',
    },
    {
      title: 'Cámara Oculta de Tiempo y Gravedad (Freezer)',
      category: 'Lugar Clave',
      sensoryDetails: 'Puerta lisa de metal oscuro en una meseta terrestre que desaparece al cerrarse; interior blanco de gravedad creciente.',
      rulesLimits: 'Creada con los 3 deseos de Shenron de la Tierra (Cap. 13): 1 año exterior = 10 años interiores; indetectable por dioses o mortales; Freezer pidió abrirla desde dentro cuando él decida. NO confundir con la sala de entrenamiento de Goku (1 día fuera = 1 año dentro).',
      plotImpact: 'Origen de la evolución disciplinada hacia Black Freezer (Arco 3; no aparece antes del Cap. 135).',
    },
    {
      title: 'Sala de Entrenamiento de Goku (1 día = 1 año)',
      category: 'Lugar Clave',
      sensoryDetails: 'Recinto terrestre donde Goku continúa practicando en solitario las correcciones de Merus.',
      rulesLimits: '1 día exterior = 1 año interior. Distinta de la puerta oculta de Freezer (1 año = 10). En el Cap. 22 Goku entrena casi dos meses con salidas periódicas junto a Shin y Merus.',
      plotImpact: 'Permite la evolución rápida del Ultra Instinto de Goku antes de la llegada de Moro a la Tierra.',
    },
    {
      title: 'Las Cinco Marcas y el Acuerdo de los 7 Días',
      category: 'Regla Social / Política',
      sensoryDetails: 'Grietas incoloras en el cielo donde el sonido y el tiempo se adelantan a la acción.',
      rulesLimits: 'Daishinkan otorga 7 días desde que una grieta sea visible para cerrarla; si se oculta una sola, el acuerdo termina. Shin lleva el registro oficial. En el Cap. 21 Merus mapeó 5 puntos desfasados (Tierra, Planeta Sagrado, Otro Mundo y 2 zonas vacías).',
      plotImpact: 'Motor inmediato de tensión en el Arco 2: la grieta sobre la Tierra acaba de desgarrarse en el Cap. 22.',
    },
  ];

  return defs.map((d, idx) => ({
    ...d,
    id: generateId('wld'),
    ownerId,
    novelId,
    order: idx,
    createdAt: now + idx,
    updatedAt: now + idx,
  }));
}

export function buildWatashiSeedLedger(): CanonLedger {
  const now = Date.now();
  const rawEntries: Array<Omit<CanonEntry, 'updatedAt'>> = [
    {
      chapterNumber: 1,
      chapterTitle: 'Capítulo 1',
      timeline: 'Vida pasada (Japón)',
      summary: 'Rutina de Ren y Mio al salir de clases y bajo lluvia de neón. Ren cruza a comprar café y muere atropellado por un camión; en el vacío negro lo engulle una luz blanca.',
      deadOrEliminated: ['Ren (vida humana)'],
      resolvedEvents: ['Muerte de Ren en el paso peatonal y transición en luz blanca'],
      activeStates: ['Prohibido mencionar Japón o Mio a partir del Cap. 16'],
    },
    {
      chapterNumber: 2,
      chapterTitle: 'Capítulo 2',
      timeline: 'Año 736 (bebé)',
      summary: 'Nace del fruto dorado del 6.º Árbol del Glind en el Planeta Sagrado. Shin y el Anciano Kaio-shin comprueban que es un ángel real libre de Neutralidad y sin alas. Elige el nombre Zeken.',
      deadOrEliminated: [],
      resolvedEvents: ['Nacimiento y nombramiento de Zeken en el 6.º Árbol del Glind'],
      activeStates: ['Zeken ángel real completo fuera del linaje de Daishinkan y sin Ley de Neutralidad'],
    },
    {
      chapterNumber: 3,
      chapterTitle: 'Capítulo 3',
      timeline: 'Edades 1–3 años',
      summary: 'Zeken aprende a caminar, distingue la energía de creación de su chispa cian y camina sobre el lago de cristal. Se niega a que Kibito le peine su mechón curvo.',
      deadOrEliminated: [],
      resolvedEvents: ['Primera chispa cian y dominio básico sobre el agua'],
      activeStates: ['Distingue energía de creación del Planeta Sagrado vs su propia energía cian'],
    },
    {
      chapterNumber: 4,
      chapterTitle: 'Capítulo 4',
      timeline: '8 años',
      summary: 'Entrenamiento solitario en las cumbres orientales: logra sostener la primera esfera cian 5 segundos sin destruir rocas. Percibe lejos a un niño saiyajin en la Tierra.',
      deadOrEliminated: [],
      resolvedEvents: ['Primera esfera cian estable (5 segundos)'],
      activeStates: ['Primera percepción a distancia de Goku niño'],
    },
    {
      chapterNumber: 5,
      chapterTitle: 'Capítulo 5',
      timeline: 'Años 749–760 (adulto)',
      summary: 'Zeken alcanza su forma adulta definitiva. Observa desde la terraza toda la era clásica de Dragon Ball sin intervenir.',
      deadOrEliminated: [],
      resolvedEvents: ['Zeken alcanza porte adulto definitivo; era clásica observada'],
      activeStates: ['Zeken adulto (abrigo blanco, forro azul real, broche solar de 8 puntas)'],
    },
    {
      chapterNumber: 6,
      chapterTitle: 'Capítulo 6',
      timeline: 'Años 761–762',
      summary: 'Observa sin intervenir la llegada de Raditz, Vegeta/Nappa, Namek y el Super Saiyajin de Goku frente a Freezer.',
      deadOrEliminated: [],
      resolvedEvents: ['Saga Saiyajin y Namek observadas'],
      activeStates: ['Tensión creciente con Shin sobre si mirar desde lejos es excusa'],
    },
    {
      chapterNumber: 7,
      chapterTitle: 'Capítulo 7',
      timeline: 'Años 767–774',
      summary: 'Observa Androides, Cell y Majin Buu. Durante la destrucción final de la Tierra en el Planeta Sagrado solo protege el 6.º árbol con una barrera fina sin intervenir en la batalla.',
      deadOrEliminated: [],
      resolvedEvents: ['Sagas Cell y Majin Buu concluidas'],
      activeStates: ['Shin cuestiona la pasividad de Zeken'],
    },
    {
      chapterNumber: 8,
      chapterTitle: 'Capítulo 8',
      timeline: 'Años 774–778',
      summary: 'Despierta Beerus junto a Whis. Zeken percibe que Whis está ligado a una función y observa el ritual del Super Saiyajin Dios en la Tierra.',
      deadOrEliminated: [],
      resolvedEvents: ['Despertar de Beerus y ritual Super Saiyajin Dios observados'],
      activeStates: ['Whis percibe discretamente la energía cian de Zeken sin avisar a Beerus'],
    },
    {
      chapterNumber: 9,
      chapterTitle: 'Capítulo 9',
      timeline: 'Año 779',
      summary: 'Tras morir Golden Freezer, Zeken abre una rasgadura al Infierno y sella un pacto frío con Freezer (entrenar sin tocar inocentes). Observa el torneo U6 vs U7 y el arco de Zamasu.',
      deadOrEliminated: [],
      resolvedEvents: ['Pacto con Freezer en el Infierno; U6 vs U7 y Zamasu observados'],
      activeStates: ['Sello cian de pacto ligado a Freezer'],
    },
    {
      chapterNumber: 10,
      chapterTitle: 'Capítulo 10',
      timeline: 'Año 780 (previo al ToP)',
      summary: 'Zeken viaja a Vampa. Broly pierde el control empujado por Paragus y Zeken lo detiene de forma irreversible («Se termina aquí»); Paragus muere poco después por su herida.',
      deadOrEliminated: ['Broly (definitivo, no revivible por Shenron)', 'Paragus (definitivo)'],
      resolvedEvents: ['Incidente de Vampa concluido definitivamente'],
      activeStates: ['Lección fría de Vampa: «Lamentarlo no cambia la próxima decisión. Averiguar la causa, sí.» — no dictar sentencia sin conocer la causa'],
    },
    {
      chapterNumber: 11,
      chapterTitle: 'Capítulo 11',
      timeline: 'Año 780 (Torneo del Poder, inicio)',
      summary: 'Único recuerdo del café sin azúcar. Freezer acepta entrar al torneo respetando el pacto. Zeken abre paso al Mundo de la Nada; Daishinkan lo vigila. U9 es borrado y Frost eliminado.',
      deadOrEliminated: ['Frost (eliminado del ToP)'],
      resolvedEvents: ['Memoria única del café usada; inicio del Torneo del Poder'],
      activeStates: ['Zeken presente ante Beerus, Whis, Daishinkan y los dos Zeno-sama'],
    },
    {
      chapterNumber: 12,
      chapterTitle: 'Capítulo 12',
      timeline: 'Año 780 (Torneo del Poder, clímax)',
      summary: 'U10, U2 y U6 borrados; Hit cae ante Jiren; Gohan y Freezer sacan a Dyspo. Cuando Androide 17 va a autodestruirse, Zeken dobla el espacio en el vacío para salvarlo y abre la primera grieta en su esfera y en el tiempo.',
      deadOrEliminated: [],
      resolvedEvents: ['Primera fractura/grieta temporal creada al salvar a Androide 17'],
      activeStates: ['Esfera Cian agrietada de extremo a extremo; Daishinkan deja de sonreír'],
    },
    {
      chapterNumber: 13,
      chapterTitle: 'Capítulo 13',
      timeline: 'Año 780 (post-ToP)',
      summary: 'Goku alcanza Ultra Instinto; U7 gana y 17 restaura los universos. Con Freezer revivido reúnen las Esferas de la Tierra: Shenron no puede revivir a Broly y concede 3 deseos (cámara 1 año=10, indetectable, Freezer abre desde dentro). Whis convoca a Zeken.',
      deadOrEliminated: [],
      resolvedEvents: ['Torneo del Poder finalizado; 3 deseos estratégicos en la Tierra usados'],
      activeStates: ['Freezer dentro de la cámara oculta de tiempo/gravedad (puerta libre por su 3.er deseo)'],
    },
    {
      chapterNumber: 14,
      chapterTitle: 'Capítulo 14',
      timeline: 'Año 780 (Palacio de Zeno)',
      summary: 'De camino al Palacio de Zeno, Zeken reconoce ante Shin que ocultar la grieta fue un mal cálculo («Tú habrías visto antes lo que yo no»). Daishinkan muestra filamentos temporales entre los 12 universos. Los dos Zeno-sama juegan con figuras cian y amenazan con borrar lo que esté roto.',
      deadOrEliminated: [],
      resolvedEvents: ['Primera audiencia formal con los dos Zeno-sama'],
      activeStates: ['Los dos Zeno-sama vigilan al «del crac»; Shin respalda a Zeken frente a Daishinkan'],
    },
    {
      chapterNumber: 15,
      chapterTitle: 'Capítulo 15',
      timeline: 'Año 780 (Palacio / Flashback único)',
      summary: 'Daishinkan revela que existían 18 universos originales (6 borrados). Zeno borra Orvel (U6, 400 mil almas). Flashback único en tercera persona de Japón: funeral de Ren y muerte accidental de Mio por camión.',
      deadOrEliminated: ['Planeta Orvel (U6, borrado por Zeno-sama)', 'Mio (flashback único, prohibido mencionar desde Cap. 16)'],
      resolvedEvents: ['Flashback único de Japón completado y cerrado'],
      activeStates: ['Prohibición absoluta de mencionar Mio, Japón o cabello rosa desde Cap. 16'],
    },
    {
      chapterNumber: 16,
      chapterTitle: 'Capítulo 16',
      timeline: 'Año 780 (Planeta Sagrado)',
      summary: 'Champa y Beerus confrontan a Zeken. Daishinkan fija la regla de 7 días desde que una grieta sea visible y Shin lleva el registro oficial. Zeken aprende a coser tramos con el pulso lento del fruto.',
      deadOrEliminated: [],
      resolvedEvents: ['Acuerdo de los 7 días y registro obligatorio de Shin'],
      activeStates: ['Zeken sabe coser grietas con pulso lento; Shin registra cada paso'],
    },
    {
      chapterNumber: 17,
      chapterTitle: 'Capítulo 17',
      timeline: 'Año 780 (+4 noches)',
      summary: 'Se abre la primera grieta visible en el Planeta Sagrado y cae la perla cristalina foránea. Zeken cose la grieta. Una astilla oscura libera a Moro de la Prisión Galáctica; Zeken conoce a Merus y Jaco en una colonia drenada.',
      deadOrEliminated: [],
      resolvedEvents: ['Fuga de Moro de la Prisión Galáctica; hallazgo de la perla foránea'],
      activeStates: ['Perla cristalina foránea en poder de Zeken; aviso enviado a Piccolo'],
    },
    {
      chapterNumber: 18,
      chapterTitle: 'Capítulo 18',
      timeline: 'Año 780 (Nuevo Namek)',
      summary: 'Zeken cura a 3 colonos, muestra la perla a Merus y evacua a los namekianos a cuevas del norte. Moro pide con Porunga recuperar su magia y liberar a los presos. Gran Kaio-shin despierta brevemente en Buu; Zeken evacua a Goku, Vegeta y Buu a la nave. Desciende una segunda astilla oscura.',
      deadOrEliminated: [],
      resolvedEvents: ['Moro recupera su magia y libera 73 prisioneros; civiles namekianos evacuados'],
      activeStates: ['La perla vibra en sincronía con la segunda astilla oscura'],
    },
    {
      chapterNumber: 19,
      chapterTitle: 'Capítulo 19',
      timeline: 'Año 780 (Nuevo Namek, batalla)',
      summary: 'Moro absorbe la astilla en su pecho; una voz paciente habla a través de él conociendo el ritmo de cierre de Zeken. Esca pide el 3.er deseo restaurando a los namekianos. Zeken cae herido y Merus interviene con su báculo (su mano se vuelve transparente).',
      deadOrEliminated: [],
      resolvedEvents: ['Tercer deseo de Porunga usado por Esca; Moro unido a la astilla oscura'],
      activeStates: ['Voz oculta tras las grietas conoce el ritmo de Zeken'],
    },
    {
      chapterNumber: 20,
      chapterTitle: 'Capítulo 20',
      timeline: 'Año 780 (Rescate de Merus)',
      summary: 'Zeken pide permiso a Merus antes de actuar y lo cose fuera de la Ley de Neutralidad con su pulso y energía. Merus sobrevive sin halo, con brazo izquierdo de cristal cian y cuerpo que siente frío y hambre. Moro huye con la astilla dañada. Daishinkan inspecciona el resultado.',
      deadOrEliminated: [],
      resolvedEvents: ['Merus rescatado y emancipado fuera de la Ley de Neutralidad'],
      activeStates: ['Merus vivo sin halo con brazo izquierdo de cristal cian; perla apunta a la Prisión Galáctica y la Tierra'],
    },
    {
      chapterNumber: 21,
      chapterTitle: 'Capítulo 21',
      timeline: 'Año 780 (6.º Árbol del Glind)',
      summary: 'La costura de Merus se afloja; Zeken lo vincula a las vetas doradas del 6.º Árbol del Glind. Usando campanillas triangulan 5 puntos desfasados ocultos (Tierra, Planeta Sagrado, Otro Mundo y 2 vacíos). Vegeta parte hacia Yardrat. Zeken informa a Piccolo.',
      deadOrEliminated: [],
      resolvedEvents: ['5 puntos de desfase mapeados; vínculo estable de Merus al 6.º árbol'],
      activeStates: ['Vegeta entrenando en Yardrat con Pybara; Merus vinculado al 6.º árbol'],
    },
    {
      chapterNumber: 22,
      chapterTitle: 'Capítulo 22',
      timeline: 'Año 780 (+2 meses, invasión de la Tierra)',
      summary: 'Goku y Zeken entrenan con Merus sobre el lago (Zeken aprende defensa suelta sin cerradura fija). Goku continúa en su sala (1 día fuera = 1 año dentro). Pasan casi 2 meses; Merus puede alejarse ~1,5 días del árbol. Llegan 3 naves de presos a la Tierra (Krilin, 18 y 17 defienden otros frentes; Gohan y Piccolo el suyo). Zeken cose la grieta celestial pero una imitación la fuerza: la nave robada de Moro cae sobre la llanura. Shin sale a buscar a Goku mientras Zeken sostiene el cielo abierto y la rampa toca el suelo.',
      deadOrEliminated: [],
      resolvedEvents: ['Entrenamiento de casi 2 meses con Merus; 3 naves de presos en combate en la Tierra'],
      activeStates: ['PUNTO EXACTO PARA CAP. 23: Nave robada de Moro bajando su rampa en la Tierra frente a Gohan y Piccolo (regenerando un brazo); Krilin, 18 y 17 defienden otros frentes; Zeken sostiene la grieta celestial abierta; Shin fue a buscar a Goku; algo más grande que la nave se acerca por el otro lado de la grieta'],
    },
  ];

  return {
    version: 1,
    entries: rawEntries.map((entry, idx) => ({ ...entry, updatedAt: now + idx })),
    updatedAt: now,
  };
}

export async function fetchWatashiAttachments(): Promise<{
  pdfBuffer: ArrayBuffer;
  bibleText: string;
}> {
  const [pdfRes, bibleRes] = await Promise.all([
    fetch(WATASHI_PDF_URL),
    fetch(WATASHI_BIBLE_URL),
  ]);
  if (!pdfRes.ok) {
    throw new Error(`No se pudo cargar el PDF adjunto (${pdfRes.status}).`);
  }
  if (!bibleRes.ok) {
    throw new Error(`No se pudo cargar la biblia adjunta (${bibleRes.status}).`);
  }
  const [pdfBuffer, bibleText] = await Promise.all([
    pdfRes.arrayBuffer(),
    bibleRes.text(),
  ]);
  return { pdfBuffer, bibleText };
}

export function applyWatashiStudioSettings(novelId: string, bibleText: string): void {
  if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') return;
  try {
    const cfg = {
      unifiedPrompt: bibleText,
      stylePreset:
        'Épico y cinematográfico (peleas coreografiadas, entrenamientos detallados y diálogos tensos)',
      targetChapterCount: 800,
      minWordsPerChapter: 2500,
      maxWordsPerChapter: 3000,
      batchSize: 20,
      autoAdjust: true,
    };
    window.localStorage.setItem(`${WATASHI_STUDIO_CFG_KEY_PREFIX}${novelId}`, JSON.stringify(cfg));
  } catch {
    // Ignore storage quota errors
  }
}
