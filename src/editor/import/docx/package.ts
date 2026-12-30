/** Opens the zip container within limits: the file is untrusted. */
import JSZip from 'jszip';
import { ImportError } from '../errors';
import { attr, children, damaged, parseXml } from './xml';

const MB = 1024 * 1024;
export const LIMITS = { fileBytes: 25 * MB, entries: 4000, xmlBytes: 60 * MB, totalBytes: 200 * MB } as const;

export interface Relationship {
  type: string;
  target: string;
  /** Points outside the file. Never followed. */
  isExternal: boolean;
}

export type Relationships = ReadonlyMap<string, Relationship>;

/** JSZip's streaming reader, which its type definitions leave out. */
interface ChunkStream {
  on(event: 'data', handler: (chunk: Uint8Array) => void): ChunkStream;
  on(event: 'error', handler: (error: Error) => void): ChunkStream;
  on(event: 'end', handler: () => void): ChunkStream;
  resume(): ChunkStream;
  pause(): ChunkStream;
}

export class DocxPackage {
  private bytesRead = 0;
  /** Part names in the file by lower-case name; the format ignores case. */
  private readonly names = new Map<string, string>();

  private constructor(private readonly zip: JSZip) {
    zip.forEach((name, entry) => {
      if (!entry.dir) this.names.set(name.replace(/^\/+/, '').toLowerCase(), name);
    });
  }

  static async open(file: Blob): Promise<DocxPackage> {
    if (file.size > LIMITS.fileBytes) throw new ImportError('This file is larger than 25 MB, the most that can be imported.');
    const bytes = new Uint8Array(await file.arrayBuffer());
    checkSignature(bytes);
    if (declaredEntries(bytes) > LIMITS.entries) throw tooLarge();
    let zip: JSZip;
    try {
      zip = await JSZip.loadAsync(bytes);
    } catch (error) {
      if (error instanceof Error && /encrypted/i.test(error.message)) throw encrypted();
      throw damaged(error);
    }
    if (Object.keys(zip.files).length > LIMITS.entries) throw tooLarge();
    return new DocxPackage(zip);
  }

  has(part: string): boolean {
    return this.names.has(part.toLowerCase());
  }

  async bytes(part: string, limit: number = LIMITS.totalBytes): Promise<Uint8Array | null> {
    const name = this.names.get(part.toLowerCase());
    const entry = name === undefined ? null : this.zip.file(name);
    return entry && this.inflate(entry, limit);
  }

  /** Parses an XML part, or returns null when the file does not have it. */
  async xml(part: string): Promise<Element | null> {
    const bytes = await this.bytes(part, LIMITS.xmlBytes);
    return bytes && parseXml(decode(bytes));
  }

  async relationships(part: string): Promise<Relationships> {
    const slash = part.lastIndexOf('/') + 1;
    const root = await this.xml(`${part.slice(0, slash)}_rels/${part.slice(slash)}.rels`);
    const found = new Map<string, Relationship>();
    for (const node of children(root)) {
      const id = attr(node, 'Id');
      const target = attr(node, 'Target');
      if (!id || target === null) continue;
      const isExternal = attr(node, 'TargetMode')?.toLowerCase() === 'external';
      found.set(id, {
        type: (attr(node, 'Type') ?? '').split('/').pop() ?? '',
        target: isExternal ? target : resolvePart(part.slice(0, slash), target),
        isExternal,
      });
    }
    return found;
  }

  /** Sizes in the zip directory can lie, so the limit is enforced on the bytes that come out. */
  private inflate(entry: JSZip.JSZipObject, limit: number): Promise<Uint8Array> {
    return new Promise((resolve, reject) => {
      const chunks: Uint8Array[] = [];
      let size = 0;
      let isStopped = false;
      const stream = (entry as unknown as { internalStream(type: 'uint8array'): ChunkStream }).internalStream('uint8array');
      stream
        .on('data', (chunk) => {
          if (isStopped) return;
          size += chunk.length;
          this.bytesRead += chunk.length;
          if (size > limit || this.bytesRead > LIMITS.totalBytes) {
            isStopped = true;
            chunks.length = 0;
            stream.pause();
            reject(tooLarge());
            return;
          }
          chunks.push(chunk);
        })
        .on('error', (error) => reject(damaged(error)))
        .on('end', () => {
          if (isStopped) return;
          const out = new Uint8Array(size);
          let at = 0;
          for (const chunk of chunks) {
            out.set(chunk, at);
            at += chunk.length;
          }
          resolve(out);
        })
        .resume();
    });
  }
}

function tooLarge(): ImportError {
  return new ImportError('This Word file unpacks to more content than can be imported safely.');
}

function encrypted(): ImportError {
  return new ImportError('This Word file is protected with a password. Remove the password in Word, save it, and try again.');
}

function checkSignature(bytes: Uint8Array): void {
  const starts = (...signature: number[]) => signature.every((byte, i) => bytes[i] === byte);
  if (bytes.length === 0) throw new ImportError('This file is empty.');
  if (starts(0x50, 0x4b)) return;
  if (starts(0xd0, 0xcf, 0x11, 0xe0)) {
    // Word stores a password-protected .docx inside the old container format.
    if (includesUtf16(bytes, 'EncryptedPackage')) throw encrypted();
    throw new ImportError('This is an older Word file (.doc). Open it in Word, save it as .docx, and try again.');
  }
  if (starts(0x7b, 0x5c, 0x72, 0x74, 0x66)) {
    throw new ImportError('This is a rich text file (RTF). Open it in Word, save it as .docx, and try again.');
  }
  throw new ImportError('This is not a Word document. Choose a .docx file.');
}

function includesUtf16(bytes: Uint8Array, text: string): boolean {
  const pattern = [...text].flatMap((character) => [character.charCodeAt(0), 0]);
  for (let at = bytes.indexOf(pattern[0]); at !== -1; at = bytes.indexOf(pattern[0], at + 1)) {
    if (pattern.every((byte, i) => bytes[at + i] === byte)) return true;
  }
  return false;
}

/** Entry count from the end-of-directory record, read before the directory is parsed. */
function declaredEntries(bytes: Uint8Array): number {
  for (let at = bytes.length - 22; at >= Math.max(0, bytes.length - 65_557); at--) {
    if (bytes[at] === 0x50 && bytes[at + 1] === 0x4b && bytes[at + 2] === 5 && bytes[at + 3] === 6) {
      return bytes[at + 10] | (bytes[at + 11] << 8);
    }
  }
  return 0;
}

function decode(bytes: Uint8Array): string {
  const encoding =
    bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : 'utf-8';
  return new TextDecoder(encoding).decode(bytes);
}

function resolvePart(folder: string, target: string): string {
  const segments: string[] = [];
  for (const segment of (target.startsWith('/') ? target : folder + target).split('/')) {
    if (segment === '..') segments.pop();
    else if (segment && segment !== '.') segments.push(segment);
  }
  const joined = segments.join('/');
  try {
    return decodeURIComponent(joined);
  } catch {
    return joined;
  }
}
