export const NOTIFICATION_BATCH_SIZE = 40;

export function buildOrderedNotificationTargets(params: {
  participantUids: string[];
  senderUid: string;
  mentionedUids?: string[];
}): string[] {
  const mentionedSet = new Set(params.mentionedUids ?? []);
  const seen = new Set<string>();
  const uniqueTargets: string[] = [];

  for (const uid of params.participantUids) {
    if (!uid || uid === params.senderUid || seen.has(uid)) continue;
    seen.add(uid);
    uniqueTargets.push(uid);
  }

  return [
    ...uniqueTargets.filter((uid) => mentionedSet.has(uid)),
    ...uniqueTargets.filter((uid) => !mentionedSet.has(uid)),
  ];
}

export function chunkNotificationTargets(
  orderedTargets: string[],
  batchSize = NOTIFICATION_BATCH_SIZE,
): string[][] {
  const safeBatchSize = Math.max(1, Math.floor(batchSize));
  const batches: string[][] = [];
  for (let offset = 0; offset < orderedTargets.length; offset += safeBatchSize) {
    batches.push(orderedTargets.slice(offset, offset + safeBatchSize));
  }
  return batches;
}
