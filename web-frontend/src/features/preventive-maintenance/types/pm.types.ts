export type PmIntervalUnit = 'DAY' | 'WEEK' | 'MONTH' | 'YEAR';
export type PmEvidencePolicy = 'DISABLED' | 'OPTIONAL' | 'REQUIRED';
export type PmAssigneeType = 'TECHNICIAN' | 'TEAM';
export type PmFirstDueMode = 'IMMEDIATE' | 'INTERVAL_AFTER_EFFECTIVE';
export type PmBatchStatus =
  | 'DRAFT'
  | 'ACTIVE'
  | 'PARTIALLY_ACTIVE'
  | 'PAUSED'
  | 'ARCHIVED';
export type PmScheduleStatus =
  | 'DRAFT'
  | 'ACTIVE'
  | 'REJECTED'
  | 'PAUSED'
  | 'ARCHIVED';
export type PmCalendarDueState = 'UPCOMING' | 'DUE' | 'DUE_TODAY' | 'OVERDUE' | 'COMPLETED';
export type PmCalendarViewMode = 'MONTH' | 'WEEK' | 'DAY' | 'AGENDA';

export interface CheckpointRuleConfigInput {
  template_checkpoint_id: string;
  checklist_template_version_id?: string | null;
  is_required_snapshot?: boolean;
  frequency_type: 'TIME_BASED';
  interval_value: number;
  interval_unit: PmIntervalUnit;
  photo_evidence_policy: PmEvidencePolicy;
  video_evidence_policy: PmEvidencePolicy;
  document_evidence_policy: PmEvidencePolicy;
}

export interface AssignmentBatchCreateRequest {
  name?: string | null;
  description?: string | null;
  checklist_template_version_id?: string | null;
  checklist_template_version_ids: string[];
  assignee_type: PmAssigneeType;
  assignee_user_id?: string | null;
  assignee_team_id?: string | null;
  effective_start_date: string;
  first_due_mode: PmFirstDueMode;
  asset_ids: string[];
  checkpoint_rules: CheckpointRuleConfigInput[];
}

export type AssignmentBatchUpdateRequest = AssignmentBatchCreateRequest;

export interface AssignmentBatchChecklistSource {
  id: string;
  assignment_batch_id: string;
  checklist_template_id: string;
  checklist_template_version_id: string;
  checklist_template_code_snapshot: string;
  checklist_template_name_snapshot: string;
  checklist_version_number_snapshot: number;
  display_order: number;
  created_at: string;
}

export interface AssignmentBatchCheckpointRule {
  id: string;
  assignment_batch_id: string;
  checklist_template_id: string;
  checklist_template_version_id: string;
  checklist_template_code_snapshot: string;
  checklist_template_name_snapshot: string;
  checklist_version_number_snapshot: number;
  template_group_id: string;
  template_checkpoint_id: string;
  checkpoint_code_snapshot: string;
  group_name_snapshot: string;
  prompt_snapshot: string;
  response_type_snapshot: 'BOOLEAN' | 'NUMERIC' | 'TEXT';
  is_required_snapshot: boolean;
  instructions_snapshot: string | null;
  unit_snapshot: string | null;
  expected_value_snapshot: string | null;
  display_order: number;
  frequency_type: 'TIME_BASED';
  interval_value: number;
  interval_unit: PmIntervalUnit;
  photo_evidence_policy: PmEvidencePolicy;
  video_evidence_policy: PmEvidencePolicy;
  document_evidence_policy: PmEvidencePolicy;
  created_at: string;
  updated_at: string;
}

export interface AssignmentBatchAsset {
  id: string;
  assignment_batch_id: string;
  asset_id: string;
  asset_code_snapshot: string | null;
  asset_name_snapshot: string | null;
  validation_status: 'PENDING' | 'VALID' | 'INVALID';
  activation_status: 'PENDING' | 'ACTIVE' | 'REJECTED' | 'PAUSED' | 'ARCHIVED';
  validation_error: string | null;
  pm_schedule_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface ScheduleCheckpointRule {
  id: string;
  pm_schedule_id: string;
  checklist_template_id: string;
  checklist_template_version_id: string;
  checklist_template_code_snapshot: string;
  checklist_template_name_snapshot: string;
  checklist_version_number_snapshot: number;
  template_group_id: string;
  template_checkpoint_id: string;
  checkpoint_code_snapshot: string;
  group_name_snapshot: string;
  prompt_snapshot: string;
  response_type_snapshot: 'BOOLEAN' | 'NUMERIC' | 'TEXT';
  is_required_snapshot: boolean;
  instructions_snapshot: string | null;
  unit_snapshot: string | null;
  expected_value_snapshot: string | null;
  display_order: number;
  frequency_type: 'TIME_BASED';
  interval_value: number;
  interval_unit: PmIntervalUnit;
  photo_evidence_policy: PmEvidencePolicy;
  video_evidence_policy: PmEvidencePolicy;
  document_evidence_policy: PmEvidencePolicy;
  is_active: boolean;
  first_due_at: string | null;
  last_completed_at: string | null;
  next_due_at: string | null;
  missed_cycles_count: number;
  created_at: string;
  updated_at: string;
}

export interface PmScheduleSummary {
  id: string;
  schedule_code: string;
  organization_id: string;
  assignment_batch_id: string;
  asset_id: string;
  asset_code_snapshot: string | null;
  asset_name_snapshot: string | null;
  location_id_snapshot: string | null;
  checklist_template_id: string;
  checklist_template_version_id: string;
  checklist_template_code_snapshot: string;
  checklist_template_name_snapshot: string;
  checklist_version_number_snapshot: number;
  assignee_type: PmAssigneeType;
  assignee_user_id: string | null;
  assignee_team_id: string | null;
  assignee_name_snapshot: string | null;
  effective_start_date: string;
  first_due_mode: PmFirstDueMode;
  timezone: string;
  timezone_source: string;
  status: PmScheduleStatus;
  checkpoint_rule_count: number;
  activated_at: string | null;
  paused_at: string | null;
  resumed_at: string | null;
  archived_at: string | null;
  last_evaluated_at: string | null;
  next_evaluation_due_at: string | null;
  missed_cycles_total: number;
  created_at: string;
  updated_at: string;
}

export interface PmScheduleDetail extends PmScheduleSummary {
  checkpoint_rules: ScheduleCheckpointRule[];
}

export interface AssignmentBatchSummary {
  id: string;
  batch_code: string;
  organization_id: string;
  name: string;
  description: string | null;
  checklist_template_id: string;
  checklist_template_version_id: string;
  checklist_template_code_snapshot: string;
  checklist_template_name_snapshot: string;
  checklist_version_number_snapshot: number;
  assignee_type: PmAssigneeType;
  assignee_user_id: string | null;
  assignee_team_id: string | null;
  assignee_name_snapshot: string | null;
  effective_start_date: string;
  first_due_mode: PmFirstDueMode;
  status: PmBatchStatus;
  asset_count: number;
  checkpoint_rule_count: number;
  valid_asset_count: number;
  active_asset_count: number;
  rejected_asset_count: number;
  activated_at: string | null;
  paused_at: string | null;
  resumed_at: string | null;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
  is_multi_checklist: boolean;
  checklist_sources: AssignmentBatchChecklistSource[];
  activation_compatibility_blocked: boolean;
  activation_compatibility_reason: string | null;
}

export interface AssignmentBatchDetail extends AssignmentBatchSummary {
  checkpoint_rules: AssignmentBatchCheckpointRule[];
  batch_assets: AssignmentBatchAsset[];
  schedules: PmScheduleDetail[];
}

export interface AssignmentBatchListResponse {
  items: AssignmentBatchSummary[];
  total: number;
  page: number;
  page_size: number;
  total_pages: number;
}

export interface AssetValidationReport {
  asset_id: string;
  asset_code: string | null;
  asset_name: string | null;
  eligible: boolean;
  validation_status: 'PENDING' | 'VALID' | 'INVALID';
  resolved_timezone: string | null;
  timezone_source: string | null;
  selected_checkpoint_count: number;
  blocking_reasons: string[];
}

export interface AssignmentBatchValidationResponse {
  batch_id: string;
  batch_code: string;
  can_activate_all: boolean;
  can_partially_activate: boolean;
  template_valid: boolean;
  template_error: string | null;
  multi_checklist_compatible: boolean;
  compatibility_error: string | null;
  assignee_valid: boolean;
  assignee_error: string | null;
  valid_asset_count: number;
  invalid_asset_count: number;
  assets: AssetValidationReport[];
}

export interface CalendarCheckpointPreview {
  schedule_checkpoint_rule_id: string;
  template_checkpoint_id: string;
  checklist_template_id?: string;
  checklist_template_version_id?: string;
  checklist_template_code_snapshot?: string;
  checklist_template_name_snapshot?: string;
  checklist_version_number_snapshot?: number;
  checkpoint_code_snapshot: string;
  group_name_snapshot: string;
  prompt_snapshot: string;
  is_required_snapshot: boolean;
  frequency_type: 'TIME_BASED';
  interval_value: number;
  interval_unit: PmIntervalUnit;
  photo_evidence_policy: PmEvidencePolicy;
  video_evidence_policy: PmEvidencePolicy;
  document_evidence_policy: PmEvidencePolicy;
  rule_due_at: string;
  work_order_id?: string | null;
  occurrence_status?: string | null;
}

export interface PmCalendarItem {
  item_type: 'OCCURRENCE' | 'SCHEDULED_RULE_DUE';
  due_at: string;
  due_state: PmCalendarDueState;
  is_overdue: boolean;
  organization_id: string;
  assignment_batch_id: string;
  pm_schedule_id: string;
  schedule_code: string | null;
  asset_id: string;
  asset_code_snapshot: string | null;
  asset_name_snapshot: string | null;
  location_id_snapshot: string | null;
  checklist_template_id: string;
  checklist_template_version_id: string;
  checklist_template_code_snapshot: string;
  checklist_template_name_snapshot: string;
  checklist_version_number_snapshot: number;
  is_multi_checklist?: boolean;
  checklist_sources_snapshot?: AssignmentBatchChecklistSource[];
  assignee_type: PmAssigneeType;
  assignee_user_id: string | null;
  assignee_team_id: string | null;
  assignee_name_snapshot: string | null;
  timezone_snapshot: string;
  occurrence_id: string | null;
  occurrence_code: string | null;
  occurrence_status: string | null;
  trigger_reason?: string | null;
  work_order_id: string | null;
  checkpoint_count: number;
  checkpoints: CalendarCheckpointPreview[];
}

export interface PmCalendarResponse {
  from_at: string;
  to_at: string;
  working_days?: number[];
  items: PmCalendarItem[];
  total: number;
  page: number;
  page_size: number;
  total_pages: number;
}

export interface TodayAssignedMachineSummary {
  asset_id: string;
  asset_code_snapshot: string | null;
  asset_name_snapshot: string | null;
  pm_schedule_id: string;
  schedule_code: string | null;
  assignee_type: PmAssigneeType;
  assignee_name_snapshot: string | null;
  due_checkpoint_count: number;
  overdue_count: number;
  checkpoints: CalendarCheckpointPreview[];
}

export interface PmTodaySummaryResponse {
  as_of: string;
  window_start: string;
  window_end: string;
  machine_count: number;
  total_checkpoint_count: number;
  machines: TodayAssignedMachineSummary[];
}

export interface PmCalendarFilterParams {
  from_at: string;
  to_at: string;
  asset_id?: string;
  checklist_template_id?: string;
  interval_unit?: PmIntervalUnit;
  due_state?: PmCalendarDueState;
  assignee_user_id?: string;
  page?: number;
  page_size?: number;
}

export interface PublishedChecklistCatalogEntry {
  checklistId: string;
  checklistCode: string;
  checklistName: string;
  description: string | null;
  publishedVersionId: string;
  versionNumber: number;
  checkpoints: Array<{
    id: string;
    code: string;
    prompt: string;
    response_type: 'BOOLEAN' | 'NUMERIC' | 'TEXT';
    is_required: boolean;
    display_order: number;
    expected_value: string | null;
    instructions: string | null;
    checklistId: string;
    checklistName: string;
    publishedVersionId: string;
    versionNumber: number;
  }>;
}
