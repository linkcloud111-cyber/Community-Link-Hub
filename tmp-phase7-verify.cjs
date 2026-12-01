const fs = require("fs");
const http = require("http");
const path = require("path");
const { chromium } = require("playwright-core");

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
};

function startDistServer(distDir) {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const urlPath = (req.url || "/").split("?")[0];
      let filePath = path.join(distDir, urlPath === "/" ? "index.html" : urlPath);
      if (!filePath.startsWith(distDir)) {
        res.writeHead(403);
        res.end("Forbidden");
        return;
      }
      if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        filePath = path.join(distDir, "index.html");
      }
      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, { "Content-Type": MIME_TYPES[ext] || "application/octet-stream" });
      fs.createReadStream(filePath).pipe(res);
    });
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      resolve({ server, port: addr.port });
    });
  });
}

function findChromiumExecutable() {
  const candidates = [
    "/ms-playwright/chromium_headless_shell-1247/chrome-headless-shell-linux64/chrome-headless-shell",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/usr/bin/google-chrome",
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return undefined;
}

const results = [];
function record(name, pass, detail = "") {
  results.push({ name, pass: Boolean(pass), detail });
  console.log(`[${pass ? "PASS" : "FAIL"}] ${name}${detail ? " — " + detail : ""}`);
}

function parseRgb(str) {
  const m = (str || "").match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/);
  if (!m) return null;
  return {
    r: Number(m[1]),
    g: Number(m[2]),
    b: Number(m[3]),
    a: m[4] !== undefined ? Number(m[4]) : 1,
  };
}

function toFirestoreValue(val) {
  if (val === null || val === undefined) return { nullValue: null };
  if (typeof val === "boolean") return { booleanValue: val };
  if (typeof val === "number") {
    return Number.isInteger(val) ? { integerValue: String(val) } : { doubleValue: val };
  }
  if (typeof val === "string") return { stringValue: val };
  if (Array.isArray(val)) {
    return { arrayValue: { values: val.map(toFirestoreValue) } };
  }
  if (typeof val === "object") {
    const fields = {};
    for (const [k, v] of Object.entries(val)) {
      if (v !== undefined) fields[k] = toFirestoreValue(v);
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

function toFirestoreDoc(docPath, data) {
  const fields = {};
  for (const [k, v] of Object.entries(data)) {
    if (v !== undefined) fields[k] = toFirestoreValue(v);
  }
  return {
    name: `projects/linkcloud-5bb2f/databases/(default)/documents/${docPath}`,
    fields,
    createTime: "2026-01-01T00:00:00.000Z",
    updateTime: "2026-01-01T00:00:00.000Z",
  };
}

function makeMockGroups({ joinCount = 0 } = {}) {
  return [
    {
      id: "grp-test-1",
      name: "India Tech & AI Builders Community Network",
      tagline: "Daily engineering discussions and verified developer invites",
      description:
        "Active community for Indian software engineers, builders, and indie hackers sharing verified opportunities.",
      platform: "WhatsApp",
      categoryId: "tech",
      categoryName: "Technology",
      contentType: "Public Community",
      language: "English",
      country: "India",
      state: "Maharashtra",
      district: "Mumbai",
      city: "Mumbai",
      joinUrl: "https://chat.whatsapp.com/mock-link-1",
      linkStatus: "active",
      status: "approved",
      featured: true,
      pinned: true,
      tags: ["tech", "india", "coding", "startups", "ai"],
      joinCount,
      viewsCount: 15,
    },
  ];
}

async function setupRoutes(context, options = {}) {
  const {
    withBanner = true,
    withDevanagari = false,
    settingsPatch = {},
    socialCount = 6,
    mockGroups = [],
    simulateGroupsError = false,
    mockUsersCount = 1,
    slowAggregationsMs = 0,
    isWebmaster = true,
  } = options;

  const socialUrls = {
    whatsappUrl: "https://wa.me/test",
    telegramUrl: "https://t.me/test",
    youtubeUrl: "https://youtube.com/test",
    instagramUrl: "https://instagram.com/test",
    facebookUrl: "https://facebook.com/test",
    linkedinUrl: "https://linkedin.com/test",
    twitterUrl: "https://x.com/test",
  };
  const activeSocials = {};
  const socialKeys = Object.keys(socialUrls);
  socialKeys.forEach((k, idx) => {
    activeSocials[k] = idx < socialCount ? socialUrls[k] : "";
  });

  const siteSettingsDoc = {
    websiteTheme: "dark",
    theme: "dark",
    country: "India",
    businessAddress: "",
    city: "",
    district: "",
    state: "",
    pinCode: "",
    supportMobile: "+000000000000",
    officialContactEmail: "admin@example.com",
    announcementsEnabled: true,
    ...activeSocials,
    ...settingsPatch,
  };

  await context.route("**/api/announcements**", async (route) => {
    const body = withBanner
      ? {
          announcements: [
            {
              id: "ann-1",
              title: withDevanagari ? "महत्वपूर्ण सूचना" : "Notice",
              message: withDevanagari
                ? "सभी समुदाय लिंक सत्यापित हैं और नियमित रूप से जांच किए जाते हैं।"
                : "All community links are verified daily across India for safety and active invites.",
              type: "info",
              displayMode: "ticker",
              priority: 100,
              enabled: true,
              dismissible: true,
              actionLabel: "Browse",
              actionUrl: "/groups",
            },
          ],
        }
      : { announcements: [] };
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(body),
    });
  });

  await context.route("**/api/cms/**", async (route) => {
    const reqUrl = new URL(route.request().url());
    if (reqUrl.searchParams.get("list") === "explore") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          pages: [
            { slug: "about", route: "/about", title: "About LinkCloud", navVisible: true, footerVisible: true, isLegalPage: false },
            { slug: "faq", route: "/faq", title: "FAQ", navVisible: false, footerVisible: true, isLegalPage: false },
            { slug: "help", route: "/help", title: "Help Center", navVisible: false, footerVisible: true, isLegalPage: false },
            { slug: "privacy", route: "/privacy", title: "Privacy Policy", navVisible: false, footerVisible: true, isLegalPage: true },
            { slug: "terms", route: "/terms", title: "Terms of Service", navVisible: false, footerVisible: true, isLegalPage: true },
            { slug: "dmca", route: "/dmca", title: "DMCA", navVisible: false, footerVisible: true, isLegalPage: true },
            { slug: "disclaimer", route: "/disclaimer", title: "Disclaimer", navVisible: false, footerVisible: true, isLegalPage: true },
          ],
        }),
      });
      return;
    }
    if (reqUrl.pathname.endsWith("/faqs")) {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ faqs: [] }),
      });
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ published: false, page: null }),
    });
  });

  const authUid = isWebmaster ? "OXGYTyWBcdYNcHkWyXPbOvVlV2h1" : "regular-user-uid-123";
  const authEmail = isWebmaster ? "linkcloud111@gmail.com" : "member@example.com";
  const authDisplayName = isWebmaster ? "Webmaster" : "Member";

  await context.route("**/*identitytoolkit.googleapis.com/**", async (route) => {
    const url = route.request().url();
    if (url.includes("accounts:lookup")) {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          users: [
            {
              localId: authUid,
              email: authEmail,
              displayName: authDisplayName,
              emailVerified: true,
            },
          ],
        }),
      });
      return;
    }
    await route.fulfill({ status: 200, contentType: "application/json", body: "{}" });
  });

  await context.route("**/*securetoken.googleapis.com/**", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        access_token: "mock-token",
        expires_in: "3600",
        token_type: "Bearer",
        refresh_token: "mock-refresh",
        id_token: "mock-id-token",
        user_id: authUid,
      }),
    });
  });

  // WebChannel & Firestore REST isolation with deterministic mock responses
  let aid = 1;
  const pendingTargets = new Map(); // targetId -> { collectionId, docPaths }
  const waiters = [];

  await context.route("**/*firestore.googleapis.com/**", async (route) => {
    const req = route.request();
    const u = req.url();

    if (u.includes("Listen/channel") && req.method() === "POST") {
      const params = new URLSearchParams(req.postData() || "");
      for (const [k, v] of params.entries()) {
        if (k.endsWith("___data__")) {
          try {
            const obj = JSON.parse(v);
            if (obj.addTarget && typeof obj.addTarget.targetId === "number") {
              const tid = obj.addTarget.targetId;
              const colId = obj.addTarget.query?.structuredQuery?.from?.[0]?.collectionId || null;
              const docPaths = obj.addTarget.documents?.documents || [];
              pendingTargets.set(tid, { collectionId: colId, docPaths });
            }
          } catch {}
        }
      }

      if (!u.includes("SID=")) {
        aid = 1;
        const f = JSON.stringify([[0, ["c", "MOCKSID123", "", 8, 0, 12000]]]);
        return route.fulfill({ status: 200, contentType: "text/plain", body: `${f.length}\n${f}` });
      }
      while (waiters.length) waiters.shift()();
      return route.fulfill({ status: 200, contentType: "text/plain", body: "" });
    }

    if (u.includes("Listen/channel") && req.method() === "GET") {
      if (pendingTargets.size === 0) {
        await new Promise((r) => {
          const t = setTimeout(r, 350);
          waiters.push(() => {
            clearTimeout(t);
            r();
          });
        });
      }
      if (pendingTargets.size === 0) {
        const f = JSON.stringify([[aid++, ["noop"]]]);
        return route.fulfill({ status: 200, contentType: "text/plain", body: `${f.length}\n${f}` });
      }
      if (pendingTargets.size > 0) {
        const batch = [];
        let flushedAny = false;
        for (const [tid, info] of pendingTargets.entries()) {
          if (info.collectionId === "announcements" && withBanner) {
            batch.push([
              aid++,
              [{ targetChange: { targetChangeType: "REMOVE", cause: { code: 7, message: "Permission denied" }, targetIds: [tid] } }],
            ]);
          } else if (info.collectionId === "groups" && simulateGroupsError) {
            batch.push([
              aid++,
              [{ targetChange: { targetChangeType: "REMOVE", cause: { code: 7, message: "Mock groups failure" }, targetIds: [tid] } }],
            ]);
          } else if (info.docPaths.some((p) => p.includes("/webmaster/"))) {
            if (isWebmaster) {
              flushedAny = true;
              batch.push([aid++, [{ targetChange: { targetChangeType: "ADD", targetIds: [tid] } }]]);
              batch.push([
                aid++,
                [
                  {
                    documentChange: {
                      document: toFirestoreDoc(`webmaster/${authUid}`, {
                        uid: authUid,
                        email: authEmail,
                        role: "webmaster",
                        status: "active",
                        active: true,
                      }),
                      targetIds: [tid],
                    },
                  },
                ],
              ]);
              batch.push([aid++, [{ targetChange: { targetChangeType: "CURRENT", resumeToken: "AAAA", targetIds: [tid] } }]]);
            } else {
              batch.push([
                aid++,
                [{ targetChange: { targetChangeType: "REMOVE", cause: { code: 7, message: "Offline" }, targetIds: [tid] } }],
              ]);
            }
          } else {
            flushedAny = true;
            batch.push([aid++, [{ targetChange: { targetChangeType: "ADD", targetIds: [tid] } }]]);
            if (info.docPaths.some((p) => p.endsWith("/settings/site"))) {
              batch.push([
                aid++,
                [{ documentChange: { document: toFirestoreDoc("settings/site", siteSettingsDoc), targetIds: [tid] } }],
              ]);
            } else if (info.docPaths.some((p) => p.includes("/users/"))) {
              batch.push([
                aid++,
                [
                  {
                    documentChange: {
                      document: toFirestoreDoc(`users/${authUid}`, {
                        uid: authUid,
                        accountUid: "linkcloud100001",
                        email: authEmail,
                        displayName: authDisplayName,
                        role: isWebmaster ? "webmaster" : "user",
                        status: "active",
                        emailVerified: true,
                      }),
                      targetIds: [tid],
                    },
                  },
                ],
              ]);
            } else if (info.collectionId === "groups" && mockGroups.length > 0) {
              for (const g of mockGroups) {
                batch.push([
                  aid++,
                  [{ documentChange: { document: toFirestoreDoc(`groups/${g.id}`, g), targetIds: [tid] } }],
                ]);
              }
            } else if (info.collectionId === "users" && mockUsersCount > 0) {
              for (let i = 1; i <= mockUsersCount; i++) {
                batch.push([
                  aid++,
                  [
                    {
                      documentChange: {
                        document: toFirestoreDoc(`users/u-${i}`, {
                          uid: `u-${i}`,
                          displayName: `User ${i}`,
                          email: `user${i}@example.com`,
                          role: i === 1 ? "webmaster" : "user",
                          status: "active",
                        }),
                        targetIds: [tid],
                      },
                    },
                  ],
                ]);
              }
            } else if (info.collectionId === "categories") {
              batch.push([
                aid++,
                [
                  {
                    documentChange: {
                      document: toFirestoreDoc("categories/cat-low", {
                        name: "Arts & Crafts",
                        slug: "arts-crafts",
                        enabled: true,
                        groupCount: 1,
                        displayOrder: 1,
                      }),
                      targetIds: [tid],
                    },
                  },
                  {
                    documentChange: {
                      document: toFirestoreDoc("categories/cat-high", {
                        name: "Technology",
                        slug: "technology",
                        enabled: true,
                        groupCount: 15,
                        displayOrder: 5,
                      }),
                      targetIds: [tid],
                    },
                  },
                ],
              ]);
            } else if (info.collectionId === "platforms") {
              batch.push([
                aid++,
                [
                  {
                    documentChange: {
                      document: toFirestoreDoc("platforms/plat-wa", {
                        name: "WhatsApp",
                        enabled: true,
                        displayOrder: 1,
                      }),
                      targetIds: [tid],
                    },
                  },
                ],
              ]);
            } else if (info.collectionId === "states") {
              batch.push([
                aid++,
                [
                  {
                    documentChange: {
                      document: toFirestoreDoc("states/st-mh", {
                        name: "Maharashtra",
                        enabled: true,
                        displayOrder: 1,
                      }),
                      targetIds: [tid],
                    },
                  },
                ],
              ]);
            }
            batch.push([aid++, [{ targetChange: { targetChangeType: "CURRENT", resumeToken: "AAAA", targetIds: [tid] } }]]);
          }
        }
        if (flushedAny) {
          batch.push([aid++, [{ targetChange: { readTime: "2026-01-01T00:00:00.000Z", resumeToken: "AAAA" } }]]);
        }
        pendingTargets.clear();
        const f = JSON.stringify(batch);
        return route.fulfill({ status: 200, contentType: "text/plain", body: `${f.length}\n${f}` });
      }
      await new Promise((r) => {
        const t = setTimeout(r, 350);
        waiters.push(() => {
          clearTimeout(t);
          r();
        });
      });
      if (pendingTargets.size > 0) {
        const f = JSON.stringify([[aid++, ["noop"]]]);
        return route.fulfill({ status: 200, contentType: "text/plain", body: `${f.length}\n${f}` });
      }
      const f = JSON.stringify([[aid++, ["noop"]]]);
      return route.fulfill({ status: 200, contentType: "text/plain", body: `${f.length}\n${f}` });
    }

    if (u.includes(":runAggregationQuery")) {
      if (slowAggregationsMs > 0) {
        await new Promise((r) => setTimeout(r, slowAggregationsMs));
      }
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify([{ result: { aggregateFields: { count: { integerValue: "24" } } } }]),
      });
    }

    return route.fulfill({
      status: 403,
      contentType: "application/json",
      body: JSON.stringify([{ error: { code: 403, status: "PERMISSION_DENIED", message: "test" } }]),
    });
  });
}

function seedAuthInitScript(isWebmaster = true) {
  return (wm) => {
    const apiKey = "AIzaSyDUsh9Q9XNmcRrrK1779uSnaMZ7Oi87qc0";
    const uid = wm ? "OXGYTyWBcdYNcHkWyXPbOvVlV2h1" : "regular-user-uid-123";
    const email = wm ? "linkcloud111@gmail.com" : "member@example.com";
    localStorage.setItem(
      `firebase:authUser:${apiKey}:[DEFAULT]`,
      JSON.stringify({
        uid,
        email,
        emailVerified: true,
        isAnonymous: false,
        providerData: [
          {
            providerId: "password",
            uid: email,
            displayName: wm ? "Webmaster" : "Member",
            email,
            phoneNumber: null,
            photoURL: null,
          },
        ],
        stsTokenManager: {
          accessToken: "mock-access-token",
          refreshToken: "mock-refresh-token",
          expirationTime: Date.now() + 3600 * 1000,
        },
        createdAt: "1700000000000",
        lastLoginAt: "1700000000000",
        apiKey,
        appName: "[DEFAULT]",
      })
    );
  };
}

async function run() {
  const distDir = path.resolve(__dirname, "artifacts/linkcloud/dist");
  const { server, port } = await startDistServer(distDir);
  const baseUrl = `http://127.0.0.1:${port}`;
  const executablePath = findChromiumExecutable();
  const browser = await chromium.launch({
    headless: true,
    ...(executablePath ? { executablePath } : {}),
    args: ["--no-sandbox", "--disable-setuid-sandbox"],
  });

  const pageErrors = [];

  try {
    // 1. Multi-viewport (360, 390, 768, 1280) x (light, dark) + 2000px scroll test
    for (const theme of ["light", "dark"]) {
      for (const width of [360, 390, 768, 1280]) {
        const context = await browser.newContext({ viewport: { width, height: 800 } });
        await setupRoutes(context, {
          withBanner: true,
          withDevanagari: width === 360 && theme === "light",
          settingsPatch: { websiteTheme: theme, theme },
          socialCount: 6,
          mockGroups: makeMockGroups({ joinCount: 0 }),
        });

        const page = await context.newPage();
        page.on("pageerror", (e) => pageErrors.push(`${theme}/${width}: ${e.message}`));

        await page.goto(`${baseUrl}/`, { waitUntil: "domcontentloaded" });
        await page.waitForSelector("#app-chrome");
        await page.waitForTimeout(700);

        const homeChecks = await page.evaluate(async () => {
          const docW = document.documentElement.scrollWidth;
          const winW = window.innerWidth;
          const chrome = document.getElementById("app-chrome");
          const chromeRectBefore = chrome.getBoundingClientRect();
          const bodyBg = getComputedStyle(document.body).backgroundColor;
          const footerEl = document.querySelector("footer");
          const footerStyle = footerEl ? getComputedStyle(footerEl) : null;

          const spacer = document.createElement("div");
          spacer.style.height = "2600px";
          document.querySelector("main")?.appendChild(spacer);
          await new Promise((r) => setTimeout(r, 40));

          window.scrollTo(0, 2000);
          await new Promise((r) => setTimeout(r, 80));
          const chromeRectAfter = chrome.getBoundingClientRect();

          spacer.remove();
          window.scrollTo(0, 0);

          const searchInput = document.querySelector('input[placeholder="Search communities"]');
          const exploreBtn = document.querySelector('form button[type="submit"]');
          const inputRect = searchInput ? searchInput.getBoundingClientRect() : null;
          const btnRect = exploreBtn ? exploreBtn.getBoundingClientRect() : null;

          const viewAllLinks = Array.from(document.querySelectorAll("a")).filter((a) =>
            (a.textContent || "").trim().startsWith("View all")
          );
          const viewAllOk = viewAllLinks.every((a) => {
            const st = getComputedStyle(a);
            return st.whiteSpace === "nowrap" && a.getBoundingClientRect().height <= 32;
          });

          // Category sorting check: Technology (15) before Arts & Crafts (1)
          const bodyText = document.body.innerText;
          const techIdx = bodyText.indexOf("Technology");
          const artsIdx = bodyText.indexOf("Arts & Crafts");
          const categoriesSortedByCount = techIdx !== -1 && artsIdx !== -1 && techIdx < artsIdx;

          // Zero Joins -> Verified Communities replacement (rendered uppercase via CSS)
          const hasVerifiedCommunities = /verified communities/i.test(bodyText);
          const hasJoinClicksZero = /join clicks/i.test(bodyText);

          return {
            noOverflow: docW <= winW,
            docW,
            winW,
            chromeSticky: getComputedStyle(chrome).position === "sticky",
            chromePinnedBefore: chromeRectBefore.top >= -1 && chromeRectBefore.top <= 1,
            chromePinnedAfter: chromeRectAfter.top >= -1 && chromeRectAfter.top <= 1,
            bodyBg,
            footerBg: footerStyle?.backgroundColor || "",
            footerPos: footerStyle?.position || "",
            nothingAfterFooter: footerEl ? footerEl.nextElementSibling === null : false,
            stackedFullWidthSearch:
              inputRect && btnRect
                ? Math.abs(inputRect.width - btnRect.width) <= 2 && btnRect.top >= inputRect.bottom
                : false,
            viewAllOk,
            viewAllCount: viewAllLinks.length,
            categoriesSortedByCount,
            hasVerifiedCommunities,
            hasJoinClicksZero,
          };
        });

        record(
          `Viewport ${width}px (${theme}) Home: zero horizontal overflow`,
          homeChecks.noOverflow,
          `${homeChecks.docW} <= ${homeChecks.winW}`
        );
        record(
          `Viewport ${width}px (${theme}) Home: #app-chrome sticky top=0 across 2000px scroll`,
          homeChecks.chromeSticky && homeChecks.chromePinnedBefore && homeChecks.chromePinnedAfter,
          `sticky=${homeChecks.chromeSticky}`
        );

        const bodyRgb = parseRgb(homeChecks.bodyBg);
        const footerRgb = parseRgb(homeChecks.footerBg);
        const neutralNoMintTint =
          theme === "light"
            ? bodyRgb && bodyRgb.g <= bodyRgb.b && bodyRgb.r >= 240 && footerRgb?.a === 1
            : bodyRgb && bodyRgb.b >= bodyRgb.g && bodyRgb.r <= 20 && footerRgb?.a === 1;
        record(
          `Viewport ${width}px (${theme}) Design tokens: neutral slate/blue, zero green/mint tint, opaque`,
          neutralNoMintTint,
          `body=${homeChecks.bodyBg}, footer=${homeChecks.footerBg}`
        );

        record(
          `Viewport ${width}px (${theme}) Footer: non-sticky & last element`,
          homeChecks.footerPos !== "sticky" && homeChecks.footerPos !== "fixed" && homeChecks.nothingAfterFooter,
          `position=${homeChecks.footerPos}`
        );

        if (width === 360) {
          record(
            `Viewport 360px (${theme}) Home: stacked full-width search + Explore, single-line View all, category sort, Verified Communities when joins=0`,
            homeChecks.stackedFullWidthSearch &&
              homeChecks.viewAllOk &&
              homeChecks.categoriesSortedByCount &&
              homeChecks.hasVerifiedCommunities &&
              !homeChecks.hasJoinClicksZero,
            JSON.stringify({
              stacked: homeChecks.stackedFullWidthSearch,
              viewAll: homeChecks.viewAllOk,
              catSort: homeChecks.categoriesSortedByCount,
              verified: homeChecks.hasVerifiedCommunities,
            })
          );

          // GroupCard 360px check: 3 tags + "+2", h-11 Join button, h-11 w-11 action icons
          const cardCheck = await page.evaluate(() => {
            const joinBtn = Array.from(document.querySelectorAll("button")).find(
              (b) => b.textContent?.trim() === "Join"
            );
            const hasPlus2 = document.body.innerText.includes("+2");
            const actionRow = joinBtn?.parentElement;
            const iconLinks = actionRow ? Array.from(actionRow.querySelectorAll("a, button")).slice(1) : [];
            const joinRect = joinBtn?.getBoundingClientRect();
            const allIcons44 =
              iconLinks.length >= 3 &&
              iconLinks.every((el) => {
                const r = el.getBoundingClientRect();
                return Math.abs(r.height - 44) <= 2 && Math.abs(r.width - 44) <= 2;
              });
            return {
              hasPlus2,
              joinH44: joinRect ? Math.abs(joinRect.height - 44) <= 2 : false,
              allIcons44,
              iconCount: iconLinks.length,
            };
          });
          record(
            `Viewport 360px (${theme}) GroupCard: 3 tags + "+2", h-11 Join, h-11 w-11 action row`,
            cardCheck.hasPlus2 && cardCheck.joinH44 && cardCheck.allIcons44,
            JSON.stringify(cardCheck)
          );

          if (theme === "light") {
            await page.waitForSelector('aside[aria-label="Website Announcements"]');
            await page.mouse.move(200, 500);
            await page.waitForTimeout(80);
            const bannerMetrics = await page.evaluate(() => {
              const aside = document.querySelector('aside[aria-label="Website Announcements"]');
              if (!aside) return null;
              const rect = aside.getBoundingClientRect();
              const bg = getComputedStyle(aside).backgroundColor;
              let opaque = false;
              if (bg && bg !== "transparent" && bg !== "rgba(0, 0, 0, 0)") {
                const bgRgb = bg.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/);
                if (bgRgb) {
                  opaque = bgRgb[4] === undefined || Number(bgRgb[4]) === 1;
                } else {
                  const slashAlpha = bg.match(/\/\s*([\d.]+)\s*\)$/);
                  opaque = slashAlpha ? Number(slashAlpha[1]) === 1 : true;
                }
              }
              const tickerWrap = aside.querySelector(".leading-\\[1\\.45\\]");
              const hasPauseBtn = Boolean(aside.querySelector('button[aria-label="Pause scrolling announcement"]'));
              return {
                height: rect.height,
                bg,
                opaque,
                clipped: tickerWrap ? tickerWrap.scrollHeight > tickerWrap.clientHeight + 3 : false,
                hasPauseBtn,
              };
            });

            // Hover & touch pause check
            await page.hover('aside[aria-label="Website Announcements"]');
            await page.waitForTimeout(100);
            const pausedOnHover = await page.evaluate(() =>
              Boolean(document.querySelector('aside[aria-label="Website Announcements"] button[aria-label="Play scrolling announcement"]'))
            );
            await page.mouse.move(0, 400);
            await page.waitForTimeout(100);
            await page.dispatchEvent('aside[aria-label="Website Announcements"]', "touchstart");
            await page.waitForTimeout(100);
            const pausedOnTouch = await page.evaluate(() =>
              Boolean(document.querySelector('aside[aria-label="Website Announcements"] button[aria-label="Play scrolling announcement"]'))
            );

            record(
              `Viewport 360px Banner: compact height, opaque bg, Devanagari not clipped, hover & touch pause`,
              bannerMetrics &&
                bannerMetrics.height <= 56 &&
                bannerMetrics.opaque &&
                !bannerMetrics.clipped &&
                pausedOnHover &&
                pausedOnTouch,
              JSON.stringify({ ...bannerMetrics, pausedOnHover, pausedOnTouch })
            );
          }

          // Footer contact/placeholder/social-grid/font-sans check
          const footerChecks = await page.evaluate(() => {
            const footer = document.querySelector("footer");
            const text = footer?.innerText || "";
            const hasIndiaStandalone = Array.from(footer?.querySelectorAll("span") || []).some(
              (s) => s.textContent?.trim() === "India"
            );
            const hasPlaceholder = text.includes("+000000000000") || text.includes("admin@example.com");
            const socialGrid = footer?.querySelector("div.inline-grid");
            const socialClass = socialGrid?.className || "";
            const wmLink = Array.from(footer?.querySelectorAll("a") || []).find((a) =>
              a.textContent?.includes("Webmaster Login")
            );
            const wmFont = wmLink ? getComputedStyle(wmLink).fontFamily : "";
            return {
              hasIndiaStandalone,
              hasPlaceholder,
              sixIconsGrid3Cols: socialClass.includes("grid-cols-3"),
              wmFontSans: Boolean(wmLink) && !/mono|courier|jetbrains|fira/i.test(wmFont),
              wmFont,
            };
          });
          record(
            `Viewport 360px (${theme}) Footer: filters placeholders & country-only address, 6 icons in grid-cols-3, Webmaster Login font-sans`,
            !footerChecks.hasIndiaStandalone &&
              !footerChecks.hasPlaceholder &&
              footerChecks.sixIconsGrid3Cols &&
              footerChecks.wmFontSans,
            JSON.stringify(footerChecks)
          );

          // Contact page
          await page.goto(`${baseUrl}/contact`, { waitUntil: "domcontentloaded" });
          await page.waitForSelector("h1");
          await page.waitForTimeout(300);
          const contactChecks = await page.evaluate(() => {
            const text = document.querySelector("main")?.innerText || "";
            return {
              noOverflow: document.documentElement.scrollWidth <= window.innerWidth,
              hasPlaceholder:
                text.includes("+000000000000") ||
                text.includes("admin@example.com") ||
                text.includes("Office Address"),
            };
          });
          record(
            `Viewport 360px (${theme}) Contact: zero overflow & strips placeholders/country-only address`,
            contactChecks.noOverflow && !contactChecks.hasPlaceholder,
            JSON.stringify(contactChecks)
          );

          // Directory (/groups)
          await page.goto(`${baseUrl}/groups`, { waitUntil: "domcontentloaded" });
          await page.waitForSelector("h1");
          await page.waitForTimeout(400);
          const dirChecks = await page.evaluate(() => {
            const sortSelect = document.querySelector('select[aria-label="Sort communities"]');
            const filterBtn = Array.from(document.querySelectorAll("button")).find((b) =>
              b.textContent?.includes("Filters")
            );
            const sortRect = sortSelect?.getBoundingClientRect();
            const filterRect = filterBtn?.getBoundingClientRect();
            const sameRow2Cols =
              sortRect &&
              filterRect &&
              Math.abs(sortRect.top - filterRect.top) <= 2 &&
              Math.abs(sortRect.height - 44) <= 2 &&
              Math.abs(filterRect.height - 44) <= 2;
            const firstOption = sortSelect?.querySelector("option")?.textContent?.trim();
            const tabsWrap = Array.from(document.querySelectorAll("div")).some(
              (d) => d.className?.includes("flex-wrap") && d.textContent?.includes("All Groups")
            );
            return {
              noOverflow: document.documentElement.scrollWidth <= window.innerWidth,
              sameRow2Cols,
              firstOption,
              tabsWrap,
            };
          });
          record(
            `Viewport 360px (${theme}) Directory (/groups): zero overflow, 2-col Sort("Latest")+Filters(h-11), wrapped tabs`,
            dirChecks.noOverflow && dirChecks.sameRow2Cols && dirChecks.firstOption === "Latest" && dirChecks.tabsWrap,
            JSON.stringify(dirChecks)
          );
        }

        await context.close();
      }
    }

    // 2. Reduced motion banner check
    {
      const rmContext = await browser.newContext({
        viewport: { width: 360, height: 800 },
        reducedMotion: "reduce",
      });
      await setupRoutes(rmContext, {
        withBanner: true,
        withDevanagari: true,
        settingsPatch: { websiteTheme: "dark", theme: "dark" },
      });
      const page = await rmContext.newPage();
      await page.goto(`${baseUrl}/`, { waitUntil: "domcontentloaded" });
      await page.waitForSelector('aside[aria-label="Website Announcements"]');
      await page.waitForTimeout(250);

      const beforeTap = await page.evaluate(() => {
        const aside = document.querySelector('aside[aria-label="Website Announcements"]');
        const hasTicker = Boolean(aside?.querySelector(".animate-announcement-ticker"));
        const btn = aside?.querySelector("button[aria-expanded]");
        return {
          hasTicker,
          expandedBefore: btn?.getAttribute("aria-expanded"),
          hasClamp2: Boolean(btn?.querySelector(".line-clamp-2")),
        };
      });
      await page.click('aside[aria-label="Website Announcements"] button[aria-expanded]');
      const expandedAfter = await page.getAttribute(
        'aside[aria-label="Website Announcements"] button[aria-expanded]',
        "aria-expanded"
      );

      record(
        `Reduced Motion Banner: stops ticker animation, wraps line-clamp-2, expands on tap`,
        !beforeTap.hasTicker && beforeTap.hasClamp2 && beforeTap.expandedBefore === "false" && expandedAfter === "true",
        JSON.stringify({ ...beforeTap, expandedAfter })
      );
      await rmContext.close();
    }

    // 3. Home stats error state ("—" + Retry button)
    {
      const errCtx = await browser.newContext({ viewport: { width: 360, height: 800 } });
      await setupRoutes(errCtx, { withBanner: false, simulateGroupsError: true });
      const page = await errCtx.newPage();
      await page.goto(`${baseUrl}/`, { waitUntil: "domcontentloaded" });
      await page.waitForTimeout(700);
      const errStats = await page.evaluate(() => {
        const txt = document.body.innerText;
        const retryBtn = Array.from(document.querySelectorAll("button")).find((b) =>
          b.textContent?.includes("Retry")
        );
        return {
          hasEmDash: txt.includes("—"),
          hasRetry: Boolean(retryBtn),
        };
      });
      record(
        `Home Stats Error State: shows "—" and Retry button`,
        errStats.hasEmDash && errStats.hasRetry,
        JSON.stringify(errStats)
      );
      await errCtx.close();
    }

    // 4. Social icon grid balance checks (5 -> grid-cols-5, 7 -> grid-cols-4) + Non-webmaster signed-in Footer
    {
      for (const [count, expectedClass] of [[5, "grid-cols-5"], [7, "grid-cols-4"]]) {
        const sCtx = await browser.newContext({ viewport: { width: 360, height: 800 } });
        await setupRoutes(sCtx, { withBanner: false, socialCount: count, isWebmaster: count !== 5 });
        if (count === 5) {
          await sCtx.addInitScript(seedAuthInitScript(false), false);
        }
        const page = await sCtx.newPage();
        await page.goto(`${baseUrl}/`, { waitUntil: "domcontentloaded" });
        await page.waitForSelector("footer");
        await page.waitForTimeout(600);
        const check = await page.evaluate(() => {
          const footer = document.querySelector("footer");
          const socialGrid = footer?.querySelector("div.inline-grid");
          const text = footer?.innerText || "";
          return {
            socialClass: socialGrid?.className || "",
            hasSignIn: text.includes("Sign In"),
            hasCreateAccount: text.includes("Create Account"),
            hasWebmasterLogin: text.includes("Webmaster Login"),
          };
        });
        record(
          `Footer (${count} social icons): balanced ${expectedClass}`,
          check.socialClass.includes(expectedClass),
          check.socialClass
        );
        if (count === 5) {
          record(
            `Signed-in Non-Webmaster Footer: hides Sign In / Create Account, preserves Webmaster Login`,
            !check.hasSignIn && !check.hasCreateAccount && check.hasWebmasterLogin,
            JSON.stringify(check)
          );
        }
        await sCtx.close();
      }
    }

    // 5. Webmaster Console: Signed-in Webmaster Footer + All 9 tabs (360px, 768px, 1280px, light & dark)
    {
      const authCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      await setupRoutes(authCtx, {
        withBanner: true,
        mockUsersCount: 1,
        slowAggregationsMs: 700,
        settingsPatch: { websiteTheme: "dark", theme: "dark" },
      });
      await authCtx.addInitScript(seedAuthInitScript(true), true);

      const page = await authCtx.newPage();
      page.on("pageerror", (e) => pageErrors.push(`webmaster: ${e.message}`));

      await page.goto(`${baseUrl}/`, { waitUntil: "domcontentloaded" });
      await page.waitForSelector("footer");
      await page.waitForTimeout(700);

      const authFooter = await page.evaluate(() => {
        const footerText = document.querySelector("footer")?.innerText || "";
        return {
          hasSignIn: footerText.includes("Sign In"),
          hasCreateAccount: footerText.includes("Create Account"),
          hasWebmasterLogin: footerText.includes("Webmaster Login"),
        };
      });
      record(
        `Signed-in Webmaster Footer: hides Sign In, Create Account, and Webmaster Login`,
        !authFooter.hasSignIn && !authFooter.hasCreateAccount && !authFooter.hasWebmasterLogin,
        JSON.stringify(authFooter)
      );

      // Overview loading state check: shows Visits & shimmer while loading (no 0 flash)
      await page.setViewportSize({ width: 360, height: 800 });
      await page.goto(`${baseUrl}/webmaster`, { waitUntil: "domcontentloaded" });
      await page.waitForSelector("h1");
      await page.waitForTimeout(150);
      const loadingOverview = await page.evaluate(() => {
        const text = document.body.innerText;
        const visitsHeading = text.includes("Visits");
        const pulseCount = document.querySelectorAll(".animate-pulse").length;
        return { visitsHeading, pulseCount };
      });
      record(
        `Webmaster Overview: renders "Visits" KPI and loading shimmer (no 0 flash while fetching)`,
        loadingOverview.visitsHeading && loadingOverview.pulseCount >= 6,
        JSON.stringify(loadingOverview)
      );
      await page.waitForTimeout(800);

      // 360px 3x3 grid + Broadcasts + sticky strip + bottom sheet Focus Trap + Escape + Backdrop + Focus Restoration
      const wmUrl = page.url();
      const mobileGridCount = await page.locator('nav[aria-label="Webmaster Console Tabs"] div.grid-cols-3 a').count();
      const broadcastsVisible = await page
        .locator('nav[aria-label="Webmaster Console Tabs"] div.grid-cols-3 a:has-text("Broadcasts")')
        .isVisible()
        .catch(() => false);
      record(
        `Webmaster Console Mobile 360px: renders 3x3 equal grid with Broadcasts visible`,
        wmUrl.endsWith("/webmaster") && mobileGridCount === 9 && broadcastsVisible,
        `url=${wmUrl}, gridLinks=${mobileGridCount}, broadcasts=${broadcastsVisible}`
      );

      await page.evaluate(() => {
        const sp = document.createElement("div");
        sp.style.height = "2600px";
        sp.id = "__wm_spacer";
        document.querySelector("main")?.appendChild(sp);
        window.scrollTo(0, 1200);
      });
      await page.waitForTimeout(200);

      const stripTrigger = page.locator('button[aria-haspopup="dialog"]');
      const stripVisible = await stripTrigger.isVisible().catch(() => false);
      let sheetResult = { stripVisible };
      if (stripVisible) {
        await stripTrigger.click();
        await page.waitForSelector('div[role="dialog"]');
        const dialog = page.locator('div[role="dialog"]');
        const sheetGridCount = await dialog.locator("div.grid-cols-3 a").count();

        // Tab & Shift+Tab focus trap inside dialog
        await page.keyboard.press("Tab");
        const insideAfterTab = await page.evaluate(() =>
          Boolean(document.activeElement?.closest('div[role="dialog"]'))
        );
        // Press Shift+Tab backward from first element (or twice) -> stays inside dialog
        await page.keyboard.press("Shift+Tab");
        await page.keyboard.press("Shift+Tab");
        const insideAfterShiftTab = await page.evaluate(() =>
          Boolean(document.activeElement?.closest('div[role="dialog"]'))
        );

        await page.keyboard.press("Escape");
        await page.waitForTimeout(150);
        const closedOnEsc = !(await dialog.isVisible().catch(() => false));
        const focusRestoredOnEsc = await page.evaluate(
          () => document.activeElement?.getAttribute("aria-haspopup") === "dialog"
        );

        // Backdrop click close check
        await stripTrigger.click();
        await page.waitForSelector('div[role="dialog"]');
        await page.mouse.click(180, 30);
        await page.waitForTimeout(150);
        const closedOnBackdrop = !(await dialog.isVisible().catch(() => false));

        sheetResult = {
          stripVisible,
          sheetGridCount,
          insideAfterTab,
          insideAfterShiftTab,
          closedOnEsc,
          focusRestoredOnEsc,
          closedOnBackdrop,
        };
      }
      record(
        `Webmaster Mobile 360px: sticky strip, 3x3 dialog, Tab/Shift+Tab focus trap, Escape & backdrop close + focus restoration`,
        sheetResult.stripVisible &&
          sheetResult.sheetGridCount === 9 &&
          sheetResult.insideAfterTab &&
          sheetResult.insideAfterShiftTab &&
          sheetResult.closedOnEsc &&
          sheetResult.focusRestoredOnEsc &&
          sheetResult.closedOnBackdrop,
        JSON.stringify(sheetResult)
      );

      // Check all 9 tabs on 360px (titles + zero overflow + page-specific rules)
      const expectedTabs = [
        ["/webmaster", "Webmaster Console Dashboard"],
        ["/webmaster/groups", "Group Management Console"],
        ["/webmaster/users", "User Management Console"],
        ["/webmaster/categories", "Taxonomy Management"],
        ["/webmaster/locations", "Firestore Location Management"],
        ["/webmaster/reports", "Reports & Link Health"],
        ["/webmaster/contacts", "Inbox & Grievance Console"],
        ["/webmaster/notifications", "Notifications & Broadcast Center"],
        ["/webmaster/settings", "Webmaster Control & Settings"],
      ];

      for (const [route, expectedH1] of expectedTabs) {
        await page.goto(`${baseUrl}${route}`, { waitUntil: "domcontentloaded" });
        await page.waitForSelector("h1");
        await page.waitForTimeout(450);

        const tabCheck = await page.evaluate((exp) => {
          const h1 = document.querySelector("h1")?.textContent?.trim() || "";
          const bodyText = document.body.innerText;
          return {
            h1,
            matches: h1.includes(exp),
            noOverflow: document.documentElement.scrollWidth <= window.innerWidth,
            docW: document.documentElement.scrollWidth,
            winW: window.innerWidth,
            bodyText,
          };
        }, expectedH1);

        record(
          `Webmaster ${route} (360px): h1="${expectedH1}" & zero horizontal overflow`,
          tabCheck.matches && tabCheck.noOverflow,
          `actual="${tabCheck.h1}", ${tabCheck.docW}<=${tabCheck.winW}`
        );

        if (route === "/webmaster/groups") {
          const allActive = await page.evaluate(() => {
            const btns = Array.from(document.querySelectorAll("button"));
            const allBtn = btns.find((b) => b.textContent?.trim().startsWith("All"));
            return Boolean(allBtn && allBtn.className.includes("bg-primary"));
          });
          record(`Webmaster Groups: default filter is "All"`, allActive);
        }

        if (route === "/webmaster/contacts") {
          const hasContactEmpty = tabCheck.bodyText.includes("No contact messages found.");
          const complaintBtn = page.locator('button:has-text("Official Complaints")');
          await complaintBtn.click();
          await page.waitForTimeout(150);
          const complaintText = await page.locator("body").innerText();
          const hasComplaintEmpty = complaintText.includes("No official complaints found.");
          record(
            `Webmaster Inbox: empty copy "No contact messages found." & "No official complaints found."`,
            hasContactEmpty && hasComplaintEmpty,
            `contact=${hasContactEmpty}, complaint=${hasComplaintEmpty}`
          );
        }

        if (route === "/webmaster/notifications") {
          const singularMatch = /all\s+1\s+registered\s+user\b/.test(tabCheck.bodyText);
          record(
            `Webmaster Broadcasts: singular "all 1 registered user" with real spaces`,
            singularMatch
          );
        }
      }

      // Check 768px & 1280px sticky AdminTabBar & zero horizontal overflow on Webmaster + Settings
      for (const wmWidth of [768, 1280]) {
        await page.setViewportSize({ width: wmWidth, height: 800 });
        await page.goto(`${baseUrl}/webmaster`, { waitUntil: "domcontentloaded" });
        await page.waitForSelector("h1");
        await page.waitForTimeout(450);

        const wmWidthCheck = await page.evaluate(async () => {
          const noOverflow = document.documentElement.scrollWidth <= window.innerWidth;
          const sp = document.createElement("div");
          sp.style.height = "2600px";
          document.querySelector("main")?.appendChild(sp);
          window.scrollTo(0, 1500);
          await new Promise((r) => setTimeout(r, 150));
          const chromeRect = document.getElementById("app-chrome")?.getBoundingClientRect();
          const navRect = document.querySelector('nav[aria-label="Webmaster Console Tabs"]')?.getBoundingClientRect();
          return {
            noOverflow,
            chromeTop: chromeRect?.top,
            chromeBottom: chromeRect?.bottom,
            navTop: navRect?.top,
            noOverlap: chromeRect && navRect ? navRect.top >= chromeRect.bottom - 1 : false,
          };
        });
        record(
          `Webmaster ${wmWidth}px: AdminTabBar sticks below #app-chrome with zero overlap & zero overflow`,
          wmWidthCheck.noOverflow && wmWidthCheck.noOverlap && wmWidthCheck.chromeTop >= -1,
          JSON.stringify(wmWidthCheck)
        );
      }

      await authCtx.close();
    }

    // 6. Broadcasts plural "all 3 registered users" check
    {
      const pluralCtx = await browser.newContext({ viewport: { width: 360, height: 800 } });
      await setupRoutes(pluralCtx, { withBanner: false, mockUsersCount: 3 });
      await pluralCtx.addInitScript(seedAuthInitScript(true), true);
      const page = await pluralCtx.newPage();
      await page.goto(`${baseUrl}/webmaster/notifications`, { waitUntil: "domcontentloaded" });
      await page.waitForSelector("h1");
      await page.waitForTimeout(500);
      const txt = await page.locator("body").innerText();
      record(
        `Webmaster Broadcasts: plural "all 3 registered users" with real spaces`,
        /all\s+3\s+registered\s+users\b/.test(txt)
      );
      await pluralCtx.close();
    }

    record("Zero uncaught browser pageerror exceptions", pageErrors.length === 0, pageErrors.join("; "));
  } finally {
    await browser.close();
    server.close();
  }

  const failedCount = results.filter((r) => !r.pass).length;
  console.log(`\nPHASE 7 SUMMARY: ${results.length - failedCount}/${results.length} PASSED, ${failedCount} FAILED`);
  if (failedCount > 0) process.exit(1);
}

run().catch((err) => {
  console.error("Phase 7 Playwright verification crashed:", err);
  process.exit(1);
});
