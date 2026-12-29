import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';

import { Button } from '../../../components/ui/Button';
import { THEME, useAppTheme, type Theme } from '../../../constants/theme';
import type {
  WorkOrderCheckpointEvidence,
  WorkOrderCheckpointResponse,
} from '../types/execution.types';
import type { WorkOrderCheckpointSnapshot } from '../types/workOrder.types';
import {
  matchesNumericExpected,
  matchesTextExpected,
  parseBooleanExpected,
} from '../utils/conformity';
import { CameraEvidenceModal } from './CameraEvidenceModal';

export interface LocalCheckpointDraft {
  booleanValue: boolean | null;
  numericValue: string;
  textValue: string;
  remarks: string;
  dirty: boolean;
}

interface CheckpointExecutionCardProps {
  rule: WorkOrderCheckpointSnapshot;
  checklistTemplateVersionId: string;
  stepNumber: number;
  persisted: WorkOrderCheckpointResponse | undefined;
  draft: LocalCheckpointDraft;
  evidence: WorkOrderCheckpointEvidence[];
  isEditable: boolean;
  hasMissingError: boolean;
  embedded?: boolean;
  showTopDivider?: boolean;
  isUploadingEvidence: boolean;
  deletingEvidenceId: string | null;
  onChange: (patch: Partial<LocalCheckpointDraft>) => void;
  onUploadPhoto: (photo: {
    checklistTemplateVersionId: string;
    templateCheckpointId: string;
    uri: string;
    fileName: string;
    mimeType: string;
  }) => Promise<void>;
  onDeleteEvidence: (evidenceId: string) => Promise<void>;
}

function evaluateDraftConformity(
  rule: WorkOrderCheckpointSnapshot,
  draft: LocalCheckpointDraft
): 'unanswered' | 'conforming' | 'non_conforming' {
  if (rule.response_type === 'BOOLEAN') {
    if (draft.booleanValue === null) return 'unanswered';
    const expected = parseBooleanExpected(rule.expected_value) ?? true;
    return draft.booleanValue === expected ? 'conforming' : 'non_conforming';
  }
  if (rule.response_type === 'NUMERIC') {
    const trimmed = draft.numericValue.trim();
    if (!trimmed) return 'unanswered';
    const num = Number(trimmed);
    if (Number.isNaN(num)) return 'non_conforming';
    return matchesNumericExpected(num, rule.expected_value) ? 'conforming' : 'non_conforming';
  }
  const trimmed = draft.textValue.trim();
  if (!trimmed) return 'unanswered';
  return matchesTextExpected(trimmed, rule.expected_value) ? 'conforming' : 'non_conforming';
}

export const CheckpointExecutionCard: React.FC<CheckpointExecutionCardProps> = ({
  rule,
  checklistTemplateVersionId,
  stepNumber,
  persisted,
  draft,
  evidence,
  isEditable,
  hasMissingError,
  embedded = false,
  showTopDivider = false,
  isUploadingEvidence,
  deletingEvidenceId,
  onChange,
  onUploadPhoto,
  onDeleteEvidence,
}) => {
  const theme = useAppTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const conformity = evaluateDraftConformity(rule, draft);
  const isAnswered = conformity !== 'unanswered';

  const photoPolicy = rule.photo_evidence_policy ?? 'DISABLED';
  const videoPolicy = rule.video_evidence_policy ?? 'DISABLED';
  const documentPolicy = rule.document_evidence_policy ?? 'DISABLED';

  const photoCount = evidence.filter((e) => e.evidence_type === 'PHOTO').length;
  const videoCount = evidence.filter((e) => e.evidence_type === 'VIDEO').length;
  const docCount = evidence.filter((e) => e.evidence_type === 'DOCUMENT').length;

  const missingRequiredPhoto = photoPolicy === 'REQUIRED' && photoCount === 0;
  const showEvidenceSection =
    photoPolicy !== 'DISABLED' ||
    videoPolicy !== 'DISABLED' ||
    documentPolicy !== 'DISABLED' ||
    evidence.length > 0;

  const borderStyle = embedded
    ? hasMissingError && !isAnswered
      ? { borderLeftWidth: 3, borderLeftColor: theme.colors.warning }
      : conformity === 'non_conforming'
        ? { borderLeftWidth: 3, borderLeftColor: theme.colors.danger }
        : conformity === 'conforming'
          ? { borderLeftWidth: 3, borderLeftColor: theme.colors.success }
          : null
    : hasMissingError && !isAnswered
      ? { borderColor: theme.colors.warning, borderWidth: 1.5 }
      : conformity === 'non_conforming'
        ? { borderColor: theme.colors.dangerBorder, borderWidth: 1.5 }
        : conformity === 'conforming'
          ? { borderColor: theme.colors.successBorder, borderWidth: 1.5 }
          : null;

  const handleConfirmPhoto = async (photo: { uri: string; fileName: string; mimeType: string }) => {
    setUploadError(null);
    try {
      await onUploadPhoto({
        checklistTemplateVersionId,
        templateCheckpointId: rule.template_checkpoint_id,
        uri: photo.uri,
        fileName: photo.fileName,
        mimeType: photo.mimeType,
      });
      setCameraOpen(false);
    } catch {
      setUploadError('Unable to upload photo. Please check your connection and try again.');
    }
  };

  return (
    <View
      style={[
        embedded ? styles.embeddedRow : styles.card,
        embedded && showTopDivider && styles.embeddedDivider,
        borderStyle,
      ]}
    >
      {/* Header Row */}
      <View style={styles.headerRow}>
        <View style={styles.stepPill}>
          <Text style={styles.stepText}>{String(stepNumber).padStart(2, '0')}</Text>
        </View>

        <View
          style={[
            styles.reqBadge,
            rule.is_required ? styles.reqBadgeMandatory : styles.reqBadgeOptional,
          ]}
        >
          <Text
            style={[
              styles.reqBadgeText,
              rule.is_required ? styles.reqBadgeTextMandatory : styles.reqBadgeTextOptional,
            ]}
          >
            {rule.is_required ? 'Required' : 'Optional'}
          </Text>
        </View>

        {draft.dirty ? (
          <View style={styles.unsavedBadge}>
            <Text style={styles.unsavedBadgeText}>Unsaved</Text>
          </View>
        ) : persisted ? (
          <View style={styles.savedBadge}>
            <Text style={styles.savedBadgeText}>Saved</Text>
          </View>
        ) : null}

        {hasMissingError && !isAnswered ? (
          <View style={styles.missingBadge}>
            <Text style={styles.missingBadgeText}>Missing</Text>
          </View>
        ) : null}
      </View>

      {/* Prompt & Instructions */}
      <Text style={styles.prompt}>{rule.prompt}</Text>
      {rule.instructions ? <Text style={styles.instructions}>{rule.instructions}</Text> : null}

      {rule.expected_value || rule.unit ? (
        <View style={styles.targetRow}>
          <Text style={styles.targetText}>
            Target: {rule.expected_value || 'Any'}
            {rule.unit ? ` (${rule.unit})` : ''}
          </Text>
          {isAnswered ? (
            <Text
              style={[
                styles.conformityText,
                conformity === 'conforming' ? styles.conformityOk : styles.conformityBad,
              ]}
            >
              {conformity === 'conforming' ? 'Within target' : 'Outside target'}
            </Text>
          ) : null}
        </View>
      ) : null}

      {/* Input Controls */}
      {rule.response_type === 'BOOLEAN' ? (
        <View style={styles.booleanRow}>
          <TouchableOpacity
            activeOpacity={0.8}
            disabled={!isEditable}
            onPress={() => onChange({ booleanValue: true })}
            style={[
              styles.booleanBtn,
              draft.booleanValue === true && styles.booleanBtnPass,
              !isEditable && styles.readOnlyControl,
            ]}
          >
            <Text
              style={[
                styles.booleanText,
                draft.booleanValue === true && styles.booleanTextPass,
              ]}
            >
              Yes / Pass
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            activeOpacity={0.8}
            disabled={!isEditable}
            onPress={() => onChange({ booleanValue: false })}
            style={[
              styles.booleanBtn,
              draft.booleanValue === false && styles.booleanBtnFail,
              !isEditable && styles.readOnlyControl,
            ]}
          >
            <Text
              style={[
                styles.booleanText,
                draft.booleanValue === false && styles.booleanTextFail,
              ]}
            >
              No / Fail
            </Text>
          </TouchableOpacity>
        </View>
      ) : rule.response_type === 'NUMERIC' ? (
        <View style={styles.numericRow}>
          <TextInput
            editable={isEditable}
            value={draft.numericValue}
            onChangeText={(text) => onChange({ numericValue: text })}
            placeholder="Enter reading..."
            placeholderTextColor={theme.colors.textMuted}
            keyboardType="decimal-pad"
            style={[styles.numericInput, !isEditable && styles.readOnlyControl]}
          />
          {rule.unit ? (
            <View style={styles.unitBox}>
              <Text style={styles.unitText}>{rule.unit}</Text>
            </View>
          ) : null}
        </View>
      ) : (
        <TextInput
          editable={isEditable}
          value={draft.textValue}
          onChangeText={(text) => onChange({ textValue: text })}
          placeholder="Enter observation..."
          placeholderTextColor={theme.colors.textMuted}
          multiline
          style={[styles.textInput, !isEditable && styles.readOnlyControl]}
        />
      )}

      {/* Optional Remarks */}
      <TextInput
        editable={isEditable}
        value={draft.remarks}
        onChangeText={(text) => onChange({ remarks: text })}
        placeholder="Remarks (optional)..."
        placeholderTextColor={theme.colors.textMuted}
        style={[styles.remarksInput, !isEditable && styles.readOnlyControl]}
      />

      {/* Evidence Section */}
      {showEvidenceSection ? (
        <View style={styles.evidenceBox}>
          <View style={styles.evidenceHeader}>
            <Text style={styles.evidenceTitle}>Evidence</Text>
            {missingRequiredPhoto ? (
              <Text style={styles.evidenceRequiredTag}>Photo Required</Text>
            ) : null}
          </View>

          {isEditable && photoPolicy !== 'DISABLED' ? (
            <Button
              title={photoCount > 0 ? `Take Another Photo (${photoCount})` : 'Take Photo'}
              variant={missingRequiredPhoto ? 'primary' : 'outline'}
              size="md"
              onPress={() => {
                setUploadError(null);
                setCameraOpen(true);
              }}
            />
          ) : null}

          {videoPolicy === 'REQUIRED' && videoCount === 0 ? (
            <Text style={styles.policyNote}>
              Note: Video evidence is marked Required on this checkpoint (upload via Web if needed).
            </Text>
          ) : null}
          {documentPolicy === 'REQUIRED' && docCount === 0 ? (
            <Text style={styles.policyNote}>
              Note: Document evidence is marked Required on this checkpoint (upload via Web if needed).
            </Text>
          ) : null}

          {uploadError ? <Text style={styles.uploadErrorText}>{uploadError}</Text> : null}

          {evidence.length > 0 ? (
            <View style={styles.evidenceList}>
              {evidence.map((ev) => (
                <View key={ev.id} style={styles.evidenceChip}>
                  <View style={styles.evidenceChipInfo}>
                    <Text style={styles.evidenceFileName} numberOfLines={1}>
                      {ev.file_name}
                    </Text>
                    <Text style={styles.evidenceMeta}>
                      {ev.evidence_type} · {Math.max(1, Math.round(ev.file_size_bytes / 1024))} KB
                    </Text>
                  </View>
                  {isEditable ? (
                    <TouchableOpacity
                      disabled={deletingEvidenceId === ev.id}
                      onPress={() => void onDeleteEvidence(ev.id)}
                      style={styles.removeEvBtn}
                    >
                      {deletingEvidenceId === ev.id ? (
                        <ActivityIndicator size="small" color={theme.colors.danger} />
                      ) : (
                        <Text style={styles.removeEvText}>Remove</Text>
                      )}
                    </TouchableOpacity>
                  ) : null}
                </View>
              ))}
            </View>
          ) : null}
        </View>
      ) : null}

      <CameraEvidenceModal
        visible={cameraOpen}
        checkpointTitle={rule.prompt}
        isUploading={isUploadingEvidence}
        onClose={() => setCameraOpen(false)}
        onConfirmPhoto={handleConfirmPhoto}
      />
    </View>
  );
};

const createStyles = (theme: Theme) => StyleSheet.create({
  card: {
    backgroundColor: theme.colors.card,
    borderRadius: THEME.borderRadius.lg,
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
    padding: THEME.spacing.md,
    marginBottom: THEME.spacing.md,
    gap: THEME.spacing.sm,
    ...THEME.shadows.card,
  },
  embeddedRow: {
    padding: THEME.spacing.md,
    gap: THEME.spacing.sm,
  },
  embeddedDivider: {
    borderTopWidth: 1,
    borderTopColor: theme.colors.cardBorderSubtle,
  },
  headerRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
  },
  stepPill: {
    backgroundColor: theme.colors.neutralBadgeBg,
    borderColor: theme.colors.neutralBadgeBorder,
    borderWidth: 1,
    borderRadius: THEME.borderRadius.sm,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  stepText: {
    fontFamily: 'monospace',
    fontSize: 11,
    fontWeight: '800',
    color: theme.colors.textPrimary,
  },
  reqBadge: {
    borderWidth: 1,
    borderRadius: THEME.borderRadius.sm,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  reqBadgeMandatory: {
    backgroundColor: theme.colors.primaryLight,
    borderColor: theme.colors.primaryBorder,
  },
  reqBadgeOptional: {
    backgroundColor: theme.colors.neutralBadgeBg,
    borderColor: theme.colors.neutralBadgeBorder,
  },
  reqBadgeText: {
    fontSize: 11,
    fontWeight: '700',
  },
  reqBadgeTextMandatory: {
    color: theme.colors.primary,
  },
  reqBadgeTextOptional: {
    color: theme.colors.textSecondary,
  },
  unsavedBadge: {
    backgroundColor: theme.colors.warningBg,
    borderColor: theme.colors.warningBorder,
    borderWidth: 1,
    borderRadius: THEME.borderRadius.sm,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  unsavedBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    color: theme.colors.warningText,
  },
  savedBadge: {
    backgroundColor: theme.colors.successBg,
    borderColor: theme.colors.successBorder,
    borderWidth: 1,
    borderRadius: THEME.borderRadius.sm,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  savedBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    color: theme.colors.successText,
  },
  missingBadge: {
    backgroundColor: theme.colors.dangerBg,
    borderColor: theme.colors.dangerBorder,
    borderWidth: 1,
    borderRadius: THEME.borderRadius.sm,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  missingBadgeText: {
    fontSize: 11,
    fontWeight: '800',
    color: theme.colors.dangerText,
  },
  prompt: {
    fontSize: THEME.fontSize.base,
    fontWeight: '700',
    color: theme.colors.textPrimary,
    lineHeight: 22,
  },
  instructions: {
    fontSize: THEME.fontSize.xs,
    color: theme.colors.textSecondary,
    lineHeight: 18,
  },
  targetRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: THEME.spacing.xs,
    backgroundColor: theme.colors.background,
    borderRadius: THEME.borderRadius.sm,
    paddingHorizontal: THEME.spacing.sm,
    paddingVertical: 6,
  },
  targetText: {
    fontSize: THEME.fontSize.xs,
    fontFamily: 'monospace',
    fontWeight: '600',
    color: theme.colors.textSecondary,
  },
  conformityText: {
    fontSize: THEME.fontSize.xs,
    fontWeight: '700',
  },
  conformityOk: {
    color: theme.colors.successText,
  },
  conformityBad: {
    color: theme.colors.dangerText,
  },
  booleanRow: {
    flexDirection: 'row',
    gap: THEME.spacing.sm,
  },
  booleanBtn: {
    flex: 1,
    minHeight: 48,
    borderRadius: THEME.borderRadius.md,
    borderWidth: 1.5,
    borderColor: theme.colors.cardBorder,
    backgroundColor: theme.colors.background,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: THEME.spacing.sm,
  },
  booleanBtnPass: {
    borderColor: theme.colors.success,
    backgroundColor: theme.colors.successBg,
  },
  booleanBtnFail: {
    borderColor: theme.colors.danger,
    backgroundColor: theme.colors.dangerBg,
  },
  booleanText: {
    fontSize: THEME.fontSize.sm,
    fontWeight: '700',
    color: theme.colors.textSecondary,
  },
  booleanTextPass: {
    color: theme.colors.successText,
  },
  booleanTextFail: {
    color: theme.colors.dangerText,
  },
  numericRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: THEME.spacing.sm,
  },
  numericInput: {
    flex: 1,
    minHeight: 48,
    borderRadius: THEME.borderRadius.md,
    borderWidth: 1.5,
    borderColor: theme.colors.cardBorder,
    backgroundColor: theme.colors.background,
    paddingHorizontal: THEME.spacing.md,
    fontSize: THEME.fontSize.base,
    fontFamily: 'monospace',
    fontWeight: '700',
    color: theme.colors.textPrimary,
  },
  unitBox: {
    minHeight: 48,
    minWidth: 58,
    borderRadius: THEME.borderRadius.md,
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
    backgroundColor: theme.colors.neutralBadgeBg,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: THEME.spacing.sm,
  },
  unitText: {
    fontFamily: 'monospace',
    fontSize: THEME.fontSize.xs,
    fontWeight: '700',
    color: theme.colors.textSecondary,
  },
  textInput: {
    minHeight: 74,
    borderRadius: THEME.borderRadius.md,
    borderWidth: 1.5,
    borderColor: theme.colors.cardBorder,
    backgroundColor: theme.colors.background,
    paddingHorizontal: THEME.spacing.md,
    paddingVertical: THEME.spacing.sm,
    fontSize: THEME.fontSize.sm,
    color: theme.colors.textPrimary,
    textAlignVertical: 'top',
  },
  remarksInput: {
    minHeight: 42,
    borderRadius: THEME.borderRadius.md,
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
    backgroundColor: theme.colors.background,
    paddingHorizontal: THEME.spacing.md,
    fontSize: THEME.fontSize.xs,
    color: theme.colors.textPrimary,
  },
  readOnlyControl: {
    opacity: 0.7,
  },
  evidenceBox: {
    borderRadius: THEME.borderRadius.md,
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
    backgroundColor: theme.colors.background,
    padding: THEME.spacing.sm,
    gap: THEME.spacing.sm,
  },
  evidenceHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  evidenceTitle: {
    fontSize: THEME.fontSize.xs,
    fontWeight: '800',
    color: theme.colors.textSecondary,
    textTransform: 'uppercase',
  },
  evidenceRequiredTag: {
    fontSize: 11,
    fontWeight: '700',
    color: theme.colors.dangerText,
  },
  policyNote: {
    fontSize: 11,
    color: theme.colors.warningText,
    lineHeight: 16,
  },
  uploadErrorText: {
    fontSize: THEME.fontSize.xs,
    fontWeight: '700',
    color: theme.colors.dangerText,
  },
  evidenceList: {
    gap: 6,
  },
  evidenceChip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: THEME.spacing.sm,
    backgroundColor: theme.colors.card,
    borderRadius: THEME.borderRadius.sm,
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
    paddingHorizontal: THEME.spacing.sm,
    paddingVertical: THEME.spacing.xs,
  },
  evidenceChipInfo: {
    flex: 1,
  },
  evidenceFileName: {
    fontSize: THEME.fontSize.xs,
    fontWeight: '700',
    color: theme.colors.textPrimary,
  },
  evidenceMeta: {
    fontSize: 10,
    fontFamily: 'monospace',
    color: theme.colors.textMuted,
  },
  removeEvBtn: {
    minHeight: 34,
    paddingHorizontal: THEME.spacing.sm,
    justifyContent: 'center',
  },
  removeEvText: {
    fontSize: THEME.fontSize.xs,
    fontWeight: '700',
    color: theme.colors.danger,
  },
});
