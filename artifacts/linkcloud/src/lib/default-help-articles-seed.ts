/**
 * Single source of truth for the 24 default bilingual (English + Hindi) Help Center Articles.
 * Documents ONLY verified, implemented LinkCloud features and routes.
 * Every article starts as Draft + Enabled so the Webmaster reviews and publishes selected items.
 * Never includes secrets, credentials, unverifiable claims, or fabricated features.
 */

import type { HelpArticleAudience, HelpArticleLanguage } from "./types";

export const DEFAULT_HELP_SEED_VERSION = 1 as const;
export const DEFAULT_HELP_SEED_MARKER_PATH = "seedMarkers/default_help_articles_v1" as const;

export interface DefaultHelpArticleSeedItem {
  id: string;
  seedKey: string;
  seedVersion: number;
  audience: HelpArticleAudience;
  language: HelpArticleLanguage;
  category: string;
  categoryHi: string;
  title: string;
  titleHi: string;
  summary: string;
  summaryHi: string;
  content: string;
  contentHi: string;
  steps: string[];
  stepsHi: string[];
  troubleshooting: string[];
  troubleshootingHi: string[];
  relatedIds: string[];
  sortOrder: number;
  enabled: true;
  status: "draft";
  icon?: string;
}

export const DEFAULT_HELP_ARTICLES: DefaultHelpArticleSeedItem[] = [
  // ─── A. Public Visitors (9 articles) ───────────────────────────────────────
  {
    id: "default-help-001",
    seedKey: "default_help_001",
    seedVersion: DEFAULT_HELP_SEED_VERSION,
    audience: "public",
    language: "bilingual",
    category: "Getting Started",
    categoryHi: "शुरुआत करें",
    title: "Introduction to LinkCloud",
    titleHi: "LinkCloud का परिचय",
    summary: "Understand what LinkCloud is, how the community directory works, and what you can do without an account.",
    summaryHi: "जानें कि LinkCloud क्या है, कम्युनिटी डायरेक्टरी कैसे काम करती है और बिना अकाउंट के आप क्या देख सकते हैं।",
    content:
      "LinkCloud is a community directory where visitors can discover publicly listed groups and channels across active platforms (such as WhatsApp, Telegram, Discord, and other enabled platforms). You can browse, search, filter, read community details, and open invite links without creating an account. Visit the Home page (/) or Directory (/groups) to start exploring, and read About (/about) for platform overview.",
    contentHi:
      "LinkCloud एक कम्युनिटी डायरेक्टरी है जहाँ आप सक्रिय प्लेटफॉर्म (जैसे WhatsApp, Telegram, Discord आदि) के सार्वजनिक ग्रुप और चैनल खोज सकते हैं। बिना अकाउंट बनाए आप डायरेक्टरी देख सकते हैं, खोज और फ़िल्टर कर सकते हैं, विवरण पढ़ सकते हैं और इनवाइट लिंक खोल सकते हैं। शुरुआत के लिए Home (/) या Directory (/groups) खोलें।",
    steps: [
      "Open the Home page (/) or Directory (/groups).",
      "Use the Search bar or category/platform links to explore approved listings.",
      "Click any community card to read its details before choosing to join.",
      "Read /disclaimer and /privacy to understand directory policies and external link safety.",
    ],
    stepsHi: [
      "Home पेज (/) या Directory (/groups) खोलें।",
      "स्वीकृत ग्रुप खोजने के लिए Search बार या Category/Platform लिंक का उपयोग करें।",
      "जॉइन करने से पहले किसी भी ग्रुप कार्ड पर क्लिक करके उसका विवरण पढ़ें।",
      "नीतियों और सुरक्षा जानकारी के लिए /disclaimer और /privacy पढ़ें।",
    ],
    troubleshooting: [
      "If a section appears empty, it may mean no approved communities are currently listed in that category.",
      "External community links open on third-party platforms outside LinkCloud.",
    ],
    troubleshootingHi: [
      "यदि कोई सेक्शन खाली दिखता है, तो उस श्रेणी में अभी कोई स्वीकृत कम्युनिटी उपलब्ध नहीं हो सकती है।",
      "बाहरी कम्युनिटी लिंक LinkCloud के बाहर संबंधित थर्ड-पार्टी प्लेटफॉर्म पर खुलते हैं।",
    ],
    relatedIds: ["default-help-002", "default-help-003", "default-help-008"],
    sortOrder: 1,
    enabled: true,
    status: "draft",
    icon: "Compass",
  },
  {
    id: "default-help-002",
    seedKey: "default_help_002",
    seedVersion: DEFAULT_HELP_SEED_VERSION,
    audience: "public",
    language: "bilingual",
    category: "Discovery",
    categoryHi: "खोज और फ़िल्टर",
    title: "Browse Communities",
    titleHi: "कम्युनिटी कैसे ब्राउज़ करें",
    summary: "Explore approved communities in the Directory using sorting and browsing hubs.",
    summaryHi: "Directory और अलग-अलग ब्राउज़िंग पेज से स्वीकृत कम्युनिटी खोजें।",
    content:
      "The Directory (/groups) lists approved, visible community entries. You can browse all listings together or jump directly into focused listing hubs by category (/category/:slug), platform (/platform/:slug), state (/state/:slug), or district (/district/:slug). Only categories with active approved groups appear in ranked homepage lists.",
    contentHi:
      "Directory (/groups) में सभी स्वीकृत और सक्रिय कम्युनिटी सूचीबद्ध होती हैं। आप सभी ग्रुप एक साथ देख सकते हैं या सीधे श्रेणी (/category/:slug), प्लेटफॉर्म (/platform/:slug), राज्य (/state/:slug) और जिले (/district/:slug) के पेज खोल सकते हैं। होमपेज की सूची में केवल वही श्रेणियां दिखती हैं जिनमें कम से कम एक स्वीकृत ग्रुप हो।",
    steps: [
      "Navigate to /groups from the top navigation menu.",
      "Browse cards showing community name, platform, category, language, and description.",
      "Use pagination or Load More controls if many results are available.",
      "Click a listing to inspect full rules, age guidance, and invite details.",
    ],
    stepsHi: [
      "ऊपरी मेनू से /groups पेज पर जाएँ।",
      "कम्युनिटी का नाम, प्लेटफॉर्म, श्रेणी, भाषा और संक्षिप्त विवरण देखें।",
      "अधिक परिणाम होने पर पेजिनेशन या उपलब्ध लोड विकल्प का उपयोग करें।",
      "नियम, न्यूनतम आयु और इनवाइट लिंक देखने के लिए किसी ग्रुप पर क्लिक करें।",
    ],
    troubleshooting: [
      "Disabled or hidden listings are excluded from public browsing.",
      "Try clearing active filters if fewer results appear than expected.",
    ],
    troubleshootingHi: [
      "बंद (Disabled) या छिपे हुए ग्रुप सार्वजनिक डायरेक्टरी में नहीं दिखते।",
      "कम परिणाम दिखने पर लागू किए गए फ़िल्टर रीसेट करके देखें।",
    ],
    relatedIds: ["default-help-003", "default-help-004", "default-help-005"],
    sortOrder: 2,
    enabled: true,
    status: "draft",
    icon: "Search",
  },
  {
    id: "default-help-003",
    seedKey: "default_help_003",
    seedVersion: DEFAULT_HELP_SEED_VERSION,
    audience: "public",
    language: "bilingual",
    category: "Discovery",
    categoryHi: "खोज और फ़िल्टर",
    title: "Search Communities",
    titleHi: "कम्युनिटी खोजें (Search & Filters)",
    summary: "Find specific groups using keywords, platform, category, language, tags, and location filters.",
    summaryHi: "कीवर्ड, प्लेटफॉर्म, श्रेणी, भाषा, टैग और लोकेशन फ़िल्टर से सही ग्रुप खोजें।",
    content:
      "Both the Home page (/) and Directory (/groups) provide search controls. Combine short keywords (like a topic, exam, hobby, or city name) with filters for Platform, Category, Language, State, District, and City to narrow results quickly.",
    contentHi:
      "Home (/) और Directory (/groups) दोनों जगह सर्च सुविधा उपलब्ध है। विषय, शहर या ग्रुप के नाम जैसे छोटे कीवर्ड को Platform, Category, Language, State, District और City फ़िल्टर के साथ मिलाकर तेज़ी से सटीक परिणाम पाएँ।",
    steps: [
      "Type a short topic or city name in the Search input on / or /groups.",
      "Submit the search to open filtered results on /groups.",
      "Open the Filter panel to select Platform, Category, Language, or Location.",
      "Reset filters anytime to return to the full approved directory.",
    ],
    stepsHi: [
      "/ या /groups के Search बॉक्स में विषय या शहर का नाम लिखें।",
      "फ़िल्टर किए गए परिणाम देखने के लिए खोज सबमिट करें।",
      "Platform, Category, Language या लोकेशन चुनने के लिए Filter विकल्प खोलें।",
      "पूरी डायरेक्टरी देखने के लिए फ़िल्टर क्लियर या रीसेट करें।",
    ],
    troubleshooting: [
      "Avoid overly long sentences in search; use 1–3 clear keywords instead.",
      "If your city is not listed, remove the City filter and browse at District or State level.",
    ],
    troubleshootingHi: [
      "खोज बॉक्स में लंबे वाक्य की बजाय 1–3 स्पष्ट कीवर्ड लिखें।",
      "यदि आपका शहर सूची में नहीं है, तो City फ़िल्टर हटाकर District या State स्तर पर देखें।",
    ],
    relatedIds: ["default-help-002", "default-help-004", "default-help-009"],
    sortOrder: 3,
    enabled: true,
    status: "draft",
    icon: "Filter",
  },
  {
    id: "default-help-004",
    seedKey: "default_help_004",
    seedVersion: DEFAULT_HELP_SEED_VERSION,
    audience: "public",
    language: "bilingual",
    category: "Discovery",
    categoryHi: "खोज और फ़िल्टर",
    title: "Categories and Navigation",
    titleHi: "श्रेणियां और नेविगेशन",
    summary: "Navigate between category, platform, state, district, FAQ, and support pages.",
    summaryHi: "Category, Platform, State, District, FAQ और सहायता पेजों के बीच आसानी से नेविगेट करें।",
    content:
      "LinkCloud organizes approved communities using clean directory routes: Category hubs (/category/:slug), Platform hubs (/platform/:slug), State hubs (/state/:slug), and District hubs (/district/:slug). Quick links in the header and footer connect you to /groups, /submit, /faq, /help, /contact, /complaint, and policy pages (/privacy, /terms, /dmca, /disclaimer).",
    contentHi:
      "LinkCloud पर ग्रुप सुव्यवस्थित रूट्स में विभाजित हैं: Category (/category/:slug), Platform (/platform/:slug), State (/state/:slug) और District (/district/:slug)। हेडर और फ़ुटर से आप /groups, /submit, /faq, /help, /contact, /complaint और नीति पेजों (/privacy, /terms, /dmca, /disclaimer) पर जा सकते हैं।",
    steps: [
      "Use the header navigation to switch between Home, Groups, Submit, FAQ, and Help.",
      "Click a category or platform link on the homepage or group card to jump to its hub.",
      "Use breadcrumbs on detail and hub pages to move back up cleanly.",
      "Use footer links for legal policies, contact, and complaint forms.",
    ],
    stepsHi: [
      "Home, Groups, Submit, FAQ और Help के बीच जाने के लिए ऊपरी नेविगेशन मेनू का उपयोग करें।",
      "किसी भी ग्रुप कार्ड या होमपेज से Category/Platform लिंक चुनें।",
      "ऊपर के पेज पर लौटने के लिए Breadcrumb नेविगेशन देखें।",
      "नीतियों, संपर्क और शिकायत फ़ॉर्म के लिए फ़ुटर लिंक का उपयोग करें।",
    ],
    troubleshooting: [
      "Some menu items (such as Submit) reflect whether submissions are currently open or require sign-in.",
      "Disabled CMS pages show a temporary notice instead of broken content.",
    ],
    troubleshootingHi: [
      "कुछ विकल्प (जैसे Submit) इस बात पर निर्भर करते हैं कि सबमिशन चालू हैं या लॉगिन आवश्यक है।",
      "किसी अस्थायी रूप से बंद CMS पेज पर टूटे लिंक की बजाय स्पष्ट सूचना दिखाई जाती है।",
    ],
    relatedIds: ["default-help-002", "default-help-005"],
    sortOrder: 4,
    enabled: true,
    status: "draft",
    icon: "LayoutGrid",
  },
  {
    id: "default-help-005",
    seedKey: "default_help_005",
    seedVersion: DEFAULT_HELP_SEED_VERSION,
    audience: "public",
    language: "bilingual",
    category: "Discovery",
    categoryHi: "खोज और फ़िल्टर",
    title: "Community Details and Invite Links",
    titleHi: "कम्युनिटी विवरण और इनवाइट लिंक",
    summary: "How to review group details, rules, age guidance, and safely open external invite links.",
    summaryHi: "ग्रुप का विवरण, नियम, आयु सीमा और बाहरी इनवाइट लिंक सुरक्षित रूप से कैसे देखें।",
    content:
      "Every approved listing has a dedicated detail page (/groups/:id) displaying its platform, category, description, rules, minimum age guidance, tags, language, and optional location (when enabled by the Webmaster). Clicking the Join button sends you to the external platform invite URL. You can also report broken, spam, or misleading links directly from that page.",
    contentHi:
      "हर स्वीकृत ग्रुप का अपना विवरण पेज (/groups/:id) होता है जिसमें प्लेटफॉर्म, श्रेणी, विवरण, नियम, न्यूनतम आयु, टैग, भाषा और (यदि सक्षम हो तो) लोकेशन दिखती है। Join बटन आपको उस प्लेटफॉर्म के बाहरी इनवाइट लिंक पर ले जाता है। गलत या टूटे लिंक की सूचना आप उसी पेज से Report बटन द्वारा दे सकते हैं।",
    steps: [
      "Open a community from /groups to reach /groups/:id.",
      "Read the description, community rules, and minimum age guidance carefully.",
      "Verify the destination platform before clicking the Join invite button.",
      "If the invite link is expired or inappropriate, click Report and submit details.",
    ],
    stepsHi: [
      "/groups से किसी कम्युनिटी को खोलकर /groups/:id पर जाएँ।",
      "विवरण, नियम और न्यूनतम आयु मार्गदर्शन ध्यान से पढ़ें।",
      "Join बटन दबाने से पहले संबंधित प्लेटफॉर्म की जाँच कर लें।",
      "यदि लिंक काम न कर रहा हो या गलत हो, तो Report बटन से सूचना दें।",
    ],
    troubleshooting: [
      "Group admins may reset invite links or reach member limits on their platform.",
      "LinkCloud does not control or guarantee third-party group availability.",
    ],
    troubleshootingHi: [
      "संबंधित ग्रुप एडमिन कभी भी इनवाइट लिंक बदल सकते हैं या ग्रुप की सीमा पूरी हो सकती है।",
      "थर्ड-पार्टी ग्रुप की उपलब्धता LinkCloud के नियंत्रण में नहीं होती।",
    ],
    relatedIds: ["default-help-008", "default-help-009"],
    sortOrder: 5,
    enabled: true,
    status: "draft",
    icon: "ExternalLink",
  },
  {
    id: "default-help-006",
    seedKey: "default_help_006",
    seedVersion: DEFAULT_HELP_SEED_VERSION,
    audience: "public",
    language: "bilingual",
    category: "Submissions",
    categoryHi: "ग्रुप सबमिशन",
    title: "Submit Your Community",
    titleHi: "अपनी कम्युनिटी सबमिट करें",
    summary: "How public visitors or signed-in members can submit a community link for review.",
    summaryHi: "विज़िटर या लॉगिन सदस्य अपनी कम्युनिटी समीक्षा के लिए कैसे सबमिट कर सकते हैं।",
    content:
      "Visit /submit to submit a community listing. Depending on the Webmaster's active submission mode and verification readiness, /submit may operate in Public Guest mode (with Cloudflare Turnstile verification), Sign-in Required mode (redirecting guests to /login?redirect=/submit), or Closed mode. Every new submission enters review as Pending.",
    contentHi:
      "कम्युनिटी जोड़ने के लिए /submit पेज खोलें। Webmaster द्वारा चुने गए सबमिशन मोड और Turnstile सत्यापन स्थिति के अनुसार /submit पर गेस्ट सबमिशन, साइन-इन आवश्यक मोड (/login?redirect=/submit), या बंद स्थिति दिख सकती है। हर नया सबमिशन समीक्षा के लिए Pending स्थिति में जाता है।",
    steps: [
      "Open /submit from the navigation bar.",
      "If sign-in is required, log in or register; you will return safely to /submit.",
      "Complete the form fields, valid invite link, tags, and rules.",
      "Complete verification (if shown), preview your listing, and click Submit for review.",
    ],
    stepsHi: [
      "नेविगेशन बार से /submit पेज खोलें।",
      "यदि साइन-इन ज़रूरी हो, तो लॉगिन/रजिस्टर करें; इसके बाद आप वापस /submit पर आ जाएँगे।",
      "फ़ॉर्म की सभी आवश्यक जानकारी, वैध इनवाइट लिंक, टैग और नियम भरें।",
      "सत्यापन (यदि दिखे) पूरा करें, प्रीव्यू देखें और Submit for review पर क्लिक करें।",
    ],
    troubleshooting: [
      "If guest submissions show 'Guest Submissions Unavailable', sign in or create an account to submit.",
      "If Turnstile shows a widget error, use the Retry verification button; your typed form stays intact.",
    ],
    troubleshootingHi: [
      "यदि 'Guest Submissions Unavailable' दिखे, तो साइन इन करके या नया अकाउंट बनाकर सबमिट करें।",
      "Turnstile त्रुटि आने पर Retry verification दबाएँ; आपका भरा हुआ फ़ॉर्म सुरक्षित रहता है।",
    ],
    relatedIds: ["default-help-007", "default-help-013"],
    sortOrder: 6,
    enabled: true,
    status: "draft",
    icon: "Send",
  },
  {
    id: "default-help-007",
    seedKey: "default_help_007",
    seedVersion: DEFAULT_HELP_SEED_VERSION,
    audience: "public",
    language: "bilingual",
    category: "Submissions",
    categoryHi: "ग्रुप सबमिशन",
    title: "Submission Requirements and Moderation",
    titleHi: "सबमिशन आवश्यकताएँ और मॉडरेशन",
    summary: "Learn required fields, tag/description limits, duplicate checks, and how pending moderation works.",
    summaryHi: "आवश्यक फ़ील्ड, टैग/विवरण सीमा, डुप्लीकेट जांच और मॉडरेशन प्रक्रिया को समझें।",
    content:
      "Submissions require accurate community details: name, platform, category, description (up to 500 characters), tags (up to 10 tags, max 30 characters each, no duplicates or empty tags), language, rules, minimum age, location (State/District/City), and a valid invite URL matching the chosen platform. Duplicate or blocked invite links are rejected automatically server-side. There is no fixed review time; moderation depends on queue size and manual checks.",
    contentHi:
      "सबमिशन में सही नाम, प्लेटफॉर्म, श्रेणी, विवरण (अधिकतम 500 अक्षर), टैग (अधिकतम 10 टैग, प्रत्येक अधिकतम 30 अक्षर, बिना डुप्लीकेट), भाषा, नियम, न्यूनतम आयु, लोकेशन (State/District/City) और प्लेटफॉर्म से मेल खाने वाला वैध इनवाइट लिंक देना ज़रूरी है। डुप्लीकेट या ब्लॉक किए गए लिंक सर्वर द्वारा रोक दिए जाते हैं। समीक्षा का कोई निश्चित समय तय नहीं है।",
    steps: [
      "Write a clear, truthful community title and description under 500 characters.",
      "Add 1–10 concise comma-separated tags (each 30 characters or less, no duplicates).",
      "Paste the canonical invite link matching the selected platform.",
      "Wait for moderation review; signed-in members can check status under /dashboard/groups.",
    ],
    stepsHi: [
      "स्पष्ट नाम और 500 अक्षरों से कम का सटीक विवरण लिखें।",
      "1–10 छोटे, बिना डुप्लीकेट कॉमा-सेपरेटेड टैग लिखें (प्रत्येक 30 अक्षर तक)।",
      "चुने गए प्लेटफॉर्म से मेल खाने वाला सही इनवाइट लिंक दर्ज करें।",
      "मॉडरेशन समीक्षा की प्रतीक्षा करें; लॉगिन सदस्य /dashboard/groups में स्टेटस देख सकते हैं।",
    ],
    troubleshooting: [
      "Duplicate link errors indicate the normalized invite link already exists or was blocked.",
      "Incomplete descriptions, spammy links, or guideline violations may result in rejection.",
    ],
    troubleshootingHi: [
      "डुप्लीकेट लिंक त्रुटि का अर्थ है कि वह लिंक पहले से मौजूद या ब्लॉक किया गया है।",
      "अधूरे विवरण, स्पैम लिंक या नियमों के उल्लंघन पर सबमिशन अस्वीकृत हो सकता है।",
    ],
    relatedIds: ["default-help-006", "default-help-014"],
    sortOrder: 7,
    enabled: true,
    status: "draft",
    icon: "ClipboardCheck",
  },
  {
    id: "default-help-008",
    seedKey: "default_help_008",
    seedVersion: DEFAULT_HELP_SEED_VERSION,
    audience: "public",
    language: "bilingual",
    category: "Safety & Privacy",
    categoryHi: "सुरक्षा और गोपनीयता",
    title: "Privacy, Security and Safety",
    titleHi: "गोपनीयता, सुरक्षा और सावधानी",
    summary: "Understand external link risks, what data LinkCloud handles, and how to report abuse or copyright issues.",
    summaryHi: "बाहरी लिंक के जोखिम, डेटा नीति और दुरुपयोग/कॉपीराइट रिपोर्ट करने का तरीका समझें।",
    content:
      "LinkCloud does not guarantee the safety, legality, or accuracy of third-party groups, and does not verify the real-world identity of group admins or owners. Never share passwords, OTPs, banking details, or money with strangers in external communities. LinkCloud stores only necessary account, submission, and abuse-prevention records as explained in Privacy Policy (/privacy). Review /disclaimer, /terms, and /dmca, or submit concerns via /complaint.",
    contentHi:
      "LinkCloud किसी भी बाहरी ग्रुप की सुरक्षा, वैधता या सामग्री की गारंटी नहीं देता और न ही ग्रुप एडमिन/ओनर की वास्तविक पहचान का सत्यापन करता है। किसी अज्ञात व्यक्ति के साथ पासवर्ड, OTP, बैंक जानकारी या पैसे साझा न करें। गोपनीयता विवरण /privacy पर और अन्य नीतियाँ /disclaimer, /terms और /dmca पर देखें। गंभीर शिकायत /complaint पर दर्ज करें।",
    steps: [
      "Read /privacy and /disclaimer before joining unfamiliar third-party groups.",
      "Use the Report button on /groups/:id for broken, spam, or unsafe invite links.",
      "Use /complaint for serious complaints or policy violations.",
      "Follow /dmca instructions for copyright takedown notices.",
    ],
    stepsHi: [
      "अपरिचित बाहरी ग्रुप में शामिल होने से पहले /privacy और /disclaimer पढ़ें।",
      "टूटे, स्पैम या असुरक्षित लिंक के लिए /groups/:id पर Report बटन दबाएँ।",
      "गंभीर शिकायतों के लिए /complaint पेज का उपयोग करें।",
      "कॉपीराइट शिकायत के लिए /dmca पर दिए गए निर्देशों का पालन करें।",
    ],
    troubleshooting: [
      "Report forms require all displayed mandatory fields before submission.",
      "For urgent safety matters inside a third-party app, also report directly inside that app (e.g., WhatsApp/Telegram).",
    ],
    troubleshootingHi: [
      "रिपोर्ट फ़ॉर्म भेजने से पहले सभी आवश्यक फ़ील्ड भरना ज़रूरी है।",
      "किसी थर्ड-पार्टी ऐप के भीतर गंभीर सुरक्षा समस्या होने पर सीधे उस ऐप में भी रिपोर्ट करें।",
    ],
    relatedIds: ["default-help-005", "default-help-009"],
    sortOrder: 8,
    enabled: true,
    status: "draft",
    icon: "ShieldAlert",
  },
  {
    id: "default-help-009",
    seedKey: "default_help_009",
    seedVersion: DEFAULT_HELP_SEED_VERSION,
    audience: "public",
    language: "bilingual",
    category: "Troubleshooting",
    categoryHi: "समस्या निवारण",
    title: "Frequently Encountered Problems",
    titleHi: "अक्सर आने वाली समस्याएँ और समाधान",
    summary: "Quick fixes for common visitor issues including broken links, missing cities, and submission errors.",
    summaryHi: "टूटे लिंक, शहर न मिलने और सबमिशन त्रुटियों जैसी सामान्य समस्याओं के समाधान।",
    content:
      "Most visitor issues fall into a few categories: expired invite links, empty search results, missing city entries in the location selector, or guest verification unavailability. Check /faq for concise answers or reach the Webmaster through /contact.",
    contentHi: [
      "अधिकांश समस्याएँ इन कारणों से आती हैं: समाप्त हो चुके इनवाइट लिंक, खाली खोज परिणाम, लोकेशन सूची में शहर का न होना, या गेस्ट सत्यापन उपलब्ध न होना। संक्षिप्त उत्तरों के लिए /faq देखें या /contact पेज से संपर्क करें।",
    ].join(" "),
    steps: [
      "Expired/invalid invite link: report it from the community detail page (/groups/:id).",
      "No search results: shorten your keywords and clear optional filters.",
      "City missing on submission form: use the inline city request option if available or pick the nearest district.",
      "Guest submission blocked: sign in on /login?redirect=/submit or retry verification.",
    ],
    stepsHi: [
      "लिंक समाप्त हो गया है: /groups/:id पेज से रिपोर्ट करें।",
      "परिणाम नहीं दिख रहे: कीवर्ड छोटे करें और अतिरिक्त फ़िल्टर हटाएँ।",
      "शहर सूची में नहीं है: फ़ॉर्म में उपलब्ध सिटी अनुरोध विकल्प का उपयोग करें या संबंधित ज़िला चुनें।",
      "गेस्ट सबमिशन बंद है: /login?redirect=/submit पर साइन इन करें या सत्यापन पुनः प्रयास करें।",
    ],
    troubleshooting: [
      "Refresh the page if a new deployment banner ('Update available. Refresh') appears.",
      "Clear stale browser extensions or ad-blockers if Turnstile verification fails to render.",
    ],
    troubleshootingHi: [
      "यदि 'Update available. Refresh' बैनर दिखे तो पेज रीफ़्रेश करें।",
      "Turnstile लोड न होने पर ब्राउज़र एक्सटेंशन या ऐड-ब्लॉकर जांचें।",
    ],
    relatedIds: ["default-help-003", "default-help-006", "default-help-008"],
    sortOrder: 9,
    enabled: true,
    status: "draft",
    icon: "Wrench",
  },

  // ─── B. Registered Members (7 articles) ────────────────────────────────────
  {
    id: "default-help-010",
    seedKey: "default_help_010",
    seedVersion: DEFAULT_HELP_SEED_VERSION,
    audience: "member",
    language: "bilingual",
    category: "Account & Access",
    categoryHi: "अकाउंट और लॉगिन",
    title: "Registration and Login",
    titleHi: "रजिस्ट्रेशन और लॉगिन",
    summary: "Create a member account, verify your email, and sign in with Gmail, User ID, mobile, or Google.",
    summaryHi: "नया अकाउंट बनाएँ, ईमेल सत्यापित करें और Gmail, User ID, मोबाइल या Google से लॉगिन करें।",
    content:
      "Register at /register with a valid Gmail address and strong password (when enabled by the Webmaster). Verify your account using the link sent to your email (processed securely at /acctmgmt). Sign in at /login using your registered Gmail, User ID, verified +91 mobile number with password, or Google Sign-in when enabled.",
    contentHi:
      "/register पर वैध Gmail और मज़बूत पासवर्ड से अकाउंट बनाएँ। ईमेल पर आए सत्यापन लिंक से (/acctmgmt पर) अकाउंट वेरीफाई करें। /login पर आप अपने Gmail, User ID, सत्यापित मोबाइल नंबर + पासवर्ड, या (सक्षम होने पर) Google Sign-in से लॉगिन कर सकते हैं।",
    steps: [
      "Open /register and complete the registration form.",
      "Check your inbox (and Spam/Junk folder) for the Firebase verification email.",
      "Click the verification link to complete activation at /acctmgmt.",
      "Sign in at /login using your preferred enabled login method.",
    ],
    stepsHi: [
      "/register खोलें और रजिस्ट्रेशन फ़ॉर्म पूरा करें।",
      "सत्यापन ईमेल के लिए अपना इनबॉक्स (और Spam/Junk फ़ोल्डर) जांचें।",
      "/acctmgmt पर सत्यापन लिंक खोलकर अकाउंट सक्रिय करें।",
      "/login पर उपलब्ध विकल्प से साइन इन करें।",
    ],
    troubleshooting: [
      "Verification and password-reset emails are sent by Firebase Auth and may take a couple of minutes.",
      "Repeated failed login attempts trigger a temporary lockout for security.",
    ],
    troubleshootingHi: [
      "सत्यापन और पासवर्ड रीसेट ईमेल Firebase Auth द्वारा भेजे जाते हैं; कभी-कभी कुछ मिनट लग सकते हैं।",
      "बार-बार गलत पासवर्ड डालने पर सुरक्षा कारणों से अकाउंट अस्थायी रूप से लॉक हो जाता है।",
    ],
    relatedIds: ["default-help-011", "default-help-012", "default-help-016"],
    sortOrder: 10,
    enabled: true,
    status: "draft",
    icon: "UserPlus",
  },
  {
    id: "default-help-011",
    seedKey: "default_help_011",
    seedVersion: DEFAULT_HELP_SEED_VERSION,
    audience: "member",
    language: "bilingual",
    category: "Account & Access",
    categoryHi: "अकाउंट और लॉगिन",
    title: "Account and Profile Management",
    titleHi: "अकाउंट और प्रोफ़ाइल प्रबंधन",
    summary: "Manage your display details, User ID, avatar upload, and preferences inside /dashboard.",
    summaryHi: "/dashboard में अपनी प्रोफ़ाइल जानकारी, User ID, फ़ोटो और सेटिंग्स अपडेट करें।",
    content:
      "After signing in, open /dashboard/profile (or /profile) to view and update your profile details, including display name and profile avatar (uploaded securely to Cloudinary within configured file size limits). Your assigned User ID can be used as an identifier during login.",
    contentHi:
      "लॉगिन करने के बाद /dashboard/profile (या /profile) खोलें। यहाँ आप अपना नाम, प्रोफ़ाइल जानकारी और अवतार इमेज (निर्धारित साइज़ सीमा में सुरक्षित रूप से Cloudinary पर अपलोड) अपडेट कर सकते हैं। आपका User ID लॉगिन के लिए भी काम आता है।",
    steps: [
      "Sign in and go to /dashboard/profile.",
      "Update your permitted profile fields and review changes.",
      "For an avatar change, choose a valid JPG, PNG, or WEBP image within the size limit.",
      "Save your profile and confirm the updated values appear.",
    ],
    stepsHi: [
      "लॉगिन करके /dashboard/profile पर जाएँ।",
      "अपनी प्रोफ़ाइल जानकारी बदलें और जांचें।",
      "अवतार बदलने के लिए निर्धारित सीमा में वैध JPG, PNG या WEBP इमेज चुनें।",
      "बदलाव सहेजें और अपडेट की पुष्टि करें।",
    ],
    troubleshooting: [
      "Oversized images or unsupported file formats are rejected before upload.",
      "If uploads are paused by the Webmaster, image uploads show a temporary pause notice.",
    ],
    troubleshootingHi: [
      "बड़े साइज़ या असमर्थित फ़ॉर्मैट वाली फ़ाइलें अपलोड से पहले ही अस्वीकार कर दी जाती हैं।",
      "यदि Webmaster ने अपलोड रोके हुए हैं, तो इमेज अपलोड पर अस्थायी सूचना दिखेगी।",
    ],
    relatedIds: ["default-help-012", "default-help-015"],
    sortOrder: 11,
    enabled: true,
    status: "draft",
    icon: "UserCog",
  },
  {
    id: "default-help-012",
    seedKey: "default_help_012",
    seedVersion: DEFAULT_HELP_SEED_VERSION,
    audience: "member",
    language: "bilingual",
    category: "Account & Access",
    categoryHi: "अकाउंट और लॉगिन",
    title: "Email, Mobile and Password Updates",
    titleHi: "ईमेल, मोबाइल और पासवर्ड अपडेट",
    summary: "Safely update your email address, mobile number, password, or request account deletion.",
    summaryHi: "अपना ईमेल, मोबाइल नंबर, पासवर्ड सुरक्षित रूप से बदलें या अकाउंट डिलीट अनुरोध भेजें।",
    content:
      "Inside /dashboard/security (also accessible via /account-security and /change-password), you can request an email change (verified via server-issued link before switching), update your mobile number via OTP verification where configured, change your password after re-authentication, or submit an account deletion request.",
    contentHi:
      "/dashboard/security (/account-security और /change-password) में आप ईमेल बदलाव का अनुरोध (लिंक सत्यापन के बाद लागू), OTP सत्यापन द्वारा मोबाइल अपडेट (जहाँ सक्षम हो), पासवर्ड बदलाव, या अकाउंट हटाने का अनुरोध दर्ज कर सकते हैं।",
    steps: [
      "Open /dashboard/security and re-enter your current password when prompted.",
      "For email change, enter the new Gmail address and click the verification link sent to it.",
      "For mobile update, complete the OTP verification step before saving.",
      "For password change, choose a strong password different from your current password.",
    ],
    stepsHi: [
      "/dashboard/security खोलें और पूछने पर अपना वर्तमान पासवर्ड दर्ज करें।",
      "ईमेल बदलने के लिए नया Gmail दर्ज करें और उस पर आए सत्यापन लिंक पर क्लिक करें।",
      "मोबाइल अपडेट के लिए OTP सत्यापन पूरा करें।",
      "पासवर्ड बदलने के लिए पुराने से अलग मज़बूत पासवर्ड चुनें।",
    ],
    troubleshooting: [
      "Your old email stays active until verification of the new email link is completed.",
      "Cooldowns (60s) and hourly limits (5/hr) prevent rapid repeat requests.",
    ],
    troubleshootingHi: [
      "नए ईमेल लिंक के सत्यापित होने तक आपका पुराना ईमेल ही सक्रिय रहता है।",
      "तेज़ी से बार-बार अनुरोध रोकने के लिए 60 सेकंड का कूलडाउन और 5/घंटा सीमा लागू है।",
    ],
    relatedIds: ["default-help-010", "default-help-016"],
    sortOrder: 12,
    enabled: true,
    status: "draft",
    icon: "KeyRound",
  },
  {
    id: "default-help-013",
    seedKey: "default_help_013",
    seedVersion: DEFAULT_HELP_SEED_VERSION,
    audience: "member",
    language: "bilingual",
    category: "Member Submissions",
    categoryHi: "सदस्य सबमिशन",
    title: "Submitting a Community as a Member",
    titleHi: "सदस्य के रूप में कम्युनिटी सबमिट करना",
    summary: "Submit listings directly from your dashboard with validation, logo upload, and preview.",
    summaryHi: "अपने डैशबोर्ड से वैलिडेशन, लोगो अपलोड और प्रीव्यू के साथ कम्युनिटी सबमिट करें।",
    content:
      "Signed-in members can submit communities via /dashboard/submit (or /submit). Your session is checked before media upload so drafts are not wasted. Optional community logos are uploaded securely to Cloudinary after validation. Every submission enters moderation as Pending.",
    contentHi:
      "लॉगिन सदस्य /dashboard/submit (या /submit) से कम्युनिटी सबमिट कर सकते हैं। इमेज अपलोड से पहले आपका सेशन और फ़ॉर्म वैलिडेशन जांचा जाता है। वैध होने पर लोगो Cloudinary पर अपलोड होता है और सबमिशन समीक्षा के लिए Pending स्थिति में जाता है।",
    steps: [
      "Open /dashboard/submit from your member dashboard.",
      "Fill in name, platform, category, description (max 500 chars), tags (max 10), rules, and invite link.",
      "Optionally attach a valid JPG/PNG/WEBP logo within the size limit.",
      "Review the preview modal and click Submit for review.",
    ],
    stepsHi: [
      "डैशबोर्ड से /dashboard/submit खोलें।",
      "नाम, प्लेटफॉर्म, श्रेणी, विवरण (अधिकतम 500 अक्षर), टैग (अधिकतम 10), नियम और इनवाइट लिंक भरें।",
      "वैकल्पिक रूप से निर्धारित सीमा में लोगो इमेज चुनें।",
      "प्रीव्यू मॉडल देखकर Submit for review पर क्लिक करें।",
    ],
    troubleshooting: [
      "If your session expires while filling the form, sign in again via the dialog; saved draft fields restore in the same browser tab.",
      "Duplicate invite links already listed on LinkCloud are blocked automatically.",
    ],
    troubleshootingHi: [
      "यदि फ़ॉर्म भरते समय सेशन समाप्त हो जाए, तो उसी टैब में दोबारा लॉगिन करने पर ड्राफ़्ट वापस मिल जाता है।",
      "पहले से मौजूद डुप्लीकेट इनवाइट लिंक अपने-आप अस्वीकार हो जाते हैं।",
    ],
    relatedIds: ["default-help-007", "default-help-014"],
    sortOrder: 13,
    enabled: true,
    status: "draft",
    icon: "PlusCircle",
  },
  {
    id: "default-help-014",
    seedKey: "default_help_014",
    seedVersion: DEFAULT_HELP_SEED_VERSION,
    audience: "member",
    language: "bilingual",
    category: "Member Submissions",
    categoryHi: "सदस्य सबमिशन",
    title: "Submission Status and Tracking",
    titleHi: "सबमिशन स्टेटस और ट्रैकिंग",
    summary: "Track Pending, Approved, or Rejected submissions and edit your listings.",
    summaryHi: "Pending, Approved या Rejected स्टेटस देखें और अपने ग्रुप एडिट करें।",
    content:
      "Open /dashboard/groups (or /my-groups / /submitted-groups) to track every community you submitted. The freshness bar displays when the list was last updated and lets you refresh manually. Use Edit (/dashboard/edit/:id) to update details when allowed.",
    contentHi:
      "अपने सभी सबमिशन देखने के लिए /dashboard/groups (/my-groups या /submitted-groups) खोलें। फ्रेशनेस बार पर Last updated समय दिखता है और आप मैन्युअल Refresh कर सकते हैं। विवरण बदलने के लिए Edit (/dashboard/edit/:id) विकल्प चुनें।",
    steps: [
      "Open /dashboard/groups after signing in.",
      "Check status badges (Pending, Approved, Rejected) for each listing.",
      "Click Refresh on the freshness bar after making updates or returning to the tab.",
      "Click Edit on an eligible listing to open /dashboard/edit/:id.",
    ],
    stepsHi: [
      "लॉगिन करके /dashboard/groups खोलें।",
      "हर ग्रुप के सामने Pending, Approved या Rejected स्टेटस देखें।",
      "बदलाव के बाद फ्रेशनेस बार पर Refresh दबाएँ।",
      "अनुमत ग्रुप का विवरण बदलने के लिए Edit (/dashboard/edit/:id) खोलें।",
    ],
    troubleshooting: [
      "Pending listings do not appear in the public directory until approved by the Webmaster.",
      "There is no guaranteed approval timeline; check notifications for moderation updates.",
    ],
    troubleshootingHi: [
      "Webmaster की स्वीकृति मिलने तक Pending ग्रुप सार्वजनिक डायरेक्टरी में नहीं दिखते।",
      "मॉडरेशन का कोई निश्चित समय तय नहीं है; अपडेट के लिए Notifications देखें।",
    ],
    relatedIds: ["default-help-013", "default-help-015"],
    sortOrder: 14,
    enabled: true,
    status: "draft",
    icon: "ListChecks",
  },
  {
    id: "default-help-015",
    seedKey: "default_help_015",
    seedVersion: DEFAULT_HELP_SEED_VERSION,
    audience: "member",
    language: "bilingual",
    category: "Account Features",
    categoryHi: "अकाउंट सुविधाएँ",
    title: "Available Account Features",
    titleHi: "उपलब्ध अकाउंट सुविधाएँ",
    summary: "Overview of Favorites, Notifications, Help, and Complaint tools inside your member dashboard.",
    summaryHi: "डैशबोर्ड में उपलब्ध Favorites, Notifications, Help और Complaint विकल्पों की जानकारी।",
    content:
      "Registered members have access to Favorites (/favorites or /dashboard/saved) to bookmark communities, Notifications (/notifications or /dashboard/notifications) to track updates and mark/clear read items, Member Help (/dashboard/help), and Complaint submission (/dashboard/complaint).",
    contentHi:
      "पंजीकृत सदस्यों को Favorites (/favorites या /dashboard/saved), Notifications (/notifications या /dashboard/notifications), Help (/dashboard/help) और Complaint (/dashboard/complaint) सुविधाएँ मिलती हैं।",
    steps: [
      "Save any community card or detail page using the Save/Favorite icon.",
      "Review saved listings anytime at /favorites.",
      "Open /notifications to read account or moderation notices and clear read entries.",
      "Use /dashboard/help or /dashboard/complaint if you need support.",
    ],
    stepsHi: [
      "किसी भी ग्रुप कार्ड या विवरण पेज पर Save/Favorite आइकन से ग्रुप सहेजें।",
      "सहेजे गए ग्रुप कभी भी /favorites पर देखें।",
      "सूचनाओं के लिए /notifications खोलें और पढ़े हुए आइटम साफ़ करें।",
      "सहायता के लिए /dashboard/help या /dashboard/complaint का उपयोग करें।",
    ],
    troubleshooting: [
      "Removed or hidden communities may stop appearing in your Favorites view.",
      "Notifications sync on refresh and when reopening the tab.",
    ],
    troubleshootingHi: [
      "हटाए गए या छिपाए गए ग्रुप Favorites सूची में दिखना बंद हो सकते हैं।",
      "Notifications पेज रीफ़्रेश या टैब वापस खोलने पर अपडेट होती हैं।",
    ],
    relatedIds: ["default-help-011", "default-help-014"],
    sortOrder: 15,
    enabled: true,
    status: "draft",
    icon: "Bookmark",
  },
  {
    id: "default-help-016",
    seedKey: "default_help_016",
    seedVersion: DEFAULT_HELP_SEED_VERSION,
    audience: "member",
    language: "bilingual",
    category: "Troubleshooting",
    categoryHi: "समस्या निवारण",
    title: "Account Troubleshooting",
    titleHi: "अकाउंट समस्या निवारण",
    summary: "Resolve missing verification emails, rate limits, password resets, and login lockouts.",
    summaryHi: "सत्यापन ईमेल न मिलने, रेट लिमिट, पासवर्ड रीसेट और लॉगिन लॉकआउट का समाधान।",
    content:
      "If you cannot sign in or complete a security action, check spam folders for Firebase verification/reset emails, wait out any 60-second cooldown or 15-minute lockout after failed attempts, and confirm you are using the member login page (/login) rather than the Webmaster portal.",
    contentHi: [
      "लॉगिन या सुरक्षा कार्य पूरा न होने पर Spam फ़ोल्डर में ईमेल जांचें, 60 सेकंड का कूलडाउन या लगातार गलत प्रयासों के बाद 15 मिनट का लॉकआउट समाप्त होने दें, और सुनिश्चित करें कि आप Webmaster पोर्टल के बजाय /login पेज पर हैं।",
    ].join(" "),
    steps: [
      "Missing verification email: check Spam/Junk and wait before requesting another email.",
      "Forgot password: use the Forgot Password dialog on /login.",
      "Forgot User ID: use the account recovery option on /login if enabled.",
      "If email-change returns a temporary unavailable message, retry later without repeatedly submitting.",
    ],
    stepsHi: [
      "सत्यापन ईमेल न आए: Spam/Junk फ़ोल्डर देखें और दोबारा अनुरोध से पहले थोड़ा इंतज़ार करें।",
      "पासवर्ड भूल गए: /login पर Forgot Password विकल्प चुनें।",
      "User ID भूल गए: /login पर उपलब्ध रिकवरी विकल्प का उपयोग करें।",
      "यदि ईमेल बदलाव अस्थायी रूप से अनुपलब्ध दिखे, तो बार-बार सबमिट न करें और बाद में प्रयास करें।",
    ],
    troubleshooting: [
      "Account lockouts clear automatically after the cooldown window expires.",
      "Contact the Webmaster via /contact if your issue persists.",
    ],
    troubleshootingHi: [
      "कूलडाउन समय पूरा होते ही लॉकआउट स्वतः हट जाता है।",
      "समस्या बनी रहे तो /contact पेज से Webmaster से संपर्क करें।",
    ],
    relatedIds: ["default-help-010", "default-help-012"],
    sortOrder: 16,
    enabled: true,
    status: "draft",
    icon: "LifeBuoy",
  },

  // ─── C. Webmaster Only (8 articles) ────────────────────────────────────────
  {
    id: "default-help-017",
    seedKey: "default_help_017",
    seedVersion: DEFAULT_HELP_SEED_VERSION,
    audience: "webmaster",
    language: "bilingual",
    category: "Webmaster Operations",
    categoryHi: "वेबमास्टर संचालन",
    title: "Webmaster Dashboard Overview",
    titleHi: "Webmaster डैशबोर्ड अवलोकन",
    summary: "Navigate the protected Webmaster console, counters, and list freshness controls.",
    summaryHi: "सुरक्षित Webmaster कंसोल, काउंटर्स और फ्रेशनेस कंट्रोल का उपयोग।",
    content:
      "Sign in exclusively via /webmaster/login. The protected console (/webmaster) provides Overview metrics, Groups (/webmaster/groups), Users (/webmaster/users), Categories/Taxonomy (/webmaster/categories), Locations & City Requests (/webmaster/locations), Reports (/webmaster/reports), Contacts & Complaints (/webmaster/contacts), Notifications, and Settings (/webmaster/settings). Every admin API endpoint enforces server-side Webmaster authorization.",
    contentHi:
      "केवल /webmaster/login से साइन इन करें। सुरक्षित कंसोल (/webmaster) में Overview, Groups, Users, Categories, Locations & City Requests, Reports, Contacts & Complaints, Notifications और Settings उपलब्ध हैं। हर एडमिन API सर्वर-साइड Webmaster अनुमति जांचती है।",
    steps: [
      "Sign in via /webmaster/login with an authorized Webmaster account.",
      "Check Overview metrics and pending queues for groups, reports, and contacts.",
      "Use the Last updated / Refresh bar on list pages after moderation changes.",
      "Log out after completing work on shared devices.",
    ],
    stepsHi: [
      "अधिकृत Webmaster अकाउंट से /webmaster/login पर लॉगिन करें।",
      "Overview में पेंडिंग ग्रुप, रिपोर्ट और संपर्क कतार जांचें।",
      "बदलाव के बाद सूची पेजों पर Last updated / Refresh बार का उपयोग करें।",
      "साझा डिवाइस पर काम पूरा होने के बाद लॉगआउट करें।",
    ],
    troubleshooting: [
      "Regular member accounts are blocked from /webmaster and receive 403 on admin APIs.",
      "If stale version banner appears after deploy, refresh the browser tab.",
    ],
    troubleshootingHi: [
      "सामान्य सदस्य अकाउंट /webmaster और एडमिन API से अवरुद्ध (403) रहते हैं।",
      "नए डिप्लॉय का बैनर दिखने पर ब्राउज़र टैब रीफ़्रेश करें।",
    ],
    relatedIds: ["default-help-018", "default-help-020", "default-help-024"],
    sortOrder: 17,
    enabled: true,
    status: "draft",
    icon: "LayoutDashboard",
  },
  {
    id: "default-help-018",
    seedKey: "default_help_018",
    seedVersion: DEFAULT_HELP_SEED_VERSION,
    audience: "webmaster",
    language: "bilingual",
    category: "Webmaster Operations",
    categoryHi: "वेबमास्टर संचालन",
    title: "Groups Management & Bulk Operations",
    titleHi: "ग्रुप प्रबंधन और बल्क ऑपरेशंस",
    summary: "Manage individual groups, inspect live submitter details, import CSV batches, and run bulk actions.",
    summaryHi: "व्यक्तिगत ग्रुप, लाइव सबमिटर विवरण, CSV बल्क इम्पोर्ट और बल्क एक्शन प्रबंधित करें।",
    content:
      "Inside /webmaster/groups, open the Overview modal to inspect live submitter metadata (via person-resolver, displaying 'Deleted user' with deletion reason if deleted), copy UID/Join URL, and view tags/rules/reports. Bulk tools include CSV/paste Bulk Import Wizard (header-only template, chunked 25 rows, pending status with no fabricated owner), Bulk Edit (allowlisted diff preview, max 100 IDs), PII-free formula-safe CSV Export, and Import History with dry-run rollback.",
    contentHi:
      "/webmaster/groups में Overview मॉडल से लाइव सबमिटर जानकारी, कॉपी बटन (UID/Join URL), नियम और रिपोर्ट संख्या देखें। बल्क टूल्स में CSV/पेस्ट इम्पोर्ट विज़ार्ड (हेडर-ओनली टेम्पलेट, 25 रो चंक, बिना नकली ओनर के Pending स्थिति), Bulk Edit (अधिकतम 100 ID), सुरक्षित CSV एक्सपोर्ट और dry-run रोलबैक शामिल हैं।",
    steps: [
      "Open /webmaster/groups and filter by status or Imported batch.",
      "Use the Overview modal to verify live submitter details and invite link before approving.",
      "Launch Bulk Import Wizard to validate and upload CSV/TSV batches as Pending.",
      "Use Import History for kill-switch, daily write budget, and dry-run rollback checks.",
    ],
    stepsHi: [
      "/webmaster/groups खोलकर स्टेटस या Imported बैच से फ़िल्टर करें।",
      "स्वीकृति से पहले Overview मॉडल में लाइव सबमिटर और लिंक जांचें।",
      "Pending बैच अपलोड करने के लिए Bulk Import Wizard उपयोग करें।",
      "किल-स्विच, दैनिक बजट और dry-run रोलबैक के लिए Import History देखें।",
    ],
    troubleshooting: [
      "Rollback refuses to delete approved, edited, or reported groups.",
      "Daily write budget defaults help protect the shared Firebase Spark 20,000 writes/day limit.",
    ],
    troubleshootingHi: [
      "रोलबैक स्वीकृत, संपादित या रिपोर्ट किए गए ग्रुप को कभी नहीं हटाता।",
      "दैनिक राइट बजट Firebase Spark 20,000 राइट्स/दिन सीमा की सुरक्षा करता है।",
    ],
    relatedIds: ["default-help-019", "default-help-024"],
    sortOrder: 18,
    enabled: true,
    status: "draft",
    icon: "Layers",
  },
  {
    id: "default-help-019",
    seedKey: "default_help_019",
    seedVersion: DEFAULT_HELP_SEED_VERSION,
    audience: "webmaster",
    language: "bilingual",
    category: "Webmaster Operations",
    categoryHi: "वेबमास्टर संचालन",
    title: "Community Moderation & Reports",
    titleHi: "कम्युनिटी मॉडरेशन और रिपोर्ट्स",
    summary: "Review pending communities, process broken-link/abuse reports, and manage complaints.",
    summaryHi: "पेंडिंग ग्रुप, टूटे लिंक/दुरुपयोग रिपोर्ट और शिकायतों की समीक्षा प्रक्रिया।",
    content:
      "Review pending groups in /webmaster/groups (Approve, Reject, Hide, Unhide, Suspend, or Delete). Handle visitor/member reports in /webmaster/reports and general inquiries or serious complaints in /webmaster/contacts. Moderation updates recalculate directory counters and invalidate relevant caches.",
    contentHi:
      "/webmaster/groups में पेंडिंग ग्रुप की समीक्षा (Approve, Reject, Hide, Unhide, Suspend, Delete) करें। /webmaster/reports में लिंक/दुरुपयोग रिपोर्ट और /webmaster/contacts में संदेश एवं शिकायतें संभालें। हर बदलाव के बाद काउंटर्स और कैश अपडेट होते हैं।",
    steps: [
      "Check pending items in /webmaster/groups and verify invite link format and rules.",
      "Review open reports in /webmaster/reports and take action on invalid or unsafe groups.",
      "Review /webmaster/contacts and /webmaster/locations City Requests.",
      "Confirm audit entries appear in Audit Logs after sensitive actions.",
    ],
    stepsHi: [
      "/webmaster/groups में पेंडिंग आइटम, लिंक फ़ॉर्मैट और नियम जांचें।",
      "/webmaster/reports में खुली रिपोर्ट देखकर उचित कार्रवाई करें।",
      "/webmaster/contacts और /webmaster/locations में सिटी अनुरोध देखें।",
      "महत्वपूर्ण कार्रवाइयों के बाद Audit Logs में रिकॉर्ड जांचें।",
    ],
    troubleshooting: [
      "If a group receives repeated broken-link reports, hide or suspend it until verified.",
      "Bulk approve does not send spammy automated owner emails for imported ownerless groups.",
    ],
    troubleshootingHi: [
      "बार-बार टूटे लिंक की रिपोर्ट आने पर जांच होने तक ग्रुप को Hide या Suspend करें।",
      "बल्क अप्रूव से बिना ओनर वाले इम्पोर्टेड ग्रुप पर अनावश्यक ईमेल नहीं जाते।",
    ],
    relatedIds: ["default-help-018", "default-help-024"],
    sortOrder: 19,
    enabled: true,
    status: "draft",
    icon: "ShieldCheck",
  },
  {
    id: "default-help-020",
    seedKey: "default_help_020",
    seedVersion: DEFAULT_HELP_SEED_VERSION,
    audience: "webmaster",
    language: "bilingual",
    category: "Webmaster Settings",
    categoryHi: "वेबमास्टर सेटिंग्स",
    title: "Webmaster Settings & Global Controls",
    titleHi: "Webmaster सेटिंग्स और ग्लोबल कंट्रोल",
    summary: "Configure General branding, Official Channels, submission mode, Cloudinary pause, and Email providers.",
    summaryHi: "General ब्रांडिंग, Official Channels, सबमिशन मोड, Cloudinary पॉज़ और ईमेल प्रोवाइडर सेटिंग्स।",
    content:
      "Use /webmaster/settings to manage site settings (canonical 99-key contract in DEFAULT_SITE_SETTINGS): General & Branding, Homepage copy, Contact & Official Channels (master switch + per-channel switches + strict https validator), System & Submissions (Selected vs Effective mode + Turnstile check panel), Cloudinary settings (including uploadsPaused kill switch), and Email & Quotas (Resend/Mailjet/Off, provider_blocked health banner, Email self-check table).",
    contentHi:
      "/webmaster/settings से सभी ग्लोबल सेटिंग्स प्रबंधित करें (DEFAULT_SITE_SETTINGS में 99 कीज़): General & Branding, Homepage, Contact & Official Channels (मास्टर और प्रति-चैनल स्विच), System & Submissions (Selected बनाम Effective मोड व Turnstile चेक पैनल), Cloudinary (uploadsPaused स्विच), और Email & Quotas (provider_blocked बैनर व सेल्फ़-चेक टेबल)।",
    steps: [
      "Review any non-blocking Content check warnings in General or SEO before saving.",
      "In Submissions, confirm Selected vs Effective mode and check Turnstile readiness.",
      "In Email & Quotas, inspect provider health and run a test email to your own inbox.",
      "Click Save Global Settings and verify changes persist on refresh.",
    ],
    stepsHi: [
      "सहेजने से पहले General या SEO में Content check सुझाव जांचें।",
      "Submissions में Selected बनाम Effective मोड और Turnstile स्थिति देखें।",
      "Email & Quotas में प्रोवाइडर हेल्थ देखकर अपने इनबॉक्स में टेस्ट ईमेल भेजें।",
      "Save Global Settings पर क्लिक करें और रीफ़्रेश के बाद पुष्टि करें।",
    ],
    troubleshooting: [
      "Switching email provider opens a confirmation dialog and logs EMAIL_PROVIDER_CHANGED.",
      "Public visitor submission fails closed to Sign-in required whenever Turnstile keys are missing.",
    ],
    troubleshootingHi: [
      "ईमेल प्रोवाइडर बदलने पर कन्फ़र्मेशन मॉडल खुलता है और EMAIL_PROVIDER_CHANGED लॉग होता है।",
      "Turnstile कीज़ न होने पर पब्लिक सबमिशन सुरक्षित रूप से Sign-in required पर चला जाता है।",
    ],
    relatedIds: ["default-help-023", "default-help-024"],
    sortOrder: 20,
    enabled: true,
    status: "draft",
    icon: "Settings",
  },
  {
    id: "default-help-021",
    seedKey: "default_help_021",
    seedVersion: DEFAULT_HELP_SEED_VERSION,
    audience: "webmaster",
    language: "bilingual",
    category: "Content & Knowledgebase",
    categoryHi: "सामग्री और सहायता केंद्र",
    title: "FAQ Management & Restore Missing Defaults",
    titleHi: "FAQ प्रबंधन और डिफ़ॉल्ट रीस्टोर",
    summary: "Manage the 25 default Hindi FAQs, bulk Publish/Disable actions, and explicit restore of missing defaults.",
    summaryHi: "25 डिफ़ॉल्ट हिंदी FAQs, बल्क Publish/Disable और हटाए गए डिफ़ॉल्ट को मैन्युअल रूप से रीस्टोर करने की प्रक्रिया।",
    content:
      "Opening Settings & SEO > FAQ Management never automatically recreates deleted default FAQs. An authorized Webmaster can click Restore Missing Defaults and confirm to run create-if-absent restore against all 25 stable default FAQ IDs. Missing defaults are recreated as Draft + Enabled with an audit log entry (FAQ Default Restored). Existing edited FAQs and custom FAQs are never overwritten. Only Published + Enabled FAQs appear on /faq, /, JSON-LD, and edge SSR.",
    contentHi:
      "Settings & SEO > FAQ Management खोलने पर हटाए गए डिफ़ॉल्ट FAQ अपने आप दोबारा नहीं बनते। अधिकृत Webmaster Restore Missing Defaults बटन पर क्लिक और पुष्टि करके सभी 25 स्थिर डिफ़ॉल्ट FAQ IDs में से केवल लापता आइटम को Draft + Enabled रूप में रीस्टोर कर सकते हैं और यह audit_logs में दर्ज होता है। संपादित और कस्टम FAQ सुरक्षित रहते हैं। केवल Published + Enabled FAQ ही सार्वजनिक रूप से दिखते हैं।",
    steps: [
      "Open Settings & SEO > FAQ Management to view existing FAQs and whether any of the 25 default Hindi FAQs are missing.",
      "Review wording before publishing; drafts remain hidden from visitors.",
      "Use checkboxes with Publish selected / Disable selected for batch updates.",
      "Click Restore Missing Defaults and confirm only when you want deleted default FAQs recreated as Draft + Enabled.",
    ],
    stepsHi: [
      "मौजूदा FAQ और लापता डिफ़ॉल्ट संख्या देखने के लिए Settings & SEO > FAQ Management खोलें।",
      "प्रकाशित करने से पहले भाषा और जानकारी जांचें; ड्राफ़्ट विज़िटर को नहीं दिखते।",
      "एक साथ बदलाव के लिए चेकबॉक्स और Publish selected / Disable selected का उपयोग करें।",
      "हटाए गए डिफ़ॉल्ट FAQ को Draft + Enabled रूप में वापस लाने के लिए केवल ज़रूरत पड़ने पर Restore Missing Defaults चुनकर पुष्टि करें।",
    ],
    troubleshooting: [
      "To hide a default FAQ from visitors without deleting it, toggle it to Disabled or Draft.",
      "Deleted default FAQs stay deleted across reloads until a Webmaster explicitly clicks Restore Missing Defaults.",
    ],
    troubleshootingHi: [
      "डिफ़ॉल्ट FAQ को बिना डिलीट किए छिपाने के लिए Disabled या Draft करें।",
      "डिलीट किया गया डिफ़ॉल्ट FAQ रीलोड करने पर वापस नहीं आता; इसे केवल Webmaster Restore Missing Defaults से रीस्टोर कर सकते हैं।",
    ],
    relatedIds: ["default-help-022"],
    sortOrder: 21,
    enabled: true,
    status: "draft",
    icon: "HelpCircle",
  },
  {
    id: "default-help-022",
    seedKey: "default_help_022",
    seedVersion: DEFAULT_HELP_SEED_VERSION,
    audience: "webmaster",
    language: "bilingual",
    category: "Content & Knowledgebase",
    categoryHi: "सामग्री और सहायता केंद्र",
    title: "Help Articles Management & Future Feature Docs",
    titleHi: "Help Articles प्रबंधन और नए फ़ीचर दस्तावेज़",
    summary: "Control Enable/Disable, Draft/Published, audience permissions, manual restore, and outdated doc flags.",
    summaryHi: "Enable/Disable, Draft/Published, दर्शक अनुमति (Audience), मैन्युअल रीस्टोर और Outdated फ़्लैग नियंत्रित करें।",
    content:
      "Opening Settings & SEO > Help Center Article Management never auto-recreates deleted default articles. A Webmaster can explicitly click Restore Missing Defaults and confirm to check all 24 default stable IDs (default-help-001 to default-help-024) and recreate only missing defaults as Draft + Enabled using atomic create-if-absent without overwriting edits or re-enabling Disabled articles. Each article supports Audience (Public Visitor, Registered Member, Webmaster Only), Language (English/Hindi/Bilingual), troubleshooting notes, related article IDs, and an Outdated Documentation flag for future feature changes. Note: automatic code-change detection is not enabled; Webmasters manually flag or prepare new Draft articles when features change.",
    contentHi:
      "Settings & SEO > Help Center Article Management खोलने पर हटाए गए डिफ़ॉल्ट लेख अपने आप दोबारा नहीं बनते। Webmaster Restore Missing Defaults बटन पर क्लिक और पुष्टि करके सभी 24 डिफ़ॉल्ट IDs (default-help-001 से 024) में से केवल लापता डिफ़ॉल्ट को Draft + Enabled रूप में रीस्टोर कर सकते हैं। पहले से संपादित या Disabled लेख कभी नहीं बदलते। हर लेख में Audience (Public/Member/Webmaster), Language, Troubleshooting, Related IDs और Outdated फ़्लैग उपलब्ध है। नए फ़ीचर आने पर Draft लेख तैयार करके समीक्षा के बाद प्रकाशित करें।",
    steps: [
      "Use Enable/Disable toggle to hide or show an article without deleting it (Disabled stays Disabled across reloads).",
      "Use Draft/Published to control review state; restored defaults never auto-publish.",
      "Select the proper Audience: Public Visitor, Registered Member, or Webmaster Only.",
      "When an app feature changes, tick 'Flag as Outdated', add a note, and prepare a Draft update for review.",
    ],
    stepsHi: [
      "लेख हटाए बिना छिपाने के लिए Enable/Disable उपयोग करें (Disabled लेख रीफ़्रेश के बाद भी Disabled रहता है)।",
      "समीक्षा के लिए Draft/Published चुनें; रीस्टोर हुए डिफ़ॉल्ट कभी स्वतः Published नहीं होते।",
      "सही Audience चुनें: Public Visitor, Registered Member, या Webmaster Only।",
      "फ़ीचर बदलने पर 'Flag as Outdated' चुनें और समीक्षा के लिए नया Draft अपडेट तैयार करें।",
    ],
    troubleshooting: [
      "Webmaster-only articles are filtered strictly on the backend API and never returned to public or member callers.",
      "Audit logs track Created, Edited, Enabled/Disabled, Published/Draft, Deleted, and Restored events.",
    ],
    troubleshootingHi: [
      "Webmaster-only लेख सर्वर API स्तर पर सुरक्षित रहते हैं और विज़िटर/सदस्य को कभी नहीं भेजे जाते।",
      "Audit Logs में Created, Edited, Enabled/Disabled, Published/Draft, Deleted और Restored सभी इवेंट दर्ज होते हैं।",
    ],
    relatedIds: ["default-help-021", "default-help-024"],
    sortOrder: 22,
    enabled: true,
    status: "draft",
    icon: "BookOpen",
  },
  {
    id: "default-help-023",
    seedKey: "default_help_023",
    seedVersion: DEFAULT_HELP_SEED_VERSION,
    audience: "webmaster",
    language: "bilingual",
    category: "SEO & Verification",
    categoryHi: "SEO और सत्यापन",
    title: "SEO, Verification & Turnstile Readiness",
    titleHi: "SEO, सत्यापन और Turnstile रेडीनेस",
    summary: "Check google-site-verification readiness, Turnstile Widget/Secret checks, robots.txt, and sitemap.xml.",
    summaryHi: "Google सत्यापन, Turnstile Widget/Secret चेक, robots.txt और sitemap.xml की जांच करें।",
    content:
      "Inside Settings & SEO > SEO & Metadata, check masked googleSiteVerification status and edge emission source (settings, env, or none). In Settings & SEO > System Toggles > Turnstile check, confirm all 3 variable names (TURNSTILE_SITE_KEY, VITE_TURNSTILE_SITE_KEY, TURNSTILE_SECRET_KEY), run Widget test (discards token), run Secret check (POST /api/admin/turnstile/check-secret), and inspect 24h sanitized outcome counts. Dynamic /robots.txt, /sitemap.xml, and /llms.txt remain decoupled from client Firebase failures.",
    contentHi:
      "Settings & SEO > SEO & Metadata में मास्क किए गए googleSiteVerification टोकन और एमिशन स्रोत की जांच करें। Settings & SEO > System Toggles > Turnstile check में तीनों वेरिएबल नाम (TURNSTILE_SITE_KEY, VITE_TURNSTILE_SITE_KEY, TURNSTILE_SECRET_KEY), Widget test, Secret check और 24 घंटे के परिणाम देखें। /robots.txt, /sitemap.xml और /llms.txt सर्वर स्तर पर स्वतंत्र रूप से काम करते हैं।",
    steps: [
      "After updating VITE_TURNSTILE_SITE_KEY in Cloudflare Pages, trigger a full redeploy.",
      "Run Widget test first, then Secret check inside Settings & SEO > System Toggles.",
      "Verify /google5e0c132c682138aa.html resolves cleanly (308 -> 200 exact single line) after deploy.",
      "Keep metaKeywords empty if unused so no legacy <meta name='keywords'> tag is emitted.",
    ],
    stepsHi: [
      "Cloudflare Pages में VITE_TURNSTILE_SITE_KEY बदलने के बाद पूरा redeploy करें।",
      "Settings & SEO > System Toggles में पहले Widget test, फिर Secret check चलाएँ।",
      "डिप्लॉय के बाद /google5e0c132c682138aa.html के 308 -> 200 रिज़ॉल्व होने की पुष्टि करें।",
      "यदि आवश्यक न हो तो metaKeywords खाली रखें ताकि अनावश्यक टैग न निकले।",
    ],
    troubleshooting: [
      "Secret check returning invalid-input-secret means TURNSTILE_SECRET_KEY does not match the site key.",
      "Secret check is rate-limited to 5 calls/minute/uid and logged as TURNSTILE_SECRET_CHECK.",
    ],
    troubleshootingHi: [
      "invalid-input-secret का अर्थ है कि TURNSTILE_SECRET_KEY साइट की से मेल नहीं खाती।",
      "Secret check प्रति मिनट 5 बार सीमित है और TURNSTILE_SECRET_CHECK के रूप में लॉग होता है।",
    ],
    relatedIds: ["default-help-020", "default-help-024"],
    sortOrder: 23,
    enabled: true,
    status: "draft",
    icon: "Globe",
  },
  {
    id: "default-help-024",
    seedKey: "default_help_024",
    seedVersion: DEFAULT_HELP_SEED_VERSION,
    audience: "webmaster",
    language: "bilingual",
    category: "Security & Operations",
    categoryHi: "सुरक्षा और संचालन",
    title: "Security and Operational Instructions",
    titleHi: "सुरक्षा और संचालन निर्देश",
    summary: "Role enforcement, audit logging, server UTC/IST timestamps, secret hygiene, and firestore.rules parity.",
    summaryHi: "रोल सुरक्षा, ऑडिट लॉग, सर्वर UTC/IST समय, सीक्रेट सुरक्षा और firestore.rules समानता।",
    content:
      "Never place private secrets, service account JSON, or API keys in client code, help articles, or chat. All timestamps in audit logs and CMS records are generated server-side in UTC and displayed in Asia/Kolkata (IST). Server-only collections (mail_state, seedMarkers, groupLinks, blockedLinks, importBatches, authThrottle) stay blocked to client SDKs via default-deny in firestore.rules. Run node scripts/sync-rules.cjs --check before deploying if rules ever change.",
    contentHi:
      "कभी भी निजी सीक्रेट, सर्विस अकाउंट JSON या API की क्लाइंट कोड, हेल्प लेखों या चैट में न रखें। ऑडिट लॉग और CMS रिकॉर्ड के सभी टाइमस्टैम्प सर्वर पर UTC में बनते हैं और Asia/Kolkata (IST) में दिखते हैं। सर्वर-ओनली कलेक्शन default-deny नियमों द्वारा सुरक्षित हैं।",
    steps: [
      "Review Audit Logs regularly for sensitive changes (settings, provider switches, FAQ/Help changes).",
      "Keep all secrets exclusively in Cloudflare Pages Encrypted Environment Variables.",
      "Verify firestore.rules byte-parity with node scripts/sync-rules.cjs --check before any deploy.",
      "Test changes locally with mocked suites before rolling out to production.",
    ],
    stepsHi: [
      "संवेदनशील बदलावों के लिए नियमित रूप से Audit Logs की समीक्षा करें।",
      "सभी सीक्रेट केवल Cloudflare Pages Encrypted Environment Variables में रखें।",
      "डिप्लॉय से पहले node scripts/sync-rules.cjs --check चलाकर नियमों की समानता जांचें।",
      "प्रोडक्शन से पहले सभी बदलाव स्थानीय मॉक टेस्ट सूट से जांचें।",
    ],
    troubleshooting: [
      "If email provider shows provider_blocked (401/403), optional emails skip safely while essential auth-change routes return friendly 503.",
      "Firebase Auth native verification and password-reset emails operate independently of custom relay providers.",
    ],
    troubleshootingHi: [
      "यदि ईमेल प्रोवाइडर provider_blocked (401/403) दिखाता है, तो वैकल्पिक ईमेल सुरक्षित रूप से स्किप होते हैं और आवश्यक रूट 503 लौटाते हैं।",
      "Firebase Auth के सत्यापन और पासवर्ड रीसेट ईमेल कस्टम रिले प्रोवाइडर से स्वतंत्र रहते हैं।",
    ],
    relatedIds: ["default-help-017", "default-help-020", "default-help-022"],
    sortOrder: 24,
    enabled: true,
    status: "draft",
    icon: "Lock",
  },
];
