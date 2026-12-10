import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Building2,
  Edit2,
  ExternalLink,
  Mail,
  MapPin,
  Phone,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';

import { Alert } from '@/components/feedback/Alert';
import { Button } from '@/components/ui/Button';
import {
  SortableTableHeader,
  TablePagination,
  sortTableItems,
  type SortDirection,
} from '@/components/ui/TablePagination';
import { Tooltip } from '@/components/ui/Tooltip';
import { VendorFormModal } from '@/features/vendors/components/VendorFormModal';
import {
  useCreateVendorMutation,
  useDeleteVendorMutation,
  useUpdateVendorMutation,
  useVendorsQuery,
} from '@/features/vendors/hooks/useVendors';
import type { Vendor, VendorCreatePayload } from '@/features/vendors/types/vendor.types';
import { useAuthStore } from '@/store/auth.store';
import { confirmAction } from '@/store/confirm.store';
import { toast } from '@/store/toast.store';

type VendorSortKey =
  | 'vendor_code'
  | 'name'
  | 'contact_person'
  | 'email'
  | 'phone'
  | 'city'
  | 'is_active';

export function VendorsPage() {
  const navigate = useNavigate();
  const { hasPermission } = useAuthStore();

  const canCreate = hasPermission('vendors.create');
  const canUpdate = hasPermission('vendors.update');
  const canDelete = hasPermission('vendors.delete');

  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'INACTIVE'>('ALL');
  const [sortKey, setSortKey] = useState<VendorSortKey | null>('name');
  const [sortDirection, setSortDirection] = useState<SortDirection>('asc');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingVendor, setEditingVendor] = useState<Vendor | null>(null);

  const queryFilters = useMemo(
    () => ({
      search: searchTerm.trim() || undefined,
      is_active: statusFilter === 'ALL' ? undefined : statusFilter === 'ACTIVE',
    }),
    [searchTerm, statusFilter]
  );

  const vendorsQuery = useVendorsQuery(queryFilters);
  const createMutation = useCreateVendorMutation();
  const updateMutation = useUpdateVendorMutation();
  const deleteMutation = useDeleteVendorMutation();

  const vendors = useMemo(() => vendorsQuery.data ?? [], [vendorsQuery.data]);

  const sortedVendors = useMemo(
    () =>
      sortTableItems(vendors, sortKey, sortDirection, {
        vendor_code: (v) => v.vendor_code,
        name: (v) => v.name,
        contact_person: (v) => v.contact_person,
        email: (v) => v.email,
        phone: (v) => v.phone,
        city: (v) => `${v.city}, ${v.country}`,
        is_active: (v) => (v.is_active ? 1 : 0),
      }),
    [vendors, sortKey, sortDirection]
  );

  const totalPages = Math.max(1, Math.ceil(sortedVendors.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const paginatedVendors = useMemo(
    () => sortedVendors.slice((safePage - 1) * pageSize, safePage * pageSize),
    [sortedVendors, safePage, pageSize]
  );

  const handleSort = (key: VendorSortKey) => {
    if (sortKey === key) {
      setSortDirection((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDirection('asc');
    }
    setPage(1);
  };

  const handleOpenCreate = () => {
    setEditingVendor(null);
    setModalOpen(true);
  };

  const handleOpenEdit = (vendor: Vendor) => {
    setEditingVendor(vendor);
    setModalOpen(true);
  };

  const handleFormSubmit = async (payload: VendorCreatePayload) => {
    try {
      if (editingVendor) {
        await updateMutation.mutateAsync({ vendorId: editingVendor.id, payload });
        toast.success(`Vendor "${payload.name}" updated successfully.`);
      } else {
        await createMutation.mutateAsync(payload);
        toast.success(`Vendor "${payload.name}" added successfully.`);
      }
      setModalOpen(false);
      setEditingVendor(null);
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail ||
        'Failed to save vendor.';
      toast.error(msg);
    }
  };

  const handleDelete = async (vendor: Vendor) => {
    const confirmed = await confirmAction({
      title: 'Delete Vendor',
      message: `Are you sure you want to delete "${vendor.name}" (${vendor.vendor_code})? This action cannot be undone.`,
      confirmText: 'Delete',
      variant: 'destructive',
    });
    if (!confirmed) return;
    try {
      await deleteMutation.mutateAsync(vendor.id);
      toast.success(`Vendor "${vendor.name}" deleted.`);
    } catch {
      toast.error('Failed to delete vendor.');
    }
  };

  return (
    <div className="space-y-4" data-testid="vendors-page">
      {/* Toolbar matching Users page */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-1 flex-wrap items-center gap-2.5 min-w-[260px]">
          <div className="relative flex-1 max-w-sm min-w-[200px]">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => {
                setSearchTerm(e.target.value);
                setPage(1);
              }}
              placeholder="Search vendors by name, code, contact, email..."
              aria-label="Search vendors"
              className="h-9 w-full rounded-md border border-border bg-background pl-9 pr-3 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
            />
          </div>

          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value as 'ALL' | 'ACTIVE' | 'INACTIVE');
              setPage(1);
            }}
            aria-label="Filter vendors by status"
            className="h-9 rounded-md border border-border bg-background px-3 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
          >
            <option value="ALL">All Statuses</option>
            <option value="ACTIVE">Active</option>
            <option value="INACTIVE">Inactive</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            leftIcon={
              <RefreshCw
                className={`h-3.5 w-3.5 ${vendorsQuery.isFetching ? 'animate-spin' : ''}`}
              />
            }
            onClick={() => void vendorsQuery.refetch()}
          >
            Refresh
          </Button>
          {canCreate && (
            <>
              <Button
                type="button"
                variant="outline"
                size="sm"
                leftIcon={<Upload className="h-3.5 w-3.5" />}
                onClick={() => navigate('/vendors/import')}
              >
                Bulk Upload
              </Button>
              <Button
                type="button"
                variant="primary"
                size="sm"
                leftIcon={<Plus className="h-3.5 w-3.5" />}
                onClick={handleOpenCreate}
              >
                Add Vendor
              </Button>
            </>
          )}
        </div>
      </div>

      {vendorsQuery.isError && (
        <Alert type="error" title="Unable to load vendors">
          Failed to fetch vendors from the server.
        </Alert>
      )}

      {/* Table Card with sticky header + internal scroll + docked pagination */}
      <div className="overflow-hidden rounded-xl border border-border bg-card shadow-card">
        <div className="max-h-[calc(100vh-260px)] overflow-auto">
          <table className="w-full min-w-[920px] border-collapse text-left text-xs">
            <thead className="sticky top-0 z-10 border-b border-border bg-muted/95 backdrop-blur-sm text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              <tr>
                <th className="px-4 py-3 w-14">Sl. No</th>
                <SortableTableHeader
                  label="Code"
                  active={sortKey === 'vendor_code'}
                  direction={sortDirection}
                  onSort={() => handleSort('vendor_code')}
                />
                <SortableTableHeader
                  label="Vendor Name"
                  active={sortKey === 'name'}
                  direction={sortDirection}
                  onSort={() => handleSort('name')}
                />
                <SortableTableHeader
                  label="Contact Person"
                  active={sortKey === 'contact_person'}
                  direction={sortDirection}
                  onSort={() => handleSort('contact_person')}
                />
                <SortableTableHeader
                  label="Email"
                  active={sortKey === 'email'}
                  direction={sortDirection}
                  onSort={() => handleSort('email')}
                />
                <SortableTableHeader
                  label="Phone"
                  active={sortKey === 'phone'}
                  direction={sortDirection}
                  onSort={() => handleSort('phone')}
                />
                <SortableTableHeader
                  label="Location"
                  active={sortKey === 'city'}
                  direction={sortDirection}
                  onSort={() => handleSort('city')}
                />
                <SortableTableHeader
                  label="Status"
                  active={sortKey === 'is_active'}
                  direction={sortDirection}
                  onSort={() => handleSort('is_active')}
                />
                {(canUpdate || canDelete) && (
                  <th className="px-4 py-3 text-right">Actions</th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {vendorsQuery.isLoading ? (
                <tr>
                  <td
                    colSpan={canUpdate || canDelete ? 9 : 8}
                    className="px-4 py-12 text-center text-muted-foreground"
                  >
                    Loading vendors...
                  </td>
                </tr>
              ) : paginatedVendors.length === 0 ? (
                <tr>
                  <td
                    colSpan={canUpdate || canDelete ? 9 : 8}
                    className="px-4 py-12 text-center text-muted-foreground"
                  >
                    <Building2 className="mx-auto mb-2 h-8 w-8 text-muted-foreground/40" />
                    <p className="font-medium text-foreground">No vendors found</p>
                    <p className="mt-0.5 text-[11px]">
                      {searchTerm
                        ? 'Try adjusting your search or status filter.'
                        : 'Click "Add Vendor" or "Bulk Upload" to add vendors.'}
                    </p>
                  </td>
                </tr>
              ) : (
                paginatedVendors.map((vendor, index) => (
                  <tr
                    key={vendor.id}
                    className="transition-colors hover:bg-muted/30"
                  >
                    <td className="px-4 py-3 font-mono text-muted-foreground tabular-nums">
                      {(safePage - 1) * pageSize + index + 1}
                    </td>
                    <td className="px-4 py-3 font-mono font-semibold text-primary whitespace-nowrap">
                      {vendor.vendor_code}
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-medium text-foreground">{vendor.name}</div>
                      {vendor.website && (
                        <a
                          href={vendor.website}
                          target="_blank"
                          rel="noreferrer"
                          className="mt-0.5 inline-flex items-center gap-1 text-[11px] text-primary hover:underline"
                        >
                          <span className="max-w-[180px] truncate">{vendor.website}</span>
                          <ExternalLink className="h-3 w-3 shrink-0" />
                        </a>
                      )}
                    </td>
                    <td className="px-4 py-3 text-foreground">{vendor.contact_person}</td>
                    <td className="px-4 py-3">
                      <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                        <Mail className="h-3.5 w-3.5 shrink-0" />
                        <span>{vendor.email}</span>
                      </span>
                    </td>
                    <td className="px-4 py-3 font-mono tabular-nums">
                      <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                        <Phone className="h-3.5 w-3.5 shrink-0" />
                        <span>{vendor.phone}</span>
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <Tooltip
                        title={`${vendor.address}, ${vendor.city}, ${vendor.state}, ${vendor.country} - ${vendor.postal_code}`}
                      >
                        <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                          <MapPin className="h-3.5 w-3.5 shrink-0" />
                          <span>
                            {vendor.city}, {vendor.country}
                          </span>
                        </span>
                      </Tooltip>
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                          vendor.is_active
                            ? 'bg-success/10 text-success border border-success/30'
                            : 'bg-muted text-muted-foreground border border-border'
                        }`}
                      >
                        {vendor.is_active ? 'Active' : 'Inactive'}
                      </span>
                    </td>
                    {(canUpdate || canDelete) && (
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center justify-end gap-1">
                          {canUpdate && (
                            <Tooltip title="Edit vendor">
                              <button
                                type="button"
                                onClick={() => handleOpenEdit(vendor)}
                                aria-label={`Edit ${vendor.name}`}
                                className="rounded p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                              >
                                <Edit2 className="h-3.5 w-3.5" />
                              </button>
                            </Tooltip>
                          )}
                          {canDelete && (
                            <Tooltip title="Delete vendor">
                              <button
                                type="button"
                                onClick={() => void handleDelete(vendor)}
                                aria-label={`Delete ${vendor.name}`}
                                className="rounded p-1.5 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </Tooltip>
                          )}
                        </div>
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <TablePagination
          page={safePage}
          pageSize={pageSize}
          total={sortedVendors.length}
          onPageChange={setPage}
          onPageSizeChange={(size) => {
            setPageSize(size);
            setPage(1);
          }}
        />
      </div>

      <VendorFormModal
        isOpen={modalOpen}
        onClose={() => {
          setModalOpen(false);
          setEditingVendor(null);
        }}
        vendor={editingVendor}
        isSubmitting={createMutation.isPending || updateMutation.isPending}
        onSubmit={handleFormSubmit}
      />
    </div>
  );
}

export default VendorsPage;
