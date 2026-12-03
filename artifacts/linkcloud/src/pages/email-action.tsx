import AcctMgmtPage from "./acctmgmt";

/**
 * Legacy compatibility route (/email-action) delegating cleanly to AcctMgmtPage.
 */
export default function EmailActionPage() {
  return <AcctMgmtPage />;
}

export { EmailActionPage };
