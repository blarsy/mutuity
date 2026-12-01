import React from "react";
import { act, fireEvent, render } from "@testing-library/react-native";
import { State } from "react-native-gesture-handler";
import { fireGestureHandler, getByGestureTestId } from "react-native-gesture-handler/jest-utils";
import { US3Navigator } from "../../src/navigation/US3Navigator";

jest.mock("../../src/screens/campaigns/MyCampaignsScreen", () => ({
  MyCampaignsScreen: ({ onAddCampaign }: { onAddCampaign: () => void }) => {
    const { Button } = require("react-native");
    return <Button title="New campaign" onPress={onAddCampaign} />;
  }
}));
jest.mock("../../src/screens/campaigns/CampaignDetailScreen", () => ({
  CampaignDetailScreen: () => {
    const { Text } = require("react-native");
    return <Text>Campaign editor</Text>;
  }
}));
jest.mock("../../src/screens/campaigns/CampaignModerationScreen", () => ({ CampaignModerationScreen: () => null }));
jest.mock("../../src/screens/campaigns/CampaignPublicInfoScreen", () => ({ CampaignPublicInfoScreen: () => null }));
jest.mock("../../src/services/graphql/campaigns", () => ({ fetchCampaignById: jest.fn() }));

it("swipes back from the new campaign editor to the campaign list", () => {
  const screen = render(<US3Navigator currentAccountId="owner" />);
  fireEvent.press(screen.getByText("New campaign"));
  expect(screen.getByText("Campaign editor")).toBeTruthy();
  act(() => fireGestureHandler(getByGestureTestId("edge-swipe-back"), [
    { state: State.BEGAN }, { state: State.ACTIVE, translationX: 100 }, { state: State.END, translationX: 100 }
  ]));
  expect(screen.getByText("New campaign")).toBeTruthy();
});