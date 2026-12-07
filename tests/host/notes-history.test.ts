import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { NoteHistory } from '../../apps/desktop-host/src/notes-history';
import { NotesStore } from '../../apps/desktop-host/src/notes-store';

const NOTE_ID = '00000000-0000-4000-8000-000000000001';

describe('note history snapshots', () => {
  let tempDir: string;
  let history: NoteHistory;
  let now: number;

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'workbench-hist-'));
    now = 1_000_000;
    history = new NoteHistory(path.join(tempDir, 'history'), {
      intervalMs: 5 * 60 * 1000,
      retentionMs: 7 * 24 * 60 * 60 * 1000,
      maxSnapshots: 200,
      now: () => now,
    });
  });

  afterEach(async () => {
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  it('respects the snapshot interval', async () => {
    await history.maybeSnapshot(NOTE_ID, 'v1');
    now += 60 * 1000;
    await history.maybeSnapshot(NOTE_ID, 'v2');
    expect((await history.list(NOTE_ID)).length).toBe(1);

    now += 5 * 60 * 1000;
    await history.maybeSnapshot(NOTE_ID, 'v3');
    expect((await history.list(NOTE_ID)).length).toBe(2);
  });

  it('caps the snapshot count and keeps the newest', async () => {
    const short = new NoteHistory(path.join(tempDir, 'short'), {
      intervalMs: 0,
      retentionMs: 60_000,
      maxSnapshots: 3,
      now: () => now,
    });
    for (let index = 0; index < 6; index += 1) {
      await short.maybeSnapshot(NOTE_ID, `v${index}`);
      now += 1_000;
    }
    const kept = await short.list(NOTE_ID);
    expect(kept.length).toBe(3);
    expect((await short.read(NOTE_ID, kept[0].id)).trim()).toBe('v5');
  });

  it('prunes snapshots older than the retention window', async () => {
    const short = new NoteHistory(path.join(tempDir, 'short-retention'), {
      intervalMs: 0,
      retentionMs: 10_000,
      maxSnapshots: 200,
      now: () => now,
    });
    await short.maybeSnapshot(NOTE_ID, 'old');
    now += 20_000;
    await short.maybeSnapshot(NOTE_ID, 'new');
    const kept = await short.list(NOTE_ID);
    expect(kept.length).toBe(1);
    expect((await short.read(NOTE_ID, kept[0].id)).trim()).toBe('new');
  });

  it('rejects path traversal for ids', async () => {
    await expect(history.read('../x', '1')).rejects.toThrow('无效的笔记 id');
    await expect(history.read(NOTE_ID, '../1')).rejects.toThrow(
      '无效的快照 id',
    );
  });
});

describe('notes store history integration', () => {
  let tempDir: string;
  let store: NotesStore;
  const originalInterval = process.env.WORKBENCH_HISTORY_INTERVAL_MS;

  beforeEach(async () => {
    process.env.WORKBENCH_HISTORY_INTERVAL_MS = '0';
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'workbench-hist-store-'));
    store = new NotesStore(tempDir);
    await store.init();
  });

  afterEach(async () => {
    if (originalInterval === undefined) {
      delete process.env.WORKBENCH_HISTORY_INTERVAL_MS;
    } else {
      process.env.WORKBENCH_HISTORY_INTERVAL_MS = originalInterval;
    }
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  it('snapshots saves and restores the whole file', async () => {
    const note = await store.create('第一版', '正文一');
    await store.save({
      id: note.id,
      title: '第一版',
      tags: ['标签一'],
      body: '正文一',
      properties: { 状态: '草稿' },
    });

    const snapshots = await store.historyList(note.id);
    expect(snapshots.length).toBeGreaterThan(0);

    await store.save({
      id: note.id,
      title: '第二版',
      tags: ['标签二'],
      body: '正文二',
      properties: { 状态: '完成' },
    });

    const oldest = (await store.historyList(note.id)).at(-1)!;
    const raw = await store.readHistory(note.id, oldest.id);
    expect(raw).toContain('正文一');

    const restored = await store.restoreHistory(note.id, oldest.id);
    expect(restored.title).toBe('第一版');
    expect(restored.tags).toEqual(['标签一']);
    expect(restored.properties).toEqual({ 状态: '草稿' });
    expect(restored.body.trim()).toBe('正文一');
  });

  it('removes snapshots when the note is deleted', async () => {
    const note = await store.create('待删', '正文');
    await store.save({
      id: note.id,
      title: '待删',
      tags: [],
      body: '正文',
      properties: { 甲: '1' },
    });
    const dir = path.join(tempDir, 'history', note.id);
    expect(await fs.stat(dir).then(() => true)).toBe(true);

    await store.delete(note.id);
    expect(await fs.stat(dir).then(() => true).catch(() => false)).toBe(false);
  });
});
