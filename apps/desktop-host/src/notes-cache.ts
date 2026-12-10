import type { Note } from './notes-format';

interface CacheEntry {
  mtimeMs: number;
  ctimeMs: number;
  size: number;
  note: Note;
}

/**
 * 笔记内存缓存：以文件修改时间与大小判断是否仍然新鲜。
 * 仅负责存放与新鲜度判断，读盘与失效时机由 NotesStore 控制。
 */
export class NoteCache {
  private readonly entries = new Map<string, CacheEntry>();

  isFresh(
    id: string,
    mtimeMs: number,
    ctimeMs: number,
    size: number,
  ): boolean {
    const entry = this.entries.get(id);
    return (
      entry !== undefined &&
      entry.mtimeMs === mtimeMs &&
      entry.ctimeMs === ctimeMs &&
      entry.size === size
    );
  }

  set(
    id: string,
    mtimeMs: number,
    ctimeMs: number,
    size: number,
    note: Note,
  ): void {
    this.entries.set(id, { mtimeMs, ctimeMs, size, note });
  }

  delete(id: string): void {
    this.entries.delete(id);
  }

  retainOnly(present: Set<string>): void {
    for (const id of this.entries.keys()) {
      if (!present.has(id)) this.entries.delete(id);
    }
  }

  notes(): Note[] {
    return [...this.entries.values()].map((entry) => entry.note);
  }
}
