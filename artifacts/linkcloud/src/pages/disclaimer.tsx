import PublishedCmsPageView from "@/components/cms/PublishedCmsPageView";
import { useLanguage } from "@/contexts/LanguageContext";

export default function DisclaimerPage() {
  const { t } = useLanguage();
  return (
    <PublishedCmsPageView
      slug="disclaimer"
      badgeLabel={t("Legal Notice", "कानूनी सूचना")}
      badgeTone="amber"
      defaultTitle={t("Legal Disclaimer", "कानूनी अस्वीकरण")}
      defaultSubtitle={t(
        "Public Directory & Third-Party Links Notice",
        "सार्वजनिक डायरेक्टरी और बाहरी लिंक सूचना"
      )}
      defaultDescription={t(
        "Understand LinkCloud's role as an independent directory index, third-party platform non-affiliation, scam-awareness guidance, and external link responsibility.",
        "एक स्वतंत्र डायरेक्टरी के रूप में LinkCloud की भूमिका, थर्ड-पार्टी प्लेटफ़ॉर्म से असंबद्धता, सुरक्षा सावधानी और बाहरी लिंक की ज़िम्मेदारी को समझें।"
      )}
      canonicalPath="/disclaimer"
      unavailableTitle={t(
        "Legal Disclaimer Temporarily Unavailable",
        "कानूनी अस्वीकरण अभी उपलब्ध नहीं है"
      )}
      unavailableMessage={t(
        "This policy page is currently being updated. Please check back shortly or reach out through our Contact page with any questions.",
        "यह पृष्ठ अभी अपडेट किया जा रहा है। कृपया कुछ समय बाद देखें या किसी भी प्रश्न के लिए संपर्क पृष्ठ पर लिखें।"
      )}
    />
  );
}
