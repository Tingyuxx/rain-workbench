import { useEffect, useRef, useState } from 'react';
import { useModalProps } from '../../shared-ui/src/use-modal';
import { invoke } from './rpc';
import { errorMessage } from './notes-utils';
import type { HistorySnapshot } from './types';

interface HistoryModalProps {
  noteId: string;
  onRestore: (snapshotId: string) => Promise<void>;
  onClose: () => void;
}

export function HistoryModal({
  noteId,
  onRestore,
  onClose,
}: HistoryModalProps) {
  const modalProps = useModalProps(onClose);
  const [snapshots, setSnapshots] = useState<HistorySnapshot[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<string | null>(null);
  const [preview, setPreview] = useState('');
  const [error, setError] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const selectTokenRef = useRef(0);

  useEffect(() => {
    selectTokenRef.current += 1;
    setSelected(null);
    setPreview('');
    setError('');
    setConfirming(false);
  }, [noteId]);

  useEffect(() => {
    let cancelled = false;
    void invoke<{ snapshots: HistorySnapshot[] }>('notes.history', {
      action: 'list',
      id: noteId,
    })
      .then((result) => {
        if (!cancelled) setSnapshots(result?.snapshots ?? []);
      })
      .catch((loadError) => {
        if (!cancelled) setError(errorMessage(loadError));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [noteId]);

  async function select(snapshot: string): Promise<void> {
    const token = ++selectTokenRef.current;
    setSelected(snapshot);
    setConfirming(false);
    setPreview('');
    try {
      const result = await invoke<{ content: string }>('notes.history', {
        action: 'read',
        id: noteId,
        snapshot,
      });
      // 快速点选时只显示最后一次选择
      if (token === selectTokenRef.current) {
        setPreview((result?.content ?? '').slice(0, 800));
      }
    } catch (readError) {
      if (token === selectTokenRef.current) setError(errorMessage(readError));
    }
  }

  async function restore(): Promise<void> {
    if (!selected) return;
    if (!confirming) {
      setConfirming(true);
      return;
    }
    setBusy(true);
    try {
      await onRestore(selected);
      onClose();
    } catch (restoreError) {
      setError(errorMessage(restoreError));
      setBusy(false);
    }
  }

  return (
    <div className="notes-modal" data-testid="notes-history" {...modalProps}>
      <div className="notes-modal-box wide">
        <div className="notes-modal-head">
          <strong>历史快照</strong>
          <button
            data-testid="notes-history-close"
            aria-label="关闭"
            onClick={onClose}
          >
            ×
          </button>
        </div>

        {error && <p className="notes-error">{error}</p>}

        {loading ? (
          <p className="notes-template-empty">正在加载…</p>
        ) : snapshots.length === 0 ? (
          <p className="notes-template-empty">
            还没有快照。保存后每 5 分钟最多生成一份，保留 7 天。
          </p>
        ) : (
          <div className="notes-history-layout">
            <div className="notes-history-list">
              {snapshots.map((snapshot) => (
                <button
                  key={snapshot.id}
                  className={`notes-history-item${
                    selected === snapshot.id ? ' active' : ''
                  }`}
                  data-testid={`notes-history-item-${snapshot.id}`}
                  onClick={() => void select(snapshot.id)}
                >
                  <span>{new Date(snapshot.savedAt).toLocaleString('zh-CN')}</span>
                  <small>{Math.ceil(snapshot.size / 1024)} KB</small>
                </button>
              ))}
            </div>

            <div className="notes-history-preview">
              <pre data-testid="notes-history-preview">
                {preview || '选择左侧快照查看内容'}
              </pre>
              <div className="notes-template-actions">
                {confirming ? (
                  <>
                    <span className="notes-confirm-text">
                      恢复会覆盖当前标题、标签、属性与正文，继续？
                    </span>
                    <button
                      data-testid="notes-history-restore-confirm"
                      disabled={busy}
                      onClick={() => void restore()}
                    >
                      确认恢复
                    </button>
                    <button onClick={() => setConfirming(false)}>取消</button>
                  </>
                ) : (
                  <button
                    data-testid="notes-history-restore"
                    disabled={!selected}
                    onClick={() => void restore()}
                  >
                    恢复此快照
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
