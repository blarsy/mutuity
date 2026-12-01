import React from "react";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import { State } from "react-native-gesture-handler";
import { fireGestureHandler, getByGestureTestId } from "react-native-gesture-handler/jest-utils";

import { US2ExploreScreen } from "../../src/navigation/US2Navigator";
import { findNeedConversation, findResourceConversation } from "../../src/services/graphql/chat";

jest.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock("../../src/services/graphql/chat", () => ({
  findNeedConversation: jest.fn(), findResourceConversation: jest.fn(),
  startNeedConversation: jest.fn(), startResourceConversation: jest.fn()
}));
jest.mock("../../src/screens/resources/SearchResourcesScreen", () => ({
  SearchResourcesScreen: ({ onOpenResource, onSwitchToNeeds }: any) => {
    const { Button, View } = require("react-native");
    return <View><Button title="Open resource" onPress={() => onOpenResource({ id: "resource" })} /><Button title="Search needs" onPress={onSwitchToNeeds} /></View>;
  }
}));
jest.mock("../../src/screens/needs/SearchNeedsScreen", () => ({
  SearchNeedsScreen: ({ onOpenNeed }: any) => {
    const { Button } = require("react-native");
    return <Button title="Open need" onPress={() => onOpenNeed({ id: "need" })} />;
  }
}));
jest.mock("../../src/screens/resources/ResourceDetailScreen", () => ({
  ResourceDetailScreen: ({ onBack, onOpenResourceChat }: any) => {
    const { Button, View } = require("react-native");
    const { EdgeSwipeBack } = require("../../src/components/primitives/EdgeSwipeBack");
    return <EdgeSwipeBack onBack={onBack}><View><Button title="Resource chat" onPress={() => onOpenResourceChat({ id: "resource", creatorAccountId: "owner", creatorDisplayName: "Owner", imageUrls: [] })} /></View></EdgeSwipeBack>;
  }
}));
jest.mock("../../src/screens/needs/NeedDetailScreen", () => ({
  NeedDetailScreen: ({ onBack, onOpenNeedChat }: any) => {
    const { Button, View } = require("react-native");
    const { EdgeSwipeBack } = require("../../src/components/primitives/EdgeSwipeBack");
    return <EdgeSwipeBack onBack={onBack}><View><Button title="Need chat" onPress={() => onOpenNeedChat({ id: "need", creatorAccountId: "owner", creatorDisplayName: "Owner", imageUrls: [] })} /></View></EdgeSwipeBack>;
  }
}));
jest.mock("../../src/screens/chat/ChatDetailScreen", () => ({
  ChatDetailScreen: ({ conversationKind, onOpenLinkedResource, onOpenLinkedNeed }: any) => {
    const { Button, View, Text } = require("react-native");
    return <View><Text>Conversation</Text><Button title="Linked listing" onPress={() => conversationKind === "need" ? onOpenLinkedNeed("need") : onOpenLinkedResource("resource")} /></View>;
  }
}));
jest.mock("../../src/navigation/AccountPublicProfileNavigator", () => ({ AccountPublicProfileNavigator: () => null }));
jest.mock("../../src/screens/campaigns/CampaignPublicInfoScreen", () => ({ CampaignPublicInfoScreen: () => null }));

function swipe(): void {
  act(() => fireGestureHandler(getByGestureTestId("edge-swipe-back"), [
    { state: State.BEGAN }, { state: State.ACTIVE, translationX: 100 }, { state: State.END, translationX: 100 }
  ]));
}

describe("Explore swipe-back navigation", () => {
  it.each([
    ["resource", "existing"], ["resource", null], ["need", "existing"], ["need", null]
  ] as const)("returns from a %s %s conversation via linked listing to search", async (kind, conversationId) => {
    jest.mocked(findResourceConversation).mockResolvedValue(conversationId);
    jest.mocked(findNeedConversation).mockResolvedValue(conversationId);
    const screen = render(<US2ExploreScreen currentAccountId="viewer" />);
    if (kind === "need") fireEvent.press(screen.getByText("Search needs"));
    fireEvent.press(screen.getByText(kind === "need" ? "Open need" : "Open resource"));
    fireEvent.press(screen.getByText(kind === "need" ? "Need chat" : "Resource chat"));
    await screen.findByText("Conversation");
    fireEvent.press(screen.getByText("Linked listing"));
    expect(screen.queryByText("Conversation")).toBeNull();
    swipe();
    await waitFor(() => expect(screen.getByText("Conversation")).toBeTruthy());
    swipe();
    expect(screen.getByText(kind === "need" ? "Open need" : "Open resource")).toBeTruthy();
  });
});