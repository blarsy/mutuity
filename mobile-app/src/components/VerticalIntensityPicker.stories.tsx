import type { Meta, StoryObj } from "@storybook/react-native";
import React, { useEffect, useMemo, useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, View } from "react-native";
import { MD3DarkTheme, PaperProvider, useTheme } from "react-native-paper";
import { I18nextProvider, useTranslation } from "react-i18next";

import i18n from "../i18n";
import { mutuityTheme } from "../theme/theme";
import { VerticalIntensityPicker, type IntensityZone, type VerticalIntensityPickerProps } from "./VerticalIntensityPicker";

function EditableIntensityPicker(props: VerticalIntensityPickerProps): React.JSX.Element {
  return <VerticalIntensityPicker {...props} />;
}

const meta = {
  title: "Components/VerticalIntensityPicker",
  component: EditableIntensityPicker,
  args: {
    value: "sharing",
    amount: 550,
    amountLabel: "Tope amount",
    onChange: () => {},
    onAmountChange: () => {}
  },
  argTypes: {
    value: { control: "select", options: ["leg_up", "sharing", "commitment", "rare_contribution"] },
    onChange: { action: "intensity changed" },
    onAmountChange: { action: "amount changed" }
  }
} satisfies Meta<typeof EditableIntensityPicker>;

export default meta;
type Story = StoryObj<typeof meta>;

function InteractivePicker(args: VerticalIntensityPickerProps): React.JSX.Element {
  const theme = useTheme();
  const { t } = useTranslation("us2");
  const [value, setValue] = useState<IntensityZone>(args.value);
  const [amount, setAmount] = useState<number | string>(args.amount);
  useEffect(() => { setValue(args.value); setAmount(args.amount); }, [args.value, args.amount]);

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: theme.colors.background }} behavior={Platform.OS === "ios" ? "padding" : "height"}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 16, flexGrow: 1 }}>
        <View style={{ width: "100%", maxWidth: 480, alignSelf: "center" }}>
          <VerticalIntensityPicker
            {...args}
            amountLabel={t("needTokenAmountLabel")}
            value={value}
            amount={amount}
            onChange={(zone, position) => { setValue(zone); args.onChange(zone, position); }}
            onAmountChange={nextAmount => { setAmount(nextAmount); args.onAmountChange(nextAmount); }}
          />
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function FrenchPicker(args: VerticalIntensityPickerProps): React.JSX.Element {
  const french = useMemo(() => i18n.cloneInstance({ lng: "fr", initAsync: false }), []);
  return <I18nextProvider i18n={french}><InteractivePicker {...args} /></I18nextProvider>;
}

export const Default = { render: args => <InteractivePicker {...args} /> } satisfies Story;
export const LegUp: Story = { args: { value: "leg_up", amount: 50 }, render: Default.render };
export const Commitment: Story = { args: { value: "commitment", amount: 3000 }, render: Default.render };
export const RareContribution: Story = { args: { value: "rare_contribution", amount: 12500 }, render: Default.render };
export const EmptyAmount: Story = { args: { value: "leg_up", amount: "" }, render: Default.render };
export const MaximumAmount: Story = { args: { value: "rare_contribution", amount: 20000 }, render: Default.render };
export const ValidationError: Story = {
  args: { value: "leg_up", amount: 0, error: true, helperText: "Enter an amount between 1 and 20,000 Topes." },
  render: Default.render
};
export const French: Story = { render: args => <FrenchPicker {...args} /> };
export const Dark: Story = {
  render: args => <PaperProvider theme={{ ...mutuityTheme, dark: true, colors: MD3DarkTheme.colors }}><InteractivePicker {...args} /></PaperProvider>
};