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
  user_id: string;
  user_code: string;
  full_name: string;
  email: string;
  membership_role: 'LEAD' | 'SUPERVISOR' | 'MEMBER';
  joined_at: string;
}

export interface TeamDetail extends Team {
  members: TeamMember[];
}
