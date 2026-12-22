import PublishedCmsPageView from "@/components/cms/PublishedCmsPageView";

export default function PrivacyPage() {
  return (
    <PublishedCmsPageView
      slug="privacy"
      badgeLabel="Legal & Trust"
      defaultTitle="Privacy Policy"
      defaultSubtitle="Data Protection & Privacy Notice"
      defaultDescription="Learn how LinkCloud collects, uses, stores, and protects information across directory browsing, accounts, submissions, and support requests."
      canonicalPath="/privacy"
      unavailableTitle="Privacy Policy Temporarily Unavailable"
      unavailableMessage="This policy page is currently being updated. For privacy, data access, or deletion requests, please reach out through our Contact page or Complaint portal."
    />
  );
}
