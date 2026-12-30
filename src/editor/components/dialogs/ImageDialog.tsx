'use client';

import { ImageUp } from 'lucide-react';
import type { Editor } from '@tiptap/core';
import { useEffect, useId, useRef, useState, type DragEvent } from 'react';
import { isSafeImageSrc } from '../../urls';
import type { ImageUploadResult } from '../../types';
import { Button } from '../ui/Button';
import { Field, FormError } from '../ui/Field';
import { Choice } from './Choice';
import { FormDialog } from './FormDialog';
import { IMAGE_TYPES, imageFileProblem, normalizeImageUrl } from './imageFile';
import { insertAfterSelection } from '../../extensions/insertion';

const SOURCES = [
  { value: 'upload', label: 'Upload' },
  { value: 'url', label: 'Web address' },
] as const;

const WIDTHS = [
  { value: '25', label: '25%' },
  { value: '50', label: '50%' },
  { value: '75', label: '75%' },
  { value: '100', label: '100%' },
] as const;

interface ImageDialogProps {
  editor: Editor;
  onClose: () => void;
  onImageUpload?: (file: File) => Promise<ImageUploadResult>;
}

export function ImageDialog({ editor, onClose, onImageUpload }: ImageDialogProps) {
  const [source, setSource] = useState<'upload' | 'url'>(onImageUpload ? 'upload' : 'url');
  const [file, setFile] = useState<File | null>(null);
  const [url, setUrl] = useState('');
  const [alt, setAlt] = useState('');
  const [caption, setCaption] = useState('');
  const [width, setWidth] = useState<(typeof WIDTHS)[number]['value']>('100');
  const [sourceError, setSourceError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const isMounted = useRef(true);

  useEffect(() => {
    isMounted.current = true;
    return () => {
      isMounted.current = false;
    };
  }, []);

  const chooseFile = (chosen: File) => {
    const problem = imageFileProblem(chosen);
    setSourceError(problem);
    setError(null);
    setFile(problem ? null : chosen);
  };

  const insert = (src: string, fallbackAlt = '') => {
    const inserted = insertAfterSelection(editor, 'block')
      .insertFigure({
        src,
        alt: alt.trim() || fallbackAlt,
        caption: caption.trim(),
        width: Number(width),
      })
      .run();
    if (inserted) onClose();
    else setError('An image cannot be placed here. Close this and move the cursor to a paragraph.');
  };

  const upload = async () => {
    if (!file || !onImageUpload) {
      setSourceError((current) => current ?? 'Choose an image.');
      return;
    }
    setUploading(true);
    setError(null);
    try {
      const result = await onImageUpload(file);
      // Closing the dialog during the upload cancels the insertion.
      if (!isMounted.current) return;
      if (isSafeImageSrc(result.src)) insert(result.src, result.alt);
      else setError('The upload did not return a usable image address.');
    } catch (cause) {
      if (!isMounted.current) return;
      const reason = cause instanceof Error && cause.message ? ` ${cause.message}` : '';
      setError(`The image could not be uploaded.${reason} Try again or use a web address.`);
    } finally {
      if (isMounted.current) setUploading(false);
    }
  };

  const submit = () => {
    if (source === 'upload') {
      void upload();
      return;
    }
    const src = normalizeImageUrl(url);
    if (src) insert(src);
    else setSourceError('Enter the address of an image, such as https://example.com/photo.png.');
  };

  return (
    <FormDialog
      title="Insert image"
      submitLabel={uploading ? 'Uploading…' : 'Insert image'}
      onSubmit={submit}
      onClose={onClose}
      error={error}
      busy={uploading}
    >
      {onImageUpload && (
        <Choice
          legend="Image from"
          value={source}
          options={SOURCES}
          onChange={(value) => {
            setSource(value);
            setSourceError(null);
          }}
        />
      )}
      {source === 'upload' ? (
        <FilePicker file={file} error={sourceError} disabled={uploading} onChoose={chooseFile} />
      ) : (
        <Field label="Image address" error={sourceError}>
          {(control) => (
            <input
              {...control}
              data-autofocus
              className="aie-input"
              type="text"
              inputMode="url"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              placeholder="https://example.com/photo.png"
              value={url}
              onChange={(event) => {
                setUrl(event.target.value);
                setSourceError(null);
              }}
            />
          )}
        </Field>
      )}
      <Field label="Alt text" hint="Describes the image for people who cannot see it.">
        {(control) => (
          <input
            {...control}
            className="aie-input"
            autoComplete="off"
            value={alt}
            onChange={(event) => setAlt(event.target.value)}
          />
        )}
      </Field>
      <Field label="Caption">
        {(control) => (
          <input
            {...control}
            className="aie-input"
            autoComplete="off"
            value={caption}
            onChange={(event) => setCaption(event.target.value)}
          />
        )}
      </Field>
      <Choice legend="Width" value={width} options={WIDTHS} onChange={setWidth} />
      <p className="aie-visually-hidden" role="status">
        {uploading ? 'Uploading image' : ''}
      </p>
    </FormDialog>
  );
}

interface FilePickerProps {
  file: File | null;
  error: string | null;
  disabled: boolean;
  onChoose: (file: File) => void;
}

function FilePicker({ file, error, disabled, onChoose }: FilePickerProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  const errorId = useId();

  const onDrop = (event: DragEvent) => {
    event.preventDefault();
    setIsDragging(false);
    const dropped = event.dataTransfer.files[0];
    if (dropped && !disabled) onChoose(dropped);
  };

  return (
    <div>
      <div
        className={`aie-drop${isDragging ? ' is-dragging' : ''}`}
        onDragOver={(event) => {
          event.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={onDrop}
      >
        <ImageUp />
        <p className="aie-drop__name" aria-live="polite">
          {file ? file.name : 'Drop an image here'}
        </p>
        <Button
          size="sm"
          data-autofocus
          aria-describedby={error ? errorId : undefined}
          disabled={disabled}
          onClick={() => inputRef.current?.click()}
        >
          {file ? 'Choose another file' : 'Choose file'}
        </Button>
        <input
          ref={inputRef}
          type="file"
          hidden
          accept={IMAGE_TYPES.join(',')}
          onChange={(event) => {
            const chosen = event.target.files?.[0];
            // Reset so choosing the same file again still fires a change.
            event.target.value = '';
            if (chosen) onChoose(chosen);
          }}
        />
        <p className="aie-field__hint">PNG, JPEG, GIF or WebP, up to 10 MB</p>
      </div>
      <FormError id={errorId}>{error}</FormError>
    </div>
  );
}
