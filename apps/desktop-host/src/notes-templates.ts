import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import { z } from 'zod';
import { atomicWriteFile, resolveWithin } from '@workbench/storage';
import { isNoteId } from './notes-format';

export interface NoteTemplate {
  id: string;
  name: string;
  body: string;
  created: string;
  updated: string;
}

export const templatesSchema = z.object({
  action: z.enum(['list', 'save', 'delete']),
  id: z.string().max(64).optional(),
  name: z.string().max(60).optional(),
  body: z.string().max(102400).optional(),
});

export type TemplatesInput = z.infer<typeof templatesSchema>;

export type TemplatesResult =
  | { templates: NoteTemplate[] }
  | { template: NoteTemplate }
  | { ok: true };

const MAX_TEMPLATES = 50;

export class NoteTemplates {
  private readonly dir: string;

  constructor(dir: string) {
    this.dir = dir;
  }

  private filePath(id: string): string {
    if (!isNoteId(id)) throw new Error('无效的模板 id');
    const file = resolveWithin(this.dir, `${id}.json`);
    if (!file) throw new Error('无效的模板路径');
    return file;
  }

  private async readTemplate(id: string): Promise<NoteTemplate> {
    const raw = await fs.readFile(this.filePath(id), 'utf8');
    const parsed = JSON.parse(raw) as Partial<NoteTemplate>;
    if (
      !isNoteId(parsed.id) ||
      typeof parsed.name !== 'string' ||
      typeof parsed.body !== 'string'
    ) {
      throw new Error('模板文件损坏');
    }
    return {
      id: parsed.id,
      name: parsed.name,
      body: parsed.body,
      created: typeof parsed.created === 'string' ? parsed.created : '',
      updated: typeof parsed.updated === 'string' ? parsed.updated : '',
    };
  }

  async list(): Promise<NoteTemplate[]> {
    await fs.mkdir(this.dir, { recursive: true });
    const entries = await fs.readdir(this.dir, { withFileTypes: true });
    const templates: NoteTemplate[] = [];
    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.endsWith('.json')) continue;
      const id = entry.name.slice(0, -5);
      if (!isNoteId(id)) continue;
      try {
        templates.push(await this.readTemplate(id));
      } catch (error) {
        console.warn(`[notes-templates] 跳过损坏模板 ${id}:`, error);
      }
    }
    return templates.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'));
  }

  async save(input: {
    id?: string;
    name?: string;
    body?: string;
  }): Promise<NoteTemplate> {
    await fs.mkdir(this.dir, { recursive: true });
    const name = input.name?.trim();
    if (!name) throw new Error('模板名称不能为空');
    if (name.length > 60) throw new Error('模板名称过长');

    const now = new Date().toISOString();
    let id = input.id;
    let created = now;
    if (id) {
      const existing = await this.readTemplate(id);
      created = existing.created || existing.updated || now;
    } else {
      const existingCount = (await this.list()).length;
      if (existingCount >= MAX_TEMPLATES) {
        throw new Error(`模板数量上限 ${MAX_TEMPLATES} 个`);
      }
      id = randomUUID();
    }

    const template: NoteTemplate = {
      id,
      name,
      body: input.body ?? '',
      created,
      updated: now,
    };
    await atomicWriteFile(
      this.filePath(id),
      `${JSON.stringify(template, null, 2)}\n`,
    );
    return template;
  }

  async delete(id: string): Promise<void> {
    await fs.rm(this.filePath(id), { force: true });
  }

  async handle(input: TemplatesInput): Promise<TemplatesResult> {
    if (input.action === 'list') {
      return { templates: await this.list() };
    }
    if (input.action === 'delete') {
      if (!input.id) throw new Error('缺少模板 id');
      await this.delete(input.id);
      return { ok: true };
    }
    return {
      template: await this.save({
        id: input.id,
        name: input.name,
        body: input.body,
      }),
    };
  }
}
