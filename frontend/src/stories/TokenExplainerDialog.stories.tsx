import { useState } from "react";
import { Button } from "@mui/material";
import type { Meta, StoryObj } from "@storybook/react";

import { TokenExplainerDialog } from "../components/tokenExplainer/TokenExplainerDialog";

function GuideExample({ amount }: { amount?: number | undefined }) {
  const [visible, setVisible] = useState(true);
  return (
    <>
      <Button onClick={() => setVisible(true)}>Open token guide</Button>
      <TokenExplainerDialog visible={visible} onClose={() => setVisible(false)} amount={amount} />
    </>
  );
}

const meta = {
  title: "Components/Token Explainer Dialog",
  component: GuideExample,
  parameters: { appShell: false }
} satisfies Meta<typeof GuideExample>;

export default meta;
type Story = StoryObj<typeof meta>;

export const WithoutAmount: Story = {};
export const WithAmount: Story = { args: { amount: 550 } };
export const AboveScale: Story = { args: { amount: 25000 } };