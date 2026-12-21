import type { ElementType } from "react";
import { Box, ButtonBase, Stack, TextField, Typography, useTheme } from "@mui/material";
import CoffeeIcon from "@mui/icons-material/Coffee";
import { useTranslation } from "react-i18next";
import type { IntensityZone } from "./IntensityPicker";

function IntensityAssetIcon({ src }: { src: string }) {
  const theme = useTheme();
  return (
    <Box
      component="img"
      src={src}
      alt=""
      width={20}
      height={20}
      sx={{
        display: "block",
        filter: theme.palette.mode === "dark" ? "brightness(0) invert(1)" : "brightness(0)",
        opacity: 0.85
      }}
    />
  );
}

// Illustrative placeholders; these are not intended as valuation guidance yet.
const STAGES: Array<{ zone: IntensityZone; color: string; icons: Array<ElementType | string> }> = [
  { zone: "leg_up", color: "#fef0e3", icons: [CoffeeIcon, "/intensities/socks.svg", "/intensities/utensils.svg"] },
  { zone: "sharing", color: "#ffb873", icons: ["/intensities/beer.svg", "/intensities/shirt.svg", "/intensities/mug.svg"] },
  { zone: "commitment", color: "#ff770c", icons: ["/intensities/bottle-wine.svg", "/intensities/dressshirt.svg", "/intensities/cooking-pot.svg"] },
  { zone: "rare_contribution", color: "#ff4401", icons: ["/intensities/bottle-liquor.svg", "/intensities/jacket.svg", "/intensities/microwave.svg"] }
];

const TOKEN_RANGES: Record<IntensityZone, readonly [number, number]> = {
  leg_up: [1, 99],
  sharing: [100, 999],
  commitment: [1000, 4999],
  rare_contribution: [5000, 20000]
};

const POSITION_INDICATOR_COLOR = "#000";

export function getIntensityZoneForAmount(amount: number): IntensityZone {
  if (amount < 100) return "leg_up";
  if (amount < 1000) return "sharing";
  if (amount < 5000) return "commitment";
  return "rare_contribution";
}

export function getAmountForIntensityPosition(zone: IntensityZone, position: number): number {
  const [minimum, maximum] = TOKEN_RANGES[zone];
  const boundedPosition = Math.min(1, Math.max(0, position));
  return Math.round(minimum + boundedPosition * (maximum - minimum));
}

export function getIntensityPositionForAmount(zone: IntensityZone, amount: number): number {
  const [minimum, maximum] = TOKEN_RANGES[zone];
  return Math.min(1, Math.max(0, (amount - minimum) / (maximum - minimum)));
}

export function getIntensityRangeLabel(zone: IntensityZone): string {
  const [minimum, maximum] = TOKEN_RANGES[zone];
  return `${minimum}–${maximum}`;
}

export interface VerticalIntensityPickerProps {
  readOnly?: false;
  value: IntensityZone;
  amount: number | "";
  amountLabel: string;
  onChange: (zone: IntensityZone, position: number) => void;
  onAmountChange: (amount: number | "") => void;
  error?: boolean;
  helperText?: string;
  onBlur?: () => void;
}

export interface ReadOnlyVerticalIntensityPickerProps {
  readOnly: true;
  amount?: number | undefined;
  amountLabel?: string | undefined;
}

/** Editable amount scale or a non-interactive illustration of an optional amount. */
export function VerticalIntensityPicker(props: VerticalIntensityPickerProps | ReadOnlyVerticalIntensityPickerProps) {
  const { t } = useTranslation("resources");
  const theme = useTheme();
  const readOnly = props.readOnly === true;
  const amount = typeof props.amount === "number" && Number.isFinite(props.amount) ? props.amount : "";
  const value = readOnly ? (amount === "" ? null : getIntensityZoneForAmount(amount)) : props.value;
  const [minimum, maximum] = TOKEN_RANGES[value ?? "leg_up"];
  const position = value !== null && amount !== "" ? getIntensityPositionForAmount(value, amount) : null;

  const handleSelect = (zone: IntensityZone, event: React.MouseEvent<HTMLButtonElement>) => {
    if (props.readOnly) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    const position = event.detail === 0 || bounds.height <= 0
      ? 0.5
      : Math.min(1, Math.max(0, (event.clientY - bounds.top) / bounds.height));
    props.onChange(zone, position);
    props.onAmountChange(getAmountForIntensityPosition(zone, position));
  };

  const handleAmountChange = (raw: string) => {
    if (props.readOnly) return;
    if (raw === "") {
      props.onAmountChange("");
      return;
    }

    const nextAmount = Number(raw);
    props.onAmountChange(nextAmount);
    if (Number.isFinite(nextAmount) && nextAmount > 0) {
      const nextZone = getIntensityZoneForAmount(nextAmount);
      props.onChange(nextZone, getIntensityPositionForAmount(nextZone, nextAmount));
    }
  };

  return (
    <Stack>
      <Stack spacing={1.5} sx={{ width: "100%", alignItems: "center" }} direction="row">
        {(!readOnly || amount !== "") && <TextField
          label={props.amountLabel ?? t("intensity.amountLabel")}
          type={readOnly ? "text" : "number"}
          size="small"
          value={amount}
          {...(!props.readOnly ? { onChange: (event: React.ChangeEvent<HTMLInputElement>) => handleAmountChange(event.target.value), onBlur: props.onBlur, error: props.error } : {})}
          helperText={readOnly
            ? amount !== "" && (amount < 1 || amount > 20000) ? t(amount < 1 ? "intensity.belowScale" : "intensity.aboveScale") : undefined
            : props.error && props.helperText ? props.helperText : undefined}
          inputProps={readOnly ? { readOnly: true } : { min: minimum, max: maximum, step: 1 }}
          sx={{ flexBasis: "15rem", "& .MuiInputBase-input": { fontSize: "1.35rem", fontWeight: 700 } }}
        />}
        <Stack role="group" aria-label={t(readOnly ? "intensity.scaleLabel" : "intensity.pickerLabel")} sx={{ width: "100%" }}>
          {STAGES.map(({ zone, color, icons }, index) => {
            const selected = value === zone;
            const indicatorPosition = selected ? position : null;
            const topWidth = 20 + index * 20;
            const bottomWidth = topWidth + 20;
            const [zoneMinimum, zoneMaximum] = TOKEN_RANGES[zone];
            const markerWidthPercent = indicatorPosition === null ? 0 : topWidth + (bottomWidth - topWidth) * indicatorPosition;

            return (
              <Stack
                key={zone}
                data-testid={`intensity-stage-${zone}`}
                direction="row"
                alignItems="stretch"
                sx={{
                  borderRadius: 1,
                  bgcolor: selected ? "action.selected" : "transparent",
                  minHeight: 80,
                  transition: "background-color 120ms ease"
                }}
              >
                <Box sx={{ alignItems: "flex-start", display: "flex", flex: "0 0 45px", justifyContent: "flex-end", pb: 0.5, pr: 0.75, pt: 0.5 }}>
                  <Typography data-testid="intensity-minimum" color="text.secondary" sx={{ fontWeight: 700, textAlign: "right", pr: 0.75 }} variant="caption">
                    {zoneMinimum}
                  </Typography>
                </Box>
                <Box sx={{ alignSelf: "stretch", display: "flex", flex: "0 0 76px", left: -5, minWidth: 0, position: "relative" }}>
                  <Box
                    component={readOnly ? "div" : ButtonBase}
                    {...(readOnly ? { "aria-hidden": true } : {
                      "aria-label": t("intensity.scaleClickLabel", { level: t(`intensity.${zone}`), min: zoneMinimum, max: zoneMaximum }),
                      "aria-pressed": selected,
                      onClick: (event: React.MouseEvent<HTMLButtonElement>) => handleSelect(zone, event)
                    })}
                    sx={{
                      alignSelf: "stretch",
                      cursor: readOnly ? "default" : "pointer",
                      flex: 1,
                      filter: `drop-shadow(1px 0 0 ${theme.palette.text.primary}) drop-shadow(-1px 0 0 ${theme.palette.text.primary}) drop-shadow(0 1px 0 ${theme.palette.text.primary}) drop-shadow(0 -1px 0 ${theme.palette.text.primary})`,
                      justifyContent: "flex-start",
                      px: 1,
                      position: "relative",
                      "&:hover": { bgcolor: "transparent" },
                      "&.Mui-focusVisible": { outline: "2px solid", outlineColor: "primary.main", outlineOffset: -2 }
                    }}
                  >
                      <Box sx={{ height: "100%", position: "relative", width: "100%" }}>
                      <Box sx={{
                        backgroundColor: color,
                        clipPath: `polygon(0 0, ${topWidth}% 0, ${bottomWidth}% 100%, 0 100%)`,
                        height: "100%",
                        width: "100%"
                      }} />
                      {indicatorPosition !== null && (
                        <Box
                          data-testid="intensity-click-indicator"
                          data-position-percent={indicatorPosition * 100}
                          data-indicator-color={POSITION_INDICATOR_COLOR}
                          sx={{
                            height: 20,
                            left: 0,
                            position: "absolute",
                            top: `${indicatorPosition * 100}%`,
                            transform: "translateY(-50%)",
                            width: `${markerWidthPercent}%`
                          }}
                        >
                          <Box
                            aria-hidden="true"
                            data-testid="intensity-click-line-halo"
                            sx={{
                              backgroundColor: "#fff",
                              height: 8,
                              left: 8,
                              position: "absolute",
                              top: "50%",
                              transform: "translateY(-50%)",
                              width: "calc(100% - 8px)"
                            }}
                          />
                          <Box
                            aria-hidden="true"
                            sx={{
                              backgroundColor: POSITION_INDICATOR_COLOR,
                              height: 4,
                              left: 8,
                              position: "absolute",
                              top: "50%",
                              transform: "translateY(-50%)",
                              width: "calc(100% - 8px)"
                            }}
                          />
                          <Box
                            aria-hidden="true"
                            data-testid="intensity-click-arrowhead-halo"
                            sx={{
                              backgroundColor: "#fff",
                              clipPath: "polygon(0 0, 100% 50%, 0 100%)",
                              height: 20,
                              left: -5,
                              position: "absolute",
                              top: "50%",
                              transform: "translateY(-50%)",
                              width: 18
                            }}
                          />
                          <Box
                            aria-hidden="true"
                            data-testid="intensity-click-arrowhead"
                            data-indicator-color={POSITION_INDICATOR_COLOR}
                            sx={{
                              backgroundColor: POSITION_INDICATOR_COLOR,
                              clipPath: "polygon(0 0, 100% 50%, 0 100%)",
                              height: 12,
                              left: -4,
                              position: "absolute",
                              top: "50%",
                              transform: "translateY(-50%)",
                              width: 12
                            }}
                          />
                        </Box>
                      )}
                    </Box>
                  </Box>
                </Box>
                <Stack sx={{ flex: 1, minWidth: 0, px: 1.5, py: 1 }} spacing={0.5}>
                  <Stack direction={{ xs: "column", sm: "row" }} alignItems={{ xs: "flex-start", sm: "baseline" }} spacing={{ xs: 0, sm: 1 }}>
                    <Typography component="span" sx={{ flexShrink: 0, fontWeight: selected ? 700 : 500, whiteSpace: "nowrap" }}>
                      {t(`intensity.${zone}`)}
                    </Typography>
                    <Typography component="span" variant="caption" color="text.secondary">
                      {t(`intensity.examples.${zone}`)}
                    </Typography>
                  </Stack>
                  <Stack direction="row" alignItems="center" spacing={{ xs: 1.5, sm: 2.5 }} sx={{ color: "text.primary", width: "100%" }}>
                    <Stack aria-hidden="true" direction="row" spacing={{ xs: 1.5, sm: 2.5 }}>
                      {icons.map((icon, iconIndex) => {
                        if (typeof icon === "string") {
                          return <IntensityAssetIcon key={iconIndex} src={icon} />;
                        }
                        const Icon = icon;
                        return <Icon key={iconIndex} fontSize="small" />;
                      })}
                    </Stack>
                    <Stack direction="row" alignItems="center" spacing={0.5} sx={{ ml: "auto", whiteSpace: "nowrap" }}>
                      <IntensityAssetIcon src="/intensities/clock.svg" />
                      <Typography component="span" variant="caption" color="text.secondary">
                        {t(`intensity.duration.${zone}`)}
                      </Typography>
                    </Stack>
                  </Stack>
                </Stack>
              </Stack>
            );
          })}
          {!readOnly && <Typography color="text.secondary" variant="body2">
            {t("intensity.pickerInstructions")}
          </Typography>}
        </Stack>
      </Stack>
    </Stack>
  );
}