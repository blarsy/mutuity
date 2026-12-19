import { useState, type ElementType } from "react";
import { Box, ButtonBase, Stack, Typography } from "@mui/material";
import CoffeeIcon from "@mui/icons-material/Coffee";
import CheckCircleIcon from "@mui/icons-material/CheckCircle";
import { useTranslation } from "react-i18next";
import type { IntensityZone } from "./IntensityPicker";

function IntensityAssetIcon({ src }: { src: string }) {
  return <Box component="img" src={src} alt="" width={20} height={20} sx={{ display: "block", opacity: 0.7 }} />;
}

// Illustrative placeholders; these are not intended as valuation guidance yet.
const STAGES: Array<{ zone: IntensityZone; color: string; icons: Array<ElementType | string> }> = [
  { zone: "leg_up", color: "#fef0e3", icons: [CoffeeIcon, "/intensities/socks.svg", "/intensities/utensils.svg"] },
  { zone: "sharing", color: "#ffb873", icons: ["/intensities/beer.svg", "/intensities/shirt.svg", "/intensities/mug.svg"] },
  { zone: "commitment", color: "#ff770c", icons: ["/intensities/bottle-wine.svg", "/intensities/dressshirt.svg", "/intensities/cooking-pot.svg"] },
  { zone: "rare_contribution", color: "#ff4401", icons: ["/intensities/bottle-liquor.svg", "/intensities/jacket.svg", "/intensities/microwave.svg"] }
];

export interface VerticalIntensityPickerProps {
  value: IntensityZone;
  onChange: (zone: IntensityZone, position: number) => void;
}

/** Controlled selector reporting the selected zone and normalized click height (0 top, 1 bottom). */
export function VerticalIntensityPicker({ value, onChange }: VerticalIntensityPickerProps) {
  const { t } = useTranslation("resources");
  const [clickPosition, setClickPosition] = useState<{ zone: IntensityZone; position: number } | null>(null);

  const handleSelect = (zone: IntensityZone, event: React.MouseEvent<HTMLButtonElement>) => {
    const bounds = event.currentTarget.getBoundingClientRect();
    const position = event.detail === 0 || bounds.height <= 0
      ? 0.5
      : Math.min(1, Math.max(0, (event.clientY - bounds.top) / bounds.height));
    setClickPosition({ zone, position });
    onChange(zone, position);
  };

  return (
    <Stack role="group" aria-label={t("intensity.pickerLabel")} sx={{ width: "100%" }}>
      {STAGES.map(({ zone, color, icons }, index) => {
        const selected = value === zone;
        const indicatorPosition = clickPosition?.zone === zone ? clickPosition.position : null;
        const topWidth = 20 + index * 20;
        const bottomWidth = topWidth + 20;

        return (
          <ButtonBase
            key={zone}
            aria-pressed={selected}
            onClick={event => handleSelect(zone, event)}
            sx={{
              alignItems: "stretch",
              borderRadius: 2,
              color: "text.primary",
              justifyContent: "flex-start",
              minHeight: 88,
              textAlign: "left",
              width: "100%",
              ...(selected && { bgcolor: "action.selected" }),
              "&:hover": { bgcolor: "action.hover" },
              "&.Mui-focusVisible": { outline: "2px solid", outlineColor: "primary.main", outlineOffset: 2 }
            }}
          >
            <Box aria-hidden="true" sx={{ alignSelf: "stretch", flex: "0 0 64px", pl: 1, position: "relative" }}>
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
                  sx={{
                    backgroundColor: "common.white",
                    border: "1px solid",
                    borderColor: "common.black",
                    borderRadius: "50%",
                    height: 18,
                    left: 8,
                    position: "absolute",
                    top: `${indicatorPosition * 100}%`,
                    transform: "translateY(-50%)",
                    width: 18
                  }}
                />
              )}
            </Box>
            <Stack sx={{ flex: 1, minWidth: 0, px: 2, py: 1.5 }} spacing={0.75}>
              <Typography component="span" sx={{ fontWeight: selected ? 700 : 600 }}>
                {t(`intensity.${zone}`)}
              </Typography>
              <Stack direction="row" alignItems="center" spacing={{ xs: 1.5, sm: 2.5 }} sx={{ color: "text.secondary", width: "100%" }}>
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
                  <Box component="img" src="/intensities/clock.svg" alt="" aria-hidden="true" width={20} height={20} sx={{ display: "block", opacity: 0.7 }} />
                  <Typography component="span" variant="caption" color="text.secondary">
                    {t(`intensity.duration.${zone}`)}
                  </Typography>
                </Stack>
              </Stack>
            </Stack>
            {selected && <CheckCircleIcon aria-hidden="true" color="primary" sx={{ alignSelf: "center", mr: 2 }} />}
          </ButtonBase>
        );
      })}
    </Stack>
  );
}