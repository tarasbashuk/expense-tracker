import { beforeEach, expect, test, vi } from 'vitest';
import { selectPgDump } from '../scripts/pg-dump.js';

const mocks = vi.hoisted(() => ({ read: vi.fn(), run: vi.fn() }));

vi.mock('node:child_process', () => ({ execFileSync: mocks.run }));

vi.mock('node:fs', () => ({ readdirSync: mocks.read }));

beforeEach(() => {
  mocks.read.mockReturnValue([]);
  mocks.run.mockReset();
});

test('chooses the newest working Homebrew client over the PATH default', () => {
  mocks.read.mockImplementation((root: string) =>
    root === '/opt/homebrew/opt'
      ? ['postgresql@16', 'libpq', 'postgresql@17', 'other']
      : [],
  );
  mocks.run.mockImplementation((command: string) => {
    if (command.includes('@17')) throw new Error('Unavailable');

    const version =
      command === 'pg_dump'
        ? '14.18'
        : command.includes('libpq')
          ? '16.9'
          : '16.16';

    return 'pg_dump (PostgreSQL) ' + version;
  });

  const selected = selectPgDump();

  expect(selected).toEqual({
    executable: '/opt/homebrew/opt/postgresql@16/bin/pg_dump',
    version: '16.16',
  });
  expect(mocks.run).toHaveBeenCalledTimes(4);

  for (const [, args] of mocks.run.mock.calls) {
    expect(args).toEqual(['--version']);
  }
});

test('uses PATH when no versioned directories exist', () => {
  mocks.run.mockReturnValue('pg_dump (PostgreSQL) 17.2');

  const selected = selectPgDump();

  expect(selected?.executable).toBe('pg_dump');
});

test('returns no SQL client when all probes fail so JSON can continue', () => {
  mocks.run.mockImplementation(() => {
    throw new Error('Not installed');
  });

  const selected = selectPgDump();

  expect(selected).toBeUndefined();
});
