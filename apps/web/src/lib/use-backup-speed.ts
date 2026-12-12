import { useEffect, useRef, useState } from 'react';
import type { BackupProgress } from '@workbench/shared/backup/backup';

/** 根据进度事件估算平滑复制速度（字节/秒）。 */
export function useBackupSpeed(progress: BackupProgress | null): number {
  const sample = useRef({ bytes: 0, at: 0, speed: 0 });
  const [speed, setSpeed] = useState(0);

  useEffect(() => {
    if (!progress) {
      sample.current = { bytes: 0, at: 0, speed: 0 };
      setSpeed(0);
      return;
    }
    const now = Date.now();
    const previous = sample.current;
    if (previous.at === 0 || progress.bytesDone < previous.bytes) {
      sample.current = { bytes: progress.bytesDone, at: now, speed: 0 };
      setSpeed(0);
      return;
    }
    const elapsed = now - previous.at;
    if (elapsed < 300) return;
    // 硬链接复用批次会让 bytesDone 瞬间跳增，限制异常尖峰
    const instant = Math.min(
      ((progress.bytesDone - previous.bytes) * 1000) / elapsed,
      2 * 1024 ** 3,
    );
    const next =
      previous.speed > 0 ? previous.speed * 0.7 + instant * 0.3 : instant;
    sample.current = { bytes: progress.bytesDone, at: now, speed: next };
    setSpeed(next);
  }, [progress]);

  return speed;
}
