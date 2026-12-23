import React, { useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';

import { Button } from '../../../components/ui/Button';
import { DialogModal } from '../../../components/ui/DialogModal';
import { THEME, useAppTheme } from '../../../constants/theme';

interface HoldWorkModalProps {
  visible: boolean;
  workOrderNumber: string;
  isSubmitting: boolean;
  onClose: () => void;
  onConfirm: (reason: string) => Promise<void>;
}

export const HoldWorkModal: React.FC<HoldWorkModalProps> = ({
  visible,
  workOrderNumber,
  isSubmitting,
  onClose,
  onConfirm,
}) => {
  const theme = useAppTheme();
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async () => {
    const trimmed = reason.trim();
    if (!trimmed) {
      setError('Please enter why you are pausing this job.');
      return;
    }
    setError(null);
    await onConfirm(trimmed);
    setReason('');
  };

  return (
    <DialogModal
      visible={visible}
      disableBackdropClose={isSubmitting}
      onClose={onClose}
      cardStyle={styles.card}
    >
      <Text style={[styles.title, { color: theme.colors.textPrimary }]}>
        Put {workOrderNumber} On Hold
      </Text>
      <Text style={[styles.subtitle, { color: theme.colors.textSecondary }]}>
        Enter a short reason (for example: waiting for spare part or machine cooling).
      </Text>

      <TextInput
        value={reason}
        onChangeText={(t) => {
          setReason(t);
          if (error) setError(null);
        }}
        placeholder="Reason for hold..."
        placeholderTextColor={theme.colors.textMuted}
        multiline
        style={[
          styles.input,
          {
            borderColor: theme.colors.cardBorder,
            backgroundColor: theme.colors.background,
            color: theme.colors.textPrimary,
          },
        ]}
      />
      {error ? <Text style={[styles.errorText, { color: theme.colors.danger }]}>{error}</Text> : null}

      <View style={styles.actions}>
        <Button
          title="Put On Hold"
          variant="destructive"
          size="md"
          isLoading={isSubmitting}
          onPress={() => void handleSubmit()}
        />
        <Button
          title="Cancel"
          variant="secondary"
          size="md"
          disabled={isSubmitting}
          onPress={onClose}
        />
      </View>
    </DialogModal>
  );
};

interface CompleteWorkModalProps {
  visible: boolean;
  workOrderNumber: string;
  hasChecklist: boolean;
  readyForSubmission: boolean;
  isSubmitting: boolean;
  onClose: () => void;
  onConfirm: (notes: string) => Promise<void>;
}

export const CompleteWorkModal: React.FC<CompleteWorkModalProps> = ({
  visible,
  workOrderNumber,
  hasChecklist,
  readyForSubmission,
  isSubmitting,
  onClose,
  onConfirm,
}) => {
  const theme = useAppTheme();
  const [notes, setNotes] = useState('');

  const handleConfirm = async () => {
    await onConfirm(notes.trim());
    setNotes('');
  };

  return (
    <DialogModal
      visible={visible}
      disableBackdropClose={isSubmitting}
      onClose={onClose}
      cardStyle={styles.card}
    >
      <Text style={[styles.title, { color: theme.colors.textPrimary }]}>
        {hasChecklist ? 'Submit Checklist & Complete' : 'Complete Work Order'}
      </Text>
      <Text style={[styles.subtitle, { color: theme.colors.textSecondary }]}>
        Are you sure you want to complete {workOrderNumber}? Once submitted, responses and evidence are locked.
      </Text>

      {hasChecklist && !readyForSubmission ? (
        <View
          style={[
            styles.warningNote,
            {
              backgroundColor: theme.colors.warningBg,
              borderColor: theme.colors.warningBorder,
            },
          ]}
        >
          <Text style={[styles.warningText, { color: theme.colors.warningText }]}>
            Some required checkpoints or photos are still missing. Unsaved answers will be saved first, and missing items will be highlighted if blocked.
          </Text>
        </View>
      ) : null}

      <TextInput
        value={notes}
        onChangeText={setNotes}
        placeholder="Completion notes (optional)..."
        placeholderTextColor={theme.colors.textMuted}
        multiline
        style={[
          styles.input,
          {
            borderColor: theme.colors.cardBorder,
            backgroundColor: theme.colors.background,
            color: theme.colors.textPrimary,
          },
        ]}
      />

      <View style={styles.actions}>
        <Button
          title="Submit & Complete"
          variant="primary"
          size="md"
          isLoading={isSubmitting}
          onPress={() => void handleConfirm()}
        />
        <Button
          title="Cancel"
          variant="secondary"
          size="md"
          disabled={isSubmitting}
          onPress={onClose}
        />
      </View>
    </DialogModal>
  );
};

const styles = StyleSheet.create({
  card: {
    gap: THEME.spacing.md,
  },
  title: {
    fontSize: THEME.fontSize.lg,
    fontWeight: '700',
    color: THEME.colors.textPrimary,
  },
  subtitle: {
    fontSize: THEME.fontSize.xs,
    color: THEME.colors.textSecondary,
    lineHeight: 18,
  },
  input: {
    minHeight: 84,
    borderRadius: THEME.borderRadius.md,
    borderWidth: 1.5,
    borderColor: THEME.colors.cardBorder,
    backgroundColor: THEME.colors.background,
    paddingHorizontal: THEME.spacing.md,
    paddingVertical: THEME.spacing.sm,
    fontSize: THEME.fontSize.sm,
    color: THEME.colors.textPrimary,
    textAlignVertical: 'top',
  },
  warningNote: {
    borderRadius: THEME.borderRadius.md,
    borderWidth: 1,
    borderColor: THEME.colors.warningBorder,
    backgroundColor: THEME.colors.warningBg,
    padding: THEME.spacing.sm,
  },
  warningText: {
    fontSize: 11,
    color: THEME.colors.warningText,
    lineHeight: 16,
  },
  errorText: {
    fontSize: THEME.fontSize.xs,
    fontWeight: '700',
    color: THEME.colors.dangerText,
  },
  actions: {
    gap: THEME.spacing.sm,
  },
});
