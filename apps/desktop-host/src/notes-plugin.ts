import path from 'node:path';
import type { Context } from 'cordis';
import { z } from 'zod';
import type { KernelPluginConfig } from '@workbench/kernel';
import { historySchema } from './notes-history';
import { propertiesSchema } from './notes-properties';
import { NotesStore } from './notes-store';
import { listTasks, tasksSchema, toggleTask } from './notes-tasks';
import { NoteTemplates, templatesSchema } from './notes-templates';
import { createOperationSnapshot } from './op-snapshot';

const readSchema = z.object({ id: z.string().min(1) });
const linkTitleSchema = z.object({ title: z.string().min(1).max(200) });
const createSchema = z.object({
  title: z.string().max(200).optional(),
  body: z.string().max(102400).optional(),
  properties: propertiesSchema,
});
const saveSchema = z.object({
  id: z.string().min(1),
  title: z.string().max(200),
  tags: z.array(z.string().max(40)).max(50),
  body: z.string(),
  properties: propertiesSchema,
  baselineProperties: propertiesSchema,
});
const searchSchema = z.object({
  query: z.string().optional(),
  tag: z.string().optional(),
  propertyKey: z.string().max(40).optional(),
  propertyValue: z.string().max(200).optional(),
});
const setPropertySchema = z.object({
  id: z.string().min(1),
  key: z.string().min(1).max(40),
  value: z.string().max(1000),
});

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
  const templates = new NoteTemplates(path.join(dataDir, 'templates'));

  const profileDir =
    typeof config.profileDir === 'string' ? config.profileDir : null;
  const snapshotNotes = async (
    trigger: string,
    label: string,
  ): Promise<void> => {
    if (!profileDir) return;
    await createOperationSnapshot({
      profileDir,
      modules: ['notes'],
      trigger,
      label,
    });
  };

  config.register('notes.info', () => ({ dataDir: store.dataDir }));
  config.register('notes.list', async () => ({ notes: await store.list() }));
  config.register('notes.read', (params) =>
    store.read(readSchema.parse(params).id),
  );
  config.register('notes.create', (params) => {
    const input = createSchema.parse(params ?? {});
    return store.create(input.title, input.body, input.properties);
  });
  config.register('notes.save', (params) => {
    const input = saveSchema.parse(params);
    return store.save(input);
  });
  config.register('notes.delete', async (params) => {
    const { id } = readSchema.parse(params);
    await snapshotNotes('notes.delete', '删除笔记');
    await store.delete(id);
    return { ok: true };
  });
  config.register('notes.search', async (params) => {
    const input = searchSchema.parse(params ?? {});
    return {
      notes: await store.search(
        input.query,
        input.tag,
        input.propertyKey,
        input.propertyValue,
      ),
    };
  });
  config.register('notes.links', (params) =>
    store.links(readSchema.parse(params).id),
  );
  config.register('notes.resolve', (params) =>
    store.resolveTitle(linkTitleSchema.parse(params).title),
  );
  config.register('notes.templates', async (params) => {
    const input = templatesSchema.parse(params ?? {});
    if (input.action === 'save' && input.id) {
      await snapshotNotes('notes.templates.save', '覆盖模板');
    } else if (input.action === 'delete' && input.id) {
      await snapshotNotes('notes.templates.delete', '删除模板');
    }
    return templates.handle(input);
  });
  config.register('notes.setProperty', (params) => {
    const input = setPropertySchema.parse(params);
    return store.setProperty(input.id, input.key, input.value);
  });
  config.register('notes.tasks', async (params) => {
    const input = tasksSchema.parse(params ?? {});
    if (input.action === 'list') {
      return { tasks: await listTasks(store) };
    }
    return toggleTask(store, input);
  });
  config.register('notes.history', async (params) => {
    const input = historySchema.parse(params);
    if (input.action === 'list') {
      return { snapshots: await store.historyList(input.id) };
    }
    if (!input.snapshot) throw new Error('缺少快照 id');
    if (input.action === 'read') {
      return { content: await store.readHistory(input.id, input.snapshot) };
    }
    return { note: await store.restoreHistory(input.id, input.snapshot) };
  });
}
