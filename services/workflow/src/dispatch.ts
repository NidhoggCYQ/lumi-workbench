import { Ledger } from './db/client.js';
import { LocalTransport } from '../../../packages/providers/src/local-transport.js';
export type DispatchInput = { batchId: string; attemptId: string; intentId: string; holder: string; epoch: number; now: number };
export async function dispatch(
  ledger: Ledger,
  transport: LocalTransport,
  p: DispatchInput,
  checkpoint: (name: string) => Promise<void> = async () => {},
): Promise<unknown> {
  await checkpoint('before-intent');
  const attempt = await ledger.call('prepare', p);
  await checkpoint('intent-committed');
  if (attempt.state !== 'PREPARED') return attempt;
  await ledger.call('sending', p);
  await checkpoint('sending-committed');
  try {
    const response = await transport.request('POST', '/tasks', { attemptId: p.attemptId, intentId: p.intentId });
    await checkpoint('response-received');
    const body = response.body as Record<string, unknown>;
    if (response.status !== 202 || typeof body.taskId !== 'string') throw new Error('SUBMIT_HTTP_' + response.status);
    const result = await ledger.call('receipt', {
      attemptId: p.attemptId,
      provider: attempt.provider,
      accountScope: attempt.accountScope,
      region: attempt.region,
      providerTaskId: body.taskId,
    });
    await checkpoint('receipt-committed');
    return result;
  } catch (error) {
    return await ledger.call('unknown', {
      attemptId: p.attemptId,
      code: error instanceof Error ? error.message : 'SUBMIT_TRANSPORT_UNKNOWN',
    });
  }
}
