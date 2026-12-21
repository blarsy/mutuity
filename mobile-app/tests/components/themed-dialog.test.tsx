import React from "react";
import { fireEvent, render } from "@testing-library/react-native";
import { PaperProvider } from "react-native-paper";

import { ThemedDialog } from "../../src/components/primitives/ThemedDialog";

describe("ThemedDialog header", () => {
  it("reserves a separate close-button column and lets long titles wrap", () => {
    const onDismiss = jest.fn();
    const title = "Connectez-vous pour continuer";
    const screen = render(
      <PaperProvider>
        <ThemedDialog visible title={title} closeLabel="Close" onDismiss={onDismiss} content={null} />
      </PaperProvider>
    );

    const titleNode = screen.getByText(title);
    const closeButton = screen.getByRole("button", { name: "Close" });
    expect(titleNode.props.numberOfLines).toBeUndefined();
    expect(titleNode).toHaveStyle({ flex: 1, minWidth: 0, width: "auto" });
    expect(closeButton).toHaveStyle({ width: 48, height: 48, flexShrink: 0 });
    expect(closeButton).not.toHaveStyle({ position: "absolute" });
    fireEvent.press(closeButton);
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it("preserves the existing header for dialogs without a close button", () => {
    const screen = render(
      <PaperProvider><ThemedDialog visible title="Title" content={null} /></PaperProvider>
    );
    expect(screen.getByText("Title").props.numberOfLines).toBe(1);
    expect(screen.queryByRole("button", { name: "Close" })).toBeNull();
  });
});