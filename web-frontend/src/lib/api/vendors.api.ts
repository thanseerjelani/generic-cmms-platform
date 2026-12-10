import apiClient from '@/lib/axios/client';
import type {
  Vendor,
  VendorBulkImportResponse,
  VendorCreatePayload,
  VendorListParams,
  VendorUpdatePayload,
} from '@/features/vendors/types/vendor.types';

export const vendorsApi = {
  listVendors: async (params?: VendorListParams, signal?: AbortSignal): Promise<Vendor[]> => {
    const res = await apiClient.get<Vendor[]>('/vendors', { params, signal });
    return res.data;
  },

  getVendor: async (vendorId: string, signal?: AbortSignal): Promise<Vendor> => {
    const res = await apiClient.get<Vendor>(`/vendors/${vendorId}`, { signal });
    return res.data;
  },

  createVendor: async (payload: VendorCreatePayload): Promise<Vendor> => {
    const res = await apiClient.post<Vendor>('/vendors', payload);
    return res.data;
  },

  updateVendor: async (vendorId: string, payload: VendorUpdatePayload): Promise<Vendor> => {
    const res = await apiClient.patch<Vendor>(`/vendors/${vendorId}`, payload);
    return res.data;
  },

  deleteVendor: async (vendorId: string): Promise<void> => {
    await apiClient.delete(`/vendors/${vendorId}`);
  },

  downloadImportTemplate: async (): Promise<Blob> => {
    const res = await apiClient.get<Blob>('/vendors/import/template', {
      responseType: 'blob',
    });
    return res.data;
  },

  bulkCreateVendors: async (vendors: VendorCreatePayload[]): Promise<VendorBulkImportResponse> => {
    const res = await apiClient.post<VendorBulkImportResponse>('/vendors/bulk', { vendors });
    return res.data;
  },

  bulkUploadVendors: async (file: File): Promise<VendorBulkImportResponse> => {
    const formData = new FormData();
    formData.append('file', file);
    const res = await apiClient.post<VendorBulkImportResponse>('/vendors/bulk-upload', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
    return res.data;
  },
};
