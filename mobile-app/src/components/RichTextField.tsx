import React, { useEffect, useRef, type RefObject } from "react";
import { StyleSheet, View, type ScrollView } from "react-native";
import {
  BoldBridge,
  BulletListBridge,
  CoreBridge,
  HardBreakBridge,
  HeadingBridge,
  HEADING_ITEMS,
  HistoryBridge,
  ItalicBridge,
  LinkBridge,
  OrderedListBridge,
  RichText,
  Toolbar,
  useEditorBridge,
  useEditorContent,
  useScrollToCaret,
  DEFAULT_TOOLBAR_ITEMS
} from "@10play/tentap-editor";
import { Text } from "react-native-paper";

import { designTokens } from "../theme/tokens";
import { appFontFamilies } from "../theme/fonts";

const EMPTY_HTML = "<p></p>";

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\r\n?/g, "\n")
    .replace(/\n/g, "<br>");
}

function normalizeInitialContent(value: string): string {
  if (!value.trim()) {
    return EMPTY_HTML;
  }

  // Older mobile-authored descriptions were plain text. Wrap those as HTML so
  // opening and saving them in TenTap doesn't lose their literal characters.
  return /<(?:p|br|h[1-6]|strong|b|em|i|ul|ol|li|a)\b/i.test(value)
    ? value
    : `<p>${escapeHtml(value)}</p>`;
}

const supportedToolbarLabels = new Set(["Bold", "Italic", "Link", "Heading", "Ordered list", "Bullet list"]);
const toolbarItems = DEFAULT_TOOLBAR_ITEMS.filter((item) => supportedToolbarLabels.has(item.label ?? ""));
const headingItems = HEADING_ITEMS;
const bridgeExtensions = [
  CoreBridge,
  HistoryBridge,
  BoldBridge,
  ItalicBridge,
  HeadingBridge,
  BulletListBridge,
  OrderedListBridge,
  HardBreakBridge,
  LinkBridge.configureExtension({
    autolink: true,
    linkOnPaste: true,
    openOnClick: false,
    HTMLAttributes: {
      target: "_blank",
      rel: "noopener noreferrer"
    }
  })
];

export interface RichTextFieldProps {
  label: string;
  accessibilityLabel: string;
  value: string;
  onChange: (value: string) => void;
  scrollViewRef: RefObject<ScrollView | null>;
  editable?: boolean;
}

export function RichTextField({
  label,
  accessibilityLabel,
  value,
  onChange,
  scrollViewRef,
  editable = true
}: RichTextFieldProps): React.JSX.Element {
  const editor = useEditorBridge({
    initialContent: normalizeInitialContent(value),
    bridgeExtensions,
    dynamicHeight: true,
    editable,
    mergeStyles: true,
    parseOptions: { preserveWhitespace: "full" }
  });
  const content = useEditorContent(editor, { type: "html" });
  const lastSyncedValue = useRef(value);

  useScrollToCaret(editor, scrollViewRef as never);

  useEffect(() => {
    if (content === undefined) {
      return;
    }

    if (value !== lastSyncedValue.current) {
      lastSyncedValue.current = value;
      const nextContent = normalizeInitialContent(value);
      if (content !== nextContent) {
        editor.setContent(nextContent, { emitUpdate: false });
      }
      return;
    }

    const normalizedValue = normalizeInitialContent(value);
    if (content !== normalizedValue) {
      lastSyncedValue.current = content;
      onChange(content);
    }
  }, [content, editor, onChange, value]);

  return (
    <View style={styles.root}>
      <Text variant="bodyMedium" style={styles.label}>{label}</Text>
      <View style={styles.editorFrame}>
        <RichText editor={editor} style={styles.editor} accessibilityLabel={accessibilityLabel} />
      </View>
      {editable ? <Toolbar editor={editor} items={toolbarItems} headingItems={headingItems} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    gap: designTokens.spacing.xs
  },
  label: {
    color: "#222",
    fontFamily: appFontFamilies.general
  },
  editorFrame: {
    minHeight: 120,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "#222",
    borderRadius: designTokens.radius.md,
    overflow: "hidden"
  },
  editor: {
    minHeight: 120,
    paddingHorizontal: designTokens.spacing.sm,
    paddingVertical: designTokens.spacing.xs
  }
});