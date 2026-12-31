function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).filter(Boolean).length;
}

export function getWordRange(
  targetWords: number,
  explicitMax?: number,
): { min: number; max: number; ideal: number } {
  const min = Math.max(100, Math.round(targetWords));
  if (typeof explicitMax === 'number' && Number.isFinite(explicitMax) && explicitMax >= min) {
    const max = Math.max(min, Math.round(explicitMax));
    const ideal = Math.round((min + max) / 2);
    return { min, max, ideal };
  }
  if (min >= 5000 && min < 6000) {
    return { min, max: 6000, ideal: 5500 };
  }
  if (min >= 2500 && min < 3000) {
    return { min, max: 3000, ideal: 2750 };
  }
  return { min, max: min + 500, ideal: min + 250 };
}

export function extractRulesFromUnifiedPrompt(unifiedText: string): string {
  if (!unifiedText || !unifiedText.trim()) return '';
  const lines = unifiedText.split(/\r?\n/);
  const kept: string[] = [];
  let inRulesBlock = false;
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      if (inRulesBlock && kept.length > 0 && kept[kept.length - 1] !== '') kept.push('');
      continue;
    }
    if (/^(?:#{1,3}\s*)?(?:reglas|prohibiciones|glosario|canon\s+fijo|perspectiva|estados?\s+fijos|cronolog[íi]a|registro\s+.*poderes)/i.test(line)) {
      inRulesBlock = true;
      kept.push(line);
      continue;
    }
    if (/^(?:#{1,3}\s*)?arco\s+\d+/i.test(line)) {
      inRulesBlock = false;
      continue;
    }
    if (
      inRulesBlock ||
      /\b(?:NUNCA|PROHIBIDO|PROHIBIDA|OBLIGATORIO|OBLIGATORIA|SIEMPRE)\b/.test(line) ||
      /NUNCA\s+["«'][^"»']+["»']/i.test(line)
    ) {
      kept.push(line);
    }
  }
  return kept.join('\n').trim().slice(0, 16000);
}

export function trimProseToMaxWordsCleanly(
  rawText: string,
  maxWords: number,
  minWords: number,
): string {
  const clean = rawText.trim();
  const initialWc = countWords(clean);
  if (initialWc <= maxWords) return clean;

  const paras = clean
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);

  // Protect opening hook (first 2 paragraphs) and closing cliffhanger (last 2 paragraphs)
  const keepStart = paras.length >= 6 ? 2 : 1;
  const keepEnd = paras.length >= 6 ? 2 : 1;

  if (paras.length > keepStart + keepEnd) {
    const working = [...paras];
    // Remove excess non-separator paragraphs from the middle region, starting near the end of the middle
    while (countWords(working.join('\n\n')) > maxWords && working.length > keepStart + keepEnd) {
      const startIdx = keepStart;
      const endIdx = working.length - keepEnd - 1;
      if (endIdx < startIdx) break;

      const currentWc = countWords(working.join('\n\n'));
      const excess = currentWc - maxWords;

      // Prefer removing the paragraph whose length best absorbs the excess without dropping below minWords
      let bestIdx = endIdx;
      let bestScore = Number.POSITIVE_INFINITY;
      for (let i = startIdx; i <= endIdx; i++) {
        const p = working[i];
        if (/^\*\s*\*\s*\*$/.test(p)) continue;
        const pwc = countWords(p);
        const resultingWc = currentWc - pwc;
        if (resultingWc < minWords) continue;
        const score = Math.abs(pwc - excess);
        if (score < bestScore) {
          bestScore = score;
          bestIdx = i;
        }
      }

      if (bestScore === Number.POSITIVE_INFINITY) {
        // Fallback: remove the shortest safe middle paragraph
        let shortestIdx = -1;
        let shortestLen = Number.POSITIVE_INFINITY;
        for (let i = startIdx; i <= endIdx; i++) {
          if (/^\*\s*\*\s*\*$/.test(working[i])) continue;
          const pwc = countWords(working[i]);
          if (pwc < shortestLen) {
            shortestLen = pwc;
            shortestIdx = i;
          }
        }
        if (shortestIdx === -1) break;
        working.splice(shortestIdx, 1);
      } else {
        working.splice(bestIdx, 1);
      }

      // Collapse any adjacent duplicate * * * separators left behind
      for (let i = working.length - 1; i > 0; i--) {
        if (/^\*\s*\*\s*\*$/.test(working[i]) && /^\*\s*\*\s*\*$/.test(working[i - 1])) {
          working.splice(i, 1);
        }
      }
    }

    const afterParaTrim = working.join('\n\n').trim();
    if (countWords(afterParaTrim) <= maxWords) {
      return afterParaTrim;
    }

    // Sentence-level trim inside the last middle paragraph if still slightly above maxWords
    const targetMiddleIdx = Math.max(keepStart, working.length - keepEnd - 1);
    if (targetMiddleIdx >= keepStart && targetMiddleIdx < working.length - keepEnd) {
      const targetPara = working[targetMiddleIdx];
      const sentences = targetPara.split(/(?<=[.!?…])\s+/).filter(Boolean);
      while (
        sentences.length > 1 &&
        countWords(
          [
            ...working.slice(0, targetMiddleIdx),
            sentences.join(' '),
            ...working.slice(targetMiddleIdx + 1),
          ].join('\n\n'),
        ) > maxWords
      ) {
        sentences.pop();
      }
      working[targetMiddleIdx] = sentences.join(' ');
      const afterSentenceTrim = working.join('\n\n').trim();
      if (countWords(afterSentenceTrim) <= maxWords) {
        return afterSentenceTrim;
      }
    }
  }

  // Last-resort clean sentence boundary cut if a chapter had very few huge paragraphs
  const allWords = clean.split(/\s+/).filter(Boolean);
  if (allWords.length <= maxWords) return clean;
  const sliced = allWords.slice(0, maxWords).join(' ');
  const lastPeriod = Math.max(sliced.lastIndexOf('.'), sliced.lastIndexOf('!'), sliced.lastIndexOf('?'));
  if (lastPeriod > sliced.length * 0.6) {
    return sliced.slice(0, lastPeriod + 1).trim();
  }
  return sliced.trim();
}

export interface ArcRange {
  arcNumber: number;
  start: number;
  end: number;
  title: string;
}

export interface CanonEntry {
  chapterNumber: number;
  chapterTitle: string;
  timeline: string;
  summary: string;
  deadOrEliminated: string[];
  resolvedEvents: string[];
  activeStates: string[];
  updatedAt: number;
}

export interface CanonLedger {
  version: 1;
  entries: CanonEntry[];
  updatedAt: number;
}

export type AuditIssueType =
  | 'foreign_script'
  | 'english_leak'
  | 'meta_leak'
  | 'verbatim_overlap'
  | 'truncated_start'
  | 'arc_regression'
  | 'canon_mismatch'
  | 'duplicate_resolution'
  | 'typo'
  | 'word_drift';

export type AuditSeverity = 'critical' | 'warning' | 'info';

export interface AuditIssue {
  id: string;
  chapterId: string;
  chapterNumber: number;
  chapterTitle: string;
  type: AuditIssueType;
  severity: AuditSeverity;
  autoFixable: boolean;
  label: string;
  detail: string;
  snippet: string;
}

export interface AuditChapterSummary {
  chapterId: string;
  chapterNumber: number;
  chapterTitle: string;
  issues: AuditIssue[];
}

export interface AuditReport {
  totalChapters: number;
  auditedChapters: number;
  totalIssues: number;
  criticalCount: number;
  warningCount: number;
  autoFixableCount: number;
  byType: Record<AuditIssueType, number>;
  issues: AuditIssue[];
  affectedChapters: AuditChapterSummary[];
}

export interface ChapterLike {
  id: string;
  order: number;
  title: string;
  actPhase?: string;
  content: string;
  wordCount: number;
  wordGoal: number;
  status?: string;
}

export const CANON_JSON_START = '<<<CANON_JSON>>>';
export const CANON_JSON_END = '<<<END_CANON_JSON>>>';

export const DRAGON_BALL_CANON_GLOSSARY = `REGLAS DE CANON Y NOMBRES OFICIALES (DRAGON BALL / WATASHI WA TENSHI):
- Nombre del Dios de la Destrucción del Universo 7: SIEMPRE "Beerus" (NUNCA "Bills").
- Dioses de la Destrucción existentes (U1–U12): Iwen, Heles, Mosco, Quitela (U4), Arack, Champa (U6), Beerus (U7), Liquiir, Sidra (U9), Rumsshi, Vermoud y Giin (NO inventar dioses como "Rizz" o "Iks").
- Creador de las Super Esferas del Dragón: Zalama (NUNCA "Naleoko").
- Universos exentos del Torneo del Poder: Universos 1, 5, 8 y 12 (NUNCA el 10). 12 activos + 6 borrados = 18 originales.
- Planeta Cereal: pertenece al Universo 7 (NUNCA al Universo 6).
- Gran Kaio-shin: fue absorbido por Majin Buu hace 5 millones de años (en el Año 736 están Shin y Kibito).
- Hit: asesino del Universo 6 que usa el Salto Temporal (NUNCA "namekiano temporal").
- Nombres correctos: Androide 18 (NUNCA "Andrómeda 18"), Merus (NUNCA "Merulus"), Gran Sacerdote / Daishinkan (NUNCA "Gran Sacerdotisa"), Piccolo (NUNCA "conde verde"), Kaio-shin.
- Super Shenron concede 1 solo deseo; los 3 deseos corresponden a Shenron de la Tierra (Cap. 13: puerta oculta de Freezer 1 año exterior = 10 interiores, indetectable por dioses/mortales, abre desde dentro cuando él decida — NO aparece antes del Cap. 135). NO confundir con la sala de entrenamiento de Goku (Cap. 22: 1 día fuera = 1 año dentro).
- Origen y voz de Zeken: nace en el Año 736 en el fruto dorado del SEXTO Árbol del Glind en el Planeta Sagrado de los Kaio-shin. Es un ángel real completo, sin alas, fuera del linaje de Daishinkan y NO atado a la Ley de Neutralidad. Zeken no se lamenta; corrige — cada error es un dato (sin disculpas impulsivas ni monólogos largos de culpa, conservando la calidez ya ganada con Shin, Merus y el árbol). PROHIBIDO llamarlo monstruo, anomalía defectuosa o error.
- Merus (Caps. 20–22): exángel sin halo sostenido por el 6.º Árbol del Glind; brazo izquierdo de cristal cian con vetas doradas; come, duerme y se cansa; NO puede pelear (solo enseña y calcula); resiste máx. ~1,5 días lejos del árbol.
- Broly y Paragus: mueren definitivamente en Vampa (Cap. 10). Ni Shenron de la Tierra puede revivir a Broly. PROHIBIDO decir "Broly vive", "Broly entrena con Goku" o "Broly llegó a la Tierra".
- Black Freezer: mano derecha, estratega y ejecutor leal a su pacto con Zeken; NUNCA traidor ni villano final.
- Perspectiva y diálogo: SIEMPRE en primera persona ("yo", "mi", "me") cuando Ren (Cap. 1) o Zeken (Cap. 2+) estén presentes. Tercera persona SOLO en escenas lejanas separadas arriba y abajo por * * *. Diálogos literarios con raya española (—) e incisos correctos (—dije—, —respondió Freezer—).
- Prohibición Mio / Japón: desde el Cap. 16 NO volver a mencionar "Mio", "mi novia", "cabello rosa pastel", "horquilla de sakura" ni Japón.
- Prohibición de spoilers: antes del Cap. 675 NO mencionar "universo observable", "multiverso observable", "barrera cósmica" ni "frontera final". Antes del Cap. 741 NO mencionar "megaverso", "archiverso", "gigaverso", "teraverso", "petaverso", "macroverso", "outverso", "omniverso" ni "diosverso".
- Ultra Ego de Vegeta: actualmente Vegeta entrena en Yardrat con Pybara (Cap. 21–22); el Ultra Ego se despierta en el Arco 3 (Cereal / entrenamiento con Beerus), cabello violáceo oscuro, nunca antes sin explicación.
- Idioma: 100% español neutro puro (PROHIBIDO caracteres cirílicos, chinos, coreanos, japoneses o frases en inglés).`;

const LEDGER_STORAGE_PREFIX = 'bunkotaller_canon_ledger_v1_';
const RULES_STORAGE_PREFIX = 'bunkotaller_canon_rules_v1_';

function isBrowser(): boolean {
  return typeof window !== 'undefined' && typeof window.localStorage !== 'undefined';
}

export function createEmptyLedger(): CanonLedger {
  return { version: 1, entries: [], updatedAt: Date.now() };
}

export function loadCanonLedger(novelId: string): CanonLedger {
  if (!isBrowser() || !novelId) return createEmptyLedger();
  try {
    const raw = window.localStorage.getItem(`${LEDGER_STORAGE_PREFIX}${novelId}`);
    if (!raw) return createEmptyLedger();
    const parsed = JSON.parse(raw) as Partial<CanonLedger>;
    if (!Array.isArray(parsed.entries)) return createEmptyLedger();
    return {
      version: 1,
      entries: parsed.entries
        .filter((e): e is CanonEntry => Boolean(e && typeof e.chapterNumber === 'number'))
        .sort((a, b) => a.chapterNumber - b.chapterNumber),
      updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : Date.now(),
    };
  } catch {
    return createEmptyLedger();
  }
}

export function saveCanonLedger(novelId: string, ledger: CanonLedger): void {
  if (!isBrowser() || !novelId) return;
  try {
    const payload: CanonLedger = {
      version: 1,
      entries: [...ledger.entries].sort((a, b) => a.chapterNumber - b.chapterNumber),
      updatedAt: Date.now(),
    };
    window.localStorage.setItem(`${LEDGER_STORAGE_PREFIX}${novelId}`, JSON.stringify(payload));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadCanonRules(novelId: string): string {
  if (!isBrowser() || !novelId) return '';
  try {
    return window.localStorage.getItem(`${RULES_STORAGE_PREFIX}${novelId}`) ?? '';
  } catch {
    return '';
  }
}

export function saveCanonRules(novelId: string, rules: string): void {
  if (!isBrowser() || !novelId) return;
  try {
    window.localStorage.setItem(`${RULES_STORAGE_PREFIX}${novelId}`, rules);
  } catch {
    // Ignore storage quota errors
  }
}

function cleanStringList(input: unknown, maxItems = 8, maxLen = 140): string[] {
  if (!Array.isArray(input)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of input) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim().slice(0, maxLen);
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(trimmed);
    if (out.length >= maxItems) break;
  }
  return out;
}

export function upsertCanonEntry(ledger: CanonLedger, entry: CanonEntry): CanonLedger {
  const sanitized: CanonEntry = {
    chapterNumber: Math.max(1, Math.round(entry.chapterNumber)),
    chapterTitle: (entry.chapterTitle || `Capítulo ${entry.chapterNumber}`).trim().slice(0, 180),
    timeline: (entry.timeline || '').trim().slice(0, 120),
    summary: (entry.summary || '').trim().slice(0, 360),
    deadOrEliminated: cleanStringList(entry.deadOrEliminated, 10, 120),
    resolvedEvents: cleanStringList(entry.resolvedEvents, 10, 140),
    activeStates: cleanStringList(entry.activeStates, 10, 140),
    updatedAt: Date.now(),
  };

  const nextEntries = ledger.entries.filter((e) => e.chapterNumber !== sanitized.chapterNumber);
  nextEntries.push(sanitized);
  nextEntries.sort((a, b) => a.chapterNumber - b.chapterNumber);
  return {
    version: 1,
    entries: nextEntries,
    updatedAt: Date.now(),
  };
}

export function removeCanonEntry(ledger: CanonLedger, chapterNumber: number): CanonLedger {
  return {
    version: 1,
    entries: ledger.entries.filter((e) => e.chapterNumber !== chapterNumber),
    updatedAt: Date.now(),
  };
}

export function formatLedgerForPrompt(
  ledger: CanonLedger,
  upToChapterExclusive: number,
  maxChars = 9000,
): string {
  const prior = ledger.entries
    .filter((e) => e.chapterNumber < upToChapterExclusive)
    .sort((a, b) => a.chapterNumber - b.chapterNumber);

  if (prior.length === 0) return '';

  const deadSet = new Map<string, string>();
  const resolvedSet = new Map<string, string>();
  const stateSet = new Map<string, string>();
  let latestTimeline = '';

  for (const entry of prior) {
    if (entry.timeline) latestTimeline = `${entry.timeline} (Cap. ${entry.chapterNumber})`;
    for (const d of entry.deadOrEliminated) {
      deadSet.set(d.toLowerCase(), `${d} [Cap. ${entry.chapterNumber}]`);
    }
    for (const ev of entry.resolvedEvents) {
      resolvedSet.set(ev.toLowerCase(), `${ev} [Cap. ${entry.chapterNumber}]`);
    }
    for (const st of entry.activeStates) {
      stateSet.set(st.toLowerCase(), `${st} [Cap. ${entry.chapterNumber}]`);
    }
  }

  const lines: string[] = [];
  if (latestTimeline) {
    lines.push(`Última fecha/ubicación temporal confirmada: ${latestTimeline}`);
  }
  if (deadSet.size > 0) {
    lines.push(
      `Personajes muertos/sellados/eliminados (PROHIBIDO revivirlos o volver a derrotarlos):\n- ${[
        ...deadSet.values(),
      ]
        .slice(-60)
        .join('\n- ')}`,
    );
  }
  if (resolvedSet.size > 0) {
    lines.push(
      `Eventos y clímax YA COMPLETADOS (PROHIBIDO repetirlos o reiniciarlos):\n- ${[
        ...resolvedSet.values(),
      ]
        .slice(-60)
        .join('\n- ')}`,
    );
  }
  if (stateSet.size > 0) {
    lines.push(
      `Poderes, estados y transformaciones YA ACTIVOS (PROHIBIDO olvidarlos o perderlos):\n- ${[
        ...stateSet.values(),
      ]
        .slice(-60)
        .join('\n- ')}`,
    );
  }

  const recent = prior.slice(-10);
  if (recent.length > 0) {
    lines.push(
      `Resumen de capítulos recientes:\n${recent
        .map(
          (e) =>
            `- Cap. ${e.chapterNumber} (${e.chapterTitle}): ${e.summary || 'Sin resumen.'}`,
        )
        .join('\n')}`,
    );
  }

  return lines.join('\n\n').slice(0, maxChars);
}

export function parseArcRangesFromStory(storyPrompt: string): ArcRange[] {
  if (!storyPrompt.trim()) return [];
  const ranges: ArcRange[] = [];
  const seenArcs = new Set<string>();

  // Pattern A: "Arco 1 (Cap. 1–40) — Título"
  const regexA =
    /(?:^|\n)\s*[-*•#]*\s*ARCO\s+(\d+)\s*[\(\[]?\s*(?:cap(?:[íi]tulos?|s?\.)?\s*)?(\d+)\s*(?:[-–—]|al|a)\s*(\d+)\s*[\)\]]?\s*(?:[—–:\-·]\s*([^\n]+))?/gi;

  // Pattern B: "Arco 1 · Título (Cap. 1–40)"
  const regexB =
    /(?:^|\n)\s*[-*•#]*\s*ARCO\s+(\d+)\s*[·:\-—–]\s*([^\n(\[]{2,120}?)\s*[\(\[]\s*(?:cap(?:[íi]tulos?|s?\.)?\s*)?(\d+)\s*(?:[-–—]|al|a)\s*(\d+)[^\n\)\]]*[\)\]]/gi;

  let match: RegExpExecArray | null;
  while ((match = regexA.exec(storyPrompt)) !== null) {
    const arcNumber = Number(match[1]);
    const start = Number(match[2]);
    const end = Number(match[3]);
    const rawTitle = (match[4] || '').trim().replace(/\s*\[\d+\]\s*$/, '').replace(/[:.\s]+$/, '');
    const key = `${arcNumber}:${start}:${end}`;
    if (
      !seenArcs.has(key) &&
      Number.isFinite(arcNumber) &&
      Number.isFinite(start) &&
      Number.isFinite(end) &&
      start >= 1 &&
      end >= start
    ) {
      seenArcs.add(key);
      ranges.push({
        arcNumber,
        start,
        end,
        title: rawTitle.slice(0, 120),
      });
    }
  }

  while ((match = regexB.exec(storyPrompt)) !== null) {
    const arcNumber = Number(match[1]);
    const rawTitle = (match[2] || '').trim().replace(/[:.\s]+$/, '');
    const start = Number(match[3]);
    const end = Number(match[4]);
    const key = `${arcNumber}:${start}:${end}`;
    if (
      !seenArcs.has(key) &&
      Number.isFinite(arcNumber) &&
      Number.isFinite(start) &&
      Number.isFinite(end) &&
      start >= 1 &&
      end >= start
    ) {
      seenArcs.add(key);
      ranges.push({
        arcNumber,
        start,
        end,
        title: rawTitle.slice(0, 120),
      });
    }
  }

  return ranges.sort((a, b) => a.start - b.start || a.arcNumber - b.arcNumber);
}

export function findArcForChapter(ranges: ArcRange[], chapterNumber: number): ArcRange | null {
  return ranges.find((r) => chapterNumber >= r.start && chapterNumber <= r.end) ?? null;
}

export function resolveAuthoritativeActPhase(
  ranges: ArcRange[],
  chapterNumber: number,
  rawActPhase: string,
  minArcNumber = 1,
): string {
  const matched = findArcForChapter(ranges, chapterNumber);
  if (matched) {
    return `Arco ${matched.arcNumber} · Cap. ${chapterNumber}`;
  }

  let actPhase = (rawActPhase || '').trim() || `Arco ${minArcNumber} · Cap. ${chapterNumber}`;
  const arcMatch = actPhase.match(/arco\s*(\d+)/i);
  if (arcMatch) {
    const parsedArc = Number(arcMatch[1]);
    if (Number.isFinite(parsedArc) && parsedArc < minArcNumber) {
      actPhase = actPhase.replace(/arco\s*\d+/i, `Arco ${minArcNumber}`);
    }
  }
  if (/cap(?:[íi]tulo|\.)?\s*\d+/i.test(actPhase)) {
    actPhase = actPhase.replace(/cap(?:[íi]tulo|\.)?\s*\d+/i, `Cap. ${chapterNumber}`);
  } else if (!actPhase.includes(String(chapterNumber))) {
    actPhase = `${actPhase} · Cap. ${chapterNumber}`;
  }
  return actPhase.slice(0, 120);
}

export function buildArcGuard(
  storyPrompt: string,
  chapterNumber: number,
  providedRanges?: ArcRange[],
): string {
  const ranges = providedRanges ?? parseArcRangesFromStory(storyPrompt);
  if (ranges.length === 0) return '';

  const current = findArcForChapter(ranges, chapterNumber);
  const past = ranges.filter((r) => r.end < chapterNumber);
  const future = ranges.filter((r) => r.start > chapterNumber);

  const lines: string[] = [];
  if (current) {
    lines.push(
      `ARCO ACTUAL OBLIGATORIO (Cap. ${chapterNumber}): Arco ${current.arcNumber} (Caps. ${current.start}–${current.end})${current.title ? ` — ${current.title}` : ''}.`,
    );
  }
  if (past.length > 0) {
    lines.push(
      `ARCOS YA CONCLUIDOS (NO repetir sus clímax, peleas ni revelaciones): ${past
        .map((r) => `Arco ${r.arcNumber} (${r.start}–${r.end})${r.title ? `: ${r.title}` : ''}`)
        .join(' | ')}.`,
    );
  }
  if (future.length > 0) {
    lines.push(
      `ARCOS FUTUROS (PROHIBIDO adelantar, spoilear o resolver antes de tiempo): ${future
        .slice(0, 5)
        .map((r) => `Arco ${r.arcNumber} (${r.start}–${r.end})${r.title ? `: ${r.title}` : ''}`)
        .join(' | ')}.`,
    );
  }
  return lines.join('\n');
}

export function extractCanonTrailer(rawText: string): {
  prose: string;
  canonUpdate: Partial<CanonEntry> | null;
} {
  const startIdx = rawText.indexOf(CANON_JSON_START);
  if (startIdx === -1) {
    return { prose: rawText.trim(), canonUpdate: null };
  }

  const prose = rawText.slice(0, startIdx).trim();
  const afterStart = rawText.slice(startIdx + CANON_JSON_START.length);
  const endIdx = afterStart.indexOf(CANON_JSON_END);
  const jsonCandidate = (endIdx >= 0 ? afterStart.slice(0, endIdx) : afterStart)
    .replace(/^```json\s*/i, '')
    .replace(/```\s*$/, '')
    .trim();

  try {
    const parsed = JSON.parse(jsonCandidate) as Record<string, unknown>;
    return {
      prose,
      canonUpdate: {
        timeline: typeof parsed.timeline === 'string' ? parsed.timeline.trim() : '',
        summary: typeof parsed.summary === 'string' ? parsed.summary.trim() : '',
        deadOrEliminated: cleanStringList(parsed.deadOrEliminated, 10, 120),
        resolvedEvents: cleanStringList(parsed.resolvedEvents, 10, 140),
        activeStates: cleanStringList(parsed.activeStates, 10, 140),
      },
    };
  } catch {
    return { prose, canonUpdate: null };
  }
}

function normalizeForCompare(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenJaccard(a: string, b: string): number {
  const tokensA = new Set(a.split(' ').filter((w) => w.length >= 3));
  const tokensB = new Set(b.split(' ').filter((w) => w.length >= 3));
  if (tokensA.size < 8 || tokensB.size < 8) return 0;
  let intersection = 0;
  for (const t of tokensA) {
    if (tokensB.has(t)) intersection += 1;
  }
  const union = tokensA.size + tokensB.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

function splitParagraphs(text: string): string[] {
  return text
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);
}

const META_LINE_REGEXES: RegExp[] = [
  /^\[[^\]]*(?:segmento|transici[óo]n|continuaci[óo]n|nota\s*:|editor|palabras|cap[íi]tulo|sin\s+alterar|punto\s+de\s+partida|fin\s+del\s+cap|resumen|pendiente|escena\s+\d|insertar)[^\]]*\]$/i,
  /^\((?:nota\s*:|total\s+de\s+palabras|\d[\d.,]*\s+palabras|fin\s+del\s+cap[íi]tulo)[^)]*\)$/i,
  /^#{1,4}\s*(?:cap[íi]tulo|arco|escena)\b.*$/i,
  /^\*{1,2}\s*cap[íi]tulo\s+\d+\b[^*]*\*{1,2}$/i,
  /^(?:conteo\s+de\s+palabras|total\s+palabras|palabras\s+totales)\s*[:\-]\s*\d+.*$/i,
];

const INLINE_META_REGEX =
  /\[[^\]]*(?:este\s+segmento\s+contin[úu]a|sin\s+alterar\s+el\s+punto\s+de\s+partida|nota\s+editorial|nota\s+del\s+autor|inserci[óo]n\s+autom[áa]tica)[^\]]*\]/gi;

export function stripLeadingOverlap(
  content: string,
  prevContent?: string,
): { text: string; removedCount: number; matchedSnippet: string } {
  if (!prevContent || !prevContent.trim() || !content.trim()) {
    return { text: content.trim(), removedCount: 0, matchedSnippet: '' };
  }

  const prevParas = splitParagraphs(prevContent).filter((p) => !/^\*\s*\*\s*\*$/.test(p));
  const prevTail = prevParas.slice(-6).map((p) => normalizeForCompare(p)).filter((p) => p.length >= 40);
  const prevTailRaw = normalizeForCompare(prevParas.slice(-5).join(' '));

  const currParas = splitParagraphs(content);
  let removed = 0;
  let matchedSnippet = '';

  // Check up to the first 3 non-separator paragraphs
  let idx = 0;
  let checked = 0;
  while (idx < currParas.length && checked < 3 && currParas.length - removed > 2) {
    const p = currParas[idx];
    if (/^\*\s*\*\s*\*$/.test(p)) {
      idx += 1;
      continue;
    }
    const norm = normalizeForCompare(p);
    if (norm.length < 40) break;

    const exactSubstring =
      norm.length >= 65 && prevTailRaw.includes(norm.slice(0, Math.min(norm.length, 160)));
    const highSimilarity = prevTail.some((prevNorm) => {
      if (prevNorm === norm) return true;
      if (norm.length >= 60 && prevNorm.length >= 60) {
        if (prevNorm.includes(norm) || norm.includes(prevNorm)) return true;
      }
      return tokenJaccard(prevNorm, norm) >= 0.72;
    });

    if (exactSubstring || highSimilarity) {
      if (!matchedSnippet) matchedSnippet = p.slice(0, 140);
      currParas.splice(idx, 1);
      removed += 1;
      checked += 1;
      continue;
    }
    break;
  }

  // Clean stray leading separator after overlap removal
  while (currParas.length > 0 && /^\*\s*\*\s*\*$/.test(currParas[0])) {
    currParas.shift();
  }

  return {
    text: currParas.join('\n\n').trim(),
    removedCount: removed,
    matchedSnippet,
  };
}

export function sanitizeChapterProse(
  rawText: string,
  prevContent?: string,
): { text: string; fixes: string[] } {
  const fixes: string[] = [];
  if (!rawText || !rawText.trim()) return { text: '', fixes };

  // 1. Strip any lingering canon trailer
  const extracted = extractCanonTrailer(rawText);
  let text = extracted.prose;
  if (rawText.includes(CANON_JSON_START)) {
    fixes.push('Etiqueta interna de canon eliminada');
  }

  // 2. Strip inline leaked meta notes
  if (INLINE_META_REGEX.test(text)) {
    text = text.replace(INLINE_META_REGEX, '').replace(/[ \t]{2,}/g, ' ');
    fixes.push('Nota editorial interna eliminada');
  }
  INLINE_META_REGEX.lastIndex = 0;

  // 3. Filter paragraph-level meta lines and collapse duplicate * * * separators
  const rawParas = text.split(/\n{2,}/);
  const cleanedParas: string[] = [];
  let removedMetaLines = 0;
  let collapsedSeparators = 0;

  for (const rawP of rawParas) {
    const p = rawP.trim();
    if (!p) continue;

    if (META_LINE_REGEXES.some((re) => re.test(p))) {
      removedMetaLines += 1;
      continue;
    }

    // Also strip standalone meta lines inside a multi-line block
    const lines = p.split('\n').filter((ln) => {
      const t = ln.trim();
      if (!t) return false;
      if (META_LINE_REGEXES.some((re) => re.test(t))) {
        removedMetaLines += 1;
        return false;
      }
      return true;
    });
    if (lines.length === 0) continue;

    const joined = lines.join('\n').trim();
    const isSep = /^(?:\*\s*){3,}$/.test(joined) || /^---+$/.test(joined);
    if (isSep) {
      if (cleanedParas.length === 0) {
        collapsedSeparators += 1;
        continue;
      }
      const prev = cleanedParas[cleanedParas.length - 1];
      if (prev === '* * *') {
        collapsedSeparators += 1;
        continue;
      }
      cleanedParas.push('* * *');
      continue;
    }

    cleanedParas.push(joined);
  }

  // Remove trailing separator
  while (cleanedParas.length > 0 && cleanedParas[cleanedParas.length - 1] === '* * *') {
    cleanedParas.pop();
    collapsedSeparators += 1;
  }

  if (removedMetaLines > 0) fixes.push(`${removedMetaLines} nota(s)/encabezado(s) editorial(es) eliminado(s)`);
  if (collapsedSeparators > 0) fixes.push(`${collapsedSeparators} separador(es) duplicado(s) limpio(s)`);

  text = cleanedParas.join('\n\n').trim();

  // 4. Remove verbatim opening overlap with previous chapter
  if (prevContent) {
    const overlap = stripLeadingOverlap(text, prevContent);
    if (overlap.removedCount > 0) {
      text = overlap.text;
      fixes.push(`${overlap.removedCount} párrafo(s) repetido(s) del capítulo anterior eliminado(s)`);
    }
  }

  return { text, fixes };
}

const FOREIGN_SCRIPT_REGEX =
  /[\u0400-\u04FF\u0500-\u052F\u0590-\u05FF\u0600-\u06FF\u0900-\u0DFF\u0E00-\u0EFF\u0F00-\u0FFF\u1000-\u10FF\u1780-\u17FF\u3040-\u30FF\u3400-\u4DBF\u4E00-\u9FFF\uAC00-\uD7AF\u0370-\u03FF]+/g;

const ENGLISH_LEAK_REGEX =
  /\b(?:caught off guard|sooner rather than later|out of nowhere|without warning|to be honest|at the end of the day|no matter what|in the blink of an eye|meanwhile|suddenly|however|nevertheless|furthermore|for the sake of|hold back|step by step|fair enough|never mind|what the hell|damn it|son of a bitch|mundo\s+de\s+la\s+void|harmless|worthless|powerless|overwhelming|pride\s+trooper|crimson)\b/gi;

const DRAGON_BALL_TRIGGER_REGEX =
  /\b(?:dragon ball|zeno|daishinkan|bills|whis|goku|vegeta|freezer|frieza|namek|shenron|saiyajin|moro|cell max|broly|granolah|jiren|merus)\b/i;

const KNOWN_DB_CANON_CHECKS: Array<{ regex: RegExp; excludeRegex?: RegExp; label: string; detail: string; autoFixable?: boolean }> = [
  {
    regex: /\bandr[óo]meda\s*18\b/i,
    label: 'Nombre erróneo: "Andrómeda 18"',
    detail: 'Debe ser "Androide 18".',
    autoFixable: true,
  },
  {
    regex: /\bmerulus\b/i,
    label: 'Nombre erróneo: "Merulus"',
    detail: 'Debe ser "Merus".',
    autoFixable: true,
  },
  {
    regex: /\bnaleoko\b/i,
    label: 'Nombre erróneo: "Naleoko"',
    detail: 'El creador de las Super Esferas del Dragón es "Zalama".',
    autoFixable: true,
  },
  {
    regex: /\bgran\s+sacerdotisa\b/i,
    label: 'Género/título erróneo: "Gran Sacerdotisa"',
    detail: 'Debe ser "Gran Sacerdote" (Daishinkan).',
    autoFixable: true,
  },
  {
    regex: /\bgran\s+sarcero\b/i,
    label: 'Nombre erróneo: "Gran Sarcero"',
    detail: 'Debe ser "Gran Sacerdote" (Daishinkan).',
    autoFixable: true,
  },
  {
    regex: /\bbills\b/i,
    label: 'Nombre no unificado: "Bills"',
    detail: 'La nueva biblia y los capítulos 1–22 usan "Beerus".',
    autoFixable: true,
  },
  {
    regex: /\btopo(?=\s+y\s+dyspo\b)/i,
    label: 'Nombre erróneo: "Topo"',
    detail: 'Debe ser "Toppo".',
    autoFixable: true,
  },
  {
    regex: /\bsayajins?\b/i,
    label: 'Ortografía no unificada: "sayajin"',
    detail: 'Debe ser "saiyajin".',
    autoFixable: true,
  },
  {
    regex: /\bconde\s+verde\b/i,
    label: 'Apodo/nombre extraño: "conde verde"',
    detail: 'Revisar si se refiere a Piccolo.',
  },
  {
    regex: /\bnamekiano\s+temporal\b/i,
    label: 'Dato de lore erróneo: "namekiano temporal"',
    detail: 'Hit no es namekiano; es un asesino del Universo 6 que usa Salto Temporal.',
  },
  {
    regex: /\b(?:universos?\s+(?:exentos?|superiores?)|exentos?)[^.\n]{0,45}\b(?:1|uno)\s*,\s*(?:5|cinco)\s*,\s*(?:8|ocho)\s*(?:y|,)\s*(?:10|diez)\b/i,
    label: 'Universos exentos incorrectos (1, 5, 8 y 10)',
    detail: 'Los universos exentos del Torneo del Poder son 1, 5, 8 y 12.',
    autoFixable: true,
  },
  {
    regex: /\bplaneta\s+cereal\b[^.\n]{0,80}\buniverso\s*6\b|\buniverso\s*6\b[^.\n]{0,80}\bplaneta\s+cereal\b/i,
    excludeRegex: /\bplaneta\s+cereal\s*,?\s*(?:perteneciente|del|ubicado\s+en|en)\s+(?:al\s+|el\s+)?universo\s*7\b/i,
    label: 'Ubicación errónea: Cereal en el Universo 6',
    detail: 'El Planeta Cereal pertenece al Universo 7.',
  },
  {
    regex: /\b(?:rizz,\s+el\s+dios|dios(?:es)?\s+de\s+la\s+destrucci[óo]n[^.\n]{0,80}\b(?:rizz|iks)\b|(?:arak|arack|liquiir|quitela)[^.\n]{0,30}\biks\b)/i,
    label: 'Dios destructor inventado ("Rizz"/"Iks")',
    detail: 'Usar solo dioses de la destrucción oficiales (U1–U12) o aclarar personajes nuevos.',
  },
  {
    regex: /\b(?:puestos\s+de\s+vigilancia\s+anglican(?:o|os|a|as)|ley(?:es)?\s+anglican(?:a|as))\b/i,
    label: 'Error de término: "anglicanos/as"',
    detail: 'Debe ser "angelicales".',
    autoFixable: true,
  },
  {
    regex: /\bcere(?:as|s)ian(?:o|os|a|as)\b|\blos\s+cereus\b/i,
    label: 'Gentilicio inconsistente: "cereasiano" / "ceresiano" / "cereus"',
    detail: 'Debe ser "cerealiano" / "cerealianos".',
    autoFixable: true,
  },
  {
    regex: /\bdiecis[ée]is\s+en\s+disputa\s+directa\b/i,
    label: 'Conteo de universos inconsistente ("dieciséis en disputa")',
    detail: 'Con 12 universos activos y 4 exentos (1, 5, 8 y 12), son "ocho en disputa directa".',
    autoFixable: true,
  },
  {
    regex: /\bdiecis[ée]is\s+dioses\s+destructores\b/i,
    label: 'Conteo erróneo: "dieciséis dioses destructores"',
    detail: 'En los 12 universos activos hay "doce dioses destructores".',
    autoFixable: true,
  },
  {
    regex: /\bhales\b/i,
    label: 'Nombre erróneo: "Hales"',
    detail: 'La diosa de la destrucción del Universo 2 es "Heles".',
    autoFixable: true,
  },
  {
    regex: /\b(?:kaiō-?shins?|kaios-?shins?|kaioshins?|kaiosa[ií]n|kaisin|supremos\s+kays)\b/i,
    label: 'Grafía no unificada de "Kaio-shin"',
    detail: 'Unificar a "Kaio-shin" (sin macrones ni erratas).',
    autoFixable: true,
  },
  {
    regex: /\bquitela\b[^.\n]{0,60}\buniverso\s*9\b/i,
    label: 'Universo erróneo para Quitela (Universo 9)',
    detail: 'Quitela es el dios de la destrucción del Universo 4 (el del U9 es Sidra).',
    autoFixable: true,
  },
  {
    regex: /\bdiecis[ée]is\s+[áa]ngeles\s+principales\b/i,
    label: 'Conteo erróneo: "dieciséis ángeles principales"',
    detail: 'Los universos activos tienen 12 ángeles principales.',
    autoFixable: true,
  },
  {
    regex: /\bcatorce\s+universos\s+originales\b|\bdiecis[ée]is\s+universos\s+originales\b/i,
    label: 'Conteo contradictorio de universos originales',
    detail: 'Debe unificarse a dieciocho universos originales (12 activos + 6 borrados).',
    autoFixable: true,
  },
  {
    regex: /\bcatorce\s+billones\s+de\s+a[ñn]os\b/i,
    label: 'Falso amigo numérico: "catorce billones de años"',
    detail: 'En español equivale a "catorce mil millones de años".',
    autoFixable: true,
  },
  {
    regex: /¡Borrarnos!\s*¡Borrarnos\s+por\s+completo!/i,
    label: 'Error de sentido: "¡Borrarnos!" (Zeno-sama)',
    detail: 'Debe ser "¡Bórralo! ¡Bórralo por completo!".',
    autoFixable: true,
  },
  {
    regex: /\bperro\s+saiyajin\b/i,
    label: 'Error de especie: "perro saiyajin" (Freezer)',
    detail: 'Freezer no es saiyajin; usar "perro imperial" o "ejecutor imperial".',
    autoFixable: true,
  },
  {
    regex: /\bsaiyajin\s+pelirrojo\b[^.\n]{0,60}\bultra\s+ego\b/i,
    label: 'Descripción errónea de Vegeta Ultra Ego ("pelirrojo")',
    detail: 'El cabello en Ultra Ego es violáceo oscuro, no pelirrojo.',
    autoFixable: true,
  },
  {
    regex: /\bescaneo\s+anual\s+del\s+a[ñn]o\s+741\b/i,
    label: 'Fecha contradictoria: "escaneo anual del Año 741"',
    detail: 'Zeken nació y fue escaneado en el Año 736.',
    autoFixable: true,
  },
  {
    regex: /\bdiez\s+mil\s+a[ñn]os\s+de\s+encierro\b/i,
    label: 'Duración errónea del encierro de Moro',
    detail: 'Moro estuvo encerrado diez millones de años.',
    autoFixable: true,
  },
  {
    regex: /\bestos\s+terr[íi]colas\s+actuales\b/i,
    label: 'Gentilicio erróneo: "estos terrícolas actuales"',
    detail: 'En el multiverso exterior no se refiere a terrícolas sino a soberanos exteriores.',
    autoFixable: true,
  },
  {
    regex: /\ba[ñn]os\s+luz\s+de\s+preparativos\b/i,
    label: 'Unidad errónea: "años luz de preparativos"',
    detail: 'Año luz mide distancia, no tiempo; debe decir "años de preparativos".',
    autoFixable: true,
  },
];

export interface TextReplacementRule {
  id: string;
  category: 'foreign_script' | 'english_leak' | 'canon_mismatch' | 'typo';
  label: string;
  regex: RegExp;
  replace: string | ((match: string, ...args: string[]) => string);
}

function matchCase(source: string, target: string): string {
  if (!source || !target) return target;
  if (source === source.toUpperCase() && source !== source.toLowerCase()) {
    return target.toUpperCase();
  }
  const first = source[0];
  if (first === first.toUpperCase() && first !== first.toLowerCase()) {
    return target[0].toUpperCase() + target.slice(1);
  }
  return target;
}

// Unicode-safe word boundary helper so accented Spanish letters (á, é, í, ó, ú, ñ, ç) match reliably
const UB_L = '(?<![\\p{L}\\p{N}])';
const UB_R = '(?![\\p{L}\\p{N}])';
const uRegex = (body: string, flags = 'giu') => new RegExp(`${UB_L}(?:${body})${UB_R}`, flags);

export const AUTO_TEXT_REPLACEMENTS: TextReplacementRule[] = [
  // Foreign script tokens with unambiguous Spanish equivalent
  { id: 'thai_announced', category: 'foreign_script', label: 'Tailandés "ประกาศ" → "anunció"', regex: /ประกาศ/g, replace: 'anunció' },

  // Stray non-Spanish words / English leaks
  {
    id: 'eng_void',
    category: 'english_leak',
    label: '"Mundo de la Void" → "Mundo de la Nada"',
    regex: uRegex('Mundo\\s+de\\s+la\\s+Void'),
    replace: (m) => matchCase(m, 'Mundo de la Nada'),
  },
  {
    id: 'eng_harmless',
    category: 'english_leak',
    label: '"harmless" → "inofensivos"',
    regex: uRegex('harmless'),
    replace: (m) => matchCase(m, 'inofensivos'),
  },
  {
    id: 'eng_pride_trooper',
    category: 'english_leak',
    label: '"Pride Trooper" → "guerrero de la Tropa del Orgullo"',
    regex: uRegex('Pride\\s+Trooper'),
    replace: 'guerrero de la Tropa del Orgullo',
  },
  {
    id: 'fr_deux_soberanos',
    category: 'foreign_script',
    label: 'Francés "deux soberanos" → "dos soberanos"',
    regex: uRegex('deux\\s+soberanos'),
    replace: (m) => matchCase(m, 'dos soberanos'),
  },
  {
    id: 'pt_avancaba',
    category: 'typo',
    label: '"avançaba" → "avanzaba"',
    regex: uRegex('avançaba'),
    replace: (m) => matchCase(m, 'avanzaba'),
  },

  { id: 'eng_crimson', category: 'english_leak', label: '"crimson" → "carmesí"', regex: uRegex('crimson'), replace: (m) => matchCase(m, 'carmesí') },

  // Dragon Ball lore / canon slips & unified names
  { id: 'canon_andromeda', category: 'canon_mismatch', label: '"Andrómeda 18" → "Androide 18"', regex: uRegex('andr[óo]meda(\\s*18)'), replace: (_m, n) => `Androide${n}` },
  { id: 'canon_merulus', category: 'canon_mismatch', label: '"Merulus" → "Merus"', regex: uRegex('merulus'), replace: (m) => matchCase(m, 'merus') },
  { id: 'canon_naleoko', category: 'canon_mismatch', label: '"Naleoko" → "Zalama"', regex: uRegex('naleoko'), replace: (m) => matchCase(m, 'zalama') },
  { id: 'canon_sacerdotisa', category: 'canon_mismatch', label: '"Gran Sacerdotisa" → "Gran Sacerdote"', regex: uRegex('gran\\s+sacerdotisa'), replace: (m) => matchCase(m, 'Gran Sacerdote') },
  { id: 'canon_sarcero', category: 'canon_mismatch', label: '"Gran Sarcero" → "Gran Sacerdote"', regex: uRegex('gran\\s+sarcero'), replace: (m) => matchCase(m, 'Gran Sacerdote') },
  { id: 'canon_bills_to_beerus', category: 'canon_mismatch', label: '"Bills" → "Beerus"', regex: uRegex('bills'), replace: (m) => matchCase(m, 'Beerus') },
  { id: 'canon_hales', category: 'canon_mismatch', label: '"Hales" → "Heles"', regex: /(?<![\p{L}\p{N}])Hales(?![\p{L}\p{N}])/gu, replace: 'Heles' },
  { id: 'canon_kakarotto', category: 'canon_mismatch', label: '"Kakarotto" → "Kakaroto"', regex: uRegex('kakarotto'), replace: (m) => matchCase(m, 'Kakaroto') },
  { id: 'canon_dodompa', category: 'canon_mismatch', label: '"Dodompa" → "Dodonpa"', regex: uRegex('dodompa'), replace: (m) => matchCase(m, 'Dodonpa') },
  { id: 'canon_topo_dyspo', category: 'canon_mismatch', label: '"Topo y Dyspo" → "Toppo y Dyspo"', regex: uRegex('topo(?=\\s+y\\s+dyspo)'), replace: (m) => matchCase(m, 'Toppo') },
  { id: 'canon_sayajin', category: 'canon_mismatch', label: '"sayajin" → "saiyajin"', regex: uRegex('sayajin(s?)'), replace: (m, s) => matchCase(m, `saiyajin${s.toLowerCase()}`) },
  { id: 'canon_anglicanas', category: 'canon_mismatch', label: '"anglicanos/as" → "angelicales"', regex: uRegex('anglican(a|as|o|os)'), replace: (m, p1) => matchCase(m, p1.toLowerCase().endsWith('s') ? 'angelicales' : 'angelical') },
  { id: 'canon_cereasiano', category: 'canon_mismatch', label: '"cereasiano"/"ceresiano" → "cerealiano"', regex: uRegex('cere(?:as|s)ian(o|os|a|as)'), replace: (m, suf) => matchCase(m, `cerealian${suf.toLowerCase()}`) },
  { id: 'canon_cereus', category: 'canon_mismatch', label: '"los cereus" → "los cerealianos"', regex: uRegex('los\\s+cereus'), replace: (m) => matchCase(m, 'los cerealianos') },
  { id: 'canon_dieciseis_disputa', category: 'canon_mismatch', label: '"dieciséis en disputa directa" → "ocho en disputa directa"', regex: uRegex('diecis[ée]is\\s+en\\s+disputa\\s+directa'), replace: (m) => matchCase(m, 'ocho en disputa directa') },
  { id: 'canon_dieciseis_dioses', category: 'canon_mismatch', label: '"dieciséis dioses destructores" → "doce dioses destructores"', regex: uRegex('diecis[ée]is\\s+dioses\\s+destructores'), replace: (m) => matchCase(m, 'doce dioses destructores') },
  { id: 'canon_exentos_10', category: 'canon_mismatch', label: 'Universos exentos (1, 5, 8 y 10) → (1, 5, 8 y 12)', regex: /(\b(?:1|uno)\s*,\s*(?:5|cinco)\s*,\s*(?:8|ocho)\s*(?:y|,)\s*)(?:10|diez)(?![\p{L}\p{N}])/giu, replace: (_m, pre) => `${pre}12` },
  { id: 'canon_kaiosain', category: 'canon_mismatch', label: '"kaiosain" → "Kaio-shin"', regex: uRegex('kaiosa[ií]n'), replace: (m) => (m[0] === m[0].toUpperCase() ? 'Kaio-shin' : 'Kaio-shin') },
  { id: 'canon_kaisin', category: 'canon_mismatch', label: '"kaisin" → "Kaio-shin"', regex: uRegex('kaisin'), replace: 'Kaio-shin' },
  { id: 'canon_supremos_kays', category: 'canon_mismatch', label: '"supremos kays" → "Supremos Kaio-shin"', regex: uRegex('supremos\\s+kays'), replace: 'Supremos Kaio-shin' },
  { id: 'canon_kaioshin_unify', category: 'canon_mismatch', label: '"Kaios-shin/Kaiōshin/kaioshin" → "Kaio-shin"', regex: uRegex('kai(?:os-shins?|ō-?shins?|oshins?)'), replace: 'Kaio-shin' },
  { id: 'canon_kaioshin_space', category: 'typo', label: '"Kaio- shin" → "Kaio-shin"', regex: /\bKaio-\s+shin\b/gi, replace: (m) => (m[0] === m[0].toUpperCase() ? 'Kaio-shin' : 'kaio-shin') },
  { id: 'canon_supremo_kaiosama', category: 'canon_mismatch', label: '"Supremo(s) Kaiosama(s)" → "Supremo(s) Kaio-shin"', regex: uRegex('supremo(s?)\\s+kaiosamas?'), replace: (m, p = '') => matchCase(m, `Supremo${p.toLowerCase()} Kaio-shin`) },
  { id: 'canon_quitela_u9', category: 'canon_mismatch', label: 'Quitela "Universo 9" → "Universo 4"', regex: /(Quitela,\s*el\s+peque[ñn]o\s+y\s+astuto\s+dios\s+del\s+Universo\s*)9(?![\p{L}\p{N}])/giu, replace: '$14' },
  { id: 'canon_monstruo_rosado_freezer', category: 'canon_mismatch', label: '"en el corazón del monstruo rosado" → "del tirano galáctico"', regex: uRegex('en\\s+el\\s+coraz[óo]n\\s+del\\s+monstruo\\s+rosado'), replace: 'en el corazón del tirano galáctico' },
  { id: 'canon_perro_saiyajin', category: 'canon_mismatch', label: '"perro saiyajin" → "perro imperial"', regex: uRegex('perro\\s+saiyajin'), replace: (m) => matchCase(m, 'perro imperial') },
  { id: 'canon_vegeta_pelirrojo', category: 'canon_mismatch', label: '"saiyajin pelirrojo" (Ultra Ego) → "saiyajin de cabello violáceo"', regex: /(saiyajin\s+)pelirrojo(\s*,\s*enfundado\s+en\s+el\s+poder\s+disciplinado\s+del\s+Ultra\s+Ego)/giu, replace: '$1de cabello violáceo$2' },
  { id: 'canon_moro_diez_mil', category: 'canon_mismatch', label: '"Diez mil años de encierro" → "Diez millones de años de encierro"', regex: uRegex('diez\\s+mil\\s+a[ñn]os\\s+de\\s+encierro'), replace: (m) => matchCase(m, 'diez millones de años de encierro') },
  { id: 'canon_escaneo_741', category: 'canon_mismatch', label: '"escaneo anual del Año 741" → "Año 736"', regex: /(escaneo\s+anual\s+del\s+A[ñn]o\s+)741(?![\p{L}\p{N}])/giu, replace: '$1736' },
  { id: 'canon_catorce_billones', category: 'canon_mismatch', label: '"catorce billones de años" → "catorce mil millones de años"', regex: uRegex('catorce\\s+billones\\s+de\\s+a[ñn]os'), replace: (m) => matchCase(m, 'catorce mil millones de años') },
  { id: 'canon_dieciseis_angeles', category: 'canon_mismatch', label: '"dieciséis ángeles principales" → "doce ángeles principales"', regex: uRegex('diecis[ée]is\\s+[áa]ngeles\\s+principales'), replace: (m) => matchCase(m, 'doce ángeles principales') },
  { id: 'canon_catorce_univ_orig', category: 'canon_mismatch', label: '"catorce universos originales y de los seis..." → "dieciocho universos originales, incluidos los seis..."', regex: uRegex('catorce\\s+universos\\s+originales\\s+y\\s+de\\s+los\\s+seis\\s+que\\s+fueron\\s+borrados'), replace: 'dieciocho universos originales, incluidos los seis que fueron borrados' },
  { id: 'canon_dieciseis_univ_orig', category: 'canon_mismatch', label: '"dieciséis universos originales" → "dieciocho universos originales"', regex: uRegex('diecis[ée]is\\s+universos\\s+originales'), replace: (m) => matchCase(m, 'dieciocho universos originales') },
  { id: 'canon_borrarnos', category: 'canon_mismatch', label: '"¡Borrarnos! ¡Borrarnos por completo!" → "¡Bórralo! ¡Bórralo por completo!"', regex: /¡Borrarnos!\s*¡Borrarnos\s+por\s+completo!/gu, replace: '¡Bórralo! ¡Bórralo por completo!' },
  { id: 'canon_terricolas_actuales', category: 'canon_mismatch', label: '"estos terrícolas actuales" → "estos soberanos exteriores"', regex: uRegex('estos\\s+terr[íi]colas\\s+actuales'), replace: (m) => matchCase(m, 'estos soberanos exteriores') },
  { id: 'canon_anos_luz_prep', category: 'canon_mismatch', label: '"años luz de preparativos" → "años de preparativos"', regex: uRegex('a[ñn]os\\s+luz\\s+de\\s+preparativos'), replace: (m) => matchCase(m, 'años de preparativos') },
  { id: 'canon_cigarrillo_espacial', category: 'canon_mismatch', label: '"el humo de un cigarrillo espacial" → "una estela de aura oscura"', regex: uRegex('el\\s+humo\\s+de\\s+un\\s+cigarrillo\\s+espacial'), replace: 'una estela de aura oscura' },
  { id: 'canon_zeken_pov_caps', category: 'typo', label: 'Capitalización "POV: zeken" → "POV: Zeken"', regex: /(\*POV:\s*)zeken(?![\p{L}\p{N}])/gu, replace: '$1Zeken' },
  { id: 'canon_zeken_header_caps', category: 'typo', label: 'Capitalización "zeken" en ficha de protagonista', regex: /(###\s+)zeken(\s+\(Protagonista\))|(\*\*Vínculo con el protagonista:\*\*\s+)zeken(?![\p{L}\p{N}])/gu, replace: (m, p1, p2, p3) => (p1 ? `${p1}Zeken${p2}` : `${p3}Zeken`) },

  // Spanish orthographic rules: conjunction "y" → "e" before i/í/hi/hí (excluding diphthongs hielo/hierro/hierba/hiena/hiato)
  {
    id: 'ortho_y_to_e',
    category: 'typo',
    label: 'Conjunción "y" → "e" ante sonido /i/',
    regex: /(?<![\p{L}\p{N}])(y)(?=\s+(?:i|í|hi|hí)(?![aeiouáéíóúAEIOUÁÉÍÓÚ])[\p{L}])/giu,
    replace: (m) => (m === 'Y' ? 'E' : 'e'),
  },
  // Reverse rule: before diphthong "hie-/hia-" RAE requires "y", NOT "e"
  {
    id: 'ortho_e_to_y_diphthong',
    category: 'typo',
    label: 'Conjunción "e" → "y" ante diptongo "hie-/hia-"',
    regex: /(?<![\p{L}\p{N}])(e)(?=\s+(?:hielo|hierro|hierba|hiena|hiato)s?[\p{L}]*)/giu,
    replace: (m) => (m === 'E' ? 'Y' : 'y'),
  },

  // RAE unified prefixes (without hyphen or stray space)
  { id: 'ortho_ex_angel', category: 'typo', label: '"ex-ángel" / "ex ángel" → "exángel"', regex: uRegex('ex(?:-\\s*|\\s+)[aá]ngel'), replace: (m) => matchCase(m, 'exángel') },
  { id: 'ortho_micro_pausas', category: 'typo', label: '"micro-pausas" → "micropausas"', regex: uRegex('micro-pausas?'), replace: (m) => matchCase(m, m.toLowerCase().endsWith('s') ? 'micropausas' : 'micropausa') },
  { id: 'ortho_micro_movimiento', category: 'typo', label: '"micro-movimiento" → "micromovimiento"', regex: uRegex('micro-movimientos?'), replace: (m) => matchCase(m, m.toLowerCase().endsWith('s') ? 'micromovimientos' : 'micromovimiento') },
  { id: 'ortho_bio_corazas', category: 'typo', label: '"bio-corazas" → "biocorazas"', regex: uRegex('bio-corazas?'), replace: (m) => matchCase(m, m.toLowerCase().endsWith('s') ? 'biocorazas' : 'biocoraza') },
  { id: 'ortho_bio_armadura', category: 'typo', label: '"bio-armadura" → "bioarmadura"', regex: uRegex('bio-armaduras?'), replace: (m) => matchCase(m, m.toLowerCase().endsWith('s') ? 'bioarmaduras' : 'bioarmadura') },
  { id: 'ortho_hiper_luminica', category: 'typo', label: '"hiper lumínica" → "hiperlumínica"', regex: uRegex('hiper\\s+lum[ií]nic(a|o|as|os)'), replace: (m, suf) => matchCase(m, `hiperlumínic${suf.toLowerCase()}`) },

  // Verified missing accents & orthography errors
  { id: 'typo_habia', category: 'typo', label: '"habia" → "había"', regex: uRegex('habia(n|s)?'), replace: (m, suf = '') => matchCase(m, `había${suf.toLowerCase()}`) },
  { id: 'typo_abrio', category: 'typo', label: '"abrio" → "abrió"', regex: uRegex('abrio'), replace: (m) => matchCase(m, 'abrió') },
  { id: 'typo_se_cruzo', category: 'typo', label: '"se cruzo" → "se cruzó"', regex: uRegex('se\\s+cruzo'), replace: (m) => matchCase(m, 'se cruzó') },
  { id: 'typo_principe_desgarro', category: 'typo', label: '"príncipe desgarro" → "príncipe desgarró"', regex: uRegex('pr[ií]ncipe\\s+desgarro'), replace: (m) => matchCase(m, 'príncipe desgarró') },
  { id: 'typo_tenia', category: 'typo', label: '"tenia" → "tenía"', regex: uRegex('tenia(n|s)?'), replace: (m, suf = '') => matchCase(m, `tenía${suf.toLowerCase()}`) },
  { id: 'typo_podia', category: 'typo', label: '"podia" → "podía"', regex: uRegex('podia(n|s)?'), replace: (m, suf = '') => matchCase(m, `podía${suf.toLowerCase()}`) },
  { id: 'typo_subterranea', category: 'typo', label: '"subterranea/o" → "subterránea/o"', regex: uRegex('subterrane(a|o|as|os)'), replace: (m, suf) => matchCase(m, `subterráne${suf.toLowerCase()}`) },
  { id: 'typo_angelical_accent', category: 'typo', label: '"angélical" → "angelical"', regex: uRegex('angélical(es)?'), replace: (m, suf = '') => matchCase(m, `angelical${suf.toLowerCase()}`) },
  { id: 'typo_sometete', category: 'typo', label: '"Sometete" → "Sométete"', regex: uRegex('sometete'), replace: (m) => matchCase(m, 'sométete') },
  { id: 'typo_harmonico', category: 'typo', label: '"harmónico" → "armónico"', regex: uRegex('harm[oó]nic(a|o|as|os)'), replace: (m, suf) => matchCase(m, `armónic${suf.toLowerCase()}`) },
  { id: 'typo_espectogramas', category: 'typo', label: '"espectograma(s)" → "espectrograma(s)"', regex: uRegex('espectograma(s)?'), replace: (m, suf = '') => matchCase(m, `espectrograma${suf.toLowerCase()}`) },
  { id: 'typo_debria', category: 'typo', label: '"debría" → "debería"', regex: uRegex('debr[ií]a(n|s)?'), replace: (m, suf = '') => matchCase(m, `debería${suf.toLowerCase()}`) },
  { id: 'typo_sumbaban', category: 'typo', label: '"sumbaban" → "zumbaban"', regex: uRegex('sumbaba(n)?'), replace: (m, suf = '') => matchCase(m, `zumbaba${suf.toLowerCase()}`) },
  { id: 'typo_burocriticos', category: 'typo', label: '"burocríticos" → "burocráticos"', regex: uRegex('burocr[ií]tic(a|o|as|os)'), replace: (m, suf) => matchCase(m, `burocrátic${suf.toLowerCase()}`) },
  { id: 'typo_contrataque', category: 'typo', label: '"contrataque" → "contraataque"', regex: uRegex('contrataque(s)?'), replace: (m, suf = '') => matchCase(m, `contraataque${suf.toLowerCase()}`) },
  { id: 'typo_antatural', category: 'typo', label: '"antatural" → "antinatural"', regex: uRegex('antatural(es)?'), replace: (m, suf = '') => matchCase(m, `antinatural${suf.toLowerCase()}`) },
  { id: 'typo_recondidos', category: 'typo', label: '"recóndidos" → "recónditos"', regex: uRegex('rec[óo]ndid(a|o|as|os)'), replace: (m, suf) => matchCase(m, `recóndit${suf.toLowerCase()}`) },
  { id: 'typo_vaya_valla', category: 'typo', label: '"Vaya, valla" → "Vaya, vaya"', regex: uRegex('vaya,\\s*valla'), replace: (m) => matchCase(m, 'vaya, vaya') },
  { id: 'typo_se_atrevia_caps', category: 'typo', label: '"se Atrevía" → "se atrevía"', regex: /(?<![\p{L}\p{N}])se\s+Atrev[íi]a(?![\p{L}\p{N}])/gu, replace: 'se atrevía' },
  { id: 'typo_y_los_suy', category: 'typo', label: '"y los suy" → "y los suyos"', regex: uRegex('y\\s+los\\s+suy'), replace: 'y los suyos' },
  { id: 'typo_escudo_de_ioni', category: 'typo', label: '"escudo de ioni" → "escudo de iones"', regex: uRegex('escudo\\s+de\\s+ioni'), replace: 'escudo de iones' },
  { id: 'typo_temblor_placas', category: 'typo', label: '"temblor las placas" → "temblar las placas"', regex: uRegex('temblor\\s+las\\s+placas'), replace: 'temblar las placas' },
  { id: 'typo_honda_expansiva', category: 'typo', label: '"honda expansiva" → "onda expansiva"', regex: uRegex('honda(s)?\\s+expansiva(s)?'), replace: (m, s1 = '', s2 = '') => matchCase(m, `onda${s1.toLowerCase()} expansiva${s2.toLowerCase()}`) },
  { id: 'typo_desprovidente', category: 'typo', label: '"desprovidente" → "desprovisto"', regex: uRegex('desprovidente'), replace: (m) => matchCase(m, 'desprovisto') },
  { id: 'typo_deludia', category: 'typo', label: '"deludía" → "delataba"', regex: uRegex('delud[íi]a'), replace: (m) => matchCase(m, 'delataba') },
  { id: 'typo_no_se_plagaria', category: 'typo', label: '"no se plagaría" → "no se plegaría"', regex: uRegex('no\\s+se\\s+plagar[íi]a'), replace: 'no se plegaría' },
  { id: 'typo_carcasa_risas', category: 'typo', label: '"carcasa de risas" → "carcajada de risas"', regex: uRegex('carcasa\\s+de\\s+risas'), replace: 'carcajada de risas' },
  { id: 'typo_no_me_interese', category: 'typo', label: '"No me interese" → "No me interesa"', regex: /(?<![\p{L}\p{N}])No\s+me\s+interese(?![\p{L}\p{N}])/gu, replace: 'No me interesa' },
  { id: 'typo_fraccion_milla', category: 'typo', label: '"fracción de milla de segundo" → "fracción de milésima de segundo"', regex: uRegex('fracci[óo]n\\s+de\\s+milla\\s+de\\s+segundo'), replace: 'fracción de milésima de segundo' },
  { id: 'typo_calculadura', category: 'typo', label: '"calculadura" → "calculadora"', regex: uRegex('calculadura'), replace: (m) => matchCase(m, 'calculadora') },
  { id: 'typo_barrera_con_todos', category: 'typo', label: '"barrera con todos" → "barrerá con todos"', regex: uRegex('barrera\\s+con\\s+todos'), replace: 'barrerá con todos' },
  { id: 'typo_terminen_abrirse', category: 'typo', label: '"terminen de abrirse" → "terminaron de abrirse"', regex: uRegex('puertas\\s+terminen\\s+de\\s+abrirse'), replace: 'puertas terminaron de abrirse' },
  { id: 'typo_las_microfalla', category: 'typo', label: '"las microfalla" → "las microfallas"', regex: uRegex('las\\s+microfalla'), replace: (m) => matchCase(m, 'las microfallas') },
  { id: 'typo_a_veces_olvides', category: 'typo', label: '"A veces olvides" → "A veces olvidas"', regex: uRegex('a\\s+veces\\s+olvides'), replace: (m) => matchCase(m, 'a veces olvidas') },
  { id: 'typo_onda_barrieron', category: 'typo', label: '"Una onda expansiva ... barrieron" → "... barrió"', regex: /((?<![\p{L}\p{N}])Una\s+onda\s+expansiva[^.\n]{0,60})barrieron(?![\p{L}\p{N}])/giu, replace: '$1barrió' },
  { id: 'typo_cantidad_exactas', category: 'typo', label: '"cantidad exactas" → "cantidad exacta"', regex: uRegex('cantidad\\s+exactas'), replace: 'cantidad exacta' },
  { id: 'typo_improvisacion_has', category: 'typo', label: '"improvisación has terminado" → "improvisación ha terminado"', regex: uRegex('improvisaci[óo]n\\s+has\\s+terminado'), replace: 'improvisación ha terminado' },
  { id: 'typo_su_discursos', category: 'typo', label: '"su discursos" → "su discurso"', regex: uRegex('su\\s+discursos'), replace: 'su discurso' },
  { id: 'typo_no_solo_es_obsoleto', category: 'typo', label: '"no solo es obsoleto, Merus" → "no solo es obsoleta, Merus"', regex: uRegex('no\\s+solo\\s+es\\s+obsoleto,\\s*Merus'), replace: (m) => matchCase(m, 'no solo es obsoleta, Merus') },
  { id: 'typo_amparo_moverse', category: 'typo', label: '"amparo de moverse" → "amago de moverse"', regex: uRegex('amparo\\s+de\\s+moverse'), replace: 'amago de moverse' },
  { id: 'typo_parezca_curvarse', category: 'typo', label: '"parezca curvarse" → "parecía curvarse"', regex: uRegex('parezca\\s+curvarse'), replace: 'parecía curvarse' },
  { id: 'typo_compuestas_abiertas', category: 'typo', label: '"compuestas abiertas" → "compuertas abiertas"', regex: uRegex('compuestas\\s+abiertas'), replace: 'compuertas abiertas' },
  { id: 'typo_a_su_alzada', category: 'typo', label: '"a su alzada" → "a su alrededor"', regex: uRegex('a\\s+su\\s+alzada'), replace: 'a su alrededor' },
  { id: 'typo_arriesgandolos_todo', category: 'typo', label: '"arriesgándolos todo" → "arriesgándolo todo"', regex: uRegex('arriesg[áa]ndolos\\s+todo'), replace: 'arriesgándolo todo' },
  { id: 'typo_latidores_cosmicos', category: 'typo', label: '"latidores cósmicos" → "latidos cósmicos"', regex: uRegex('latidores\\s+c[óo]smicos'), replace: 'latidos cósmicos' },
  { id: 'typo_civilizaciones_olvidas', category: 'typo', label: '"civilizaciones olvidas" → "civilizaciones olvidadas"', regex: uRegex('civilizaciones\\s+olvidas'), replace: 'civilizaciones olvidadas' },
  { id: 'typo_espacio_frente', category: 'typo', label: '"espacio-frente" → "espacio frente"', regex: uRegex('espacio-frente'), replace: 'espacio frente' },
  { id: 'typo_espacio_corte', category: 'typo', label: '"espacio-corte" → "espacio-tiempo"', regex: uRegex('espacio-corte'), replace: 'espacio-tiempo' },
  { id: 'typo_espacio_grueso', category: 'typo', label: '"espacio-grueso" → "espacio-tiempo"', regex: uRegex('espacio-grueso'), replace: 'espacio-tiempo' },
  { id: 'typo_lo_elevara', category: 'typo', label: '"lo elevará ligeramente" → "lo elevara ligeramente"', regex: uRegex('lo\\s+elevará\\s+ligeramente'), replace: 'lo elevara ligeramente' },
  { id: 'typo_denso_plomo', category: 'typo', label: '"vuelto denso plomo" → "vuelto de denso plomo"', regex: uRegex('vuelto\\s+denso\\s+plomo'), replace: 'vuelto de denso plomo' },
  { id: 'typo_parajes_purpuras', category: 'typo', label: '"parajes púrpuras" → "placas púrpuras"', regex: uRegex('parajes\\s+p[úu]rpuras'), replace: 'placas púrpuras' },
  { id: 'typo_defendernos_el_paso', category: 'typo', label: '"defendernos el paso" → "cerrarnos el paso"', regex: uRegex('defendernos\\s+el\\s+paso'), replace: 'cerrarnos el paso' },

  // Earlier verified AI spelling / typo / grammar / stray punctuation glitches (must run before la_estancamiento)
  { id: 'typo_estagnacion', category: 'typo', label: '"estagnación" → "estancamiento"', regex: uRegex('estagnaci[óo]n'), replace: (m) => matchCase(m, 'estancamiento') },

  // Gender & number agreement fixes
  { id: 'agree_un_esfera', category: 'typo', label: '"un esfera" → "una esfera"', regex: uRegex('un\\s+esfera'), replace: (m) => matchCase(m, 'una esfera') },
  { id: 'agree_una_baculo', category: 'typo', label: '"una báculo" → "un báculo"', regex: uRegex('una\\s+b[áa]culo'), replace: (m) => matchCase(m, 'un báculo') },
  { id: 'agree_la_estancamiento', category: 'typo', label: '"la estancamiento" → "el estancamiento"', regex: uRegex('la\\s+estancamiento'), replace: (m) => matchCase(m, 'el estancamiento') },
  { id: 'agree_los_facciones', category: 'typo', label: '"los facciones" → "las facciones"', regex: uRegex('los\\s+facciones'), replace: (m) => matchCase(m, 'las facciones') },
  { id: 'agree_los_comisuras', category: 'typo', label: '"los comisuras" → "las comisuras"', regex: uRegex('los\\s+comisuras'), replace: (m) => matchCase(m, 'las comisuras') },
  { id: 'agree_la_ki', category: 'typo', label: '"la ki" → "el ki"', regex: uRegex('la\\s+ki'), replace: (m) => matchCase(m, 'el ki') },
  { id: 'agree_un_chirridos', category: 'typo', label: '"un chirridos metálicos" → "un chirrido metálico"', regex: uRegex('un\\s+chirridos\\s+met[áa]licos'), replace: 'un chirrido metálico' },
  { id: 'agree_sonrisa_cortantes', category: 'typo', label: '"sonrisa cortantes" → "sonrisa cortante"', regex: uRegex('sonrisa\\s+cortantes'), replace: 'sonrisa cortante' },
  { id: 'agree_el_angel_anomala', category: 'typo', label: '"el ángel anómala" → "el ángel anómalo"', regex: uRegex('el\\s+[áa]ngel\\s+an[óo]mala'), replace: (m) => matchCase(m, 'el ángel anómalo') },
  { id: 'agree_celeste_mecidas', category: 'typo', label: '"forrado de azul celeste mecidas" → "mecido"', regex: /(forrado\s+de\s+azul\s+celeste\s+)mecidas(?![\p{L}\p{N}])/giu, replace: '$1mecido' },
  { id: 'agree_posicion_exactas', category: 'typo', label: '"posición exactas" → "posición exacta"', regex: uRegex('posici[óo]n\\s+exactas'), replace: (m) => matchCase(m, 'posición exacta') },
  { id: 'agree_un_estatica', category: 'typo', label: '"un estática" → "una estática"', regex: uRegex('un\\s+est[áa]tica'), replace: (m) => matchCase(m, 'una estática') },
  { id: 'agree_equilibrio_estables', category: 'typo', label: '"equilibrio estables" → "equilibrio estable"', regex: uRegex('equilibrio\\s+estables'), replace: (m) => matchCase(m, 'equilibrio estable') },
  { id: 'agree_silencio_estatica', category: 'typo', label: '"silencio estática" → "silencio estático"', regex: uRegex('silencio\\s+est[áa]tica'), replace: (m) => matchCase(m, 'silencio estático') },
  { id: 'typo_inscribio_zeken', category: 'typo', label: '"—inscribió Zeken" → "—sentenció Zeken"', regex: /(—\s*)inscribi[óo](\s+Zeken)/giu, replace: '$1sentenció$2' },
  { id: 'typo_destabilizacion', category: 'typo', label: '"destabilización" → "desestabilización"', regex: uRegex('destabilizaci[óo]n'), replace: (m) => matchCase(m, 'desestabilización') },
  { id: 'typo_fria_frialdad', category: 'typo', label: '"fría frialdad" → "frialdad"', regex: uRegex('fr[íi]a\\s+frialdad'), replace: (m) => matchCase(m, 'frialdad') },
  { id: 'typo_microgestion_rostros', category: 'typo', label: '"microgestión de los rostros" → "microgesto de los rostros"', regex: uRegex('microgesti[óo]n\\s+de\\s+los\\s+rostros'), replace: 'microgesto de los rostros' },
  { id: 'agree_absoluta_sigilo', category: 'typo', label: '"absoluta sigilo" → "absoluto sigilo"', regex: uRegex('absoluta\\s+sigilo'), replace: (m) => matchCase(m, 'absoluto sigilo') },
  { id: 'agree_su_propia_ki', category: 'typo', label: '"su propia ki" → "su propio ki"', regex: uRegex('su\\s+propia\\s+ki'), replace: (m) => matchCase(m, 'su propio ki') },
  { id: 'ortho_a_el_ki', category: 'typo', label: '"a el ki" → "al ki"', regex: uRegex('a\\s+el\\s+ki'), replace: (m) => matchCase(m, 'al ki') },
  { id: 'agree_inutiles_chatarras', category: 'typo', label: '"Inútiles chatarras" → "Chatarra inútil"', regex: uRegex('in[úu]tiles\\s+chatarras'), replace: (m) => matchCase(m, 'chatarra inútil') },
  { id: 'typo_jueguetes', category: 'typo', label: '"jueguetes" → "juguetes"', regex: uRegex('jueguetes'), replace: (m) => matchCase(m, 'juguetes') },
  { id: 'agree_los_placas', category: 'typo', label: '"los placas" → "las placas"', regex: uRegex('los\\s+placas'), replace: (m) => matchCase(m, 'las placas') },
  { id: 'agree_chirrido_profundos', category: 'typo', label: '"chirrido metálico y profundos" → "profundo"', regex: /(chirrido\s+met[áa]lico\s+y\s+)profundos(?![\p{L}\p{N}])/giu, replace: '$1profundo' },
  { id: 'typo_zeno_samas', category: 'typo', label: '"Zeno-samas" → "Zeno-sama"', regex: uRegex('Zeno-samas'), replace: 'Zeno-sama' },
  { id: 'typo_zeno_space', category: 'typo', label: '"Zeno- sama" → "Zeno-sama"', regex: /\bZeno-\s+sama\b/gi, replace: 'Zeno-sama' },
  { id: 'typo_plataforma_durmiente', category: 'typo', label: '"plataforma de durmiente" → "plataforma de combate"', regex: uRegex('plataforma\\s+de\\s+durmiente'), replace: 'plataforma de combate' },
  { id: 'typo_recuento_biologico', category: 'typo', label: '"recuento biológico" → "sujeto biológico"', regex: uRegex('recuento\\s+biol[óo]gico'), replace: 'sujeto biológico' },
  { id: 'typo_humo_galeon', category: 'typo', label: '"humo en un galeón" → "humo en el vacío"', regex: uRegex('humo\\s+en\\s+un\\s+gale[óo]n(?:\\s+de\\s+alta\\s+mar)?'), replace: 'humo en el vacío' },

  // Earlier verified AI spelling / typo / grammar / stray punctuation glitches
  { id: 'typo_dissonancias', category: 'typo', label: '"dissonancias" → "disonancias"', regex: uRegex('dissonancias'), replace: (m) => matchCase(m, 'disonancias') },
  { id: 'typo_emdash_star', category: 'typo', label: '"—.*" → "—."', regex: /—\.\*/g, replace: '—.' },
  { id: 'typo_des_hacian', category: 'typo', label: '"des hacían" → "deshacían"', regex: uRegex('des\\s+hac[íi]an'), replace: (m) => matchCase(m, 'deshacían') },
  { id: 'typo_recientenle', category: 'typo', label: '"reciéntenle" → "recién"', regex: uRegex('reci[ée]ntenle'), replace: (m) => matchCase(m, 'recién') },
  { id: 'typo_sacvolviendo', category: 'typo', label: '"sacvolviendo" → "sacudiéndose"', regex: uRegex('sacvolviendo'), replace: (m) => matchCase(m, 'sacudiéndose') },
  { id: 'typo_caracterizava', category: 'typo', label: '"caracterizava" → "caracterizaba"', regex: uRegex('caracterizava'), replace: (m) => matchCase(m, 'caracterizaba') },
  { id: 'typo_disminuico', category: 'typo', label: '"disminuico" → "disminuía"', regex: uRegex('disminuico'), replace: (m) => matchCase(m, 'disminuía') },
  { id: 'typo_spontaneamente', category: 'typo', label: '"spontáneamente" → "espontáneamente"', regex: uRegex('spont[áa]neamente'), replace: (m) => matchCase(m, 'espontáneamente') },
  { id: 'typo_inmoverse', category: 'typo', label: '"inmoverse" → "sin moverse"', regex: uRegex('inmoverse'), replace: (m) => matchCase(m, 'sin moverse') },
  { id: 'typo_inuestionable', category: 'typo', label: '"inuestionable" → "incuestionable"', regex: uRegex('inuestionable'), replace: (m) => matchCase(m, 'incuestionable') },
  { id: 'typo_commandadas', category: 'typo', label: '"commandadas" → "comandadas"', regex: uRegex('commandadas'), replace: (m) => matchCase(m, 'comandadas') },
  { id: 'typo_elaben', category: 'typo', label: '"elaben" → "alcen"', regex: uRegex('elaben'), replace: (m) => matchCase(m, 'alcen') },
  { id: 'typo_sinica', category: 'typo', label: '"sínico/a" → "cínico/a"', regex: uRegex('s[íi]nic(a|o|as|os)'), replace: (m, suf) => matchCase(m, `cínic${suf.toLowerCase()}`) },
  { id: 'typo_reflejaniendo', category: 'typo', label: '"reflejaniendo" → "reflejando"', regex: uRegex('reflejaniendo'), replace: (m) => matchCase(m, 'reflejando') },
  { id: 'typo_formidades', category: 'typo', label: '"formidades" → "deformaciones"', regex: uRegex('formidades'), replace: (m) => matchCase(m, 'deformaciones') },
  { id: 'typo_derancar', category: 'typo', label: '"derancar" → "derrocar"', regex: uRegex('derancar'), replace: (m) => matchCase(m, 'derrocar') },
  { id: 'typo_ultimatum', category: 'typo', label: '"ultimatum" → "ultimátum"', regex: uRegex('ultimatum'), replace: (m) => matchCase(m, 'ultimátum') },
  { id: 'typo_modlos', category: 'typo', label: '"modlos" → "modales"', regex: uRegex('modlos'), replace: (m) => matchCase(m, 'modales') },
  { id: 'typo_boplo', category: 'typo', label: '"bopló" → "bufó"', regex: uRegex('bopl[óo]'), replace: (m) => matchCase(m, 'bufó') },
  { id: 'typo_bastedad', category: 'typo', label: '"bastedad" → "vastedad"', regex: uRegex('bastedad'), replace: (m) => matchCase(m, 'vastedad') },
  { id: 'typo_infiltrava', category: 'typo', label: '"infiltrava" → "infiltraba"', regex: uRegex('infiltrava'), replace: (m) => matchCase(m, 'infiltraba') },
  { id: 'typo_tiernicolas', category: 'typo', label: '"tiernícolas" → "terrícolas"', regex: uRegex('tiern[íi]colas'), replace: (m) => matchCase(m, 'terrícolas') },
  { id: 'typo_disminucluia', category: 'typo', label: '"disminucluía" → "disminuía"', regex: uRegex('disminuclu[íi]a'), replace: (m) => matchCase(m, 'disminuía') },
  { id: 'typo_al_rededor', category: 'typo', label: '"al rededor" → "alrededor"', regex: uRegex('al\\s+rededor'), replace: (m) => matchCase(m, 'alrededor') },
  { id: 'typo_se_se', category: 'typo', label: '"se se" → "se"', regex: uRegex('se\\s+se'), replace: (m) => matchCase(m, 'se') },
  { id: 'typo_ninguna_de_deidades', category: 'typo', label: '"Ninguna de deidades" → "Ninguna de las deidades"', regex: uRegex('ninguna\\s+de\\s+deidades'), replace: (m) => matchCase(m, 'ninguna de las deidades') },
  { id: 'typo_hablame', category: 'typo', label: '"Hablame" → "Háblame"', regex: uRegex('hablame'), replace: (m) => matchCase(m, 'háblame') },
  { id: 'typo_sintieraacorralado', category: 'typo', label: '"sintieraacorralado" → "sintiera acorralado"', regex: uRegex('sintieraacorralado'), replace: 'sintiera acorralado' },
  { id: 'typo_cume_evolutivo', category: 'typo', label: '"cume evolutivo" → "clímax evolutivo"', regex: uRegex('cume\\s+evolutivo'), replace: (m) => matchCase(m, 'clímax evolutivo') },
  { id: 'typo_gemirrumbaron', category: 'typo', label: '"gemirrumbaron" → "retumbaron"', regex: uRegex('gemirrumbaron'), replace: (m) => matchCase(m, 'retumbaron') },
  { id: 'typo_atraveces', category: 'typo', label: '"Atraveces" → "Atravesaste"', regex: uRegex('atraveces'), replace: (m) => matchCase(m, 'atravesaste') },
  { id: 'typo_obsacura', category: 'typo', label: '"obsacura" → "oscura"', regex: uRegex('obsacura'), replace: (m) => matchCase(m, 'oscura') },
  { id: 'typo_imminente', category: 'typo', label: '"imminente" → "inminente"', regex: uRegex('imminente'), replace: (m) => matchCase(m, 'inminente') },
  { id: 'typo_adio_dash', category: 'typo', label: '"—adió" → "—añadió"', regex: /—adi[óo](?![\p{L}\p{N}])/giu, replace: '—añadió' },
  { id: 'typo_lo_pisaba_talones', category: 'typo', label: '"lo pisaba los talones" → "le pisaba los talones"', regex: uRegex('lo\\s+pisaba\\s+los\\s+talones'), replace: 'le pisaba los talones' },

  // Verified v3 typos & English leaks
  { id: 'canon_dragon_bank', category: 'canon_mismatch', label: '"Dragon Bank" → "Dragon Ball"', regex: uRegex('Dragon\\s+Bank'), replace: 'Dragon Ball' },
  { id: 'eng_harmlessly', category: 'english_leak', label: '"harmlessly" / "harmlessmente" → "inofensivamente"', regex: uRegex('harmless(?:ly|mente)'), replace: (m) => matchCase(m, 'inofensivamente') },
  { id: 'eng_dustedaba', category: 'english_leak', label: '"se dustedaba" → "se sacudía"', regex: uRegex('se\\s+dustedaba'), replace: (m) => matchCase(m, 'se sacudía') },
  { id: 'eng_could', category: 'english_leak', label: '"could" → "podía"', regex: uRegex('could'), replace: (m) => matchCase(m, 'podía') },
  { id: 'eng_bypassaba', category: 'english_leak', label: '"bypassaba" → "esquivaba"', regex: uRegex('bypassaba'), replace: (m) => matchCase(m, 'esquivaba') },
  { id: 'typo_camampar', category: 'typo', label: '"camampar" → "acampar"', regex: uRegex('camampar'), replace: (m) => matchCase(m, 'acampar') },
  { id: 'typo_innumerros', category: 'typo', label: '"innumerros" → "innumerables"', regex: uRegex('innumerros'), replace: (m) => matchCase(m, 'innumerables') },
  { id: 'typo_bramaro', category: 'typo', label: '"bramaró" → "bramó"', regex: uRegex('bramar[óo]'), replace: (m) => matchCase(m, 'bramó') },
  { id: 'typo_destructificador', category: 'typo', label: '"destructificador" → "destructor"', regex: uRegex('destructificador(es)?'), replace: (m, s = '') => matchCase(m, `destructor${s.toLowerCase()}`) },
  { id: 'typo_sacrietar', category: 'typo', label: '"sacrietar" → "agrietar"', regex: uRegex('sacrietar'), replace: (m) => matchCase(m, 'agrietar') },
  { id: 'typo_sobre_allembrante', category: 'typo', label: '"sobre allembrante" → "sobre todo"', regex: uRegex('sobre\\s+allembrante'), replace: (m) => matchCase(m, 'sobre todo') },
  { id: 'typo_terminuras', category: 'typo', label: '"terminuras" → "terminaciones"', regex: uRegex('terminuras'), replace: (m) => matchCase(m, 'terminaciones') },
  { id: 'typo_resurpresion', category: 'typo', label: '"resurpresión" → "resurrección"', regex: uRegex('resurpresi[óo]n'), replace: (m) => matchCase(m, 'resurrección') },
  { id: 'typo_resurcesion', category: 'typo', label: '"resurcesión" → "resurrección"', regex: uRegex('resurcesi[óo]n'), replace: (m) => matchCase(m, 'resurrección') },
  { id: 'typo_se_havia', category: 'typo', label: '"se havia" → "se había"', regex: uRegex('se\\s+havia'), replace: (m) => matchCase(m, 'se había') },
  { id: 'typo_forma_agujas', category: 'typo', label: '"formaAgujas" → "forma de agujas"', regex: /formaAgujas/g, replace: 'forma de agujas' },
  { id: 'typo_immaculados', category: 'typo', label: '"immaculado(s)" → "inmaculado(s)"', regex: uRegex('immaculad(o|os|a|as)'), replace: (m, s) => matchCase(m, `inmaculad${s.toLowerCase()}`) },
  { id: 'typo_quirurjicamente', category: 'typo', label: '"quirúrjicamente" → "quirúrgicamente"', regex: uRegex('quir[úu]rjicamente'), replace: (m) => matchCase(m, 'quirúrgicamente') },
  { id: 'typo_subjugados', category: 'typo', label: '"subjugado(s)" → "subyugado(s)"', regex: uRegex('subjugad(o|os|a|as)'), replace: (m, s) => matchCase(m, `subyugad${s.toLowerCase()}`) },
  { id: 'typo_subjugacion', category: 'typo', label: '"subjugación" → "subyugación"', regex: uRegex('subjugaci[óo]n'), replace: (m) => matchCase(m, 'subyugación') },
  { id: 'typo_obsaciana', category: 'typo', label: '"obsaciana" → "obsidiana"', regex: uRegex('obsaciana'), replace: (m) => matchCase(m, 'obsidiana') },
  { id: 'typo_defectuso', category: 'typo', label: '"defectuso" → "defectuoso"', regex: uRegex('defectus(o|os|a|as)'), replace: (m, s) => matchCase(m, `defectuos${s.toLowerCase()}`) },
  { id: 'typo_dissonante', category: 'typo', label: '"dissonante(s)" → "disonante(s)"', regex: uRegex('dissonante(s)?'), replace: (m, s = '') => matchCase(m, `disonante${s.toLowerCase()}`) },
  { id: 'typo_setencientos', category: 'typo', label: '"setencientos" → "setecientos"', regex: uRegex('setencientos'), replace: (m) => matchCase(m, 'setecientos') },
  { id: 'typo_setemas', category: 'typo', label: '"setemas" → "setenta"', regex: uRegex('setemas'), replace: (m) => matchCase(m, 'setenta') },
  { id: 'typo_galacias', category: 'typo', label: '"galacias" → "galaxias"', regex: uRegex('galacias'), replace: (m) => matchCase(m, 'galaxias') },
  { id: 'typo_momiento', category: 'typo', label: '"momiento" → "momento"', regex: uRegex('momiento'), replace: (m) => matchCase(m, 'momento') },
  { id: 'typo_desesparado', category: 'typo', label: '"desesparado" → "desesperado"', regex: uRegex('desesparad(o|os|a|as)'), replace: (m, s) => matchCase(m, `desesperad${s.toLowerCase()}`) },
  { id: 'typo_confirmue', category: 'typo', label: '"confirmué" → "confirmé"', regex: uRegex('confirmu[ée]'), replace: (m) => matchCase(m, 'confirmé') },
  { id: 'typo_crujijo', category: 'typo', label: '"crujijó" → "crujió"', regex: uRegex('crujij[óo]'), replace: (m) => matchCase(m, 'crujió') },
  { id: 'typo_introducemos', category: 'typo', label: '"introducemos" → "introducimos"', regex: uRegex('introducemos'), replace: (m) => matchCase(m, 'introducimos') },
  { id: 'typo_dimensionalfracturara', category: 'typo', label: '"dimensionalfracturara" → "dimensional fracturara"', regex: /dimensionalfracturara/gi, replace: 'dimensional fracturara' },
  { id: 'typo_habiacostado', category: 'typo', label: '"habíacostado" → "había costado"', regex: /hab[íi]acostado/gi, replace: 'había costado' },
];

export interface AppliedReplacement {
  ruleId: string;
  category: TextReplacementRule['category'];
  label: string;
  count: number;
}

export function applyTextReplacementRulesOnly(
  input: string,
): { text: string; changes: AppliedReplacement[]; totalReplacements: number } {
  let text = input;
  const changes: AppliedReplacement[] = [];
  let totalReplacements = 0;

  for (const rule of AUTO_TEXT_REPLACEMENTS) {
    const flags = rule.regex.flags.includes('g') ? rule.regex.flags : `${rule.regex.flags}g`;
    const re = new RegExp(rule.regex.source, flags);
    let count = 0;
    text = text.replace(re, (...args) => {
      count += 1;
      if (typeof rule.replace === 'function') {
        return rule.replace(args[0] as string, ...(args.slice(1, -2) as string[]));
      }
      return rule.replace.replace(/\$(\d+)/g, (_m, idx) => String(args[Number(idx)] ?? ''));
    });
    if (count > 0) {
      changes.push({ ruleId: rule.id, category: rule.category, label: rule.label, count });
      totalReplacements += count;
    }
  }

  return { text, changes, totalReplacements };
}

export function applyDeterministicTextFixes(
  rawText: string,
  prevContent?: string,
): { text: string; changes: AppliedReplacement[]; totalReplacements: number; sanitizerFixes: string[] } {
  const sanitized = sanitizeChapterProse(rawText, prevContent);
  const replaced = applyTextReplacementRulesOnly(sanitized.text);
  return {
    text: replaced.text,
    changes: replaced.changes,
    totalReplacements: replaced.totalReplacements,
    sanitizerFixes: sanitized.fixes,
  };
}

const DUPLICATE_RESOLUTION_PATTERNS: Array<{
  key: string;
  label: string;
  regex: RegExp;
  excludeRegex?: RegExp;
}> = [
  {
    key: 'moro_death',
    label: 'Moro derrotado/desintegrado',
    regex: /\bmoro\b[^.\n]{0,80}\b(?:se\s+desintegr\w*|desintegrado|se\s+desvanec\w*|hecho\s+polvo|destruido|pulverizado|eliminado|acab[óo]\s+con\s+moro|remat\w*|muri[óo]|muert[oa]|rastro\s+de\s+ceniz\w*)/i,
    excludeRegex: /\bno\s+solo\s+destruir\b/i,
  },
  {
    key: 'cellmax_death',
    label: 'Cell Max destruido',
    regex: /\bcell\s*max\b[^.\n]{0,80}\b(?:se\s+desintegr\w*|desintegrado|destruido|pulverizado|atravesado|eliminado|acab[óo]\s+con|remat\w*|estall[óo]|muri[óo]|muert[oa])/i,
  },
  {
    key: 'jiren_elim',
    label: 'Jiren eliminado',
    regex: /\bjiren\b[^.\n]{0,80}\b(?:eliminad\w*|cay[óo]\s+fuera|expulsad\w*|fuera\s+del\s+ring|fuera\s+de\s+la\s+plataforma|derrotad\w*)/i,
  },
  {
    key: 'elec_death',
    label: 'Elec eliminado',
    regex: /\belec\b[^.\n]{0,80}\b(?:desintegr\w*|desvaneci\w*|ejecut\w*|dispar[óo]|mat[óo]|muri[óo]|pulveriz\w*|elimin\w*)/i,
  },
  {
    key: 'staff_break',
    label: 'Báculo de Daishinkan partido',
    regex: /\bb[áa]culo\b[^.\n]{0,70}\b(?:parti[óo]|quebr[óo]|rompi[óo]|hecho\s+pedaz\w*|en\s+dos\s+mitades)\b/i,
    excludeRegex: /\b(?:amenazaba\s+con\s+partir|restaurad[oa]\s+superficialmente|ya\s+fracturad[oa])\b/i,
  },
  {
    key: 'zeno_surrender',
    label: 'Rendición de Zeno-sama',
    regex: /\bzeno(?:-sama)?\b[^.\n]{0,80}\b(?:se\s+rindi[óo]|se\s+arrodill\w*|cedi[óo]\s+el\s+trono|acept[óo]\s+la\s+derrota|rendici[óo]n)/i,
  },
];

function extractForbiddenCustomTerms(canonRules: string): string[] {
  if (!canonRules.trim()) return [];
  const terms: string[] = [];
  const re = /NUNCA\s+"([^"]{3,40})"/gi;
  let match: RegExpExecArray | null;
  while ((match = re.exec(canonRules)) !== null) {
    terms.push(match[1].trim());
  }
  return [...new Set(terms)];
}

export function findForeignTokens(text: string): string[] {
  const hits: string[] = [];
  const seen = new Set<string>();
  const matches = text.matchAll(new RegExp(`[\\p{L}\\p{N}]*(?:${FOREIGN_SCRIPT_REGEX.source})[\\p{L}\\p{N}]*`, 'gu'));
  for (const m of matches) {
    const token = m[0].trim();
    if (!token || seen.has(token)) continue;
    seen.add(token);
    hits.push(token);
    if (hits.length >= 10) break;
  }
  return hits;
}

export function auditNovelChapters(
  chapters: ChapterLike[],
  defaultWordGoal: number,
  canonRules = '',
  storyPrompt = '',
  explicitMaxGoal?: number,
): AuditReport {
  const sorted = [...chapters].sort((a, b) => a.order - b.order);
  const issues: AuditIssue[] = [];
  const byType: Record<AuditIssueType, number> = {
    foreign_script: 0,
    english_leak: 0,
    meta_leak: 0,
    verbatim_overlap: 0,
    truncated_start: 0,
    arc_regression: 0,
    canon_mismatch: 0,
    duplicate_resolution: 0,
    typo: 0,
    word_drift: 0,
  };

  const fullCorpus = `${storyPrompt}\n${canonRules}\n${sorted.slice(0, 5).map((c) => c.content.slice(0, 1500)).join('\n')}`;
  const isDragonBall = DRAGON_BALL_TRIGGER_REGEX.test(fullCorpus);
  const customForbidden = extractForbiddenCustomTerms(canonRules).filter(
    (t) =>
      ![
        'naleoko',
        'merulus',
        'andrómeda 18',
        'andromeda 18',
        'gran sacerdotisa',
        'conde verde',
        'namekiano temporal',
        'rizz',
        'iks',
      ].includes(t.toLowerCase()),
  );

  let highestArcSeen = 0;
  let highestArcChapter = 0;
  const resolutionHistory = new Map<string, number[]>();

  const pushIssue = (issue: Omit<AuditIssue, 'id'>) => {
    byType[issue.type] += 1;
    issues.push({
      ...issue,
      id: `${issue.chapterId}_${issue.type}_${issues.length}`,
    });
  };

  for (let i = 0; i < sorted.length; i++) {
    const chap = sorted[i];
    const chNum = i + 1;
    const text = (chap.content || '').trim();
    const wc = text ? countWords(text) : 0;
    const goal = chap.wordGoal || defaultWordGoal;

    // 1. Arc ordering regression (check both actPhase and title)
    const arcMatch = `${chap.actPhase || ''} ${chap.title || ''}`.match(/arco\s*(\d+)/i);
    if (arcMatch) {
      const arcNum = Number(arcMatch[1]);
      if (Number.isFinite(arcNum)) {
        if (arcNum < highestArcSeen) {
          pushIssue({
            chapterId: chap.id,
            chapterNumber: chNum,
            chapterTitle: chap.title,
            type: 'arc_regression',
            severity: 'critical',
            autoFixable: false,
            label: `Salto de arco hacia atrás (Arco ${highestArcSeen} → Arco ${arcNum})`,
            detail: `El Cap. ${highestArcChapter} ya estaba en el Arco ${highestArcSeen}, pero este capítulo regresa al Arco ${arcNum}.`,
            snippet: chap.actPhase || '',
          });
        } else if (arcNum > highestArcSeen) {
          highestArcSeen = arcNum;
          highestArcChapter = chNum;
        }
      }
    }

    if (!text) continue;

    // 2. Foreign script leaks (Cyrillic, CJK, Hangul, Arabic, Greek, Hebrew)
    const foreignTokens = findForeignTokens(text);
    if (foreignTokens.length > 0) {
      pushIssue({
        chapterId: chap.id,
        chapterNumber: chNum,
        chapterTitle: chap.title,
        type: 'foreign_script',
        severity: 'critical',
        autoFixable: false,
        label: `Caracteres extranjeros detectados (${foreignTokens.length})`,
        detail: `Se infiltraron palabras con alfabeto no latino: ${foreignTokens.slice(0, 6).join(', ')}.`,
        snippet: foreignTokens.slice(0, 6).join(' · '),
      });
    }

    // 3. English phrase leaks
    const engMatches = [...new Set((text.match(ENGLISH_LEAK_REGEX) || []).map((m) => m.trim()))];
    if (engMatches.length > 0) {
      pushIssue({
        chapterId: chap.id,
        chapterNumber: chNum,
        chapterTitle: chap.title,
        type: 'english_leak',
        severity: 'warning',
        autoFixable: false,
        label: `Frases en inglés sin traducir (${engMatches.length})`,
        detail: `Detectado: ${engMatches.slice(0, 5).map((m) => `"${m}"`).join(', ')}.`,
        snippet: engMatches.slice(0, 5).join(' · '),
      });
    }

    // 4. Meta notes & duplicate * * * separators
    const rawParas = text.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
    const metaHit =
      text.match(INLINE_META_REGEX)?.[0] ||
      rawParas.find((p) => META_LINE_REGEXES.some((re) => re.test(p)));
    const hasDupSep = /\*\s*\*\s*\*\s*\n+\s*\*\s*\*\s*\*/.test(text);
    if (metaHit || hasDupSep) {
      pushIssue({
        chapterId: chap.id,
        chapterNumber: chNum,
        chapterTitle: chap.title,
        type: 'meta_leak',
        severity: metaHit ? 'critical' : 'warning',
        autoFixable: true,
        label: metaHit ? 'Nota editorial filtrada en el texto' : 'Separadores * * * duplicados',
        detail: metaHit
          ? 'La IA dejó una nota o encabezado dentro del capítulo. Se puede limpiar automáticamente.'
          : 'Hay separadores de escena repetidos seguidos. Se puede limpiar automáticamente.',
        snippet: (metaHit || '* * * / * * *').slice(0, 140),
      });
    }

    // 5. Truncated / broken opening sentence OR broken paragraph right after * * *
    const candidateStarts: string[] = [];
    const firstNonSep = rawParas.find((p) => !/^(?:\*\s*){3,}$/.test(p)) ?? '';
    if (firstNonSep) candidateStarts.push(firstNonSep);
    for (let pi = 1; pi < rawParas.length; pi++) {
      if (/^(?:\*\s*){3,}$/.test(rawParas[pi - 1]) && !/^(?:\*\s*){3,}$/.test(rawParas[pi])) {
        candidateStarts.push(rawParas[pi]);
      }
    }
    const brokenPara = candidateStarts.find((p) => {
      if (!/^[a-záéíóúüñ]/.test(p)) return false;
      const fw = (p.match(/^[a-záéíóúüñ]+/i)?.[0] || '').toLowerCase();
      if (/^(y|o|e|u|a|el|la|los|las|un|una|en|de|si|sí|con|sin|por|para|al|del|era|fue|iba|hay)$/.test(fw)) {
        return false;
      }
      if (fw === 'no') return /^no se limit[óo]/i.test(p);
      return fw.length >= 2;
    });
    if (brokenPara) {
      pushIssue({
        chapterId: chap.id,
        chapterNumber: chNum,
        chapterTitle: chap.title,
        type: 'truncated_start',
        severity: 'critical',
        autoFixable: false,
        label: 'Párrafo cortado o iniciado en minúscula',
        detail: 'Un inicio de capítulo o escena parece cortado a mitad de palabra u oración. Conviene corregirlo con IA.',
        snippet: brokenPara.slice(0, 110),
      });
    }

    // 6. Verbatim overlap with previous chapter
    if (i > 0 && sorted[i - 1].content.trim()) {
      const overlap = stripLeadingOverlap(text, sorted[i - 1].content);
      if (overlap.removedCount > 0) {
        pushIssue({
          chapterId: chap.id,
          chapterNumber: chNum,
          chapterTitle: chap.title,
          type: 'verbatim_overlap',
          severity: 'warning',
          autoFixable: true,
          label: `Inicio repetido del Cap. ${chNum - 1}`,
          detail: `${overlap.removedCount} párrafo(s) de apertura copian el cierre del capítulo anterior. Se puede limpiar automáticamente.`,
          snippet: overlap.matchedSnippet,
        });
      }
    }

    // 7. Canon / lore mismatches
    if (isDragonBall) {
      for (const rule of KNOWN_DB_CANON_CHECKS) {
        const m = text.match(rule.regex);
        if (m && !(rule.excludeRegex && rule.excludeRegex.test(m[0]))) {
          pushIssue({
            chapterId: chap.id,
            chapterNumber: chNum,
            chapterTitle: chap.title,
            type: 'canon_mismatch',
            severity: 'warning',
            autoFixable: Boolean(rule.autoFixable),
            label: rule.label,
            detail: rule.detail,
            snippet: m[0].slice(0, 120),
          });
        }
      }
    }
    // 7a. New Watashi wa Tenshi Bible prohibition checks (spoiler guards, Mio ban Cap 16+, Broly dead Cap 10+)
    const isWatashiBible = /zeken|sexto\s+[áa]rbol\s+del\s+glind|watashi\s+wa\s+tenshi/i.test(fullCorpus);
    if (isWatashiBible) {
      if (chNum >= 16) {
        const mioHit = text.match(/\b(?:Mio|mi\s+novia|cabello\s+rosa\s+pastel|horquilla\s+de\s+sakura)\b/i);
        if (mioHit) {
          pushIssue({
            chapterId: chap.id,
            chapterNumber: chNum,
            chapterTitle: chap.title,
            type: 'canon_mismatch',
            severity: 'critical',
            autoFixable: false,
            label: `Prohibición Cap. 16+: mención a "${mioHit[0]}"`,
            detail: 'Según la biblia nueva, desde el Cap. 16 está prohibido mencionar a Mio, su cabello, su muerte o Japón.',
            snippet: mioHit[0],
          });
        }
      }
      if (chNum < 675) {
        const obsHit = text.match(/\b(?:universo\s+observable|multiverso\s+observable|barrera\s+c[óo]smica|frontera\s+final)\b/i);
        if (obsHit) {
          pushIssue({
            chapterId: chap.id,
            chapterNumber: chNum,
            chapterTitle: chap.title,
            type: 'canon_mismatch',
            severity: 'critical',
            autoFixable: false,
            label: `Spoiler anticipado antes del Cap. 675: "${obsHit[0]}"`,
            detail: 'La teoría del multiverso observable y su frontera solo se descubre en el Cap. 675.',
            snippet: obsHit[0],
          });
        }
      }
      if (chNum < 741) {
        const scaleHit = text.match(/\b(?:megaversos?|archiversos?|gigaversos?|teraversos?|petaversos?|macroversos?|outversos?|omniversos?|diosversos?)\b/i);
        if (scaleHit) {
          pushIssue({
            chapterId: chap.id,
            chapterNumber: chNum,
            chapterTitle: chap.title,
            type: 'canon_mismatch',
            severity: 'critical',
            autoFixable: false,
            label: `Escala cósmica anticipada antes del Cap. 741: "${scaleHit[0]}"`,
            detail: 'Los términos megaverso, archiverso, outverso, omniverso o diosverso solo se usan desde el Cap. 741.',
            snippet: scaleHit[0],
          });
        }
      }
      const forbiddenPhrase = text.match(/\b(?:soy\s+un\s+monstruo|soy\s+una\s+anomal[íi]a\s+defectuosa|soy\s+un\s+error|broly\s+vive|broly\s+entrena\s+con\s+goku|broly\s+lleg[óo]\s+a\s+la\s+tierra)\b/i);
      if (forbiddenPhrase) {
        pushIssue({
          chapterId: chap.id,
          chapterNumber: chNum,
          chapterTitle: chap.title,
          type: 'canon_mismatch',
          severity: 'warning',
          autoFixable: false,
          label: `Frase prohibida por la biblia: "${forbiddenPhrase[0]}"`,
          detail: 'Zeken es un ángel real completo (no un monstruo) y Broly murió definitivamente en Vampa (Cap. 10).',
          snippet: forbiddenPhrase[0],
        });
      }
    }

    for (const term of customForbidden) {
      const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const m = text.match(new RegExp(`\\b${escaped}\\b`, 'i'));
      if (m) {
        pushIssue({
          chapterId: chap.id,
          chapterNumber: chNum,
          chapterTitle: chap.title,
          type: 'canon_mismatch',
          severity: 'warning',
          autoFixable: false,
          label: `Término prohibido por glosario: "${term}"`,
          detail: 'Aparece un término marcado como prohibido en tus reglas de canon.',
          snippet: m[0],
        });
      }
    }

    // 7b. Deterministic typo / foreign token auto-fixable detections
    for (const rule of AUTO_TEXT_REPLACEMENTS) {
      if (rule.category !== 'typo') continue;
      const flags = rule.regex.flags.replace('g', '');
      const m = text.match(new RegExp(rule.regex.source, flags));
      if (m) {
        pushIssue({
          chapterId: chap.id,
          chapterNumber: chNum,
          chapterTitle: chap.title,
          type: 'typo',
          severity: 'warning',
          autoFixable: true,
          label: `Errata: ${rule.label}`,
          detail: 'Se puede corregir automáticamente sin gastar llamadas de IA.',
          snippet: m[0],
        });
      }
    }

    // 8. Duplicate major event / villain defeat across chapters
    for (const pattern of DUPLICATE_RESOLUTION_PATTERNS) {
      const m = text.match(pattern.regex);
      if (m && !(pattern.excludeRegex && pattern.excludeRegex.test(m[0]))) {
        const prevChapters = resolutionHistory.get(pattern.key) ?? [];
        if (prevChapters.length > 0 && chNum - prevChapters[0] <= 70) {
          pushIssue({
            chapterId: chap.id,
            chapterNumber: chNum,
            chapterTitle: chap.title,
            type: 'duplicate_resolution',
            severity: 'warning',
            autoFixable: false,
            label: `Posible evento repetido: ${pattern.label}`,
            detail: `También se detectó en el Cap. ${prevChapters.join(', ')}. Verifica que no sea una muerte o clímax duplicado.`,
            snippet: m[0].slice(0, 120),
          });
        }
        resolutionHistory.set(pattern.key, [...prevChapters, chNum]);
      }
    }

    // 9. Word-count range check (skip imported/reviewed chapters so finished PDF drafts don't clutter warnings)
    if (goal >= 100 && chap.status !== 'revisado') {
      const { max: maxAllowed } = getWordRange(goal, explicitMaxGoal);
      if (wc < goal) {
        const missing = goal - wc;
        pushIssue({
          chapterId: chap.id,
          chapterNumber: chNum,
          chapterTitle: chap.title,
          type: 'word_drift',
          severity: 'warning',
          autoFixable: false,
          label: `Bajo el mínimo obligatorio (-${missing} pal.)`,
          detail: `Tiene ${wc.toLocaleString('es-ES')} pal. y el mínimo obligatorio es ${goal.toLocaleString('es-ES')} (máx. ${maxAllowed.toLocaleString('es-ES')}).`,
          snippet: `${wc} / ${goal}–${maxAllowed} palabras`,
        });
      } else if (wc > maxAllowed) {
        const extra = wc - maxAllowed;
        pushIssue({
          chapterId: chap.id,
          chapterNumber: chNum,
          chapterTitle: chap.title,
          type: 'word_drift',
          severity: 'warning',
          autoFixable: false,
          label: `Supera el máximo permitido (+${extra} pal.)`,
          detail: `Tiene ${wc.toLocaleString('es-ES')} pal. y el máximo permitido es ${maxAllowed.toLocaleString('es-ES')}.`,
          snippet: `${wc} / ${goal}–${maxAllowed} palabras`,
        });
      }
    }
  }

  const chapterMap = new Map<string, AuditChapterSummary>();
  for (const issue of issues) {
    const existing = chapterMap.get(issue.chapterId);
    if (existing) {
      existing.issues.push(issue);
    } else {
      chapterMap.set(issue.chapterId, {
        chapterId: issue.chapterId,
        chapterNumber: issue.chapterNumber,
        chapterTitle: issue.chapterTitle,
        issues: [issue],
      });
    }
  }

  const criticalCount = issues.filter((i) => i.severity === 'critical').length;
  const warningCount = issues.filter((i) => i.severity === 'warning').length;
  const autoFixableCount = issues.filter((i) => i.autoFixable).length;

  return {
    totalChapters: sorted.length,
    auditedChapters: sorted.filter((c) => countWords(c.content) > 0).length,
    totalIssues: issues.length,
    criticalCount,
    warningCount,
    autoFixableCount,
    byType,
    issues,
    affectedChapters: [...chapterMap.values()].sort((a, b) => a.chapterNumber - b.chapterNumber),
  };
}

// =====================================================================
// Markdown Manuscript Upload / Repair / Rebuild Helpers
// =====================================================================

export interface ParsedMarkdownChapter {
  index: number;
  number: number;
  heading: string; // Full heading line e.g. "### 1. Arco 1 · Cap. 1 · ..."
  title: string; // Clean title without leading "### N."
  metaLine: string; // Optional "*POV: ... · Palabras: ...*"
  content: string; // Pure prose content
  trailingDivider: string; // Preserved "---" or blank separator
  fixedLocally?: boolean;
  repairedByAi?: boolean;
  localFixCount?: number;
}

export interface ParsedMarkdownManuscript {
  prefix: string;
  chapters: ParsedMarkdownChapter[];
  suffix: string;
}

export function parseMarkdownManuscript(rawMarkdown: string): ParsedMarkdownManuscript {
  const normalized = rawMarkdown.replace(/\r\n/g, '\n');

  // Primary format: BunkoTaller export ("### 1. Arco 1 · Cap. 1 · Título")
  let headingRegex = /^###\s+(\d+)\.\s+(.+)$/gm;
  let matches = [...normalized.matchAll(headingRegex)];

  // Fallback format: "## Capítulo 1: Título" or "## Cap. 1 ..."
  if (matches.length === 0) {
    headingRegex = /^#{1,4}\s+(?:Cap[ií]tulo|Cap\.?)\s*(\d+)\s*[:·.\-—]?\s*(.*)$/gim;
    matches = [...normalized.matchAll(headingRegex)];
  }

  if (matches.length === 0) {
    return { prefix: normalized, chapters: [], suffix: '' };
  }

  const prefix = normalized.slice(0, matches[0].index!);
  const chapters: ParsedMarkdownChapter[] = [];

  for (let i = 0; i < matches.length; i++) {
    const m = matches[i];
    const start = m.index! + m[0].length;
    const end = i + 1 < matches.length ? matches[i + 1].index! : normalized.length;
    const rawBlock = normalized.slice(start, end);

    let trailingDivider = '';
    let blockBody = rawBlock.replace(/^\n+/, '');
    const divMatch = blockBody.match(/\n+---\s*\n*$/);
    if (divMatch) {
      trailingDivider = '\n\n---\n\n';
      blockBody = blockBody.slice(0, divMatch.index!);
    } else if (i + 1 < matches.length) {
      trailingDivider = '\n\n';
    }

    let metaLine = '';
    const metaMatch = blockBody.match(/^(\*POV:[^\n]*\*)\n*/);
    if (metaMatch) {
      metaLine = metaMatch[1].trim();
      blockBody = blockBody.slice(metaMatch[0].length);
    }

    const num = Number(m[1]) || i + 1;
    const title = (m[2] || `Capítulo ${num}`).trim();

    chapters.push({
      index: i,
      number: num,
      heading: m[0].trim(),
      title,
      metaLine,
      content: blockBody.trim(),
      trailingDivider,
    });
  }

  return { prefix, chapters, suffix: '' };
}

export function rebuildMarkdownManuscript(manuscript: ParsedMarkdownManuscript): string {
  if (manuscript.chapters.length === 0) {
    return manuscript.prefix + manuscript.suffix;
  }

  const rebuilt = manuscript.chapters
    .map((ch) => {
      const parts: string[] = [ch.heading];
      if (ch.metaLine) parts.push(ch.metaLine);
      if (ch.content.trim()) parts.push(ch.content.trim());
      return parts.join('\n\n') + (ch.trailingDivider || '\n\n---\n\n');
    })
    .join('');

  return `${manuscript.prefix}${rebuilt}${manuscript.suffix}`.trimEnd() + '\n';
}

export interface ContinuityRepairTask {
  chapterNumber: number;
  chapterTitle: string;
  category: 'duplication' | 'timeline' | 'canon' | 'language' | 'truncated';
  label: string;
  instruction: string;
  autoSelected: boolean;
}

export function buildContinuityRepairTasks(
  chapters: ParsedMarkdownChapter[],
): ContinuityRepairTask[] {
  const tasks: ContinuityRepairTask[] = [];
  const push = (t: ContinuityRepairTask) => {
    // Avoid duplicating exact same label on same chapter
    if (tasks.some((x) => x.chapterNumber === t.chapterNumber && x.label === t.label)) return;
    tasks.push(t);
  };

  const hasText = (n: number, re: RegExp) => {
    const ch = chapters.find((c) => c.number === n);
    return ch ? re.test(ch.content) : false;
  };
  const getTitle = (n: number) => chapters.find((c) => c.number === n)?.title ?? `Capítulo ${n}`;

  // 1. Check any remaining foreign script, English leak, broken start, or non-auto-fixed canon issues
  for (let i = 0; i < chapters.length; i++) {
    const ch = chapters[i];
    const foreign = findForeignTokens(ch.content);
    if (foreign.length > 0) {
      push({
        chapterNumber: ch.number,
        chapterTitle: ch.title,
        category: 'language',
        label: `Idioma extranjero restante (${foreign.slice(0, 3).join(', ')})`,
        instruction: `Sustituye exactamente cualquier palabra en alfabeto no latino (${foreign.join(', ')}) por su equivalente natural en español neutro sin alterar el resto del capítulo ni cambiar su extensión.`,
        autoSelected: true,
      });
    }
    const eng = [...new Set((ch.content.match(ENGLISH_LEAK_REGEX) || []).map((m) => m.trim()))];
    if (eng.length > 0) {
      push({
        chapterNumber: ch.number,
        chapterTitle: ch.title,
        category: 'language',
        label: `Inglés restante (${eng.slice(0, 3).join(', ')})`,
        instruction: `Traduce al español natural las palabras o expresiones en inglés detectadas (${eng.join(', ')}) sin modificar ninguna otra escena ni la extensión del capítulo.`,
        autoSelected: true,
      });
    }
    const firstNonSep = ch.content.split(/\n{2,}/).map((p) => p.trim()).find((p) => p && !/^(?:\*\s*){3,}$/.test(p)) ?? '';
    if (firstNonSep && /^[a-záéíóúüñ]/.test(firstNonSep)) {
      push({
        chapterNumber: ch.number,
        chapterTitle: ch.title,
        category: 'truncated',
        label: 'Inicio de capítulo cortado en minúscula',
        instruction: 'Reconstruye limpiamente únicamente la primera oración del capítulo para que empiece correctamente en mayúscula y con sentido completo. Mantén intacto el resto del texto.',
        autoSelected: true,
      });
    }
  }

  // 1b. Cap 1 vs Cap 2: Zeken's birth replayed twice
  if (hasText(1, /Abri[óo]\s+los\s+ojos\s+por\s+primera\s+vez/i) && hasText(2, /A[ñn]o\s+736/i) && hasText(2, /[Áá]rbol\s+del\s+Glind/i)) {
    push({
      chapterNumber: 2,
      chapterTitle: getTitle(2),
      category: 'duplication',
      label: 'Nacimiento en el Árbol del Glind repetido (ya ocurrió en Cap. 1)',
      instruction:
        'En el Cap. 1 Zeken ya nació y abrió los ojos por primera vez. Reescribe el arranque de este Cap. 2 para que continúe directamente después del despertar del Cap. 1 (sin volver a repetir su eclosión ni su primer contacto con Shin y Kibito).',
      autoSelected: true,
    });
  }

  // Detect whether this manuscript follows the new Claude Bible (Broly & Paragus dead in Cap. 10, no stasis)
  const isNewClaudeBible =
    hasText(10, /su\s+muerte\s+fue\s+definitiva|broly\s+hab[íi]a\s+muerto/i) ||
    hasText(1, /Mio|toldo\s+azul/i);

  // 2. Broly & Paragus (legacy draft only: new Bible resolves both in Cap. 10 definitively)
  if (!isNewClaudeBible && hasText(9, /Vampa/i) && hasText(10, /Broly/i) && hasText(10, /Paragus/i)) {
    if (
      hasText(9, /(?:broly|paragus|ambos|rastro\s+en\s+vampa)[^.\n]{0,80}(?:desvaneci|borr|hechos?\s+polvo|cenizas?|eliminad)/i) &&
      !hasText(9, /rastro\s+en\s+vampa\s+hab[íi]a\s+quedado\s+fijado/i)
    ) {
      push({
        chapterNumber: 9,
        chapterTitle: getTitle(9),
        category: 'duplication',
        label: 'Vampa / Broly y Paragus resuelto antes del Cap. 10',
        instruction:
          'En el Cap. 10 ocurre la batalla y neutralización definitiva de Broly y Paragus en Vampa. Ajusta el cierre de este Cap. 9 para que Zeken apenas localice su rastro/presencia en Vampa y se prepare para el choque del Cap. 10, SIN haberlos eliminado ni desvanecido todavía.',
        autoSelected: true,
      });
    }
  }

  // 2b. Unmarked ~44-year time jump (legacy draft only)
  if (!isNewClaudeBible && hasText(10, /Vampa/i) && hasText(11, /Zamasu|dos\s+Zeno/i) && !hasText(11, /(?:cuatro\s+d[ée]cadas|cuarenta\s+y\s+cuatro\s+a[ñn]os|A[ñn]o\s+7[78]\d|a[ñn]os\s+despu[ée]s|d[ée]cadas\s+despu[ée]s)/i)) {
    push({
      chapterNumber: 11,
      chapterTitle: getTitle(11),
      category: 'timeline',
      label: 'Salto temporal sin explicar (Año 736 → era de Zamasu/Torneo)',
      instruction:
        'Los Caps. 1–10 ocurren en torno al Año 736, pero este Cap. 11 ya sitúa la acción décadas después con Zamasu y los dos Zeno-sama. Añade al inicio una transición clara de cuántos años pasaron (aprox. Año 779–780) y qué hizo Zeken en las sombras durante ese lapso, incluyendo que Broly sigue bajo contención estable en su santuario.',
      autoSelected: true,
    });
  }

  // 3. Black Freezer premature mention (Cap 13 before Cap 42 reveal — legacy draft only)
  if (!isNewClaudeBible && hasText(13, /Black Freezer/i) && hasText(42, /Black Freezer/i)) {
    push({
      chapterNumber: 13,
      chapterTitle: getTitle(13),
      category: 'timeline',
      label: 'Black Freezer mencionado antes de su estreno (Cap. 42)',
      instruction:
        'En este Cap. 13 Freezer aún no debe exhibir públicamente la transformación "Black Freezer", que se revela en el Planeta Cereal (Cap. 42). Cambia esa referencia para indicar que aún era un potencial latente / forma en gestación que Zeken intuía para el futuro.',
      autoSelected: true,
    });
  }

  // 3b. Broly disappearing thread (legacy draft only; in new Bible Broly dies definitively in Cap. 10)
  if (!isNewClaudeBible && hasText(10, /Broly/i) && !chapters.some((c) => c.number >= 21 && /\bBroly\b/i.test(c.content))) {
    push({
      chapterNumber: 20,
      chapterTitle: getTitle(20),
      category: 'timeline',
      label: 'Hilo perdido: Broly desaparece sin explicación tras Cap. 20',
      instruction:
        'Broly no vuelve a aparecer en los últimos 100 capítulos. Añade un párrafo breve pero claro en este Cap. 20 explicando la razón exacta de su destino (p. ej., queda resguardado en estasis consciente o custodiando un sector aislado del santuario de Zeken hasta que sea seguro liberarlo) para que no desaparezca de la nada.',
      autoSelected: true,
    });
  }

  // 3c. Freezer's 3rd wish never paid off (Cap 22)
  if (hasText(22, /tercer\s+deseo/i) && !chapters.some((c) => c.number >= 23 && /tercer\s+deseo/i.test(c.content))) {
    push({
      chapterNumber: 22,
      chapterTitle: getTitle(22),
      category: 'timeline',
      label: 'Hilo perdido: 3.er deseo de Freezer sin explicación ni uso',
      instruction:
        'El tercer deseo reservado para Freezer en el Cap. 22 jamás se vuelve a mencionar. Deja claro en este capítulo en qué consiste exactamente (o cómo queda vinculado a una orden de emergencia/seguro de Zeken que se salda más adelante) para que no quede colgado en el aire.',
      autoSelected: true,
    });
  }

  // 4. Merus premature appearance (Cap 23 & Cap 25 before rescue in Arco 3)
  if (
    hasText(
      23,
      /\bMerus\b[^.\n]{0,60}(?:dijo|respondi[óo]|murmur[óo]|entr[óo]|se\s+inclin[óo]|camin[óo]|permanec[íi]a\s+junto|a\s+su\s+lado|cruz[óo]\s+los\s+brazos|emergiendo)|(?:advirti[óo]|dijo|respondi[óo]|murmur[óo]|exclam[óo])\s+Merus\b/i,
    ) &&
    hasText(31, /\bMerus\b/i)
  ) {
    push({
      chapterNumber: 23,
      chapterTitle: getTitle(23),
      category: 'timeline',
      label: 'Merus aparece junto a Zeken antes de ser rescatado',
      instruction:
        'Merus todavía NO ha sido rescatado ni aliado de Zeken en el Cap. 23 (eso ocurre en la saga de Moro, Cap. 30–31). Reemplaza la escena presencial de Merus en el santuario por una observación a distancia de Zeken analizando datos de la Patrulla Galáctica o un intercambio con Whis/Freezer, sin romper el resto del capítulo.',
      autoSelected: true,
    });
  }
  if (hasText(25, /\bMerus\b/i) && hasText(31, /\bMerus\b/i)) {
    push({
      chapterNumber: 25,
      chapterTitle: getTitle(25),
      category: 'timeline',
      label: 'Merus ya actúa como aliado en el Cap. 25 antes de Moro',
      instruction:
        'En el Cap. 25 Moro apenas escapa; Merus aún no está rescatado en el dominio de Zeken. Ajusta los diálogos donde Merus habla al lado de Zeken para que sea Zeken (o un reporte de la Patrulla Galáctica / Freezer) quien vigile a Moro, dejando a Merus dentro de la Patrulla Galáctica hasta su rescate en Cap. 31.',
      autoSelected: true,
    });
  }

  // 5. Moro killed early (Cap 31 before fusion in Cap 34)
  if (
    hasText(
      31,
      /\bMoro\b[^.\n]{0,90}(?:se\s+desintegr|hecho\s+ceniz|convertido\s+en\s+ceniz|eliminado\s+de\s+una\s+vez)|eliminaci[óo]n\s+de\s+Moro\b/i,
    ) &&
    hasText(34, /\bMoro\b/i)
  ) {
    push({
      chapterNumber: 31,
      chapterTitle: getTitle(31),
      category: 'duplication',
      label: 'Moro parece morir en el Cap. 31 antes de su derrota final (Cap. 34)',
      instruction:
        'Moro sigue vivo y se fusiona con la Tierra en el Cap. 33–34. Ajusta las frases de este Cap. 31 donde Moro es eliminado o se desintegra en cenizas para que quede gravemente herido, acorralado y huya / sea arrastrado fuera de combate mientras Zeken rescata a Merus.',
      autoSelected: true,
    });
  }

  // 6. Merus repeating disintegration (Cap 33 & 34)
  if (
    hasText(33, /\bMerus\b/i) &&
    hasText(34, /\bMerus\b[^.\n]{0,90}(?:volvi[óo]\s+a\s+disip|evapor\w*|se\s+desvanec\w*\s+en\s+polvo|motas\s+de\s+luz)/i) &&
    !hasText(34, /estabiliz\w*[^.\n]{0,60}merus|merus[^.\n]{0,60}estabiliz\w*/i)
  ) {
    push({
      chapterNumber: 34,
      chapterTitle: getTitle(34),
      category: 'duplication',
      label: 'Merus vuelve a evaporarse en el Cap. 34 tras ser salvado',
      instruction:
        'Merus ya fue estabilizado/rescatado por Zeken antes de este momento. Cambia el pasaje donde Merus vuelve a disiparse en motas de luz para que aparezca debilitado pero estabilizado por el aura anómala de Zeken, listo para despertar en el Cap. 35.',
      autoSelected: true,
    });
  }

  // 7. Elec killed multiple times (Cap 42, 43, 44)
  if (hasText(42, /ca[íi]da definitiva de Elec/i) && hasText(44, /\bElec\b/i)) {
    push({
      chapterNumber: 42,
      chapterTitle: getTitle(42),
      category: 'duplication',
      label: 'Menciona "caída definitiva de Elec" antes de su muerte en Cap. 44',
      instruction:
        'Elec todavía intenta huir y es ejecutado definitivamente en el Cap. 44. Cambia "la caída definitiva de Elec" por "la derrota y huida desesperada de Elec" (sin alterar la revelación de Black Freezer).',
      autoSelected: true,
    });
  }
  if (
    hasText(
      43,
      /(?:\bElec\b|l[íi]der\s+de\s+los\s+Heeters)[^.\n]{0,90}(?:desvanec\w*|ejecut\w*|sellando\s+su\s+destino|muri[óo]|cenizas?)|sellando\s+de\s+manera\s+definitiva\s+el\s+tr[áa]gico\s+destino\s+del\s+l[íi]der\s+de\s+los\s+Heeters/i,
    ) &&
    !hasText(43, /nave\s+de\s+emergencia|escapar\s+con\s+vida|huida\s+desesperada/i) &&
    hasText(44, /\bElec\b/i)
  ) {
    push({
      chapterNumber: 43,
      chapterTitle: getTitle(43),
      category: 'duplication',
      label: 'Elec parece morir al final del Cap. 43 antes del Cap. 44',
      instruction:
        'El Cap. 44 contiene la ejecución final de Elec. Ajusta el cierre de este Cap. 43 para que Zeken destruya el escondite o hiera gravemente al líder de los Heeters dejándolo huir desesperadamente hacia su nave (sin matarlo aún).',
      autoSelected: true,
    });
  }
  if (
    hasText(44, /muerte\s+de\s+Elec\s+sella\s+de\s+forma\s+definitiva|cenizas\s+incandescentes/i) &&
    hasText(44, /La\s+nave\s+de\s+Elec\s+qued[óo]\s+atrapada/i)
  ) {
    push({
      chapterNumber: 44,
      chapterTitle: getTitle(44),
      category: 'duplication',
      label: 'Elec muere y luego vuelve a huir dentro del mismo Cap. 44',
      instruction:
        'En este Cap. 44 primero se narra la ejecución de Elec en cenizas y después reaparece huyendo en su nave. Unifica el capítulo para que su persecución y muerte ocurran UNA sola vez al final del capítulo.',
      autoSelected: true,
    });
  }

  // 8. Cell Max destroyed twice (Cap 53 vs Cap 54)
  if (
    hasText(
      53,
      /Cell\s*Max[^.\n]{0,100}(?:desintegr\w*|pulveriz\w*|destruido\s+por\s+completo|dej[óo]\s+de\s+existir|sin\s+vida|cenizas\s+moleculares)|destrucci[óo]n\s+de\s+Cell\s*Max/i,
    ) &&
    !hasText(53, /segu[íi]a\s+con\s+vida|a[úu]n\s+con\s+vida/i) &&
    hasText(54, /Cell\s*Max/i)
  ) {
    push({
      chapterNumber: 53,
      chapterTitle: getTitle(53),
      category: 'duplication',
      label: 'Cell Max parece destruido en Cap. 53 antes del remate en Cap. 54',
      instruction:
        'En el Cap. 54 Cell Max vuelve a rugir desde el cráter para recibir el golpe definitivo de Gohan Beast. Ajusta el final del Cap. 53 para que Cell Max caiga al cráter humeante y gravemente dañado (no destruido ni reducido a cenizas aún), manteniendo la tensión hacia el Cap. 54.',
      autoSelected: true,
    });
  }

  // 8b. Premature assault on Palacio del Todo (Cap 60 vs Cap 72–74)
  if (hasText(60, /Palacio\s+del\s+Todo/i) && hasText(65, /escaneo\s+anual|archivo/i) && hasText(74, /Daishinkan/i)) {
    push({
      chapterNumber: 60,
      chapterTitle: getTitle(60),
      category: 'timeline',
      label: 'Asalto prematuro al Palacio del Todo (antes de Caps. 61–74)',
      instruction:
        'En los Caps. 61–66 la historia vuelve a archivos y consejos previos antes del asalto real en los Caps. 67–74. Ajusta este Cap. 60 para que sea una incursión de reconocimiento/advertencia ante los límites del Palacio del Todo (NO la invasión ni choque definitivo contra Daishinkan).',
      autoSelected: true,
    });
  }

  // 8c. Androide 18 appears out of nowhere (Cap 67) & Androide 17 missing
  if (hasText(67, /Androide\s*18/i) && !chapters.some((c) => c.number < 67 && /Androide\s*18/i.test(c.content))) {
    push({
      chapterNumber: 67,
      chapterTitle: getTitle(67),
      category: 'timeline',
      label: 'Androide 18 aparece sin contexto (y falta destino de Androide 17)',
      instruction:
        'Androide 18 entra aquí comandando la vanguardia imperial sin haber tenido arco previo, y Androide 17 jamás se menciona. Añade un par de líneas explicando por qué ella aceptó coordinar ese destacamento (p. ej., reclutada bajo garantías para proteger a su familia y la Tierra) y dónde permanece Androide 17 (protegiendo su isla o en reserva).',
      autoSelected: true,
    });
  }

  // 8d. Payoff/closing fate for Broly during Arco 7 reorganization (legacy draft only)
  if (!isNewClaudeBible && hasText(87, /banquete|victoria/i) && hasText(10, /Broly/i) && !hasText(87, /Broly/i)) {
    push({
      chapterNumber: 87,
      chapterTitle: getTitle(87),
      category: 'timeline',
      label: 'Cierre pendiente de Broly (y estado de aliados)',
      instruction:
        'En el banquete de reorganización tras vencer a Zeno-sama, añade un cierre breve y natural explicando qué pasa con Broly (despertado y resguardado en un planeta santuario en paz o en reserva voluntaria) y cómo siguen los demás aliados (p. ej. Androide 17 y 18), para que ningún personaje quede desaparecido.',
      autoSelected: true,
    });
  }

  // 8e. Cap 108 replays fighting the two Zeno-sama 29 chapters after they surrendered (Cap 79)!
  if (hasText(79, /Zeno-sama/i) && hasText(108, /batalla\s+definitiva\s+contra\s+los\s+dos\s+Zeno-sama|[úu]ltimo\s+basti[óo]n\s+de\s+resistencia/i)) {
    push({
      chapterNumber: 108,
      chapterTitle: getTitle(108),
      category: 'duplication',
      label: 'Cap. 108 repite el combate contra los dos Zeno-sama (ya rendidos en Cap. 79)',
      instruction:
        'Los dos Zeno-sama ya se rindieron y reconocieron el nuevo orden en el Cap. 79. Reescribe las referencias de este Cap. 108 para que Zeken y sus aliados enfrenten el último bastión del multiverso exterior/Caelum tras la niebla (NO volver a pelear ni conquistar el trono de los Zeno-sama).',
      autoSelected: true,
    });
  }

  // 9. Mirrored finale ceremonies (Arco 7 Caps. 81–87 vs Arco 9 Caps. 109–116)
  const mirrorPairs: Array<{ a: number; b: number; trigger: RegExp; alreadyFixed: RegExp; label: string; instruction: string }> = [
    {
      a: 109,
      b: 81,
      trigger: /(?:construcci[óo]n|levantar|alzar)\s+(?:el\s+palacio\s+dorado|la\s+arquitectura\s+definitiva)|fundaci[óo]n\s+de\s+los\s+mundos/i,
      alreadyFixed: /expansi[óo]n\s+definitiva|blindaje\s+y\s+consagraci[óo]n|remodelaci[óo]n/i,
      label: 'Palacio Dorado se construye por segunda vez (ya hecho en Cap. 81)',
      instruction:
        'El Palacio Dorado ya fue levantado en el Cap. 81. Reescribe las referencias de "creación/construcción desde cero" en este Cap. 109 para que trate sobre la EXPANSIÓN, blindaje y consagración definitiva del Palacio Dorado tras la guerra contra Caelum en el Arco 8.',
    },
    {
      a: 110,
      b: 82,
      trigger: /armon[íi]a\s+de\s+los\s+dieciocho|harmoniz|red\s+dorada/i,
      alreadyFixed: /segunda\s+calibraci[óo]n|nuevas?\s+fronteras?\s+exteriores?/i,
      label: 'Armonización de los dieciocho repetida (ya hecha en Cap. 82)',
      instruction:
        'Los dieciocho universos ya fueron armonizados en el Cap. 82. Transforma este Cap. 110 en la integración de las nuevas fronteras exteriores conquistadas en el Arco 8 a la red ya existente, evitando repetir la primera sincronización.',
    },
    {
      a: 111,
      b: 83,
      trigger: /pilar\s+de\s+la\s+creaci[óo]n|nombramiento\s+de\s+goku/i,
      alreadyFixed: /confirmaci[óo]n\s+y\s+prueba\s+definitiva|ya\s+en\s+funciones/i,
      label: 'Nombramiento del pilar de la Creación repetido (ya hecho en Cap. 83)',
      instruction:
        'Goku ya recibió el rol de Pilar de la Creación en el Cap. 83. Transforma este Cap. 111 en la confirmación / ceremonia pública y prueba de maestría de Goku ya en funciones como Pilar de la Creación, evitando repetirlo como si fuera la primera vez.',
    },
    {
      a: 112,
      b: 84,
      trigger: /pilar\s+de\s+la\s+destrucci[óo]n|nombramiento\s+de\s+vegeta/i,
      alreadyFixed: /ratificaci[óo]n|ya\s+en\s+funciones|bajo\s+la\s+nueva\s+era/i,
      label: 'Nombramiento del pilar de la Destrucción repetido (ya hecho en Cap. 84)',
      instruction:
        'Vegeta ya asumió el rol de Pilar de la Destrucción en el Cap. 84. Transforma este Cap. 112 en la ratificación definitiva y demostración práctica de Vegeta ejerciendo ese mandato bajo la nueva era, evitando repetir el nombramiento inicial.',
    },
    {
      a: 113,
      b: 85,
      trigger: /brazo\s+ejecutor|Freezer/i,
      alreadyFixed: /jurisdicci[óo]n\s+exterior|borde\s+del\s+multiverso/i,
      label: 'Presentación de Freezer como brazo ejecutor repetida (ya hecha en Cap. 85)',
      instruction:
        'Freezer ya fue nombrado brazo ejecutor en el Cap. 85. Haz que este Cap. 113 muestre su nueva jurisdicción exterior y resultados concretos tras las batallas del Arco 8 (incluyendo recordar brevemente el estado final de su 3.er deseo del Cap. 22), sin repetir el nombramiento.',
    },
    {
      a: 114,
      b: 86,
      trigger: /romper\s+los\s+sellos\s+que\s+te\s+reten[íi]an|liberaci[óo]n\s+de\s+merus|mandato\s+absoluto\s+programado/i,
      alreadyFixed: /emancipaci[óo]n\s+previa\s+(?:en|del)\s+cap|ya\s+hab[íi]a\s+quedado\s+libre\s+de\s+la\s+ley|consagraci[óo]n\s+de\s+su\s+liderazgo/i,
      label: 'Liberación de Merus repetida (ya hecha en Cap. 86)',
      instruction:
        'Merus ya quedó libre de la ley de neutralidad en el Cap. 86. Ajusta este Cap. 114 para que muestre su nueva vida y liderazgo plenamente consagrado tras la batalla del Arco 8, recordando brevemente su emancipación previa en lugar de volver a liberarlo.',
    },
    {
      a: 116,
      b: 87,
      trigger: /banquete\s+de\s+la\s+victoria|banquetes\s+descomunales/i,
      alreadyFixed: /conmemoraci[óo]n\s+del\s+nuevo\s+ciclo|segundo\s+encuentro|aniversario/i,
      label: 'Banquete de la victoria repetido (ya celebrado en Cap. 87)',
      instruction:
        'Ya se celebró el gran banquete de victoria en el Cap. 87. Reenfoca este Cap. 116 como una conmemoración tranquila de cierre del Arco 8 / despedida previa a abrir la grieta final, mencionando brevemente al resto de aliados (Broly, Androide 17/18, Merus) para que ningún personaje quede desaparecido.',
    },
  ];
  for (const mp of mirrorPairs) {
    if (
      chapters.some((c) => c.number === mp.a) &&
      chapters.some((c) => c.number === mp.b) &&
      hasText(mp.a, mp.trigger) &&
      !hasText(mp.a, mp.alreadyFixed)
    ) {
      push({
        chapterNumber: mp.a,
        chapterTitle: getTitle(mp.a),
        category: 'duplication',
        label: mp.label,
        instruction: mp.instruction,
        autoSelected: true,
      });
    }
  }

  return tasks.sort((a, b) => a.chapterNumber - b.chapterNumber);
}

