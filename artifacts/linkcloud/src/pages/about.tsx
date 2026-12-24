import PublishedCmsPageView from "@/components/cms/PublishedCmsPageView";
import { OfficialChannelsBlock } from "@/components/OfficialChannelsBlock";
import { useAuth } from "@/contexts/AuthContext";
import { useSiteSettings, useSubmissionMode } from "@/contexts/SiteSettingsContext";
import { useLanguage } from "@/contexts/LanguageContext";

export default function AboutPage() {
  const { settings } = useSiteSettings();
  const { mode: submissionMode } = useSubmissionMode();
  const { isWebmaster } = useAuth();
  const { t } = useLanguage();
  const canSubmit = Boolean(isWebmaster || submissionMode !== "closed");

  return (
    <div className="space-y-6">
      <PublishedCmsPageView
        slug="about"
        badgeLabel={t("About LinkCloud", "LinkCloud के बारे में")}
        defaultTitle={t("About LinkCloud", "LinkCloud के बारे में")}
        defaultSubtitle={t("Community Discovery Directory", "कम्युनिटी डायरेक्टरी")}
        defaultDescription={t(
          "Learn about LinkCloud, how communities are curated, and our platform safety approach.",
          "LinkCloud के बारे में जानें, ग्रुप कैसे जोड़े जाते हैं और हमारी सुरक्षा नीति क्या है।"
        )}
        canonicalPath="/about"
        unavailableTitle={t("About Page Pending Publication", "परिचय पृष्ठ अभी ड्राफ्ट में है")}
        unavailableMessage={t(
          "Our About page details are currently in draft or being updated by the Webmaster. Please browse public communities or contact support for assistance.",
          "परिचय पृष्ठ अभी अपडेट किया जा रहा है। कृपया सार्वजनिक ग्रुप देखें या सहायता से संपर्क करें।"
        )}
        footerAction={
          canSubmit
            ? {
                href: "/submit",
                label: t("Submit Your Community", "अपना ग्रुप जोड़ें"),
              }
            : undefined
        }
      />
      <div className="max-w-4xl mx-auto px-4 pb-12">
        <OfficialChannelsBlock
          settings={settings}
          heading={t("Official Channels", "आधिकारिक चैनल")}
          variant="card"
        />
      </div>
    </div>
  );
}
