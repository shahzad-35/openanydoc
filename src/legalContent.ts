// The text of the About, Privacy Policy and Terms of Use pages, in English and Arabic. Each page's title, description, h1 and intro
// live in seo.ts like every other page; this holds the sections under them. Plain data that imports only seo.ts (plain data too),
// so the build script can read it. The privacy and terms text are plain-language templates that have not had a legal review yet (DECISIONS.md,
// 2026-10-17): keep every sentence true to what the site does, and change them only together with the code they describe.

import { LISTING_PROFILES, REPOSITORY_URL, SITE_DESCRIPTION, SOCIAL_PROFILES } from './seo.ts'
import { liveTools, VIDEO_FILES } from './tools/registry.ts'
import { viewers } from './viewers.ts'

type Locale = 'en' | 'ar'

// The brand's profiles as section links, by their names in the text (one list in seo.ts feeds this page and the structured data).
function profileLinks(names: string[]) {
  const profiles = [{ name: 'GitHub', url: REPOSITORY_URL }, ...SOCIAL_PROFILES, ...LISTING_PROFILES]
  return names.map((name) => ({ text: name, path: profiles.find((profile) => profile.name === name)?.url ?? REPOSITORY_URL }))
}

export const CONTACT_EMAIL = 'support@openanydoc.com'

// The facts table on About, read from the code so it stays true: every extension the viewers open, and the number of live tools.
const viewerExtensions = viewers.flatMap((viewer) => viewer.extensions).join(', ')
const videoExtensions = VIDEO_FILES.join(', ')
// HEAD, not a branch name: the repository's default branch is master.
const LICENSE_URL = `${REPOSITORY_URL}/blob/HEAD/LICENSE`

// `links`: phrases of this section's text that become links to other pages (each page linked once per page, its id is made from the path).
export type InfoSection = { heading: string; paragraphs: string[]; code?: string; list?: string[]; table?: { columns: string[]; rows: string[][] }; links?: { text: string; path: string }[] }
// `published` and `updated` (YYYY-MM-DD) draw a byline with dates and give the page Article data; `links` paths may also be full https addresses.
export type InfoPageContent = { lastUpdated?: string; published?: string; updated?: string; sections: InfoSection[] }

// Keyed by language, then by the page address, like pageSeo in seo.ts.
export const infoPages: Record<Locale, Record<string, InfoPageContent>> = {
  en: {
    '/about': {
      sections: [
        {
          heading: 'What OpenAnyDoc is',
          paragraphs: [
            'OpenAnyDoc is a free online file viewer and editor. Drop a file on the page to read it, search it, edit it and download a copy, with no sign-up and no software to install.',
          ],
        },
        {
          heading: 'OpenAnyDoc at a glance',
          paragraphs: ['The short version, with where to check each fact:'],
          table: {
            columns: ['Fact', 'Detail'],
            rows: [
              ['What it is', SITE_DESCRIPTION.en],
              ['Who builds it', 'The OpenAnyDoc team.'],
              ['Live tools', `${liveTools.length} free tools, listed on the all tools page.`],
              ['File formats', `${viewerExtensions}, plus video files (${videoExtensions}).`],
              ['Languages', 'English and Arabic, with Arabic text in files shown right to left.'],
              ['Price', 'Free, with no account, no ads and no task limit.'],
              ['Privacy method', "Files are processed in your browser. The site's security policy only lets its code contact openanydoc.com, which you can confirm with the network-panel guide."],
              ['Licence', 'MIT; the code is public on GitHub.'],
              ['Launched', '11 November 2026'],
            ],
          },
          links: [{ text: 'all tools page', path: '/all-tools' }, { text: 'network-panel guide', path: '/check-file-upload' }, { text: 'MIT', path: LICENSE_URL }, { text: 'public on GitHub', path: REPOSITORY_URL }],
        },
        {
          heading: 'Who makes it',
          paragraphs: [
            'OpenAnyDoc is built and run by the OpenAnyDoc team. It started with a simple observation: people at work keep pasting customer files into online tools that upload them, because opening a CSV or a workbook without the right software is harder than it should be.',
            'Every viewer here is tested against synthetic files before it ships, such as Arabic text saved as Windows-1256 and JSON files at the 10 MB limit.',
          ],
        },
        {
          // A note from the people who build it, signed by the team (no person is named on the site). Draft text: replace with the story.
          heading: 'Why we built it',
          paragraphs: [
            'Opening a file should not mean installing software or uploading a private document to someone else\'s server. We built OpenAnyDoc so that anyone can open common files quickly in a browser, while the file stays on their own device.',
            'The OpenAnyDoc team',
          ],
        },
        {
          heading: 'Your files never leave your browser',
          paragraphs: [
            'Many online file tools send your file to their server to process it. OpenAnyDoc does not: your browser reads the file and draws it on your screen, and your edits stay in the page until you download them. There is nothing for us to store, see or lose.',
          ],
        },
        {
          heading: 'How you can check that nothing is uploaded',
          paragraphs: [
            "Three things back the promise. The site's security policy lets the site's code fetch only from openanydoc.com itself; the one exception is a web address you type yourself into “Open from a URL” on the JSON page, and that only receives a file, never sends one. So the site's code cannot fetch from, or send to, any other site in the background. An automated test, run before every release, opens the site's main pages and fails if any of them fetches data, contacts another site, sets a cookie or stores anything beyond the theme choice, the colour order of the file-type list and the site's own offline copy. And the source code is public, so anyone can read it.",
            'You can check it yourself in a minute: open your browser\'s network panel, open a file here and see that no request carries it. The steps are in how to check that a website does not upload your file. To roll it out at work or host a copy on your own network, see OpenAnyDoc for teams.',
          ],
          links: [{ text: 'how to check that a website does not upload your file', path: '/check-file-upload' }, { text: 'OpenAnyDoc for teams', path: '/for-teams' }],
        },
        {
          heading: 'Find OpenAnyDoc elsewhere',
          paragraphs: ['The source code is on GitHub. OpenAnyDoc is also on LinkedIn, X and YouTube, and listed on SaaSHub.'],
          links: profileLinks(['GitHub', 'LinkedIn', 'X', 'YouTube', 'SaaSHub']),
        },
        {
          heading: 'File types',
          paragraphs: ['Open, edit and download again in the same format:'],
          list: [
            'CSV and tab-separated files (.csv, .tsv, .tab), and Parquet files to read',
            'Excel workbooks (.xlsx, .xls, .xlsm, .ods)',
            'JSON, JSON Lines, JSON5, YAML and GeoJSON files',
            'Plain text files (.txt)',
          ],
        },
        {
          heading: 'Word and PowerPoint files',
          paragraphs: ['Word documents (.docx, .dotx, .docm) and OpenDocument text (.odt) open as pages that you can search, zoom, print or save as PDF; the Office tools merge, split, compare, watermark and convert them. Older .doc files are not supported.', 'PowerPoint presentations (.pptx, .ppsx, .potx, .pptm) open one slide at a time, with thumbnails, speaker notes and full screen, in beta: animations are not played, and older .ppt files are not supported.'],
        },
        {
          heading: 'PDF files and pictures',
          paragraphs: ['PDF files open in the PDF viewer, and the PDF tools merge, split, convert, sign, protect and translate them. Pictures open in the image viewer, with tools to compress, resize, convert and edit them.'],
        },
        {
          heading: 'Languages',
          paragraphs: ['The whole site is available in English and Arabic, and Arabic text inside files is shown right to left.'],
        },
        {
          heading: 'Contact',
          paragraphs: [`Questions or feedback: ${CONTACT_EMAIL}.`],
        },
      ],
    },
    '/privacy': {
      lastUpdated: 'Last updated: 2026-12-01',
      sections: [
        {
          heading: 'Your files are never uploaded',
          paragraphs: [
            'Files you open on OpenAnyDoc are read and edited by your own browser, on your own device. They are never sent to us or to anyone else, and we cannot see them.',
          ],
        },
        {
          heading: 'Your edits stay in memory',
          paragraphs: [
            'Edits are kept in the page\'s memory until you download a copy. The original file on your device is never changed. Closing or reloading the tab discards the edits.',
          ],
        },
        {
          heading: 'No analytics script, no cookies',
          paragraphs: [
            'OpenAnyDoc\'s pages have no analytics script, no advertising and no cookies, and they do not follow you across sites. We do not record which files or file types you open.',
          ],
        },
        {
          heading: 'Opening a file from a web address',
          paragraphs: [
            'On the JSON page you can open a file from a web address you type. Only then, and only after you click Load, your browser asks that site for the file directly, as if you had opened the address yourself: the site sees your IP address and browser, as with any visit. OpenAnyDoc\'s servers are not involved, and the address is not stored. Nothing is sent to that site except the request for its file.',
          ],
        },
        {
          heading: 'Camera, microphone and screen',
          paragraphs: [
            'The screen recorder and the webcam recorder use your screen, camera or microphone only after you click to start and your browser asks for your permission. Your browser makes the recording and keeps it in the page\'s memory until you download it; it is never sent to us or to anyone else. Leaving the page or closing the tab discards it. You can withdraw the permission at any time in your browser\'s settings for this site.',
            'Blur faces finds faces with an AI model that runs in your browser, on your device. The pictures and the faces it finds are not sent anywhere and are not kept.',
          ],
        },
        {
          heading: 'What your browser keeps',
          paragraphs: ['These are kept in your browser and are never sent anywhere:'],
          list: [
            'Your light or dark theme choice, kept until you clear your browser\'s site data.',
            'In the ePub reader, your reading settings and, for each book you open, your place in it and your bookmarks, highlights and notes, kept until you remove them or clear your browser\'s site data. A book is recognised by a fingerprint of the file; its text is not kept.',
            'If you choose "Keep on this device" under Recent files on the home page: the name, format, size and date of up to five files you opened there, and your browser\'s permission to open each file again. The files\' contents are not copied. Kept until you press Clear or clear your browser\'s site data.',
            'The order of the colours in the list of file types, kept only until you close the tab.',
            'A copy of the site itself: its pages, code and fonts, and the AI models of the tools you have used, so the tools work offline and as an installed app. It holds nothing about you or your files, and it is replaced when the site is updated; clearing the site\'s data removes it.',
            'A file you share to the installed app on Android, kept only until the page has opened it (a moment), then deleted.',
          ],
        },
        {
          heading: 'Hosting',
          paragraphs: [
            'The site is hosted on Cloudflare. To deliver the pages, Cloudflare\'s servers process standard request data, such as your IP address and your browser\'s user agent. We do not receive or store file data, because files never leave your browser. From those requests we keep page statistics (the page address, country, status and response time, and the AI assistant that referred a visit), without IP addresses, for about three months.',
          ],
        },
        {
          heading: 'Contact',
          paragraphs: [`Questions about privacy: ${CONTACT_EMAIL}.`],
        },
      ],
    },
    '/terms': {
      lastUpdated: 'Last updated: 2026-11-24',
      sections: [
        {
          heading: 'Free and as is',
          paragraphs: [
            'OpenAnyDoc is free to use. It is provided "as is", without any warranty: we do not promise that it will always be available, free of errors or right for your purpose.',
          ],
        },
        {
          heading: 'Your files are your responsibility',
          paragraphs: [
            'You are responsible for the files you open and edit, and for having the right to use them. Keep your original files: OpenAnyDoc never changes them, but a downloaded copy may not keep everything the original had.',
          ],
        },
        {
          heading: 'No liability for rendering or saving errors',
          paragraphs: [
            'A file may look different from how it looks in other software, and a saved copy may lose content or formatting. We are not liable for any loss or damage caused by how a file is shown, edited or saved.',
          ],
        },
        {
          heading: 'Recording, unlocking and automatic results',
          paragraphs: [
            'Record people only with their consent and where the law allows it. Unlock or change only files you have the right to open. Check every redacted, translated or recognised (OCR) result before you rely on it or share it: automatic results can be wrong.',
          ],
        },
        {
          heading: 'Contact',
          paragraphs: [`Questions about these terms: ${CONTACT_EMAIL}.`],
        },
      ],
    },
  },
  ar: {
    '/about': {
      sections: [
        {
          heading: 'ما هو OpenAnyDoc',
          paragraphs: [
            'OpenAnyDoc عارض ومحرر ملفات مجاني على الإنترنت. أفلت ملفًا على الصفحة لتقرأه وتبحث فيه وتعدّله وتنزّل نسخة منه، بدون تسجيل وبدون تثبيت أي برنامج.',
          ],
        },
        {
          heading: 'OpenAnyDoc باختصار',
          paragraphs: ['الصورة المختصرة، مع مكان التحقق من كل معلومة:'],
          table: {
            columns: ['المعلومة', 'التفاصيل'],
            rows: [
              ['ما هو', SITE_DESCRIPTION.ar],
              ['من يبنيه', 'فريق OpenAnyDoc.'],
              ['الأدوات المتاحة', `${liveTools.length} أداة مجانية، تجدها في صفحة كل الأدوات.`],
              ['صيغ الملفات', `\u2066${viewerExtensions}\u2069، إضافة إلى ملفات الفيديو (\u2066${videoExtensions}\u2069).`],
              ['اللغات', 'العربية والإنجليزية، ويُعرض النص العربي داخل الملفات من اليمين إلى اليسار.'],
              ['السعر', 'مجاني، بلا حساب ولا إعلانات ولا حد للمهام.'],
              ['طريقة حماية الخصوصية', 'تُعالَج الملفات في متصفحك. ولا تسمح سياسة أمان الموقع لكوده إلا بالاتصال بـ openanydoc.com، ويمكنك التأكد من ذلك بدليل لوحة الشبكة.'],
              ['الترخيص', 'MIT؛ والكود منشور للجميع على GitHub.'],
              ['تاريخ الإطلاق', '11 نوفمبر 2026'],
            ],
          },
          links: [{ text: 'صفحة كل الأدوات', path: '/all-tools' }, { text: 'دليل لوحة الشبكة', path: '/check-file-upload' }, { text: 'MIT', path: LICENSE_URL }, { text: 'منشور للجميع على GitHub', path: REPOSITORY_URL }],
        },
        {
          heading: 'من يقف وراءه',
          paragraphs: [
            'يبني OpenAnyDoc ويديره فريق OpenAnyDoc. بدأت الفكرة من ملاحظة بسيطة: كثيرون في العمل يلصقون ملفات العملاء في أدوات على الإنترنت ترفعها إلى خوادمها، لأن فتح ملف CSV أو مصنف من دون البرنامج المناسب أصعب مما ينبغي.',
            'كل عارض هنا يُختبر على ملفات اصطناعية قبل نشره، مثل نص عربي محفوظ بترميز Windows-1256 وملفات JSON عند حد 10 ميغابايت.',
          ],
        },
        {
          heading: 'لماذا بنيناه',
          paragraphs: [
            'فتح ملف لا ينبغي أن يتطلب تثبيت برنامج أو رفع مستند خاص إلى خادم شخص آخر. بنينا OpenAnyDoc ليفتح أي شخص الملفات الشائعة بسرعة في متصفحه، ويبقى الملف على جهازه.',
            'فريق OpenAnyDoc',
          ],
        },
        {
          heading: 'ملفاتك لا تغادر متصفحك أبدًا',
          paragraphs: [
            'كثير من أدوات الملفات على الإنترنت ترسل ملفك إلى خادمها لمعالجته. أما OpenAnyDoc فلا يفعل ذلك: يقرأ متصفحك الملف ويرسمه على شاشتك، وتبقى تعديلاتك في الصفحة حتى تنزّلها. لا يوجد ما نخزّنه أو نراه أو نفقده.',
          ],
        },
        {
          heading: 'كيف تتحقق بنفسك من أن شيئًا لا يُرفع',
          paragraphs: [
            'ثلاثة أمور تضمن هذا الوعد. سياسة أمان الموقع لا تسمح لكود الموقع بجلب أي شيء إلا من openanydoc.com نفسه؛ والاستثناء الوحيد عنوان ويب تكتبه أنت في «فتح من عنوان URL» في صفحة JSON، وهو يستقبل ملفًا فقط ولا يرسل أي ملف. فلا يستطيع كود الموقع أن يجلب من أي موقع آخر أو يرسل إليه في الخلفية. واختبار آلي يُشغَّل قبل كل إصدار يفتح صفحات الموقع الرئيسية ويفشل إذا جلبت أي منها بيانات أو اتصلت بموقع آخر أو حفظت ملف تعريف ارتباط أو خزّنت أي شيء غير اختيار المظهر وترتيب ألوان قائمة أنواع الملفات ونسخة الموقع نفسه للعمل دون اتصال. والكود المصدري متاح للجميع، فيستطيع أي شخص قراءته.',
            'ويمكنك التحقق بنفسك خلال دقيقة: افتح لوحة الشبكة في متصفحك، وافتح ملفًا هنا، وتأكد أن أي طلب لا يحمله. الخطوات في دليل كيف تتحقق من أن الموقع لا يرفع ملفك. ولاعتماده في العمل أو استضافة نسخة على شبكتكم، راجع OpenAnyDoc للفرق.',
          ],
          links: [{ text: 'كيف تتحقق من أن الموقع لا يرفع ملفك', path: '/check-file-upload' }, { text: 'OpenAnyDoc للفرق', path: '/for-teams' }],
        },
        {
          heading: 'OpenAnyDoc في أماكن أخرى',
          paragraphs: ['الكود المصدري على GitHub. وتجد OpenAnyDoc أيضًا على LinkedIn وX وYouTube، ومُدرجًا في SaaSHub.'],
          links: profileLinks(['GitHub', 'LinkedIn', 'X', 'YouTube', 'SaaSHub']),
        },
        {
          heading: 'أنواع الملفات',
          paragraphs: ['افتح وعدّل ونزّل الملف بالصيغة نفسها:'],
          list: [
            'ملفات CSV والملفات المفصولة بعلامة جدولة (.csv و.tsv و.tab)، وملفات Parquet للقراءة',
            'مصنفات Excel (.xlsx و.xls و.xlsm و.ods)',
            'ملفات JSON وJSON Lines وJSON5 وYAML وGeoJSON',
            'الملفات النصية العادية (.txt)',
          ],
        },
        {
          heading: 'ملفات وورد وباوربوينت',
          paragraphs: ['تُفتح مستندات وورد (.docx و.dotx و.docm) ونصوص OpenDocument (.odt) صفحاتٍ يمكنك البحث فيها وتكبيرها وطباعتها أو حفظها PDF، وتدمجها أدوات المكتب وتقسّمها وتقارنها وتضيف إليها علامة مائية وتحوّلها. ملفات .doc القديمة غير مدعومة.', 'تُفتح عروض باوربوينت (.pptx و.ppsx و.potx و.pptm) شريحةً شريحة، مع صور مصغّرة وملاحظات المتحدث وملء الشاشة، في نسخة تجريبية: لا تُشغَّل الحركات، وملفات .ppt القديمة غير مدعومة.'],
        },
        {
          heading: 'ملفات PDF والصور',
          paragraphs: ['تُفتح ملفات PDF في عارض PDF، وتدمجها أدوات PDF وتقسّمها وتحوّلها وتوقّعها وتحميها وتترجمها. وتُفتح الصور في عارض الصور، مع أدوات لضغطها وتغيير حجمها وتحويلها وتحريرها.'],
        },
        {
          heading: 'اللغات',
          paragraphs: ['الموقع كله متاح بالعربية والإنجليزية، ويُعرض النص العربي داخل الملفات من اليمين إلى اليسار.'],
        },
        {
          heading: 'التواصل',
          paragraphs: [`للأسئلة والملاحظات: ${CONTACT_EMAIL}.`],
        },
      ],
    },
    '/privacy': {
      lastUpdated: 'آخر تحديث: 2026-12-01',
      sections: [
        {
          heading: 'ملفاتك لا تُرفع أبدًا',
          paragraphs: [
            'الملفات التي تفتحها في OpenAnyDoc يقرؤها ويعدّلها متصفحك أنت، على جهازك أنت. لا تُرسل إلينا ولا إلى أي جهة أخرى، ولا نستطيع رؤيتها.',
          ],
        },
        {
          heading: 'تعديلاتك تبقى في الذاكرة',
          paragraphs: [
            'تبقى التعديلات في ذاكرة الصفحة حتى تنزّل نسخة. الملف الأصلي على جهازك لا يتغير أبدًا. وإغلاق التبويب أو إعادة تحميله يتجاهل التعديلات.',
          ],
        },
        {
          heading: 'لا برامج تحليلات ولا ملفات تعريف ارتباط',
          paragraphs: [
            'لا تحتوي صفحات OpenAnyDoc على أي برنامج تحليلات أو إعلانات أو ملفات تعريف ارتباط (كوكيز)، ولا تتبعك عبر المواقع. ولا نسجّل الملفات أو أنواع الملفات التي تفتحها.',
          ],
        },
        {
          heading: 'فتح ملف من عنوان ويب',
          paragraphs: [
            'في صفحة JSON يمكنك فتح ملف من عنوان ويب تكتبه. عندها فقط، وبعد أن تنقر «تحميل»، يطلب متصفحك الملف من ذلك الموقع مباشرة كأنك فتحت العنوان بنفسك: يرى الموقع عنوان IP ومتصفحك كما في أي زيارة. لا تشارك خوادم OpenAnyDoc في ذلك، ولا يُحفظ العنوان. ولا يُرسل إلى ذلك الموقع شيء سوى طلب ملفه.',
          ],
        },
        {
          heading: 'الكاميرا والميكروفون والشاشة',
          paragraphs: [
            'لا يستخدم مسجّل الشاشة ومسجّل كاميرا الويب شاشتك أو الكاميرا أو الميكروفون إلا بعد أن تنقر للبدء ويطلب متصفحك إذنك. يُنشئ متصفحك التسجيل ويحفظه في ذاكرة الصفحة حتى تنزّله، ولا يُرسَل إلينا ولا إلى أي جهة أخرى. ومغادرة الصفحة أو إغلاق التبويب يحذف التسجيل. ويمكنك سحب الإذن في أي وقت من إعدادات هذا الموقع في متصفحك.',
            'تجد أداة تمويه الوجوه الوجوهَ بنموذج ذكاء اصطناعي يعمل في متصفحك على جهازك. ولا تُرسَل الصور ولا الوجوه التي يجدها إلى أي مكان، ولا تُحفَظ.',
          ],
        },
        {
          heading: 'ما يحفظه متصفحك',
          paragraphs: ['يحفظ متصفحك ما يلي، ولا يُرسَل أيٌّ منه إلى أي مكان:'],
          list: [
            'اختيارك للمظهر الفاتح أو الداكن، ويبقى حتى تمسح بيانات الموقع من متصفحك.',
            'في قارئ ePub: إعدادات القراءة، ولكل كتاب تفتحه موضعك فيه وإشاراتك المرجعية وتظليلاتك وملاحظاتك، وتبقى حتى تحذفها أو تمسح بيانات الموقع من متصفحك. يُعرف الكتاب ببصمة من ملفه، ولا يُحفظ نصه.',
            'إذا اخترت «الاحتفاظ بها على هذا الجهاز» تحت «الملفات الأخيرة» في الصفحة الرئيسية: اسم ما يصل إلى خمسة ملفات فتحتها هناك ونوعها وحجمها وتاريخها، وإذن متصفحك بفتح كل ملف مرة أخرى. لا يُنسخ محتوى الملفات. تبقى حتى تضغط «مسح» أو تمسح بيانات الموقع من متصفحك.',
            'ترتيب الألوان في قائمة أنواع الملفات، ويبقى حتى تغلق التبويب فقط.',
            'نسخة من الموقع نفسه: صفحاته وكوده وخطوطه، ونماذج الذكاء الاصطناعي للأدوات التي استخدمتها، لتعمل الأدوات دون اتصال وكتطبيق مثبَّت. لا تحتوي شيئًا عنك أو عن ملفاتك، وتُستبدَل عند تحديث الموقع، ويحذفها مسح بيانات الموقع.',
            'ملف تشاركه مع التطبيق المثبَّت على Android، ويبقى فقط حتى تفتحه الصفحة (لحظة)، ثم يُحذَف.',
          ],
        },
        {
          heading: 'الاستضافة',
          paragraphs: [
            'الموقع مستضاف على Cloudflare. ولتوصيل الصفحات تعالج خوادم Cloudflare بيانات الطلب المعتادة، مثل عنوان IP ووكيل المستخدم في متصفحك. ونحن لا نستقبل بيانات الملفات ولا نخزّنها، لأن الملفات لا تغادر متصفحك. ونحتفظ من هذه الطلبات بإحصاءات للصفحات (عنوان الصفحة والبلد وحالة الاستجابة ومدتها، ومساعد الذكاء الاصطناعي الذي أحال الزيارة) دون عناوين IP، لنحو ثلاثة أشهر.',
          ],
        },
        {
          heading: 'التواصل',
          paragraphs: [`للأسئلة عن الخصوصية: ${CONTACT_EMAIL}.`],
        },
      ],
    },
    '/terms': {
      lastUpdated: 'آخر تحديث: 2026-11-24',
      sections: [
        {
          heading: 'مجاني وكما هو',
          paragraphs: [
            'استخدام OpenAnyDoc مجاني. ويُقدَّم «كما هو» دون أي ضمان: لا نعد بأن يكون متاحًا دائمًا أو خاليًا من الأخطاء أو مناسبًا لغرضك.',
          ],
        },
        {
          heading: 'ملفاتك مسؤوليتك',
          paragraphs: [
            'أنت مسؤول عن الملفات التي تفتحها وتعدّلها، وعن امتلاكك حق استخدامها. احتفظ بملفاتك الأصلية: OpenAnyDoc لا يغيّرها أبدًا، لكن النسخة المنزّلة قد لا تحتفظ بكل ما كان في الأصل.',
          ],
        },
        {
          heading: 'لا مسؤولية عن أخطاء العرض أو الحفظ',
          paragraphs: [
            'قد يبدو الملف مختلفًا عمّا يبدو عليه في برامج أخرى، وقد تفقد النسخة المحفوظة بعض المحتوى أو التنسيق. ولسنا مسؤولين عن أي خسارة أو ضرر ينتج عن طريقة عرض الملف أو تعديله أو حفظه.',
          ],
        },
        {
          heading: 'التسجيل وفك الحماية والنتائج الآلية',
          paragraphs: [
            'لا تسجّل الآخرين إلا بموافقتهم وحيث يسمح القانون. ولا تفك حماية ملف أو تغيّره إلا إذا كان لك حق فتحه. وراجع كل نتيجة حجب أو ترجمة أو تعرّف ضوئي على النص قبل أن تعتمد عليها أو تشاركها، فالنتائج الآلية قد تخطئ.',
          ],
        },
        {
          heading: 'التواصل',
          paragraphs: [`للأسئلة عن هذه الشروط: ${CONTACT_EMAIL}.`],
        },
      ],
    },
  },
}
