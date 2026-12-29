import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';

import { Badge } from '../../../../src/components/ui/Badge';
import { Button } from '../../../../src/components/ui/Button';
import { AnimatedChevron, Collapsible } from '../../../../src/components/ui/Collapsible';
import { Icon } from '../../../../src/components/ui/Icon';
import { THEME, useAppTheme, type Theme } from '../../../../src/constants/theme';
import { hasTechnicianMobileAccess } from '../../../../src/features/auth/utils/roleGuard';
import {
  CheckpointExecutionCard,
  type LocalCheckpointDraft,
} from '../../../../src/features/work-orders/components/CheckpointExecutionCard';
import {
  CompleteWorkModal,
  HoldWorkModal,
} from '../../../../src/features/work-orders/components/ExecutionActionDialogs';
import {
  useDeleteExecutionEvidenceMutation,
  useSaveExecutionResponsesMutation,
  useSubmitExecutionMutation,
  useUploadExecutionEvidenceMutation,
  useWorkOrderActionMutation,
  useWorkOrderExecutionQuery,
} from '../../../../src/features/work-orders/hooks/useWorkOrderQueries';
import type {
  CheckpointResponseItemInput,
  MissingCheckpointItem,
  WorkOrderCheckpointEvidence,
  WorkOrderCheckpointResponse,
} from '../../../../src/features/work-orders/types/execution.types';
import type { WorkOrderCheckpointSnapshot } from '../../../../src/features/work-orders/types/workOrder.types';
import {
  formatCleanTaskTitle,
  formatDateTime,
  formatSourceLabel,
  formatWorkOrderDueLabel,
  getPriorityBadgeColors,
  getStatusBadgeColors,
  getStatusLabel,
  isWorkOrderOverdue,
} from '../../../../src/features/work-orders/utils/workOrderStatus';
import { useAuthStore } from '../../../../src/store/auth.store';

type CheckpointFilter = 'ALL' | 'PENDING' | 'REQUIRED' | 'ANSWERED';

function checkpointKey(versionId: string, checkpointId: string): string {
  return `${versionId}::${checkpointId}`;
}

function isRuleAnswered(
  rule: WorkOrderCheckpointSnapshot,
  draft: LocalCheckpointDraft
): boolean {
  if (rule.response_type === 'BOOLEAN') return draft.booleanValue !== null;
  if (rule.response_type === 'NUMERIC') return draft.numericValue.trim() !== '';
  return draft.textValue.trim() !== '';
}

export default function WorkOrderExecutionScreen() {
  const theme = useAppTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);
  const { workOrderId } = useLocalSearchParams<{ workOrderId: string }>();
  const router = useRouter();
  const { user, roles, permissions } = useAuthStore();
  const isTechnician = hasTechnicianMobileAccess(roles);

  const woId = typeof workOrderId === 'string' ? workOrderId : '';

  const canRead = permissions.includes('work_orders.read');
  const canStart = permissions.includes('work_orders.start');
  const canHold = permissions.includes('work_orders.hold') || canStart;
  const canComplete = permissions.includes('work_orders.complete');

  const execQuery = useWorkOrderExecutionQuery(woId, canRead);
  const saveMutation = useSaveExecutionResponsesMutation(woId);
  const submitMutation = useSubmitExecutionMutation(woId);
  const uploadMutation = useUploadExecutionEvidenceMutation(woId);
  const deleteEvidenceMutation = useDeleteExecutionEvidenceMutation(woId);
  const actionMutation = useWorkOrderActionMutation();

  const [draftsByKey, setDraftsByKey] = useState<Map<string, LocalCheckpointDraft>>(new Map());
  const [filter, setFilter] = useState<CheckpointFilter>('ALL');
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [conflictBanner, setConflictBanner] = useState<string | null>(null);
  const [submitMissing, setSubmitMissing] = useState<MissingCheckpointItem[]>([]);
  const [holdModalOpen, setHoldModalOpen] = useState(false);
  const [completeModalOpen, setCompleteModalOpen] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [timelineOpen, setTimelineOpen] = useState(false);
  const [collapsedSections, setCollapsedSections] = useState<Record<string, boolean>>({});
  const [deletingEvidenceId, setDeletingEvidenceId] = useState<string | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const data = execQuery.data;
  const wo = data?.work_order;
  const checklist = wo?.checklist ?? null;
  const isInProgress = wo?.status === 'IN_PROGRESS';
  const isEditable = Boolean(isInProgress && canComplete);

  const todayStartMs = useMemo(() => {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    return start.getTime();
  }, []);

  useEffect(() => {
    setDraftsByKey(new Map());
    setFeedbackMsg(null);
    setErrorMsg(null);
    setConflictBanner(null);
    setSubmitMissing([]);
    setDetailsOpen(false);
    setTimelineOpen(false);
    setCollapsedSections({});
  }, [woId]);

  const responsesByKey = useMemo(() => {
    const map = new Map<string, WorkOrderCheckpointResponse>();
    for (const r of data?.responses ?? []) {
      map.set(checkpointKey(r.checklist_template_version_id, r.template_checkpoint_id), r);
    }
    return map;
  }, [data?.responses]);

  const evidenceByKey = useMemo(() => {
    const map = new Map<string, WorkOrderCheckpointEvidence[]>();
    for (const ev of data?.evidence ?? []) {
      const k = checkpointKey(ev.checklist_template_version_id, ev.template_checkpoint_id);
      const list = map.get(k) ?? [];
      list.push(ev);
      map.set(k, list);
    }
    return map;
  }, [data?.evidence]);

  const hasDirtyChanges = useMemo(
    () => Array.from(draftsByKey.values()).some((d) => d.dirty),
    [draftsByKey]
  );

  const getEffectiveDraft = useCallback(
    (key: string): LocalCheckpointDraft => {
      const local = draftsByKey.get(key);
      if (local) return local;
      const persisted = responsesByKey.get(key);
      return {
        booleanValue: persisted?.boolean_value ?? null,
        numericValue:
          persisted?.numeric_value !== null && persisted?.numeric_value !== undefined
            ? String(persisted.numeric_value)
            : '',
        textValue: persisted?.text_value ?? '',
        remarks: persisted?.remarks ?? '',
        dirty: false,
      };
    },
    [draftsByKey, responsesByKey]
  );

  const handleDraftChange = (key: string, patch: Partial<LocalCheckpointDraft>) => {
    setFeedbackMsg(null);
    setConflictBanner(null);
    setDraftsByKey((prev) => {
      const next = new Map(prev);
      const persisted = responsesByKey.get(key);
      const current = next.get(key) ?? {
        booleanValue: persisted?.boolean_value ?? null,
        numericValue:
          persisted?.numeric_value !== null && persisted?.numeric_value !== undefined
            ? String(persisted.numeric_value)
            : '',
        textValue: persisted?.text_value ?? '',
        remarks: persisted?.remarks ?? '',
        dirty: false,
      };
      next.set(key, { ...current, ...patch, dirty: true });
      return next;
    });
  };

  const buildDirtyPayload = (): CheckpointResponseItemInput[] => {
    if (!checklist) return [];
    const ruleByKey = new Map(
      checklist.checkpoint_rules_snapshot.map((r) => [
        checkpointKey(
          r.checklist_template_version_id ?? checklist.checklist_template_version_id,
          r.template_checkpoint_id
        ),
        r,
      ])
    );

    const payload: CheckpointResponseItemInput[] = [];
    for (const [key, draft] of draftsByKey.entries()) {
      if (!draft.dirty) continue;
      const rule = ruleByKey.get(key);
      if (!rule) continue;
      const persisted = responsesByKey.get(key);
      const item: CheckpointResponseItemInput = {
        checklist_template_version_id:
          rule.checklist_template_version_id ?? checklist.checklist_template_version_id,
        template_checkpoint_id: rule.template_checkpoint_id,
        remarks: draft.remarks.trim() || null,
        expected_version: persisted?.version ?? null,
      };
      if (rule.response_type === 'BOOLEAN') {
        item.boolean_value = draft.booleanValue;
      } else if (rule.response_type === 'NUMERIC') {
        const trimmed = draft.numericValue.trim();
        item.numeric_value = trimmed === '' ? null : trimmed;
      } else if (rule.response_type === 'TEXT') {
        const trimmed = draft.textValue.trim();
        item.text_value = trimmed === '' ? null : trimmed;
      }
      payload.push(item);
    }
    return payload;
  };

  const handleSaveDraft = async (silentIfClean = false): Promise<boolean> => {
    setErrorMsg(null);
    setConflictBanner(null);
    const items = buildDirtyPayload();
    if (items.length === 0) {
      if (!silentIfClean) {
        setFeedbackMsg('All checkpoint responses are already saved.');
      }
      return true;
    }

    try {
      await saveMutation.mutateAsync({ responses: items });
      setDraftsByKey((prev) => {
        const next = new Map(prev);
        for (const [k, v] of next.entries()) {
          if (v.dirty) {
            next.set(k, { ...v, dirty: false });
          }
        }
        return next;
      });
      if (!silentIfClean) {
        setFeedbackMsg('Draft responses saved.');
      }
      return true;
    } catch (err: unknown) {
      const resp = (err as { response?: { status?: number; data?: { message?: string } } })
        ?.response;
      if (resp?.status === 409) {
        setConflictBanner(
          'Version conflict: another user updated checkpoints. Your unsaved edits are kept — review and save again after refresh.'
        );
        void execQuery.refetch();
      } else {
        setErrorMsg(resp?.data?.message || 'Unable to save draft responses.');
      }
      return false;
    }
  };

  const handleRequestSubmit = () => {
    if (!checklist) {
      setCompleteModalOpen(true);
      return;
    }

    const liveMissing: MissingCheckpointItem[] = [];
    for (const rule of checklist.checkpoint_rules_snapshot) {
      const versionId =
        rule.checklist_template_version_id ?? checklist.checklist_template_version_id;
      const key = checkpointKey(versionId, rule.template_checkpoint_id);
      const draft = getEffectiveDraft(key);
      const answered =
        rule.response_type === 'NUMERIC'
          ? draft.numericValue.trim() !== '' && !Number.isNaN(Number(draft.numericValue))
          : isRuleAnswered(rule, draft);

      if (rule.is_required && !answered) {
        liveMissing.push({
          checklist_template_version_id: versionId,
          template_checkpoint_id: rule.template_checkpoint_id,
          checkpoint_code: rule.checkpoint_code,
          reason: 'MISSING_REQUIRED_RESPONSE',
        });
      }

      const evList = evidenceByKey.get(key) ?? [];
      if (
        rule.photo_evidence_policy === 'REQUIRED' &&
        !evList.some((ev) => ev.evidence_type === 'PHOTO')
      ) {
        liveMissing.push({
          checklist_template_version_id: versionId,
          template_checkpoint_id: rule.template_checkpoint_id,
          checkpoint_code: rule.checkpoint_code,
          reason: 'MISSING_REQUIRED_PHOTO',
        });
      }
      if (
        rule.video_evidence_policy === 'REQUIRED' &&
        !evList.some((ev) => ev.evidence_type === 'VIDEO')
      ) {
        liveMissing.push({
          checklist_template_version_id: versionId,
          template_checkpoint_id: rule.template_checkpoint_id,
          checkpoint_code: rule.checkpoint_code,
          reason: 'MISSING_REQUIRED_VIDEO',
        });
      }
      if (
        rule.document_evidence_policy === 'REQUIRED' &&
        !evList.some((ev) => ev.evidence_type === 'DOCUMENT')
      ) {
        liveMissing.push({
          checklist_template_version_id: versionId,
          template_checkpoint_id: rule.template_checkpoint_id,
          checkpoint_code: rule.checkpoint_code,
          reason: 'MISSING_REQUIRED_DOCUMENT',
        });
      }
    }

    if (liveMissing.length > 0) {
      setSubmitMissing(liveMissing);
      if (filter === 'ANSWERED') {
        setFilter('ALL');
      }
      const firstCode = liveMissing[0].checkpoint_code;
      setErrorMsg(
        `Cannot submit yet: ${liveMissing.length} required item(s) missing (starting at ${firstCode}).`
      );
      return;
    }

    setErrorMsg(null);
    setCompleteModalOpen(true);
  };

  const handleConfirmComplete = async (notes: string) => {
    if (!wo) return;
    setErrorMsg(null);
    setSubmitMissing([]);

    if (checklist && hasDirtyChanges) {
      const saved = await handleSaveDraft(true);
      if (!saved) {
        setCompleteModalOpen(false);
        return;
      }
    }

    try {
      if (checklist) {
        await submitMutation.mutateAsync(notes || undefined);
        setFeedbackMsg('Checklist submitted and Work Order marked COMPLETED.');
      } else {
        await actionMutation.mutateAsync({
          workOrderId: wo.id,
          action: 'complete',
          reasonOrNotes: notes || undefined,
        });
        setFeedbackMsg('Work Order marked COMPLETED.');
      }
      setCompleteModalOpen(false);
    } catch (err: unknown) {
      setCompleteModalOpen(false);
      const resp = (
        err as {
          response?: {
            data?: {
              message?: string;
              detail?: { missing_items?: MissingCheckpointItem[] } | string;
            };
          };
        }
      )?.response;
      const detail = resp?.data?.detail;
      if (detail && typeof detail === 'object' && Array.isArray(detail.missing_items)) {
        setSubmitMissing(detail.missing_items);
      }
      setErrorMsg(
        resp?.data?.message ||
          (typeof detail === 'string' ? detail : null) ||
          'Submission blocked: compulsory checkpoint responses or required evidence are missing.'
      );
    }
  };

  const handleConfirmHold = async (reason: string) => {
    if (!wo) return;
    setErrorMsg(null);
    try {
      await actionMutation.mutateAsync({
        workOrderId: wo.id,
        action: 'hold',
        reasonOrNotes: reason,
      });
      setHoldModalOpen(false);
      setFeedbackMsg('Work Order put On Hold.');
    } catch (err: unknown) {
      setHoldModalOpen(false);
      const msg =
        (err as { response?: { data?: { message?: string; detail?: string } } })?.response?.data
          ?.message ||
        (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail ||
        'Unable to put Work Order on hold.';
      setErrorMsg(msg);
    }
  };

  const handleBack = () => {
    if (hasDirtyChanges && isEditable) {
      Alert.alert(
        'Unsaved Changes',
        'You have unsaved checkpoint answers. Save them before leaving or discard them?',
        [
          { text: 'Stay Here', style: 'cancel' },
          {
            text: 'Discard & Leave',
            style: 'destructive',
            onPress: () => router.back(),
          },
          {
            text: 'Save & Leave',
            onPress: async () => {
              const ok = await handleSaveDraft(true);
              if (ok) router.back();
            },
          },
        ]
      );
      return;
    }
    router.back();
  };

  const handleRefresh = async () => {
    setIsRefreshing(true);
    try {
      await execQuery.refetch();
    } finally {
      setIsRefreshing(false);
    }
  };

  const groupedSections = useMemo(() => {
    if (!checklist) return [];
    const sortedRules = [...checklist.checkpoint_rules_snapshot].sort(
      (a, b) => a.display_order - b.display_order
    );

    const sources = checklist.checklist_sources_snapshot ?? [];
    if (sources.length <= 1) {
      return [
        {
          versionId: checklist.checklist_template_version_id,
          title: checklist.template_name_snapshot,
          code: checklist.template_code_snapshot,
          rules: sortedRules,
        },
      ];
    }

    const sourceOrder = [...sources].sort((a, b) => a.display_order - b.display_order);
    return sourceOrder
      .map((src) => ({
        versionId: src.checklist_template_version_id,
        title: src.checklist_template_name,
        code: src.checklist_template_code,
        rules: sortedRules.filter(
          (r) =>
            (r.checklist_template_version_id ?? checklist.checklist_template_version_id) ===
            src.checklist_template_version_id
        ),
      }))
      .filter((sec) => sec.rules.length > 0);
  }, [checklist]);

  if (execQuery.isLoading) {
    return (
      <SafeAreaView style={styles.safeArea} edges={['top']}>
        <View style={styles.loadingScreen}>
          <ActivityIndicator size="large" color={theme.colors.primary} />
          <Text style={styles.loadingText}>Loading Work Order workspace...</Text>
        </View>
      </SafeAreaView>
    );
  }

  if (execQuery.isError || !data || !wo) {
    const errStatus = (execQuery.error as { response?: { status?: number } } | null)?.response
      ?.status;
    return (
      <SafeAreaView style={styles.safeArea} edges={['top']}>
        <View style={styles.errorContainer}>
          <Button
            title="Back to Tasks"
            variant="outline"
            size="md"
            leftIcon={<Icon name="chevronLeft" size={16} color={theme.colors.primary} />}
            onPress={() => router.back()}
          />
          <View style={styles.errorCard}>
            <Text style={styles.errorCardTitle}>Unable to open Work Order</Text>
            <Text style={styles.errorCardText}>
              {errStatus === 404
                ? 'Work Order not found or outside your assignment scope.'
                : errStatus === 403
                  ? 'Access denied: you do not have permission to view this Work Order.'
                  : 'Check your Wi-Fi connection and try again.'}
            </Text>
            <Button title="Retry" variant="primary" size="md" onPress={() => void execQuery.refetch()} />
          </View>
        </View>
      </SafeAreaView>
    );
  }

  const missingKeySet = new Set(
    submitMissing.map((m) =>
      checkpointKey(m.checklist_template_version_id, m.template_checkpoint_id)
    )
  );
  const totalCheckpoints = checklist?.checkpoint_rules_snapshot.length ?? 0;
  const cleanTitle = formatCleanTaskTitle(wo.title, wo.asset_name);
  const hasExtraDetails = Boolean(wo.asset_code || wo.description);
  const overdue = isWorkOrderOverdue(wo, todayStartMs);
  const statusColors = getStatusBadgeColors(wo.status);
  const priorityColors = getPriorityBadgeColors(wo.priority);
  const canStartNow =
    (wo.status === 'OPEN' || wo.status === 'ASSIGNED') &&
    canStart &&
    (!wo.requires_approval || Boolean(wo.approved_at));
  const needsApproval =
    (wo.status === 'OPEN' || wo.status === 'ASSIGNED') &&
    wo.requires_approval &&
    !wo.approved_at;

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      {/* Sticky Top Header */}
      <View style={styles.topBar}>
        <TouchableOpacity
          activeOpacity={0.75}
          onPress={handleBack}
          style={styles.backBtn}
          accessibilityRole="button"
          accessibilityLabel="Back to My Tasks"
        >
          <Icon name="chevronLeft" size={18} color={theme.colors.textPrimary} />
          <Text style={styles.backBtnText}>Tasks</Text>
        </TouchableOpacity>

        <View style={styles.topCenter}>
          <Text style={styles.topWoNum}>{wo.work_order_number}</Text>
          <Badge label={getStatusLabel(wo.status)} colors={statusColors} />
        </View>

        {isInProgress && canHold ? (
          <TouchableOpacity
            activeOpacity={0.75}
            onPress={() => setHoldModalOpen(true)}
            style={styles.holdBtn}
          >
            <Text style={styles.holdBtnText}>Hold</Text>
          </TouchableOpacity>
        ) : (
          <View style={styles.topSpacer} />
        )}
      </View>

      <ScrollView
        contentContainerStyle={[styles.scrollContent, isEditable && styles.scrollContentWithDock]}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={() => void handleRefresh()}
            tintColor={theme.colors.primary}
          />
        }
        showsVerticalScrollIndicator={false}
      >
        {/* Lifecycle Start / Resume Bar */}
        {canStartNow ? (
          <View style={styles.actionCard}>
            <Button
              title="Start Work"
              variant="primary"
              size="lg"
              isLoading={actionMutation.isPending}
              leftIcon={<Icon name="play" size={16} color={theme.colors.primaryText} />}
              onPress={async () => {
                setErrorMsg(null);
                try {
                  await actionMutation.mutateAsync({ workOrderId: wo.id, action: 'start' });
                  setFeedbackMsg('Work Order started. You can now record readings below.');
                } catch (err: unknown) {
                  setErrorMsg(
                    (err as { response?: { data?: { message?: string } } })?.response?.data
                      ?.message || 'Unable to start Work Order.'
                  );
                }
              }}
            />
          </View>
        ) : null}

        {wo.status === 'ON_HOLD' && canStart ? (
          <View style={styles.actionCard}>
            <Button
              title="Resume Work"
              variant="primary"
              size="lg"
              isLoading={actionMutation.isPending}
              onPress={async () => {
                setErrorMsg(null);
                try {
                  await actionMutation.mutateAsync({ workOrderId: wo.id, action: 'resume' });
                  setFeedbackMsg('Work Order resumed.');
                } catch (err: unknown) {
                  setErrorMsg(
                    (err as { response?: { data?: { message?: string } } })?.response?.data
                      ?.message || 'Unable to resume Work Order.'
                  );
                }
              }}
            />
          </View>
        ) : null}

        {feedbackMsg ? (
          <View style={styles.successBanner}>
            <Text style={styles.successBannerText}>{feedbackMsg}</Text>
          </View>
        ) : null}
        {conflictBanner ? (
          <View style={styles.warningBanner}>
            <Text style={styles.warningBannerText}>{conflictBanner}</Text>
          </View>
        ) : null}
        {errorMsg ? (
          <View style={styles.errorBanner}>
            <Text style={styles.errorBannerText}>{errorMsg}</Text>
          </View>
        ) : null}

        {/* Simplified Machine & Work Order Context */}
        <View style={styles.contextCard}>
          <View style={styles.contextTopRow}>
            <View style={styles.contextBadges}>
              <Badge
                label={wo.priority}
                colors={priorityColors}
                textStyle={styles.smallBadgeText}
              />
              <Badge
                label={formatSourceLabel(wo.source_type)}
                tone="neutral"
                textStyle={styles.smallBadgeText}
              />
              {overdue ? (
                <Badge
                  label="OVERDUE"
                  tone="danger"
                  textStyle={styles.overdueBadgeText}
                />
              ) : null}
            </View>

            {hasExtraDetails ? (
              <TouchableOpacity
                activeOpacity={0.75}
                onPress={() => setDetailsOpen((prev) => !prev)}
                style={styles.detailsToggleBtn}
              >
                <Text style={styles.detailsToggleText}>
                  {detailsOpen ? 'Less' : 'Details'}
                </Text>
              </TouchableOpacity>
            ) : null}
          </View>

          <Text style={styles.machineTitle}>
            {wo.asset_name || wo.asset_id}
          </Text>
          <Text style={styles.woTitle}>{cleanTitle}</Text>

          <View style={styles.contextMetaRow}>
            <Text style={styles.metaText}>
              Due:{' '}
              <Text style={overdue ? styles.overdueDate : styles.metaStrong}>
                {formatWorkOrderDueLabel(wo.due_at, wo.source_type)}
              </Text>
            </Text>
            <Text style={styles.metaDot}>·</Text>
            <Text style={styles.metaText}>
              {wo.assignee_name || user?.full_name || 'Assigned'}
            </Text>
          </View>

          <Collapsible isOpen={detailsOpen}>
            <View style={styles.extraDetailsBox}>
              {wo.asset_code ? (
                <Text style={styles.woDesc}>Machine ID: {wo.asset_code}</Text>
              ) : null}
              {wo.description ? <Text style={styles.woDesc}>{wo.description}</Text> : null}
            </View>
          </Collapsible>

          {!isInProgress ? (
            <View style={[styles.infoNote, needsApproval && styles.warningNote]}>
              <Text style={[styles.infoNoteText, needsApproval && styles.warningBannerText]}>
                {wo.status === 'OPEN' || wo.status === 'ASSIGNED'
                  ? needsApproval
                    ? 'Waiting approval: a supervisor must approve this Work Order before work can start.'
                    : 'Read-only preview: tap Start Work above to begin entering readings.'
                  : wo.status === 'ON_HOLD'
                    ? 'Job is On Hold. Tap Resume Work above to continue.'
                    : `Status is ${getStatusLabel(wo.status)}. Responses and evidence are locked.`}
              </Text>
            </View>
          ) : null}
        </View>

        {/* Completeness Summary */}
        {checklist ? (
          <>
            <View style={styles.progressCard}>
              <View style={styles.progressRow}>
                <Text style={styles.progressTitle}>Checklist Progress</Text>
                <Text style={styles.progressCount}>
                  {data.completeness.required_answered}/{data.completeness.required_checkpoints} Required
                </Text>
              </View>
              <View style={styles.progressTrack}>
                <View
                  style={[
                    styles.progressFill,
                    {
                      width: `${
                        data.completeness.required_checkpoints > 0
                          ? Math.round(
                              (data.completeness.required_answered /
                                data.completeness.required_checkpoints) *
                                100
                            )
                          : 100
                      }%`,
                      backgroundColor: data.completeness.ready_for_submission
                        ? theme.colors.success
                        : theme.colors.primary,
                    },
                  ]}
                />
              </View>
              {submitMissing.length > 0 ? (
                <Text style={styles.missingSummary}>
                  Missing {submitMissing.length} required item(s) before submission.
                </Text>
              ) : data.completeness.ready_for_submission ? (
                <Text style={styles.readySummary}>All required checkpoints &amp; photos ready.</Text>
              ) : null}
            </View>

            {/* Filter Chips (shown only when > 2 checkpoints to avoid clutter) */}
            {totalCheckpoints > 2 ? (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.filterRow}
              >
                {(
                  [
                    { id: 'ALL', label: 'All Steps' },
                    { id: 'PENDING', label: 'Pending' },
                    { id: 'REQUIRED', label: 'Required Only' },
                    { id: 'ANSWERED', label: 'Answered' },
                  ] as const
                ).map((opt) => {
                  const active = filter === opt.id;
                  return (
                    <TouchableOpacity
                      key={opt.id}
                      activeOpacity={0.8}
                      onPress={() => setFilter(opt.id)}
                      style={[styles.filterPill, active && styles.filterPillActive]}
                    >
                      <Text style={[styles.filterPillText, active && styles.filterPillTextActive]}>
                        {opt.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            ) : null}

            {/* Grouped Checklists (Collapsible — OPEN by default) */}
            {groupedSections.map((section) => {
              const filteredRules = section.rules.filter((rule) => {
                const k = checkpointKey(
                  rule.checklist_template_version_id ?? section.versionId,
                  rule.template_checkpoint_id
                );
                const draft = getEffectiveDraft(k);
                const answered = isRuleAnswered(rule, draft);
                if (filter === 'PENDING') return !answered;
                if (filter === 'REQUIRED') return rule.is_required;
                if (filter === 'ANSWERED') return answered;
                return true;
              });

              if (filteredRules.length === 0) return null;

              const isSectionOpen = !collapsedSections[section.versionId];
              const sectionAnsweredCount = section.rules.filter((rule) => {
                const k = checkpointKey(
                  rule.checklist_template_version_id ?? section.versionId,
                  rule.template_checkpoint_id
                );
                return isRuleAnswered(rule, getEffectiveDraft(k));
              }).length;

              return (
                <View key={section.versionId} style={styles.sectionBlock}>
                  <TouchableOpacity
                    activeOpacity={0.8}
                    accessibilityRole="button"
                    accessibilityState={{ expanded: isSectionOpen }}
                    onPress={() =>
                      setCollapsedSections((prev) => ({
                        ...prev,
                        [section.versionId]: !prev[section.versionId],
                      }))
                    }
                    style={[
                      styles.sectionHeaderCard,
                      isSectionOpen && styles.sectionHeaderCardOpen,
                    ]}
                  >
                    <View style={styles.sectionTitleWrap}>
                      <Text style={styles.sectionTitle}>{section.title}</Text>
                      <Text style={styles.sectionCountMeta}>
                        {sectionAnsweredCount}/{section.rules.length} completed · {section.code}
                      </Text>
                    </View>
                    <AnimatedChevron isOpen={isSectionOpen} />
                  </TouchableOpacity>

                  <Collapsible isOpen={isSectionOpen}>
                    {filteredRules.map((rule, idx) => {
                      const verId = rule.checklist_template_version_id ?? section.versionId;
                      const key = checkpointKey(verId, rule.template_checkpoint_id);
                      return (
                        <CheckpointExecutionCard
                          key={key}
                          rule={rule}
                          checklistTemplateVersionId={verId}
                          stepNumber={rule.display_order || idx + 1}
                          persisted={responsesByKey.get(key)}
                          draft={getEffectiveDraft(key)}
                          evidence={evidenceByKey.get(key) ?? []}
                          isEditable={isEditable}
                          hasMissingError={missingKeySet.has(key)}
                          embedded
                          showTopDivider={idx > 0}
                          isUploadingEvidence={uploadMutation.isPending}
                          deletingEvidenceId={deletingEvidenceId}
                          onChange={(patch) => handleDraftChange(key, patch)}
                          onUploadPhoto={async (photo) => {
                            await uploadMutation.mutateAsync({
                              checklistTemplateVersionId: photo.checklistTemplateVersionId,
                              templateCheckpointId: photo.templateCheckpointId,
                              evidenceType: 'PHOTO',
                              fileUri: photo.uri,
                              fileName: photo.fileName,
                              mimeType: photo.mimeType,
                            });
                          }}
                          onDeleteEvidence={async (evId) => {
                            setDeletingEvidenceId(evId);
                            try {
                              await deleteEvidenceMutation.mutateAsync(evId);
                            } finally {
                              setDeletingEvidenceId(null);
                            }
                          }}
                        />
                      );
                    })}
                  </Collapsible>
                </View>
              );
            })}
          </>
        ) : (
          <View style={styles.manualCard}>
            <Icon name="clipboard" size={26} color={theme.colors.textSecondary} />
            <Text style={styles.manualTitle}>Manual / Corrective Work Order</Text>
            <Text style={styles.manualSubtitle}>
              No checklist is attached to this job. Once you finish the repair, tap Complete Work below to add your notes and finish.
            </Text>
          </View>
        )}

        {/* Collapsible Activity Timeline (CLOSED by default; hidden for Technician role) */}
        {!isTechnician && wo.status_history && wo.status_history.length > 0 ? (
          <View style={styles.historyCard}>
            <TouchableOpacity
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityState={{ expanded: timelineOpen }}
              onPress={() => setTimelineOpen((prev) => !prev)}
              style={styles.historyToggleHeader}
            >
              <Text style={styles.historyTitle}>
                Activity Timeline ({wo.status_history.length})
              </Text>
              <AnimatedChevron isOpen={timelineOpen} />
            </TouchableOpacity>

            <Collapsible isOpen={timelineOpen}>
              <View style={styles.historyListWrap}>
                {wo.status_history.slice(0, 6).map((h) => (
                  <View key={h.id} style={styles.historyRow}>
                    <View style={styles.historyDot} />
                    <View style={styles.historyBody}>
                      <Text style={styles.historyAction}>
                        {h.action} → {h.to_status}
                      </Text>
                      <Text style={styles.historyMeta}>
                        {h.actor_name || h.actor_system || 'System'} · {formatDateTime(h.created_at)}
                      </Text>
                      {h.reason ? <Text style={styles.historyReason}>Note: {h.reason}</Text> : null}
                    </View>
                  </View>
                ))}
              </View>
            </Collapsible>
          </View>
        ) : null}
      </ScrollView>

      {/* Sticky Bottom Action Bar */}
      {isEditable ? (
        <View style={styles.bottomDock}>
          {checklist ? (
            <View style={styles.dockButtons}>
              <Button
                title={`Save Draft${hasDirtyChanges ? ' *' : ''}`}
                variant="outline"
                size="md"
                isLoading={saveMutation.isPending}
                onPress={() => void handleSaveDraft(false)}
                style={styles.dockBtnSecondary}
              />
              <Button
                title="Submit & Complete"
                variant="primary"
                size="md"
                isLoading={submitMutation.isPending}
                onPress={handleRequestSubmit}
                leftIcon={<Icon name="check" size={16} color={theme.colors.primaryText} />}
                style={styles.dockBtnPrimary}
              />
            </View>
          ) : (
            <Button
              title="Complete Work Order"
              variant="primary"
              size="lg"
              isLoading={actionMutation.isPending}
              onPress={() => setCompleteModalOpen(true)}
            />
          )}
        </View>
      ) : null}

      <HoldWorkModal
        visible={holdModalOpen}
        workOrderNumber={wo.work_order_number}
        isSubmitting={actionMutation.isPending}
        onClose={() => setHoldModalOpen(false)}
        onConfirm={handleConfirmHold}
      />

      <CompleteWorkModal
        visible={completeModalOpen}
        workOrderNumber={wo.work_order_number}
        hasChecklist={Boolean(checklist)}
        readyForSubmission={data.completeness.ready_for_submission}
        isSubmitting={submitMutation.isPending || actionMutation.isPending || saveMutation.isPending}
        onClose={() => setCompleteModalOpen(false)}
        onConfirm={handleConfirmComplete}
      />
    </SafeAreaView>
  );
}

const createStyles = (theme: Theme) => StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: theme.colors.background,
  },
  loadingScreen: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: THEME.spacing.md,
  },
  loadingText: {
    fontSize: THEME.fontSize.sm,
    color: theme.colors.textMuted,
  },
  errorContainer: {
    flex: 1,
    padding: THEME.spacing.lg,
    gap: THEME.spacing.lg,
  },
  errorCard: {
    backgroundColor: theme.colors.card,
    borderRadius: THEME.borderRadius.lg,
    borderWidth: 1,
    borderColor: theme.colors.dangerBorder,
    padding: THEME.spacing.xl,
    gap: THEME.spacing.md,
  },
  errorCardTitle: {
    fontSize: THEME.fontSize.base,
    fontWeight: '700',
    color: theme.colors.dangerText,
  },
  errorCardText: {
    fontSize: THEME.fontSize.sm,
    color: theme.colors.textSecondary,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: theme.colors.card,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.cardBorder,
    paddingHorizontal: THEME.spacing.md,
    paddingVertical: THEME.spacing.sm,
    minHeight: 54,
  },
  backBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    minHeight: 40,
    paddingRight: THEME.spacing.sm,
  },
  backBtnText: {
    fontSize: THEME.fontSize.sm,
    fontWeight: '700',
    color: theme.colors.textPrimary,
  },
  topCenter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: THEME.spacing.xs,
  },
  topWoNum: {
    fontFamily: 'monospace',
    fontSize: THEME.fontSize.sm,
    fontWeight: '800',
    color: theme.colors.primary,
  },
  holdBtn: {
    minHeight: 36,
    paddingHorizontal: THEME.spacing.md,
    borderRadius: THEME.borderRadius.md,
    borderWidth: 1,
    borderColor: theme.colors.warningBorder,
    backgroundColor: theme.colors.warningBg,
    justifyContent: 'center',
    alignItems: 'center',
  },
  holdBtnText: {
    fontSize: THEME.fontSize.xs,
    fontWeight: '700',
    color: theme.colors.warningText,
  },
  topSpacer: {
    width: 54,
  },
  scrollContent: {
    padding: THEME.spacing.md,
    paddingBottom: THEME.spacing.xxxl,
  },
  scrollContentWithDock: {
    paddingBottom: 110,
  },
  actionCard: {
    marginBottom: THEME.spacing.md,
  },
  successBanner: {
    borderRadius: THEME.borderRadius.md,
    borderWidth: 1,
    borderColor: theme.colors.successBorder,
    backgroundColor: theme.colors.successBg,
    padding: THEME.spacing.md,
    marginBottom: THEME.spacing.md,
  },
  successBannerText: {
    fontSize: THEME.fontSize.xs,
    fontWeight: '700',
    color: theme.colors.successText,
  },
  warningBanner: {
    borderRadius: THEME.borderRadius.md,
    borderWidth: 1,
    borderColor: theme.colors.warningBorder,
    backgroundColor: theme.colors.warningBg,
    padding: THEME.spacing.md,
    marginBottom: THEME.spacing.md,
  },
  warningBannerText: {
    fontSize: THEME.fontSize.xs,
    fontWeight: '700',
    color: theme.colors.warningText,
  },
  errorBanner: {
    borderRadius: THEME.borderRadius.md,
    borderWidth: 1,
    borderColor: theme.colors.dangerBorder,
    backgroundColor: theme.colors.dangerBg,
    padding: THEME.spacing.md,
    marginBottom: THEME.spacing.md,
  },
  errorBannerText: {
    fontSize: THEME.fontSize.xs,
    fontWeight: '700',
    color: theme.colors.dangerText,
  },
  contextCard: {
    backgroundColor: theme.colors.card,
    borderRadius: THEME.borderRadius.lg,
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
    padding: THEME.spacing.md,
    marginBottom: THEME.spacing.md,
    gap: THEME.spacing.xs,
    ...THEME.shadows.card,
  },
  contextTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: THEME.spacing.sm,
    marginBottom: 4,
  },
  contextBadges: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  detailsToggleBtn: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: THEME.borderRadius.xs,
    backgroundColor: theme.colors.background,
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
  },
  detailsToggleText: {
    fontSize: 11,
    fontWeight: '700',
    color: theme.colors.primary,
  },
  extraDetailsBox: {
    marginTop: 4,
    padding: THEME.spacing.sm,
    borderRadius: THEME.borderRadius.sm,
    backgroundColor: theme.colors.background,
    gap: 3,
  },
  contextMetaRow: {
    marginTop: 6,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: theme.colors.cardBorderSubtle,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
  },
  metaDot: {
    fontSize: THEME.fontSize.xs,
    color: theme.colors.textMuted,
  },
  smallBadgeText: {
    fontSize: 10,
    fontWeight: '800',
  },
  overdueBadgeText: {
    fontSize: 10,
    fontWeight: '800',
  },
  machineTitle: {
    fontSize: THEME.fontSize.md,
    fontWeight: '800',
    color: theme.colors.textPrimary,
  },
  woTitle: {
    fontSize: THEME.fontSize.sm,
    fontWeight: '600',
    color: theme.colors.textSecondary,
  },
  woDesc: {
    fontSize: THEME.fontSize.xs,
    color: theme.colors.textMuted,
    lineHeight: 18,
  },
  contextMeta: {
    marginTop: 6,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: theme.colors.cardBorderSubtle,
    gap: 3,
  },
  metaText: {
    fontSize: THEME.fontSize.xs,
    color: theme.colors.textMuted,
  },
  metaStrong: {
    color: theme.colors.textPrimary,
    fontWeight: '700',
  },
  overdueDate: {
    color: theme.colors.danger,
    fontWeight: '800',
  },
  infoNote: {
    marginTop: THEME.spacing.xs,
    borderRadius: THEME.borderRadius.md,
    borderWidth: 1,
    borderColor: theme.colors.primaryBorder,
    backgroundColor: theme.colors.primaryLight,
    padding: THEME.spacing.sm,
  },
  warningNote: {
    borderColor: theme.colors.warningBorder,
    backgroundColor: theme.colors.warningBg,
  },
  infoNoteText: {
    fontSize: THEME.fontSize.xs,
    fontWeight: '600',
    color: theme.colors.primary,
  },
  progressCard: {
    backgroundColor: theme.colors.card,
    borderRadius: THEME.borderRadius.lg,
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
    padding: THEME.spacing.md,
    marginBottom: THEME.spacing.sm,
    gap: THEME.spacing.xs,
    ...THEME.shadows.card,
  },
  progressRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  progressTitle: {
    fontSize: THEME.fontSize.sm,
    fontWeight: '800',
    color: theme.colors.textPrimary,
  },
  progressCount: {
    fontFamily: 'monospace',
    fontSize: THEME.fontSize.xs,
    fontWeight: '800',
    color: theme.colors.primary,
  },
  progressTrack: {
    height: 8,
    borderRadius: 4,
    backgroundColor: theme.colors.neutralBadgeBg,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 4,
  },
  missingSummary: {
    fontSize: 11,
    fontWeight: '700',
    color: theme.colors.warningText,
  },
  readySummary: {
    fontSize: 11,
    fontWeight: '700',
    color: theme.colors.successText,
  },
  filterRow: {
    flexDirection: 'row',
    gap: 6,
    paddingBottom: THEME.spacing.sm,
  },
  filterPill: {
    minHeight: 36,
    paddingHorizontal: THEME.spacing.md,
    borderRadius: THEME.borderRadius.full,
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
    backgroundColor: theme.colors.card,
    justifyContent: 'center',
  },
  filterPillActive: {
    borderColor: theme.colors.primary,
    backgroundColor: theme.colors.primary,
  },
  filterPillText: {
    fontSize: THEME.fontSize.xs,
    fontWeight: '700',
    color: theme.colors.textSecondary,
  },
  filterPillTextActive: {
    color: theme.colors.primaryText,
  },
  sectionBlock: {
    backgroundColor: theme.colors.card,
    borderRadius: THEME.borderRadius.lg,
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
    marginBottom: THEME.spacing.md,
    overflow: 'hidden',
    ...THEME.shadows.card,
  },
  sectionHeaderCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: THEME.spacing.sm,
    backgroundColor: theme.colors.background,
    paddingHorizontal: THEME.spacing.md,
    paddingVertical: THEME.spacing.sm,
  },
  sectionHeaderCardOpen: {
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.cardBorder,
  },
  sectionTitleWrap: {
    flex: 1,
    gap: 1,
  },
  sectionTitle: {
    fontSize: THEME.fontSize.sm,
    fontWeight: '800',
    color: theme.colors.textPrimary,
  },
  sectionCountMeta: {
    fontFamily: 'monospace',
    fontSize: 11,
    fontWeight: '600',
    color: theme.colors.textMuted,
  },
  manualCard: {
    backgroundColor: theme.colors.card,
    borderRadius: THEME.borderRadius.lg,
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
    padding: THEME.spacing.xl,
    alignItems: 'center',
    gap: THEME.spacing.xs,
    marginBottom: THEME.spacing.md,
  },
  manualTitle: {
    marginTop: 4,
    fontSize: THEME.fontSize.base,
    fontWeight: '700',
    color: theme.colors.textPrimary,
  },
  manualSubtitle: {
    fontSize: THEME.fontSize.xs,
    color: theme.colors.textSecondary,
    textAlign: 'center',
    lineHeight: 18,
  },
  historyCard: {
    backgroundColor: theme.colors.card,
    borderRadius: THEME.borderRadius.lg,
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
    padding: THEME.spacing.md,
    marginTop: THEME.spacing.xs,
  },
  historyToggleHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  historyListWrap: {
    paddingTop: THEME.spacing.sm,
    gap: THEME.spacing.sm,
  },
  historyTitle: {
    fontSize: THEME.fontSize.sm,
    fontWeight: '800',
    color: theme.colors.textPrimary,
  },
  historyRow: {
    flexDirection: 'row',
    gap: THEME.spacing.sm,
  },
  historyDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: theme.colors.primary,
    marginTop: 5,
  },
  historyBody: {
    flex: 1,
  },
  historyAction: {
    fontSize: THEME.fontSize.xs,
    fontWeight: '700',
    color: theme.colors.textPrimary,
  },
  historyMeta: {
    fontSize: 11,
    color: theme.colors.textMuted,
    fontFamily: 'monospace',
  },
  historyReason: {
    fontSize: 11,
    color: theme.colors.textSecondary,
    marginTop: 2,
  },
  bottomDock: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: theme.colors.card,
    borderTopWidth: 1,
    borderTopColor: theme.colors.cardBorder,
    paddingHorizontal: THEME.spacing.lg,
    paddingVertical: THEME.spacing.md,
    ...THEME.shadows.card,
  },
  dockButtons: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: THEME.spacing.sm,
  },
  dockBtnSecondary: {
    flex: 0.9,
    paddingHorizontal: THEME.spacing.md,
    borderRadius: THEME.borderRadius.lg,
  },
  dockBtnPrimary: {
    flex: 1.4,
    paddingHorizontal: THEME.spacing.md,
    borderRadius: THEME.borderRadius.lg,
  },
});
