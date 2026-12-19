import { useState, useEffect } from "react";
import { toast } from "sonner";
import {
  MapPin,
  ChevronDown,
  ChevronUp,
  Search,
  Plus,
  Edit2,
  Trash2,
  Power,
  AlertTriangle,
  Building,
  RefreshCw,
  CheckCircle2,
  XCircle,
  Clock,
} from "lucide-react";
import { AdminRowActions } from "@/components/admin/AdminRowActions";
import {
  getAllLocationStates,
  getDistrictsForStateFirestore,
  getCitiesForLocationFirestore,
  addStateFirestore,
  toggleStateFirestore,
  updateStateFirestore,
  deleteStateFirestore,
  addDistrictFirestore,
  toggleDistrictFirestore,
  updateDistrictFirestore,
  deleteDistrictFirestore,
  addCityFirestore,
  toggleCityFirestore,
  updateCityFirestore,
  deleteCityFirestore,
  getGroupsCountForLocation,
  seedDefaultLocations,
  getCityRequestsFirestore,
  approveCityRequestFirestore,
  rejectCityRequestFirestore,
} from "@/lib/firestore";
import type { LocationState, LocationDistrict, LocationCity, CityRequest } from "@/lib/types";
import { useAuth } from "@/contexts/AuthContext";
import { AdminShell } from "@/components/admin/AdminShell";
import {
  AdminActionButton,
  AdminCard,
  AdminStatCard,
  AdminBadge,
  AdminField,
  AdminModal,
  AdminEmptyState,
  AdminLoadingBox,
  AdminSubTabs,
  ADMIN_INPUT_CLASS,
  ADMIN_SELECT_CLASS,
} from "@/components/admin/AdminConsoleUI";

export default function AdminLocations() {
  const { user, profile } = useAuth();
  const actorUid = user?.uid || "";
  const actorEmail = user?.email || profile?.email || "";
  const [loading, setLoading] = useState(true);
  const [states, setStates] = useState<LocationState[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [expandedState, setExpandedState] = useState<string | null>(null);
  const [activeSection, setActiveSection] = useState<"directory" | "requests">("directory");
  const [cityRequests, setCityRequests] = useState<CityRequest[]>([]);
  const [requestsLoading, setRequestsLoading] = useState(false);
  const [processingRequestId, setProcessingRequestId] = useState<string | null>(null);
  const [rejectRequestTarget, setRejectRequestTarget] = useState<CityRequest | null>(null);
  const [rejectReason, setRejectReason] = useState("");

  // Loaded map for districts and cities per state
  const [districtsMap, setDistrictsMap] = useState<Record<string, LocationDistrict[]>>({});
  const [citiesMap, setCitiesMap] = useState<Record<string, LocationCity[]>>({});

  // Modals state
  const [addStateOpen, setAddStateOpen] = useState(false);
  const [newStateName, setNewStateName] = useState("");

  const [editStateItem, setEditStateItem] = useState<LocationState | null>(null);
  const [editStateName, setEditStateName] = useState("");

  const [addDistrictState, setAddDistrictState] = useState<string | null>(null);
  const [newDistrictName, setNewDistrictName] = useState("");

  const [editDistrictItem, setEditDistrictItem] = useState<LocationDistrict | null>(null);
  const [editDistrictName, setEditDistrictName] = useState("");

  const [addCityContext, setAddCityContext] = useState<{ stateName: string; districtName: string } | null>(null);
  const [newCityName, setNewCityName] = useState("");

  const [editCityItem, setEditCityItem] = useState<LocationCity | null>(null);
  const [editCityName, setEditCityName] = useState("");
  const [editCityDistrictName, setEditCityDistrictName] = useState("");

  // Delete confirmation modal state
  const [deleteTarget, setDeleteTarget] = useState<{
    type: "state" | "district" | "city";
    item: LocationState | LocationDistrict | LocationCity;
    groupCount: number;
  } | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [syncingDefaults, setSyncingDefaults] = useState(false);

  // Re-sync Default Indian States & Districts
  const handleSyncDefaults = async () => {
    setSyncingDefaults(true);
    try {
      toast.info("Verifying & installing default India location records...");
      const res = await seedDefaultLocations();
      if (res.success) {
        if (res.statesAdded > 0 || res.districtsAdded > 0) {
          toast.success(
            `Sync complete! Added: ${res.statesAdded} States/UTs, ${res.districtsAdded} Districts. Skipped: ${res.skipped}.`
          );
        } else {
          toast.success("India location database is already synchronized.");
        }
      } else {
        toast.error(`Sync failed: ${res.message}`);
      }
      await loadStates();
    } catch (err: any) {
      toast.error(`Failed to sync default location records: ${err?.message || err}`);
    } finally {
      setSyncingDefaults(false);
    }
  };

  // Load States from Firestore
  const loadStates = async () => {
    setLoading(true);
    try {
      const data = await getAllLocationStates(true);
      setStates(data);
    } catch {
      toast.error("Failed to load states from Firestore");
    } finally {
      setLoading(false);
    }
  };

  const loadCityRequests = async () => {
    setRequestsLoading(true);
    try {
      const items = await getCityRequestsFirestore();
      setCityRequests(items);
    } catch {
      toast.error("Failed to load city requests");
    } finally {
      setRequestsLoading(false);
    }
  };

  useEffect(() => {
    loadStates();
    void loadCityRequests();
  }, []);

  // Expand state & load its districts & cities from Firestore
  const handleToggleExpand = async (stateName: string) => {
    if (expandedState === stateName) {
      setExpandedState(null);
      return;
    }

    setExpandedState(stateName);
    try {
      const [dists, cits] = await Promise.all([
        getDistrictsForStateFirestore(stateName, true),
        getCitiesForLocationFirestore(stateName, undefined, true),
      ]);
      setDistrictsMap((prev) => ({ ...prev, [stateName]: dists }));
      setCitiesMap((prev) => ({ ...prev, [stateName]: cits }));
    } catch {
      toast.error(`Failed to load districts & cities for ${stateName}`);
    }
  };

  // Reload districts and cities for expanded state
  const reloadStateDetails = async (stateName: string) => {
    try {
      const [dists, cits] = await Promise.all([
        getDistrictsForStateFirestore(stateName, true),
        getCitiesForLocationFirestore(stateName, undefined, true),
      ]);
      setDistrictsMap((prev) => ({ ...prev, [stateName]: dists }));
      setCitiesMap((prev) => ({ ...prev, [stateName]: cits }));
    } catch (e) {
      console.warn("Reload failed", e);
    }
  };

  // ─── STATE HANDLERS ───

  const handleAddState = async () => {
    if (!newStateName.trim()) {
      toast.error("State name is required.");
      return;
    }
    try {
      await addStateFirestore(newStateName.trim(), actorUid, actorEmail);
      toast.success(`State "${newStateName.trim()}" added to Firestore`);
      setNewStateName("");
      setAddStateOpen(false);
      await loadStates();
    } catch (err: any) {
      toast.error(err?.message || "Failed to add state");
    }
  };

  const handleToggleState = async (st: LocationState) => {
    try {
      const newStatus = !st.enabled;
      await toggleStateFirestore(st.id, st.name, newStatus, actorUid, actorEmail);
      toast.success(newStatus ? `State "${st.name}" enabled` : `State "${st.name}" disabled`);
      setStates((prev) =>
        prev.map((item) =>
          item.id === st.id
            ? { ...item, enabled: newStatus, status: newStatus ? "active" : "disabled" }
            : item
        )
      );
    } catch {
      toast.error("Failed to update state status");
    }
  };

  const handleSaveEditState = async () => {
    if (!editStateItem || !editStateName.trim()) return;
    const oldName = editStateItem.name;
    const nextName = editStateName.trim();
    try {
      await updateStateFirestore(editStateItem.id, nextName, editStateItem.enabled, actorUid, actorEmail);
      toast.success(`State updated to "${nextName}"`);
      setEditStateItem(null);
      if (expandedState === oldName) {
        setExpandedState(nextName);
        await reloadStateDetails(nextName);
      }
      await loadStates();
    } catch (err: any) {
      toast.error(err?.message || "Failed to update state");
    }
  };

  const promptDeleteState = async (st: LocationState) => {
    const count = await getGroupsCountForLocation(st.name);
    setDeleteTarget({ type: "state", item: st, groupCount: count });
  };

  // ─── DISTRICT HANDLERS ───

  const handleAddDistrict = async () => {
    if (!addDistrictState || !newDistrictName.trim()) return;
    try {
      await addDistrictFirestore(addDistrictState, newDistrictName.trim(), actorUid, actorEmail);
      toast.success(`District "${newDistrictName.trim()}" added to ${addDistrictState}`);
      setNewDistrictName("");
      setAddDistrictState(null);
      await reloadStateDetails(addDistrictState);
    } catch (err: any) {
      toast.error(err?.message || "Failed to add district");
    }
  };

  const handleToggleDistrict = async (d: LocationDistrict) => {
    try {
      const newStatus = !d.enabled;
      await toggleDistrictFirestore(d.id, d.stateName, d.name, newStatus, actorUid, actorEmail);
      toast.success(newStatus ? `District "${d.name}" enabled` : `District "${d.name}" disabled`);
      await reloadStateDetails(d.stateName);
    } catch {
      toast.error("Failed to update district status");
    }
  };

  const handleSaveEditDistrict = async () => {
    if (!editDistrictItem || !editDistrictName.trim()) return;
    try {
      await updateDistrictFirestore(
        editDistrictItem.id,
        editDistrictName.trim(),
        editDistrictItem.enabled,
        actorUid,
        actorEmail
      );
      toast.success(`District updated to "${editDistrictName.trim()}"`);
      const stateName = editDistrictItem.stateName;
      setEditDistrictItem(null);
      await reloadStateDetails(stateName);
    } catch (err: any) {
      toast.error(err?.message || "Failed to update district");
    }
  };

  const promptDeleteDistrict = async (d: LocationDistrict) => {
    const count = await getGroupsCountForLocation(undefined, d.name);
    setDeleteTarget({ type: "district", item: d, groupCount: count });
  };

  // ─── CITY HANDLERS ───

  const handleAddCity = async () => {
    if (!addCityContext || !newCityName.trim()) return;
    try {
      await addCityFirestore(
        addCityContext.stateName,
        addCityContext.districtName,
        newCityName.trim(),
        actorUid,
        actorEmail
      );
      toast.success(`City "${newCityName.trim()}" added to ${addCityContext.stateName}`);
      setNewCityName("");
      const stName = addCityContext.stateName;
      setAddCityContext(null);
      await reloadStateDetails(stName);
    } catch (err: any) {
      toast.error(err?.message || "Failed to add city");
    }
  };

  const handleToggleCity = async (c: LocationCity) => {
    try {
      const newStatus = !c.enabled;
      await toggleCityFirestore(c.id, c.name, newStatus, actorUid, actorEmail);
      toast.success(newStatus ? `City "${c.name}" enabled` : `City "${c.name}" disabled`);
      await reloadStateDetails(c.stateName);
    } catch {
      toast.error("Failed to update city status");
    }
  };

  const handleSaveEditCity = async () => {
    if (!editCityItem || !editCityName.trim()) return;
    try {
      await updateCityFirestore(
        editCityItem.id,
        editCityName.trim(),
        editCityItem.enabled,
        actorUid,
        actorEmail,
        editCityDistrictName
      );
      toast.success(`City updated to "${editCityName.trim()}"`);
      const stateName = editCityItem.stateName;
      setEditCityItem(null);
      await reloadStateDetails(stateName);
    } catch (err: any) {
      toast.error(err?.message || "Failed to update city");
    }
  };

  const promptDeleteCity = async (c: LocationCity) => {
    const count = await getGroupsCountForLocation(undefined, undefined, c.name);
    setDeleteTarget({ type: "city", item: c, groupCount: count });
  };

  // ─── CONFIRM DELETE ───

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;

    if (deleteTarget.groupCount > 0) {
      toast.error(
        `This location is being used by ${deleteTarget.groupCount} existing group(s) and cannot be safely deleted. Please disable it instead.`
      );
      setDeleteTarget(null);
      return;
    }

    setDeleting(true);
    try {
      if (deleteTarget.type === "state") {
        const st = deleteTarget.item as LocationState;
        await deleteStateFirestore(st.id, st.name, actorUid, actorEmail);
        toast.success(`State "${st.name}" deleted from Firestore`);
        await loadStates();
      } else if (deleteTarget.type === "district") {
        const dist = deleteTarget.item as LocationDistrict;
        await deleteDistrictFirestore(dist.id, dist.name, dist.stateName, actorUid, actorEmail);
        toast.success(`District "${dist.name}" deleted from Firestore`);
        await reloadStateDetails(dist.stateName);
      } else {
        const city = deleteTarget.item as LocationCity;
        await deleteCityFirestore(city.id, city.name, actorUid, actorEmail);
        toast.success(`City "${city.name}" deleted from Firestore`);
        await reloadStateDetails(city.stateName);
      }
      setDeleteTarget(null);
    } catch {
      toast.error("Failed to delete location");
    } finally {
      setDeleting(false);
    }
  };

  const filteredStates = states.filter((s) =>
    s.name.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const disabledCount = states.filter((s) => !s.enabled).length;
  const pendingRequestsCount = cityRequests.filter((r) => r.status === "pending").length;

  const handleApproveCityRequest = async (req: CityRequest) => {
    setProcessingRequestId(req.id);
    try {
      await approveCityRequestFirestore(req, actorUid, actorEmail);
      toast.success(`Approved and added "${req.cityName}" (${req.district}, ${req.state}).`);
      await loadCityRequests();
      if (expandedState === req.state) {
        await reloadStateDetails(req.state);
      }
    } catch (err: any) {
      toast.error(err?.message || "Failed to approve city request.");
    } finally {
      setProcessingRequestId(null);
    }
  };

  const handleConfirmRejectCityRequest = async () => {
    if (!rejectRequestTarget) return;
    setProcessingRequestId(rejectRequestTarget.id);
    try {
      await rejectCityRequestFirestore(rejectRequestTarget, rejectReason, actorUid, actorEmail);
      toast.success(`Rejected request for "${rejectRequestTarget.cityName}".`);
      setRejectRequestTarget(null);
      setRejectReason("");
      await loadCityRequests();
    } catch (err: any) {
      toast.error(err?.message || "Failed to reject city request.");
    } finally {
      setProcessingRequestId(null);
    }
  };

  return (
    <AdminShell
      title="Firestore Location Management"
      subtitle="Manage Indian states, districts, and custom cities stored in Firestore."
      icon={MapPin}
      activeTab="locations"
      actions={
        <>
          <AdminActionButton
            variant="secondary"
            icon={RefreshCw}
            loading={syncingDefaults}
            onClick={handleSyncDefaults}
            title="Auto-seed missing official Indian states & districts to Firestore (Idempotent)"
          >
            Sync Default India Database
          </AdminActionButton>
          <AdminActionButton
            variant="primary"
            icon={Plus}
            onClick={() => setAddStateOpen(true)}
          >
            Add New State
          </AdminActionButton>
        </>
      }
    >
      {/* Overview Stats */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <AdminStatCard
          icon={MapPin}
          label="Total States"
          value={states.length}
          loading={loading && states.length === 0}
        />
        <AdminStatCard
          icon={MapPin}
          label="Active States"
          value={states.filter((s) => s.enabled).length}
          tone="success"
          loading={loading && states.length === 0}
        />
        <AdminStatCard
          icon={AlertTriangle}
          label="Disabled"
          value={disabledCount}
          tone="danger"
          loading={loading && states.length === 0}
        />
        <AdminStatCard
          icon={Clock}
          label="Pending City Requests"
          value={pendingRequestsCount}
          tone={pendingRequestsCount > 0 ? "warning" : "default"}
          loading={requestsLoading && cityRequests.length === 0}
        />
      </div>

      <AdminSubTabs
        activeKey={activeSection}
        onSelect={setActiveSection}
        items={[
          { key: "directory", label: "States, Districts & Cities", icon: MapPin },
          {
            key: "requests",
            label:
              pendingRequestsCount > 0
                ? `City Requests (${pendingRequestsCount})`
                : "City Requests",
            icon: Clock,
          },
        ]}
      />

      {activeSection === "requests" && (
        <AdminCard className="space-y-4">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div>
              <h2 className="text-sm font-bold text-foreground">Custom City Approval Queue</h2>
              <p className="text-xs text-muted-foreground">
                Approve a request to add and activate that city under its selected State and District.
              </p>
            </div>
            <AdminActionButton
              variant="secondary"
              size="sm"
              icon={RefreshCw}
              loading={requestsLoading}
              onClick={() => void loadCityRequests()}
            >
              Refresh Queue
            </AdminActionButton>
          </div>
          {requestsLoading && cityRequests.length === 0 ? (
            <AdminLoadingBox label="Loading city requests..." />
          ) : cityRequests.length === 0 ? (
            <AdminEmptyState
              icon={Clock}
              message="No custom city requests yet."
              helper="When visitors or members suggest a missing city, it will appear here for review."
            />
          ) : (
            <div className="space-y-2.5">
              {cityRequests.map((req) => (
                <div
                  key={req.id}
                  className="rounded-xl border border-border bg-card p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="text-sm font-semibold text-foreground">{req.cityName}</p>
                      <AdminBadge
                        variant={
                          req.status === "approved"
                            ? "success"
                            : req.status === "rejected"
                            ? "danger"
                            : "warning"
                        }
                      >
                        {req.status}
                      </AdminBadge>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {req.district}, {req.state}
                      {req.requestedByEmail
                        ? ` · Requested by ${req.requestedByEmail}`
                        : req.requestedBy === "visitor"
                        ? " · Requested by visitor"
                        : ""}
                    </p>
                    {req.rejectionReason && (
                      <p className="text-xs text-destructive">Reason: {req.rejectionReason}</p>
                    )}
                  </div>
                  {req.status === "pending" && (
                    <div className="flex items-center gap-2 shrink-0">
                      <AdminActionButton
                        variant="success-ghost"
                        size="sm"
                        icon={CheckCircle2}
                        loading={processingRequestId === req.id}
                        disabled={processingRequestId !== null}
                        onClick={() => void handleApproveCityRequest(req)}
                      >
                        Approve &amp; Add
                      </AdminActionButton>
                      <AdminActionButton
                        variant="danger-ghost"
                        size="sm"
                        icon={XCircle}
                        disabled={processingRequestId !== null}
                        onClick={() => {
                          setRejectRequestTarget(req);
                          setRejectReason("");
                        }}
                      >
                        Reject
                      </AdminActionButton>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </AdminCard>
      )}

      {/* Directory List Card */}
      {activeSection === "directory" && (
      <AdminCard className="space-y-4">
        <div className="relative w-full">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search states in Firestore..."
            className={`${ADMIN_INPUT_CLASS} pl-10`}
          />
        </div>

        {loading ? (
          <AdminLoadingBox label="Syncing locations from Firestore..." />
        ) : filteredStates.length === 0 ? (
          <AdminEmptyState icon={MapPin} message="No matching states found." />
        ) : (
          <div className="space-y-3">
            {filteredStates.map((st) => {
              const isOpen = expandedState === st.name;
              const dists = districtsMap[st.name] || [];
              const cities = citiesMap[st.name] || [];

              return (
                <div
                  key={st.id}
                  className={`rounded-xl border overflow-hidden transition-colors bg-card ${
                    !st.enabled ? "border-destructive/30" : "border-border"
                  }`}
                >
                  {/* State Row Header */}
                  <div className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 p-3 sm:p-4 min-h-[72px]">
                    <button
                      type="button"
                      onClick={() => handleToggleExpand(st.name)}
                      className="flex items-center gap-3 flex-1 min-w-0 text-left cursor-pointer"
                    >
                      <MapPin
                        className={`w-4 h-4 shrink-0 ${
                          !st.enabled ? "text-destructive" : "text-primary"
                        }`}
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <p className="text-sm font-semibold text-foreground">{st.name}</p>
                          {!st.enabled && <AdminBadge variant="danger">Disabled</AdminBadge>}
                        </div>
                        <p className="text-xs text-muted-foreground mt-0.5">
                          Click to view districts &amp; custom cities
                        </p>
                      </div>
                    </button>

                    <div className="flex items-center gap-2 shrink-0 ml-auto">
                      <AdminRowActions
                        rowLabel={st.name}
                        primary={[
                          {
                            id: "toggle",
                            label: st.enabled ? "Disable" : "Enable",
                            icon: Power,
                            variant: st.enabled ? "warning-ghost" : "success-ghost",
                            showLabelOnPrimary: true,
                            onClick: () => handleToggleState(st),
                          },
                          {
                            id: "expand",
                            label: isOpen ? "Collapse State" : "Expand State",
                            icon: isOpen ? ChevronUp : ChevronDown,
                            variant: "subtle",
                            onClick: () => handleToggleExpand(st.name),
                          },
                        ]}
                        more={[
                          {
                            id: "edit",
                            label: "Edit State Name",
                            icon: Edit2,
                            variant: "secondary",
                            onClick: () => {
                              setEditStateItem(st);
                              setEditStateName(st.name);
                            },
                          },
                          {
                            id: "delete",
                            label: "Delete State",
                            icon: Trash2,
                            variant: "danger-ghost",
                            destructive: true,
                            onClick: () => promptDeleteState(st),
                          },
                        ]}
                      />
                    </div>
                  </div>

                  {/* Expanded Details */}
                  {isOpen && (
                    <div className="p-4 sm:p-5 border-t border-border bg-muted/20 space-y-5">
                      {/* Districts Section */}
                      <div className="space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground flex items-center gap-1.5">
                            <Building className="w-4 h-4 text-primary" />
                            Districts in {st.name} ({dists.length})
                          </p>
                          <AdminActionButton
                            variant="secondary"
                            size="sm"
                            icon={Plus}
                            onClick={() => {
                              setAddDistrictState(st.name);
                              setNewDistrictName("");
                            }}
                          >
                            Add District
                          </AdminActionButton>
                        </div>

                        {dists.length === 0 ? (
                          <p className="text-xs text-muted-foreground">
                            No districts loaded in Firestore yet.
                          </p>
                        ) : (
                          <div className="flex flex-wrap gap-2">
                            {dists.map((d) => (
                              <div
                                key={d.id}
                                className={`px-3 py-1.5 rounded-lg border flex items-center gap-2 text-xs transition-colors ${
                                  !d.enabled
                                    ? "bg-destructive/5 border-destructive/30 text-destructive line-through"
                                    : "bg-card border-border text-foreground"
                                }`}
                              >
                                <span className="font-medium">{d.name}</span>

                                <div className="flex items-center gap-1 ml-1 border-l border-border pl-2">
                                  <button
                                    type="button"
                                    onClick={() => handleToggleDistrict(d)}
                                    className="p-1 rounded hover:bg-muted text-muted-foreground hover:text-primary cursor-pointer"
                                    title={d.enabled ? "Disable District" : "Enable District"}
                                    aria-label={d.enabled ? "Disable District" : "Enable District"}
                                  >
                                    <Power className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditDistrictItem(d);
                                      setEditDistrictName(d.name);
                                    }}
                                    className="p-1 rounded hover:bg-muted text-muted-foreground hover:text-primary cursor-pointer"
                                    title="Edit District"
                                    aria-label="Edit District"
                                  >
                                    <Edit2 className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => promptDeleteDistrict(d)}
                                    className="p-1 rounded hover:bg-destructive/10 text-muted-foreground hover:text-destructive cursor-pointer"
                                    title="Delete District"
                                    aria-label="Delete District"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      {/* Cities Section */}
                      <div className="space-y-3 pt-4 border-t border-border">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground flex items-center gap-1.5">
                            <MapPin className="w-4 h-4 text-primary" />
                            Tier-2/3 Cities &amp; Localities ({cities.length})
                          </p>
                          <AdminActionButton
                            variant="secondary"
                            size="sm"
                            icon={Plus}
                            onClick={() => {
                              setAddCityContext({ stateName: st.name, districtName: "" });
                              setNewCityName("");
                            }}
                          >
                            Add City
                          </AdminActionButton>
                        </div>

                        {cities.length === 0 ? (
                          <p className="text-xs text-muted-foreground">
                            No custom cities added for {st.name} yet.
                          </p>
                        ) : (
                          <div className="flex flex-wrap gap-2">
                            {cities.map((c) => (
                              <div
                                key={c.id}
                                className={`px-3 py-1.5 rounded-lg border flex items-center gap-2 text-xs ${
                                  !c.enabled
                                    ? "bg-destructive/5 border-destructive/30 text-destructive line-through"
                                    : "bg-primary/5 border-primary/20 text-foreground"
                                }`}
                              >
                                <span className="font-semibold">
                                  {c.name}
                                  {c.districtName ? (
                                    <span className="font-normal text-muted-foreground">
                                      {" "}
                                      · {c.districtName}
                                    </span>
                                  ) : null}
                                </span>
                                <div className="flex items-center gap-1 ml-1 border-l border-border pl-2">
                                  <button
                                    type="button"
                                    onClick={() => handleToggleCity(c)}
                                    className="p-1 rounded hover:bg-muted text-muted-foreground hover:text-primary cursor-pointer"
                                    title={c.enabled ? "Disable City" : "Enable City"}
                                    aria-label={c.enabled ? "Disable City" : "Enable City"}
                                  >
                                    <Power className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditCityItem(c);
                                      setEditCityName(c.name);
                                      setEditCityDistrictName(c.districtName || "");
                                    }}
                                    className="p-1 rounded hover:bg-muted text-muted-foreground hover:text-primary cursor-pointer"
                                    title="Edit City"
                                    aria-label="Edit City"
                                  >
                                    <Edit2 className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => promptDeleteCity(c)}
                                    className="p-1 rounded hover:bg-destructive/10 text-muted-foreground hover:text-destructive cursor-pointer"
                                    title="Delete City"
                                    aria-label="Delete City"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </AdminCard>
      )}

      {/* Modal: Add State */}
      <AdminModal
        open={addStateOpen}
        onClose={() => setAddStateOpen(false)}
        title="Add New State to Firestore"
        icon={MapPin}
        maxWidthClass="max-w-md"
      >
        <AdminField label="State / UT Name">
          <input
            value={newStateName}
            onChange={(e) => setNewStateName(e.target.value)}
            placeholder="e.g. Telangana, Goa"
            className={ADMIN_INPUT_CLASS}
          />
        </AdminField>
        <div className="flex justify-end gap-2 pt-2 border-t border-border">
          <AdminActionButton variant="secondary" onClick={() => setAddStateOpen(false)}>
            Cancel
          </AdminActionButton>
          <AdminActionButton variant="primary" onClick={handleAddState}>
            Save to Firestore
          </AdminActionButton>
        </div>
      </AdminModal>

      {/* Modal: Edit State */}
      <AdminModal
        open={!!editStateItem}
        onClose={() => setEditStateItem(null)}
        title="Edit State Name"
        icon={Edit2}
        maxWidthClass="max-w-md"
      >
        <AdminField label="State Name">
          <input
            value={editStateName}
            onChange={(e) => setEditStateName(e.target.value)}
            className={ADMIN_INPUT_CLASS}
          />
        </AdminField>
        <div className="flex justify-end gap-2 pt-2 border-t border-border">
          <AdminActionButton variant="secondary" onClick={() => setEditStateItem(null)}>
            Cancel
          </AdminActionButton>
          <AdminActionButton variant="primary" onClick={handleSaveEditState}>
            Update State
          </AdminActionButton>
        </div>
      </AdminModal>

      {/* Modal: Add District */}
      <AdminModal
        open={!!addDistrictState}
        onClose={() => setAddDistrictState(null)}
        title={`Add District to ${addDistrictState || ""}`}
        icon={Building}
        maxWidthClass="max-w-md"
      >
        <AdminField label="District Name">
          <input
            value={newDistrictName}
            onChange={(e) => setNewDistrictName(e.target.value)}
            placeholder="e.g. Cyberabad, North Goa"
            className={ADMIN_INPUT_CLASS}
          />
        </AdminField>
        <div className="flex justify-end gap-2 pt-2 border-t border-border">
          <AdminActionButton variant="secondary" onClick={() => setAddDistrictState(null)}>
            Cancel
          </AdminActionButton>
          <AdminActionButton variant="primary" onClick={handleAddDistrict}>
            Add District
          </AdminActionButton>
        </div>
      </AdminModal>

      {/* Modal: Edit District */}
      <AdminModal
        open={!!editDistrictItem}
        onClose={() => setEditDistrictItem(null)}
        title="Edit District Name"
        icon={Edit2}
        maxWidthClass="max-w-md"
      >
        <AdminField label="District Name">
          <input
            value={editDistrictName}
            onChange={(e) => setEditDistrictName(e.target.value)}
            className={ADMIN_INPUT_CLASS}
          />
        </AdminField>
        <div className="flex justify-end gap-2 pt-2 border-t border-border">
          <AdminActionButton variant="secondary" onClick={() => setEditDistrictItem(null)}>
            Cancel
          </AdminActionButton>
          <AdminActionButton variant="primary" onClick={handleSaveEditDistrict}>
            Update District
          </AdminActionButton>
        </div>
      </AdminModal>

      {/* Modal: Add City */}
      <AdminModal
        open={!!addCityContext}
        onClose={() => setAddCityContext(null)}
        title={`Add City to ${addCityContext?.stateName || ""}`}
        icon={MapPin}
        maxWidthClass="max-w-md"
      >
        {addCityContext && (
          <>
            <div className="space-y-4">
              <AdminField label="Parent District (Optional)">
                <select
                  value={addCityContext.districtName}
                  onChange={(e) =>
                    setAddCityContext((prev) =>
                      prev ? { ...prev, districtName: e.target.value } : null
                    )
                  }
                  className={ADMIN_SELECT_CLASS}
                >
                  <option value="">All Districts in {addCityContext.stateName}</option>
                  {(districtsMap[addCityContext.stateName] || []).map((d) => (
                    <option key={d.id} value={d.name}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </AdminField>
              <AdminField label="City / Locality Name">
                <input
                  value={newCityName}
                  onChange={(e) => setNewCityName(e.target.value)}
                  placeholder="e.g. Whitefield, Bandra, HSR Layout"
                  className={ADMIN_INPUT_CLASS}
                />
              </AdminField>
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-border">
              <AdminActionButton variant="secondary" onClick={() => setAddCityContext(null)}>
                Cancel
              </AdminActionButton>
              <AdminActionButton variant="primary" onClick={handleAddCity}>
                Add City
              </AdminActionButton>
            </div>
          </>
        )}
      </AdminModal>

      {/* Modal: Edit City */}
      <AdminModal
        open={!!editCityItem}
        onClose={() => setEditCityItem(null)}
        title={`Edit City (${editCityItem?.stateName || ""})`}
        icon={Edit2}
        maxWidthClass="max-w-md"
      >
        {editCityItem && (
          <>
            <div className="space-y-4">
              <AdminField label="Parent District (Optional)">
                <select
                  value={editCityDistrictName}
                  onChange={(e) => setEditCityDistrictName(e.target.value)}
                  className={ADMIN_SELECT_CLASS}
                >
                  <option value="">All Districts in {editCityItem.stateName}</option>
                  {(districtsMap[editCityItem.stateName] || []).map((d) => (
                    <option key={d.id} value={d.name}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </AdminField>
              <AdminField label="City Name">
                <input
                  value={editCityName}
                  onChange={(e) => setEditCityName(e.target.value)}
                  className={ADMIN_INPUT_CLASS}
                />
              </AdminField>
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-border">
              <AdminActionButton variant="secondary" onClick={() => setEditCityItem(null)}>
                Cancel
              </AdminActionButton>
              <AdminActionButton variant="primary" onClick={handleSaveEditCity}>
                Update City
              </AdminActionButton>
            </div>
          </>
        )}
      </AdminModal>

      {/* Modal: Delete Confirmation Safety */}
      <AdminModal
        open={!!deleteTarget}
        onClose={() => !deleting && setDeleteTarget(null)}
        title="Confirm Delete Location"
        icon={AlertTriangle}
        maxWidthClass="max-w-md"
      >
        {deleteTarget && (
          <>
            <div className="space-y-3 text-sm text-muted-foreground">
              <p>
                Are you sure you want to permanently delete the {deleteTarget.type}{" "}
                <strong className="text-foreground">{deleteTarget.item.name}</strong> from Firestore?
              </p>

              {deleteTarget.groupCount > 0 ? (
                <div className="p-3 bg-destructive/10 border border-destructive/20 rounded-xl text-xs text-destructive font-semibold">
                  Warning: This location is currently associated with{" "}
                  <strong>{deleteTarget.groupCount} group(s)</strong> in Firestore. Deleting it will
                  disassociate or create unreferenced groups.
                </div>
              ) : (
                <p className="text-xs text-emerald-600 dark:text-emerald-400 font-medium">
                  Safe to delete: No active groups are currently using this location.
                </p>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-border">
              <AdminActionButton
                variant="secondary"
                disabled={deleting}
                onClick={() => setDeleteTarget(null)}
              >
                Cancel
              </AdminActionButton>
              <AdminActionButton
                variant="danger"
                loading={deleting}
                onClick={handleConfirmDelete}
              >
                Confirm Delete
              </AdminActionButton>
            </div>
          </>
        )}
      </AdminModal>

      {/* Modal: Reject City Request */}
      <AdminModal
        open={!!rejectRequestTarget}
        onClose={() => !processingRequestId && setRejectRequestTarget(null)}
        title="Reject City Request"
        icon={XCircle}
        maxWidthClass="max-w-md"
      >
        {rejectRequestTarget && (
          <>
            <p className="text-sm text-muted-foreground">
              Reject request for{" "}
              <strong className="text-foreground">{rejectRequestTarget.cityName}</strong> (
              {rejectRequestTarget.district}, {rejectRequestTarget.state})?
            </p>
            <AdminField label="Reason (Optional)">
              <input
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                maxLength={300}
                placeholder="e.g. Duplicate or misspelled city name"
                className={ADMIN_INPUT_CLASS}
              />
            </AdminField>
            <div className="flex justify-end gap-2 pt-2 border-t border-border">
              <AdminActionButton
                variant="secondary"
                disabled={processingRequestId !== null}
                onClick={() => setRejectRequestTarget(null)}
              >
                Cancel
              </AdminActionButton>
              <AdminActionButton
                variant="danger"
                loading={processingRequestId === rejectRequestTarget.id}
                onClick={() => void handleConfirmRejectCityRequest()}
              >
                Reject Request
              </AdminActionButton>
            </div>
          </>
        )}
      </AdminModal>
    </AdminShell>
  );
}
