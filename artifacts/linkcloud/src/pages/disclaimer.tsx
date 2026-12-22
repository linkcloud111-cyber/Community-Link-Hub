import PublishedCmsPageView from "@/components/cms/PublishedCmsPageView";

export default function DisclaimerPage() {
  return (
    <PublishedCmsPageView
      slug="disclaimer"
      badgeLabel="Legal Notice"
      badgeTone="amber"
      defaultTitle="Legal Disclaimer"
      defaultSubtitle="Public Directory & Third-Party Links Notice"
      defaultDescription="Understand LinkCloud's scope as an independent directory index, third-party platform non-affiliation, scam-awareness guidance, and external link responsibility."
      canonicalPath="/disclaimer"
      unavailableTitle="Legal Disclaimer Temporarily Unavailable"
      unavailableMessage="This policy page is currently being updated. Please check back shortly or reach out through our Contact page with any questions."
    />
  );
}
