/**
 * Single source of truth for the 25 default Hindi (Devanagari) FAQs.
 * All entries start as Draft + Enabled so the Webmaster reviews and publishes selected items.
 * Never includes unverifiable claims ("guarantee", "100%", "instant", "verified owner", fixed review SLA).
 */

export const DEFAULT_FAQ_SEED_VERSION = 1 as const;
export const DEFAULT_FAQ_SEED_MARKER_PATH = "seedMarkers/default_faqs_v1" as const;

export interface DefaultFaqSeedItem {
  id: string;
  seedKey: string;
  seedVersion: number;
  question: string;
  answer: string;
  category: string;
  sortOrder: number;
  enabled: true;
  status: "draft";
}

export const DEFAULT_HINDI_FAQS: DefaultFaqSeedItem[] = [
  {
    id: "default-faq-001",
    seedKey: "default_faq_001",
    seedVersion: DEFAULT_FAQ_SEED_VERSION,
    question: "LinkCloud क्या है?",
    answer:
      "LinkCloud एक कम्युनिटी डायरेक्टरी है जहाँ आप अलग-अलग प्लेटफॉर्म के सार्वजनिक ग्रुप और चैनल (जैसे WhatsApp, Telegram, Discord आदि) खोज सकते हैं और अपनी कम्युनिटी जोड़ने के लिए सबमिट कर सकते हैं। आप होमपेज (/) या डायरेक्टरी (/groups) से सभी स्वीकृत ग्रुप देख सकते हैं।",
    category: "सामान्य (General)",
    sortOrder: 1,
    enabled: true,
    status: "draft",
  },
  {
    id: "default-faq-002",
    seedKey: "default_faq_002",
    seedVersion: DEFAULT_FAQ_SEED_VERSION,
    question: "LinkCloud का उपयोग कैसे करें?",
    answer:
      "आप डायरेक्टरी (/groups) खोलकर खोज (Search) या फ़िल्टर की मदद से अपनी रुचि का ग्रुप चुन सकते हैं। किसी ग्रुप पर क्लिक करके उसका विवरण पढ़ें और फिर 'Join' बटन से उस प्लेटफॉर्म के मूल इनवाइट लिंक पर जाएँ।",
    category: "सामान्य (General)",
    sortOrder: 2,
    enabled: true,
    status: "draft",
  },
  {
    id: "default-faq-003",
    seedKey: "default_faq_003",
    seedVersion: DEFAULT_FAQ_SEED_VERSION,
    question: "क्या LinkCloud पर ग्रुप खोजना मुफ्त है?",
    answer:
      "हाँ, LinkCloud पर सार्वजनिक ग्रुप खोजना, फ़िल्टर करना और कम्युनिटी लिंक सबमिट करना मुफ्त है। किसी भी बाहरी ग्रुप की अपनी सदस्यता या शुल्क नीति उसके अपने एडमिन तय करते हैं।",
    category: "सामान्य (General)",
    sortOrder: 3,
    enabled: true,
    status: "draft",
  },
  {
    id: "default-faq-004",
    seedKey: "default_faq_004",
    seedVersion: DEFAULT_FAQ_SEED_VERSION,
    question: "ग्रुप या कम्युनिटी कैसे खोजें?",
    answer:
      "होमपेज (/) या डायरेक्टरी (/groups) पर मौजूद Search बॉक्स में ग्रुप का नाम, विषय या शहर लिखें। आप टैग, भाषा और लोकेशन फ़िल्टर लगाकर परिणामों को और सटीक बना सकते हैं।",
    category: "खोज और फ़िल्टर (Discovery)",
    sortOrder: 4,
    enabled: true,
    status: "draft",
  },
  {
    id: "default-faq-005",
    seedKey: "default_faq_005",
    seedVersion: DEFAULT_FAQ_SEED_VERSION,
    question: "LinkCloud पर कौन-कौन से प्लेटफॉर्म के ग्रुप मिलते हैं?",
    answer:
      "डायरेक्टरी (/groups) में वे प्लेटफॉर्म दिखते हैं जिन्हें Webmaster ने सक्रिय रखा है, जैसे WhatsApp, Telegram, Discord और अन्य समर्थित कम्युनिटी प्लेटफॉर्म। आप Platform फ़िल्टर से इन्हें अलग-अलग देख सकते हैं।",
    category: "खोज और फ़िल्टर (Discovery)",
    sortOrder: 5,
    enabled: true,
    status: "draft",
  },
  {
    id: "default-faq-006",
    seedKey: "default_faq_006",
    seedVersion: DEFAULT_FAQ_SEED_VERSION,
    question: "Category, State, District और City से ग्रुप कैसे फ़िल्टर करें?",
    answer:
      "डायरेक्टरी (/groups) पेज पर Filters विकल्प खोलें। वहाँ से अपनी पसंदीदा Category चुनें और स्थानीय ग्रुप देखने के लिए State, District और City फ़िल्टर लागू करें।",
    category: "खोज और फ़िल्टर (Discovery)",
    sortOrder: 6,
    enabled: true,
    status: "draft",
  },
  {
    id: "default-faq-007",
    seedKey: "default_faq_007",
    seedVersion: DEFAULT_FAQ_SEED_VERSION,
    question: "ग्रुप में कैसे शामिल (Join) हों?",
    answer:
      "किसी भी ग्रुप का विवरण पेज खोलें और 'Join' बटन पर क्लिक करें। यह आपको सीधे संबंधित प्लेटफॉर्म (जैसे WhatsApp या Telegram) के इनवाइट लिंक पर ले जाएगा।",
    category: "खोज और फ़िल्टर (Discovery)",
    sortOrder: 7,
    enabled: true,
    status: "draft",
  },
  {
    id: "default-faq-008",
    seedKey: "default_faq_008",
    seedVersion: DEFAULT_FAQ_SEED_VERSION,
    question: "अगर किसी ग्रुप का इनवाइट लिंक काम नहीं कर रहा हो तो क्या करें?",
    answer:
      "कई बार ग्रुप एडमिन इनवाइट लिंक रीसेट कर देते हैं या ग्रुप भर जाता है। कृपया उस ग्रुप के पेज पर मौजूद 'Report' बटन का उपयोग करके टूटे लिंक की सूचना दें ताकि समीक्षा टीम उसकी जाँच कर सके।",
    category: "खोज और फ़िल्टर (Discovery)",
    sortOrder: 8,
    enabled: true,
    status: "draft",
  },
  {
    id: "default-faq-009",
    seedKey: "default_faq_009",
    seedVersion: DEFAULT_FAQ_SEED_VERSION,
    question: "किसी ग्रुप को Favorite/Save कैसे करें?",
    answer:
      "अपने अकाउंट में साइन इन करने के बाद आप किसी भी ग्रुप कार्ड या विवरण पेज पर 'Save' / 'Favorite' आइकन दबाकर उसे सहेज सकते हैं। सभी सहेजे गए ग्रुप आपके Favorites (/favorites) पेज पर दिखते हैं।",
    category: "अकाउंट (Account)",
    sortOrder: 9,
    enabled: true,
    status: "draft",
  },
  {
    id: "default-faq-010",
    seedKey: "default_faq_010",
    seedVersion: DEFAULT_FAQ_SEED_VERSION,
    question: "क्या बिना अकाउंट बनाए ग्रुप देख सकते हैं?",
    answer:
      "हाँ, सार्वजनिक डायरेक्टरी (/groups) देखने और ग्रुप का विवरण पढ़ने के लिए लॉगिन ज़रूरी नहीं है। हालांकि ग्रुप सहेजने (Save), सबमिट किए गए ग्रुप ट्रैक करने या कुछ सुविधाओं के लिए अकाउंट आवश्यक हो सकता है।",
    category: "अकाउंट (Account)",
    sortOrder: 10,
    enabled: true,
    status: "draft",
  },
  {
    id: "default-faq-011",
    seedKey: "default_faq_011",
    seedVersion: DEFAULT_FAQ_SEED_VERSION,
    question: "अकाउंट कैसे बनाएँ और ईमेल सत्यापित (Verify) कैसे करें?",
    answer:
      "नया अकाउंट बनाने के लिए Register (/register) पेज पर जाएँ और अपनी जानकारी भरें। साइन अप करने के बाद आपको एक सत्यापन ईमेल प्राप्त होगा; अपने ईमेल इनबॉक्स या स्पैम फ़ोल्डर में लिंक खोलकर अकाउंट सत्यापित करें।",
    category: "अकाउंट (Account)",
    sortOrder: 11,
    enabled: true,
    status: "draft",
  },
  {
    id: "default-faq-012",
    seedKey: "default_faq_012",
    seedVersion: DEFAULT_FAQ_SEED_VERSION,
    question: "मोबाइल नंबर या यूज़रनेम से लॉगिन कैसे करें?",
    answer:
      "यदि आपने अपने प्रोफ़ाइल में मोबाइल नंबर या यूज़रनेम जोड़ा हुआ है, तो Login (/login) पेज पर उपलब्ध विकल्प चुनकर अपना ईमेल, यूज़रनेम या सत्यापित मोबाइल नंबर दर्ज करके साइन इन कर सकते हैं।",
    category: "अकाउंट (Account)",
    sortOrder: 12,
    enabled: true,
    status: "draft",
  },
  {
    id: "default-faq-013",
    seedKey: "default_faq_013",
    seedVersion: DEFAULT_FAQ_SEED_VERSION,
    question: "पासवर्ड भूल जाने पर रीसेट कैसे करें?",
    answer:
      "Login (/login) पेज पर 'Forgot Password' विकल्प चुनें और अपना पंजीकृत ईमेल दर्ज करें। आपके ईमेल पर पासवर्ड रीसेट लिंक भेजा जाएगा, जिससे आप नया पासवर्ड सेट कर सकते हैं।",
    category: "अकाउंट (Account)",
    sortOrder: 13,
    enabled: true,
    status: "draft",
  },
  {
    id: "default-faq-014",
    seedKey: "default_faq_014",
    seedVersion: DEFAULT_FAQ_SEED_VERSION,
    question: "अपना ग्रुप या कम्युनिटी LinkCloud पर कैसे सबमिट (Submit Group) करें?",
    answer:
      "Submit Group (/submit) पेज पर जाएँ और फ़ॉर्म में ग्रुप का नाम, प्लेटफॉर्म, श्रेणी, विवरण और वैध इनवाइट लिंक भरें। यदि Webmaster ने साइन-इन आवश्यक रखा है, तो पहले लॉगिन करना होगा। हर नया सबमिशन समीक्षा के लिए Pending स्थिति में जाता है।",
    category: "ग्रुप सबमिशन (Submissions)",
    sortOrder: 14,
    enabled: true,
    status: "draft",
  },
  {
    id: "default-faq-015",
    seedKey: "default_faq_015",
    seedVersion: DEFAULT_FAQ_SEED_VERSION,
    question: "ग्रुप सबमिट करते समय कौन-सी जानकारी और नियम ज़रूरी हैं?",
    answer:
      "सबमिशन फ़ॉर्म (/submit) में सही ग्रुप नाम, स्पष्ट विवरण, उपयुक्त Category, Tags, State/District/City, सही प्लेटफॉर्म और सक्रिय इनवाइट लिंक देना आवश्यक है। कृपया Terms (/terms) के अनुसार केवल वैध और सम्मानजनक कम्युनिटी ही सबमिट करें।",
    category: "ग्रुप सबमिशन (Submissions)",
    sortOrder: 15,
    enabled: true,
    status: "draft",
  },
  {
    id: "default-faq-016",
    seedKey: "default_faq_016",
    seedVersion: DEFAULT_FAQ_SEED_VERSION,
    question: "सबमिट किए गए ग्रुप की समीक्षा (Review) में कितना समय लगता है?",
    answer:
      "समीक्षा का कोई निश्चित समय निर्धारित नहीं है। यह इस बात पर निर्भर करता है कि कितने सबमिशन कतार (Queue) में हैं और लिंक व विवरण की जाँच में कितना समय लगता है। साइन-इन सदस्य अपने डैशबोर्ड (/dashboard) या My Groups (/my-groups) में स्टेटस देख सकते हैं।",
    category: "ग्रुप सबमिशन (Submissions)",
    sortOrder: 16,
    enabled: true,
    status: "draft",
  },
  {
    id: "default-faq-017",
    seedKey: "default_faq_017",
    seedVersion: DEFAULT_FAQ_SEED_VERSION,
    question: "सबमिट किया गया ग्रुप अस्वीकृत (Reject) क्यों हो सकता है?",
    answer:
      "अधूरा या भ्रामक विवरण, गलत प्लेटफॉर्म या श्रेणी, टूटा/डुप्लीकेट इनवाइट लिंक, स्पैम, या प्लेटफॉर्म नियमों व Terms (/terms) का उल्लंघन होने पर सबमिशन अस्वीकृत किया जा सकता है।",
    category: "ग्रुप सबमिशन (Submissions)",
    sortOrder: 17,
    enabled: true,
    status: "draft",
  },
  {
    id: "default-faq-018",
    seedKey: "default_faq_018",
    seedVersion: DEFAULT_FAQ_SEED_VERSION,
    question: "अपने सबमिट किए गए ग्रुप का स्टेटस कैसे देखें और एडिट कैसे करें?",
    answer:
      "लॉगिन करने के बाद My Groups (/my-groups) या Dashboard (/dashboard) खोलें। वहाँ आप देख सकते हैं कि आपका ग्रुप Pending, Approved या Rejected स्थिति में है और उपलब्ध विकल्प से विवरण अपडेट कर सकते हैं।",
    category: "ग्रुप सबमिशन (Submissions)",
    sortOrder: 18,
    enabled: true,
    status: "draft",
  },
  {
    id: "default-faq-019",
    seedKey: "default_faq_019",
    seedVersion: DEFAULT_FAQ_SEED_VERSION,
    question: "गलत, स्पैम या टूटे हुए लिंक की रिपोर्ट (Report) कैसे करें?",
    answer:
      "डायरेक्टरी (/groups) में उस ग्रुप का विवरण पेज खोलें और 'Report' बटन दबाएँ। रिपोर्ट का उचित कारण चुनें और संक्षिप्त जानकारी लिखकर भेज दें ताकि मॉडरेशन टीम उसकी समीक्षा कर सके।",
    category: "सुरक्षा और रिपोर्ट (Safety & Reports)",
    sortOrder: 19,
    enabled: true,
    status: "draft",
  },
  {
    id: "default-faq-020",
    seedKey: "default_faq_020",
    seedVersion: DEFAULT_FAQ_SEED_VERSION,
    question: "शिकायत (Complaint) या कॉपीराइट (DMCA) नोटिस कैसे दर्ज करें?",
    answer:
      "गंभीर शिकायत दर्ज करने के लिए Complaint (/complaint) पेज का उपयोग करें। यदि किसी सामग्री से कॉपीराइट उल्लंघन का मुद्दा है, तो DMCA (/dmca) पेज पर दिए गए निर्देशों का पालन करें।",
    category: "सुरक्षा और रिपोर्ट (Safety & Reports)",
    sortOrder: 20,
    enabled: true,
    status: "draft",
  },
  {
    id: "default-faq-021",
    seedKey: "default_faq_021",
    seedVersion: DEFAULT_FAQ_SEED_VERSION,
    question: "क्या LinkCloud किसी ग्रुप की सुरक्षा सुनिश्चित करता है?",
    answer:
      "नहीं। LinkCloud किसी भी बाहरी ग्रुप की सुरक्षा, वैधता या उसके अंदर साझा की जाने वाली सामग्री की ज़िम्मेदारी नहीं लेता। किसी भी थर्ड-पार्टी कम्युनिटी में शामिल होने से पहले अपनी सावधानी बरतें और अज्ञात लोगों के साथ निजी जानकारी या पैसे साझा न करें। अधिक जानकारी Disclaimer (/disclaimer) पर पढ़ें।",
    category: "सुरक्षा और रिपोर्ट (Safety & Reports)",
    sortOrder: 21,
    enabled: true,
    status: "draft",
  },
  {
    id: "default-faq-022",
    seedKey: "default_faq_022",
    seedVersion: DEFAULT_FAQ_SEED_VERSION,
    question: "क्या LinkCloud ग्रुप एडमिन या ओनर की पहचान की पुष्टि करता है?",
    answer:
      "नहीं। LinkCloud किसी ग्रुप के एडमिन या ओनर की वास्तविक पहचान का सत्यापन नहीं करता। किसी भी बाहरी ग्रुप में दिए गए दावों या ऑफ़र पर भरोसा करने से पहले स्वयं जाँच करें।",
    category: "सुरक्षा और रिपोर्ट (Safety & Reports)",
    sortOrder: 22,
    enabled: true,
    status: "draft",
  },
  {
    id: "default-faq-023",
    seedKey: "default_faq_023",
    seedVersion: DEFAULT_FAQ_SEED_VERSION,
    question: "LinkCloud मेरी व्यक्तिगत जानकारी (Privacy) कैसे उपयोग और सुरक्षित रखता है?",
    answer:
      "LinkCloud केवल आवश्यक जानकारी सहेजता है—जैसे अकाउंट बनाने पर आपका नाम/ईमेल/प्रोफ़ाइल, ग्रुप सबमिशन डेटा, और स्पैम या दुरुपयोग रोकने के लिए सीमित सुरक्षा लॉग। हम आपका व्यक्तिगत डेटा बेचते नहीं हैं। पूरा विवरण Privacy Policy (/privacy) पेज पर उपलब्ध है।",
    category: "गोपनीयता और नीतियां (Privacy & Policies)",
    sortOrder: 23,
    enabled: true,
    status: "draft",
  },
  {
    id: "default-faq-024",
    seedKey: "default_faq_024",
    seedVersion: DEFAULT_FAQ_SEED_VERSION,
    question: "अपना ईमेल या मोबाइल नंबर कैसे बदलें और अकाउंट कैसे डिलीट करें?",
    answer:
      "लॉगिन करने के बाद Dashboard (/dashboard) में प्रोफ़ाइल और सिक्योरिटी सेटिंग्स खोलें। वहाँ से आप ईमेल/मोबाइल बदलाव का अनुरोध कर सकते हैं और अकाउंट हटाने (Delete Account) से जुड़ा विकल्प उपयोग कर सकते हैं।",
    category: "अकाउंट (Account)",
    sortOrder: 24,
    enabled: true,
    status: "draft",
  },
  {
    id: "default-faq-025",
    seedKey: "default_faq_025",
    seedVersion: DEFAULT_FAQ_SEED_VERSION,
    question: "किसी अन्य प्रश्न या सहायता के लिए Webmaster से संपर्क कैसे करें?",
    answer:
      "अगर आपका उत्तर यहाँ या Help Center (/help) में नहीं मिला, तो Contact (/contact) पेज के ज़रिए अपना संदेश भेजें। शिकायतों के लिए आप Complaint (/complaint) पेज का भी उपयोग कर सकते हैं।",
    category: "सहायता (Support)",
    sortOrder: 25,
    enabled: true,
    status: "draft",
  },
];
