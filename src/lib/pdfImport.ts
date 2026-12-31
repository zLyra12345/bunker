import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { parseArcRangesFromStory, findArcForChapter } from './continuity';
import { clampInt, clampText, countWords, generateId } from './novelUtils';
import {
  CHAPTER_LIMITS,
  NOVEL_LIMITS,
  type ChapterItem,
  type NovelBundle,
} from '../types/novel';

GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

interface PdfLine {
  x: number;
  y: number;
  height: number;
  text: string;
}

export interface ParsedPdfResult {
  bundle: NovelBundle;
  coverBlob: Blob | null;
  pageCount: number;
  hasImageCover: boolean;
}

interface RawChapter {
  number: number;
  title: string;
  paragraphs: string[];
}

function cleanFileTitle(fileName: string): string {
  const base = fileName
    .replace(/\.pdf$/i, '')
    .replace(/_[0-9a-f]{8}$/i, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return base || 'Novela importada (PDF)';
}

function normalizeDialogueAndSeparators(paragraphs: string[]): string[] {
  const out: string[] = [];
  for (const raw of paragraphs) {
    const t = raw
      .replace(/\u00a0/g, ' ')
      .replace(/\bKaio-\s+shin\b/gi, (m) => (m[0] === m[0].toUpperCase() ? 'Kaio-shin' : 'kaio-shin'))
      .replace(/\bZeno-\s+sama\b/gi, 'Zeno-sama')
      .trim();
    if (!t) continue;
    if (/^\*\s*\*\s*\*$/.test(t) || /^[*•·]{3,}$/.test(t)) {
      if (out[out.length - 1] !== '* * *') {
        out.push('* * *');
      }
      continue;
    }
    // Rejoin stray PDF line-wrap dialogue closing punctuation (e.g. "—. Todavía son finos.")
    if (/^—[.,;:!?]/.test(t) && out.length > 0 && out[out.length - 1] !== '* * *') {
      out[out.length - 1] = `${out[out.length - 1]}${t}`;
      continue;
    }
    out.push(t);
  }
  return out;
}

function canvasToJpegBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob || blob.size === 0) {
          reject(new Error('No se pudo convertir la portada del PDF a imagen JPEG.'));
          return;
        }
        resolve(blob);
      },
      'image/jpeg',
      quality,
    );
  });
}

async function renderPageOneCoverBlob(
  pdfPage: Awaited<ReturnType<Awaited<ReturnType<typeof getDocument>['promise']>['getPage']>>,
): Promise<Blob | null> {
  const baseViewport = pdfPage.getViewport({ scale: 1 });
  if (!baseViewport.width || !baseViewport.height) return null;

  const targetWidth = 600;
  const targetHeight = 800;
  const scale = Math.max(targetWidth / baseViewport.width, targetHeight / baseViewport.height, 1.5);
  const renderViewport = pdfPage.getViewport({ scale });

  const sourceCanvas = document.createElement('canvas');
  sourceCanvas.width = Math.round(renderViewport.width);
  sourceCanvas.height = Math.round(renderViewport.height);
  const sourceCtx = sourceCanvas.getContext('2d');
  if (!sourceCtx) return null;

  sourceCtx.fillStyle = '#FFFFFF';
  sourceCtx.fillRect(0, 0, sourceCanvas.width, sourceCanvas.height);

  await pdfPage.render({
    canvasContext: sourceCtx,
    viewport: renderViewport,
    canvas: sourceCanvas,
  }).promise;

  // Auto-trim wide near-white outer margins (e.g. revised PDF cover framed inside white page borders)
  let trimX = 0;
  let trimY = 0;
  let trimW = sourceCanvas.width;
  let trimH = sourceCanvas.height;
  try {
    const imgData = sourceCtx.getImageData(0, 0, sourceCanvas.width, sourceCanvas.height);
    const { data, width, height } = imgData;
    let minX = width;
    let minY = height;
    let maxX = -1;
    let maxY = -1;
    const step = width > 1200 ? 2 : 1;
    for (let y = 0; y < height; y += step) {
      for (let x = 0; x < width; x += step) {
        const idx = (y * width + x) * 4;
        const r = data[idx];
        const g = data[idx + 1];
        const b = data[idx + 2];
        if (r < 238 || g < 238 || b < 238) {
          if (x < minX) minX = x;
          if (y < minY) minY = y;
          if (x > maxX) maxX = x;
          if (y > maxY) maxY = y;
        }
      }
    }
    if (maxX > minX && maxY > minY) {
      const candidateW = maxX - minX + 1;
      const candidateH = maxY - minY + 1;
      // Sanity guard: only apply crop when detected artwork covers at least 25% of width/height
      if (candidateW >= width * 0.25 && candidateH >= height * 0.25) {
        trimX = minX;
        trimY = minY;
        trimW = candidateW;
        trimH = candidateH;
      }
    }
  } catch {
    // Keep full canvas if pixel read is unavailable
  }

  // Fit/crop neatly onto 3:4 (600x800) editorial cover frame
  const outCanvas = document.createElement('canvas');
  outCanvas.width = targetWidth;
  outCanvas.height = targetHeight;
  const outCtx = outCanvas.getContext('2d');
  if (!outCtx) return null;

  const srcRatio = trimW / trimH;
  const dstRatio = targetWidth / targetHeight;
  let sx = trimX;
  let sy = trimY;
  let sw = trimW;
  let sh = trimH;

  if (srcRatio > dstRatio) {
    sw = trimH * dstRatio;
    sx = trimX + (trimW - sw) / 2;
  } else if (srcRatio < dstRatio) {
    sh = trimW / dstRatio;
    sy = trimY + (trimH - sh) / 2;
  }

  outCtx.fillStyle = '#0E0F14';
  outCtx.fillRect(0, 0, targetWidth, targetHeight);
  outCtx.drawImage(sourceCanvas, sx, sy, sw, sh, 0, 0, targetWidth, targetHeight);

  let blob = await canvasToJpegBlob(outCanvas, 0.88);
  if (blob.size > 420_000) {
    blob = await canvasToJpegBlob(outCanvas, 0.74);
  }
  return blob;
}

function groupItemsIntoLines(items: Array<Record<string, unknown>>): PdfLine[] {
  const lines: PdfLine[] = [];
  let current: PdfLine | null = null;

  for (const raw of items) {
    const str = typeof raw.str === 'string' ? raw.str : '';
    if (!str.trim()) continue;
    const transform = Array.isArray(raw.transform) ? raw.transform : [1, 0, 0, 1, 0, 0];
    const x = Number(transform[4] ?? 0);
    const y = Math.round(Number(transform[5] ?? 0) * 10) / 10;
    const height = Math.max(8, Number(raw.height ?? 11) || 11);

    if (!current || Math.abs(current.y - y) > 3.2) {
      if (current) lines.push(current);
      current = { x, y, height, text: str };
    } else {
      const needsSpace =
        current.text.length > 0 &&
        !current.text.endsWith(' ') &&
        !str.startsWith(' ') &&
        !str.startsWith(',') &&
        !str.startsWith('.') &&
        !str.startsWith(';') &&
        !str.startsWith(':') &&
        !str.startsWith('—');
      current.text += (needsSpace ? ' ' : '') + str;
      current.height = Math.max(current.height, height);
    }
  }
  if (current) lines.push(current);
  return lines;
}

function estimateBaseLeftMargin(allPagesLines: PdfLine[][]): number {
  const leftValues: number[] = [];
  for (const pageLines of allPagesLines) {
    for (const line of pageLines) {
      if (line.text.trim().length >= 35 && !/^Cap[ií]tulo\s+\d+/i.test(line.text.trim())) {
        leftValues.push(Math.round(line.x));
      }
    }
  }
  if (leftValues.length === 0) return 65;
  leftValues.sort((a, b) => a - b);
  // Use 15th percentile to avoid outliers while capturing the true wrapped left margin
  return leftValues[Math.floor(leftValues.length * 0.15)] ?? leftValues[0];
}

export async function parsePdfBufferToNovelBundle(
  buffer: ArrayBuffer,
  ownerId: string,
  fileName: string,
  options?: {
    storyPromptForArcs?: string;
    wordGoalPerChapter?: number;
    maxWordsPerChapter?: number;
    defaultTitle?: string;
    defaultSubtitle?: string;
  },
): Promise<ParsedPdfResult> {
  const data = new Uint8Array(buffer.slice(0));
  const loadingTask = getDocument({ data });
  const pdfDoc = await loadingTask.promise;
  const pageCount = pdfDoc.numPages;

  // Read page text lines
  const allPagesLines: PdfLine[][] = [];
  let pageOneTextChars = 0;
  let pageOneHasChapter = false;

  for (let p = 1; p <= pageCount; p++) {
    const page = await pdfDoc.getPage(p);
    const tc = await page.getTextContent();
    const lines = groupItemsIntoLines(tc.items as unknown as Array<Record<string, unknown>>);
    allPagesLines.push(lines);

    if (p === 1) {
      const p1Text = lines.map((l) => l.text.trim()).join(' ').trim();
      pageOneTextChars = p1Text.length;
      pageOneHasChapter = /\bCap[ií]tulo\s+1\b/i.test(p1Text);
    }
  }

  // Treat page 1 as an illustrated cover if it has no Chapter 1 and little/no body text
  const hasImageCover = pageCount > 1 && !pageOneHasChapter && pageOneTextChars < 240;
  let coverBlob: Blob | null = null;
  if (hasImageCover) {
    try {
      const p1 = await pdfDoc.getPage(1);
      coverBlob = await renderPageOneCoverBlob(p1);
    } catch (err) {
      console.warn('[BunkoTaller] No se pudo renderizar la portada del PDF:', err);
      coverBlob = null;
    }
  }

  const baseMarginX = estimateBaseLeftMargin(allPagesLines);
  const startPageIdx = hasImageCover ? 1 : 0;

  const rawChapters: RawChapter[] = [];
  let current: RawChapter | null = null;

  for (let pIdx = startPageIdx; pIdx < allPagesLines.length; pIdx++) {
    const pageLines = allPagesLines[pIdx];
    let prevY: number | null = null;
    let prevLineH = 11;

    for (const line of pageLines) {
      const text = line.text.trim();
      if (!text) continue;

      // Skip standalone page numbers (centered small digits at bottom/top of page)
      if (/^\d{1,4}$/.test(text) && line.x > baseMarginX + 60) {
        prevY = line.y;
        prevLineH = line.height;
        continue;
      }

      const chapMatch = text.match(/^Cap[ií]tulo\s+(\d+)(?:\s*[:.—–-]\s*(.*))?$/i);
      const isHeading =
        Boolean(chapMatch) &&
        (line.height >= 12.5 || line.x > baseMarginX + 70 || text.length <= 70);

      if (chapMatch && isHeading) {
        if (current) {
          current.paragraphs = normalizeDialogueAndSeparators(current.paragraphs);
          rawChapters.push(current);
        }
        current = {
          number: parseInt(chapMatch[1], 10),
          title: (chapMatch[2] ?? '').trim(),
          paragraphs: [],
        };
        prevY = line.y;
        prevLineH = line.height;
        continue;
      }

      if (!current) {
        // Text appearing before "Capítulo 1" (e.g., preface/prologue)
        if (text.length > 2) {
          current = {
            number: 1,
            title: '',
            paragraphs: [],
          };
        } else {
          continue;
        }
      }

      if (/^\*\s*\*\s*\*$/.test(text) || /^[*•·]{3,}$/.test(text)) {
        current.paragraphs.push('* * *');
        prevY = line.y;
        prevLineH = line.height;
        continue;
      }

      const isIndented = line.x > baseMarginX + 9;
      const dy = prevY !== null ? prevY - line.y : 0;
      const lastPara = current.paragraphs[current.paragraphs.length - 1] ?? '';
      const startsNewPara =
        current.paragraphs.length === 0 ||
        lastPara === '* * *' ||
        isIndented ||
        dy > prevLineH * 1.7 ||
        (text.startsWith('—') && !/^—[.,;:!?]/.test(text));

      if (startsNewPara) {
        current.paragraphs.push(text);
      } else {
        const joined =
          lastPara.endsWith('-') && !lastPara.endsWith(' -')
            ? lastPara.slice(0, -1) + text
            : `${lastPara} ${text}`;
        current.paragraphs[current.paragraphs.length - 1] = joined;
      }

      prevY = line.y;
      prevLineH = line.height;
    }
  }

  if (current) {
    current.paragraphs = normalizeDialogueAndSeparators(current.paragraphs);
    rawChapters.push(current);
  }

  const now = Date.now();
  const novelId = generateId('nov');
  const arcRanges = options?.storyPromptForArcs
    ? parseArcRangesFromStory(options.storyPromptForArcs)
    : [];
  const chapGoal = clampInt(
    options?.wordGoalPerChapter ?? 2500,
    CHAPTER_LIMITS.WORD_GOAL_MIN,
    CHAPTER_LIMITS.WORD_GOAL_MAX,
  );

  const chapters: ChapterItem[] = rawChapters
    .slice(0, NOVEL_LIMITS.MAX_CHAPTERS)
    .map((rc, idx) => {
      const chapNum = rc.number || idx + 1;
      const content = clampText(rc.paragraphs.join('\n\n').trim(), CHAPTER_LIMITS.CONTENT_MAX);
      const wc = countWords(content);
      const matchedArc = arcRanges.length > 0 ? findArcForChapter(arcRanges, chapNum) : null;
      const actPhase = matchedArc
        ? `Arco ${matchedArc.arcNumber} · Cap. ${chapNum}`
        : `Capítulo ${chapNum}`;
      const title = rc.title
        ? clampText(`Capítulo ${chapNum} · ${rc.title}`, CHAPTER_LIMITS.TITLE_MAX)
        : `Capítulo ${chapNum}`;

      return {
        id: generateId('chap'),
        ownerId,
        novelId,
        actPhase: clampText(actPhase, CHAPTER_LIMITS.ACT_MAX),
        title,
        povCharacterId: '',
        povCharacterName: '',
        sceneGoal: '',
        conflict: '',
        cliffhanger: '',
        // Mark imported PDF chapters as 'revisado' so batch continuation skips them and preserves Claude drafts
        status: wc > 0 ? 'revisado' : 'idea',
        wordGoal: chapGoal,
        content,
        wordCount: wc,
        order: idx,
        createdAt: now + idx,
        updatedAt: now + idx,
      };
    });

  const totalWords = chapters.reduce((acc, ch) => acc + ch.wordCount, 0);
  const title = clampText(options?.defaultTitle ?? cleanFileTitle(fileName), NOVEL_LIMITS.TITLE_MAX);
  const subtitle = clampText(
    options?.defaultSubtitle ?? `Importado desde PDF (${pageCount} páginas)`,
    NOVEL_LIMITS.SUBTITLE_MAX,
  );

  const bundle: NovelBundle = {
    novel: {
      id: novelId,
      ownerId,
      title,
      subtitle,
      genre: 'Fantasía / Isekai',
      logline: '',
      openingHook: '',
      centralConflict: '',
      theme: '',
      wordGoal: Math.max(55000, Math.min(NOVEL_LIMITS.WORD_GOAL_MAX, Math.max(totalWords, chapters.length * chapGoal))),
      coverPreset: 'fantasy_twilight',
      coverAccent: '#C81E3A',
      totalWords,
      chapterCount: chapters.length,
      createdAt: now,
      updatedAt: now,
    },
    characters: [],
    world: [],
    chapters,
  };

  return {
    bundle,
    coverBlob,
    pageCount,
    hasImageCover,
  };
}

export async function parsePdfFileToNovelBundle(
  file: File,
  ownerId: string,
  options?: Parameters<typeof parsePdfBufferToNovelBundle>[3],
): Promise<ParsedPdfResult> {
  const buffer = await file.arrayBuffer();
  return parsePdfBufferToNovelBundle(buffer, ownerId, file.name, options);
}
