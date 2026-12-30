/**
 * Small readers over the DOM. Names are matched without their namespace prefix
 * because the transitional and strict variants of the format use different ones.
 */
import { ImportError } from '../errors';

/** Far deeper than Word nests; protects the recursive converters. */
const MAX_DEPTH = 400;

/** Newer markup this importer understands. Anything else uses the file's own fallback. */
const KNOWN_EXTENSIONS = /^(w1[456]\w*|wps|wpg|wpc|wp14)$/;

export function parseXml(text: string): Element {
  // Office files never contain a DTD, which is how entity-expansion attacks arrive.
  if (/<!DOCTYPE/i.test(text)) throw damaged();
  const root = new DOMParser().parseFromString(text, 'application/xml').documentElement;
  if (!root || root.localName === 'parsererror' || root.getElementsByTagName('parsererror').length) throw damaged();
  if (depthOf(root) > MAX_DEPTH) throw new ImportError('This Word file is nested too deeply to import.');
  return root;
}

export function damaged(cause?: unknown): ImportError {
  return new ImportError('This Word file is damaged and could not be read. Try opening it in Word and saving a new copy.', { cause });
}

/** Iterative, so that a hostile file cannot exhaust the stack here. */
function depthOf(root: Element): number {
  let deepest = 1;
  let depth = 1;
  let node: Element = root;
  for (;;) {
    if (node.firstElementChild) {
      node = node.firstElementChild;
      deepest = Math.max(deepest, ++depth);
      continue;
    }
    while (node !== root && !node.nextElementSibling) {
      node = node.parentElement as Element;
      depth--;
    }
    if (node === root) return deepest;
    node = node.nextElementSibling as Element;
  }
}

/** Child elements, with alternate content resolved to the branch to read. */
export function children(element: Element | null | undefined): Element[] {
  const out: Element[] = [];
  for (let node = element?.firstElementChild; node; node = node.nextElementSibling) {
    if (node.localName === 'AlternateContent') out.push(...children(chooseBranch(node)));
    else out.push(node);
  }
  return out;
}

function chooseBranch(alternate: Element): Element | undefined {
  const branches = [...alternate.children];
  return (
    branches.find((branch) => {
      const required = branch.getAttribute('Requires')?.trim().split(/\s+/) ?? [];
      return branch.localName === 'Choice' && required.every((prefix) => KNOWN_EXTENSIONS.test(prefix));
    }) ?? branches.find((branch) => branch.localName === 'Fallback')
  );
}

export function child(element: Element | null | undefined, name: string): Element | undefined {
  return children(element).find((node) => node.localName === name);
}

/** Follows a path of child names. */
export function path(element: Element | null | undefined, ...names: string[]): Element | undefined {
  return names.reduce<Element | undefined>((node, name) => child(node, name), element ?? undefined);
}

/** Matching elements anywhere below, not looking inside a match. */
export function descendants(element: Element | null | undefined, ...names: string[]): Element[] {
  return children(element).flatMap((node) => (names.includes(node.localName) ? [node] : descendants(node, ...names)));
}

const isRelationship = (attribute: Attr) => /relationships/.test(attribute.namespaceURI ?? '');

export function attr(element: Element | null | undefined, name: string): string | null {
  if (!element) return null;
  for (const attribute of element.attributes) {
    if (attribute.localName === name && !isRelationship(attribute)) return attribute.value;
  }
  return null;
}

/** An attribute that refers to another part of the file, such as `r:id`. */
export function relationshipId(element: Element | null | undefined, name: string): string | null {
  if (!element) return null;
  for (const attribute of element.attributes) {
    if (attribute.localName === name && isRelationship(attribute)) return attribute.value;
  }
  return null;
}

/** The `val` attribute of a child element. */
export function childVal(element: Element | null | undefined, name: string): string | null {
  return attr(child(element, name), 'val');
}

export function toInt(value: string | null | undefined): number | null {
  const number = value ? Number.parseInt(value, 10) : NaN;
  return Number.isFinite(number) ? number : null;
}

/** An on/off property: present means on unless its value says otherwise. */
export function isOn(element: Element): boolean {
  return !['0', 'false', 'off', 'none'].includes(attr(element, 'val') ?? '1');
}

/** An on/off child, or undefined when it is not specified. */
export function flag(element: Element | null | undefined, name: string): boolean | undefined {
  const node = child(element, name);
  return node && isOn(node);
}

/** Lengths are twentieths of a point, or carry a unit in the strict format. */
export function twips(value: string | null | undefined): number | null {
  const match = /^(-?[\d.]+)(mm|cm|in|pt|pc|pi)?$/.exec(value?.trim() ?? '');
  if (!match) return null;
  const perUnit: Record<string, number> = { mm: 56.7, cm: 567, in: 1440, pt: 20, pc: 240, pi: 240 };
  const amount = Number(match[1]) * (match[2] ? perUnit[match[2]] : 1);
  return Number.isFinite(amount) ? Math.round(amount) : null;
}
