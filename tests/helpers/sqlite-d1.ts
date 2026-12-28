import { readdirSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { resolve } from 'node:path';
import type { SqlDatabase, SqlStatement } from '@sprezzo/domain';
import type { MediaBucket } from '../../apps/api/src/env.js';

/**
 * Real in-memory SQLite adapter matching Cloudflare D1's prepare/bind/first/all/run API,
 * executing all migrations/*.sql in sorted order.
 */
export function createSqliteD1(): SqlDatabase {
  const sqlite = new DatabaseSync(':memory:');
  const migrationsDir = resolve(process.cwd(), 'migrations');
  const files = readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql'))
    .sort();
  for (const file of files) {
    const sql = readFileSync(resolve(migrationsDir, file), 'utf-8');
    sqlite.exec(sql);
  }

  return {
    prepare(query: string): SqlStatement {
      let bound: unknown[] = [];
      const stmt: SqlStatement = {
        bind(...values: unknown[]) {
          bound = values;
          return stmt;
        },
        async first<T = Record<string, unknown>>(): Promise<T | null> {
          const prepared = sqlite.prepare(query);
          const row = prepared.get(...(bound as never[]));
          return (row as T | undefined) ?? null;
        },
        async all<T = Record<string, unknown>>(): Promise<{ results: T[] }> {
          const prepared = sqlite.prepare(query);
          const rows = prepared.all(...(bound as never[]));
          return { results: rows as T[] };
        },
        async run(): Promise<{ success: boolean; meta?: { changes?: number } }> {
          const prepared = sqlite.prepare(query);
          const result = prepared.run(...(bound as never[])) as { changes?: number | bigint };
          return { success: true, meta: { changes: Number(result?.changes ?? 0) } };
        },
      };
      return stmt;
    },
    async batch(statements: SqlStatement[]): Promise<unknown[]> {
      const results: unknown[] = [];
      sqlite.exec('BEGIN IMMEDIATE');
      try {
        for (const stmt of statements) {
          results.push(await stmt.run());
        }
        sqlite.exec('COMMIT');
        return results;
      } catch (err) {
        sqlite.exec('ROLLBACK');
        throw err;
      }
    },
  };
}

export function createInMemoryR2(): MediaBucket & { store: Map<string, { bytes: Uint8Array; contentType: string }> } {
  const store = new Map<string, { bytes: Uint8Array; contentType: string }>();
  return {
    store,
    async put(key, value, options) {
      let bytes: Uint8Array;
      if (value instanceof Uint8Array) bytes = value;
      else if (value instanceof ArrayBuffer) bytes = new Uint8Array(value);
      else bytes = new TextEncoder().encode(value);
      store.set(key, { bytes, contentType: options?.httpMetadata?.contentType ?? 'application/octet-stream' });
    },
    async get(key) {
      const hit = store.get(key);
      if (!hit) return null;
      return { body: hit.bytes, httpMetadata: { contentType: hit.contentType } };
    },
    async delete(keys) {
      const list = Array.isArray(keys) ? keys : [keys];
      for (const k of list) store.delete(k);
    },
  };
}
