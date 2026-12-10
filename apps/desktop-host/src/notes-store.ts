import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { atomicWriteFile, resolveWithin } from '@workbench/storage';
import { NoteCache } from './notes-cache';
import {
  excerptFromBody,
  extractProperties,
  isManagedPropertyKey,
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
import { matchesQuery, parseQuery } from './notes-search';
import { mergeMeta, normalizeProperties } from './notes-properties';
import { NoteHistory, type HistorySnapshot } from './notes-history';
import { buildLinks } from './notes-links';

export class NotesStore {
  private readonly dir: string;
  private readonly history: NoteHistory;
  private initialized = false;
  private readonly saveChains = new Map<string, Promise<unknown>>();
  private readonly cache = new NoteCache();
  private readAllPromise: Promise<Note[]> | null = null;

  constructor(dataDir: string) {
    this.dir = path.join(dataDir, 'notes');
    this.history = new NoteHistory(path.join(dataDir, 'history'));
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

    const file = resolveWithin(this.dir, `${id}.md`);
    if (!file) {
      throw new Error('无效的笔记路径');
    }
    return file;
  }

  private async readNoteFile(
    id: string,
  ): Promise<{ note: Note; meta: Record<string, unknown> }> {
    const file = this.filePath(id);
    const [buffer, stat] = await Promise.all([
      fs.readFile(file),
      fs.stat(file),
    ]);
    let content: string;
    try {
      content = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
    } catch {
      // 非法 UTF-8 直接报错，避免替换字符被后续保存写回造成不可逆损坏
      throw new Error(`笔记不是合法 UTF-8：${id}`);
    }
    const { meta, body, unparsedFrontmatter } = splitFrontmatter(content);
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
        properties: extractProperties(meta as Record<string, unknown>),
        ...(unparsedFrontmatter ? { unparsedFrontmatter: true } : {}),
      },
      meta: meta as Record<string, unknown>,
    };
  }

  private async readNote(id: string): Promise<Note> {
    return (await this.readNoteFile(id)).note;
  }

  /**
   * 多个读取方（list/search/tasks/links）在同一轮 UI 刷新里会并发调用；
   * 共享一次扫描结果，避免同一次保存触发多次全库 stat/read。
   */
  private readAll(): Promise<Note[]> {
    if (this.readAllPromise) return this.readAllPromise;
    this.readAllPromise = this.readAllNow().finally(() => {
      this.readAllPromise = null;
    });
    return this.readAllPromise;
  }

  private async readAllNow(): Promise<Note[]> {
    const entries = await fs.readdir(this.dir, { withFileTypes: true });
    const present = new Set<string>();
    const ids: string[] = [];

    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.endsWith('.md')) continue;
      const id = entry.name.slice(0, -3);
      if (isNoteId(id)) ids.push(id);
    }

    // 分块并发 stat/读取，降低大库列表延迟，同时限制同时打开的文件数
    const CHUNK_SIZE = 32;
    for (let start = 0; start < ids.length; start += CHUNK_SIZE) {
      await Promise.all(
        ids.slice(start, start + CHUNK_SIZE).map(async (id) => {
          let mtimeMs: number;
          let ctimeMs: number;
          let size: number;
          try {
            const stat = await fs.stat(this.filePath(id));
            mtimeMs = stat.mtimeMs;
            ctimeMs = stat.ctimeMs;
            size = stat.size;
          } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
              console.warn(`[notes-store] 无法读取笔记元数据 ${id}:`, error);
            }
            return;
          }
          // stat 成功后才算存在，避免 readdir 与 stat 之间被删除的文件残留在缓存
          present.add(id);

          if (this.cache.isFresh(id, mtimeMs, ctimeMs, size)) return;

          try {
            const note = await this.readNote(id);
            this.cache.set(id, mtimeMs, ctimeMs, size, note);
          } catch (error) {
            if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
              this.cache.delete(id);
            } else {
              console.warn(`[notes-store] 跳过无法读取的笔记 ${id}:`, error);
            }
          }
        }),
      );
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

  async create(
    title?: string,
    body = '',
    properties?: Record<string, string>,
  ): Promise<Note> {
    await this.init();
    const id = randomUUID();
    const now = new Date().toISOString();
    const normalized = normalizeProperties(properties);
    const note: Note = {
      id,
      title: title?.trim() || '未命名笔记',
      tags: [],
      created: now,
      updated: now,
      excerpt: excerptFromBody(body),
      body,
      properties: normalized,
    };
    await this.writeNote(note, normalized);
    return note;
  }

  async save(input: {
    id: string;
    title: string;
    tags: string[];
    body: string;
    properties?: Record<string, string>;
    /** 编辑开始时的属性快照，用于区分“用户删除”和“外部新增” */
    baselineProperties?: Record<string, string>;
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
    properties?: Record<string, string>;
    baselineProperties?: Record<string, string>;
  }): Promise<Note> {
    const { note: existing, meta: existingMeta } =
      await this.readNoteFile(input.id);
    const meta = mergeMeta(
      existingMeta,
      input.properties,
      input.baselineProperties,
    );
    const note: Note = {
      id: input.id,
      title: input.title.trim() || titleFromBody(input.body, '未命名笔记'),
      tags: normalizeTags(input.tags),
      created: existing.created,
      updated: new Date().toISOString(),
      excerpt: excerptFromBody(input.body),
      body: input.body,
      properties: extractProperties(meta),
      ...(existing.unparsedFrontmatter
        ? { unparsedFrontmatter: true }
        : {}),
    };
    const content = await this.writeNote(note, meta);
    await this.history
      .maybeSnapshot(note.id, content)
      .catch((error) =>
        console.warn('[notes-store] 写入历史快照失败:', error),
      );
    return note;
  }

  async delete(id: string): Promise<void> {
    await this.init();
    const chain = this.saveChains.get(id);
    if (chain) await chain;
    await fs.unlink(this.filePath(id));
    this.cache.delete(id);
    // 笔记不存在了，历史快照也一并清理
    await this.history.removeNote(id).catch((error) => {
      console.warn('[notes-store] 清理历史快照失败:', error);
    });
  }

  async setProperty(
    id: string,
    key: string,
    value: string,
  ): Promise<Note> {
    await this.init();
    if (!isManagedPropertyKey(key)) {
      throw new Error(`无效的属性名：${key}`);
    }
    if (value.length > 1000) {
      throw new Error('属性值过长');
    }
    return this.enqueueSave(id, async () => {
      const { note } = await this.readNoteFile(id);
      const properties = { ...note.properties };
      const trimmed = value.trim();
      if (trimmed) properties[key] = trimmed;
      else delete properties[key];
      return this.saveNow({
        id,
        title: note.title,
        tags: note.tags,
        body: note.body,
        properties,
        // 刚读取的文件属性即基线：允许删除其中任意键，外部新增键仍保留
        baselineProperties: note.properties,
      });
    });
  }

  async search(
    query = '',
    tag = '',
    propertyKey = '',
    propertyValue = '',
  ): Promise<NoteSummary[]> {
    await this.init();
    const terms = parseQuery(query);
    const selectedTag = tag.trim();
    const key = propertyKey.trim();
    const value = propertyValue.trim().toLocaleLowerCase();
    const notes = await this.readAll();

    return sortByUpdatedDesc(
      notes
        .filter((note) => {
          if (selectedTag && !note.tags.includes(selectedTag)) return false;
          if (key) {
            if (!Object.prototype.hasOwnProperty.call(note.properties, key)) {
              return false;
            }
            const current = note.properties[key];
            if (value && !current.toLocaleLowerCase().includes(value)) {
              return false;
            }
          }
          return matchesQuery(note, terms);
        })
        .map(({ body: _body, ...summary }) => summary),
    );
  }

  async all(): Promise<Note[]> {
    await this.init();
    return this.readAll();
  }

  async links(id: string): Promise<NoteLinks> {
    await this.init();
    return buildLinks(await this.readAll(), id);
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

  async historyList(id: string): Promise<HistorySnapshot[]> {
    await this.init();
    if (!isNoteId(id)) throw new Error('无效的笔记 id');
    return this.history.list(id);
  }

  async readHistory(id: string, snapshot: string): Promise<string> {
    await this.init();
    return this.history.read(id, snapshot);
  }

  async restoreHistory(id: string, snapshot: string): Promise<Note> {
    await this.init();
    // 与普通保存串行，避免在途保存把恢复结果覆盖
    return this.enqueueSave(id, async () => {
      const raw = await this.history.read(id, snapshot);
      // 恢复前先为当前内容补一份快照，避免恢复动作本身丢数据
      const current = await fs.readFile(this.filePath(id), 'utf8');
      await this.history.forceSnapshot(id, current);

      const { meta, body, unparsedFrontmatter } = splitFrontmatter(raw);
      const title =
        typeof meta.title === 'string' && meta.title.trim()
          ? meta.title.trim()
          : titleFromBody(body, '未命名笔记');
      const note: Note = {
        id,
        title,
        tags: normalizeTags(meta.tags),
        created: normalizeDate(meta.created, new Date().toISOString()),
        updated: normalizeDate(meta.updated, new Date().toISOString()),
        excerpt: excerptFromBody(body),
        body,
        properties: extractProperties(meta as Record<string, unknown>),
        ...(unparsedFrontmatter ? { unparsedFrontmatter: true } : {}),
      };
      await this.writeNote(note, meta as Record<string, unknown>);
      return note;
    });
  }

  private async writeNote(
    note: Note,
    extraMeta: Record<string, unknown> = {},
  ): Promise<string> {
    const file = this.filePath(note.id);
    const content = serializeNote(note, extraMeta);
    await atomicWriteFile(file, content);
    // 写入成功后让缓存失效，保证下一次列读取到最新内容
    this.cache.delete(note.id);
    return content;
  }
}
