import PublishedCmsPageView from "@/components/cms/PublishedCmsPageView";
import { useLanguage } from "@/contexts/LanguageContext";

export default function TermsPage() {
  const { t } = useLanguage();
  return (
    <PublishedCmsPageView
      slug="terms"
      badgeLabel={t("Platform Terms", "प्लेटफ़ॉर्म शर्तें")}
      defaultTitle={t("Terms & Conditions", "नियम एवं शर्तें")}
      defaultSubtitle={t("User Agreement & Platform Rules", "उपयोगकर्ता समझौता और प्लेटफ़ॉर्म नियम")}
      defaultDescription={t(
        "Read the Terms & Conditions governing browsing, user accounts, community link submissions, moderation, and external links on LinkCloud.",
        "LinkCloud पर डायरेक्टरी ब्राउज़िंग, अकाउंट, कम्युनिटी लिंक सबमिशन, मॉडरेशन और बाहरी लिंक से जुड़े नियम एवं शर्तें पढ़ें।"
      )}
      canonicalPath="/terms"
      unavailableTitle={t(
        "Terms & Conditions Temporarily Unavailable",
        "नियम एवं शर्तें अभी उपलब्ध नहीं हैं"
      )}
      unavailableMessage={t(
        "This policy page is currently being updated. Please check back shortly or reach out via our Contact or Complaint pages if you have any questions.",
        "यह पृष्ठ अभी अपडेट किया जा रहा है। कृपया कुछ समय बाद देखें या किसी प्रश्न के लिए संपर्क या शिकायत पृष्ठ से हमसे जुड़ें।"
      )}
    />
  );
}
