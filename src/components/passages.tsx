'use client';
import { useState } from 'react';
import type { Passage, Span } from '@/lib/search-types';

function time(value: number) {
  const minutes = Math.floor(value / 60);
  return `${minutes}:${(value % 60).toFixed(value % 1 ? 1 : 0).padStart(2, '0')}`;
}
export function place(span: Span) {
  const pages = span.pages ?? (span.unit === 'pages' ? { start: span.start ?? 1, end: Math.max(span.start ?? 1, (span.end ?? 2) - 1) } : undefined);
  const pageLabel = pages ? pages.start === pages.end ? `Page ${pages.start}` : `Pages ${pages.start}–${pages.end}` : '';
  const range = span.unit === 'chars' ? `Characters ${span.start ?? 0}–${span.end ?? 0}`
    : span.unit === 'seconds' ? `${time(span.start ?? 0)}–${time(span.end ?? 0)}` : '';
  return [pageLabel, range].filter(Boolean).join(' · ') || 'Whole file';
}
function PreviewImage({ passage }: { passage: Passage }) {
  const [failed, setFailed] = useState(false);
  if (failed) return <p className="passage-error">Image preview expired or could not load. Run the search again for a fresh preview.</p>;
  // Graphon supplies an expiring URL. Display it directly without caching via Next's image optimizer.
  // eslint-disable-next-line @next/next/no-img-element
  return <img className="passage-image" src={passage.raw!.url} alt={`Matched image — ${place(passage.span)}`} onError={() => setFailed(true)} referrerPolicy="no-referrer" />;
}
export function Passages({ passages, spans }: { passages: Passage[]; spans: Span[] }) {
  return <div className="passages" aria-label="Matched passages">
    {passages.length === 0 && spans.map((span, i) => <p className="passage-place" key={i}>{place(span)} — Preview unavailable.</p>)}
    {passages.map((passage, index) => <section className="passage" key={`${passage.span.key}-${passage.span.start}-${index}`}>
      <h4 className="passage-place">{place(passage.span)}</h4>
      {passage.error ? <p className="passage-error">{passage.error.message || `This passage could not be read (${passage.error.code}).`}</p> : <>
        {passage.text !== undefined && <p className="passage-text">{passage.text}</p>}
        {passage.lines?.map((line, i) => <p className="transcript-line" key={i}><span>{time(line.start)}–{time(line.end)}</span><span>{line.text}</span></p>)}
        {passage.raw?.url && passage.contentType?.startsWith('image/') && <PreviewImage key={passage.raw.url} passage={passage} />}
        {passage.text === undefined && !passage.lines?.length && !passage.raw?.url && <p className="passage-error">No preview is available for this passage.</p>}
      </>}
    </section>)}
  </div>;
}
