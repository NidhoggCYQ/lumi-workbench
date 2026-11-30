// Native approval requires a separately authorized human validation session.
// Do not reuse a marker file, synthesize clicks, or open a window in background work.
console.error('NATIVE_APPROVAL_PENDING: see docs/evidence/原生确认待验.md; automatic foreground probe is disabled.');
process.exit(2);
