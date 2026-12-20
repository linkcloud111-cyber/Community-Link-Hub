import PublishedCmsPageView from "@/components/cms/PublishedCmsPageView";
import { OfficialChannelsBlock } from "@/components/OfficialChannelsBlock";
import { useAuth } from "@/contexts/AuthContext";
import { useSiteSettings, useSubmissionMode } from "@/contexts/SiteSettingsContext";

export default function AboutPage() {
  const { settings } = useSiteSettings();
  const { mode: submissionMode } = useSubmissionMode();
  const { isWebmaster } = useAuth();
  const canSubmit = Boolean(isWebmaster || submissionMode !== "closed");

  return (
    <div className="space-y-6">
      <PublishedCmsPageView
        slug="about"
        badgeLabel="About LinkCloud"
        defaultTitle="About LinkCloud"
        defaultSubtitle="Community Discovery Directory"
        defaultDescription="Learn about LinkCloud, how communities are curated, and our platform safety approach."
        canonicalPath="/about"
        unavailableTitle="About Page Pending Publication"
        unavailableMessage="Our About page details are currently in draft or being updated by the Webmaster. Please browse public communities or contact support for assistance."
        footerAction={
          canSubmit
            ? {
                href: "/submit",
                label: "Submit Your Community",
              }
            : undefined
        }
      />
      <div className="max-w-4xl mx-auto px-4 pb-12">
        <OfficialChannelsBlock
          settings={settings}
          heading="Official Channels"
          variant="card"
        />
      </div>
    </div>
  );
}
