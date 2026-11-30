export const generationStates = [
  'DRAFT',
  'AWAITING_APPROVAL',
  'QUEUED',
  'PREPARED',
  'SENDING',
  'UNKNOWN',
  'ACCEPTED',
  'RUNNING',
  'SUCCEEDED',
  'FAILED_CONFIRMED',
  'REJECTED_CONFIRMED',
  'CANCELLED_CONFIRMED',
] as const;
export type GenerationState = (typeof generationStates)[number];
export const storageStates = ['NOT_RECEIVED', 'DOWNLOADING', 'STAGED', 'VERIFIED', 'SAVED', 'OFFLINE', 'INTAKE_FAILED'] as const;
export const reviewStates = ['NOT_CHECKED', 'PARTIALLY_CHECKED', 'PASSED', 'REJECTED'] as const;
export const deliveryStates = ['NOT_DELIVERED', 'READY_FOR_REVIEW', 'USER_APPROVED', 'DELIVERED'] as const;
export const controlStates = ['STOPPED', 'RUNNING', 'DRAINING', 'UNREACHABLE', 'HELD'] as const;
export type JobTruth = {
  generation: GenerationState;
  storage: (typeof storageStates)[number];
  review: (typeof reviewStates)[number];
  delivery: (typeof deliveryStates)[number];
};
export function isDelivered(t: JobTruth): boolean {
  return t.generation === 'SUCCEEDED' && t.storage === 'SAVED' && t.review === 'PASSED' && t.delivery === 'DELIVERED';
}
