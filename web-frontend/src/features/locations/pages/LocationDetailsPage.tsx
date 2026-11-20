/**
 * LocationDetailsPage Component.
 * Master orchestrator for single Location details (/locations/:locationId).
 * Coordinates:
 * - Authoritative location detail query with TanStack Query.
 * - Tabbed presentation: Overview, Maintenance Teams, Document Attachments.
 * - Modals: Edit Metadata, Move Location (reparenting), Assign Team.
 * - Permission checks (update, move, manage responsibility, upload documents).
 * - Comprehensive 404/error/loading handling.
 */

import React, { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  FileText,
  MapPin,
  Paperclip,
  RefreshCw,
  Users,
} from 'lucide-react';
import axios from 'axios';
import { Button } from '@/components/ui/Button';
import { useAuthStore } from '@/store/auth.store';
import { useLocationDetailQuery } from '@/features/locations/hooks/useLocationDetailQuery';
import { LocationDetailsHeader } from '@/features/locations/components/LocationDetailsHeader';
import { LocationOverviewTab } from '@/features/locations/components/LocationOverviewTab';
import { LocationTeamsPanel } from '@/features/locations/components/LocationTeamsPanel';
import { LocationDocumentPanel } from '@/features/locations/components/LocationDocumentPanel';
import { EditLocationModal } from '@/features/locations/components/dialogs/EditLocationModal';
import { MoveLocationDialog } from '@/features/locations/components/dialogs/MoveLocationDialog';
import { AssignTeamModal } from '@/features/locations/components/dialogs/AssignTeamModal';
import { LocationLifecycleDialog } from '@/features/locations/components/dialogs/LocationLifecycleDialog';
import { LocationSubtreeActionDialog } from '@/features/locations/components/dialogs/LocationSubtreeActionDialog';
import type { LocationLifecycleAction } from '@/features/locations/types/location.types';
import type { SubtreeOperationType } from '@/features/locations/hooks/useSubtreeActionMutation';

export type LocationDetailTab = 'overview' | 'teams' | 'documents';

export const LocationDetailsPage: React.FC = () => {
  const { locationId } = useParams<{ locationId: string }>();
  const navigate = useNavigate();
  const { hasPermission } = useAuthStore();

  const [activeTab, setActiveTab] = useState<LocationDetailTab>('overview');
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [isMoveDialogOpen, setIsMoveDialogOpen] = useState(false);
  const [isAssignTeamOpen, setIsAssignTeamOpen] = useState(false);
  const [lifecycleAction, setLifecycleAction] = useState<LocationLifecycleAction | null>(null);
  const [subtreeOperation, setSubtreeOperation] = useState<SubtreeOperationType | null>(null);

  // RBAC Permission checks
  const canUpdate = hasPermission('locations.update');
  const canMove = hasPermission('locations.move');
  const canChangeCode = hasPermission('locations.change_code');
  const canManageTeams = hasPermission('locations.manage_responsibility');
  const canUploadDocs = hasPermission('locations.documents.upload');
  const canReadDocs = hasPermission('locations.documents.read');
  const canDeactivate = hasPermission('locations.deactivate');
  const canReactivate = hasPermission('locations.reactivate');
  const canArchive = hasPermission('locations.archive');
  const canDeactivateSubtree = hasPermission('locations.deactivate_subtree');
  const canArchiveSubtree = hasPermission('locations.archive_subtree');

  // Detail query
  const {
    data: location,
    isLoading,
    error,
    refetch,
  } = useLocationDetailQuery(locationId, {
    enabled: Boolean(locationId),
    refetchOnMount: 'always',
  });

  // Handle 404 Not Found
  const is404 =
    axios.isAxiosError(error) && error.response?.status === 404;

  if (isLoading) {
    return (
      <div className="flex h-96 flex-col items-center justify-center p-6 text-center">
        <RefreshCw className="h-8 w-8 animate-spin text-primary mb-3" />
        <p className="text-sm font-semibold text-foreground">
          Loading Location Details...
        </p>
        <p className="text-xs text-muted-foreground mt-1">
          Fetching authoritative location records and associations.
        </p>
      </div>
    );
  }

  if (is404) {
    return (
      <div className="mx-auto max-w-xl p-8 text-center">
        <div className="rounded-lg border border-border bg-card p-8 shadow-sm">
          <MapPin className="mx-auto h-12 w-12 text-muted-foreground/40 mb-3" />
          <h2 className="text-lg font-bold text-foreground">
            Location Not Found
          </h2>
          <p className="text-xs text-muted-foreground mt-1 mb-6">
            The requested location ID does not exist or may have been permanently removed.
          </p>
          <Button
            variant="primary"
            size="sm"
            onClick={() => navigate('/locations')}
            leftIcon={<ArrowLeft className="h-3.5 w-3.5" />}
          >
            Return to Locations Explorer
          </Button>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="mx-auto max-w-xl p-8">
        <div className="rounded-lg border border-destructive/20 bg-destructive/5 p-6 text-center">
          <AlertTriangle className="mx-auto h-10 w-10 text-destructive mb-2" />
          <h2 className="text-base font-bold text-foreground">
            Unable to Load Location Details
          </h2>
          <p className="text-xs text-muted-foreground mt-1 mb-4">
            {error instanceof Error ? error.message : 'An unexpected error occurred.'}
          </p>
          <div className="flex justify-center gap-3">
            <Button
              variant="outline"
              size="sm"
              onClick={() => navigate('/locations')}
            >
              Back to List
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={() => void refetch()}
              leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
            >
              Retry
            </Button>
          </div>
        </div>
      </div>
    );
  }

  if (!location) {
    return (
      <div className="mx-auto max-w-xl p-8 text-center">
        <div className="rounded-lg border border-border bg-card p-8 shadow-sm">
          <MapPin className="mx-auto h-12 w-12 text-muted-foreground/40 mb-3" />
          <h2 className="text-lg font-bold text-foreground">
            Location Not Found
          </h2>
          <p className="text-xs text-muted-foreground mt-1 mb-6">
            The requested location ID does not exist or may have been permanently removed.
          </p>
          <Button
            variant="primary"
            size="sm"
            onClick={() => navigate('/locations')}
            leftIcon={<ArrowLeft className="h-3.5 w-3.5" />}
          >
            Return to Locations Explorer
          </Button>
        </div>
      </div>
    );
  }

  const teamsCount = location.teams?.length ?? 0;
  const attachmentsCount = location.attachments?.length ?? 0;

  return (
    <div className="flex flex-col min-h-screen bg-background">
      {/* Top Details Header */}
      <LocationDetailsHeader
        location={location}
        canEdit={canUpdate}
        canMove={canMove}
        canDeactivate={canDeactivate}
        canReactivate={canReactivate}
        canArchive={canArchive}
        canDeactivateSubtree={canDeactivateSubtree}
        canArchiveSubtree={canArchiveSubtree}
        onOpenEdit={() => setIsEditModalOpen(true)}
        onOpenMove={() => setIsMoveDialogOpen(true)}
        onOpenDeactivate={() => setLifecycleAction('DEACTIVATE')}
        onOpenReactivate={() => setLifecycleAction('REACTIVATE')}
        onOpenArchive={() => setLifecycleAction('ARCHIVE')}
        onOpenSubtreeDeactivate={() => setSubtreeOperation('DEACTIVATE_SUBTREE')}
        onOpenSubtreeArchive={() => setSubtreeOperation('ARCHIVE_SUBTREE')}
      />

      {/* Navigation Tabs */}
      <div className="border-b border-border bg-card/60 px-4 sm:px-6">
        <nav
          className="flex space-x-6 text-xs font-medium"
          aria-label="Location detail tabs"
        >
          <button
            type="button"
            onClick={() => setActiveTab('overview')}
            className={`flex items-center gap-2 border-b-2 py-3 px-1 transition-colors ${
              activeTab === 'overview'
                ? 'border-primary text-primary font-semibold'
                : 'border-transparent text-muted-foreground hover:text-foreground hover:border-border'
            }`}
          >
            <FileText className="h-4 w-4" />
            <span>Overview & Hierarchy</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('teams')}
            className={`flex items-center gap-2 border-b-2 py-3 px-1 transition-colors ${
              activeTab === 'teams'
                ? 'border-primary text-primary font-semibold'
                : 'border-transparent text-muted-foreground hover:text-foreground hover:border-border'
            }`}
          >
            <Users className="h-4 w-4" />
            <span>Maintenance Teams</span>
            {teamsCount > 0 && (
              <span className="rounded-full bg-muted px-2 py-0.5 font-mono text-[10px] text-muted-foreground">
                {teamsCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('documents')}
            className={`flex items-center gap-2 border-b-2 py-3 px-1 transition-colors ${
              activeTab === 'documents'
                ? 'border-primary text-primary font-semibold'
                : 'border-transparent text-muted-foreground hover:text-foreground hover:border-border'
            }`}
          >
            <Paperclip className="h-4 w-4" />
            <span>Documents & Attachments</span>
            {attachmentsCount > 0 && (
              <span className="rounded-full bg-muted px-2 py-0.5 font-mono text-[10px] text-muted-foreground">
                {attachmentsCount}
              </span>
            )}
          </button>
        </nav>
      </div>

      {/* Active Tab Panel Content */}
      <main className="flex-1 p-4 sm:p-6 max-w-7xl w-full mx-auto">
        {activeTab === 'overview' && (
          <LocationOverviewTab location={location} />
        )}

        {activeTab === 'teams' && (
          <LocationTeamsPanel
            location={location}
            canManage={canManageTeams}
            onOpenAssign={() => setIsAssignTeamOpen(true)}
          />
        )}

        {activeTab === 'documents' && (
          <LocationDocumentPanel
            location={location}
            canUpload={canUploadDocs}
            canRead={canReadDocs}
          />
        )}
      </main>

      {/* Feature Modals */}
      {isEditModalOpen && (
        <EditLocationModal
          isOpen={isEditModalOpen}
          onClose={() => setIsEditModalOpen(false)}
          location={location}
          canChangeCode={canChangeCode}
          onReload={() => void refetch()}
        />
      )}

      {isMoveDialogOpen && (
        <MoveLocationDialog
          isOpen={isMoveDialogOpen}
          onClose={() => setIsMoveDialogOpen(false)}
          location={location}
          onSuccess={() => void refetch()}
        />
      )}

      {isAssignTeamOpen && (
        <AssignTeamModal
          isOpen={isAssignTeamOpen}
          onClose={() => setIsAssignTeamOpen(false)}
          location={location}
        />
      )}

      {lifecycleAction && (
        <LocationLifecycleDialog
          isOpen={Boolean(lifecycleAction)}
          onClose={() => setLifecycleAction(null)}
          location={location}
          action={lifecycleAction}
          onSuccess={() => void refetch()}
        />
      )}

      {subtreeOperation && (
        <LocationSubtreeActionDialog
          isOpen={Boolean(subtreeOperation)}
          onClose={() => setSubtreeOperation(null)}
          location={location}
          operation={subtreeOperation}
          onSuccess={() => void refetch()}
        />
      )}
    </div>
  );
};

export default LocationDetailsPage;
