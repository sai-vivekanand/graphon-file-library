# Graphon File Library

A local, single-user file library built with Next.js, TypeScript, and SQLite. Upload directly to private Graphon storage, open or download files, and search their contents after indexing finishes.

## Demo Screenshots

### Upload & Live Indexing Status
![Upload and file library view](public/uploads.jpg)

### Hybrid / Keyword Search with Hydrated Passages
![Search results with matched passages and page no.s](public/search.jpg)

![Search results with matched image, passages and page no.s](public/search_pic_meaning.jpg)

## Run

```sh
npm install
npm run dev
```

Open http://127.0.0.1:3000. The project includes a local Node 24 runtime used by npm scripts. For a production build on this machine:

```sh
npm run build
npm start
```

## Graphon configuration

- Workspace: `sai vivekanand reddy vangala's workspace` (`wsp8sboo28ctds1`)
- Bucket: `graphon-file-library-dev` (`bktTsl7u8lEu5`)
- Private, indexing enabled, GCP, US multi-region
- Editor key name: `graphon-file-library development`
- Secret: `GRAPHON_API_KEY`, loaded by Next.js from ignored `.env.local`
- Non-secret constants: `src/lib/config.ts` (workspace, S3 endpoint, API origin, bucket)
- S3 region: `us-east-1`; path-style addressing; AWS Signature V4

The configured key is already stored locally. Do not display or commit `.env.local`. On a new machine, authenticate the Graphon CLI, select this workspace, and create an editor key directly into the ignored env file:

```sh
graphon login
graphon workspaces use wsp8sboo28ctds1
graphon api-keys create --name "graphon-file-library development" --role editor --write-env .env.local
```

## How files move

1. The browser sends the file name, type, and size to `/api/uploads`.
2. The server generates a UUID object key, records a pending upload in SQLite, and signs a five-minute PUT URL.
3. The browser uploads directly to Graphon with XMLHttpRequest upload progress. No file bytes pass through the Next.js server.
4. The browser calls `/api/uploads/complete`. The server verifies the stored file's size and type with S3 HEAD before marking the record complete. Verification can be retried without uploading again.
5. `/api/files` lists completed records. SQLite stores object keys and metadata, never signed URLs.
6. Open and Download request a fresh five-minute GET URL. The browser fetches the bytes directly from Graphon and reports expiry/network failures. Passive file types can preview; active formats such as HTML and SVG download instead of executing in the app origin.
7. Search calls Graphon's API on the server, scoped to this app's owner prefix. Choose Hybrid (words and meaning) or Keyword (exact words). Results keep Graphon's rank order, show object keys and place labels, and hydrate original spans through `read-spans` in batches of at most 50. Text is rendered verbatim; audio/video transcript lines retain timestamps. Image spans request `include: ["raw"]` and `delivery: "url"` and display `raw.url` directly.
8. Load more results keeps the original query and mode with `nextCursor`. Load remaining passages follows `read-spans` continuations. Opening a search result signs the matched `versionId`; missing versions have disabled open/download controls.
9. Per-file indexing badges and the summary refresh every ten seconds, including after uploads. Preparing, sending, queued, and indexing files are visibly pending; failed and unsupported files show a distinct state. Unknown status is never presented as ready.

Retryable Graphon errors honor `Retry-After` with bounded retries; disabled indexing and expired cursors show actionable messages. Search and span reads run server-side using the existing editor key. Read-only search itself requires only viewer access.

The 100 MiB file limit bounds browser memory during downloads. Failed transfers remain pending and do not appear in the file list. Files and incomplete upload records are never automatically deleted.

## Local persistence and access

SQLite lives in `data/library.sqlite` (ignored by Git). Keep the `data` folder to preserve file metadata across restarts, and back it up along with your deployment. Files themselves remain in Graphon.

This version serves one local owner. Both server scripts bind to `127.0.0.1`, and API routes reject non-local hosts and cross-origin browser requests. Public or multi-user deployment requires real authentication and authorization, tenant-scoped records/keys, and persistent database storage. Do not expose this local app through a reverse proxy as-is.

## Checks

Start the app before browser tests. Tests use installed Google Chrome.

```sh
npm run lint
npm run typecheck
npm run build
npm test
```

The upload test writes a new sample object to Graphon on each run and retains it. It checks direct browser PUT, exact downloaded bytes, persistence after reload, and mobile overflow. Other tests simulate expired links and failed transfers without creating objects. Read-only search/open tests require the indexed sample to exist.

```sh
graphon buckets index-status graphon-file-library-dev --watch
graphon buckets index-status graphon-file-library-dev --filter failed
graphon buckets index-status graphon-file-library-dev --filter unsupported
```

Initial validation: `graphon-sample.txt`, 496 bytes, SHA-256 `f859c8c93b4ded3f02a1f25d077c4156f48826e4511d9b3b6439aee4b3762d29`. Uploaded and downloaded through the app with exact byte equality. Index: 1 ready and all other states zero. Search for `Who coordinates Project Aurora?` returned the sample.

References: [Graphon S3 API](https://docs.graphon.ai/api/s3.md), [Graphon search](https://docs.graphon.ai/api/search/search-objects.md).

Search upgrade validation: all three existing files were ready before real tests. Hybrid and Keyword requests returned hydrated text; PDF results included page ranges; matched-version opening succeeded. Six search tests cover real retrieval plus simulated image previews, transcript lines, per-span errors, continuations, pagination, retry timing, and indexing transitions. Run `npm test -- tests/search.spec.ts` to repeat these read-only checks (the PDF check uses the existing `Divine_Comedy.pdf`).
