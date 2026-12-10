#!/usr/bin/env node
import { spawn } from 'node:child_process';

const tasks = process.argv.slice(2);
if (tasks.length === 0) {
  console.error('用法: node scripts/run-parallel.mjs <pnpm script> [...更多脚本]');
  process.exit(1);
}

function run(task) {
  return new Promise((resolve) => {
    // 任务名来自 package.json 脚本，拼成整串交给 shell 以避免 Node 的参数转义告警
    const child = spawn(`pnpm run ${task}`, {
      stdio: 'inherit',
      shell: true,
    });
    child.on('error', (error) => {
      console.error(`[parallel] 无法启动 ${task}:`, error);
      resolve({ task, code: 1 });
    });
    child.on('exit', (code, signal) => {
      resolve({ task, code: code ?? (signal ? 1 : 0) });
    });
  });
}

const started = Date.now();
const results = await Promise.all(tasks.map(run));
const failed = results.filter((result) => result.code !== 0);
const seconds = ((Date.now() - started) / 1000).toFixed(1);

if (failed.length > 0) {
  console.error(
    `[parallel] 失败: ${failed.map((item) => item.task).join(', ')}（${seconds}s）`,
  );
  process.exit(1);
}

console.log(`[parallel] ${tasks.length} 个任务完成（${seconds}s）`);
