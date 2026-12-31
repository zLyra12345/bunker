import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  BookOpen,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  Download,
  FileUp,
  ListChecks,
  Loader2,
  Play,
  RefreshCw,
  Scissors,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Square,
  Trash2,
  Wand2,
  Wrench,
  Zap,
} from 'lucide-react';
import {
  applyDeterministicTextFixes,
  auditNovelChapters,
  buildArcGuard,
  createEmptyLedger,
  extractRulesFromUnifiedPrompt,
  formatLedgerForPrompt,
  getWordRange,
  loadCanonLedger,
  loadCanonRules,
  removeCanonEntry,
  sanitizeChapterProse,
  saveCanonLedger,
  saveCanonRules,
  trimProseToMaxWordsCleanly,
  upsertCanonEntry,
  type AuditChapterSummary,
  type CanonEntry,
  type CanonLedger,
} from '../lib/continuity';
import { clampInt, countWords, generateId } from '../lib/novelUtils';
import {
  CHAPTER_LIMITS,
  NOVEL_LIMITS,
  type ChapterItem,
  type NovelBundle,
} from '../types/novel';
import { AudioPlayerBar } from './AudioPlayerBar';
import { ManuscriptFixerPanel } from './ManuscriptFixerPanel';

interface GeneratorViewProps {
  bundle: NovelBundle;
  ownerId: string;
  onAddGeneratedChapters: (newChapters: ChapterItem[]) => Promise<void> | void;
  onSaveChapterProse: (updatedChapter: ChapterItem) => Promise<void> | void;
  onDeleteChaptersBatch: (chapterIds: string[]) => Promise<void> | void;
  onOpenInManuscript: (chapterId: string) => void;
  onExportMarkdown: () => void;
}

type JobStatus = 'idle' | 'generating' | 'adjusting' | 'done' | 'error';

const STYLE_PRESETS = [
  'Épico y cinematográfico (peleas coreografiadas, entrenamientos detallados y diálogos tensos)',
  'Novela ligera japonesa (ritmo ágil, introspección, humor puntual y ganchos fuertes)',
  'Fantasía oscura (atmósfera cruda, consecuencias reales y tensión moral)',
  'Acción estratégica (inteligencia táctica, engaños y giros sorprendentes)',
  'Drama emocional (vínculos profundos, silencios cargados y crecimiento interno)',
] as const;

const STUDIO_SETTINGS_PREFIX = 'bunkotaller_studio_cfg_v2_';
const DEFAULT_TOTAL_CHAPTERS = 800;
const DEFAULT_MIN_WORDS = 2500;
const DEFAULT_MAX_WORDS = 3000;
const DEFAULT_BATCH_SIZE = 20;
const DEFAULT_PROMPT_LIMIT = 100000;

interface SavedStudioConfig {
  unifiedPrompt: string;
  stylePreset: string;
  targetChapterCount: number;
  minWordsPerChapter: number;
  maxWordsPerChapter: number;
  batchSize: number;
  autoAdjust: boolean;
}

function loadStudioConfig(novelId: string): Partial<SavedStudioConfig> | null {
  if (typeof window === 'undefined' || !novelId) return null;
  try {
    const raw = window.localStorage.getItem(`${STUDIO_SETTINGS_PREFIX}${novelId}`);
    if (!raw) return null;
    return JSON.parse(raw) as Partial<SavedStudioConfig>;
  } catch {
    return null;
  }
}

function saveStudioConfig(novelId: string, cfg: SavedStudioConfig): void {
  if (typeof window === 'undefined' || !novelId) return;
  try {
    window.localStorage.setItem(`${STUDIO_SETTINGS_PREFIX}${novelId}`, JSON.stringify(cfg));
  } catch {
    // Ignore localStorage quota issues
  }
}

interface OutlineResponseDTO {
  chapters: Array<{
    actPhase: string;
    title: string;
    sceneGoal: string;
    conflict: string;
    cliffhanger: string;
    povName: string;
  }>;
}

interface BatchStatusNotice {
  kind: 'done' | 'paused' | 'error';
  message: string;
  nextLabel?: string;
}

interface AiModelQuotaStatus {
  model: string;
  status: 'ready' | 'cooldown';
  quotaType: 'daily' | 'minute' | null;
  retryAfterSeconds: number;
  callsToday: number;
  estimatedDailyLimit: number;
  estimatedRemainingCalls: number;
  calibrated: boolean;
}

interface AiQuotaStatusDTO {
  aiConfigured: boolean;
  dayKey: string;
  totalCallsToday: number;
  successfulCallsToday: number;
  lastModelUsed: string | null;
  allBlocked: boolean;
  soonestRetrySeconds: number;
  quotaType: 'daily' | 'minute' | null;
  estimatedRemainingCalls: number;
  estimatedChaptersRemaining: number;
  anyCalibrated: boolean;
  models: AiModelQuotaStatus[];
}

type QueueFilter = 'all' | 'incomplete' | 'partial' | 'empty' | 'ready';

function formatCountdown(totalSeconds: number): string {
  const sec = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (h > 0) return `${h} h ${m} min ${String(s).padStart(2, '0')} s`;
  if (m > 0) return `${m} min ${String(s).padStart(2, '0')} s`;
  return `${s} s`;
}

export function GeneratorView({
  bundle,
  ownerId,
  onAddGeneratedChapters,
  onSaveChapterProse,
  onDeleteChaptersBatch,
  onOpenInManuscript,
  onExportMarkdown,
}: GeneratorViewProps) {
  const { novel, characters, world, chapters } = bundle;

  const sortedChapters = useMemo(
    () => [...chapters].sort((a, b) => a.order - b.order),
    [chapters],
  );
  const sortedChars = useMemo(
    () => [...characters].sort((a, b) => a.order - b.order),
    [characters],
  );
  const sortedWorld = useMemo(
    () => [...world].sort((a, b) => a.order - b.order),
    [world],
  );

  // Single unified prompt box (historia + arcos + reglas + canon en un solo lugar)
  const [unifiedPrompt, setUnifiedPrompt] = useState<string>('');
  const [stylePreset, setStylePreset] = useState<string>(STYLE_PRESETS[0]);
  const [canonLedger, setCanonLedger] = useState<CanonLedger>(() => loadCanonLedger(novel.id));
  const [showLedgerDetails, setShowLedgerDetails] = useState<boolean>(false);
  const [rightTab, setRightTab] = useState<'queue' | 'audit' | 'fixer'>('queue');
  const [isCleaningAll, setIsCleaningAll] = useState<boolean>(false);
  const [isFixerBusy, setIsFixerBusy] = useState<boolean>(false);
  const [repairingId, setRepairingId] = useState<string | null>(null);

  const [targetChapterCount, setTargetChapterCount] = useState<number>(DEFAULT_TOTAL_CHAPTERS);
  const [minWordsPerChapter, setMinWordsPerChapter] = useState<number>(DEFAULT_MIN_WORDS);
  const [maxWordsPerChapter, setMaxWordsPerChapter] = useState<number>(DEFAULT_MAX_WORDS);
  const [batchSize, setBatchSize] = useState<number>(DEFAULT_BATCH_SIZE);
  const [autoAdjust, setAutoAdjust] = useState<boolean>(true);

  const [selectedChapterId, setSelectedChapterId] = useState<string | null>(
    sortedChapters[0]?.id ?? null,
  );
  const [autoPlayToken, setAutoPlayToken] = useState<number>(0);
  const [jobMap, setJobMap] = useState<Record<string, JobStatus>>({});
  const [isPlanning, setIsPlanning] = useState<boolean>(false);
  const [isGeneratingQueue, setIsGeneratingQueue] = useState<boolean>(false);
  const [isFullAuto, setIsFullAuto] = useState<boolean>(false);
  const [activeSingleId, setActiveSingleId] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState<boolean>(false);
  const [progressText, setProgressText] = useState<string | null>(null);
  const [batchNotice, setBatchNotice] = useState<BatchStatusNotice | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [lastFailedChapterNum, setLastFailedChapterNum] = useState<number | null>(null);
  const [queueFilter, setQueueFilter] = useState<QueueFilter>('all');
  const [quotaStatus, setQuotaStatus] = useState<AiQuotaStatusDTO | null>(null);
  const [quotaCountdown, setQuotaCountdown] = useState<number>(0);

  const stopRequestedRef = useRef<boolean>(false);
  const hasSeededPromptRef = useRef<string | null>(null);
  const lastAiCallAtRef = useRef<number>(0);
  const ledgerRef = useRef<CanonLedger>(canonLedger);
  ledgerRef.current = canonLedger;

  const fetchQuotaStatus = async () => {
    try {
      const res = await fetch('/api/ai/status');
      if (!res.ok) return;
      const data = (await res.json()) as AiQuotaStatusDTO;
      setQuotaStatus(data);
      setQuotaCountdown(data.soonestRetrySeconds ?? 0);
    } catch {
      // Ignore silent polling errors
    }
  };

  useEffect(() => {
    void fetchQuotaStatus();
    const poll = window.setInterval(() => {
      void fetchQuotaStatus();
    }, 30000);
    return () => window.clearInterval(poll);
  }, []);

  useEffect(() => {
    if (quotaCountdown <= 0) return;
    const tick = window.setInterval(() => {
      setQuotaCountdown((prev) => {
        if (prev <= 1) {
          void fetchQuotaStatus();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(tick);
  }, [quotaCountdown > 0]);

  const MIN_AI_GAP_MS = 4500;
  const MAX_429_RETRIES = 5;
  const MAX_TRANSIENT_RETRIES = 2;

  const sleepWithStop = async (ms: number, onTick?: (remainingSec: number) => void) => {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      if (stopRequestedRef.current) return false;
      const rem = Math.max(1, Math.ceil((end - Date.now()) / 1000));
      onTick?.(rem);
      await new Promise((r) => window.setTimeout(r, Math.min(500, end - Date.now())));
    }
    return !stopRequestedRef.current;
  };

  const postAiJson = async <T,>(
    url: string,
    body: Record<string, unknown>,
    fallbackError: string,
  ): Promise<T> => {
    let transientAttempt = 0;

    for (let attempt = 0; attempt <= MAX_429_RETRIES; attempt++) {
      const elapsed = Date.now() - lastAiCallAtRef.current;
      if (lastAiCallAtRef.current > 0 && elapsed < MIN_AI_GAP_MS) {
        const waitMs = MIN_AI_GAP_MS - elapsed;
        const ok = await sleepWithStop(waitMs);
        if (!ok) {
          throw new Error('Generación detenida por el usuario.');
        }
      }

      lastAiCallAtRef.current = Date.now();
      let response: Response;
      try {
        response = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        });
      } catch {
        if (transientAttempt < MAX_TRANSIENT_RETRIES) {
          transientAttempt += 1;
          const ok = await sleepWithStop(8000 * transientAttempt, (rem) => {
            setProgressText(
              `Corte momentáneo de red — reintentando automáticamente en ${rem} s (intento ${transientAttempt}/${MAX_TRANSIENT_RETRIES})...`,
            );
          });
          if (!ok) throw new Error('Generación detenida por el usuario.');
          continue;
        }
        throw new Error('Se perdió la conexión con el servidor. Pulsa «Reanudar» para continuar donde quedaste.');
      }

      const payload = (await response.json().catch(() => ({}))) as T & {
        error?: string;
        retryAfterSeconds?: number;
        quotaType?: 'daily' | 'minute';
      };

      if (response.ok) {
        void fetchQuotaStatus();
        return payload;
      }

      if (response.status === 429) {
        void fetchQuotaStatus();
      }

      if (response.status === 429 && payload.quotaType !== 'daily' && attempt < MAX_429_RETRIES) {
        const suggested =
          typeof payload.retryAfterSeconds === 'number' && payload.retryAfterSeconds > 0
            ? payload.retryAfterSeconds
            : 25;
        const backoffSec = Math.min(120, Math.max(suggested, 20 + attempt * 15));
        const ok = await sleepWithStop(backoffSec * 1000, (rem) => {
          setProgressText(
            `Límite temporal de IA — reanudando automáticamente en ${rem} s (intento ${attempt + 1}/${MAX_429_RETRIES})...`,
          );
        });
        if (!ok) {
          throw new Error('Generación detenida por el usuario.');
        }
        continue;
      }

      // Retry transient 500/502/503 responses automatically before pausing cleanly
      if (
        (response.status === 500 || response.status === 502 || response.status === 503) &&
        transientAttempt < MAX_TRANSIENT_RETRIES
      ) {
        transientAttempt += 1;
        const ok = await sleepWithStop(10000 * transientAttempt, (rem) => {
          setProgressText(
            `Respuesta inestable del servidor — reintentando en ${rem} s (intento ${transientAttempt}/${MAX_TRANSIENT_RETRIES})...`,
          );
        });
        if (!ok) throw new Error('Generación detenida por el usuario.');
        continue;
      }

      throw new Error(payload.error || `${fallbackError} (HTTP ${response.status})`);
    }
    throw new Error(fallbackError);
  };

  const isBusy =
    isPlanning ||
    isGeneratingQueue ||
    isFullAuto ||
    activeSingleId !== null ||
    isCleaningAll ||
    isFixerBusy ||
    repairingId !== null;

  const safeTargetCount = clampInt(targetChapterCount, 1, NOVEL_LIMITS.MAX_CHAPTERS);
  const safeMinWords = clampInt(minWordsPerChapter, CHAPTER_LIMITS.WORD_GOAL_MIN, 10000);
  const safeMaxWords = clampInt(
    Math.max(maxWordsPerChapter, safeMinWords),
    safeMinWords,
    12000,
  );
  const safeWordsRange = getWordRange(safeMinWords, safeMaxWords);
  const safeBatchSize = clampInt(batchSize, 1, 100);
  const overLimitCount = Math.max(0, sortedChapters.length - safeTargetCount);

  // Extract canon/rule directives automatically from the single unified prompt box
  const extractedRules = useMemo(
    () => extractRulesFromUnifiedPrompt(unifiedPrompt),
    [unifiedPrompt],
  );

  const charactersSummary = useMemo(() => {
    if (sortedChars.length === 0) return '';
    return sortedChars
      .map((c) => {
        const parts = [`- ${c.name} (${c.role})`];
        if (c.ageAppearance) parts.push(`Apariencia: ${c.ageAppearance}`);
        if (c.ability) parts.push(`Habilidad: ${c.ability}`);
        if (c.surfaceDesire) parts.push(`Deseo: ${c.surfaceDesire}`);
        if (c.woundSecret) parts.push(`Secreto/Herida: ${c.woundSecret}`);
        if (c.protagonistBond) parts.push(`Vínculo: ${c.protagonistBond}`);
        return parts.join(' | ');
      })
      .join('\n');
  }, [sortedChars]);

  const worldSummary = useMemo(() => {
    if (sortedWorld.length === 0) return '';
    return sortedWorld
      .map((w) => {
        const parts = [`- ${w.title} [${w.category}]`];
        if (w.rulesLimits) parts.push(`Reglas: ${w.rulesLimits}`);
        if (w.plotImpact) parts.push(`Impacto: ${w.plotImpact}`);
        return parts.join(' | ');
      })
      .join('\n');
  }, [sortedWorld]);

  const buildDefaultPromptFromNovel = () => {
    const lines: string[] = [];
    lines.push(`Título: ${novel.title}${novel.subtitle ? ` — ${novel.subtitle}` : ''}`);
    lines.push(`Género: ${novel.genre}`);
    if (novel.logline) lines.push(`\nLogline: ${novel.logline}`);
    if (novel.openingHook) lines.push(`\nGancho inicial: ${novel.openingHook}`);
    if (novel.centralConflict) lines.push(`\nConflicto central: ${novel.centralConflict}`);
    if (novel.theme) lines.push(`\nTema: ${novel.theme}`);

    const legacyCanon = loadCanonRules(novel.id).trim();
    if (legacyCanon) {
      lines.push(`\n=== REGLAS Y CANON ===\n${legacyCanon}`);
    }

    return lines.join('\n');
  };

  const loadFromNovel = () => {
    setUnifiedPrompt(buildDefaultPromptFromNovel());
    setErrorMsg(null);
    setBatchNotice(null);
  };

  // Load saved per-novel studio settings once per novel switch
  useEffect(() => {
    if (hasSeededPromptRef.current !== novel.id) {
      hasSeededPromptRef.current = novel.id;
      const saved = loadStudioConfig(novel.id);

      if (saved) {
        setUnifiedPrompt(
          typeof saved.unifiedPrompt === 'string' && saved.unifiedPrompt.trim()
            ? saved.unifiedPrompt
            : buildDefaultPromptFromNovel(),
        );
        if (saved.stylePreset) setStylePreset(saved.stylePreset);
        if (typeof saved.targetChapterCount === 'number') {
          setTargetChapterCount(clampInt(saved.targetChapterCount, 1, NOVEL_LIMITS.MAX_CHAPTERS));
        } else {
          setTargetChapterCount(DEFAULT_TOTAL_CHAPTERS);
        }
        const loadedMin =
          typeof saved.minWordsPerChapter === 'number'
            ? clampInt(saved.minWordsPerChapter, CHAPTER_LIMITS.WORD_GOAL_MIN, 10000)
            : DEFAULT_MIN_WORDS;
        const loadedMax =
          typeof saved.maxWordsPerChapter === 'number'
            ? clampInt(saved.maxWordsPerChapter, loadedMin, 12000)
            : Math.max(loadedMin, DEFAULT_MAX_WORDS);
        setMinWordsPerChapter(loadedMin);
        setMaxWordsPerChapter(loadedMax);
        setBatchSize(
          typeof saved.batchSize === 'number'
            ? clampInt(saved.batchSize, 1, 100)
            : DEFAULT_BATCH_SIZE,
        );
        if (typeof saved.autoAdjust === 'boolean') setAutoAdjust(saved.autoAdjust);
      } else {
        setUnifiedPrompt(buildDefaultPromptFromNovel());
        setTargetChapterCount(
          sortedChapters.length > DEFAULT_TOTAL_CHAPTERS
            ? sortedChapters.length
            : DEFAULT_TOTAL_CHAPTERS,
        );
        setMinWordsPerChapter(DEFAULT_MIN_WORDS);
        setMaxWordsPerChapter(DEFAULT_MAX_WORDS);
        setBatchSize(DEFAULT_BATCH_SIZE);
        setAutoAdjust(true);
      }

      setSelectedChapterId(sortedChapters[0]?.id ?? null);
      setJobMap({});
      setErrorMsg(null);
      setBatchNotice(null);
      setProgressText(null);
      setLastFailedChapterNum(null);
      setConfirmReset(false);
      const loadedLedger = loadCanonLedger(novel.id);
      setCanonLedger(loadedLedger);
      ledgerRef.current = loadedLedger;
    }
  }, [novel.id]);

  // Persist studio configuration & extracted canon rules automatically per novel
  useEffect(() => {
    if (hasSeededPromptRef.current !== novel.id) return;
    saveStudioConfig(novel.id, {
      unifiedPrompt,
      stylePreset,
      targetChapterCount: safeTargetCount,
      minWordsPerChapter: safeMinWords,
      maxWordsPerChapter: safeMaxWords,
      batchSize: safeBatchSize,
      autoAdjust,
    });
    saveCanonRules(novel.id, extractedRules);
  }, [
    novel.id,
    unifiedPrompt,
    stylePreset,
    safeTargetCount,
    safeMinWords,
    safeMaxWords,
    safeBatchSize,
    autoAdjust,
    extractedRules,
  ]);

  const auditReport = useMemo(
    () =>
      auditNovelChapters(
        sortedChapters,
        safeMinWords,
        extractedRules,
        unifiedPrompt,
        safeMaxWords,
      ),
    [sortedChapters, safeMinWords, safeMaxWords, extractedRules, unifiedPrompt],
  );

  const ledgerStats = useMemo(() => {
    const dead = new Set<string>();
    const resolved = new Set<string>();
    const states = new Set<string>();
    for (const e of canonLedger.entries) {
      e.deadOrEliminated.forEach((x) => dead.add(x.toLowerCase()));
      e.resolvedEvents.forEach((x) => resolved.add(x.toLowerCase()));
      e.activeStates.forEach((x) => states.add(x.toLowerCase()));
    }
    return {
      chapters: canonLedger.entries.length,
      dead: dead.size,
      resolved: resolved.size,
      states: states.size,
    };
  }, [canonLedger]);

  const commitCanonUpdate = (
    chapterNumber: number,
    chapterTitle: string,
    partial?: Partial<CanonEntry> | null,
  ) => {
    if (!partial) return;
    const hasUsefulData =
      Boolean(partial.summary?.trim()) ||
      Boolean(partial.timeline?.trim()) ||
      Boolean(partial.deadOrEliminated?.length) ||
      Boolean(partial.resolvedEvents?.length) ||
      Boolean(partial.activeStates?.length);
    if (!hasUsefulData) return;

    const next = upsertCanonEntry(ledgerRef.current, {
      chapterNumber,
      chapterTitle,
      timeline: partial.timeline ?? '',
      summary: partial.summary ?? '',
      deadOrEliminated: partial.deadOrEliminated ?? [],
      resolvedEvents: partial.resolvedEvents ?? [],
      activeStates: partial.activeStates ?? [],
      updatedAt: Date.now(),
    });
    ledgerRef.current = next;
    setCanonLedger(next);
    saveCanonLedger(novel.id, next);
  };

  const handleDeleteLedgerEntry = (chapterNumber: number) => {
    const next = removeCanonEntry(ledgerRef.current, chapterNumber);
    ledgerRef.current = next;
    setCanonLedger(next);
    saveCanonLedger(novel.id, next);
  };

  const handleClearLedger = () => {
    const empty = createEmptyLedger();
    ledgerRef.current = empty;
    setCanonLedger(empty);
    saveCanonLedger(novel.id, empty);
    setProgressText('Memoria de continuidad reiniciada.');
  };

  useEffect(() => {
    if (!selectedChapterId && sortedChapters.length > 0) {
      setSelectedChapterId(sortedChapters[0].id);
    } else if (
      selectedChapterId &&
      sortedChapters.length > 0 &&
      !sortedChapters.some((ch) => ch.id === selectedChapterId)
    ) {
      setSelectedChapterId(sortedChapters[0].id);
    }
  }, [sortedChapters, selectedChapterId]);

  const selectedChapter = useMemo(
    () => sortedChapters.find((c) => c.id === selectedChapterId) ?? null,
    [sortedChapters, selectedChapterId],
  );

  const selectedIdx = selectedChapter
    ? sortedChapters.findIndex((c) => c.id === selectedChapter.id)
    : -1;
  const nextChapterWithText = useMemo(() => {
    if (selectedIdx < 0) return null;
    return (
      sortedChapters
        .slice(selectedIdx + 1)
        .find((ch) => countWords(ch.content) > 0) ?? null
    );
  }, [sortedChapters, selectedIdx]);

  const isProtectedChapter = (c: ChapterItem) =>
    c.status === 'revisado' && countWords(c.content) > 0;

  const pendingChapters = useMemo(
    () => sortedChapters.filter((c) => countWords(c.content) === 0),
    [sortedChapters],
  );

  const partialChapters = useMemo(
    () =>
      sortedChapters.filter((c) => {
        const wc = countWords(c.content);
        return wc > 0 && wc < safeMinWords && !isProtectedChapter(c);
      }),
    [sortedChapters, safeMinWords],
  );

  const readyChapters = useMemo(
    () =>
      sortedChapters.filter((c) => {
        const wc = countWords(c.content);
        return isProtectedChapter(c) || (wc >= safeMinWords && wc <= safeMaxWords);
      }),
    [sortedChapters, safeMinWords, safeMaxWords],
  );

  const completedChapters = readyChapters.length;
  const writtenChaptersCount = sortedChapters.length - pendingChapters.length;

  // Find the FIRST chapter that needs work: either EMPTY (0 words) OR unreviewed PARTIAL (< safeMinWords)!
  // Reviewed/imported PDF chapters stay untouched so batch generation resumes cleanly at Cap. 23.
  const firstPendingOrderIndex = useMemo(() => {
    const idx = sortedChapters.findIndex((c) => {
      if (isProtectedChapter(c)) return false;
      const wc = countWords(c.content);
      return wc === 0 || wc < safeMinWords;
    });
    return idx >= 0 ? idx : sortedChapters.length;
  }, [sortedChapters, safeMinWords]);

  const firstWorkChapter = sortedChapters[firstPendingOrderIndex] ?? null;
  const firstWorkIsPartial = Boolean(
    firstWorkChapter &&
      !isProtectedChapter(firstWorkChapter) &&
      countWords(firstWorkChapter.content) > 0 &&
      countWords(firstWorkChapter.content) < safeMinWords,
  );

  const filteredQueueChapters = useMemo(() => {
    return sortedChapters
      .map((chap, idx) => ({ chap, idx }))
      .filter(({ chap }) => {
        const wc = countWords(chap.content);
        const protectedChap = isProtectedChapter(chap);
        if (queueFilter === 'empty') return wc === 0;
        if (queueFilter === 'partial') return !protectedChap && wc > 0 && wc < safeMinWords;
        if (queueFilter === 'ready')
          return protectedChap || (wc >= safeMinWords && wc <= safeMaxWords);
        if (queueFilter === 'incomplete')
          return !protectedChap && (wc === 0 || wc < safeMinWords || wc > safeMaxWords);
        return true;
      });
  }, [sortedChapters, queueFilter, safeMinWords, safeMaxWords]);

  const nextBatchStartNum = Math.min(safeTargetCount, firstPendingOrderIndex + 1);
  const nextBatchEndNum = Math.min(safeTargetCount, nextBatchStartNum + safeBatchSize - 1);
  const isAllDone = firstPendingOrderIndex >= safeTargetCount;
  const progressPct =
    safeTargetCount > 0 ? Math.min(100, Math.round((completedChapters / safeTargetCount) * 100)) : 0;
  const totalPlannedWords = Math.round(safeTargetCount * ((safeMinWords + safeMaxWords) / 2));
  const actualWrittenWords = sortedChapters.reduce((sum, ch) => sum + ch.wordCount, 0);
  const outOfRangeCount = useMemo(
    () =>
      sortedChapters.filter(
        (c) =>
          !isProtectedChapter(c) &&
          c.wordCount > 0 &&
          (c.wordCount < safeMinWords || c.wordCount > safeMaxWords),
      ).length,
    [sortedChapters, safeMinWords, safeMaxWords],
  );

  // Full continuity scan over ALL written chapters before resuming a batch or half-finished chapter
  const buildGlobalResumeSummary = (allList: ChapterItem[], upToIdxExclusive: number): string => {
    const ledgerText = formatLedgerForPrompt(ledgerRef.current, upToIdxExclusive + 1, 7000);
    const writtenPrior = allList
      .slice(0, upToIdxExclusive)
      .map((c, idx) => ({ c, num: idx + 1 }))
      .filter(({ c }) => countWords(c.content) > 0);
    const recentTail = writtenPrior
      .slice(-5)
      .map(({ c, num }) => {
        const cleanTail = c.content.trim().slice(-220).replace(/\s+/g, ' ');
        return `- Cap. ${num} (${c.title}): [${countWords(c.content)} pal.] cierra con: "${cleanTail}"`;
      })
      .join('\n');
    return [
      ledgerText,
      recentTail ? `Últimos capítulos redactados (para mantener continuidad exacta al reanudar):\n${recentTail}` : '',
    ]
      .filter(Boolean)
      .join('\n\n')
      .slice(0, 8500);
  };

  const setChapterJobStatus = (chapterId: string, status: JobStatus) => {
    setJobMap((prev) => ({ ...prev, [chapterId]: status }));
  };

  const handleStop = () => {
    stopRequestedRef.current = true;
    setProgressText('Deteniendo al finalizar el capítulo actual (todo lo anterior ya se guardó)...');
  };

  const handleTrimToTarget = async () => {
    if (overLimitCount <= 0 || isBusy) return;
    const toRemove = sortedChapters.slice(safeTargetCount).map((c) => c.id);
    await onDeleteChaptersBatch(toRemove);
    setProgressText(`Se recortó la escaleta exactamente a ${safeTargetCount} capítulos.`);
    setErrorMsg(null);
  };

  const handleResetAllChapters = async () => {
    if (sortedChapters.length === 0 || isBusy) return;
    const allIds = sortedChapters.map((c) => c.id);
    await onDeleteChaptersBatch(allIds);
    setSelectedChapterId(null);
    setJobMap({});
    setConfirmReset(false);
    setErrorMsg(null);
    setBatchNotice(null);
    setLastFailedChapterNum(null);
    setProgressText('Escaleta reiniciada. Ya puedes empezar la Tanda 1 (Caps. 1–20) limpia.');
  };

  const handleJumpToNextPending = () => {
    const nextChap = sortedChapters[firstPendingOrderIndex];
    if (nextChap) {
      setSelectedChapterId(nextChap.id);
      setRightTab('queue');
    }
  };

  // Plan outline ONLY up to targetOutlineCount (never tries to plan 800 chapters at once!)
  const planOutlineUpTo = async (
    baseList: ChapterItem[],
    targetOutlineCount: number,
  ): Promise<ChapterItem[]> => {
    const goalTotal = Math.min(safeTargetCount, targetOutlineCount);
    const allChapters: ChapterItem[] = [...baseList];
    let currentCount = allChapters.length;

    if (currentCount >= goalTotal) {
      return allChapters;
    }

    const rollingSummaries = allChapters.slice(-15).map((ch, idx) => {
      const num = allChapters.length - Math.min(15, allChapters.length) + idx + 1;
      return `Cap. ${num}: ${ch.title}${ch.cliffhanger ? ` (Cierre: ${ch.cliffhanger})` : ''}`;
    });

    while (currentCount < goalTotal && !stopRequestedRef.current) {
      const startChapter = currentCount + 1;
      const remaining = goalTotal - currentCount;
      const chunkSize = Math.min(20, remaining);
      const endChapter = startChapter + chunkSize - 1;

      setProgressText(
        `Paso 1/2 · Planificando escaleta Caps. ${startChapter}–${endChapter} (de ${safeTargetCount})...`,
      );

      let lastArcNumber = 1;
      for (const ch of allChapters) {
        const m = (ch.actPhase || '').match(/arco\s*(\d+)/i);
        if (m) {
          const n = Number(m[1]);
          if (Number.isFinite(n) && n > lastArcNumber) lastArcNumber = n;
        }
      }

      const payload = await postAiJson<OutlineResponseDTO & { error?: string }>(
        '/api/ai/outline',
        {
          storyPrompt: unifiedPrompt.trim(),
          totalChapters: safeTargetCount,
          startChapter,
          batchSize: chunkSize,
          wordsPerChapter: safeMinWords,
          maxWords: safeMaxWords,
          style: stylePreset,
          canonRules: extractedRules,
          canonLedgerSummary: formatLedgerForPrompt(ledgerRef.current, startChapter, 8500),
          lastArcNumber,
          charactersSummary,
          worldSummary,
          existingSummary: rollingSummaries.slice(-30).join('\n'),
        },
        'Error al planificar la escaleta',
      );

      const batchItems = (Array.isArray(payload.chapters) ? payload.chapters : []).slice(
        0,
        remaining,
      );
      if (batchItems.length === 0) {
        throw new Error('No se recibieron capítulos válidos en esta tanda de escaleta.');
      }

      const now = Date.now();
      const created: ChapterItem[] = batchItems.map((item, idx) => {
        const matchedChar = sortedChars.find(
          (c) => c.name.toLowerCase() === item.povName.toLowerCase(),
        );
        const order = currentCount + idx;
        return {
          id: generateId('chap'),
          ownerId,
          novelId: novel.id,
          actPhase: item.actPhase || `Capítulo ${order + 1}`,
          title: item.title || `Capítulo ${order + 1}`,
          povCharacterId: matchedChar?.id ?? '',
          povCharacterName: item.povName || sortedChars[0]?.name || '',
          sceneGoal: item.sceneGoal || '',
          conflict: item.conflict || '',
          cliffhanger: item.cliffhanger || '',
          status: 'esquema',
          wordGoal: safeMinWords,
          content: '',
          wordCount: 0,
          order,
          createdAt: now + idx,
          updatedAt: now + idx,
        };
      });

      await onAddGeneratedChapters(created);
      allChapters.push(...created);

      created.forEach((ch) => {
        rollingSummaries.push(
          `Cap. ${ch.order + 1}: ${ch.title}${ch.cliffhanger ? ` (Cierre: ${ch.cliffhanger})` : ''}`,
        );
      });

      if (!selectedChapterId && created[0]) {
        setSelectedChapterId(created[0].id);
      }

      currentCount += created.length;
    }

    return allChapters;
  };

  const handlePlanNextBatchOnly = async () => {
    if (!unifiedPrompt.trim()) {
      setErrorMsg('Pega primero tu historia completa en la caja principal.');
      return;
    }
    if (sortedChapters.length >= safeTargetCount) {
      setErrorMsg(`Ya tienes planificados los ${safeTargetCount} capítulos.`);
      return;
    }

    stopRequestedRef.current = false;
    setIsPlanning(true);
    setErrorMsg(null);
    setBatchNotice(null);

    try {
      const start = sortedChapters.length + 1;
      const targetEnd = Math.min(safeTargetCount, sortedChapters.length + safeBatchSize);
      const result = await planOutlineUpTo(sortedChapters, targetEnd);
      if (stopRequestedRef.current) {
        setProgressText('Planificación detenida. Los capítulos ya creados se guardaron.');
      } else {
        setProgressText(
          `Escaleta lista: Caps. ${start}–${result.length} agregados (${result.length}/${safeTargetCount} planificados).`,
        );
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Ocurrió un error al planificar la tanda.',
      );
      setProgressText(null);
    } finally {
      setIsPlanning(false);
    }
  };

  const adjustProseToTarget = async (
    initialContent: string,
    minWords: number,
    maxWords: number,
    chapter: ChapterItem,
    chapterLabel: string,
    previousExcerpt = '',
    chapterNumber = 1,
    resumeMode = false,
    extraContinuityContext = '',
  ): Promise<{ content: string; wordCount: number }> => {
    let content = initialContent.trim();
    let wc = countWords(content);
    let stalledCount = 0;
    const ledgerSummary =
      extraContinuityContext || formatLedgerForPrompt(ledgerRef.current, chapterNumber, 6500);
    const idealWords = Math.round((minWords + maxWords) / 2);

    const maxExpandPasses = minWords >= 4500 ? 10 : 6;
    const maxChunkWords = minWords >= 4500 ? 1400 : 800;

    // Phase 1: Expand cleanly if BELOW minWords (if resumeMode, continue STRICTLY from the exact end forward!)
    for (let pass = 0; pass < maxExpandPasses; pass++) {
      if (stopRequestedRef.current) break;
      if (wc >= minWords) break;

      const missing = Math.max(1, idealWords - wc);
      const chunkWords = Math.min(maxChunkWords, Math.max(180, missing));
      setProgressText(
        `${resumeMode ? 'Completando' : 'Ampliando'} ${chapterLabel}: ${wc.toLocaleString('es-ES')} → rango ${minWords.toLocaleString('es-ES')}–${maxWords.toLocaleString('es-ES')} pal. (pasada ${pass + 1})...`,
      );

      let payload: { content?: string; wordCount?: number; error?: string };
      try {
        payload = await postAiJson<{ content?: string; wordCount?: number; error?: string }>(
          '/api/ai/expand',
          {
            content,
            targetWords: idealWords,
            chunkWords,
            resumeMode,
            storyPrompt: unifiedPrompt.trim(),
            chapterTitle: chapter.title,
            sceneGoal: chapter.sceneGoal,
            style: stylePreset,
            canonRules: extractedRules,
            canonLedgerSummary: ledgerSummary,
          },
          'Error al ampliar o continuar el capítulo',
        );
      } catch (err) {
        await onSaveChapterProse({
          ...chapter,
          wordGoal: minWords,
          content,
          wordCount: wc,
          status: 'borrador',
          updatedAt: Date.now(),
        });
        throw err;
      }

      if (!payload.content) {
        throw new Error(payload.error || 'El modelo devolvió un texto vacío al ampliar el capítulo.');
      }

      const nextContent = payload.content.trim();
      const nextWc = countWords(nextContent);
      const gained = nextWc - wc;

      if (gained > 0) {
        content = nextContent;
        wc = nextWc;
        stalledCount = gained < 30 ? stalledCount + 1 : 0;
        await onSaveChapterProse({
          ...chapter,
          wordGoal: minWords,
          content,
          wordCount: wc,
          status: 'borrador',
          updatedAt: Date.now(),
        });
      } else {
        stalledCount += 1;
      }

      if (stalledCount >= 2) break;
    }

    // Phase 2: Trim strictly if ABOVE maxWords (up to 4 fast surgical middle-section passes targeting midpoint!)
    for (let pass = 0; pass < 4; pass++) {
      if (stopRequestedRef.current) break;
      if (wc <= maxWords) break;

      const trimGoal = Math.min(maxWords - 120, Math.max(minWords + 100, idealWords));
      const diff = wc - trimGoal;
      const mode = diff <= 220 ? 'tail' : 'trim';
      setProgressText(
        `Recortando ${chapterLabel}: ${wc.toLocaleString('es-ES')} → máx. ${maxWords.toLocaleString('es-ES')} pal. (pasada ${pass + 1}/4)...`,
      );

      let payload: { content?: string; wordCount?: number; error?: string };
      try {
        payload = await postAiJson<{ content?: string; wordCount?: number; error?: string }>(
          '/api/ai/adjust',
          {
            content,
            targetWords: trimGoal,
            mode,
            direction: 'trim',
            style: stylePreset,
            canonRules: extractedRules,
            previousExcerpt,
          },
          'Error al recortar exceso de palabras',
        );
      } catch (err) {
        // Don't fail the whole batch on a trim timeout — apply safe deterministic cap below
        break;
      }

      if (!payload.content) break;

      const nextContent = sanitizeChapterProse(payload.content.trim(), previousExcerpt).text;
      const nextWc = countWords(nextContent);
      if (nextWc < wc && nextWc >= Math.max(100, minWords - 180)) {
        content = nextContent;
        wc = nextWc;
        await onSaveChapterProse({
          ...chapter,
          wordGoal: minWords,
          content,
          wordCount: wc,
          status: 'borrador',
          updatedAt: Date.now(),
        });
      } else {
        break;
      }
    }

    // Phase 3: Deterministic hard ceiling guardrail so NO chapter can EVER exceed maxWords!
    if (wc > maxWords) {
      content = trimProseToMaxWordsCleanly(content, maxWords, minWords);
      wc = countWords(content);
    }

    return { content, wordCount: wc };
  };

  const generateSingleChapterInternal = async (
    chapter: ChapterItem,
    chapterIndex: number,
    totalCount: number,
    previousContent: string,
    nextChapter: ChapterItem | null,
    batchLabel?: string,
  ): Promise<ChapterItem> => {
    const minGoal = safeMinWords;
    const maxGoal = safeMaxWords;
    setChapterJobStatus(chapter.id, 'generating');
    setProgressText(
      `${batchLabel ? `${batchLabel} · ` : ''}Redactando Cap. ${chapterIndex + 1} de ${totalCount}: «${chapter.title}» (${minGoal.toLocaleString('es-ES')}–${maxGoal.toLocaleString('es-ES')} pal.)...`,
    );

    const previousExcerpt = previousContent.trim()
      ? previousContent.trim().slice(-1800)
      : '';

    const nextChapterHint = nextChapter
      ? `Capítulo ${chapterIndex + 2}: ${nextChapter.title} — ${nextChapter.sceneGoal}`
      : '';

    const chapterNumber = chapterIndex + 1;
    const canonLedgerSummary = formatLedgerForPrompt(ledgerRef.current, chapterNumber, 8500);
    const arcGuard = buildArcGuard(unifiedPrompt, chapterNumber);

    const payload = await postAiJson<{
      content?: string;
      wordCount?: number;
      canonUpdate?: Partial<CanonEntry> | null;
      fixes?: string[];
      foreignTokens?: string[];
      error?: string;
    }>(
      '/api/ai/chapter',
      {
        storyPrompt: unifiedPrompt.trim(),
        chapterNumber,
        totalChapters: Math.max(totalCount, safeTargetCount),
        targetWords: minGoal,
        maxWords: maxGoal,
        actPhase: chapter.actPhase,
        chapterTitle: chapter.title,
        povName: chapter.povCharacterName || sortedChars[0]?.name || '',
        sceneGoal: chapter.sceneGoal,
        conflict: chapter.conflict,
        cliffhanger: chapter.cliffhanger,
        style: stylePreset,
        canonRules: extractedRules,
        canonLedgerSummary,
        arcGuard,
        charactersSummary,
        worldSummary,
        previousExcerpt,
        nextChapterHint,
      },
      `Error al redactar el capítulo ${chapterNumber}`,
    );

    if (!payload.content) {
      throw new Error(payload.error || `El modelo devolvió un capítulo vacío (${chapterNumber}).`);
    }

    let finalContent = sanitizeChapterProse(payload.content, previousExcerpt).text;
    let finalWordCount = countWords(finalContent);

    commitCanonUpdate(chapterNumber, chapter.title, payload.canonUpdate);

    // Save immediately after first pass so nothing is ever lost
    await onSaveChapterProse({
      ...chapter,
      wordGoal: minGoal,
      content: finalContent,
      wordCount: finalWordCount,
      status: 'borrador',
      updatedAt: Date.now(),
    });

    if (
      autoAdjust &&
      (finalWordCount < minGoal || finalWordCount > maxGoal) &&
      !stopRequestedRef.current
    ) {
      setChapterJobStatus(chapter.id, 'adjusting');
      const adjusted = await adjustProseToTarget(
        finalContent,
        minGoal,
        maxGoal,
        chapter,
        `Cap. ${chapterNumber}`,
        previousExcerpt,
        chapterNumber,
      );
      finalContent = sanitizeChapterProse(adjusted.content, previousExcerpt).text;
      finalWordCount = countWords(finalContent);
    }

    // Absolute hard cap even if autoAdjust is toggled off
    if (finalWordCount > maxGoal) {
      finalContent = trimProseToMaxWordsCleanly(finalContent, maxGoal, minGoal);
      finalWordCount = countWords(finalContent);
    }

    const updated: ChapterItem = {
      ...chapter,
      wordGoal: minGoal,
      content: finalContent,
      wordCount: finalWordCount,
      status: 'borrador',
      updatedAt: Date.now(),
    };

    await onSaveChapterProse(updated);
    setChapterJobStatus(chapter.id, 'done');
    return updated;
  };

  // Run EXACTLY up to `maxToWrite` chapters (e.g. 20), then pause cleanly so user can click "Continuar"!
  const runNextBatch = async () => {
    if (!unifiedPrompt.trim()) {
      setErrorMsg('Pega primero tu historia completa en la caja principal.');
      return;
    }

    stopRequestedRef.current = false;
    setIsFullAuto(true);
    setIsGeneratingQueue(true);
    setErrorMsg(null);
    setBatchNotice(null);
    setLastFailedChapterNum(null);

    const startIdx = firstPendingOrderIndex;
    if (startIdx >= safeTargetCount) {
      setBatchNotice({
        kind: 'done',
        message: `¡Todos los ${safeTargetCount} capítulos ya están redactados!`,
      });
      setIsFullAuto(false);
      setIsGeneratingQueue(false);
      return;
    }

    const batchStartNum = startIdx + 1;
    const batchTargetEndNum = Math.min(safeTargetCount, startIdx + safeBatchSize);
    const maxForThisBatch = batchTargetEndNum - startIdx;
    let lastCompletedNum = startIdx;
    let writtenCount = 0;

    try {
      // 1. Ensure outline exists ONLY for this batch (e.g. Caps. 1–20, then 21–40...)
      const fullList =
        sortedChapters.length < batchTargetEndNum
          ? await planOutlineUpTo(sortedChapters, batchTargetEndNum)
          : sortedChapters;

      if (stopRequestedRef.current) {
        setBatchNotice({
          kind: 'paused',
          message: `Proceso detenido en la escaleta. Los ${fullList.length} capítulos planificados ya están guardados.`,
        });
        return;
      }

      // 2. Write or RESUME half-finished chapters sequentially from startIdx up to batchTargetEndNum
      const latestContent = new Map<string, string>();
      fullList.forEach((ch) => latestContent.set(ch.id, ch.content));

      // Analyze full continuity across all existing prior chapters before resuming
      const initialBrief = buildGlobalResumeSummary(fullList, startIdx);
      if (startIdx > 0 && initialBrief) {
        setProgressText(
          `Analizando continuidad de los ${startIdx} capítulos previos antes de reanudar el Cap. ${batchStartNum}...`,
        );
      }

      for (let i = startIdx; i < Math.min(fullList.length, batchTargetEndNum); i++) {
        if (stopRequestedRef.current) break;
        const chap = fullList[i];
        const existingContent = (latestContent.get(chap.id) ?? '').trim();
        const existingWc = countWords(existingContent);

        // Skip chapters already COMPLETE inside the valid range or protected (revisado / PDF importado)
        if (existingWc >= safeMinWords || (chap.status === 'revisado' && existingWc > 0)) {
          lastCompletedNum = i + 1;
          continue;
        }

        const prevChap = i > 0 ? fullList[i - 1] : null;
        const prevContent = prevChap ? latestContent.get(prevChap.id) ?? '' : '';
        const nextChap = i < fullList.length - 1 ? fullList[i + 1] : null;

        setSelectedChapterId(chap.id);
        const batchStepLabel = `Tanda ${writtenCount + 1}/${maxForThisBatch}`;

        try {
          if (existingWc > 0 && existingWc < safeMinWords) {
            // PARTIAL CHAPTER (e.g. interrupted by quota limit at Cap. 43): continue right where it stopped!
            setChapterJobStatus(chap.id, 'adjusting');
            setProgressText(
              `${batchStepLabel} · Reanudando Cap. ${i + 1} desde donde quedó (${existingWc.toLocaleString('es-ES')} → ${safeMinWords.toLocaleString('es-ES')}–${safeMaxWords.toLocaleString('es-ES')} pal.)...`,
            );
            const resumeContinuity = buildGlobalResumeSummary(
              fullList.map((c) => ({ ...c, content: latestContent.get(c.id) ?? c.content })),
              i,
            );
            const prevExcerpt = prevContent.trim() ? prevContent.trim().slice(-1800) : '';
            const resumed = await adjustProseToTarget(
              existingContent,
              safeMinWords,
              safeMaxWords,
              chap,
              `Cap. ${i + 1} (reanudado)`,
              prevExcerpt,
              i + 1,
              true,
              resumeContinuity,
            );
            const cleanResumed = sanitizeChapterProse(resumed.content, prevExcerpt).text;
            const cleanWc = countWords(cleanResumed);
            const updated: ChapterItem = {
              ...chap,
              wordGoal: safeMinWords,
              content: cleanResumed,
              wordCount: cleanWc,
              status: 'borrador',
              updatedAt: Date.now(),
            };
            await onSaveChapterProse(updated);
            setChapterJobStatus(chap.id, 'done');
            latestContent.set(chap.id, updated.content);
          } else {
            // Empty chapter: generate fresh with full continuity context
            const updated = await generateSingleChapterInternal(
              chap,
              i,
              safeTargetCount,
              prevContent,
              nextChap,
              batchStepLabel,
            );
            latestContent.set(chap.id, updated.content);
          }
          writtenCount += 1;
          lastCompletedNum = i + 1;
        } catch (chapErr) {
          setChapterJobStatus(chap.id, 'error');
          setLastFailedChapterNum(i + 1);
          const msg = chapErr instanceof Error ? chapErr.message : 'Error inesperado.';
          setErrorMsg(
            `Se detuvo en el Cap. ${i + 1}: ${msg} Los capítulos anteriores y el avance actual están guardados. Cuando esté listo, pulsa «Reanudar» para continuar exactamente en el Cap. ${i + 1}.`,
          );
          setBatchNotice({
            kind: 'error',
            message: `Pausado en Cap. ${i + 1} de ${safeTargetCount}. Se completaron ${writtenCount} capítulo(s) en esta tanda.`,
            nextLabel: `Reanudar Cap. ${i + 1}`,
          });
          setProgressText(null);
          return;
        }
      }

      if (stopRequestedRef.current) {
        setBatchNotice({
          kind: 'paused',
          message: `Tanda pausada tras guardar el Cap. ${lastCompletedNum} (${writtenCount} capítulo(s) escritos en esta tanda).`,
          nextLabel:
            lastCompletedNum < safeTargetCount
              ? `Continuar desde Cap. ${lastCompletedNum + 1}`
              : undefined,
        });
      } else if (lastCompletedNum >= safeTargetCount) {
        setBatchNotice({
          kind: 'done',
          message: `¡Novela completa! Se terminaron los ${safeTargetCount} capítulos (${safeMinWords.toLocaleString('es-ES')}–${safeMaxWords.toLocaleString('es-ES')} pal./cap.).`,
        });
      } else {
        const nextStart = lastCompletedNum + 1;
        const nextEnd = Math.min(safeTargetCount, nextStart + safeBatchSize - 1);
        setBatchNotice({
          kind: 'done',
          message: `Tanda completada: Caps. ${batchStartNum}–${lastCompletedNum} guardados (${writtenCount} escritos). Siguiente tanda lista: Caps. ${nextStart}–${nextEnd}.`,
          nextLabel: `Continuar Caps. ${nextStart}–${nextEnd}`,
        });
      }
      setProgressText(null);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Error durante la tanda automática.',
      );
      setProgressText(null);
    } finally {
      setIsFullAuto(false);
      setIsGeneratingQueue(false);
    }
  };

  const handleGenerateOne = async (chapter: ChapterItem) => {
    if (!unifiedPrompt.trim()) {
      setErrorMsg('Pega primero tu historia completa en la caja principal.');
      return;
    }

    const idx = sortedChapters.findIndex((c) => c.id === chapter.id);
    if (idx === -1) return;

    stopRequestedRef.current = false;
    setActiveSingleId(chapter.id);
    setSelectedChapterId(chapter.id);
    setErrorMsg(null);

    try {
      const prevContent = idx > 0 ? sortedChapters[idx - 1].content : '';
      const nextChap = idx < sortedChapters.length - 1 ? sortedChapters[idx + 1] : null;
      const updated = await generateSingleChapterInternal(
        chapter,
        idx,
        Math.max(sortedChapters.length, safeTargetCount),
        prevContent,
        nextChap,
      );
      setProgressText(
        `Capítulo ${idx + 1} listo (${updated.wordCount.toLocaleString('es-ES')} palabras, rango ${safeMinWords.toLocaleString('es-ES')}–${safeMaxWords.toLocaleString('es-ES')}).`,
      );
    } catch (err) {
      setChapterJobStatus(chapter.id, 'error');
      setErrorMsg(err instanceof Error ? err.message : 'No se pudo generar el capítulo.');
      setProgressText(null);
    } finally {
      setActiveSingleId(null);
    }
  };

  const handleAdjustExisting = async (chapter: ChapterItem) => {
    const wc = countWords(chapter.content);
    if (wc === 0) return;

    stopRequestedRef.current = false;
    setActiveSingleId(chapter.id);
    setErrorMsg(null);
    setChapterJobStatus(chapter.id, 'adjusting');
    setProgressText(
      `Ajustando «${chapter.title}» de ${wc.toLocaleString('es-ES')} a ${safeMinWords.toLocaleString('es-ES')}–${safeMaxWords.toLocaleString('es-ES')} pal...`,
    );

    try {
      const idx = sortedChapters.findIndex((c) => c.id === chapter.id);
      const prevExcerpt = idx > 0 ? sortedChapters[idx - 1].content.trim().slice(-1800) : '';
      const adjusted = await adjustProseToTarget(
        chapter.content,
        safeMinWords,
        safeMaxWords,
        chapter,
        `«${chapter.title}»`,
        prevExcerpt,
        idx >= 0 ? idx + 1 : 1,
      );
      const cleanText = sanitizeChapterProse(adjusted.content, prevExcerpt).text;
      const cleanWc = countWords(cleanText);
      const updated: ChapterItem = {
        ...chapter,
        wordGoal: safeMinWords,
        content: cleanText,
        wordCount: cleanWc,
        updatedAt: Date.now(),
      };
      await onSaveChapterProse(updated);
      setChapterJobStatus(chapter.id, 'done');
      setProgressText(
        `Ajuste finalizado: ${cleanWc.toLocaleString('es-ES')} pal. (rango ${safeMinWords.toLocaleString('es-ES')}–${safeMaxWords.toLocaleString('es-ES')}).`,
      );
    } catch (err) {
      setChapterJobStatus(chapter.id, 'error');
      setErrorMsg(err instanceof Error ? err.message : 'No se pudo ajustar el capítulo.');
      setProgressText(null);
    } finally {
      setActiveSingleId(null);
    }
  };

  const handleResumeSinglePartial = async (chapter: ChapterItem) => {
    const wc = countWords(chapter.content);
    if (wc === 0 || wc >= safeMinWords || isProtectedChapter(chapter)) return;

    stopRequestedRef.current = false;
    setActiveSingleId(chapter.id);
    setSelectedChapterId(chapter.id);
    setErrorMsg(null);
    setChapterJobStatus(chapter.id, 'adjusting');

    const idx = sortedChapters.findIndex((c) => c.id === chapter.id);
    const chapNum = idx >= 0 ? idx + 1 : 1;
    setProgressText(
      `Analizando continuidad de capítulos previos y continuando Cap. ${chapNum} (${wc.toLocaleString('es-ES')} pal. parciales)...`,
    );

    try {
      const prevExcerpt = idx > 0 ? sortedChapters[idx - 1].content.trim().slice(-1800) : '';
      const resumeContinuity = idx >= 0 ? buildGlobalResumeSummary(sortedChapters, idx) : '';
      const adjusted = await adjustProseToTarget(
        chapter.content,
        safeMinWords,
        safeMaxWords,
        chapter,
        `Cap. ${chapNum}: «${chapter.title}»`,
        prevExcerpt,
        chapNum,
        true,
        resumeContinuity,
      );
      const cleanText = sanitizeChapterProse(adjusted.content, prevExcerpt).text;
      const cleanWc = countWords(cleanText);
      const isComplete = cleanWc >= safeMinWords && cleanWc <= safeMaxWords;
      await onSaveChapterProse({
        ...chapter,
        wordGoal: safeMinWords,
        content: cleanText,
        wordCount: cleanWc,
        status: isComplete ? 'revisado' : 'borrador',
        updatedAt: Date.now(),
      });
      setChapterJobStatus(chapter.id, isComplete ? 'done' : 'idle');
      setProgressText(
        isComplete
          ? `Cap. ${chapNum} completado desde donde quedó (${cleanWc.toLocaleString('es-ES')} pal., rango ${safeMinWords.toLocaleString('es-ES')}–${safeMaxWords.toLocaleString('es-ES')}).`
          : `Cap. ${chapNum} avanzado a ${cleanWc.toLocaleString('es-ES')} pal. (meta ${safeMinWords.toLocaleString('es-ES')}–${safeMaxWords.toLocaleString('es-ES')}).`,
      );
    } catch (err) {
      setChapterJobStatus(chapter.id, 'error');
      setErrorMsg(
        err instanceof Error
          ? err.message
          : `No se pudo continuar el Cap. ${chapNum}. Todo lo escrito quedó guardado.`,
      );
      setProgressText(null);
    } finally {
      setActiveSingleId(null);
    }
  };

  const handleAutoCleanAll = async () => {
    if (isBusy || sortedChapters.length === 0) return;
    setIsCleaningAll(true);
    setErrorMsg(null);
    let cleanedChapters = 0;
    let totalFixes = 0;
    const latestContents: string[] = sortedChapters.map((c) => c.content);

    try {
      for (let i = 0; i < sortedChapters.length; i++) {
        const chap = sortedChapters[i];
        if (!chap.content.trim()) continue;
        const prevContent = i > 0 ? latestContents[i - 1] : '';
        const result = applyDeterministicTextFixes(chap.content, prevContent);
        const fixCount = result.sanitizerFixes.length + result.totalReplacements;
        if (fixCount > 0 && result.text !== chap.content.trim()) {
          latestContents[i] = result.text;
          await onSaveChapterProse({
            ...chap,
            content: result.text,
            wordCount: countWords(result.text),
            updatedAt: Date.now(),
          });
          cleanedChapters += 1;
          totalFixes += fixCount;
        }
      }

      if (cleanedChapters > 0) {
        setProgressText(
          `Limpieza completada: ${cleanedChapters} capítulo(s) limpiado(s) (${totalFixes} corrección(es) automática(s)).`,
        );
      } else {
        setProgressText('No había notas internas, separadores duplicados ni erratas automáticas.');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error al ejecutar la limpieza automática.');
    } finally {
      setIsCleaningAll(false);
    }
  };

  const handleRepairChapterWithAi = async (summary: AuditChapterSummary) => {
    const chapIndex = sortedChapters.findIndex((c) => c.id === summary.chapterId);
    if (chapIndex === -1 || isBusy) return;
    const chap = sortedChapters[chapIndex];
    if (!chap.content.trim()) return;

    stopRequestedRef.current = false;
    setRepairingId(chap.id);
    setSelectedChapterId(chap.id);
    setErrorMsg(null);
    setProgressText(
      `Corrigiendo con IA el Cap. ${summary.chapterNumber}: «${chap.title}» (${summary.issues.length} hallazgo(s))...`,
    );

    try {
      const prevExcerpt =
        chapIndex > 0 ? sortedChapters[chapIndex - 1].content.trim().slice(-1800) : '';
      const payload = await postAiJson<{
        content?: string;
        wordCount?: number;
        foreignTokens?: string[];
        error?: string;
      }>(
        '/api/ai/repair',
        {
          content: chap.content,
          chapterNumber: summary.chapterNumber,
          chapterTitle: chap.title,
          targetWords: chap.wordGoal || safeMinWords,
          preserveLength: true,
          canonRules: extractedRules,
          style: stylePreset,
          previousExcerpt: prevExcerpt,
          issues: summary.issues
            .filter((it) => it.type !== 'arc_regression' && it.type !== 'word_drift')
            .map((it) => ({
              label: it.label,
              detail: it.detail,
              snippet: it.snippet,
            })),
        },
        `No se pudo corregir el capítulo ${summary.chapterNumber}`,
      );

      if (!payload.content) {
        throw new Error(payload.error || 'El modelo devolvió un texto vacío al corregir.');
      }

      const cleaned = sanitizeChapterProse(payload.content, prevExcerpt).text;
      const wc = countWords(cleaned);
      await onSaveChapterProse({
        ...chap,
        content: cleaned,
        wordCount: wc,
        updatedAt: Date.now(),
      });

      const leftForeign = payload.foreignTokens?.length ?? 0;
      setProgressText(
        leftForeign > 0
          ? `Cap. ${summary.chapterNumber} actualizado (${wc.toLocaleString('es-ES')} pal.). Aún quedan ${leftForeign} palabra(s) extranjeras — revisa la auditoría.`
          : `Cap. ${summary.chapterNumber} corregido y guardado (${wc.toLocaleString('es-ES')} pal.).`,
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : `No se pudo corregir el Cap. ${summary.chapterNumber}.`,
      );
      setProgressText(null);
    } finally {
      setRepairingId(null);
    }
  };

  const handleCopyChapter = async (chapter: ChapterItem) => {
    if (!chapter.content.trim()) return;
    try {
      await navigator.clipboard.writeText(chapter.content.trim());
      setCopiedId(chapter.id);
      window.setTimeout(() => setCopiedId(null), 1800);
    } catch {
      setErrorMsg('No se pudo copiar al portapapeles.');
    }
  };

  const getStatusLabel = (chap: ChapterItem) => {
    const job = jobMap[chap.id];
    if (job === 'generating') return 'Redactando...';
    if (job === 'adjusting') return 'Completando...';
    if (job === 'error') return 'Error';
    if (chap.wordCount === 0) return 'En cola';
    if (isProtectedChapter(chap)) return 'Revisado';
    if (chap.wordCount >= safeMinWords && chap.wordCount <= safeMaxWords) return 'Listo';
    return chap.wordCount < safeMinWords ? 'Parcial' : 'Largo';
  };

  const primaryActionLabel = isAllDone
    ? `¡${safeTargetCount} capítulos completados!`
    : firstWorkIsPartial
      ? `Reanudar Cap. ${nextBatchStartNum} (parcial) hasta ${nextBatchEndNum}`
      : lastFailedChapterNum !== null
        ? `Reanudar tanda desde Cap. ${lastFailedChapterNum} (hasta ${Math.min(safeTargetCount, lastFailedChapterNum + safeBatchSize - 1)})`
        : completedChapters === 0
          ? `Iniciar tanda: Caps. ${nextBatchStartNum}–${nextBatchEndNum}`
          : `Continuar tanda: Caps. ${nextBatchStartNum}–${nextBatchEndNum}`;

  return (
    <main className="max-w-[1440px] mx-auto px-4 sm:px-8 py-8 space-y-8">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4 pb-6 border-b border-zinc-200">
        <div>
          <p className="text-xs font-medium text-[#C81E3A]">
            Estudio IA · Generación por tandas con pausa y reanudación exacta
          </p>
          <h1 className="font-display text-3xl font-semibold text-[#141413] mt-1">
            Redacta tu novela en tandas de {safeBatchSize} capítulos
          </h1>
          <p className="text-sm text-zinc-600 mt-1 max-w-2xl">
            Todo en <strong className="font-medium text-[#141413]">una sola caja</strong>: historia,
            arcos, reglas y canon. Cada tanda guarda exactamente{' '}
            <span className="font-mono-num">{safeBatchSize}</span> capítulos entre{' '}
            <span className="font-mono-num">
              {safeMinWords.toLocaleString('es-ES')}–{safeMaxWords.toLocaleString('es-ES')}
            </span>{' '}
            palabras y se detiene limpia para que continúes cuando quieras.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={loadFromNovel}
            disabled={isBusy}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs sm:text-sm font-medium bg-white border border-zinc-200 text-[#141413] rounded-lg hover:bg-zinc-50 transition-colors disabled:opacity-50 cursor-pointer"
          >
            <BookOpen className="w-4 h-4 text-[#C81E3A]" />
            <span>Cargar datos de la novela</span>
          </button>

          <button
            type="button"
            onClick={onExportMarkdown}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs sm:text-sm font-medium bg-[#141413] text-white rounded-lg hover:bg-zinc-800 transition-colors cursor-pointer"
          >
            <Download className="w-4 h-4" />
            <span>Exportar (.md)</span>
          </button>
        </div>
      </div>

      {/* Over-limit Warning Banner */}
      {overLimitCount > 0 && (
        <div className="bg-amber-50 border border-amber-300 text-amber-950 rounded-xl px-4 py-3.5 text-sm flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-2.5">
            <AlertCircle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            <span>
              Tienes <strong className="font-mono-num">{sortedChapters.length}</strong> capítulos,
              pero tu total está fijado en{' '}
              <strong className="font-mono-num">{safeTargetCount}</strong>. Sobran{' '}
              <strong className="font-mono-num">{overLimitCount}</strong> capítulos.
            </span>
          </div>
          <button
            type="button"
            disabled={isBusy}
            onClick={handleTrimToTarget}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium bg-amber-900 text-white rounded-lg hover:bg-amber-950 transition-colors disabled:opacity-50 cursor-pointer"
          >
            <Scissors className="w-3.5 h-3.5" />
            <span>Recortar a {safeTargetCount} capítulos</span>
          </button>
        </div>
      )}

      {/* Real-Time AI Quota Monitor Bar */}
      {quotaStatus && (
        <section
          className={`rounded-xl px-4 py-3.5 border flex flex-wrap items-center justify-between gap-4 text-xs sm:text-sm ${
            !quotaStatus.aiConfigured
              ? 'bg-red-50 border-red-300 text-red-950'
              : quotaStatus.allBlocked || quotaCountdown > 0
                ? 'bg-amber-50 border-amber-300 text-amber-950'
                : 'bg-emerald-50/70 border-emerald-200 text-emerald-950'
          }`}
        >
          <div className="flex items-start gap-2.5 min-w-0 flex-1">
            {!quotaStatus.aiConfigured ? (
              <AlertCircle className="w-4 h-4 text-[#C81E3A] shrink-0 mt-0.5" />
            ) : quotaStatus.allBlocked || quotaCountdown > 0 ? (
              <Clock className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            ) : (
              <ShieldCheck className="w-4 h-4 text-[#2F5D50] shrink-0 mt-0.5" />
            )}
            <div className="min-w-0 space-y-1">
              {!quotaStatus.aiConfigured ? (
                <p className="font-medium">
                  La IA del servidor aún no está configurada. Verifica la clave API en el entorno.
                </p>
              ) : quotaStatus.allBlocked || quotaCountdown > 0 ? (
                <p className="font-medium">
                  Límite {quotaStatus.quotaType === 'daily' ? 'diario gratuito' : 'temporal'} alcanzado ·{' '}
                  <span className="font-mono-num font-semibold">
                    Podrás reintentar en {formatCountdown(quotaCountdown || quotaStatus.soonestRetrySeconds)}
                  </span>{' '}
                  — todo lo escrito (incluidos parciales) quedó guardado.
                </p>
              ) : (
                <p className="font-medium">
                  IA lista ·{' '}
                  <span className="font-mono-num font-semibold">
                    ~{quotaStatus.estimatedChaptersRemaining} cap(s). estimados restantes
                  </span>{' '}
                  hoy ({quotaStatus.estimatedRemainingCalls} llamadas estimadas ·{' '}
                  {quotaStatus.totalCallsToday} usadas hoy)
                  {quotaStatus.anyCalibrated ? ' · calibrado real' : ''}
                </p>
              )}
              {quotaStatus.models.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  {quotaStatus.models.map((m) => (
                    <span
                      key={m.model}
                      className={`text-[11px] font-mono-num px-2 py-0.5 rounded-md border ${
                        m.status === 'ready'
                          ? 'bg-white/90 border-emerald-200 text-emerald-900'
                          : 'bg-white/90 border-amber-300 text-amber-900'
                      }`}
                    >
                      {m.model}:{' '}
                      {m.status === 'ready'
                        ? `${m.estimatedRemainingCalls} rest.`
                        : `espera ${formatCountdown(m.retryAfterSeconds)}`}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={() => void fetchQuotaStatus()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white border border-zinc-200 text-[#141413] rounded-lg hover:bg-zinc-50 transition-colors shrink-0 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Actualizar</span>
          </button>
        </section>
      )}

      {/* Stats Strip */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-zinc-200 rounded-xl p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs text-zinc-500">Progreso total</p>
            <span className="text-[11px] font-mono-num font-semibold text-[#C81E3A]">
              {progressPct}%
            </span>
          </div>
          <p className="font-mono-num text-xl font-semibold text-[#141413] mt-1">
            {completedChapters} / {safeTargetCount}
          </p>
          <div className="w-full h-1.5 bg-zinc-100 rounded-full overflow-hidden mt-2">
            <div
              className="h-full bg-[#C81E3A] rounded-full transition-all duration-300"
              style={{ width: `${progressPct}%` }}
            />
          </div>
          <p className="text-[11px] text-zinc-500 mt-1.5 font-mono-num">
            {partialChapters.length > 0
              ? `${partialChapters.length} parcial(es) · ${pendingChapters.length} vacíos`
              : `${writtenChaptersCount} redactados · ${sortedChapters.length} plan.`}
          </p>
        </div>
        <div className="bg-white border border-zinc-200 rounded-xl p-4">
          <p className="text-xs text-zinc-500">Siguiente tanda</p>
          <p className="font-mono-num text-xl font-semibold text-[#C81E3A] mt-1">
            {isAllDone ? 'Listo' : `Caps. ${nextBatchStartNum}–${nextBatchEndNum}`}
          </p>
          <p className="text-[11px] text-zinc-500 mt-0.5 font-mono-num">
            {firstWorkIsPartial
              ? `Continúa Cap. ${nextBatchStartNum} parcial`
              : `Tanda de ${safeBatchSize} capítulos`}
          </p>
        </div>
        <div className="bg-white border border-zinc-200 rounded-xl p-4">
          <p className="text-xs text-zinc-500">Rango estricto / cap.</p>
          <p className="font-mono-num text-xl font-semibold text-[#141413] mt-1">
            {safeMinWords.toLocaleString('es-ES')}–{safeMaxWords.toLocaleString('es-ES')}
          </p>
          <p className="text-[11px] text-zinc-500 mt-0.5 font-mono-num">
            {outOfRangeCount > 0
              ? `${outOfRangeCount} cap. fuera de rango`
              : `Meta ~${totalPlannedWords.toLocaleString('es-ES')} pal.`}
          </p>
        </div>
        <div className="bg-white border border-zinc-200 rounded-xl p-4">
          <p className="text-xs text-zinc-500">Palabras guardadas</p>
          <p className="font-mono-num text-xl font-semibold text-[#141413] mt-1">
            {actualWrittenWords.toLocaleString('es-ES')} pal.
          </p>
          <p className="text-[11px] text-zinc-500 mt-0.5 font-mono-num">
            Guardado en la nube
          </p>
        </div>
      </section>

      {/* Batch Done / Paused Banner */}
      {batchNotice && (
        <div
          className={`rounded-xl px-4 py-3.5 text-sm border flex flex-wrap items-center justify-between gap-4 ${
            batchNotice.kind === 'done'
              ? 'bg-emerald-50 border-emerald-300 text-emerald-950'
              : batchNotice.kind === 'paused'
                ? 'bg-amber-50 border-amber-300 text-amber-950'
                : 'bg-red-50 border-red-300 text-red-950'
          }`}
        >
          <div className="flex items-start gap-2.5 min-w-0">
            {batchNotice.kind === 'done' ? (
              <Check className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            )}
            <span className="font-medium">{batchNotice.message}</span>
          </div>
          {batchNotice.nextLabel && !isBusy && !isAllDone && (
            <button
              type="button"
              onClick={runNextBatch}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold bg-[#C81E3A] text-white rounded-lg hover:bg-[#AD1832] transition-colors cursor-pointer shrink-0"
            >
              <ArrowRight className="w-3.5 h-3.5" />
              <span>{batchNotice.nextLabel}</span>
            </button>
          )}
        </div>
      )}

      {/* Error & Live Progress Banners */}
      {errorMsg && (
        <div className="bg-white border border-[#C81E3A] text-[#C81E3A] rounded-xl px-4 py-3 text-sm flex items-start justify-between gap-4">
          <div className="flex items-start gap-2.5">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            className="text-xs underline shrink-0 cursor-pointer"
          >
            Cerrar
          </button>
        </div>
      )}

      {progressText && (
        <div className="bg-white border border-zinc-200 rounded-xl px-4 py-3 text-sm text-[#141413] flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 min-w-0">
            {isBusy ? (
              <Loader2 className="w-4 h-4 text-[#C81E3A] animate-spin shrink-0" />
            ) : (
              <Check className="w-4 h-4 text-[#2F5D50] shrink-0" />
            )}
            <span className="truncate">{progressText}</span>
          </div>
          {isBusy && (
            <button
              type="button"
              onClick={handleStop}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#C81E3A] text-white rounded-md hover:bg-[#AD1832] transition-colors shrink-0 cursor-pointer"
            >
              <Square className="w-3 h-3" />
              <span>Detener</span>
            </button>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left Configuration Column — ONE unified box + 4 clear real controls */}
        <section className="lg:col-span-5 space-y-5 bg-white border border-zinc-200 rounded-xl p-6">
          <div className="flex items-center gap-2 pb-3 border-b border-zinc-200">
            <SlidersHorizontal className="w-4 h-4 text-[#C81E3A]" />
            <h2 className="font-display text-xl font-semibold text-[#141413]">
              Historia y límites
            </h2>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="ai-unified-prompt"
                className="text-sm font-medium text-[#141413]"
              >
                Historia completa, arcos, reglas y canon
              </label>
              <span className="text-[11px] font-mono-num text-zinc-500">
                {unifiedPrompt.length.toLocaleString('es-ES')} / 100.000
              </span>
            </div>
            <textarea
              id="ai-unified-prompt"
              rows={13}
              maxLength={DEFAULT_PROMPT_LIMIT}
              value={unifiedPrompt}
              onChange={(e) => setUnifiedPrompt(e.target.value)}
              placeholder="Pega aquí TODO en una sola caja: vida previa del protagonista, arcos (ej. Arco 1 (Caps. 1–20) — ...), reglas de escritura, primera persona y canon/prohibiciones..."
              className="w-full px-3.5 py-2.5 text-sm bg-[#F8F8F6] border border-zinc-200 rounded-lg focus:outline-none focus:border-[#C81E3A] focus:bg-white transition-colors leading-relaxed"
            />
            <p className="text-[11px] text-zinc-500 leading-relaxed">
              Todo se guarda automáticamente. La app detecta sola tus rangos{' '}
              <span className="font-mono-num">Arco X (Caps. A–B)</span>, tus reglas y las líneas{' '}
              <span className="font-mono-num">NUNCA &quot;...&quot;</span> para auditar cada capítulo.
            </p>
          </div>

          {/* 4 Clear, Real, Enforced Controls */}
          <div className="grid grid-cols-2 gap-3.5 pt-2 border-t border-zinc-200">
            <div>
              <label
                htmlFor="ai-chapter-count"
                className="block text-xs font-medium text-[#141413] mb-1"
              >
                Total de capítulos (1–{NOVEL_LIMITS.MAX_CHAPTERS})
              </label>
              <input
                id="ai-chapter-count"
                type="number"
                min={1}
                max={NOVEL_LIMITS.MAX_CHAPTERS}
                value={targetChapterCount}
                onChange={(e) => setTargetChapterCount(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm font-mono-num bg-[#F8F8F6] border border-zinc-200 rounded-lg focus:outline-none focus:border-[#C81E3A] focus:bg-white"
              />
            </div>

            <div>
              <label
                htmlFor="ai-batch-size"
                className="block text-xs font-medium text-[#141413] mb-1"
              >
                Capítulos por tanda (1–100)
              </label>
              <input
                id="ai-batch-size"
                type="number"
                min={1}
                max={100}
                value={batchSize}
                onChange={(e) => setBatchSize(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm font-mono-num bg-[#F8F8F6] border border-zinc-200 rounded-lg focus:outline-none focus:border-[#C81E3A] focus:bg-white"
              />
            </div>

            <div>
              <label
                htmlFor="ai-min-words"
                className="block text-xs font-medium text-[#141413] mb-1"
              >
                Mín. palabras / cap.
              </label>
              <input
                id="ai-min-words"
                type="number"
                min={100}
                max={10000}
                step={50}
                value={minWordsPerChapter}
                onChange={(e) => setMinWordsPerChapter(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm font-mono-num bg-[#F8F8F6] border border-zinc-200 rounded-lg focus:outline-none focus:border-[#C81E3A] focus:bg-white"
              />
            </div>

            <div>
              <label
                htmlFor="ai-max-words"
                className="block text-xs font-medium text-[#141413] mb-1"
              >
                Máx. palabras / cap. (tope)
              </label>
              <input
                id="ai-max-words"
                type="number"
                min={safeMinWords}
                max={12000}
                step={50}
                value={maxWordsPerChapter}
                onChange={(e) => setMaxWordsPerChapter(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm font-mono-num bg-[#F8F8F6] border border-zinc-200 rounded-lg focus:outline-none focus:border-[#C81E3A] focus:bg-white"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="ai-style" className="block text-xs font-medium text-[#141413]">
              Tono narrativo
            </label>
            <select
              id="ai-style"
              value={stylePreset}
              onChange={(e) => setStylePreset(e.target.value)}
              className="w-full px-3 py-2 text-xs sm:text-sm bg-[#F8F8F6] border border-zinc-200 rounded-lg focus:outline-none focus:border-[#C81E3A] focus:bg-white"
            >
              {STYLE_PRESETS.map((preset) => (
                <option key={preset} value={preset}>
                  {preset}
                </option>
              ))}
            </select>
          </div>

          {/* Continuity Ledger Compact Card */}
          <div className="bg-[#F8F8F6] border border-zinc-200 rounded-lg p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <ShieldCheck className="w-4 h-4 text-[#2F5D50] shrink-0" />
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[#141413]">
                    Memoria de continuidad y poderes
                  </p>
                  <p className="text-[11px] font-mono-num text-zinc-600">
                    {ledgerStats.chapters} cap. · {ledgerStats.dead} eliminados ·{' '}
                    {ledgerStats.states} poderes activos
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowLedgerDetails((v) => !v)}
                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-zinc-700 bg-white border border-zinc-200 rounded-md hover:bg-zinc-50 cursor-pointer"
              >
                <span>{showLedgerDetails ? 'Ocultar' : 'Ver'}</span>
                {showLedgerDetails ? (
                  <ChevronUp className="w-3 h-3" />
                ) : (
                  <ChevronDown className="w-3 h-3" />
                )}
              </button>
            </div>

            {showLedgerDetails && (
              <div className="pt-2 border-t border-zinc-200 space-y-2">
                {canonLedger.entries.length === 0 ? (
                  <p className="text-[11px] text-zinc-500 leading-relaxed">
                    Cada capítulo guarda automáticamente su fecha, bajas, clímax cerrados y
                    poderes activos para que la IA siga exactamente donde quedó la tanda anterior.
                  </p>
                ) : (
                  <>
                    <div className="max-h-44 overflow-y-auto space-y-1.5 pr-1">
                      {canonLedger.entries.map((entry) => (
                        <div
                          key={entry.chapterNumber}
                          className="bg-white border border-zinc-200 rounded-md px-2.5 py-2 text-[11px] flex items-start justify-between gap-2"
                        >
                          <div className="min-w-0 space-y-0.5">
                            <p className="font-medium text-[#141413] truncate">
                              Cap. {entry.chapterNumber}: {entry.chapterTitle}
                              {entry.timeline ? ` · ${entry.timeline}` : ''}
                            </p>
                            {entry.summary && (
                              <p className="text-zinc-600 line-clamp-2">{entry.summary}</p>
                            )}
                            {entry.deadOrEliminated.length > 0 && (
                              <p className="text-[#C81E3A]">
                                Bajas: {entry.deadOrEliminated.join(', ')}
                              </p>
                            )}
                            {entry.resolvedEvents.length > 0 && (
                              <p className="text-[#2F5D50]">
                                Cerrado: {entry.resolvedEvents.join(', ')}
                              </p>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => handleDeleteLedgerEntry(entry.chapterNumber)}
                            className="text-zinc-400 hover:text-[#C81E3A] shrink-0 cursor-pointer"
                            title="Quitar registro de este capítulo"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                    <button
                      type="button"
                      onClick={handleClearLedger}
                      className="text-[11px] text-zinc-600 hover:text-[#C81E3A] underline cursor-pointer"
                    >
                      Vaciar memoria de continuidad
                    </button>
                  </>
                )}
              </div>
            )}
          </div>

          <label className="flex items-start gap-3 p-3 bg-[#F8F8F6] border border-zinc-200 rounded-lg cursor-pointer">
            <input
              type="checkbox"
              checked={autoAdjust}
              onChange={(e) => setAutoAdjust(e.target.checked)}
              className="mt-1 accent-[#C81E3A]"
            />
            <span className="text-xs text-zinc-700 leading-relaxed">
              <strong className="font-medium text-[#141413] block">
                Bloquear rango estricto ({safeWordsRange.min.toLocaleString('es-ES')}–{safeWordsRange.max.toLocaleString('es-ES')} pal.)
              </strong>
              Si queda corto, amplía escenas reales; si se pasa del máximo, recorta el bloque
              central conservando inicio y final. Jamás se guardará un capítulo encima de{' '}
              {safeWordsRange.max.toLocaleString('es-ES')} palabras.
            </span>
          </label>

          {/* Primary Batch Action Button */}
          <div className="space-y-2.5 pt-2 border-t border-zinc-200">
            <button
              type="button"
              disabled={isBusy || isAllDone}
              onClick={runNextBatch}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-3 text-sm font-semibold bg-[#C81E3A] text-white rounded-lg hover:bg-[#AD1832] transition-colors disabled:opacity-50 cursor-pointer"
            >
              {isFullAuto || isGeneratingQueue ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Zap className="w-4 h-4" />
              )}
              <span>{primaryActionLabel}</span>
            </button>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                type="button"
                disabled={isBusy || sortedChapters.length >= safeTargetCount}
                onClick={handlePlanNextBatchOnly}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium bg-white border border-zinc-300 text-[#141413] rounded-lg hover:bg-zinc-50 transition-colors disabled:opacity-45 cursor-pointer"
              >
                {isPlanning ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#C81E3A]" />
                ) : (
                  <ListChecks className="w-3.5 h-3.5 text-[#C81E3A]" />
                )}
                <span>Solo planificar (+{safeBatchSize})</span>
              </button>

              <button
                type="button"
                disabled={isAllDone || sortedChapters.length === 0}
                onClick={handleJumpToNextPending}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium bg-[#141413] text-white rounded-lg hover:bg-zinc-800 transition-colors disabled:opacity-45 cursor-pointer"
              >
                <Play className="w-3.5 h-3.5" />
                <span>
                  {isAllDone ? 'Todo completo' : `Ir al Cap. ${nextBatchStartNum}`}
                </span>
              </button>
            </div>
          </div>
        </section>

        {/* Right Queue & Preview Column */}
        <section className="lg:col-span-7 space-y-6">
          {/* Chapter Queue / Continuity Audit Switcher */}
          <div className="bg-white border border-zinc-200 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-zinc-200 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-1 p-1 bg-[#F8F8F6] border border-zinc-200 rounded-lg">
                <button
                  type="button"
                  onClick={() => setRightTab('queue')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                    rightTab === 'queue'
                      ? 'bg-white text-[#141413] shadow-xs border border-zinc-200'
                      : 'text-zinc-600 hover:text-[#141413]'
                  }`}
                >
                  <Sparkles className="w-3.5 h-3.5 text-[#C81E3A]" />
                  <span>Cola ({completedChapters}/{sortedChapters.length})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setRightTab('audit')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                    rightTab === 'audit'
                      ? 'bg-white text-[#141413] shadow-xs border border-zinc-200'
                      : 'text-zinc-600 hover:text-[#141413]'
                  }`}
                >
                  <ShieldCheck className="w-3.5 h-3.5 text-[#2F5D50]" />
                  <span>
                    Auditoría
                    {auditReport.criticalCount + auditReport.warningCount > 0
                      ? ` (${auditReport.criticalCount + auditReport.warningCount})`
                      : ' (OK)'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setRightTab('fixer')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                    rightTab === 'fixer'
                      ? 'bg-white text-[#141413] shadow-xs border border-zinc-200'
                      : 'text-zinc-600 hover:text-[#141413]'
                  }`}
                >
                  <FileUp className="w-3.5 h-3.5 text-[#C81E3A]" />
                  <span>Reparar .md / .pdf</span>
                </button>
              </div>

              {rightTab === 'queue' && sortedChapters.length > 0 && (
                <div className="flex items-center gap-2">
                  {confirmReset ? (
                    <>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={handleResetAllChapters}
                        className="px-2.5 py-1 text-xs font-medium bg-[#C81E3A] text-white rounded-md hover:bg-[#AD1832] cursor-pointer"
                      >
                        Confirmar borrado ({sortedChapters.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmReset(false)}
                        className="px-2 py-1 text-xs text-zinc-600 hover:text-[#141413] cursor-pointer"
                      >
                        Cancelar
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => setConfirmReset(true)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-zinc-600 border border-zinc-200 rounded-md hover:text-[#C81E3A] hover:border-[#C81E3A] disabled:opacity-40 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Reiniciar escaleta</span>
                    </button>
                  )}
                </div>
              )}

              {rightTab === 'audit' && auditReport.autoFixableCount > 0 && (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={handleAutoCleanAll}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#141413] text-white rounded-md hover:bg-zinc-800 disabled:opacity-40 cursor-pointer"
                >
                  {isCleaningAll ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Wrench className="w-3.5 h-3.5" />
                  )}
                  <span>Limpiar todo automático ({auditReport.autoFixableCount})</span>
                </button>
              )}
            </div>

            {rightTab === 'fixer' ? (
              <ManuscriptFixerPanel
                canonRules={extractedRules}
                stylePreset={stylePreset}
                onBusyChange={setIsFixerBusy}
              />
            ) : rightTab === 'queue' ? (
              sortedChapters.length === 0 ? (
                <div className="p-10 text-center space-y-2">
                  <p className="font-display text-lg text-[#141413]">
                    Cola limpia — lista para la Tanda 1 (Caps. 1–{safeBatchSize})
                  </p>
                  <p className="text-xs text-zinc-500 max-w-md mx-auto">
                    Pega tu historia en la caja única de la izquierda y pulsa «Iniciar tanda: Caps.
                    1–{safeBatchSize}». Al terminar cada tanda se detiene sola para que continúes
                    seguro hasta el capítulo {safeTargetCount}.
                  </p>
                </div>
              ) : (
                <div>
                  {/* Queue Filter Pills */}
                  <div className="px-5 py-2.5 bg-[#F8F8F6] border-b border-zinc-100 flex flex-wrap items-center gap-1.5">
                    {(
                      [
                        { id: 'all', label: `Todos (${sortedChapters.length})` },
                        {
                          id: 'incomplete',
                          label: `Incompletos (${sortedChapters.length - readyChapters.length})`,
                        },
                        { id: 'partial', label: `Parciales (${partialChapters.length})` },
                        { id: 'empty', label: `Vacíos (${pendingChapters.length})` },
                        { id: 'ready', label: `Listos (${readyChapters.length})` },
                      ] as const
                    ).map((pill) => (
                      <button
                        key={pill.id}
                        type="button"
                        onClick={() => setQueueFilter(pill.id)}
                        className={`px-2.5 py-1 text-[11px] font-medium rounded-md border transition-colors cursor-pointer ${
                          queueFilter === pill.id
                            ? 'bg-[#141413] text-white border-[#141413]'
                            : 'bg-white text-zinc-700 border-zinc-200 hover:bg-zinc-50'
                        }`}
                      >
                        {pill.label}
                      </button>
                    ))}
                  </div>

                  {filteredQueueChapters.length === 0 ? (
                    <div className="p-8 text-center text-xs text-zinc-500">
                      No hay capítulos en este filtro.
                    </div>
                  ) : (
                    <div className="max-h-[360px] overflow-y-auto divide-y divide-zinc-100">
                      {filteredQueueChapters.map(({ chap, idx }) => {
                        const isSelected = chap.id === selectedChapterId;
                        const job = jobMap[chap.id];
                        const isRunningThis =
                          job === 'generating' ||
                          job === 'adjusting' ||
                          activeSingleId === chap.id ||
                          repairingId === chap.id;
                        const isProtected = isProtectedChapter(chap);
                        const isInRange =
                          isProtected ||
                          (chap.wordCount >= safeMinWords && chap.wordCount <= safeMaxWords);
                        const isPartial =
                          !isProtected && chap.wordCount > 0 && chap.wordCount < safeMinWords;

                        return (
                          <div
                            key={chap.id}
                            className={`px-5 py-3 flex items-center justify-between gap-4 transition-colors ${
                              isSelected ? 'bg-[#FDF6F7]' : 'hover:bg-[#F8F8F6]'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => setSelectedChapterId(chap.id)}
                              className="flex-1 min-w-0 text-left cursor-pointer"
                            >
                              <div className="flex items-center gap-2 text-xs text-zinc-500">
                                <span className="font-mono-num font-semibold text-[#141413]">
                                  {String(idx + 1).padStart(3, '0')}
                                </span>
                                <span className="truncate">{chap.actPhase || 'Capítulo'}</span>
                              </div>
                              <p className="font-display text-sm font-semibold text-[#141413] truncate mt-0.5">
                                {chap.title}
                              </p>
                              <p className="text-[11px] font-mono-num text-zinc-500 mt-0.5">
                                {chap.wordCount.toLocaleString('es-ES')} pal. · rango{' '}
                                {safeMinWords.toLocaleString('es-ES')}–
                                {safeMaxWords.toLocaleString('es-ES')}
                              </p>
                            </button>

                            <div className="flex items-center gap-2 shrink-0">
                              <span
                                className={`text-[11px] font-medium px-2 py-0.5 rounded-md ${
                                  job === 'error'
                                    ? 'bg-red-50 text-[#C81E3A]'
                                    : isRunningThis
                                      ? 'bg-amber-50 text-amber-800'
                                      : chap.wordCount === 0
                                        ? 'bg-zinc-100 text-zinc-600'
                                        : isInRange
                                          ? 'bg-emerald-50 text-emerald-800'
                                          : isPartial
                                            ? 'bg-sky-50 text-sky-800'
                                            : 'bg-amber-50 text-amber-800'
                                }`}
                              >
                                {repairingId === chap.id ? 'Corrigiendo...' : getStatusLabel(chap)}
                              </span>

                              {isPartial && (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => handleResumeSinglePartial(chap)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-sky-700 text-white rounded-md hover:bg-sky-800 disabled:opacity-40 cursor-pointer"
                                  title="Continúa escribiendo desde la última frase sin sobrescribir"
                                >
                                  <Play className="w-3 h-3" />
                                  <span>Completar</span>
                                </button>
                              )}

                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleGenerateOne(chap)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-white border border-zinc-200 text-[#141413] rounded-md hover:bg-zinc-50 disabled:opacity-40 cursor-pointer"
                              >
                                {isRunningThis ? (
                                  <Loader2 className="w-3 h-3 animate-spin" />
                                ) : chap.wordCount > 0 ? (
                                  <RefreshCw className="w-3 h-3" />
                                ) : (
                                  <Wand2 className="w-3 h-3 text-[#C81E3A]" />
                                )}
                                <span>{chap.wordCount > 0 ? 'Regenerar' : 'Generar'}</span>
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )
            ) : (
              <div className="divide-y divide-zinc-100">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 px-5 py-3 bg-[#F8F8F6] text-xs">
                  <div>
                    <p className="text-zinc-500">Críticos</p>
                    <p className="font-mono-num font-semibold text-[#C81E3A] text-sm">
                      {auditReport.criticalCount}
                    </p>
                  </div>
                  <div>
                    <p className="text-zinc-500">Alertas canon/texto</p>
                    <p className="font-mono-num font-semibold text-amber-800 text-sm">
                      {auditReport.warningCount}
                    </p>
                  </div>
                  <div>
                    <p className="text-zinc-500">Limpiables sin IA</p>
                    <p className="font-mono-num font-semibold text-[#2F5D50] text-sm">
                      {auditReport.autoFixableCount}
                    </p>
                  </div>
                  <div>
                    <p className="text-zinc-500">Fuera de rango</p>
                    <p className="font-mono-num font-semibold text-[#141413] text-sm">
                      {auditReport.byType.word_drift}
                    </p>
                  </div>
                </div>

                {auditReport.affectedChapters.length === 0 ? (
                  <div className="p-8 text-center space-y-1.5">
                    <ShieldCheck className="w-6 h-6 text-[#2F5D50] mx-auto" />
                    <p className="font-display text-base font-semibold text-[#141413]">
                      Sin errores detectados en la auditoría automática
                    </p>
                    <p className="text-xs text-zinc-500">
                      No se encontraron caracteres extranjeros, notas filtradas, saltos de arco ni
                      capítulos fuera de {safeMinWords.toLocaleString('es-ES')}–
                      {safeMaxWords.toLocaleString('es-ES')} palabras.
                    </p>
                  </div>
                ) : (
                  <div className="max-h-[360px] overflow-y-auto divide-y divide-zinc-100">
                    {auditReport.affectedChapters.map((summary) => {
                      const hasAiFixable = summary.issues.some(
                        (it) =>
                          it.type === 'foreign_script' ||
                          it.type === 'english_leak' ||
                          it.type === 'truncated_start' ||
                          it.type === 'canon_mismatch' ||
                          it.type === 'meta_leak' ||
                          it.type === 'verbatim_overlap' ||
                          it.type === 'typo',
                      );
                      const isThisRepairing = repairingId === summary.chapterId;

                      return (
                        <div key={summary.chapterId} className="px-5 py-3.5 space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <button
                              type="button"
                              onClick={() => setSelectedChapterId(summary.chapterId)}
                              className="text-left min-w-0 cursor-pointer hover:underline"
                            >
                              <span className="text-xs font-mono-num font-semibold text-[#141413]">
                                Cap. {summary.chapterNumber}
                              </span>{' '}
                              <span className="font-display text-sm font-semibold text-[#141413]">
                                {summary.chapterTitle}
                              </span>
                            </button>

                            <div className="flex items-center gap-2 shrink-0">
                              <button
                                type="button"
                                onClick={() => setSelectedChapterId(summary.chapterId)}
                                className="px-2 py-1 text-[11px] font-medium border border-zinc-200 bg-white text-zinc-700 rounded-md hover:bg-zinc-50 cursor-pointer"
                              >
                                Ver
                              </button>
                              {hasAiFixable && (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => handleRepairChapterWithAi(summary)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium bg-[#C81E3A] text-white rounded-md hover:bg-[#AD1832] disabled:opacity-45 cursor-pointer"
                                >
                                  {isThisRepairing ? (
                                    <Loader2 className="w-3 h-3 animate-spin" />
                                  ) : (
                                    <Wand2 className="w-3 h-3" />
                                  )}
                                  <span>Corregir con IA</span>
                                </button>
                              )}
                            </div>
                          </div>

                          <div className="space-y-1.5">
                            {summary.issues.map((issue) => (
                              <div
                                key={issue.id}
                                className={`rounded-md px-3 py-2 text-xs border ${
                                  issue.severity === 'critical'
                                    ? 'bg-red-50/70 border-red-200 text-red-950'
                                    : issue.severity === 'warning'
                                      ? 'bg-amber-50/70 border-amber-200 text-amber-950'
                                      : 'bg-[#F8F8F6] border-zinc-200 text-zinc-700'
                                }`}
                              >
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <span className="font-semibold">{issue.label}</span>
                                  {issue.autoFixable && (
                                    <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-white/80 text-[#2F5D50] border border-emerald-200">
                                      Limpiable sin IA
                                    </span>
                                  )}
                                </div>
                                <p className="text-[11px] opacity-90 mt-0.5">{issue.detail}</p>
                                {issue.snippet && (
                                  <p className="text-[11px] font-mono-num opacity-75 mt-1 truncate">
                                    «{issue.snippet}»
                                  </p>
                                )}
                              </div>
                            ))}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Live Chapter Preview + Audio Player */}
          <div className="bg-white border border-zinc-200 rounded-xl overflow-hidden">
            {selectedChapter ? (
              <>
                <div className="px-5 py-4 border-b border-zinc-200 flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs text-zinc-500 truncate">
                      {selectedChapter.actPhase || 'Capítulo'} ·{' '}
                      <span className="font-mono-num">
                        {selectedChapter.wordCount.toLocaleString('es-ES')} pal. (meta{' '}
                        {safeMinWords.toLocaleString('es-ES')}–
                        {safeMaxWords.toLocaleString('es-ES')})
                      </span>
                    </p>
                    <h3 className="font-display text-lg font-semibold text-[#141413] truncate">
                      {selectedChapter.title}
                    </h3>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {selectedChapter.wordCount > 0 && (
                      <>
                        {!isProtectedChapter(selectedChapter) &&
                          selectedChapter.wordCount < safeMinWords && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleResumeSinglePartial(selectedChapter)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-sky-700 text-white rounded-md hover:bg-sky-800 disabled:opacity-40 cursor-pointer"
                          >
                            <Play className="w-3.5 h-3.5" />
                            <span>Completar desde el final</span>
                          </button>
                        )}
                        {!isProtectedChapter(selectedChapter) && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleAdjustExisting(selectedChapter)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-zinc-200 bg-white text-[#141413] rounded-md hover:bg-zinc-50 disabled:opacity-40 cursor-pointer"
                          >
                            <SlidersHorizontal className="w-3.5 h-3.5 text-[#C81E3A]" />
                            <span>
                              Ajustar a {safeMinWords.toLocaleString('es-ES')}–
                              {safeMaxWords.toLocaleString('es-ES')}
                            </span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleCopyChapter(selectedChapter)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-zinc-200 bg-white text-[#141413] rounded-md hover:bg-zinc-50 cursor-pointer"
                        >
                          {copiedId === selectedChapter.id ? (
                            <Check className="w-3.5 h-3.5 text-[#2F5D50]" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                          <span>{copiedId === selectedChapter.id ? 'Copiado' : 'Copiar'}</span>
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => onOpenInManuscript(selectedChapter.id)}
                      className="px-3 py-1.5 text-xs font-medium bg-[#141413] text-white rounded-md hover:bg-zinc-800 cursor-pointer"
                    >
                      Abrir en Manuscrito
                    </button>
                  </div>
                </div>

                {/* Built-in Audio Reader */}
                {selectedChapter.content.trim() && (
                  <div className="px-5 py-3 border-b border-zinc-200">
                    <AudioPlayerBar
                      text={selectedChapter.content}
                      chapterTitle={selectedChapter.title}
                      chapterKey={selectedChapter.id}
                      theme="light"
                      hasNextChapter={Boolean(nextChapterWithText)}
                      autoPlayToken={autoPlayToken}
                      onNextChapter={() => {
                        if (!nextChapterWithText) return;
                        setSelectedChapterId(nextChapterWithText.id);
                        setAutoPlayToken((n) => n + 1);
                      }}
                    />
                  </div>
                )}

                {(selectedChapter.sceneGoal ||
                  selectedChapter.conflict ||
                  selectedChapter.cliffhanger) && (
                  <div className="px-5 py-3 bg-[#F8F8F6] border-b border-zinc-200 space-y-1 text-xs text-zinc-600">
                    {selectedChapter.sceneGoal && (
                      <p>
                        <strong className="font-medium text-[#141413]">Objetivo:</strong>{' '}
                        {selectedChapter.sceneGoal}
                      </p>
                    )}
                    {selectedChapter.conflict && (
                      <p>
                        <strong className="font-medium text-[#141413]">Conflicto:</strong>{' '}
                        {selectedChapter.conflict}
                      </p>
                    )}
                    {selectedChapter.cliffhanger && (
                      <p>
                        <strong className="font-medium text-[#141413]">Gancho final:</strong>{' '}
                        {selectedChapter.cliffhanger}
                      </p>
                    )}
                  </div>
                )}

                <div className="p-5 max-h-[460px] overflow-y-auto">
                  {selectedChapter.content.trim() ? (
                    <div className="font-serif text-[15px] leading-[1.85] text-[#141413] whitespace-pre-wrap">
                      {selectedChapter.content.trim()}
                    </div>
                  ) : (
                    <div className="py-12 text-center space-y-3">
                      <p className="text-sm text-zinc-500">
                        Este capítulo solo tiene título/guía aún — falta redactar la historia.
                      </p>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleGenerateOne(selectedChapter)}
                        className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium bg-[#C81E3A] text-white rounded-lg hover:bg-[#AD1832] disabled:opacity-40 cursor-pointer"
                      >
                        <Wand2 className="w-3.5 h-3.5" />
                        <span>Generar historia de este capítulo</span>
                      </button>
                    </div>
                  )}
                </div>
              </>
            ) : (
              <div className="p-10 text-center text-sm text-zinc-500">
                Selecciona un capítulo de la cola para leerlo o escucharlo en audio.
              </div>
            )}
          </div>
        </section>
      </div>
    </main>
  );
}
