/**
 * TypeScript DTOs aligned 1:1 with the reworked MaintOps Core Checklist backend APIs.
 *
 * Logical model: Checklist -> Checklist Version -> Checkpoints (flat, no user-facing group layer).
 * Zero frequency, interval, recurrence, or machine-specific fields exist in this module.
 */

export type CheckpointResponseType = 'BOOLEAN' | 'NUMERIC' | 'TEXT';

export type TemplateVersionState = 'DRAFT' | 'PUBLISHED' | 'RETIRED';

export type ChecklistLifecycleStatus =
  | 'DRAFT'
  | 'PUBLISHED'
  | 'PUBLISHED_WITH_DRAFT'
  | 'RETIRED';

export type ChecklistSortBy = 'name' | 'created_at' | 'updated_at' | 'checkpoint_count';

export type ChecklistSortDir = 'asc' | 'desc';

export interface ChecklistCheckpoint {
  id: string;
  template_version_id: string;
  template_group_id: string | null;
  source_library_item_id: string | null;
  source_library_item_code: string | null;
  source_document: string | null;
  source_pages: string | null;
  code: string;
  prompt_snapshot: string;
  response_type: CheckpointResponseType;
  is_required: boolean;
  display_order: number;
  instructions: string | null;
  unit: string | null;
  expected_value: string | null;
  created_at: string;
  updated_at: string;
}

export interface ChecklistVersionSummary {
  id: string;
  template_id: string;
  version_number: number;
  state: TemplateVersionState;
  title_snapshot: string;
  description_snapshot: string | null;
  change_summary: string | null;
  content_hash: string | null;
  source_version_id: string | null;
  group_count: number;
  checkpoint_count: number;
  published_at: string | null;
  published_by_user_id: string | null;
  retired_at: string | null;
  retired_by_user_id: string | null;
  created_by_user_id: string | null;
  updated_by_user_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface ChecklistVersionDetail extends ChecklistVersionSummary {
  template_code: string;
  template_is_active: boolean;
  checkpoints: ChecklistCheckpoint[];
}

export interface ChecklistSummary {
  id: string;
  organization_id: string;
  template_code: string;
  name: string;
  description: string | null;
  is_active: boolean;
  is_system_seeded: boolean;
  source_group_catalog_id: string | null;
  status: ChecklistLifecycleStatus;
  current_published_version_id: string | null;
  current_published_version_number: number | null;
  active_draft_version_id: string | null;
  active_draft_version_number: number | null;
  latest_version_number: number;
  version_count: number;
  group_count: number;
  checkpoint_count: number;
  published_checkpoint_count: number | null;
  retired_at: string | null;
  retired_by_user_id: string | null;
  created_by_user_id: string | null;
  updated_by_user_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface ChecklistDetail extends ChecklistSummary {
  current_version: ChecklistVersionDetail | null;
  active_draft_version: ChecklistVersionDetail | null;
  versions: ChecklistVersionSummary[];
}

export interface ChecklistListResponse {
  items: ChecklistSummary[];
  total: number;
  page: number;
  page_size: number;
  total_pages: number;
}

export interface ChecklistPreviewCheckpoint {
  checkpoint_id: string;
  code: string;
  display_order: number;
  prompt: string;
  response_type: CheckpointResponseType;
  is_required: boolean;
  instructions: string | null;
  unit: string | null;
  expected_value: string | null;
  source_pages: string | null;
}

export interface ChecklistVersionPreview {
  template_id: string;
  template_code: string;
  version_id: string;
  version_number: number;
  state: TemplateVersionState;
  title: string;
  description: string | null;
  created_at: string;
  content_hash: string | null;
  total_groups: number;
  total_checkpoints: number;
  checkpoints: ChecklistPreviewCheckpoint[];
}

// ── Query & Write Payloads ───────────────────────────────────────────────────

export interface ChecklistListParams {
  search?: string;
  is_active?: boolean;
  version_state?: TemplateVersionState;
  created_from?: string;
  created_to?: string;
  sort_by?: ChecklistSortBy;
  sort_dir?: ChecklistSortDir;
  page?: number;
  page_size?: number;
}

export interface ChecklistExportParams {
  search?: string;
  is_active?: boolean;
  version_state?: TemplateVersionState;
  created_from?: string;
  created_to?: string;
  sort_by?: ChecklistSortBy;
  sort_dir?: ChecklistSortDir;
}

export interface FlatCheckpointInput {
  code: string;
  prompt_snapshot: string;
  response_type: CheckpointResponseType;
  is_required?: boolean;
  instructions?: string | null;
  unit?: string | null;
  expected_value?: string | null;
  source_library_item_id?: string | null;
}

export interface ChecklistCreateRequest {
  name: string;
  description?: string | null;
  checkpoints: FlatCheckpointInput[];
}

export interface ChecklistDraftUpdateRequest {
  title?: string;
  description?: string | null;
  change_summary?: string | null;
  checkpoints?: FlatCheckpointInput[];
}

export interface CheckpointAddRequest {
  code: string;
  prompt_snapshot: string;
  response_type: CheckpointResponseType;
  is_required?: boolean;
  display_order?: number;
  instructions?: string | null;
  unit?: string | null;
  expected_value?: string | null;
}

export interface CheckpointUpdateRequest {
  code?: string;
  prompt_snapshot?: string;
  response_type?: CheckpointResponseType;
  is_required?: boolean;
  instructions?: string | null;
  unit?: string | null;
  expected_value?: string | null;
}

export interface CheckpointReorderRequest {
  checkpoint_ids: string[];
}

export interface CreateDraftFromPublishedRequest {
  source_version_id?: string;
  change_summary?: string | null;
}

export interface PublishVersionRequest {
  change_summary?: string | null;
}

export interface RetireRequest {
  reason?: string | null;
}
