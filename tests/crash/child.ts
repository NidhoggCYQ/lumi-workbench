import { Ledger } from '../../services/workflow/src/db/client.js';
import { dispatch, type DispatchInput } from '../../services/workflow/src/dispatch.js';
import { LocalTransport } from '../../packages/providers/src/local-transport.js';
process.on('message', async (m: { workerFile: string; db: string; key: string; origin: string; input: DispatchInput; stopAt: string }) => {
  const ledger = new Ledger(m.workerFile, m.db, m.key);
  try {
    await ledger.call('dispatcher', { running: true });
    const result = await dispatch(ledger, new LocalTransport(m.origin), m.input, async (name) => {
      process.send?.({ checkpoint: name });
      if (name === m.stopAt) await new Promise(() => {});
    });
    process.send?.({ result });
  } catch (error) {
    process.send?.({ error: String(error) });
  } finally {
    await ledger.close();
    process.disconnect?.();
  }
});
