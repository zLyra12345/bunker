import { useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Download,
  FileText,
  Loader2,
  Square,
  Upload,
  Wand2,
  Wrench,
} from 'lucide-react';
import {
  applyDeterministicTextFixes,
  applyTextReplacementRulesOnly,
  auditNovelChapters,
  buildContinuityRepairTasks,
  parseMarkdownManuscript,
  rebuildMarkdownManuscript,
  type ContinuityRepairTask,
  type ParsedMarkdownManuscript,
} from '../lib/continuity';
import { parsePdfFileToNovelBundle } from '../lib/pdfImport';

interface ManuscriptFixerPanelProps {
  canonRules: string;
  stylePreset: string;
  onBusyChange?: (busy: boolean) => void;
}

interface LocalFixSummary {
  totalReplacements: number;
  chaptersTouched: number;
  sanitizerCount: number;
  items: Array<{ label: string; count: number; chapters: number[] }>;
}

interface TaskStatus {
  status: 'idle' | 'running' | 'done' | 'error';
  message?: string;
}

const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;
const MIN_AI_GAP_MS = 4500;
const MAX_429_RETRIES = 4;

export function ManuscriptFixerPanel({
  canonRules,
  stylePreset,
  onBusyChange,
}: ManuscriptFixerPanelProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const stopRef = useRef<boolean>(false);
  const lastCallAtRef = useRef<number>(0);

  const [fileName, setFileName] = useState<string>('');
  const [manuscript, setManuscript] = useState<ParsedMarkdownManuscript | null>(null);
  const [localSummary, setLocalSummary] = useState<LocalFixSummary | null>(null);
  const [tasks, setTasks] = useState<ContinuityRepairTask[]>([]);
  const [selectedTaskKeys, setSelectedTaskKeys] = useState<Record<string, boolean>>({});
  const [taskStatuses, setTaskStatuses] = useState<Record<string, TaskStatus>>({});
  const [isRunningBatch, setIsRunningBatch] = useState<boolean>(false);
  const [activeTaskKey, setActiveTaskKey] = useState<string | null>(null);
  const [progressMsg, setProgressMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState<boolean>(false);

  const taskKey = (t: ContinuityRepairTask) => `${t.chapterNumber}::${t.label}`;

  const setBusy = (busy: boolean) => {
    onBusyChange?.(busy);
  };

  const runLocalFixesOnManuscript = (parsed: ParsedMarkdownManuscript) => {
    const agg = new Map<string, { label: string; count: number; chapters: Set<number> }>();
    let totalReplacements = 0;
    let chaptersTouched = 0;
    let sanitizerCount = 0;

    const prefixResult = applyTextReplacementRulesOnly(parsed.prefix);
    if (prefixResult.totalReplacements > 0) {
      totalReplacements += prefixResult.totalReplacements;
      for (const c of prefixResult.changes) {
        const cur = agg.get(c.ruleId);
        if (cur) cur.count += c.count;
        else agg.set(c.ruleId, { label: c.label, count: c.count, chapters: new Set([0]) });
      }
    }

    const updatedChapters = parsed.chapters.map((ch, idx) => {
      const prevContent = idx > 0 ? parsed.chapters[idx - 1].content : undefined;
      const headingResult = applyTextReplacementRulesOnly(ch.heading);
      const titleResult = applyTextReplacementRulesOnly(ch.title);
      const metaResult = applyTextReplacementRulesOnly(ch.metaLine || '');
      const result = applyDeterministicTextFixes(ch.content, prevContent);
      const allChanges = [...headingResult.changes, ...metaResult.changes, ...result.changes];
      const totalRep = headingResult.totalReplacements + metaResult.totalReplacements + result.totalReplacements;
      const fixCount = totalRep + result.sanitizerFixes.length;

      if (fixCount > 0) {
        chaptersTouched += 1;
        totalReplacements += totalRep;
        sanitizerCount += result.sanitizerFixes.length;
        for (const c of allChanges) {
          const cur = agg.get(c.ruleId);
          if (cur) {
            cur.count += c.count;
            cur.chapters.add(ch.number);
          } else {
            agg.set(c.ruleId, {
              label: c.label,
              count: c.count,
              chapters: new Set([ch.number]),
            });
          }
        }
        if (result.sanitizerFixes.length > 0) {
          const key = '__sanitizer__';
          const cur = agg.get(key);
          if (cur) {
            cur.count += result.sanitizerFixes.length;
            cur.chapters.add(ch.number);
          } else {
            agg.set(key, {
              label: 'Notas internas / separadores * * * / inicios repetidos',
              count: result.sanitizerFixes.length,
              chapters: new Set([ch.number]),
            });
          }
        }
      }

      return {
        ...ch,
        heading: headingResult.text,
        title: titleResult.text,
        metaLine: metaResult.text,
        content: result.text,
        fixedLocally: fixCount > 0,
        localFixCount: (ch.localFixCount || 0) + fixCount,
      };
    });

    const updated: ParsedMarkdownManuscript = {
      ...parsed,
      prefix: prefixResult.text,
      chapters: updatedChapters,
    };

    const summary: LocalFixSummary = {
      totalReplacements,
      chaptersTouched,
      sanitizerCount,
      items: [...agg.values()]
        .map((x) => ({
          label: x.label,
          count: x.count,
          chapters: [...x.chapters].sort((a, b) => a - b),
        }))
        .sort((a, b) => b.count - a.count),
    };

    const detectedTasks = buildContinuityRepairTasks(updatedChapters);
    const initialSelected: Record<string, boolean> = {};
    for (const t of detectedTasks) {
      initialSelected[taskKey(t)] = t.autoSelected;
    }

    setManuscript(updated);
    setLocalSummary(summary);
    setTasks(detectedTasks);
    setSelectedTaskKeys(initialSelected);
    setTaskStatuses({});
  };

  const handleFile = async (file: File) => {
    setErrorMsg(null);
    setProgressMsg(null);
    if (file.size > MAX_UPLOAD_BYTES) {
      setErrorMsg('El archivo supera el límite de 20 MB.');
      return;
    }
    if (!/\.(md|markdown|txt|pdf)$/i.test(file.name)) {
      setErrorMsg('Sube un archivo en formato .md, .markdown, .txt o .pdf.');
      return;
    }

    try {
      let parsed: ParsedMarkdownManuscript;
      if (/\.pdf$/i.test(file.name)) {
        const { bundle } = await parsePdfFileToNovelBundle(file, 'fixer');
        parsed = {
          prefix: '',
          chapters: bundle.chapters.map((ch, idx) => ({
            index: idx,
            number: idx + 1,
            heading: `## Capítulo ${idx + 1}`,
            title:
              ch.title.replace(/^Cap[ií]tulo\s+\d+\s*[·:.\-—]?\s*/i, '').trim() ||
              `Capítulo ${idx + 1}`,
            metaLine: '',
            content: ch.content,
            trailingDivider: '',
            fixedLocally: false,
            localFixCount: 0,
            repairedByAi: false,
          })),
          suffix: '',
        };
      } else {
        const raw = await file.text();
        parsed = parseMarkdownManuscript(raw);
      }

      if (parsed.chapters.length === 0) {
        setErrorMsg(
          'No se detectaron capítulos con formato "### 1. Título" ni "Capítulo 1". Verifica el archivo .md o .pdf.',
        );
        return;
      }

      setFileName(file.name);
      runLocalFixesOnManuscript(parsed);
    } catch {
      setErrorMsg('No se pudo leer el archivo seleccionado (.md o .pdf).');
    }
  };

  const sleepWithStop = async (ms: number, onTick?: (remSec: number) => void) => {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      if (stopRef.current) return false;
      onTick?.(Math.max(1, Math.ceil((end - Date.now()) / 1000)));
      await new Promise((r) => window.setTimeout(r, Math.min(500, end - Date.now())));
    }
    return !stopRef.current;
  };

  const postRepair = async (
    body: Record<string, unknown>,
    statusPrefix: string,
  ): Promise<{ content: string; fixes: string[]; foreignTokens: string[] }> => {
    for (let attempt = 0; attempt <= MAX_429_RETRIES; attempt++) {
      const elapsed = Date.now() - lastCallAtRef.current;
      if (lastCallAtRef.current > 0 && elapsed < MIN_AI_GAP_MS) {
        const ok = await sleepWithStop(MIN_AI_GAP_MS - elapsed);
        if (!ok) throw new Error('__CANCELLED__');
      }
      if (stopRef.current) throw new Error('__CANCELLED__');

      lastCallAtRef.current = Date.now();
      const res = await fetch('/api/ai/repair', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });

      const data = (await res.json().catch(() => ({}))) as {
        content?: string;
        fixes?: string[];
        foreignTokens?: string[];
        error?: string;
        retryAfterSeconds?: number;
      };

      if (res.ok && typeof data.content === 'string') {
        return {
          content: data.content,
          fixes: Array.isArray(data.fixes) ? data.fixes : [],
          foreignTokens: Array.isArray(data.foreignTokens) ? data.foreignTokens : [],
        };
      }

      if (res.status === 429 && attempt < MAX_429_RETRIES) {
        const waitSec = Math.min(180, Math.max(8, Number(data.retryAfterSeconds) || 25));
        const ok = await sleepWithStop(waitSec * 1000, (rem) => {
          setProgressMsg(`${statusPrefix} · Límite temporal, reintentando en ${rem}s...`);
        });
        if (!ok) throw new Error('__CANCELLED__');
        continue;
      }

      throw new Error(data.error || `Error al corregir el capítulo (${res.status}).`);
    }

    throw new Error('Se alcanzó temporalmente el límite de solicitudes de IA.');
  };

  const runSingleTask = async (
    task: ContinuityRepairTask,
    currentMs: ParsedMarkdownManuscript,
  ): Promise<ParsedMarkdownManuscript> => {
    const key = taskKey(task);
    const chIdx = currentMs.chapters.findIndex((c) => c.number === task.chapterNumber);
    if (chIdx === -1) return currentMs;

    const ch = currentMs.chapters[chIdx];
    const prevContent = chIdx > 0 ? currentMs.chapters[chIdx - 1].content : '';
    const previousExcerpt = prevContent ? prevContent.slice(-1400) : '';

    setActiveTaskKey(key);
    setTaskStatuses((prev) => ({ ...prev, [key]: { status: 'running' } }));
    setProgressMsg(`Corrigiendo Cap. ${ch.number} (${task.label})...`);

    const siblingInstructions = tasks
      .filter((t) => t.chapterNumber === task.chapterNumber && taskKey(t) !== key)
      .map((t) => ({ label: t.label, detail: t.instruction }));

    const result = await postRepair(
      {
        chapterNumber: ch.number,
        chapterTitle: ch.title,
        content: ch.content,
        preserveLength: true,
        canonRules,
        style: stylePreset,
        previousExcerpt,
        issues: [
          { label: task.label, detail: task.instruction },
          ...siblingInstructions,
        ],
      },
      `Cap. ${ch.number}`,
    );

    const cleanedAi = applyDeterministicTextFixes(result.content, prevContent);
    const updatedChapters = currentMs.chapters.map((item, idx) =>
      idx === chIdx
        ? {
            ...item,
            content: cleanedAi.text,
            repairedByAi: true,
          }
        : item,
    );

    const nextMs: ParsedMarkdownManuscript = { ...currentMs, chapters: updatedChapters };
    setManuscript(nextMs);

    const msg =
      result.foreignTokens.length > 0
        ? `Actualizado (aún quedan: ${result.foreignTokens.join(', ')})`
        : 'Corregido y verificado';

    setTaskStatuses((prev) => ({ ...prev, [key]: { status: 'done', message: msg } }));
    return nextMs;
  };

  const handleRunOne = async (task: ContinuityRepairTask) => {
    if (!manuscript || isRunningBatch || activeTaskKey) return;
    setErrorMsg(null);
    stopRef.current = false;
    setBusy(true);
    try {
      await runSingleTask(task, manuscript);
      setProgressMsg(`Capítulo ${task.chapterNumber} corregido correctamente.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Error al corregir con IA.';
      if (msg !== '__CANCELLED__') {
        setErrorMsg(msg);
        setTaskStatuses((prev) => ({
          ...prev,
          [taskKey(task)]: { status: 'error', message: msg },
        }));
      }
      setProgressMsg(null);
    } finally {
      setActiveTaskKey(null);
      setBusy(false);
    }
  };

  const handleRunBatch = async () => {
    if (!manuscript || isRunningBatch || activeTaskKey) return;
    const queue = tasks.filter((t) => selectedTaskKeys[taskKey(t)] && taskStatuses[taskKey(t)]?.status !== 'done');
    if (queue.length === 0) return;

    setErrorMsg(null);
    stopRef.current = false;
    setIsRunningBatch(true);
    setBusy(true);

    // Group by chapter so each chapter only spends 1 API call even if it has 2 notes
    const seenChapters = new Set<number>();
    let workingMs = manuscript;
    let doneCount = 0;

    try {
      for (const task of queue) {
        if (stopRef.current) break;
        if (seenChapters.has(task.chapterNumber)) {
          setTaskStatuses((prev) => ({
            ...prev,
            [taskKey(task)]: { status: 'done', message: 'Incluido en el mismo capítulo' },
          }));
          continue;
        }
        seenChapters.add(task.chapterNumber);
        workingMs = await runSingleTask(task, workingMs);
        doneCount += 1;
      }
      setProgressMsg(
        stopRef.current
          ? `Proceso detenido. ${doneCount} capítulo(s) ya fueron corregidos y están listos para descargar.`
          : `Listo: ${doneCount} capítulo(s) corregidos con IA. Ya puedes descargar el archivo.`,
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Error al corregir el lote.';
      if (msg !== '__CANCELLED__') setErrorMsg(msg);
      setProgressMsg(
        doneCount > 0
          ? `Se corrigieron ${doneCount} capítulo(s) antes de pausar. Ya puedes descargar el avance.`
          : null,
      );
    } finally {
      setIsRunningBatch(false);
      setActiveTaskKey(null);
      setBusy(false);
    }
  };

  const handleDownload = () => {
    if (!manuscript) return;
    const rebuilt = rebuildMarkdownManuscript(manuscript);
    const blob = new Blob([rebuilt], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const base = (fileName || 'manuscrito.md').replace(/\.(md|markdown|txt|pdf)$/i, '');
    const a = document.createElement('a');
    a.href = url;
    a.download = `${base}-corregido.md`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const selectedCount = tasks.filter(
    (t) => selectedTaskKeys[taskKey(t)] && taskStatuses[taskKey(t)]?.status !== 'done',
  ).length;
  const completedAiCount = tasks.filter((t) => taskStatuses[taskKey(t)]?.status === 'done').length;

  const liveAudit = manuscript
    ? auditNovelChapters(
        manuscript.chapters.map((ch) => ({
          id: `md_${ch.number}`,
          order: ch.number,
          title: ch.title,
          actPhase: ch.heading,
          content: ch.content,
          wordCount: 0,
          wordGoal: 2500,
          status: 'revisado',
        })),
        2500,
        canonRules,
      )
    : null;
  const nonDriftIssues = liveAudit
    ? liveAudit.issues.filter((i) => i.type !== 'word_drift')
    : [];

  return (
    <div className="p-5 space-y-4">
      {/* Upload Dropzone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragging(false);
          const f = e.dataTransfer.files?.[0];
          if (f) void handleFile(f);
        }}
        className={`rounded-xl border border-dashed p-5 text-center transition-colors ${
          isDragging ? 'border-[#C81E3A] bg-[#FDF6F7]' : 'border-zinc-300 bg-[#F8F8F6]'
        }`}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept=".md,.markdown,.txt,.pdf"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void handleFile(f);
            e.target.value = '';
          }}
        />
        <Upload className="w-5 h-5 text-[#C81E3A] mx-auto mb-2" />
        <p className="font-display text-sm font-semibold text-[#141413]">
          {manuscript ? `Archivo cargado: ${fileName}` : 'Sube tu archivo .md o .pdf para corregir y descargar'}
        </p>
        <p className="text-[11px] text-zinc-500 mt-1 max-w-md mx-auto">
          Limpia al instante idiomas filtrados (incl. tailandés), errores de canon y erratas sin
          tocar la extensión de los capítulos. Después puedes reparar con IA las repeticiones de
          continuidad y bajar el <strong className="text-[#141413]">.md corregido</strong>.
        </p>
        <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
          <button
            type="button"
            disabled={isRunningBatch || activeTaskKey !== null}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white border border-zinc-300 text-[#141413] rounded-md hover:bg-zinc-50 disabled:opacity-45 cursor-pointer"
          >
            <FileText className="w-3.5 h-3.5" />
            <span>{manuscript ? 'Cambiar archivo .md / .pdf' : 'Seleccionar archivo .md / .pdf'}</span>
          </button>

          {manuscript && (
            <button
              type="button"
              onClick={handleDownload}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#141413] text-white rounded-md hover:bg-zinc-800 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Descargar .md corregido</span>
            </button>
          )}
        </div>
      </div>

      {errorMsg && (
        <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-900">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[#C81E3A]" />
          <span>{errorMsg}</span>
        </div>
      )}

      {progressMsg && (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-950">
          <span className="flex items-center gap-2">
            {(isRunningBatch || activeTaskKey) && <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />}
            {progressMsg}
          </span>
          {isRunningBatch && (
            <button
              type="button"
              onClick={() => {
                stopRef.current = true;
              }}
              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium bg-white border border-amber-300 rounded-md hover:bg-amber-100 cursor-pointer shrink-0"
            >
              <Square className="w-3 h-3" />
              <span>Detener</span>
            </button>
          )}
        </div>
      )}

      {manuscript && localSummary && (
        <div className="space-y-4">
          {/* Live Final Audit Summary (excludes word-count drift) */}
          <div
            className={`rounded-lg border px-4 py-2.5 flex flex-col gap-1 text-xs ${
              nonDriftIssues.length === 0
                ? 'border-emerald-200 bg-emerald-50 text-emerald-950'
                : 'border-amber-200 bg-amber-50 text-amber-950'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 font-medium">
                {nonDriftIssues.length === 0 ? (
                  <CheckCircle2 className="w-4 h-4 text-[#2F5D50] shrink-0" />
                ) : (
                  <AlertCircle className="w-4 h-4 text-amber-700 shrink-0" />
                )}
                {nonDriftIssues.length === 0
                  ? 'Verificación final: 0 errores · 0 idiomas extranjeros · 0 inglés · 0 canon · 0 erratas'
                  : `Verificación final: ${nonDriftIssues.length} aviso(s) restante(s) (sin contar extensión)`}
              </span>
              <span className="font-mono-num text-[11px] opacity-80">
                {manuscript.chapters.length} capítulos
              </span>
            </div>
            {localSummary.totalReplacements + localSummary.sanitizerCount > 0 && (
              <p className="text-[11px] text-[#2F5D50]">
                Los {localSummary.totalReplacements + localSummary.sanitizerCount} arreglo(s) de abajo{' '}
                <strong>ya se aplicaron</strong> en memoria. Pulsa{' '}
                <strong>Descargar .md corregido</strong> para guardar el archivo nuevo (tu archivo
                original no se modifica solo).
              </p>
            )}
          </div>

          {/* Instant Pass Summary */}
          <div className="rounded-lg border border-zinc-200 bg-white overflow-hidden">
            <div className="px-4 py-2.5 bg-[#F8F8F6] border-b border-zinc-200 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[#141413]">
                <Wrench className="w-3.5 h-3.5 text-[#2F5D50]" />
                <span>Paso 1 · Correcciones ya aplicadas (0 llamadas de IA)</span>
              </div>
              <span className="text-[11px] font-mono-num text-[#2F5D50] font-semibold">
                {localSummary.totalReplacements + localSummary.sanitizerCount} aplicado(s) en{' '}
                {localSummary.chaptersTouched} cap.
              </span>
            </div>

            {localSummary.items.length === 0 ? (
              <p className="px-4 py-3 text-xs text-zinc-500">
                No se encontraron erratas conocidas ni caracteres extranjeros en este archivo.
              </p>
            ) : (
              <div className="max-h-[180px] overflow-y-auto divide-y divide-zinc-100">
                {localSummary.items.map((item) => (
                  <div
                    key={item.label}
                    className="px-4 py-2 flex items-center justify-between gap-3 text-xs"
                  >
                    <span className="text-[#141413] truncate">{item.label}</span>
                    <span className="text-[11px] font-mono-num text-zinc-500 shrink-0">
                      ×{item.count} · Cap. {item.chapters.slice(0, 4).join(', ')}
                      {item.chapters.length > 4 ? '…' : ''}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Step 2: AI Continuity Repair Queue */}
          <div className="rounded-lg border border-zinc-200 bg-white overflow-hidden">
            <div className="px-4 py-2.5 bg-[#F8F8F6] border-b border-zinc-200 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[#141413]">
                <Wand2 className="w-3.5 h-3.5 text-[#C81E3A]" />
                <span>
                  Paso 2 · Continuidad con IA ({completedAiCount}/{tasks.length} resueltas)
                </span>
              </div>

              {tasks.length > 0 && (
                <button
                  type="button"
                  disabled={isRunningBatch || activeTaskKey !== null || selectedCount === 0}
                  onClick={handleRunBatch}
                  className="inline-flex items-center gap-1.5 px-3 py-1 text-[11px] font-medium bg-[#C81E3A] text-white rounded-md hover:bg-[#AD1832] disabled:opacity-45 cursor-pointer"
                >
                  {isRunningBatch ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <Wand2 className="w-3 h-3" />
                  )}
                  <span>Corregir seleccionadas ({selectedCount})</span>
                </button>
              )}
            </div>

            {tasks.length === 0 ? (
              <div className="px-4 py-5 text-center space-y-1">
                <CheckCircle2 className="w-5 h-5 text-[#2F5D50] mx-auto" />
                <p className="text-xs font-medium text-[#141413]">
                  Sin pendientes de continuidad — listo para descargar.
                </p>
              </div>
            ) : (
              <div className="max-h-[300px] overflow-y-auto divide-y divide-zinc-100">
                {tasks.map((task) => {
                  const key = taskKey(task);
                  const st = taskStatuses[key];
                  const isRunning = activeTaskKey === key;
                  const isDone = st?.status === 'done';
                  const checked = Boolean(selectedTaskKeys[key]);

                  return (
                    <div key={key} className="px-4 py-3 flex items-start justify-between gap-3">
                      <label className="flex items-start gap-2.5 flex-1 min-w-0 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={isDone || isRunningBatch}
                          onChange={(e) =>
                            setSelectedTaskKeys((prev) => ({
                              ...prev,
                              [key]: e.target.checked,
                            }))
                          }
                          className="mt-1 accent-[#C81E3A]"
                        />
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5 text-xs">
                            <span className="font-mono-num font-semibold text-[#141413]">
                              Cap. {task.chapterNumber}
                            </span>
                            <span className="font-medium text-[#141413]">{task.label}</span>
                          </div>
                          <p className="text-[11px] text-zinc-500 mt-0.5 leading-relaxed">
                            {task.instruction}
                          </p>
                          {st?.message && (
                            <p
                              className={`text-[11px] mt-1 font-medium ${
                                st.status === 'error' ? 'text-[#C81E3A]' : 'text-[#2F5D50]'
                              }`}
                            >
                              {st.message}
                            </p>
                          )}
                        </div>
                      </label>

                      <button
                        type="button"
                        disabled={isDone || isRunningBatch || activeTaskKey !== null}
                        onClick={() => handleRunOne(task)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium border border-zinc-200 bg-white text-[#141413] rounded-md hover:bg-zinc-50 disabled:opacity-45 shrink-0 cursor-pointer"
                      >
                        {isRunning ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : isDone ? (
                          <Check className="w-3 h-3 text-[#2F5D50]" />
                        ) : (
                          <Wand2 className="w-3 h-3 text-[#C81E3A]" />
                        )}
                        <span>{isDone ? 'Listo' : 'Corregir'}</span>
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <p className="text-[11px] text-zinc-500 text-center">
            {manuscript.chapters.length} capítulos detectados · La extensión de cada capítulo se
            conserva intacta (no se alarga ni recorta).
          </p>
        </div>
      )}
    </div>
  );
}
