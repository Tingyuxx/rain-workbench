import { z } from 'zod';
import type { Note } from './notes-format';

export interface NoteTask {
  noteId: string;
  noteTitle: string;
  index: number;
  text: string;
  done: boolean;
}

export const tasksSchema = z.object({
  action: z.enum(['list', 'toggle']),
  noteId: z.string().max(64).optional(),
  index: z.number().int().min(0).optional(),
  text: z.string().max(300).optional(),
});

export type TasksInput = z.infer<typeof tasksSchema>;

export interface TaskNoteSource {
  all(): Promise<Note[]>;
  read(id: string): Promise<Note>;
  save(input: {
    id: string;
    title: string;
    tags: string[];
    body: string;
    properties?: Record<string, string>;
  }): Promise<Note>;
}

interface ParsedTask {
  index: number;
  text: string;
  done: boolean;
}

const taskPattern = /^\s*[-*+]\s+\[([ xX])\]\s+(.+)$/;

// 跳过 fenced code 与行内代码，只为真实任务编号
function isFence(line: string, fence: string | null): string | null {
  const match = line.match(/^\s*(`{3,}|~{3,})/);
  if (!match) return fence;
  if (!fence) return match[1][0];
  return match[1][0] === fence ? null : fence;
}

// 提取与切换必须用同一套判定，避免空任务/行内代码造成索引错位
function matchTask(line: string): { done: boolean; text: string } | null {
  const cleaned = line.replace(/(`+)[^`]*?\1/g, ' ');
  const match = cleaned.match(taskPattern);
  if (!match) return null;
  const text = match[2].trim();
  if (!text) return null;
  return { done: match[1].toLowerCase() === 'x', text };
}

export function extractTasks(body: string): ParsedTask[] {
  const lines = body.split(/\r?\n/);
  let fence: string | null = null;
  const tasks: ParsedTask[] = [];

  for (const line of lines) {
    fence = isFence(line, fence);
    if (fence) continue;

    const match = matchTask(line);
    if (!match) continue;

    tasks.push({
      index: tasks.length,
      text: match.text.slice(0, 300),
      done: match.done,
    });
  }
  return tasks;
}

export function toggleTaskInBody(
  body: string,
  index: number,
): { body: string; done: boolean } {
  const lines = body.split(/\r?\n/);
  let fence: string | null = null;
  let current = 0;

  for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
    const line = lines[lineIndex];
    fence = isFence(line, fence);
    if (fence) continue;

    const parsed = matchTask(line);
    if (!parsed) continue;
    if (current !== index) {
      current += 1;
      continue;
    }

    const raw = line.match(/^(\s*[-*+]\s+\[)([ xX])(\].*)$/);
    if (!raw) throw new Error('任务格式已变化，请刷新后重试');
    const done = !parsed.done;
    lines[lineIndex] = `${raw[1]}${done ? 'x' : ' '}${raw[3]}`;
    return { body: lines.join('\n'), done };
  }

  throw new Error('任务不存在或笔记已更新');
}

export async function listTasks(
  source: TaskNoteSource,
): Promise<NoteTask[]> {
  const notes = await source.all();
  return notes.flatMap((note) =>
    extractTasks(note.body).map((task) => ({
      noteId: note.id,
      noteTitle: note.title,
      index: task.index,
      text: task.text,
      done: task.done,
    })),
  );
}

export async function toggleTask(
  source: TaskNoteSource,
  input: TasksInput,
): Promise<{ done: boolean }> {
  if (!input.noteId || input.index === undefined) {
    throw new Error('缺少任务位置');
  }
  // 重新读取文件，避免用过期正文计算任务索引
  const note = await source.read(input.noteId);
  const current = extractTasks(note.body)[input.index];
  if (!current) throw new Error('任务不存在或笔记已更新');
  if (input.text !== undefined && current.text !== input.text) {
    throw new Error('任务内容已变化，请刷新后重试');
  }
  const toggled = toggleTaskInBody(note.body, input.index);
  await source.save({
    id: note.id,
    title: note.title,
    tags: note.tags,
    body: toggled.body,
    properties: note.properties,
  });
  return { done: toggled.done };
}
