/**
 * API Types for Generic CMMS Platform
 * Mirrors the FastAPI Pydantic schemas and database models
 */

// ── Authentication & Identity ───────────────────────────────────────────────

export interface Role {
  id: string;
  code: string;
  name: string;
  description: string | null;
  is_system: boolean;
  is_active?: boolean;
  is_assignable?: boolean;
  organization_id?: string | null;
}

export interface Permission {
  id: string;
  code: string;
  module_code: string;
  resource_code: string;
  action_code: string;
  description: string;
  assignable_to_custom_roles: boolean;
}

export interface RoleDetail extends Role {
  permission_codes: string[];
}

export interface RoleCreateResponse extends RoleDetail {
  excluded_permissions: string[];
}

export interface RoleCreateRequest {
  name: string;
  description?: string | null;
  code?: string | null;
  permission_codes?: string[];
  template_role_code?: string | null;
}

export interface RoleUpdateRequest {
  name?: string | null;
  description?: string | null;
  permission_codes?: string[] | null;
}

export interface CurrentUser {
  id: string;
  user_code: string;
  organization_id: string | null;
  full_name: string;
  email: string;
  status: 'ACTIVE' | 'SUSPENDED' | 'DISABLED' | 'SETUP_PENDING';
  roles: string[];
  effective_permissions?: string[];
}

export interface MeResponse {
  user: {
    id: string;
    user_code: string;
    organization_id: string | null;
    full_name: string;
    preferred_display_name?: string | null;
    email: string;
    mobile_number?: string | null;
    employee_id?: string | null;
    department_id?: string | null;
    status: 'ACTIVE' | 'SUSPENDED' | 'DISABLED' | 'SETUP_PENDING';
    created_at: string;
    last_login_at?: string | null;
  };
  roles: Role[];
  effective_permissions: string[];
}

export interface LoginResponse {
  access_token: string;
  token_type: string;
  expires_in: number;
  user: {
    id: string;
    user_code: string;
    full_name: string;
    email: string;
    roles: string[];
  };
}

export interface RefreshResponse {
  access_token: string;
  token_type: string;
  expires_in: number;
}

// ── Installation Setup ─────────────────────────────────────────────────────

export type SetupState = 'NOT_STARTED' | 'ADMIN_CREATED' | 'COMPLETED';

export interface SetupStatusResponse {
  state: SetupState;
  is_completed: boolean;
  organization_id: string | null;
  admin_user_id: string | null;
}

export interface RegisterAdminRequest {
  full_name: string;
  email: string;
  password: string;
  confirm_password: string;
}

export interface RegisterAdminResponse {
  user_id: string;
  user_code: string;
  email: string;
  setup_token: string;
  setup_token_expires_at: string;
}

export interface ResumeSetupRequest {
  email: string;
  password: string;
}

export interface FinalizeOrganizationRequest {
  name: string;
  industry: string;
  country_code: string;
  organization_type?: string;
  website?: string | null;
  address?: string | null;
  timezone: string;
  currency_code: string;
  estimated_team_size_range?: string | null;
  organization_age_years?: number | null;
  mandatory_site_for_assets?: boolean;
  only_allow_leaf_locations?: boolean;
  allow_unassigned_members_to_contribute_to_work_order?: boolean;
  working_days?: number[];
  default_work_order_priority?: string;
  require_work_order_approval?: boolean;
  settings_json?: Record<string, unknown>;
}

export interface FinalizeOrganizationResponse {
  organization_id: string;
  organization_code: string;
  name: string;
  access_token: string;
  token_type: string;
  expires_in: number;
}

// ── Organization & Settings ────────────────────────────────────────────────

export interface OrganizationProfile {
  id: string;
  organization_code: string;
  name: string;
  industry: string;
  country_code: string;
  organization_type: string;
  website: string | null;
  address: string | null;
  timezone: string;
  currency_code: string;
  estimated_team_size_range: string | null;
  organization_age_years: number | null;
  status: string;
  created_at: string;
}

export interface OrganizationSettings {
  organization_id: string;
  mandatory_site_for_assets: boolean;
  only_allow_leaf_locations: boolean;
  allow_unassigned_members_to_contribute_to_work_order: boolean;
  working_days: number[];
  default_work_order_priority: string;
  require_work_order_approval: boolean;
  settings_json: Record<string, unknown>;
  updated_at: string;
}

// ── Users & Invitations ────────────────────────────────────────────────────

export interface UserListItem {
  id: string;
  user_code: string;
  organization_id: string | null;
  full_name: string;
  preferred_display_name?: string | null;
  email: string;
  mobile_number: string | null;
  employee_id: string | null;
  department_id: string | null;
  status: 'ACTIVE' | 'SUSPENDED' | 'DISABLED';
  roles: string[];
  created_at: string;
  last_login_at: string | null;
}

export interface UserListResponse {
  items: UserListItem[];
  total: number;
  limit: number;
  offset: number;
}

export type ShiftResolutionStatus =
  | 'DEPARTMENT_SHIFT'
  | 'ORGANIZATION_DEFAULT'
  | 'AMBIGUOUS_DEPARTMENT'
  | 'AMBIGUOUS_ORGANIZATION_DEFAULT'
  | 'NO_SHIFT';

export interface UserShiftDetail {
  id: string;
  shift_code: string;
  name: string;
  start_time: string;
  end_time: string;
  crosses_midnight: boolean;
  working_days: number[];
}

export interface UserDetail {
  id: string;
  user_code: string;
  organization_id: string | null;
  full_name: string;
  preferred_display_name?: string | null;
  email: string;
  mobile_number: string | null;
  employee_id: string | null;
  department_id: string | null;
  status: 'ACTIVE' | 'SUSPENDED' | 'DISABLED';
  force_password_change: boolean;
  email_verified_at: string | null;
  activated_at: string | null;
  last_login_at: string | null;
  created_at: string;
  updated_at: string;
  roles: Role[];
  shift?: UserShiftDetail | null;
  shift_resolution_status?: ShiftResolutionStatus | null;
}

export interface PermissionWithProvenance {
  id: string;
  code: string;
  name?: string | null;
  description: string | null;
  module_code: string;
  resource_code?: string | null;
  action_code?: string | null;
  assignable_to_custom_roles: boolean;
  granted_by_roles: Role[];
}

export interface UserEffectivePermissions {
  user_id: string;
  user_code: string;
  roles: Role[];
  permissions: PermissionWithProvenance[];
  total_permissions: number;
  modules: string[];
}

export interface MyOrganization {
  id: string;
  organization_code: string;
  name: string;
}

export interface MyDepartment {
  id: string;
  department_code: string;
  name: string;
}

export interface MyTeamMembership {
  id: string;
  team_code: string;
  name: string;
  membership_role: string;
  is_team_lead: boolean;
  joined_at?: string | null;
}

export interface MyProfile {
  id: string;
  user_code: string;
  full_name: string;
  preferred_display_name?: string | null;
  email: string;
  mobile_number: string | null;
  employee_id: string | null;
  status: 'ACTIVE' | 'SUSPENDED' | 'DISABLED';
  force_password_change: boolean;
  email_verified_at: string | null;
  activated_at: string | null;
  last_login_at: string | null;
  created_at: string;
  updated_at: string;
  organization: MyOrganization | null;
  department: MyDepartment | null;
  teams: MyTeamMembership[];
  roles: Role[];
  shift?: UserShiftDetail | null;
  shift_resolution_status?: ShiftResolutionStatus | null;
}

export interface MyProfileUpdateRequest {
  preferred_display_name?: string | null;
}

export interface UserUpdateRequest {
  full_name?: string;
  preferred_display_name?: string | null;
  mobile_number?: string | null;
  employee_id?: string | null;
  department_id?: string | null;
}

export interface EmailChangeVerification {
  id: string;
  user_id: string;
  new_email: string;
  status: 'PENDING' | 'VERIFIED' | 'SUPERSEDED' | 'EXPIRED' | 'CANCELLED';
  expires_at: string;
  created_at: string;
  dev_raw_token?: string | null;
  dev_verification_url?: string | null;
}

export interface UserInviteRequest {
  full_name: string;
  email: string;
  role_codes: string[];
  department_id?: string | null;
  mobile_number?: string | null;
  employee_id?: string | null;
}

export interface InvitationOut {
  id: string;
  organization_id: string;
  user_id: string;
  invited_by_user_id: string;
  email: string;
  full_name?: string | null;
  status: 'PENDING' | 'ACCEPTED' | 'REVOKED' | 'EXPIRED';
  expires_at: string;
  accepted_at: string | null;
  revoked_at: string | null;
  created_at: string;
  dev_raw_token?: string | null;
}

export interface AcceptInvitationRequest {
  token: string;
  password: string;
  confirm_password: string;
}

// ── Teams ──────────────────────────────────────────────────────────────────

export interface Team {
  id: string;
  organization_id: string;
  team_code: string;
  name: string;
  description: string | null;
  department_id: string | null;
  team_lead_user_id: string | null;
  team_lead_name?: string | null;
  status: 'ACTIVE' | 'INACTIVE' | 'ARCHIVED';
  created_at: string;
  updated_at: string;
  member_count: number;
}

export interface TeamMember {
  team_id: string;
  user_id: string;
  user_code: string;
  full_name: string;
  email: string;
  membership_role: 'LEAD' | 'SUPERVISOR' | 'MEMBER';
  is_lead: boolean;
  joined_at: string;
}

// ── Departments & Shifts ───────────────────────────────────────────────────

export interface Department {
  id: string;
  organization_id: string;
  department_code: string;
  name: string;
  description: string | null;
  default_location_id?: string | null;
  default_location_name?: string | null;
  default_location_code?: string | null;
  address?: string | null;
  status: 'ACTIVE' | 'INACTIVE' | 'ARCHIVED';
  created_at: string;
  updated_at: string;
}

export interface Shift {
  id: string;
  organization_id: string;
  department_id: string | null;
  shift_code: string;
  name: string;
  start_time: string;
  end_time: string;
  crosses_midnight: boolean;
  working_days: number[];
  status: 'ACTIVE' | 'INACTIVE';
  created_at: string;
  updated_at: string;
}
