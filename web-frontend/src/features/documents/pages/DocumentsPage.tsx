import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Download, Plus, RefreshCw, Search, Trash2, Upload, X } from 'lucide-react';

import { Alert } from '@/components/feedback/Alert';
import { Button } from '@/components/ui/Button';
import { documentsApi, type Document, type DocumentCreateRequest } from '@/lib/api/documents.api';
import { useAuthStore } from '@/store/auth.store';
import { toast } from '@/store/toast.store';

function DocumentsPageInternal() {
  const { hasPermission } = useAuthStore();
  const canCreate = hasPermission('documents.create');
  const canUpdate = hasPermission('documents.update');
  const canDelete = hasPermission('documents.delete');

  const [documents, setDocuments] = useState<Document[]>([]);
  const [total, setTotal] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Filters
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');

  // Pagination
  const [pageSize, setPageSize] = useState(10);
  const [currentPage, setCurrentPage] = useState(1);

  // Upload modal
  const [uploadModalOpen, setUploadModalOpen] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadMetadata, setUploadMetadata] = useState<DocumentCreateRequest>({
    title: '',
    description: '',
    category: 'GENERAL',
    tags: [],
  });

  // Edit modal
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [editingDocument, setEditingDocument] = useState<Document | null>(null);
  const [editMetadata, setEditMetadata] = useState<DocumentCreateRequest>({
    title: '',
    description: '',
    category: 'GENERAL',
    tags: [],
  });
  const [isUpdating, setIsUpdating] = useState(false);

  const loadDocuments = async () => {
    setIsLoading(true);
    setError(null);
    try {
      const response = await documentsApi.listDocuments({
        category: categoryFilter || undefined,
        page: currentPage,
        page_size: pageSize,
      });
      setDocuments(response.items);
      setTotal(response.total);
    } catch {
      setError('Unable to load documents.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    void loadDocuments();
  }, [currentPage, pageSize, categoryFilter]);

  const handleUpload = async () => {
    if (!selectedFile || !uploadMetadata.title) {
      setError('Please select a file and provide a title.');
      return;
    }

    setIsUploading(true);
    setError(null);
    try {
      await documentsApi.uploadDocument(selectedFile, uploadMetadata);
      toast.success('Document uploaded successfully.');
      setUploadModalOpen(false);
      setSelectedFile(null);
      setUploadMetadata({ title: '', description: '', category: 'GENERAL', tags: [] });
      void loadDocuments();
    } catch (err: unknown) {
      const errorObj = err as { response?: { data?: { message?: string } } };
      setError(errorObj.response?.data?.message || 'Failed to upload document.');
    } finally {
      setIsUploading(false);
    }
  };

  const handleUpdate = async () => {
    if (!editingDocument) return;

    setIsUpdating(true);
    setError(null);
    try {
      await documentsApi.updateDocument(editingDocument.id, editMetadata);
      toast.success('Document updated successfully.');
      setEditModalOpen(false);
      setEditingDocument(null);
      void loadDocuments();
    } catch (err: unknown) {
      const errorObj = err as { response?: { data?: { message?: string } } };
      setError(errorObj.response?.data?.message || 'Failed to update document.');
    } finally {
      setIsUpdating(false);
    }
  };

  const handleDelete = async (documentId: string) => {
    if (!confirm('Are you sure you want to delete this document?')) return;

    try {
      await documentsApi.deleteDocument(documentId);
      toast.success('Document deleted successfully.');
      void loadDocuments();
    } catch (err: unknown) {
      const errorObj = err as { response?: { data?: { message?: string } } };
      setError(errorObj.response?.data?.message || 'Failed to delete document.');
    }
  };

  const handleDownload = async (documentId: string, fileName: string) => {
    try {
      const blob = await documentsApi.downloadDocument(documentId);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err: unknown) {
      const errorObj = err as { response?: { data?: { message?: string } } };
      setError(errorObj.response?.data?.message || 'Failed to download document.');
    }
  };

  const formatFileSize = (bytes: number) => {
    if (bytes === 0) return '0 Bytes';
    const k = 1024;
    const sizes = ['Bytes', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return Math.round((bytes / Math.pow(k, i)) * 100) / 100 + ' ' + sizes[i];
  };

  const totalPages = Math.ceil(total / pageSize);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-border pb-4">
        <p className="text-xs text-muted-foreground">
          Manage organization documents, files, and attachments.
          <span className="ml-1 font-medium text-foreground">({total})</span>
        </p>

        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => void loadDocuments()}
            leftIcon={<RefreshCw className="h-4 w-4" />}
          >
            Refresh
          </Button>
          {canCreate && (
            <Button
              variant="primary"
              size="sm"
              onClick={() => setUploadModalOpen(true)}
              leftIcon={<Plus className="h-4 w-4" />}
            >
              Upload Document
            </Button>
          )}
        </div>
      </div>

      {error && (
        <Alert type="error" title="Document Management Alert">
          {error}
        </Alert>
      )}

      {/* Filter and Search Bar */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
          <input
            type="text"
            placeholder="Search by title..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="h-10 w-full rounded-md border border-border bg-card pl-9 pr-3 text-xs text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </div>

        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className="h-10 rounded-md border border-border bg-card px-3 text-xs text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        >
          <option value="">All Categories</option>
          <option value="GENERAL">General</option>
          <option value="POLICY">Policy</option>
          <option value="MANUAL">Manual</option>
          <option value="REPORT">Report</option>
          <option value="CERTIFICATE">Certificate</option>
        </select>

        <Button variant="secondary" size="md" onClick={loadDocuments} leftIcon={<Search className="h-3.5 w-3.5" />}>
          Filter
        </Button>
      </div>

      {/* Documents Table */}
      <div className="rounded-md border border-border bg-card overflow-hidden">
        <div className="overflow-x-auto">
          <div className="max-h-[500px] overflow-y-auto">
            <table className="w-full text-left text-xs sticky-header">
              <thead className="border-b border-border bg-card font-mono text-[11px] font-semibold text-muted-foreground uppercase sticky top-0 z-10">
                <tr>
                  <th className="px-4 py-3 bg-card">Title</th>
                  <th className="px-4 py-3 bg-card">Category</th>
                  <th className="px-4 py-3 bg-card">File Name</th>
                  <th className="px-4 py-3 bg-card">Size</th>
                  <th className="px-4 py-3 bg-card">Type</th>
                  <th className="px-4 py-3 bg-card">Uploaded</th>
                  <th className="px-4 py-3 bg-card text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {isLoading ? (
                  <tr>
                    <td colSpan={7} className="p-8 text-center text-muted-foreground">
                      <div className="inline-flex items-center gap-2">
                        <div className="h-4 w-4 animate-spin rounded-full border-2 border-primary border-t-transparent" />
                        Loading documents...
                      </div>
                    </td>
                  </tr>
                ) : documents.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="p-8 text-center text-muted-foreground">
                      No documents found.
                    </td>
                  </tr>
                ) : (
                  documents.map((doc) => (
                    <tr key={doc.id} className="hover:bg-muted/30 transition-colors">
                      <td className="px-4 py-3 font-medium text-foreground">{doc.title}</td>
                      <td className="px-4 py-3">
                        <span className="rounded bg-muted px-2 py-0.5 font-mono text-xs font-semibold text-foreground border border-border/60">
                          {doc.category}
                        </span>
                      </td>
                      <td className="px-4 py-3 font-mono text-muted-foreground">{doc.file_name}</td>
                      <td className="px-4 py-3 font-mono text-muted-foreground">{formatFileSize(doc.file_size_bytes)}</td>
                      <td className="px-4 py-3 text-muted-foreground">{doc.content_type}</td>
                      <td className="px-4 py-3 text-muted-foreground">{new Date(doc.created_at).toLocaleDateString()}</td>
                      <td className="px-4 py-3 text-right space-x-2">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => handleDownload(doc.id, doc.file_name)}
                          leftIcon={<Download className="h-3.5 w-3.5" />}
                        >
                          Download
                        </Button>
                        {canUpdate && (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              setEditingDocument(doc);
                              setEditMetadata({
                                title: doc.title,
                                description: doc.description || '',
                                category: doc.category,
                                tags: doc.tags || [],
                              });
                              setEditModalOpen(true);
                            }}
                          >
                            Edit
                          </Button>
                        )}
                        {canDelete && (
                          <button
                            type="button"
                            onClick={() => handleDelete(doc.id)}
                            title="Delete document"
                            className="rounded p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Pagination */}
        {total > 0 && (
          <div className="flex items-center justify-between border-t border-border px-4 py-3">
            <div className="flex items-center gap-2">
              <span className="text-xs text-muted-foreground">Rows per page:</span>
              <select
                value={pageSize}
                onChange={(e) => {
                  setPageSize(Number(e.target.value));
                  setCurrentPage(1);
                }}
                className="h-8 rounded-md border border-border bg-card px-2 text-xs text-foreground focus-visible:ring-2 focus-visible:ring-ring"
              >
                <option value={10}>10</option>
                <option value={15}>15</option>
                <option value={20}>20</option>
                <option value={50}>50</option>
              </select>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-xs text-muted-foreground">
                Page {currentPage} of {totalPages}
              </span>
              <div className="flex gap-1">
                <button
                  type="button"
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  disabled={currentPage <= 1}
                  aria-label="Previous page"
                  className="px-2 py-1 text-sm font-bold leading-none text-foreground disabled:cursor-not-allowed disabled:opacity-40 hover:text-primary"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                  disabled={currentPage >= totalPages}
                  aria-label="Next page"
                  className="px-2 py-1 text-sm font-bold leading-none text-foreground disabled:cursor-not-allowed disabled:opacity-40 hover:text-primary"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Upload Modal */}
      {uploadModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-background/80 backdrop-blur-sm"
            onClick={() => setUploadModalOpen(false)}
          />
          <div className="relative w-full max-w-lg rounded-lg border border-border bg-card p-6 shadow-xl z-10 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-foreground">Upload Document</h2>
              <button
                type="button"
                onClick={() => setUploadModalOpen(false)}
                className="text-muted-foreground hover:text-foreground"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="text-xs font-medium text-foreground mb-1 block">File</label>
                <input
                  type="file"
                  onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
                  className="w-full text-xs text-muted-foreground file:mr-4 file:py-2 file:px-4 file:rounded-md file:border-0 file:text-xs file:font-semibold file:bg-primary file:text-primary-foreground hover:file:bg-primary/90"
                />
              </div>

              <div>
                <label className="text-xs font-medium text-foreground mb-1 block">Title *</label>
                <input
                  type="text"
                  value={uploadMetadata.title}
                  onChange={(e) => setUploadMetadata({ ...uploadMetadata, title: e.target.value })}
                  className="w-full rounded-md border border-border bg-card px-3 py-2 text-xs text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                  placeholder="Document title"
                />
              </div>

              <div>
                <label className="text-xs font-medium text-foreground mb-1 block">Description</label>
                <textarea
                  value={uploadMetadata.description}
                  onChange={(e) => setUploadMetadata({ ...uploadMetadata, description: e.target.value })}
                  className="w-full rounded-md border border-border bg-card px-3 py-2 text-xs text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                  placeholder="Document description"
                  rows={3}
                />
              </div>

              <div>
                <label className="text-xs font-medium text-foreground mb-1 block">Category</label>
                <select
                  value={uploadMetadata.category}
                  onChange={(e) => setUploadMetadata({ ...uploadMetadata, category: e.target.value })}
                  className="w-full rounded-md border border-border bg-card px-3 py-2 text-xs text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <option value="GENERAL">General</option>
                  <option value="POLICY">Policy</option>
                  <option value="MANUAL">Manual</option>
                  <option value="REPORT">Report</option>
                  <option value="CERTIFICATE">Certificate</option>
                </select>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-4 border-t border-border">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setUploadModalOpen(false)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="primary"
                size="sm"
                disabled={isUploading}
                isLoading={isUploading}
                onClick={handleUpload}
                leftIcon={<Upload className="h-3.5 w-3.5" />}
              >
                Upload
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Modal */}
      {editModalOpen && editingDocument && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-background/80 backdrop-blur-sm"
            onClick={() => setEditModalOpen(false)}
          />
          <div className="relative w-full max-w-lg rounded-lg border border-border bg-card p-6 shadow-xl z-10 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-foreground">Edit Document</h2>
              <button
                type="button"
                onClick={() => setEditModalOpen(false)}
                className="text-muted-foreground hover:text-foreground"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="text-xs font-medium text-foreground mb-1 block">Title</label>
                <input
                  type="text"
                  value={editMetadata.title}
                  onChange={(e) => setEditMetadata({ ...editMetadata, title: e.target.value })}
                  className="w-full rounded-md border border-border bg-card px-3 py-2 text-xs text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                />
              </div>

              <div>
                <label className="text-xs font-medium text-foreground mb-1 block">Description</label>
                <textarea
                  value={editMetadata.description}
                  onChange={(e) => setEditMetadata({ ...editMetadata, description: e.target.value })}
                  className="w-full rounded-md border border-border bg-card px-3 py-2 text-xs text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                  rows={3}
                />
              </div>

              <div>
                <label className="text-xs font-medium text-foreground mb-1 block">Category</label>
                <select
                  value={editMetadata.category}
                  onChange={(e) => setEditMetadata({ ...editMetadata, category: e.target.value })}
                  className="w-full rounded-md border border-border bg-card px-3 py-2 text-xs text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <option value="GENERAL">General</option>
                  <option value="POLICY">Policy</option>
                  <option value="MANUAL">Manual</option>
                  <option value="REPORT">Report</option>
                  <option value="CERTIFICATE">Certificate</option>
                </select>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-4 border-t border-border">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setEditModalOpen(false)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="primary"
                size="sm"
                disabled={isUpdating}
                isLoading={isUpdating}
                onClick={handleUpdate}
              >
                Save Changes
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export function DocumentsPage() {
  return <DocumentsPageInternal />;
}
