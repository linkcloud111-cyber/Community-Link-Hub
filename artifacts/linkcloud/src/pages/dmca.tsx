import PublishedCmsPageView from "@/components/cms/PublishedCmsPageView";

export default function DMCAPage() {
  return (
    <PublishedCmsPageView
      slug="dmca"
      badgeLabel="Copyright Compliance"
      badgeTone="destructive"
      defaultTitle="DMCA & Copyright Takedown Policy"
      defaultSubtitle="Notice and Takedown Procedure"
      defaultDescription="Learn how to submit copyright infringement notices, listing removal requests, or counter-notices on LinkCloud."
      canonicalPath="/dmca"
      unavailableTitle="Copyright Policy Temporarily Unavailable"
      unavailableMessage="This policy page is currently being updated. If you need to report an urgent copyright or infringement concern, please submit a request directly through our Complaint portal."
      footerAction={{
        href: "/complaint",
        label: "Submit DMCA / Copyright Complaint",
      }}
    />
  );
}
