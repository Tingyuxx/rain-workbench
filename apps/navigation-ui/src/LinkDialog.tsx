import { useRef, useState } from 'react';
import { useModalProps } from '../../shared-ui/src/use-modal';
import { invoke } from './rpc';
import type { NavGroup, NavLink } from './types';
import { errorMessage } from './utils';

interface LinkDialogProps {
  link: NavLink | null;
  groups: NavGroup[];
  defaultGroupId: string | null;
  onClose: () => void;
  onSaved: () => void;
}

const QUICK_ICONS = [
  'github',
  'gitlab',
  'gitee',
  'bilibili',
  'youtube',
  'netflix',
  'spotify',
  'steam',
  'discord',
  'telegram',
  'wechat',
  'qq',
  'zhihu',
  'juejin',
  'npm',
  'docker',
  'linux',
  'windows',
  'apple',
  'google',
  'cloudflare',
  'plex',
  'jellyfin',
];

export function LinkDialog({
  link,
  groups,
  defaultGroupId,
  onClose,
  onSaved,
}: LinkDialogProps) {
  const modalProps = useModalProps(onClose);
  const [title, setTitle] = useState(link?.title ?? '');
  const [kind, setKind] = useState<NavLink['kind']>(link?.kind ?? 'web');
  const [url, setUrl] = useState(link?.url ?? '');
  const [description, setDescription] = useState(link?.description ?? '');
  const [groupId, setGroupId] = useState<string | null>(
    link ? link.groupId : defaultGroupId,
  );
  const [icon, setIcon] = useState<string | null>(link?.icon ?? null);
  const [fetching, setFetching] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [packSource, setPackSource] = useState<'dashboard' | 'simple'>(
    'dashboard',
  );
  const [packSlug, setPackSlug] = useState('');
  const [packBusy, setPackBusy] = useState(false);
  const packSeqRef = useRef(0);

  async function usePackIcon(name: string): Promise<void> {
    const slug = name.trim();
    if (!slug) return;
    const seq = ++packSeqRef.current;
    setPackBusy(true);
    setError('');
    try {
      const result = await invoke<{ icon: string | null }>(
        'nav.fetchIconPack',
        { slug, source: packSource },
      );
      // 连续点击时只采纳最后一次结果
      if (seq !== packSeqRef.current) return;
      if (result?.icon) {
        setIcon(result.icon);
        setPackSlug(slug);
      } else {
        setError('图标库中没有找到这个图标，换个名字试试');
      }
    } catch (packError) {
      if (seq === packSeqRef.current) setError(errorMessage(packError));
    } finally {
      if (seq === packSeqRef.current) setPackBusy(false);
    }
  }

  async function fetchIcon(): Promise<void> {
    if (!url.trim()) {
      setError('请先填写网址');
      return;
    }
    setFetching(true);
    setError('');
    try {
      const result = await invoke<{ icon: string | null }>('nav.fetchIcon', {
        url: url.trim(),
      });
      if (result?.icon) {
        setIcon(result.icon);
      } else {
        // 抓取失败保留已有图标，避免一次失败把原图标清掉
        setError('没有抓到图标，已保留原有图标或使用首字母');
      }
    } catch (fetchError) {
      setError(errorMessage(fetchError));
    } finally {
      setFetching(false);
    }
  }

  async function pickPath(): Promise<void> {
    try {
      const result = await invoke<{ path: string | null }>('nav.pickPath', {
        kind,
      });
      if (result?.path) {
        setUrl(result.path);
        if (!title.trim()) {
          const parts = result.path.split(/[\\/]/).filter(Boolean);
          setTitle(parts[parts.length - 1] ?? '');
        }
      }
    } catch (pickError) {
      setError(errorMessage(pickError));
    }
  }

  async function save(): Promise<void> {
    setSaving(true);
    setError('');
    try {
      await invoke('nav.saveLink', {
        ...(link ? { id: link.id } : {}),
        groupId,
        kind,
        title: title.trim(),
        url: url.trim(),
        description: description.trim(),
        icon,
        ...(link ? {} : { fetchIcon: !icon && kind === 'web' }),
      });
      onSaved();
      onClose();
    } catch (saveError) {
      setError(errorMessage(saveError));
      setSaving(false);
    }
  }

  return (
    <div className="nav-dialog" data-testid="nav-link-dialog" {...modalProps}>
      <div className="nav-dialog-box">
        <header className="nav-dialog-head">
          <strong>{link ? '编辑站点' : '新增站点'}</strong>
          <button
            data-testid="nav-link-dialog-close"
            aria-label="关闭"
            onClick={onClose}
          >
            ×
          </button>
        </header>

        {error && <p className="nav-error">{error}</p>}

        <label className="nav-field">
          <span>标题</span>
          <input
            data-testid="nav-link-title"
            value={title}
            maxLength={100}
            autoFocus
            onChange={(event) => setTitle(event.target.value)}
          />
        </label>

        <label className="nav-field">
          <span>类型</span>
          <select
            data-testid="nav-link-kind"
            value={kind}
            onChange={(event) => {
              const next = event.target.value as NavLink['kind'];
              if (next !== kind) {
                setUrl('');
                // 网页 favicon 不适用于本地路径，切换类型时一并清掉
                setIcon(null);
              }
              setKind(next);
            }}
          >
            <option value="web">网页</option>
            <option value="app">程序</option>
            <option value="folder">文件夹</option>
            <option value="file">文件</option>
          </select>
        </label>

        {kind === 'web' ? (
          <label className="nav-field">
            <span>网址</span>
            <input
              data-testid="nav-link-url"
              value={url}
              maxLength={2000}
              placeholder="https://"
              onChange={(event) => setUrl(event.target.value)}
            />
          </label>
        ) : (
          <label className="nav-field">
            <span>路径</span>
            <div className="nav-path-row">
              <input
                data-testid="nav-link-url"
                value={url}
                maxLength={2000}
                placeholder="C:\\Program Files\\..."
                onChange={(event) => setUrl(event.target.value)}
              />
              <button
                type="button"
                data-testid="nav-pick-path"
                onClick={() => void pickPath()}
              >
                选择…
              </button>
            </div>
          </label>
        )}

        <label className="nav-field">
          <span>描述</span>
          <input
            data-testid="nav-link-description"
            value={description}
            maxLength={200}
            onChange={(event) => setDescription(event.target.value)}
          />
        </label>

        <label className="nav-field">
          <span>分组</span>
          <select
            data-testid="nav-link-group"
            value={groupId ?? ''}
            onChange={(event) => setGroupId(event.target.value || null)}
          >
            <option value="">未分组</option>
            {groups.map((group) => (
              <option key={group.id} value={group.id}>
                {group.name}
              </option>
            ))}
          </select>
        </label>

        {kind === 'web' && (
          <div className="nav-icon-row">
            {icon ? (
              <img className="nav-icon-preview" src={icon} alt="" />
            ) : (
              <span className="nav-icon-preview nav-icon-fallback">
                {(title.trim()[0] ?? '?').toUpperCase()}
              </span>
            )}
            <button
              type="button"
              data-testid="nav-fetch-icon"
              onClick={() => void fetchIcon()}
              disabled={fetching}
            >
              {fetching ? '抓取中…' : '重新抓取图标'}
            </button>
          </div>
        )}

        <div className="nav-icon-pack">
          <div className="nav-icon-pack-head">
            <span>从图标库选择</span>
            <select
              data-testid="nav-icon-pack-source"
              value={packSource}
              onChange={(event) =>
                setPackSource(
                  event.target.value === 'simple' ? 'simple' : 'dashboard',
                )
              }
            >
              <option value="dashboard">Dashboard Icons</option>
              <option value="simple">Simple Icons</option>
            </select>
          </div>
          <div className="nav-icon-pack-search">
            <input
              data-testid="nav-icon-pack-slug"
              value={packSlug}
              placeholder="图标名，如 github"
              maxLength={64}
              onChange={(event) => setPackSlug(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  if (!packBusy) void usePackIcon(packSlug);
                }
              }}
            />
            <button
              type="button"
              data-testid="nav-icon-pack-fetch"
              onClick={() => void usePackIcon(packSlug)}
              disabled={packBusy || !packSlug.trim()}
            >
              获取
            </button>
          </div>
          <div className="nav-icon-pack-grid">
            {QUICK_ICONS.map((name) => (
              <button
                type="button"
                key={name}
                title={name}
                onClick={() => void usePackIcon(name)}
                disabled={packBusy}
              >
                {name}
              </button>
            ))}
          </div>
        </div>

        <footer className="nav-dialog-actions">
          <button onClick={onClose}>取消</button>
          <button
            className="nav-primary"
            data-testid="nav-link-save"
            onClick={() => void save()}
            disabled={saving || !title.trim() || !url.trim()}
          >
            {saving ? '保存中…' : '保存'}
          </button>
        </footer>
      </div>
    </div>
  );
}
