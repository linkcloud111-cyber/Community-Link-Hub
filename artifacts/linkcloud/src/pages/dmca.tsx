import PublishedCmsPageView from "@/components/cms/PublishedCmsPageView";
import { useLanguage } from "@/contexts/LanguageContext";

export default function DMCAPage() {
  const { t } = useLanguage();
  return (
    <PublishedCmsPageView
      slug="dmca"
      badgeLabel={t("Copyright Notice", "कॉपीराइट सूचना")}
      badgeTone="destructive"
      defaultTitle={t(
        "DMCA & Copyright Takedown Policy",
        "DMCA एवं कॉपीराइट नीति"
      )}
      defaultSubtitle={t(
        "Notice and Takedown Procedure",
        "सूचना और हटाने की प्रक्रिया"
      )}
      defaultDescription={t(
        "Learn how to submit copyright infringement notices, listing removal requests, or counter-notices on LinkCloud.",
        "जानें कि LinkCloud पर कॉपीराइट उल्लंघन सूचना, लिस्टिंग हटाने का अनुरोध या प्रत्युत्तर (Counter-Notice) कैसे दर्ज करें।"
      )}
      canonicalPath="/dmca"
      unavailableTitle={t(
        "Copyright Policy Temporarily Unavailable",
        "कॉपीराइट नीति अभी उपलब्ध नहीं है"
      )}
      unavailableMessage={t(
        "This policy page is currently being updated. If you need to report an urgent copyright or infringement concern, please submit a request directly through our Complaint page.",
        "यह नीति अभी अपडेट की जा रही है। यदि कोई आवश्यक कॉपीराइट या उल्लंघन शिकायत है, तो कृपया सीधे शिकायत पृष्ठ पर अनुरोध दर्ज करें।"
      )}
      footerAction={{
        href: "/complaint",
        label: t(
          "Submit a Copyright Complaint",
          "कॉपीराइट शिकायत दर्ज करें"
        ),
      }}
    />
  );
}
