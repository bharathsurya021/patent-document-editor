import { useCallback, useEffect, useRef, useState } from 'react';
import type { EditorSnapshot, SaveStatus } from '../types';

interface SavingOptions {
  getSnapshot: () => EditorSnapshot | null;
  onSave?: (snapshot: EditorSnapshot) => Promise<void>;
  autosaveDelay?: number;
}

/**
 * Tracks whether the host has confirmed the latest revision. "Saved" is only
 * reported once `onSave` resolves and nothing changed in the meantime.
 */
export function useSaving({ getSnapshot, onSave, autosaveDelay }: SavingOptions) {
  const [status, setStatus] = useState<SaveStatus>('idle');
  const [error, setError] = useState<string | null>(null);
  const revision = useRef(0);
  const savedRevision = useRef(0);
  const running = useRef<Promise<boolean> | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const latest = useRef({ getSnapshot, onSave, autosaveDelay });
  useEffect(() => {
    latest.current = { getSnapshot, onSave, autosaveDelay };
  });

  const save = useCallback(async (): Promise<boolean> => {
    clearTimeout(timer.current);
    // Wait for the save in progress, then save whatever changed after it began.
    while (running.current) await running.current;
    const { getSnapshot: read, onSave: persist } = latest.current;
    const snapshot = read();
    if (!persist || !snapshot) return false;

    const saving = revision.current;
    setStatus('saving');
    setError(null);
    const attempt = (async () => {
      try {
        await persist(snapshot);
        savedRevision.current = saving;
        setStatus(revision.current === saving ? 'saved' : 'dirty');
        return true;
      } catch (cause) {
        setStatus('error');
        setError(cause instanceof Error && cause.message ? cause.message : 'The document could not be saved.');
        return false;
      }
    })();
    running.current = attempt;
    const succeeded = await attempt;
    running.current = null;
    return succeeded;
  }, []);

  const markChanged = useCallback(() => {
    revision.current += 1;
    if (!latest.current.onSave) return;
    setStatus((current) => (current === 'saving' ? current : 'dirty'));
    clearTimeout(timer.current);
    if (latest.current.autosaveDelay !== undefined) {
      timer.current = setTimeout(() => void save(), latest.current.autosaveDelay);
    }
  }, [save]);

  useEffect(() => () => clearTimeout(timer.current), []);

  const hasUnsavedChanges = useCallback(() => revision.current !== savedRevision.current, []);

  return { status, error, save, markChanged, hasUnsavedChanges };
}
