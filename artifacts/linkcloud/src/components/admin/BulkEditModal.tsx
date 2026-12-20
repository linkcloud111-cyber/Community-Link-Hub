import { useState } from "react";
import { Edit3 } from "lucide-react";
import { toast } from "sonner";
import {
  ADMIN_INPUT_CLASS,
  ADMIN_SELECT_CLASS,
  AdminActionButton,
  AdminField,
  AdminModal,
} from "@/components/admin/AdminConsoleUI";
import { ALLOWED_MINIMUM_AGE_OPTIONS } from "@/lib/bulk-import-policy";
import { runBulkGroupsActionChunked } from "@/lib/bulk-import-client";
import { useTaxonomy } from "@/contexts/TaxonomyContext";

export interface BulkEditModalProps {
  open: boolean;
  onClose: () => void;
  selectedIds: string[];
  onApplied: () => void;
}

export default function BulkEditModal({
  open,
  onClose,
  selectedIds,
  onApplied,
}: BulkEditModalProps) {
  const { activeCategories, activePlatforms, activeContentTypes, activeLanguages } = useTaxonomy();

  const [categoryId, setCategoryId] = useState("");
  const [platform, setPlatform] = useState("");
  const [contentType, setContentType] = useState("");
  const [language, setLanguage] = useState("");
  const [stateName, setStateName] = useState("");
  const [district, setDistrict] = useState("");
  const [city, setCity] = useState("");
  const [minimumAge, setMinimumAge] = useState("");
  const [featured, setFeatured] = useState<"" | "true" | "false">("");
  const [pinned, setPinned] = useState<"" | "true" | "false">("");
  const [hidden, setHidden] = useState<"" | "true" | "false">("");
  const [linkStatus, setLinkStatus] = useState<"" | "active" | "inactive">("");

  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<
    Array<{ id: string; name: string; changes: Record<string, { before: any; after: any }> }> | null
  >(null);

  const buildUpdatesPayload = (): Record<string, any> => {
    const out: Record<string, any> = {};
    if (categoryId) {
      const cat = activeCategories.find((c) => c.id === categoryId);
      out.categoryId = categoryId;
      if (cat) out.categoryName = cat.name;
    }
    if (platform) out.platform = platform;
    if (contentType) out.contentType = contentType;
    if (language) out.language = language;
    if (stateName.trim()) out.state = stateName.trim();
    if (district.trim()) out.district = district.trim();
    if (city.trim()) out.city = city.trim();
    if (minimumAge) out.minimumAge = minimumAge;
    if (featured !== "") out.featured = featured === "true";
    if (pinned !== "") out.pinned = pinned === "true";
    if (hidden !== "") out.hidden = hidden === "true";
    if (linkStatus !== "") out.linkStatus = linkStatus;
    return out;
  };

  const handlePreviewDiff = async () => {
    const updates = buildUpdatesPayload();
    if (Object.keys(updates).length === 0) {
      toast.error("Choose at least one field to update.");
      return;
    }
    setBusy(true);
    try {
      const res = await runBulkGroupsActionChunked({
        action: "edit",
        mode: "dry-run",
        groupIds: selectedIds,
        updates,
      });
      setPreview(res.preview);
      toast.success(`Diff preview ready for ${res.preview.length} group(s).`);
    } catch (err: any) {
      toast.error(err?.message || "Failed to generate diff preview.");
    } finally {
      setBusy(false);
    }
  };

  const handleApply = async () => {
    const updates = buildUpdatesPayload();
    if (Object.keys(updates).length === 0) return;
    setBusy(true);
    try {
      const res = await runBulkGroupsActionChunked({
        action: "edit",
        mode: "apply",
        groupIds: selectedIds,
        updates,
      });
      toast.success(`Updated ${res.updatedIds.length} group(s).`);
      setPreview(null);
      onApplied();
      onClose();
    } catch (err: any) {
      toast.error(err?.message || "Bulk edit failed.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <AdminModal
      open={open}
      onClose={() => {
        if (!busy) {
          setPreview(null);
          onClose();
        }
      }}
      title={`Bulk Edit (${selectedIds.length} selected)`}
      icon={Edit3}
      maxWidthClass="max-w-2xl"
    >
      <div className="space-y-4">
        <p className="text-xs text-muted-foreground">
          Only allowlisted fields you set below will change. Leave any field blank to keep its current value.
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <AdminField label="Category">
            <select
              value={categoryId}
              onChange={(e) => {
                setCategoryId(e.target.value);
                setPreview(null);
              }}
              className={ADMIN_SELECT_CLASS}
            >
              <option value="">-- No change --</option>
              {activeCategories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </AdminField>

          <AdminField label="Platform">
            <select
              value={platform}
              onChange={(e) => {
                setPlatform(e.target.value);
                setPreview(null);
              }}
              className={ADMIN_SELECT_CLASS}
            >
              <option value="">-- No change --</option>
              {activePlatforms.map((p) => (
                <option key={p.id} value={p.name}>
                  {p.name}
                </option>
              ))}
            </select>
          </AdminField>

          <AdminField label="Content Type">
            <select
              value={contentType}
              onChange={(e) => {
                setContentType(e.target.value);
                setPreview(null);
              }}
              className={ADMIN_SELECT_CLASS}
            >
              <option value="">-- No change --</option>
              {activeContentTypes.map((c) => (
                <option key={c.id} value={c.name}>
                  {c.name}
                </option>
              ))}
            </select>
          </AdminField>

          <AdminField label="Language">
            <select
              value={language}
              onChange={(e) => {
                setLanguage(e.target.value);
                setPreview(null);
              }}
              className={ADMIN_SELECT_CLASS}
            >
              <option value="">-- No change --</option>
              {activeLanguages.map((l) => (
                <option key={l.id} value={l.name}>
                  {l.name}
                </option>
              ))}
            </select>
          </AdminField>

          <AdminField label="State">
            <input
              type="text"
              value={stateName}
              onChange={(e) => {
                setStateName(e.target.value);
                setPreview(null);
              }}
              placeholder="No change"
              className={ADMIN_INPUT_CLASS}
            />
          </AdminField>

          <AdminField label="District">
            <input
              type="text"
              value={district}
              onChange={(e) => {
                setDistrict(e.target.value);
                setPreview(null);
              }}
              placeholder="No change"
              className={ADMIN_INPUT_CLASS}
            />
          </AdminField>

          <AdminField label="City">
            <input
              type="text"
              value={city}
              onChange={(e) => {
                setCity(e.target.value);
                setPreview(null);
              }}
              placeholder="No change"
              className={ADMIN_INPUT_CLASS}
            />
          </AdminField>

          <AdminField label="Minimum Age">
            <select
              value={minimumAge}
              onChange={(e) => {
                setMinimumAge(e.target.value);
                setPreview(null);
              }}
              className={ADMIN_SELECT_CLASS}
            >
              <option value="">-- No change --</option>
              {ALLOWED_MINIMUM_AGE_OPTIONS.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          </AdminField>

          <AdminField label="Featured">
            <select
              value={featured}
              onChange={(e) => {
                setFeatured(e.target.value as "" | "true" | "false");
                setPreview(null);
              }}
              className={ADMIN_SELECT_CLASS}
            >
              <option value="">-- No change --</option>
              <option value="true">Featured</option>
              <option value="false">Not Featured</option>
            </select>
          </AdminField>

          <AdminField label="Pinned">
            <select
              value={pinned}
              onChange={(e) => {
                setPinned(e.target.value as "" | "true" | "false");
                setPreview(null);
              }}
              className={ADMIN_SELECT_CLASS}
            >
              <option value="">-- No change --</option>
              <option value="true">Pinned</option>
              <option value="false">Not Pinned</option>
            </select>
          </AdminField>

          <AdminField label="Hidden">
            <select
              value={hidden}
              onChange={(e) => {
                setHidden(e.target.value as "" | "true" | "false");
                setPreview(null);
              }}
              className={ADMIN_SELECT_CLASS}
            >
              <option value="">-- No change --</option>
              <option value="true">Hidden</option>
              <option value="false">Visible</option>
            </select>
          </AdminField>

          <AdminField label="Link Status">
            <select
              value={linkStatus}
              onChange={(e) => {
                setLinkStatus(e.target.value as "" | "active" | "inactive");
                setPreview(null);
              }}
              className={ADMIN_SELECT_CLASS}
            >
              <option value="">-- No change --</option>
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
            </select>
          </AdminField>
        </div>

        {preview && (
          <div className="rounded-lg border border-border bg-muted/30 p-3 space-y-2 max-h-52 overflow-y-auto text-xs">
            <p className="font-semibold text-foreground">Diff Preview ({preview.length} group(s))</p>
            {preview.slice(0, 50).map((item) => {
              const entries = Object.entries(item.changes);
              return (
                <div key={item.id} className="border-t border-border pt-1.5">
                  <p className="font-semibold text-foreground">{item.name}</p>
                  {entries.length === 0 ? (
                    <p className="text-muted-foreground">No field change.</p>
                  ) : (
                    entries.map(([k, ch]) => (
                      <p key={k} className="font-mono text-muted-foreground">
                        {k}: {String(ch.before)} → {String(ch.after)}
                      </p>
                    ))
                  )}
                </div>
              );
            })}
          </div>
        )}

        <div className="flex flex-wrap justify-end gap-2 pt-2 border-t border-border">
          <AdminActionButton
            variant="secondary"
            disabled={busy}
            onClick={() => {
              setPreview(null);
              onClose();
            }}
          >
            Cancel
          </AdminActionButton>
          <AdminActionButton variant="secondary" loading={busy} onClick={handlePreviewDiff}>
            Preview Diff
          </AdminActionButton>
          <AdminActionButton
            variant="primary"
            loading={busy}
            disabled={!preview}
            onClick={handleApply}
          >
            Apply Bulk Edit
          </AdminActionButton>
        </div>
      </div>
    </AdminModal>
  );
}
