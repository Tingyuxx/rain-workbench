import { useEffect, useRef, useState } from 'react';
import { useModalProps } from '../../shared-ui/src/use-modal';
import { ColumnSelect, CsvPreviewTable } from './CsvTable';
import { ImportTargets } from './ImportTargets';
import { errorMessage } from './money';
import { invoke } from './rpc';
import type {
  AccountView,
  Category,
  CsvPreview,
  ImportResult,
} from './types';

type Encoding = 'utf-8' | 'gbk' | 'utf-16le';
type DateFormat = 'YYYY-MM-DD' | 'YYYY/MM/DD' | 'MM/DD/YYYY' | 'YYYYMMDD';

interface ImportDialogProps {
  accounts: AccountView[];
  categories: Category[];
  onClose: () => void;
  onSaved: () => Promise<void> | void;
}

const MAX_BYTES = 5 * 1024 * 1024;

export function ImportDialog({
  accounts,
  categories,
  onClose,
  onSaved,
}: ImportDialogProps) {
  const modalProps = useModalProps(onClose);
  const activeAccounts = accounts.filter((account) => !account.archived);
  const activeCategories = categories.filter(
    (category) =>
      !category.archived &&
      (category.kind === 'income' || category.kind === 'expense'),
  );
  const expenseCategories = activeCategories.filter(
    (category) => category.kind === 'expense',
  );
  const incomeCategories = activeCategories.filter(
    (category) => category.kind === 'income',
  );

  const [encoding, setEncoding] = useState<Encoding>('utf-8');
  const [buffer, setBuffer] = useState<ArrayBuffer | null>(null);
  const [text, setText] = useState('');
  const [fileName, setFileName] = useState('');
  const [preview, setPreview] = useState<CsvPreview | null>(null);
  const [dateColumn, setDateColumn] = useState(0);
  const [amountColumn, setAmountColumn] = useState(1);
  const [payeeColumn, setPayeeColumn] = useState<number | null>(2);
  const [noteColumn, setNoteColumn] = useState<number | null>(null);
  const [categoryColumn, setCategoryColumn] = useState<number | null>(null);
  const [dateFormat, setDateFormat] = useState<DateFormat>('YYYY-MM-DD');
  const [invertSign, setInvertSign] = useState(false);
  const [directionColumn, setDirectionColumn] = useState<number | null>(null);
  const [directionExpense, setDirectionExpense] = useState('支出');
  const [directionIncome, setDirectionIncome] = useState('收入');
  const [accountId, setAccountId] = useState(activeAccounts[0]?.id ?? '');
  const [expenseCategoryId, setExpenseCategoryId] = useState(
    expenseCategories[0]?.id ?? '',
  );
  const [incomeCategoryId, setIncomeCategoryId] = useState(
    incomeCategories[0]?.id ?? '',
  );
  const [allowDuplicates, setAllowDuplicates] = useState(false);
  const [dryResult, setDryResult] = useState<ImportResult | null>(null);

  // 映射、账号或去重选项变化后，旧的「检查」结果不再可信
  useEffect(() => {
    setDryResult(null);
  }, [
    dateColumn,
    amountColumn,
    payeeColumn,
    noteColumn,
    categoryColumn,
    dateFormat,
    invertSign,
    directionColumn,
    directionExpense,
    directionIncome,
    accountId,
    expenseCategoryId,
    incomeCategoryId,
    allowDuplicates,
  ]);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const decodeSeqRef = useRef(0);

  async function decode(nextEncoding: Encoding, nextBuffer: ArrayBuffer) {
    const seq = ++decodeSeqRef.current;
    const decoded = new TextDecoder(nextEncoding).decode(nextBuffer);
    const nextPreview = await invoke<CsvPreview>('finance.previewCsv', {
      text: decoded,
    });
    // 快速切换编码/文件时只采纳最后一次预览
    if (seq !== decodeSeqRef.current) return;
    setText(decoded);
    setPreview(nextPreview);
    setDateColumn(0);
    setAmountColumn(1);
    setPayeeColumn(nextPreview.headers.length > 2 ? 2 : null);
    setNoteColumn(null);
    setCategoryColumn(null);
    setDryResult(null);
    setResult(null);
  }

  async function onFile(file: File | undefined): Promise<void> {
    if (!file) return;
    setError('');
    if (file.size > MAX_BYTES) {
      setError('CSV 文件过大（上限 5MB）');
      return;
    }
    try {
      const nextBuffer = await file.arrayBuffer();
      setBuffer(nextBuffer);
      setFileName(file.name);
      await decode(encoding, nextBuffer);
    } catch (fileError) {
      setError(errorMessage(fileError));
    }
  }

  async function changeEncoding(next: Encoding): Promise<void> {
    setEncoding(next);
    if (!buffer) return;
    try {
      await decode(next, buffer);
    } catch (encodingError) {
      setError(errorMessage(encodingError));
    }
  }

  function mapping() {
    return {
      dateColumn,
      amountColumn,
      payeeColumn: payeeColumn ?? undefined,
      noteColumn: noteColumn ?? undefined,
      categoryColumn: categoryColumn ?? undefined,
      dateFormat,
      invertSign,
      directionColumn: directionColumn ?? undefined,
      directionExpense,
      directionIncome,
    };
  }

  async function runImport(dryRun: boolean): Promise<void> {
    if (!text) {
      setError('请先选择 CSV 文件');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const next = await invoke<ImportResult>('finance.importCsv', {
        text,
        mapping: mapping(),
        accountId,
        defaultExpenseCategoryId: expenseCategoryId,
        defaultIncomeCategoryId: incomeCategoryId,
        allowDuplicates,
        dryRun,
      });
      if (dryRun) {
        setDryResult(next);
      } else {
        setResult(next);
        setDryResult(null);
        await onSaved();
      }
    } catch (importError) {
      setError(errorMessage(importError));
    } finally {
      setBusy(false);
    }
  }

  async function undo(): Promise<void> {
    if (!result?.batchId) return;
    setBusy(true);
    try {
      const outcome = await invoke<{
        removed: number;
        remaining: number;
      }>('finance.undoImport', { batchId: result.batchId });
      setResult(null);
      if (outcome?.remaining) {
        setError(
          `已撤销 ${outcome.removed} 条，${outcome.remaining} 条已被编辑，需手动处理`,
        );
      }
      await onSaved();
    } catch (undoError) {
      setError(errorMessage(undoError));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="fin-dialog"
      data-testid="finance-import-dialog"
      {...modalProps}
    >
      <div className="fin-dialog-box wide">
        <header className="fin-dialog-head">
          <strong>导入 CSV</strong>
          <button onClick={onClose} aria-label="关闭">×</button>
        </header>
        {error && <p className="fin-error">{error}</p>}

        <div className="import-file">
          <input
            type="file"
            accept=".csv,text/csv"
            data-testid="finance-import-file"
            onChange={(event) => void onFile(event.target.files?.[0])}
          />
          <select
            data-testid="finance-import-encoding"
            value={encoding}
            onChange={(event) =>
              void changeEncoding(event.target.value as Encoding)
            }
          >
            <option value="utf-8">UTF-8</option>
            <option value="gbk">GBK / 中文银行</option>
            <option value="utf-16le">UTF-16LE</option>
          </select>
          {fileName && <small>{fileName}</small>}
        </div>

        {preview && (
          <>
            <CsvPreviewTable preview={preview} />

            <div className="import-mapping">
              <ColumnSelect
                label="日期列"
                headers={preview.headers}
                value={dateColumn}
                onChange={(value) => setDateColumn(value ?? 0)}
                testId="finance-import-date-col"
              />
              <ColumnSelect
                label="金额列"
                headers={preview.headers}
                value={amountColumn}
                onChange={(value) => setAmountColumn(value ?? 1)}
                testId="finance-import-amount-col"
              />
              <ColumnSelect
                label="对方列"
                headers={preview.headers}
                value={payeeColumn}
                onChange={setPayeeColumn}
                optional
                testId="finance-import-payee-col"
              />
              <ColumnSelect
                label="备注列"
                headers={preview.headers}
                value={noteColumn}
                onChange={setNoteColumn}
                optional
                testId="finance-import-note-col"
              />
              <ColumnSelect
                label="分类列"
                headers={preview.headers}
                value={categoryColumn}
                onChange={setCategoryColumn}
                optional
                testId="finance-import-category-col"
              />
              <ColumnSelect
                label="收支方向列"
                headers={preview.headers}
                value={directionColumn}
                onChange={setDirectionColumn}
                optional
                testId="finance-import-direction-col"
              />

              <label className="fin-field">
                <span>日期格式</span>
                <select
                  data-testid="finance-import-date-format"
                  value={dateFormat}
                  onChange={(event) =>
                    setDateFormat(event.target.value as DateFormat)
                  }
                >
                  <option value="YYYY-MM-DD">2026-12-10</option>
                  <option value="YYYY/MM/DD">2026/12/10</option>
                  <option value="MM/DD/YYYY">12/10/2026</option>
                  <option value="YYYYMMDD">20261210</option>
                </select>
              </label>

              {directionColumn !== null && (
                <>
                  <label className="fin-field">
                    <span>支出值</span>
                    <input
                      value={directionExpense}
                      onChange={(event) => setDirectionExpense(event.target.value)}
                    />
                  </label>
                  <label className="fin-field">
                    <span>收入值</span>
                    <input
                      value={directionIncome}
                      onChange={(event) => setDirectionIncome(event.target.value)}
                    />
                  </label>
                </>
              )}

              <label className="fin-field checkbox">
                <input
                  type="checkbox"
                  checked={invertSign}
                  onChange={(event) => setInvertSign(event.target.checked)}
                />
                <span>金额正负反转（负数视为收入）</span>
              </label>
            </div>

            <ImportTargets
              accounts={activeAccounts}
              expenseCategories={expenseCategories}
              incomeCategories={incomeCategories}
              accountId={accountId}
              onAccount={setAccountId}
              expenseCategoryId={expenseCategoryId}
              onExpenseCategory={setExpenseCategoryId}
              incomeCategoryId={incomeCategoryId}
              onIncomeCategory={setIncomeCategoryId}
              allowDuplicates={allowDuplicates}
              onAllowDuplicates={setAllowDuplicates}
            />

            {dryResult && (
              <p className="import-summary">
                预计导入 {dryResult.imported} 条，跳过重复 {dryResult.skipped}{' '}
                条，错误 {dryResult.errorCount} 条
              </p>
            )}
            {result && (
              <div className="import-summary" data-testid="finance-import-result">
                <p>
                  已导入 {result.imported} 条，跳过 {result.skipped} 条，错误{' '}
                  {result.errorCount} 条
                </p>
                {result.errors.length > 0 && (
                  <ul>
                    {result.errors.slice(0, 5).map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                )}
                {result.batchId && (
                  <button
                    className="fin-link"
                    data-testid="finance-import-undo"
                    onClick={() => void undo()}
                    disabled={busy}
                  >
                    撤销本次导入
                  </button>
                )}
              </div>
            )}
            <footer className="fin-dialog-actions">
              <button onClick={onClose}>关闭</button>
              <button
                data-testid="finance-import-check"
                onClick={() => void runImport(true)}
                disabled={busy || !accountId}
              >
                检查
              </button>
              <button
                className="fin-primary"
                data-testid="finance-import-run"
                onClick={() => void runImport(false)}
                disabled={busy || !accountId}
              >
                {busy ? '导入中…' : '导入'}
              </button>
            </footer>
          </>
        )}
      </div>
    </div>
  );
}
