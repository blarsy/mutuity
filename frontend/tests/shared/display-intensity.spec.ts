import { getDisplayIntensityLabel } from "../../src/features/shared/displayIntensity";

describe("getDisplayIntensityLabel", () => {
  const translate = (key: string) => key;

  it.each([
    ["LEG_UP", "form.intensityLegUp"],
    ["SHARING", "form.intensitySharing"],
    ["COMMITMENT", "form.intensityCommitment"],
    ["RARE_CONTRIBUTION", "form.intensityRareContribution"],
    ["leg_up", "form.intensityLegUp"]
  ] as const)("translates %s", (intensity, expectedLabel) => {
    expect(getDisplayIntensityLabel(intensity, translate)).toBe(expectedLabel);
  });
});