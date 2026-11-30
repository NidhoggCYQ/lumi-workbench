import type Database from 'better-sqlite3';
import { randomUUID } from 'node:crypto';
import { AiProviderId, AiSettings } from '../../../../packages/contracts/src/ai.js';

type Params = Record<string, unknown>;

const EMPTY: AiSettings = { activeProvider: null, providers: {} };

/**
 * Conversation-model settings (no secrets) and AI usage records for the billing page.
 * Called only inside the exclusive DB worker.
 */
export function aiCommands(db: Database.Database) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS ai_settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      json TEXT NOT NULL,
      updatedAt INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS ai_usage (
      id TEXT PRIMARY KEY,
      provider TEXT NOT NULL,
      model TEXT NOT NULL,
      projectId TEXT,
      chatId TEXT,
      inputTokens INTEGER NOT NULL,
      outputTokens INTEGER NOT NULL,
      estimatedCostMicros INTEGER,
      at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS ai_usage_by_time ON ai_usage(at);
  `);

  function getSettings(): AiSettings {
    const row = db.prepare('SELECT json FROM ai_settings WHERE id = 1').get() as { json: string } | undefined;
    return row ? AiSettings.parse(JSON.parse(row.json)) : EMPTY;
  }

  return function execute(method: string, p: Params): unknown {
    switch (method) {
      case 'ai.getSettings':
        return getSettings();

      case 'ai.saveSettings': {
        const settings = AiSettings.parse(p.settings);
        if (settings.activeProvider && !settings.providers[settings.activeProvider]) {
          throw new Error('AI_ACTIVE_PROVIDER_NOT_CONFIGURED');
        }
        db.prepare(
          'INSERT INTO ai_settings (id, json, updatedAt) VALUES (1, ?, ?) ' +
            'ON CONFLICT(id) DO UPDATE SET json = excluded.json, updatedAt = excluded.updatedAt',
        ).run(JSON.stringify(settings), Date.now());
        return settings;
      }

      case 'ai.recordUsage': {
        const provider = AiProviderId.parse(p.provider);
        const inputTokens = Math.max(0, Math.trunc(Number(p.inputTokens) || 0));
        const outputTokens = Math.max(0, Math.trunc(Number(p.outputTokens) || 0));
        const config = getSettings().providers[provider];
        let costMicros: number | null = null;
        if (config?.priceInputPerMillion !== undefined || config?.priceOutputPerMillion !== undefined) {
          // Price is CNY per 1M tokens, so tokens * price = micro-CNY.
          costMicros = Math.round(
            inputTokens * (config.priceInputPerMillion ?? 0) + outputTokens * (config.priceOutputPerMillion ?? 0),
          );
        }
        db.prepare(
          'INSERT INTO ai_usage (id, provider, model, projectId, chatId, inputTokens, outputTokens, estimatedCostMicros, at) ' +
            'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        ).run(
          randomUUID(),
          provider,
          String(p.model).slice(0, 120),
          typeof p.projectId === 'string' ? p.projectId : null,
          typeof p.chatId === 'string' ? p.chatId : null,
          inputTokens,
          outputTokens,
          costMicros,
          Number.isSafeInteger(p.at) ? p.at : Date.now(),
        );
        return { recorded: true };
      }

      case 'ai.usageSummary': {
        const since = Number.isSafeInteger(p.since) ? Number(p.since) : 0;
        const byModel = db
          .prepare(
            'SELECT provider, model, COUNT(*) AS calls, SUM(inputTokens) AS inputTokens, SUM(outputTokens) AS outputTokens, ' +
              'SUM(estimatedCostMicros) AS costMicros, COUNT(estimatedCostMicros) AS pricedCalls ' +
              'FROM ai_usage WHERE at >= ? GROUP BY provider, model ORDER BY inputTokens + outputTokens DESC',
          )
          .all(since) as Record<string, number | string | null>[];
        const recent = db
          .prepare('SELECT * FROM ai_usage WHERE at >= ? ORDER BY at DESC LIMIT 50')
          .all(since) as Record<string, unknown>[];
        return {
          since,
          byModel: byModel.map((row) => ({
            provider: row.provider,
            model: row.model,
            calls: Number(row.calls),
            inputTokens: Number(row.inputTokens ?? 0),
            outputTokens: Number(row.outputTokens ?? 0),
            // null when no price was configured for any call, so a missing price is never shown as 0.
            estimatedCostCny: Number(row.pricedCalls) > 0 ? Number(row.costMicros ?? 0) / 1_000_000 : null,
          })),
          recent: recent.map((row) => ({
            provider: row.provider,
            model: row.model,
            projectId: row.projectId,
            chatId: row.chatId,
            inputTokens: row.inputTokens,
            outputTokens: row.outputTokens,
            estimatedCostCny: row.estimatedCostMicros === null ? null : Number(row.estimatedCostMicros) / 1_000_000,
            at: row.at,
          })),
        };
      }

      default:
        throw new Error('AI_COMMAND_UNKNOWN');
    }
  };
}
