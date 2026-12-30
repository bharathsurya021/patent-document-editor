'use client';

import type { Editor } from '@tiptap/core';
import { closeHistory } from '@tiptap/pm/history';
import { EditorContent, useEditor, useEditorState } from '@tiptap/react';
import { X } from 'lucide-react';
import {
  useCallback,
  useEffect,
  useId,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type Ref,
} from 'react';
import 'katex/dist/katex.min.css';
import './styles/editor.css';
import './styles/shell.css';
import { Dialogs, type DialogRequest } from './components/dialogs/Dialogs';
import { ChatPanel } from './components/panel/ChatPanel';
import { ReviewPanel } from './components/panel/ReviewPanel';
import { Header } from './components/shell/Header';
import { documentFont } from './fonts';
import { MenuBar } from './components/toolbar/MenuBar';
import { Toolbar } from './components/toolbar/Toolbar';
import { Button, Dialog, IconButton, type MenuItem } from './components/ui';
import { exportDocument } from './export';
import { createExtensions } from './extensions';
import { insertAfterSelection } from './extensions/insertion';
import { DEFAULT_FEATURES } from './features';
import { importDocx, ImportError } from './import';
import { useAssistant } from './hooks/useAssistant';
import { useSaving } from './hooks/useSaving';
import { getSuggestions, type EngineEvent } from './suggestions/extension';
import type {
  AiAdapter,
  EditorFeatures,
  EditorSnapshot,
  EditorUser,
  ExportFormat,
  ExportResult,
  ExportService,
  ImageUploadResult,
  InsertAction,
  JSONContent,
  SaveStatus,
  Suggestion,
  SuggestionEvent,
} from './types';

export interface AiEditorHandle {
  /** The underlying Tiptap editor, for advanced integrations. */
  readonly editor: Editor | null;
  getSnapshot(): EditorSnapshot | null;
  /** Resolves to true once the host has confirmed the save. */
  save(): Promise<boolean>;
  /** True from the first change until the host has confirmed a save that includes it. */
  hasUnsavedChanges(): boolean;
  acceptSuggestions(ids: string[] | 'all'): boolean;
  rejectSuggestions(ids: string[] | 'all'): boolean;
  /** Builds an export of the accepted document without downloading it. */
  exportDocument(format: ExportFormat): Promise<ExportResult>;
}

export interface AiEditorProps {
  ref?: Ref<AiEditorHandle>;
  /** Read once on mount. Use `key={documentId}` to switch documents. */
  initialContent?: JSONContent;
  /** Pending suggestions stored with `initialContent`. */
  initialSuggestions?: Suggestion[];
  title?: string;
  /** Lets users rename the document. Store the name and pass it back as `title`. */
  onTitleChange?: (title: string) => void;
  user?: EditorUser;
  readOnly?: boolean;
  features?: Partial<EditorFeatures>;
  placeholder?: string;
  /** Called shortly after edits and review actions, with the full snapshot. */
  onChange?: (snapshot: EditorSnapshot) => void;
  /** Persists the document. Reject to show a save error. */
  onSave?: (snapshot: EditorSnapshot) => Promise<void>;
  /** Saves this many ms after the last change. Omit for manual saving. */
  autosaveDelay?: number;
  /** Keeps the current text as a named version. Reject to show why it failed. Omit to hide the command. */
  onSaveVersion?: (name: string, snapshot: EditorSnapshot) => Promise<void>;
  /** Overrides the save state derived from `onSave`. */
  saveStatus?: SaveStatus;
  /** Stores an image and returns its URL. Without it, only image URLs work. */
  onImageUpload?: (file: File) => Promise<ImageUploadResult>;
  insertActions?: InsertAction[];
  /** Omit to hide the assistant. */
  ai?: AiAdapter;
  /** Lets users send the whole document to AI, not just a selection. */
  allowDocumentContext?: boolean;
  onSuggestionEvent?: (event: SuggestionEvent, pending: Suggestion[]) => void;
  /** Replaces the built-in exporters. */
  exportService?: ExportService;
  /** Receives the file instead of downloading it. */
  onExport?: (result: ExportResult) => void;
  className?: string;
}

const CHANGE_DELAY_MS = 250;
/** Matches the container query in shell.css. */
const NARROW_WIDTH = 900;
const EMPTY_DOC: JSONContent = { type: 'doc', content: [{ type: 'paragraph' }] };
const NO_ACTIONS: InsertAction[] = [];

type PanelTab = 'chat' | 'review';
interface Notice {
  tone: 'info' | 'error';
  title: string;
  details?: string[];
}

export function AiEditor(props: AiEditorProps) {
  const {
    ref,
    initialContent,
    initialSuggestions,
    title = 'Untitled document',
    onTitleChange,
    user,
    readOnly = false,
    placeholder,
    onSave,
    autosaveDelay,
    onSaveVersion,
    onImageUpload,
    insertActions = NO_ACTIONS,
    ai,
    allowDocumentContext = false,
    exportService = exportDocument,
    onExport,
    className = '',
  } = props;
  const features = useMemo(() => ({ ...DEFAULT_FEATURES, ...props.features }), [props.features]);
  const aiEnabled = features.ai && Boolean(ai);

  const [dialog, setDialog] = useState<DialogRequest | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [tab, setTab] = useState<PanelTab>('chat');
  const [panelOpen, setPanelOpen] = useState(true);
  const [exporting, setExporting] = useState<ExportFormat | null>(null);
  const [confirmExport, setConfirmExport] = useState<ExportFormat | null>(null);
  const [importFile, setImportFile] = useState<File | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const titleInput = useRef<HTMLInputElement>(null);
  const chatInput = useRef<HTMLTextAreaElement>(null);
  const changeTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const editorRef = useRef<Editor | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const tabIds = useId();

  const getSnapshot = useCallback((): EditorSnapshot | null => {
    const current = editorRef.current;
    if (!current || current.isDestroyed) return null;
    return { doc: current.getJSON(), suggestions: getSuggestions(current.state) };
  }, []);
  const saving = useSaving({ getSnapshot, onSave, autosaveDelay });
  const { markChanged, save, hasUnsavedChanges } = saving;

  // Tiptap keeps the callbacks it was created with, so they read from here.
  const latest = useRef({ props, readOnly, features });
  useEffect(() => {
    latest.current = { props, readOnly, features };
  });

  const flushChange = useCallback(() => {
    if (changeTimer.current === undefined) return;
    clearTimeout(changeTimer.current);
    changeTimer.current = undefined;
    const snapshot = getSnapshot();
    if (snapshot) latest.current.props.onChange?.(snapshot);
  }, [getSnapshot]);

  const handleChange = useCallback(() => {
    markChanged();
    clearTimeout(changeTimer.current);
    changeTimer.current = setTimeout(flushChange, CHANGE_DELAY_MS);
  }, [flushChange, markChanged]);

  const handleSuggestionEvent = useCallback(
    (event: EngineEvent) => {
      const current = editorRef.current;
      if (!current) return;
      const { onSuggestionEvent, user: reviewer = null } = latest.current.props;
      onSuggestionEvent?.(withReviewer(event, reviewer), getSuggestions(current.state));
      handleChange();
    },
    [handleChange],
  );

  const uploadImages = useCallback((files: File[], position?: number) => {
    const { props: host, features: enabled } = latest.current;
    const images = files.filter((file) => file.type.startsWith('image/'));
    if (!images.length || !enabled.images) return false;
    if (!host.onImageUpload) {
      setNotice({ tone: 'error', title: 'This application does not accept image files. Insert an image by URL instead.' });
      return true;
    }
    const upload = host.onImageUpload;
    setNotice({ tone: 'info', title: 'Uploading image…' });
    void (async () => {
      try {
        for (const file of images) {
          const { src, alt } = await upload(file);
          const target = editorRef.current;
          if (!target || target.isDestroyed) return;
          if (position !== undefined) target.commands.setTextSelection(position);
          insertAfterSelection(target, 'block').insertFigure({ src, alt: alt ?? '' }).run();
        }
        setNotice(null);
      } catch {
        setNotice({ tone: 'error', title: 'The image could not be uploaded. Try again or use a different file.' });
      }
    })();
    return true;
  }, []);

  /* eslint-disable react-hooks/refs -- callbacks below run on editor events, never during render */
  const extensions = useMemo(
    () =>
      createExtensions({
        placeholder,
        onEditMath: ({ pos, latex, display }) => {
          if (!latest.current.readOnly) setDialog({ type: 'math', pos, latex, display });
        },
        onSuggestionEvent: handleSuggestionEvent,
      }),
    [handleSuggestionEvent, placeholder],
  );
  const editor = useEditor({
    extensions,
    content: initialContent ?? EMPTY_DOC,
    editable: !readOnly,
    immediatelyRender: false,
    enableContentCheck: true,
    // Refuse to open content we would silently drop parts of.
    onContentError: () => setLoadError(true),
    onCreate: ({ editor: created }) => {
      editorRef.current = created;
      // On a narrow host the panel would cover half the page; start with it closed.
      setPanelOpen((rootRef.current?.clientWidth ?? Infinity) > NARROW_WIDTH);
      if (initialSuggestions?.length) {
        try {
          created.commands.loadSuggestions(initialSuggestions);
        } catch {
          setNotice({ tone: 'error', title: 'Stored suggestions do not match this document and were not loaded.' });
        }
      }
    },
    onUpdate: handleChange,
    onBlur: flushChange,
    onDestroy: () => {
      editorRef.current = null;
    },
    editorProps: {
      attributes: { role: 'textbox', 'aria-multiline': 'true', 'aria-label': `${title}, document text` },
      handlePaste: (_view, event) => {
        // Office apps put a picture beside the text; the text is what matters.
        const data = event.clipboardData;
        if (!data?.files.length || data.types.includes('text/html')) return false;
        return uploadImages([...data.files]);
      },
      handleDrop: (view, event, _slice, moved) => {
        if (moved || !event.dataTransfer?.files.length) return false;
        event.preventDefault();
        const at = view.posAtCoords({ left: event.clientX, top: event.clientY });
        return uploadImages([...event.dataTransfer.files], at?.pos);
      },
    },
  });
  /* eslint-enable react-hooks/refs */

  useEffect(() => {
    editor?.setEditable(!readOnly, false);
  }, [editor, readOnly]);
  useEffect(() => () => flushChange(), [flushChange]);

  const pending =
    useEditorState({
      editor,
      selector: ({ editor: current }) => (current ? getSuggestions(current.state).length : 0),
    }) ?? 0;
  const assistant = useAssistant(editor, aiEnabled ? ai : undefined);

  const buildExport = useCallback(
    async (format: ExportFormat) => {
      const snapshot = getSnapshot();
      if (!snapshot) throw new Error('The editor is not ready.');
      return exportService({ format, title, doc: snapshot.doc });
    },
    [exportService, getSnapshot, title],
  );

  const runExport = useCallback(
    async (format: ExportFormat) => {
    setConfirmExport(null);
    setExporting(format);
    try {
      const result = await buildExport(format);
      if (onExport) onExport(result);
      else download(result);
      setNotice(
        result.warnings.length
          ? { tone: 'info', title: `Exported ${result.fileName} with notes:`, details: result.warnings }
          : { tone: 'info', title: `Exported ${result.fileName}` },
      );
    } catch (cause) {
      // The user sees a short message; integrators need the reason.
      console.error('[AiEditor] Export failed', cause);
      setNotice({
        tone: 'error',
        title: `The ${format === 'docx' ? 'Word' : 'PDF'} file could not be created. Your document is unchanged.`,
      });
    } finally {
      setExporting(null);
    }
  },
    [buildExport, onExport],
  );
  const requestExport = useCallback(
    (format: ExportFormat) => {
      if (pending) setConfirmExport(format);
      else void runExport(format);
    },
    [pending, runExport],
  );

  const runImport = useCallback(
    async (file: File) => {
      setImportFile(null);
      setNotice({ tone: 'info', title: `Importing ${file.name}…` });
      try {
        const { doc, warnings } = await importDocx(file, { onImageUpload });
        const target = editorRef.current;
        if (!target || target.isDestroyed) return;
        // One undoable step, separate from whatever was typed just before.
        target.view.dispatch(closeHistory(target.state.tr));
        const { family, size } = documentFont(doc.attrs);
        target.chain().setContent(doc, { errorOnInvalidContent: true }).setDocumentFont({ family, size }).run();
        target.commands.focus('start');
        const name = file.name.replace(/\.docx$/i, '').trim();
        if (name) latest.current.props.onTitleChange?.(name);
        setNotice(
          warnings.length
            ? { tone: 'info', title: `Imported ${file.name} with notes:`, details: warnings }
            : { tone: 'info', title: `Imported ${file.name}` },
        );
      } catch (cause) {
        if (!(cause instanceof ImportError)) console.error('[AiEditor] Import failed', cause);
        setNotice({
          tone: 'error',
          title:
            cause instanceof ImportError
              ? cause.message
              : 'This Word file could not be imported. Your document is unchanged.',
        });
      }
    },
    [onImageUpload],
  );

  useImperativeHandle(
    ref,
    () => ({
      get editor() {
        return editorRef.current;
      },
      getSnapshot,
      save,
      hasUnsavedChanges,
      acceptSuggestions: (ids) => editorRef.current?.commands.acceptSuggestions(ids) ?? false,
      rejectSuggestions: (ids) => editorRef.current?.commands.rejectSuggestions(ids) ?? false,
      exportDocument: buildExport,
    }),
    [buildExport, getSnapshot, hasUnsavedChanges, save],
  );

  const saveVersion = async (name: string) => {
    const snapshot = getSnapshot();
    if (!snapshot || !onSaveVersion) return;
    await onSaveVersion(name, snapshot);
    setNotice({ tone: 'info', title: `Saved version “${name}”` });
  };

  const showTab = (next: PanelTab) => {
    setTab(next);
    setPanelOpen(true);
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (!(event.metaKey || event.ctrlKey) || event.altKey) return;
    if (event.key === 's' && onSave) {
      event.preventDefault();
      void save();
    } else if (event.key === 'o' && features.importDocx && !readOnly) {
      event.preventDefault();
      fileInput.current?.click();
    } else if (event.key === '/' && !readOnly) {
      event.preventDefault();
      setDialog({ type: 'shortcuts' });
    } else if (event.key === 'j' && aiEnabled) {
      event.preventDefault();
      showTab('chat');
      requestAnimationFrame(() => chatInput.current?.focus());
    }
  };

  // Suggestions can arrive from the host even when the assistant is off.
  const hasPanel = aiEnabled || pending > 0;
  const activeTab: PanelTab = aiEnabled ? tab : 'review';
  const formats: ExportFormat[] = [
    ...(features.exportDocx ? (['docx'] as const) : []),
    ...(features.exportPdf ? (['pdf'] as const) : []),
  ];

  /* eslint-disable react-hooks/refs -- menu items only touch refs when chosen */
  const fileItems: MenuItem[] = [
    ...(onSave ? [{ id: 'save', label: 'Save', shortcut: 'Mod+S', onSelect: () => void save() }] : []),
    ...(onSaveVersion
      ? [{ id: 'version', label: 'Save version…', onSelect: () => setDialog({ type: 'saveVersion' }) }]
      : []),
    ...(onTitleChange ? [{ id: 'rename', label: 'Rename', onSelect: () => titleInput.current?.select() }] : []),
    ...(features.importDocx
      ? [{ id: 'import', label: 'Import Word document…', shortcut: 'Mod+O', onSelect: () => fileInput.current?.click() }]
      : []),
    ...formats.map((format) => ({
      id: format,
      label: format === 'docx' ? 'Download as Word (.docx)' : 'Download as PDF (.pdf)',
      disabled: Boolean(exporting),
      onSelect: () => requestExport(format),
    })),
  ];
  /* eslint-enable react-hooks/refs */
  const viewItems: MenuItem[] = hasPanel
    ? [
        ...(aiEnabled
          ? [{ id: 'assistant', label: 'Assistant', shortcut: 'Mod+J', onSelect: () => showTab('chat') }]
          : []),
        { id: 'review', label: 'Suggestions', onSelect: () => showTab('review') },
        { id: 'panel', label: panelOpen ? 'Hide side panel' : 'Show side panel', onSelect: () => setPanelOpen(!panelOpen) },
      ]
    : [];

  if (loadError) {
    return (
      <div className={`aie ${className}`.trim()}>
        <div className="aie-load-error" role="alert">
          <h2>This document could not be opened</h2>
          <p>Its content does not match the format this editor supports. Nothing was changed or saved.</p>
        </div>
      </div>
    );
  }

  return (
    <div ref={rootRef} className={`aie ${className}`.trim()} onKeyDown={onKeyDown}>
      <Header
        title={title}
        onTitleChange={readOnly ? undefined : onTitleChange}
        titleRef={titleInput}
        saveStatus={props.saveStatus ?? saving.status}
        saveError={saving.error}
        onSave={onSave ? () => void save() : undefined}
        exportFormats={editor ? formats : []}
        exporting={exporting}
        onExport={requestExport}
        panel={
          hasPanel
            ? {
                open: panelOpen,
                label: aiEnabled ? 'Assistant' : 'Review',
                onToggle: () => setPanelOpen((open) => !open),
              }
            : null
        }
        menuBar={
          editor && !readOnly ? (
            <MenuBar
              editor={editor}
              features={features}
              disabled={readOnly}
              insertActions={insertActions}
              onOpenDialog={setDialog}
              fileItems={fileItems}
              viewItems={viewItems}
            />
          ) : null
        }
      />
      {editor && !readOnly && (
        <Toolbar
          editor={editor}
          features={features}
          disabled={readOnly}
          onOpenDialog={setDialog}
        />
      )}
      {notice && (
        <div className={`aie-notice aie-notice--${notice.tone}`} role={notice.tone === 'error' ? 'alert' : 'status'}>
          <div>
            <p>{notice.title}</p>
            {notice.details && (
              <ul>
                {notice.details.map((detail) => (
                  <li key={detail}>{detail}</li>
                ))}
              </ul>
            )}
          </div>
          <IconButton label="Dismiss" icon={<X />} onClick={() => setNotice(null)} />
        </div>
      )}
      <div className="aie-body">
        <div className="aie-canvas">
          {editor ? <EditorContent className="aie-page" editor={editor} /> : <PageSkeleton />}
        </div>
        {hasPanel && panelOpen && editor && (
          <aside className="aie-panel" aria-label="Assistant and review">
            <div className="aie-tabs" role="tablist" aria-label="Side panel">
              {(aiEnabled ? (['chat', 'review'] as const) : (['review'] as const)).map((value) => (
                <button
                  key={value}
                  type="button"
                  role="tab"
                  id={`${tabIds}-${value}`}
                  aria-selected={activeTab === value}
                  aria-controls={`${tabIds}-panel`}
                  tabIndex={activeTab === value ? 0 : -1}
                  onClick={() => setTab(value)}
                  onKeyDown={(event) => {
                    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
                    const next = value === 'chat' ? 'review' : 'chat';
                    setTab(next);
                    document.getElementById(`${tabIds}-${next}`)?.focus();
                  }}
                >
                  {value === 'chat' ? 'Assistant' : 'Review'}
                  {value === 'review' && pending > 0 && (
                    <span className="aie-count" aria-label={`${pending} pending`}>
                      {pending}
                    </span>
                  )}
                </button>
              ))}
            </div>
            <div
              id={`${tabIds}-panel`}
              className="aie-panel__body"
              role="tabpanel"
              aria-labelledby={`${tabIds}-${activeTab}`}
            >
              {activeTab === 'chat' ? (
                <ChatPanel
                  editor={editor}
                  assistant={assistant}
                  allowDocumentContext={allowDocumentContext}
                  canEdit={!readOnly}
                  inputRef={chatInput}
                  onReview={() => setTab('review')}
                />
              ) : (
                <ReviewPanel editor={editor} canReview={!readOnly} bulk={features.bulkReview} />
              )}
            </div>
          </aside>
        )}
      </div>

      {editor && dialog && (
        <Dialogs
          editor={editor}
          request={dialog}
          onClose={() => setDialog(null)}
          features={features}
          fileItems={fileItems}
          viewItems={viewItems}
          onImageUpload={onImageUpload}
          onSaveVersion={saveVersion}
          onError={(message) => setNotice({ tone: 'error', title: message })}
        />
      )}
      <input
        ref={fileInput}
        type="file"
        hidden
        accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        onChange={(event) => {
          const file = event.target.files?.[0];
          // Lets the same file be chosen again.
          event.target.value = '';
          if (!file || !editor) return;
          if (editor.isEmpty) void runImport(file);
          else setImportFile(file);
        }}
      />
      {importFile && (
        <Dialog
          title="Replace this document?"
          onClose={() => setImportFile(null)}
          footer={
            <>
              <Button onClick={() => setImportFile(null)}>Cancel</Button>
              <Button variant="primary" data-autofocus onClick={() => void runImport(importFile)}>
                Replace
              </Button>
            </>
          }
        >
          <p>
            The content of “{importFile.name}” will replace everything in this document
            {pending > 0 ? ', including pending suggestions' : ''}. You can undo this.
          </p>
        </Dialog>
      )}
      {confirmExport && (
        <Dialog
          title="Export without pending suggestions"
          onClose={() => setConfirmExport(null)}
          footer={
            <>
              <Button
                onClick={() => {
                  setConfirmExport(null);
                  showTab('review');
                }}
              >
                Review first
              </Button>
              <Button variant="primary" data-autofocus onClick={() => void runExport(confirmExport)}>
                Export
              </Button>
            </>
          }
        >
          <p>
            {pending} pending {pending === 1 ? 'suggestion is' : 'suggestions are'} not part of the document yet. The
            file will contain the current text, as if they had not been made.
          </p>
        </Dialog>
      )}
      {/* Announces new suggestions without moving focus. */}
      <p className="aie-sr-only" role="status">
        {pending ? `${pending} suggestions pending review` : ''}
      </p>
      {user && <span className="aie-sr-only">Editing as {user.name}</span>}
    </div>
  );
}

function withReviewer(event: EngineEvent, user: EditorUser | null): SuggestionEvent {
  switch (event.type) {
    case 'accepted':
      return { type: 'accepted', suggestions: event.suggestions, user };
    case 'rejected':
      return { type: 'rejected', suggestions: event.suggestions, user };
    default:
      return { type: event.type, suggestions: event.suggestions };
  }
}

function PageSkeleton() {
  return (
    <div className="aie-page aie-skeleton" role="status" aria-label="Loading document">
      {[60, 100, 94, 98, 72, 0, 40, 100, 96, 88].map((width, i) => (
        <span key={i} style={{ width: `${width}%` }} />
      ))}
    </div>
  );
}

function download({ blob, fileName }: ExportResult) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
