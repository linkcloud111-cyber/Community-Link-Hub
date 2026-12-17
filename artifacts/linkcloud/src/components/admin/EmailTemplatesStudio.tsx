import { useEffect, useMemo, useRef, useState } from "react";
import {
  DEFAULT_EMAIL_TEMPLATE_DEFS,
  EMAIL_TEMPLATE_BODY_MAX_LENGTH,
  EMAIL_TEMPLATE_DEFS_BY_KEY,
  EMAIL_TEMPLATE_SUBJECT_MAX_LENGTH,
  EMAIL_TEMPLATE_VARS,
  SAMPLE_EMAIL_CONTEXT,
  SAMPLE_EMAIL_USER,
  renderManagedEmailTemplate,
  validateEmailTemplate,
  type EmailTemplateKey,
} from "@/lib/email-design";
import {
  fetchAdminEmailTemplates,
  resetAdminEmailTemplate,
  saveAdminEmailTemplate,
  sendAdminTestEmail,
  type ManagedEmailTemplateDto,
} from "@/lib/firestore";
import {
  ADMIN_INPUT_CLASS,
  ADMIN_TEXTAREA_MONO_CLASS,
  AdminActionButton,
  AdminBadge,
  AdminCard,
  AdminCardTitle,
  AdminField,
  AdminLoadingBox,
} from "@/components/admin/AdminConsoleUI";
import { toast } from "sonner";
import {
  AlertTriangle,
  Code2,
  Eye,
  FileText,
  Lock,
  Mail,
  Monitor,
  RotateCcw,
  Save,
  Send,
  Smartphone,
} from "lucide-react";

const TONE_BADGE_MAP: Record<string, "success" | "primary" | "neutral" | "warning" | "danger"> = {
  ok: "success",
  sec: "primary",
  neu: "neutral",
  warn: "warning",
  err: "danger",
};

export default function EmailTemplatesStudio() {
  const [loading, setLoading] = useState(true);
  const [templates, setTemplates] = useState<ManagedEmailTemplateDto[]>(() =>
    DEFAULT_EMAIL_TEMPLATE_DEFS.map((d) => ({
      key: d.key,
      name: d.name,
      tone: d.tone,
      requiredVars: [...d.requiredVars],
      defaultSubject: d.defaultSubject,
      defaultBody: d.defaultBody,
      enabled: true,
      subject: d.defaultSubject,
      body: d.defaultBody,
      isCustomized: false,
    }))
  );
  const [brand, setBrand] = useState({
    siteName: "LinkCloud",
    siteTagline: "Connect • Communicate • Grow",
    supportEmail: "",
    appUrl: "https://community-link-hub.pages.dev",
  });

  const [selectedKey, setSelectedKey] = useState<EmailTemplateKey>("reg");
  const [draftSubject, setDraftSubject] = useState("");
  const [draftBody, setDraftBody] = useState("");
  const [draftEnabled, setDraftEnabled] = useState(true);
  const [insertTarget, setInsertTarget] = useState<"subject" | "body">("body");
  const [previewMode, setPreviewMode] = useState<"desktop" | "mobile" | "text">("desktop");
  const [saving, setSaving] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [sendingTest, setSendingTest] = useState(false);

  const subjectInputRef = useRef<HTMLInputElement | null>(null);
  const bodyTextareaRef = useRef<HTMLTextAreaElement | null>(null);

  const loadTemplates = async () => {
    setLoading(true);
    try {
      const res = await fetchAdminEmailTemplates();
      if (Array.isArray(res.templates) && res.templates.length > 0) {
        setTemplates(res.templates);
        const active =
          res.templates.find((t) => t.key === selectedKey) || res.templates[0];
        if (active) {
          setSelectedKey(active.key as EmailTemplateKey);
          setDraftSubject(active.subject);
          setDraftBody(active.body);
          setDraftEnabled(active.enabled);
        }
      }
      if (res.brand) {
        setBrand(res.brand);
      }
    } catch (err: any) {
      toast.error(err?.message || "Failed to load managed email templates");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadTemplates();
  }, []);

  const currentTemplate = useMemo(
    () =>
      templates.find((t) => t.key === selectedKey) || templates[0],
    [templates, selectedKey]
  );

  const selectTemplate = (tpl: ManagedEmailTemplateDto) => {
    setSelectedKey(tpl.key as EmailTemplateKey);
    setDraftSubject(tpl.subject);
    setDraftBody(tpl.body);
    setDraftEnabled(tpl.enabled);
  };

  const validation = useMemo(
    () => validateEmailTemplate(selectedKey, draftSubject, draftBody),
    [selectedKey, draftSubject, draftBody]
  );

  const livePreview = useMemo(() => {
    return renderManagedEmailTemplate({
      key: selectedKey,
      subject: draftSubject,
      body: draftBody,
      enabled: draftEnabled,
      user: SAMPLE_EMAIL_USER,
      extra: SAMPLE_EMAIL_CONTEXT,
      brand,
    });
  }, [selectedKey, draftSubject, draftBody, draftEnabled, brand]);

  const insertPlaceholder = (token: string) => {
    const snippet = `{{${token}}}`;
    if (insertTarget === "subject" && subjectInputRef.current) {
      const el = subjectInputRef.current;
      const start = el.selectionStart ?? draftSubject.length;
      const end = el.selectionEnd ?? start;
      const next = `${draftSubject.slice(0, start)}${snippet}${draftSubject.slice(end)}`;
      setDraftSubject(next);
      requestAnimationFrame(() => {
        el.focus();
        el.setSelectionRange(start + snippet.length, start + snippet.length);
      });
      return;
    }

    const el = bodyTextareaRef.current;
    if (el) {
      const start = el.selectionStart ?? draftBody.length;
      const end = el.selectionEnd ?? start;
      const next = `${draftBody.slice(0, start)}${snippet}${draftBody.slice(end)}`;
      setDraftBody(next);
      requestAnimationFrame(() => {
        el.focus();
        el.setSelectionRange(start + snippet.length, start + snippet.length);
      });
    } else {
      setDraftBody((prev) => `${prev}${prev.endsWith(" ") || !prev ? "" : " "}${snippet}`);
    }
  };

  const handleSave = async () => {
    if (!validation.valid) {
      toast.error(validation.errors[0] || "Fix validation errors before saving.");
      return;
    }
    setSaving(true);
    try {
      const res = await saveAdminEmailTemplate({
        key: selectedKey,
        subject: draftSubject,
        body: draftBody,
        enabled: draftEnabled,
      });
      if (!res.success || !res.template) {
        toast.error(res.error || "Failed to save email template");
        return;
      }
      setTemplates((prev) =>
        prev.map((item) => (item.key === selectedKey ? res.template! : item))
      );
      setDraftSubject(res.template.subject);
      setDraftBody(res.template.body);
      setDraftEnabled(res.template.enabled);
      toast.success(`Saved "${res.template.name}" template`);
    } catch (err: any) {
      toast.error(err?.message || "Failed to save email template");
    } finally {
      setSaving(false);
    }
  };

  const handleReset = async () => {
    setResetting(true);
    try {
      const res = await resetAdminEmailTemplate(selectedKey);
      if (!res.success || !res.template) {
        toast.error(res.error || "Failed to restore default template");
        return;
      }
      setTemplates((prev) =>
        prev.map((item) => (item.key === selectedKey ? res.template! : item))
      );
      setDraftSubject(res.template.subject);
      setDraftBody(res.template.body);
      setDraftEnabled(res.template.enabled);
      toast.success(`Restored default "${res.template.name}" template`);
    } catch (err: any) {
      toast.error(err?.message || "Failed to restore default template");
    } finally {
      setResetting(false);
    }
  };

  const handleSendTestTemplate = async () => {
    setSendingTest(true);
    try {
      const res = await sendAdminTestEmail(selectedKey);
      if (res.success) {
        toast.success(
          `[TEST] "${currentTemplate.name}" accepted (${res.dailySent}/${res.dailyLimit} today)`
        );
      } else {
        toast.error(res.error || "Failed to send test template email");
      }
    } catch (err: any) {
      toast.error(err?.message || "Test send failed");
    } finally {
      setSendingTest(false);
    }
  };

  if (loading && templates.length === 0) {
    return <AdminLoadingBox label="Loading 11 managed email templates..." />;
  }

  const def = EMAIL_TEMPLATE_DEFS_BY_KEY[selectedKey];
  const requiredSet = new Set<string>(def.requiredVars);

  return (
    <div className="space-y-6">
      <AdminCard className="space-y-4">
        <AdminCardTitle
          icon={Mail}
          title="11 Lifecycle Email Notification Templates"
          helper="Edit subject lines and message bodies rendered inside the locked 600px LinkCloud email header, status banner, and legal footer. Verification links and password reset tokens remain managed by Firebase Auth."
        />

        <div className="p-3.5 rounded-xl border border-border bg-muted/20 text-xs text-muted-foreground flex items-start gap-2.5">
          <Lock className="w-4 h-4 shrink-0 mt-0.5 text-primary" />
          <span>
            <strong>Protected Shell:</strong> Header branding (<code>{brand.siteName}</code>), CTA styling, and the automated footer (no-reply notice,{" "}
            {brand.supportEmail ? `support contact (${brand.supportEmail})` : "Help Center link"}, legal links) come automatically from Website Settings and cannot be broken by template edits.
          </span>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left selector list */}
          <div className="lg:col-span-4 space-y-2 max-h-[680px] overflow-y-auto pr-1">
            {templates.map((tpl) => {
              const isActive = tpl.key === selectedKey;
              return (
                <button
                  key={tpl.key}
                  type="button"
                  onClick={() => selectTemplate(tpl)}
                  className={`w-full text-left p-3 rounded-xl border transition-colors cursor-pointer space-y-1.5 ${
                    isActive
                      ? "border-primary bg-primary/5"
                      : "border-border bg-card hover:bg-muted/30"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-foreground truncate">
                      {tpl.name}
                    </span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <AdminBadge variant={TONE_BADGE_MAP[tpl.tone] || "neutral"}>
                        {tpl.key}
                      </AdminBadge>
                      {tpl.isCustomized ? (
                        <AdminBadge variant="warning">Edited</AdminBadge>
                      ) : null}
                      {!tpl.enabled ? (
                        <AdminBadge variant="danger">Off</AdminBadge>
                      ) : null}
                    </div>
                  </div>
                  <p className="text-xs text-muted-foreground truncate">
                    {tpl.subject}
                  </p>
                </button>
              );
            })}
          </div>

          {/* Right editor */}
          <div className="lg:col-span-8 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-border">
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-base font-bold text-foreground">
                    {currentTemplate.name}
                  </h3>
                  <AdminBadge variant={TONE_BADGE_MAP[currentTemplate.tone] || "neutral"}>
                    {currentTemplate.key}
                  </AdminBadge>
                </div>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Lines formatted as <code>- Label: &#123;&#123;value&#125;&#125;</code> render automatically into the responsive details table (empty values are omitted).
                </p>
              </div>
              <label className="flex items-center gap-2 text-xs font-medium text-foreground cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={draftEnabled}
                  onChange={(e) => setDraftEnabled(e.target.checked)}
                  className="w-4 h-4 rounded border-border accent-primary cursor-pointer"
                />
                <span>Template Enabled</span>
              </label>
            </div>

            <AdminField
              label={`Subject (${draftSubject.length}/${EMAIL_TEMPLATE_SUBJECT_MAX_LENGTH})`}
            >
              <input
                ref={subjectInputRef}
                value={draftSubject}
                maxLength={EMAIL_TEMPLATE_SUBJECT_MAX_LENGTH}
                onFocus={() => setInsertTarget("subject")}
                onChange={(e) => setDraftSubject(e.target.value)}
                className={ADMIN_INPUT_CLASS}
                placeholder="Email subject line..."
              />
            </AdminField>

            <AdminField
              label={`Message Body (${draftBody.length}/${EMAIL_TEMPLATE_BODY_MAX_LENGTH})`}
            >
              <textarea
                ref={bodyTextareaRef}
                value={draftBody}
                maxLength={EMAIL_TEMPLATE_BODY_MAX_LENGTH}
                rows={13}
                onFocus={() => setInsertTarget("body")}
                onChange={(e) => setDraftBody(e.target.value)}
                className={ADMIN_TEXTAREA_MONO_CLASS}
                placeholder="Write email template body with {{placeholders}}..."
              />
            </AdminField>

            {/* 46 Variables Chip Palette */}
            <div className="p-3.5 rounded-xl border border-border bg-muted/20 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                  <Code2 className="w-3.5 h-3.5 text-primary" />
                  <span>
                    Insert Variable into {insertTarget === "subject" ? "Subject" : "Body"} ({EMAIL_TEMPLATE_VARS.length} allowed):
                  </span>
                </div>
                <span className="text-[11px] text-muted-foreground">
                  Highlighted = required for <strong>{currentTemplate.key}</strong>
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto pr-1">
                {EMAIL_TEMPLATE_VARS.map((token) => {
                  const isReq = requiredSet.has(token);
                  return (
                    <button
                      key={token}
                      type="button"
                      onClick={() => insertPlaceholder(token)}
                      className={`px-2 py-1 rounded-md border text-[11px] font-mono cursor-pointer transition-colors ${
                        isReq
                          ? "border-primary/60 bg-primary/10 text-primary font-semibold hover:bg-primary/20"
                          : "border-border bg-card text-foreground hover:bg-muted"
                      }`}
                      title={
                        isReq
                          ? `Required placeholder {{${token}}}`
                          : `Insert {{${token}}}`
                      }
                    >
                      {`{{${token}}}`}
                      {isReq ? " *" : ""}
                    </button>
                  );
                })}
              </div>
            </div>

            {!validation.valid && (
              <div className="p-3.5 rounded-xl border border-rose-500/40 bg-rose-500/10 text-xs text-rose-700 dark:text-rose-300 space-y-1">
                <div className="flex items-center gap-2 font-semibold">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>Template validation failed</span>
                </div>
                <ul className="list-disc pl-5 space-y-0.5">
                  {validation.errors.map((err) => (
                    <li key={err}>{err}</li>
                  ))}
                </ul>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              <AdminActionButton
                type="button"
                variant="primary"
                icon={Save}
                loading={saving}
                disabled={!validation.valid || saving}
                onClick={handleSave}
              >
                Save Template
              </AdminActionButton>
              <AdminActionButton
                type="button"
                variant="secondary"
                icon={RotateCcw}
                loading={resetting}
                disabled={resetting}
                onClick={handleReset}
              >
                Restore Default
              </AdminActionButton>
              <AdminActionButton
                type="button"
                variant="secondary"
                icon={Send}
                loading={sendingTest}
                disabled={sendingTest || !validation.valid}
                onClick={handleSendTestTemplate}
              >
                Send [TEST] to My Email
              </AdminActionButton>
            </div>
            <p className="text-[11px] text-muted-foreground">
              Sent to your signed-in Webmaster email address only (arbitrary recipient addresses are not allowed).
            </p>
          </div>
        </div>
      </AdminCard>

      {/* Live Preview Panel */}
      <AdminCard className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Eye className="w-4 h-4 text-primary" />
            <h3 className="text-sm font-bold text-foreground">
              Live Render Preview (Sample Data)
            </h3>
          </div>
          <div className="flex items-center gap-2">
            <AdminActionButton
              type="button"
              size="sm"
              variant={previewMode === "desktop" ? "primary" : "secondary"}
              icon={Monitor}
              onClick={() => setPreviewMode("desktop")}
            >
              Desktop (600px)
            </AdminActionButton>
            <AdminActionButton
              type="button"
              size="sm"
              variant={previewMode === "mobile" ? "primary" : "secondary"}
              icon={Smartphone}
              onClick={() => setPreviewMode("mobile")}
            >
              Mobile (360px)
            </AdminActionButton>
            <AdminActionButton
              type="button"
              size="sm"
              variant={previewMode === "text" ? "primary" : "secondary"}
              icon={FileText}
              onClick={() => setPreviewMode("text")}
            >
              Plain Text (.txt)
            </AdminActionButton>
          </div>
        </div>

        <div className="p-3 rounded-lg border border-border bg-muted/20 text-xs">
          <span className="text-muted-foreground">Rendered Subject: </span>
          <strong className="text-foreground">
            {livePreview.ok ? livePreview.subject : "(Empty or invalid)"}
          </strong>
        </div>

        {!livePreview.ok ? (
          <div className="p-4 rounded-xl border border-rose-500/40 bg-rose-500/10 text-xs text-rose-700 dark:text-rose-300">
            {livePreview.error || "Unable to render preview."}
          </div>
        ) : previewMode === "text" ? (
          <pre className="p-4 rounded-xl border border-border bg-muted/30 text-xs font-mono whitespace-pre-wrap break-words text-foreground max-h-[540px] overflow-y-auto">
            {`Subject: ${livePreview.subject}\n\n${livePreview.text}`}
          </pre>
        ) : (
          <div className="flex justify-center bg-muted/30 rounded-xl border border-border p-3 overflow-x-auto">
            <iframe
              title="Email Template Live Preview"
              sandbox=""
              srcDoc={livePreview.html}
              className={`${
                previewMode === "mobile" ? "w-[360px]" : "w-[640px]"
              } h-[620px] border border-slate-300 rounded-xl bg-slate-100`}
            />
          </div>
        )}
      </AdminCard>
    </div>
  );
}
