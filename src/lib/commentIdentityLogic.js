const PLACEHOLDER_NAMES = new Set([
  "Khách bình luận",
  "Khách Hàng Facebook",
  "Khách Facebook",
  "Người dùng Facebook",
  "Facebook User",
]);

export function isPlaceholderCustomerName(name) {
  const value = String(name || "").trim();
  return !value || PLACEHOLDER_NAMES.has(value) || /^Khách Facebook \(\d+\)$/.test(value);
}

export function isPlaceholderAvatar(url) {
  const value = String(url || "").trim();
  return !value || value.includes("ui-avatars.com") || value.includes("graph.facebook.com");
}

export function normalizeCommentAuthor(raw) {
  if (!raw || typeof raw !== "object") return null;
  const commentId = String(raw.commentId || raw.comment_id || "").trim();
  const authorId = String(raw.authorId || raw.author_id || raw.globalId || "").trim();
  const name = String(raw.name || raw.authorName || "").trim();
  const avatarUrl = String(raw.avatarUrl || raw.avatar_url || raw.picture || "").trim();
  const pageId = String(raw.pageId || "").trim();
  const postId = String(raw.postId || "").trim();
  if (!/^\d+_\d+$/.test(commentId) || !/^\d{5,}$/.test(authorId)) return null;
  if (!name || isPlaceholderCustomerName(name)) return null;
  if (pageId && !/^\d+$/.test(pageId)) return null;
  if (postId && !/^\d+_\d+$/.test(postId)) return null;
  const profileUrl = /^https:\/\/(www\.)?facebook\.com\//.test(String(raw.profileUrl || ""))
    ? String(raw.profileUrl)
    : `https://www.facebook.com/${authorId}`;
  return {
    commentId,
    authorId,
    name: name.slice(0, 200),
    avatarUrl: /^https:\/\//.test(avatarUrl) && !isPlaceholderAvatar(avatarUrl) ? avatarUrl : "",
    profileUrl,
    pageId,
    postId,
  };
}

export function commentAuthorMatchesConversation(author, conversation, message) {
  if (!author || !conversation || !message) return false;
  if (message.id !== author.commentId || message.senderType !== "CUSTOMER") return false;
  if (!String(conversation.id || "").startsWith("fb_comment_")) return false;
  if (author.pageId && conversation.channel?.externalId !== author.pageId) return false;
  if (author.postId && conversation.adOrPostId !== author.postId) return false;
  return true;
}
