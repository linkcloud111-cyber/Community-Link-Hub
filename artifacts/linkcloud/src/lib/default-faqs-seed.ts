/**
 * Single source of truth for the 25 default bilingual (English + Hindi) FAQs.
 * All entries start as Draft + Enabled so the Webmaster reviews and publishes selected items.
 *
 * Backward-compatibility:
 * - Legacy `question`, `answer`, `category` remain populated in Hindi (matching existing v1 records).
 * - Additive `questionEn`, `answerEn`, `categoryEn`, `questionHi`, `answerHi`, `categoryHi`
 *   provide complete English and Hindi translations.
 *
 * Accuracy guardrails:
 * - Never includes unverifiable claims ("guarantee", "100%", "instant", "verified owner", fixed review SLA).
 * - Never promises features that depend on optional Webmaster toggles without stating they apply when enabled.
 */

export const DEFAULT_FAQ_SEED_VERSION = 1 as const;
export const DEFAULT_FAQ_BILINGUAL_REVISION = 2 as const;
export const DEFAULT_FAQ_SEED_MARKER_PATH = "seedMarkers/default_faqs_v1" as const;

export interface DefaultFaqSeedItem {
  id: string;
  seedKey: string;
  seedVersion: number;
  question: string;
  answer: string;
  category: string;
  questionEn: string;
  answerEn: string;
  categoryEn: string;
  questionHi: string;
  answerHi: string;
  categoryHi: string;
  sortOrder: number;
  enabled: true;
  status: "draft";
}

function makeSeedFaq(item: {
  id: string;
  seedKey: string;
  sortOrder: number;
  category: string;
  categoryEn: string;
  categoryHi: string;
  questionEn: string;
  answerEn: string;
  questionHi: string;
  answerHi: string;
}): DefaultFaqSeedItem {
  return {
    id: item.id,
    seedKey: item.seedKey,
    seedVersion: DEFAULT_FAQ_SEED_VERSION,
    question: item.questionHi,
    answer: item.answerHi,
    category: item.category,
    questionEn: item.questionEn,
    answerEn: item.answerEn,
    categoryEn: item.categoryEn,
    questionHi: item.questionHi,
    answerHi: item.answerHi,
    categoryHi: item.categoryHi,
    sortOrder: item.sortOrder,
    enabled: true,
    status: "draft",
  };
}

export const DEFAULT_HINDI_FAQS: DefaultFaqSeedItem[] = [
  makeSeedFaq({
    id: "default-faq-001",
    seedKey: "default_faq_001",
    sortOrder: 1,
    category: "सामान्य (General)",
    categoryEn: "General",
    categoryHi: "सामान्य",
    questionEn: "What is LinkCloud?",
    answerEn:
      "LinkCloud is a public community directory where you can discover approved group and channel invite links across platforms such as WhatsApp, Telegram, Discord, and others, and submit your own community for review. Browse published listings from the homepage (/) or the directory (/groups).",
    questionHi: "LinkCloud क्या है?",
    answerHi:
      "LinkCloud एक कम्युनिटी डायरेक्टरी है जहाँ आप अलग-अलग प्लेटफॉर्म के सार्वजनिक ग्रुप और चैनल (जैसे WhatsApp, Telegram, Discord आदि) खोज सकते हैं और अपनी कम्युनिटी जोड़ने के लिए सबमिट कर सकते हैं। आप होमपेज (/) या डायरेक्टरी (/groups) से सभी स्वीकृत ग्रुप देख सकते हैं।",
  }),
  makeSeedFaq({
    id: "default-faq-002",
    seedKey: "default_faq_002",
    sortOrder: 2,
    category: "सामान्य (General)",
    categoryEn: "General",
    categoryHi: "सामान्य",
    questionEn: "How do I use LinkCloud?",
    answerEn:
      "Open the directory (/groups) and use search or filters to find a community that matches your interests. Open a community page to read its description and rules, then select the Join button to visit the original invite link on that platform.",
    questionHi: "LinkCloud का उपयोग कैसे करें?",
    answerHi:
      "आप डायरेक्टरी (/groups) खोलकर खोज (Search) या फ़िल्टर की मदद से अपनी रुचि का ग्रुप चुन सकते हैं। किसी ग्रुप पर क्लिक करके उसका विवरण पढ़ें और फिर 'Join' बटन से उस प्लेटफॉर्म के मूल इनवाइट लिंक पर जाएँ।",
  }),
  makeSeedFaq({
    id: "default-faq-003",
    seedKey: "default_faq_003",
    sortOrder: 3,
    category: "सामान्य (General)",
    categoryEn: "General",
    categoryHi: "सामान्य",
    questionEn: "Is browsing communities on LinkCloud free?",
    answerEn:
      "Yes. Browsing, filtering, and submitting public community links on LinkCloud are free. Any rules or membership terms inside an external group are set independently by that group's own administrators.",
    questionHi: "क्या LinkCloud पर ग्रुप खोजना मुफ्त है?",
    answerHi:
      "हाँ, LinkCloud पर सार्वजनिक ग्रुप खोजना, फ़िल्टर करना और कम्युनिटी लिंक सबमिट करना मुफ्त है। किसी भी बाहरी ग्रुप की अपनी सदस्यता या शुल्क नीति उसके अपने एडमिन तय करते हैं।",
  }),
  makeSeedFaq({
    id: "default-faq-004",
    seedKey: "default_faq_004",
    sortOrder: 4,
    category: "खोज और फ़िल्टर (Discovery)",
    categoryEn: "Discovery",
    categoryHi: "खोज और फ़िल्टर",
    questionEn: "How can I search for a community?",
    answerEn:
      "Enter a community name, topic, or city in the search box on the homepage (/) or directory (/groups). You can narrow results further using tags, language, and location filters.",
    questionHi: "ग्रुप या कम्युनिटी कैसे खोजें?",
    answerHi:
      "होमपेज (/) या डायरेक्टरी (/groups) पर मौजूद Search बॉक्स में ग्रुप का नाम, विषय या शहर लिखें। आप टैग, भाषा और लोकेशन फ़िल्टर लगाकर परिणामों को और सटीक बना सकते हैं।",
  }),
  makeSeedFaq({
    id: "default-faq-005",
    seedKey: "default_faq_005",
    sortOrder: 5,
    category: "खोज और फ़िल्टर (Discovery)",
    categoryEn: "Discovery",
    categoryHi: "खोज और फ़िल्टर",
    questionEn: "Which platforms are available on LinkCloud?",
    answerEn:
      "The directory (/groups) displays communities for the platforms kept active by the Webmaster, such as WhatsApp, Telegram, Discord, and other supported platforms. Use the Platform filter to browse by platform.",
    questionHi: "LinkCloud पर कौन-कौन से प्लेटफॉर्म के ग्रुप मिलते हैं?",
    answerHi:
      "डायरेक्टरी (/groups) में वे प्लेटफॉर्म दिखते हैं जिन्हें Webmaster ने सक्रिय रखा है, जैसे WhatsApp, Telegram, Discord और अन्य समर्थित कम्युनिटी प्लेटफॉर्म। आप Platform फ़िल्टर से इन्हें अलग-अलग देख सकते हैं।",
  }),
  makeSeedFaq({
    id: "default-faq-006",
    seedKey: "default_faq_006",
    sortOrder: 6,
    category: "खोज और फ़िल्टर (Discovery)",
    categoryEn: "Discovery",
    categoryHi: "खोज और फ़िल्टर",
    questionEn: "How do I filter communities by Category, State, District, and City?",
    answerEn:
      "Open the Filters panel on the directory (/groups) page. Choose a Category and apply State, District, and City filters to find local communities.",
    questionHi: "Category, State, District और City से ग्रुप कैसे फ़िल्टर करें?",
    answerHi:
      "डायरेक्टरी (/groups) पेज पर Filters विकल्प खोलें। वहाँ से अपनी पसंदीदा Category चुनें और स्थानीय ग्रुप देखने के लिए State, District और City फ़िल्टर लागू करें।",
  }),
  makeSeedFaq({
    id: "default-faq-007",
    seedKey: "default_faq_007",
    sortOrder: 7,
    category: "खोज और फ़िल्टर (Discovery)",
    categoryEn: "Discovery",
    categoryHi: "खोज और फ़िल्टर",
    questionEn: "How do I join a community?",
    answerEn:
      "Open any community detail page and click the Join button. This opens the original invite link on the corresponding platform (such as WhatsApp or Telegram).",
    questionHi: "ग्रुप में कैसे शामिल (Join) हों?",
    answerHi:
      "किसी भी ग्रुप का विवरण पेज खोलें और 'Join' बटन पर क्लिक करें। यह आपको सीधे संबंधित प्लेटफॉर्म (जैसे WhatsApp या Telegram) के इनवाइट लिंक पर ले जाएगा।",
  }),
  makeSeedFaq({
    id: "default-faq-008",
    seedKey: "default_faq_008",
    sortOrder: 8,
    category: "खोज और फ़िल्टर (Discovery)",
    categoryEn: "Discovery",
    categoryHi: "खोज और फ़िल्टर",
    questionEn: "What should I do if a community invite link does not work?",
    answerEn:
      "Community admins sometimes reset invite links or a group may reach capacity. Please use the Report button on that community's page to flag the broken link so the review team can inspect it.",
    questionHi: "अगर किसी ग्रुप का इनवाइट लिंक काम नहीं कर रहा हो तो क्या करें?",
    answerHi:
      "कई बार ग्रुप एडमिन इनवाइट लिंक रीसेट कर देते हैं या ग्रुप भर जाता है। कृपया उस ग्रुप के पेज पर मौजूद 'Report' बटन का उपयोग करके टूटे लिंक की सूचना दें ताकि समीक्षा टीम उसकी जाँच कर सके।",
  }),
  makeSeedFaq({
    id: "default-faq-009",
    seedKey: "default_faq_009",
    sortOrder: 9,
    category: "अकाउंट (Account)",
    categoryEn: "Account",
    categoryHi: "अकाउंट",
    questionEn: "How do I save or favorite a community?",
    answerEn:
      "After signing in to your account, click the Save or Favorite icon on any community card or detail page. Saved communities appear on your Favorites (/favorites) page.",
    questionHi: "किसी ग्रुप को Favorite/Save कैसे करें?",
    answerHi:
      "अपने अकाउंट में साइन इन करने के बाद आप किसी भी ग्रुप कार्ड या विवरण पेज पर 'Save' / 'Favorite' आइकन दबाकर उसे सहेज सकते हैं। सभी सहेजे गए ग्रुप आपके Favorites (/favorites) पेज पर दिखते हैं।",
  }),
  makeSeedFaq({
    id: "default-faq-010",
    seedKey: "default_faq_010",
    sortOrder: 10,
    category: "अकाउंट (Account)",
    categoryEn: "Account",
    categoryHi: "अकाउंट",
    questionEn: "Can I browse communities without creating an account?",
    answerEn:
      "Yes. You do not need an account to browse the public directory (/groups) or view community details. However, saving favorites, tracking submissions, or using certain features may require signing in.",
    questionHi: "क्या बिना अकाउंट बनाए ग्रुप देख सकते हैं?",
    answerHi:
      "हाँ, सार्वजनिक डायरेक्टरी (/groups) देखने और ग्रुप का विवरण पढ़ने के लिए लॉगिन ज़रूरी नहीं है। हालांकि ग्रुप सहेजने (Save), सबमिट किए गए ग्रुप ट्रैक करने या कुछ सुविधाओं के लिए अकाउंट आवश्यक हो सकता है।",
  }),
  makeSeedFaq({
    id: "default-faq-011",
    seedKey: "default_faq_011",
    sortOrder: 11,
    category: "अकाउंट (Account)",
    categoryEn: "Account",
    categoryHi: "अकाउंट",
    questionEn: "How do I create an account and verify my email?",
    answerEn:
      "Visit the Register (/register) page and complete the registration form. After signing up, check your inbox (and Spam/Junk folder) for the verification email and open the link to verify your account.",
    questionHi: "अकाउंट कैसे बनाएँ और ईमेल सत्यापित (Verify) कैसे करें?",
    answerHi:
      "नया अकाउंट बनाने के लिए Register (/register) पेज पर जाएँ और अपनी जानकारी भरें। साइन अप करने के बाद आपको एक सत्यापन ईमेल प्राप्त होगा; अपने ईमेल इनबॉक्स या स्पैम फ़ोल्डर में लिंक खोलकर अकाउंट सत्यापित करें।",
  }),
  makeSeedFaq({
    id: "default-faq-012",
    seedKey: "default_faq_012",
    sortOrder: 12,
    category: "अकाउंट (Account)",
    categoryEn: "Account",
    categoryHi: "अकाउंट",
    questionEn: "Can I sign in with a mobile number or username?",
    answerEn:
      "Depending on which sign-in options are enabled on the Login (/login) page, you can sign in using your email address, username, or a verified mobile number linked to your profile.",
    questionHi: "मोबाइल नंबर या यूज़रनेम से लॉगिन कैसे करें?",
    answerHi:
      "यदि आपने अपने प्रोफ़ाइल में मोबाइल नंबर या यूज़रनेम जोड़ा हुआ है, तो Login (/login) पेज पर उपलब्ध विकल्प चुनकर अपना ईमेल, यूज़रनेम या सत्यापित मोबाइल नंबर दर्ज करके साइन इन कर सकते हैं।",
  }),
  makeSeedFaq({
    id: "default-faq-013",
    seedKey: "default_faq_013",
    sortOrder: 13,
    category: "अकाउंट (Account)",
    categoryEn: "Account",
    categoryHi: "अकाउंट",
    questionEn: "How do I reset a forgotten password?",
    answerEn:
      "Select Forgot Password on the Login (/login) page and enter your registered email address. You will receive a password reset link by email to set a new password.",
    questionHi: "पासवर्ड भूल जाने पर रीसेट कैसे करें?",
    answerHi:
      "Login (/login) पेज पर 'Forgot Password' विकल्प चुनें और अपना पंजीकृत ईमेल दर्ज करें। आपके ईमेल पर पासवर्ड रीसेट लिंक भेजा जाएगा, जिससे आप नया पासवर्ड सेट कर सकते हैं।",
  }),
  makeSeedFaq({
    id: "default-faq-014",
    seedKey: "default_faq_014",
    sortOrder: 14,
    category: "ग्रुप सबमिशन (Submissions)",
    categoryEn: "Submissions",
    categoryHi: "ग्रुप सबमिशन",
    questionEn: "How do I submit my community to LinkCloud?",
    answerEn:
      "Open the Submit (/submit) page and enter your community name, platform, category, description, and a valid invite link. If sign-in is required by current site settings, log in first. Every new submission enters Pending status for review.",
    questionHi: "अपना ग्रुप या कम्युनिटी LinkCloud पर कैसे सबमिट (Submit Group) करें?",
    answerHi:
      "Submit Group (/submit) पेज पर जाएँ और फ़ॉर्म में ग्रुप का नाम, प्लेटफॉर्म, श्रेणी, विवरण और वैध इनवाइट लिंक भरें। यदि Webmaster ने साइन-इन आवश्यक रखा है, तो पहले लॉगिन करना होगा। हर नया सबमिशन समीक्षा के लिए Pending स्थिति में जाता है।",
  }),
  makeSeedFaq({
    id: "default-faq-015",
    seedKey: "default_faq_015",
    sortOrder: 15,
    category: "ग्रुप सबमिशन (Submissions)",
    categoryEn: "Submissions",
    categoryHi: "ग्रुप सबमिशन",
    questionEn: "What details and guidelines are required when submitting a community?",
    answerEn:
      "Provide an accurate community name, clear description, relevant Category, Tags, State/District/City, matching platform, and an active invite link on /submit. Only submit legitimate and respectful communities that follow our Terms (/terms).",
    questionHi: "ग्रुप सबमिट करते समय कौन-सी जानकारी और नियम ज़रूरी हैं?",
    answerHi:
      "सबमिशन फ़ॉर्म (/submit) में सही ग्रुप नाम, स्पष्ट विवरण, उपयुक्त Category, Tags, State/District/City, सही प्लेटफॉर्म और सक्रिय इनवाइट लिंक देना आवश्यक है। कृपया Terms (/terms) के अनुसार केवल वैध और सम्मानजनक कम्युनिटी ही सबमिट करें।",
  }),
  makeSeedFaq({
    id: "default-faq-016",
    seedKey: "default_faq_016",
    sortOrder: 16,
    category: "ग्रुप सबमिशन (Submissions)",
    categoryEn: "Submissions",
    categoryHi: "ग्रुप सबमिशन",
    questionEn: "How long does submission review take?",
    answerEn:
      "There is no fixed review time. Approval timing depends on the current review queue and manual checks on each submission's details and invite link. Signed-in members can check status from their Dashboard (/dashboard) or My Groups (/my-groups).",
    questionHi: "सबमिट किए गए ग्रुप की समीक्षा (Review) में कितना समय लगता है?",
    answerHi:
      "समीक्षा का कोई निश्चित समय निर्धारित नहीं है। यह इस बात पर निर्भर करता है कि कितने सबमिशन कतार (Queue) में हैं और लिंक व विवरण की जाँच में कितना समय लगता है। साइन-इन सदस्य अपने डैशबोर्ड (/dashboard) या My Groups (/my-groups) में स्टेटस देख सकते हैं।",
  }),
  makeSeedFaq({
    id: "default-faq-017",
    seedKey: "default_faq_017",
    sortOrder: 17,
    category: "ग्रुप सबमिशन (Submissions)",
    categoryEn: "Submissions",
    categoryHi: "ग्रुप सबमिशन",
    questionEn: "Why might a submission be rejected?",
    answerEn:
      "A submission may be rejected for incomplete or misleading descriptions, mismatched platform or category, broken or duplicate invite links, spam, or violations of our Terms (/terms).",
    questionHi: "सबमिट किया गया ग्रुप अस्वीकृत (Reject) क्यों हो सकता है?",
    answerHi:
      "अधूरा या भ्रामक विवरण, गलत प्लेटफॉर्म या श्रेणी, टूटा/डुप्लीकेट इनवाइट लिंक, स्पैम, या प्लेटफॉर्म नियमों व Terms (/terms) का उल्लंघन होने पर सबमिशन अस्वीकृत किया जा सकता है।",
  }),
  makeSeedFaq({
    id: "default-faq-018",
    seedKey: "default_faq_018",
    sortOrder: 18,
    category: "ग्रुप सबमिशन (Submissions)",
    categoryEn: "Submissions",
    categoryHi: "ग्रुप सबमिशन",
    questionEn: "How can I check the status of or edit my submitted community?",
    answerEn:
      "Sign in and open My Groups (/my-groups) or Dashboard (/dashboard). You can see whether your submission is Pending, Approved, or Rejected and update its details where editing is available.",
    questionHi: "अपने सबमिट किए गए ग्रुप का स्टेटस कैसे देखें और एडिट कैसे करें?",
    answerHi:
      "लॉगिन करने के बाद My Groups (/my-groups) या Dashboard (/dashboard) खोलें। वहाँ आप देख सकते हैं कि आपका ग्रुप Pending, Approved या Rejected स्थिति में है और उपलब्ध विकल्प से विवरण अपडेट कर सकते हैं।",
  }),
  makeSeedFaq({
    id: "default-faq-019",
    seedKey: "default_faq_019",
    sortOrder: 19,
    category: "सुरक्षा और रिपोर्ट (Safety & Reports)",
    categoryEn: "Safety & Reports",
    categoryHi: "सुरक्षा और रिपोर्ट",
    questionEn: "How do I report spam, abuse, or a broken invite link?",
    answerEn:
      "Open the listing's detail page from the directory (/groups) and select the Report button. Choose the appropriate reason and include a short note so the moderation team can review it.",
    questionHi: "गलत, स्पैम या टूटे हुए लिंक की रिपोर्ट (Report) कैसे करें?",
    answerHi:
      "डायरेक्टरी (/groups) में उस ग्रुप का विवरण पेज खोलें और 'Report' बटन दबाएँ। रिपोर्ट का उचित कारण चुनें और संक्षिप्त जानकारी लिखकर भेज दें ताकि मॉडरेशन टीम उसकी समीक्षा कर सके।",
  }),
  makeSeedFaq({
    id: "default-faq-020",
    seedKey: "default_faq_020",
    sortOrder: 20,
    category: "सुरक्षा और रिपोर्ट (Safety & Reports)",
    categoryEn: "Safety & Reports",
    categoryHi: "सुरक्षा और रिपोर्ट",
    questionEn: "How do I file a complaint or copyright (DMCA) notice?",
    answerEn:
      "Use the Complaint (/complaint) page for formal grievances. For copyright infringement concerns, follow the notice instructions on the DMCA (/dmca) page.",
    questionHi: "शिकायत (Complaint) या कॉपीराइट (DMCA) नोटिस कैसे दर्ज करें?",
    answerHi:
      "गंभीर शिकायत दर्ज करने के लिए Complaint (/complaint) पेज का उपयोग करें। यदि किसी सामग्री से कॉपीराइट उल्लंघन का मुद्दा है, तो DMCA (/dmca) पेज पर दिए गए निर्देशों का पालन करें।",
  }),
  makeSeedFaq({
    id: "default-faq-021",
    seedKey: "default_faq_021",
    sortOrder: 21,
    category: "सुरक्षा और रिपोर्ट (Safety & Reports)",
    categoryEn: "Safety & Reports",
    categoryHi: "सुरक्षा और रिपोर्ट",
    questionEn: "Does LinkCloud ensure the safety of listed communities?",
    answerEn:
      "No. LinkCloud does not control or vouch for the safety, legality, or content shared inside third-party communities. Use caution before joining external groups and avoid sharing sensitive personal details or money with strangers. Read more on our Disclaimer (/disclaimer) page.",
    questionHi: "क्या LinkCloud किसी ग्रुप की सुरक्षा सुनिश्चित करता है?",
    answerHi:
      "नहीं। LinkCloud किसी भी बाहरी ग्रुप की सुरक्षा, वैधता या उसके अंदर साझा की जाने वाली सामग्री की ज़िम्मेदारी नहीं लेता। किसी भी थर्ड-पार्टी कम्युनिटी में शामिल होने से पहले अपनी सावधानी बरतें और अज्ञात लोगों के साथ निजी जानकारी या पैसे साझा न करें। अधिक जानकारी Disclaimer (/disclaimer) पर पढ़ें।",
  }),
  makeSeedFaq({
    id: "default-faq-022",
    seedKey: "default_faq_022",
    sortOrder: 22,
    category: "सुरक्षा और रिपोर्ट (Safety & Reports)",
    categoryEn: "Safety & Reports",
    categoryHi: "सुरक्षा और रिपोर्ट",
    questionEn: "Does LinkCloud verify the identity of community admins or owners?",
    answerEn:
      "No. LinkCloud does not verify the real-world identity of external community admins or owners. Always evaluate claims, links, and offers inside third-party communities independently.",
    questionHi: "क्या LinkCloud ग्रुप एडमिन या ओनर की पहचान की पुष्टि करता है?",
    answerHi:
      "नहीं। LinkCloud किसी ग्रुप के एडमिन या ओनर की वास्तविक पहचान का सत्यापन नहीं करता। किसी भी बाहरी ग्रुप में दिए गए दावों या ऑफ़र पर भरोसा करने से पहले स्वयं जाँच करें।",
  }),
  makeSeedFaq({
    id: "default-faq-023",
    seedKey: "default_faq_023",
    sortOrder: 23,
    category: "गोपनीयता और नीतियां (Privacy & Policies)",
    categoryEn: "Privacy & Policies",
    categoryHi: "गोपनीयता और नीतियाँ",
    questionEn: "How does LinkCloud use and protect my personal information?",
    answerEn:
      "LinkCloud stores only the information needed to operate the directory—such as account profile details, community submissions, and limited security logs used to prevent spam or abuse. We do not sell your personal information. Read full details in our Privacy Policy (/privacy).",
    questionHi: "LinkCloud मेरी व्यक्तिगत जानकारी (Privacy) कैसे उपयोग और सुरक्षित रखता है?",
    answerHi:
      "LinkCloud केवल आवश्यक जानकारी सहेजता है—जैसे अकाउंट बनाने पर आपका नाम/ईमेल/प्रोफ़ाइल, ग्रुप सबमिशन डेटा, और स्पैम या दुरुपयोग रोकने के लिए सीमित सुरक्षा लॉग। हम आपका व्यक्तिगत डेटा बेचते नहीं हैं। पूरा विवरण Privacy Policy (/privacy) पेज पर उपलब्ध है।",
  }),
  makeSeedFaq({
    id: "default-faq-024",
    seedKey: "default_faq_024",
    sortOrder: 24,
    category: "अकाउंट (Account)",
    categoryEn: "Account",
    categoryHi: "अकाउंट",
    questionEn: "How do I change my email or mobile number, or delete my account?",
    answerEn:
      "Sign in and open the profile and security settings in your Dashboard (/dashboard). From there, you can request an email or mobile number change and use the Delete Account option.",
    questionHi: "अपना ईमेल या मोबाइल नंबर कैसे बदलें और अकाउंट कैसे डिलीट करें?",
    answerHi:
      "लॉगिन करने के बाद Dashboard (/dashboard) में प्रोफ़ाइल और सिक्योरिटी सेटिंग्स खोलें। वहाँ से आप ईमेल/मोबाइल बदलाव का अनुरोध कर सकते हैं और अकाउंट हटाने (Delete Account) से जुड़ा विकल्प उपयोग कर सकते हैं।",
  }),
  makeSeedFaq({
    id: "default-faq-025",
    seedKey: "default_faq_025",
    sortOrder: 25,
    category: "सहायता (Support)",
    categoryEn: "Support",
    categoryHi: "सहायता",
    questionEn: "How do I contact the team for other questions or support?",
    answerEn:
      "If your question is not answered here or in the Help Center (/help), send a message through the Contact (/contact) page. For formal complaints, use the Complaint (/complaint) page.",
    questionHi: "किसी अन्य प्रश्न या सहायता के लिए हमसे संपर्क कैसे करें?",
    answerHi:
      "अगर आपका उत्तर यहाँ या Help Center (/help) में नहीं मिला, तो Contact (/contact) पेज के ज़रिए अपना संदेश भेजें। शिकायतों के लिए आप Complaint (/complaint) पेज का भी उपयोग कर सकते हैं।",
  }),
];
