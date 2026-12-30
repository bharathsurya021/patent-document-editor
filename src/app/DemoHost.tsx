'use client';

import { useState, useSyncExternalStore } from 'react';
import { AiEditor, createHttpAiAdapter, type EditorSnapshot } from '@/editor';
import {
  clearDemoDocument,
  embedDemoImage,
  loadDemoDocument,
  loadDemoTitle,
  saveDemoDocument,
  saveDemoTitle,
} from './demoStore';
import { sampleDocument } from './sampleDocument';

const ai = createHttpAiAdapter({ endpoint: '/api/ai' });
const user = { id: 'demo-user', name: 'Demo user' };
const SAMPLE_TITLE = 'Self-regulating irrigation valve';
const subscribe = () => () => {};

/** Example host: owns the document, saving, images and the AI endpoint. */
export function DemoHost() {
  const isClient = useSyncExternalStore(subscribe, () => true, () => false);
  return isClient ? <DemoDocument /> : null;
}

function DemoDocument() {
  const [document, setDocument] = useState<{ version: number; snapshot: EditorSnapshot }>(() => ({
    version: 0,
    snapshot: loadDemoDocument() ?? { doc: sampleDocument, suggestions: [] },
  }));

  const [title, setTitle] = useState(() => loadDemoTitle() ?? SAMPLE_TITLE);
  const rename = (next: string) => {
    setTitle(next);
    saveDemoTitle(next);
  };

  const reset = () => {
    if (!window.confirm('Replace your demo document with the original sample?')) return;
    clearDemoDocument();
    setTitle(SAMPLE_TITLE);
    setDocument(({ version }) => ({ version: version + 1, snapshot: { doc: sampleDocument, suggestions: [] } }));
  };

  return (
    <div className="demo">
      <p className="demo-bar">
        Demo host. The document is kept in this browser only.
        <button type="button" onClick={reset}>
          Reset sample
        </button>
      </p>
      <main className="demo-editor">
        <AiEditor
          key={document.version}
          title={title}
          onTitleChange={rename}
          initialContent={document.snapshot.doc}
          initialSuggestions={document.snapshot.suggestions}
          user={user}
          onSave={saveDemoDocument}
          autosaveDelay={1500}
          onImageUpload={embedDemoImage}
          ai={ai}
          allowDocumentContext
          insertActions={[
            {
              id: 'date',
              label: "Today's date",
              run: (editor) =>
                editor
                  .chain()
                  .focus()
                  .insertContent(new Date().toLocaleDateString(undefined, { dateStyle: 'long' }))
                  .run(),
            },
          ]}
        />
      </main>
    </div>
  );
}
