import { useState, type ChangeEvent } from 'react';
import { invoke } from './rpc';
import type { ImportPreviewV4 } from './v4-types';
import { errorMessage } from './utils';

interface DataViewProps {
  onImported: () => Promise<void>;
}

export function DataView({ onImported }: DataViewProps) {
  const [jsonText, setJsonText] = useState('');
  const [csvText, setCsvText] = useState('');
  const [importText, setImportText] = useState('');
  const [payload, setPayload] = useState<unknown>(null);
  const [preview, setPreview] = useState<ImportPreviewV4 | null>(null);
  const [confirmReplace, setConfirmReplace] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');

  async function exportJson(): Promise<void> {
    setError('');
    try {
      const bundle = await invoke<unknown>('habits.exportJson');
      setJsonText(JSON.stringify(bundle, null, 2));
      setCsvText('');
      setStatus('已生成完整 JSON，可复制保存为备份');
    } catch (exportError) {
      setError(errorMessage(exportError));
    }
  }

  async function exportCsv(): Promise<void> {
    setError('');
    try {
      const result = await invoke<{ csv: string }>('habits.exportCsv');
      setCsvText(result.csv);
      setJsonText('');
      setStatus('已生成 CSV 记录');
    } catch (exportError) {
      setError(errorMessage(exportError));
    }
  }

  async function copy(text: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(text);
      setStatus('已复制到剪贴板');
    } catch {
      setStatus('复制失败，请点击文本框后全选复制');
    }
  }

  async function readFile(event: ChangeEvent<HTMLInputElement>): Promise<void> {
    const file = event.target.files?.[0];
    if (!file) return;
    setError('');
    try {
      setImportText(await file.text());
      setPreview(null);
      setPayload(null);
      setConfirmReplace(false);
      setStatus(`已读取 ${file.name}`);
    } catch (readError) {
      setError(errorMessage(readError));
    } finally {
      event.target.value = '';
    }
  }

  function parseInput(): unknown {
    try {
      return JSON.parse(importText);
    } catch {
      setError('JSON 解析失败，请检查内容是否完整');
      return undefined;
    }
  }

  async function runPreview(): Promise<void> {
    const parsed = parseInput();
    if (parsed === undefined) return;
    setBusy(true);
    setError('');
    setStatus('');
    try {
      const result = await invoke<ImportPreviewV4>('habits.importPreview', {
        payload: parsed,
      });
      setPayload(parsed);
      setPreview(result);
      setConfirmReplace(false);
    } catch (previewError) {
      setError(errorMessage(previewError));
      setPayload(null);
      setPreview(null);
    } finally {
      setBusy(false);
    }
  }

  async function apply(mode: 'merge' | 'replace'): Promise<void> {
    if (!payload) return;
    setBusy(true);
    setError('');
    try {
      await invoke('habits.importApply', { payload, mode });
      await onImported();
      setStatus(mode === 'replace' ? '已用导入数据替换全部内容' : '已合并导入数据');
      setPreview(null);
      setPayload(null);
      setConfirmReplace(false);
    } catch (applyError) {
      setError(errorMessage(applyError));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="hv-data" data-testid="habits-data">
      {error && <p className="hv-error">{error}</p>}
      {status && (
        <p className="hv-data-status" data-testid="habits-data-status">
          {status}
        </p>
      )}

      <section className="hv-data-section">
        <h3>导出与备份</h3>
        <p className="hv-data-hint">
          JSON 包含全部习惯、记录和分组，可用于备份或换机；CSV
          适合用表格软件查看。
        </p>
        <div className="hv-data-actions">
          <button data-testid="habits-export-json" onClick={() => void exportJson()}>
            生成 JSON
          </button>
          <button data-testid="habits-export-csv" onClick={() => void exportCsv()}>
            生成 CSV
          </button>
        </div>

        {jsonText && (
          <>
            <div className="hv-data-actions">
              <button onClick={() => void copy(jsonText)}>复制 JSON</button>
              <small>{jsonText.length} 字符</small>
            </div>
            <textarea
              readOnly
              className="hv-data-text"
              data-testid="habits-export-json-text"
              value={jsonText}
              onFocus={(event) => event.currentTarget.select()}
            />
          </>
        )}
        {csvText && (
          <>
            <div className="hv-data-actions">
              <button onClick={() => void copy(csvText)}>复制 CSV</button>
              <small>{csvText.trim().split('\n').length - 1} 行记录</small>
            </div>
            <textarea
              readOnly
              className="hv-data-text"
              data-testid="habits-export-csv-text"
              value={csvText}
              onFocus={(event) => event.currentTarget.select()}
            />
          </>
        )}
      </section>

      <section className="hv-data-section">
        <h3>导入</h3>
        <p className="hv-data-hint">
          选择导出的 JSON 文件，或直接粘贴内容。合并会覆盖同
          id 的习惯、同日期记录与全局设置；替换会清空本地数据。
        </p>
        <input
          type="file"
          accept=".json,application/json"
          data-testid="habits-import-file"
          onChange={(event) => void readFile(event)}
        />
        <textarea
          className="hv-data-text"
          data-testid="habits-import-text"
          placeholder="在此粘贴 JSON"
          value={importText}
          onChange={(event) => {
            setImportText(event.target.value);
            setPreview(null);
            setPayload(null);
            setConfirmReplace(false);
          }}
        />
        <div className="hv-data-actions">
          <button
            data-testid="habits-import-preview"
            disabled={busy || !importText.trim()}
            onClick={() => void runPreview()}
          >
            预览导入
          </button>
        </div>

        {preview && (
          <div
            className="hv-import-preview"
            data-testid="habits-import-preview-result"
          >
            <p>
              新习惯 {preview.habitsNew} · 更新习惯 {preview.habitsUpdated} ·
              新记录 {preview.logsNew} · 更新记录 {preview.logsUpdated} · 新快捷{' '}
              {preview.quickNew} · 新分组 {preview.groupsNew} · 冲突{' '}
              {preview.conflicts}
            </p>
            <div className="hv-data-actions">
              <button
                className="hv-primary"
                data-testid="habits-import-merge"
                disabled={busy}
                onClick={() => void apply('merge')}
              >
                合并导入
              </button>
              {confirmReplace ? (
                <button
                  className="hv-danger"
                  data-testid="habits-import-replace-confirm"
                  disabled={busy}
                  onClick={() => void apply('replace')}
                >
                  确认替换
                </button>
              ) : (
                <button
                  data-testid="habits-import-replace"
                  disabled={busy}
                  onClick={() => setConfirmReplace(true)}
                >
                  替换全部
                </button>
              )}
            </div>
          </div>
        )}
      </section>

      <section className="hv-data-section">
        <h3>数据安全</h3>
        <ul className="hv-data-tips">
          <li>旧版本升级时会先生成 data.v3.backup.*.json 备份，再迁移。</li>
          <li>导入前建议先导出一份 JSON 作为备份。</li>
          <li>打卡数据只保存在本机，不会上传。</li>
        </ul>
      </section>
    </div>
  );
}
