import {
  Calendar,
  Camera,
  Check,
  CheckSquare,
  ChevronDown,
  FileText,
  Filter,
  Search,
  Sparkles,
  Users,
  Video,
  Wrench,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';

import { Alert } from '@/components/feedback/Alert';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { cn } from '@/lib/utils';

import {
  useActivateAssignmentBatchMutation,
  useCreateAssignmentBatchMutation,
  useUpdateAssignmentBatchMutation,
} from '../../hooks/usePmMutations';
import {
  usePmAssignableAssetsQuery,
  usePmAssignableTeamsQuery,
  usePmAssignableUsersQuery,
  usePublishedChecklistsCatalogQuery,
} from '../../hooks/usePmQueries';
import { assignmentBatchFormSchema } from '../../schemas/pm.schemas';
import type {
  AssignmentBatchCreateRequest,
  AssignmentBatchDetail,
  PmAssigneeType,
  PmEvidencePolicy,
  PmFirstDueMode,
  PmIntervalUnit,
} from '../../types/pm.types';

interface SelectedRuleDraft {
  is_required_snapshot: boolean;
  interval_value: number;
  interval_unit: PmIntervalUnit;
  photo_evidence_policy: PmEvidencePolicy;
  video_evidence_policy: PmEvidencePolicy;
  document_evidence_policy: PmEvidencePolicy;
  publishedVersionId: string;
}

interface AssignCheckpointsModalProps {
  isOpen: boolean;
  onClose: () => void;
  editingBatch?: AssignmentBatchDetail | null;
  onSuccess?: (message: string) => void;
}

function defaultTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function AssignCheckpointsModal({
  isOpen,
  onClose,
  editingBatch,
  onSuccess,
}: AssignCheckpointsModalProps) {
  const { data: catalog = [], isLoading: catalogLoading } =
    usePublishedChecklistsCatalogQuery(isOpen);
  const { data: assetsPage } = usePmAssignableAssetsQuery(isOpen);
  const { data: usersPage } = usePmAssignableUsersQuery(isOpen);
  const { data: teamsList = [] } = usePmAssignableTeamsQuery(isOpen);

  const createMutation = useCreateAssignmentBatchMutation();
  const updateMutation = useUpdateAssignmentBatchMutation();
  const activateMutation = useActivateAssignmentBatchMutation();

  const [name, setName] = useState('');
  const [effectiveStartDate, setEffectiveStartDate] = useState(defaultTodayIso);
  const [firstDueMode, setFirstDueMode] = useState<PmFirstDueMode>('INTERVAL_AFTER_EFFECTIVE');
  const [assigneeType, setAssigneeType] = useState<PmAssigneeType>('TECHNICIAN');
  const [assigneeUserId, setAssigneeUserId] = useState('');
  const [assigneeTeamId, setAssigneeTeamId] = useState('');
  const [selectedAssetIds, setSelectedAssetIds] = useState<string[]>([]);
  const [assetDropdownOpen, setAssetDropdownOpen] = useState(false);
  const [assetSearch, setAssetSearch] = useState('');

  const [activeCategoryId, setActiveCategoryId] = useState<string>('ALL');
  const [checkpointSearch, setCheckpointSearch] = useState('');
  const [showSelectedOnly, setShowSelectedOnly] = useState(false);
  const [selectedRules, setSelectedRules] = useState<Record<string, SelectedRuleDraft>>({});

  // Bulk apply controls
  const [bulkValue, setBulkValue] = useState(1);
  const [bulkUnit, setBulkUnit] = useState<PmIntervalUnit>('WEEK');
  const [bulkPhoto, setBulkPhoto] = useState<PmEvidencePolicy>('DISABLED');
  const [bulkVideo, setBulkVideo] = useState<PmEvidencePolicy>('DISABLED');
  const [bulkDoc, setBulkDoc] = useState<PmEvidencePolicy>('DISABLED');

  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg(null);
    setAssetDropdownOpen(false);
    setActiveCategoryId('ALL');
    setCheckpointSearch('');
    setShowSelectedOnly(false);
    if (editingBatch) {
      setName(
        editingBatch.name && editingBatch.name !== editingBatch.batch_code
          ? editingBatch.name
          : ''
      );
      setEffectiveStartDate(editingBatch.effective_start_date);
      setFirstDueMode(editingBatch.first_due_mode);
      setAssigneeType(editingBatch.assignee_type);
      setAssigneeUserId(editingBatch.assignee_user_id ?? '');
      setAssigneeTeamId(editingBatch.assignee_team_id ?? '');
      setSelectedAssetIds(editingBatch.batch_assets.map((ba) => ba.asset_id));
      const initialRules: Record<string, SelectedRuleDraft> = {};
      for (const r of editingBatch.checkpoint_rules) {
        initialRules[r.template_checkpoint_id] = {
          is_required_snapshot: r.is_required_snapshot,
          interval_value: r.interval_value,
          interval_unit: r.interval_unit,
          photo_evidence_policy: r.photo_evidence_policy,
          video_evidence_policy: r.video_evidence_policy,
          document_evidence_policy: r.document_evidence_policy,
          publishedVersionId: r.checklist_template_version_id,
        };
      }
      setSelectedRules(initialRules);
    } else {
      setName('');
      setEffectiveStartDate(defaultTodayIso());
      setFirstDueMode('INTERVAL_AFTER_EFFECTIVE');
      setAssigneeType('TECHNICIAN');
      setAssigneeUserId('');
      setAssigneeTeamId('');
      setSelectedAssetIds([]);
      setSelectedRules({});
    }
  }, [isOpen, editingBatch]);

  const allCheckpoints = useMemo(() => {
    return catalog.flatMap((c) => c.checkpoints);
  }, [catalog]);

  const filteredCheckpoints = useMemo(() => {
    const q = checkpointSearch.trim().toLowerCase();
    return allCheckpoints.filter((cp) => {
      if (showSelectedOnly && !selectedRules[cp.id]) {
        return false;
      }
      if (activeCategoryId !== 'ALL' && cp.checklistId !== activeCategoryId) {
        return false;
      }
      if (!q) return true;
      return (
        cp.code.toLowerCase().includes(q) ||
        cp.prompt.toLowerCase().includes(q) ||
        cp.checklistName.toLowerCase().includes(q)
      );
    });
  }, [allCheckpoints, activeCategoryId, checkpointSearch, showSelectedOnly, selectedRules]);

  const selectedCount = Object.keys(selectedRules).length;
  const distinctSourceVersions = useMemo(() => {
    const set = new Set<string>();
    for (const draft of Object.values(selectedRules)) {
      set.add(draft.publishedVersionId);
    }
    return Array.from(set);
  }, [selectedRules]);

  const allAssetsList = useMemo(() => assetsPage?.items ?? [], [assetsPage?.items]);
  const assetsById = useMemo(
    () => new Map(allAssetsList.map((a) => [a.id, a])),
    [allAssetsList]
  );
  const filteredAssets = useMemo(() => {
    const q = assetSearch.trim().toLowerCase();
    if (!q) return allAssetsList;
    return allAssetsList.filter(
      (a) =>
        a.name.toLowerCase().includes(q) ||
        a.asset_code.toLowerCase().includes(q)
    );
  }, [allAssetsList, assetSearch]);

  const users = usersPage?.items ?? [];

  const toggleAsset = (assetId: string) => {
    setSelectedAssetIds((prev) =>
      prev.includes(assetId) ? prev.filter((id) => id !== assetId) : [...prev, assetId]
    );
  };

  const selectAllFilteredAssets = () => {
    const nextSet = new Set(selectedAssetIds);
    for (const a of filteredAssets) {
      nextSet.add(a.id);
    }
    setSelectedAssetIds(Array.from(nextSet));
  };

  const toggleCheckpoint = (
    cpId: string,
    publishedVersionId: string,
    defaultRequired = false
  ) => {
    setSelectedRules((prev) => {
      if (prev[cpId]) {
        const next = { ...prev };
        delete next[cpId];
        return next;
      }
      return {
        ...prev,
        [cpId]: {
          is_required_snapshot: defaultRequired,
          interval_value: bulkValue,
          interval_unit: bulkUnit,
          photo_evidence_policy: bulkPhoto,
          video_evidence_policy: bulkVideo,
          document_evidence_policy: bulkDoc,
          publishedVersionId,
        },
      };
    });
  };

  const toggleCompulsory = (cpId: string, publishedVersionId: string) => {
    setSelectedRules((prev) => {
      const existing = prev[cpId];
      if (!existing) {
        return {
          ...prev,
          [cpId]: {
            is_required_snapshot: true,
            interval_value: bulkValue,
            interval_unit: bulkUnit,
            photo_evidence_policy: bulkPhoto,
            video_evidence_policy: bulkVideo,
            document_evidence_policy: bulkDoc,
            publishedVersionId,
          },
        };
      }
      return {
        ...prev,
        [cpId]: {
          ...existing,
          is_required_snapshot: !existing.is_required_snapshot,
        },
      };
    });
  };

  const selectAllShownCheckpoints = () => {
    setSelectedRules((prev) => {
      const next = { ...prev };
      for (const cp of filteredCheckpoints) {
        if (!next[cp.id]) {
          next[cp.id] = {
            is_required_snapshot: cp.is_required,
            interval_value: bulkValue,
            interval_unit: bulkUnit,
            photo_evidence_policy: bulkPhoto,
            video_evidence_policy: bulkVideo,
            document_evidence_policy: bulkDoc,
            publishedVersionId: cp.publishedVersionId,
          };
        }
      }
      return next;
    });
  };

  const updateRuleField = <K extends keyof SelectedRuleDraft>(
    cpId: string,
    field: K,
    value: SelectedRuleDraft[K]
  ) => {
    setSelectedRules((prev) => {
      const existing = prev[cpId];
      if (!existing) return prev;
      return {
        ...prev,
        [cpId]: {
          ...existing,
          [field]: value,
        },
      };
    });
  };

  const handleBulkApplyToSelected = () => {
    if (selectedCount === 0) return;
    setSelectedRules((prev) => {
      const next: Record<string, SelectedRuleDraft> = {};
      for (const [cpId, rule] of Object.entries(prev)) {
        next[cpId] = {
          ...rule,
          interval_value: bulkValue,
          interval_unit: bulkUnit,
          photo_evidence_policy: bulkPhoto,
          video_evidence_policy: bulkVideo,
          document_evidence_policy: bulkDoc,
        };
      }
      return next;
    });
  };

  const buildValidatedPayload = (): AssignmentBatchCreateRequest | null => {
    const effectiveName = name.trim() || null;

    const checkpointRules = Object.entries(selectedRules).map(([cpId, r]) => ({
      template_checkpoint_id: cpId,
      checklist_template_version_id: r.publishedVersionId,
      is_required_snapshot: r.is_required_snapshot,
      frequency_type: 'TIME_BASED' as const,
      interval_value: r.interval_value,
      interval_unit: r.interval_unit,
      photo_evidence_policy: r.photo_evidence_policy,
      video_evidence_policy: r.video_evidence_policy,
      document_evidence_policy: r.document_evidence_policy,
    }));

    const parsed = assignmentBatchFormSchema.safeParse({
      name: effectiveName,
      assignee_type: assigneeType,
      assignee_user_id: assigneeType === 'TECHNICIAN' ? assigneeUserId || null : null,
      assignee_team_id: assigneeType === 'TEAM' ? assigneeTeamId || null : null,
      effective_start_date: effectiveStartDate,
      first_due_mode: firstDueMode,
      asset_ids: selectedAssetIds,
      checkpoint_rules: checkpointRules,
    });

    if (!parsed.success) {
      setErrorMsg(parsed.error.issues[0]?.message ?? 'Please review required assignment fields.');
      return null;
    }

    return {
      name: parsed.data.name || null,
      checklist_template_version_id: distinctSourceVersions[0] ?? null,
      checklist_template_version_ids: distinctSourceVersions,
      assignee_type: parsed.data.assignee_type,
      assignee_user_id: parsed.data.assignee_user_id ?? null,
      assignee_team_id: parsed.data.assignee_team_id ?? null,
      effective_start_date: parsed.data.effective_start_date,
      first_due_mode: parsed.data.first_due_mode,
      asset_ids: parsed.data.asset_ids,
      checkpoint_rules: parsed.data.checkpoint_rules,
    };
  };

  const handleSubmit = async (activateAfterSave: boolean) => {
    setErrorMsg(null);
    const payload = buildValidatedPayload();
    if (!payload) return;

    try {
      const saved = editingBatch
        ? await updateMutation.mutateAsync({ batchId: editingBatch.id, payload })
        : await createMutation.mutateAsync(payload);

      if (activateAfterSave) {
        await activateMutation.mutateAsync({ batchId: saved.id, allowPartialActivation: false });
        onSuccess?.(`Assignment batch ${saved.batch_code} saved and activated.`);
      } else {
        onSuccess?.(
          editingBatch
            ? `Assignment batch ${saved.batch_code} updated.`
            : `Assignment batch ${saved.batch_code} saved as Draft.`
        );
      }
      onClose();
    } catch (err: unknown) {
      const detail =
        (err as { response?: { data?: { detail?: unknown } } })?.response?.data?.detail;
      if (typeof detail === 'string') {
        setErrorMsg(detail);
      } else if (err instanceof Error) {
        setErrorMsg(err.message);
      } else {
        setErrorMsg('Failed to save PM assignment batch.');
      }
    }
  };

  const isSubmitting =
    createMutation.isPending || updateMutation.isPending || activateMutation.isPending;

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      data-testid="assign-checkpoints-modal"
      className="max-w-5xl w-full p-0 overflow-hidden"
    >
      <div className="flex max-h-[92vh] flex-col bg-card text-card-foreground">
        {/* Modal Header */}
        <div className="flex items-start justify-between border-b border-border bg-muted/20 px-5 py-3.5">
          <div>
            <div className="flex items-center gap-2.5">
              <h2 className="font-display text-base font-semibold tracking-tight text-foreground">
                {editingBatch
                  ? `Edit Assignment — ${editingBatch.batch_code}`
                  : 'Assign Checkpoints to Machines'}
              </h2>
              <span className="rounded-full border border-primary/30 bg-primary/10 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-primary">
                {selectedCount} selected · {filteredCheckpoints.length} shown ·{' '}
                {allCheckpoints.length} total
              </span>
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              Select target machines, assign a responsible technician or team, and configure
              Time Based checkpoint rules.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {errorMsg && <Alert type="error">{errorMsg}</Alert>}

          {/* Section 1: Scope, Assignee & Schedule */}
          <div className="rounded-lg border border-border bg-muted/25 p-3.5 space-y-3">
            <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
              {/* Multi-Asset Selector */}
              <div className="relative md:col-span-6">
                <label className="mb-1 flex items-center justify-between text-xs font-medium text-foreground">
                  <span>
                    <span className="text-destructive">*</span> Machines
                  </span>
                  {selectedAssetIds.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setSelectedAssetIds([])}
                      className="text-[11px] font-normal text-muted-foreground hover:text-destructive"
                    >
                      Clear ({selectedAssetIds.length})
                    </button>
                  )}
                </label>
                <button
                  type="button"
                  onClick={() => setAssetDropdownOpen((prev) => !prev)}
                  className={cn(
                    'flex h-9 w-full items-center justify-between rounded-md border bg-background px-3 text-xs transition-colors',
                    assetDropdownOpen
                      ? 'border-primary ring-2 ring-primary/20'
                      : 'border-border hover:border-border/80'
                  )}
                >
                  <span
                    className={cn(
                      'truncate',
                      selectedAssetIds.length === 0 ? 'text-muted-foreground' : 'text-foreground font-medium'
                    )}
                  >
                    {selectedAssetIds.length === 0
                      ? 'Select one or more machines...'
                      : `${selectedAssetIds.length} machine(s) selected`}
                  </span>
                  <ChevronDown className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                </button>

                {assetDropdownOpen && (
                  <div className="absolute z-30 mt-1 w-full rounded-md border border-border bg-card p-2 shadow-card-elevated">
                    <div className="mb-2 flex items-center gap-1.5">
                      <input
                        type="text"
                        value={assetSearch}
                        onChange={(e) => setAssetSearch(e.target.value)}
                        placeholder="Search machines by name or code..."
                        className="h-8 flex-1 rounded border border-border bg-background px-2.5 text-xs focus:outline-none focus:ring-1 focus:ring-primary/40"
                      />
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={selectAllFilteredAssets}
                        className="h-8 px-2 text-[11px]"
                      >
                        All
                      </Button>
                    </div>
                    <div className="max-h-48 overflow-y-auto space-y-0.5">
                      {filteredAssets.length === 0 ? (
                        <p className="px-2 py-3 text-center text-xs text-muted-foreground">
                          No active assets found.
                        </p>
                      ) : (
                        filteredAssets.map((asset) => {
                          const checked = selectedAssetIds.includes(asset.id);
                          return (
                            <label
                              key={asset.id}
                              className={cn(
                                'flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-xs transition-colors',
                                checked ? 'bg-primary/10' : 'hover:bg-muted/50'
                              )}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleAsset(asset.id)}
                                className="h-3.5 w-3.5 rounded border-border text-primary"
                              />
                              <span className="font-mono text-[11px] text-muted-foreground">
                                {asset.asset_code}
                              </span>
                              <span className="truncate font-medium text-foreground">
                                {asset.name}
                              </span>
                            </label>
                          );
                        })
                      )}
                    </div>
                  </div>
                )}

                {selectedAssetIds.length > 0 && (
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {selectedAssetIds.slice(0, 6).map((aid) => {
                      const asset = assetsById.get(aid);
                      return (
                        <span
                          key={aid}
                          className="inline-flex items-center gap-1 rounded border border-border bg-card px-1.5 py-0.5 text-[11px] text-foreground"
                        >
                          <span className="font-mono text-[10px] text-muted-foreground">
                            {asset?.asset_code ?? 'AST'}
                          </span>
                          <span className="max-w-[120px] truncate">{asset?.name ?? aid}</span>
                          <button
                            type="button"
                            aria-label={`Remove ${asset?.name ?? aid}`}
                            onClick={() => toggleAsset(aid)}
                            className="text-muted-foreground hover:text-destructive"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </span>
                      );
                    })}
                    {selectedAssetIds.length > 6 && (
                      <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                        +{selectedAssetIds.length - 6} more
                      </span>
                    )}
                  </div>
                )}
              </div>

              {/* Unified Responsible Assignee */}
              <div className="md:col-span-6">
                <label className="mb-1 block text-xs font-medium text-foreground">
                  <span className="text-destructive">*</span> Responsible Assignee
                </label>
                <div className="flex gap-2">
                  <div className="inline-flex shrink-0 rounded-md border border-border bg-background p-0.5">
                    <button
                      type="button"
                      onClick={() => setAssigneeType('TECHNICIAN')}
                      className={cn(
                        'flex h-8 items-center gap-1 rounded px-2.5 text-xs font-medium transition-colors',
                        assigneeType === 'TECHNICIAN'
                          ? 'bg-primary text-primary-foreground shadow-sm'
                          : 'text-muted-foreground hover:text-foreground'
                      )}
                    >
                      <Wrench className="h-3 w-3" /> Tech
                    </button>
                    <button
                      type="button"
                      onClick={() => setAssigneeType('TEAM')}
                      className={cn(
                        'flex h-8 items-center gap-1 rounded px-2.5 text-xs font-medium transition-colors',
                        assigneeType === 'TEAM'
                          ? 'bg-primary text-primary-foreground shadow-sm'
                          : 'text-muted-foreground hover:text-foreground'
                      )}
                    >
                      <Users className="h-3 w-3" /> Team
                    </button>
                  </div>

                  {assigneeType === 'TECHNICIAN' ? (
                    <select
                      aria-label="Select Technician"
                      value={assigneeUserId}
                      onChange={(e) => setAssigneeUserId(e.target.value)}
                      className="h-9 flex-1 min-w-0 rounded-md border border-border bg-background px-2.5 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/20"
                    >
                      <option value="">Select technician...</option>
                      {users.map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.full_name} ({u.email})
                        </option>
                      ))}
                    </select>
                  ) : (
                    <select
                      aria-label="Select Maintenance Team"
                      value={assigneeTeamId}
                      onChange={(e) => setAssigneeTeamId(e.target.value)}
                      className="h-9 flex-1 min-w-0 rounded-md border border-border bg-background px-2.5 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/20"
                    >
                      <option value="">Select team...</option>
                      {teamsList.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name} ({t.team_code})
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              </div>
            </div>

            {/* Row 2: Start Date, First Due, Optional Name */}
            <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
              <div className="md:col-span-3">
                <label className="mb-1 flex items-center gap-1 text-xs font-medium text-foreground">
                  <Calendar className="h-3 w-3 text-muted-foreground" />
                  Effective Start Date <span className="text-destructive">*</span>
                </label>
                <input
                  type="date"
                  value={effectiveStartDate}
                  onChange={(e) => setEffectiveStartDate(e.target.value)}
                  className="h-9 w-full rounded-md border border-border bg-background px-2.5 text-xs font-mono text-foreground focus:outline-none focus:ring-2 focus:ring-primary/20"
                />
              </div>

              <div className="md:col-span-3">
                <label className="mb-1 block text-xs font-medium text-foreground">First Due</label>
                <select
                  value={firstDueMode}
                  onChange={(e) => setFirstDueMode(e.target.value as PmFirstDueMode)}
                  className="h-9 w-full rounded-md border border-border bg-background px-2.5 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/20"
                >
                  <option value="INTERVAL_AFTER_EFFECTIVE">After Interval</option>
                  <option value="IMMEDIATE">Immediate</option>
                </select>
              </div>

              <div className="md:col-span-6">
                <label className="mb-1 block text-xs font-medium text-foreground">
                  Assignment Name{' '}
                  <span className="font-normal text-muted-foreground">(optional)</span>
                </label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Auto-generated batch code if blank"
                  className="h-9 w-full rounded-md border border-border bg-background px-3 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/20"
                />
              </div>
            </div>
          </div>

          {/* Section 2: Checkpoints Search, Filters & Selection */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="relative flex-1 min-w-[240px]">
                <Search className="pointer-events-none absolute top-2.5 left-2.5 h-3.5 w-3.5 text-muted-foreground" />
                <input
                  type="text"
                  value={checkpointSearch}
                  onChange={(e) => setCheckpointSearch(e.target.value)}
                  placeholder="Search checkpoints by code, description, or checklist (CP-001, oil, filter...)"
                  className="h-9 w-full rounded-md border border-border bg-background pl-8 pr-3 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/20"
                />
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setShowSelectedOnly((prev) => !prev)}
                  className={cn(
                    'inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium transition-colors',
                    showSelectedOnly
                      ? 'border-primary bg-primary/10 text-primary'
                      : 'border-border bg-background text-muted-foreground hover:text-foreground'
                  )}
                >
                  <Filter className="h-3 w-3" />
                  Selected ({selectedCount})
                </button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={selectAllShownCheckpoints}
                  disabled={filteredCheckpoints.length === 0}
                  className="h-8 text-xs"
                >
                  <CheckSquare className="mr-1 h-3 w-3" />
                  Select Shown
                </Button>
                {selectedCount > 0 && (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => setSelectedRules({})}
                    className="h-8 text-xs text-muted-foreground hover:text-destructive"
                  >
                    Clear All
                  </Button>
                )}
              </div>
            </div>

            {/* Activity Checklist Category Filter Pills */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
              <button
                type="button"
                onClick={() => setActiveCategoryId('ALL')}
                className={cn(
                  'shrink-0 rounded-full border px-3 py-1 text-xs font-medium transition-colors',
                  activeCategoryId === 'ALL'
                    ? 'border-primary bg-primary text-primary-foreground shadow-sm'
                    : 'border-border bg-background text-muted-foreground hover:text-foreground'
                )}
              >
                All ({allCheckpoints.length})
              </button>
              {catalog.map((cat) => (
                <button
                  key={cat.checklistId}
                  type="button"
                  onClick={() => setActiveCategoryId(cat.checklistId)}
                  className={cn(
                    'shrink-0 rounded-full border px-3 py-1 text-xs font-medium transition-colors',
                    activeCategoryId === cat.checklistId
                      ? 'border-primary bg-primary text-primary-foreground shadow-sm'
                      : 'border-border bg-background text-muted-foreground hover:text-foreground'
                  )}
                >
                  {cat.checklistName} ({cat.checkpoints.length})
                </button>
              ))}
            </div>

            {/* Bulk Apply Convenience Bar */}
            {selectedCount > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-primary/25 bg-primary/5 px-3 py-2 text-xs">
                <div className="flex items-center gap-1.5 font-medium text-foreground">
                  <Sparkles className="h-3.5 w-3.5 text-primary" />
                  Bulk apply to {selectedCount} selected:
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-muted-foreground">Every</span>
                  <input
                    type="number"
                    min={1}
                    max={9999}
                    value={bulkValue}
                    onChange={(e) => setBulkValue(Math.max(1, Number(e.target.value) || 1))}
                    className="h-7 w-14 rounded border border-border bg-background px-1.5 text-center font-mono text-xs"
                  />
                  <select
                    value={bulkUnit}
                    onChange={(e) => setBulkUnit(e.target.value as PmIntervalUnit)}
                    className="h-7 rounded border border-border bg-background px-2 text-xs"
                  >
                    <option value="DAY">Day</option>
                    <option value="WEEK">Week</option>
                    <option value="MONTH">Month</option>
                    <option value="YEAR">Year</option>
                  </select>
                  <select
                    aria-label="Bulk Photo Policy"
                    value={bulkPhoto}
                    onChange={(e) => setBulkPhoto(e.target.value as PmEvidencePolicy)}
                    className="h-7 rounded border border-border bg-background px-1.5 text-xs"
                  >
                    <option value="DISABLED">Photo: Off</option>
                    <option value="OPTIONAL">Photo: Opt</option>
                    <option value="REQUIRED">Photo: Req</option>
                  </select>
                  <select
                    aria-label="Bulk Video Policy"
                    value={bulkVideo}
                    onChange={(e) => setBulkVideo(e.target.value as PmEvidencePolicy)}
                    className="h-7 rounded border border-border bg-background px-1.5 text-xs"
                  >
                    <option value="DISABLED">Video: Off</option>
                    <option value="OPTIONAL">Video: Opt</option>
                    <option value="REQUIRED">Video: Req</option>
                  </select>
                  <select
                    aria-label="Bulk Document Policy"
                    value={bulkDoc}
                    onChange={(e) => setBulkDoc(e.target.value as PmEvidencePolicy)}
                    className="h-7 rounded border border-border bg-background px-1.5 text-xs"
                  >
                    <option value="DISABLED">Doc: Off</option>
                    <option value="OPTIONAL">Doc: Opt</option>
                    <option value="REQUIRED">Doc: Req</option>
                  </select>
                  <Button type="button" size="sm" variant="secondary" onClick={handleBulkApplyToSelected}>
                    Apply
                  </Button>
                </div>
              </div>
            )}

            {/* Checkpoints List */}
            <div className="overflow-hidden rounded-lg border border-border bg-background">
              <div className="flex items-center justify-between border-b border-border bg-muted/40 px-3.5 py-2 text-[11px] font-mono font-semibold uppercase tracking-wide text-muted-foreground">
                <span>Code & Checkpoint</span>
                <span>Compulsory / Time Based Frequency & Evidence</span>
              </div>
              <div className="max-h-[320px] divide-y divide-border overflow-y-auto">
                {catalogLoading ? (
                  <div className="py-12 text-center text-xs text-muted-foreground">
                    Loading published Checklists...
                  </div>
                ) : filteredCheckpoints.length === 0 ? (
                  <div className="py-12 text-center text-xs text-muted-foreground">
                    No published checkpoints match your current filter.
                  </div>
                ) : (
                  filteredCheckpoints.map((cp) => {
                    const rule = selectedRules[cp.id];
                    const isSelected = Boolean(rule);
                    const isCompulsory = isSelected ? Boolean(rule?.is_required_snapshot) : cp.is_required;

                    return (
                      <div
                        key={cp.id}
                        className={cn(
                          'flex flex-col gap-2.5 px-3.5 py-2.5 transition-colors lg:flex-row lg:items-center lg:justify-between',
                          isSelected ? 'bg-primary/5' : 'hover:bg-muted/25'
                        )}
                      >
                        {/* Left: Checkbox + Code + Prompt */}
                        <div className="flex min-w-0 items-start gap-2.5">
                          <button
                            type="button"
                            role="checkbox"
                            aria-checked={isSelected}
                            aria-label={`Select ${cp.code}`}
                            onClick={() =>
                              toggleCheckpoint(cp.id, cp.publishedVersionId, cp.is_required)
                            }
                            className={cn(
                              'mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors',
                              isSelected
                                ? 'border-primary bg-primary text-primary-foreground'
                                : 'border-border bg-card hover:border-primary/60'
                            )}
                          >
                            {isSelected && <Check className="h-3 w-3" />}
                          </button>

                          <span className="mt-0.5 shrink-0 rounded border border-border bg-muted/60 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-foreground">
                            {cp.code}
                          </span>

                          <div className="min-w-0">
                            <div className="text-xs font-medium text-foreground">{cp.prompt}</div>
                            <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                              <span>{cp.checklistName}</span>
                              <span>·</span>
                              <span className="font-mono">#{cp.display_order}</span>
                              <span className="rounded bg-muted px-1 py-0.2 font-mono text-[10px]">
                                {cp.response_type}
                              </span>
                            </div>
                          </div>
                        </div>

                        {/* Right: Compulsory + Frequency + Evidence */}
                        <div className="flex flex-wrap items-center justify-end gap-1.5 pl-6 lg:pl-0">
                          <label
                            title="Compulsory checkpoints cannot be skipped during execution"
                            className={cn(
                              'inline-flex cursor-pointer items-center gap-1.5 rounded border px-2 py-1 text-[11px] select-none transition-colors',
                              isCompulsory
                                ? 'border-warning/40 bg-warning/10 text-warning font-medium'
                                : 'border-border bg-card text-muted-foreground hover:text-foreground'
                            )}
                          >
                            <input
                              type="checkbox"
                              aria-label={`${cp.code} compulsory`}
                              checked={isCompulsory}
                              onChange={() => toggleCompulsory(cp.id, cp.publishedVersionId)}
                              className="h-3.5 w-3.5 rounded border-border text-primary"
                            />
                            Compulsory
                          </label>

                          {isSelected && rule ? (
                            <>
                              <div className="inline-flex items-center gap-1 rounded border border-border bg-card px-1.5 py-0.5">
                                <span className="rounded bg-info/10 px-1.5 py-0.5 text-[10px] font-semibold text-info">
                                  Time Based
                                </span>
                                <input
                                  type="number"
                                  aria-label={`${cp.code} interval`}
                                  min={1}
                                  max={9999}
                                  value={rule.interval_value}
                                  onChange={(e) =>
                                    updateRuleField(
                                      cp.id,
                                      'interval_value',
                                      Math.max(1, Math.min(9999, Number(e.target.value) || 1))
                                    )
                                  }
                                  className="h-6 w-12 rounded border border-border bg-background px-1 text-center font-mono text-xs tabular-nums"
                                />
                                <select
                                  aria-label={`${cp.code} unit`}
                                  value={rule.interval_unit}
                                  onChange={(e) =>
                                    updateRuleField(
                                      cp.id,
                                      'interval_unit',
                                      e.target.value as PmIntervalUnit
                                    )
                                  }
                                  className="h-6 rounded border border-border bg-background px-1 text-xs"
                                >
                                  <option value="DAY">Day</option>
                                  <option value="WEEK">Week</option>
                                  <option value="MONTH">Month</option>
                                  <option value="YEAR">Year</option>
                                </select>
                              </div>

                              <div className="inline-flex items-center gap-1 rounded border border-border bg-card px-1.5 py-0.5">
                                <Camera className="h-3 w-3 text-muted-foreground" />
                                <select
                                  aria-label={`${cp.code} photo`}
                                  value={rule.photo_evidence_policy}
                                  onChange={(e) =>
                                    updateRuleField(
                                      cp.id,
                                      'photo_evidence_policy',
                                      e.target.value as PmEvidencePolicy
                                    )
                                  }
                                  className="h-6 rounded border-0 bg-transparent text-[11px] focus:outline-none"
                                >
                                  <option value="DISABLED">Off</option>
                                  <option value="OPTIONAL">Opt</option>
                                  <option value="REQUIRED">Req</option>
                                </select>
                                <Video className="ml-1 h-3 w-3 text-muted-foreground" />
                                <select
                                  aria-label={`${cp.code} video`}
                                  value={rule.video_evidence_policy}
                                  onChange={(e) =>
                                    updateRuleField(
                                      cp.id,
                                      'video_evidence_policy',
                                      e.target.value as PmEvidencePolicy
                                    )
                                  }
                                  className="h-6 rounded border-0 bg-transparent text-[11px] focus:outline-none"
                                >
                                  <option value="DISABLED">Off</option>
                                  <option value="OPTIONAL">Opt</option>
                                  <option value="REQUIRED">Req</option>
                                </select>
                                <FileText className="ml-1 h-3 w-3 text-muted-foreground" />
                                <select
                                  aria-label={`${cp.code} document`}
                                  value={rule.document_evidence_policy}
                                  onChange={(e) =>
                                    updateRuleField(
                                      cp.id,
                                      'document_evidence_policy',
                                      e.target.value as PmEvidencePolicy
                                    )
                                  }
                                  className="h-6 rounded border-0 bg-transparent text-[11px] focus:outline-none"
                                >
                                  <option value="DISABLED">Off</option>
                                  <option value="OPTIONAL">Opt</option>
                                  <option value="REQUIRED">Req</option>
                                </select>
                              </div>
                            </>
                          ) : (
                            <span className="rounded border border-dashed border-border px-2.5 py-1 text-[11px] text-muted-foreground">
                              Tick to set frequency
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border bg-muted/20 px-5 py-3">
          <div className="flex flex-wrap items-center gap-2 font-mono text-xs text-muted-foreground">
            <span>{selectedAssetIds.length} machine(s)</span>
            <span>·</span>
            <span>{selectedCount} checkpoint(s)</span>
            <span>·</span>
            <span>{distinctSourceVersions.length} checklist(s)</span>
          </div>
          <div className="flex items-center gap-2">
            <Button type="button" variant="outline" onClick={onClose} disabled={isSubmitting}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="secondary"
              isLoading={isSubmitting && !activateMutation.isPending}
              disabled={selectedCount === 0 || isSubmitting}
              onClick={() => void handleSubmit(false)}
            >
              Save Draft ({selectedCount})
            </Button>
            <Button
              type="button"
              variant="primary"
              isLoading={activateMutation.isPending}
              disabled={selectedCount === 0 || isSubmitting}
              title="Save and immediately activate asset PM schedules"
              onClick={() => void handleSubmit(true)}
            >
              Assign ({selectedCount})
            </Button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
