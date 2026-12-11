import { useCallback, useEffect, useState } from 'react';
import {
  CalendarCheck,
  Clapperboard,
  Clock3,
  Compass,
  Image as ImageIcon,
  ListChecks,
} from 'lucide-react';
import type { RpcResult } from '../types';
import { Card } from './ui';

interface TodayOverviewProps {
  onOpenPlugin: (id: string) => void;
  /** 每次递增触发重新加载 */
  refreshToken: number;
}

interface NoteTaskView {
  noteId: string;
  noteTitle: string;
  text: string;
  done: boolean;
}

interface NoteSummaryView {
  id: string;
  title: string;
  updated: string;
}

interface NavLinkView {
  id: string;
  kind: 'web' | 'app' | 'folder' | 'file';
  title: string;
  url: string;
}

interface MediaAssetView {
  id: string;
  kind: 'image' | 'video';
  title: string;
}

interface HabitViewItem {
  id: string;
  name: string;
  todayDue: boolean;
  todayDone: boolean;
}

interface HabitSummary {
  due: number;
  done: number;
  pending: { id: string; name: string }[];
}

function relativeTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const now = new Date();
  return date.toDateString() === now.toDateString()
    ? date.toLocaleTimeString('zh-CN', {
        hour: '2-digit',
        minute: '2-digit',
      })
    : date.toLocaleDateString('zh-CN', {
        month: '2-digit',
        day: '2-digit',
      });
}

async function call<T>(
  method: string,
  params?: unknown,
): Promise<T | undefined> {
  if (!window.workbench) return undefined;
  const response = (await window.workbench.invoke(
    method,
    params,
  )) as RpcResult<T>;
  return response.error ? undefined : response.result;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function TodayOverview({
  onOpenPlugin,
  refreshToken,
}: TodayOverviewProps) {
  const [tasks, setTasks] = useState<NoteTaskView[]>([]);
  const [notes, setNotes] = useState<NoteSummaryView[]>([]);
  const [links, setLinks] = useState<NavLinkView[]>([]);
  const [media, setMedia] = useState<MediaAssetView[]>([]);
  const [habitSummary, setHabitSummary] = useState<HabitSummary>({
    due: 0,
    done: 0,
    pending: [],
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [
        taskResult,
        noteResult,
        navResult,
        imageResult,
        videoResult,
        habitResult,
      ] = await Promise.all([
        call<{ tasks: NoteTaskView[] }>('notes.tasks', { action: 'list' }),
        call<{ notes: NoteSummaryView[] }>('notes.list'),
        call<{ links: NavLinkView[] }>('nav.state'),
        call<{ assets: MediaAssetView[] }>('media.list', { kind: 'image' }),
        call<{ assets: MediaAssetView[] }>('media.list', { kind: 'video' }),
        call<{ habits: HabitViewItem[] }>('habits.state'),
      ]);

      setTasks(
        (taskResult?.tasks ?? []).filter((task) => !task.done).slice(0, 5),
      );
      setNotes((noteResult?.notes ?? []).slice(0, 5));
      setLinks((navResult?.links ?? []).slice(0, 6));
      setMedia(
        [...(imageResult?.assets ?? []), ...(videoResult?.assets ?? [])].slice(
          0,
          5,
        ),
      );

      const dueHabits = (habitResult?.habits ?? []).filter(
        (habit) => habit.todayDue,
      );
      setHabitSummary({
        due: dueHabits.length,
        done: dueHabits.filter((habit) => habit.todayDone).length,
        pending: dueHabits
          .filter((habit) => !habit.todayDone)
          .slice(0, 3)
          .map((habit) => ({ id: habit.id, name: habit.name })),
      });
    } catch (loadError) {
      setError(errorMessage(loadError));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, refreshToken]);

  async function openLink(link: NavLinkView): Promise<void> {
    if (link.kind === 'web') {
      await call('nav.open', { url: link.url });
    } else {
      await call('nav.openPath', { path: link.url });
    }
  }

  return (
    <div className="today-grid" data-testid="workbench-today">
      {error && (
        <div
          className="notice error"
          data-testid="overview-error"
          style={{ gridColumn: '1 / -1' }}
        >
          <span>{error}</span>
          <button className="btn secondary" onClick={() => void load()}>
            重试
          </button>
        </div>
      )}
      <Card title="今日任务" extra={`${tasks.length} 项`} className="today-card">
        {loading ? (
          <p className="today-empty">正在加载…</p>
        ) : tasks.length === 0 ? (
          <p className="today-empty">没有待办，去笔记里添加吧</p>
        ) : (
          <ul className="today-list">
            {tasks.map((task) => (
              <li key={`${task.noteId}-${task.text}`}>
                <button onClick={() => onOpenPlugin('notes-ui')}>
                  <span className="today-task-text">{task.text}</span>
                  <small>{task.noteTitle}</small>
                </button>
              </li>
            ))}
          </ul>
        )}
        <button
          className="today-more"
          onClick={() => onOpenPlugin('notes-ui')}
        >
          <CalendarCheck size={13} />
          打开笔记
        </button>
      </Card>

      <Card title="最近笔记" extra={`${notes.length} 条`} className="today-card">
        {notes.length === 0 ? (
          <p className="today-empty">还没有笔记</p>
        ) : (
          <ul className="today-list">
            {notes.map((note) => (
              <li key={note.id}>
                <button onClick={() => onOpenPlugin('notes-ui')}>
                  <span className="today-task-text">{note.title}</span>
                  <small>{relativeTime(note.updated)}</small>
                </button>
              </li>
            ))}
          </ul>
        )}
        <button className="today-more" onClick={() => onOpenPlugin('notes-ui')}>
          <Clock3 size={13} />
          继续写
        </button>
      </Card>

      <Card title="常用站点" extra={`${links.length} 个`} className="today-card">
        {links.length === 0 ? (
          <p className="today-empty">导航里还没有站点</p>
        ) : (
          <ul className="today-list">
            {links.map((link) => (
              <li key={link.id}>
                <button onClick={() => void openLink(link)}>
                  <span className="today-site">
                    <span className="today-site-tile">
                      {(link.title.trim()[0] ?? '?').toUpperCase()}
                    </span>
                    <span className="today-task-text">{link.title}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
        <button
          className="today-more"
          onClick={() => onOpenPlugin('navigation-ui')}
        >
          <Compass size={13} />
          打开导航
        </button>
      </Card>

      <Card title="最近媒体" extra={`${media.length} 项`} className="today-card">
        {media.length === 0 ? (
          <p className="today-empty">媒体库还没有内容</p>
        ) : (
          <ul className="today-list">
            {media.map((asset) => (
              <li key={asset.id}>
                <button
                  onClick={() => onOpenPlugin('media-ui')}
                >
                  <span className="today-site">
                    {asset.kind === 'video' ? (
                      <Clapperboard size={15} />
                    ) : (
                      <ImageIcon size={15} />
                    )}
                    <span className="today-task-text">{asset.title}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
        <button
          className="today-more"
          onClick={() => onOpenPlugin('media-ui')}
        >
          <ImageIcon size={13} />
          打开媒体库
        </button>
      </Card>

      <Card
        title="今日打卡"
        extra={`${habitSummary.done} / ${habitSummary.due} 项`}
        className="today-card"
      >
        {habitSummary.due === 0 ? (
          <p className="today-empty">今天没有需要打卡的项</p>
        ) : habitSummary.pending.length === 0 ? (
          <p className="today-empty">今日打卡已全部完成</p>
        ) : (
          <ul className="today-list">
            {habitSummary.pending.map((habit) => (
              <li key={habit.id}>
                <button onClick={() => onOpenPlugin('habits-ui')}>
                  <span className="today-site">
                    <ListChecks size={15} />
                    <span className="today-task-text">{habit.name}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
        <button
          className="today-more"
          onClick={() => onOpenPlugin('habits-ui')}
        >
          <ListChecks size={13} />
          打开打卡
        </button>
      </Card>
    </div>
  );
}
