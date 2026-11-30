import { z } from 'zod';
import { id } from './command.js';
export const Event = z.strictObject({
  protocol: z.literal('LumiDesign/v1'),
  eventId: z.uuid(),
  sequence: z.number().int().positive(),
  projectId: id,
  aggregateId: id,
  aggregateRevision: z.number().int().nonnegative(),
  type: z.enum([
    'batch.created',
    'quote.requested',
    'quote.received',
    'approval.recorded',
    'attempt.prepared',
    'attempt.sending',
    'attempt.unknown',
    'attempt.accepted',
    'attempt.terminal',
    'dispatcher.changed',
    'hold.changed',
  ]),
  payload: z.record(z.string(), z.unknown()),
});
export type Event = z.infer<typeof Event>;
export class EventCursor {
  sequence = 0;
  private seen = new Map<number, string>();
  apply(input: unknown): 'applied' | 'duplicate' {
    const e = Event.parse(input);
    if (e.sequence <= this.sequence) {
      if (this.seen.get(e.sequence) === e.eventId) return 'duplicate';
      throw new Error('EVENT_CONFLICT');
    }
    if (e.sequence !== this.sequence + 1) throw new Error('EVENT_GAP_REQUIRES_SNAPSHOT');
    this.sequence = e.sequence;
    this.seen.set(e.sequence, e.eventId);
    return 'applied';
  }
}
