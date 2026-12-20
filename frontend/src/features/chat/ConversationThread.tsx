import { reportWriteError } from "../../monitoring/writeErrors";
import { useEffect, useRef, useState, useCallback } from "react";
import { useQuery, useMutation } from "@apollo/client/react";
import {
  Alert,
  Box,
  CircularProgress,
  Divider,
  Fab,
  IconButton,
  Stack,
  TextField,
  Tooltip,
  Typography
} from "@mui/material";
import AttachFileIcon from "@mui/icons-material/AttachFile";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import SendIcon from "@mui/icons-material/Send";
import KeyboardDoubleArrowDownIcon from "@mui/icons-material/KeyboardDoubleArrowDown";
import { useTranslation } from "react-i18next";
import { useRouter } from "next/router";

import { useAuth } from "../auth/AuthProvider";
import {
  CLAIM_CONVERSATION_QUERY,
  RESOURCE_CONVERSATION_QUERY,
  SEND_CLAIM_MESSAGE_MUTATION,
  SEND_CLAIM_CONVERSATION_MESSAGE_MUTATION,
  SEND_RESOURCE_MESSAGE_DIRECT_MUTATION,
  SEND_NEED_MESSAGE_MUTATION,
  MARK_RESOURCE_MESSAGES_READ_MUTATION,
  MARK_CLAIM_MESSAGES_READ_MUTATION
} from "./chat.queries";
import { ChatImageUploadDialog } from "./ChatImageUploadDialog";
import { useAccountEventSignal } from "../../services/graphql/accountEvents";
import { getUserFacingGraphQLErrorMessage } from "../../services/graphql/errorMessages";
import { ZoomableImage } from "../../components/ZoomableImage";
import { ListingHeader } from "../ui/ListingHeader";
import { conversationContextUrl } from "./chatRouting";
import { GiftTokensButton } from "../contribution/GiftTokensButton";
import { sendNeedThreadMessage } from "./needThreadMessaging";
import type { SendClaimMessageMutation } from "../../graphql/generated";
import { formatSiteDateTime } from "../shared/publicDateTime";

// ─── Pure helpers ─────────────────────────────────────────────────────────────

/** Returns true when the composer body is non-blank and a send can be attempted. */
export function isComposerBodyReady(body: string): boolean {
  return body.trim().length > 0;
}

/**
 * Parses a newline- or comma-separated image URL string into an ordered list.
 * Returns at most MAX_IMAGE_ATTACHMENTS entries.
 */
export const MAX_IMAGE_ATTACHMENTS = 5;

export function parseImageUrls(input: string): string[] {
  return input
    .split(/[\n,]/g)
    .map(s => s.trim())
    .filter(Boolean)
    .slice(0, MAX_IMAGE_ATTACHMENTS);
}

// ─── Types ───────────────────────────────────────────────────────────────────

type MessageImage = { id: string; imageUrl: string; sortOrder: number };

type Message = {
  id: string;
  conversationId: string;
  senderAccountId: string;
  body: string;
  createdAt: string;
  readAt?: string | null;
  images?: MessageImage[];
};

type ResourceConversationData = {
  resourceConversationById: {
    id: string;
    resourceBidId: string | null;
    resourceId: string;
    ownerAccountId: string;
    bidderAccountId: string;
    createdAt: string;
    resourceByResourceId?: { id: string; title: string; imageUrls?: string[] | null } | null;
    accountByOwnerAccountId?: { id: string; displayName: string | null; externalSubject: string; avatarUrl?: string | null } | null;
    accountByBidderAccountId?: { id: string; displayName: string | null; externalSubject: string; avatarUrl?: string | null } | null;
    resourceMessagesByConversationId: { nodes: (Message & { resourceMessageImagesByMessageId: { nodes: MessageImage[] } })[] };
  } | null;
};
type ClaimConversationData = {
  claimConversationById: {
    id: string;
    needClaimId: string | null;
    needId: string;
    creatorAccountId: string;
    claimerAccountId: string;
    createdAt: string;
    needByNeedId?: { id: string; title: string; imageUrls?: string[] | null } | null;
    accountByCreatorAccountId?: { id: string; displayName: string | null; externalSubject: string; avatarUrl?: string | null } | null;
    accountByClaimerAccountId?: { id: string; displayName: string | null; externalSubject: string; avatarUrl?: string | null } | null;
    claimMessagesByConversationId: { nodes: (Message & { claimMessageImagesByMessageId: { nodes: MessageImage[] } })[] };
  } | null;
};

type SendResourceMessageDirectMutationData = {
  sendResourceMessageDirect: {
    resourceMessage: {
      conversationId: string;
    } | null;
  } | null;
};

type SendNeedMessageMutationData = {
  sendNeedMessage: {
    claimMessage: {
      conversationId: string;
    } | null;
  } | null;
};

type MarkResourceMessagesReadMutationData = {
  markResourceMessagesRead: {
    integer: number | null;
  } | null;
};

type MarkClaimMessagesReadMutationData = {
  markClaimMessagesRead: {
    integer: number | null;
  } | null;
};

// ─── Constants ───────────────────────────────────────────────────────────────

const NEAR_BOTTOM_THRESHOLD_PX = 50;
// ─── Main component ──────────────────────────────────────────────────────────

export function sortMessagesByCreatedAtAsc<T extends { createdAt: string }>(messages: T[]): T[] {
  return [...messages].sort(
    (left, right) => new Date(left.createdAt).getTime() - new Date(right.createdAt).getTime()
  );
}

export function ConversationThread({
  kind,
  conversationId,
  draftThread,
  onConversationCreated,
  onMessagesRead,
  onBack
}: {
  kind: "need" | "resource";
  conversationId: string | null;
  draftThread?: {
    kind: "need" | "resource";
    contextId: string;
    otherAccountId: string | null;
    title: string | null;
    needClaimId?: string | null;
  } | null;
  onConversationCreated?: (kind: "need" | "resource", conversationId: string) => void | Promise<void>;
  onMessagesRead?: () => void;
  onBack?: () => void;
}) {
  const { t, i18n } = useTranslation("chat");
  const router = useRouter();
  const { session } = useAuth();
  const myAccountId = session?.account?.id ?? null;

  const isResource = kind === "resource";
  const isDraftThread = Boolean(draftThread) && !conversationId;

  const { data: resourceData, loading: resourceLoading, error: resourceError, refetch: resourceRefetch } =
    useQuery<ResourceConversationData>(RESOURCE_CONVERSATION_QUERY, {
      fetchPolicy: "cache-and-network",
      nextFetchPolicy: "cache-first",
      variables: { conversationId },
      skip: !isResource || !conversationId
    });

  const { data: claimData, loading: claimLoading, error: claimError, refetch: claimRefetch } =
    useQuery<ClaimConversationData>(CLAIM_CONVERSATION_QUERY, {
      fetchPolicy: "cache-and-network",
      nextFetchPolicy: "cache-first",
      variables: { conversationId },
      skip: isResource || !conversationId
    });

  const [markResourceRead] = useMutation<MarkResourceMessagesReadMutationData>(
    MARK_RESOURCE_MESSAGES_READ_MUTATION
  );
  const [markClaimRead] = useMutation<MarkClaimMessagesReadMutationData>(
    MARK_CLAIM_MESSAGES_READ_MUTATION
  );

  const loading = isDraftThread ? false : (isResource ? resourceLoading : claimLoading);
  const queryError = isDraftThread ? null : (isResource ? resourceError : claimError);
  const errorMessage = getUserFacingGraphQLErrorMessage(queryError);

  // Extract data from whichever conversation type is active
  const resourceConv = resourceData?.resourceConversationById ?? null;
  const claimConv = claimData?.claimConversationById ?? null;

  const messages: Message[] = isResource
    ? sortMessagesByCreatedAtAsc(
        (resourceConv?.resourceMessagesByConversationId.nodes ?? []).map(m => ({
          ...m,
          images: m.resourceMessageImagesByMessageId.nodes
        }))
      )
    : sortMessagesByCreatedAtAsc(
        (claimConv?.claimMessagesByConversationId.nodes ?? []).map(m => ({
          ...m,
          images: m.claimMessageImagesByMessageId.nodes
        }))
      );

  const unreadIncomingCount = messages.filter(
    msg => msg.senderAccountId !== myAccountId && !msg.readAt
  ).length;

  const contextId = isResource
    ? (resourceConv?.resourceId ?? (draftThread?.kind === "resource" ? draftThread.contextId : null) ?? null)
    : (claimConv?.needId ?? (draftThread?.kind === "need" ? draftThread.contextId : null) ?? null);
  const contextTitle = isResource
    ? (resourceConv?.resourceByResourceId?.title ?? draftThread?.title ?? null)
    : claimConv?.needByNeedId?.title ?? draftThread?.title ?? null;

  const otherAccountId: string | null = isResource
    ? myAccountId === resourceConv?.ownerAccountId
      ? (resourceConv?.bidderAccountId ?? null)
      : (resourceConv?.ownerAccountId ?? draftThread?.otherAccountId ?? null)
    : myAccountId === claimConv?.creatorAccountId
      ? (claimConv?.claimerAccountId ?? null)
      : (claimConv?.creatorAccountId ?? draftThread?.otherAccountId ?? null);

  const otherAccount = isResource
    ? (myAccountId === resourceConv?.ownerAccountId
        ? resourceConv?.accountByBidderAccountId
        : resourceConv?.accountByOwnerAccountId)
    : (myAccountId === claimConv?.creatorAccountId
        ? claimConv?.accountByClaimerAccountId
        : claimConv?.accountByCreatorAccountId);

  const otherAccountDisplayName =
    otherAccount?.displayName ?? otherAccount?.externalSubject ?? null;
  const otherAccountAvatarUrl = otherAccount?.avatarUrl ?? null;
  const listingThumbnailUrl = isResource
    ? (resourceConv?.resourceByResourceId?.imageUrls?.[0] ?? null)
    : (claimConv?.needByNeedId?.imageUrls?.[0] ?? null);

  useAccountEventSignal(() => {
    if (isResource) {
      return resourceRefetch();
    }

    return claimRefetch();
  }, Boolean(conversationId) && Boolean(myAccountId));

  // ─── Scroll management ─────────────────────────────────────────────────────

  const scrollRef = useRef<HTMLDivElement>(null);
  const [showScrollDown, setShowScrollDown] = useState(false);
  const isInitialLoad = useRef(true);
  const prevMessageCount = useRef(0);
  // Tracks the pre-render position, since appended messages grow scrollHeight before effects run.
  const wasAtBottom = useRef(true);

  const isNearBottom = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return true;
    return el.scrollHeight - el.scrollTop - el.clientHeight <= NEAR_BOTTOM_THRESHOLD_PX;
  }, []);

  const scrollToBottom = useCallback((smooth = false) => {
    const el = scrollRef.current;
    if (!el) return;
    wasAtBottom.current = true;
    el.scrollTo({ top: el.scrollHeight, behavior: smooth ? "smooth" : "instant" });
  }, []);

  const handleScroll = useCallback(() => {
    const nearBottom = isNearBottom();
    wasAtBottom.current = nearBottom;
    setShowScrollDown(!nearBottom);
  }, [isNearBottom]);

  // Scroll on initial load; conditionally on new messages
  useEffect(() => {
    if (messages.length === 0) return;
    if (isInitialLoad.current) {
      scrollToBottom(false);
      isInitialLoad.current = false;
      prevMessageCount.current = messages.length;
      return;
    }
    if (messages.length > prevMessageCount.current) {
      prevMessageCount.current = messages.length;
      if (wasAtBottom.current) {
        scrollToBottom(true);
      } else {
        setShowScrollDown(true);
      }
    }
  }, [messages.length, scrollToBottom]);

  // Reset on conversation change
  useEffect(() => {
    isInitialLoad.current = true;
    prevMessageCount.current = 0;
    wasAtBottom.current = true;
    setShowScrollDown(false);
  }, [conversationId]);

  // ─── Read receipts ─────────────────────────────────────────────────────────

  useEffect(() => {
    if (!conversationId || isDraftThread || !myAccountId || unreadIncomingCount === 0) return;

    let isActive = true;

    const markAsRead = async () => {
      try {
        let markedCount = 0;

        if (isResource) {
          const result = await markResourceRead({ variables: { input: { pConversationId: conversationId } } });
          markedCount = result.data?.markResourceMessagesRead?.integer ?? 0;
        } else {
          const result = await markClaimRead({ variables: { input: { conversationId } } });
          markedCount = result.data?.markClaimMessagesRead?.integer ?? 0;
        }

        if (isActive && markedCount > 0) {
          onMessagesRead?.();
        }
      } catch {
        // Keep thread usable if read-marking fails transiently.
      }
    };

    void markAsRead();

    return () => {
      isActive = false;
    };
  }, [
    conversationId,
    isResource,
    isDraftThread,
    myAccountId,
    unreadIncomingCount,
    markResourceRead,
    markClaimRead,
    onMessagesRead
  ]);

  // ─── Render ────────────────────────────────────────────────────────────────

  return (
    <Box sx={{ display: "flex", flexDirection: "column", height: "100%" }}>
      {/* Header */}
      {onBack && (
        <Box sx={{ display: { xs: "flex", sm: "none" }, px: 1, pt: 1 }}>
          <Tooltip title={t("thread.back")}>
            <IconButton aria-label={t("thread.back")} onClick={onBack}>
              <ArrowBackIcon />
            </IconButton>
          </Tooltip>
        </Box>
      )}
      <ListingHeader
        creatorName={otherAccountDisplayName ?? "Unknown"}
        creatorImageUrl={otherAccountAvatarUrl}
        locale={i18n?.language ?? "en"}
        expiresLabel={t("thread.listing")}
        noDateLabel={t("common.nolimit")}
        showExpiry={false}
        endAdornment={otherAccountId ? (
          <GiftTokensButton
            key={otherAccountId}
            recipientAccountId={otherAccountId}
            recipientDisplayName={otherAccountDisplayName}
          />
        ) : null}
        listingTitle={contextTitle ?? "Listing"}
        thumbnailUrl={listingThumbnailUrl}
        thumbnailAlt={contextTitle ?? undefined}
        noImageLabel={t("common.noimage")}
        onCreatorClick={() => {
          if (otherAccountId) {
            void router.push(`/accounts/${otherAccountId}`);
          }
        }}
        onListingClick={contextId ? () => {
          void router.push(conversationContextUrl(kind, contextId));
        } : undefined}
      />
      <Divider />

      {/* Message area */}
      <Box
        onScroll={handleScroll}
        ref={scrollRef}
        sx={{ flex: 1, overflowY: "auto", position: "relative", px: 2, py: 1 }}
      >
        {loading && messages.length === 0 && (
          <Box sx={{ display: "flex", justifyContent: "center", pt: 4 }}>
            <CircularProgress size={28} />
          </Box>
        )}

        {errorMessage && (
          <Box sx={{ pt: 2 }}>
            <Alert severity="error">{errorMessage}</Alert>
          </Box>
        )}

        {!loading && !errorMessage && messages.length === 0 && (
          <Box sx={{ pt: 4, textAlign: "center" }}>
            <Typography color="text.secondary" variant="body2">
              {t("thread.empty")}
            </Typography>
          </Box>
        )}

        <Stack spacing={0.5} sx={{ pb: 1 }}>
          {messages.map(msg => (
            <MessageBubble
              isMine={msg.senderAccountId === myAccountId}
              key={msg.id}
              message={msg}
              locale={i18n?.language ?? "en"}
            />
          ))}
        </Stack>
      </Box>

      {/* Jump-to-latest FAB */}
      {showScrollDown && (
        <Box sx={{ bottom: 80, position: "absolute", right: 16, zIndex: 10 }}>
          <Fab
            color="primary"
            onClick={() => scrollToBottom(true)}
            size="small"
          >
            <KeyboardDoubleArrowDownIcon />
          </Fab>
        </Box>
      )}

      <Divider />

      {/* Composer */}
      {(resourceConv || claimConv || isDraftThread) && (
        <MessageComposer
          claimConv={claimConv}
          draftThread={isDraftThread ? draftThread ?? null : null}
          isResource={isResource}
          myAccountId={myAccountId}
          onConversationCreated={onConversationCreated}
          onSent={() => {
            if (isResource) resourceRefetch();
            else claimRefetch();
            // After sending, keep the latest message visible at the bottom.
            setTimeout(() => scrollToBottom(true), 100);
          }}
          resourceConv={resourceConv}
          t={t}
        />
      )}
    </Box>
  );
}

// ─── Message bubble ───────────────────────────────────────────────────────────

function MessageBubble({ message, isMine, locale }: { message: Message; isMine: boolean; locale: string }) {
  const dateStr = formatSiteDateTime(message.createdAt, locale, "time");

  return (
    <Box
      sx={{
        display: "flex",
        justifyContent: isMine ? "flex-end" : "flex-start",
        py: 0.25
      }}
    >
      <Box
        sx={(theme) => ({
          backgroundColor: isMine
            ? theme.palette.primary.main
            : theme.palette.mode === "dark"
              ? theme.palette.grey[800]
              : theme.palette.grey[200],
          borderRadius: 2,
          color: isMine
            ? theme.palette.primary.contrastText
            : theme.palette.text.primary,
          maxWidth: "65%",
          px: 1.5,
          py: 0.75
        })}
      >
        <Typography sx={{ whiteSpace: "pre-wrap", wordBreak: "break-word" }} variant="body2">
          {message.body}
        </Typography>
        {message.images && message.images.length > 0 && (
          <Stack spacing={0.5} sx={{ mt: 0.75 }}>
            {message.images.map(img => (
              <ZoomableImage
                alt=""
                key={img.id}
                src={img.imageUrl}
                sx={{
                  borderRadius: 1,
                  display: "block",
                  height: "auto",
                  maxHeight: 400,
                  maxWidth: "min(100%, 400px)",
                  width: "auto"
                }}
              />
            ))}
          </Stack>
        )}
        <Typography
          sx={{ display: "block", mt: 0.25, opacity: 0.7, textAlign: isMine ? "right" : "left" }}
          variant="caption"
        >
          {dateStr}
        </Typography>
      </Box>
    </Box>
  );
}

// ─── Message composer ─────────────────────────────────────────────────────────

type ResourceConv = ResourceConversationData["resourceConversationById"];
type ClaimConv = ClaimConversationData["claimConversationById"];

function MessageComposer({
  isResource,
  resourceConv,
  claimConv,
  draftThread,
  myAccountId,
  onConversationCreated,
  onSent,
  t
}: {
  isResource: boolean;
  resourceConv: ResourceConv;
  claimConv: ClaimConv;
  draftThread?: { kind: "need" | "resource"; contextId: string; otherAccountId: string | null; needClaimId?: string | null } | null;
  myAccountId: string | null;
  onConversationCreated?: (kind: "need" | "resource", conversationId: string) => void | Promise<void>;
  onSent: () => void;
  t: (key: string, opts?: Record<string, unknown>) => string;
}) {
  const [body, setBody] = useState("");
  const [imageUrls, setImageUrls] = useState<string[]>([]);
  const [showImageDialog, setShowImageDialog] = useState(false);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);

  const [sendResourceMessageDirect] = useMutation<SendResourceMessageDirectMutationData>(SEND_RESOURCE_MESSAGE_DIRECT_MUTATION);
  const [sendNeedMessage] = useMutation<SendNeedMessageMutationData>(SEND_NEED_MESSAGE_MUTATION);
  const [sendClaimMessage] = useMutation<SendClaimMessageMutation>(SEND_CLAIM_MESSAGE_MUTATION);
  const [sendClaimConversationMessage] = useMutation(SEND_CLAIM_CONVERSATION_MESSAGE_MUTATION);

  const tooManyImages = imageUrls.length > MAX_IMAGE_ATTACHMENTS;
  const canSend = isComposerBodyReady(body) && !tooManyImages;

  const handleSend = async () => {
    const trimmed = body.trim();
    if (!trimmed || tooManyImages) return;
    setSending(true);
    setSendError(null);
    try {
      if (isResource && resourceConv) {
        const otherAccountId =
          myAccountId === resourceConv.ownerAccountId
            ? resourceConv.bidderAccountId
            : resourceConv.ownerAccountId;
        await sendResourceMessageDirect({
          variables: {
            input: {
              pResourceId: resourceConv.resourceId,
              pOtherAccountId: otherAccountId,
              pBody: trimmed,
              pImageUrls: imageUrls
            }
          }
        });
      } else if (isResource && draftThread?.kind === "resource" && draftThread.otherAccountId) {
        const result = await sendResourceMessageDirect({
          variables: {
            input: {
              pResourceId: draftThread.contextId,
              pOtherAccountId: draftThread.otherAccountId,
              pBody: trimmed,
              pImageUrls: imageUrls
            }
          }
        });

        const conversationId = result.data?.sendResourceMessageDirect?.resourceMessage?.conversationId;
        if (conversationId && onConversationCreated) {
          await onConversationCreated("resource", conversationId);
        }
      } else if (!isResource && (claimConv || draftThread?.kind === "need")) {
        const conversationId = await sendNeedThreadMessage({
          conversationId: claimConv?.id,
          needClaimId: draftThread?.needClaimId,
          needId: claimConv?.needId ?? draftThread!.contextId,
          body: trimmed,
          imageUrls
        }, {
          conversation: async ({ conversationId, body, imageUrls }) => {
            await sendClaimConversationMessage({
              variables: { input: { pConversationId: conversationId, pBody: body, pImageUrls: imageUrls } }
            });
            return conversationId;
          },
          claim: async ({ needClaimId, body, imageUrls }) => {
            const result = await sendClaimMessage({ variables: { input: { needClaimId, body, imageUrls } } });
            return result.data?.sendClaimMessage?.claimMessage?.conversationId;
          },
          publicNeed: async ({ needId, body, imageUrls }) => {
            const result = await sendNeedMessage({
              variables: { input: { pNeedId: needId, pBody: body, pImageUrls: imageUrls } }
            });
            return result.data?.sendNeedMessage?.claimMessage?.conversationId;
          }
        });
        if (!claimConv && conversationId && onConversationCreated) {
          await onConversationCreated("need", conversationId);
        }
      }
      setBody("");
      setImageUrls([]);
      setSending(false);
      onSent();
    } catch (err: unknown) {
      reportWriteError("chat-send-failed", err);
      setSendError(getUserFacingGraphQLErrorMessage(err as Error) ?? t("thread.sendError"));
      setSending(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      void handleSend();
    }
  };

  return (
    <Box sx={{ p: 1.5 }}>
      {sendError && (
        <Alert onClose={() => setSendError(null)} severity="error" sx={{ mb: 1 }}>
          {sendError}
        </Alert>
      )}
      <Stack direction="row" spacing={1} sx={{ alignItems: "flex-end" }}>
        <TextField
          disabled={sending}
          fullWidth
          maxRows={5}
          multiline
          onChange={e => setBody(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={t("thread.messagePlaceholder")}
          size="small"
          value={body}
        />
        <Tooltip title={t("thread.attachImages")}>
          <IconButton
            color={imageUrls.length > 0 ? "primary" : "default"}
            onClick={() => setShowImageDialog(true)}
            size="small"
          >
            <AttachFileIcon />
          </IconButton>
        </Tooltip>
        <Tooltip title={t("thread.send")}>
          <span>
            <IconButton
              color="primary"
              disabled={sending || !canSend}
              onClick={() => void handleSend()}
              size="small"
            >
              {sending ? <CircularProgress size={20} /> : <SendIcon />}
            </IconButton>
          </span>
        </Tooltip>
      </Stack>
      {imageUrls.length > 0 && (
        <Typography color="text.secondary" sx={{ mt: 1 }} variant="caption">
          {t("thread.imagesAttached", { count: imageUrls.length, max: MAX_IMAGE_ATTACHMENTS })}
        </Typography>
      )}
      <Typography color="text.secondary" sx={{ mt: 0.5 }} variant="caption">
        {t("thread.sendHint")}
      </Typography>

      <ChatImageUploadDialog
        open={showImageDialog}
        onClose={() => setShowImageDialog(false)}
        onImagesAdded={(newUrls) => setImageUrls([...imageUrls, ...newUrls])}
        maxImages={MAX_IMAGE_ATTACHMENTS}
        currentImageUrls={imageUrls}
      />
    </Box>
  );
}
