export interface Vendor {
  id: string;
  organization_id: string;
  vendor_code: string;
  name: string;
  contact_person: string;
  email: string;
  phone: string;
  website?: string | null;
  address: string;
  city: string;
  state: string;
  country: string;
  postal_code: string;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface VendorCreatePayload {
  vendor_code?: string;
  name: string;
  contact_person: string;
  email: string;
  phone: string;
  website?: string | null;
  address: string;
  city: string;
  state: string;
  country?: string;
  postal_code?: string;
}

export interface VendorUpdatePayload extends Partial<VendorCreatePayload> {
  is_active?: boolean;
}

export interface VendorListParams {
  search?: string;
  is_active?: boolean;
}

export interface VendorBulkRowError {
  row: number;
  name?: string | null;
  error: string;
}

export interface VendorBulkImportResponse {
  created_count: number;
  failed_count: number;
  errors: VendorBulkRowError[];
  created_vendors: Vendor[];
}
