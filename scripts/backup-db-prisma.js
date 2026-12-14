#!/usr/bin/env node

/**
 * Database Backup Script using Prisma
 * Creates both JSON and SQL backups
 * Usage: node scripts/backup-db-prisma.js [description]
 */

import { selectPgDump } from './pg-dump.js';
import { PrismaClient } from '@prisma/client';
import { execFileSync } from 'node:child_process';
import { readBackupData, validateBackupData } from './backup-data.js';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load environment variables
function loadEnvFile(filePath) {
  if (fs.existsSync(filePath)) {
    const content = fs.readFileSync(filePath, 'utf8');
    content.split('\n').forEach((line) => {
      const match = line.match(/^([^=:#]+)=(.*)$/);

      if (match) {
        const key = match[1].trim();
        const value = match[2].trim().replace(/^["']|["']$/g, '');

        if (!process.env[key]) {
          process.env[key] = value;
        }
      }
    });
  }
}

loadEnvFile(path.join(__dirname, '../.env.local'));
loadEnvFile(path.join(__dirname, '../.env'));

const prisma = new PrismaClient();

// Create backup directory
const backupDir = path.join(__dirname, '../db_backups');

if (!fs.existsSync(backupDir)) {
  fs.mkdirSync(backupDir, { recursive: true });
}

// Generate timestamp
const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, -5);
const description = process.argv[2] || 'backup';
const jsonBackupFile = path.join(
  backupDir,
  `backup_${description}_${timestamp}.json`,
);
const sqlBackupFile = path.join(
  backupDir,
  `backup_${description}_${timestamp}.sql`,
);

console.log(
  `📦 Creating backups: ${path.basename(jsonBackupFile)} and ${path.basename(sqlBackupFile)}`,
);
console.log('This may take a few minutes...\n');

async function createSQLBackup() {
  const DATABASE_URL = process.env.DATABASE_URL;

  if (!DATABASE_URL) {
    console.warn('⚠️  DATABASE_URL not found, skipping SQL backup');

    return false;
  }

  const client = selectPgDump();

  if (!client) {
    console.warn('⚠️  No usable pg_dump found. Continuing with JSON backup.');

    return false;
  }

  try {
    console.log(
      `📄 Creating SQL backup using ${client.executable} (${client.version})...`,
    );
    const output = fs.openSync(sqlBackupFile, 'w', 0o600);

    try {
      execFileSync(
        client.executable,
        [
          '--dbname',
          DATABASE_URL,
          '--no-owner',
          '--no-acl',
          '--clean',
          '--if-exists',
        ],
        { stdio: ['ignore', output, 'pipe'] },
      );
    } finally {
      fs.closeSync(output);
    }

    const stats = fs.statSync(sqlBackupFile);
    const fileSizeMB = (stats.size / (1024 * 1024)).toFixed(2);
    console.log(
      `✅ SQL backup created: ${path.basename(sqlBackupFile)} (${fileSizeMB} MB)`,
    );

    return true;
  } catch {
    console.warn(
      '⚠️  SQL backup failed. Check server compatibility and connectivity.',
    );
    console.warn(
      '   You can restore from JSON backup using: node scripts/restore-db-prisma.js',
    );

    if (fs.existsSync(sqlBackupFile)) {
      fs.unlinkSync(sqlBackupFile);
    }

    return false;
  }
}

async function createJSONBackup() {
  try {
    console.log('📊 Creating JSON backup...');

    const data = validateBackupData(await readBackupData(prisma));
    const backup = {
      version: 2,
      timestamp: new Date().toISOString(),
      description,
      data,
    };

    // Write to file
    fs.writeFileSync(jsonBackupFile, JSON.stringify(backup, null, 2), {
      mode: 0o600,
    });

    // Get file size
    const stats = fs.statSync(jsonBackupFile);
    const fileSizeMB = (stats.size / (1024 * 1024)).toFixed(2);

    console.log(
      `✅ JSON backup created: ${path.basename(jsonBackupFile)} (${fileSizeMB} MB)`,
    );

    for (const [model, rows] of Object.entries(data)) {
      console.log(`   ${model}: ${rows.length}`);
    }

    return true;
  } catch {
    console.error('\n❌ JSON backup failed!');
    console.error(
      'Database backup failed; check connectivity and schema version.',
    );

    if (fs.existsSync(jsonBackupFile)) {
      fs.unlinkSync(jsonBackupFile);
    }

    return false;
  }
}

async function createBackup() {
  try {
    // Create both backups
    const sqlSuccess = await createSQLBackup();
    const jsonSuccess = await createJSONBackup();

    console.log('\n' + '='.repeat(50));

    if (sqlSuccess && jsonSuccess) {
      console.log('✅ Both backups created successfully!');
      console.log(`   SQL: ${path.basename(sqlBackupFile)}`);
      console.log(`   JSON: ${path.basename(jsonBackupFile)}`);
      console.log('\n💡 To restore SQL backup:');
      console.log(`   psql $DATABASE_URL < ${sqlBackupFile}`);
      console.log('\n💡 To restore JSON backup:');
      console.log(`   node scripts/restore-db-prisma.js ${jsonBackupFile}`);
    } else if (jsonSuccess) {
      console.log('✅ JSON backup created successfully!');
      console.log(`   File: ${path.basename(jsonBackupFile)}`);
      console.log('\n💡 To restore:');
      console.log(`   node scripts/restore-db-prisma.js ${jsonBackupFile}`);
    } else {
      console.log('❌ Backup failed!');
      process.exit(1);
    }
  } catch {
    console.error('\n❌ Backup failed!');
    console.error(
      'Database backup failed; check connectivity and schema version.',
    );
    process.exit(1);
  } finally {
    await prisma.$disconnect();
  }
}

createBackup();
