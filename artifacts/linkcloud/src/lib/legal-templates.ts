import type { CmsPageDocument, CmsPageSlug } from "./types";

/**
 * Complete, code-verified bilingual (EN + HI) legal starter templates.
 *
 * Strictly:
 * - status: "draft"
 * - reviewStatus: "owner_review_required" (Webmaster-only; stripped from public output)
 * - effectiveDate: null (never invented)
 * - Uses Owner Facts tokens ({{operatorName}}, {{contactEmail}}, {{grievanceContact}},
 *   {{jurisdiction}}, {{minimumAge}}, {{breachNotification}}, {{effectiveDate}})
 * - Zero editorial/draft instructions inside public fields (title, subtitle, description, blocks)
 * - Every English heading/section has a complete, non-copied Hindi equivalent.
 */
export function buildExpandedLegalTemplate(
  slug: "privacy" | "terms" | "dmca" | "disclaimer",
  base: Pick<
    CmsPageDocument,
    | "slug"
    | "route"
    | "createdAt"
    | "updatedAt"
    | "version"
    | "displayOrder"
    | "navVisible"
    | "footerVisible"
  >
): CmsPageDocument {
  const commonSeoBase = {
    noIndex: true,
  };

  if (slug === "privacy") {
    return {
      ...base,
      status: "draft",
      isLegalPage: true,
      enabled: true,
      publicVisible: false,
      effectiveDate: null,
      reviewStatus: "owner_review_required",
      internalReviewNotes: [
        "Confirm Operator Name, monitored Contact Email, Grievance Contact, Minimum Age, Breach Notification text, and Effective Date in Settings & SEO > Content Management > Legal Pages > Owner Facts.",
        "Have qualified legal counsel review this document against applicable Indian data protection law (including DPDP Act, 2023) before publishing.",
      ],
      title: "Privacy Policy",
      subtitle: "How LinkCloud collects, stores, protects, and deletes information across the directory.",
      description:
        "This Privacy Policy explains what information is processed when you browse public listings, create a member account, submit a community, or contact the moderation desk on LinkCloud.",
      titleHi: "गोपनीयता नीति",
      subtitleHi: "LinkCloud डायरेक्टरी में जानकारी कैसे एकत्र, संग्रहीत, सुरक्षित और हटाई जाती है।",
      descriptionHi:
        "यह गोपनीयता नीति बताती है कि जब आप सार्वजनिक सूचियाँ देखते हैं, सदस्य खाता बनाते हैं, समुदाय सबमिट करते हैं या मॉडरेशन डेस्क से संपर्क करते हैं, तो LinkCloud कौन-सी जानकारी संसाधित करता है।",
      seo: {
        ...commonSeoBase,
        seoTitle: "Privacy Policy — LinkCloud",
        seoDescription:
          "How LinkCloud collects, stores, protects, and manages account, submission, and technical data.",
        seoKeywords: "linkcloud privacy policy, community directory data protection, user rights",
        seoTitleHi: "गोपनीयता नीति — LinkCloud",
        seoDescriptionHi:
          "LinkCloud डायरेक्टरी अकाउंट, ग्रुप सबमिशन और तकनीकी डेटा कैसे एकत्र, सुरक्षित और हटाती है।",
        seoKeywordsHi: "linkcloud गोपनीयता नीति, डेटा सुरक्षा, उपयोगकर्ता अधिकार",
      },
      blocks: [
        {
          id: "priv_intro",
          type: "paragraph",
          heading: "1. Introduction and Scope",
          text:
            "This Privacy Policy covers the LinkCloud public community directory website and its account, submission, support, and complaint workflows. This platform is operated by {{operatorName}}. It applies to public visitors, registered members, and individuals who submit communities or contact notices. Private conversations held inside external apps such as WhatsApp, Telegram, or Discord are never accessed by LinkCloud.",
        },
        {
          id: "priv_collected",
          type: "bullet_list",
          heading: "2. Information Collected",
          items: [
            "Public visitors: IP-derived rate-limit keys, basic request metadata, and anonymous search query keywords used to keep the directory responsive and spam-resistant.",
            "Registration and profile data: display name, username, email address, verification status, optional mobile number (if phone verification is enabled), account role, and account status.",
            "Community submissions: group name, description, platform, category, language, location, public invite URL, optional logo image uploaded to Cloudinary, and submitter ownership records stored separately from public listings.",
            "Contact and complaint forms: sender name, email address, subject, message, category, listing reference, and optional HTTPS evidence links (LinkCloud does not accept file uploads on complaint forms).",
            "Technical and security logs: authentication event records, mail delivery logs, webhook event logs, administrative audit logs, and raw telemetry entries used for security, abuse prevention, and diagnostics.",
          ],
        },
        {
          id: "priv_storage_cookies",
          type: "bullet_list",
          heading: "3. Cookies and Browser Local Storage",
          items: [
            "LinkCloud does not set custom advertising, behavioral profiling, or cross-site tracking cookies.",
            "Browser localStorage keys used by the app include cached public directory data (lc_cached_site_settings, lc_cached_site_stats_v1, lc_cached_states_v1, lc_cached_taxonomy_v1, lc_cached_home_feed_v1), theme and announcement preferences (lc_theme_policy_v1, lc_user_theme_preference, lc_dismissed_announcement_*), submission draft state (linkcloud_submit_draft_*), and authentication convenience states (remember_me_email, saved_email, user_email, email_verify_expires, pending_email_*, resend_email_change_*).",
            "Temporary sessionStorage entries are used for in-session interface states such as dismissed banners and admin aggregation caches.",
            "Firebase Authentication stores session tokens in browser storage managed by the Firebase SDK so signed-in members stay authenticated.",
          ],
        },
        {
          id: "priv_third_parties",
          type: "bullet_list",
          heading: "4. Third-Party Services and Infrastructure",
          items: [
            "Firebase Authentication and Cloud Firestore (Google) handle sign-in, session tokens, and structured database storage.",
            "Cloudflare Pages and Workers host the web application, run edge routing and API endpoints, and provide Cloudflare Turnstile bot protection when enabled.",
            "Cloudinary stores and optimizes uploaded community logo images. Firebase Storage is not used.",
            "Transactional email delivery uses the configured email provider (such as Mailjet or Resend when active) to send verification, security, and moderation notices.",
            "Google Fonts loads display typography (Plus Jakarta Sans and JetBrains Mono); Devanagari text falls back to local system fonts.",
            "Phone verification (Firebase Phone Auth / OTP) is used only if enabled for the deployment.",
          ],
        },
        {
          id: "priv_purposes",
          type: "bullet_list",
          heading: "5. Purposes and Consent",
          items: [
            "To operate, display, search, and filter public community listings.",
            "To authenticate members, enforce account security, prevent automated abuse, and apply rate limits.",
            "To review submitted communities, moderate reported content, and process contact or copyright notices.",
            "To send essential transactional notices related to verification, password resets, or moderation outcomes.",
            "Where visitor submission or optional features require consent, consent is captured explicitly before submission.",
          ],
        },
        {
          id: "priv_sharing",
          type: "paragraph",
          heading: "6. Sharing and Disclosure",
          text:
            "Publicly approved directory listings display only public community metadata (name, description, category, platform, location, language, logo, and invite URL). Private submitter emails, account credentials, internal moderation notes, and complaint evidence remain restricted from public view. Information may be processed by the infrastructure providers listed above strictly to operate the service, or disclosed where required by applicable law, lawful order, or to protect users and platform security.",
        },
        {
          id: "priv_retention",
          type: "bullet_list",
          heading: "7. Data Storage and Retention Defaults",
          items: [
            "Rate-limit and throttle buckets (submissionRateLimits): default automated cleanup after 2 days.",
            "Raw telemetry events (telemetry_raw), auth activity logs (auth_event_logs), webhook mail events (mail_events), and read notifications (notifications): default automated cleanup after 30 days.",
            "Transactional mail logs (mail_logs), unread notifications (notifications), and resolved custom-city requests (cityRequests): default automated cleanup after 90 days.",
            "Administrative audit logs (audit_logs): default automated cleanup after 180 days.",
            "Resolved contact messages (contacts), resolved complaints (complaints), and resolved group reports (reports): automated cleanup is disabled by default so grievance records are retained until explicitly reviewed by the operator.",
            "Active account profiles and approved listings are kept while active or until a deletion or moderation action occurs. Unverified provisional accounts follow automated cleanup after 4 hours.",
          ],
        },
        {
          id: "priv_deletion",
          type: "steps",
          heading: "8. Deletion and Correction Requests",
          steps: [
            {
              title: "Update Profile Details",
              description:
                "Signed-in members can update display details, password, or request an email change through Dashboard > Profile Settings.",
            },
            {
              title: "Request Account Deletion",
              description:
                "Members can trigger account deletion through the authenticated deletion workflow (/api/auth/delete-account), which records a deletedAccounts tombstone and removes active login access.",
            },
            {
              title: "Public Listings After Deletion",
              description:
                "Private owner contact details are kept isolated from public listings, and historical attribution is anonymized rather than exposing deleted user details.",
            },
            {
              title: "Manual Requests",
              description:
                "Visitors without an account may submit correction or data removal requests via the Contact page (/contact) or Complaint Desk (/complaint).",
            },
          ],
        },
        {
          id: "priv_security",
          type: "paragraph",
          heading: "9. Security Safeguards",
          text:
            "LinkCloud applies role-based access rules, server-side Webmaster authorization checks, HTTPS transport, rate limits, failed-login lockouts, structured input validation, XSS-safe rendering, and Turnstile bot checks when enabled. No internet service or cloud system can guarantee absolute protection against every threat, so members are encouraged to use strong, unique passwords and protect their verification links.",
        },
        {
          id: "priv_breach",
          type: "paragraph",
          heading: "10. Incident and Breach Handling",
          text:
            "If a security incident affecting personal data is detected, we investigate promptly, restrict compromised access, and take reasonable remediation steps. {{breachNotification}}",
        },
        {
          id: "priv_children",
          type: "paragraph",
          heading: "11. Children and Age Eligibility",
          text:
            "LinkCloud is intended for general directory use and is not directed to young children. {{minimumAge}} If a parent or guardian believes a child has submitted personal data improperly, please request removal through the Contact page.",
        },
        {
          id: "priv_international",
          type: "paragraph",
          heading: "12. International Processing",
          text:
            "Because LinkCloud relies on global cloud infrastructure (Google Firebase, Cloudflare, Cloudinary, and configured email services), information may be processed on servers located outside your home state or country under those providers' standard security controls.",
        },
        {
          id: "priv_rights",
          type: "bullet_list",
          heading: "13. Your Rights and Grievance Route",
          items: [
            "Request access to or correction of personal data associated with your account.",
            "Request deletion of your account or removal of submitted personal information where applicable.",
            "Withdraw optional consent where consent was relied upon for processing.",
            "Submit a privacy or data grievance through the Complaint Desk (/complaint) or Contact page (/contact).",
          ],
        },
        {
          id: "priv_updates",
          type: "paragraph",
          heading: "14. Policy Updates",
          text:
            "This Privacy Policy may be updated when platform features, providers, or legal requirements change. The latest published version number and date appear at the top of this page. This policy takes effect on {{effectiveDate}}.",
        },
        {
          id: "priv_contact",
          type: "contact_info",
          heading: "15. Privacy Contact",
          contactEmail: "{{contactEmail}}",
          contactNote:
            "For privacy questions or grievance submissions, use /contact or /complaint. {{grievanceContact}}",
        },
      ],
      blocksHi: [
        {
          id: "priv_intro_hi",
          type: "paragraph",
          heading: "1. परिचय और दायरा",
          text:
            "यह गोपनीयता नीति LinkCloud सार्वजनिक सामुदायिक डायरेक्टरी वेबसाइट तथा इसके खाता, सबमिशन, सहायता और शिकायत वर्कफ़्लो पर लागू होती है। यह प्लेटफ़ॉर्म {{operatorName}} द्वारा संचालित है। यह सार्वजनिक आगंतुकों, पंजीकृत सदस्यों और समुदाय या शिकायत सबमिट करने वाले व्यक्तियों पर लागू होती है। WhatsApp, Telegram या Discord जैसे बाहरी ऐप की निजी चैट LinkCloud द्वारा कभी नहीं पढ़ी जाती।",
        },
        {
          id: "priv_collected_hi",
          type: "bullet_list",
          heading: "2. एकत्र की जाने वाली जानकारी",
          items: [
            "सार्वजनिक आगंतुक: IP-आधारित रेट-लिमिट कुंजियाँ, बुनियादी अनुरोध मेटाडेटा और गुमनाम खोज कीवर्ड।",
            "पंजीकरण और प्रोफ़ाइल डेटा: डिस्प्ले नाम, यूज़रनेम, ईमेल पता, सत्यापन स्थिति, वैकल्पिक मोबाइल नंबर (यदि फ़ोन सत्यापन सक्षम हो), खाता भूमिका और स्थिति।",
            "समुदाय सबमिशन: ग्रुप का नाम, विवरण, प्लेटफ़ॉर्म, श्रेणी, भाषा, स्थान, सार्वजनिक आमंत्रण URL, Cloudinary पर अपलोड वैकल्पिक लोगो और निजी स्वामित्व रिकॉर्ड।",
            "संपर्क और शिकायत फ़ॉर्म: नाम, ईमेल पता, विषय, संदेश, श्रेणी, लिस्टिंग संदर्भ और वैकल्पिक HTTPS साक्ष्य लिंक (शिकायत फ़ॉर्म पर फ़ाइल अपलोड स्वीकार नहीं किए जाते)।",
            "तकनीकी और सुरक्षा लॉग: प्रमाणीकरण इवेंट लॉग, ईमेल डिलीवरी लॉग, वेबहुक लॉग, प्रशासनिक ऑडिट लॉग और सुरक्षा निदान हेतु टेलीमेट्री।",
          ],
        },
        {
          id: "priv_storage_cookies_hi",
          type: "bullet_list",
          heading: "3. कुकीज़ और ब्राउज़र लोकल स्टोरेज",
          items: [
            "LinkCloud विज्ञापन, व्यवहार प्रोफ़ाइलिंग या क्रॉस-साइट ट्रैकिंग के लिए कस्टम कुकीज़ सेट नहीं करता।",
            "ऐप लोकल स्टोरेज कुंजियाँ सार्वजनिक कैश (lc_cached_site_settings, lc_cached_site_stats_v1, lc_cached_states_v1, lc_cached_taxonomy_v1, lc_cached_home_feed_v1), थीम और घोषणा प्राथमिकता (lc_theme_policy_v1, lc_user_theme_preference, lc_dismissed_announcement_*), सबमिशन ड्राफ्ट (linkcloud_submit_draft_*) और लॉगिन सुविधा स्थिति (remember_me_email, saved_email, user_email, email_verify_expires, pending_email_*, resend_email_change_*) सहेजने के लिए उपयोग करता है।",
            "अस्थायी sessionStorage प्रविष्टियाँ सत्र के दौरान बैनर व एडमिन कैश के लिए उपयोग की जाती हैं।",
            "Firebase Authentication लॉगिन सत्र बनाए रखने के लिए अपने ब्राउज़र स्टोरेज टोकन प्रबंधित करता है।",
          ],
        },
        {
          id: "priv_third_parties_hi",
          type: "bullet_list",
          heading: "4. तृतीय-पक्ष सेवाएँ और अवसंरचना",
          items: [
            "Firebase Authentication और Cloud Firestore (Google) साइन-इन, सत्र टोकन और डेटाबेस संग्रहण संभालते हैं।",
            "Cloudflare Pages और Workers वेबसाइट होस्ट करते हैं, API चलाते हैं और सक्षम होने पर Turnstile बॉट सुरक्षा प्रदान करते हैं।",
            "Cloudinary अपलोड किए गए सामुदायिक लोगो संग्रहीत और ऑप्टिमाइज़ करता है। Firebase Storage उपयोग नहीं किया जाता।",
            "सत्यापन, सुरक्षा और मॉडरेशन सूचनाओं के लिए कॉन्फ़िगर किया गया ईमेल प्रदाता (जैसे सक्रिय होने पर Mailjet या Resend) उपयोग होता है।",
            "Google Fonts अंग्रेज़ी टाइपोग्राफी लोड करता है; देवनागरी पाठ स्थानीय सिस्टम फ़ॉन्ट पर फ़ॉलबैक करता है।",
            "फ़ोन सत्यापन (Firebase Phone Auth / OTP) केवल तब उपयोग होता है जब परिनियोजन में सक्षम हो।",
          ],
        },
        {
          id: "priv_purposes_hi",
          type: "bullet_list",
          heading: "5. उपयोग के उद्देश्य और सहमति",
          items: [
            "सार्वजनिक सामुदायिक सूचियाँ संचालित करना, प्रदर्शित करना, खोजना और फ़िल्टर करना।",
            "सदस्यों को प्रमाणित करना, खाता सुरक्षा लागू करना, स्वचालित दुरुपयोग रोकना और रेट-लिमिट लागू करना।",
            "सबमिट किए गए समुदायों की समीक्षा करना, रिपोर्ट की गई सामग्री का मॉडरेशन करना और शिकायतों का निपटारा करना।",
            "सत्यापन, पासवर्ड रीसेट या मॉडरेशन से जुड़ी आवश्यक लेन-देन संबंधी सूचनाएँ भेजना।",
            "जहाँ सहमति आवश्यक होती है, वहाँ सबमिशन से पहले स्पष्ट सहमति ली जाती है।",
          ],
        },
        {
          id: "priv_sharing_hi",
          type: "paragraph",
          heading: "6. साझाकरण और प्रकटीकरण",
          text:
            "स्वीकृत सार्वजनिक सूचियों में केवल सार्वजनिक सामुदायिक जानकारी दिखती है। सबमिटर का निजी ईमेल, खाता क्रेडेंशियल, आंतरिक मॉडरेशन नोट और शिकायत साक्ष्य सार्वजनिक रूप से साझा नहीं किए जाते। लागू कानून के तहत या प्लेटफ़ॉर्म सुरक्षा के लिए आवश्यक होने पर ही जानकारी प्रकट की जा सकती है।",
        },
        {
          id: "priv_retention_hi",
          type: "bullet_list",
          heading: "7. डेटा संग्रहण और डिफ़ॉल्ट अवधारण अवधि",
          items: [
            "रेट-लिमिट बकेट (submissionRateLimits): 2 दिन बाद डिफ़ॉल्ट स्वचालित सफ़ाई।",
            "कच्ची टेलीमेट्री (telemetry_raw), ऑथ इवेंट लॉग (auth_event_logs), मेल वेबहुक लॉग (mail_events) और पढ़ी गई सूचनाएँ (notifications): 30 दिन बाद डिफ़ॉल्ट सफ़ाई।",
            "लेन-देन मेल लॉग (mail_logs), अपठित सूचनाएँ (notifications) और हल किए गए शहर अनुरोध (cityRequests): 90 दिन बाद डिफ़ॉल्ट सफ़ाई।",
            "प्रशासनिक ऑडिट लॉग (audit_logs): 180 दिन बाद डिफ़ॉल्ट सफ़ाई।",
            "संपर्क संदेश (contacts), शिकायतें (complaints) और ग्रुप रिपोर्ट (reports): इनकी स्वचालित सफ़ाई डिफ़ॉल्ट रूप से अक्षम है ताकि शिकायत रिकॉर्ड सुरक्षित रहें।",
            "असत्यापित अस्थायी खाते 4 घंटे के बाद स्वचालित रूप से हटाए जाते हैं।",
          ],
        },
        {
          id: "priv_deletion_hi",
          type: "steps",
          heading: "8. हटाने और सुधार के अनुरोध",
          steps: [
            {
              title: "प्रोफ़ाइल विवरण अपडेट करें",
              description:
                "लॉग-इन सदस्य Dashboard > Profile Settings से डिस्प्ले नाम, पासवर्ड या ईमेल परिवर्तन का अनुरोध कर सकते हैं।",
            },
            {
              title: "खाता हटाने का अनुरोध",
              description:
                "सदस्य प्रमाणित खाता विलोपन फ़्लो (/api/auth/delete-account) का उपयोग करके खाता बंद कर सकते हैं, जो deletedAccounts रिकॉर्ड सहेजकर सक्रिय लॉगिन पहुँच हटा देता है।",
            },
            {
              title: "हटाने के बाद सार्वजनिक सूचियाँ",
              description:
                "निजी संपर्क विवरण सार्वजनिक सूचियों से अलग रखे जाते हैं और हटाए गए खाते का संदर्भ अनाम (anonymized) रखा जाता है।",
            },
            {
              title: "मैनुअल अनुरोध",
              description:
                "बिना खाते वाले आगंतुक संपर्क पृष्ठ (/contact) या शिकायत डेस्क (/complaint) के माध्यम से डेटा सुधार या हटाने का अनुरोध कर सकते हैं।",
            },
          ],
        },
        {
          id: "priv_security_hi",
          type: "paragraph",
          heading: "9. सुरक्षा उपाय",
          text:
            "LinkCloud भूमिका-आधारित पहुँच नियम, सर्वर-साइड वेबमास्टर सत्यापन, HTTPS, रेट-लिमिट, असफल लॉगिन लॉकआउट, इनपुट सत्यापन, XSS-सुरक्षित रेंडरिंग और सक्षम होने पर Turnstile जाँच लागू करता है। कोई भी ऑनलाइन सेवा पूर्ण सुरक्षा की गारंटी नहीं दे सकती, इसलिए मज़बूत पासवर्ड का उपयोग करें।",
        },
        {
          id: "priv_breach_hi",
          type: "paragraph",
          heading: "10. सुरक्षा घटना और उल्लंघन प्रबंधन",
          text:
            "व्यक्तिगत डेटा को प्रभावित करने वाली किसी सुरक्षा घटना का पता चलने पर हम तुरंत जाँच करते हैं, प्रभावित पहुँच सीमित करते हैं और आवश्यक सुधारात्मक कदम उठाते हैं। {{breachNotification}}",
        },
        {
          id: "priv_children_hi",
          type: "paragraph",
          heading: "11. बच्चे और आयु पात्रता",
          text:
            "LinkCloud सामान्य डायरेक्टरी उपयोग के लिए है और छोटे बच्चों को लक्षित नहीं करता। {{minimumAge}} यदि किसी अभिभावक को लगे कि किसी बच्चे ने अनुचित रूप से डेटा सबमिट किया है, तो कृपया संपर्क पृष्ठ से हटाने का अनुरोध करें।",
        },
        {
          id: "priv_international_hi",
          type: "paragraph",
          heading: "12. अंतर्राष्ट्रीय डेटा प्रसंस्करण",
          text:
            "Google Firebase, Cloudflare, Cloudinary और कॉन्फ़िगर ईमेल सेवाओं के वैश्विक सर्वरों के कारण जानकारी आपके राज्य या देश से बाहर मानक सुरक्षा नियंत्रणों के तहत संसाधित हो सकती है।",
        },
        {
          id: "priv_rights_hi",
          type: "bullet_list",
          heading: "13. आपके अधिकार और शिकायत मार्ग",
          items: [
            "अपने खाते से जुड़े व्यक्तिगत डेटा तक पहुँच या सुधार का अनुरोध करना।",
            "लागू होने पर खाता हटाने या व्यक्तिगत जानकारी हटाने का अनुरोध करना।",
            "वैकल्पिक सहमति को वापस लेना जहाँ सहमति पर प्रसंस्करण आधारित हो।",
            "शिकायत डेस्क (/complaint) या संपर्क पृष्ठ (/contact) पर गोपनीयता शिकायत दर्ज करना।",
          ],
        },
        {
          id: "priv_updates_hi",
          type: "paragraph",
          heading: "14. नीति में अपडेट",
          text:
            "सुविधाओं, सेवा प्रदाताओं या कानूनी आवश्यकताओं में बदलाव होने पर यह नीति अपडेट की जा सकती है। नवीनतम प्रकाशित संस्करण और तिथि इस पृष्ठ के शीर्ष पर दिखती है। यह नीति {{effectiveDate}} से प्रभावी होती है।",
        },
        {
          id: "priv_contact_hi",
          type: "contact_info",
          heading: "15. गोपनीयता संपर्क",
          contactEmail: "{{contactEmail}}",
          contactNote:
            "गोपनीयता प्रश्नों या शिकायतों के लिए /contact या /complaint का उपयोग करें। {{grievanceContact}}",
        },
      ],
    };
  }

  if (slug === "terms") {
    return {
      ...base,
      status: "draft",
      isLegalPage: true,
      enabled: true,
      publicVisible: false,
      effectiveDate: null,
      reviewStatus: "owner_review_required",
      internalReviewNotes: [
        "Confirm Operator Name, Jurisdiction, Minimum Age, Contact Email, and Effective Date in Owner Facts before publishing.",
        "Have qualified legal counsel review liability, appeals, and dispute terms.",
      ],
      title: "Terms & Conditions",
      subtitle: "Rules for browsing communities, holding an account, and submitting public listings.",
      description:
        "These Terms & Conditions govern access to and use of the LinkCloud public community directory, user accounts, and submission tools.",
      titleHi: "नियम एवं शर्तें",
      subtitleHi: "समुदाय ब्राउज़ करने, खाता उपयोग करने और सार्वजनिक लिस्टिंग सबमिट करने के नियम।",
      descriptionHi:
        "ये नियम एवं शर्तें LinkCloud सार्वजनिक सामुदायिक डायरेक्टरी, उपयोगकर्ता खातों और सबमिशन सुविधाओं के उपयोग को नियंत्रित करती हैं।",
      seo: {
        ...commonSeoBase,
        seoTitle: "Terms & Conditions — LinkCloud",
        seoDescription:
          "Rules, eligibility, prohibited conduct, moderation, and liability terms for using LinkCloud.",
        seoKeywords: "linkcloud terms and conditions, directory submission rules, moderation policy",
        seoTitleHi: "नियम एवं शर्तें — LinkCloud",
        seoDescriptionHi:
          "LinkCloud पर डायरेक्टरी ब्राउज़िंग, अकाउंट, कम्युनिटी सबमिशन, मॉडरेशन और बाहरी लिंक के नियम।",
        seoKeywordsHi: "linkcloud नियम और शर्तें, कम्युनिटी सबमिशन नियम, मॉडरेशन नीति",
      },
      blocks: [
        {
          id: "terms_accept",
          type: "paragraph",
          heading: "1. Acceptance of Terms",
          text:
            "By accessing or using LinkCloud, operated by {{operatorName}}, you agree to follow these Terms & Conditions and the related policies linked on this site. If you do not agree, please do not use the platform.",
        },
        {
          id: "terms_service",
          type: "paragraph",
          heading: "2. The Service",
          text:
            "LinkCloud is a public indexing directory where visitors discover user-submitted WhatsApp, Telegram, Discord, and other community group links organized by category, platform, language, and location. LinkCloud does not host group chats or operate listed communities.",
        },
        {
          id: "terms_eligibility",
          type: "paragraph",
          heading: "3. Eligibility and Age",
          text:
            "You must be legally capable of agreeing to these terms to register an account or submit listings. {{minimumAge}}",
        },
        {
          id: "terms_visitors",
          type: "paragraph",
          heading: "4. Visitor Rights and Responsibilities",
          text:
            "Visitors may browse public listings, search, filter, and report suspicious or broken groups. You agree to use directory links lawfully and exercise your own judgment before joining any external group.",
        },
        {
          id: "terms_accounts",
          type: "bullet_list",
          heading: "5. Account Rights and Security",
          items: [
            "Keep your login credentials and verification codes private and secure.",
            "You are responsible for activity initiated through your authenticated account.",
            "Notify support promptly through /contact if you suspect unauthorized account access.",
          ],
        },
        {
          id: "terms_accurate",
          type: "paragraph",
          heading: "6. Accurate Information",
          text:
            "Registration details and community submissions must be truthful, accurate, and not misleading. You must not impersonate another person, organization, or community administrator.",
        },
        {
          id: "terms_submission",
          type: "paragraph",
          heading: "7. Submission Requirements",
          text:
            "Every submitted listing must include a valid public invite link matching its declared platform, accurate category, language, and location metadata, and a safe description free of malicious or prohibited material.",
        },
        {
          id: "terms_review",
          type: "paragraph",
          heading: "8. Review, Approval, Rejection and Removal",
          text:
            "Submissions are subject to moderation review. LinkCloud does not guarantee that every submitted community will be approved, remain listed, or maintain any particular ranking or visibility.",
        },
        {
          id: "terms_prohibited",
          type: "bullet_list",
          heading: "9. Prohibited Content and Conduct",
          items: [
            "Fraud, financial scams, investment lures, or deceptive schemes.",
            "Impersonation of brands, officials, creators, or community administrators.",
            "Spam, repetitive mass submissions, fake listings, or duplicate entries.",
            "Malware, phishing links, credential theft pages, or malicious redirects.",
            "Unauthorized copyrighted material, pirated software, or infringing media.",
            "Harassment, threats, doxxing, hate speech, or unlawful/prohibited content.",
          ],
        },
        {
          id: "terms_external",
          type: "paragraph",
          heading: "10. External Platform Rules",
          text:
            "Communities listed on LinkCloud reside on third-party platforms such as WhatsApp, Telegram, and Discord. You must comply with each external platform's own terms and safety rules.",
        },
        {
          id: "terms_moderation",
          type: "paragraph",
          heading: "11. Moderation and Suspension",
          text:
            "LinkCloud may reject, hide, edit metadata for clarity, or remove listings, and may suspend or ban accounts that violate these terms, receive credible abuse complaints, or endanger users.",
        },
        {
          id: "terms_appeals",
          type: "paragraph",
          heading: "12. Appeals and Responses",
          text:
            "If you believe a listing removal or account restriction was made in error, you may submit a Listing Removal Appeal or Account Issue request through the Complaint Desk (/complaint) with relevant context.",
        },
        {
          id: "terms_ip",
          type: "paragraph",
          heading: "13. Intellectual Property",
          text:
            "The LinkCloud interface, layout, directory software, and original branding belong to their respective owner. User-submitted names, logos, and descriptions remain with their rightful owners, subject to a limited license allowing LinkCloud to display and index them inside the directory.",
        },
        {
          id: "terms_scraping",
          type: "paragraph",
          heading: "14. Permitted Use and Automated Scraping",
          text:
            "You may browse and share links to directory pages for personal or community discovery. Automated scraping, rate-limit circumvention, denial-of-service attempts, or bulk republishing of the directory without permission is prohibited.",
        },
        {
          id: "terms_third_parties",
          type: "paragraph",
          heading: "15. Third-Party Services",
          text:
            "Directory operation depends on external cloud, security, image, and email services. Those services operate under their own terms and availability.",
        },
        {
          id: "terms_availability",
          type: "paragraph",
          heading: "16. Availability",
          text:
            "We aim to keep the directory accessible, but features may be updated, paused for maintenance, or affected by external cloud quotas or outages without guaranteed uptime.",
        },
        {
          id: "terms_liability",
          type: "paragraph",
          heading: "17. Limitation of Liability",
          text:
            "To the extent permitted by applicable law, LinkCloud is provided on an 'as available' basis and is not liable for indirect or consequential losses arising from third-party communities, external websites, or user-submitted content. Nothing in these terms limits liability that cannot legally be excluded.",
        },
        {
          id: "terms_dispute",
          type: "paragraph",
          heading: "18. Disputes and Governing Jurisdiction",
          text:
            "Before pursuing formal remedies, please contact the moderation desk through /contact or /complaint to attempt good-faith resolution. {{jurisdiction}}",
        },
        {
          id: "terms_changes",
          type: "paragraph",
          heading: "19. Changes to These Terms",
          text:
            "We may revise these Terms & Conditions as the platform evolves. Updated versions are published on this page with an updated version number. These terms take effect on {{effectiveDate}}.",
        },
        {
          id: "terms_contact",
          type: "contact_info",
          heading: "20. Contact Information",
          contactEmail: "{{contactEmail}}",
          contactNote: "Use /contact for general inquiries or /complaint for formal grievances.",
        },
      ],
      blocksHi: [
        {
          id: "terms_accept_hi",
          type: "paragraph",
          heading: "1. नियमों की स्वीकृति",
          text:
            "{{operatorName}} द्वारा संचालित LinkCloud तक पहुँचने या इसका उपयोग करने पर आप इन नियम एवं शर्तों तथा संबंधित नीतियों का पालन करने के लिए सहमत होते हैं। यदि आप सहमत नहीं हैं, तो कृपया प्लेटफ़ॉर्म का उपयोग न करें।",
        },
        {
          id: "terms_service_hi",
          type: "paragraph",
          heading: "2. सेवा का विवरण",
          text:
            "LinkCloud एक सार्वजनिक इंडेक्सिंग डायरेक्टरी है जहाँ उपयोगकर्ता WhatsApp, Telegram, Discord और अन्य प्लेटफ़ॉर्म के सामुदायिक लिंक श्रेणी, भाषा और स्थान के अनुसार खोज सकते हैं। LinkCloud ग्रुप चैट होस्ट नहीं करता।",
        },
        {
          id: "terms_eligibility_hi",
          type: "paragraph",
          heading: "3. पात्रता और आयु",
          text:
            "खाता बनाने या लिस्टिंग सबमिट करने के लिए आपको इन शर्तों को स्वीकार करने में कानूनी रूप से सक्षम होना चाहिए। {{minimumAge}}",
        },
        {
          id: "terms_visitors_hi",
          type: "paragraph",
          heading: "4. आगंतुकों के अधिकार और जिम्मेदारियाँ",
          text:
            "आगंतुक सार्वजनिक सूचियाँ देख, खोज, फ़िल्टर और संदिग्ध ग्रुप रिपोर्ट कर सकते हैं। किसी भी बाहरी समूह से जुड़ने से पहले अपने विवेक का उपयोग करें।",
        },
        {
          id: "terms_accounts_hi",
          type: "bullet_list",
          heading: "5. खाता अधिकार और सुरक्षा",
          items: [
            "अपने लॉगिन विवरण और सत्यापन कोड सुरक्षित रखें।",
            "अपने प्रमाणित खाते से की गई गतिविधियों के लिए आप स्वयं जिम्मेदार हैं।",
            "अनधिकृत पहुँच का संदेह होने पर तुरंत /contact पर सूचित करें।",
          ],
        },
        {
          id: "terms_accurate_hi",
          type: "paragraph",
          heading: "6. सटीक जानकारी",
          text:
            "पंजीकरण और सबमिशन में दी गई जानकारी सत्य और स्पष्ट होनी चाहिए। किसी अन्य व्यक्ति, संस्था या एडमिन की नकल करना वर्जित है।",
        },
        {
          id: "terms_submission_hi",
          type: "paragraph",
          heading: "7. सबमिशन आवश्यकताएँ",
          text:
            "प्रत्येक लिस्टिंग में वैध सार्वजनिक आमंत्रण लिंक तथा सही प्लेटफ़ॉर्म, श्रेणी, भाषा और स्थान जानकारी होना आवश्यक है।",
        },
        {
          id: "terms_review_hi",
          type: "paragraph",
          heading: "8. समीक्षा, स्वीकृति, अस्वीकृति और हटाना",
          text:
            "सभी सबमिशन मॉडरेशन समीक्षा के अधीन हैं। LinkCloud किसी भी सबमिशन की स्वीकृति या स्थायी सूचीबद्धता की गारंटी नहीं देता।",
        },
        {
          id: "terms_prohibited_hi",
          type: "bullet_list",
          heading: "9. प्रतिबंधित सामग्री और आचरण",
          items: [
            "धोखाधड़ी, वित्तीय स्कैम या भ्रामक योजनाएँ।",
            "ब्रांड, अधिकारी या किसी समुदाय एडमिन का प्रतिरूपण।",
            "स्पैम, फ़र्ज़ी या डुप्लिकेट लिस्टिंग।",
            "मैलवेयर, फ़िशिंग या खतरनाक लिंक।",
            "अनधिकृत कॉपीराइट सामग्री या पायरेसी।",
            "उत्पीड़न, धमकी, निजी जानकारी लीक करना या गैर-कानूनी सामग्री।",
          ],
        },
        {
          id: "terms_external_hi",
          type: "paragraph",
          heading: "10. बाहरी प्लेटफ़ॉर्म नियम",
          text:
            "सूचीबद्ध समुदाय WhatsApp, Telegram और Discord जैसे बाहरी प्लेटफ़ॉर्म पर स्थित होते हैं। आपको उनके अपने नियमों का पालन करना होगा।",
        },
        {
          id: "terms_moderation_hi",
          type: "paragraph",
          heading: "11. मॉडरेशन और निलंबन",
          text:
            "नियम उल्लंघन या विश्वसनीय शिकायत मिलने पर LinkCloud लिस्टिंग हटा सकता है या खातों को निलंबित/प्रतिबंधित कर सकता है।",
        },
        {
          id: "terms_appeals_hi",
          type: "paragraph",
          heading: "12. अपील और प्रतिक्रिया",
          text:
            "यदि आपको लगता है कि कोई कार्रवाई त्रुटिपूर्ण थी, तो आप शिकायत डेस्क (/complaint) के माध्यम से अपील दर्ज कर सकते हैं।",
        },
        {
          id: "terms_ip_hi",
          type: "paragraph",
          heading: "13. बौद्धिक संपदा",
          text:
            "LinkCloud इंटरफ़ेस और सॉफ़्टवेयर इसके संचालक के हैं। उपयोगकर्ता द्वारा सबमिट नाम और लोगो उनके संबंधित स्वामियों के पास ही रहते हैं।",
        },
        {
          id: "terms_scraping_hi",
          type: "paragraph",
          heading: "14. अनुमत उपयोग और स्वचालित स्क्रैपिंग",
          text:
            "बिना अनुमति स्वचालित स्क्रैपिंग, रेट-लिमिट बायपास या बड़े पैमाने पर डेटा पुन: प्रकाशन प्रतिबंधित है।",
        },
        {
          id: "terms_third_parties_hi",
          type: "paragraph",
          heading: "15. तृतीय-पक्ष सेवाएँ",
          text:
            "डायरेक्टरी बाहरी क्लाउड, सुरक्षा, इमेज और ईमेल सेवाओं पर निर्भर करती है जो अपनी शर्तों के अधीन संचालित होती हैं।",
        },
        {
          id: "terms_availability_hi",
          type: "paragraph",
          heading: "16. सेवा उपलब्धता",
          text:
            "रखरखाव या बाहरी क्लाउड सीमाओं के कारण सेवा में अस्थायी रुकावट आ सकती है। स्थायी अपटाइम की गारंटी नहीं दी जाती।",
        },
        {
          id: "terms_liability_hi",
          type: "paragraph",
          heading: "17. दायित्व की सीमा",
          text:
            "लागू कानून की सीमा तक, तृतीय-पक्ष समुदायों या बाहरी वेबसाइटों से होने वाले अप्रत्यक्ष नुकसान के लिए LinkCloud उत्तरदायी नहीं है। कानून द्वारा न हटाए जा सकने वाले दायित्व अपरिवर्तित रहते हैं।",
        },
        {
          id: "terms_dispute_hi",
          type: "paragraph",
          heading: "18. विवाद और क्षेत्राधिकार",
          text:
            "औपचारिक कार्रवाई से पहले कृपया /contact या /complaint पर संपर्क कर सद्भावनापूर्ण समाधान का प्रयास करें। {{jurisdiction}}",
        },
        {
          id: "terms_changes_hi",
          type: "paragraph",
          heading: "19. शर्तों में परिवर्तन",
          text:
            "प्लेटफ़ॉर्म विकास के अनुसार ये शर्तें अपडेट की जा सकती हैं। नवीनतम संस्करण इस पृष्ठ पर प्रकाशित होता है। ये शर्तें {{effectiveDate}} से प्रभावी होती हैं।",
        },
        {
          id: "terms_contact_hi",
          type: "contact_info",
          heading: "20. संपर्क जानकारी",
          contactEmail: "{{contactEmail}}",
          contactNote: "सामान्य प्रश्नों के लिए /contact या शिकायतों के लिए /complaint का उपयोग करें।",
        },
      ],
    };
  }

  if (slug === "dmca") {
    return {
      ...base,
      status: "draft",
      isLegalPage: true,
      enabled: true,
      publicVisible: false,
      effectiveDate: null,
      reviewStatus: "owner_review_required",
      internalReviewNotes: [
        "No designated US DMCA agent is claimed. Confirm monitored copyright contact email in Owner Facts and review under Indian Copyright Act, 1957.",
        "Verify /complaint intake workflow, evidence-link review process, and governing jurisdiction before approving or publishing.",
      ],
      title: "Copyright & DMCA Policy",
      subtitle: "How to report unauthorized copyrighted material or submit a counter-response.",
      description:
        "This policy describes how copyright holders and community owners can report allegedly infringing listings, provide evidence links, and respond to takedown actions on LinkCloud.",
      titleHi: "कॉपीराइट और DMCA नीति",
      subtitleHi: "अनधिकृत कॉपीराइट सामग्री की रिपोर्ट करने या प्रत्युत्तर भेजने की प्रक्रिया।",
      descriptionHi:
        "यह नीति बताती है कि कॉपीराइट स्वामी और समुदाय संचालक कथित रूप से उल्लंघनकारी लिस्टिंग की रिपोर्ट कैसे कर सकते हैं और कार्रवाई का उत्तर कैसे दे सकते हैं।",
      seo: {
        ...commonSeoBase,
        seoTitle: "Copyright & DMCA Policy — LinkCloud",
        seoDescription:
          "Procedures for copyright complaints, evidence links, review, removal, and counter-notices on LinkCloud.",
        seoKeywords: "linkcloud copyright policy, dmca takedown, indian copyright act 1957",
        seoTitleHi: "कॉपीराइट एवं DMCA नीति — LinkCloud",
        seoDescriptionHi:
          "LinkCloud पर कॉपीराइट उल्लंघन सूचना, लिस्टिंग हटाने का अनुरोध या प्रत्युत्तर दर्ज करने की प्रक्रिया।",
        seoKeywordsHi: "linkcloud कॉपीराइट नीति, dmca सूचना, भारतीय कॉपीराइट अधिनियम",
      },
      blocks: [
        {
          id: "dmca_purpose",
          type: "paragraph",
          heading: "1. Purpose",
          text:
            "LinkCloud respects intellectual property rights and responds to good-faith complaints alleging that a public listing promotes or links to unauthorized copyrighted material.",
        },
        {
          id: "dmca_law_context",
          type: "paragraph",
          heading: "2. US DMCA and Indian Copyright Law Context",
          text:
            "The term 'DMCA' refers to the United States Digital Millennium Copyright Act notice-and-takedown framework, whereas in India copyright matters are governed primarily by the Copyright Act, 1957 and applicable intermediary rules. LinkCloud applies a transparent, good-faith review process neutrally across jurisdictions. LinkCloud does not claim to maintain a registered US DMCA designated agent or automatic legal immunity.",
        },
        {
          id: "dmca_who",
          type: "paragraph",
          heading: "3. Who May Submit a Complaint",
          text:
            "Only the copyright owner or a person authorized to act on the owner's behalf may file a copyright infringement complaint.",
        },
        {
          id: "dmca_elements",
          type: "bullet_list",
          heading: "4. Required Elements of a Notice",
          items: [
            "Clear identification of the copyrighted work claimed to be infringed.",
            "Exact LinkCloud listing URL or listing ID referencing the alleged infringement.",
            "Explanation of why the listing or linked content is believed to be unauthorized.",
            "A good-faith belief statement that the disputed use is not authorized by the owner, agent, or law.",
            "An accuracy statement confirming the notice details are truthful and submitted by an authorized party.",
            "Contact details (name and email address) for follow-up correspondence.",
            "Physical or typed electronic signature where required.",
            "Supporting HTTPS evidence links (maximum 5 links, no file uploads accepted).",
          ],
        },
        {
          id: "dmca_how",
          type: "link",
          heading: "5. How to Submit",
          text:
            "Submit copyright notices through the Complaint Desk using the category 'Copyright Infringement'. Every submission receives a tracking reference ID (GRV format).",
          label: "Open Complaint Desk",
          url: "/complaint",
        },
        {
          id: "dmca_workflow",
          type: "steps",
          heading: "6. Acknowledgement, Review and Action",
          steps: [
            {
              title: "Receipt and Logging",
              description:
                "Your notice is logged with a GRV reference ID for tracking and audit continuity.",
            },
            {
              title: "Verification and Review",
              description:
                "Moderators verify that required elements and HTTPS evidence links are present and review the reported listing.",
            },
            {
              title: "Temporary Restriction or Removal",
              description:
                "Where a credible claim is established, the listing may be temporarily hidden, restricted, or removed pending resolution.",
            },
            {
              title: "Notice to Listing Owner",
              description:
                "Where appropriate and contact details exist, the listing submitter may be informed of the action and allowed to respond.",
            },
          ],
        },
        {
          id: "dmca_counter",
          type: "paragraph",
          heading: "7. Counter-Notice and Response",
          text:
            "If you believe a listing was removed by mistake or misidentification, submit a response through /complaint using the category 'Counter-Notice' referencing the original listing ID and explaining why the material is authorized.",
        },
        {
          id: "dmca_repeat",
          type: "paragraph",
          heading: "8. Repeat Infringers",
          text:
            "Accounts or submitters associated with repeated, verified copyright violations may have future submissions restricted or their accounts suspended or terminated.",
        },
        {
          id: "dmca_abusive",
          type: "paragraph",
          heading: "9. Abusive or False Notices",
          text:
            "Submitting knowingly false, harassing, or bad-faith copyright claims may result in rejection of the notice and account or submission restrictions.",
        },
        {
          id: "dmca_records",
          type: "paragraph",
          heading: "10. Recordkeeping",
          text:
            "Complaint records and moderation outcomes are stored securely in LinkCloud's grievance workflow. Automated cleanup for resolved complaints is disabled by default so history remains auditable. This policy takes effect on {{effectiveDate}}.",
        },
        {
          id: "dmca_contact",
          type: "contact_info",
          heading: "11. Copyright Contact",
          contactEmail: "{{contactEmail}}",
          contactNote:
            "Primary intake is /complaint (Category: Copyright Infringement). {{grievanceContact}}",
        },
      ],
      blocksHi: [
        {
          id: "dmca_purpose_hi",
          type: "paragraph",
          heading: "1. उद्देश्य",
          text:
            "LinkCloud बौद्धिक संपदा अधिकारों का सम्मान करता है और अनधिकृत कॉपीराइट सामग्री से जुड़ी सद्भावनापूर्ण शिकायतों पर कार्रवाई करता है।",
        },
        {
          id: "dmca_law_context_hi",
          type: "paragraph",
          heading: "2. अमेरिकी DMCA और भारतीय कॉपीराइट कानून का संदर्भ",
          text:
            "'DMCA' अमेरिकी डिजिटल मिलेनियम कॉपीराइट अधिनियम की प्रक्रिया को संदर्भित करता है, जबकि भारत में कॉपीराइट मामले मुख्यतः कॉपीराइट अधिनियम, 1957 और लागू मध्यस्थ नियमों के अंतर्गत आते हैं। LinkCloud निष्पक्ष और पारदर्शी समीक्षा प्रक्रिया अपनाता है तथा किसी पंजीकृत अमेरिकी DMCA एजेंट या स्वचालित कानूनी छूट का दावा नहीं करता।",
        },
        {
          id: "dmca_who_hi",
          type: "paragraph",
          heading: "3. शिकायत कौन दर्ज कर सकता है",
          text:
            "केवल कॉपीराइट स्वामी या उसकी ओर से अधिकृत प्रतिनिधि ही कॉपीराइट उल्लंघन की शिकायत दर्ज कर सकता है।",
        },
        {
          id: "dmca_elements_hi",
          type: "bullet_list",
          heading: "4. सूचना में आवश्यक विवरण",
          items: [
            "उस कॉपीराइट कार्य की स्पष्ट पहचान जिसका उल्लंघन बताया जा रहा है।",
            "सटीक LinkCloud लिस्टिंग URL या लिस्टिंग ID।",
            "संबंधित सामग्री के अनधिकृत होने का स्पष्ट कारण।",
            "सद्भावनापूर्ण विश्वास का कथन कि विवादित उपयोग अधिकृत नहीं है।",
            "सटीकता कथन कि सूचना सत्य है और आप अधिकृत हैं।",
            "संपर्क विवरण (नाम और ईमेल पता)।",
            "जहाँ आवश्यक हो, भौतिक या टाइप किया हुआ इलेक्ट्रॉनिक हस्ताक्षर।",
            "समर्थक HTTPS साक्ष्य लिंक (अधिकतम 5 लिंक; फ़ाइल अपलोड स्वीकार नहीं)।",
          ],
        },
        {
          id: "dmca_how_hi",
          type: "link",
          heading: "5. शिकायत कैसे सबमिट करें",
          text:
            "शिकायत डेस्क पर 'Copyright Infringement' श्रेणी चुनकर कॉपीराइट सूचना सबमिट करें। प्रत्येक सबमिशन को GRV ट्रैकिंग संदर्भ ID मिलती है।",
          label: "शिकायत डेस्क खोलें",
          url: "/complaint",
        },
        {
          id: "dmca_workflow_hi",
          type: "steps",
          heading: "6. पावती, समीक्षा और कार्रवाई",
          steps: [
            {
              title: "प्राप्ति और लॉगिंग",
              description: "ट्रैकिंग और ऑडिट के लिए शिकायत को GRV संदर्भ ID के साथ दर्ज किया जाता है।",
            },
            {
              title: "सत्यापन और समीक्षा",
              description: "मॉडरेटर आवश्यक विवरण और HTTPS साक्ष्य लिंक की जाँच कर लिस्टिंग की समीक्षा करते हैं।",
            },
            {
              title: "अस्थायी प्रतिबंध या हटाना",
              description: "विश्वसनीय दावा पाए जाने पर लिस्टिंग अस्थायी रूप से छिपाई या हटाई जा सकती है।",
            },
            {
              title: "लिस्टिंग स्वामी को सूचना",
              description: "जहाँ उचित हो और संपर्क विवरण उपलब्ध हो, सबमिटर को सूचित कर उत्तर देने का अवसर दिया जा सकता है।",
            },
          ],
        },
        {
          id: "dmca_counter_hi",
          type: "paragraph",
          heading: "7. प्रत्युत्तर और काउंटर-नोटिस",
          text:
            "यदि आपको लगता है कि कोई लिस्टिंग त्रुटिवश हटाई गई है, तो मूल लिस्टिंग ID के साथ /complaint पर 'Counter-Notice' श्रेणी से उत्तर भेजें।",
        },
        {
          id: "dmca_repeat_hi",
          type: "paragraph",
          heading: "8. बार-बार उल्लंघन करने वाले",
          text:
            "बार-बार प्रमाणित कॉपीराइट उल्लंघनों से जुड़े खातों को प्रतिबंधित या बंद किया जा सकता है।",
        },
        {
          id: "dmca_abusive_hi",
          type: "paragraph",
          heading: "9. भ्रामक या दुर्भावनापूर्ण सूचनाएँ",
          text:
            "जानबूझकर झूठी या परेशान करने वाली शिकायतें अस्वीकार की जा सकती हैं और उन पर खाता प्रतिबंध लग सकते हैं।",
        },
        {
          id: "dmca_records_hi",
          type: "paragraph",
          heading: "10. रिकॉर्ड संरक्षण",
          text:
            "शिकायत रिकॉर्ड और मॉडरेशन निर्णय सुरक्षित रूप से रखे जाते हैं। हल शिकायतों की स्वचालित सफ़ाई डिफ़ॉल्ट रूप से अक्षम है। यह नीति {{effectiveDate}} से प्रभावी होती है।",
        },
        {
          id: "dmca_contact_hi",
          type: "contact_info",
          heading: "11. कॉपीराइट संपर्क",
          contactEmail: "{{contactEmail}}",
          contactNote:
            "मुख्य माध्यम /complaint (श्रेणी: Copyright Infringement) है। {{grievanceContact}}",
        },
      ],
    };
  }

  // Disclaimer
  return {
    ...base,
    status: "draft",
    isLegalPage: true,
    enabled: true,
    publicVisible: false,
    effectiveDate: null,
    reviewStatus: "owner_review_required",
    internalReviewNotes: [
      "Confirm Operator Name, Contact Email, and Effective Date in Owner Facts before publishing.",
      "Counsel review recommended before live publishing.",
    ],
    title: "Legal Disclaimer",
    subtitle: "Important context on independent community listings, external links, and user safety.",
    description:
      "This Disclaimer explains the independent directory role of LinkCloud, the limits of third-party verification, and how to stay safe when joining external communities.",
    titleHi: "कानूनी अस्वीकरण",
    subtitleHi: "स्वतंत्र सामुदायिक सूचियों, बाहरी लिंक और उपयोगकर्ता सुरक्षा पर महत्वपूर्ण जानकारी।",
    descriptionHi:
      "यह अस्वीकरण LinkCloud की स्वतंत्र डायरेक्टरी भूमिका, तृतीय-पक्ष सत्यापन की सीमाओं और बाहरी समुदायों से जुड़ते समय सुरक्षा सावधानियों को स्पष्ट करता है।",
    seo: {
      ...commonSeoBase,
      seoTitle: "Legal Disclaimer — LinkCloud",
      seoDescription:
        "Independent directory status, no platform affiliation, scam safety tips, and reporting routes for LinkCloud.",
      seoKeywords: "linkcloud disclaimer, third-party links, community safety",
      seoTitleHi: "कानूनी अस्वीकरण — LinkCloud",
      seoDescriptionHi:
        "एक स्वतंत्र कम्युनिटी डायरेक्टरी के रूप में LinkCloud की भूमिका, बाहरी लिंक सूचना और सुरक्षा सावधानियाँ।",
      seoKeywordsHi: "linkcloud कानूनी अस्वीकरण, बाहरी लिंक, कम्युनिटी सुरक्षा",
    },
    blocks: [
      {
        id: "disc_independent",
        type: "paragraph",
        heading: "1. Independent Directory",
        text:
          "LinkCloud, operated by {{operatorName}}, is an independent public community indexing directory. It serves strictly as a discovery tool for user-submitted group links.",
      },
      {
        id: "disc_user_submitted",
        type: "paragraph",
        heading: "2. User-Submitted Information",
        text:
          "Community titles, descriptions, logos, and invite URLs are submitted by third-party users and reviewed on a best-effort basis against basic directory guidelines.",
      },
      {
        id: "disc_external_links",
        type: "paragraph",
        heading: "3. External Invite Links",
        text:
          "Clicking a join button takes you outside LinkCloud to an external platform or group managed by independent administrators.",
      },
      {
        id: "disc_no_affiliation",
        type: "paragraph",
        heading: "4. No Platform Affiliation",
        text:
          "LinkCloud is not affiliated with, endorsed by, sponsored by, or connected to WhatsApp, Meta, Telegram, Discord, Google, or any other messaging or social media platform. All trademarks belong to their respective owners.",
      },
      {
        id: "disc_no_endorsement",
        type: "paragraph",
        heading: "5. No Endorsement or Ownership",
        text:
          "Listing a community does not imply ownership, endorsement, verification of members, or approval of statements, advice, products, or discussions shared inside that group.",
      },
      {
        id: "disc_no_guarantee",
        type: "paragraph",
        heading: "6. No Guarantee of Safety, Accuracy or Availability",
        text:
          "We do not guarantee that listed communities are safe, accurate, active, or suitable for every visitor. Group administrators may change rules, topics, or invite settings at any time.",
      },
      {
        id: "disc_broken_links",
        type: "paragraph",
        heading: "7. Broken or Changed Links",
        text:
          "Invite links can expire, reset, or redirect unexpectedly after approval. Please report outdated or broken listings through the group page report action or /complaint.",
      },
      {
        id: "disc_judgment",
        type: "paragraph",
        heading: "8. Join at Your Own Judgment",
        text:
          "Always review a community's rules, privacy settings, and phone-number visibility before joining or participating in external discussions.",
      },
      {
        id: "disc_scams",
        type: "bullet_list",
        heading: "9. Scam and Payment Safety",
        items: [
          "Never share OTPs, banking PINs, passwords, or identity documents with strangers in public groups.",
          "Be cautious of guaranteed-return investments, fake job offers, loan schemes, or unsolicited payment links.",
          "Verify any seller, educator, or service independently before transferring money.",
        ],
      },
      {
        id: "disc_third_party_risk",
        type: "paragraph",
        heading: "10. Third-Party Website Risks",
        text:
          "External sites and apps maintain their own privacy policies, security practices, and content controls outside LinkCloud's oversight.",
      },
      {
        id: "disc_moderation_limits",
        type: "paragraph",
        heading: "11. Moderation Limits",
        text:
          "LinkCloud cannot monitor private conversations or real-time activity occurring inside external messaging groups. Moderation applies only to public directory listings brought to our attention or flagged in review.",
      },
      {
        id: "disc_reporting",
        type: "link",
        heading: "12. Reporting Suspicious Listings",
        text:
          "If you encounter a scam, impersonation, broken invite, or prohibited group, report it promptly via the Complaint Desk.",
        label: "Report a Listing",
        url: "/complaint",
      },
      {
        id: "disc_limitation",
        type: "paragraph",
        heading: "13. Reasonable Limitation",
        text:
          "To the extent permitted by applicable law, LinkCloud limits responsibility for loss or harm caused by external groups, third-party websites, or user conduct outside the directory. This disclaimer does not remove rights or obligations that cannot legally be excluded. This disclaimer takes effect on {{effectiveDate}}.",
      },
      {
        id: "disc_contact",
        type: "contact_info",
        heading: "14. Contact Route",
        contactEmail: "{{contactEmail}}",
        contactNote: "Use /contact for questions or /complaint for listing reports.",
      },
    ],
    blocksHi: [
      {
        id: "disc_independent_hi",
        type: "paragraph",
        heading: "1. स्वतंत्र डायरेक्टरी",
        text:
          "{{operatorName}} द्वारा संचालित LinkCloud एक स्वतंत्र सार्वजनिक सामुदायिक डायरेक्टरी है। यह केवल उपयोगकर्ता द्वारा सबमिट ग्रुप लिंक खोजने के माध्यम के रूप में कार्य करती है।",
      },
      {
        id: "disc_user_submitted_hi",
        type: "paragraph",
        heading: "2. उपयोगकर्ता-प्रदत्त जानकारी",
        text:
          "समुदाय के नाम, विवरण, लोगो और आमंत्रण लिंक तृतीय-पक्ष उपयोगकर्ताओं द्वारा सबमिट किए जाते हैं और बुनियादी दिशानिर्देशों के आधार पर जाँचे जाते हैं।",
      },
      {
        id: "disc_external_links_hi",
        type: "paragraph",
        heading: "3. बाहरी आमंत्रण लिंक",
        text:
          "जॉइन बटन पर क्लिक करने पर आप LinkCloud से बाहर किसी स्वतंत्र बाहरी प्लेटफ़ॉर्म या ग्रुप पर पहुँचते हैं।",
      },
      {
        id: "disc_no_affiliation_hi",
        type: "paragraph",
        heading: "4. प्लेटफ़ॉर्म से कोई संबद्धता नहीं",
        text:
          "LinkCloud WhatsApp, Meta, Telegram, Discord, Google या किसी अन्य सोशल मीडिया प्लेटफ़ॉर्म से संबद्ध या समर्थित नहीं है। सभी ट्रेडमार्क उनके संबंधित स्वामियों के हैं।",
      },
      {
        id: "disc_no_endorsement_hi",
        type: "paragraph",
        heading: "5. कोई समर्थन या स्वामित्व नहीं",
        text:
          "किसी समुदाय को सूचीबद्ध करने का अर्थ उसका स्वामित्व, समर्थन या उसके अंदर साझा किए गए विचारों व सेवाओं की पुष्टि नहीं है।",
        },
      {
        id: "disc_no_guarantee_hi",
        type: "paragraph",
        heading: "6. सुरक्षा, सटीकता या उपलब्धता की गारंटी नहीं",
        text:
          "हम यह गारंटी नहीं देते कि सूचीबद्ध समुदाय हमेशा सुरक्षित, सटीक या सक्रिय रहेंगे। ग्रुप एडमिन कभी भी नियम बदल सकते हैं।",
      },
      {
        id: "disc_broken_links_hi",
        type: "paragraph",
        heading: "7. टूटे या बदले हुए लिंक",
        text:
          "स्वीकृति के बाद आमंत्रण लिंक समाप्त हो सकते हैं या बदल सकते हैं। कृपया ऐसे लिंक ग्रुप रिपोर्ट या /complaint पर सूचित करें।",
      },
      {
        id: "disc_judgment_hi",
        type: "paragraph",
        heading: "8. अपने विवेक से जुड़ें",
        text:
          "किसी बाहरी ग्रुप से जुड़ने से पहले उसके नियम, गोपनीयता सेटिंग और फ़ोन नंबर दृश्यता अवश्य जाँचें।",
      },
      {
        id: "disc_scams_hi",
        type: "bullet_list",
        heading: "9. स्कैम और भुगतान सुरक्षा",
        items: [
          "सार्वजनिक समूहों में अजनबियों के साथ OTP, पिन, पासवर्ड या पहचान दस्तावेज़ कभी साझा न करें।",
          "निश्चित लाभ निवेश, नकली नौकरी प्रस्ताव या अनचाहे भुगतान लिंक से सावधान रहें।",
          "पैसे भेजने से पहले किसी भी विक्रेता या सेवा की स्वतंत्र रूप से पुष्टि करें।",
        ],
      },
      {
        id: "disc_third_party_risk_hi",
        type: "paragraph",
        heading: "10. तृतीय-पक्ष वेबसाइट जोखिम",
        text:
          "बाहरी वेबसाइटें और ऐप LinkCloud के नियंत्रण से बाहर अपनी गोपनीयता और सुरक्षा नीतियों के तहत चलते हैं।",
      },
      {
        id: "disc_moderation_limits_hi",
        type: "paragraph",
        heading: "11. मॉडरेशन की सीमाएँ",
        text:
          "LinkCloud बाहरी ग्रुप की निजी चैट या रीयल-टाइम गतिविधियों की निगरानी नहीं कर सकता। मॉडरेशन केवल सार्वजनिक डायरेक्टरी सूचियों पर लागू होता है।",
      },
      {
        id: "disc_reporting_hi",
        type: "link",
        heading: "12. संदिग्ध लिस्टिंग की रिपोर्ट करें",
        text:
          "यदि आपको कोई स्कैम, प्रतिरूपण या प्रतिबंधित ग्रुप मिले, तो तुरंत शिकायत डेस्क पर रिपोर्ट करें।",
        label: "लिस्टिंग रिपोर्ट करें",
        url: "/complaint",
      },
      {
        id: "disc_limitation_hi",
        type: "paragraph",
        heading: "13. उचित दायित्व सीमा",
        text:
          "लागू कानून की सीमा तक, बाहरी ग्रुप या तृतीय-पक्ष आचरण से होने वाली हानि के लिए LinkCloud का दायित्व सीमित है। यह अस्वीकरण कानूनी रूप से अनिवार्य अधिकारों को समाप्त नहीं करता। यह अस्वीकरण {{effectiveDate}} से प्रभावी होता है।",
      },
      {
        id: "disc_contact_hi",
        type: "contact_info",
        heading: "14. संपर्क मार्ग",
        contactEmail: "{{contactEmail}}",
        contactNote: "प्रश्नों के लिए /contact या रिपोर्टिंग के लिए /complaint का उपयोग करें।",
      },
    ],
  };
}
