import { EventEmitter } from 'node:events';
import { describe, expect, it, vi } from 'vitest';
import { runInstaller } from '../../apps/desktop/src/main/update/update-installer';

function fakeSpawn(outcome: 'spawn' | 'error') {
  const calls: Array<{ file: string; args: string[] }> = [];
  const spawn = ((file: string, args: string[]) => {
    calls.push({ file, args });
    const child = new EventEmitter() as EventEmitter & { unref: () => void };
    child.unref = () => {};
    queueMicrotask(() => {
      child.emit(outcome, outcome === 'error' ? new Error('EACCES') : undefined);
    });
    return child;
  }) as unknown as Parameters<typeof runInstaller>[1]['spawn'];

  return { spawn, calls };
}

function tick(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

describe('runInstaller', () => {
  it('runs the installer with --updated and quits the app', async () => {
    const { spawn, calls } = fakeSpawn('spawn');
    const quit = vi.fn();

    runInstaller('C:/updates/Setup.exe', {
      app: { quit },
      shell: { openPath: vi.fn() },
      spawn,
    });
    await tick();

    expect(calls).toEqual([{ file: 'C:/updates/Setup.exe', args: ['--updated'] }]);
    expect(quit).toHaveBeenCalledTimes(1);
  });

  it('falls back to opening the installer when spawn fails', async () => {
    const { spawn } = fakeSpawn('error');
    const quit = vi.fn();
    const openPath = vi.fn().mockResolvedValue('');

    runInstaller('C:/updates/Setup.exe', {
      app: { quit },
      shell: { openPath },
      spawn,
      logger: { warn: vi.fn() },
    });
    await tick();

    expect(openPath).toHaveBeenCalledWith('C:/updates/Setup.exe');
    expect(quit).not.toHaveBeenCalled();
  });

  it('does not quit when installing on app quit', async () => {
    const { spawn } = fakeSpawn('spawn');
    const quit = vi.fn();

    runInstaller(
      'C:/updates/Setup.exe',
      { app: { quit }, shell: { openPath: vi.fn() }, spawn },
      { quit: false },
    );
    await tick();

    expect(quit).not.toHaveBeenCalled();
  });
});
