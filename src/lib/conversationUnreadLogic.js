// Unread state belongs to OmniCRM staff, not to Facebook's inbox.
// Reading a conversation in OmniCRM does not mark it read on Facebook,
// so Graph `unread_count` must never overwrite the stored count for an
// existing conversation. Only customer messages newly inserted by a sync
// may increase it, and only when they are newer than what staff had
// already seen (staffReadAt) or newer than every message known before
// the sync started (previousLastMessageAt). The second condition keeps
// a genuinely new message that arrived after the conversation was opened
// but before the sync ran; the first keeps a delayed message that is
// still newer than the staff read mark. Backfilled/old messages satisfy
// neither and never resurrect the unread badge.

function toMs(value) {
  if (value == null) return 0;
  const ms = value instanceof Date ? value.getTime() : new Date(value).getTime();
  return Number.isFinite(ms) ? ms : 0;
}

export function countNewUnreadCustomerMessages({
  staffReadAt,
  previousLastMessageAt,
  insertedCustomerMessageTimes,
} = {}) {
  const staffReadMs = toMs(staffReadAt);
  const previousLastMs = toMs(previousLastMessageAt);
  let count = 0;
  for (const value of insertedCustomerMessageTimes || []) {
    const ms = toMs(value);
    if (!ms) continue;
    if (ms > previousLastMs || (staffReadMs > 0 && ms > staffReadMs)) count += 1;
  }
  return count;
}

export function nextUnreadCount({
  existingUnreadCount,
  staffReadAt,
  previousLastMessageAt,
  insertedCustomerMessageTimes,
} = {}) {
  const existing = Number.isFinite(existingUnreadCount)
    ? Math.max(0, Math.floor(existingUnreadCount))
    : 0;
  return (
    existing +
    countNewUnreadCustomerMessages({
      staffReadAt,
      previousLastMessageAt,
      insertedCustomerMessageTimes,
    })
  );
}
