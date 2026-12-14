export type WorkType =
  | 'PM'
  | 'CBM'
  | 'PDM'
  | 'CORRECTIVE'
  | 'BREAKDOWN'
  | 'EMERGENCY'
  | 'INSPECTION';

export type WorkOrderPriority = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';

export type WorkOrderSourceType =
  | 'MANUAL'
  | 'WORK_REQUEST'
  | 'PM_OCCURRENCE'
  | 'CBM_ALARM'
  | 'PDM_PREDICTION'
  | 'INSPECTION'
  | 'EMERGENCY';

export type WorkOrderStatus =
  | 'OPEN'
  | 'ASSIGNED'
  | 'IN_PROGRESS'
  | 'ON_HOLD'
  | 'COMPLETED'
  | 'VERIFIED'
  | 'CLOSED'
  | 'CANCELLED';

export type WorkOrderAssigneeType = 'USER' | 'TEAM';

export type WorkOrderViewTab = 'ALL' | 'ACTIVE' | 'COMPLETED' | 'HISTORY';

export type WorkOrderSortBy =
  | 'due_at'
  | 'created_at'
  | 'work_order_number'
  | 'priority'
  | 'status'
  | 'title'
  | 'source_type';

export interface WorkOrderAssignment {
  id: string;
  assignee_type: WorkOrderAssigneeType;
  user_id: string | null;
  team_id: string | null;
  is_active: boolean;
  assigned_by_user_id: string | null;
  assigned_at: string;
  released_at: string | null;
}

export interface WorkOrderOrigin {
  source_type: WorkOrderSourceType;
  pm_occurrence_id: string | null;
  pm_schedule_id: string | null;
  pm_assignment_batch_id: string | null;
  idempotency_key: string | null;
  origin_snapshot: Record<string, unknown>;
  created_at: string;
}

export interface WorkOrderChecklistSource {
  checklist_template_id: string;
  checklist_template_version_id: string;
  checklist_template_code: string;
  checklist_template_name: string;
  checklist_version_number: number;
  display_order: number;
}

export interface WorkOrderCheckpointSnapshot {
  occurrence_checkpoint_rule_id?: string;
  schedule_checkpoint_rule_id?: string;
  checklist_template_id?: string;
  checklist_template_version_id?: string;
  checklist_template_code?: string;
  checklist_template_name?: string;
  checklist_version_number?: number;
  template_checkpoint_id: string;
  checkpoint_code: string;
  group_name?: string;
  prompt: string;
  response_type: 'BOOLEAN' | 'NUMERIC' | 'TEXT';
  is_required: boolean;
  instructions?: string | null;
  unit?: string | null;
  expected_value?: string | null;
  display_order: number;
  frequency_type?: string;
  interval_value?: number;
  interval_unit?: string;
  photo_evidence_policy?: 'DISABLED' | 'OPTIONAL' | 'REQUIRED';
  video_evidence_policy?: 'DISABLED' | 'OPTIONAL' | 'REQUIRED';
  document_evidence_policy?: 'DISABLED' | 'OPTIONAL' | 'REQUIRED';
  rule_due_at?: string;
}

export interface WorkOrderChecklist {
  id: string;
  checklist_template_id: string;
  checklist_template_version_id: string;
  template_code_snapshot: string;
  template_name_snapshot: string;
  version_number_snapshot: number;
  is_multi_checklist: boolean;
  checklist_sources_snapshot: WorkOrderChecklistSource[];
  checkpoint_rules_snapshot: WorkOrderCheckpointSnapshot[];
  created_at: string;
}

export interface WorkOrderStatusHistory {
  id: string;
  from_status: string | null;
  to_status: string;
  action: string;
  actor_user_id: string | null;
  actor_name: string | null;
  actor_system: string | null;
  reason: string | null;
  correlation_id: string | null;
  created_at: string;
}

export interface WorkOrderSummary {
  id: string;
  work_order_number: string;
  organization_id: string;
  title: string;
  description: string | null;
  work_type: WorkType;
  priority: WorkOrderPriority;
  source_type: WorkOrderSourceType;
  asset_id: string;
  asset_code: string | null;
  asset_name: string | null;
  location_id: string | null;
  assignee_name: string | null;
  status: WorkOrderStatus;
  requires_verification: boolean;
  requires_approval: boolean;
  approved_at: string | null;
  scheduled_start_at: string | null;
  due_at: string | null;
  started_at: string | null;
  completed_at: string | null;
  verified_at: string | null;
  closed_at: string | null;
  cancelled_at: string | null;
  cancellation_reason: string | null;
  active_assignment: WorkOrderAssignment | null;
  pm_occurrence_id: string | null;
  pm_schedule_id: string | null;
  pm_assignment_batch_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface WorkOrderDetail extends WorkOrderSummary {
  completion_notes: string | null;
  verification_notes: string | null;
  closure_notes: string | null;
  correlation_id: string | null;
  origin: WorkOrderOrigin | null;
  checklist: WorkOrderChecklist | null;
  assignments: WorkOrderAssignment[];
  status_history: WorkOrderStatusHistory[];
}

export interface PaginatedWorkOrderListResponse {
  items: WorkOrderSummary[];
  total: number;
  page: number;
  page_size: number;
}

export interface WorkOrderListParams {
  status?: WorkOrderStatus;
  statuses?: WorkOrderStatus[];
  priority?: WorkOrderPriority;
  work_type?: WorkType;
  source_type?: WorkOrderSourceType;
  asset_id?: string;
  location_id?: string;
  assignee_user_id?: string;
  assignee_team_id?: string;
  assignee_type?: 'USER' | 'TEAM';
  due_from?: string;
  due_to?: string;
  search?: string;
  sort_by?: WorkOrderSortBy;
  sort_dir?: 'asc' | 'desc';
  page?: number;
  page_size?: number;
}
