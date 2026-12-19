import { useState } from "react";
import { Box, Stack, Typography } from "@mui/material";
import type { Meta, StoryObj } from "@storybook/react";
import { expect, userEvent, within } from "@storybook/test";
import { getAmountForIntensityPosition, VerticalIntensityPicker } from "../components/VerticalIntensityPicker";
import type { IntensityZone } from "../components/IntensityPicker";

function InteractiveExample({ initialValue = "leg_up" }: { initialValue?: IntensityZone }) {
  const [value, setValue] = useState<IntensityZone>(initialValue);
  const [amount, setAmount] = useState<number | "">(getAmountForIntensityPosition(initialValue, 0.5));
  const [position, setPosition] = useState<number | null>(0.5);

  return (
    <Box sx={{ maxWidth: 480, p: 3 }}>
      <Stack spacing={2}>
        <VerticalIntensityPicker
          value={value}
          amount={amount}
          amountLabel="Suggested Topes amount"
          onChange={(zone, nextPosition) => { setValue(zone); setPosition(nextPosition); }}
          onAmountChange={setAmount}
        />
        <Typography variant="body2" data-testid="selected-zone">{value}</Typography>
        <Typography variant="body2" data-testid="selected-position">Position: {position === null ? "—" : position.toFixed(2)}</Typography>
        <Typography variant="body2" data-testid="selected-amount">Amount: {amount || "—"} Topes</Typography>
      </Stack>
    </Box>
  );
}

const meta: Meta<typeof InteractiveExample> = {
  title: "Components/Vertical Intensity Picker",
  component: InteractiveExample,
  parameters: { appShell: false },
  args: { initialValue: "leg_up" },
  argTypes: {
    initialValue: { control: "select", options: ["leg_up", "sharing", "commitment", "rare_contribution"] }
  }
};

export default meta;
type Story = StoryObj<typeof meta>;

export const Interactive: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const rows = canvas.getAllByRole("button");
    const zones = ["leg_up", "sharing", "commitment", "rare_contribution"];
    for (let index = 0; index < rows.length; index += 1) {
      await userEvent.click(rows[index]);
      await expect(canvas.getByTestId("selected-zone")).toHaveTextContent(zones[index]);
      await expect(rows[index]).toHaveAttribute("aria-pressed", "true");
    }
    rows[0].focus();
    await userEvent.keyboard("{Enter}");
    await expect(canvas.getByTestId("selected-zone")).toHaveTextContent("leg_up");
    rows[0].blur();
  }
};