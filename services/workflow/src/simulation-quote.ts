import type { Quote, Review } from '../../../packages/contracts/src/command.js';
import { reviewHash } from '../../../packages/domain/src/hash.js';

export const simulationRoute = {
  provider: 'fake',
  accountScope: 'account-demo',
  quotaPool: 'parent-account-demo',
  region: 'local',
  model: 'fake-video',
};

export function simulationQuote(review: Review, id: string, now: number): Quote {
  if (review.route.provider !== 'fake') throw new Error('SIMULATION_ROUTE_REQUIRED');
  return {
    quoteId: 'q-' + id,
    quoteRequestId: 'qr-' + id,
    reviewHash: reviewHash(review),
    accountScope: review.route.accountScope,
    exactness: 'exact',
    amount: { atoms: '450', scale: 2, currency: 'CNY' },
    pricingVersion: 'LOCAL_FAKE_NO_CHARGE',
    unit: 'per-video',
    expiresAt: now + 3600000,
  };
}
