import { gql } from "@apollo/client";

export const ADMIN_LIST_ACCOUNTS_QUERY = gql`
  query AdminListAccounts($pSearch: String, $pLimit: Int = 25, $pOffset: Int = 0) {
    adminListAccounts(pSearch: $pSearch, pLimit: $pLimit, pOffset: $pOffset) {
      totalCount
      nodes {
        id
        name
        email
        language
        tokenAmount
        createdAt
        address
      }
    }
  }
`;

// The function returns the filtered total on each row; the connection count is
// only the number of rows returned by the function after pLimit/pOffset.
export const ADMIN_LIST_SUPPORT_REPORTS_QUERY = gql`
  query AdminListSupportReports($pSearch: String, $pLimit: Int = 50, $pOffset: Int = 0) {
    adminListSupportReports(pSearch: $pSearch, pLimit: $pLimit, pOffset: $pOffset) {
      nodes {
        id
        createdAt
        accountId
        accountName
        summary
        description
        diagnostics
        totalCount
      }
    }
  }
`;

export const ADMIN_LIST_BIDS_QUERY = gql`
  query AdminListBids($pSearch: String, $pLimit: Int = 25, $pOffset: Int = 0) {
    adminListBids(pSearch: $pSearch, pLimit: $pLimit, pOffset: $pOffset) {
      totalCount
      nodes {
        id
        bidderName
        receiverName
        resourceTitle
        intensity
        tokenAmount
        status
        createdAt
        expirationDatetime
      }
    }
  }
`;

export const ADMIN_LIST_RESOURCES_QUERY = gql`
  query AdminListResources($pSearch: String, $pLimit: Int = 25, $pOffset: Int = 0) {
    adminListResources(pSearch: $pSearch, pLimit: $pLimit, pOffset: $pOffset) {
      totalCount
      nodes {
        id
        title
        creatorName
        intensity
        tokenAmount
        imageCount
        location
        createdAt
        expirationDatetime
      }
    }
  }
`;

export const ADMIN_LIST_NEEDS_QUERY = gql`
  query AdminListNeeds($pSearch: String, $pLimit: Int = 25, $pOffset: Int = 0) {
    adminListNeeds(pSearch: $pSearch, pLimit: $pLimit, pOffset: $pOffset) {
      totalCount
      nodes {
        totalCount
        id
        title
        creatorName
        intensity
        tokenAmount
        location
        isActive
        createdAt
        expirationDatetime
      }
    }
  }
`;

export const ADMIN_LIST_CLAIMS_QUERY = gql`
  query AdminListClaims($pSearch: String, $pLimit: Int = 25, $pOffset: Int = 0) {
    adminListClaims(pSearch: $pSearch, pLimit: $pLimit, pOffset: $pOffset) {
      totalCount
      nodes {
        totalCount
        id
        claimerName
        needCreatorName
        needTitle
        status
        createdAt
        updatedAt
        settledAt
      }
    }
  }
`;

export const ADMIN_LIST_NOTIFICATIONS_QUERY = gql`
  query AdminListNotifications($pSearch: String, $pLimit: Int = 25, $pOffset: Int = 0) {
    adminListNotifications(pSearch: $pSearch, pLimit: $pLimit, pOffset: $pOffset) {
      totalCount
      nodes {
        id
        accountName
        data
        createdAt
        readAt
      }
    }
  }
`;

export const ADMIN_LIST_MAILS_QUERY = gql`
  query AdminListMails($pSearch: String, $pLimit: Int = 25, $pOffset: Int = 0) {
    adminListMails(pSearch: $pSearch, pLimit: $pLimit, pOffset: $pOffset) {
      totalCount
      nodes {
        id
        email
        subject
        recipientAccountName
        createdAt
      }
    }
  }
`;

export const ADMIN_LIST_CAMPAIGNS_QUERY = gql`
  query AdminListCampaigns($pSearch: String, $pStatus: CampaignModerationStatus, $pLimit: Int = 25, $pOffset: Int = 0) {
    adminListCampaigns(pSearch: $pSearch, pStatus: $pStatus, pLimit: $pLimit, pOffset: $pOffset) {
      totalCount
      nodes {
        id
        creatorName
        summary
        description
        moderationStatus
        airdropDatetime
        airdropTokenAmount
        beginDatetime
        endDatetime
        resourceRewardsMultiplier
        createdAt
      }
    }
  }
`;

export const ADMIN_GET_CAMPAIGN_DETAILS_QUERY = gql`
  query AdminGetCampaignDetails($campaignId: UUID!) {
    campaignById(id: $campaignId) {
      creatorAccountId
      title
      theme
      description
      imageUrl
      managerNoteFromCreator
      rewardsMultiplier
      airdropAmount
      startAt
      airdropAt
      endAt
      moderationStatus
      createdAt
      updatedAt
    }
  }
`;

export const ADMIN_LIST_GRANTS_QUERY = gql`
  query AdminListGrants($pSearch: String, $pLimit: Int = 25, $pOffset: Int = 0) {
    adminListGrants(pSearch: $pSearch, pLimit: $pLimit, pOffset: $pOffset) {
      totalCount
      nodes {
        id
        title
        description
        expirationDatetime
        amountGranted
        createdAt
      }
    }
  }
`;

export const ADMIN_LIST_LOGS_QUERY = gql`
  query AdminListLogs($pSearch: String, $pLimit: Int = 25, $pOffset: Int = 0) {
    adminListLogs(pSearch: $pSearch, pLimit: $pLimit, pOffset: $pOffset) {
      totalCount
      nodes {
        component
        severity
        message
        context
        timestamp
      }
    }
  }
`;

export const ADMIN_GET_MAIL_CONTENT_MUTATION = gql`
  mutation AdminGetMailContent($pMailId: UUID!) {
    adminGetMailContent(input: { pMailId: $pMailId }) {
      string
    }
  }
`;

export const ADMIN_RESEND_MAIL_MUTATION = gql`
  mutation AdminResendMail($pMailId: UUID!) {
    adminResendMail(input: { pMailId: $pMailId }) {
      clientMutationId
    }
  }
`;

export const ADMIN_CREATE_GRANT_MUTATION = gql`
  mutation AdminCreateGrant(
    $pTitle: String!
    $pDescription: String
    $pAwardedTokenAmount: Int!
    $pMaxSuccessfulClaimCount: Int
    $pExpiresAt: Datetime!
    $pLinkedCampaignId: UUID
    $pTargetEmails: [String!]
  ) {
    upsertGrant(
      input: {
        pTitle: $pTitle
        pDescription: $pDescription
        pAwardedTokenAmount: $pAwardedTokenAmount
        pMaxSuccessfulClaimCount: $pMaxSuccessfulClaimCount
        pExpiresAt: $pExpiresAt
        pLinkedCampaignId: $pLinkedCampaignId
        pTargetEmails: $pTargetEmails
      }
    ) {
      grantDefinition {
        id
        title
        createdAt
      }
    }
  }
`;
