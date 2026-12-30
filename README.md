# AI Editor

An embeddable rich-text editor for web applications, built on Tiptap's open-source core. It adds
real custom list numbering (`[0001]`, `[0002]`), an AI assistant whose edits arrive as suggestions
to accept or reject, Word import, and Word and PDF export. Import and export run in the browser.

It needs no Tiptap account, paid extension or hosted editor service. The host application owns
documents, users, access control and saving.

## Run the application

Requires Node.js 20.9 or later and PostgreSQL.

1. Create an empty database, for example `patent_editor` in pgAdmin.
2. Copy `.env.example` to `.env`. Fill in `DATABASE_URL` and `BETTER_AUTH_SECRET`.
3. Start it:

```bash
npm install
npm run dev        # http://localhost:3000
```

Starting it also creates or updates the tables. Open the address and create an account.

The application lists your documents, saves while you type, keeps earlier versions and lets you
restore deleted documents. Each person sees only their own; sharing is not included yet.

- **Where things are:** Postgres has the accounts and, for every document and version, its name,
  dates and the path of its text. The texts and pictures are files in S3, or in `DOCUMENTS_DIR`
  while `S3_BUCKET` is empty. A backup needs both.
- **Permissions of the S3 key:** `PutObject`, `GetObject` and `DeleteObject` for `<prefix>/images/*`
  and `<prefix>/documents/*`. Every save stores a new file and then deletes the one it replaces.
- **Do not change `S3_BUCKET`, `S3_PREFIX` or `DOCUMENTS_DIR` alone** once there are documents. Copy
  the files to the new place first, because the paths in the database stay the same.
- **Word copies in S3:** with a bucket set, each named version is also stored there as a Word file, under
  `documents/<account>/<document>/`. The application never reads or deletes these copies.
- **Development and production in one bucket:** `S3_PREFIX` starts every path, as in
  `dev/images/…` and `prod/images/…`. Give each its own database too.
- **Documents from the earlier file storage:** create an account, then run
  `npm run documents:import -- you@example.com`. The files are copied, not changed.
- **Versions:** the text is kept about every ten minutes while you edit, before most of it is
  replaced, and before a restore. All versions stay for a day, then one an hour for a week, then
  one a day. **File → Save version…** keeps the current text under a name; those are never removed
  automatically. The version page previews accepted text; restoring also brings back that version's
  suggestions.
- **Two tabs:** if a document was changed in another tab, the save is refused and your text is kept
  in Version history.

### Before hosting it for others

`npm run dev` and `npm start` accept connections from this computer only. These are missing for a
public server: confirming e-mail addresses and resetting passwords, which both need an e-mail
service. Without them, anyone can register with any address and use the AI up to `AI_DAILY_LIMIT`.

Behind a proxy, also set `APP_URL` to the public https address, let the proxy pass on the original
`Host`, and name the client address header it sets in `src/server/auth/auth.ts`. Until then all
visitors share one limit for sign-in attempts.

| Command | Purpose |
|---|---|
| `npm run build`, `npm start` | Production build, faster than `npm run dev` |
| `npm run build:lib` | Builds the installable package into `dist/` |
| `npm run typecheck`, `npm run lint`, `npm test` | Checks |

## Configure AI

Without configuration the assistant says so, and the rest of the editor works. Copy `.env.example`
to `.env`, set one provider, and restart the server.

| Provider | Variables |
|---|---|
| Anthropic Claude | `AI_PROVIDER=anthropic`, `ANTHROPIC_API_KEY`, optional `ANTHROPIC_MODEL` (default `claude-opus-5-6`) |
| OpenAI | `AI_PROVIDER=openai`, `OPENAI_API_KEY`, `OPENAI_MODEL` (must support Structured Outputs) |
| Development mock | `AI_PROVIDER=mock`. Canned output, labelled "Mock" everywhere, refused in production |

- Keys are read on the server only. Never prefix them with `NEXT_PUBLIC_`.
- Providers bill API usage to your account.
- `claude-opus-5-6` requires 30-day data retention. Organisations with zero data retention should
  set `ANTHROPIC_MODEL=claude-opus-5-5` unless Anthropic has authorised them.
- If Claude declines a request, a server-side fallback may let another Claude model answer it.

## Integrate it

```tsx
'use client';
import { AiEditor, createHttpAiAdapter } from 'ai-editor';

const ai = createHttpAiAdapter({ endpoint: '/api/ai' });

export function DocumentPage({ record, user }) {
  return (
    <div style={{ height: '100dvh' }}>
      <AiEditor
        key={record.id}                              // remount to switch documents
        title={record.title}
        initialContent={record.doc}
        initialSuggestions={record.suggestions}
        user={{ id: user.id, name: user.name }}
        onSave={async ({ doc, suggestions }) => {    // reject to show "Not saved"
          const response = await fetch(`/api/documents/${record.id}`, {
            method: 'PUT',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ doc, suggestions }),
          });
          if (!response.ok) throw new Error('The server did not accept the document.');
        }}
        autosaveDelay={2000}
        onImageUpload={async (file) => ({ src: await uploadToYourStorage(file) })}
        ai={ai}
        allowDocumentContext                         // off by default
        onSuggestionEvent={(event, pending) => audit(event, pending)}
        features={{ pageBreaks: false }}
      />
    </div>
  );
}
```

The AI endpoint is a server route in your application:

```ts
// app/api/ai/route.ts
import { createAiRouteHandlers } from 'ai-editor/server';

export const { GET, POST } = createAiRouteHandlers({
  authorize: async (request) => Boolean(await getSession(request)), // also rate-limit here
});
```

A complete working host is in
[`src/app/documents/[id]/DocumentEditor.tsx`](src/app/documents/%5Bid%5D/DocumentEditor.tsx).

### Props

| Prop | Purpose |
|---|---|
| `initialContent`, `initialSuggestions` | Stored document and its pending suggestions. Read on mount |
| `title`, `onTitleChange(title)` | Document name, also used for exported files. Without the callback it cannot be edited. Importing a Word file reports its file name |
| `onChange(snapshot)` | Called about 250 ms after edits and review actions |
| `onSave(snapshot)`, `autosaveDelay` | Persistence. "Saved" appears only after the promise resolves |
| `onSaveVersion(name, snapshot)` | Adds File → Save version…. Keep the snapshot under that name |
| `saveStatus` | Overrides the displayed save state |
| `user`, `readOnly` | Reviewer identity for events; view-only mode |
| `features` | Turns controls on or off (`EditorFeatures`) |
| `onImageUpload(file)` | Stores an image and returns `{ src, alt }`. Without it, only image URLs work |
| `insertActions` | Extra entries for the Insert menu |
| `ai`, `allowDocumentContext` | AI adapter; permission to send the whole document |
| `onSuggestionEvent(event, pending)` | `added`, `accepted`, `rejected`, `discarded`, `restored` |
| `exportService`, `onExport(result)` | Replace the exporters, or receive the file instead of a download |

A `ref` exposes `getSnapshot()`, `save()`, `hasUnsavedChanges()`, `acceptSuggestions()`, `rejectSuggestions()`,
`exportDocument(format)` and the Tiptap `editor`.

To use a different AI backend, implement `AiAdapter` in the browser, or pass a custom `provider` to
`createAiRouteHandlers`. To restyle, override the `--aie-*` CSS variables on `.aie`.

## How it works

| Area | Location |
|---|---|
| Public API and contracts | [`src/editor/index.ts`](src/editor/index.ts), [`src/editor/types.ts`](src/editor/types.ts) |
| Editor component | [`src/editor/AiEditor.tsx`](src/editor/AiEditor.tsx) |
| Numbering engine | [`src/editor/numbering/numbering.ts`](src/editor/numbering/numbering.ts) |
| Suggestions and review | [`src/editor/suggestions/`](src/editor/suggestions) |
| Word import | [`src/editor/import/`](src/editor/import) |
| Word and PDF export | [`src/editor/export/`](src/editor/export) |
| AI server handlers | [`src/server/ai/`](src/server/ai) |
| Document storage of the application | [`src/server/documents/`](src/server/documents) |
| Document JSON | [`docs/document-model.md`](docs/document-model.md) |

**Suggestions stay out of the document.** Pending edits are stored beside the document JSON and
drawn on top of it. Saves and exports therefore contain accepted text only; the export dialog says
so when suggestions are pending. If you edit text that a suggestion targets, the suggestion is
marked outdated and cannot be accepted until you undo the edit.

**Disabled features hide controls, not content.** The schema stays the same, so existing documents
still open.

## Limitations

- Change tracking covers AI suggestions, not manual edits.
- There is no text colour control, no header or footer editing, and no live pagination: the canvas
  is one continuous page.
- The canvas shows a font only if the reader's computer has it, and otherwise a similar one.
- AI edits text blocks. It can read block formulas and images' captions but cannot change formulas,
  images or table structure. New AI blocks are paragraphs, headings or list items.
- "Continue previous list" follows the last list with the same format at the same nesting depth.
- Pasted HTML images are dropped unless they are inside a `<figure>`. Pasted or dropped image files
  go through `onImageUpload`.
- Real-time collaboration is not included.
- Word import replaces the open document. See
  [`docs/import-limitations.md`](docs/import-limitations.md).
- Export: see [`docs/export-limitations.md`](docs/export-limitations.md).

## Dependencies and licences

All runtime dependencies permit commercial use.

| Package | Licence |
|---|---|
| Tiptap core, React, StarterKit, table, text-align, superscript, subscript, mathematics (`@tiptap/*`) | MIT |
| Next.js, React, KaTeX, docx, pdfmake, Better Auth, pg | MIT |
| JSZip | MIT (dual-licensed with GPL-3.0; used under MIT) |
| MathJax (`mathjax-full`), `@anthropic-ai/sdk`, `openai`, `@aws-sdk/client-s3` | Apache-2.0 |
| lucide-react | ISC |

The mathematics extension is Tiptap's open-source MIT package, not a Pro extension.
