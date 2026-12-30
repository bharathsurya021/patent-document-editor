/** The number typed in a field, or null unless it is whole and within range. */
export function parseWholeNumber(input: string, min: number, max: number): number | null {
  if (!/^\d+$/.test(input.trim())) return null;
  const value = Number(input);
  return value >= min && value <= max ? value : null;
}
