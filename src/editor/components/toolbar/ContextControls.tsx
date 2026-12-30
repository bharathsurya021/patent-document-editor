'use client';

import type { ChainedCommands } from '@tiptap/core';
import type { MouseEvent, ReactNode } from 'react';
import { TextToolButton } from './ToolButton';
import type { ToolbarState } from './toolbarState';

const FIGURE_WIDTHS = [25, 50, 75, 100];

export type RunCommand = (
  command: (chain: ChainedCommands) => ChainedCommands,
) => (event: MouseEvent) => void;

export function TableControls({ state, run }: { state: NonNullable<ToolbarState['table']>; run: RunCommand }) {
  return (
    <>
      <ContextGroup name="Row">
        <TextToolButton label="Add row above" onClick={run((c) => c.addRowBefore())}>
          Above
        </TextToolButton>
        <TextToolButton label="Add row below" onClick={run((c) => c.addRowAfter())}>
          Below
        </TextToolButton>
        <TextToolButton label="Delete row" onClick={run((c) => c.deleteRow())}>
          Delete
        </TextToolButton>
      </ContextGroup>
      <ContextGroup name="Column">
        <TextToolButton label="Add column left" onClick={run((c) => c.addColumnBefore())}>
          Left
        </TextToolButton>
        <TextToolButton label="Add column right" onClick={run((c) => c.addColumnAfter())}>
          Right
        </TextToolButton>
        <TextToolButton label="Delete column" onClick={run((c) => c.deleteColumn())}>
          Delete
        </TextToolButton>
      </ContextGroup>
      <ContextGroup name="Cells">
        <TextToolButton
          label="Merge cells"
          disabled={!state.canMerge}
          onClick={run((c) => c.mergeCells())}
        >
          Merge
        </TextToolButton>
        <TextToolButton
          label="Split cell"
          disabled={!state.canSplit}
          onClick={run((c) => c.splitCell())}
        >
          Split
        </TextToolButton>
      </ContextGroup>
      <ContextGroup name="Table">
        <TextToolButton active={state.hasHeaderRow} onClick={run((c) => c.toggleHeaderRow())}>
          Header row
        </TextToolButton>
        <TextToolButton label="Delete table" onClick={run((c) => c.deleteTable())}>
          Delete
        </TextToolButton>
      </ContextGroup>
    </>
  );
}

interface FigureControlsProps {
  state: NonNullable<ToolbarState['figure']>;
  run: RunCommand;
  onEditAlt: () => void;
}

export function FigureControls({ state, run, onEditAlt }: FigureControlsProps) {
  return (
    <>
      <ContextGroup name="Width">
        {FIGURE_WIDTHS.map((width) => (
          <TextToolButton
            key={width}
            label={`Width ${width}%`}
            active={state.width === width}
            onClick={run((c) => c.updateFigure({ width }))}
          >
            {width}%
          </TextToolButton>
        ))}
      </ContextGroup>
      <ContextGroup name="Image">
        <TextToolButton aria-haspopup="dialog" onClick={onEditAlt}>
          {state.hasAlt ? 'Edit alt text' : 'Add alt text'}
        </TextToolButton>
        <TextToolButton label="Delete image" onClick={run((c) => c.deleteNode('figure'))}>
          Delete
        </TextToolButton>
      </ContextGroup>
    </>
  );
}

function ContextGroup({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div role="group" aria-label={name} className="aie-toolbar__group">
      <span className="aie-toolbar__group-name" aria-hidden="true">
        {name}
      </span>
      {children}
    </div>
  );
}
