import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { Context } from 'cordis';
import { z } from 'zod';
import type { KernelPluginConfig } from '@workbench/kernel';
import { NoteCache } from './notes-cache';
import {
  excerptFromBody,
  extractWikiTitles,
  isNoteId,
  normalizeDate,
  normalizeTags,
  normalizeTitle,
  serializeNote,
  sortByUpdatedDesc,
  splitFrontmatter,
  titleFromBody,
  type Note,
  type NoteLinks,
  type NoteSummary,
} from './notes-format';

const readSchema = z.object({ id: z.string().min(1) });
const linkTitleSchema = z.object({ title: z.string().min(1).max(200) });
const createSchema = z.object({ title: z.string().max(200).optional() });
const saveSchema = z.object({
  id: z.string().min(1),
  title: z.string().max(200),
  tags: z.array(z.string().max(40)).max(50),
  body: z.string(),
});
const searchSchema = z.object({
  query: z.string().optional(),
  tag: z.string().optional(),
});

export class NotesStore {
  private readonly dir: string;
  private initialized = false;
  private readonly saveChains = new Map<string, Promise<unknown>>();
  private readonly cache = new NoteCache();

  constructor(dataDir: string) {
    this.dir = path.join(dataDir, 'notes');
  }

  get dataDir(): string {
    return this.dir;
  }

  async init(): Promise<void> {
    if (this.initialized) return;
    await fs.mkdir(this.dir, { recursive: true });
    // 清理上次异常退出遗留的临时文件
    const leftovers = await fs.readdir(this.dir).catch(() => [] as string[]);
    await Promise.all(
      leftovers
        .filter((name) => name.startsWith('.') && name.endsWith('.tmp'))
        .map((name) =>
          fs.rm(path.join(this.dir, name), { force: true }).catch(() => {}),
        ),
    );
    this.initialized = true;
  }

  private filePath(id: string): string {
    if (!isNoteId(id)) {
      throw new Error('无效的笔记 id');
    }

    const file = path.join(this.dir, `${id}.md`);
    const relative = path.relative(this.dir, file);
    if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) {
      throw new Error('无效的笔记路径');
    }
    return file;
  }

  private async readNoteFile(
    id: string,
  ): Promise<{ note: Note; meta: Record<string, unknown> }> {
    const file = this.filePath(id);
    const [content, stat] = await Promise.all([
      fs.readFile(file, 'utf8'),
      fs.stat(file),
    ]);
    const { meta, body } = splitFrontmatter(content);
    const created = normalizeDate(meta.created, stat.birthtime.toISOString());
    const metaUpdated = normalizeDate(meta.updated, '');
    const updated =
      metaUpdated && Date.parse(metaUpdated) > stat.mtime.getTime()
        ? metaUpdated
        : stat.mtime.toISOString();
    const title =
      typeof meta.title === 'string' && meta.title.trim()
        ? meta.title.trim()
        : titleFromBody(body, '未命名笔记');

    return {
      note: {
        id,
        title,
        tags: normalizeTags(meta.tags),
        created,
        updated,
        excerpt: excerptFromBody(body),
        body,
      },
      meta: meta as Record<string, unknown>,
    };
  }

  private async readNote(id: string): Promise<Note> {
    return (await this.readNoteFile(id)).note;
  }

  private async readAll(): Promise<Note[]> {
    const entries = await fs.readdir(this.dir, { withFileTypes: true });
    const present = new Set<string>();

    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.endsWith('.md')) continue;
      const id = entry.name.slice(0, -3);
      if (!isNoteId(id)) continue;

      let mtimeMs: number;
      let size: number;
      try {
        const stat = await fs.stat(this.filePath(id));
        mtimeMs = stat.mtimeMs;
        size = stat.size;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
          console.warn(`[notes-store] 无法读取笔记元数据 ${id}:`, error);
        }
        continue;
      }
      // stat 成功后才算存在，避免 readdir 与 stat 之间被删除的文件残留在缓存
      present.add(id);

      if (this.cache.isFresh(id, mtimeMs, size)) continue;

      try {
        const note = await this.readNote(id);
        this.cache.set(id, mtimeMs, size, note);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
          this.cache.delete(id);
        } else {
          console.warn(`[notes-store] 跳过无法读取的笔记 ${id}:`, error);
        }
      }
    }

    this.cache.retainOnly(present);
    return this.cache.notes();
  }

  async list(): Promise<NoteSummary[]> {
    await this.init();
    const notes = (await this.readAll()).map(
      ({ body: _body, ...summary }) => summary,
    );
    return sortByUpdatedDesc(notes);
  }

  async read(id: string): Promise<Note> {
    await this.init();
    return this.readNote(id);
  }

  async create(title?: string): Promise<Note> {
    await this.init();
    const id = randomUUID();
    const now = new Date().toISOString();
    const note: Note = {
      id,
      title: title?.trim() || '未命名笔记',
      tags: [],
      created: now,
      updated: now,
      excerpt: '',
      body: '',
    };
    await this.writeNote(note);
    return note;
  }

  async save(input: {
    id: string;
    title: string;
    tags: string[];
    body: string;
  }): Promise<Note> {
    await this.init();
    // 同一笔记的保存串行执行，避免并发写同一文件时互相覆盖
    return this.enqueueSave(input.id, () => this.saveNow(input));
  }

  private enqueueSave<T>(id: string, task: () => Promise<T>): Promise<T> {
    const previous = this.saveChains.get(id) ?? Promise.resolve();
    const next = previous.then(task);
    this.saveChains.set(
      id,
      next.catch(() => {}),
    );
    return next;
  }

  private async saveNow(input: {
    id: string;
    title: string;
    tags: string[];
    body: string;
  }): Promise<Note> {
    const { note: existing, meta: existingMeta } =
      await this.readNoteFile(input.id);
    const note: Note = {
      id: input.id,
      title: input.title.trim() || titleFromBody(input.body, '未命名笔记'),
      tags: normalizeTags(input.tags),
      created: existing.created,
      updated: new Date().toISOString(),
      excerpt: excerptFromBody(input.body),
      body: input.body,
    };
    // 保留文件里已有的自定义 frontmatter 键
    await this.writeNote(note, existingMeta);
    return note;
  }

  async delete(id: string): Promise<void> {
    await this.init();
    const chain = this.saveChains.get(id);
    if (chain) await chain;
    await fs.unlink(this.filePath(id));
    this.cache.delete(id);
  }

  async search(query = '', tag = ''): Promise<NoteSummary[]> {
    await this.init();
    const needle = query.trim().toLocaleLowerCase();
    const selectedTag = tag.trim();
    const notes = await this.readAll();

    return sortByUpdatedDesc(
      notes
        .filter((note) => {
          if (selectedTag && !note.tags.includes(selectedTag)) return false;
          if (!needle) return true;
          return (
            note.title.toLocaleLowerCase().includes(needle) ||
            note.body.toLocaleLowerCase().includes(needle) ||
            note.tags.some((item) => item.toLocaleLowerCase().includes(needle))
          );
        })
        .map(({ body: _body, ...summary }) => summary),
    );
  }

  async links(id: string): Promise<NoteLinks> {
    await this.init();
    const all = await this.readAll();
    const target = all.find((note) => note.id === id);
    if (!target) {
      throw new Error('无效的笔记 id');
    }

    const byTitle = new Map<string, string>();
    const ambiguous = new Set<string>();
    for (const note of all) {
      const key = normalizeTitle(note.title);
      if (!key) continue;
      if (byTitle.has(key)) ambiguous.add(key);
      else byTitle.set(key, note.id);
    }

    const outgoing = extractWikiTitles(target.body).map((title) => {
      const key = normalizeTitle(title);
      return {
        title,
        id: ambiguous.has(key) ? null : byTitle.get(key) ?? null,
        ambiguous: ambiguous.has(key),
      };
    });

    const targetKey = normalizeTitle(target.title);
    const backlinks = all
      .filter(
        (note) =>
          note.id !== id &&
          Boolean(targetKey) &&
          extractWikiTitles(note.body).some(
            (title) => normalizeTitle(title) === targetKey,
          ),
      )
      .map(({ body: _body, ...summary }) => summary);

    return { outgoing, backlinks: sortByUpdatedDesc(backlinks) };
  }

  async resolveTitle(
    title: string,
  ): Promise<{ id: string | null; ambiguous: boolean }> {
    await this.init();
    const key = normalizeTitle(title);
    if (!key) return { id: null, ambiguous: false };
    const all = await this.readAll();
    const matches = all.filter((note) => normalizeTitle(note.title) === key);
    if (matches.length === 1) return { id: matches[0].id, ambiguous: false };
    return { id: null, ambiguous: matches.length > 1 };
  }

  private async writeNote(
    note: Note,
    extraMeta: Record<string, unknown> = {},
  ): Promise<void> {
    const file = this.filePath(note.id);
    const temp = path.join(this.dir, `.${note.id}.${randomUUID()}.tmp`);
    const handle = await fs.open(temp, 'w');
    try {
      await handle.writeFile(serializeNote(note, extraMeta), 'utf8');
      // 落盘后再原子替换，降低掉电/崩溃时产生半截文件的风险
      await handle.sync();
    } finally {
      await handle.close();
    }
    try {
      await fs.rename(temp, file);
    } catch (error) {
      await fs.rm(temp, { force: true }).catch(() => {});
      throw error;
    }
    // 写入成功后让缓存失效，保证下一次列读取到最新内容
    this.cache.delete(note.id);
  }
}

export async function notesStorePlugin(
  _ctx: Context,
  config: KernelPluginConfig,
): Promise<void> {
  const dataDir =
    typeof config.dataDir === 'string'
      ? config.dataDir
      : path.join(process.cwd(), '.workbench-data', 'notes-store');
  const store = new NotesStore(dataDir);
  await store.init();

  config.register('notes.info', () => ({ dataDir: store.dataDir }));
  config.register('notes.list', async () => ({ notes: await store.list() }));
  config.register('notes.read', (params) =>
    store.read(readSchema.parse(params).id),
  );
  config.register('notes.create', (params) =>
    store.create(createSchema.parse(params ?? {}).title),
  );
  config.register('notes.save', (params) => {
    const input = saveSchema.parse(params);
    return store.save(input);
  });
  config.register('notes.delete', async (params) => {
    await store.delete(readSchema.parse(params).id);
    return { ok: true };
  });
  config.register('notes.search', async (params) => {
    const input = searchSchema.parse(params ?? {});
    return { notes: await store.search(input.query, input.tag) };
  });
  config.register('notes.links', (params) =>
    store.links(readSchema.parse(params).id),
  );
  config.register('notes.resolve', (params) =>
    store.resolveTitle(linkTitleSchema.parse(params).title),
  );
}
