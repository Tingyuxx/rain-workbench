import { useCallback, useEffect, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { BackupDashboardData } from '@workbench/shared/backup/dashboard';
import { Card, EmptyState, PageHeader, StatusPill } from '../components/ui';
import { formatBytes } from '../lib/update';

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function formatWhen(iso: string): string {
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return iso;
  return date.toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function toMb(bytes: number): number {
  return Math.round((bytes / 1024 / 1024) * 10) / 10;
}

export function BackupOverviewPage() {
  const api = window.workbench?.backup;
  const [data, setData] = useState<BackupDashboardData | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(async (): Promise<void> => {
    if (!api) return;
    try {
      setData(await api.dashboard());
      setError('');
    } catch (cause) {
      setError(message(cause));
    }
  }, [api]);

  useEffect(() => {
    void load();
    if (!api) return undefined;
    return api.onState(() => {
      void load();
    });
  }, [api, load]);

  if (!api) {
    return (
      <div className="page">
        <EmptyState
          title="备份不可用"
          description="当前环境没有备份桥接，无法读取仪表盘。"
        />
      </div>
    );
  }

  const chartData = (data?.days ?? []).map((day) => ({
    date: day.date.slice(5),
    bytes: toMb(day.bytes),
    linked: toMb(day.linkedBytes),
    success: day.success,
    failure: day.failure,
  }));
  const lastSuccess = data
    ? [...data.days].reverse().find((day) => day.success > 0)?.date
    : undefined;
  const freeText =
    data && data.freeBytes !== null ? formatBytes(data.freeBytes) : '未知';
  const growth = data?.growth;
  const growthText =
    growth && growth.perDayBytes > 0
      ? `按最近约 ${growth.sampleDays} 天的日均 ${formatBytes(growth.perDayBytes)}，` +
        (growth.daysUntilFull !== null
          ? `预计约 ${growth.daysUntilFull} 天后写满（当前剩余 ${freeText}）。`
          : '剩余空间未知，暂时无法估算写满时间。')
      : '还没有足够的增长数据，继续备份几天后再来看。';

  return (
    <div className="page backup-dashboard" data-testid="backup-dashboard">
      <PageHeader
        title="备份概览"
        subtitle="备份成功率、体积趋势与恢复健康状况"
      />

      {error && data && <p className="notice error">{error}</p>}

      {!data ? (
        error ? (
          <EmptyState title="读取失败" description={error} />
        ) : (
          <small className="muted">读取中…</small>
        )
      ) : (
        <div className="backup-dash">
          <Card title="总览" testId="backup-dashboard-overview">
            <div className="backup-dash-stats">
              <div className="backup-dash-stat">
                <span className="muted">成功</span>
                <strong data-testid="backup-dashboard-success">
                  {data.totals.success}
                </strong>
              </div>
              <div className="backup-dash-stat">
                <span className="muted">失败</span>
                <strong data-testid="backup-dashboard-failure">
                  {data.totals.failure}
                </strong>
              </div>
              <div className="backup-dash-stat">
                <span className="muted">取消</span>
                <strong>{data.totals.cancelled}</strong>
              </div>
              <div className="backup-dash-stat">
                <span className="muted">最近成功</span>
                <strong>{lastSuccess ?? '—'}</strong>
              </div>
              <div className="backup-dash-stat">
                <span className="muted">剩余空间</span>
                <strong data-testid="backup-dashboard-free">
                  {freeText}
                </strong>
              </div>
            </div>
            <small className="muted" data-testid="backup-dashboard-note">
              历史从本次升级开始累计；更早的失败无法追溯。
            </small>
          </Card>

          <Card title="体积趋势（MB）" testId="backup-dashboard-trend">
            {chartData.length === 0 ? (
              <EmptyState
                title="还没有备份记录"
                description="完成一次备份后，这里会显示体积趋势。"
              />
            ) : (
              <div className="backup-dash-chart">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={chartData}>
                    <CartesianGrid strokeDasharray="3 3" />
                    <XAxis dataKey="date" />
                    <YAxis />
                    <Tooltip
                      formatter={(value) =>
                        `${Number(value).toFixed(1)} MB`
                      }
                    />
                    <Legend />
                    <Area
                      type="monotone"
                      dataKey="bytes"
                      name="逻辑大小"
                      stroke="#0067c0"
                      fill="#0067c0"
                      fillOpacity={0.2}
                    />
                    <Area
                      type="monotone"
                      dataKey="linked"
                      name="硬链接节省"
                      stroke="#107c10"
                      fill="#107c10"
                      fillOpacity={0.12}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            )}
          </Card>

          <Card title="每日成功 / 失败" testId="backup-dashboard-daily">
            {chartData.length === 0 ? (
              <EmptyState
                title="还没有备份记录"
                description="每次备份结果会按天累计在这里。"
              />
            ) : (
              <div className="backup-dash-chart">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartData}>
                    <CartesianGrid strokeDasharray="3 3" />
                    <XAxis dataKey="date" />
                    <YAxis allowDecimals={false} />
                    <Tooltip />
                    <Legend />
                    <Bar dataKey="success" name="成功" stackId="runs" fill="#107c10" />
                    <Bar dataKey="failure" name="失败" stackId="runs" fill="#c62828" />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </Card>

          <Card title="校验与恢复演练" testId="backup-dashboard-verifies">
            <div className="backup-dash-list">
              {data.verifies.length === 0 && data.drills.length === 0 && (
                <small className="muted">还没有校验或演练记录。</small>
              )}
              {data.verifies.map((event) => (
                <div className="backup-dash-row" key={`v-${event.at}`}>
                  <StatusPill tone={event.ok ? 'success' : 'danger'}>
                    校验
                  </StatusPill>
                  <span className="muted">{formatWhen(event.at)}</span>
                  {event.error && <span>{event.error}</span>}
                </div>
              ))}
              {data.drills.map((event) => (
                <div className="backup-dash-row" key={`d-${event.at}`}>
                  <StatusPill tone={event.ok ? 'success' : 'danger'}>
                    演练
                  </StatusPill>
                  <span className="muted">{formatWhen(event.at)}</span>
                  <span className="muted">
                    {event.files} 个文件 · {formatBytes(event.bytes) || '0 KB'}
                  </span>
                  {event.error && <span>{event.error}</span>}
                </div>
              ))}
            </div>
          </Card>

          <Card title="增长与空间预测" testId="backup-dashboard-growth">
            <p data-testid="backup-dashboard-growth-text">{growthText}</p>
          </Card>
        </div>
      )}
    </div>
  );
}
