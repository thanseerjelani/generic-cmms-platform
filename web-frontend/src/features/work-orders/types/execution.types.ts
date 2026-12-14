import type { WorkOrderDetail } from './workOrder.types';

export type CheckpointResponseStatus = 'DRAFT' | 'SUBMITTED';
export type WorkOrderEvidenceType = 'PHOTO' | 'VIDEO' | 'DOCUMENT';

export interface WorkOrderCheckpointResponse {
  id: string;
  work_order_id: string;
  work_order_checklist_id: string;
  occurrence_checkpoint_rule_id: string | null;
  checklist_template_id: string;
  checklist_template_version_id: string;
  template_checkpoint_id: string;
  checkpoint_code_snapshot: string;
  response_type_snapshot: string;
  boolean_value: boolean | null;
  numeric_value: string | number | null;
  text_value: string | null;
  remarks: string | null;
  status: CheckpointResponseStatus;
  responded_by_user_id: string | null;
  responded_at: string | null;
  submitted_at: string | null;
  version: number;
  created_at: string;
  updated_at: string;
}

export interface WorkOrderCheckpointEvidence {
  id: string;
  work_order_id: string;
  work_order_checklist_id: string;
  checklist_template_version_id: string;
  template_checkpoint_id: string;
  occurrence_checkpoint_rule_id: string | null;
  evidence_type: WorkOrderEvidenceType;
  file_object_id: string;
  file_name: string;
  content_type: string;
  file_size_bytes: number;
  checksum_sha256: string;
  uploaded_by_user_id: string | null;
  created_at: string;
  deleted_at: string | null;
}

export type MissingCheckpointReason =
  | 'MISSING_REQUIRED_RESPONSE'
  | 'MISSING_REQUIRED_PHOTO'
  | 'MISSING_REQUIRED_VIDEO'
  | 'MISSING_REQUIRED_DOCUMENT';

export interface MissingCheckpointItem {
  checklist_template_version_id: string;
  template_checkpoint_id: string;
  checkpoint_code: string;
  reason: MissingCheckpointReason;
}

export interface WorkOrderExecutionCompleteness {
  total_checkpoints: number;
  required_checkpoints: number;
  required_answered: number;
  required_unanswered: number;
  optional_answered: number;
  missing_required_photo_count: number;
  missing_required_video_count: number;
  missing_required_document_count: number;
  missing_items: MissingCheckpointItem[];
  ready_for_submission: boolean;
}

export interface WorkOrderExecutionDetail {
  work_order: WorkOrderDetail;
  responses: WorkOrderCheckpointResponse[];
  evidence: WorkOrderCheckpointEvidence[];
  completeness: WorkOrderExecutionCompleteness;
}

export interface CheckpointResponseItemInput {
  checklist_template_version_id: string;
  template_checkpoint_id: string;
  boolean_value?: boolean | null;
  numeric_value?: string | number | null;
  text_value?: string | null;
  remarks?: string | null;
  expected_version?: number | null;
}

export interface BatchSaveCheckpointResponsesRequest {
  responses: CheckpointResponseItemInput[];
}

export interface BatchSaveCheckpointResponsesResponse {
  responses: WorkOrderCheckpointResponse[];
  completeness: WorkOrderExecutionCompleteness;
}

export interface UploadCheckpointEvidenceInput {
  workOrderId: string;
  checklistTemplateVersionId: string;
  templateCheckpointId: string;
  evidenceType: WorkOrderEvidenceType;
  file: File;
  onProgress?: (percent: number) => void;
}

export interface WorkOrderSubmissionSummary {
  work_order_id: string;
  work_order_number: string;
  title: string;
  asset_id: string;
  asset_code: string | null;
  asset_name: string | null;
  submitted_by_user_id: string | null;
  submitted_by_name: string | null;
  assignee_type: 'USER' | 'TEAM' | null;
  assignee_user_id: string | null;
  assignee_team_id: string | null;
  assignee_name: string | null;
  submitted_at: string;
  status: string;
  source_type: string;
  checklist_count: number;
  checkpoint_count: number;
  required_checkpoints: number;
  required_answered: number;
  evidence_count: number;
  is_conforming?: boolean;
}

export interface WorkOrderSubmissionListParams {
  search?: string;
  asset_id?: string;
  submitted_by_user_id?: string;
  assignee_team_id?: string;
  assignee_type?: 'USER' | 'TEAM';
  status?: string;
  checklist_template_id?: string;
  submitted_from?: string;
  submitted_to?: string;
  page?: number;
  page_size?: number;
}

export interface PaginatedWorkOrderSubmissionResponse {
  items: WorkOrderSubmissionSummary[];
  total: number;
  page: number;
  page_size: number;
}
