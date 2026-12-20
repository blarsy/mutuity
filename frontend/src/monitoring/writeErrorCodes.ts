// Only static operation names may leave the browser; never derive tags from input.
export const GRAPHQL_WRITE_OPERATIONS = [
  "SetDeliveryPreference", "SendResourceMessageDirect", "SendNeedMessage", "ChatSendClaimMessage",
  "ChatSendClaimConversationMessage", "SendClaimMessage", "ClaimGrant", "AuthChangePassword",
  "RegisterLocalAccountWithPassword", "RegisterLocalAccountWithSocialIdentity", "RequestEmailVerification",
  "ConfirmEmailVerification", "ConfirmAccountEmailChange", "RequestPasswordReset", "ConfirmPasswordResetWithPassword",
  "CreateNeed", "UpdateNeed", "CreateCampaignNeedLink", "SoftDeleteNeed", "ClaimNeed", "SettleNeedClaim",
  "CancelNeedClaim", "DeclineNeedClaim", "PublishResource", "CreateCampaignResourceLink", "SoftDeleteResource",
  "SubmitResourceBid", "RespondToResourceBid", "CancelResourceBid", "UpdateAccountProfile", "DeleteMyAccount",
  "RequestAccountEmailChange", "GiftTokens", "AcceptCampaignResource", "RejectCampaignResource",
  "AddCampaignModerationNote", "UpdateCampaignForModeration", "AcceptCampaignNeed", "RejectCampaignNeed",
  "CreateCampaign", "CreateCampaignLegacy", "ApproveCampaign", "AdminResendMail", "AdminCreateGrant",
  "MarkNeedClaimNotificationRead", "MarkResourceBidNotificationRead", "MarkAccountNotificationRead",
  "MarkAllNotificationsRead", "RequestResourceJoinToCampaign", "RequestNeedJoinToCampaign",
  "ReopenNeedJoinToCampaign", "ReopenResourceJoinToCampaign"
] as const;

export const WRITE_ERROR_CODES = [
  ...GRAPHQL_WRITE_OPERATIONS,
  "image-upload-failed", "chat-image-upload-failed", "need-save-failed", "resource-save-failed",
  "campaign-save-failed", "profile-save-failed", "account-delete-failed", "chat-send-failed",
  "claim-action-failed", "grant-claim-failed", "listing-delete-failed"
] as const;

export type WriteErrorCode = typeof WRITE_ERROR_CODES[number];
const codes = new Set<string>(WRITE_ERROR_CODES);
const graphqlOperations = new Set<string>(GRAPHQL_WRITE_OPERATIONS);

export function isWriteErrorCode(value: unknown): value is WriteErrorCode {
  return typeof value === "string" && codes.has(value);
}

export function isGraphqlWriteOperation(value: string): value is WriteErrorCode {
  return graphqlOperations.has(value);
}