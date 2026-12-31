import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Headphones,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Square,
  Volume2,
} from 'lucide-react';

interface AudioPlayerBarProps {
  text: string;
  chapterTitle: string;
  chapterKey: string;
  theme?: 'light' | 'dark';
  hasNextChapter?: boolean;
  onNextChapter?: () => void;
  autoPlayToken?: number;
}

const SPEED_OPTIONS = [1, 1.25, 1.5, 2] as const;

function splitIntoSpeechChunks(rawText: string, maxLen = 220): string[] {
  const cleaned = rawText
    .replace(/\*\s*\*\s*\*/g, '. ')
    .replace(/[#*_`>]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) return [];

  const sentences = cleaned
    .split(/(?<=[.!?…:;])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const chunks: string[] = [];
  let buffer = '';

  for (const sentence of sentences) {
    if (sentence.length > maxLen) {
      if (buffer) {
        chunks.push(buffer);
        buffer = '';
      }
      const words = sentence.split(' ');
      let part = '';
      for (const word of words) {
        const candidate = part ? `${part} ${word}` : word;
        if (candidate.length > maxLen && part) {
          chunks.push(part);
          part = word;
        } else {
          part = candidate;
        }
      }
      if (part) chunks.push(part);
      continue;
    }

    const candidate = buffer ? `${buffer} ${sentence}` : sentence;
    if (candidate.length > maxLen && buffer) {
      chunks.push(buffer);
      buffer = sentence;
    } else {
      buffer = candidate;
    }
  }

  if (buffer) chunks.push(buffer);
  return chunks;
}

function formatDuration(minutes: number): string {
  const totalSec = Math.max(1, Math.round(minutes * 60));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function AudioPlayerBar({
  text,
  chapterTitle,
  chapterKey,
  theme = 'light',
  hasNextChapter = false,
  onNextChapter,
  autoPlayToken = 0,
}: AudioPlayerBarProps) {
  const isDark = theme === 'dark';
  const supported =
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    'SpeechSynthesisUtterance' in window;

  const chunks = useMemo(() => splitIntoSpeechChunks(text), [text]);
  const totalWords = useMemo(() => {
    const t = text.trim();
    return t ? t.split(/\s+/).filter(Boolean).length : 0;
  }, [text]);

  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [selectedVoiceUri, setSelectedVoiceUri] = useState<string>('');
  const [rate, setRate] = useState<number>(1);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [isPaused, setIsPaused] = useState<boolean>(false);
  const [currentChunk, setCurrentChunk] = useState<number>(0);
  const [autoAdvance, setAutoAdvance] = useState<boolean>(true);

  const sessionIdRef = useRef<number>(0);
  const rateRef = useRef<number>(rate);
  const voiceUriRef = useRef<string>(selectedVoiceUri);
  const chunksRef = useRef<string[]>(chunks);
  const autoAdvanceRef = useRef<boolean>(autoAdvance);
  const onNextChapterRef = useRef<(() => void) | undefined>(onNextChapter);
  const hasNextRef = useRef<boolean>(hasNextChapter);
  const lastChapterKeyRef = useRef<string>(chapterKey);

  useEffect(() => {
    rateRef.current = rate;
  }, [rate]);
  useEffect(() => {
    voiceUriRef.current = selectedVoiceUri;
  }, [selectedVoiceUri]);
  useEffect(() => {
    chunksRef.current = chunks;
  }, [chunks]);
  useEffect(() => {
    autoAdvanceRef.current = autoAdvance;
  }, [autoAdvance]);
  useEffect(() => {
    onNextChapterRef.current = onNextChapter;
  }, [onNextChapter]);
  useEffect(() => {
    hasNextRef.current = hasNextChapter;
  }, [hasNextChapter]);

  // Load available Spanish voices cleanly
  useEffect(() => {
    if (!supported) return;
    const loadVoices = () => {
      const all = window.speechSynthesis.getVoices();
      const spanish = all.filter((v) => v.lang.toLowerCase().startsWith('es'));
      const list = spanish.length > 0 ? spanish : all;
      setVoices(list);
      if (!voiceUriRef.current && list.length > 0) {
        const preferred =
          list.find((v) => /es[-_](mx|es|us|419)/i.test(v.lang)) ?? list[0];
        setSelectedVoiceUri(preferred.voiceURI);
      }
    };
    loadVoices();
    window.speechSynthesis.addEventListener('voiceschanged', loadVoices);
    return () => {
      window.speechSynthesis.removeEventListener('voiceschanged', loadVoices);
    };
  }, [supported]);

  const stopSpeech = useCallback(() => {
    if (!supported) return;
    sessionIdRef.current += 1;
    window.speechSynthesis.cancel();
    setIsPlaying(false);
    setIsPaused(false);
  }, [supported]);

  const speakFromChunk = useCallback(
    (startIndex: number) => {
      if (!supported) return;
      const list = chunksRef.current;
      if (list.length === 0) return;

      const safeIdx = Math.max(0, Math.min(startIndex, list.length - 1));
      const mySession = sessionIdRef.current + 1;
      sessionIdRef.current = mySession;

      window.speechSynthesis.cancel();
      setIsPlaying(true);
      setIsPaused(false);
      setCurrentChunk(safeIdx);

      const speakStep = (idx: number) => {
        if (sessionIdRef.current !== mySession) return;
        const activeList = chunksRef.current;
        if (idx >= activeList.length) {
          setIsPlaying(false);
          setIsPaused(false);
          setCurrentChunk(0);
          if (autoAdvanceRef.current && hasNextRef.current && onNextChapterRef.current) {
            onNextChapterRef.current();
          }
          return;
        }

        setCurrentChunk(idx);
        const utterance = new SpeechSynthesisUtterance(activeList[idx]);
        const chosenVoice = window.speechSynthesis
          .getVoices()
          .find((v) => v.voiceURI === voiceUriRef.current);

        if (chosenVoice) {
          utterance.voice = chosenVoice;
          utterance.lang = chosenVoice.lang;
        } else {
          utterance.lang = 'es-ES';
        }
        utterance.rate = rateRef.current;
        utterance.pitch = 1;

        utterance.onend = () => {
          if (sessionIdRef.current !== mySession) return;
          speakStep(idx + 1);
        };
        utterance.onerror = (ev) => {
          if (sessionIdRef.current !== mySession) return;
          if (ev.error === 'interrupted' || ev.error === 'canceled') return;
          // Try next chunk cleanly instead of stopping silently
          speakStep(idx + 1);
        };

        window.speechSynthesis.speak(utterance);
      };

      speakStep(safeIdx);
    },
    [supported],
  );

  // Stop playback when switching chapters
  useEffect(() => {
    if (lastChapterKeyRef.current !== chapterKey) {
      lastChapterKeyRef.current = chapterKey;
      stopSpeech();
      setCurrentChunk(0);
    }
  }, [chapterKey, stopSpeech]);

  // Trigger autoplay when moving to next chapter automatically
  useEffect(() => {
    if (autoPlayToken > 0 && chunks.length > 0 && supported) {
      const timer = window.setTimeout(() => {
        speakFromChunk(0);
      }, 220);
      return () => window.clearTimeout(timer);
    }
  }, [autoPlayToken, chapterKey, chunks.length, speakFromChunk, supported]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (supported) {
        sessionIdRef.current += 1;
        window.speechSynthesis.cancel();
      }
    };
  }, [supported]);

  const handleTogglePlay = () => {
    if (!supported || chunks.length === 0) return;
    if (isPlaying && !isPaused) {
      window.speechSynthesis.pause();
      setIsPaused(true);
    } else if (isPlaying && isPaused) {
      window.speechSynthesis.resume();
      setIsPaused(false);
    } else {
      speakFromChunk(currentChunk);
    }
  };

  const handleChangeRate = (nextRate: number) => {
    setRate(nextRate);
    rateRef.current = nextRate;
    if (isPlaying && !isPaused) {
      speakFromChunk(currentChunk);
    }
  };

  const handleSkip = (delta: -1 | 1) => {
    if (chunks.length === 0) return;
    const target = Math.max(0, Math.min(chunks.length - 1, currentChunk + delta));
    if (isPlaying) {
      speakFromChunk(target);
    } else {
      setCurrentChunk(target);
    }
  };

  if (!supported) {
    return null;
  }

  const disabled = chunks.length === 0;
  const pct = chunks.length > 0 ? Math.round(((currentChunk + (isPlaying ? 1 : 0)) / chunks.length) * 100) : 0;
  const estMinutes = totalWords > 0 ? totalWords / (155 * rate) : 0;

  return (
    <div
      className={`rounded-xl border px-4 py-3 space-y-2.5 ${
        isDark
          ? 'bg-white/[0.05] border-white/10 text-zinc-100'
          : 'bg-[#F8F8F6] border-zinc-200 text-[#141413]'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0">
          <Headphones
            className={`w-4 h-4 shrink-0 ${isDark ? 'text-[#E598AA]' : 'text-[#C81E3A]'}`}
          />
          <span className="text-xs font-medium truncate">
            Audio del capítulo
            {chapterTitle ? ` · ${chapterTitle}` : ''}
          </span>
          {totalWords > 0 && (
            <span
              className={`text-[11px] font-mono-num shrink-0 ${
                isDark ? 'text-zinc-400' : 'text-zinc-500'
              }`}
            >
              ~{formatDuration(estMinutes)}
            </span>
          )}
        </div>

        {/* Speed buttons: x1, x1.25, x1.5, x2 */}
        <div className="flex items-center gap-1">
          {SPEED_OPTIONS.map((opt) => {
            const active = rate === opt;
            return (
              <button
                key={opt}
                type="button"
                onClick={() => handleChangeRate(opt)}
                className={`px-2 py-1 text-[11px] font-mono-num font-semibold rounded-md transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#C81E3A] text-white'
                    : isDark
                      ? 'bg-white/10 text-zinc-300 hover:bg-white/15'
                      : 'bg-white border border-zinc-200 text-zinc-700 hover:bg-zinc-100'
                }`}
              >
                x{opt}
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={disabled}
            onClick={handleTogglePlay}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg transition-colors disabled:opacity-40 cursor-pointer ${
              isDark
                ? 'bg-[#C81E3A] text-white hover:bg-[#AD1832]'
                : 'bg-[#141413] text-white hover:bg-zinc-800'
            }`}
          >
            {isPlaying && !isPaused ? (
              <>
                <Pause className="w-3.5 h-3.5" />
                <span>Pausar</span>
              </>
            ) : (
              <>
                <Play className="w-3.5 h-3.5" />
                <span>{isPaused ? 'Reanudar' : 'Escuchar'}</span>
              </>
            )}
          </button>

          <button
            type="button"
            disabled={disabled || currentChunk === 0}
            onClick={() => handleSkip(-1)}
            aria-label="Fragmento anterior"
            className={`p-1.5 rounded-lg border disabled:opacity-35 cursor-pointer ${
              isDark
                ? 'border-white/15 text-zinc-200 hover:bg-white/10'
                : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-100'
            }`}
          >
            <SkipBack className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            disabled={disabled || currentChunk >= chunks.length - 1}
            onClick={() => handleSkip(1)}
            aria-label="Siguiente fragmento"
            className={`p-1.5 rounded-lg border disabled:opacity-35 cursor-pointer ${
              isDark
                ? 'border-white/15 text-zinc-200 hover:bg-white/10'
                : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-100'
            }`}
          >
            <SkipForward className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            disabled={!isPlaying && currentChunk === 0}
            onClick={() => {
              stopSpeech();
              setCurrentChunk(0);
            }}
            aria-label="Detener audio"
            className={`p-1.5 rounded-lg border disabled:opacity-35 cursor-pointer ${
              isDark
                ? 'border-white/15 text-zinc-200 hover:bg-white/10'
                : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-100'
            }`}
          >
            <Square className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-[11px]">
          {voices.length > 1 && (
            <label className="inline-flex items-center gap-1.5">
              <Volume2 className={`w-3.5 h-3.5 ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`} />
              <select
                value={selectedVoiceUri}
                onChange={(e) => {
                  setSelectedVoiceUri(e.target.value);
                  voiceUriRef.current = e.target.value;
                  if (isPlaying && !isPaused) {
                    speakFromChunk(currentChunk);
                  }
                }}
                aria-label="Seleccionar voz"
                className={`max-w-[160px] px-2 py-1 rounded-md border text-[11px] focus:outline-none ${
                  isDark
                    ? 'bg-[#191B24] border-white/15 text-zinc-200'
                    : 'bg-white border-zinc-200 text-zinc-700'
                }`}
              >
                {voices.map((v) => (
                  <option key={v.voiceURI} value={v.voiceURI}>
                    {v.name.replace(/Microsoft |Google /i, '')}
                  </option>
                ))}
              </select>
            </label>
          )}

          {hasNextChapter && (
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={autoAdvance}
                onChange={(e) => setAutoAdvance(e.target.checked)}
                className="accent-[#C81E3A]"
              />
              <span className={isDark ? 'text-zinc-300' : 'text-zinc-600'}>
                Seguir al siguiente cap.
              </span>
            </label>
          )}
        </div>
      </div>

      {/* Progress Bar */}
      <div className="flex items-center gap-2.5">
        <div
          className={`flex-1 h-1.5 rounded-full overflow-hidden ${
            isDark ? 'bg-white/10' : 'bg-zinc-200'
          }`}
        >
          <div
            className="h-full bg-[#C81E3A] transition-all duration-200"
            style={{ width: `${Math.min(100, pct)}%` }}
          />
        </div>
        <span
          className={`text-[11px] font-mono-num shrink-0 ${
            isDark ? 'text-zinc-400' : 'text-zinc-500'
          }`}
        >
          {chunks.length > 0 ? `${currentChunk + (isPlaying ? 1 : 0)} / ${chunks.length}` : 'Sin texto'}
        </span>
      </div>
    </div>
  );
}
