import PublishedCmsPageView from "@/components/cms/PublishedCmsPageView";

export default function TermsPage() {
  return (
    <PublishedCmsPageView
      slug="terms"
      badgeLabel="Legal Agreement"
      defaultTitle="Terms & Conditions"
      defaultSubtitle="User Agreement & Platform Rules"
      defaultDescription="Read the Terms & Conditions governing browsing, user accounts, community link submissions, moderation, and external links on LinkCloud."
      canonicalPath="/terms"
      unavailableTitle="Terms & Conditions Temporarily Unavailable"
      unavailableMessage="This policy page is currently being updated. Please check back shortly or reach out via our Contact or Complaint portals if you have any questions."
    />
  );
}
