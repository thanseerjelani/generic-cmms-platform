import { createElement, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';

import { Badge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { DialogModal } from '../../../components/ui/DialogModal';
import { Icon } from '../../../components/ui/Icon';
import { useAppTheme } from '../../../constants/theme';
import { documentsApi } from '../api/documents.api';
import type { DocumentItem } from '../types/document.types';
import {
  arrayBufferToBase64,
  arrayBufferToText,
  formatDocumentDate,
  formatFileSize,
  getDocumentTypeBadgeTone,
} from '../utils/documentUtils';

const IMAGE_TYPES = new Set(['PNG', 'JPG', 'JPEG']);
const TEXT_TYPES = new Set(['TXT', 'JSON', 'CSV']);

interface DocumentDetailModalProps {
  visible: boolean;
  document: DocumentItem | null;
  onClose: () => void;
}

export function DocumentDetailModal({
  visible,
  document,
  onClose,
}: DocumentDetailModalProps) {
  const theme = useAppTheme();
  const [previewUri, setPreviewUri] = useState<string | null>(null);
  const [previewText, setPreviewText] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [openingNative, setOpeningNative] = useState(false);
  const [openError, setOpenError] = useState<string | null>(null);

  const docType = (document?.document_type ?? '').toUpperCase();
  const isImage = IMAGE_TYPES.has(docType);
  const isText = TEXT_TYPES.has(docType);
  const isWebPdf = Platform.OS === 'web' && docType === 'PDF';
  const canInlinePreview = Boolean(visible && document && (isImage || isText || isWebPdf));
  const canOpenNative = Platform.OS !== 'web' && Boolean(document);

  useEffect(() => {
    setOpenError(null);
    setOpeningNative(false);

    if (!canInlinePreview || !document) {
      setPreviewUri(null);
      setPreviewText(null);
      setLoading(false);
      setError(null);
      return;
    }

    const controller = new AbortController();
    let objectUrl: string | null = null;

    setLoading(true);
    setError(null);
    setPreviewUri(null);
    setPreviewText(null);

    documentsApi
      .fetchDocumentBytes(document.id, controller.signal)
      .then((buffer) => {
        if (controller.signal.aborted) return;

        if (isText) {
          setPreviewText(arrayBufferToText(buffer));
          return;
        }

        const mime =
          document.content_type ||
          (isWebPdf ? 'application/pdf' : 'image/jpeg');

        if (Platform.OS === 'web' && typeof URL !== 'undefined') {
          const blob = new Blob([buffer], { type: mime });
          objectUrl = URL.createObjectURL(blob);
          setPreviewUri(objectUrl);
        } else {
          const base64 = arrayBufferToBase64(buffer);
          setPreviewUri(`data:${mime};base64,${base64}`);
        }
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setError('Could not load document preview.');
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      });

    return () => {
      controller.abort();
      if (objectUrl && typeof URL !== 'undefined') {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [canInlinePreview, document, isText, isWebPdf]);

  const handleOpenNative = async () => {
    if (!document) return;
    setOpeningNative(true);
    setOpenError(null);
    try {
      const buffer = await documentsApi.fetchDocumentBytes(document.id);
      const mime =
        document.content_type ||
        (docType === 'PDF' ? 'application/pdf' : 'application/octet-stream');
      const safeName =
        document.file_name.replace(/[^a-zA-Z0-9._-]/g, '_') ||
        `${document.id}.${docType.toLowerCase() || 'pdf'}`;

      const tempFile = new File(Paths.cache, safeName);
      tempFile.create({ overwrite: true });
      await tempFile.write(new Uint8Array(buffer));

      let previewed = false;
      try {
        if (await tempFile.canPreview({ mimeType: mime })) {
          await tempFile.preview({ title: document.title, mimeType: mime });
          previewed = true;
        }
      } catch {
        previewed = false;
      }

      if (!previewed) {
        if (await Sharing.isAvailableAsync()) {
          await Sharing.shareAsync(tempFile.uri, {
            mimeType: mime,
            dialogTitle: document.title,
          });
        } else {
          setOpenError('No viewer app is available on this device for this file.');
        }
      }
    } catch {
      setOpenError('Could not open this document. Please check your connection.');
    } finally {
      setOpeningNative(false);
    }
  };

  if (!document) return null;

  const badgeTone = getDocumentTypeBadgeTone(document.document_type);

  return (
    <DialogModal visible={visible} onClose={onClose} cardStyle={styles.modalCard}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}
      >
        <View style={styles.headerRow}>
          <Text
            style={[styles.title, { color: theme.colors.textPrimary }]}
            numberOfLines={2}
          >
            {document.title}
          </Text>
          <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
            <Text style={[styles.closeText, { color: theme.colors.textSecondary }]}>
              Close
            </Text>
          </TouchableOpacity>
        </View>

        <View style={styles.badgeRow}>
          <Badge label={document.document_type || 'FILE'} tone={badgeTone} mono />
          {document.category ? (
            <Badge label={document.category} tone="neutral" />
          ) : null}
          <Badge label={formatFileSize(document.file_size_bytes)} tone="neutral" />
        </View>

        <View
          style={[
            styles.previewBox,
            {
              backgroundColor: theme.colors.background,
              borderColor: theme.colors.cardBorder,
            },
          ]}
        >
          {!canInlinePreview ? (
            <View style={styles.previewPlaceholder}>
              <Icon name="file" size={30} color={theme.colors.primary} />
              <Text
                style={[styles.placeholderTitle, { color: theme.colors.textPrimary }]}
              >
                {docType === 'PDF'
                  ? 'Ready to open PDF'
                  : `${docType || 'File'} Document`}
              </Text>
              <Text
                style={[styles.placeholderSub, { color: theme.colors.textSecondary }]}
              >
                {canOpenNative
                  ? 'Tap below to view this file in your phone’s reader.'
                  : `Inline preview is not supported for ${docType || 'this'} files.`}
              </Text>

              {canOpenNative ? (
                <View style={styles.openBtnWrap}>
                  <Button
                    title={docType === 'PDF' ? 'Open PDF' : 'Open Document'}
                    size="md"
                    isLoading={openingNative}
                    onPress={() => void handleOpenNative()}
                  />
                </View>
              ) : null}

              {openError ? (
                <Text style={[styles.errorText, { color: theme.colors.dangerText }]}>
                  {openError}
                </Text>
              ) : null}
            </View>
          ) : loading ? (
            <View style={styles.previewPlaceholder}>
              <ActivityIndicator size="large" color={theme.colors.primary} />
              <Text
                style={[styles.placeholderSub, { color: theme.colors.textSecondary }]}
              >
                Loading preview...
              </Text>
            </View>
          ) : error ? (
            <View style={styles.previewPlaceholder}>
              <Text style={[styles.errorText, { color: theme.colors.dangerText }]}>
                {error}
              </Text>
            </View>
          ) : isImage && previewUri ? (
            <Image
              source={{ uri: previewUri }}
              style={styles.previewImage}
              resizeMode="contain"
            />
          ) : isText && previewText !== null ? (
            <ScrollView
              nestedScrollEnabled
              style={styles.textPreviewScroll}
              contentContainerStyle={styles.textPreviewContent}
            >
              <Text
                style={[styles.textPreview, { color: theme.colors.textPrimary }]}
              >
                {previewText}
              </Text>
            </ScrollView>
          ) : isWebPdf && previewUri ? (
            createElement('iframe', {
              src: previewUri,
              title: document.title,
              style: {
                width: '100%',
                height: 360,
                border: 'none',
                borderRadius: 8,
              },
            })
          ) : null}
        </View>

        <View
          style={[
            styles.metaCard,
            {
              backgroundColor: theme.colors.background,
              borderColor: theme.colors.cardBorder,
            },
          ]}
        >
          <Text style={[styles.metaRow, { color: theme.colors.textSecondary }]}>
            File:{' '}
            <Text style={[styles.metaValue, { color: theme.colors.textPrimary }]}>
              {document.file_name}
            </Text>
          </Text>
          <Text style={[styles.metaRow, { color: theme.colors.textSecondary }]}>
            Added: {formatDocumentDate(document.created_at)}
            {document.uploaded_by_name ? ` by ${document.uploaded_by_name}` : ''}
          </Text>
          {document.description?.trim() ? (
            <Text style={[styles.description, { color: theme.colors.textSecondary }]}>
              {document.description.trim()}
            </Text>
          ) : null}
          {document.related_assets.length > 0 ? (
            <View style={styles.assetsWrap}>
              <Text style={[styles.metaRow, { color: theme.colors.textSecondary }]}>
                Machines:
              </Text>
              <View style={styles.tagRow}>
                {document.related_assets.map((asset) => (
                  <Badge
                    key={asset.id}
                    label={`${asset.name} (${asset.asset_code})`}
                    tone="primary"
                  />
                ))}
              </View>
            </View>
          ) : null}
          {document.tags.length > 0 ? (
            <View style={styles.tagRow}>
              {document.tags.map((tag) => (
                <Badge key={tag} label={`#${tag}`} tone="neutral" />
              ))}
            </View>
          ) : null}
        </View>
      </ScrollView>
    </DialogModal>
  );
}

const styles = StyleSheet.create({
  modalCard: {
    maxHeight: '88%',
  },
  scrollContent: {
    gap: 12,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 8,
  },
  title: {
    flex: 1,
    fontSize: 18,
    fontWeight: '700',
  },
  closeBtn: {
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  closeText: {
    fontSize: 14,
    fontWeight: '600',
  },
  badgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  previewBox: {
    borderWidth: 1,
    borderRadius: 12,
    overflow: 'hidden',
    minHeight: 160,
    justifyContent: 'center',
  },
  previewPlaceholder: {
    padding: 24,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  placeholderTitle: {
    fontSize: 15,
    fontWeight: '700',
    textAlign: 'center',
  },
  placeholderSub: {
    fontSize: 12,
    textAlign: 'center',
  },
  openBtnWrap: {
    width: '100%',
    marginTop: 4,
  },
  errorText: {
    fontSize: 13,
    fontWeight: '600',
    textAlign: 'center',
  },
  previewImage: {
    width: '100%',
    height: 260,
  },
  textPreviewScroll: {
    maxHeight: 240,
  },
  textPreviewContent: {
    padding: 12,
  },
  textPreview: {
    fontSize: 12,
    fontFamily: 'monospace',
    lineHeight: 18,
  },
  metaCard: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    gap: 6,
  },
  metaRow: {
    fontSize: 12,
  },
  metaValue: {
    fontWeight: '600',
  },
  description: {
    fontSize: 13,
    marginTop: 2,
  },
  assetsWrap: {
    gap: 4,
    marginTop: 2,
  },
  tagRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 2,
  },
});
