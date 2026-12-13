import { execFileSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';

function installedClients() {
  const candidates = ['pg_dump'];

  for (const root of [
    '/opt/homebrew/opt',
    '/usr/local/opt',
    '/usr/lib/postgresql',
  ]) {
    let entries;

    try {
      entries = readdirSync(root);
    } catch {
      continue;
    }

    const pattern =
      root === '/usr/lib/postgresql'
        ? /^\d+(?:\.\d+)?$/
        : /^(?:postgresql|libpq)(?:@\d+(?:\.\d+)?)?$/;

    for (const entry of entries) {
      if (pattern.test(entry))
        candidates.push(join(root, entry, 'bin', 'pg_dump'));
    }
  }

  return candidates;
}

export function selectPgDump() {
  let best;

  for (const executable of installedClients()) {
    try {
      const output = execFileSync(executable, ['--version'], {
        encoding: 'utf8',
        timeout: 3000,
        stdio: ['ignore', 'pipe', 'ignore'],
      });
      const version = output.match(
        /^pg_dump \(PostgreSQL\) (\d+(?:\.\d+)*)/,
      )?.[1];

      if (
        version &&
        (!best ||
          version.localeCompare(best.version, 'en', { numeric: true }) > 0)
      ) {
        best = { executable, version };
      }
    } catch {
      // Ignore unavailable clients and broken package symlinks.
    }
  }

  return best;
}
