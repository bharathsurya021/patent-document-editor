/** Follows Word's fields, whose parts are spread over separate runs. */

interface Field {
  instruction: string;
  isResult: boolean;
}

export class FieldTracker {
  private readonly open: Field[] = [];

  begin(): void {
    this.open.push({ instruction: '', isResult: false });
  }

  instruct(text: string): void {
    const field = this.open.at(-1);
    if (field && !field.isResult) field.instruction += text;
  }

  /** Marks the start of the visible result and returns the field's instruction. */
  separate(): string {
    const field = this.open.at(-1);
    if (!field) return '';
    field.isResult = true;
    return field.instruction;
  }

  /** Closes the field and returns its instruction. */
  end(): string {
    return this.open.pop()?.instruction ?? '';
  }

  /** Whether text at this point is part of the document rather than of an instruction. */
  get isVisible(): boolean {
    return this.open.every((field) => field.isResult);
  }

  /** Address of the innermost link field, `''` for a link inside the document, or null. */
  get link(): string | null {
    for (const field of this.open.toReversed()) {
      const link = linkInstruction(field.instruction);
      if (link !== null) return link;
    }
    return null;
  }

  /** An instruction that never ended would hide the rest of the document. */
  endParagraph(): void {
    while (this.open.length && !this.isVisible) this.open.pop();
  }
}

/** Address in a HYPERLINK instruction; `''` when it points inside the document. */
export function linkInstruction(instruction: string): string | null {
  if (!/^\s*HYPERLINK\b/i.test(instruction)) return null;
  const parts = [...instruction.replace(/^\s*HYPERLINK/i, '').matchAll(/"((?:\\.|[^"\\])*)"|\\([a-z])|([^\s"]+)/gi)];
  let takesValue = false;
  for (const [, quoted, option, bare] of parts) {
    if (option) {
      takesValue = /[lot]/i.test(option);
    } else if (takesValue) {
      takesValue = false;
    } else {
      return (quoted ?? bare).replace(/\\(.)/g, '$1');
    }
  }
  return '';
}
