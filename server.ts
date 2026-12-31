import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI } from '@google/genai';
import {
  CANON_JSON_END,
  CANON_JSON_START,
  applyDeterministicTextFixes,
  buildArcGuard,
  extractCanonTrailer,
  findForeignTokens,
  getWordRange,
  parseArcRangesFromStory,
  resolveAuthoritativeActPhase,
  sanitizeChapterProse,
  type ArcRange,
} from './src/lib/continuity.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';
const MODEL_POOL = ['gemini-3.5-flash-lite', 'gemini-helium'] as const;

interface ModelCooldown {
  until: number;
  quotaType: 'daily' | 'minute';
  retryAfterSeconds: number;
}

const modelCooldowns = new Map<string, ModelCooldown>();

interface DailyUsageTracker {
  dayKey: string;
  totalCalls: number;
  successfulCalls: number;
  callsByModel: Record<string, number>;
  calibratedDailyLimitByModel: Record<string, number>;
  lastModelUsed: string | null;
  lastErrorAt: number | null;
}

const DEFAULT_ESTIMATED_DAILY_LIMIT_PER_MODEL = 50;

function getUtcDayKey(): string {
  return new Date().toISOString().slice(0, 10);
}

const usageTracker: DailyUsageTracker = {
  dayKey: getUtcDayKey(),
  totalCalls: 0,
  successfulCalls: 0,
  callsByModel: {},
  calibratedDailyLimitByModel: {},
  lastModelUsed: null,
  lastErrorAt: null,
};

function syncUsageDay(): void {
  const today = getUtcDayKey();
  if (usageTracker.dayKey !== today) {
    usageTracker.dayKey = today;
    usageTracker.totalCalls = 0;
    usageTracker.successfulCalls = 0;
    usageTracker.callsByModel = {};
    usageTracker.lastErrorAt = null;
  }
}

function getAiQuotaStatus() {
  syncUsageDay();
  const now = Date.now();
  const models = MODEL_POOL.map((m) => {
    const cd = modelCooldowns.get(m);
    const activeCd = cd && cd.until > now ? cd : null;
    if (cd && cd.until <= now) {
      modelCooldowns.delete(m);
    }
    const callsToday = usageTracker.callsByModel[m] ?? 0;
    const estLimit =
      usageTracker.calibratedDailyLimitByModel[m] ?? DEFAULT_ESTIMATED_DAILY_LIMIT_PER_MODEL;
    const remainingEst = activeCd?.quotaType === 'daily' ? 0 : Math.max(0, estLimit - callsToday);
    return {
      model: m,
      status: activeCd ? ('cooldown' as const) : ('ready' as const),
      quotaType: activeCd ? activeCd.quotaType : null,
      retryAfterSeconds: activeCd ? Math.max(1, Math.ceil((activeCd.until - now) / 1000)) : 0,
      callsToday,
      estimatedDailyLimit: estLimit,
      estimatedRemainingCalls: remainingEst,
      calibrated: Boolean(usageTracker.calibratedDailyLimitByModel[m]),
    };
  });

  const anyReady = models.some((m) => m.status === 'ready');
  const blockedModels = models.filter((m) => m.status === 'cooldown');
  const soonestRetrySeconds = anyReady
    ? 0
    : blockedModels.length > 0
      ? Math.min(...blockedModels.map((m) => m.retryAfterSeconds))
      : 0;
  const worstQuotaType: 'daily' | 'minute' | null = anyReady
    ? null
    : blockedModels.some((m) => m.quotaType === 'minute')
      ? 'minute'
      : blockedModels.length > 0
        ? 'daily'
        : null;

  const estimatedRemainingCalls = models.reduce((sum, m) => sum + m.estimatedRemainingCalls, 0);
  // Rough realistic average: ~1.6 API calls per 2,500–3,000 word chapter (1 write + occasional expand/trim)
  const estimatedChaptersRemaining = anyReady ? Math.floor(estimatedRemainingCalls / 1.6) : 0;

  return {
    aiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
    dayKey: usageTracker.dayKey,
    totalCallsToday: usageTracker.totalCalls,
    successfulCallsToday: usageTracker.successfulCalls,
    lastModelUsed: usageTracker.lastModelUsed,
    allBlocked: !anyReady,
    soonestRetrySeconds,
    quotaType: worstQuotaType,
    estimatedRemainingCalls,
    estimatedChaptersRemaining,
    anyCalibrated: models.some((m) => m.calibrated),
    models,
  };
}

function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).filter(Boolean).length;
}

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

function safeText(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

function getAiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || !apiKey.trim()) {
    return null;
  }
  return new GoogleGenAI({
    apiKey: apiKey.trim(),
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function getInteractionText(interaction: unknown): string {
  if (!interaction || typeof interaction !== 'object') return '';
  const record = interaction as {
    output_text?: unknown;
    outputs?: Array<{ type?: string; text?: string }>;
  };
  if (typeof record.output_text === 'string' && record.output_text.trim()) {
    return record.output_text.trim();
  }
  if (Array.isArray(record.outputs)) {
    const joined = record.outputs
      .filter((item) => item && typeof item.text === 'string')
      .map((item) => item.text as string)
      .join('\n')
      .trim();
    if (joined) return joined;
  }
  return '';
}

function parseRetrySeconds(rawMsg: string): { seconds: number; hasExplicit: boolean } {
  // Matches e.g. "retry in 7h26m47s", "retry in 12m5s", "retry in 45s", "retry after 30.5s"
  const compound = rawMsg.match(/retry\s*(?:in|after)\s*(?:(\d+)h)?(?:(\d+)m)?(?:(\d+(?:\.\d+)?)s)?/i);
  if (compound && (compound[1] || compound[2] || compound[3])) {
    const h = Number(compound[1] || 0);
    const m = Number(compound[2] || 0);
    const s = Number(compound[3] || 0);
    const total = Math.ceil(h * 3600 + m * 60 + s);
    if (total > 0) return { seconds: total, hasExplicit: true };
  }
  const simpleSec = rawMsg.match(/retry\s*(?:in|after)?\s*(\d+(?:\.\d+)?)\s*s\b/i);
  if (simpleSec) {
    return { seconds: Math.ceil(Number(simpleSec[1])) + 2, hasExplicit: true };
  }
  return { seconds: 25, hasExplicit: false };
}

function formatDurationEs(seconds: number): string {
  if (seconds >= 3600) {
    const h = Math.floor(seconds / 3600);
    const m = Math.ceil((seconds % 3600) / 60);
    return m > 0 ? `${h} h ${m} min` : `${h} h`;
  }
  if (seconds >= 60) {
    const m = Math.ceil(seconds / 60);
    return `${m} min`;
  }
  return `${Math.max(1, seconds)} s`;
}

function sanitizeErrorSnippet(rawMsg: string): string {
  return rawMsg
    .replace(/AIza[0-9A-Za-z\-_]+/g, '[redacted]')
    .replace(/Bearer\s+[0-9A-Za-z\-_.]+/gi, 'Bearer [redacted]')
    .slice(0, 240);
}

function extractUpstreamError(err: unknown): {
  status: number;
  message: string;
  retryAfterSeconds?: number;
  quotaType?: 'daily' | 'minute';
} {
  const raw = err as { status?: number; statusCode?: number; message?: string };
  const statusCandidate = Number(raw?.status ?? raw?.statusCode ?? 0);
  const rawMsg = typeof raw?.message === 'string' ? raw.message : 'Error inesperado al generar contenido.';

  if (statusCandidate === 429 || /quota|rate.?limit|resource.?exhausted|429/i.test(rawMsg)) {
    const { seconds, hasExplicit } = parseRetrySeconds(rawMsg);
    const isDaily = /per\s*day|daily|rpd/i.test(rawMsg) || seconds >= 300;
    const retryAfterSeconds = isDaily ? seconds : Math.max(10, Math.min(120, hasExplicit ? seconds : 25));
    const humanWait = formatDurationEs(retryAfterSeconds);

    return {
      status: 429,
      quotaType: isDaily ? 'daily' : 'minute',
      retryAfterSeconds,
      message: isDaily
        ? `Se alcanzó el límite diario gratuito de los modelos de IA. Podrás reintentar en ~${humanWait} o ampliar el nivel de tu clave API.`
        : `Se alcanzó temporalmente el límite por minuto de solicitudes de IA. Reintento automático sugerido en ${humanWait}.`,
    };
  }
  if (statusCandidate === 403 || /permission|forbidden|api.?key|403/i.test(rawMsg)) {
    return {
      status: 403,
      message: 'El servicio de IA no tiene permisos válidos en el servidor. Verifica la configuración del entorno.',
    };
  }
  if (statusCandidate === 400 || /invalid|bad request/i.test(rawMsg)) {
    return {
      status: 400,
      message: `La solicitud de generación fue rechazada: ${sanitizeErrorSnippet(rawMsg)}`,
    };
  }
  return {
    status: 500,
    message: `No se pudo completar la generación: ${sanitizeErrorSnippet(rawMsg)}`,
  };
}

function sendUpstreamError(res: Response, err: unknown): void {
  const parsed = extractUpstreamError(err);
  const body: Record<string, unknown> = { error: parsed.message };
  if (parsed.retryAfterSeconds !== undefined) body.retryAfterSeconds = parsed.retryAfterSeconds;
  if (parsed.quotaType) body.quotaType = parsed.quotaType;
  res.status(parsed.status).json(body);
}

interface InteractionRequestParams {
  input: string;
  system_instruction?: string;
  generation_config?: Record<string, unknown>;
  response_format?: Record<string, unknown>;
}

function buildSoonestCooldownError(now: number): (Error & { status?: number }) | null {
  const activeCooldowns = [...modelCooldowns.entries()]
    .filter(([, cd]) => cd.until > now)
    .sort((a, b) => a[1].until - b[1].until);
  if (activeCooldowns.length === 0) return null;

  const [soonestModel, soonest] = activeCooldowns[0];
  const remainingSec = Math.max(1, Math.ceil((soonest.until - now) / 1000));
  const humanWait = formatDurationEs(remainingSec);
  const err = new Error(
    soonest.quotaType === 'daily'
      ? `Rate limit exceeded (per day) on all models. Soonest (${soonestModel}) retry in ${remainingSec}s (${humanWait}).`
      : `Rate limit exceeded on ${soonestModel}. Please retry in ${remainingSec}s.`,
  ) as Error & { status?: number };
  err.status = 429;
  return err;
}

async function createInteractionWithFallback(
  ai: GoogleGenAI,
  params: InteractionRequestParams,
): Promise<{ interaction: unknown; modelUsed: string }> {
  const now = Date.now();
  const available: string[] = [];
  for (const m of MODEL_POOL) {
    const cd = modelCooldowns.get(m);
    if (!cd || now >= cd.until) {
      if (cd && now >= cd.until) modelCooldowns.delete(m);
      available.push(m);
    }
  }

  // If every model is in cooldown, return the soonest-recovering cooldown error immediately
  if (available.length === 0) {
    const soonestErr = buildSoonestCooldownError(now);
    if (soonestErr) throw soonestErr;
  }

  let lastError: unknown;
  for (const model of available) {
    syncUsageDay();
    try {
      const interaction = await ai.interactions.create({
        ...params,
        model,
        store: false,
      } as Parameters<GoogleGenAI['interactions']['create']>[0]);
      usageTracker.totalCalls += 1;
      usageTracker.successfulCalls += 1;
      usageTracker.callsByModel[model] = (usageTracker.callsByModel[model] ?? 0) + 1;
      usageTracker.lastModelUsed = model;
      return { interaction, modelUsed: model };
    } catch (err) {
      const raw = err as { status?: number; statusCode?: number; message?: string };
      const statusCandidate = Number(raw?.status ?? raw?.statusCode ?? 0);
      const rawMsg = typeof raw?.message === 'string' ? raw.message : String(err);
      const is429 = statusCandidate === 429 || /quota|rate.?limit|resource.?exhausted|429/i.test(rawMsg);

      usageTracker.lastErrorAt = Date.now();
      console.error(`[AI] ${model} failed (${statusCandidate || 'err'}): ${sanitizeErrorSnippet(rawMsg)}`);

      if (is429) {
        const { seconds } = parseRetrySeconds(rawMsg);
        const isDaily = /per\s*day|daily|rpd/i.test(rawMsg) || seconds >= 300;
        const cooldownSec = isDaily ? seconds : Math.max(15, Math.min(120, seconds));
        modelCooldowns.set(model, {
          until: Date.now() + cooldownSec * 1000,
          quotaType: isDaily ? 'daily' : 'minute',
          retryAfterSeconds: cooldownSec,
        });
        if (isDaily) {
          // Auto-calibrate real daily limit for this model when a daily 429 hits
          const observedCalls = usageTracker.callsByModel[model] ?? 0;
          if (observedCalls > 0) {
            usageTracker.calibratedDailyLimitByModel[model] = observedCalls;
          }
        }
        lastError = err;
        continue;
      }

      throw err;
    }
  }

  // Crucial: return the soonest-recovering model cooldown rather than lastError,
  // so a daily limit on a fallback model doesn't mask a short per-minute wait on the primary model.
  const soonestAfterLoop = buildSoonestCooldownError(Date.now());
  if (soonestAfterLoop) throw soonestAfterLoop;

  throw lastError;
}

interface OutlineChapterDTO {
  actPhase: string;
  title: string;
  sceneGoal: string;
  conflict: string;
  cliffhanger: string;
  povName: string;
}

function sanitizeOutlineChapters(
  raw: unknown,
  startChapter: number,
  maxCount: number,
  arcRanges: ArcRange[] = [],
  minArcNumber = 1,
): OutlineChapterDTO[] {
  if (!Array.isArray(raw)) return [];
  let runningMinArc = Math.max(1, minArcNumber);
  return raw
    .slice(0, maxCount)
    .map((item, idx) => {
      const obj = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
      const num = startChapter + idx;
      const rawAct = safeText(obj.actPhase, 120);
      const actPhase = resolveAuthoritativeActPhase(arcRanges, num, rawAct, runningMinArc);
      const arcMatch = actPhase.match(/arco\s*(\d+)/i);
      if (arcMatch) {
        const parsedArc = Number(arcMatch[1]);
        if (Number.isFinite(parsedArc) && parsedArc > runningMinArc) {
          runningMinArc = parsedArc;
        }
      }
      return {
        actPhase: actPhase.slice(0, 120),
        title: safeText(obj.title, 200) || `Capítulo ${num}`,
        sceneGoal: safeText(obj.sceneGoal, 1200),
        conflict: safeText(obj.conflict, 1200),
        cliffhanger: safeText(obj.cliffhanger, 1200),
        povName: safeText(obj.povName, 120),
      };
    })
    .filter((ch) => ch.title.length > 0);
}

const OUTLINE_SCHEMA = {
  type: 'object',
  properties: {
    chapters: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          actPhase: {
            type: 'string',
            description: 'Arco y número de fase, por ejemplo: Arco 1 · Cap. 5',
          },
          title: {
            type: 'string',
            description: 'Título evocador y conciso del capítulo en español.',
          },
          sceneGoal: {
            type: 'string',
            description: 'Objetivo concreto de escena y avance de la trama en este capítulo.',
          },
          conflict: {
            type: 'string',
            description: 'Choque, pelea, humillación, demostración de poder o dilema central.',
          },
          cliffhanger: {
            type: 'string',
            description: 'Cierre o gancho narrativo que enlaza directamente con el siguiente capítulo.',
          },
          povName: {
            type: 'string',
            description: 'Nombre del personaje con el punto de vista principal.',
          },
        },
        required: ['actPhase', 'title', 'sceneGoal', 'conflict', 'cliffhanger', 'povName'],
      },
    },
  },
  required: ['chapters'],
};

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '5mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, aiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()) });
  });

  app.get('/api/ai/status', (_req: Request, res: Response) => {
    res.json(getAiQuotaStatus());
  });

  app.post('/api/ai/outline', async (req: Request, res: Response) => {
    const ai = getAiClient();
    if (!ai) {
      res.status(500).json({
        error: 'La variable GEMINI_API_KEY no está configurada en el servidor.',
      });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const storyPrompt = safeText(body.storyPrompt, 100000);
    if (!storyPrompt) {
      res.status(400).json({ error: 'Describe primero la historia antes de generar el plan de capítulos.' });
      return;
    }

    const totalChapters = clampInt(body.totalChapters, 1, 1000, 20);
    const startChapter = clampInt(body.startChapter, 1, totalChapters, 1);
    const remaining = totalChapters - startChapter + 1;
    const batchSize = Math.min(remaining, clampInt(body.batchSize, 1, 25, 20));
    const endChapter = startChapter + batchSize - 1;
    const wordsPerChapter = clampInt(body.wordsPerChapter, 100, 10000, 2500);
    const maxWordsPerChapter = clampInt(body.maxWords, wordsPerChapter, 12000, getWordRange(wordsPerChapter).max);
    const style = safeText(body.style, 8000);
    const canonRules = safeText(body.canonRules, 16000);
    const canonLedgerSummary = safeText(body.canonLedgerSummary, 9000);
    const charactersSummary = safeText(body.charactersSummary, 8000);
    const worldSummary = safeText(body.worldSummary, 8000);
    const existingSummary = safeText(body.existingSummary, 14000);
    const lastArcNumber = clampInt(body.lastArcNumber, 1, 99, 1);

    const arcRanges = parseArcRangesFromStory(storyPrompt);
    const arcRangesHint = arcRanges.length
      ? arcRanges
          .map((r) => `- Arco ${r.arcNumber}: Cap. ${r.start}–${r.end}${r.title ? ` — ${r.title}` : ''}`)
          .join('\n')
      : '';

    const systemInstruction = [
      'Eres un editor y arquitecto narrativo experto en novelas ligeras y sagas épicas de larga duración en español neutro.',
      'Tu prioridad absoluta es la CONTINUIDAD: línea temporal estrictamente ascendente, arcos en orden (JAMÁS retroceder de Arco 9 a Arco 8), cero muertes repetidas, cero clímax duplicados y respeto riguroso a los nombres/reglas del canon.',
      'Responde únicamente con JSON válido siguiendo el esquema solicitado.',
    ].join('\n');

    const prompt = [
      `Diseña exactamente ${batchSize} capítulos consecutivos: del Capítulo ${startChapter} al Capítulo ${endChapter}, dentro de un volumen total de ${totalChapters} capítulos (meta estricta: ${wordsPerChapter}–${maxWordsPerChapter} palabras por capítulo).`,
      '',
      '=== BIBLIA / DESCRIPCIÓN DE LA HISTORIA ===',
      storyPrompt,
      arcRangesHint ? `\n=== MAPA OFICIAL DE ARCOS (OBLIGATORIO RESPETAR RANGOS EXACTOS) ===\n${arcRangesHint}` : '',
      canonRules ? `\n=== GLOSARIO Y REGLAS DE CANON FIJAS (OBLIGATORIO) ===\n${canonRules}` : '',
      style ? `\n=== ESTILO, TONO Y REGLAS ===\n${style}` : '',
      charactersSummary ? `\n=== PERSONAJES REGISTRADOS ===\n${charactersSummary}` : '',
      worldSummary ? `\n=== MUNDO Y REGLAS ===\n${worldSummary}` : '',
      canonLedgerSummary ? `\n=== REGISTRO DE CONTINUIDAD CONFIRMADA (NO REPETIR ESTO) ===\n${canonLedgerSummary}` : '',
      existingSummary ? `\n=== CAPÍTULOS YA EXISTENTES / CONTEXTO PREVIO ===\n${existingSummary}` : '',
      '',
      'Reglas estrictas para este lote:',
      `- Devuelve EXACTAMENTE ${batchSize} elementos en el array "chapters".`,
      `- Empieza exactamente en el Capítulo ${startChapter} y termina en el Capítulo ${endChapter}.`,
      `- Numeración de arcos estrictamente ascendente o igual (mínimo permitido al iniciar este lote: Arco ${lastArcNumber}).`,
      '- Cada villano se derrota/elimina UNA sola vez en toda la novela. Cada clímax (ej. asalto final, ruptura de arma legendaria, coronación/nombramiento, liberación o banquete) ocurre UNA sola vez.',
      '- CERO hilos o personajes desaparecidos: todo personaje sellado, herido, aliado o muerto (ej. Broly y Paragus murieron definitivamente en Cap. 10; Merus sin halo, NO puede pelear y resiste ~1,5 días lejos del 6.º Árbol del Glind; Shin, Goku con sala 1 día = 1 año, Vegeta en Yardrat con Pybara, Gohan, Piccolo, Androide 17/18 y Freezer en su puerta oculta 1 año = 10 años hasta Cap. 135) debe respetar su estado exacto del Registro de Continuidad.',
      '- CERO poderes o transformaciones olvidadas: respeta la progresión de entrenamiento y mantén siempre los niveles/poderes desbloqueados salvo drenaje o ataque enemigo explícito.',
      '- CERO spoilers anticipados: antes del Cap. 675 NO menciones "universo observable", "multiverso observable", "barrera cósmica" ni "frontera final". Antes del Cap. 741 NO menciones "megaverso", "archiverso", "macroverso", "outverso", "omniverso" ni "diosverso". Desde el Cap. 16 NO menciones a Mio ni Japón.',
      '- CONSTRUCCIÓN Y RITMO (Sección 9): 3–4 escenas por capítulo; en cada capítulo cambia algo real (información, relación, herida, posición o plan); las peleas incluyen objetivo, límite (tiempo, civiles o terreno), intento fallido, lectura del rival y coste. Cada 10 o 12 capítulos incluye un capítulo tranquilo.',
      '- TRANSICIONES VISUALES CLARAS: si un capítulo cambia de escenario (ej. del Planeta Sagrado a la Tierra), indica cómo y por qué se traslada el personaje (vuelo, rasgadura cian, Kai Kai, cubo celestial, nave) para que las escenas encajen al ilustrarlas.',
      '- Si transcurren años o décadas entre dos capítulos, especifica el salto temporal exacto y un breve resumen de qué ocurrió en ese lapso.',
      '- Cada capítulo debe continuar orgánicamente el gancho del anterior y preparar el siguiente.',
      '- No repitas títulos, combates decisivos, nacimientos ni objetivos entre capítulos.',
    ]
      .filter(Boolean)
      .join('\n');

    try {
      const { interaction, modelUsed } = await createInteractionWithFallback(ai, {
        input: prompt,
        system_instruction: systemInstruction,
        generation_config: {
          max_output_tokens: 16384,
        },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: OUTLINE_SCHEMA,
        },
      });

      const rawText = getInteractionText(interaction);
      if (!rawText) {
        res.status(502).json({ error: 'El modelo devolvió una respuesta vacía al generar la escaleta.' });
        return;
      }

      let parsed: { chapters?: unknown };
      try {
        parsed = JSON.parse(rawText) as { chapters?: unknown };
      } catch {
        const cleaned = rawText.replace(/^```json\s*/i, '').replace(/```\s*$/, '').trim();
        parsed = JSON.parse(cleaned) as { chapters?: unknown };
      }

      const chapters = sanitizeOutlineChapters(
        parsed.chapters,
        startChapter,
        batchSize,
        arcRanges,
        lastArcNumber,
      );
      if (chapters.length === 0) {
        res.status(502).json({ error: 'No se pudieron interpretar capítulos válidos desde la respuesta.' });
        return;
      }

      res.json({ chapters, modelUsed });
    } catch (err) {
      sendUpstreamError(res, err);
    }
  });

  app.post('/api/ai/chapter', async (req: Request, res: Response) => {
    const ai = getAiClient();
    if (!ai) {
      res.status(500).json({
        error: 'La variable GEMINI_API_KEY no está configurada en el servidor.',
      });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const storyPrompt = safeText(body.storyPrompt, 100000);
    const chapterTitle = safeText(body.chapterTitle, 200);
    if (!storyPrompt || !chapterTitle) {
      res.status(400).json({ error: 'Faltan la descripción de la historia o el título del capítulo.' });
      return;
    }

    const chapterNumber = clampInt(body.chapterNumber, 1, 1000, 1);
    const totalChapters = clampInt(body.totalChapters, 1, 1000, 800);
    const targetWords = clampInt(body.targetWords, 100, 10000, 2500);
    const explicitMax = body.maxWords !== undefined ? clampInt(body.maxWords, targetWords, 12000, targetWords + 500) : undefined;
    const actPhase = safeText(body.actPhase, 120);
    const povName = safeText(body.povName, 120);
    const sceneGoal = safeText(body.sceneGoal, 1500);
    const conflict = safeText(body.conflict, 1500);
    const cliffhanger = safeText(body.cliffhanger, 1500);
    const style = safeText(body.style, 8000);
    const canonRules = safeText(body.canonRules, 16000);
    const canonLedgerSummary = safeText(body.canonLedgerSummary, 9000);
    const arcGuardInput = safeText(body.arcGuard, 2500);
    const arcGuard = arcGuardInput || buildArcGuard(storyPrompt, chapterNumber);
    const charactersSummary = safeText(body.charactersSummary, 8000);
    const worldSummary = safeText(body.worldSummary, 8000);
    const previousExcerpt = safeText(body.previousExcerpt, 5000);
    const nextChapterHint = safeText(body.nextChapterHint, 1200);

    const { max: maxWords, ideal: idealWords } = getWordRange(targetWords, explicitMax);
    const sceneCount = idealWords >= 4500 ? 6 : 4;
    const maxTokens = Math.min(20480, Math.max(2560, Math.round(maxWords * 2.35) + 450));
    const perScene = Math.max(120, Math.round(idealWords / sceneCount));

    const systemInstruction = [
      'Eres un novelista profesional de ficción épica y novelas ligeras en español neutro con prosa inmersiva, ritmo ágil, combates coreografiados, entrenamientos detallados, tensión real y diálogos con fuerza.',
      'Reglas inviolables de idioma y limpieza:',
      '- Escribe 100% en ESPAÑOL NEUTRO puro. PROHIBIDO usar caracteres cirílicos, chinos, japoneses, coreanos, árabes, griegos ni frases o modismos en inglés.',
      '- ORTOGRAFÍA, GRAMÁTICA Y REGISTRO ESTRICTOS: usa un único registro (no mezcles "vosotros" y "ustedes" en el mismo libro/capítulo), cuida tildes en verbos en pasado (cruzó, desgarró, abrió, había), concordancia de género y número (el ki, un báculo, una estática, posición exacta, placas púrpuras), prefijos unidos (exángel, micropausas, biocompuesto), plural invariable (los Zeno-sama), "mil millones" en vez de "billones" para años cósmicos, y nunca hables del protagonista en tercera persona dentro de su propio POV (si el estilo pide primera persona, mantén "yo"/"mi" constante en todas las escenas del protagonista).',
      '- NO incluyas el título, número de capítulo, encabezados Markdown (#), notas entre corchetes ([...]), comentarios finales ni conteos de palabras en la prosa.',
      '- PROHIBIDO copiar, repetir o parafrasear literalmente los últimos párrafos del capítulo anterior: retoma la acción hacia adelante desde el instante siguiente.',
      '- Usa raya larga (—) al inicio de los diálogos.',
      '- Usa una sola línea con * * * para saltos de escena importantes (nunca pongas dos * * * seguidos).',
      '- Inicia siempre la primera frase completa y en mayúscula (o con — si empieza con diálogo).',
      'Reglas inviolables de continuidad:',
      '- PERSPECTIVA, VOZ Y DIÁLOGOS ESTRICTOS: SIEMPRE en primera persona ("yo", "mi", "me", "conmigo") cuando el protagonista (Ren en Cap. 1, Zeken desde Cap. 2) esté presente. Zeken no se lamenta; corrige: cada error es un dato. Frases cortas y exactas, explica menos y calcula antes; mantiene su calidez ya ganada con Shin, Merus y el 6.º árbol, pero PROHIBIDAS disculpas impulsivas o monólogos largos de culpa. SOLO se permite tercera persona en escenas lejanas separadas arriba y abajo por * * *. Diálogos literarios con raya española (—) e incisos correctos (—dije—, —respondió Freezer—); prohibidos guiones cortos (-) y comillas inglesas ("").',
      '- Respeta estrictamente el glosario de canon, fechas, nombres oficiales y ubicaciones (en Dragon Ball: SIEMPRE "Beerus", NUNCA "Bills"; Quitela = U4, Sidra = U9, Heles = U2, Vegeta actualmente en Yardrat con Pybara y Ultra Ego solo desde Arco 3 con cabello violáceo oscuro, Freezer no es saiyajin ni traidor final, Moro = encerrado diez millones de años, 12 universos activos con 4 exentos —1, 5, 8 y 12— y 18 totales contando los 6 borrados, 12 ángeles activos; unifica siempre "Kaio-shin" y "Zeno-sama" sin espacios tras el guion).',
      '- CERO desapariciones ni confusión de salas temporales: Broly y Paragus murieron definitivamente en Vampa (Cap. 10). Merus (sin halo, brazo izquierdo de cristal cian con vetas doradas) NO puede pelear, solo enseña/calcula, y resiste máx. ~1,5 días lejos del 6.º Árbol del Glind. Distingue SIEMPRE las dos salas temporales: puerta oculta de Freezer (Cap. 13: 1 año fuera = 10 años dentro, indetectable, abre desde dentro cuando él decida, NO aparece antes del Cap. 135) vs. sala de entrenamiento de Goku (Cap. 22: 1 día fuera = 1 año dentro).',
      '- CONSTRUCCIÓN DE ESCENAS (Sección 9): cada capítulo cambia algo real (información, relación, herida, posición o plan). En peleas, incluye objetivo claro, límite (tiempo, civiles o terreno), intento fallido, lectura del rival y coste.',
      '- CERO spoilers ni menciones prohibidas: desde el Cap. 16 PROHIBIDO mencionar a Mio, "mi novia", "cabello rosa pastel", "horquilla de sakura" o Japón. Antes del Cap. 675 PROHIBIDO mencionar "universo observable", "multiverso observable", "barrera cósmica" o "frontera final". Antes del Cap. 741 PROHIBIDO mencionar "megaverso", "archiverso", "gigaverso", "teraverso", "petaverso", "macroverso", "outverso", "omniverso" o "diosverso".',
      '- ESCENAS VISUALES Y TRANSICIONES COHERENTES (aptas para viñetas de manga/anime): especifica lugar exacto, hora/iluminación, clima, postura, dirección de la mirada, distancia entre personajes y estado de ropa y heridas. Cada vez que cambies de planeta o dimensión, narra SIEMPRE cómo y por qué ocurre el traslado (naves, cápsulas, teletransportación, cubo celestial, rasgadura cian, Kai Kai, vuelo).',
      '- Si pasan meses, años o décadas respecto al capítulo anterior, dilo explícitamente al inicio de la escena.',
      '- PROHIBIDO revivir o volver a derrotar a personajes listados como muertos/sellados/eliminados en el Registro de Continuidad.',
      '- PROHIBIDO repetir eventos/clímax/nombramientos/banquetes ya ocurridos o adelantar transformaciones y sucesos de arcos futuros.',
      `- EXTENSIÓN OBLIGATORIA: escribe un capítulo largo, profundo y completo de ENTRE ${targetWords} Y ${maxWords} palabras de prosa narrativa (apunta a ~${idealWords} palabras; ${sceneCount} escenas extensas y detalladas de ~${perScene} palabras separadas con * * *). JAMÁS bajes de ${targetWords} palabras ni superes ${maxWords}.`,
      '',
      'Al FINAL DEL TODO, después de terminar la prosa del capítulo, añade una línea separada con este bloque exacto de seguimiento interno (que nuestro sistema ocultará al lector):',
      CANON_JSON_START,
      '{"timeline":"año o momento exacto","summary":"resumen breve en 2 líneas","deadOrEliminated":["nombres muertos/sellados/eliminados en ESTE capítulo"],"resolvedEvents":["clímax o hitos irreversibles cerrados en ESTE capítulo"],"activeStates":["nuevos poderes, técnicas, transformaciones, rangos o alianzas activas"]}',
      CANON_JSON_END,
    ].join('\n');

    const prompt = [
      `Redacta el Capítulo ${chapterNumber} de ${totalChapters}: «${chapterTitle}»${actPhase ? ` (${actPhase})` : ''}.`,
      `EXTENSIÓN OBLIGATORIA DE LA PROSA: mínimo ${targetWords} palabras y máximo ${maxWords} palabras (objetivo ideal ~${idealWords}, sin contar el bloque final ${CANON_JSON_START}). JAMÁS escribas menos de ${targetWords} palabras.`,
      povName ? `Punto de vista principal: ${povName}.` : '',
      arcGuard ? `\n=== LÍMITE ESTRICTO DE ARCO Y CRONOLOGÍA ===\n${arcGuard}` : '',
      canonRules ? `\n=== GLOSARIO Y REGLAS DE CANON FIJAS (OBLIGATORIO) ===\n${canonRules}` : '',
      canonLedgerSummary
        ? `\n=== REGISTRO DE CONTINUIDAD Y PODERES ACTIVOS (NO CONTRADECIR, NO OLVIDAR NI REPETIR) ===\n${canonLedgerSummary}`
        : '',
      '',
      '=== BIBLIA / HISTORIA COMPLETA ===',
      storyPrompt,
      style ? `\n=== ESTILO, TONO Y REGLAS ===\n${style}` : '',
      charactersSummary ? `\n=== ELENCO / PERSONAJES ===\n${charactersSummary}` : '',
      worldSummary ? `\n=== MUNDO Y REGLAS ===\n${worldSummary}` : '',
      '',
      '=== GUÍA DE ESTE CAPÍTULO ===',
      sceneGoal ? `Objetivo de escena: ${sceneGoal}` : 'Desarrolla la escena principal de forma completa y coherente.',
      conflict ? `Conflicto / clímax: ${conflict}` : '',
      cliffhanger ? `Cierre / gancho final: ${cliffhanger}` : '',
      previousExcerpt
        ? `\n=== FINAL DEL CAPÍTULO ANTERIOR (SOLO REFERENCIA — NO COPIAR NI REPETIR ESTAS FRASES) ===\n${previousExcerpt}`
        : '',
      nextChapterHint
        ? `\n=== SIGUIENTE CAPÍTULO (solo como brújula, NO lo consumas todavía) ===\n${nextChapterHint}`
        : '',
      '',
      `Escribe ahora las ${sceneCount} escenas extensas en español puro alcanzando entre ${targetWords} y ${maxWords} palabras (jamás menos de ${targetWords}) y cierra con el bloque ${CANON_JSON_START}...${CANON_JSON_END}.`,
    ]
      .filter(Boolean)
      .join('\n');

    try {
      const { interaction, modelUsed } = await createInteractionWithFallback(ai, {
        input: prompt,
        system_instruction: systemInstruction,
        generation_config: {
          max_output_tokens: maxTokens,
        },
      });

      const rawOutput = getInteractionText(interaction);
      if (!rawOutput) {
        res.status(502).json({ error: 'El modelo devolvió un capítulo vacío.' });
        return;
      }

      const { prose, canonUpdate } = extractCanonTrailer(rawOutput);
      const sanitized = sanitizeChapterProse(prose, previousExcerpt);
      const foreignTokens = findForeignTokens(sanitized.text);

      res.json({
        content: sanitized.text,
        wordCount: countWords(sanitized.text),
        canonUpdate,
        fixes: sanitized.fixes,
        foreignTokens,
        modelUsed,
      });
    } catch (err) {
      sendUpstreamError(res, err);
    }
  });

  app.post('/api/ai/expand', async (req: Request, res: Response) => {
    const ai = getAiClient();
    if (!ai) {
      res.status(500).json({
        error: 'La variable GEMINI_API_KEY no está configurada en el servidor.',
      });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const content = typeof body.content === 'string' ? body.content.trim().slice(0, 150000) : '';
    if (!content) {
      res.status(400).json({ error: 'Falta el texto del capítulo para ampliar.' });
      return;
    }

    const targetWords = clampInt(body.targetWords, 100, 10000, 2500);
    const currentWords = countWords(content);
    const missingWords = Math.max(1, targetWords - currentWords);
    const chunkWords = clampInt(body.chunkWords, 120, 1800, Math.min(900, missingWords));
    const storyPrompt = safeText(body.storyPrompt, 36000);
    const chapterTitle = safeText(body.chapterTitle, 200);
    const sceneGoal = safeText(body.sceneGoal, 1200);
    const style = safeText(body.style, 8000);
    const canonRules = safeText(body.canonRules, 16000);
    const canonLedgerSummary = safeText(body.canonLedgerSummary, 7000);
    const resumeMode = Boolean(body.resumeMode);

    // If resumeMode is true (finishing a chapter interrupted halfway, e.g. by quota limit),
    // continue STRICTLY from the very end forward to complete the chapter cleanly!
    let beforePart = content;
    let afterPart = '';
    if (!resumeMode) {
      const paragraphs = content
        .split(/\n{2,}/)
        .map((p) => p.trim())
        .filter(Boolean);
      if (paragraphs.length >= 4) {
        const keepEnd = paragraphs.length >= 8 ? 3 : 2;
        beforePart = paragraphs.slice(0, paragraphs.length - keepEnd).join('\n\n');
        afterPart = paragraphs.slice(paragraphs.length - keepEnd).join('\n\n');
      }
    }

    const beforeTail = beforePart.slice(-2600);
    const afterHead = afterPart.slice(0, 1200);

    const systemInstruction = [
      resumeMode
        ? 'Eres un novelista profesional en español neutro. El capítulo quedó INTERRUMPIDO a la mitad: continúa la narración EXACTAMENTE desde la última frase escrita hasta darle un cierre completo y coherente con el gancho del capítulo.'
        : 'Eres un novelista profesional en español neutro especializado en ampliar capítulos sin relleno ni repeticiones.',
      'Escribe ÚNICAMENTE el nuevo segmento narrativo que continúa o se inserta en el punto indicado.',
      'PROHIBIDO usar notas entre corchetes ([...]), comentarios editoriales, encabezados, conteos de palabras o frases en otros idiomas/alfabetos.',
      'CERO spoilers de arcos futuros y transiciones físicas/espaciales claras entre lugares (explica cómo y por qué se cambia de escenario, manteniendo coherencia visual para viñetas).',
      'NO repitas frases del texto anterior ni del cierre posterior. Termina SIEMPRE con oraciones completas.',
      'Usa raya larga (—) para los diálogos y * * * solo para cambios reales de escena.',
      `EXTENSIÓN OBLIGATORIA DE ESTE SEGMENTO: escribe aproximadamente ${chunkWords} palabras reales de prosa rica (no menos de ${Math.max(100, chunkWords - 40)} palabras).`,
    ].join('\n');

    const prompt = [
      `Capítulo: «${chapterTitle || 'Capítulo'}» (meta total: ${targetWords} palabras; actualmente tiene ${currentWords} palabras; faltan ${missingWords}).`,
      resumeMode ? 'MODO REANUDACIÓN: Este capítulo se cortó a la mitad. Continúalo hacia adelante desde la última oración y ciérralo bien.' : '',
      canonRules ? `Glosario y reglas de canon fijas:\n${canonRules}` : '',
      canonLedgerSummary ? `Registro de continuidad (NO contradecir ni repetir muertes/clímax):\n${canonLedgerSummary}` : '',
      storyPrompt ? `Contexto de la historia:\n${storyPrompt}` : '',
      sceneGoal ? `Objetivo del capítulo: ${sceneGoal}` : '',
      style ? `Estilo y reglas: ${style}` : '',
      '',
      resumeMode ? '=== ÚLTIMO FRAGMENTO ESCRITO (CONTINÚA JUSTO DESDE AQUÍ, SIN REPETIRLO) ===' : '=== FINAL DEL TEXTO JUSTO ANTES DEL CORTE ===',
      beforeTail,
      afterHead
        ? `\n=== INICIO DEL CIERRE QUE VENDRÁ INMEDIATAMENTE DESPUÉS (mantén coherencia total y NO lo repitas) ===\n${afterHead}`
        : '',
      '',
      resumeMode
        ? `Continúa y completa este capítulo escribiendo ~${chunkWords} palabras en español puro, con diálogos (—), transiciones claras y gancho final.`
        : `Redacta ahora un nuevo desarrollo narrativo de ~${chunkWords} palabras en español puro (sin notas entre corchetes ni repeticiones) que conecte de forma impecable entre el texto anterior y el cierre.`,
    ]
      .filter(Boolean)
      .join('\n');

    try {
      const { interaction, modelUsed } = await createInteractionWithFallback(ai, {
        input: prompt,
        system_instruction: systemInstruction,
        generation_config: {
          max_output_tokens: Math.min(20480, Math.max(2048, Math.round(chunkWords * 2.5) + 400)),
        },
      });

      const rawInserted = getInteractionText(interaction)
        .replace(/^\*\s*\*\s*\*\s*/, '')
        .replace(/\s*\*\s*\*\s*\*$/, '')
        .trim();

      const insertedClean = sanitizeChapterProse(rawInserted, beforeTail).text;

      if (!insertedClean) {
        res.status(502).json({ error: 'El modelo devolvió un fragmento vacío al ampliar el capítulo.' });
        return;
      }

      const combinedRaw = afterPart
        ? `${beforePart}\n\n${insertedClean}\n\n${afterPart}`
        : `${beforePart}\n\n${insertedClean}`;
      const combined = sanitizeChapterProse(combinedRaw).text;

      res.json({
        content: combined,
        insertedWords: countWords(insertedClean),
        wordCount: countWords(combined),
        foreignTokens: findForeignTokens(insertedClean),
        modelUsed,
      });
    } catch (err) {
      sendUpstreamError(res, err);
    }
  });

  app.post('/api/ai/adjust', async (req: Request, res: Response) => {
    const ai = getAiClient();
    if (!ai) {
      res.status(500).json({
        error: 'La variable GEMINI_API_KEY no está configurada en el servidor.',
      });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const content = typeof body.content === 'string' ? body.content.trim().slice(0, 150000) : '';
    if (!content) {
      res.status(400).json({ error: 'Falta el texto del capítulo para ajustar.' });
      return;
    }

    const targetWords = clampInt(body.targetWords, 100, 10000, 2500);
    const currentWords = countWords(content);
    const mode = body.mode === 'tail' ? 'tail' : body.direction === 'trim' ? 'trim' : 'expand';
    const style = safeText(body.style, 8000);
    const canonRules = safeText(body.canonRules, 16000);
    const previousExcerpt = safeText(body.previousExcerpt, 3000);

    // Surgical tail-rewrite hits EXACT word count reliably when within ~220 words of target
    if (mode === 'tail') {
      const paragraphs = content
        .split(/\n{2,}/)
        .map((p) => p.trim())
        .filter(Boolean);

      if (paragraphs.length >= 2) {
        let prefixCount = Math.max(1, paragraphs.length - 3);
        let prefix = paragraphs.slice(0, prefixCount).join('\n\n');
        let tail = paragraphs.slice(prefixCount).join('\n\n');
        let desiredTailWords = targetWords - countWords(prefix);

        // Expand tail slice slightly if trimming would leave tail too tiny
        while (desiredTailWords < 40 && prefixCount > 1) {
          prefixCount -= 1;
          prefix = paragraphs.slice(0, prefixCount).join('\n\n');
          tail = paragraphs.slice(prefixCount).join('\n\n');
          desiredTailWords = targetWords - countWords(prefix);
        }

        if (desiredTailWords >= 25 && desiredTailWords <= 1200) {
          let bestContent = content;
          let bestDiff = Math.abs(currentWords - targetWords);

          for (let attempt = 0; attempt < 1; attempt++) {
            const tailPrompt = [
              `Este es el cierre de un capítulo. Actualmente este fragmento tiene ${countWords(tail)} palabras.`,
              `Reescríbelo conservando EXACTAMENTE el mismo sentido, tono, diálogos decisivos y gancho final, para que este fragmento tenga EXACTAMENTE ${desiredTailWords} palabras (ni una más ni una menos).`,
              'No repitas lo que ya ocurrió antes ni añadas comentarios, corchetes ni palabras en otros idiomas.',
              'Todas las oraciones deben empezar y terminar completas.',
              canonRules ? `Reglas de canon:\n${canonRules}` : '',
              style ? `Estilo: ${style}` : '',
              '',
              '=== FRAGMENTO A AJUSTAR ===',
              tail,
            ]
              .filter(Boolean)
              .join('\n');

            try {
              const { interaction } = await createInteractionWithFallback(ai, {
                input: tailPrompt,
                system_instruction:
                  'Eres un editor literario de precisión matemática. Devuelve ÚNICAMENTE el fragmento reescrito exacto en español neutro puro, respetando la raya larga (—) en diálogos y terminando en oración completa.',
                generation_config: {
                  max_output_tokens: Math.min(8192, Math.max(1024, Math.round(desiredTailWords * 4))),
                },
              });

              const rewrittenTail = sanitizeChapterProse(getInteractionText(interaction)).text;
              if (rewrittenTail) {
                const candidate = sanitizeChapterProse(`${prefix}\n\n${rewrittenTail}`, previousExcerpt).text;
                const candidateCount = countWords(candidate);
                const diff = Math.abs(candidateCount - targetWords);
                if (diff < bestDiff) {
                  bestContent = candidate;
                  bestDiff = diff;
                  tail = rewrittenTail;
                }
                if (diff === 0) break;
              }
            } catch (err) {
              sendUpstreamError(res, err);
              return;
            }
          }

          res.json({
            content: bestContent,
            wordCount: countWords(bestContent),
          });
          return;
        }
      }
    }

    // Surgical middle-section condensation when trimming chapters way above maxWords
    // (locks opening hook + closing cliffhanger 100% intact and finishes fast without timing out)
    if (mode === 'trim' && currentWords > targetWords) {
      const paragraphs = content
        .split(/\n{2,}/)
        .map((p) => p.trim())
        .filter(Boolean);

      if (paragraphs.length >= 6) {
        const keepStart = 2;
        const keepEnd = 3;
        const prefix = paragraphs.slice(0, keepStart).join('\n\n');
        const middle = paragraphs.slice(keepStart, paragraphs.length - keepEnd).join('\n\n');
        const suffix = paragraphs.slice(paragraphs.length - keepEnd).join('\n\n');
        const fixedWords = countWords(prefix) + countWords(suffix);
        const desiredMiddleWords = targetWords - fixedWords;

        if (desiredMiddleWords >= 120 && countWords(middle) > desiredMiddleWords) {
          const trimMiddlePrompt = [
            `Condensa este bloque central de un capítulo. Actualmente tiene ${countWords(middle)} palabras.`,
            `Debe quedar en APROXIMADAMENTE ${desiredMiddleWords} palabras (MÁXIMO ${desiredMiddleWords} palabras, ni te pases ni resumas en telegrama).`,
            'Conserva TODOS los hechos clave, combates, entrenamientos, transformaciones y diálogos decisivos, eliminando únicamente redundancias, repeticiones y exceso de adjetivos.',
            'NO repitas el inicio ni el final del capítulo. NO añadas notas entre corchetes ni palabras en otros idiomas.',
            'Usa raya larga (—) para los diálogos y * * * solo entre escenas distintas.',
            canonRules ? `Reglas de canon:\n${canonRules}` : '',
            style ? `Estilo: ${style}` : '',
            '',
            '=== BLOQUE CENTRAL A CONDENSAR ===',
            middle,
          ]
            .filter(Boolean)
            .join('\n');

          try {
            const { interaction, modelUsed } = await createInteractionWithFallback(ai, {
              input: trimMiddlePrompt,
              system_instruction:
                'Eres un editor literario de precisión matemática. Devuelve ÚNICAMENTE el bloque central condensado en español neutro puro, sin comentarios, sin encabezados y respetando la extensión exacta pedida.',
              generation_config: {
                max_output_tokens: Math.min(16384, Math.max(1024, Math.round(desiredMiddleWords * 2.2) + 300)),
              },
            });

            const condensedMiddle = sanitizeChapterProse(getInteractionText(interaction)).text;
            if (condensedMiddle) {
              const combined = sanitizeChapterProse(`${prefix}\n\n${condensedMiddle}\n\n${suffix}`, previousExcerpt).text;
              const combinedWc = countWords(combined);
              if (combinedWc < currentWords) {
                res.json({
                  content: combined,
                  wordCount: combinedWc,
                  modelUsed,
                });
                return;
              }
            }
          } catch (err) {
            sendUpstreamError(res, err);
            return;
          }
        }
      }
    }

    const diff = Math.abs(targetWords - currentWords);
    const maxTokens = Math.min(20480, Math.max(2560, Math.round(targetWords * 2.35) + 400));

    const instruction =
      mode === 'expand'
        ? `Actualmente el capítulo tiene ${currentWords} palabras y debe alcanzar exactamente ${targetWords} palabras (faltan aproximadamente ${diff} palabras). Amplía escenas existentes con acción física, atmósfera sensorial, estrategia de combate, peso emocional o diálogo natural, sin repetir frases ni inventar eventos que rompan la continuidad.`
        : `Actualmente el capítulo tiene ${currentWords} palabras y debe quedar en EXACTAMENTE ${targetWords} palabras (sobran aproximadamente ${diff} palabras; PROHIBIDO superar ${targetWords} palabras). Condensa redundancias, adjetivos sobrantes y descripciones repetitivas manteniendo intactos TODOS los eventos clave, diálogos decisivos, golpes y el gancho final.`;

    const systemInstruction = [
      'Eres un editor literario de precisión en español neutro puro.',
      'Devuelve ÚNICAMENTE el capítulo completo ya editado y ajustado, sin encabezados, sin notas editoriales entre corchetes, sin palabras en otros idiomas/alfabetos y sin indicar el conteo de palabras.',
      'Conserva los diálogos con raya larga (—), los separadores * * * (sin duplicarlos) y asegúrate de que la primera y última oración estén completas.',
    ].join('\n');

    const prompt = [
      instruction,
      canonRules ? `Glosario y reglas de canon:\n${canonRules}` : '',
      style ? `Estilo a preservar: ${style}` : '',
      '',
      '=== TEXTO ORIGINAL ===',
      content,
    ]
      .filter(Boolean)
      .join('\n');

    try {
      const { interaction, modelUsed } = await createInteractionWithFallback(ai, {
        input: prompt,
        system_instruction: systemInstruction,
        generation_config: {
          max_output_tokens: maxTokens,
        },
      });

      const updatedRaw = getInteractionText(interaction);
      if (!updatedRaw) {
        res.status(502).json({ error: 'El modelo devolvió un texto vacío al ajustar palabras.' });
        return;
      }

      const updated = sanitizeChapterProse(updatedRaw, previousExcerpt).text;

      res.json({
        content: updated,
        wordCount: countWords(updated),
        modelUsed,
      });
    } catch (err) {
      sendUpstreamError(res, err);
    }
  });

  app.post('/api/ai/repair', async (req: Request, res: Response) => {
    const ai = getAiClient();
    if (!ai) {
      res.status(500).json({
        error: 'La variable GEMINI_API_KEY no está configurada en el servidor.',
      });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const content = typeof body.content === 'string' ? body.content.trim().slice(0, 150000) : '';
    if (!content) {
      res.status(400).json({ error: 'Falta el texto del capítulo para corregir.' });
      return;
    }

    const chapterNumber = clampInt(body.chapterNumber, 1, 1000, 1);
    const chapterTitle = safeText(body.chapterTitle, 200) || `Capítulo ${chapterNumber}`;
    const originalWords = countWords(content);
    const preserveLength = Boolean(body.preserveLength);
    const targetWords = preserveLength
      ? originalWords
      : clampInt(body.targetWords, 100, 10000, originalWords);
    const canonRules = safeText(body.canonRules, 16000);
    const style = safeText(body.style, 8000);
    const previousExcerpt = safeText(body.previousExcerpt, 3000);
    const rawIssues = Array.isArray(body.issues) ? body.issues : [];
    const issueList = rawIssues
      .slice(0, 15)
      .map((item) => {
        if (typeof item === 'string') return `- ${item.slice(0, 260)}`;
        if (item && typeof item === 'object') {
          const obj = item as { label?: unknown; detail?: unknown; snippet?: unknown };
          const label = typeof obj.label === 'string' ? obj.label : 'Error detectado';
          const detail = typeof obj.detail === 'string' ? obj.detail : '';
          const snippet = typeof obj.snippet === 'string' ? ` [Fragmento: ${obj.snippet.slice(0, 120)}]` : '';
          return `- ${label}: ${detail}${snippet}`;
        }
        return '';
      })
      .filter(Boolean)
      .join('\n');

    const maxTokens = Math.min(32768, Math.max(4096, Math.round(Math.max(targetWords, originalWords) * 3.5)));

    const systemInstruction = [
      'Eres un corrector editorial experto en novelas épicas en español neutro.',
      'Corrige con cirugía precisa TODOS los defectos listados en el capítulo SIN resumir, SIN borrar escenas válidas y SIN cambiar lo que sí funciona.',
      'Reglas obligatorias:',
      '- Convierte cualquier palabra con alfabeto extranjero (cirílico, chino, japonés, coreano, tailandés, árabe, hebreo, griego, etc.) y cualquier palabra o frase en inglés al español natural correcto.',
      '- Revisa de pasada la ortografía y gramática en español neutro: tildes en pretéritos (cruzó, desgarró, abrió, había), concordancia de género/número (el ki, una estática, posición exacta), contracciones (a el → al), prefijos unidos (exángel), plural invariable (los Zeno-sama) y consistencia de registro (no mezcles vosotros/ustedes).',
      '- Si el inicio del capítulo está cortado o en minúscula, reconstruye limpiamente la primera oración completa respetando el sentido exacto.',
      '- Corrige cualquier error de canon, nombre, fecha, conteo de universos/ángeles o duplicación de eventos indicado, y añade la justificación solicitada si un personaje o hilo había quedado desaparecido.',
      '- Elimina notas entre corchetes ([...]), encabezados Markdown (#) y separadores * * * duplicados.',
      '- NO repitas párrafos del final del capítulo anterior.',
      preserveLength
        ? `- Conserva la extensión actual aproximada (${originalWords} palabras); NO intentes alargar ni recortar escenas que no tengan error.`
        : `- Mantén una extensión cercana a ${targetWords} palabras (actualmente ${originalWords}).`,
      '- Devuelve ÚNICAMENTE el texto completo corregido del capítulo, sin comentarios ni explicaciones.',
    ].join('\n');

    const prompt = [
      `Corrige el Capítulo ${chapterNumber}: «${chapterTitle}».`,
      issueList ? `\n=== DEFECTOS DETECTADOS A CORREGIR ===\n${issueList}` : '',
      canonRules ? `\n=== GLOSARIO Y REGLAS DE CANON FIJAS ===\n${canonRules}` : '',
      style ? `\n=== ESTILO ===\n${style}` : '',
      previousExcerpt
        ? `\n=== FINAL DEL CAPÍTULO ANTERIOR (NO REPETIR ESTO) ===\n${previousExcerpt}`
        : '',
      '',
      '=== TEXTO COMPLETO DEL CAPÍTULO ===',
      content,
    ]
      .filter(Boolean)
      .join('\n');

    try {
      const { interaction, modelUsed } = await createInteractionWithFallback(ai, {
        input: prompt,
        system_instruction: systemInstruction,
        generation_config: {
          max_output_tokens: maxTokens,
        },
      });

      const repairedRaw = getInteractionText(interaction);
      if (!repairedRaw) {
        res.status(502).json({ error: 'El modelo devolvió un texto vacío al corregir el capítulo.' });
        return;
      }

      const cleaned = applyDeterministicTextFixes(repairedRaw, previousExcerpt);
      const foreignTokens = findForeignTokens(cleaned.text);
      const allFixes = [
        ...cleaned.sanitizerFixes,
        ...cleaned.changes.map((c) => `${c.label} (${c.count})`),
      ];

      res.json({
        content: cleaned.text,
        wordCount: countWords(cleaned.text),
        fixes: allFixes,
        foreignTokens,
        modelUsed,
      });
    } catch (err) {
      sendUpstreamError(res, err);
    }
  });

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req: Request, res: Response) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`BunkoTaller server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
