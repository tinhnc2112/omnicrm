// Pure resolution of the Facebook send partial-success contract.
// Server may answer HTTP 207 (still res.ok) with success=true,
// partial=true and failedAttachments / failedAttachmentIndexes
// naming the attachments that did not go through. Older responses
// only carry attachmentResults shorter than the sent list.

export interface PartialSendResponse<TAttachment> {
  success?: boolean;
  partial?: boolean;
  textResult?: { message_id?: string } | null;
  attachmentResults?: unknown[];
  failedAttachments?: TAttachment[];
  failedAttachmentIndexes?: number[];
  message?: unknown;
  data?: unknown;
}

export interface PartialSendResolution<TAttachment> {
  /** Text/attachments only partly delivered; do not mark clean sent. */
  isPartial: boolean;
  /** Attachments known to have failed (empty when unknown). */
  failedAttachments: TAttachment[];
  /** Partial but server did not say which attachments failed. */
  unknownFailed: boolean;
  /** Text was sent but server did not confirm it. */
  textMissing: boolean;
}

export function resolvePartialSend<TAttachment>(opts: {
  status: number;
  data: PartialSendResponse<TAttachment> | null | undefined;
  sentAttachments: TAttachment[];
  /** True when this attempt only retries previously failed files. */
  retryAttachmentsOnly: boolean;
  hasText: boolean;
  hasServerMessage: boolean;
}): PartialSendResolution<TAttachment> {
  const { status, data, sentAttachments } = opts;
  const attachmentResultCount = Array.isArray(data?.attachmentResults)
    ? data.attachmentResults.length
    : null;
  const failedAttachments: TAttachment[] = Array.isArray(data?.failedAttachments)
    ? data.failedAttachments
    : Array.isArray(data?.failedAttachmentIndexes)
      ? data.failedAttachmentIndexes
          .map((i) => sentAttachments[i])
          .filter(Boolean)
      : attachmentResultCount !== null && attachmentResultCount < sentAttachments.length
        ? sentAttachments.slice(attachmentResultCount)
        : [];
  const textMissing =
    !opts.retryAttachmentsOnly &&
    opts.hasText &&
    data?.textResult !== undefined &&
    !data.textResult?.message_id &&
    !opts.hasServerMessage;
  const isPartial =
    status === 207 ||
    data?.partial === true ||
    failedAttachments.length > 0 ||
    textMissing;
  return {
    isPartial,
    failedAttachments,
    unknownFailed: isPartial && failedAttachments.length === 0 && !textMissing,
    textMissing,
  };
}
