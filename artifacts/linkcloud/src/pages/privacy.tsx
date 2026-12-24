import PublishedCmsPageView from "@/components/cms/PublishedCmsPageView";
import { useLanguage } from "@/contexts/LanguageContext";

export default function PrivacyPage() {
  const { t } = useLanguage();
  return (
    <PublishedCmsPageView
      slug="privacy"
      badgeLabel={t("Privacy & Trust", "गोपनीयता और विश्वास")}
      defaultTitle={t("Privacy Policy", "गोपनीयता नीति")}
      defaultSubtitle={t("Data Protection & Privacy Notice", "डेटा सुरक्षा और गोपनीयता सूचना")}
      defaultDescription={t(
        "Learn how LinkCloud collects, uses, stores, and protects information across directory browsing, accounts, submissions, and support requests.",
        "जानें कि LinkCloud डायरेक्टरी ब्राउज़िंग, अकाउंट, ग्रुप सबमिशन और सहायता अनुरोधों से जुड़ी जानकारी कैसे एकत्र, उपयोग और सुरक्षित रखता है।"
      )}
      canonicalPath="/privacy"
      unavailableTitle={t(
        "Privacy Policy Temporarily Unavailable",
        "गोपनीयता नीति अभी उपलब्ध नहीं है"
      )}
      unavailableMessage={t(
        "This policy page is currently being updated. For privacy, data access, or deletion requests, please reach out through our Contact page or Complaint portal.",
        "यह नीति अभी अपडेट की जा रही है। गोपनीयता, डेटा पहुँच या अकाउंट हटाने से जुड़े अनुरोधों के लिए कृपया संपर्क या शिकायत पृष्ठ का उपयोग करें।"
      )}
    />
  );
}
