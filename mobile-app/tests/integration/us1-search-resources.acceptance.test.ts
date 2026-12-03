import "../utils/smokeBackend";
import React from "react";
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import { View } from "react-native";

import App from "../../src/App";

jest.mock("@react-navigation/native", () => {
  const mockReact = require("react");

  return {
    useNavigationContainerRef: () => ({ current: null, navigate: jest.fn() }),
    NavigationContainer: ({ children }: { children: React.ReactNode }) =>
      mockReact.createElement(mockReact.Fragment, null, children)
  };
});

jest.mock("@react-navigation/native-stack", () => {
  const mockReact = require("react");
  const { View } = require("react-native");

  return {
    createNativeStackNavigator: () => ({
      Navigator: ({ children }: { children: React.ReactNode }) =>
        mockReact.createElement(mockReact.Fragment, null, children),
      Screen: ({ component: Component }: { component: React.ComponentType }) =>
        mockReact.createElement(View, null, mockReact.createElement(Component))
    })
  };
});

jest.mock("../../src/services/auth/session", () => ({
  bootstrapSession: jest.fn().mockResolvedValue({ token: "session-token" }),
  clearPersistedToken: jest.fn(),
  getPersistedAccountId: jest.fn().mockResolvedValue(null),
  getPersistedLanguage: jest.fn().mockResolvedValue(null),
  getPersistedToken: jest.fn().mockResolvedValue("session-token"),
  setPersistedAccountId: jest.fn(),
  setPersistedLanguage: jest.fn(),
  setPersistedToken: jest.fn()
}));

describe("US1 search resources acceptance", () => {
  it("search resources by category and distance", async () => {
    const screen = render(React.createElement(App));

    await waitFor(() => {
      expect(screen.getByLabelText("Main navigation")).toBeTruthy();
    });

    expect(screen.queryByPlaceholderText("Search resources")).toBeTruthy();
    expect(screen.getByText("Categories")).toBeTruthy();
    expect(screen.getByText(/50 km around/)).toBeTruthy();
    expect(screen.queryByTestId("proximity-distance-slider")).toBeNull();
    fireEvent.press(screen.getByTestId("proximity-selector"));
    expect(screen.getByTestId("proximity-distance-slider")).toBeTruthy();
    expect(screen.getByLabelText("Exclude unlocated resources")).toBeTruthy();
    expect(screen.getByPlaceholderText("Enter a location")).toBeTruthy();
    fireEvent.press(screen.getByText("Cancel"));
    expect(screen.queryByTestId("proximity-distance-slider")).toBeNull();
  });
});