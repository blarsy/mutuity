import React from "react";
import { fireEvent, render } from "@testing-library/react-native";
import { StyleSheet, Text } from "react-native";

import { AuthDialog } from "../../src/components/primitives/AuthDialog";

jest.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (_key: string, options: { defaultValue: string }) => options.defaultValue })
}));

describe("AuthDialog", () => {
  it("keeps the dismiss button in the vertical flow before a long title", () => {
    const onDismiss = jest.fn();
    const title = "A long authentication title that can wrap onto multiple lines";
    const { getByRole, getByText } = render(
      <AuthDialog title={title} onDismiss={onDismiss}>
        <Text>Dialog content</Text>
      </AuthDialog>
    );

    const close = getByRole("button", { name: "Close" });
    const heading = getByRole("header");
    expect(heading).toHaveTextContent(title);
    expect(StyleSheet.flatten(close.props.style)).toMatchObject({ alignSelf: "flex-end" });
    expect(StyleSheet.flatten(close.props.style).position).not.toBe("absolute");
    expect(getByText("Dialog content")).toBeTruthy();

    fireEvent.press(close);
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it("renders the title without a dismiss control when onDismiss is absent", () => {
    const { getByRole, queryByRole } = render(<AuthDialog title="Sign in" />);

    expect(getByRole("header")).toHaveTextContent("Sign in");
    expect(queryByRole("button", { name: "Close" })).toBeNull();
  });
});