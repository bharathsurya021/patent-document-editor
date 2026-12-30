'use client';

import type { Editor } from '@tiptap/core';
import { useRef, useState, type KeyboardEvent } from 'react';
import { Dialog } from '../ui/Dialog';
import { SYMBOL_GROUPS } from './symbols';

interface SymbolDialogProps {
  editor: Editor;
  onClose: () => void;
  onError: (message: string) => void;
}

const FIRST_SYMBOL = SYMBOL_GROUPS[0].symbols[0][0];

export function SymbolDialog({ editor, onClose, onError }: SymbolDialogProps) {
  const ref = useRef<HTMLDivElement>(null);
  /** The one symbol reachable with Tab; arrows move between the rest. */
  const [current, setCurrent] = useState(FIRST_SYMBOL);

  const insert = (symbol: string) => {
    onClose();
    if (!editor.chain().focus().insertContent({ type: 'text', text: symbol }).run()) {
      onError(`"${symbol}" cannot be placed here.`);
    }
  };

  const onKeyDown = (event: KeyboardEvent) => {
    const buttons = [...ref.current!.querySelectorAll<HTMLButtonElement>('button')];
    const next = moveInGrid(buttons, event.target as HTMLButtonElement, event.key);
    if (!next) return;
    event.preventDefault();
    next.focus();
  };

  return (
    <Dialog title="Insert symbol" onClose={onClose}>
      <div ref={ref} className="aie-symbols" onKeyDown={onKeyDown}>
        {SYMBOL_GROUPS.map((group) => (
          <section key={group.name} aria-label={group.name}>
            <h3 className="aie-field__label">{group.name}</h3>
            <div className="aie-symbols__grid">
              {group.symbols.map(([symbol, name]) => (
                <button
                  key={symbol}
                  type="button"
                  className="aie-symbols__item"
                  aria-label={name}
                  title={name}
                  tabIndex={symbol === current ? 0 : -1}
                  data-autofocus={symbol === FIRST_SYMBOL || undefined}
                  onFocus={() => setCurrent(symbol)}
                  onClick={() => insert(symbol)}
                >
                  {symbol}
                </button>
              ))}
            </div>
          </section>
        ))}
      </div>
    </Dialog>
  );
}

/** Left and right follow reading order; up and down pick the nearest symbol on the next line. */
function moveInGrid(
  buttons: HTMLButtonElement[],
  from: HTMLButtonElement,
  key: string,
): HTMLButtonElement | undefined {
  const index = buttons.indexOf(from);
  switch (key) {
    case 'ArrowRight':
      return buttons[index + 1];
    case 'ArrowLeft':
      return buttons[index - 1];
    case 'Home':
      return buttons[0];
    case 'End':
      return buttons.at(-1);
    case 'ArrowDown':
      return nearestOnNextLine(buttons.slice(index + 1), from);
    case 'ArrowUp':
      return nearestOnNextLine(buttons.slice(0, index).reverse(), from);
  }
}

function nearestOnNextLine(candidates: HTMLButtonElement[], from: HTMLButtonElement) {
  const line = candidates.find((button) => button.offsetTop !== from.offsetTop)?.offsetTop;
  const distance = (button: HTMLButtonElement) => Math.abs(button.offsetLeft - from.offsetLeft);
  return candidates
    .filter((button) => button.offsetTop === line)
    .sort((a, b) => distance(a) - distance(b))[0];
}
