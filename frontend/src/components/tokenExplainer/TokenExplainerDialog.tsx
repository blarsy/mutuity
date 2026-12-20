import { useId } from "react";
import { Button, Dialog, DialogActions, DialogContent, DialogTitle, Stack, Typography } from "@mui/material";
import { useTranslation } from "react-i18next";

import { VerticalIntensityPicker } from "../VerticalIntensityPicker";

export interface TokenExplainerDialogProps {
  visible: boolean;
  onClose: () => void;
  amount?: number | undefined;
  testID?: string;
}

export function TokenExplainerDialog({ visible, onClose, amount, testID }: TokenExplainerDialogProps) {
  const { t } = useTranslation("contribution");
  const titleId = useId();
  if (!visible) return null;

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="sm" aria-labelledby={titleId}
      data-testid={testID} PaperProps={{ sx: { maxHeight: "90dvh" } }}>
      <DialogTitle id={titleId}>{t("topesGuide.title")}</DialogTitle>
      <DialogContent>
        <Stack spacing={2}>
          <Typography>{t("topesGuide.introduction")}</Typography>
          <Typography color="text.secondary" variant="body2">{t("topesGuide.examplesDisclaimer")}</Typography>
          <VerticalIntensityPicker readOnly amount={amount} />
          <Typography>{t("topesGuide.campaignInvitation")}</Typography>
        </Stack>
      </DialogContent>
      <DialogActions><Button onClick={onClose}>{t("topesGuide.closeButton")}</Button></DialogActions>
    </Dialog>
  );
}