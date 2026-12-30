export type PmIntervalUnit = 'DAY' | 'WEEK' | 'MONTH' | 'YEAR';
export type PmAssigneeType = 'TECHNICIAN' | 'TEAM';
export type PmCalendarDueState =
  | 'UPCOMING'
  | 'DUE'
  | 'DUE_TODAY'
  | 'OVERDUE'
  | 'COMPLETED';

export interface AssignmentBatchChecklistSource {
  id: string;
  checklist_template_id: string;
  checklist_template_version_id: string;
  checklist_template_code_snapshot: string;
  checklist_template_name_snapshot: string;
  checklist_version_number_snapshot: number;
  display_order: number;
}

export interface CalendarCheckpointPreview {
  schedule_checkpoint_rule_id: string;
  template_checkpoint_id: string;
  checklist_template_code_snapshot?: string;
  checklist_template_name_snapshot?: string;
  checkpoint_code_snapshot: string;
  group_name_snapshot: string;
  prompt_snapshot: string;
  is_required_snapshot: boolean;
  interval_value: number;
  interval_unit: PmIntervalUnit;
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
  occurrence_id: string | null;
  occurrence_code: string | null;
  occurrence_status: string | null;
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

export interface PmCalendarFilterParams {
  from_at: string;
  to_at: string;
  interval_unit?: PmIntervalUnit;
  page?: number;
  page_size?: number;
}
