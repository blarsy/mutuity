import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Dimensions, Linking, Pressable, StatusBar, StyleSheet, View } from "react-native";
import { NavigationContainer, DefaultTheme, useNavigationContainerRef } from "@react-navigation/native";
import { createBottomTabNavigator } from "@react-navigation/bottom-tabs";
import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import { Appbar, Divider, Menu, Portal, Snackbar, Text } from "react-native-paper";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { useTranslation } from "react-i18next";

import { AuthProvider, useAuth } from "../services/auth/AuthProvider";
import { registerMonitoringNavigation } from "../services/monitoring/sentry";
import { useCurrentAccount } from "../services/auth/useCurrentAccount";
import { AppCard, PrimaryButton, ScreenContainer } from "../components/primitives";
import { EdgeSwipeBack } from "../components/primitives/EdgeSwipeBack";
import { AccountAvatar } from "../components/AccountAvatar";
import { TokenBalanceInfo } from "../components/contribution/TokenBalanceInfo";
import { authenticateWithPassword, registerWithPassword, requestPasswordReset } from "../services/graphql/auth";
import { openSocialAuthStart, parseSocialCallbackPayloadFromUrl } from "../services/socialAuth/callback";
import { confirmPendingSocialLink } from "../services/socialAuth/confirmLink";
import { completeMobileSocialRegistration } from "../services/socialAuth/completeRegistration";
import type { SocialAuthNotice } from "../screens/auth/LoginScreen";
import { EditResourceScreen } from "../screens/resources/EditResourceScreen";
import { MyResourcesScreen } from "../screens/resources/MyResourcesScreen";
import { ResourceDetailScreen } from "../screens/resources/ResourceDetailScreen";
import { EditNeedScreen } from "../screens/needs/EditNeedScreen";
import { MyNeedsScreen } from "../screens/needs/MyNeedsScreen";
import { NeedDetailScreen } from "../screens/needs/NeedDetailScreen";
import { CampaignPublicInfoScreen } from "../screens/campaigns/CampaignPublicInfoScreen";
import type { CampaignItem } from "../services/graphql/campaigns";
import { ReceivedBidsScreen } from "../screens/bids/ReceivedBidsScreen";
import { SentBidsScreen } from "../screens/bids/SentBidsScreen";
import { MyClaimsScreen } from "../screens/claims/MyClaimsScreen";
import { ChatListScreen } from "../screens/chat/ChatListScreen";
import type { ChatConversationItem } from "../screens/chat/ChatListScreen";
import { ChatDetailScreen } from "../screens/chat/ChatDetailScreen";
import { AccountPublicProfileNavigator } from "./AccountPublicProfileNavigator";
import { NotificationsScreen as MobileNotificationsScreen } from "../screens/notifications/NotificationsScreen";
import type { NotificationFeedItem } from "../screens/notifications/NotificationsScreen";
import { notificationDestinationForEvent } from "../services/notifications/notificationRouting";
import { MyProfileScreen } from "../screens/profile/MyProfileScreen";
import { MyPreferencesScreen } from "../screens/profile/MyPreferencesScreen";
import { MyEconomicsScreen } from "../screens/economics/MyEconomicsScreen";
import { MyHubDashboardScreen, type MyHubSection } from "../screens/hub/MyHubDashboardScreen";
import { SupportScreen } from "../screens/profile/SupportScreen";
import { UpdateRequiredScreen } from "../screens/system/UpdateRequiredScreen";
import { LoginScreen } from "../screens/auth/LoginScreen";
import { RegisterScreen } from "../screens/auth/RegisterScreen";
import { ForgotPasswordScreen } from "../screens/auth/ForgotPasswordScreen";
import type { SocialProvider } from "../screens/auth/SocialAuthButtons";
import type { MyResourceItem } from "../services/graphql/resources";
import type { NeedItem } from "../services/graphql/needs";
import { fetchResourceForEdit } from "../services/graphql/resources";
import { fetchNeedForEdit } from "../services/graphql/needs";
import { getAppVersionStatus, MINIMUM_SUPPORTED_APP_VERSION } from "../services/app/version";
import {
  fetchAppVersionFloor,
  getCurrentAppVersion,
  minimumVersionForPlatform
} from "../services/app/versionGate";
import { fetchAppVersionPolicyViaGraphql } from "../services/graphql/appVersionPolicy";
import {
  fetchChatConversations,
  fetchUnreadChatConversationCount
} from "../services/graphql/chat";
import type { ChatConversationKind } from "../services/graphql/chat";
import { openBidChat, openClaimChat, sendWorkspaceFirstMessage, type WorkspaceConversation } from "../services/graphql/workspaceChat";
import { AccountEventSubscriptionProvider, subscribeToAccountEvents } from "../services/realtime/accountEvents";
import { useUnreadNotificationsCount } from "../services/realtime/useUnreadNotificationsCount";
import { TokenBalanceProvider, useTokenBalance } from "../services/realtime/useTokenBalance";
import { designTokens } from "../theme/tokens";
import { appFontFamilies } from "../theme/fonts";
import { US2ExploreScreen } from "./US2Navigator";
import { US3Navigator } from "./US3Navigator";
import { parsePublicLinkDestination, type PublicLinkDestination } from "../services/deepLinks/publicLinks";
import {
  TopelaBellIcon,
  TopelaChatIcon,
  TopelaModifyIcon,
  TopelaSearchIcon
} from "../components/icons/TopelaBottomTabIcons";

const navigationTheme = {
  ...(DefaultTheme ?? {}),
  colors: {
    ...DefaultTheme?.colors,
    background: "#ffffff"
  }
};

type MainRouteName = "Explore" | "MyHub" | "Campaigns" | "Chat" | "Notifications";
type MainTabParamList = Record<MainRouteName, undefined>;
type AuthEntryScreen = "login" | "register" | "forgotPassword";

interface SocialRegistrationContext {
  provider?: SocialProvider | undefined;
  providerSubject?: string | undefined;
  providerEmail?: string | undefined;
  providerEmailVerified?: boolean | undefined;
  pendingRegistrationToken?: string | undefined;
  initialName?: string | undefined;
  initialEmail?: string | undefined;
}

interface AuthEntryState {
  screen: AuthEntryScreen;
  returnTo: MainRouteName;
  resetEmail?: string;
  socialAuthNotice?: SocialAuthNotice;
  pendingLinkToken?: string;
  socialRegistrationContext?: SocialRegistrationContext;
}

interface RestrictedTabPlaceholderScreenProps {
  tabLabel: string;
  onSignIn: () => void;
  onCreateAccount: () => void;
}

interface MainTabScreenProps {
  authenticated: boolean;
  onRequestAuth: (screen: AuthEntryScreen, routeName: MainRouteName) => void;
}

interface ActiveChatConversation {
  id: string;
  kind: ChatConversationKind;
}

interface ChatScreenProps extends MainTabScreenProps {
  activeConversation: ActiveChatConversation | null;
  conversations: ChatConversationItem[];
  onOpenConversation: (conversation: ActiveChatConversation) => void;
  onCloseConversation: () => void;
  onDisplayedConversationChange: (conversationId: string | null) => void;
  onMessagesRead: () => void;
}

interface PendingMyHubSection {
  section: MyHubSection;
  needId?: string;
  editListing?: { kind: "need" | "resource"; id: string };
}

interface MyHubScreenProps extends MainTabScreenProps {
  pendingSection?: PendingMyHubSection | null;
  onConsumePendingSection?: () => void;
  onOpenCampaigns?: () => void;
}

interface AuthScreenShellProps {
  activeScreen: AuthEntryScreen;
  resetEmail: string;
  socialAuthNotice?: SocialAuthNotice | undefined;
  socialRegistrationContext?: SocialRegistrationContext | undefined;
  onCompleteLogin: (credentials: { email: string; password: string }) => Promise<void> | void;
  onSocialSignIn?: ((provider: SocialProvider) => Promise<void> | void) | undefined;
  onCompleteRegister: (account: { fullName: string; email: string; password: string; confirmPassword: string }, socialContext?: SocialRegistrationContext | undefined) => Promise<void> | void;
  onSwitchToSignIn: () => void;
  onSwitchToRegister: () => void;
  onSwitchToForgotPassword: (email: string) => void;
  onDismiss: () => void;
}

const Tab = createBottomTabNavigator<MainTabParamList>();
const safeSocialDestinationMap = {
  Explore: "/explore",
  MyHub: "/my-hub",
  Campaigns: "/campaigns",
  Chat: "/chat",
  Notifications: "/notifications"
} as const;
const isCompactTabLayout = Dimensions.get("window").width < 400;
const tabBarIconSize = 26;
const standardAppBarTitleFontSize = 36;
const appBarTitleFontSize = isCompactTabLayout ? 30 : standardAppBarTitleFontSize;

function LoadingScreen(): React.JSX.Element {
  const { t } = useTranslation(["common", "us1"]);

  return (
    <View accessibilityRole="progressbar" style={styles.loadingContainer}>
      <Text>{t("loading", { ns: "common" })}</Text>
    </View>
  );
}


function RestrictedTabPlaceholderScreen({ tabLabel, onSignIn, onCreateAccount }: RestrictedTabPlaceholderScreenProps): React.JSX.Element {
  const { t } = useTranslation(["common", "us1"]);

  return (
    <ScreenContainer>
      <AppCard accessibilityLabel={t("restrictedSurfaceTitle", { ns: "us1" })}>
        <Text accessibilityRole="header" variant="headlineSmall">
          {tabLabel}
        </Text>
        <Text variant="bodyMedium">{t("restrictedSurfaceTitle", { ns: "us1" })}</Text>
        </AppCard>
      <PrimaryButton label={t("signIn", { ns: "us1" })} onPress={onSignIn} />
      <PrimaryButton label={t("createAccount", { ns: "us1" })} onPress={onCreateAccount} />
    </ScreenContainer>
  );
}

function AuthScreenShell({
  activeScreen,
  resetEmail,
  socialAuthNotice,
  socialRegistrationContext,
  onCompleteLogin,
  onSocialSignIn,
  onCompleteRegister,
  onSwitchToSignIn,
  onSwitchToRegister,
  onSwitchToForgotPassword,
  onDismiss
}: AuthScreenShellProps): React.JSX.Element {
  if (activeScreen === "register") {
    return (
      <EdgeSwipeBack onBack={onSwitchToSignIn}>
      <RegisterScreen
        initialValues={{ fullName: socialRegistrationContext?.initialName ?? "", email: socialRegistrationContext?.initialEmail ?? "" }}
        {...(socialRegistrationContext ? { socialContext: socialRegistrationContext } : {})}
        onSubmit={async (value, context) => {
          await onCompleteRegister(value, context);
        }}
        onSwitchToSignIn={onSwitchToSignIn}
        onDismiss={onDismiss}
      />
      </EdgeSwipeBack>
    );
  }

  if (activeScreen === "forgotPassword") {
    return (
      <EdgeSwipeBack onBack={onSwitchToSignIn}>
      <ForgotPasswordScreen
        initialEmail={resetEmail}
        onSubmit={async ({ email }) => {
          await requestPasswordReset(email);
        }}
        onSwitchToSignIn={onSwitchToSignIn}
        onDismiss={onDismiss}
      />
      </EdgeSwipeBack>
    );
  }

  return (
    <LoginScreen
      initialEmail={resetEmail}
      socialAuthNotice={socialAuthNotice}
      onSubmit={async (value) => {
        await onCompleteLogin(value);
      }}
      onSocialSignIn={onSocialSignIn}
      onSwitchToRegister={onSwitchToRegister}
      onSwitchToForgotPassword={onSwitchToForgotPassword}
      onDismiss={onDismiss}
    />
  );
}

export function MyHubScreen({ authenticated, onRequestAuth, pendingSection, onConsumePendingSection, onOpenCampaigns }: MyHubScreenProps): React.JSX.Element {
  const { t } = useTranslation(["common", "us1"]);
  const { accountId } = useCurrentAccount();
  const { signOut } = useAuth();
  const [editingResource, setEditingResource] = useState<MyResourceItem | null>(null);
  const [editingNeed, setEditingNeed] = useState<NeedItem | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [isCreatingNeed, setIsCreatingNeed] = useState(false);
  const [pendingResourceCampaignId, setPendingResourceCampaignId] = useState<string | null>(null);
  const [pendingNeedCampaignId, setPendingNeedCampaignId] = useState<string | null>(null);
  const [openedCampaignId, setOpenedCampaignId] = useState<string | null>(null);
  const [refreshToken, setRefreshToken] = useState(0);
  const [needsRefreshToken, setNeedsRefreshToken] = useState(0);
  const [activeSection, setActiveSection] = useState<MyHubSection | null>(null);
  const [openedBidResourceId, setOpenedBidResourceId] = useState<string | null>(null);
  const [openedBidAccountId, setOpenedBidAccountId] = useState<string | null>(null);
  const [openedWorkspaceConversation, setOpenedWorkspaceConversation] = useState<WorkspaceConversation | null>(null);
  const [openedClaimNeedId, setOpenedClaimNeedId] = useState<string | null>(null);
  const [openedClaimAccountId, setOpenedClaimAccountId] = useState<string | null>(null);
  const [notificationEditorLoading, setNotificationEditorLoading] = useState(false);
  const [notificationEditorError, setNotificationEditorError] = useState(false);
  const backToHub = (): void => setActiveSection(null);

  useEffect(() => {
    let cancelled = false;
    if (pendingSection) {
      setActiveSection(pendingSection.section);
      setIsCreating(false);
      setEditingResource(null);
      setIsCreatingNeed(false);
      setEditingNeed(null);
      setPendingResourceCampaignId(null);
      setPendingNeedCampaignId(null);
      setOpenedCampaignId(null);
      setOpenedBidResourceId(null);
      setOpenedBidAccountId(null);
      setOpenedWorkspaceConversation(null);
      setOpenedClaimAccountId(null);
      setOpenedClaimNeedId(pendingSection.needId ?? null);
      setNotificationEditorError(false);
      const target = pendingSection.editListing;
      if (target && accountId && authenticated) {
        setNotificationEditorLoading(true);
        // Fetch the owner's editor model, not the public detail model. Never open
        // another account's listing from a stale or malformed notification.
        const request = target.kind === "need"
          ? fetchNeedForEdit(target.id, accountId).then(item => {
              if (!cancelled) {
                if (!item) throw new Error("Listing unavailable");
                setEditingNeed(item);
              }
            })
          : fetchResourceForEdit(target.id, accountId).then(item => {
              if (!cancelled) {
                if (!item) throw new Error("Listing unavailable");
                setEditingResource(item);
              }
            });
        void request.catch(() => {
          if (!cancelled) setNotificationEditorError(true);
        }).finally(() => {
          if (!cancelled) {
            setNotificationEditorLoading(false);
            onConsumePendingSection?.();
          }
        });
      } else {
        setNotificationEditorLoading(false);
        onConsumePendingSection?.();
      }
    }
    return () => { cancelled = true; };
  }, [pendingSection, onConsumePendingSection, accountId, authenticated]);

  const canAccessMyHub = authenticated && Boolean(accountId);

  const renderActiveSurface = (): React.JSX.Element => {
    if (!accountId) {
      return <LoadingScreen />;
    }

    if (activeSection === null) {
      return <MyHubDashboardScreen onOpenSection={setActiveSection} />;
    }

    if (activeSection === "myResources") {
      return (
        <MyResourcesScreen
          creatorAccountId={accountId}
          refreshToken={refreshToken}
          onBackToHub={backToHub}
          onAddResource={() => {
            setIsCreating(true);
            setEditingResource(null);
          }}
          onEditResource={(resource) => {
            setIsCreating(false);
            setEditingResource(resource);
          }}
        />
      );
    }

    if (activeSection === "receivedBids") {
      return (
        <ReceivedBidsScreen
          onBackToHub={backToHub}
          onOpenResource={(resourceId) => {
            setOpenedBidResourceId(resourceId);
          }}
          onOpenCounterparty={(counterpartyAccountId) => {
            setOpenedBidAccountId(counterpartyAccountId);
          }}
          onOpenChat={async (bid) => {
            setOpenedWorkspaceConversation(await openBidChat(bid, accountId));
          }}
        />
      );
    }

    if (activeSection === "sentBids") {
      return (
        <SentBidsScreen
          onBackToHub={backToHub}
          onOpenResource={(resourceId) => {
            setOpenedBidResourceId(resourceId);
          }}
          onOpenCounterparty={(counterpartyAccountId) => {
            setOpenedBidAccountId(counterpartyAccountId);
          }}
          onOpenChat={async (bid) => {
            setOpenedWorkspaceConversation(await openBidChat(bid, accountId));
          }}
        />
      );
    }

    if (activeSection === "myNeeds") {
      return (
        <MyNeedsScreen
          creatorAccountId={accountId}
          refreshToken={needsRefreshToken}
          onBackToHub={backToHub}
          onAddNeed={() => {
            setIsCreatingNeed(true);
            setEditingNeed(null);
          }}
          onEditNeed={(need) => {
            setIsCreatingNeed(false);
            setEditingNeed(need);
          }}
        />
      );
    }

    if (activeSection === "receivedClaims" || activeSection === "sentClaims") {
      return (
        <MyClaimsScreen
          direction={activeSection === "receivedClaims" ? "received" : "sent"}
          accountId={accountId}
          onBackToHub={backToHub}
          onOpenNeed={(needId) => {
            setOpenedClaimNeedId(needId);
          }}
          onOpenCounterparty={(counterpartyAccountId) => {
            setOpenedClaimAccountId(counterpartyAccountId);
          }}
          onOpenChat={async (claim) => {
            setOpenedWorkspaceConversation(await openClaimChat(claim, activeSection === "receivedClaims" ? "received" : "sent", accountId));
          }}
        />
      );
    }

    if (activeSection === "profile") {
      return (
        <MyProfileScreen
          accountId={accountId}
          onBackToHub={backToHub}
          onLogout={async () => {
            await signOut();
          }}
        />
      );
    }

    if (activeSection === "preferences") {
      return <MyPreferencesScreen accountId={accountId} onBackToHub={backToHub} />;
    }

    return (
      <MyEconomicsScreen
        accountId={accountId}
        onBackToHub={backToHub}
        onGoToOpportunity={(id) => {
          if (id === "campaignAirdrop") {
            onOpenCampaigns?.();
            return;
          }

          const target: MyHubSection =
            id === "resourceFirstImage" || id === "resourceDefaultTokenAmount" || id === "resourceAge24h"
              ? "myResources"
              : id === "needFirstImage" || id === "needDefaultTokenAmount" || id === "needAge24h"
                ? "myNeeds"
                : "profile";

          setActiveSection(target);
        }}
      />
    );
  };

  if (!canAccessMyHub) {
    return (
      <RestrictedTabPlaceholderScreen
        tabLabel={t("myHubLabel", { ns: "us1" })}
        onSignIn={() => onRequestAuth("login", "MyHub")}
        onCreateAccount={() => onRequestAuth("register", "MyHub")}
      />
    );
  }

  if (openedCampaignId) {
    return (
      <CampaignPublicInfoScreen
        campaignId={openedCampaignId}
        currentAccountId={accountId}
        onBack={() => setOpenedCampaignId(null)}
        onLaunchNewResource={(campaign: CampaignItem) => {
          setPendingResourceCampaignId(campaign.id);
          setIsCreating(true);
          setEditingResource(null);
          setOpenedCampaignId(null);
        }}
        onLaunchNewNeed={(campaign: CampaignItem) => {
          setPendingNeedCampaignId(campaign.id);
          setIsCreatingNeed(true);
          setEditingNeed(null);
          setOpenedCampaignId(null);
        }}
      />
    );
  }

  if (notificationEditorLoading) return <LoadingScreen />;
  if (notificationEditorError) {
    return (
      <EdgeSwipeBack onBack={() => setNotificationEditorError(false)}>
      <ScreenContainer>
        <Text>{t("notificationsDeepLinkError", { ns: "us4" })}</Text>
        <PrimaryButton label={t("backLabel", { ns: "us4" })} onPress={() => setNotificationEditorError(false)} />
      </ScreenContainer>
      </EdgeSwipeBack>
    );
  }

  if (isCreating || editingResource) {
    const closeEditor = (): void => {
      setIsCreating(false);
      setEditingResource(null);
      setPendingResourceCampaignId(null);
    };
    return (
      <EdgeSwipeBack onBack={closeEditor}>
      <EditResourceScreen
        creatorAccountId={accountId}
        initialResource={editingResource}
        initialCampaignId={pendingResourceCampaignId}
        onBack={closeEditor}
        onSaved={() => {
          setIsCreating(false);
          setEditingResource(null);
          setPendingResourceCampaignId(null);
          setRefreshToken((previous) => previous + 1);
        }}
        onOpenCampaign={(campaignId) => setOpenedCampaignId(campaignId)}
      />
      </EdgeSwipeBack>
    );
  }

  if (openedBidAccountId) {
    return (
      <AccountPublicProfileNavigator
        key={openedBidAccountId}
        accountId={openedBidAccountId}
        currentAccountId={accountId}
        onBack={() => {
          setOpenedBidAccountId(null);
        }}
      />
    );
  }

  if (openedClaimAccountId) {
    return (
      <AccountPublicProfileNavigator
        key={openedClaimAccountId}
        accountId={openedClaimAccountId}
        currentAccountId={accountId}
        onBack={() => {
          setOpenedClaimAccountId(null);
        }}
      />
    );
  }

  if (openedClaimNeedId) {
    return (
      <NeedDetailScreen
        needId={openedClaimNeedId}
        currentAccountId={accountId}
        onOpenCreatorAccount={(creatorAccountId) => {
          setOpenedClaimAccountId(creatorAccountId);
        }}
        onBack={() => {
          setOpenedClaimNeedId(null);
        }}
      />
    );
  }

  if (openedBidResourceId) {
    return (
      <ResourceDetailScreen
        resourceId={openedBidResourceId}
        currentAccountId={accountId}
        onOpenCreatorAccount={(creatorAccountId) => {
          setOpenedBidAccountId(creatorAccountId);
        }}
        onBack={() => {
          setOpenedBidResourceId(null);
        }}
      />
    );
  }

  if (openedWorkspaceConversation && accountId) {
    const draftConversation = openedWorkspaceConversation.id === null ? openedWorkspaceConversation : null;
    return (
      <EdgeSwipeBack onBack={() => setOpenedWorkspaceConversation(null)}>
      <ChatDetailScreen
        key={openedWorkspaceConversation.id ?? draftConversation?.draft.id}
        conversationId={openedWorkspaceConversation.id}
        conversationKind={openedWorkspaceConversation.kind}
        currentAccountId={accountId}
        conversation={draftConversation?.draft ?? null}
        onBackToList={() => setOpenedWorkspaceConversation(null)}
        onOpenLinkedResource={setOpenedBidResourceId}
        onOpenLinkedNeed={setOpenedClaimNeedId}
        onOpenLinkedAccount={(otherAccountId) => {
          if (openedWorkspaceConversation.kind === "need") setOpenedClaimAccountId(otherAccountId);
          else setOpenedBidAccountId(otherAccountId);
        }}
        {...(draftConversation ? {
          onSendMessage: async (messageText: string, imageUri?: string | null) => {
            setOpenedWorkspaceConversation(await sendWorkspaceFirstMessage(draftConversation, messageText, imageUri));
          }
        } : {})}
      />
      </EdgeSwipeBack>
    );
  }

  if (isCreatingNeed || editingNeed) {
    const closeEditor = (): void => {
      setIsCreatingNeed(false);
      setEditingNeed(null);
      setPendingNeedCampaignId(null);
    };
    return (
      <EdgeSwipeBack onBack={closeEditor}>
      <EditNeedScreen
        creatorAccountId={accountId}
        initialNeed={editingNeed}
        initialCampaignId={pendingNeedCampaignId}
        onBack={closeEditor}
        onSaved={() => {
          setIsCreatingNeed(false);
          setEditingNeed(null);
          setPendingNeedCampaignId(null);
          setNeedsRefreshToken((previous) => previous + 1);
        }}
        onOpenCampaign={(campaignId) => setOpenedCampaignId(campaignId)}
      />
      </EdgeSwipeBack>
    );
  }

  return activeSection === null ? renderActiveSurface() : (
    <EdgeSwipeBack onBack={backToHub}>{renderActiveSurface()}</EdgeSwipeBack>
  );
}


function CampaignsScreen({ authenticated, onRequestAuth, pendingCampaignId, pendingCampaignModeration, onConsumePendingCampaign }: MainTabScreenProps & { pendingCampaignId: string | null; pendingCampaignModeration: boolean; onConsumePendingCampaign: () => void }): React.JSX.Element {
  const { t } = useTranslation(["common", "us1"]);
  const { accountId } = useCurrentAccount();
  if (!authenticated) {
    return (
      <RestrictedTabPlaceholderScreen
        tabLabel={t("campaignsLabel", { ns: "us1" })}
        onSignIn={() => onRequestAuth("login", "Campaigns")}
        onCreateAccount={() => onRequestAuth("register", "Campaigns")}
      />
    );
  }

  if (!accountId) {
    return <LoadingScreen />;
  }

  return <US3Navigator currentAccountId={accountId} pendingCampaignId={pendingCampaignId} pendingCampaignModeration={pendingCampaignModeration} onConsumePendingCampaign={onConsumePendingCampaign} />;
}

function ChatScreen({
  authenticated,
  onRequestAuth,
  activeConversation,
  conversations,
  onOpenConversation,
  onCloseConversation,
  onDisplayedConversationChange,
  onMessagesRead
}: ChatScreenProps): React.JSX.Element {
  const { t } = useTranslation(["common", "us1"]);
  const { accountId } = useCurrentAccount();
  const [openedResourceId, setOpenedResourceId] = useState<string | null>(null);
  const [openedNeedId, setOpenedNeedId] = useState<string | null>(null);
  const [openedAccountId, setOpenedAccountId] = useState<string | null>(null);

  useEffect(() => {
    setOpenedResourceId(null);
    setOpenedNeedId(null);
    setOpenedAccountId(null);
  }, [activeConversation]);

  useEffect(() => {
    const displayedConversationId = activeConversation && !openedResourceId && !openedNeedId && !openedAccountId
      ? activeConversation.id
      : null;
    onDisplayedConversationChange(displayedConversationId);

    return () => onDisplayedConversationChange(null);
  }, [activeConversation, onDisplayedConversationChange, openedAccountId, openedNeedId, openedResourceId]);

  if (!authenticated) {
    return (
      <RestrictedTabPlaceholderScreen
        tabLabel={t("chatLabel", { ns: "us1" })}
        onSignIn={() => onRequestAuth("login", "Chat")}
        onCreateAccount={() => onRequestAuth("register", "Chat")}
      />
    );
  }

  if (!accountId) {
    return <LoadingScreen />;
  }

  if (openedAccountId) {
    return (
      <AccountPublicProfileNavigator
        key={openedAccountId}
        accountId={openedAccountId}
        currentAccountId={accountId}
        onBack={() => setOpenedAccountId(null)}
      />
    );
  }

  if (openedResourceId) {
    return (
      <ResourceDetailScreen
        resourceId={openedResourceId}
        currentAccountId={accountId}
        onOpenCreatorAccount={(creatorAccountId) => setOpenedAccountId(creatorAccountId)}
        onBack={() => setOpenedResourceId(null)}
      />
    );
  }

  if (openedNeedId) {
    return (
      <NeedDetailScreen
        needId={openedNeedId}
        currentAccountId={accountId}
        onOpenCreatorAccount={(creatorAccountId) => setOpenedAccountId(creatorAccountId)}
        onOpenNeedChat={() => setOpenedNeedId(null)}
        onBack={() => setOpenedNeedId(null)}
      />
    );
  }

  if (activeConversation) {
    return (
      <EdgeSwipeBack onBack={onCloseConversation}>
      <ChatDetailScreen
        conversationId={activeConversation.id}
        conversationKind={activeConversation.kind}
        currentAccountId={accountId}
        conversation={null}
        onBackToList={onCloseConversation}
        onOpenLinkedResource={(resourceId) => setOpenedResourceId(resourceId)}
        onOpenLinkedNeed={(needId) => setOpenedNeedId(needId)}
        onOpenLinkedAccount={(otherAccountId) => setOpenedAccountId(otherAccountId)}
        onMessagesRead={onMessagesRead}
      />
      </EdgeSwipeBack>
    );
  }

  return (
    <ChatListScreen
      conversations={conversations}
      onOpenMyHub={() => undefined}
      onOpenConversation={(conversationId) => {
        const conversation = conversations.find((item) => item.id === conversationId);
        onOpenConversation({ id: conversationId, kind: conversation?.kind ?? "resource" });
      }}
    />
  );
}

function NotificationsScreen({ authenticated, onRequestAuth, onOpenNotification }: MainTabScreenProps & { onOpenNotification: (notification: NotificationFeedItem) => void }): React.JSX.Element {
  const { t } = useTranslation(["common", "us1"]);
  const { accountId } = useCurrentAccount();

  if (!authenticated) {
    return (
      <RestrictedTabPlaceholderScreen
        tabLabel={t("notificationsLabel", { ns: "us1" })}
        onSignIn={() => onRequestAuth("login", "Notifications")}
        onCreateAccount={() => onRequestAuth("register", "Notifications")}
      />
    );
  }

  if (!accountId) {
    return <LoadingScreen />;
  }

  return (
    <MobileNotificationsScreen
      accountId={accountId}
      onOpenNotification={onOpenNotification}
    />
  );
}

function RootNavigator(): React.JSX.Element {
  const { authenticated, loading, accountId, displayName, avatarUrl } = useCurrentAccount();
  const { count: unreadNotificationsCount } = useUnreadNotificationsCount(authenticated ? accountId : null);
  const {
    signIn,
    signOut
  } = useAuth();
  const { t, i18n } = useTranslation(["common", "us1"]);
  const [authEntry, setAuthEntry] = useState<AuthEntryState | null>(null);
  const [activeRouteName, setActiveRouteName] = useState<MainRouteName>("Explore");
  const [mainNavigatorVersion, setMainNavigatorVersion] = useState(0);
  const [accountMenuVisible, setAccountMenuVisible] = useState(false);
  const menuBalance = useTokenBalance(authenticated ? accountId : null, authenticated);
  const [showSupport, setShowSupport] = useState(false);
  const [activeChatConversation, setActiveChatConversation] = useState<ActiveChatConversation | null>(null);
  const [displayedChatConversationId, setDisplayedChatConversationId] = useState<string | null>(null);
  const [chatConversations, setChatConversations] = useState<ChatConversationItem[]>([]);
  const [unreadChatConversationCount, setUnreadChatConversationCount] = useState(0);
  const [incomingChatMessage, setIncomingChatMessage] = useState<ChatConversationItem | null>(null);
  const previousChatConversationsRef = useRef<Map<string, number> | null>(null);
  const navigationRef = useNavigationContainerRef<MainTabParamList>();
  const [pendingMyHubSection, setPendingMyHubSection] = useState<PendingMyHubSection | null>(null);
  const [pendingCampaignModeration, setPendingCampaignModeration] = useState(false);
  const [pendingCampaignId, setPendingCampaignId] = useState<string | null>(null);
  const [publicLinkDestination, setPublicLinkDestination] = useState<PublicLinkDestination | null>(null);
  const [minimumVersion, setMinimumVersion] = useState<string>(MINIMUM_SUPPORTED_APP_VERSION);
  const consumePendingCampaign = useCallback(() => setPendingCampaignId(null), []);

  const versionStatus = useMemo(
    () => getAppVersionStatus(getCurrentAppVersion(), minimumVersion),
    [minimumVersion]
  );

  useEffect(() => {
    let active = true;

    (async () => {
      // Primary source: the ungated REST /health endpoint. This always works
      // for a too-old client (the GraphQL gate would block a stale version).
      const floor = (await fetchAppVersionFloor()) ?? (await fetchAppVersionPolicyViaGraphql());
      if (active && floor) {
        setMinimumVersion(minimumVersionForPlatform(floor));
      }
    })();

    return () => {
      active = false;
    };
  }, []);

  const refreshChatState = useCallback(async (showIncomingAlert: boolean): Promise<void> => {
    if (!authenticated || !accountId) {
      return;
    }

    try {
      const [nextConversations, nextUnreadCount] = await Promise.all([
        fetchChatConversations(),
        fetchUnreadChatConversationCount()
      ]);
      const previousConversations = previousChatConversationsRef.current;

      if (showIncomingAlert && previousConversations) {
        const newlyUnreadConversation = nextConversations.find((conversation) => {
          const previousUnreadCount = previousConversations.get(conversation.id) ?? 0;
          const isCurrentlyDisplayed = activeRouteName === "Chat"
            && displayedChatConversationId === conversation.id;
          return conversation.unreadCount > previousUnreadCount && !isCurrentlyDisplayed;
        });

        if (newlyUnreadConversation) {
          setIncomingChatMessage(newlyUnreadConversation);
        }
      }

      previousChatConversationsRef.current = new Map(
        nextConversations.map((conversation) => [conversation.id, conversation.unreadCount])
      );
      setChatConversations(nextConversations);
      setUnreadChatConversationCount(nextUnreadCount);
    } catch {
      // Keep the last known badge and conversation list until the next account event.
    }
  }, [accountId, activeRouteName, authenticated, displayedChatConversationId]);

  useEffect(() => {
    if (!authenticated || !accountId) {
      previousChatConversationsRef.current = null;
      setChatConversations([]);
      setUnreadChatConversationCount(0);
      setIncomingChatMessage(null);
      setActiveChatConversation(null);
      return undefined;
    }

    void refreshChatState(false);
    const subscription = subscribeToAccountEvents(accountId, () => {
      void refreshChatState(true);
    });

    return () => subscription.unsubscribe();
  }, [accountId, authenticated, refreshChatState]);

  const openChatConversation = useCallback((conversation: ActiveChatConversation): void => {
    setIncomingChatMessage(null);
    setActiveChatConversation(conversation);
    setActiveRouteName("Chat");
    navigationRef.current?.navigate("Chat");
  }, []);

  const handleOpenNotification = useCallback((notification: NotificationFeedItem): void => {
    const destination = notificationDestinationForEvent(
      notification.eventType ?? "",
      notification.payload ?? {}
    );

    switch (destination.surface) {
      case "myHub":
        setPendingMyHubSection({ section: destination.drawer,
          ...(destination.needId ? { needId: destination.needId } : {}),
          ...(destination.editListing ? { editListing: destination.editListing } : {}) });
        setActiveRouteName("MyHub");
        navigationRef.current?.navigate("MyHub");
        break;
      case "campaigns":
        setPendingCampaignId(destination.campaignId ?? null);
        setPendingCampaignModeration(destination.moderation ?? false);
        setActiveRouteName("Campaigns");
        navigationRef.current?.navigate("Campaigns");
        break;
      case "chat":
        setActiveRouteName("Chat");
        navigationRef.current?.navigate("Chat");
        break;
      case "explore":
        setActiveRouteName("Explore");
        navigationRef.current?.navigate("Explore");
        break;
      case "notifications":
      default:
        // Stay on the notifications surface.
        break;
    }
  }, []);

  const requestAuth = (screen: AuthEntryScreen, routeName: MainRouteName): void => {
    setAuthEntry({ screen, returnTo: routeName });
  };

  const openMyHubFromAccountMenu = (section: "profile" | "contribution" | "preferences"): void => {
    setAccountMenuVisible(false);
    setShowSupport(false);
    setAuthEntry(null);
    setPendingMyHubSection({ section });
    setActiveRouteName("MyHub");
    navigationRef.current?.navigate("MyHub");
  };

  const completeLoginAuth = async (credentials: { email: string; password: string }): Promise<void> => {
    if (!authEntry) {
      return;
    }

    const { accountId, sessionToken } = await authenticateWithPassword(credentials);
    if (authEntry.socialAuthNotice?.status === "link_confirmation_required") {
      await confirmPendingSocialLink(authEntry.pendingLinkToken ?? "", sessionToken);
    }
    await signIn(sessionToken, accountId);
    setActiveRouteName(authEntry.returnTo);
    setMainNavigatorVersion((previous) => previous + 1);
    setAuthEntry(null);
  };

  const completeRegisterAuth = async (account: { fullName: string; email: string; password: string; confirmPassword: string }, socialContext?: SocialRegistrationContext | undefined): Promise<void> => {
    if (!authEntry) {
      return;
    }

    if (socialContext?.provider && socialContext.providerSubject) {
      if (!socialContext.pendingRegistrationToken) {
        throw new Error(t("socialAuthErrorMessage", { ns: "us1" }));
      }
      const registration = await completeMobileSocialRegistration({
        pendingRegistrationToken: socialContext.pendingRegistrationToken,
        identifier: account.email.trim(),
        displayName: account.fullName.trim(),
        ...(account.password ? { password: account.password } : {}),
        preferredLanguage: i18n.language.startsWith("fr") ? "fr" : "en"
      });
      await signIn(registration.sessionToken, registration.accountId);
    } else {
      await registerWithPassword({
        email: account.email,
        fullName: account.fullName,
        password: account.password,
        preferredLanguage: i18n.language.startsWith("fr") ? "fr" : "en"
      });
      const { accountId, sessionToken } = await authenticateWithPassword({ email: account.email, password: account.password });
      await signIn(sessionToken, accountId);
    }

    setActiveRouteName(authEntry.returnTo);
    setMainNavigatorVersion((previous) => previous + 1);
    setAuthEntry(null);
  };

  const handleSocialSignIn = async (provider: SocialProvider): Promise<void> => {
    if (!authEntry) {
      return;
    }

    const destination = safeSocialDestinationMap[authEntry.returnTo] ?? "/";
    await openSocialAuthStart(provider, destination);
  };

  const handleSocialCallback = useCallback(async (url: string): Promise<void> => {
    const payload = parseSocialCallbackPayloadFromUrl(url);

    if (!payload) {
      return;
    }

    if (payload.status === "success" && payload.sessionToken) {
      await signIn(payload.sessionToken, payload.accountId ?? null);
      const nextRoute = payload.nextDestination === "MyHub"
        ? "MyHub"
        : payload.nextDestination === "Campaigns"
          ? "Campaigns"
          : payload.nextDestination === "Chat"
            ? "Chat"
            : payload.nextDestination === "Notifications"
              ? "Notifications"
              : "Explore";
      setActiveRouteName(nextRoute);
      setMainNavigatorVersion((previous) => previous + 1);
      setAuthEntry(null);
      return;
    }

    if (payload.status === "register_required") {
      const nextRoute = payload.nextDestination === "MyHub"
        ? "MyHub"
        : payload.nextDestination === "Campaigns"
          ? "Campaigns"
          : payload.nextDestination === "Chat"
            ? "Chat"
            : payload.nextDestination === "Notifications"
              ? "Notifications"
              : "Explore";
      setAuthEntry({
        screen: "register",
        returnTo: nextRoute,
        socialRegistrationContext: {
          provider: payload.provider,
          providerSubject: payload.providerSubject,
          providerEmail: payload.email,
          providerEmailVerified: payload.providerEmailVerified ?? false,
          pendingRegistrationToken: payload.pendingRegistrationToken,
          initialName: payload.name,
          initialEmail: payload.email
        }
      });
      return;
    }

    if (payload.status === "link_confirmation_required") {
      const nextRoute = payload.nextDestination === "MyHub"
        ? "MyHub"
        : payload.nextDestination === "Campaigns"
          ? "Campaigns"
          : payload.nextDestination === "Chat"
            ? "Chat"
            : payload.nextDestination === "Notifications"
              ? "Notifications"
              : "Explore";
      setAuthEntry({
        screen: "login",
        returnTo: nextRoute,
        resetEmail: payload.email ?? "",
        pendingLinkToken: payload.pendingLinkToken ?? "",
        socialAuthNotice: { status: payload.status, provider: payload.provider, email: payload.email ?? "" }
      });
      return;
    }

    if (payload.status === "password_reset_required") {
      const nextRoute = payload.nextDestination === "MyHub"
        ? "MyHub"
        : payload.nextDestination === "Campaigns"
          ? "Campaigns"
          : payload.nextDestination === "Chat"
            ? "Chat"
            : payload.nextDestination === "Notifications"
              ? "Notifications"
              : "Explore";
      setAuthEntry({
        screen: "login",
        returnTo: nextRoute,
        resetEmail: payload.email ?? "",
        socialAuthNotice: { status: payload.status, provider: payload.provider, email: payload.email ?? "" }
      });
      return;
    }

    if (payload.status === "error" || payload.status === "cancelled") {
      const status = payload.status;
      setAuthEntry((previous) => ({
        screen: "login",
        returnTo: previous?.returnTo ?? "Explore",
        socialAuthNotice: { status, provider: payload.provider, email: "" }
      }));
    }
  }, [signIn]);

  useEffect(() => {
    let isMounted = true;

    const handleIncomingUrl = (url: string): void => {
      const socialCallback = parseSocialCallbackPayloadFromUrl(url);
      if (socialCallback) {
        void handleSocialCallback(url);
        return;
      }

      const publicDestination = parsePublicLinkDestination(url);
      if (publicDestination) {
        setPublicLinkDestination(publicDestination);
      }
    };

    void Linking.getInitialURL().then((url) => {
      if (isMounted && url) {
        handleIncomingUrl(url);
      }
    });

    const subscription = Linking.addEventListener("url", ({ url }) => {
      if (isMounted) {
        handleIncomingUrl(url);
      }
    });

    return () => {
      isMounted = false;
      subscription.remove();
    };
  }, [handleSocialCallback]);

  const tabBarIconByRoute: Record<MainRouteName, string> = {
    Explore: "circle-outline",
    MyHub: "circle-outline",
    Campaigns: "bullhorn-outline",
    Chat: "circle-outline",
    Notifications: "circle-outline"
  };

  const headerTitleByRoute: Record<MainRouteName, string> = {
    Explore: t("exploreLabel", { ns: "us1" }),
    MyHub: t("myHubLabel", { ns: "us1" }),
    Campaigns: t("campaignsLabel", { ns: "us1" }),
    Chat: t("chatLabel", { ns: "us1" }),
    Notifications: t("notificationsLabel", { ns: "us1" })
  };

  const currentHeaderTitle = headerTitleByRoute[activeRouteName];
  return (
    <SafeAreaProvider>
      <StatusBar backgroundColor={designTokens.colors.primary} barStyle="light-content" />
      <SafeAreaView edges={["top", "right", "bottom", "left"]} style={styles.rootSafeArea}>
        <Appbar.Header mode="center-aligned" statusBarHeight={0} style={styles.header}>
          <View style={styles.headerLeadingActions}>
            <Appbar.Action
              accessibilityLabel={t("support", { ns: "common", defaultValue: "Support" })}
              icon="help"
              size={24}
              color="#000"
              style={styles.headerAction}
              onPress={() => setShowSupport(true)}
            />
          </View>
          <Text accessibilityRole="header" style={styles.title}>
            {currentHeaderTitle}
          </Text>
          {authenticated ? (
            <Menu
              visible={accountMenuVisible}
              onDismiss={() => setAccountMenuVisible(false)}
              anchorPosition="bottom"
              contentStyle={styles.accountMenuContent}
              anchor={(
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t("account", { ns: "common", defaultValue: "Account" })}
                  onPress={() => setAccountMenuVisible(true)}
                  style={styles.headerAvatarButton}
                >
                  <AccountAvatar
                    authenticated={authenticated}
                    displayName={displayName}
                    avatarUrl={avatarUrl}
                    size={40}
                  />
                </Pressable>
              )}
            >
              <View style={styles.accountMenuBalance}>
                <View style={styles.accountMenuBalanceInfo}>
                  <TokenBalanceInfo
                    summary
                    balance={menuBalance.balance}
                    loading={menuBalance.loading}
                    error={menuBalance.error}
                    testID="account-menu-token-balance"
                  />
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t("openContribution", { ns: "us1", defaultValue: "Open contribution" })}
                  onPress={() => openMyHubFromAccountMenu("contribution")}
                  style={styles.accountMenuBalanceButton}
                >
                  <MaterialCommunityIcons name="plus-circle-outline" size={24} color="#000000" />
                </Pressable>
              </View>
              <Divider />
              <Menu.Item
                title={t("myHubDrawerProfile", { ns: "us1", defaultValue: "Profile" })}
                style={styles.accountMenuItem}
                titleStyle={styles.accountMenuItemTitle}
                onPress={() => openMyHubFromAccountMenu("profile")}
              />
              <Menu.Item
                title={t("myHubDrawerContribution", { ns: "us1", defaultValue: "Contribution" })}
                style={styles.accountMenuItem}
                titleStyle={styles.accountMenuItemTitle}
                onPress={() => openMyHubFromAccountMenu("contribution")}
              />
              <Menu.Item
                title={t("myHubDrawerPreferences", { ns: "us1", defaultValue: "Preferences" })}
                style={styles.accountMenuItem}
                titleStyle={styles.accountMenuItemTitle}
                onPress={() => openMyHubFromAccountMenu("preferences")}
              />
              <Menu.Item
                title={t("logout", { ns: "us1", defaultValue: "Log out" })}
                style={styles.accountMenuItem}
                titleStyle={styles.accountMenuItemTitle}
                onPress={async () => {
                  setAccountMenuVisible(false);
                  await signOut();
                }}
              />
            </Menu>
          ) : (
            <Appbar.Action
              accessibilityLabel={t("account", { ns: "common", defaultValue: "Account" })}
              icon="account-outline"
              size={24}
              color="#000"
              style={styles.headerAction}
              onPress={() => {
                requestAuth("login", "Explore");
              }}
            />
          )}
        </Appbar.Header>

        {versionStatus.updateRequired ? (
          <UpdateRequiredScreen />
        ) : showSupport ? (
          <EdgeSwipeBack onBack={() => setShowSupport(false)}>
          <SupportScreen
            appVersion={versionStatus.currentVersion}
            onBack={() => setShowSupport(false)}
          />
          </EdgeSwipeBack>
        ) : loading ? (
          <LoadingScreen />
        ) : publicLinkDestination ? (
          publicLinkDestination.kind === "account" ? (
            <AccountPublicProfileNavigator
              key={`public-account:${publicLinkDestination.id}`}
              accountId={publicLinkDestination.id}
              currentAccountId={accountId}
              onBack={() => setPublicLinkDestination(null)}
            />
          ) : publicLinkDestination.kind === "resource" ? (
            <ResourceDetailScreen
              key={`public-resource:${publicLinkDestination.id}`}
              resourceId={publicLinkDestination.id}
              currentAccountId={accountId}
              onBack={() => setPublicLinkDestination(null)}
              onOpenCreatorAccount={(openedAccountId) => setPublicLinkDestination({ kind: "account", id: openedAccountId })}
            />
          ) : publicLinkDestination.kind === "need" ? (
            <NeedDetailScreen
              key={`public-need:${publicLinkDestination.id}`}
              needId={publicLinkDestination.id}
              currentAccountId={accountId}
              onBack={() => setPublicLinkDestination(null)}
              onOpenCreatorAccount={(openedAccountId) => setPublicLinkDestination({ kind: "account", id: openedAccountId })}
            />
          ) : (
            <CampaignPublicInfoScreen
              key={`public-campaign:${publicLinkDestination.id}`}
              campaignId={publicLinkDestination.id}
              currentAccountId={accountId}
              onBack={() => setPublicLinkDestination(null)}
            />
          )
        ) : authEntry ? (
          <AuthScreenShell
            activeScreen={authEntry.screen}
            resetEmail={authEntry.resetEmail ?? ""}
            socialAuthNotice={authEntry.socialAuthNotice}
            {...(authEntry.socialRegistrationContext ? { socialRegistrationContext: authEntry.socialRegistrationContext } : {})}
            onCompleteLogin={completeLoginAuth}
            onSocialSignIn={handleSocialSignIn}
            onCompleteRegister={completeRegisterAuth}
            onSwitchToSignIn={() => setAuthEntry((previous) => (previous ? { ...previous, screen: "login" } : previous))}
            onSwitchToRegister={() => setAuthEntry((previous) => (previous ? { ...previous, screen: "register" } : previous))}
            onSwitchToForgotPassword={(email) => setAuthEntry((previous) => (previous ? { ...previous, screen: "forgotPassword", resetEmail: email } : previous))}
            onDismiss={() => setAuthEntry(null)}
          />
        ) : (
          <View accessible accessibilityLabel={t("mainNavigation", { ns: "us1", defaultValue: "Main navigation" })} style={styles.fill}>
            <NavigationContainer ref={navigationRef} theme={navigationTheme} onReady={() => registerMonitoringNavigation(navigationRef)}>
              <Tab.Navigator
                key={mainNavigatorVersion}
                initialRouteName={activeRouteName}
                screenListeners={({ route }) => ({
                  focus: () => {
                    const routeName = route.name;
                    if (routeName in headerTitleByRoute) {
                      setActiveRouteName(routeName as MainRouteName);
                    }
                  }
                })}
                screenOptions={({ route }) => ({
                  headerShown: false,
                  tabBarAccessibilityLabel: headerTitleByRoute[route.name],
                  tabBarActiveTintColor: designTokens.colors.primary,
                  tabBarInactiveTintColor: "#000000",
                  tabBarStyle: {
                    backgroundColor: designTokens.colors.secondary,
                    borderTopWidth: 0,
                    height: isCompactTabLayout ? 64 : 72,
                    paddingTop: isCompactTabLayout ? 4 : 8,
                    paddingBottom: isCompactTabLayout ? 6 : 10
                  },
                  tabBarLabelStyle: {
                    textAlign: "center",
                    fontSize: isCompactTabLayout ? 11 : 12,
                    lineHeight: isCompactTabLayout ? 13 : 14,
                    fontFamily: appFontFamilies.altGeneral,
                    marginTop: -2
                  },
                  tabBarIcon: ({ color, focused }) => {
                    if (route.name === "Explore") {
                      return <TopelaSearchIcon color={color} size={tabBarIconSize} />;
                    }

                    if (route.name === "MyHub") {
                      return <TopelaModifyIcon color={color} size={tabBarIconSize} />;
                    }

                    if (route.name === "Chat") {
                      return <TopelaChatIcon color={color} size={tabBarIconSize} />;
                    }

                    if (route.name === "Notifications") {
                      return <TopelaBellIcon color={color} size={tabBarIconSize} />;
                    }

                    const outlinedIcon = tabBarIconByRoute[route.name as MainRouteName] ?? "circle-outline";
                    const iconName = focused ? outlinedIcon.replace("-outline", "") : outlinedIcon;

                    return (
                      <MaterialCommunityIcons
                        name={iconName as keyof typeof MaterialCommunityIcons.glyphMap}
                        size={tabBarIconSize}
                        color={color}
                      />
                    );
                  }
                })}
              >
                <Tab.Screen
                  name="Explore"
                  options={{ tabBarLabel: t("exploreTabLabel", { ns: "us1" }) }}
                >
                  {() => <US2ExploreScreen currentAccountId={accountId} />}
                </Tab.Screen>
                <Tab.Screen name="MyHub" options={{ tabBarLabel: t("myHubTabLabel", { ns: "us1" }) }}>
                  {() => (
                    <MyHubScreen
                      authenticated={authenticated}
                      onRequestAuth={requestAuth}
                      key={accountId ?? "anonymous"}
                      pendingSection={pendingMyHubSection}
                      onConsumePendingSection={() => setPendingMyHubSection(null)}
                      onOpenCampaigns={() => {
                        setActiveRouteName("Campaigns");
                        navigationRef.current?.navigate("Campaigns");
                      }}
                    />
                  )}
                </Tab.Screen>
                <Tab.Screen name="Campaigns" options={{ tabBarLabel: t("campaignsTabLabel", { ns: "us1" }) }}>
                  {() => <CampaignsScreen authenticated={authenticated} onRequestAuth={requestAuth} pendingCampaignId={pendingCampaignId} pendingCampaignModeration={pendingCampaignModeration} onConsumePendingCampaign={consumePendingCampaign} />}
                </Tab.Screen>
                <Tab.Screen
                  name="Chat"
                  options={{
                    tabBarLabel: t("chatTabLabel", { ns: "us1" }),
                    ...(unreadChatConversationCount > 0
                      ? { tabBarBadge: unreadChatConversationCount }
                      : {})
                  }}
                >
                  {() => (
                    <ChatScreen
                      authenticated={authenticated}
                      onRequestAuth={requestAuth}
                      activeConversation={activeChatConversation}
                      conversations={chatConversations}
                      onOpenConversation={openChatConversation}
                      onCloseConversation={() => setActiveChatConversation(null)}
                      onDisplayedConversationChange={setDisplayedChatConversationId}
                      onMessagesRead={() => void refreshChatState(false)}
                    />
                  )}
                </Tab.Screen>
                <Tab.Screen name="Notifications" options={{
                  tabBarLabel: t("notificationsTabLabel", { ns: "us1" }),
                  ...((unreadNotificationsCount ?? 0) > 0 ? { tabBarBadge: unreadNotificationsCount! } : {})
                }}>
                  {() => <NotificationsScreen authenticated={authenticated} onRequestAuth={requestAuth} onOpenNotification={handleOpenNotification} />}
                </Tab.Screen>
              </Tab.Navigator>
            </NavigationContainer>
            <Portal>
              <Snackbar
                visible={incomingChatMessage !== null}
                duration={6000}
                onDismiss={() => setIncomingChatMessage(null)}
                style={styles.chatMessageSnackbar}
              >
                {incomingChatMessage ? (
                  <View style={styles.chatMessageAlert}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={t("chatOpenConversation", {
                        defaultValue: "Open conversation with {{name}}",
                        name: incomingChatMessage.otherAccountDisplayName
                      })}
                      onPress={() => openChatConversation({
                        id: incomingChatMessage.id,
                        kind: incomingChatMessage.kind
                      })}
                      style={styles.chatMessageAlertContent}
                    >
                      <Text variant="titleMedium" numberOfLines={1}>
                        {incomingChatMessage.otherAccountDisplayName}
                      </Text>
                      <Text variant="bodyMedium" numberOfLines={2}>
                        {incomingChatMessage.lastMessagePreview || "<image>"}
                      </Text>
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={t("close", { ns: "common", defaultValue: "Close" })}
                      onPress={() => setIncomingChatMessage(null)}
                      style={styles.chatMessageAlertClose}
                    >
                      <MaterialCommunityIcons name="close" size={18} color="#000" />
                    </Pressable>
                  </View>
                ) : null}
              </Snackbar>
            </Portal>
          </View>
        )}
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

export function AppNavigator(): React.JSX.Element {
  return (
    <AuthProvider>
      <AccountEventSubscriptionProvider>
        <TokenBalanceProvider>
          <RootNavigator />
        </TokenBalanceProvider>
      </AccountEventSubscriptionProvider>
    </AuthProvider>
  );
}

export function AppNavigatorRoot(): React.JSX.Element {
  return <AppNavigator />;
}

const styles = StyleSheet.create({
  rootSafeArea: {
    flex: 1,
    backgroundColor: designTokens.colors.primary
  },
  fill: {
    flex: 1
  },
  loadingContainer: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center"
  },
  header: {
    backgroundColor: "#ff4401"
  },
  title: {
    color: "#ffffff",
    fontFamily: appFontFamilies.display,
    fontWeight: "400",
    textAlign: "center",
    textAlignVertical: "center",
    textTransform: "uppercase",
    letterSpacing: 0.8,
    fontSize: appBarTitleFontSize,
    lineHeight: appBarTitleFontSize + 18,
    height: appBarTitleFontSize + 8,
    includeFontPadding: false,
    flex: 1
  },
  headerAction: {
    backgroundColor: "#fef0e3"
  },
  headerAvatarButton: {
    width: 40,
    height: 40,
    alignItems: "center",
    justifyContent: "center",
  },
  headerLeadingActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4
  },
  accountMenuContent: {
    backgroundColor: designTokens.colors.secondary,
    marginTop: 4
  },
  accountMenuItem: {
    minWidth: 180,
    backgroundColor: designTokens.colors.secondary
  },
  accountMenuBalance: {
    minWidth: 180,
    paddingHorizontal: 16,
    paddingVertical: 12,
    flexDirection: "row",
    alignItems: "center"
  },
  accountMenuBalanceInfo: {
    flex: 1
  },
  accountMenuBalanceButton: {
    width: 44,
    height: 44,
    alignItems: "flex-end",
    justifyContent: "center"
  },
  accountMenuItemTitle: {
    color: "#000000",
    fontFamily: appFontFamilies.general
  },
  chatMessageSnackbar: {
    backgroundColor: designTokens.colors.secondary
  },
  chatMessageAlert: {
    flexDirection: "row",
    alignItems: "center"
  },
  chatMessageAlertContent: {
    flex: 1,
    gap: 2,
    paddingVertical: designTokens.spacing.xs
  },
  chatMessageAlertClose: {
    width: 32,
    height: 32,
    alignItems: "center",
    justifyContent: "center"
  }
});

