import { gql } from "@apollo/client";

export const SUBMIT_SUPPORT_REPORT_MUTATION = gql`
  mutation SubmitSupportReport($input: SubmitSupportReportInput!) {
    submitSupportReport(input: $input) {
      uuid
    }
  }
`;

export const ACCOUNT_EVENTS_SUBSCRIPTION = gql`
  subscription AccountEvents($topic: String!) {
    listen(topic: $topic) {
      relatedNodeId
    }
  }
`;

export const PUBLIC_CAMPAIGN_LISTING_LINKS_QUERY = gql`
  query PublicCampaignListingLinks {
    publicCampaignResourceLinks { nodes { campaignId resourceId } }
    publicCampaignNeedLinks { nodes { campaignId needId } }
  }
`;

export const LISTING_CAMPAIGNS_QUERY = gql`
  query ListingCampaigns {
    allCampaigns(condition: { moderationStatus: APPROVED }, orderBy: START_AT_ASC) {
      nodes { id title startAt endAt }
    }
    publicCampaignResourceLinks { nodes { campaignId resourceId } }
    publicCampaignNeedLinks { nodes { campaignId needId } }
  }
`;

export const PUBLIC_CAMPAIGN_RESOURCE_CARD_QUERY = gql`
  query PublicCampaignResourceCard($id: UUID!) {
    resourceById(id: $id) {
      id title createdAt imageUrls isActive expiresAt canBeGiven canBeExchanged
      accountByCreatorAccountId { displayName }
    }
  }
`;

export const PUBLIC_CAMPAIGN_NEED_CARD_QUERY = gql`
  query PublicCampaignNeedCard($id: UUID!) {
    needById(id: $id) {
      id title createdAt imageUrls isActive expiresAt proposedTopesAmount
      accountByCreatorAccountId { displayName }
    }
  }
`;

export const ACCOUNT_BY_ID_QUERY = gql`
  query AccountById($id: UUID!) {
    accountById(id: $id) {
      id
      displayName
      avatarUrl
      location
      preferredLanguage
    }
  }
`;

export const AUTH_CHANGE_PASSWORD_MUTATION = gql`
  mutation AuthChangePassword($input: AuthChangePasswordInput!) {
    authChangePassword(input: $input) {
      authSession {
        account {
          id
        }
      }
    }
  }
`;

export const REQUEST_PASSWORD_RESET_MUTATION = gql`
  mutation RequestPasswordReset($input: RequestPasswordResetInput!) {
    requestPasswordReset(input: $input) {
      boolean
    }
  }
`;

export const SEARCH_RESOURCES_QUERY = gql`
  query SearchResources(
    $first: Int
    $after: Cursor
    $latitude: BigFloat
    $longitude: BigFloat
    $searchText: String
    $categoryCodes: [Int]
    $campaignIds: [UUID]
    $favorLocalResources: Boolean
    $maxDistanceKm: BigFloat
    $excludeUnlocated: Boolean
    $isProduct: TriStateFilter
    $isService: TriStateFilter
    $canBeTakenAway: TriStateFilter
    $canBeDelivered: TriStateFilter
    $canBeExchanged: TriStateFilter
    $canBeGiven: TriStateFilter
  ) {
    searchResources(
      first: $first
      after: $after
      latitude: $latitude
      longitude: $longitude
      searchText: $searchText
      categoryCodes: $categoryCodes
      campaignIds: $campaignIds
      favorLocalResources: $favorLocalResources
      maxDistanceKm: $maxDistanceKm
      excludeUnlocated: $excludeUnlocated
      isProduct: $isProduct
      isService: $isService
      canBeTakenAway: $canBeTakenAway
      canBeDelivered: $canBeDelivered
      canBeExchanged: $canBeExchanged
      canBeGiven: $canBeGiven
    ) {
      nodes {
        id
        title
        description
        createdAt
        creatorAccountId
        creatorDisplayName
        distanceKm
        latitude
        longitude
        isProduct
        isService
        canBeTakenAway
        canBeDelivered
        canBeExchanged
        canBeGiven
        defaultTokenAmount
        categoryLabels
        imageUrls
      }
    }
    publicCampaignResourceLinks {
      nodes {
        campaignId
        resourceId
      }
    }
  }
`;

export const MY_RESOURCES_QUERY = gql`
  query MyResources($creatorAccountId: UUID!, $first: Int, $after: Cursor) {
    allResources(
      condition: { creatorAccountId: $creatorAccountId }
      orderBy: ID_DESC
      first: $first
      after: $after
    ) {
      nodes {
        id
        title
        description
        defaultTokenAmount
        imageUrls
        isActive
        isProduct
        isService
        canBeTakenAway
        canBeDelivered
        canBeExchanged
        canBeGiven
        location
        latitude
        longitude
        expiresAt
        updatedAt
        resourceCategoryAssignmentsByResourceId {
          nodes {
            categoryCode
          }
        }
        campaignResourcesByResourceId(orderBy: SUBMITTED_AT_DESC) {
          nodes {
            campaignId
            submissionId status rejectionNote submittedAt isCurrent
            campaignByCampaignId { title startAt endAt }
          }
        }
      }
      pageInfo {
        hasNextPage
        endCursor
      }
    }
  }
`;

export const SEARCH_NEEDS_QUERY = gql`
  query SearchNeeds(
    $latitude: BigFloat
    $longitude: BigFloat
    $searchText: String
    $maxDistanceKm: BigFloat
    $excludeUnlocated: Boolean
    $intensities: [NeedIntensity]
    $campaignIds: [UUID]
    $viewerId: UUID
    $includeClaims: Boolean!
  ) {
    searchNeeds(
      latitude: $latitude
      longitude: $longitude
      searchText: $searchText
      maxDistanceKm: $maxDistanceKm
      excludeUnlocated: $excludeUnlocated
      intensities: $intensities
      campaignIds: $campaignIds
      favorLocalResources: true
      limitCount: 50
    ) {
      nodes {
        id
        creatorAccountId
        creatorDisplayName
        title
        description
        imageUrls
        location
        latitude
        longitude
        createdAt
        expiresAt
        proposedTopesAmount
        intensity
        objectRequired
        competenceRequired
        toolingRequired
        multiplePeopleRequired
        requiredCompetenceText
        requiredToolingText
        requiredPeopleCount
        queryLatitude
        queryLongitude
      }
    }
    allNeedClaims(condition: { claimerAccountId: $viewerId }) @include(if: $includeClaims) {
      nodes { needId status }
    }
    publicCampaignNeedLinks {
      nodes {
        campaignId
        needId
      }
    }
  }
`;

export const MY_NEEDS_QUERY = gql`
  query MyNeeds($creatorAccountId: UUID!, $first: Int, $after: Cursor) {
    allNeeds(condition: { creatorAccountId: $creatorAccountId }, orderBy: ID_DESC, first: $first, after: $after) {
      nodes {
        id
        creatorAccountId
        isActive
        title
        description
        imageUrls
        location
        latitude
        longitude
        createdAt
        expiresAt
        proposedTopesAmount
        intensity
        objectRequired
        competenceRequired
        toolingRequired
        multiplePeopleRequired
        requiredCompetenceText
        requiredToolingText
        requiredPeopleCount
        campaignNeedsByNeedId(orderBy: SUBMITTED_AT_DESC) {
          nodes {
            campaignId
            submissionId status rejectionNote submittedAt isCurrent
            campaignByCampaignId { title startAt endAt }
          }
        }
        needClaimsByNeedId(first: 20, orderBy: PRIMARY_KEY_DESC) {
          nodes {
            id
            claimerAccountId
            status
          }
        }
      }
      pageInfo {
        hasNextPage
        endCursor
      }
    }
  }
`;

export const MY_CAMPAIGNS_QUERY = gql`
  query MyCampaigns($creatorAccountId: UUID!, $first: Int, $after: Cursor) {
    allCampaigns(
      condition: { creatorAccountId: $creatorAccountId }
      orderBy: CREATED_AT_DESC
      first: $first
      after: $after
    ) {
      nodes {
        id
        title
        theme
        description
        imageUrl
        createdAt
        creatorAccountId
        moderationStatus
        startAt
        airdropAt
        endAt
        rewardsMultiplier
        airdropAmount
        managerNoteFromCreator
        acceptedResources: campaignResourcesByCampaignId(condition: { status: ACCEPTED }) {
          totalCount
        }
        pendingResources: campaignResourcesByCampaignId(condition: { status: PENDING, isCurrent: true }) {
          totalCount
        }
        acceptedNeeds: campaignNeedsByCampaignId(condition: { status: ACCEPTED }) {
          totalCount
        }
        pendingNeeds: campaignNeedsByCampaignId(condition: { status: PENDING, isCurrent: true }) {
          totalCount
        }
      }
      pageInfo {
        hasNextPage
        endCursor
      }
    }
  }
`;

export const LINKABLE_CAMPAIGNS_QUERY = gql`
  query LinkableCampaigns {
    linkableCampaigns {
      nodes {
        id
        title
        startAt
        endAt
      }
    }
  }
`;

export const RESOURCE_BY_ID_QUERY = gql`
  query ResourceById($id: UUID!) {
    resourceById(id: $id) {
      id
      title
      description
      creatorAccountId
      createdAt
      updatedAt
      expiresAt
      isActive
      isProduct
      isService
      canBeTakenAway
      canBeDelivered
      canBeExchanged
      canBeGiven
      location
      latitude
      longitude
      defaultTokenAmount
      categoryLabels
      imageUrls
      resourceCategoryAssignmentsByResourceId {
        nodes {
          categoryCode
        }
      }
      campaignResourcesByResourceId(orderBy: SUBMITTED_AT_DESC) {
        nodes {
          campaignId
          submissionId status rejectionNote submittedAt isCurrent
          campaignByCampaignId { title startAt endAt }
        }
      }
      accountByCreatorAccountId {
        id
        displayName
        externalSubject
        avatarUrl
      }
    }
  }
`;

export const NEED_BY_ID_QUERY = gql`
  query NeedById($id: UUID!) {
    needById(id: $id) {
      id
      title
      description
      creatorAccountId
      createdAt
      expiresAt
      isActive
      proposedTopesAmount
      intensity
      objectRequired
      competenceRequired
      toolingRequired
      multiplePeopleRequired
      requiredCompetenceText
      requiredToolingText
      requiredPeopleCount
      location
      latitude
      longitude
      imageUrls
      campaignNeedsByNeedId(orderBy: SUBMITTED_AT_DESC) {
        nodes {
          campaignId submissionId status rejectionNote submittedAt isCurrent
          campaignByCampaignId { title startAt endAt }
        }
      }
      accountByCreatorAccountId {
        displayName
        avatarUrl
      }
      needClaimsByNeedId(first: 20, orderBy: PRIMARY_KEY_DESC) {
        nodes {
          id
          claimerAccountId
          message
          status
        }
      }
    }
  }
`;

export const PUBLIC_CAMPAIGN_BY_ID_QUERY = gql`
  query PublicCampaignById($id: UUID!) {
    campaignById(id: $id) {
      id
      title
      theme
      description
      imageUrl
      createdAt
      creatorAccountId
      moderationStatus
      startAt
      airdropAt
      endAt
      rewardsMultiplier
      airdropAmount
    }
  }
`;

export const CAMPAIGN_BY_ID_QUERY = gql`
  query CampaignById($id: UUID!) {
    campaignById(id: $id) {
      id
      title
      theme
      description
      imageUrl
      createdAt
      creatorAccountId
      moderationStatus
      startAt
      airdropAt
      endAt
      rewardsMultiplier
      airdropAmount
      managerNoteFromCreator
      acceptedResources: campaignResourcesByCampaignId(condition: { status: ACCEPTED }) {
        totalCount
      }
      pendingResources: campaignResourcesByCampaignId(condition: { status: PENDING, isCurrent: true }) {
        totalCount
      }
      acceptedNeeds: campaignNeedsByCampaignId(condition: { status: ACCEPTED }) {
        totalCount
      }
      pendingNeeds: campaignNeedsByCampaignId(condition: { status: PENDING, isCurrent: true }) {
        totalCount
      }
    }
  }
`;

export const CAMPAIGN_MODERATION_HISTORY_QUERY = gql`
  query CampaignModerationHistory($campaignId: UUID!) {
    campaignModerationEvents(pCampaignId: $campaignId) {
      nodes {
        eventType
        body
        createdAt
      }
    }
  }
`;

export const CAMPAIGN_NEED_TRIAGE_QUERY = gql`
  query CampaignNeedTriage($campaignId: UUID) {
    allCampaignNeeds(condition: { campaignId: $campaignId }, orderBy: [SUBMITTED_AT_DESC]) {
      nodes {
        campaignId
        needId
        status
        createdAt
        actedAt
        submissionId rejectionNote submittedAt isCurrent
        campaignByCampaignId { title startAt endAt }
        needByNeedId {
          title
          intensity
          proposedTopesAmount
          imageUrls
          createdAt
          accountByCreatorAccountId { displayName }
        }
      }
    }
  }
`;

export const CAMPAIGN_RESOURCE_TRIAGE_QUERY = gql`
  query CampaignResourceTriage($campaignId: UUID) {
    allCampaignResources(condition: { campaignId: $campaignId }, orderBy: [SUBMITTED_AT_DESC]) {
      nodes {
        campaignId
        resourceId
        status
        createdAt
        actedAt
        submissionId rejectionNote submittedAt isCurrent
        campaignByCampaignId { title startAt endAt }
        resourceByResourceId {
          title
          location
          defaultTokenAmount
          imageUrls
          createdAt
          canBeExchanged
          canBeGiven
          accountByCreatorAccountId { displayName }
        }
      }
    }
  }
`;

export const ACCEPT_CAMPAIGN_NEED_MUTATION = gql`
  mutation AcceptCampaignNeed($campaignId: UUID!, $needId: UUID!, $expectedSubmissionId: UUID!) {
    acceptCampaignNeed(input: { campaignId: $campaignId, needId: $needId, expectedSubmissionId: $expectedSubmissionId }) {
      campaignNeed { campaignId needId status submissionId rejectionNote submittedAt isCurrent }
    }
  }
`;

export const REJECT_CAMPAIGN_NEED_MUTATION = gql`
  mutation RejectCampaignNeed($campaignId: UUID!, $needId: UUID!, $expectedSubmissionId: UUID!, $rejectionNote: String) {
    rejectCampaignNeed(input: { campaignId: $campaignId, needId: $needId, expectedSubmissionId: $expectedSubmissionId, rejectionNote: $rejectionNote }) {
      campaignNeed { campaignId needId status submissionId rejectionNote submittedAt isCurrent }
    }
  }
`;

export const ACCEPT_CAMPAIGN_RESOURCE_MUTATION = gql`
  mutation AcceptCampaignResource($campaignId: UUID!, $resourceId: UUID!, $expectedSubmissionId: UUID!) {
    acceptCampaignResource(input: { campaignId: $campaignId, resourceId: $resourceId, expectedSubmissionId: $expectedSubmissionId }) {
      campaignResource { campaignId resourceId status submissionId rejectionNote submittedAt isCurrent }
    }
  }
`;

export const REJECT_CAMPAIGN_RESOURCE_MUTATION = gql`
  mutation RejectCampaignResource($campaignId: UUID!, $resourceId: UUID!, $expectedSubmissionId: UUID!, $rejectionNote: String) {
    rejectCampaignResource(input: { campaignId: $campaignId, resourceId: $resourceId, expectedSubmissionId: $expectedSubmissionId, rejectionNote: $rejectionNote }) {
      campaignResource { campaignId resourceId status submissionId rejectionNote submittedAt isCurrent }
    }
  }
`;

export const CREATE_RESOURCE_MUTATION = gql`
  mutation CreateResource($input: CreateResourceInput!) {
    createResource(input: $input) {
      resource {
        id
        title
      }
    }
  }
`;

export const CREATE_NEED_MUTATION = gql`
  mutation CreateNeed($input: CreateNeedInput!) {
    createNeed(input: $input) {
      need {
        id
        title
      }
    }
  }
`;

export const CLAIM_NEED_MUTATION = gql`
  mutation ClaimNeed($input: ClaimNeedInput!) {
    claimNeed(input: $input) {
      needClaim {
        id
        needId
        claimerAccountId
        status
      }
    }
  }
`;

export const SEND_NEED_MESSAGE_MUTATION = gql`
  mutation SendNeedMessage($input: SendNeedMessageInput!) {
    sendNeedMessage(input: $input) {
      claimMessage {
        id
        conversationId
        senderAccountId
        body
        createdAt
      }
    }
  }
`;

export const CREATE_CAMPAIGN_MUTATION = gql`
  mutation CreateCampaign($input: CreateCampaignInput!) {
    createCampaign(input: $input) {
      campaign {
        id
        title
        moderationStatus
      }
    }
  }
`;

export const UPDATE_RESOURCE_BY_ID_MUTATION = gql`
  mutation UpdateResourceById($id: UUID!, $resourcePatch: ResourcePatch!) {
    updateResourceById(input: { id: $id, resourcePatch: $resourcePatch }) {
      resource {
        id
        title
        description
        defaultTokenAmount
        imageUrls
        isActive
        isProduct
        isService
        canBeTakenAway
        canBeDelivered
        canBeExchanged
        canBeGiven
        location
        latitude
        longitude
        expiresAt
        updatedAt
        resourceCategoryAssignmentsByResourceId {
          nodes {
            categoryCode
          }
        }
        campaignResourcesByResourceId(orderBy: SUBMITTED_AT_DESC) {
          nodes {
            campaignId
            submissionId status rejectionNote submittedAt isCurrent
            campaignByCampaignId { title startAt endAt }
          }
        }
      }
    }
  }
`;

export const RESOURCE_CATEGORIES_QUERY = gql`
  query ResourceCategories {
    allResourceCategories(condition: { isActive: true }, orderBy: CODE_ASC) {
      nodes {
        code
        label
        labelFr
      }
    }
  }
`;

export const CREATE_RESOURCE_CATEGORY_ASSIGNMENT_MUTATION = gql`
  mutation CreateResourceCategoryAssignment($resourceId: UUID!, $categoryCode: Int!) {
    createResourceCategoryAssignment(
      input: { resourceCategoryAssignment: { resourceId: $resourceId, categoryCode: $categoryCode } }
    ) {
      resourceCategoryAssignment {
        categoryCode
      }
    }
  }
`;

export const DELETE_RESOURCE_CATEGORY_ASSIGNMENT_MUTATION = gql`
  mutation DeleteResourceCategoryAssignment($resourceId: UUID!, $categoryCode: Int!) {
    deleteResourceCategoryAssignmentByResourceIdAndCategoryCode(
      input: { resourceId: $resourceId, categoryCode: $categoryCode }
    ) {
      deletedResourceCategoryAssignmentId
    }
  }
`;

export const CREATE_CAMPAIGN_NEED_MUTATION = gql`
  mutation CreateCampaignNeed($campaignId: UUID!, $needId: UUID!) {
    linkCampaignNeed(input: { pCampaignId: $campaignId, pNeedId: $needId }) {
      campaignNeed {
        campaignId
        needId
        submissionId status rejectionNote submittedAt isCurrent
        campaignByCampaignId { title startAt endAt }
      }
    }
  }
`;

export const CREATE_CAMPAIGN_RESOURCE_MUTATION = gql`
  mutation CreateCampaignResource($campaignId: UUID!, $resourceId: UUID!) {
    linkCampaignResource(input: { pCampaignId: $campaignId, pResourceId: $resourceId }) {
      campaignResource {
        campaignId
        resourceId
        submissionId status rejectionNote submittedAt isCurrent
        campaignByCampaignId { title startAt endAt }
      }
    }
  }
`;

export const DELETE_RESOURCE_BY_ID_MUTATION = gql`
  mutation DeleteResourceById($id: UUID!) {
    updateResourceById(input: { id: $id, resourcePatch: { isActive: false } }) {
      resource { id isActive }
    }
  }
`;

export const DELETE_NEED_BY_ID_MUTATION = gql`
  mutation DeleteNeedById($id: UUID!) {
    updateNeedById(input: { id: $id, needPatch: { isActive: false } }) {
      need { id isActive }
    }
  }
`;

export const UPDATE_NEED_BY_ID_MUTATION = gql`
  mutation UpdateNeedById($id: UUID!, $needPatch: NeedPatch!) {
    updateNeedById(input: { id: $id, needPatch: $needPatch }) {
      need {
        id
        title
        description
        proposedTopesAmount
        campaignNeedsByNeedId(orderBy: SUBMITTED_AT_DESC) {
          nodes {
            campaignId
            submissionId status rejectionNote submittedAt isCurrent
            campaignByCampaignId { title startAt endAt }
          }
        }
      }
    }
  }
`;

export const UPDATE_CAMPAIGN_FOR_MODERATION_MUTATION = gql`
  mutation UpdateCampaignForModeration($input: UpdateCampaignForModerationInput!) {
    updateCampaignForModeration(input: $input) {
      campaign {
        id
        title
        theme
        description
        imageUrl
        createdAt
        creatorAccountId
        moderationStatus
        startAt
        airdropAt
        endAt
        rewardsMultiplier
        airdropAmount
        managerNoteFromCreator
      }
    }
  }
`;

export const SENT_RESOURCE_BIDS_QUERY = gql`
  query SentResourceBids($first: Int, $after: Cursor, $activeOnly: Boolean) {
    sentResourceBids(first: $first, after: $after, activeOnly: $activeOnly) {
      nodes {
        id
        resourceId
        bidderAccountId
        message
        proposedTokenAmount
        isActive
        status
        createdAt
        respondedAt
        validUntil
        updatedAt
        resourceConversationsByResourceBidId(first: 1) {
          nodes {
            id
          }
        }
        resourceByResourceId {
          id
          title
          imageUrls
          defaultTokenAmount
          canBeExchanged
          creatorAccountId
          accountByCreatorAccountId {
            id
            displayName
            avatarUrl
          }
        }
        accountByBidderAccountId {
          id
          displayName
          avatarUrl
        }
        accountByRespondedByAccountId {
          id
          displayName
        }
      }
      pageInfo {
        hasNextPage
        endCursor
      }
    }
  }
`;

export const RECEIVED_RESOURCE_BIDS_QUERY = gql`
  query ReceivedResourceBids($first: Int, $after: Cursor, $activeOnly: Boolean) {
    receivedResourceBids(first: $first, after: $after, activeOnly: $activeOnly) {
      nodes {
        id
        resourceId
        bidderAccountId
        message
        proposedTokenAmount
        isActive
        status
        createdAt
        respondedAt
        validUntil
        updatedAt
        resourceConversationsByResourceBidId(first: 1) {
          nodes {
            id
          }
        }
        resourceByResourceId {
          id
          title
          imageUrls
          defaultTokenAmount
          canBeExchanged
          creatorAccountId
          accountByCreatorAccountId {
            id
            displayName
            avatarUrl
          }
        }
        accountByBidderAccountId {
          id
          displayName
          avatarUrl
        }
        accountByRespondedByAccountId {
          id
          displayName
        }
      }
      pageInfo {
        hasNextPage
        endCursor
      }
    }
  }
`;

export const SENT_NEED_CLAIMS_QUERY = gql`
  query SentNeedClaims($condition: NeedClaimCondition, $first: Int, $after: Cursor) {
    allNeedClaims(
      condition: $condition
      first: $first
      after: $after
      orderBy: PRIMARY_KEY_DESC
    ) {
      nodes {
        id
        needId
        claimerAccountId
        message
        status
        createdAt
        updatedAt
        claimConversationsByNeedClaimId(first: 1) {
          nodes {
            id
          }
        }
        needByNeedId {
          id
          title
          imageUrls
          creatorAccountId
          accountByCreatorAccountId {
            id
            displayName
            avatarUrl
          }
        }
      }
      pageInfo {
        hasNextPage
        endCursor
      }
    }
  }
`;

export const RECEIVED_NEED_CLAIMS_QUERY = gql`
  query ReceivedNeedClaims($creatorAccountId: UUID!, $first: Int, $after: Cursor) {
    allNeeds(
      condition: { creatorAccountId: $creatorAccountId }
      first: $first
      after: $after
      orderBy: PRIMARY_KEY_DESC
    ) {
      nodes {
        id
        title
        imageUrls
        needClaimsByNeedId(first: 20, orderBy: PRIMARY_KEY_DESC) {
          nodes {
            id
            needId
            claimerAccountId
            message
            status
            createdAt
            updatedAt
            claimConversationsByNeedClaimId(first: 1) {
              nodes {
                id
              }
            }
            accountByClaimerAccountId {
              id
              displayName
              avatarUrl
            }
          }
        }
      }
      pageInfo {
        hasNextPage
        endCursor
      }
    }
  }
`;

export const SETTLE_NEED_CLAIM_MUTATION = gql`
  mutation SettleNeedClaim($input: SettleNeedClaimInput!) {
    settleNeedClaim(input: $input) {
      needClaim {
        id
        status
      }
    }
  }
`;

export const DECLINE_NEED_CLAIM_MUTATION = gql`
  mutation DeclineNeedClaim($input: DeclineNeedClaimInput!) {
    declineNeedClaim(input: $input) {
      needClaim {
        id
        status
      }
    }
  }
`;

export const CANCEL_NEED_CLAIM_MUTATION = gql`
  mutation CancelNeedClaim($input: CancelNeedClaimInput!) {
    cancelNeedClaim(input: $input) {
      needClaim {
        id
        status
      }
    }
  }
`;

export const CHAT_CONVERSATIONS_QUERY = gql`
  query ChatConversations($pLimit: Int, $pOffset: Int) {
    listChatConversations(pLimit: $pLimit, pOffset: $pOffset) {
      nodes {
        conversationId
        conversationKind
        contextTitle
        contextImageUrl
        otherAccountId
        otherAccountDisplayName
        otherAccountAvatarUrl
        lastMessagePreview
        lastActivityAt
        unreadCount
      }
    }
  }
`;

export const COUNT_UNREAD_CHAT_CONVERSATIONS_QUERY = gql`
  query CountUnreadChatConversations {
    countUnreadChatConversations
  }
`;

export const RESOURCE_CONVERSATION_BY_ID_QUERY = gql`
  query ResourceConversationById($id: UUID!) {
    resourceConversationById(id: $id) {
      id
      resourceId
      ownerAccountId
      bidderAccountId
      resourceByResourceId {
        id
        title
        imageUrls
      }
      accountByOwnerAccountId {
        id
        displayName
        avatarUrl
      }
      accountByBidderAccountId {
        id
        displayName
        avatarUrl
      }
    }
  }
`;

export const CLAIM_CONVERSATION_BY_ID_QUERY = gql`
  query ClaimConversationById($id: UUID!) {
    claimConversationById(id: $id) {
      id
      needId
      creatorAccountId
      claimerAccountId
      needByNeedId {
        id
        title
        imageUrls
      }
      accountByCreatorAccountId {
        id
        displayName
        avatarUrl
      }
      accountByClaimerAccountId {
        id
        displayName
        avatarUrl
      }
    }
  }
`;

export const CLAIM_CONVERSATION_LOOKUP_QUERY = gql`
  query ClaimConversationLookup($needId: UUID!, $creatorAccountId: UUID!, $claimerAccountId: UUID!) {
    claimConversationByNeedIdAndCreatorAccountIdAndClaimerAccountId(
      needId: $needId
      creatorAccountId: $creatorAccountId
      claimerAccountId: $claimerAccountId
    ) {
      id
    }
  }
`;

export const RESOURCE_CONVERSATION_LOOKUP_QUERY = gql`
  query ResourceConversationLookup($resourceId: UUID!, $ownerAccountId: UUID!, $bidderAccountId: UUID!) {
    resourceConversationByResourceIdAndOwnerAccountIdAndBidderAccountId(
      resourceId: $resourceId
      ownerAccountId: $ownerAccountId
      bidderAccountId: $bidderAccountId
    ) {
      id
    }
  }
`;

export const RESOURCE_MESSAGES_QUERY = gql`
  query ResourceMessages($conversationId: UUID!, $first: Int, $after: Cursor) {
    allResourceMessages(
      condition: { conversationId: $conversationId }
      first: $first
      after: $after
      orderBy: ID_ASC
    ) {
      nodes {
        id
        body
        createdAt
        senderAccountId
        resourceMessageImagesByMessageId {
          nodes {
            imageUrl
          }
        }
      }
      pageInfo {
        hasNextPage
        endCursor
      }
    }
  }
`;

export const CLAIM_MESSAGES_QUERY = gql`
  query ClaimMessages($conversationId: UUID!, $first: Int, $after: Cursor) {
    allClaimMessages(
      condition: { conversationId: $conversationId }
      first: $first
      after: $after
      orderBy: ID_ASC
    ) {
      nodes {
        id
        body
        createdAt
        senderAccountId
        claimMessageImagesByMessageId {
          nodes {
            imageUrl
          }
        }
      }
      pageInfo {
        hasNextPage
        endCursor
      }
    }
  }
`;

export const SEND_RESOURCE_CONVERSATION_MESSAGE_MUTATION = gql`
  mutation SendResourceConversationMessage($input: SendResourceConversationMessageInput!) {
    sendResourceConversationMessage(input: $input) {
      resourceMessage {
        id
        body
        createdAt
        senderAccountId
      }
    }
  }
`;

export const START_CLAIM_CONVERSATION_MUTATION = gql`
  mutation StartClaimConversation($input: SendClaimMessageInput!) {
    sendClaimMessage(input: $input) {
      claimMessage {
        conversationId
      }
    }
  }
`;

export const SEND_CLAIM_CONVERSATION_MESSAGE_MUTATION = gql`
  mutation SendClaimConversationMessage($input: SendClaimConversationMessageInput!) {
    sendClaimConversationMessage(input: $input) {
      claimMessage {
        id
        body
        createdAt
        senderAccountId
      }
    }
  }
`;

export const SEND_RESOURCE_MESSAGE_DIRECT_MUTATION = gql`
  mutation SendResourceMessageDirect($input: SendResourceMessageDirectInput!) {
    sendResourceMessageDirect(input: $input) {
      resourceMessage {
        id
        conversationId
      }
      resourceConversationByConversationId {
        id
      }
    }
  }
`;

export const SUBMIT_RESOURCE_BID_MUTATION = gql`
  mutation SubmitResourceBid($input: SubmitResourceBidInput!) {
    submitResourceBid(input: $input) {
      resourceBid {
        id
      }
    }
  }
`;

export const CANCEL_RESOURCE_BID_MUTATION = gql`
  mutation CancelResourceBid($input: CancelResourceBidInput!) {
    cancelResourceBid(input: $input) {
      resourceBid {
        id
      }
    }
  }
`;

export const RESPOND_TO_RESOURCE_BID_MUTATION = gql`
  mutation RespondToResourceBid($input: RespondToResourceBidInput!) {
    respondToResourceBid(input: $input) {
      resourceBid {
        id
        status
      }
    }
  }
`;

export const MARK_RESOURCE_MESSAGES_READ_MUTATION = gql`
  mutation MarkResourceMessagesRead($input: MarkResourceMessagesReadInput!) {
    markResourceMessagesRead(input: $input) {
      integer
    }
  }
`;

export const MARK_CLAIM_MESSAGES_READ_MUTATION = gql`
  mutation MarkClaimMessagesRead($input: MarkClaimMessagesReadInput!) {
    markClaimMessagesRead(input: $input) {
      integer
    }
  }
`;

export const ACCOUNT_NOTIFICATIONS_QUERY = gql`
  query AccountNotifications($condition: AccountNotificationCondition, $first: Int, $after: Cursor) {
    allAccountNotifications(
      condition: $condition
      first: $first
      after: $after
      orderBy: [CREATED_AT_DESC, ID_DESC]
    ) {
      nodes {
        id
        eventType
        payload
        createdAt
        readAt
      }
      pageInfo {
        hasNextPage
        endCursor
      }
    }
  }
`;

export const MARK_ACCOUNT_NOTIFICATION_READ_MUTATION = gql`
  mutation MarkAccountNotificationRead($input: MarkAccountNotificationReadInput!) {
    markAccountNotificationRead(input: $input) {
      accountNotification {
        id
        readAt
      }
    }
  }
`;

export const MARK_ALL_NOTIFICATIONS_READ_MUTATION = gql`
  mutation MarkAllNotificationsRead($input: MarkAllNotificationsReadInput!) {
    markAllNotificationsRead(input: $input) {
      integer
    }
  }
`;

export const NEED_CLAIM_NOTIFICATIONS_QUERY = gql`
  query NeedClaimNotifications($first: Int, $condition: NeedClaimNotificationCondition) {
    allNeedClaimNotifications(first: $first, condition: $condition, orderBy: [CREATED_AT_DESC, ID_DESC]) {
      nodes {
        id
        needClaimId
        eventType
        payload
        createdAt
        readAt
      }
      pageInfo { hasNextPage endCursor }
    }
  }
`;

export const RESOURCE_BID_NOTIFICATIONS_QUERY = gql`
  query ResourceBidNotifications($first: Int, $condition: ResourceBidNotificationCondition) {
    allResourceBidNotifications(first: $first, condition: $condition, orderBy: [CREATED_AT_DESC, ID_DESC]) {
      nodes {
        id
        resourceBidId
        eventType
        payload
        createdAt
        readAt
      }
      pageInfo { hasNextPage endCursor }
    }
  }
`;

export const COUNT_UNREAD_NOTIFICATIONS_QUERY = gql`
  query CountUnreadNotifications { countUnreadNotifications }
`;

export const MARK_NEED_CLAIM_NOTIFICATION_READ_MUTATION = gql`
  mutation MarkNeedClaimNotificationRead($input: MarkNeedClaimNotificationReadInput!) {
    markNeedClaimNotificationRead(input: $input) {
      needClaimNotification {
        id
        readAt
      }
    }
  }
`;

export const MARK_RESOURCE_BID_NOTIFICATION_READ_MUTATION = gql`
  mutation MarkResourceBidNotificationRead($input: MarkResourceBidNotificationReadInput!) {
    markResourceBidNotificationRead(input: $input) {
      resourceBidNotification {
        id
        readAt
      }
    }
  }
`;

export const ACCOUNT_PROFILE_QUERY = gql`
  query AccountProfile($id: UUID!) {
    accountById(id: $id) {
      id
      displayName
      avatarUrl
      bio
      location
      latitude
      longitude
      preferredLanguage
      profileLinks
    }
    allResources(condition: { creatorAccountId: $id, isActive: true }, first: 10, orderBy: ID_DESC) {
      nodes {
        id
        title
        description
        imageUrls
        createdAt
        canBeExchanged
        canBeGiven
      }
    }
    allNeeds(condition: { creatorAccountId: $id, isActive: true }, first: 10, orderBy: ID_DESC) {
      nodes {
        id
        title
        description
        imageUrls
        createdAt
        proposedTopesAmount
        intensity
      }
    }
  }
`;

export const UPDATE_ACCOUNT_PROFILE_MUTATION = gql`
  mutation UpdateAccountProfile($id: UUID!, $accountPatch: AccountPatch!) {
    updateAccountById(input: { id: $id, accountPatch: $accountPatch }) {
      account {
        id
        displayName
        avatarUrl
        bio
        location
        latitude
        longitude
        preferredLanguage
        profileLinks
      }
    }
  }
`;

export const CURRENT_ACCOUNT_EMAIL_QUERY = gql`
  query CurrentAccountEmail {
    currentAccountEmail
  }
`;

export const REQUEST_ACCOUNT_EMAIL_CHANGE_MUTATION = gql`
  mutation RequestAccountEmailChange($newIdentifier: String!) {
    requestAccountEmailChange(input: { newIdentifier: $newIdentifier }) {
      boolean
    }
  }
`;

export const DELETE_MY_ACCOUNT_MUTATION = gql`
  mutation DeleteMyAccount {
    deleteMyAccount(input: {}) {
      boolean
    }
  }
`;


export const CURRENT_TOKEN_BALANCE_QUERY = gql`
  query CurrentTokenBalance {
    currentTokenBalance
  }
`;

export const GIFT_TOKENS_MUTATION = gql`
  mutation GiftTokens($input: GiftTokensInput!) {
    giftTokens(input: $input) {
      tokenMovement {
        id
        eventType
        amountDelta
        referenceType
        referenceId
        createdAt
      }
    }
  }
`;

export const TOKEN_HISTORY_QUERY = gql`
  query TokenHistory($condition: TokenMovementCondition, $first: Int, $after: Cursor) {
    allTokenMovements(
      condition: $condition
      first: $first
      after: $after
      orderBy: [CREATED_AT_DESC, ID_DESC]
    ) {
      nodes {
        id
        amountDelta
        eventType
        createdAt
      }
      pageInfo {
        hasNextPage
        endCursor
      }
    }
  }
`;

export const ACCOUNT_DELIVERY_PREFERENCES_QUERY = gql`
  query AccountDeliveryPreferences($condition: AccountDeliveryPreferenceCondition, $first: Int) {
    allAccountDeliveryPreferences(condition: $condition, first: $first) {
      nodes {
        accountId
        eventCategory
        deliveryStrategy
        summaryFrequencyDays
      }
    }
  }
`;

export const UPDATE_ACCOUNT_DELIVERY_PREFERENCE_MUTATION = gql`
  mutation UpdateAccountDeliveryPreference(
    $input: UpdateAccountDeliveryPreferenceByAccountIdAndEventCategoryInput!
  ) {
    updateAccountDeliveryPreferenceByAccountIdAndEventCategory(input: $input) {
      accountDeliveryPreference {
        accountId
        eventCategory
        deliveryStrategy
        summaryFrequencyDays
      }
    }
  }
`;

export const CREATE_ACCOUNT_DELIVERY_PREFERENCE_MUTATION = gql`
  mutation CreateAccountDeliveryPreference($input: CreateAccountDeliveryPreferenceInput!) {
    createAccountDeliveryPreference(input: $input) {
      accountDeliveryPreference {
        accountId
        eventCategory
        deliveryStrategy
        summaryFrequencyDays
      }
    }
  }
`;

export const INSPIRATION_CAMPAIGNS_QUERY = gql`
  query InspirationCampaigns {
    allCampaigns(condition: { moderationStatus: APPROVED }, orderBy: CREATED_AT_DESC, first: 10) {
      nodes {
        id
        title
        theme
        description
        imageUrl
        moderationStatus
        startAt
        airdropAt
        endAt
        createdAt
        creatorAccountId
        rewardsMultiplier
        airdropAmount
        acceptedResources: campaignResourcesByCampaignId(condition: { status: ACCEPTED }) {
          totalCount
        }
        pendingResources: campaignResourcesByCampaignId(condition: { status: PENDING, isCurrent: true }) {
          totalCount
        }
        acceptedNeeds: campaignNeedsByCampaignId(condition: { status: ACCEPTED }) {
          totalCount
        }
        pendingNeeds: campaignNeedsByCampaignId(condition: { status: PENDING, isCurrent: true }) {
          totalCount
        }
      }
    }
  }
`;

