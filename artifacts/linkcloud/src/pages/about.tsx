import PublishedCmsPageView from "@/components/cms/PublishedCmsPageView";
import { useAuth } from "@/contexts/AuthContext";
import { useSiteSettings } from "@/contexts/SiteSettingsContext";
import { isPublicSubmissionsAllowed } from "@/lib/default-site-settings";

export default function AboutPage() {
  const { settings } = useSiteSettings();
  const { isWebmaster } = useAuth();
  const canSubmit = Boolean(isWebmaster || isPublicSubmissionsAllowed(settings));

  return (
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
  );
}
