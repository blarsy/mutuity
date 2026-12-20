import type { Meta, StoryObj } from "@storybook/react-native";
import React, { useState } from "react";
import { View } from "react-native";
import { IntensityAmountField, type IntensityAmountFieldProps } from "./IntensityAmountField";
import "../i18n";

function Interactive(args: IntensityAmountFieldProps): React.JSX.Element {
  const [amount, setAmount] = useState(args.amount);
  return <View style={{ padding: 16 }}><IntensityAmountField {...args} amount={amount} onAmountChange={value => { setAmount(value); args.onAmountChange(value); }} /></View>;
}

const meta = {
  title: "Components/IntensityAmountField",
  component: IntensityAmountField,
  args: { amount: 550, amountLabel: "Tope amount", onAmountChange: () => {} },
  render: args => <Interactive {...args} />
} satisfies Meta<typeof IntensityAmountField>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Default: Story = {};
export const EmptyNeed: Story = { args: { amount: "" } };
export const OptionalResource: Story = { args: { amount: "", allowEmpty: true, minimum: 0 } };
export const Maximum: Story = { args: { amount: 20000 } };
export const ValidationError: Story = { args: { amount: "", error: true, helperText: "Set an amount before saving." } };