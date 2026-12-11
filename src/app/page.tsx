'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { MAX_FILE_BYTES } from '@/lib/config';
import { Passages } from '@/components/passages';
import type { IndexStatus, LibraryFile, Passage, ReadRequest, SearchMode } from '@/lib/search-types';

type Upload = { name: string; progress: number; state: 'uploading' | 'verifying' | 'done' | 'failed'; error?: string; id?: string };

async function api(path: string, body?: unknown, onRetry?: (message: string) => void) {
  for (let attempt = 0; ; attempt++) {
    const response = await fetch(path, { method: body === undefined ? 'GET' : 'POST', headers: body === undefined ? {} : { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body), cache: 'no-store' });
    const data = await response.json();
    if (response.ok) return data;
    if (data.retryable === true && attempt < 3) {
      const seconds = Number(response.headers.get('retry-after') ?? data.retryAfter ?? 2);
      onRetry?.(`${data.error} Retrying in ${seconds} seconds…`);
      await new Promise(resolve => setTimeout(resolve, Math.max(0, seconds) * 1000));
      continue;
    }
    throw new Error(data.error ?? 'The request failed. Please try again.');
  }
}
function message(error: unknown) { return error instanceof Error ? error.message : 'Something went wrong. Please try again.'; }
function expired(expiresAt: number) { return Date.now() >= expiresAt; }
function bytes(size: number) { return size < 1024 ? `${size} B` : size < 1024 * 1024 ? `${(size / 1024).toFixed(1)} KB` : `${(size / 1024 / 1024).toFixed(1)} MB`; }

function putFile(file: File, url: string, expiresAt: number, progress: (n: number) => void) {
  return new Promise<void>((resolve, reject) => {
    if (Date.now() >= expiresAt) { reject(new Error('Your upload link expired. Select the file again to get a fresh link.')); return; }
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', url);
    xhr.setRequestHeader('Content-Type', file.type || 'application/octet-stream');
    xhr.timeout = 10 * 60 * 1000;
    xhr.upload.onprogress = event => { if (event.lengthComputable) progress(Math.round(event.loaded / event.total * 100)); };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) resolve();
      else if (xhr.status === 403) reject(new Error('Your upload link expired or access was denied. Select the file again for a fresh link.'));
      else reject(new Error(`Upload failed (${xhr.status}). Select the file again to retry.`));
    };
    xhr.onerror = () => reject(new Error('Upload failed: the connection was interrupted. Check your connection and select the file again.'));
    xhr.ontimeout = () => reject(new Error('Upload timed out. Select the file again for a fresh upload link.'));
    xhr.onabort = () => reject(new Error('Upload canceled. Select the file again to retry.'));
    xhr.send(file);
  });
}

export default function Home() {
  const [files, setFiles] = useState<LibraryFile[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploads, setUploads] = useState<Upload[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [searched, setSearched] = useState('');
  const [mode, setMode] = useState<SearchMode>('hybrid');
  const [searchedMode, setSearchedMode] = useState<SearchMode>('hybrid');
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [continuations, setContinuations] = useState<ReadRequest[]>([]);
  const [loadingMore, setLoadingMore] = useState(false);
  const [indexStatus, setIndexStatus] = useState<IndexStatus | null>(null);
  const [indexError, setIndexError] = useState('');
  const [notice, setNotice] = useState('');
  const [opening, setOpening] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const generation = useRef(0);

  async function refresh() {
    const current = ++generation.current;
    setLoading(true); setError(''); setSearched(''); setNotice(''); setNextCursor(null); setContinuations([]);
    try { const data = await api('/api/files'); if (current === generation.current) setFiles(data.files); }
    catch (error) { if (current === generation.current) setError(message(error)); }
    finally { if (current === generation.current) setLoading(false); }
  }
  useEffect(() => {
    let active = true;
    api('/api/files').then(data => { if (active) setFiles(data.files); }).catch(error => { if (active) setError(message(error)); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const data = await api('/api/index-status');
        if (active) { setIndexStatus(data); setIndexError(''); }
      } catch { if (active) setIndexError('Index status is temporarily unavailable. Checking again shortly.'); }
      if (active) timer = setTimeout(poll, 10_000);
    };
    void poll();
    return () => { active = false; clearTimeout(timer); };
  }, [busy]);
  const pendingIndex = indexStatus ? indexStatus.counts.preparing + indexStatus.counts.sending + indexStatus.counts.queued + indexStatus.counts.indexing : 0;

  async function uploadFiles(selected: FileList | File[]) {
    if (busy) return;
    const list = Array.from(selected);
    if (!list.length) return;
    setBusy(true); setError('');
    setUploads(list.map(file => ({ name: file.name, progress: 0, state: 'uploading' })));
    const update = (index: number, patch: Partial<Upload>) => setUploads(current => current.map((item, i) => i === index ? { ...item, ...patch } : item));
    for (const [index, file] of list.entries()) {
      let uploadedId: string | undefined;
      try {
        if (!file.size || file.size > MAX_FILE_BYTES) throw new Error('Choose a nonempty file of up to 100 MB.');
        const signed = await api('/api/uploads', { name: file.name, size: file.size, contentType: file.type || 'application/octet-stream' });
        await putFile(file, signed.url, signed.expiresAt, progress => update(index, { progress }));
        uploadedId = signed.id;
        update(index, { state: 'verifying', progress: 100 });
        await api('/api/uploads/complete', { id: signed.id });
        update(index, { state: 'done' });
      } catch (error) { update(index, { state: 'failed', error: message(error), id: uploadedId }); }
    }
    setBusy(false); setQuery('');
    if (input.current) input.current.value = '';
    await refresh();
  }

  async function confirmUpload(index: number, id: string) {
    try {
      await api('/api/uploads/complete', { id });
      setUploads(current => current.map((item, i) => i === index ? { ...item, state: 'done', error: undefined } : item));
      await refresh();
    } catch (error) { setError(message(error)); }
  }

  async function runSearch(searchQuery: string, searchMode: SearchMode, more = false) {
    if (!searchQuery.trim()) { await refresh(); return; }
    const current = ++generation.current;
    if (more) setLoadingMore(true); else { setLoading(true); setNextCursor(null); setContinuations([]); }
    setError(''); setNotice('');
    try {
      const data = await api('/api/search', { query: searchQuery, mode: searchMode, ...(more && nextCursor ? { cursor: nextCursor } : {}) }, text => { if (current === generation.current) setNotice(text); });
      if (current !== generation.current) return;
      setFiles(previous => more ? [...previous, ...data.files] : data.files);
      setSearched(searchQuery.trim()); setSearchedMode(searchMode); setNotice(data.warnings.join(' '));
      setNextCursor(data.nextCursor); setContinuations(previous => more ? [...previous, ...data.continuations] : data.continuations);
    } catch (error) { if (current === generation.current) setError(message(error)); }
    finally { if (current === generation.current) { setLoading(false); setLoadingMore(false); } }
  }
  async function search(event: React.FormEvent) {
    event.preventDefault();
    await runSearch(query, mode);
  }
  async function morePassages() {
    const current = generation.current;
    setLoadingMore(true); setError('');
    try {
      const next: ReadRequest[] = [];
      const passages: Passage[] = [];
      for (const continuation of continuations) {
        const data = await api('/api/search/passages', continuation);
        passages.push(...data.results);
        if (data.next) next.push(data.next);
      }
      if (current !== generation.current) return;
      setFiles(previous => previous.map(file => ({ ...file, passages: [...(file.passages ?? []), ...passages.filter(passage => passage.span.key === file.object_key && passage.span.versionId === file.versionId)] })));
      setContinuations(next);
    } catch (error) { if (current === generation.current) setError(message(error)); }
    finally { if (current === generation.current) setLoadingMore(false); }
  }

  async function download(file: LibraryFile, preview: boolean) {
    // Reserve the window during the click, before asynchronous work, to avoid popup blocking.
    const tab = preview ? window.open('about:blank', '_blank') : null;
    if (tab) { tab.opener = null; tab.document.title = 'Opening file…'; tab.document.body.textContent = 'Opening your file…'; }
    setOpening(file.id); setError('');
    try {
      const signed = await api(`/api/files/${file.id}/download`, file.versionId === undefined ? {} : { versionId: file.versionId });
      if (expired(signed.expiresAt)) throw new Error('The download link expired. Click Open or Download again for a fresh link.');
      const response = await fetch(signed.url, { cache: 'no-store' });
      if (!response.ok) {
        if (response.status === 403) throw new Error('The download link expired or access was denied. Click again to request a fresh link.');
        throw new Error(`Download failed (${response.status}). Please try again.`);
      }
      const blob = await response.blob();
      // Only preview passive types; active HTML/SVG must download, never run in app origin.
      const safePreview = /^(application\/pdf|text\/plain|image\/(png|jpeg|gif|webp))$/.test(file.content_type);
      const url = URL.createObjectURL(new Blob([blob], { type: safePreview ? file.content_type : 'application/octet-stream' }));
      if (preview && safePreview && tab) tab.location.replace(url);
      else {
        tab?.close();
        const link = document.createElement('a'); link.href = url; link.download = file.name;
        document.body.appendChild(link); link.click(); link.remove();
      }
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (error) { tab?.close(); setError(message(error)); }
    finally { setOpening(null); }
  }

  return <main>
    <header className="topbar"><Link className="brand" href="/"><span className="brand-mark">g</span> File library</Link><span className="local-badge"><i /> Local workspace</span></header>
    <section className="intro"><span className="eyebrow">YOUR KNOWLEDGE, IN ONE PLACE</span><h1>Keep it. Find it.</h1><p>Upload your files. Find what’s inside them with Graphon.</p></section>
    <section className={`dropzone ${dragging ? 'dragging' : ''}`} aria-label="File upload" onDragOver={event => { event.preventDefault(); setDragging(true); }} onDragLeave={() => setDragging(false)} onDrop={event => { event.preventDefault(); setDragging(false); void uploadFiles(event.dataTransfer.files); }}>
      <div className="upload-icon" aria-hidden="true">↑</div><h2>Drop your files here</h2><p>Documents, notes, images, and more. Up to 100 MB per file.</p>
      <button className="primary" disabled={busy} onClick={() => input.current?.click()}>{busy ? 'Uploading…' : 'Choose files'} <span aria-hidden="true">↗</span></button>
      <input ref={input} aria-label="Choose files" type="file" multiple hidden onChange={event => { if (event.target.files) void uploadFiles(event.target.files); }} />
      <span className="privacy-note">Private storage · Search indexing enabled</span>
    </section>
    {uploads.length > 0 && <section className="upload-status" aria-label="Upload progress" aria-live="polite">{uploads.map((item, index) => <div className="upload-item" key={`${index}-${item.name}`}>
      <div className="upload-label"><strong>{item.name}</strong><span>{item.state === 'done' ? 'Uploaded ✓' : item.state === 'verifying' ? 'Verifying…' : item.state === 'failed' ? 'Upload failed' : `${item.progress}%`}</span></div>
      {(item.state === 'uploading' || item.state === 'verifying') && <progress aria-label={`Uploading ${item.name}`} value={item.progress} max="100" />}
      {item.error && <p className="inline-error" role="alert">{item.error} {item.id && <button onClick={() => confirmUpload(index, item.id!)}>Retry verification</button>}</p>}
    </div>)}</section>}
    <section className="library" aria-label="Your files"><div className="section-heading"><div><h2>Your library <span className="count">{files.length}</span></h2><p>Search by meaning or by exact words inside your files.</p></div><button className="quiet" disabled={loading || loadingMore} onClick={() => { setQuery(''); void refresh(); }}>↻ Refresh</button></div>
      <form className="search" onSubmit={search}><span aria-hidden="true">⌕</span><input aria-label="Search files" placeholder="What are you looking for?" value={query} onChange={event => setQuery(event.target.value)} maxLength={2000} /><button disabled={loading || busy || loadingMore} type="submit">{loading ? 'Loading…' : 'Search'}</button></form>
      <div className="search-options"><div className="mode-toggle" role="group" aria-label="Search mode">
        {(['hybrid', 'keyword'] as const).map(value => <button type="button" key={value} aria-pressed={mode === value} disabled={loading || loadingMore} onClick={() => { setMode(value); if (searched) void runSearch(query || searched, value); }}>{value === 'hybrid' ? 'Hybrid' : 'Keyword'}</button>)}
      </div><p>{mode === 'hybrid' ? 'Exact words + meaning' : 'Exact words only — useful for IDs and codes'}</p></div>
      <div className="index-status" role="status" aria-live="polite">
        <span className={`status-dot ${pendingIndex ? 'working' : ''}`} />
        {indexError || (!indexStatus ? 'Checking indexing status…' : pendingIndex > 0 ? `${pendingIndex} ${pendingIndex === 1 ? 'file is' : 'files are'} still indexing. Uploaded files will appear in search when ready.`
          : indexStatus.counts.unknown > 0 ? 'Checking the status of newly uploaded files…'
          : indexStatus.counts.failed > 0 || indexStatus.counts.unsupported > 0 ? `${indexStatus.counts.failed} failed · ${indexStatus.counts.unsupported} unsupported. These files cannot be searched.`
          : indexStatus.counts.ready > 0 ? `All ${indexStatus.counts.ready} files are searchable.` : 'There is nothing to search yet. Upload a file to get started.')}
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      {notice && <p className="notice" role="status">{notice}</p>}
      {searched && <p className="search-summary">Results for “{searched}” <button onClick={() => { setQuery(''); void refresh(); }}>Show all files</button></p>}
      {loading ? <div className="empty">Loading your library…</div> : files.length === 0 ? <div className="empty"><span className="empty-symbol" aria-hidden="true">▤</span><h3>{searched ? pendingIndex ? 'Your files are still indexing' : 'Nothing to search for this query yet' : 'A little space for everything'}</h3><p>{searched ? pendingIndex ? 'Your upload is safe. Search again when the indexing indicator says it is ready.' : 'No results. Try another phrase, or upload more files.' : 'Your uploaded files will appear here, ready to open and search.'}</p></div> : <div className="file-list">{files.map((file, position) => <article className="file-result" key={`${file.id}-${file.versionId ?? 'live'}-${position}`}>
        <div className="file-row"><span className="file-icon" aria-hidden="true">▤</span><div className="file-info"><h3>{file.name}</h3><p>{bytes(file.size)} <span>·</span> {new Date(file.created_at).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}</p>
          <span className={`file-index state-${indexStatus?.files[file.id]?.state ?? 'unknown'}`} title={indexStatus?.files[file.id]?.error}>{indexStatus?.files[file.id]?.state === 'ready' ? 'Searchable' : indexStatus?.files[file.id]?.state === 'failed' ? 'Indexing failed' : indexStatus?.files[file.id]?.state === 'unsupported' ? 'Unsupported for search' : !indexStatus?.files[file.id] || indexStatus.files[file.id].state === 'unknown' ? 'Checking index…' : 'Indexing…'}</span>
          {indexStatus?.files[file.id]?.error && <p className="passage-error">{indexStatus.files[file.id].error}</p>}
        </div><div className="file-actions"><button disabled={opening !== null || file.versionId === null} onClick={() => download(file, true)}>{opening === file.id ? 'Opening…' : 'Open ↗'}</button><button aria-label={`Download ${file.name}`} title="Download file" disabled={opening !== null || file.versionId === null} onClick={() => download(file, false)}>↓</button></div></div>
        {file.spans && <div className="match-details"><p className="result-key">{file.object_key}</p>{file.versionId === null && <p className="passage-error">This matched version no longer exists.</p>}<Passages spans={file.spans} passages={file.passages ?? []} /></div>}
      </article>)}</div>}
      {continuations.length > 0 && <button className="load-more" disabled={loadingMore || loading} onClick={() => void morePassages()}>{loadingMore ? 'Loading…' : 'Load remaining passages'}</button>}
      {nextCursor && <button className="load-more" disabled={loadingMore || loading} onClick={() => void runSearch(searched, searchedMode, true)}>{loadingMore ? 'Loading…' : 'Load more results'}</button>}
      <p className="index-note">Files become searchable when indexing finishes. Refresh your search after a new upload.</p>
    </section><footer>Powered by Graphon <span>Private by default. Yours to explore.</span></footer>
  </main>;
}
