'use client';

import { AlertCircle, Check, CircleDashed, Download, FileText, LoaderCircle, Sparkles } from 'lucide-react';
import type { ReactNode, RefObject } from 'react';
import type { ExportFormat, SaveStatus } from '../../types';
import { Button, Menu } from '../ui';
import { TitleField } from './TitleField';

const SAVE_STATE: Record<Exclude<SaveStatus, 'idle'>, { label: string; icon: ReactNode }> = {
  dirty: { label: 'Unsaved changes', icon: <CircleDashed /> },
  saving: { label: 'Saving…', icon: <LoaderCircle className="aie-spin" /> },
  saved: { label: 'Saved', icon: <Check /> },
  error: { label: 'Not saved', icon: <AlertCircle /> },
};

export interface HeaderProps {
  title: string;
  /** Omit to show the name without letting users change it. */
  onTitleChange?: (title: string) => void;
  titleRef: RefObject<HTMLInputElement | null>;
  saveStatus: SaveStatus;
  saveError: string | null;
  onSave?: () => void;
  exportFormats: ExportFormat[];
  exporting: ExportFormat | null;
  onExport: (format: ExportFormat) => void;
  panel: { open: boolean; label: string; onToggle: () => void } | null;
  menuBar: ReactNode;
}

export function Header({
  title,
  onTitleChange,
  titleRef,
  saveStatus,
  saveError,
  onSave,
  exportFormats,
  exporting,
  onExport,
  panel,
  menuBar,
}: HeaderProps) {
  const state = saveStatus === 'idle' ? null : SAVE_STATE[saveStatus];
  return (
    <header className="aie-header">
      <span className="aie-header__icon" aria-hidden="true">
        <FileText />
      </span>
      <div className="aie-header__main">
      <div className="aie-header__line">
      {onTitleChange ? (
        <TitleField title={title} onChange={onTitleChange} inputRef={titleRef} />
      ) : (
        <h1 className="aie-header__title" title={title}>
          {title}
        </h1>
      )}
      <p className={`aie-save aie-save--${saveStatus}`} role="status">
        {state?.icon}
        {state?.label}
        {saveStatus === 'error' && saveError && <span className="aie-save__detail">{saveError}</span>}
      </p>
        {saveStatus === 'error' && onSave && (
          <Button size="sm" onClick={onSave}>
            Try again
          </Button>
        )}
      </div>
      <div className="aie-header__menus">{menuBar}</div>
      </div>
      <div className="aie-header__actions">
        {exportFormats.length > 0 && (
          <Menu
            label={exporting ? 'Exporting…' : 'Export'}
            icon={exporting ? <LoaderCircle className="aie-spin" /> : <Download />}
            disabled={Boolean(exporting)}
            align="end"
            items={exportFormats.map((format) => ({
              id: format,
              label: format === 'docx' ? 'Word document (.docx)' : 'PDF (.pdf)',
              onSelect: () => onExport(format),
            }))}
          />
        )}
        {panel && (
          <Button variant="primary" className="aie-panel-toggle" aria-expanded={panel.open} onClick={panel.onToggle}>
            <Sparkles aria-hidden="true" />
            {panel.label}
          </Button>
        )}
      </div>
    </header>
  );
}
