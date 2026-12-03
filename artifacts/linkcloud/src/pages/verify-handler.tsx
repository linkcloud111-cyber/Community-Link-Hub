import AcctMgmtPage from "./acctmgmt";

/**
 * Legacy compatibility route (/verify-handler) for previously dispatched links,
 * including custom email change (verifyAndChangeEmail) and native Firebase action modes.
 * Delegates cleanly to the centralized AcctMgmtPage handler.
 */
export default function VerifyHandlerPage() {
  return <AcctMgmtPage />;
}
