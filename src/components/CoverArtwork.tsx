import { useState } from 'react';
import { BookOpen } from 'lucide-react';
import { COVER_PRESET_META } from '../lib/covers';
import type { Novel } from '../types/novel';

interface CoverArtworkProps {
  novel: Novel;
  customCoverDataUrl: string | null;
  className?: string;
  compact?: boolean;
}

export function CoverArtwork({
  novel,
  customCoverDataUrl,
  className = '',
  compact = false,
}: CoverArtworkProps) {
  const [imgError, setImgError] = useState(false);

  // If the author uploaded a custom 3:4 cover, render it clean and full-bleed
  // with NO overlaid text or gradient scrim.
  if (customCoverDataUrl) {
    return (
      <div
        className={`relative aspect-[3/4] w-full overflow-hidden bg-zinc-100 ${className}`}
      >
        <img
          src={customCoverDataUrl}
          alt={`Portada personalizada de ${novel.title}`}
          referrerPolicy="no-referrer"
          className="w-full h-full object-cover block"
        />
      </div>
    );
  }

  // Minimalist typographic bunkobon edition
  if (novel.coverPreset === 'typographic' || imgError) {
    const accent = novel.coverAccent || '#C81E3A';
    return (
      <div
        className={`relative aspect-[3/4] w-full overflow-hidden bg-[#FCFBF8] border border-zinc-200 flex flex-col justify-between p-5 ${className}`}
      >
        <div
          aria-hidden="true"
          className="h-1.5 w-12"
          style={{ backgroundColor: accent }}
        />
        <div className="my-auto py-4">
          <p className="text-[11px] text-zinc-500 mb-2 truncate">{novel.genre}</p>
          <h4
            className={`font-display font-semibold text-[#141413] leading-tight break-words ${
              compact ? 'text-base line-clamp-3' : 'text-xl sm:text-2xl line-clamp-4'
            }`}
          >
            {novel.title || 'Novela sin título'}
          </h4>
          {novel.subtitle && !compact && (
            <p className="mt-2 text-xs text-zinc-600 line-clamp-2 leading-relaxed">
              {novel.subtitle}
            </p>
          )}
        </div>
        <div className="flex items-center justify-between pt-3 border-t border-zinc-200 text-[11px] text-zinc-500">
          <span className="font-mono-num">Vol. 1</span>
          <span>BunkoTaller</span>
        </div>
      </div>
    );
  }

  const preset =
    COVER_PRESET_META[novel.coverPreset] ?? COVER_PRESET_META.fantasy_twilight;

  return (
    <div
      className={`relative aspect-[3/4] w-full overflow-hidden bg-zinc-900 ${className}`}
    >
      <img
        src={preset.imageUrl}
        alt={`Portada ilustrada: ${novel.title}`}
        referrerPolicy="no-referrer"
        onError={() => setImgError(true)}
        className="w-full h-full object-cover block"
      />
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/15 to-transparent"
      />
      <div className="absolute inset-x-0 bottom-0 p-4 text-white">
        <p className="text-[11px] text-white/80 truncate mb-1">
          {novel.genre} · Vol. 1
        </p>
        <h4
          className={`font-display font-semibold leading-snug text-white ${
            compact ? 'text-sm line-clamp-2' : 'text-lg line-clamp-3'
          }`}
        >
          {novel.title || 'Novela sin título'}
        </h4>
      </div>
      {imgError && (
        <div className="absolute inset-0 flex items-center justify-center bg-zinc-100 text-zinc-500">
          <BookOpen className="w-8 h-8" />
        </div>
      )}
    </div>
  );
}
