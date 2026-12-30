'use client';

import type { MouseEvent } from 'react';
import { Button, type ButtonProps } from '../ui/Button';
import { IconButton, type IconButtonProps } from '../ui/IconButton';

/**
 * Toolbar buttons are disabled with `aria-disabled`, so one that switches off
 * while it has focus (undo, with nothing left to undo) keeps that focus.
 */
function guardClick(
  disabled: boolean | undefined,
  onClick: ((event: MouseEvent<HTMLButtonElement>) => void) | undefined,
) {
  return {
    'aria-disabled': disabled || undefined,
    onClick: disabled ? undefined : onClick,
  };
}

export function ToolButton({ disabled, onClick, ...props }: IconButtonProps) {
  return <IconButton {...props} {...guardClick(disabled, onClick)} />;
}

interface TextToolButtonProps extends Omit<ButtonProps, 'variant' | 'size'> {
  /** Full accessible name when the visible text needs its group to be understood. */
  label?: string;
  active?: boolean;
}

export function TextToolButton({ label, active, disabled, onClick, ...props }: TextToolButtonProps) {
  return (
    <Button
      variant="ghost"
      size="sm"
      aria-label={label}
      aria-pressed={active}
      {...props}
      {...guardClick(disabled, onClick)}
    />
  );
}
