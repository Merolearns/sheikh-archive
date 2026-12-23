// P0: on the hosted flavor the catalog script is deferred, so this file can
// run before DATA exists. The app body is a named function; the gate at the
// end of the file starts it at once when DATA is already here (single-file
// flavor) and otherwise waits for DOMContentLoaded, which fires after the
// deferred catalog has executed. First paint never waits for either.
function __archiveApp() {
  "use strict";

  /* ---------- Catalog (DATA comes from catalog.js, verbatim) and the library's curation ---------- */
  const VIDEOS = DATA.videos,
    PLAYLISTS = DATA.playlists;
  // Admin overrides (src/admin-overrides.json, injected by build.py):
  // title changes, added series and videos, and series membership apply
  // here, in memory only, so the catalog literal stays byte-identical to
  // v4 and the build guard holds. build.py has already validated them.
  // adminOrdered: series whose item order the admin set explicitly (a
  // full `items` override). Those keep the admin's order; every other
  // series is sorted by lesson number (seriesCmp) below.
  const adminOrdered = new Set();
  try {
    if (typeof ADMIN_OVERRIDES !== "undefined" && ADMIN_OVERRIDES) {
      const so = ADMIN_OVERRIDES.series || {},
        vo = ADMIN_OVERRIDES.videos || {};
      for (const [id, o] of Object.entries(vo))
        if (o.new)
          // An added video has no local file: it plays on YouTube only.
          VIDEOS.push({
            id,
            title: o.title || o.titleEn || "",
            titleEn: o.titleEn || "",
            media: "videos/[" + id + "].mp4",
            thumbnail: "",
            subtitles: [],
            playlistIds: [],
            categories: ["videos"],
            uploadDate: "",
            duration: 0,
            added: true,
          });
      for (const [id, o] of Object.entries(so))
        if (o.new)
          PLAYLISTS.push({
            id,
            title: o.title || o.titleEn || "",
            titleEn: o.titleEn || "",
            cover: "",
            items: [],
          });
      const edited = new Map(); // series id -> its new item ids
      for (const p of PLAYLISTS) {
        const o = so[p.id];
        if (!o) continue;
        if (o.title) p.title = o.title;
        if (o.titleEn) p.titleEn = o.titleEn;
        if (o.items) {
          p.items = o.items.map((id) => ({ id }));
          p.count = p.items.length;
          adminOrdered.add(p.id);
        }
        // itemsAdd appends lessons to a series without restating its whole
        // item list (the Bukhari explanation lessons that were loose in the
        // catalog). Membership sync below uses the final item list.
        if (o.itemsAdd) {
          const have = new Set(p.items.map((it) => it.id));
          for (const id of o.itemsAdd)
            if (!have.has(id)) p.items.push({ id });
          p.count = p.items.length;
        }
        if (o.items || o.itemsAdd)
          edited.set(p.id, new Set(p.items.map((it) => it.id)));
      }
      for (const v of VIDEOS) {
        const o = vo[v.id];
        if (o && o.title) v.title = o.title;
        // only series with an edited item list change a video's membership
        for (const [pid, ids] of edited) {
          const has = v.playlistIds.includes(pid);
          if (ids.has(v.id) && !has) v.playlistIds.push(pid);
          if (!ids.has(v.id) && has)
            v.playlistIds = v.playlistIds.filter((x) => x !== pid);
        }
      }
    }
  } catch (_) {}
  const byId = new Map(VIDEOS.map((v) => [v.id, v]));
  const plById = new Map(PLAYLISTS.map((p) => [p.id, p]));
  const IMAD_PL = "PLXKSrZvHoN9dOyWCCK6Qm8AS4blW3Ylwm"; // "Aqeeda by Dr Imad Bayoun"
  // Hosted flavor (archive-hosted.html) carries <meta name="archive-flavor"
  // content="hosted">; the installed app has no such tag. The hosted site
  // has no local files, so YouTube is its automatic default on click
  // (item 13); the installed app plays local first (item 3).
  const HOSTED = !!document.querySelector(
    'meta[name="archive-flavor"][content="hosted"]',
  );
  // Hosted thumbnails: the catalog's thumbnail/cover paths name files from
  // the offline archive (videos/<title> [<video id>].webp) that are not part
  // of this site, so every lesson and playlist card fell back to the empty
  // placeholder. On the hosted build, derive each still from its YouTube
  // video id instead, the same source the player already embeds, so
  // videos and playlists show their real thumbnails. A still that fails to
  // load still falls back to the placeholder via imgTag's onerror.
  if (HOSTED) {
    const ytThumb = (id) =>
      id
        ? "https://i.ytimg.com/vi/" + encodeURIComponent(id) + "/hqdefault.jpg"
        : "";
    VIDEOS.forEach((v) => {
      v.thumbnail = ytThumb(v.id) || v.thumbnail;
    });
    PLAYLISTS.forEach((p) => {
      const firstId = p.items && p.items[0] && p.items[0].id;
      p.cover = ytThumb(firstId) || p.cover;
    });
  }
  const GUEST_PL = "PLXKSrZvHoN9diex2S7vlTJOLQSTLqhnrJ"; // "English Lectures": lectures by other speakers
  const FEATURED = [
    "PLXKSrZvHoN9fz8szdMcBHFh9YGlhQKx7j",
    "PLXKSrZvHoN9cf7lGMyZjw0cndaCk004f0",
    "PLXKSrZvHoN9emB4zgG2yhM0Z3LHPvAn1h",
    "PLXKSrZvHoN9dcyYB5Lj6Hqs3EmxTeVQco",
    "PLXKSrZvHoN9fEH_7KlObTnFl6bosi6hhK",
    "PLXKSrZvHoN9cw5DTXW18ezysEVTW9AFHX",
    "PLXKSrZvHoN9cmAY-O5kHl5JBsujbnpfIU",
    "PLXKSrZvHoN9fms9EcNTJLYIuQZOAtbrDp",
  ];
  // Classical order of learning; "occasions" sits outside the graded path.
  const PILLARS = [
    "quran",
    "beliefs",
    "worship",
    "seerah",
    "character",
    "deeper",
  ];
  const GLYPH = {
    quran: "ق",
    beliefs: "ت",
    worship: "ف",
    seerah: "س",
    character: "خ",
    deeper: "ع",
    occasions: "م",
  };
  const PHASE = {
    Quran: "quran",
    Beliefs: "beliefs",
    Worship: "worship",
    Seerah: "seerah",
    Character: "character",
    "Deeper sciences": "deeper",
  };
  const pillarOf = (id) => (CURATION.pillars[id] || ["occasions", ""])[0];
  const levelOf = (id) => (CURATION.pillars[id] || ["", ""])[1];
  // The six-step path: the library's suggested series per step (content-mapping report, section d).
  const PATH = [
    {
      k: "quran",
      pl: [
        "PLXKSrZvHoN9cmAY-O5kHl5JBsujbnpfIU",
        "PLXKSrZvHoN9fz8szdMcBHFh9YGlhQKx7j",
      ],
    },
    {
      k: "beliefs",
      pl: [
        "PLXKSrZvHoN9dcyYB5Lj6Hqs3EmxTeVQco",
        "PLXKSrZvHoN9e4KqDBpbjQWPNbyfbJJcTJ",
      ],
    },
    {
      k: "worship",
      pl: [
        "PLXKSrZvHoN9fEH_7KlObTnFl6bosi6hhK",
        "PLXKSrZvHoN9dUDuKuf8-f5XgcW_kWYg0F",
      ],
    },
    {
      k: "seerah",
      pl: [
        "PLXKSrZvHoN9emB4zgG2yhM0Z3LHPvAn1h",
        "PLXKSrZvHoN9fms9EcNTJLYIuQZOAtbrDp",
      ],
    },
    {
      k: "character",
      pl: [
        "PLXKSrZvHoN9f0cRApDehj1CezvbQG0CFm",
        "PLXKSrZvHoN9cw5DTXW18ezysEVTW9AFHX",
      ],
    },
    {
      k: "deeper",
      pl: [
        "PLXKSrZvHoN9cRVxTmvl6E_P0i3jwPdatw",
        "PLXKSrZvHoN9ca3_xdOlEaeF3Y7yXs_q-L",
        "PLXKSrZvHoN9cf7lGMyZjw0cndaCk004f0",
      ],
      arabic: "PLXKSrZvHoN9eWkj3NnkCXXZC9ZSJ3njZ2", // grammar (i'rab) is taught inside this memorisation programme
    },
  ];
  const THEMES = [
    "emerald",
    "parchment",
    "midnight",
    "sand",
    "sunset",
    "puredark",
  ];

  /* ---------- Strings (Arabic first; never an em dash; never unfinished language) ---------- */
  const S = {
    ar: {
      skip: "تخطَّ إلى المحتوى",
      brand_sub: "مكتبة دروس تعمل بلا إنترنت",
      nav_home: "الرئيسية",
      nav_library: "المكتبة",
      nav_start: "من أين أبدأ؟",
      nav_saved: "المحفوظات",
      nav_about: "عن المكتبة",
      theme: "الألوان",
      th_emerald: "زمرّدي",
      th_parchment: "رقّ",
      th_midnight: "ليلي",
      th_sand: "رملي",
      th_sunset: "غروب",
      th_puredark: "أسود خالص",
      calm: "حركة هادئة",
      rec_play: "تشغيل التلاوة",
      rec_pause: "إيقاف مؤقت",
      rec_replay: "إعادة من البداية",
      rec_mute: "كتم الصوت",
      rec_unmute: "إلغاء الكتم",
      rec_vol: "مستوى الصوت",
      rec_none: "لا توجد تلاوة مرفقة في هذه النسخة.",
      rec_ready: "جاهزة: سورة طه، الآية ١١٤، {reciter}.",
      rec_playing: "تُتلى الآن: سورة طه، الآية ١١٤، {reciter}",
      rec_blocked: "لم يبدأ التشغيل. اضغط تشغيل مرة أخرى.",
      foot_note: "كل شيء هنا يعمل من هذا الجهاز، بلا إنترنت وبلا تتبع.",
      hero_title: "مكتبة فضيلة الشيخ الدكتور مصطفى كامل",
      hero_promise:
        "دروس موثوقة، مرتبة في سلاسل، محفوظة على جهازك وتعمل بلا إنترنت.",
      search_ph: "ابحث في الدروس والسلاسل...",
      search_go: "بحث",
      browse: "تصفح المكتبة",
      go_start: "من أين أبدأ؟",
      live_watch: "شاهد البث المباشر على يوتيوب",
      r_continue_e: "دروسك",
      r_continue: "تابع من حيث توقفت",
      r_begin_e: "البداية",
      r_begin: "درسك الأول",
      r_days_e: "خطة بإيقاع ثابت",
      r_days: "الأساس في أربعين يومًا",
      r_days_p:
        "من عشرين إلى ثلاثين دقيقة كل يوم، بالترتيب الذي سار عليه أهل العلم.",
      see_days: "الأيام الأربعون",
      r_pillars_e: "ستة أبواب",
      r_pillars: "أبواب العلم",
      r_pillars_p:
        "القرآن أولًا، ثم العقيدة، فالعبادة، فالسيرة، فالأخلاق، ثم العلوم المتقدمة.",
      r_featured_e: "مختارات المكتبة",
      r_featured: "سلاسل مختارة",
      r_occ_e: "خارج الطريق المتدرج",
      r_occ_p:
        "خطب الجمعة والدروس العامة والمناسبات، لمن أراد أن يستمع في أي وقت.",
      see_all: "عرض الكل",
      prev: "السابق",
      next: "التالي",
      sheikh_short: "الشيخ مصطفى كامل",
      sheikh_full: "فضيلة الشيخ الدكتور مصطفى كامل",
      imad: "الدكتور عماد بيون",
      guests: "محاضرون ضيوف",
      open_series: "افتح السلسلة",
      play: "شاهد",
      resume: "أكمل",
      save: "احفظ",
      unsave: "أزِل من المحفوظات",
      toast_saved: "حُفظ الدرس في محفوظاتك",
      toast_removed: "أُزيل الدرس من محفوظاتك",
      langs: "اللغات والنصوص",
      published: "نُشر {d}",
      no_series: "خارج السلاسل",
      cat_videos: "الدروس المسجلة",
      cat_streams: "بث مباشر",
      cat_shorts: "مقاطع قصيرة",
      lib_title: "المكتبة",
      lib_series: "كل السلاسل",
      lib_all: "كل الدروس",
      lib_loose: "دروس خارج السلاسل",
      lib_prog: "قيد المشاهدة",
      lib_saved: "المحفوظات",
      all: "الكل",
      sort: "الترتيب",
      s_order: "ترتيب السلسلة",
      s_catalog: "ترتيب المكتبة",
      s_az: "أبجديًا",
      s_most: "الأكثر دروسًا",
      s_new: "الأحدث",
      s_old: "الأقدم",
      s_long: "الأطول",
      s_short: "الأقصر",
      match_lessons: "عدد الدروس المطابقة لبحثك: {n}.",
      show_lessons: "اعرضها",
      search_h: "نتائج البحث",
      nothing: "لا توجد نتائج مطابقة. جرّب كلمة أقصر.",
      none_series: "لا توجد سلاسل مطابقة.",
      show_lessons_btn: "اعرض الدروس المطابقة",
      clear: "امسح البحث",
      more_cards: "اعرض المزيد",
      chunk_none: "لا نتائج مطابقة.",
      chunk_all: "تم عرض كل النتائج.",
      chunk_counts: "{shown} معروضة، و{remaining} متبقية.",
      nofolder_t: "مقاطع الفيديو ليست على هذا الجهاز الآن",
      nofolder_p: "يمكنك تصفح الفهرس وقراءة النصوص. لمشاهدة الدروس ضع مجلد «videos» بجانب المجلد الرئيسي للمكتبة.",
      hide: "إخفاء",
      mark_done: "علّمه كمُشاهَد",
      marked_done: "شاهدتَه",
      days_end: "أنهيت الأيام الأربعين. ابدأ من جديد أو اختر أي سلسلة.",
      days_again: "ابدأ من جديد",
      scope_lib: "يبحث هذا الحقل في المكتبة كلها.",
      scope_to_pl: "ابحث في هذه السلسلة فقط",
      scope_pl: "يبحث هذا الحقل في هذه السلسلة.",
      scope_to_lib: "ابحث في المكتبة كلها",
      pl_start: "ابدأ من أقدم درس",
      pl_resume: "أكمل من حيث توقفت",
      pl_hours: "المدة الإجمالية {h}",
      back_lib: "المكتبة",
      back_series: "عُد إلى السلسلة",
      ls_series: "دروس السلسلة",
      ls_all_series: "افتح صفحة السلسلة",
      ls_prev: "الدرس السابق",
      ls_next: "الدرس التالي",
      share: "مشاركة",
      share_series: "شارك هذه السلسلة",
      share_lesson: "شارك هذا الدرس",
      share_book: "شارك هذا الكتاب",
      share_text_series: "استمع إلى هذه السلسلة: {title}",
      share_text_lesson: "استمع إلى هذا الدرس: {title}",
      share_text_book: "اقرأ هذا الكتاب: {title}",
      share_hint: "أو انسخ الرابط والصقه في أي تطبيق تريده.",
      share_copy: "انسخ الرابط",
      share_copied: "تم نسخ الرابط",
      share_copy_fail: "انسخ الرابط الظاهر أمامك",
      share_wa: "واتساب",
      share_tg: "تيليغرام",
      share_email: "البريد الإلكتروني",
      share_sms: "رسالة نصية",
      ls_resume_at: "أكمل من {t}",
      cap_ar: "ترجمة عربية",
      cap_en: "ترجمة إنجليزية",
      tx_title: "نص الدرس",
      tx_hint: "اضغط على أي سطر لتنتقل إلى تلك اللحظة من الدرس.",
      tx_loading: "جارٍ تحميل النص...",
      tx_fail:
        "النص الكامل لهذا الدرس غير متوفر في نسخة الويب. إن كان لهذا الدرس ترجمة، فشغّلها من داخل مشغّل يوتيوب أثناء المشاهدة.",
      // fix4: the "no text" note follows the caption state (on / none /
      // unknown), so it never tells the user to turn on subtitles that
      // are not there. Arabic composed from the existing words above.
      tx_fail_cap:
        "النص الكامل لهذا الدرس غير متوفر في نسخة الويب. الترجمة مفعّلة في مشغّل يوتيوب أعلاه. تابع معها.",
      tx_fail_nocap:
        "النص الكامل لهذا الدرس غير متوفر في نسخة الويب، ولا توجد له ترجمة على يوتيوب أيضًا.",
      cap_fail: "الترجمة غير متاحة لهذا الدرس.",
      open_file: "افتحه في برنامج آخر",
      err_404: "فيديو هذا الدرس غير موجود على هذا الجهاز.",
      err_details: "التفاصيل",
      err_where: "يجب أن يكون داخل مجلد «videos» في مجلد مكتبتك:",
      err_nofolder: "لم يُعثر على مجلد «videos» بجانب المجلد الرئيسي للمكتبة.",
      err_format: "لم يعمل هذا الفيديو هنا. جرّب برنامج VLC.",
      dlg_captions: "شاهد مع الترجمة",
      dlg_read: "اقرأ مع الدرس",
      lang_ar: "العربية",
      lang_en: "الإنجليزية",
      close: "إغلاق",
      p_quran: "القرآن: تلاوة وفهم",
      p_beliefs: "العقيدة",
      p_worship: "العبادة",
      p_seerah: "السيرة والصحابة",
      p_character: "الأخلاق وتزكية القلب",
      p_deeper: "العلوم المتقدمة",
      p_occasions: "خطب ومناسبات",
      d_quran: "التلاوة الصحيحة أولًا، ثم معاني الآيات وتفسيرها.",
      d_beliefs:
        "ما يؤمن به المسلم، بكلمات بسيطة: الإيمان بالله وأسمائه وصفاته وأركان الإيمان.",
      d_worship: "الطهارة والصلاة والصيام والزكاة والحج، كلٌّ في وقته.",
      d_seerah: "حياة النبي ﷺ وصحابته رضي الله عنهم، وما نتعلمه منها.",
      d_character: "الصدق والرحمة وحسن الخلق، وتطهير القلب من الحسد والكبر.",
      d_deeper:
        "أصول الفقه ومصطلح الحديث وشرح كتب الحديث، ومعها العربية أداةً للعلم.",
      d_occasions: "خطب الجمعة والدروس العامة والمناسبات.",
      lv_beginner: "مبتدئ",
      lv_intermediate: "متوسط",
      lv_advanced: "متقدم",
      st_kicker: "من أين أبدأ؟",
      st_title: "طريق واضح لمن يبدأ",
      // Per-level headings (fix3, Nov 26): composed from the existing title
      // and the existing level words above, so no new wording was invented.
      st_title_i: "طريق واضح للمتوسطين",
      st_title_a: "طريق واضح للمتقدمين",
      st_lede:
        "لا تحتاج أن تختار من آلاف الدروس. ابدأ بجلسة واحدة، ثم اتبع الخطوات بالترتيب.",
      st_first_tag: "جلستك الأولى",
      st_first_t: "ابدأ هنا بدرس واحد",
      st_first_p: "درس واحد قصير تبدأ به اليوم، اختير لموضوعه ومدته.",
      st_watch: "شاهد الآن",
      st_q_t: "أي هذه أقرب إليك؟",
      st_q_p: "اختر سؤالًا واحدًا، وابدأ من الخطوة التي يشير إليها.",
      q_a_t: "جديد على الإسلام، أو عائد إليه؟",
      q_a_p: "ابدأ بالقرآن: كيف تقرؤه، ثم ماذا تعني آياته.",
      q_b_t: "تصلي، وتريد أن تفهم أكثر؟",
      q_b_p: "تعرّف على حياة النبي ﷺ، فهي القدوة في كل ما تعلمته.",
      q_c_t: "تقرأ العربية، وتريد التعمق؟",
      q_c_p: "العلوم المتقدمة وأدواتها، بعد أن تستقر الخطوات الخمس الأولى.",
      sort_from: "ابدأ من الخطوة {n}",
      sort_first: "أول سلسلة:",
      sort_time: "مدة سلاسل هذه الخطوة: {h}",
      st_path_t: "الطريق في ست خطوات",
      st_path_n: "الطريق في {n} خطوات",
      // fix4: singular for one step ("الطريق في {n} خطوات" was wrong for 1).
      st_path_1: "الطريق في {n} خطوة",
      st_path_p: "السلاسل التي تقترحها المكتبة لكل خطوة.",
      pre_label: "قبلها:",
      pre_1:
        "لا شيء. معرفة الحروف العربية تعين على التجويد، ودروس التفسير تُفهم وحدها.",
      pre_2: "لا شيء. يكفي أن تريد معرفة ما يؤمن به المسلم.",
      pre_3: "أساسيات العقيدة من الخطوة ٢.",
      pre_4: "الخطوات من ١ إلى ٣ تعين، وليست شرطًا.",
      pre_5: "الخطوات من ١ إلى ٤ تعطيك الأساس.",
      pre_6: "أنهِ الخطوات من ١ إلى ٥ أولًا.",
      step_total: "مجموع الخطوة: {n} · {h}",
      arabic_k: "العربية",
      arabic_v: "قواعد الإعراب تُدرَّس مع الحفظ والتجويد في:",
      done_tick: "أنهيتها",
      days_prog: "أنهيت {d} من {t} يومًا",
      day_n: "اليوم {n}",
      st_skip_t: "ما الذي لا تبدأ به",
      st_skip_p:
        "لا تبدأ بمسائل الخلاف الفقهي الدقيقة، ولا بتفسير القرآن كاملًا من أوله إلى آخره. هذه تأتي لاحقًا.",
      st_stuck_t: "إذا توقفت عند شيء",
      st_stuck_p:
        "أعد مشاهدة الدرس، واقرأ نصه إن وُجد، واسأل معلمًا تثق به في بلدك. هذه المكتبة لا تجيب عن الأسئلة الشخصية.",
      st_rhythm_t: "إيقاع مقترح",
      st_rhythm_p: "درس واحد في اليوم، من عشرين إلى ثلاثين دقيقة.",
      tab_about: "عن المكتبة",
      tab_mission: "رسالتنا",
      tab_sheikh: "عن الشيخ",
      ab_title: "ما هذه المكتبة؟",
      ab_lede: "أرشيف منظم لدروس الشيخ، محفوظ على جهازك ويعمل بلا إنترنت.",
      ab_is_t: "ما هي، وما ليست",
      ab_is_p:
        "مكتبة فيديو تجمع دروس فضيلة الشيخ الدكتور مصطفى كامل في سلاسل مرتبة، لتتعلم بهدوء وبالترتيب.",
      ab_not_p:
        "ليست خدمة فتوى، ولا منصة تواصل، ولا تغني عن معلم حي تتعلم على يديه.",
      ab_why_t: "لماذا وُجدت",
      ab_why_p:
        "الدروس كثيرة ومتفرقة، والروابط قد تختفي، والإنترنت ليس متاحًا دائمًا. هنا تجدها كلها في مكان واحد، بترتيبها.",
      ab_order_t: "كيف رُتّبت",
      ab_order_p:
        "رُتّبت السلاسل على الترتيب الذي سار عليه أهل العلم: القرآن أولًا، ثم العقيدة، فالعبادة، فالسيرة، فالأخلاق، ثم العلوم المتقدمة. وخطب الجمعة والمناسبات في مجموعة مستقلة.",
      ab_src_t: "المصادر والمنهج",
      ab_src_p:
        "عناوين الدروس وتواريخها وترتيبها داخل السلاسل تظهر كما هي في الأرشيف الأصلي، دون إعادة صياغة. الترجمات والنصوص تظهر للدروس التي تتوفر لها.",
      ab_off_t: "كيف تعمل بلا إنترنت",
      ab_off_p:
        "تعمل المكتبة من مجلد على جهازك. لا حساب، ولا إعلانات، ولا تتبع. تقدمك ومحفوظاتك تبقى في هذا المتصفح على هذا الجهاز فقط.",
      ab_credit_t: "شكر وإسناد",
      ab_credit_p:
        "الخطوط المستخدمة مفتوحة الترخيص (SIL Open Font License 1.1): Amiri Quran وAmiri للآية والعناوين، وNoto Sans Arabic للنصوص، وReem Kufi للشعار. تلاوة الآية ١١٤ من سورة طه تتناوب بين محمد صديق المنشاوي وعبد الباسط عبد الصمد ومحمود خليل الحصري ومصطفى إسماعيل وحسن صالح، وتتغير مع كل زيارة. التسجيلات عن EveryAyah وmp3quran.net، وتفاصيل مصادرها في ملف RECITERS.md مع ملفات الموقع.",
      ab_details: "تفاصيل المكتبة",
      det_lessons: "الدروس في الفهرس",
      det_folder: "مجلد «videos»",
      det_found: "موجود ({n})",
      det_missing: "غير موجود بجانب المكتبة",
      det_unknown: "لا يمكن التحقق منه حين تُفتح المكتبة بهذه الطريقة",
      det_edition: "الإصدار",
      mi_title: "لماذا نحفظ هذه الدروس؟",
      mi_lede:
        "أن يتعلم الطالب دينه من القرآن والسنة أولًا، على يد عالم، بترتيب واضح.",
      p1_t: "تفنيد الشبهات",
      p1_p: "جواب هادئ بالدليل من القرآن والسنة عن الأسئلة والشبهات التي تصل إلى الناس اليوم.",
      p2_t: "ترسيخ اليقين",
      p2_p: "إيمان مبني على الفهم والدليل، يُبنى درسًا بعد درس، لا على التقليد وحده.",
      p3_t: "إلهام العطاء",
      p3_p: "العلم أمانة. من تعلّم شيئًا نافعًا علّمه أهله وجيرانه، وكان عونًا لمن حوله.",
      mi_how_t: "كيف يظهر ذلك في المكتبة",
      mi_how_1: "كل درس يحمل اسم سلسلته وتاريخ نشره.",
      mi_how_2: "الترجمات والنصوص موجودة للدروس التي تتوفر لها.",
      mi_how_3: "لا إعلانات ولا تتبع، ولا شيء يشغلك عن الدرس.",
      mi_how_4: "ترتيب السلاسل محفوظ، لأن الدرس خارج ترتيبه يضيّع الفائدة.",
      sh_en: "Sheikh Dr. Moustafa Kamel",
      sh_role: "دروسه وخطبه وسلاسله العلمية في مكتبة واحدة.",
      sh_series_t: "فهرس سلاسله في هذه المكتبة",
      sh_bio_t: "سيرته",
      sh_bio:
        "الشيخ الدكتور مصطفى سليمان كامل، حاصل على إجازة في حفظ القرآن الكريم وتجويده برواية حفص عن عاصم، ورواية قالون عن نافع، وإجازة في الحديث رواية ودراية. تخرج في كلية الشريعة والقانون بقسم القانون من جامعة الأزهر الشريف عام ١٩٩٢م، وقد أتم حفظ كتاب الله وهو في الحادية عشرة من عمره. حصل على درجة الماجستير في الفقه المقارن في الزواج برؤية مقاصدية عام ٢٠١٣م، ثم نال درجة الدكتوراه في الفقه المقارن بأطروحة عنوانها «الفرقة بين الزوجين في الشريعة الإسلامية وقانون الأسرة الأمريكي في ولاية كاليفورنيا». خطب ودرّس في المساجد قبل تخرجه، وعمل محاميًا في مصر من عام ١٩٩٢م إلى عام ١٩٩٤م، ثم إمامًا وخطيبًا بوزارة الأوقاف المصرية من عام ١٩٩٤م إلى عام ١٩٩٩م، ثم أُحيل إلى عمل إداري هناك، وعمل بتدريس اللغة العربية والعلوم الشرعية. جاء إلى الولايات المتحدة الأمريكية عام ٢٠٠٣م، وعمل بمسجد الأنصار في كاليفورنيا، وهو إلى يومنا هذا إمام المركز الإسلامي.",
      lg_guest: "دخول كضيف",
      lg_guest_main: "المتابعة كضيف",
      lg_signup_link: "إنشاء حساب",
      lg_google: "المتابعة باستخدام Google",
      lg_or: "أو",
      lg_google_off: "الدخول باستخدام Google غير متاح الآن. استخدم بريدك الإلكتروني، أو تابع كضيف.",
      lg_google_cancel: "أُلغي الدخول باستخدام Google. يمكنك المحاولة مرة أخرى، أو استخدام بريدك الإلكتروني.",
      lg_google_fail: "لم ينجح الدخول باستخدام Google. تحقق من اتصالك وحاول مرة أخرى، أو استخدم بريدك الإلكتروني.",
      lg_google_wait: "جارٍ فتح الدخول باستخدام Google...",
      lg_signin_btn: "تسجيل الدخول",
      lg_signup_btn: "إنشاء حساب",
      lg_signin_title: "تسجيل الدخول",
      lg_signup_title: "إنشاء حساب جديد",
      lg_back: "رجوع",
      lg_email: "الدخول بالبريد الإلكتروني",
      lg_email_l: "البريد الإلكتروني",
      lg_pass_l: "كلمة المرور",
      lg_submit: "تسجيل الدخول",
      lg_noconfig:
        "هذه الميزة غير متاحة حالياً. يرجى استخدام خيار الضيف أو التحقق لاحقاً.",
      lg_signedin: "مسجل الدخول باسم: {email}",
      lg_signout: "تسجيل الخروج",
      lg_bad: "بيانات الدخول غير صحيحة",
      lg_create: "إنشاء الحساب",
      lg_to_signup: "ليس لديك حساب؟ أنشئ حسابًا",
      lg_to_signin: "لديك حساب؟ سجّل الدخول",
      lg_confirm_l: "تأكيد كلمة المرور",
      lg_mismatch: "كلمتا المرور غير متطابقتين",
      lg_short: "كلمة المرور قصيرة جدًا، ٦ أحرف على الأقل",
      lg_checkmail: "تحقق من بريدك الإلكتروني لتأكيد حسابك",
      lg_unconfirmed:
        "هذا البريد غير مؤكد بعد. تحقق من بريدك أو أعد إرسال رسالة التأكيد.",
      lg_resend: "إعادة إرسال رسالة التأكيد",
      lg_resent: "أُعيد إرسال رسالة التأكيد. تحقق من بريدك.",
      lg_forgot: "نسيت كلمة المرور؟",
      lg_reset_sent:
        "تحقق من بريدك الإلكتروني للحصول على رابط إعادة تعيين كلمة المرور",
      lg_need_email: "أدخل بريدك الإلكتروني أولاً",
      lg_reset_title: "تعيين كلمة مرور جديدة",
      lg_new_pass_l: "كلمة المرور الجديدة",
      lg_new_pass_c_l: "تأكيد كلمة المرور الجديدة",
      lg_reset_submit: "تعيين كلمة المرور",
      lg_reset_done: "تم تحديث كلمة المرور. يمكنك الآن تسجيل الدخول.",
      lg_reset_bad:
        "تعذّر تحديث كلمة المرور. قد يكون الرابط منتهيًا؛ اطلب رابطًا جديدًا من صفحة الدخول.",
      lg_registered: "هذا البريد مسجل بالفعل. جرّب تسجيل الدخول.",
      lg_signup_fail: "تعذّر إنشاء الحساب. تحقق من البيانات وحاول مجددًا",
      tm_title: "شروط الاستخدام",
      pv_title: "الخصوصية",
      legal_updated: "آخر تحديث: 4 ديسمبر 2026",
      legal_ver: "الإصدار {v}",
      legal_see: "انظر أيضًا:",
      legal_home: "عودة إلى الصفحة الرئيسية للمكتبة",
      legal_contact_t: "التواصل",
      tm_contact_p: "للأسئلة عن هذه الشروط:",
      pv_contact_p: "للأسئلة عن الخصوصية:",
      legal_agree_t: "موافقتكم",
      legal_agree_p:
        "أنتم مسجلون الدخول. وافقوا هنا لمتابعة استخدام خصائص الحساب.",
      lg_terms_a: "أوافق على",
      lg_terms_b: " و",
      lg_terms_c: ".",
      lg_terms_need:
        "يرجى وضع علامة في المربع للموافقة على الشروط والخصوصية قبل إنشاء الحساب.",
      tb_text:
        "لدينا شروط استخدام جديدة وصفحة خصوصية جديدة. نرجو قراءتهما والموافقة لمتابعة استخدام خصائص الحساب. وتبقى القراءة مفتوحة في كل حال.",
      tb_agree: "أوافق",
      tb_later: "ليس الآن",
      ac_terms_t: "نرجو الموافقة للمتابعة",
      ac_terms_p:
        "لاستخدام خصائص الحساب، كإحصاءات التقدم والاختبارات والتذكيرات، وافقوا على شروط الاستخدام وصفحة الخصوصية. وتبقى القراءة والمشاهدة والكتب والدروس المحفوظة مفتوحة دون موافقة.",
      ab_legal_t: "الشروط والخصوصية",
      ab_legal_p:
        "قواعد استخدام هذه المكتبة بكلمات بسيطة، وما تجمعه من بيانات.",
      tm_intro:
        "مرحبًا بكم في مكتبة فضيلة الشيخ الدكتور مصطفى كامل. هذه الشروط هي قواعد استخدام هذا الموقع بكلمات بسيطة وواضحة. نرجو قراءتها قبل إنشاء حساب. ويمكنكم القراءة والمشاهدة كضيوف دون حساب.",
      tm_1_t: "ما هذا الموقع",
      tm_1_p:
        "هذا الموقع أرشيف مجاني لدروس فضيلة الشيخ الدكتور مصطفى كامل وخطبه وكتبه، مرتّب ليتيسّر على الطالب أن يجد الدرس ويتابعه في موضعه. يديره صاحب الموقع خدمةً للمتعلمين. وليس الموقع متجرًا، ولا شيء فيه للبيع.",
      tm_2_t: "الاستخدام المجاني",
      tm_2_p:
        "القراءة والمشاهدة وتنزيل الكتب للتعلم الشخصي مجانًا. ولكم أن تشاركوا روابط الدروس والكتب مع الأهل والأصدقاء، ونشجعكم على ذلك. ونرجو مشاركة الرابط نفسه، ليصل غيركم إلى الدرس في موضعه وترتيبه.",
      tm_3_t: "الحسابات",
      tm_3_p:
        "الحساب اختياري. وهو يجعل الموقع يعرف بريدكم ويحفظ موضعكم على هذا الجهاز. فإذا أنشأتم حسابًا:",
      tm_3_1: "استخدموا بريدًا إلكترونيًا يخصكم، واكتبوا بيانات صحيحة.",
      tm_3_2: "الحساب الواحد لشخص واحد. فلا تشاركوا حسابكم مع غيركم.",
      tm_3_3:
        "احفظوا كلمة المرور جيدًا. فأنتم مسؤولون عما يحدث من خلال حسابكم. وأخبرونا فورًا إن ظننتم أن غيركم يستخدمه.",
      tm_3_4:
        "الحسابات للبالغين. والأطفال مرحّب بهم أن يقرؤوا ويشاهدوا مع أهلهم كضيوف.",
      tm_3_end:
        "ولنا أن نوقف حسابًا يسيء استخدام الموقع أو نحذفه، كمن يرسل رسائل مزعجة، أو يهاجم الموقع، أو ينتحل شخصية غيره. وتبقى القراءة كضيف مفتوحة للجميع.",
      tm_4_t: "الدروس والكتب",
      tm_4_p:
        "الدروس والخطب والكتب ملك لفضيلة الشيخ الدكتور مصطفى كامل ولأصحاب الحقوق فيها. ويعرضها هذا الموقع للتعلم الشخصي. فلا يجوز بيعها، ولا نسبتها إلى غير صاحبها، ولا تغييرها بما يبدّل معناها. ومن اقتبس منها اقتباسًا يسيرًا للتعليم أو الكتابة فليذكر اسم الشيخ وليضع رابط الدرس أو الكتاب.",
      tm_5_t: "تعلّم، لا فتوى شخصية",
      tm_5_p:
        "تُعرض الدروس كما علّمها الشيخ. وقد تقع أخطاء في النصوص المصاحبة والترجمات، فراجعوا التسجيل نفسه عند الحاجة إلى التحقق. وهذا الأرشيف للتعلّم، وليس خدمة إفتاء، والدرس ليس حكمًا لحالكم الخاصة. فمن احتاج حكمًا في مسألته فليسأل عالمًا مؤهلًا يسمع حاله كاملة.",
      tm_6_t: "الخدمة قد تتغير أو تتوقف",
      tm_6_p:
        "هذه خدمة مجانية. فقد تُضاف دروس وكتب وخصائص، وقد تتغير أو تُحذف، وقد يتوقف الموقع مؤقتًا أو نهائيًا. ولا نعد بأن الموقع متاح في كل وقت. وتقدّمكم ودروسكم المحفوظة على جهازكم، فمسح بيانات المتصفح قد يمحوها.",
      tm_7_t: "تغيير هذه الشروط",
      tm_7_p:
        "إذا تغيرت هذه الشروط حدّثنا هذه الصفحة وتاريخها. وإذا كان التغيير مهمًا لأصحاب الحسابات، طلب منكم الموقع الموافقة من جديد قبل استخدام خصائص الحساب. وتبقى القراءة مفتوحة في كل حال.",
      pv_intro:
        "تبيّن هذه الصفحة بكلمات بسيطة ما يجمعه هذا الموقع، وما لا يجمعه، والخدمات الأخرى التي تصلها بيانات عند استخدامكم لها. وهي مطابقة لطريقة بناء الموقع فعلًا.",
      pv_1_t: "ما نجمعه عند إنشاء الحساب",
      pv_1_1: "بريدكم الإلكتروني.",
      pv_1_2: "تاريخ إنشاء الحساب.",
      pv_1_3:
        "سجل موافقتكم على شروط الاستخدام وصفحة الخصوصية، مع التاريخ والإصدار الذي وافقتم عليه.",
      pv_1_end:
        "وتُرسَل كلمة المرور إلى Supabase، وهي الخدمة التي تدير تسجيل الدخول في هذا الموقع. ولا يحفظ هذا الموقع كلمة مروركم أبدًا. ولا نطلب اسمكم ولا رقم هاتفكم ولا عنوانكم ولا بيانات دفع، لأن الموقع لا يحتاج شيئًا من ذلك.",
      pv_2_t: "ما يبقى على جهازكم",
      pv_2_p:
        "يبقى تقدّمكم في التعلم في متصفحكم على هذا الجهاز: الدروس المحفوظة، وموضع توقفكم في كل درس، والدروس المتمة، ومجموع وقت المشاهدة، ونتائج الاختبارات، والتذكيرات التي كتبتموها، واختياراتكم للغة والألوان وهدوء الحركة والترتيب. ويحفظ الموقع أيضًا رمز دخول ليبقى دخولكم قائمًا، وعلامات قصيرة العمر لهذه الزيارة، كأن يُعرَف أنكم تجاوزتم صفحة الافتتاح. ولا يُرسَل شيء من ذلك إلينا. ومسح بيانات هذا الموقع من المتصفح يمحوها. ولا ينتقل التقدّم بين الأجهزة اليوم. فإن أُضيفت المزامنة يومًا حدّثنا هذه الصفحة أولًا وبيّنا ما سيُحفظ على الحساب قبل أن تبدأ.",
      pv_3_t: "ما لا نجمعه",
      pv_3_p: "نحرص على جمع أقل قدر ممكن:",
      pv_3_1: "لا إعلانات، ولا أدوات تتبّع إعلانية.",
      pv_3_2: "لا أدوات تحليل أو تتبّع يديرها هذا الموقع.",
      pv_3_3: "لا نبيع بياناتكم ولا نؤجرها، ولا نشاركها للتسويق.",
      pv_3_4: "لا نطلب موقعكم ولا جهات اتصالكم ولا صوركم ولا ملفاتكم.",
      pv_3_end:
        "ولا يضع الموقع نفسه أي ملفات تعريف ارتباط. وككل موقع، تحتفظ الخدمات التي توصّل الصفحات والفيديو والملفات بسجلات تقنية أساسية للطلبات، كالوقت وعنوان الشبكة الذي جاء منه الطلب. وهذه السجلات تخص تلك الخدمات وتخضع لسياساتها.",
      pv_4_t: "خدمات أخرى تصلها بيانات عند استخدامكم لها",
      pv_4_p: "تشغّل خدمات معروفة أجزاء من هذا الموقع:",
      pv_4_1:
        "تدير Supabase الحسابات. فيصلها بريدكم وكلمة مروركم عند إنشاء الحساب أو تسجيل الدخول، وتحفظ سجل حسابكم.",
      pv_4_2:
        "يشغّل يوتيوب (Google) الدروس في هذا الموقع. فتُحمَّل صور الدروس من يوتيوب. وعند تشغيل الدرس يبثّه يوتيوب وقد يضع ملفات تعريف ارتباط خاصة به ويجمع بيانات مشاهدة وفق سياسة Google. ونستخدم مضيف يوتيوب المعزّز للخصوصية، وهو يحدّ من ملفات يوتيوب قبل التشغيل، لكننا لا نتحكم فيما تفعله Google بعد ذلك.",
      pv_4_3:
        "توصّل jsDelivr وGitHub ملفات الكتب. فعند قراءة كتاب أو تنزيله يأتي الملف من إحداهما، وترى الطلب.",
      pv_4_4: "توصّل الشركة المستضيفة لهذا الموقع صفحاته وترى طلبات الصفحات.",
      pv_4_end:
        "وترى كل خدمة من هذه عنوان الشبكة وبيانات المتصفح للطلبات التي تخدمها. ونستخدمها لتشغيل الموقع فقط: الحسابات والدروس والكتب والصفحات.",
      pv_5_t: "أين تعيش البيانات، وإلى متى",
      pv_5_p:
        "تعيش بيانات الحساب في مشروع Supabase الخاص بالموقع. وتعيش بيانات الجهاز في متصفحكم حتى تمسحوها. وتعيش الفيديوهات على يوتيوب وملفات الكتب على GitHub وjsDelivr. ونحتفظ بحسابكم حتى تطلبوا حذفه. وقد تحتفظ الخدمات المذكورة بنسخ احتياطية مدةً وفق سياساتها.",
      pv_6_t: "حذف الحساب، أو السؤال عن بياناتكم",
      pv_6_p:
        "لا يوجد زر حذف في الموقع اليوم. ولحذف حسابكم أرسلوا بريدًا من بريد الحساب إلى عنوان التواصل أدناه واطلبوا الحذف. وسيحذف المالك الحساب وسجله ويرد عليكم بالتأكيد. ولكم العنوان نفسه للسؤال عما نحتفظ به عنكم أو لتصحيحه. ولمحو ما على جهازكم سجّلوا الخروج وامسحوا بيانات هذا الموقع من إعدادات المتصفح.",
      pv_7_t: "الأطفال",
      pv_7_p:
        "هذه المكتبة تعليم ديني لجمهور عام. والحسابات مقصودة للبالغين. ويجوز للأطفال أن يقرؤوا ويشاهدوا مع أهلهم كضيوف. فإن ظننتم أن طفلًا أنشأ حسابًا فتواصلوا معنا وسنحذفه.",
      pv_8_t: "التغييرات",
      pv_8_p:
        "إذا تغيرت هذه الصفحة حدّثناها هنا وغيّرنا تاريخها. وإذا كان التغيير مهمًا لأصحاب الحسابات، طلب منكم الموقع الموافقة من جديد قبل استخدام خصائص الحساب.",
      pb_yt: "مشاهدة على يوتيوب داخل التطبيق",
      pb_hosted: "النسخة المستضافة",
      pb_local: "الملف المحلي",
      pb_local_no: "الملف المحلي غير متاح",
      pb_yt_no: "يوتيوب غير متاح، جرب الملف المحلي",
      pb_hosted_no: "النسخة المستضافة غير متاحة بعد",
      pb_full: "ملء الشاشة",
      sv_title: "دروسك المحفوظة",
      sv_lede: "كل درس تحفظه يظهر هنا، جاهزًا حين تعود.",
      bk_nav: "الكتب",
      bk_title: "كتب الشيخ",
      bk_lede: "كتب الشيخ ورسائله، كاملة للقراءة.",
      bk_cover_lib: "مكتبة الشيخ مصطفى كامل",
      bk_all: "الكل",
      bk_details: "تفاصيل الكتاب",
      bk_read: "اقرأ",
      bk_open: "افتح الملف",
      bk_part: "الجزء {n}",
      comma: "، ",
      bk_parts: "الأجزاء",
      bk_installed: "متاح في التطبيق المثبت",
      bk_word: "ملف Word، يفتح في برنامج معالجة النصوص على جهازك.",
      bk_missing: "الملف غير موجود في مجلد books على هذا الجهاز.",
      bk_other_en: "متوفر أيضًا بالإنجليزية",
      bk_other_ar: "متوفر أيضًا بالعربية",
      bk_back: "عودة إلى الكتب",
      bk_from_sheikh: "كتبه",
      bk_cat_all: "كل الموضوعات",
      bk_none: "لا كتب في هذا الموضوع بهذه اللغة.",
      bk_show_all: "عرض كل الكتب",
      bk_more_cat: "المزيد في هذا الموضوع",
      bk_src_ms: "المخطوطة المصدر (Word)",
      bk_grp_line: "{g} عملًا · {b} كتاب",
      bk_open_group: "عرض الأجزاء والنسخ",
      sv_empty: "لم تحفظ أي درس بعد. اضغط النجمة على أي درس ليظهر هنا.",
    },
    en: {
      skip: "Skip to content",
      brand_sub: "An offline library of lessons",
      nav_home: "Home",
      nav_library: "Library",
      nav_start: "Where to Start",
      nav_saved: "Saved",
      nav_about: "About",
      theme: "Colours",
      th_emerald: "Emerald",
      th_parchment: "Parchment",
      th_midnight: "Midnight",
      th_sand: "Sand",
      th_sunset: "Sunset",
      th_puredark: "True black",
      calm: "Calm motion",
      rec_play: "Play recitation",
      rec_pause: "Pause",
      rec_replay: "Replay from the start",
      rec_mute: "Mute",
      rec_unmute: "Unmute",
      rec_vol: "Volume",
      rec_none: "Recitation is not included in this edition.",
      rec_ready: "Ready: Ta Ha 20:114, {reciter}.",
      rec_playing: "Now reciting: Ta Ha 20:114, {reciter}",
      rec_blocked: "Playback did not start. Press play again.",
      foot_note:
        "Everything here runs from this computer, with no internet and no tracking.",
      hero_title: "The Library of Sheikh Dr. Moustafa Kamel",
      hero_promise:
        "Trusted lessons, ordered in series, on this computer, working without internet.",
      search_ph: "Search lessons and series...",
      search_go: "Search",
      browse: "Browse the Library",
      go_start: "Where to Start",
      live_watch: "Watch live on YouTube",
      r_continue_e: "Your lessons",
      r_continue: "Continue where you left off",
      r_begin_e: "Begin",
      r_begin: "Your first lesson",
      r_days_e: "A steady pace",
      r_days: "Foundations in 40 days",
      r_days_p:
        "Twenty to thirty minutes a day, in the order scholars have always taught.",
      see_days: "See all 40 days",
      r_pillars_e: "Six pillars",
      r_pillars: "The pillars of learning",
      r_pillars_p:
        "The Qur'an first, then beliefs, worship, the Prophet's life, character, and the deeper sciences.",
      r_featured_e: "Chosen by the library",
      r_featured: "Featured series",
      r_occ_e: "Outside the graded path",
      r_occ_p:
        "Friday sermons, open lessons and occasions, to listen to at any time.",
      see_all: "See all",
      prev: "Previous",
      next: "Next",
      sheikh_short: "Sheikh Moustafa Kamel",
      sheikh_full: "Sheikh Dr. Moustafa Kamel",
      imad: "Dr. Imad Bayoun",
      guests: "Guest speakers",
      open_series: "Open the series",
      play: "Play",
      resume: "Resume",
      save: "Save",
      unsave: "Remove from Saved",
      toast_saved: "Saved to your list",
      toast_removed: "Removed from your list",
      langs: "Languages & Text",
      published: "Published {d}",
      no_series: "Not in a series",
      cat_videos: "Recorded lessons",
      cat_streams: "Live streams",
      cat_shorts: "Shorts",
      lib_title: "Library",
      lib_series: "All series",
      lib_all: "All lessons",
      lib_loose: "Lessons outside a series",
      lib_prog: "In progress",
      lib_saved: "Saved",
      all: "All",
      sort: "Sort",
      s_order: "Series order",
      s_catalog: "Library order",
      s_az: "A to Z",
      s_most: "Most lessons",
      s_new: "Newest",
      s_old: "Oldest",
      s_long: "Longest",
      s_short: "Shortest",
      match_lessons: "Lessons matching your search: {n}.",
      show_lessons: "Show them",
      search_h: "Search results",
      nothing: "Nothing matches. Try a shorter word.",
      none_series: "No series match.",
      show_lessons_btn: "Show the matching lessons",
      clear: "Clear search",
      more_cards: "Show more",
      chunk_none: "No matches.",
      chunk_all: "All matches shown.",
      chunk_counts: "{shown} shown, {remaining} remaining.",
      nofolder_t: "The videos are not on this computer right now",
      nofolder_p: "You can browse the catalogue and read the texts. To watch, place the “videos” folder next to the library's main folder.",
      hide: "Hide",
      mark_done: "Mark as watched",
      marked_done: "Watched",
      days_end: "You finished the forty days. Begin again, or choose any series.",
      days_again: "Start again",
      scope_lib: "This field searches the whole library.",
      scope_to_pl: "Search only this series",
      scope_pl: "This field searches this series.",
      scope_to_lib: "Search the whole library",
      pl_start: "Start with the earliest lesson",
      pl_resume: "Resume where you left off",
      pl_hours: "Total time {h}",
      back_lib: "Library",
      back_series: "Back to the series",
      ls_series: "Lessons in this series",
      ls_all_series: "Open the series page",
      ls_prev: "Previous lesson",
      ls_next: "Next lesson",
      share: "Share",
      share_series: "Share this series",
      share_lesson: "Share this lesson",
      share_book: "Share this book",
      share_text_series: "Listen to this series: {title}",
      share_text_lesson: "Listen to this lesson: {title}",
      share_text_book: "Read this book: {title}",
      share_hint: "Or copy the link and paste it into any app you use.",
      share_copy: "Copy link",
      share_copied: "Link copied",
      share_copy_fail: "Copy the link shown",
      share_wa: "WhatsApp",
      share_tg: "Telegram",
      share_email: "Email",
      share_sms: "Text message",
      ls_resume_at: "Resume from {t}",
      cap_ar: "Arabic captions",
      cap_en: "English captions",
      tx_title: "Text of the lesson",
      tx_hint: "Tap any line to go to that moment in the lesson.",
      tx_loading: "Loading the text...",
      tx_fail:
        "The full text of this lesson is not on the web version. If this lesson has subtitles, turn them on in the YouTube player while you watch.",
      // fix4: see the Arabic note above.
      tx_fail_cap:
        "The full text of this lesson is not on the web version. Subtitles are on in the YouTube player above. Follow along there.",
      tx_fail_nocap:
        "The full text of this lesson is not on the web version, and this lesson has no subtitles on YouTube either.",
      cap_fail: "Captions are not available for this lesson.",
      open_file: "Open in another player",
      err_404: "This lesson's video is not on this computer.",
      err_details: "Details",
      err_where:
        "It should be inside the “videos” folder in your library folder:",
      err_nofolder:
        "The “videos” folder was not found next to the library's main folder.",
      err_format: "This video did not play here. Try the VLC app.",
      dlg_captions: "Watch with captions",
      dlg_read: "Read along",
      lang_ar: "Arabic",
      lang_en: "English",
      close: "Close",
      p_quran: "Qur'an: Recitation and Understanding",
      p_beliefs: "Beliefs",
      p_worship: "Worship",
      p_seerah: "Seerah and the Companions",
      p_character: "Character and Purification of the Heart",
      p_deeper: "Deeper Sciences",
      p_occasions: "Sermons and occasions",
      d_quran:
        "Correct recitation first, then the meanings and tafsir of the verses.",
      d_beliefs:
        "What a Muslim believes, in plain words: faith in Allah, His names and attributes, and the pillars of faith.",
      d_worship:
        "Purification, prayer, fasting, zakat and hajj, each learned as it arrives.",
      d_seerah:
        "The life of the Prophet ﷺ and his Companions, and what we learn from it.",
      d_character:
        "Honesty, mercy and good manners, and cleansing the heart of envy and pride.",
      d_deeper:
        "Legal theory, hadith terminology and hadith commentary, with Arabic as the tool of study.",
      d_occasions: "Friday sermons, open lessons and occasions.",
      lv_beginner: "Beginner",
      lv_intermediate: "Intermediate",
      lv_advanced: "Advanced",
      st_kicker: "Where to Start",
      st_title: "A clear path for beginners",
      st_title_i: "A clear path for intermediate learners",
      st_title_a: "A clear path for advanced learners",
      st_lede:
        "You do not need to choose from thousands of lessons. Start with one session, then follow the steps in order.",
      st_first_tag: "Your first session",
      st_first_t: "Start here, with one lesson",
      st_first_p:
        "One short lesson to begin with today, chosen for its topic and length.",
      st_watch: "Watch now",
      st_q_t: "Which one sounds like you?",
      st_q_p: "Pick one question and begin at the step it points to.",
      q_a_t: "New to Islam, or coming back to it?",
      q_a_p:
        "Begin with the Qur'an: how to read it, then what its verses mean.",
      q_b_t: "You pray, and want to understand more?",
      q_b_p:
        "Meet the life of the Prophet ﷺ, the example for everything you have learned.",
      q_c_t: "You read Arabic, and want depth?",
      q_c_p:
        "The deeper sciences and their tools, once the first five steps are settled.",
      sort_from: "Begin at step {n}",
      sort_first: "First series:",
      sort_time: "Time for this step's series: {h}",
      st_path_t: "The path in six steps",
      st_path_n: "The path in {n} steps",
      // fix4: singular for one step ("The path in 1 steps" was wrong).
      st_path_1: "The path in {n} step",
      st_path_p: "The library's suggested series for each step.",
      pre_label: "Before this:",
      pre_1:
        "Nothing. Knowing the Arabic letters helps with tajweed; the tafsir lessons stand on their own.",
      pre_2: "Nothing. You only need the wish to learn what Muslims believe.",
      pre_3: "The basics of belief from step 2.",
      pre_4: "Steps 1 to 3 help, but are not required.",
      pre_5: "Steps 1 to 4 give you the foundation.",
      pre_6: "Finish steps 1 to 5 first.",
      step_total: "Step total: {n} · {h}",
      arabic_k: "Arabic",
      arabic_v:
        "Grammar (i'rab) is taught alongside memorisation and tajweed in:",
      done_tick: "Done",
      days_prog: "{d} of {t} days done",
      day_n: "Day {n}",
      st_skip_t: "What not to start with",
      st_skip_p:
        "Do not start with fine points of disagreement in fiqh, or with a full commentary of the Qur'an from cover to cover. Those come later.",
      st_stuck_t: "If you get stuck",
      st_stuck_p:
        "Watch the lesson again, read its text if there is one, and ask a teacher you trust where you live. This library does not answer personal questions.",
      st_rhythm_t: "A suggested rhythm",
      st_rhythm_p: "One lesson a day, twenty to thirty minutes.",
      tab_about: "About the library",
      tab_mission: "Mission",
      tab_sheikh: "The Sheikh",
      ab_title: "What is this library?",
      ab_lede:
        "An organised archive of the Sheikh's lessons, stored on your computer and working without internet.",
      ab_is_t: "What it is, and what it is not",
      ab_is_p:
        "A video library that gathers the lessons of Sheikh Dr. Moustafa Kamel into ordered series, so you can learn calmly and in order.",
      ab_not_p:
        "It is not a fatwa service, not a social platform, and not a replacement for a living teacher.",
      ab_why_t: "Why it exists",
      ab_why_p:
        "The lessons are many and scattered, links can disappear, and the internet is not always there. Here they are in one place, in their order.",
      ab_order_t: "How it is arranged",
      ab_order_p:
        "The series follow the order scholars have always taught: the Qur'an first, then beliefs, worship, the Prophet's life, character, and the deeper sciences. Friday sermons and occasions have their own collection.",
      ab_src_t: "Sources and method",
      ab_src_p:
        "Lesson titles, dates and their order inside each series are shown exactly as in the original archive, with nothing rewritten. Captions and texts appear only for lessons that have them.",
      ab_off_t: "How it works offline",
      ab_off_p:
        "The library runs from a folder on your computer. No account, no adverts, no tracking. Your progress and saved lessons stay in this browser on this computer only.",
      ab_credit_t: "Credits",
      ab_credit_p:
        "All fonts are openly licensed (SIL Open Font License 1.1): Amiri Quran and Amiri for the verse and headings, Noto Sans Arabic for text, Reem Kufi for the emblem. The recitation of Ta Ha 20:114 rotates among Mohamed Siddiq El-Minshawi, Abdul Basit Abdus-Samad, Mahmoud Khalil Al-Husary, Mustafa Ismail, and Hassan Saleh, changing with each visit. Recordings via EveryAyah and mp3quran.net; source details are in RECITERS.md with the site files.",
      ab_details: "Library details",
      det_lessons: "Lessons in the catalogue",
      det_folder: "The “videos” folder",
      det_found: "Found ({n})",
      det_missing: "Not found next to the library",
      det_unknown: "Cannot be checked when the library is opened this way",
      det_edition: "Edition",
      mi_title: "Why we keep these lessons",
      mi_lede:
        "So that a student learns the religion from the Qur'an and Sunnah first, through a scholar, in a clear order.",
      p1_t: "Dismantle doubts",
      p1_p: "A calm answer, with evidence from the Qur'an and Sunnah, to the questions and doubts people meet today.",
      p2_t: "Nurture conviction",
      p2_p: "Faith built on understanding and evidence, one lesson at a time, not on imitation alone.",
      p3_t: "Inspire contribution",
      p3_p: "Knowledge is a trust. Whoever learns something beneficial teaches it to family and neighbours, and becomes a help to those around them.",
      mi_how_t: "How this shows in the library",
      mi_how_1: "Every lesson carries its series name and its publishing date.",
      mi_how_2: "Captions and texts are there for the lessons that have them.",
      mi_how_3:
        "No adverts and no tracking, nothing pulling you away from the lesson.",
      mi_how_4:
        "Series order is kept, because a lesson out of order loses its benefit.",
      sh_en: "Sheikh Dr. Moustafa Kamel",
      sh_role:
        "His lessons, sermons and scholarly series, gathered in one library.",
      sh_series_t: "Index of his series in this library",
      sh_bio_t: "His life and work",
      sh_bio:
        "Sheikh Dr. Moustafa Suleiman Kamel holds ijazas in Quran memorization and tajweed according to the riwaya of Hafs an Asim and Qalun an Nafi, as well as an ijaza in hadith narration and understanding. He graduated from Al-Azhar University in 1992 with a degree in Sharia and Law, having completed his memorization of the Quran at the age of eleven. In 2013, he earned a Master's degree in comparative fiqh on marriage from a maqasid perspective, followed by a PhD in comparative fiqh with a dissertation entitled \"Dissolution of Marriage between Spouses in Islamic Sharia and American Family Law in California\". Before his graduation he preached and taught in mosques. He worked as a lawyer in Egypt from 1992 to 1994, then served as an Imam and Khatib for the Egyptian Ministry of Awqaf from 1994 to 1999, before being moved to administrative work there, and he taught Arabic language and the Islamic sciences. He came to the United States in 2003 and worked at Masjid Al-Ansar in California, where he remains to this day the Imam of the Islamic Center.",
      lg_guest: "Enter as Guest",
      lg_guest_main: "Continue as a guest",
      lg_signup_link: "Create account",
      lg_google: "Continue with Google",
      lg_or: "or",
      lg_google_off: "Google sign-in is not available right now. Use your email, or continue as a guest.",
      lg_google_cancel: "Google sign-in was cancelled. You can try again, or use your email.",
      lg_google_fail: "Google sign-in did not work. Check your connection and try again, or use your email.",
      lg_google_wait: "Opening Google sign-in...",
      lg_signin_btn: "Sign In",
      lg_signup_btn: "Sign Up",
      lg_signin_title: "Sign In",
      lg_signup_title: "Create Your Account",
      lg_back: "Back",
      lg_email: "Sign in with Email",
      lg_email_l: "Email Address",
      lg_pass_l: "Password",
      lg_submit: "Sign In",
      lg_noconfig:
        "This feature is currently unavailable. Please use the guest option or check back later.",
      lg_signedin: "Signed in as: {email}",
      lg_signout: "Sign Out",
      lg_bad: "Incorrect email or password",
      lg_create: "Create Account",
      lg_to_signup: "No account yet? Create one",
      lg_to_signin: "Already have an account? Sign in",
      lg_confirm_l: "Confirm Password",
      lg_mismatch: "Passwords do not match",
      lg_short: "Password is too short, at least 6 characters",
      lg_checkmail: "Check your email to confirm your account",
      lg_unconfirmed:
        "This email is not confirmed yet. Check your inbox or resend the confirmation email.",
      lg_resend: "Resend confirmation email",
      lg_resent: "Confirmation email resent. Check your inbox.",
      lg_forgot: "Forgot your password?",
      lg_reset_sent: "Check your email for the password reset link",
      lg_need_email: "Enter your email address first",
      lg_reset_title: "Set a new password",
      lg_new_pass_l: "New password",
      lg_new_pass_c_l: "Confirm new password",
      lg_reset_submit: "Set New Password",
      lg_reset_done: "Password updated. You can now sign in.",
      lg_reset_bad:
        "Could not update the password. The link may have expired; request a new one from the sign-in page.",
      lg_registered: "This email is already registered. Try signing in.",
      lg_signup_fail:
        "Could not create the account. Check the details and try again",
      tm_title: "Terms of Use",
      pv_title: "Privacy",
      legal_updated: "Last updated: 4 December 2026",
      legal_ver: "Version {v}",
      legal_see: "See also:",
      legal_home: "Back to the library home",
      legal_contact_t: "Contact",
      tm_contact_p: "Questions about these terms:",
      pv_contact_p: "Questions about privacy:",
      legal_agree_t: "Your agreement",
      legal_agree_p:
        "You are signed in. Agree here to keep using account features.",
      lg_terms_a: "I agree to the",
      lg_terms_b: " and the",
      lg_terms_c: " page.",
      lg_terms_need:
        "Please tick the box to agree to the Terms and Privacy before creating your account.",
      tb_text:
        "We have new Terms of Use and a new Privacy page. Please read them and agree to keep using account features. Reading stays open either way.",
      tb_agree: "I agree",
      tb_later: "Not now",
      ac_terms_t: "Please agree to continue",
      ac_terms_p:
        "To use account features, such as progress statistics, quizzes and reminders, please agree to the Terms of Use and the Privacy page. Reading, watching, books and saved lessons stay open without agreement.",
      ab_legal_t: "Terms and Privacy",
      ab_legal_p:
        "The plain rules for using this library, and what data it collects.",
      tm_intro:
        "Welcome to the library of Sheikh Dr. Moustafa Kamel. These terms are the plain rules for using this site. Please read them before you create an account. You can read and watch as a guest without an account.",
      tm_1_t: "What this site is",
      tm_1_p:
        "This site is a free archive of the lessons, sermons and books of Sheikh Dr. Moustafa Kamel, organised so students can find and follow them in order. It is run by the site owner as a service for learners. It is not a shop, and nothing here is for sale.",
      tm_2_t: "Free use",
      tm_2_p:
        "Reading, watching and downloading the books for your own learning is free. You may share links to lessons and books with family and friends, and we encourage you to do so. Please share the link itself, so others reach the lesson in its place and order.",
      tm_3_t: "Accounts",
      tm_3_p:
        "An account is optional. It lets the site greet you by your email and keep your place on this device. If you create one:",
      tm_3_1: "Use an email address that belongs to you, and give true details.",
      tm_3_2: "One account is for one person. Please do not share your account.",
      tm_3_3:
        "Keep your password safe. You are responsible for what happens through your account. Tell us at once if you think someone else is using it.",
      tm_3_4:
        "Accounts are for adults. Children are welcome to read and watch with their family as guests.",
      tm_3_end:
        "We may suspend or remove an account that abuses the site, for example by spamming, attacking the site, or pretending to be another person. Reading as a guest stays open.",
      tm_4_t: "The lessons and books",
      tm_4_p:
        "The lessons, sermons and books belong to Sheikh Dr. Moustafa Kamel and to their other rights holders. This site presents them for personal learning. You may not sell them, present them as your own work, or change them in a way that alters their meaning. Short quotations for teaching or writing should name the Sheikh and link back to the lesson or book.",
      tm_5_t: "Learning, not personal fatwa",
      tm_5_p:
        "Lessons are presented as the Sheikh taught them. Captions, transcripts and translations can contain mistakes, so check the recording itself when a point matters. This archive is for learning. It is not a fatwa service, and a lesson is not a ruling for your personal situation. For a personal ruling, ask a qualified scholar who can hear your full case.",
      tm_6_t: "The service may change or stop",
      tm_6_p:
        "This is a free service. Lessons, books and features may be added, changed or removed, and the site may pause or stop. We do not promise that the site will always be available. Your progress and saved lessons are kept on your device, so clearing your browser data can erase them.",
      tm_7_t: "Changes to these terms",
      tm_7_p:
        "If these terms change, we will update this page and its date. When a change matters for account holders, the site will ask you to agree again before you use account features. Reading stays open either way.",
      pv_intro:
        "This page says, in plain words, what this site collects, what it does not collect, and which other services receive data when you use them. It matches how the site is actually built.",
      pv_1_t: "What we collect when you create an account",
      pv_1_1: "Your email address.",
      pv_1_2: "The date your account was created.",
      pv_1_3:
        "A record that you agreed to the Terms and this Privacy page, with the date and the version you agreed to.",
      pv_1_end:
        "Your password is sent to Supabase, the service that runs sign-in for this site. This site never stores your password. We do not ask for your name, phone number, address or payment details, because the site has no use for them.",
      pv_2_t: "What stays on your device",
      pv_2_p:
        "Your learning progress stays in your browser on this device: saved lessons, where you stopped in each lesson, finished lessons, total watching time, quiz results, reminders you typed, and your language, colour, calm-motion and sorting choices. The site also keeps a sign-in token so you stay signed in, and short-lived flags for this visit, such as whether you already passed the opening page. None of this is sent to us. Clearing your browser site data erases it. Progress does not sync between devices today. If sync is ever added, we will update this page first and explain what will be stored on your account before it starts.",
      pv_3_t: "What we do not collect",
      pv_3_p: "We keep collection as small as we can:",
      pv_3_1: "No adverts, and no advertising trackers.",
      pv_3_2: "No analytics or tracking tools run by this site.",
      pv_3_3:
        "We do not sell or rent your data, and we do not share it for marketing.",
      pv_3_4: "We do not ask for your location, contacts, photos or files.",
      pv_3_end:
        "The site itself sets no cookies. Like every website, the services that deliver pages, videos and files keep basic technical logs of requests, such as the time and the network address the request came from. Those logs belong to those services and follow their own policies.",
      pv_4_t: "Other services that receive data when you use them",
      pv_4_p: "Known services run parts of this site:",
      pv_4_1:
        "Supabase runs accounts. It receives your email and password when you sign up or sign in, and it stores your account record.",
      pv_4_2:
        "YouTube (Google) plays the lessons on this website. Lesson pictures load from YouTube. When a lesson plays, YouTube streams it and may set its own cookies and collect viewing data under Google policy. We use the YouTube privacy-enhanced embed host, which limits YouTube cookies until playback, but we cannot control what Google does after that.",
      pv_4_3:
        "jsDelivr and GitHub deliver the book files. When you read or download a book, the file comes from one of them, and they see the request.",
      pv_4_4:
        "The company that hosts this site delivers its pages and sees page requests.",
      pv_4_end:
        "Each of these services sees the network address and browser details of the requests it serves. We use them only to run the site: accounts, lessons, books and pages.",
      pv_5_t: "Where data lives, and how long",
      pv_5_p:
        "Account data lives in the site Supabase project. Device data lives in your browser until you clear it. Videos live on YouTube and book files on GitHub and jsDelivr. We keep your account until you ask us to delete it. The providers above may keep backups for a time under their own policies.",
      pv_6_t: "Delete your account, or ask about your data",
      pv_6_p:
        "There is no delete button on the site today. To delete your account, email the contact address below from your account email address and ask for deletion. The owner will delete the account and its record and reply to confirm. You can use the same address to ask what data we hold about you or to correct it. To erase what is on your device, sign out and clear this site data in your browser settings.",
      pv_7_t: "Children",
      pv_7_p:
        "This library is religious education for a general audience. Accounts are intended for adults. Children may read and watch with their family as guests. If you believe a child created an account, contact us and we will delete it.",
      pv_8_t: "Changes",
      pv_8_p:
        "If this page changes, we will update it here and change its date. When a change matters for account holders, the site will ask you to agree again before you use account features.",
      pb_yt: "Watch on YouTube in-app",
      pb_hosted: "Hosted Version",
      pb_local: "Local File",
      pb_local_no: "Local file unavailable",
      pb_yt_no: "YouTube unavailable, try local file",
      pb_hosted_no: "Hosted version not available yet",
      pb_full: "Full screen",
      sv_title: "Your saved lessons",
      sv_lede: "Every lesson you save appears here, ready when you return.",
      bk_nav: "Books",
      bk_title: "The Sheikh's books",
      bk_lede: "His books and treatises, complete and ready to read.",
      bk_cover_lib: "Sheikh Moustafa Kamel Library",
      bk_all: "All",
      bk_details: "Book details",
      bk_read: "Read",
      bk_open: "Open file",
      bk_part: "Part {n}",
      comma: ", ",
      bk_parts: "Parts",
      bk_installed: "Available in the installed app",
      bk_word: "A Word file. It opens in the word processor on your computer.",
      bk_missing: "This file is not in the books folder on this computer.",
      bk_other_en: "Also available in English",
      bk_other_ar: "Also available in Arabic",
      bk_back: "Back to books",
      bk_from_sheikh: "His books",
      bk_cat_all: "All subjects",
      bk_none: "No books in this subject in this language.",
      bk_show_all: "Show all books",
      bk_more_cat: "More in this subject",
      bk_src_ms: "Source manuscript (Word)",
      bk_grp_line: "{g} works · {b} books",
      bk_open_group: "View parts & versions",
      sv_empty:
        "You have not saved a lesson yet. Press the star on any lesson and it will appear here.",
    },
  };
  // The website opens from a link, not from a folder on this computer
  // (wording from the v4 preview, without its "no account" line: v5 has sign-in).
  if (HOSTED) {
    Object.assign(S.ar, {
      brand_sub: "مكتبة دروس تفتح من هذا الرابط",
      foot_note: "هذه المكتبة تفتح من الرابط مباشرة، بلا إعلانات وبلا تتبع.",
      hero_promise: "دروس موثوقة، مرتبة في سلاسل، تفتحها من هذا الرابط أينما كنت.",
      ab_lede: "أرشيف منظم لدروس الشيخ، يفتح من هذا الرابط.",
      ab_off_t: "كيف تعمل هذه النسخة",
      ab_off_p:
        "تعمل هذه النسخة من المكتبة من هذا الرابط مباشرة. لا إعلانات، ولا تتبع. تقدمك ومحفوظاتك تبقى في هذا المتصفح على هذا الجهاز.",
    });
    Object.assign(S.en, {
      brand_sub: "A library of lessons, open from this link",
      foot_note: "This library opens straight from the link, with no adverts and no tracking.",
      hero_promise: "Trusted lessons, ordered in series, open from this link wherever you are.",
      ab_lede: "An organised archive of the Sheikh's lessons, open from this link.",
      ab_off_t: "How this copy works",
      ab_off_p:
        "This copy of the library runs straight from this link. No adverts, no tracking. Your progress and saved lessons stay in this browser on this device.",
    });
  }

  // Account page, quizzes and reminders (round 3, Nov 25 2026).
  Object.assign(S.ar, {
    ac_title: "حسابي",
    ac_lede: "تقدمك في المكتبة، محسوب من هذا المتصفح.",
    ac_guest: "سجّل الدخول لتتابع تقدمك.",
    ac_hours: "ساعات المشاهدة",
    ac_hours_note: "ساعات المشاهدة محسوبة منذ ٢٥ نوفمبر ٢٠٢٦.",
    ac_videos: "دروس شاهدتها",
    ac_series: "سلاسل بدأتها",
    ac_plan: "أيام الخطة",
    ac_overall: "نسبة الإنجاز",
    ac_of: "{d} من {t}",
    ac_pillars: "تقدمك في كل ركن",
    ac_level: "مستواك: {l}",
    ac_next_beginner: "للانتقال إلى المستوى المتوسط: أكمل ١٠ دروس واجتز اختبار المبتدئ.",
    ac_next_intermediate:
      "للانتقال إلى المستوى المتقدم: أكمل ٣٠ درسًا، واجتز اختبار المتوسط، وأتمّ أيام الخطة كلها.",
    ac_next_advanced: "بلغت المستوى المتقدم. واصل التعلّم واجتز اختبار المتقدم.",
    ac_summary: "شاهدت {v} من {t}، وأنهيت {d} من {n} يومًا في الخطة.",
    qz_title: "الاختبارات",
    qz_starter: "أسئلة أولية من محتوى المكتبة نفسها.",
    qz_take: "اختبار {l}",
    qz_submit: "أرسل الإجابات",
    qz_pass: "نجحت: {s} من {t}.",
    qz_fail: "لم تنجح: {s} من {t}. النجاح من ٧٠٪.",
    qz_right: "الإجابة الصحيحة: {a}",
    qz_retry: "أعد المحاولة",
    qz_last: "{l}: آخر نتيجة {s} من {t}، {d}",
    qz_q_pillar: "إلى أي ركن تنتمي سلسلة «{s}» في المكتبة؟",
    qz_q_level: "ما المستوى المحدد لسلسلة «{s}» في المكتبة؟",
    qz_q_day: "إلى أي ركن ينتمي اليوم {n} من الخطة؟",
    qz_q_days: "كم عدد أيام الخطة في الصفحة الرئيسية؟",
    qz_q_first: "من أي سلسلة الدرس الأول المقترح للمبتدئين؟",
    rm_title: "تذكيرات",
    rm_note: "تبقى في هذا المتصفح فقط، بلا بريد ولا خادم.",
    rm_text: "نص التذكير",
    rm_day: "اليوم",
    rm_add: "أضف تذكيرًا",
    rm_del: "احذف",
    rm_empty: "لا توجد تذكيرات بعد.",
    sy_title: "مزامنة التقدم",
    sy_loading: "جارٍ تحميل تقدمك...",
    sy_unsaved: "تعذّر حفظ التقدم على هذا الجهاز. حرّر مساحة، ثم أعد التحميل.",
    sy_local_only: "يُحفظ التقدم على هذا الجهاز فقط في هذا المتصفح. تحتاج المزامنة إلى متصفح أحدث.",
    sy_expired: "سجّل الدخول مجددًا لمزامنة التقدم. تقدمك على هذا الجهاز محفوظ.",
    sy_checking: "جارٍ التحقق من حسابك. ستستأنف المزامنة بعد لحظة.",
    sy_import_waiting: "تقدم من هذا الجهاز جاهز للاستيراد إلى حسابك.",
    sy_invalid: "تعذّرت مزامنة بعض التقدم. راجعه في حسابك.",
    sy_future: "حُفظ بعض التقدم بنسخة أحدث من الموقع. حدّث الموقع لمزامنته.",
    sy_paused: "المزامنة متوقفة الآن. تقدمك على هذا الجهاز محفوظ.",
    sy_syncing: "جارٍ مزامنة التقدم.",
    sy_synced: "تمت مزامنة التقدم.",
    sy_guest_saved: "يُحفظ تقدمك على هذا الجهاز. سجّل الدخول لمزامنته بين أجهزتك.",
    sy_privacy: "تقدمك خاص بحسابك: لا يقرأه عبر الموقع إلا أجهزة حسابك، ولا توجد في الموقع أي صفحة تعرض تقدمك للإدارة. يبقى وصول مشغّل الموقع إلى قاعدة البيانات مميزًا بحكم المنصة.",
    sy_import_offer: "وجدنا تقدمًا محفوظًا على هذا الجهاز قبل تسجيل دخولك. هل تريد إضافته إلى حسابك؟",
    sy_evidence_offer: "وجدنا تقدمًا محفوظًا على هذا الجهاز من نسخة أقدم من الموقع. هل تريد إضافته إلى حسابك؟",
    sy_import_btn: "إضافة إلى حسابي",
    sy_not_now: "ليس الآن",
    sy_review_title: "تقدم يحتاج إلى مراجعة:",
    sy_review_group: "مجموعة تغييرات مرتبطة",
    sy_review_hint: "لن تُرسل هذه العناصر مجددًا من تلقاء نفسها. غيّر العنصر بنفسك لينشأ إجراء جديد، أو انتظر مراجعة المشغّل للمجموعات المرتبطة.",
    sy_reason_generic: "لم يقبل الخادم هذا التغيير",
    sy_reason_value: "قيمة غير صالحة",
    sy_reason_version: "إصدار غير صالح",
    sy_reason_group: "مجموعة تغييرات غير مكتملة",
    sy_reason_group_review: "تحتاج إلى مراجعة المشغّل",
    sy_reason_position: "موضع تشغيل غير صالح",
    sy_reason_quiz: "نتيجة اختبار غير صالحة",
    sy_reason_watch: "وقت مشاهدة غير صالح",
    sy_reason_future: "حُفظ بنسخة أحدث من الموقع",
  });
  Object.assign(S.en, {
    ac_title: "My account",
    ac_lede: "Your progress in the library, counted in this browser.",
    ac_guest: "Sign in to track your progress.",
    ac_hours: "Hours watched",
    ac_hours_note: "Hours watched are counted from Nov 25, 2026.",
    ac_videos: "Videos watched",
    ac_series: "Series started",
    ac_plan: "Plan days",
    ac_overall: "Overall progress",
    ac_of: "{d} of {t}",
    ac_pillars: "Progress by pillar",
    ac_level: "Your level: {l}",
    ac_next_beginner: "To reach Intermediate: finish 10 lessons and pass the Beginner quiz.",
    ac_next_intermediate:
      "To reach Advanced: finish 30 lessons, pass the Intermediate quiz and finish every day of the plan.",
    ac_next_advanced: "You have reached Advanced. Keep learning, and take the Advanced quiz.",
    ac_summary: "You have watched {v} of {t}, and finished {d} of {n} plan days.",
    qz_title: "Quizzes",
    qz_starter: "Starter questions, drawn from the library's own content.",
    qz_take: "{l} quiz",
    qz_submit: "Submit answers",
    qz_pass: "Passed: {s} of {t}.",
    qz_fail: "Not passed: {s} of {t}. The pass mark is 70%.",
    qz_right: "Correct answer: {a}",
    qz_retry: "Try again",
    qz_last: "{l}: last result {s} of {t}, {d}",
    qz_q_pillar: 'Which pillar does the series "{s}" belong to in the library?',
    qz_q_level: 'Which level is the series "{s}" marked for in the library?',
    qz_q_day: "Which pillar does day {n} of the plan belong to?",
    qz_q_days: "How many days does the plan on the Home page have?",
    qz_q_first: "Which series is the suggested first lesson for beginners from?",
    rm_title: "Reminders",
    rm_note: "Kept in this browser only: no email, no server.",
    rm_text: "Reminder text",
    rm_day: "Day",
    rm_add: "Add reminder",
    rm_del: "Delete",
    rm_empty: "No reminders yet.",
    sy_title: "Progress sync",
    sy_loading: "Loading your progress...",
    sy_unsaved: "Progress could not be saved on this device. Free up space, then reload.",
    sy_local_only: "Progress is saved on this device only in this browser. Sync needs a newer browser.",
    sy_expired: "Sign in again to sync progress. Your progress on this device is saved.",
    sy_checking: "Checking your account. Sync will resume in a moment.",
    sy_import_waiting: "Progress from this device is ready to import to your account.",
    sy_invalid: "Some progress could not sync. Review it in your account.",
    sy_future: "Some progress was saved by a newer version of the site. Update to sync it.",
    sy_paused: "Sync is paused right now. Your progress on this device is saved.",
    sy_syncing: "Syncing progress.",
    sy_synced: "Progress synced.",
    sy_guest_saved: "Your progress is saved on this device. Sign in to sync it across your devices.",
    sy_privacy: "Your progress is private to your account: only your own devices can read it through the site, and no admin view of progress exists in the site. The site operator database access stays privileged by the platform.",
    sy_import_offer: "We found progress saved on this device from before you signed in. Add it to your account?",
    sy_evidence_offer: "We found progress saved on this device by an older version of the site. Add it to your account?",
    sy_import_btn: "Add to my account",
    sy_not_now: "Not now",
    sy_review_title: "Progress that needs review:",
    sy_review_group: "A linked set of changes",
    sy_review_hint: "These items are never resent on their own. Change the item yourself to make a new action, or wait for operator review of linked sets.",
    sy_reason_generic: "the server did not accept this change",
    sy_reason_value: "an invalid value",
    sy_reason_version: "an invalid version",
    sy_reason_group: "an incomplete set of linked changes",
    sy_reason_group_review: "needs operator review",
    sy_reason_position: "an invalid playback position",
    sy_reason_quiz: "an invalid quiz result",
    sy_reason_watch: "invalid watch time",
    sy_reason_future: "saved by a newer version of the site",
  });

  /* ---------- Storage: one wrapper, every key versioned. v1/v2 keys kept so the owner's data carries over. ---------- */
  const K = {
    fav: "archive-favorites-v4",
    prog: "archive-progress-v4",
    done: "archive-v2-done",
    recent: "archive-v2-recent",
    lang: "archive-v2-lang",
    theme: "archive-v2-theme",
    path: "archive-v2-path",
    tx: "archive-v2-text-cache",
    vol: "archive-v5-rec-vol",
    mute: "archive-v2-rec-mute",
    reciter: "archive-v5-reciter",
    calm: "archive-v3-calm",
    sort: "archive-v3-sort",
    days: "archive-v3-days",
    acct: "archive-v5-account",
    entered: "archive-v5-entered",
    oauthReturn: "archive-v5-oauth-return",
    providers: "archive-v5-providers",
    watch: "archive-v5-watch-sec",
    quiz: "archive-v5-quiz",
    rem: "archive-v5-reminders",
    terms: "archive-v5-terms",
    termsNo: "archive-v5-terms-declined",
  };
  var SY = null; // progress sync engine instance, wired after st init
  // Terms and Privacy version shown at sign-up and on the legal pages.
  // Bump this string (and the legal_updated wording) whenever the
  // approved legal text changes: account holders are asked again.
  const TERMS_VERSION = "2026-12-04.1";
  const LEGAL_CONTACT = "meroatschool@gmail.com";
  function load(k, d) {
    try {
      const v = JSON.parse(localStorage.getItem(k));
      return v == null ? d : v;
    } catch (_) {
      return d;
    }
  }
  function store(k, v) {
    if (SY && SY.isSync() && SY.isSyncKey(k)) {
      SY.safetyNet(k, v);
      return;
    }
    try {
      localStorage.setItem(k, JSON.stringify(v));
    } catch (_) {}
  }
  // Session memory: lasts for this tab's visit only, so a fresh visit starts over.
  function storeSession(k, v) {
    try {
      sessionStorage.setItem(k, JSON.stringify(v));
    } catch (_) {}
  }
  function loadSession(k, d) {
    try {
      const v = JSON.parse(sessionStorage.getItem(k));
      return v == null ? d : v;
    } catch (_) {
      return d;
    }
  }
  const SYNC_MODE = !!(
    navigator.locks && typeof navigator.locks.request === "function"
  );
  const st = {
    lang: load(K.lang, "en") === "en" ? "en" : "ar",
    theme: THEMES.includes(load(K.theme, "")) ? load(K.theme, "") : "emerald",
    fav: SYNC_MODE ? {} : load(K.fav, {}),
    prog: SYNC_MODE ? {} : load(K.prog, {}),
    done: SYNC_MODE ? {} : load(K.done, {}),
    recent: SYNC_MODE ? [] : load(K.recent, []),
    path: SYNC_MODE ? {} : load(K.path, {}),
    calm: !!load(K.calm, false),
    sort: load(K.sort, {}),
    days: SYNC_MODE ? {} : load(K.days, {}),
  };

/* ---------- Progress sync v8 (design-v8.md, client-implementation-plan.md) ----------
   One module, hand-rolled REST, no SDK. Ships gate-closed: the client
   probes progress_now and queues actions locally until the operator
   opens the rollout gate. Guest mode makes no progress network calls.
   Browsers without Web Locks run local-only, exactly as before. */
var SyncV8 = (function () {
  "use strict";

  var LOCK_NAME = "archive-progress-sync-v3";
  var BUILD_ID = "8.0.0";
  var KINDS = ["fav", "prog", "done", "recent", "path", "days", "quiz", "watch"];
  var MAX_VER = 9007199254740991;
  var K8 = {
    device: "archive-v8-device",
    owner: "archive-v8-owner",
    session: "archive-v8-session",
    journal: "archive-v8-journal",
    importJournal: "archive-v8-import-journal",
    index: "archive-v8-index",
    guest: "archive-v8-acct-guest",
    quarantine: "archive-v8-acct-quarantine",
    evidence: "archive-v8-evidence",
    legacySnapshot: "archive-v8-legacy-snapshot",
    acct: function (uid) {
      return "archive-v8-acct-" + uid;
    },
    tab: "archive-v8-tab",
  };

  function isObj(x) {
    return !!x && typeof x === "object" && !Array.isArray(x);
  }
  function isInt(x) {
    return typeof x === "number" && isFinite(x) && Math.floor(x) === x;
  }
  // SQL char_length counts Unicode code points; JS .length counts
  // UTF-16 units and overcounts astral characters. Bounds that
  // mirror SQL char_length checks use code-point counts.
  function charLen(s) {
    return Array.from(String(s)).length;
  }
  var utf8Encoder = null;
  function utf8Len(s) {
    try {
      if (!utf8Encoder) utf8Encoder = new TextEncoder();
      return utf8Encoder.encode(String(s)).length;
    } catch (_) {
      return String(s).length * 3;
    }
  }
  // Exact PostgreSQL pg_column_size(jsonb) for the value the wire
  // will carry, mirroring the SQL size bound byte for byte so the
  // client accepts exactly what SQL accepts. Layout (calibrated
  // against the rig database): 4-byte varlena header + 4-byte
  // container header + 4-byte JEntries (2 per object key, 1 per
  // array element) + key bytes in jsonb key order (length, then
  // bytes) + value data in the same order. Strings store raw
  // UTF-8 bytes; booleans and null store nothing; numerics store
  // the full numeric datum (4-byte varlena + 2-byte short or
  // 6-byte long header + 2 bytes per base-10000 digit); numeric
  // and container values are padded to 4-byte alignment relative
  // to their container start.
  function pgNumericSize(n) {
    var s = String(n);
    var exp = 0;
    var eAt = s.indexOf("e");
    if (eAt < 0) eAt = s.indexOf("E");
    var mantissa = s;
    if (eAt >= 0) {
      mantissa = s.slice(0, eAt);
      exp = parseInt(s.slice(eAt + 1), 10) || 0;
    }
    var dot = mantissa.indexOf(".");
    var intPart = dot < 0 ? mantissa : mantissa.slice(0, dot);
    var fracPart = dot < 0 ? "" : mantissa.slice(dot + 1);
    intPart = intPart.replace(/^[+-]/, "");
    var dscale = Math.max(0, fracPart.length - exp);
    var digs = (intPart + fracPart).replace(/^0+/, "");
    if (!digs) return 6; // numeric zero: varlena + short header
    var exp10 = exp - fracPart.length;
    var trimmed = digs.replace(/0+$/, "");
    exp10 += digs.length - trimmed.length;
    digs = trimmed;
    var shift = ((exp10 % 4) + 4) % 4;
    if (shift) {
      for (var z = 0; z < shift; z++) digs += "0";
      exp10 -= shift;
    }
    var ndigits = Math.ceil(digs.length / 4);
    var weight = ndigits - 1 + exp10 / 4;
    var shortForm = dscale <= 63 && weight >= -64 && weight <= 63;
    return 4 + (shortForm ? 2 : 6) + 2 * ndigits;
  }
  function pgJsonbValueArea(x, offset, depth) {
    // Returns {bytes, end} for one value stored at container
    // offset `offset`, including alignment padding.
    if (depth > 512) return null;
    if (x === null || typeof x === "boolean") return { bytes: 0, end: offset };
    if (typeof x === "number") {
      if (!isFinite(x)) return null;
      var pad = (4 - (offset % 4)) % 4;
      var sz = pad + pgNumericSize(x);
      return { bytes: sz, end: offset + sz };
    }
    if (typeof x === "string") {
      var sl = utf8Len(x);
      return { bytes: sl, end: offset + sl };
    }
    var csz = pgJsonbContainerSize(x, depth + 1);
    if (csz == null) return null;
    var cpad = (4 - (offset % 4)) % 4;
    return { bytes: cpad + csz, end: offset + cpad + csz };
  }
  function pgJsonbContainerSize(x, depth) {
    if (depth > 512) return null;
    if (Array.isArray(x)) {
      var total = 4 + 4 * x.length;
      var off = total;
      for (var i = 0; i < x.length; i++) {
        var a = pgJsonbValueArea(x[i], off, depth);
        if (!a) return null;
        total += a.bytes;
        off = a.end;
      }
      return total;
    }
    if (isObj(x)) {
      var keys = Object.keys(x).filter(function (k) {
        return x[k] !== undefined;
      });
      keys.sort(function (ka, kb) {
        var la = utf8Len(ka);
        var lb = utf8Len(kb);
        if (la !== lb) return la - lb;
        // jsonb orders equal-length keys by raw bytes, which is
        // code-point order; UTF-16 unit order differs for astral
        // keys, so compare code points.
        var pa = Array.from(ka);
        var pb = Array.from(kb);
        for (var ci = 0; ci < Math.min(pa.length, pb.length); ci++) {
          var da = pa[ci].codePointAt(0) - pb[ci].codePointAt(0);
          if (da) return da;
        }
        return pa.length - pb.length;
      });
      var sum = 4 + 8 * keys.length;
      var j;
      for (j = 0; j < keys.length; j++) sum += utf8Len(keys[j]);
      var ooff = sum;
      for (j = 0; j < keys.length; j++) {
        var av = pgJsonbValueArea(x[keys[j]], ooff, depth);
        if (!av) return null;
        sum += av.bytes;
        ooff = av.end;
      }
      return sum;
    }
    return null;
  }
  function pgJsonbSize(x) {
    if (!isObj(x) && !Array.isArray(x)) {
      var a = pgJsonbValueArea(x, 4, 0);
      if (!a) return Infinity;
      return 4 + 4 + 4 + a.bytes;
    }
    var c = pgJsonbContainerSize(x, 0);
    if (c == null) return Infinity;
    return 4 + c;
  }
  function clone(x) {
    return x == null ? x : JSON.parse(JSON.stringify(x));
  }
  function stableStringify(x) {
    if (x === null || typeof x !== "object") return JSON.stringify(x);
    if (Array.isArray(x))
      return "[" + x.map(stableStringify).join(",") + "]";
    var keys = Object.keys(x).sort();
    var parts = [];
    for (var i = 0; i < keys.length; i++) {
      if (x[keys[i]] === undefined) continue;
      parts.push(JSON.stringify(keys[i]) + ":" + stableStringify(x[keys[i]]));
    }
    return "{" + parts.join(",") + "}";
  }
  function deepEqual(a, b) {
    return stableStringify(a) === stableStringify(b);
  }
  function hashText(s) {
    var h = 5381;
    for (var i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0;
    return ("00000000" + h.toString(16)).slice(-8);
  }
  function uuid() {
    try {
      if (crypto && typeof crypto.randomUUID === "function")
        return crypto.randomUUID();
    } catch (_) {}
    var b = new Uint8Array(16);
    crypto.getRandomValues(b);
    b[6] = (b[6] & 15) | 64;
    b[8] = (b[8] & 63) | 128;
    var hex = "";
    for (var i = 0; i < 16; i++)
      hex += ("0" + b[i].toString(16)).slice(-2);
    return (
      hex.slice(0, 8) + "-" + hex.slice(8, 12) + "-" + hex.slice(12, 16) +
      "-" + hex.slice(16, 20) + "-" + hex.slice(20)
    );
  }
  function jwtSub(token) {
    try {
      var parts = String(token || "").split(".");
      if (parts.length < 2) return null;
      var b64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
      while (b64.length % 4) b64 += "=";
      var payload = JSON.parse(atob(b64));
      return payload && typeof payload.sub === "string" ? payload.sub : null;
    } catch (_) {
      return null;
    }
  }
  function itemKey(kind, itemId) {
    return kind + ":" + itemId;
  }
  function newItem() {
    return {
      state: "clean",
      next_ver: 1,
      srv: null,
      pending: null,
      inflight: null,
      next: null,
      held_remote: null,
      seq: 0,
      import_snapshot: null,
    };
  }
  function newBucket(uid, deviceId) {
    var guest = uid === "guest";
    return {
      v: 1,
      uid: uid,
      bucket: { fav: {}, prog: {}, done: {}, recent: [], path: {}, days: {}, quiz: {} },
      meta: {
        seq: 0,
        counters_restored: guest,
        counters_origin: guest ? deviceId || null : null,
        items: {},
        cursor: null,
        last_full: null,
        inflight_batch: null,
        imported_snapshots: [],
        import_declined: null,
        incarnation: 1,
        consumed_snapshots: [],
        watch_import_uuids: [],
        group_intents: {},
        import_queued: null,
        quarantined_probed_cycle: -1,
        settlement_cycle: 0,
        contact_budget: null,
      },
      watch: {
        device_id: deviceId || "",
        hw: 0,
        confirmed: 0,
        sent: null,
        others: {},
        unresolved_old: null,
      },
      invalid: [],
      clean: true,
      saved_at: 0,
    };
  }
  function canonicalRow(row) {
    if (!isObj(row)) return null;
    return {
      value: clone(row.value),
      deleted: !!row.deleted,
      item_version: row.item_version,
      origin_device: row.origin_device || "",
      fence_epoch:
        row.fence_epoch === undefined ? null : row.fence_epoch,
      updated_at: row.updated_at || null,
    };
  }
  // Client-side mirror of the SQL payload validation (design-v8 section
  // 2.4). Returns "ok", "future" (payload v above 3), or a reason code.
  function validatePayload(kind, itemId, value, deleted, originDevice) {
    if (KINDS.indexOf(kind) < 0) return "invalid_kind";
    if (typeof itemId !== "string" || charLen(itemId) < 1 || charLen(itemId) > 128)
      return "invalid_item_id";
    if (!isObj(value)) return "invalid_value_size";
    // SQL bounds pg_column_size(v_value) <= 1024 (progress-sync-v8
    // apply validation); mirror it with the binary-size estimate
    // so no locally accepted payload can settle invalid on size.
    if (pgJsonbSize(value) > 1024) return "invalid_value_size";
    // SQL bounds char_length(origin) to 1..64 before any payload
    // combo check; mirror the same bound and order.
    if (originDevice !== undefined &&
        (typeof originDevice !== "string" || charLen(originDevice) < 1 || charLen(originDevice) > 64))
      return "invalid_origin";
    if (typeof deleted !== "boolean") return "invalid_deleted_type";
    var v = value.v;
    if (typeof v === "number" && v > 3) return "future";
    if (v !== 2 && v !== 3) return "invalid_payload_version";
    if (kind === "fav" || kind === "path" || kind === "days" || kind === "done") {
      if (typeof value.on !== "boolean") return "invalid_on";
      if (deleted !== (value.on === false)) return "invalid_deleted_combo";
    }
    if (kind === "done" && value.epoch !== undefined) {
      if (!isInt(value.epoch) || value.epoch < 0 || value.epoch > 2147483647)
        return "invalid_done_epoch";
    }
    if (kind === "prog") {
      if (typeof value.sec !== "number" || !isFinite(value.sec) || value.sec < 0 || value.sec > 360000)
        return "invalid_prog_sec";
      if (value.epoch !== undefined && (!isInt(value.epoch) || value.epoch < 0 || value.epoch > 2147483647))
        return "invalid_prog_epoch";
      if (value.replay !== undefined && typeof value.replay !== "boolean")
        return "invalid_replay_type";
      if (value.cutoff !== undefined && typeof value.cutoff !== "boolean")
        return "invalid_deleted_combo";
      if (deleted) {
        if (value.cutoff !== true || value.sec !== 0) return "invalid_deleted_combo";
      } else if (value.cutoff === true) return "invalid_deleted_combo";
    }
    if (kind === "recent") {
      if (deleted) return "invalid_deleted_combo";
      if (!isInt(value.seq) || value.seq < 0 || value.seq > MAX_VER)
        return "invalid_recent_seq";
    }
    if (kind === "quiz") {
      if (deleted) return "invalid_deleted_combo";
      if (!isInt(value.score) || value.score < 0 || value.score > 1000)
        return "invalid_quiz_score";
      if (!isInt(value.total) || value.total < 0 || value.total > 1000 || value.total < value.score)
        return "invalid_quiz_total";
      if (typeof value.pass !== "boolean") return "invalid_quiz_pass";
      if (typeof value.at !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value.at))
        return "invalid_quiz_at";
    }
    if (kind === "watch") {
      if (deleted) return "invalid_deleted_combo";
      if (typeof value.sec !== "number" || !isFinite(value.sec) || value.sec < 0 || value.sec > 1000000000)
        return "invalid_watch_sec";
      if (originDevice !== undefined && itemId !== originDevice)
        return "invalid_watch_item_origin";
    }
    return "ok";
  }
  function validatePulledRow(row, boundUid) {
    if (!isObj(row)) return "invalid_row_shape";
    if (row.user_id !== boundUid) return "uid_mismatch";
    // Versions are JSON integers in [0, 2^53-1] under the SQL
    // contract (progress_safe_ver). An oversized or non-safe
    // integer here would poison next_ver past the outgoing bound
    // and strand every later edit as locally invalid, so reject
    // it as evidence instead of merging it.
    if (!isInt(row.item_version) || row.item_version < 0 || row.item_version > MAX_VER)
      return "invalid_item_version";
    if (typeof row.origin_device !== "string" || charLen(row.origin_device) < 1 || charLen(row.origin_device) > 64)
      return "invalid_origin";
    // fence_epoch feeds epoch minting (fence+1); SQL derives it
    // from done epochs bounded at 2147483647. An out-of-range
    // fence would mint epochs the payload validator rejects.
    if (row.fence_epoch !== undefined && row.fence_epoch !== null &&
        (!isInt(row.fence_epoch) || row.fence_epoch < 0 || row.fence_epoch > 2147483647))
      return "invalid_fence_epoch";
    return validatePayload(row.kind, row.item_id, row.value, row.deleted, row.origin_device);
  }
  // Pure watch arithmetic for device-id regeneration (design-v8
  // section 6). Returns the new watch state; never double counts.
  function watchRegen(watch, newDeviceId) {
    var w = clone(watch);
    var oldId = w.device_id;
    if (!oldId || oldId === newDeviceId) return w;
    var others = clone(w.others || {});
    var unresolved = null;
    var hwNew;
    if (w.sent) {
      unresolved = {
        old_device_id: oldId,
        sent_sec: w.sent.sec,
        sent_ver: w.sent.ver,
        sent_mutation_id: w.sent.mutation_id,
        hw_at_loss: w.hw,
        confirmed_at_loss: w.confirmed,
      };
      hwNew = w.hw - w.sent.sec;
      delete others[oldId];
    } else if (w.hw > w.confirmed) {
      hwNew = w.hw - w.confirmed;
      others[oldId] = Math.max(others[oldId] || 0, w.confirmed);
    } else {
      hwNew = 0;
      others[oldId] = Math.max(others[oldId] || 0, w.confirmed);
    }
    return {
      device_id: newDeviceId,
      hw: hwNew,
      confirmed: 0,
      sent: null,
      others: others,
      unresolved_old: unresolved,
    };
  }
  function watchDisplayTotal(watch, pendingDelta) {
    var total = (watch.hw || 0) + (pendingDelta || 0);
    var oldId = watch.unresolved_old ? watch.unresolved_old.old_device_id : null;
    if (watch.unresolved_old) total += watch.unresolved_old.sent_sec;
    var others = watch.others || {};
    for (var id in others) {
      if (id === oldId) continue;
      total += others[id] || 0;
    }
    return total;
  }

  function create(ctx) {
    var K = ctx.K;
    var st = ctx.st;
    var SYNC_KEYS = {};
    SYNC_KEYS[K.fav] = "fav";
    SYNC_KEYS[K.prog] = "prog";
    SYNC_KEYS[K.done] = "done";
    SYNC_KEYS[K.recent] = "recent";
    SYNC_KEYS[K.path] = "path";
    SYNC_KEYS[K.days] = "days";
    SYNC_KEYS[K.quiz] = "quiz";
    SYNC_KEYS[K.watch] = "watch";
    var locksOk = !!(
      typeof navigator !== "undefined" &&
      navigator.locks &&
      typeof navigator.locks.request === "function"
    );
    var mode = locksOk ? "sync" : "local";
    var ready = false;
    var binding = null; // {uid, generation}
    var bucket = null; // in-memory authoritative bucket for the binding
    var deviceId = "";
    var tabId = "";
    var writersStopped = false;
    var writeFailed = false;
    var writeDetail = "";
    var reconcileNeeded = false;
    var installPending = false;
    // True between a boot-rebind binding switch and the
    // completion of import recovery + materialization for the
    // new target. While set, no writer (drain, dispatch, pull,
    // probe, sequence, refresh) may touch the target bucket, so
    // target progress cannot materialize ahead of recovery
    // through a timer or visibility path racing the rebind.
    var rebindPending = false;
    var seqRunning = false;
    var gateState = "unknown"; // unknown | open | closed
    var gateDetail = "";
    var lastPullOk = false;
    var lastServerNow = null;
    var lastProbeMono = 0;
    var hiddenAtMono = 0;
    var intents = [];
    var drainScheduled = false;
    var drainPromise = null;
    var flushTimer = null;
    var flushDueMono = 0;
    var lastFlushMono = 0;
    var flushInFlight = false;
    var flushContinuation = false;
    // Generation of the dispatch that armed the current
    // continuation. A settlement callback that captured the
    // continuation must only expedite while that same
    // dispatch's continuation is still armed: if an
    // intervening dispatch consumed it (the needPull
    // backstop firing before the pull returns), the old
    // callback would otherwise expedite new work from a
    // different dispatch past its debounced cadence
    // (Codex re-review).
    var flushContinuationGen = 0;
    var backoffAttempt = 0;
    var backoffDueMono = 0;
    var pullInFlight = false;
    var refreshInFlight = false;
    var watchPendingDelta = 0;
    var watchPersistTimer = null;
    var watchResendDue = false;
    var settlementCycle = 0;
    var importRunning = false;
    var cfgPromise = null;
    var baseline = null;
    var debug = {
      safetyNet: 0,
      gateState: "unknown",
      binding: null,
      mode: mode,
      rpcLog: [],
      statusDetail: "",
    };
    try {
      window.__SYNC_DEBUG__ = debug;
    } catch (_) {}
    var localFallback = false;
    function isLocalMode() {
      return mode !== "sync" || localFallback;
    }

    function t(k, vars) {
      return ctx.t(k, vars);
    }
    function esc(s) {
      return ctx.esc(s);
    }
    function nowMono() {
      return typeof performance !== "undefined" ? performance.now() : Date.now();
    }
    // Cross-tab comparable monotonic epoch: timeOrigin is
    // fixed at navigation, so a wall-clock jump while tabs
    // are open does not move this clock.
    function monoEpochNow() {
      return typeof performance !== "undefined" && isFinite(performance.timeOrigin)
        ? performance.timeOrigin + performance.now()
        : Date.now();
    }
    function setDetail(d) {
      gateDetail = d || "";
      debug.statusDetail = gateDetail;
    }

    /* ---------- verified storage ---------- */
    function rawGet(key) {
      try {
        return localStorage.getItem(key);
      } catch (_) {
        return null;
      }
    }
    function writeRawVerified(key, str) {
      for (var attempt = 0; attempt < 2; attempt++) {
        try {
          localStorage.setItem(key, str);
          if (localStorage.getItem(key) === str) return true;
        } catch (e) {
          if (attempt === 0 && isQuotaError(e)) evictCleanBucket(key);
        }
      }
      return false;
    }
    function isQuotaError(e) {
      return !!e && (e.name === "QuotaExceededError" || e.code === 22 || e.code === 1014);
    }
    function writeVerified(key, obj) {
      var str = stableStringify(obj);
      if (writeRawVerified(key, str)) {
        if (bucket && key === bucketKeyFor(binding ? binding.uid : "guest")) {
          writeFailed = false;
          writeDetail = "";
        }
        return true;
      }
      writeFailed = true;
      writeDetail = "write_failed:" + key;
      return false;
    }
    function removeVerified(key) {
      for (var attempt = 0; attempt < 2; attempt++) {
        try {
          localStorage.removeItem(key);
          if (localStorage.getItem(key) === null) return true;
        } catch (_) {}
      }
      writeFailed = true;
      writeDetail = "remove_failed:" + key;
      return false;
    }
    function parseRaw(raw) {
      if (raw == null) return { absent: true };
      try {
        return { value: JSON.parse(raw) };
      } catch (_) {
        return { corrupt: true, raw: raw };
      }
    }
    function preserveEvidence(key, raw, reason) {
      var cur = parseRaw(rawGet(K8.evidence));
      var ev = cur.value && cur.value.v === 1 && Array.isArray(cur.value.entries)
        ? cur.value
        : { v: 1, entries: [], dropped: 0 };
      ev.entries.push({ key: key, raw: String(raw), at: Date.now(), reason: reason || "corrupt" });
      var total = stableStringify(ev).length;
      while (ev.entries.length > 20 || total > 200000) {
        ev.entries.shift();
        ev.dropped = (ev.dropped || 0) + 1;
        total = stableStringify(ev).length;
        if (!ev.entries.length) break;
      }
      writeRawVerified(K8.evidence, stableStringify(ev));
      return ev;
    }
    function loadVerified(key, shapeFn) {
      var raw = rawGet(key);
      if (raw == null) return { absent: true };
      var parsed = parseRaw(raw);
      if (parsed.corrupt) {
        preserveEvidence(key, raw, "parse");
        return { corrupt: true, raw: raw };
      }
      if (shapeFn && !shapeFn(parsed.value)) {
        preserveEvidence(key, raw, "shape");
        return { corrupt: true, raw: raw };
      }
      return { value: parsed.value };
    }
    function shapeOwner(o) {
      return isObj(o) && o.v === 1 && typeof o.owner === "string" && isInt(o.generation) && o.generation >= 0;
    }
    function shapeSessionRec(o) {
      return (
        isObj(o) && o.v === 1 && typeof o.uid === "string" && isInt(o.generation) &&
        isObj(o.session) && typeof o.session.access_token === "string"
      );
    }
    function shapeBucket(o) {
      return (
        isObj(o) && o.v === 1 && typeof o.uid === "string" && isObj(o.bucket) &&
        isObj(o.meta) && isObj(o.meta.items) && isObj(o.watch) && Array.isArray(o.invalid)
      );
    }
    function shapeJournal(o) {
      return (
        isObj(o) && o.v === 1 && typeof o.phase === "string" && isObj(o.from) && isObj(o.to) &&
        typeof o.from.owner === "string" && typeof o.to.owner === "string"
      );
    }
    function shapeImportJournal(o) {
      return (
        isObj(o) && o.v === 1 && typeof o.snapshot_uuid === "string" &&
        typeof o.target_uid === "string" && isObj(o.source) && isObj(o.merged)
      );
    }
    function bucketKeyFor(uid) {
      if (uid === "guest" || uid === "quarantine") return K8.guest;
      return K8.acct(uid);
    }
    function readOwner() {
      var r = loadVerified(K8.owner, shapeOwner);
      return r.value || null;
    }
    function readSessionRec() {
      var r = loadVerified(K8.session, shapeSessionRec);
      return r.value || null;
    }
    function readMirror() {
      var raw = rawGet(K.acct);
      if (raw == null) return { absent: true, session: null };
      var p = parseRaw(raw);
      if (p.corrupt || !isObj(p.value)) return { corrupt: true, session: null };
      if (p.value.mode !== "email" || !p.value.access_token)
        return { absent: true, session: null };
      return { session: p.value };
    }
    function readIndex() {
      var r = loadVerified(K8.index, function (o) {
        return isObj(o) && o.v === 1 && Array.isArray(o.accounts);
      });
      return r.value || { v: 1, accounts: [], last_used: {} };
    }
    function touchIndex(uid) {
      if (!uid || uid === "guest" || uid === "quarantine") return true;
      var idx = readIndex();
      if (idx.accounts.indexOf(uid) < 0) idx.accounts.push(uid);
      idx.last_used = idx.last_used || {};
      idx.last_used[uid] = Date.now();
      return writeVerified(K8.index, idx);
    }
    function bucketIsClean(b) {
      if (!b || !b.clean) {
        // fall through to item checks; clean flag alone is not proof
      }
      var items = (b && b.meta && b.meta.items) || {};
      for (var k in items) {
        var it = items[k];
        if (it.state === "dirty" || it.state === "sent" || it.state === "invalid") return false;
        if (it.pending || it.inflight || it.next) return false;
      }
      if (b.meta && b.meta.inflight_batch) return false;
      if (b.watch && (b.watch.sent || b.watch.unresolved_old)) return false;
      if (b.invalid && b.invalid.length) return false;
      return true;
    }
    function evictCleanBucket(excludeKey) {
      try {
        var idx = readIndex();
        var accounts = (idx.accounts || []).slice().sort(function (a, b2) {
          return ((idx.last_used || {})[a] || 0) - ((idx.last_used || {})[b2] || 0);
        });
        for (var i = 0; i < accounts.length; i++) {
          var uid = accounts[i];
          if (binding && uid === binding.uid) continue;
          var key = K8.acct(uid);
          if (key === excludeKey) continue;
          var r = loadVerified(key, shapeBucket);
          if (!r.value) continue;
          if (!bucketIsClean(r.value)) continue;
          try {
            localStorage.removeItem(key);
          } catch (_) {}
          idx.accounts = idx.accounts.filter(function (x) {
            return x !== uid;
          });
          if (idx.last_used) delete idx.last_used[uid];
          writeRawVerified(K8.index, stableStringify(idx));
          return true;
        }
      } catch (_) {}
      return false;
    }
    function ensureDevice() {
      var r = loadVerified(K8.device, function (o) {
        return isObj(o) && o.v === 1 && typeof o.device_id === "string" && o.device_id.length >= 8;
      });
      if (r.value) {
        deviceId = r.value.device_id;
        return deviceId;
      }
      deviceId = uuid();
      writeVerified(K8.device, { v: 1, device_id: deviceId, created_at: Date.now() });
      return deviceId;
    }
    function ensureTab() {
      try {
        var raw = sessionStorage.getItem(K8.tab);
        var p = parseRaw(raw);
        if (p.value && p.value.tab_id) {
          tabId = p.value.tab_id;
          return tabId;
        }
      } catch (_) {}
      tabId = uuid();
      try {
        sessionStorage.setItem(K8.tab, JSON.stringify({ tab_id: tabId }));
      } catch (_) {}
      return tabId;
    }

    /* ---------- lock ---------- */
    function withLock(fn, timeoutMs) {
      if (isLocalMode()) return Promise.resolve(fn({ owner: null, stale: false }));
      var opts = { mode: "exclusive" };
      var ctrl = null;
      var timer = null;
      if (timeoutMs) {
        ctrl = new AbortController();
        opts.signal = ctrl.signal;
        timer = setTimeout(function () {
          try {
            ctrl.abort();
          } catch (_) {}
        }, timeoutMs);
      }
      return navigator.locks
        .request(LOCK_NAME, opts, function () {
          if (timer) clearTimeout(timer);
          var owner = readOwner();
          var stale = !!(
            binding &&
            owner &&
            (owner.owner !== binding.uid || owner.generation !== binding.generation)
          );
          return fn({ owner: owner, stale: stale });
        })
        .catch(function (e) {
          if (timer) clearTimeout(timer);
          throw e;
        });
    }

    /* ---------- bucket display ---------- */
    function getItem(b, kind, itemId, create) {
      var key = itemKey(kind, itemId);
      var it = b.meta.items[key];
      if (!it && create) {
        it = newItem();
        b.meta.items[key] = it;
      }
      return it || null;
    }
    function fenceOf(b, itemId) {
      var prog = getItem(b, "prog", itemId, false);
      if (prog && prog.srv && prog.srv.fence_epoch != null)
        return prog.srv.fence_epoch;
      var done = getItem(b, "done", itemId, false);
      if (done && done.srv && isObj(done.srv.value) && isInt(done.srv.value.epoch))
        return done.srv.value.epoch;
      if (prog && prog.srv) return null;
      return null;
    }
    function effectiveAction(it) {
      if (!it) return null;
      if (it.next) return it.next;
      if (it.pending) return it.pending;
      if (it.inflight) return it.inflight;
      return null;
    }
    function displayPayload(it) {
      var act = effectiveAction(it);
      if (act) return { value: act.value, deleted: act.deleted };
      if (it && it.srv) return { value: it.srv.value, deleted: it.srv.deleted };
      return null;
    }
    function rebuildDisplay(b) {
      var maps = { fav: {}, prog: {}, done: {}, recent: [], path: {}, days: {}, quiz: {} };
      var recentSeq = [];
      var items = b.meta.items;
      // done first: a done lesson shows resume 0 whatever prog holds.
      for (var key in items) {
        var it = items[key];
        var kind = key.slice(0, key.indexOf(":"));
        var itemId = key.slice(key.indexOf(":") + 1);
        if (kind !== "done") continue;
        var dp = displayPayload(it);
        if (dp && !dp.deleted && dp.value && dp.value.on === true) maps.done[itemId] = 1;
      }
      for (var key2 in items) {
        var it2 = items[key2];
        var kind2 = key2.slice(0, key2.indexOf(":"));
        var itemId2 = key2.slice(key2.indexOf(":") + 1);
        var p = displayPayload(it2);
        if (!p) continue;
        if (kind2 === "fav") {
          if (!p.deleted && p.value && p.value.on === true) maps.fav[itemId2] = true;
        } else if (kind2 === "path") {
          if (!p.deleted && p.value && p.value.on === true) maps.path[itemId2] = 1;
        } else if (kind2 === "days") {
          if (!p.deleted && p.value && p.value.on === true) maps.days[itemId2] = 1;
        } else if (kind2 === "prog") {
          if (maps.done[itemId2]) continue;
          if (p.deleted) continue;
          var fence = fenceOf(b, itemId2);
          var epoch = p.value && isInt(p.value.epoch) ? p.value.epoch : 0;
          if (fence != null && !(epoch > fence)) continue;
          var sec = p.value ? +p.value.sec || 0 : 0;
          if (sec > 0) maps.prog[itemId2] = sec;
        } else if (kind2 === "quiz") {
          if (!p.deleted && p.value)
            maps.quiz[itemId2] = {
              score: p.value.score,
              total: p.value.total,
              pass: !!p.value.pass,
              at: p.value.at,
            };
        } else if (kind2 === "recent") {
          var seq = p.value && isInt(p.value.seq) ? p.value.seq : it2.seq || 0;
          recentSeq.push({ id: itemId2, seq: seq });
        }
      }
      recentSeq.sort(function (a, b2) {
        if (b2.seq !== a.seq) return b2.seq - a.seq;
        return a.id < b2.id ? -1 : a.id > b2.id ? 1 : 0;
      });
      maps.recent = recentSeq.slice(0, 40).map(function (x) {
        return x.id;
      });
      b.bucket = maps;
      b.clean = bucketIsClean(b);
      return maps;
    }
    function syncStFromBucket() {
      if (!bucket) return;
      rebuildDisplay(bucket);
      st.fav = clone(bucket.bucket.fav);
      st.prog = clone(bucket.bucket.prog);
      st.done = clone(bucket.bucket.done);
      st.recent = bucket.bucket.recent.slice();
      st.path = clone(bucket.bucket.path);
      st.days = clone(bucket.bucket.days);
      baseline = snapshotDisplay();
    }
    function snapshotDisplay() {
      if (!bucket) return null;
      return {
        fav: clone(bucket.bucket.fav),
        prog: clone(bucket.bucket.prog),
        done: clone(bucket.bucket.done),
        recent: bucket.bucket.recent.slice(),
        path: clone(bucket.bucket.path),
        days: clone(bucket.bucket.days),
        quiz: clone(bucket.bucket.quiz),
        watch: watchTotal(),
      };
    }
    function persistBucket() {
      if (!bucket || !binding) return false;
      bucket.saved_at = Date.now();
      rebuildDisplay(bucket);
      var ok = writeVerified(bucketKeyFor(binding.uid), bucket);
      if (ok) {
        baseline = snapshotDisplay();
        syncStMapsOnly();
      }
      return ok;
    }
    function syncStMapsOnly() {
      st.fav = clone(bucket.bucket.fav);
      st.prog = clone(bucket.bucket.prog);
      st.done = clone(bucket.bucket.done);
      st.recent = bucket.bucket.recent.slice();
      st.path = clone(bucket.bucket.path);
      st.days = clone(bucket.bucket.days);
    }
    function loadBucketFor(uid) {
      var key = bucketKeyFor(uid);
      var r = loadVerified(key, shapeBucket);
      if (r.value) {
        var b = r.value;
        if (b.uid !== uid && !(uid === "quarantine" && b.uid === "guest")) {
          preserveEvidence(key, rawGet(key), "uid_mismatch");
          b = newBucket(uid === "quarantine" ? "guest" : uid, deviceId);
        }
        normalizeBucket(b, uid);
        return b;
      }
      var fresh = newBucket(uid === "quarantine" ? "guest" : uid, deviceId);
      return fresh;
    }
    function normalizeBucket(b, uid) {
      var fresh = newBucket(b.uid || uid, deviceId);
      b.bucket = isObj(b.bucket) ? b.bucket : fresh.bucket;
      for (var k in fresh.bucket) if (b.bucket[k] === undefined) b.bucket[k] = fresh.bucket[k];
      b.meta = isObj(b.meta) ? b.meta : fresh.meta;
      for (var m in fresh.meta) if (b.meta[m] === undefined) b.meta[m] = fresh.meta[m];
      b.watch = isObj(b.watch) ? b.watch : fresh.watch;
      for (var w in fresh.watch) if (b.watch[w] === undefined) b.watch[w] = fresh.watch[w];
      if (!Array.isArray(b.invalid)) b.invalid = [];
      if (!b.watch.device_id) b.watch.device_id = deviceId;
      return b;
    }
    function handleDeviceChange(b) {
      if (!b.watch.device_id) {
        // No watch identity survived, but the counters anchor
        // may still name the device that presented frozen
        // actions: backfill missing origins from it before the
        // anchor resets, so replays keep their first identity.
        if (b.meta.counters_origin && b.meta.counters_origin !== deviceId) {
          var anchor = b.meta.counters_origin;
          var aitems = (b.meta && b.meta.items) || {};
          Object.keys(aitems).forEach(function (key) {
            var ait = aitems[key];
            ["pending", "inflight", "next"].forEach(function (slot) {
              var a = ait[slot];
              if (a && !a.origin) a.origin = anchor;
            });
          });
          (b.invalid || []).forEach(function (entry) {
            (entry.members || []).forEach(function (m) {
              if (m && !m.origin) m.origin = anchor;
            });
          });
        }
        b.watch.device_id = deviceId;
        // A bucket with no watch device id can still carry
        // counters anchored to another device; dispatch would
        // stay blocked on the origin mismatch with no reset.
        if (b.uid !== "guest" && b.meta.counters_origin && b.meta.counters_origin !== deviceId) {
          b.meta.counters_restored = false;
          b.meta.counters_origin = null;
        }
        return;
      }
      if (b.watch.device_id === deviceId) return;
      // Frozen mutation identity includes origin. Actions minted
      // before origin stamping (or by any path that omitted it)
      // are backfilled with the OLD device id here, before the
      // watch identity rotates, so a sync_disabled replay after
      // device-key regeneration presents the exact identity it
      // was first dispatched with instead of reconstructing
      // origin from the new device id.
      var oldDeviceId = b.watch.device_id;
      var items = (b.meta && b.meta.items) || {};
      Object.keys(items).forEach(function (key) {
        var it = items[key];
        ["pending", "inflight", "next"].forEach(function (slot) {
          var a = it[slot];
          if (a && !a.origin) a.origin = oldDeviceId;
        });
      });
      (b.invalid || []).forEach(function (entry) {
        (entry.members || []).forEach(function (m) {
          if (m && !m.origin) m.origin = oldDeviceId;
        });
      });
      b.watch = watchRegen(b.watch, deviceId);
      if (b.uid !== "guest") {
        b.meta.counters_restored = false;
        b.meta.counters_origin = null;
      }
      watchResendDue = false;
    }

    /* ---------- intents and entry points ---------- */
    function sessionEpochFor(id, bOpt) {
      var b = bOpt || bucket;
      if (isLocalMode() || !b) return 0;
      var fence = fenceOf(b, id);
      var doneOn = !!(b.bucket.done && b.bucket.done[id]);
      var progItem = getItem(b, "prog", id, false);
      var progPayload = progItem ? displayPayload(progItem) : null;
      var progEpoch =
        progPayload && progPayload.value && isInt(progPayload.value.epoch)
          ? progPayload.value.epoch
          : null;
      var progEffective =
        progPayload && !progPayload.deleted && (fence == null || (progEpoch != null && progEpoch > fence));
      if (doneOn) return fence == null ? 0 : fence + 1;
      if (progEffective && progEpoch != null) return progEpoch;
      if (fence == null) return 0;
      return fence + 1;
    }
    function isReplayStart(id) {
      return !!(bucket && bucket.bucket.done && bucket.bucket.done[id]);
    }
    function enqueueIntent(intent) {
      // Coalesce same (kind,item) within one drain cycle; an explicit
      // entry-point intent wins over a safety-net diff for the same item.
      for (var i = 0; i < intents.length; i++) {
        var cur = intents[i];
        if (cur.kind === intent.kind && cur.item_id === intent.item_id && !cur.group && !intent.group) {
          if (cur.explicit && !intent.explicit) return;
          intents[i] = intent;
          scheduleDrain();
          scheduleFlush();
          return;
        }
      }
      intents.push(intent);
      scheduleDrain();
      // Arm the flush debounce at commit time (plan 6.2 anchors
      // it to the last action commit), not only at drain end:
      // a slow drain must not let the timer fire mid-burst and
      // split one burst into an apply per commit.
      scheduleFlush();
    }
    function scheduleDrain() {
      if (drainScheduled) return;
      drainScheduled = true;
      setTimeout(function () {
        drainScheduled = false;
        drainIntents();
      }, 0);
    }
    function applyIntentToBucket(b, intent) {
      var it = getItem(b, intent.kind, intent.item_id, true);
      if (it.state === "future" && !intent.force) {
        setDetail("future_item_held:" + intent.kind + ":" + intent.item_id);
        return false;
      }
      // Version space exhausted (next_ver at the MAX_VER+1
      // sentinel after a bound-version row): hold the item as
      // future-owned instead of minting a version the outgoing
      // validator would settle invalid on every attempt.
      if (it.next_ver > MAX_VER && !intent.force) {
        it.state = "future";
        setDetail("future_item_held:" + intent.kind + ":" + intent.item_id);
        return false;
      }
      var seq = ++b.meta.seq;
      var ver = it.next_ver++;
      var value = clone(intent.value);
      if (intent.kind === "recent") value = { v: 3, seq: seq };
      var action = {
        value: value,
        deleted: !!intent.deleted,
        ver: ver,
        mutation_id: uuid(),
        group: intent.group || null,
        // Origin is part of the mutation identity: stamp it at
        // creation so a frozen replay presents the same origin
        // even after device-key regeneration (Codex re-review).
        origin: deviceId,
        seq: seq,
      };
      // Standing group intent rides the intent into the drain:
      // the drain applies onto the latest durable bucket, so an
      // intent written only to the in-memory bucket by the
      // commit path would be dropped on reload and repair would
      // fall back to replaying old payloads (plan 6.2).
      if (intent.group && intent.group_intent) {
        b.meta.group_intents = b.meta.group_intents || {};
        if (!b.meta.group_intents[intent.group]) {
          b.meta.group_intents[intent.group] = {
            type: intent.group_intent.type || "generic",
            item_id: intent.group_intent.item_id || null,
            epoch: intent.group_intent.epoch != null ? intent.group_intent.epoch : null,
            repairs: 0,
            members: intent.group_intent.members || null,
          };
        }
      }
      if (intent.importSnapshot) it.import_snapshot = intent.importSnapshot;
      // A frozen pending action was already dispatched once and
      // returned by a validated non-application (sync_disabled,
      // deferred, retryable, group_aborted). It must replay with
      // its exact mutation, version, and sequence position, so a
      // newer edit queues behind it as next, exactly as it would
      // behind a sent action, instead of overwriting it.
      if (it.state === "sent" || (it.pending && it.pending.frozen)) {
        // Overwriting a queued next that belongs to a group
        // supersedes that group on the next layer too: with
        // a completion in flight, a second completion queues
        // done+cutoff as next, and a reopen overwriting only
        // done.next would orphan the cutoff, which the
        // completeness filter then withholds forever (Codex
        // re-review blocker). Withdraw sibling nexts of the
        // superseded group so no member is stranded.
        var nextGroup = it.next && it.next.group;
        if (nextGroup && nextGroup !== action.group)
          dissolveNextGroup(b, nextGroup, intent.kind, intent.item_id);
        it.next = action;
      } else {
        // Overwriting a queued group member with a newer action
        // supersedes the whole group intent: dissolve the group
        // so no sibling is ever presented alone. Siblings revert
        // to their server state (or promote a queued next).
        var oldGroup = it.pending && it.pending.group;
        if (oldGroup && oldGroup !== action.group)
          dissolveGroup(b, oldGroup, intent.kind, intent.item_id);
        it.pending = action;
        it.state = "dirty";
      }
      it.seq = seq;
      return true;
    }
    // Dissolve a queued group whose member was superseded by a
    // newer action on one item: every other member's queued group
    // action is withdrawn (a queued next promotes in its place),
    // and the standing intent is dropped. Frozen or sent groups
    // never dissolve; their members queue behind them instead.
    function dissolveGroup(b, gid, exceptKind, exceptId) {
      var items = b.meta.items;
      for (var key in items) {
        var kind = key.slice(0, key.indexOf(":"));
        var itemId = key.slice(key.indexOf(":") + 1);
        if (kind === exceptKind && itemId === exceptId) continue;
        var it = items[key];
        if (!it.pending || it.pending.group !== gid) continue;
        if (it.next) {
          it.pending = it.next;
          it.next = null;
          it.state = "dirty";
        } else {
          it.pending = null;
          it.state = "clean";
        }
      }
      if (b.meta.group_intents) delete b.meta.group_intents[gid];
    }
    // Withdraw every queued next belonging to a superseded
    // next-layer group (the member being overwritten is
    // replaced by the caller). Siblings keep their sent or
    // pending state; the standing intent is dropped when no
    // pending or inflight member of the group remains.
    function dissolveNextGroup(b, gid, exceptKind, exceptId) {
      var items = b.meta.items;
      var stillActive = false;
      for (var key in items) {
        var kind = key.slice(0, key.indexOf(":"));
        var itemId = key.slice(key.indexOf(":") + 1);
        var it = items[key];
        if ((it.pending && it.pending.group === gid) || (it.inflight && it.inflight.group === gid))
          stillActive = true;
        if (kind === exceptKind && itemId === exceptId) continue;
        if (it.next && it.next.group === gid) it.next = null;
      }
      if (!stillActive && b.meta.group_intents) delete b.meta.group_intents[gid];
    }
    function drainIntents() {
      if (isLocalMode() || !ready) return Promise.resolve(false);
      // During a boot rebind the target bucket must not be
      // written before import recovery completes; intents stay
      // queued and drain once materialization finishes.
      if (rebindPending) return Promise.resolve(false);
      if (drainPromise) return drainPromise;
      // The batch belongs to the account bound when the drain
      // starts. A boot rebind can switch the binding while this
      // drain waits for the lock; every write below must stay
      // under the captured account, never the retry-time one.
      var drainUid = binding.uid;
      drainPromise = withLock(function (lock) {
        var batch = intents;
        intents = [];
        if (!batch.length && !watchPendingDelta) {
          drainPromise = null;
          return false;
        }
        if (lock.stale || !binding || binding.uid !== drainUid) {
          // Preserve this tab edits under its own bound account, then reload.
          var boundBucket = loadBucketFor(drainUid);
          handleDeviceChange(boundBucket);
          batch.forEach(function (intent) {
            applyIntentToBucket(boundBucket, intent);
          });
          if (watchPendingDelta) {
            boundBucket.watch.hw += watchPendingDelta;
            watchPendingDelta = 0;
          }
          rebuildDisplay(boundBucket);
          boundBucket.saved_at = Date.now();
          writeVerified(bucketKeyFor(drainUid), boundBucket);
          drainPromise = null;
          reloadAfterDrain();
          return true;
        }
        // Apply onto the latest durable bucket state.
        var fresh = loadBucketFor(binding.uid);
        handleDeviceChange(fresh);
        // Keep in-memory watch increments already credited.
        var watchDelta = watchPendingDelta;
        watchPendingDelta = 0;
        if (watchDelta) fresh.watch.hw += watchDelta;
        batch.forEach(function (intent) {
          applyIntentToBucket(fresh, intent);
        });
        bucket = fresh;
        var ok = persistBucket();
        drainPromise = null;
        if (!ok) {
          // The durable write failed, so nothing from this batch
          // is durable yet. Retry by re-applying the batch onto
          // the then-latest durable bucket under the lock -
          // persisting this tab's in-memory bucket wholesale
          // could erase another tab's commit that landed after
          // the failed write. Re-minting is safe: the first
          // mint never reached durable storage.
          var retryBatch = batch;
          var retryWatchDelta = watchDelta;
          var retryDrain = function () {
            // A boot rebind may be mid-flight: the captured
            // account's bucket must not be written until its
            // import recovery completes, and the batch must
            // never land in the account bound at retry time.
            if (rebindPending) {
              setTimeout(retryDrain, 2000);
              return;
            }
            withLock(function () {
              var b2 = loadBucketFor(drainUid);
              handleDeviceChange(b2);
              if (retryWatchDelta) b2.watch.hw += retryWatchDelta;
              retryBatch.forEach(function (intent) {
                applyIntentToBucket(b2, intent);
              });
              rebuildDisplay(b2);
              b2.saved_at = Date.now();
              var ok2 = writeVerified(bucketKeyFor(drainUid), b2);
              if (binding && binding.uid === drainUid) {
                bucket = b2;
                if (ok2) {
                  syncDisplayFromBucket();
                  scheduleFlush();
                }
              }
            }).catch(function () {});
          };
          setTimeout(retryDrain, 3000);
        }
        scheduleFlush();
        scheduleWatchPersist();
        // The drain just changed durable local state; re-render
        // from st so the DOM cannot keep a pre-drain snapshot
        // (a render racing the drain otherwise leaves toggles
        // showing the old value until the flush ack lands).
        notifyUi();
        return ok;
      }).catch(function () {
        drainPromise = null;
        return false;
      }).then(function (res) {
        // Intents enqueued while this drain was in flight were
        // not part of its batch; drain them now instead of
        // stranding them until the next enqueue.
        drainPromise = null;
        if (intents.length) scheduleDrain();
        return res;
      });
      return drainPromise;
    }
    function optimisticDisplay(intent) {
      if (!bucket) return;
      var id = intent.item_id;
      if (intent.kind === "fav") {
        if (intent.deleted) delete st.fav[id];
        else st.fav[id] = true;
      } else if (intent.kind === "prog") {
        if (!intent.deleted) st.prog[id] = intent.value.sec;
      } else if (intent.kind === "done") {
        if (intent.deleted) delete st.done[id];
        else {
          st.done[id] = 1;
          delete st.prog[id];
        }
      } else if (intent.kind === "recent") {
        st.recent = [id].concat(st.recent.filter(function (x) { return x !== id; })).slice(0, 40);
      } else if (intent.kind === "path") {
        st.path[id] = intent.deleted ? 0 : 1;
      } else if (intent.kind === "days") {
        if (intent.deleted) delete st.days[id];
        else st.days[id] = 1;
      } else if (intent.kind === "quiz") {
        bucket.bucket.quiz[id] = {
          score: intent.value.score,
          total: intent.value.total,
          pass: !!intent.value.pass,
          at: intent.value.at,
        };
      }
    }
    function commitFav(id, on) {
      if (isLocalMode()) {
        if (on) st.fav[id] = true;
        else delete st.fav[id];
        ctx.storeRaw(K.fav, st.fav);
        return;
      }
      var intent = {
        kind: "fav", item_id: id, explicit: true,
        value: { v: 3, on: !!on }, deleted: !on,
      };
      optimisticDisplay(intent);
      enqueueIntent(intent);
    }
    function commitProg(id, sec, epoch, replay) {
      if (isLocalMode()) {
        st.prog[id] = sec;
        ctx.storeRaw(K.prog, st.prog);
        return true;
      }
      var fence = bucket ? fenceOf(bucket, id) : null;
      var doneOn = !!(bucket && bucket.bucket.done[id]);
      if (doneOn && !replay && fence != null && !(epoch > fence)) return false;
      if (doneOn && !replay && fence == null) return false;
      var value = { v: 3, sec: sec, epoch: epoch || 0 };
      if (replay) value.replay = true;
      var intent = { kind: "prog", item_id: id, explicit: true, value: value, deleted: false };
      optimisticDisplay(intent);
      enqueueIntent(intent);
      return true;
    }
    function commitDone(id, on, epochHint) {
      if (isLocalMode()) {
        if (on) {
          st.done[id] = 1;
          delete st.prog[id];
        } else delete st.done[id];
        ctx.storeRaw(K.done, st.done);
        ctx.storeRaw(K.prog, st.prog);
        return;
      }
      if (!bucket) return;
      if (on) {
        var epoch = epochHint != null ? epochHint : sessionEpochFor(id);
        var gid = uuid();
        bucket.meta.group_intents[gid] = { type: "completion", item_id: id, epoch: epoch, repairs: 0, members: 2 };
        var doneIntent = {
          kind: "done", item_id: id, explicit: true, group: gid,
          group_intent: { type: "completion", item_id: id, epoch: epoch, members: 2 },
          value: { v: 3, on: true, epoch: epoch }, deleted: false,
        };
        var cutoffIntent = {
          kind: "prog", item_id: id, explicit: true, group: gid,
          group_intent: { type: "completion", item_id: id, epoch: epoch, members: 2 },
          value: { v: 3, sec: 0, cutoff: true, epoch: epoch }, deleted: true,
        };
        optimisticDisplay(doneIntent);
        enqueueIntent(doneIntent);
        enqueueIntent(cutoffIntent);
      } else {
        var fence = fenceOf(bucket, id);
        var intent = {
          kind: "done", item_id: id, explicit: true,
          value: { v: 3, on: false, epoch: fence == null ? 0 : fence }, deleted: true,
        };
        optimisticDisplay(intent);
        enqueueIntent(intent);
      }
    }
    function commitRecent(id) {
      if (isLocalMode()) {
        st.recent = [id].concat(st.recent.filter(function (x) { return x !== id; })).slice(0, 40);
        ctx.storeRaw(K.recent, st.recent);
        return;
      }
      var intent = { kind: "recent", item_id: id, explicit: true, value: { v: 3, seq: 0 }, deleted: false };
      optimisticDisplay(intent);
      enqueueIntent(intent);
    }
    function commitPath(step, on) {
      if (isLocalMode()) {
        st.path[step] = on ? 1 : 0;
        ctx.storeRaw(K.path, st.path);
        return;
      }
      var intent = {
        kind: "path", item_id: String(step), explicit: true,
        value: { v: 3, on: !!on }, deleted: !on,
      };
      optimisticDisplay(intent);
      enqueueIntent(intent);
    }
    function commitDay(day, on) {
      if (isLocalMode()) {
        if (on) st.days[day] = 1;
        else delete st.days[day];
        ctx.storeRaw(K.days, st.days);
        return;
      }
      var intent = {
        kind: "days", item_id: String(day), explicit: true,
        value: { v: 3, on: !!on }, deleted: !on,
      };
      optimisticDisplay(intent);
      enqueueIntent(intent);
    }
    function commitResetDays() {
      if (isLocalMode()) {
        st.days = {};
        ctx.storeRaw(K.days, st.days);
        return;
      }
      if (!bucket) return;
      var gid = uuid();
      bucket.meta.group_intents[gid] = { type: "reset", repairs: 0, members: 40 };
      st.days = {};
      for (var d = 1; d <= 40; d++) {
        enqueueIntent({
          kind: "days", item_id: String(d), explicit: true, group: gid,
          group_intent: { type: "reset", members: 40 },
          value: { v: 3, on: false }, deleted: true,
        });
      }
    }
    function quizAll() {
      if (isLocalMode()) return ctx.load(K.quiz, {});
      if (!bucket) return {};
      rebuildDisplay(bucket);
      return clone(bucket.bucket.quiz);
    }
    function quizOf(level) {
      var all = quizAll();
      return all[level] || null;
    }
    function commitQuiz(level, result) {
      if (isLocalMode()) {
        var all = ctx.load(K.quiz, {});
        all[level] = result;
        ctx.storeRaw(K.quiz, all);
        return;
      }
      var intent = {
        kind: "quiz", item_id: String(level), explicit: true,
        value: {
          v: 3, score: result.score, total: result.total,
          pass: !!result.pass, at: result.at,
        },
        deleted: false,
      };
      optimisticDisplay(intent);
      enqueueIntent(intent);
    }
    // Local-only mode has no sync bucket, so watch seconds land in
    // the legacy scalar. Coalesce those writes to the same 4-second
    // cadence as sync mode instead of writing storage on every
    // credited timeupdate; boundary flushes persist immediately.
    var localWatchPending = 0;
    var localWatchTimer = null;
    function flushLocalWatch() {
      if (localWatchTimer) {
        clearTimeout(localWatchTimer);
        localWatchTimer = null;
      }
      if (!localWatchPending) return;
      var total = (ctx.load(K.watch, 0) || 0) + localWatchPending;
      localWatchPending = 0;
      ctx.storeRaw(K.watch, total);
    }
    function watchCredit(dt) {
      if (!(dt > 0)) return;
      if (isLocalMode()) {
        localWatchPending += dt;
        if (!localWatchTimer)
          localWatchTimer = setTimeout(function () {
            localWatchTimer = null;
            flushLocalWatch();
          }, 4000);
        return;
      }
      watchPendingDelta += dt;
      scheduleWatchPersist();
    }
    function watchTotal() {
      if (isLocalMode()) return (ctx.load(K.watch, 0) || 0) + localWatchPending;
      if (!bucket) return 0;
      return watchDisplayTotal(bucket.watch, watchPendingDelta);
    }
    function scheduleWatchPersist() {
      if (isLocalMode() || watchPersistTimer) return;
      watchPersistTimer = setTimeout(function () {
        watchPersistTimer = null;
        persistWatch();
      }, 4000);
    }
    function persistWatch() {
      if (isLocalMode() || !ready) return Promise.resolve(false);
      if (!watchPendingDelta) return Promise.resolve(true);
      return drainIntents();
    }
    function boundaryFlush() {
      if (isLocalMode()) {
        flushLocalWatch();
        return;
      }
      persistWatch();
      scheduleFlush(true, true);
    }

    /* ---------- store() safety net ---------- */
    function isSyncKey(k) {
      return Object.prototype.hasOwnProperty.call(SYNC_KEYS, k);
    }
    function safetyNet(k, v) {
      if (isLocalMode() || !ready || !bucket) return false;
      var kind = SYNC_KEYS[k];
      var base = baseline || snapshotDisplay();
      var made = 0;
      var emit = function (intent) {
        intent.explicit = false;
        debug.safetyNet++;
        made++;
        enqueueIntent(intent);
      };
      if (kind === "fav" || kind === "done" || kind === "path" || kind === "days") {
        var nextMap = isObj(v) ? v : {};
        var baseMap = base[kind] || {};
        var seen = {};
        Object.keys(nextMap).forEach(function (id) {
          seen[id] = true;
          var on = !!nextMap[id];
          var was = !!baseMap[id];
          if (on === was) return;
          if (kind === "fav") emit({ kind: kind, item_id: id, value: { v: 3, on: on }, deleted: !on });
          else if (kind === "done")
            emit({ kind: kind, item_id: id, value: { v: 3, on: on, epoch: fenceOf(bucket, id) || 0 }, deleted: !on });
          else emit({ kind: kind, item_id: id, value: { v: 3, on: on }, deleted: !on });
        });
        Object.keys(baseMap).forEach(function (id) {
          if (seen[id]) return;
          if (kind === "done")
            emit({ kind: kind, item_id: id, value: { v: 3, on: false, epoch: fenceOf(bucket, id) || 0 }, deleted: true });
          else emit({ kind: kind, item_id: id, value: { v: 3, on: false }, deleted: true });
        });
      } else if (kind === "prog") {
        var nextProg = isObj(v) ? v : {};
        Object.keys(nextProg).forEach(function (id) {
          if ((base.prog || {})[id] === nextProg[id]) return;
          emit({
            kind: "prog", item_id: id,
            value: { v: 3, sec: +nextProg[id] || 0, epoch: sessionEpochFor(id) },
            deleted: false,
          });
        });
      } else if (kind === "recent") {
        var nextRecent = Array.isArray(v) ? v : [];
        var baseRecent = base.recent || [];
        nextRecent.forEach(function (id, idx) {
          if (baseRecent[idx] === id) return;
          if (baseRecent.indexOf(id) >= 0 && idx > 0) return;
          emit({ kind: "recent", item_id: String(id), value: { v: 3, seq: 0 }, deleted: false });
        });
      } else if (kind === "quiz") {
        var nextQuiz = isObj(v) ? v : {};
        Object.keys(nextQuiz).forEach(function (level) {
          if (deepEqual((base.quiz || {})[level], nextQuiz[level])) return;
          var q = nextQuiz[level] || {};
          emit({
            kind: "quiz", item_id: level,
            value: { v: 3, score: q.score, total: q.total, pass: !!q.pass, at: q.at },
            deleted: false,
          });
        });
      } else if (kind === "watch") {
        var delta = (+v || 0) - (base.watch || 0);
        if (delta > 0) {
          debug.safetyNet++;
          made++;
          watchCredit(delta);
        }
      }
      return made > 0;
    }

    /* ---------- transport ---------- */
    function supaCfg(showFn) {
      if (cfgPromise) {
        return cfgPromise.then(function (cfg) {
          if (!cfg) {
            cfgPromise = null;
            if (showFn) showFn("lg_noconfig");
          }
          return cfg;
        });
      }
      cfgPromise = (async function () {
        var paths = [
          "data:application/json;base64,eyJhbm9uS2V5IjoiZXlKaGJHY2lPaUpJVXpJMU5pSXNJblI1Y0NJNklrcFhWQ0o5LmV5SnBjM01pT2lKemRYQmhZbUZ6WlNJc0luSmxaaUk2SW1wb2VtVnFkbWgzZG1GdllYZG5ZMk4wYUdGeklpd2ljbTlzWlNJNkltRnViMjRpTENKcFlYUWlPakUzT1RVeU1qZ3lPRGtzSW1WNGNDSTZNakV4TURnd05ESTRPWDAuQURZckpiR2k3aGdXa1RTeURycXI0dWZ4QjMtVDZ0UDBoaEgySV9oZXZ0MCIsInVybCI6Imh0dHBzOi8vamh6ZWp2aHd2YW9hd2djY3RoYXMuc3VwYWJhc2UuY28ifQ==",
          "Preview/assets/supabase-config.json",
        ];
        for (var i = 0; i < paths.length; i++) {
          try {
            var r = await fetch(paths[i], { cache: "no-store" });
            if (!r.ok) continue;
            var cfg = await r.json();
            if (cfg && cfg.url && cfg.anonKey) return cfg;
          } catch (_) {}
        }
        return null;
      })();
      return cfgPromise.then(function (cfg) {
        if (!cfg) {
          cfgPromise = null;
          if (showFn) showFn("lg_noconfig");
        }
        return cfg;
      });
    }
    // Mirror of the app-level postProfileRow: plain insert (the
    // ON CONFLICT forms are denied by RLS for non-admin users),
    // 409 means the trigger already wrote the row, and a Terms
    // body patches its fields onto the existing row. Best
    // effort only: a failed write never blocks sign-in.
    function recordProfile(cfg, d, email, termsRec) {
      try {
        if (!cfg || !d || !d.user || !d.user.id || !d.access_token) return;
        var base = String(cfg.url).replace(/\/$/, "");
        var headers = {
          apikey: cfg.anonKey,
          Authorization: "Bearer " + d.access_token,
          "Content-Type": "application/json",
        };
        var plain = { id: d.user.id, email: email };
        var post = function (body) {
          return fetch(base + "/rest/v1/profiles", {
            method: "POST",
            headers: Object.assign({}, headers, { Prefer: "return=minimal" }),
            body: JSON.stringify(body),
          }).then(function (r) {
            if (r.ok) return true;
            if (r.status !== 409) return false;
            if (body.terms_accepted_at == null && body.terms_version == null)
              return true;
            return fetch(
              base + "/rest/v1/profiles?id=eq." + encodeURIComponent(body.id),
              {
                method: "PATCH",
                headers: Object.assign({}, headers, {
                  Prefer: "return=minimal",
                }),
                body: JSON.stringify({
                  terms_accepted_at: body.terms_accepted_at,
                  terms_version: body.terms_version,
                }),
              },
            )
              .then(function (r2) {
                return r2.ok;
              })
              .catch(function () {
                return false;
              });
          });
        };
        if (!termsRec) {
          post(plain).catch(function () {});
          return;
        }
        post({
          id: d.user.id,
          email: email,
          terms_accepted_at: termsRec.at,
          terms_version: termsRec.version,
        })
          .then(function (ok) {
            if (!ok) return post(plain);
          })
          .catch(function () {});
      } catch (_) {}
    }
    function rpc(name, body, token, opts) {
      opts = opts || {};
      return supaCfg(function () {}).then(async function (cfg) {
        if (!cfg) return { kind: "noconfig" };
        var ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
        var timer = ctrl
          ? setTimeout(function () {
              try {
                ctrl.abort();
              } catch (_) {}
            }, 20000)
          : null;
        var entry = { rpc: name, at: Date.now(), uid: jwtSub(token) || null, outcome: "" };
        debug.rpcLog.push(entry);
        if (debug.rpcLog.length > 200) debug.rpcLog.shift();
        try {
          var res = await fetch(
            String(cfg.url).replace(/\/$/, "") + "/rest/v1/rpc/" + name,
            {
              method: "POST",
              headers: {
                apikey: cfg.anonKey,
                Authorization: "Bearer " + token,
                "Content-Type": "application/json",
              },
              body: JSON.stringify(body || {}),
              keepalive: !!opts.keepalive,
              signal: ctrl ? ctrl.signal : undefined,
            },
          );
          if (timer) clearTimeout(timer);
          // Anchor server time from the HTTP Date header on
          // every response: a 404 (RPC not yet exposed)
          // carries no server_now in its body, and without
          // an anchor the probe throttle and budget day
          // fall back to wall time across reloads, admitting
          // early probes under a wall jump and pinning a
          // capped budget day forever (Codex re-review).
          // Body server_now, when present, still wins via
          // the callers' noteServerNow on the parsed JSON.
          try {
            var dateHdr = res.headers && res.headers.get("date");
            if (dateHdr) noteServerNow({ now: dateHdr });
          } catch (_) {}
          var text = "";
          try {
            text = await res.text();
          } catch (_) {}
          var json = null;
          try {
            json = text ? JSON.parse(text) : null;
          } catch (_) {}
          entry.outcome = "http" + res.status;
          if (res.status === 200) {
            if (!isObj(json)) return { kind: "unknown", status: 200 };
            return { kind: "ok", status: 200, json: json };
          }
          if (res.status === 401) return { kind: "unauthorized", status: 401, json: json };
          if (res.status === 404) return { kind: "notexposed", status: 404, json: json };
          if (res.status === 403) return { kind: "authfault", status: 403, json: json };
          if (res.status === 400) {
            var code = json && (json.code || json.sqlstate) ? String(json.code || json.sqlstate) : "";
            return { kind: "badrequest", status: 400, code: code, json: json };
          }
          return { kind: "unknown", status: res.status, json: json };
        } catch (e) {
          if (timer) clearTimeout(timer);
          entry.outcome = "transport";
          return { kind: "unknown", status: 0 };
        }
      });
    }
    function verifySession(cfg, accessToken, candidateUid) {
      // 200 with matching id verifies. A candidate uid comes from the
      // stored user_id or the JWT sub hint; with neither, the id the
      // server returns for this token is the candidate (the server
      // issued it for this token, so equality is still server-proved).
      return fetch(String(cfg.url).replace(/\/$/, "") + "/auth/v1/user", {
        headers: { Authorization: "Bearer " + accessToken, apikey: cfg.anonKey },
      })
        .then(async function (res) {
          if (res.status === 401 || res.status === 403)
            return { state: "rejected" };
          if (!res.ok) return { state: "inconclusive" };
          var d = await res.json().catch(function () {
            return null;
          });
          var vid = d && (d.id || (d.user && d.user.id));
          if (!vid) return { state: "inconclusive" };
          var candidate = candidateUid || jwtSub(accessToken) || vid;
          if (vid !== candidate) return { state: "rejected", uid: vid };
          return { state: "verified", uid: vid, email: d.email || (d.user && d.user.email) || null };
        })
        .catch(function () {
          return { state: "inconclusive" };
        });
    }
    function candidateUidOf(session) {
      if (!session) return null;
      return session.user_id || jwtSub(session.access_token) || null;
    }

    /* ---------- journaled transitions ---------- */
    function stopWriters() {
      writersStopped = true;
      try {
        ctx.stopWriters();
      } catch (_) {}
    }
    // Engine-initiated reloads (credential refusal, auth fault,
    // cross-tab transition) must not discard undrained intents:
    // a commit whose drain has not landed yet lives only in
    // intents[], and a reload 30ms after the refusal loses it
    // (A15 r27: fav intent never reached the bucket). Drain
    // first: the drain preserves this tab's edits under its
    // own bound account bucket, stale-lock path included.
    // Then reload. A drain that cannot run (rebind pending,
    // no binding) falls through to the reload unchanged.
    function reloadAfterDrain() {
      var go = function () {
        setTimeout(function () {
          ctx.reload();
        }, 30);
      };
      if (!binding || isLocalMode() || !ready) {
        go();
        return;
      }
      try {
        Promise.resolve(drainIntents())
          .then(function () {
            if (intents.length) return drainIntents();
          })
          .then(go, go);
      } catch (_) {
        go();
      }
    }
    function installSessionRecords(toOwner, toGen, toSession) {
      if (toSession) {
        if (!writeVerified(K8.session, { v: 1, uid: toOwner, generation: toGen, session: toSession }))
          return false;
        if (!writeVerified(K.acct, toSession)) return false;
      } else {
        if (!removeVerified(K8.session)) return false;
        if (!removeVerified(K.acct)) return false;
      }
      return true;
    }
    function restoreSessionRecords(fromOwner, fromGen, fromSession) {
      if (fromSession) {
        var a = writeVerified(K8.session, { v: 1, uid: fromOwner, generation: fromGen, session: fromSession });
        var b = writeVerified(K.acct, fromSession);
        return a && b;
      }
      var c = removeVerified(K8.session);
      var d = removeVerified(K.acct);
      return c && d;
    }
    function writeOwner(owner, generation, authState) {
      return writeVerified(K8.owner, {
        v: 1,
        owner: owner,
        generation: generation,
        build: BUILD_ID,
        auth_state: authState || "ok",
      });
    }
    // Runs inside the lock. Returns {ok} or {ok:false, stage}.
    function transitionLocked(toOwner, toSession, authState) {
      var ownerRec = readOwner();
      var fromOwner = ownerRec ? ownerRec.owner : "guest";
      var fromGen = ownerRec ? ownerRec.generation : 0;
      var sessRec = readSessionRec();
      var fromSession = sessRec ? sessRec.session : null;
      var toGen = fromGen + 1;
      var journal = {
        v: 1,
        id: uuid(),
        phase: "intent",
        from: { owner: fromOwner, generation: fromGen, session: fromSession },
        to: { owner: toOwner, generation: toGen, session: toSession || null, auth_state: authState || "ok" },
      };
      if (!writeVerified(K8.journal, journal)) return { ok: false, stage: "intent" };
      // Outgoing bucket: apply queued intents, then save durably.
      var outBucket = loadBucketFor(fromOwner);
      handleDeviceChange(outBucket);
      var batch = intents;
      intents = [];
      batch.forEach(function (intent) {
        applyIntentToBucket(outBucket, intent);
      });
      if (watchPendingDelta) {
        outBucket.watch.hw += watchPendingDelta;
        watchPendingDelta = 0;
      }
      rebuildDisplay(outBucket);
      outBucket.saved_at = Date.now();
      if (!writeVerified(bucketKeyFor(fromOwner), outBucket)) {
        removeVerified(K8.journal);
        return { ok: false, stage: "outgoing" };
      }
      journal.phase = "outgoing-saved";
      if (!writeVerified(K8.journal, journal)) {
        removeVerified(K8.journal);
        return { ok: false, stage: "outgoing-saved" };
      }
      if (!installSessionRecords(toOwner, toGen, toSession)) {
        var restored = restoreSessionRecords(fromOwner, fromGen, fromSession);
        if (restored) {
          removeVerified(K8.journal);
          return { ok: false, stage: "session" };
        }
        // Restore failed: hold in the expired state for the from owner.
        writeOwner(fromOwner, fromGen, "expired");
        removeVerified(K8.journal);
        return { ok: false, stage: "session-restore" };
      }
      journal.phase = "session-installed";
      if (!writeVerified(K8.journal, journal)) {
        var restored2 = restoreSessionRecords(fromOwner, fromGen, fromSession);
        if (restored2) removeVerified(K8.journal);
        return { ok: false, stage: "session-installed" };
      }
      if (!writeOwner(toOwner, toGen, authState || "ok")) {
        var restored3 = restoreSessionRecords(fromOwner, fromGen, fromSession);
        if (restored3) {
          removeVerified(K8.journal);
          return { ok: false, stage: "owner" };
        }
        // Roll forward instead: retry the owner commit once.
        if (!writeOwner(toOwner, toGen, authState || "ok")) {
          return { ok: false, stage: "owner-hold", hold: true };
        }
      }
      journal.phase = "owner-committed";
      writeVerified(K8.journal, journal);
      removeVerified(K8.journal);
      touchIndex(toOwner);
      return { ok: true, generation: toGen };
    }
    function runTransition(toOwner, toSession, authState) {
      // Capture the final playback position while the writers are
      // still live: saveProgress() refuses to run once writers stop,
      // so stopping first would silently drop the last position.
      // The captured intent joins the queue that transitionLocked
      // folds into the outgoing bucket under the outgoing binding.
      try {
        ctx.captureFinal();
      } catch (_) {}
      stopWriters();
      return withLock(function () {
        return transitionLocked(toOwner, toSession, authState);
      }).then(function (res) {
        if (res && res.ok) {
          binding = { uid: toOwner, generation: res.generation };
          debug.binding = binding;
        }
        return res;
      });
    }
    function recoverJournalLocked() {
      var r = loadVerified(K8.journal, shapeJournal);
      if (r.absent) return { ok: true };
      if (r.corrupt) {
        removeVerified(K8.journal);
        return { ok: true, corrupt: true };
      }
      var j = r.value;
      if (j.phase === "intent") {
        removeVerified(K8.journal);
        return { ok: true };
      }
      if (j.phase === "owner-committed") {
        removeVerified(K8.journal);
        return { ok: true };
      }
      if (j.phase === "outgoing-saved" || j.phase === "session-installed") {
        if (!installSessionRecords(j.to.owner, j.to.generation, j.to.session)) {
          var restored = restoreSessionRecords(j.from.owner, j.from.generation, j.from.session);
          if (restored) {
            removeVerified(K8.journal);
            return { ok: true };
          }
          return { ok: false, hold: true };
        }
        if (!writeOwner(j.to.owner, j.to.generation, j.to.auth_state || "ok")) {
          var restored2 = restoreSessionRecords(j.from.owner, j.from.generation, j.from.session);
          if (restored2) {
            removeVerified(K8.journal);
            return { ok: true };
          }
          if (!writeOwner(j.to.owner, j.to.generation, j.to.auth_state || "ok"))
            return { ok: false, hold: true };
        }
        removeVerified(K8.journal);
        touchIndex(j.to.owner);
        return { ok: true };
      }
      // Unknown phase: treat as intent, discard.
      removeVerified(K8.journal);
      return { ok: true };
    }

    /* ---------- credential binding ---------- */
    function mirrorMatches(sessRec) {
      var mirror = readMirror();
      if (!sessRec) return !mirror.session && !mirror.corrupt;
      if (!mirror.session) return false;
      var m = mirror.session;
      var s = sessRec.session;
      if (m.access_token !== s.access_token) return false;
      // Strict binding (plan 5.2): expires_at must be the same
      // number, never a string-coerced lookalike, and the mirror
      // must name the bound uid (stored user_id, else JWT sub
      // hint). A mirror with no uid hint is a mismatch, not a pass.
      if (typeof s.expires_at !== "number" || m.expires_at !== s.expires_at) return false;
      var mUid = m.user_id || jwtSub(m.access_token);
      if (!mUid || mUid !== sessRec.uid) return false;
      return true;
    }
    // Inside the lock. Returns {token, uid, generation} or null.
    function captureDispatchLocked() {
      if (!binding || binding.uid === "guest" || binding.uid === "quarantine") return null;
      var owner = readOwner();
      if (!owner || owner.owner !== binding.uid || owner.generation !== binding.generation) {
        // Owner drift (another tab transitioned): refuse the
        // dispatch and reconcile via reload instead of stranding
        // dirty work on a superseded binding.
        reconcileNeeded = true;
        stopWriters();
        reloadAfterDrain();
        return null;
      }
      if (owner.auth_state === "expired") return null;
      var sessRec = readSessionRec();
      if (!sessRec || sessRec.uid !== binding.uid || sessRec.generation !== binding.generation) return null;
      if (!mirrorMatches(sessRec)) {
        reconcileNeeded = true;
        stopWriters();
        reloadAfterDrain();
        return null;
      }
      return { token: sessRec.session.access_token, uid: binding.uid, generation: binding.generation };
    }
    function canDispatch() {
      return !!(
        !isLocalMode() && ready && binding &&
        binding.uid !== "guest" && binding.uid !== "quarantine" &&
        !reconcileNeeded && !installPending && !rebindPending && !seqRunning &&
        bucket && bucket.meta.counters_restored &&
        bucket.meta.counters_origin === deviceId &&
        gateState === "open"
      );
    }

    /* ---------- timers, backoff, gate probe ---------- */
    var pullTimer = null;
    var pullRetryTimer = null;
    var probeTimer = null;
    var refreshTimer = null;
    var restartStreak = 0;
    var importResumePending = false;
    var legacyTimer = null;
    var reconcileTimer = null;
    function parseServerTime(s) {
      var ms = Date.parse(String(s || ""));
      return isFinite(ms) ? ms : null;
    }
    var lastServerNowWall = null;
    var lastServerNowMono = null;
    // True only after an actual server response in this tab
    // carried server_now. A restored anchor or wall time is
    // not server-verified: neither may roll the probe budget
    // day on its own (a forward-clock reload would otherwise
    // replenish a capped budget within one real day).
    var serverVerifiedThisTab = false;
    function noteServerNow(json) {
      if (!json) return;
      var ms = parseServerTime(json.server_now || json.now);
      if (ms != null) {
        serverVerifiedThisTab = true;
        lastServerNow = ms;
        lastServerNowWall = Date.now();
        lastServerNowMono = nowMono();
        // Persist the anchor per account as {s, w}: the
        // server time and the wall time at which it was
        // observed. A reload restores the estimate at s
        // WITHOUT advancing by wall elapsed time: wall time
        // across a reload is unverified, and advancing by it
        // let a forward-clock reload roll a capped budget
        // day and replenish the probe budget within one real
        // day (Codex re-review). The budget day instead
        // rolls on server-verified time in this tab or on
        // durably accrued monotonic time (see probeGate).
        try {
          if (binding && binding.uid)
            localStorage.setItem(
              "archive-v8-server-now:" + binding.uid,
              JSON.stringify({ s: ms, w: Date.now() })
            );
        } catch (_) {}
      }
    }
    // Server clock estimate that advances with monotonic time:
    // a capped probe makes no request, so a frozen lastServerNow
    // would pin the budget day forever and stall gate discovery
    // in a continuously open tab (Codex re-review blocker).
    // Advancing by wall-clock delta let a forward wall jump
    // replenish the daily probe budget without server contact,
    // so elapsed time is measured on the monotonic clock; a
    // wall jump in either direction cannot move the estimate.
    function serverNowEstimate() {
      if (lastServerNow == null && binding && binding.uid) {
        try {
          var raw = localStorage.getItem("archive-v8-server-now:" + binding.uid);
          var rec = null;
          try { rec = JSON.parse(raw); } catch (_) {}
          if (rec && isFinite(rec.s) && rec.s > 0) {
            lastServerNow = rec.s;
            lastServerNowWall = Date.now();
            lastServerNowMono = nowMono();
          } else {
            var saved = +raw;
            if (isFinite(saved) && saved > 0) {
              lastServerNow = saved;
              lastServerNowMono = nowMono();
            }
          }
        } catch (_) {}
      }
      if (lastServerNow == null) return Date.now();
      if (lastServerNowMono == null) return lastServerNow;
      return lastServerNow + Math.max(0, nowMono() - lastServerNowMono);
    }
    function backoffDelay() {
      var base = Math.min(300000, 5000 * Math.pow(2, Math.min(backoffAttempt, 6)));
      return Math.round(base * (0.8 + Math.random() * 0.4));
    }
    function armBackoff(extraMs) {
      var d = backoffDelay();
      if (extraMs && extraMs > d) d = extraMs;
      backoffAttempt++;
      backoffDueMono = nowMono() + d;
      return d;
    }
    function clearBackoff() {
      backoffAttempt = 0;
      backoffDueMono = 0;
    }
    function authExpiredNow() {
      var o = readOwner();
      return !!(o && o.auth_state === "expired");
    }
    function notifyUi() {
      try {
        if (ctx.onSyncUi) ctx.onSyncUi();
      } catch (_) {}
    }
    function schedulePullTimer() {
      if (pullTimer) clearTimeout(pullTimer);
      pullTimer = setTimeout(function () {
        pullTimer = null;
        if (isLocalMode() || !ready) return;
        if (typeof document !== "undefined" && document.hidden) {
          schedulePullTimer();
          return;
        }
        if (gateState === "open") pullAndMerge({ reason: "periodic" });
        else if (gateState === "unknown") probeGate("periodic");
        schedulePullTimer();
      }, 300000);
    }
    // A failed pull must retry on the backoff cadence, not
    // wait for the 300s periodic timer: armBackoff alone only
    // gates flushes, so one transport-failed periodic pull
    // left convergence (adopting a concurrent device's newer
    // row) waiting a full extra period (final21 full A8:
    // periodic pull transport at +302s, no retry inside the
    // 360s convergence window).
    function schedulePullRetry(ms) {
      if (pullRetryTimer) clearTimeout(pullRetryTimer);
      pullRetryTimer = setTimeout(function () {
        pullRetryTimer = null;
        if (isLocalMode() || !ready) return;
        if (gateState === "open") pullAndMerge({ reason: "retry" });
      }, ms);
    }
    function scheduleProbeTimer(ms) {
      if (probeTimer) clearTimeout(probeTimer);
      probeTimer = setTimeout(function () {
        probeTimer = null;
        probeGate("timer");
      }, ms || 86400000);
    }
    function scheduleRefreshTimer() {
      if (refreshTimer) clearTimeout(refreshTimer);
      if (isLocalMode() || !binding || binding.uid === "guest") return;
      // While the gate is closed there is no sync traffic to keep a
      // token warm for: proactive refresh waits until a probe opens
      // the gate (which re-arms this timer) or a 401 forces one.
      if (gateState === "closed") return;
      var rec = readSessionRec();
      if (!rec || !rec.session || !rec.session.expires_at) return;
      var dueIn = rec.session.expires_at * 1000 - Date.now() - 300000;
      if (dueIn <= 0) {
        refreshSession("proactive");
        return;
      }
      refreshTimer = setTimeout(function () {
        refreshTimer = null;
        refreshSession("proactive");
      }, Math.min(dueIn, 3600000));
    }
    var probeInFlight = false;
    // True once this tab has admitted a probe. Until then
    // the boot gate in probeGate applies: the first
    // non-sign-in probe of a boot waits out 30 monotonic
    // seconds whenever a durable probe stamp exists, so
    // spacing across a reload is at least 30 real seconds
    // even when the restored server estimate advanced by
    // wall elapsed time (a forward wall jump during the
    // reload cannot admit an early probe).
    var probeAdmittedThisTab = false;
    // First observation of the durable probe stamp in this
    // tab. A tab cannot prove spacing from the stamp alone:
    // anchorless stamps are wall time, and a forward wall
    // jump passes the durable check one real second after
    // another tab's probe, even in a tab that admitted an
    // earlier probe itself. Holding admission until 30
    // monotonic seconds after first observing a stamp this
    // tab did not write proves spacing (that probe predates
    // the observation); a newer stamp from another tab
    // restarts the observation, and this tab's own admission
    // records its stamp as observed.
    var probeStampSeen = { stamp: 0, mono: 0, uid: null };
    // Monotonic accrual anchor for the probe budget day:
    // the durable budget record carries obs_est (estimate at
    // first observation of its day) and obs_accrued_ms
    // (monotonic time accrued since, across boots and tabs).
    // The day rolls only on server-verified time in this tab
    // or when accrued monotonic time proves the midnight
    // after obs_est really passed, so neither an open-tab
    // wall jump nor a forward-clock reload can replenish a
    // capped budget, while a capped anchorless account still
    // rolls after at most the remaining active time instead
    // of pinning forever.
    var accrualAnchor = { uid: null, day: null, mono: 0 };
    // Disabled-mode contact budget (plan 6.5): at most 100 sync
    // contacts per account-day assumed. While the gate is closed
    // or unknown the only contacts are probes (apply, pull, and
    // high-water are gated off, refresh is gated off), so probes
    // are counted durably per account-day and capped below the
    // assumed bound, whatever the trigger: timer, visibility
    // return, Account render, sign-in, or reconnect.
    var PROBE_DAY_CAP = 90;
    function probeBudgetDay() {
      return new Date(serverNowEstimate()).toISOString().slice(0, 10);
    }
    function msToNextUtcDay() {
      var est = serverNowEstimate();
      var now = new Date(est);
      var next = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1);
      return Math.min(86400000, Math.max(60000, next - est + 1000));
    }
    function probeGate(reason) {
      if (isLocalMode() || !ready || !binding) return Promise.resolve(false);
      if (probeInFlight) return Promise.resolve(false);
      // An open gate needs no discovery probe; Account renders in
      // particular must not turn into probe traffic while open.
      if (gateState === "open") return Promise.resolve(false);
      // The monotonic throttle covers every trigger except a
      // fresh sign-in: a reason list here let visibility and
      // reconnect probes fall through to the durable layer,
      // whose wall stamp a forward clock jump passes early
      // (Codex re-review: second visibility probe admitted
      // after one real second under a +60s jump).
      if (
        reason !== "sign-in" &&
        lastProbeMono && nowMono() - lastProbeMono < 30000
      ) {
        // A suppressed probe must not vanish: rearm the timer for
        // the rest of the throttle window so reconnect liveness
        // never depends on an unrelated later trigger. Elapsed
        // time is monotonic within the tab: a wall-clock jump in
        // either direction can neither pass this check early nor
        // stretch the remainder, and once 30 real seconds have
        // passed the durable layer below always runs (and
        // normalizes a future last_wall) instead of this layer
        // rearming forever under a backward jump.
        scheduleProbeTimer(30000 - (nowMono() - lastProbeMono) + 250);
        return Promise.resolve(false);
      }
      if (binding.uid === "guest" || binding.uid === "quarantine")
        return Promise.resolve(false);
      if (reconcileNeeded || installPending || rebindPending) return Promise.resolve(false);
      probeInFlight = true;
      return withLock(function () {
        var cap = captureDispatchLocked();
        if (!cap) return null;
        // Always reload inside the lock: the cached bucket can
        // be stale against another tab's commit, and persisting
        // it back (throttle/cap exits included) would erase
        // that tab's saved edit and roll back the probe count
        // (Codex re-review blocker, Dec 5). The budget write
        // below only ever persists this freshly loaded bucket,
        // and only when the budget record actually changed; it
        // never routes through persistBucket, so it cannot sync
        // stale display maps over this tab's optimistic state.
        var b = loadBucketFor(binding.uid);
        var estNow = serverNowEstimate();
        var day = new Date(estNow).toISOString().slice(0, 10);
        var bud = b.meta.contact_budget;
        var rollRetryMs = 0;
        var budChanged = false;
        if (bud && bud.day) {
          if (bud.obs_day !== bud.day || !isFinite(bud.obs_est)) {
            bud.obs_day = bud.day;
            bud.obs_est = estNow;
            bud.obs_accrued_ms = 0;
            bud.obs_last_mono = monoEpochNow();
            budChanged = true;
            accrualAnchor = { uid: binding.uid, day: bud.day, mono: nowMono() };
          } else {
            // Accrue real elapsed time: in-tab delta from the
            // anchor, or this boot's monotonic age on first
            // observation after a reload. Repeated reloads
            // accrue only the real time each boot was alive.
            var delta = (accrualAnchor.uid === binding.uid && accrualAnchor.day === bud.day)
              ? Math.max(0, nowMono() - accrualAnchor.mono)
              : nowMono();
            // Cap by monotonic-epoch elapsed since the last
            // accrual persist so concurrent tabs cannot
            // accrue the same real interval twice. No slack
            // (credited once per tab per nudge) and no wall
            // clock (a forward jump between serialized tab
            // writes would inflate the cap and let the
            // second tab re-credit overlapping time).
            if (isFinite(bud.obs_last_mono)) {
              delta = Math.min(delta, Math.max(0, monoEpochNow() - bud.obs_last_mono));
            } else {
              // Pre-final31 record: credit zero this interval
              // but persist the initial monotonic stamp, or
              // every retry reloads the old shape and accrual
              // never starts.
              delta = 0;
              budChanged = true;
            }
            bud.obs_last_mono = monoEpochNow();
            if (delta > 0) {
              bud.obs_accrued_ms = (bud.obs_accrued_ms || 0) + delta;
              budChanged = true;
            }
            accrualAnchor = { uid: binding.uid, day: bud.day, mono: nowMono() };
          }
        }
        var rollObsEst = estNow;
        var rollAccrued = 0;
        if (bud && bud.day) {
          var obsDate = new Date(bud.obs_est);
          var proofMidnight =
            Date.UTC(obsDate.getUTCFullYear(), obsDate.getUTCMonth(), obsDate.getUTCDate() + 1);
          var remainAtObs = proofMidnight - bud.obs_est;
          var accruedProof = (bud.obs_accrued_ms || 0) >= remainAtObs;
          if (accruedProof) {
            // Accrued proof rolls even when a restored anchor
            // keeps the estimate on the budget day across
            // short boots: the proof itself establishes that
            // the midnight after obs_est really passed, so
            // the roll target is that midnight's day (or the
            // estimate day, if later).
            // The proof instant (obs_est + accrued) may span
            // several midnights. Roll to its day and carry
            // the excess accrual into the new day with
            // obs_est at its midnight: storing the old
            // anchored estimate here made the next proof
            // re-establish the same midnight, stranding a
            // second capped day (Codex re-review).
            var proofInstant = bud.obs_est + (bud.obs_accrued_ms || 0);
            var proofDate = new Date(proofInstant);
            var proofDay = proofDate.toISOString().slice(0, 10);
            if (proofDay >= day) {
              day = proofDay;
              rollObsEst = Date.UTC(proofDate.getUTCFullYear(), proofDate.getUTCMonth(), proofDate.getUTCDate());
              rollAccrued = proofInstant - rollObsEst;
            }
          } else if (bud.day < day && !serverVerifiedThisTab) {
            rollRetryMs = Math.min(86400000, Math.max(1000, remainAtObs - (bud.obs_accrued_ms || 0) + 250));
            day = bud.day;
          } else if (bud.probes >= PROBE_DAY_CAP && !serverVerifiedThisTab) {
            // Capped with a frozen anchored estimate: retry
            // when accrual proof completes, not at the
            // estimate's (possibly never-reached) midnight.
            rollRetryMs = Math.min(86400000, Math.max(1000, remainAtObs - (bud.obs_accrued_ms || 0) + 250));
          }
        }
        // The durable day only ever rolls forward: tabs estimate
        // server time from different anchors, so near midnight
        // one tab can compute an earlier day than the durable
        // record. Rolling backward would reset the shared count
        // and re-arm the full budget; a durable day ahead of
        // this tab's estimate keeps counting instead. A roll
        // preserves last_wall and gen: resetting the stamp
        // would bypass the boot/stamp spacing gates for the
        // first probe of the new day.
        if (!bud || (bud.day && bud.day < day)) {
          bud = {
            day: day, probes: 0,
            last_wall: (bud && bud.last_wall) || 0,
            gen: bud ? bud.gen : undefined,
            obs_day: day, obs_est: rollObsEst, obs_accrued_ms: rollAccrued, obs_last_mono: monoEpochNow(),
          };
          budChanged = true;
          accrualAnchor = { uid: binding.uid, day: day, mono: nowMono() };
        } else if (!bud.day) {
          bud.day = day;
          bud.obs_day = day;
          bud.obs_est = estNow;
          bud.obs_accrued_ms = 0;
          bud.obs_last_mono = monoEpochNow();
          budChanged = true;
          accrualAnchor = { uid: binding.uid, day: day, mono: nowMono() };
        }
        function persistBudget() {
          if (!budChanged) return true;
          b.meta.contact_budget = bud;
          b.saved_at = Date.now();
          rebuildDisplay(b);
          var okB = writeVerified(bucketKeyFor(binding.uid), b);
          if (okB) bucket = b;
          return okB;
        }
        // Durable 30s probe throttle: the in-memory throttle
        // resets on every boot, so a reload burst (boot probe
        // per navigation) minted a probe per boot against a
        // closed gate (A22: 7 probes across sign-in + 5
        // reloads). The last-probe wall time persists in the
        // contact budget; a fresh sign-in bypasses it.
        // A fresh sign-in bypasses the throttle, but sign-in
        // reloads into boot-install, so the bypass keys on the
        // binding generation recorded at the last probe: a new
        // generation (fresh sign-in) probes immediately, while
        // same-generation reload bursts stay throttled.
        var freshSignIn = reason === "sign-in" || bud.gen !== binding.generation;
        // The durable throttle measures in server-estimate
        // time, not wall time: the estimate advances only by
        // monotonic elapsed time from a persisted server
        // anchor, so a wall jump in either direction can
        // neither pass the throttle early nor stall it, and
        // same-tab spacing measured here equals the real
        // elapsed time the in-memory layer already proved
        // (no second 30s window after a backward jump).
        // last_wall keeps its field name; its value is now
        // an estimate-time stamp. A stamp ahead of the
        // estimate (legacy wall stamp, anchor-restore gap,
        // corrupt record) is normalized to the estimate and
        // persisted, bounding any stall to one window.
        if (bud.last_wall && bud.last_wall > estNow) {
          bud.last_wall = estNow;
          budChanged = true;
        }
        // Record the stamp observation before any throttle
        // return, so the stamp gate below measures from the
        // first sighting instead of stacking a second window
        // after the boot/durable gates expire.
        if (!freshSignIn && bud.last_wall &&
            (probeStampSeen.stamp !== bud.last_wall || probeStampSeen.uid !== binding.uid)) {
          probeStampSeen = { stamp: bud.last_wall, mono: nowMono(), uid: binding.uid };
        }
        if (!freshSignIn && bud.last_wall && estNow - bud.last_wall < 30000) {
          persistBudget();
          return { throttled: 30000 - (estNow - bud.last_wall) + 250 };
        }
        // Boot gate: the restored estimate advances by
        // wall elapsed time across a reload, so the
        // estimate check above cannot by itself prove 30
        // real seconds passed since the last probe of the
        // previous boot (a forward wall jump during the
        // reload inflates the elapsed estimate). Until
        // this tab admits its first probe, hold every
        // non-sign-in probe until 30 monotonic seconds
        // after boot whenever a durable stamp exists:
        // the previous probe necessarily predates boot,
        // so spacing is at least 30 real seconds. The
        // timer rearm keeps discovery live; a fresh
        // sign-in bypasses as before.
        if (!freshSignIn && bud.last_wall && !probeAdmittedThisTab && nowMono() < 30000) {
          persistBudget();
          return { throttled: 30000 - nowMono() + 250 };
        }
        // Stamp-observation gate (see probeStampSeen): the
        // boot gate only covers a first probe attempted
        // inside 30s of boot. Any tab first observing another
        // tab's stamp here cannot trust the durable check
        // above under an anchorless wall jump, so hold
        // admission for 30 monotonic seconds from that
        // observation.
        if (!freshSignIn && bud.last_wall) {
          if (nowMono() - probeStampSeen.mono < 30000) {
            persistBudget();
            return { throttled: 30000 - (nowMono() - probeStampSeen.mono) + 250 };
          }
        }
        if (bud.probes >= PROBE_DAY_CAP) {
          persistBudget();
          return { budgetCapped: true, retryMs: rollRetryMs || msToNextUtcDay() };
        }
        bud.probes++;
        probeAdmittedThisTab = true;
        bud.last_wall = estNow;
        probeStampSeen = { stamp: estNow, mono: nowMono(), uid: binding.uid };
        bud.gen = binding.generation;
        budChanged = true;
        // The budget increment must be durable before the RPC:
        // probing on a failed write would let every tab (and
        // every retry) spend budget no durable record counts.
        if (!persistBudget()) return { budgetWriteFailed: true };
        return cap;
      }).then(function (cap) {
        if (cap && cap.budgetWriteFailed) {
          probeInFlight = false;
          setDetail("probe_budget_write_failed");
          scheduleProbeTimer(30000);
          return false;
        }
        if (cap && cap.throttled) {
          probeInFlight = false;
          scheduleProbeTimer(cap.throttled);
          return false;
        }
        if (cap && cap.budgetCapped) {
          probeInFlight = false;
          setDetail("probe_budget_capped");
          scheduleProbeTimer(cap.retryMs || msToNextUtcDay());
          return false;
        }
        if (!cap) {
          probeInFlight = false;
          return false;
        }
        lastProbeMono = nowMono();
        return rpc("progress_now", {}, cap.token).then(function (res) {
          probeInFlight = false;
          if (res.kind === "ok") {
            noteServerNow(res.json);
            if (res.json.sync_enabled === true) {
              var wasClosed = gateState !== "open";
              gateState = "open";
              debug.gateState = "open";
              setDetail("");
              clearBackoff();
              scheduleProbeTimer(86400000);
              scheduleRefreshTimer();
              if (bucket && (!bucket.meta.counters_restored || bucket.meta.counters_origin !== deviceId || bucket.meta.seq_generation !== binding.generation)) {
                runSignInSequence("probe-open");
              } else {
                pullAndMerge({ reason: "probe-open" }).then(function () {
                  scheduleFlush();
                });
              }
              if (wasClosed) notifyUi();
              return true;
            }
            gateState = "closed";
            debug.gateState = "closed";
            setDetail("gate_closed");
            scheduleProbeTimer(86400000);
            notifyUi();
            return false;
          }
          if (res.kind === "unauthorized") {
            refreshSession("probe-401");
            return false;
          }
          if (res.kind === "notexposed" || res.kind === "noconfig") {
            gateState = "closed";
            debug.gateState = "closed";
            setDetail("rpc_not_exposed");
            scheduleProbeTimer(3600000);
            notifyUi();
            return false;
          }
          if (res.kind === "authfault") {
            reconcileNeeded = true;
            setDetail("auth_fault");
            reloadAfterDrain();
            return false;
          }
          setDetail("probe_unknown");
          // The retry must land outside the 30-second throttle
          // window; a 16-24s retry would be suppressed on arrival.
          scheduleProbeTimer(Math.max(31000, Math.min(3600000, backoffDelay() * 4)));
          return false;
        });
      }).catch(function () {
        probeInFlight = false;
        return false;
      });
    }

    /* ---------- flush: build, dispatch, settlement ---------- */
    var lastCommitMono = 0;
    function hasDirtyWork(b) {
      if (!b) return false;
      var items = b.meta.items;
      for (var k in items) {
        var it = items[k];
        // Future items are excluded from flush; counting
        // their queued work as dirty rearms a dispatch that
        // can never send it, forever.
        if (it.state === "future") continue;
        if (it.state === "dirty" || it.state === "sent") return true;
        if (it.pending || it.inflight) return true;
      }
      if (b.watch) {
        // A future watch item is server-governed: its frozen
        // snapshot is not eligible work while future holds
        // (a pull re-evaluates it), so it must not keep the
        // bucket dirty or the no-send path rearms forever.
        var witD = getItem(b, "watch", b.watch.device_id || deviceId, false);
        var watchFuture = witD && (witD.state === "future" || witD.next_ver > MAX_VER);
        if (!watchFuture && (b.watch.sent || b.watch.hw > b.watch.confirmed)) return true;
      }
      if (b.watch && b.watch.unresolved_old && watchResendDue) {
        var owitD = getItem(b, "watch", b.watch.unresolved_old.old_device_id, false);
        if (!(owitD && (owitD.state === "future" || owitD.next_ver > MAX_VER))) return true;
      }
      return false;
    }
    function hasSentWork(b) {
      if (!b) return false;
      var items = b.meta.items;
      for (var k in items) if (items[k].state === "sent" || items[k].inflight) return true;
      if (b.watch && b.watch.sent) return true;
      return false;
    }
    var flushArmedMono = 0;
    var flushArmedExpedited = false;
    function scheduleFlush(immediate, keepalive) {
      if (isLocalMode() || !ready) return;
      lastCommitMono = nowMono();
      var now = nowMono();
      var due;
      if (immediate) {
        due = Math.max(now, backoffDueMono, lastFlushMono ? lastFlushMono + 2000 : 0);
      } else {
        // Debounce with a max wait: the 5-second debounce is
        // anchored to action commits, but repeated non-commit
        // scheduleFlush calls (visibility returns, pull
        // completions) must not defer the flush forever. The
        // due time is capped at 30 seconds after the timer was
        // first armed, matching the plan cadence of at most
        // one flush per 30 seconds while work keeps arriving;
        // backoff and spacing floors still dominate the cap.
        due = now + 5000;
        if (flushTimer && flushArmedMono) due = Math.min(due, flushArmedMono + 30000);
        if (lastFlushMono) due = Math.max(due, lastFlushMono + 30000);
        if (backoffDueMono) due = Math.max(due, backoffDueMono);
        // Watch-only traffic stays at most once per minute.
        if (bucket && !hasDirtyWork(bucket)) due = Math.max(due, now + 60000);
        else if (bucket && bucket.watch && bucket.watch.hw > bucket.watch.confirmed) {
          var onlyWatch = true;
          var items = bucket.meta.items;
          for (var k in items) {
            if (items[k].state === "dirty" || items[k].state === "sent") onlyWatch = false;
          }
          if (onlyWatch && lastFlushMono) due = Math.max(due, lastFlushMono + 60000);
        }
      }
      // An armed expedited due is a hard deadline: a debounced
      // schedule must never replace an immediate continuation
      // timer with a later one and postpone an owed chunk
      // (Codex re-review). Ordinary armed dues get no such
      // preservation: commits retain trailing debounce, each
      // pushing the due to commit+5s up to the 30s max wait.
      // Dispatch reads the fresh bucket, so commits landing
      // before the expedited due are still included in it.
      var armedExpedited = !!(flushTimer && flushArmedExpedited && flushDueMono);
      if (armedExpedited && flushDueMono < due) due = flushDueMono;
      flushArmedExpedited = !!immediate || armedExpedited;
      flushDueMono = due;
      if (!flushTimer) flushArmedMono = now;
      if (flushTimer) clearTimeout(flushTimer);
      flushTimer = setTimeout(function () {
        flushTimer = null;
        flushArmedMono = 0;
        flushArmedExpedited = false;
        dispatchFlush(!!keepalive);
      }, Math.max(0, due - now));
    }
    function wireRow(e) {
      var row = {
        kind: e.kind,
        item_id: e.item_id,
        value: clone(e.value),
        deleted: !!e.deleted,
        ver: e.ver,
        mutation_id: e.mutation_id,
        // Identity is frozen at mint/presentation and validated
        // before dispatch; the wire never reconstructs it from
        // the current device id.
        origin: e.origin,
      };
      if (e.group) row.group = e.group;
      return row;
    }
    function buildUnits(b) {
      var units = [];
      var groupMap = {};
      var items = b.meta.items;
      function addEntry(e) {
        if (e.group) {
          if (!groupMap[e.group]) {
            groupMap[e.group] = { group: e.group, entries: [], seq: e.seq || 0 };
            units.push(groupMap[e.group]);
          }
          groupMap[e.group].entries.push(e);
          if ((e.seq || 0) < groupMap[e.group].seq) groupMap[e.group].seq = e.seq || 0;
        } else {
          units.push({ group: null, entries: [e], seq: e.seq || 0 });
        }
      }
      for (var key in items) {
        var it = items[key];
        var kind = key.slice(0, key.indexOf(":"));
        var itemId = key.slice(key.indexOf(":") + 1);
        if (kind === "watch") continue;
        if (it.state === "future") continue;
        if (it.inflight) {
          addEntry({
            kind: kind, item_id: itemId, value: clone(it.inflight.value),
            deleted: !!it.inflight.deleted, ver: it.inflight.ver,
            mutation_id: it.inflight.mutation_id, group: it.inflight.group || null,
            // Presented identity is frozen: a record still
            // missing its origin (no backfill source survived)
            // must settle locally invalid, never replay under
            // the current device id.
            origin: it.inflight.origin || null, seq: it.inflight.seq || it.seq || 0, sent: true,
          });
        } else if (it.pending && it.state === "dirty") {
          addEntry({
            kind: kind, item_id: itemId, value: clone(it.pending.value),
            deleted: !!it.pending.deleted, ver: it.pending.ver,
            mutation_id: it.pending.mutation_id, group: it.pending.group || null,
            // A frozen pending was presented once already, so
            // it follows the same rule; a never-presented
            // pending takes the current device as its mint
            // identity (stamped durably at freeze).
            origin: it.pending.origin || (it.pending.frozen ? null : deviceId),
            seq: it.pending.seq || it.seq || 0, sent: false,
          });
        }
      }
      // Watch snapshot: re-push the frozen sent snapshot, or mint one.
      var w = b.watch;
      var witS = getItem(b, "watch", w.device_id || deviceId, false);
      var sentFuture = witS && (witS.state === "future" || witS.next_ver > MAX_VER);
      if (w.sent && !sentFuture) {
        addEntry({
          kind: "watch", item_id: w.device_id || deviceId,
          value: { v: 3, sec: w.sent.sec }, deleted: false,
          ver: w.sent.ver, mutation_id: w.sent.mutation_id,
          group: null, origin: w.device_id || deviceId,
          seq: w.sent.seq || 0, sent: true, watch: true,
        });
      } else if (w.hw > w.confirmed && b.meta.watch_invalid_sec !== w.hw) {
        var wit = getItem(b, "watch", deviceId, true);
        // A watch item at the version bound is future: the
        // server row governs and no new watch write may mint
        // past MAX_VER (Codex re-review).
        if (wit.state === "future" || wit.next_ver > MAX_VER) {
          // fall through without minting
        } else
        addEntry({
          kind: "watch", item_id: deviceId,
          value: { v: 3, sec: w.hw }, deleted: false,
          ver: wit.next_ver, mutation_id: uuid(),
          group: null, origin: deviceId,
          seq: b.meta.seq + 1, sent: false, watch: true, mintWatch: true,
        });
      }
      // Unresolved old watch resend under the old identity.
      // A future old watch item means the server row governs
      // that identity: the frozen replay is not eligible
      // while future holds, and the resend stops counting
      // as dirty work until a pull re-evaluates it (the
      // pull merge re-arms watchResendDue when the pulled
      // row falls short of the replayed seconds).
      var oldWit = w.unresolved_old ? getItem(b, "watch", w.unresolved_old.old_device_id, false) : null;
      if (oldWit && (oldWit.state === "future" || oldWit.next_ver > MAX_VER)) watchResendDue = false;
      if (w.unresolved_old && watchResendDue) {
        var u = w.unresolved_old;
        addEntry({
          kind: "watch", item_id: u.old_device_id,
          value: { v: 3, sec: u.sent_sec }, deleted: false,
          ver: u.sent_ver, mutation_id: u.sent_mutation_id,
          group: null, origin: u.old_device_id,
          seq: b.meta.seq + 2, sent: true, watch: true, resend: true,
        });
      }
      // Quarantined-group settlement probe, once per settlement
      // cycle. The cycle counter is persisted in bucket meta: a
      // boot-scoped counter resets on reload and can collide with
      // the persisted probed cycle, suppressing the probe for a
      // whole sign-in cycle.
      if (b.meta.quarantined_probed_cycle !== (b.meta.settlement_cycle || 0)) {
        (b.invalid || []).forEach(function (entry) {
          if (!entry.group || !entry.quarantined || !entry.members) return;
          entry.members.forEach(function (m) {
            addEntry({
              kind: m.kind, item_id: m.item_id, value: clone(m.value),
              deleted: !!m.deleted, ver: m.ver, mutation_id: m.mutation_id,
              group: m.group, origin: m.origin || null,
              seq: b.meta.seq + 3, sent: true, probe: true, probeGroup: entry.group_id,
            });
          });
        });
      }
      units.sort(function (a, b2) {
        return a.seq - b2.seq;
      });
      // Group completeness: a group is presented whole or not at
      // all. Hold a group while any member is still queued as
      // next behind a sent or frozen predecessor, or while the
      // dispatchable entries fall short of the standing intent's
      // membership (a member held as future, for example). The
      // held members stay queued; the group dispatches whole
      // once every member is dispatchable.
      var nextGroups = {};
      for (var nk in items) {
        var nx = items[nk].next;
        if (nx && nx.group) nextGroups[nx.group] = true;
      }
      units = units.filter(function (u) {
        if (!u.group) return true;
        if (nextGroups[u.group]) return false;
        var intent = (b.meta.group_intents || {})[u.group];
        if (intent && intent.members && u.entries.length < intent.members) return false;
        return true;
      });
      units.forEach(function (u) {
        u.entries.sort(function (a, b2) {
          return (a.seq || 0) - (b2.seq || 0);
        });
      });
      return units;
    }
    // Outgoing validation (plan 6.2, SQL contract): a row the
    // server would settle invalid must never be frozen or sent.
    // Payload bounds mirror validatePayload; version, mutation,
    // group, origin, and value-size bounds mirror the SQL checks.
    function validateOutgoing(e) {
      if (!isInt(e.ver) || e.ver < 1 || e.ver > MAX_VER) return "invalid_ver";
      if (typeof e.mutation_id !== "string" || charLen(e.mutation_id) < 1 || charLen(e.mutation_id) > 64)
        return "invalid_mutation_id";
      if (e.group != null && (typeof e.group !== "string" || charLen(e.group) < 1 || charLen(e.group) > 64))
        return "invalid_group";
      if (typeof e.origin !== "string" || charLen(e.origin) < 1 || charLen(e.origin) > 64)
        return "invalid_origin";
      // validatePayload mirrors the SQL payload checks including
      // the pg_column_size <= 1024 bound via the binary-size
      // estimate; no separate text-length check remains.
      var v = validatePayload(e.kind, e.item_id, e.value, !!e.deleted, e.origin);
      if (v === "future") return "invalid_payload_version";
      if (v !== "ok") return v;
      return "ok";
    }
    // A locally invalid action settles exactly as a server invalid
    // would: payload to the invalid list with its reason, display
    // back to server state, queued next action promoted.
    function localInvalidSingleton(b, e, reason) {
      if (e.watch) {
        if (b.watch.sent && b.watch.sent.mutation_id === e.mutation_id) b.watch.sent = null;
        // A locally invalid old-watch replay settles
        // terminally, exactly as a server invalid would:
        // leaving unresolved_old and watchResendDue set made
        // every later flush rebuild the same invalid replay,
        // settle it again, and rearm on the still-dirty
        // bucket forever (Codex re-review).
        if (e.resend && b.watch.unresolved_old &&
            b.watch.unresolved_old.sent_mutation_id === e.mutation_id) {
          b.watch.unresolved_old = null;
          watchResendDue = false;
        }
        b.meta.watch_invalid_sec = e.value && e.value.sec;
        pushInvalid(b, {
          kind: "watch", item_id: e.item_id, value: clone(e.value),
          deleted: false, reason: reason, at_seq: e.seq || 0,
          mutation_id: e.mutation_id,
        });
        return;
      }
      var it = getItem(b, e.kind, e.item_id, false);
      if (it) {
        it.inflight = null;
        it.pending = null;
        if (it.next) {
          it.pending = it.next;
          it.next = null;
          it.state = "dirty";
        } else {
          it.state = "invalid";
        }
      }
      pushInvalid(b, {
        kind: e.kind, item_id: e.item_id, value: clone(e.value),
        deleted: !!e.deleted, reason: reason, at_seq: e.seq || 0,
        mutation_id: e.mutation_id,
      });
    }
    function localInvalidGroup(b, u, reason) {
      pushInvalid(b, {
        group: true, group_id: u.group, quarantined: false,
        reason: reason,
        members: u.entries.map(function (e) {
          return {
            kind: e.kind, item_id: e.item_id, value: clone(e.value),
            deleted: !!e.deleted, ver: e.ver,
            mutation_id: e.mutation_id, group: u.group,
            origin: e.origin || null,
          };
        }),
        at_seq: b.meta.seq,
      });
      u.entries.forEach(function (e) {
        var it = getItem(b, e.kind, e.item_id, false);
        if (!it) return;
        it.inflight = null;
        it.pending = null;
        if (it.next) {
          it.pending = it.next;
          it.next = null;
          it.state = "dirty";
        } else {
          it.state = "invalid";
        }
      });
      if (b.meta.group_intents) delete b.meta.group_intents[u.group];
    }
    function chunkUnits(units) {
      var chunks = [];
      var cur = [];
      var n = 0;
      units.forEach(function (u) {
        if (n > 0 && n + u.entries.length > 200) {
          chunks.push(cur);
          cur = [];
          n = 0;
        }
        cur.push(u);
        n += u.entries.length;
      });
      if (cur.length) chunks.push(cur);
      return chunks;
    }
    function dispatchFlush(keepalive) {
      if (isLocalMode() || !ready || flushInFlight) return Promise.resolve(false);
      if (!canDispatch()) {
        if (gateState === "unknown") probeGate("flush");
        // Counters restored under a different device origin
        // (device-key regeneration that reached this bucket
        // without a counters reset) block dispatch permanently:
        // canDispatch stays false, no sequence is triggered by
        // the probe-open or online checks, and periodic pulls
        // never restore counters. Route it to the sign-in
        // sequence, whose restoration re-anchors counters to
        // this device; rearm below keeps the flush live until
        // restoration lands.
        if (bucket && bucket.meta.counters_restored && bucket.meta.counters_origin !== deviceId)
          runSignInSequence("origin-mismatch");
        // A consumed flush timer must not strand dirty work
        // behind a transient blocker (sign-in sequence still
        // running, counters unrestored, install/reconcile in
        // flight): rearm so the flush retries when the
        // blocker clears instead of waiting for the 300s
        // periodic pull (seed-flush timeouts, A3/A15/A32).
        // A closed gate is not transient: probe discovery
        // owns rearming there.
        if (bucket && hasDirtyWork(bucket) &&
            (seqRunning || reconcileNeeded || installPending || rebindPending ||
             !bucket.meta.counters_restored || bucket.meta.counters_origin !== deviceId ||
             gateState === "unknown"))
          // An owed chunk continuation keeps the immediate
          // cadence through the blocker (the 2s spacing and
          // backoff floors still pace it); other work rearms
          // debounced.
          scheduleFlush(flushContinuation);
        return Promise.resolve(false);
      }
      flushInFlight = true;
      lastFlushMono = nowMono();
      var sentEntries = null;
      var dispatchGen = null;
      var heldInvalid = false;
      return withLock(function () {
        var cap = captureDispatchLocked();
        if (!cap) return null;
        dispatchGen = cap.generation;
        var fresh = loadBucketFor(binding.uid);
        handleDeviceChange(fresh);
        // The counter gate must hold on the durable bucket
        // dispatch actually sends from: handleDeviceChange can
        // reset counters for a regenerated device key, and
        // building units anyway would present versions minted
        // against unrestored counters (Codex re-review).
        if (!fresh.meta.counters_restored || fresh.meta.counters_origin !== deviceId) {
          fresh.saved_at = Date.now();
          writeVerified(bucketKeyFor(binding.uid), fresh);
          bucket = fresh;
          scheduleSequenceRetry();
          return null;
        }
        if (watchPendingDelta) {
          fresh.watch.hw += watchPendingDelta;
          watchPendingDelta = 0;
        }
        var units = buildUnits(fresh);
        // Validate before freezing: invalid units settle locally
        // and never reach the wire; a group with any invalid
        // member (or over the 200-row cap, which groups may not
        // split across) is held whole, never sent in part.
        // Probe and resend replays keep their presented identity
        // but are validated like everything else: a row the
        // server would settle invalid must never be sent, even
        // as a settlement probe (Codex re-review). An invalid
        // probe settles locally for this cycle: the group stays
        // quarantined and the probe is not repeated until the
        // next settlement cycle.
        var sendable = [];
        units.forEach(function (u) {
          var reason = null;
          if (u.entries.length > 200) {
            reason = "invalid_group";
          } else {
            for (var i = 0; i < u.entries.length; i++) {
              var e = u.entries[i];
              var v = validateOutgoing(e);
              if (v !== "ok") {
                reason = v;
                break;
              }
            }
          }
          if (!reason) {
            sendable.push(u);
            return;
          }
          heldInvalid = true;
          if (u.entries[0] && u.entries[0].probe) {
            fresh.meta.quarantined_probed_cycle = fresh.meta.settlement_cycle || 0;
            setDetail("probe_invalid_held");
          } else if (u.group) localInvalidGroup(fresh, u, reason);
          else localInvalidSingleton(fresh, u.entries[0], reason);
        });
        if (heldInvalid) setDetail("outgoing_invalid_held");
        var chunks = chunkUnits(sendable);
        flushContinuation = chunks.length > 1;
        if (flushContinuation) flushContinuationGen++;
        if (!chunks.length) {
          if (heldInvalid) {
            rebuildDisplay(fresh);
            fresh.saved_at = Date.now();
            writeVerified(bucketKeyFor(binding.uid), fresh);
          }
          bucket = fresh;
          return null;
        }
        sentEntries = [];
        chunks[0].forEach(function (u) {
          u.entries.forEach(function (e) {
            sentEntries.push(e);
          });
        });
        // Freeze payloads durably before any network call.
        sentEntries.forEach(function (e) {
          if (e.probe || e.resend) return;
          if (e.watch) {
            if (e.mintWatch) {
              var wit = getItem(fresh, "watch", deviceId, true);
              fresh.watch.sent = {
                sec: e.value.sec, ver: e.ver, mutation_id: e.mutation_id,
                seq: ++fresh.meta.seq,
              };
              e.seq = fresh.watch.sent.seq;
              wit.next_ver = e.ver + 1;
            }
            return;
          }
          var it = getItem(fresh, e.kind, e.item_id, true);
          if (!e.sent) {
            if (!it.pending.origin) it.pending.origin = e.origin;
            it.inflight = clone(it.pending);
            it.pending = null;
            it.state = "sent";
          }
        });
        fresh.meta.inflight_batch = {
          batch_id: uuid(),
          generation: dispatchGen,
          sent_wall_ms: Date.now(),
          mutation_ids: sentEntries.map(function (e) {
            return e.mutation_id;
          }),
        };
        rebuildDisplay(fresh);
        fresh.saved_at = Date.now();
        if (!writeVerified(bucketKeyFor(binding.uid), fresh)) {
          bucket = loadBucketFor(binding.uid);
          return null;
        }
        bucket = fresh;
        baseline = snapshotDisplay();
        syncStMapsOnly();
        return cap;
      }).then(function (cap) {
        if (!cap || !sentEntries || !sentEntries.length) {
          flushInFlight = false;
          notifyUi();
          // A null capture (owner/session record still
          // settling during sign-in install) must not strand
          // dirty work either: rearm and let the next timer
          // fire capture the settled credential.
          if (bucket && hasDirtyWork(bucket)) scheduleFlush();
          return false;
        }
        var rows = sentEntries.map(wireRow);
        return rpc("progress_apply", { p_rows: rows }, cap.token, {
          keepalive: !!keepalive,
        }).then(function (res) {
          // Hold the in-flight guard through settlement: clearing
          // it at response time lets a flush timer capture the
          // still-inflight batch and re-present the same frozen
          // mutations before settlement adopts the ack (A8
          // final19: duplicate fav dispatch after the held
          // response released). Settlement's own tail schedules
          // the next flush, so liveness does not depend on the
          // timer that fires inside this window.
          return handleApplyResult(res, sentEntries, dispatchGen).then(
            function (out) {
              flushInFlight = false;
              // Settlement's notifyUi ran while the guard was
              // still held, so it rendered "syncing"; render
              // again now that the guard is clear or the
              // status line stays at rank 9 until the next
              // pull (A1/A2 final20).
              notifyUi();
              return out;
            },
            function (err) {
              flushInFlight = false;
              notifyUi();
              throw err;
            },
          );
        });
      }).catch(function () {
        flushInFlight = false;
        notifyUi();
        armBackoff();
        scheduleFlush();
        return false;
      });
    }
    function validateApplyResponse(json, sentEntries) {
      if (!isObj(json)) return false;
      if (json.sync_disabled !== false) return false;
      if (!Array.isArray(json.results)) return false;
      if (json.results.length !== sentEntries.length) return false;
      var known = {
        applied: 1, duplicate: 1, stale: 1, fenced: 1, blocked_future: 1,
        invalid: 1, group_aborted: 1, deferred: 1, retryable: 1,
      };
      for (var i = 0; i < sentEntries.length; i++) {
        var r = json.results[i];
        var e = sentEntries[i];
        if (!isObj(r)) return false;
        if (r.mutation_id !== e.mutation_id) return false;
        // SQL echoes ver as null when the sent version itself was
        // malformed; that invalid result must still settle instead
        // of poisoning the whole response as unknown-outcome.
        if (r.ver !== e.ver && !(r.ver === null && r.status === "invalid")) return false;
        if (r.kind !== e.kind || r.item_id !== e.item_id) return false;
        if (!known[r.status]) return false;
        if (r.row != null) {
          if (!isObj(r.row)) return false;
          if (!binding || r.row.user_id !== binding.uid) return false;
          // Same version bound as pulled rows: an oversized ack
          // version must never reach the next_ver advance. A row
          // beyond the SQL contract invalidates the response as
          // unknown-outcome; the capped advance in adoptCanonical
          // is the second line for rows at the bound itself.
          if (!isInt(r.row.item_version) || r.row.item_version < 0 || r.row.item_version > MAX_VER) return false;
          if (r.row.fence_epoch !== undefined && r.row.fence_epoch !== null &&
              (!isInt(r.row.fence_epoch) || r.row.fence_epoch < 0 || r.row.fence_epoch > 2147483647)) return false;
          var v = validatePayload(r.kind, r.item_id, r.row.value, r.row.deleted, r.row.origin_device);
          if (v !== "ok" && v !== "future") return false;
        }
      }
      return true;
    }
    function handleApplyResult(res, sentEntries, dispatchGen) {
      // The continuation flag belongs to this dispatch's
      // settlement only; non-settlement exits (gate closure,
      // 401, unknown outcome) clear it so a later settlement
      // cannot inherit a stale immediate-continuation.
      var contFlag = flushContinuation;
      flushContinuation = false;
      if (res.kind === "ok" && isObj(res.json) && res.json.sync_disabled === true) {
        // Validated non-application for the whole batch: return items
        // to dirty with identical mutations and pause until a probe
        // reports the gate open. Groups stay whole. Returned
        // mutations are frozen: later edits queue behind them as
        // next instead of overwriting the presented payload, and
        // the frozen watch snapshot is kept, not re-minted, so the
        // replay after reopening is byte-identical in identity,
        // version, payload, and sequence position.
        gateState = "closed";
        debug.gateState = "closed";
        setDetail("gate_closed");
        return withLock(function () {
          var b = loadBucketFor(binding.uid);
          sentEntries.forEach(function (e) {
            if (e.probe || e.resend) return;
            if (e.watch) return;
            var it = getItem(b, e.kind, e.item_id, false);
            if (it && it.inflight && it.inflight.mutation_id === e.mutation_id) {
              it.pending = it.inflight;
              it.pending.frozen = true;
              it.inflight = null;
              it.state = "dirty";
            }
          });
          b.meta.inflight_batch = null;
          bucket = b;
          persistBucket();
        }).then(function () {
          scheduleProbeTimer(86400000);
          notifyUi();
          return false;
        });
      }
      if (res.kind === "unauthorized") {
        setDetail("apply_401");
        armBackoff();
        refreshSession("apply-401");
        return Promise.resolve(false);
      }
      if (res.kind === "authfault") {
        reconcileNeeded = true;
        setDetail("auth_fault");
        reloadAfterDrain();
        return Promise.resolve(false);
      }
      if (res.kind === "notexposed" || res.kind === "noconfig") {
        gateState = "closed";
        debug.gateState = "closed";
        setDetail("rpc_not_exposed");
        armBackoff();
        scheduleProbeTimer(3600000);
        notifyUi();
        return Promise.resolve(false);
      }
      if (res.kind === "badrequest") {
        setDetail("apply_badrequest:" + (res.code || res.status));
        armBackoff(300000);
        scheduleFlush();
        return Promise.resolve(false);
      }
      if (res.kind !== "ok" || !validateApplyResponse(res.json, sentEntries)) {
        setDetail("apply_unknown_outcome");
        armBackoff();
        scheduleFlush();
        return Promise.resolve(false);
      }
      flushContinuation = contFlag;
      return settleApply(res.json, sentEntries, dispatchGen);
    }

    function pushInvalid(b, entry) {
      b.invalid = (b.invalid || []).filter(function (x) {
        if (entry.group) return !(x.group && x.group_id === entry.group_id);
        return !(x.kind === entry.kind && x.item_id === entry.item_id && !x.group);
      });
      b.invalid.push(entry);
    }
    function resolveInvalidFor(b, kind, itemId) {
      b.invalid = (b.invalid || []).filter(function (x) {
        return x.group || x.kind !== kind || x.item_id !== itemId;
      });
    }
    function adoptCanonical(it, row) {
      if (!row) {
        if (it.held_remote) {
          it.srv = it.held_remote;
          it.held_remote = null;
        }
        return;
      }
      var canon = canonicalRow(row);
      // A remote row pulled while this item was busy can be
      // newer than the ack canonical (the ack reflects apply
      // time; the pull cursor has already advanced past the
      // remote row). Keep the newer of the two; discarding
      // held_remote here would lose the remote row forever.
      if (it.held_remote && canon) {
        var hAt = it.held_remote.updated_at || "";
        var cAt = canon.updated_at || "";
        if (hAt > cAt || (hAt === cAt && it.held_remote.item_version > canon.item_version))
          canon = it.held_remote;
      }
      it.srv = canon;
      it.held_remote = null;
      if (row.origin_device === deviceId && isInt(row.item_version)) {
        // Cap at the MAX_VER+1 exhaustion sentinel: an ack row at
        // or beyond the bound must not push next_ver to a value
        // whose mint would settle invalid forever. At the
        // sentinel the item is version-exhausted and future-held
        // at commit time (applyIntentToBucket).
        if (it.next_ver <= row.item_version)
          it.next_ver = Math.min(MAX_VER + 1, row.item_version + 1);
      }
    }
    function settleWatchEntry(b, e, r) {
      var w = b.watch;
      if (e.resend) {
        if (r.status === "applied" || r.status === "duplicate" || r.status === "stale") {
          var sec = r.row && r.row.value ? +r.row.value.sec || 0 : e.value.sec;
          if (w.unresolved_old && w.unresolved_old.old_device_id === e.item_id) {
            w.others[e.item_id] = Math.max(w.others[e.item_id] || 0, sec);
            w.unresolved_old = null;
            watchResendDue = false;
          }
        } else if (r.status === "deferred" || r.status === "retryable" || r.status === "group_aborted") {
          watchResendDue = true;
        } else if (r.status === "invalid") {
          // A server invalid settles the replay terminally:
          // resending the same frozen row would settle
          // invalid again on every flush.
          if (w.unresolved_old && w.unresolved_old.old_device_id === e.item_id) {
            w.unresolved_old = null;
            watchResendDue = false;
          }
          setDetail("watch_resend_invalid");
        } else {
          setDetail("watch_resend_" + r.status);
        }
        return;
      }
      if (r.row && isInt(r.row.item_version)) {
        var wit2 = getItem(b, "watch", e.item_id, true);
        if (wit2.next_ver <= r.row.item_version)
          wit2.next_ver = Math.min(MAX_VER + 1, r.row.item_version + 1);
      }
      if (r.status === "applied" || r.status === "duplicate") {
        var csec = r.row && r.row.value ? +r.row.value.sec || 0 : e.value.sec;
        w.confirmed = Math.max(w.confirmed, csec);
        w.sent = null;
        if (w.hw < w.confirmed) w.hw = w.confirmed;
        delete b.meta.watch_invalid_sec;
      } else if (r.status === "stale" || r.status === "fenced" || r.status === "blocked_future") {
        var ssec = r.row && r.row.value ? +r.row.value.sec || 0 : w.confirmed;
        w.confirmed = Math.max(w.confirmed, ssec);
        w.sent = null;
        if (w.hw < w.confirmed) w.hw = w.confirmed;
        if (r.status === "blocked_future") setDetail("watch_blocked_future");
      } else if (r.status === "invalid") {
        w.sent = null;
        b.meta.watch_invalid_sec = e.value.sec;
        pushInvalid(b, {
          kind: "watch", item_id: e.item_id, value: clone(e.value),
          deleted: false, reason: r.reason || "invalid", at_seq: e.seq || 0,
          mutation_id: e.mutation_id,
        });
      } else {
        // deferred / retryable / group_aborted: validated
        // non-application, snapshot returns to unsent.
        w.sent = null;
      }
    }
    function rederiveGroup(b, gid, members) {
      // Standing-intent repair (plan 6.2) has no repair-count
      // stop: a deterministically blocked group re-derives whole
      // under a fresh group id from current state, every time.
      // The repairs counter is kept only as a diagnostic.
      var intent = (b.meta.group_intents || {})[gid] || { type: "generic", repairs: 0 };
      var repairs = (intent.repairs || 0) + 1;
      var newGid = uuid();
      b.meta.group_intents[newGid] = {
        type: intent.type, item_id: intent.item_id,
        epoch: intent.epoch, repairs: repairs,
      };
      delete b.meta.group_intents[gid];
      var fresh = [];
      if (intent.type === "completion" && intent.item_id) {
        var epoch = sessionEpochFor(intent.item_id, b);
        b.meta.group_intents[newGid].epoch = epoch;
        fresh = [
          { kind: "done", item_id: intent.item_id, value: { v: 3, on: true, epoch: epoch }, deleted: false },
          { kind: "prog", item_id: intent.item_id, value: { v: 3, sec: 0, cutoff: true, epoch: epoch }, deleted: true },
        ];
      } else if (intent.type === "reset") {
        for (var d = 1; d <= 40; d++)
          fresh.push({ kind: "days", item_id: String(d), value: { v: 3, on: false }, deleted: true });
      } else {
        fresh = members.map(function (m) {
          return {
            kind: m.e.kind, item_id: m.e.item_id,
            value: clone(m.e.value), deleted: !!m.e.deleted,
          };
        });
      }
      // A member whose version space is exhausted (server row at
      // MAX_VER) can never present again: repair stops, the
      // exhausted member is future-owned, and siblings settle to
      // server state instead of minting past the bound.
      var exhausted = fresh.some(function (f) {
        var it0 = getItem(b, f.kind, f.item_id, true);
        return it0.next_ver > MAX_VER;
      });
      if (exhausted) {
        fresh.forEach(function (f) {
          var it1 = getItem(b, f.kind, f.item_id, true);
          it1.inflight = null;
          it1.pending = null;
          it1.state = it1.next_ver > MAX_VER ? "future" : "clean";
        });
        delete b.meta.group_intents[newGid];
        setDetail("group_repair_version_exhausted");
        return;
      }
      b.meta.group_intents[newGid].members = fresh.length;
      fresh.forEach(function (f) {
        var it = getItem(b, f.kind, f.item_id, true);
        var seq = ++b.meta.seq;
        var ver = it.next_ver++;
        it.pending = {
          value: clone(f.value), deleted: !!f.deleted, ver: ver,
          mutation_id: uuid(), group: newGid, origin: deviceId, seq: seq,
        };
        it.inflight = null;
        it.state = "dirty";
        it.seq = seq;
      });
    }
    function settleApply(json, sentEntries, dispatchGen) {
      var needPull = false;
      var retryAfter = 0;
      var settledAny = false;
      var retryableSeen = false;
      var aloneRepair = false;
      return withLock(function (lock) {
        if (lock.stale || !binding || binding.generation !== dispatchGen) {
          return { discarded: true };
        }
        var b = loadBucketFor(binding.uid);
        handleDeviceChange(b);
        var pairs = sentEntries.map(function (e, i) {
          return { e: e, r: json.results[i] };
        });
        // Group analysis first: quarantined and deterministically
        // blocked groups never settle member by member.
        var groups = {};
        pairs.forEach(function (p) {
          if (p.e.group) {
            if (!groups[p.e.group]) groups[p.e.group] = [];
            groups[p.e.group].push(p);
          }
        });
        var handledGroups = {};
        Object.keys(groups).forEach(function (gid) {
          var members = groups[gid];
          var quarantined = members.some(function (p) {
            return p.r.status === "invalid" && p.r.reason === "invalid_group_quarantined";
          });
          var isProbe = members.some(function (p) {
            return p.e.probe;
          });
          if (isProbe) {
            handledGroups[gid] = true;
            var allOk = members.every(function (p) {
              return p.r.status === "applied" || p.r.status === "duplicate";
            });
            if (allOk) {
              b.invalid = (b.invalid || []).filter(function (x) {
                return !(x.group && x.group_id === gid);
              });
              members.forEach(function (p) {
                var it = getItem(b, p.e.kind, p.e.item_id, true);
                adoptCanonical(it, p.r.row);
                it.inflight = null;
                it.pending = null;
                it.state = it.next ? "dirty" : "clean";
                if (it.next) {
                  it.pending = it.next;
                  it.next = null;
                }
              });
              settledAny = true;
            } else {
              var undecided = members.some(function (p) {
                return (
                  p.r.status === "deferred" || p.r.status === "retryable" ||
                  p.r.status === "group_aborted"
                );
              });
              if (!undecided) b.meta.quarantined_probed_cycle = b.meta.settlement_cycle || 0;
              setDetail("group_quarantined_probe_held");
            }
            return;
          }
          if (quarantined) {
            handledGroups[gid] = true;
            pushInvalid(b, {
              group: true, group_id: gid, quarantined: true,
              reason: "invalid_group_quarantined",
              members: members.map(function (p) {
                return {
                  kind: p.e.kind, item_id: p.e.item_id, value: clone(p.e.value),
                  deleted: !!p.e.deleted, ver: p.e.ver,
                  mutation_id: p.e.mutation_id, group: gid,
                  // The presented origin is part of the frozen
                  // identity the settlement probe replays; record
                  // it verbatim, never the current device id. A
                  // missing origin stays missing so the probe
                  // settles invalid instead of replaying under a
                  // reconstructed identity.
                  origin: p.e.origin || null,
                };
              }),
              at_seq: b.meta.seq,
            });
            members.forEach(function (p) {
              var it = getItem(b, p.e.kind, p.e.item_id, false);
              if (it) {
                it.inflight = null;
                it.pending = null;
                it.state = "invalid";
                if (p.r.row) adoptCanonical(it, p.r.row);
              }
            });
            delete b.meta.group_intents[gid];
            b.meta.quarantined_probed_cycle = b.meta.settlement_cycle || 0;
            needPull = true;
            settledAny = true;
            return;
          }
          var blocking = members.filter(function (p) {
            return (
              p.r.status === "stale" || p.r.status === "fenced" ||
              p.r.status === "blocked_future" || p.r.status === "invalid"
            );
          });
          var aloneOnly = blocking.length > 0 && blocking.every(function (p) {
            return p.r.status === "invalid" && p.r.reason === "invalid_group_member_alone";
          });
          if (blocking.length) {
            // An all-alone result is deterministically blocked too:
            // the server holds no binding for this presentation, so
            // returning members identically would retry the same
            // alone presentation forever. Repair whole under a
            // fresh group id instead, with backoff so a systemic
            // cause cannot spin.
            if (aloneOnly) aloneRepair = true;
            handledGroups[gid] = true;
            blocking.forEach(function (p) {
              var it = getItem(b, p.e.kind, p.e.item_id, true);
              if (p.r.row) adoptCanonical(it, p.r.row);
              if (p.r.status === "invalid" && p.r.reason !== "invalid_group_member_alone") {
                pushInvalid(b, {
                  kind: p.e.kind, item_id: p.e.item_id, value: clone(p.e.value),
                  deleted: !!p.e.deleted, reason: p.r.reason || "invalid",
                  at_seq: p.e.seq || 0, mutation_id: p.e.mutation_id, group: gid,
                });
              }
              if (p.r.status === "blocked_future") it.state = "future";
              if (p.r.status === "stale" || p.r.status === "fenced") needPull = true;
            });
            rederiveGroup(b, gid, members);
            settledAny = true;
          }
        });
        pairs.forEach(function (p) {
          var e = p.e;
          var r = p.r;
          if (e.group && handledGroups[e.group]) return;
          if (r.retry_after_ms && isInt(r.retry_after_ms))
            retryAfter = Math.max(retryAfter, r.retry_after_ms);
          if (r.status === "deferred" || r.status === "retryable" || r.status === "group_aborted")
            retryableSeen = true;
          if (e.watch) {
            settleWatchEntry(b, e, r);
            settledAny = true;
            return;
          }
          var it = getItem(b, e.kind, e.item_id, false);
          if (!it) return;
          if (it.inflight && it.inflight.mutation_id !== e.mutation_id && !e.probe) {
            // A sibling tab already settled or superseded this
            // mutation; the durable state governs.
            return;
          }
          settledAny = true;
          if (r.status === "applied" || r.status === "duplicate") {
            adoptCanonical(it, r.row);
            it.inflight = null;
            if (it.next) {
              it.pending = it.next;
              it.next = null;
              it.state = "dirty";
            } else {
              it.pending = null;
              it.state = "clean";
            }
            resolveInvalidFor(b, e.kind, e.item_id);
          } else if (r.status === "stale" || r.status === "fenced") {
            adoptCanonical(it, r.row);
            it.inflight = null;
            if (it.next) {
              it.pending = it.next;
              it.next = null;
              it.state = "dirty";
            } else {
              it.pending = null;
              it.state = "clean";
            }
            needPull = true;
          } else if (r.status === "blocked_future") {
            adoptCanonical(it, r.row);
            it.inflight = null;
            it.pending = null;
            it.state = "future";
            pushInvalid(b, {
              kind: e.kind, item_id: e.item_id, value: clone(e.value),
              deleted: !!e.deleted, reason: "blocked_future",
              at_seq: e.seq || 0, mutation_id: e.mutation_id, future_ref: true,
            });
          } else if (r.status === "invalid") {
            if (r.reason === "invalid_group_member_alone" && e.group) {
              // Never reissue alone: return the member to its group
              // queue frozen and identically. Whole-group alone
              // results are repaired above; this branch covers a
              // lone alone member beside settled siblings.
              it.pending = it.inflight;
              if (it.pending) it.pending.frozen = true;
              it.inflight = null;
              it.state = "dirty";
              retryableSeen = true;
              setDetail("group_member_alone_returned");
            } else {
              if (r.row) adoptCanonical(it, r.row);
              else if (it.held_remote) {
                it.srv = it.held_remote;
                it.held_remote = null;
              }
              it.inflight = null;
              it.pending = null;
              pushInvalid(b, {
                kind: e.kind, item_id: e.item_id, value: clone(e.value),
                deleted: !!e.deleted, reason: r.reason || "invalid",
                at_seq: e.seq || 0, mutation_id: e.mutation_id,
              });
              if (it.next) {
                it.pending = it.next;
                it.next = null;
                it.state = "dirty";
              } else {
                it.state = "invalid";
              }
            }
          } else {
            // group_aborted / deferred / retryable: identical
            // return, frozen so later edits queue behind the
            // presented mutation instead of replacing it.
            if (it.inflight) {
              it.pending = it.inflight;
              it.pending.frozen = true;
              it.inflight = null;
            }
            it.state = "dirty";
          }
          if (it.next_ver <= e.ver) it.next_ver = Math.min(MAX_VER + 1, e.ver + 1);
          if (it.next_ver > MAX_VER && !it.pending && !it.inflight && !it.next)
            it.state = "future";
        });
        b.meta.inflight_batch = null;
        bucket = b;
        var ok = persistBucket();
        return {
          ok: ok, needPull: needPull, retryAfter: retryAfter,
          settledAny: settledAny, retryableSeen: retryableSeen,
          aloneRepair: aloneRepair,
        };
      }).then(function (out) {
        if (!out || out.discarded) {
          flushContinuation = false;
          return false;
        }
        // SQL retryable results carry no retry_after_ms, so the
        // backoff path must arm on the status itself; otherwise a
        // retryable-only settlement clears backoff and redispatches
        // at the 2-second floor in a hot loop.
        if (out.settledAny && !out.retryableSeen && !out.aloneRepair) clearBackoff();
        if (out.retryAfter) armBackoff(out.retryAfter);
        else if (out.retryableSeen || out.aloneRepair) armBackoff();
        notifyUi();
        // Queued import runs at the settlement boundary.
        if (bucket && bucket.meta.import_queued && !hasSentWork(bucket)) {
          var q = bucket.meta.import_queued;
          bucket.meta.import_queued = null;
          persistBucket();
          runQueuedImport(q);
        }
        if (out.needPull) {
          // A stale/fenced settlement still owes its unsent
          // chunks the immediate continuation; pulling first
          // must not demote them to the debounced cadence or
          // leak the continuation flag (Codex re-review). Arm a
          // debounced backstop immediately so a hung pull can
          // never strand the chunks, then expedite to the
          // immediate continuation when the pull lands.
          var cont = flushContinuation;
          var contGen = flushContinuationGen;
          if (bucket && hasDirtyWork(bucket)) scheduleFlush();
          pullAndMerge({ reason: "settled-stale" }).then(function () {
            if (bucket && hasDirtyWork(bucket)) {
              // The continuation flag stays set until a dispatch
              // actually consumes it: if dispatch is blocked
              // when the pull lands, the immediate cadence (and
              // dispatchFlush's immediate rearm) still owns the
              // chunks instead of demoting them to debounce.
              // But the expedite is owed only to this dispatch's
              // chunks: if the backstop (or any flush) already
              // dispatched them while the pull was in flight,
              // the continuation generation moved on and the
              // dirty work now belongs to a later dispatch,
              // whose own settlement owns its cadence.
              if (cont && flushContinuation && flushContinuationGen === contGen) scheduleFlush(true);
              else scheduleFlush();
            }
          });
        } else if (bucket && hasDirtyWork(bucket)) {
          // Unsent chunks of the dispatch that just settled
          // continue immediately, paced past the server 2-second
          // apply guard. Work that arrived during the flight is
          // new work: it takes the debounced cadence, so a burst
          // of commits cannot turn into an apply every 2 seconds.
          // Scheduling is unconditional on dirty work: when
          // dispatch is momentarily blocked (sequence running,
          // counters restoring, gate transition), the armed
          // timer plus dispatchFlush's rearm discipline owns
          // liveness instead of stranding the work.
          if (flushContinuation) {
            scheduleFlush(true);
          } else {
            scheduleFlush();
          }
        } else {
          flushContinuation = false;
        }
        return true;
      });
    }

    /* ---------- pull and merge ---------- */
    function fetchPullPages(startCursor, token) {
      var rows = [];
      var cursor = startCursor;
      var finalCursor = null;
      var serverNow = null;
      function step(pageCount) {
        if (pageCount > 200) return Promise.resolve({ failed: true, detail: "pull_page_cap" });
        return rpc("progress_pull", {
          p_cursor: cursor, p_limit: 500, p_origin: deviceId,
        }, token).then(function (res) {
          if (res.kind === "unauthorized") {
            refreshSession("pull-401");
            return { failed: true, detail: "pull_401" };
          }
          // 403 and 404 are distinct faults in the plan taxonomy,
          // not generic failures: 403 reconciles the session, 404
          // pauses sync behind the probe cadence.
          if (res.kind === "authfault") return { authfault: true };
          if (res.kind === "notexposed" || res.kind === "noconfig") return { notexposed: true };
          if (res.kind === "badrequest") {
            if (res.code === "22023") return { malformed: true };
            return { failed: true, detail: "pull_badrequest" };
          }
          if (res.kind !== "ok" || !isObj(res.json)) {
            return { failed: true, detail: "pull_unknown" };
          }
          var j = res.json;
          noteServerNow(j);
          if (j.server_now) serverNow = j.server_now;
          if (j.sync_disabled === true) return { disabled: true, serverNow: serverNow };
          if (j.sync_disabled !== false) return { failed: true, detail: "pull_shape" };
          if (j.restart === true) return { restart: true, serverNow: serverNow };
          if (!Array.isArray(j.rows) || typeof j.has_more !== "boolean")
            return { failed: true, detail: "pull_shape" };
          if (!isObj(j.cursor) || typeof j.cursor.xmax !== "string" || !Array.isArray(j.cursor.pending))
            return { failed: true, detail: "pull_cursor_shape" };
          for (var i = 0; i < j.rows.length; i++) {
            var row = j.rows[i];
            if (!isObj(row) || row.user_id !== binding.uid)
              return { failed: true, detail: "pull_uid_mismatch" };
            rows.push(row);
          }
          finalCursor = j.cursor;
          if (j.has_more) {
            if (!isObj(j.page_cursor)) return { failed: true, detail: "pull_page_cursor" };
            cursor = j.page_cursor;
            return step(pageCount + 1);
          }
          return { ok: true, rows: rows, cursor: finalCursor, serverNow: serverNow };
        });
      }
      return step(0);
    }
    function mergePullRows(b, rows, completePull) {
      var evidenceRows = [];
      var futureSeen = false;
      rows.forEach(function (row) {
        var verdict = validatePulledRow(row, binding.uid);
        if (verdict === "uid_mismatch") return;
        if (verdict === "future") {
          futureSeen = true;
          var fit = getItem(b, row.kind, row.item_id, true);
          fit.srv = canonicalRow(row);
          fit.state = "future";
          return;
        }
        if (verdict !== "ok") {
          evidenceRows.push({ row: clone(row), reason: verdict });
          return;
        }
        if (row.kind === "watch") {
          var sec = +row.value.sec || 0;
          if (row.item_id === deviceId) {
            var wit3 = getItem(b, "watch", deviceId, true);
            if (isInt(row.item_version) && row.item_version >= MAX_VER) {
              // Out-of-range server version: never advance
              // next_ver past the outgoing bound (later edits
              // would settle invalid forever); the item is
              // future-owned, displayed but never overwritten.
              wit3.state = "future";
            } else if (isInt(row.item_version) && wit3.next_ver <= row.item_version)
              wit3.next_ver = row.item_version + 1;
            b.watch.confirmed = Math.max(b.watch.confirmed, sec);
            if (b.watch.hw < b.watch.confirmed) b.watch.hw = b.watch.confirmed;
            if (b.watch.sent && sec >= b.watch.sent.sec) b.watch.sent = null;
          } else if (b.watch.unresolved_old && row.item_id === b.watch.unresolved_old.old_device_id) {
            if (isInt(row.item_version) && row.item_version >= MAX_VER) {
              // A max-version old-device row is future-owned
              // like any other out-of-range row: mark the
              // item future and never rearm the frozen
              // replay against it (the replay's version
              // cannot advance past the bound, so resending
              // it would settle stale forever).
              var owit = getItem(b, "watch", row.item_id, true);
              owit.srv = canonicalRow(row);
              owit.state = "future";
              b.watch.others[row.item_id] = Math.max(b.watch.others[row.item_id] || 0, sec);
              watchResendDue = false;
            } else if (sec >= b.watch.unresolved_old.sent_sec) {
              b.watch.others[row.item_id] = Math.max(b.watch.others[row.item_id] || 0, sec);
              b.watch.unresolved_old = null;
              watchResendDue = false;
            } else if (completePull) {
              // A later lower-version row must not rearm the
              // replay while the old item still carries the
              // future marker from a max-version pull.
              var owit3 = getItem(b, "watch", row.item_id, false);
              if (!(owit3 && (owit3.state === "future" || owit3.next_ver > MAX_VER)))
                watchResendDue = true;
            }
          } else {
            b.watch.others[row.item_id] = Math.max(b.watch.others[row.item_id] || 0, sec);
          }
          return;
        }
        var it = getItem(b, row.kind, row.item_id, true);
        // Any pulled row advances the local version counter past
        // the server version, whoever wrote it: a later local
        // commit must never reuse a version the server already
        // holds (A25: a remote tombstone at ver2 left next_ver
        // at 1, and the next local done commit reused ver1).
        if (isInt(row.item_version) && row.item_version >= MAX_VER) {
          // Out-of-range server version (Codex re-review
          // blocker): advancing next_ver past MAX_VER would
          // make every later local edit settle invalid.
          // Treat the row as future-owned: displayed from
          // srv, excluded from flush, never overwritten.
          it.srv = canonicalRow(row);
          it.held_remote = null;
          it.state = "future";
          return;
        }
        if (isInt(row.item_version)) {
          if (it.next_ver <= row.item_version) it.next_ver = row.item_version + 1;
        }
        var canon = canonicalRow(row);
        var busy = it.state === "dirty" || it.state === "sent" || it.pending || it.inflight || it.next;
        if (busy) {
          it.held_remote = canon;
        } else if (it.state === "invalid") {
          it.srv = canon;
          it.held_remote = null;
        } else if (it.state === "future") {
          it.srv = canon;
        } else {
          it.srv = canon;
          it.held_remote = null;
          it.state = "clean";
        }
      });
      if (completePull && b.watch.unresolved_old) {
        var seen = rows.some(function (row) {
          return row.kind === "watch" && b.watch.unresolved_old && row.item_id === b.watch.unresolved_old.old_device_id;
        });
        var owit2 = getItem(b, "watch", b.watch.unresolved_old.old_device_id, false);
        if (!seen && !(owit2 && owit2.state === "future")) watchResendDue = true;
      }
      if (evidenceRows.length) {
        evidenceRows.forEach(function (er) {
          preserveEvidence("pull:" + er.row.kind + ":" + er.row.item_id, stableStringify(er.row), er.reason);
        });
        appendQuarantineEvidence({
          source: "pull_invalid", observed_at: Date.now(),
          rows: evidenceRows, hash: hashText(stableStringify(evidenceRows)),
        });
      }
      return { futureSeen: futureSeen, evidence: evidenceRows.length };
    }
    function reconciliationDue(b) {
      if (lastServerNow == null) return false;
      if (!b.meta.last_full) return true;
      var last = parseServerTime(b.meta.last_full);
      if (last == null) return true;
      return lastServerNow - last >= 86400000;
    }
    function pullAndMerge(opts) {
      opts = opts || {};
      if (isLocalMode() || !ready || pullInFlight) return Promise.resolve(false);
      if (!binding || binding.uid === "guest" || binding.uid === "quarantine")
        return Promise.resolve(false);
      if (reconcileNeeded || installPending || rebindPending || seqRunning) return Promise.resolve(false);
      if (gateState === "closed") return Promise.resolve(false);
      pullInFlight = true;
      var startCursor = null;
      var wantFull = !!opts.full;
      return withLock(function () {
        var cap = captureDispatchLocked();
        if (!cap) return null;
        var b = loadBucketFor(binding.uid);
        if (!wantFull && reconciliationDue(b)) wantFull = true;
        startCursor = wantFull ? null : clone(b.meta.cursor);
        return cap;
      }).then(function (cap) {
        if (!cap) {
          pullInFlight = false;
          return false;
        }
        return fetchPullPages(startCursor, cap.token).then(function (out) {
          pullInFlight = false;
          if (out.authfault) {
            reconcileNeeded = true;
            setDetail("auth_fault");
            reloadAfterDrain();
            return false;
          }
          if (out.notexposed) {
            gateState = "closed";
            debug.gateState = "closed";
            setDetail("rpc_not_exposed");
            scheduleProbeTimer(3600000);
            notifyUi();
            return false;
          }
          if (out.disabled) {
            gateState = "closed";
            debug.gateState = "closed";
            setDetail("gate_closed");
            scheduleProbeTimer(86400000);
            notifyUi();
            return false;
          }
          if (out.restart) {
            restartStreak++;
            return withLock(function () {
              var b = loadBucketFor(binding.uid);
              b.meta.cursor = null;
              bucket = b;
              persistBucket();
            }).then(function () {
              setDetail("pull_restart_pending_overflow");
              var delay = restartStreak > 1 ? backoffDelay() : 1000;
              if (restartStreak > 1) backoffAttempt++;
              setTimeout(function () {
                pullAndMerge({ full: true, reason: "restart" });
              }, delay);
              return false;
            });
          }
          if (out.malformed) {
            return withLock(function () {
              var b = loadBucketFor(binding.uid);
              b.meta.cursor = null;
              bucket = b;
              persistBucket();
            }).then(function () {
              setDetail("pull_cursor_malformed");
              return pullAndMerge({ full: true, reason: "malformed-cursor" });
            });
          }
          if (!out.ok) {
            setDetail(out.detail || "pull_failed");
            schedulePullRetry(armBackoff());
            return false;
          }
          restartStreak = 0;
          return withLock(function (lock) {
            if (lock.stale) return false;
            var b = loadBucketFor(binding.uid);
            handleDeviceChange(b);
            mergePullRows(b, out.rows, true);
            b.meta.cursor = clone(out.cursor);
            if (wantFull) b.meta.last_full = out.serverNow || new Date(lastServerNow || Date.now()).toISOString();
            bucket = b;
            var ok = persistBucket();
            lastPullOk = ok;
            return ok;
          }).then(function (ok) {
            if (ok) {
              clearBackoff();
              if (pullRetryTimer) { clearTimeout(pullRetryTimer); pullRetryTimer = null; }
              notifyUi();
              if (watchResendDue || (bucket && hasDirtyWork(bucket))) scheduleFlush();
              if (bucket && bucket.meta.import_queued && !hasSentWork(bucket)) {
                var q = bucket.meta.import_queued;
                bucket.meta.import_queued = null;
                persistBucket();
                runQueuedImport(q);
              }
            }
            return ok;
          });
        });
      }).catch(function () {
        pullInFlight = false;
        setDetail("pull_failed");
        schedulePullRetry(armBackoff());
        return false;
      });
    }

    /* ---------- high-water restoration and sign-in sequence ---------- */
    function fetchHwPages(token) {
      var entries = [];
      var afterKind = null;
      var afterItem = null;
      function step(n) {
        if (n > 100) return Promise.resolve({ failed: true, detail: "hw_page_cap" });
        return rpc("progress_hw", {
          p_origin: deviceId, p_after_kind: afterKind,
          p_after_item: afterItem, p_limit: 1000,
        }, token).then(function (res) {
          if (res.kind === "unauthorized") {
            refreshSession("hw-401");
            return { failed: true, detail: "hw_401" };
          }
          if (res.kind === "authfault") return { authfault: true };
          if (res.kind === "notexposed" || res.kind === "noconfig") return { notexposed: true };
          if (res.kind !== "ok" || !isObj(res.json)) return { failed: true, detail: "hw_unknown" };
          var j = res.json;
          noteServerNow(j);
          if (j.sync_disabled === true) return { disabled: true };
          if (j.sync_disabled !== false || !Array.isArray(j.hw) || typeof j.has_more !== "boolean")
            return { failed: true, detail: "hw_shape" };
          for (var i = 0; i < j.hw.length; i++) {
            var e = j.hw[i];
            // High-water values obey the same version contract as
            // pulled rows; an oversized entry fails restoration
            // (retryable stall) instead of poisoning next_ver.
            if (!isObj(e) || KINDS.indexOf(e.kind) < 0 || typeof e.item_id !== "string" || charLen(e.item_id) < 1 || charLen(e.item_id) > 128 || !isInt(e.high_water) || e.high_water < 0 || e.high_water > MAX_VER)
              return { failed: true, detail: "hw_entry_shape" };
            entries.push(e);
          }
          if (j.has_more) {
            if (!isObj(j.next_after) || typeof j.next_after.kind !== "string")
              return { failed: true, detail: "hw_next_after" };
            afterKind = j.next_after.kind;
            afterItem = j.next_after.item_id;
            return step(n + 1);
          }
          return { ok: true, entries: entries };
        });
      }
      return step(0);
    }
    function restoreCounters(b, hwEntries) {
      var hwMap = {};
      hwEntries.forEach(function (e) {
        hwMap[itemKey(e.kind, e.item_id)] = e.high_water;
      });
      var items = b.meta.items;
      Object.keys(items).forEach(function (key) {
        var it = items[key];
        var hw = hwMap[key] || 0;
        var srvVer = it.srv && it.srv.origin_device === deviceId ? it.srv.item_version : 0;
        var localNext = it.next_ver || 1;
        // Cap at the MAX_VER+1 exhaustion sentinel, never at
        // MAX_VER itself: clamping an exhausted counter down to
        // MAX_VER would renumber live work onto the version the
        // server already consumed. At the bound the version
        // space is exhausted; the item is future-owned unless
        // it carries live work (handled in the renumber pass).
        it.next_ver = Math.min(MAX_VER + 1, Math.max(localNext, hw + 1, srvVer + 1));
        if ((hw >= MAX_VER || srvVer >= MAX_VER) && !it.pending && !it.inflight && !it.next)
          it.state = "future";
      });
      Object.keys(hwMap).forEach(function (key) {
        if (!items[key]) {
          var kind = key.slice(0, key.indexOf(":"));
          var itemId = key.slice(key.indexOf(":") + 1);
          var it = getItem(b, kind, itemId, true);
          it.next_ver = Math.min(MAX_VER + 1, Math.max(it.next_ver, hwMap[key] + 1));
          if (hwMap[key] >= MAX_VER) it.state = "future";
        }
      });
      // Renumber never-dispatched dirty actions in sequence order;
      // groups renumber whole or not at all.
      var dirty = [];
      Object.keys(items).forEach(function (key) {
        var it = items[key];
        // Frozen pendings were dispatched once already; renumbering
        // would change the version under a presented mutation id.
        if (it.state === "dirty" && it.pending && !it.inflight && !it.pending.frozen)
          dirty.push({ key: key, it: it });
      });
      var dispatchedGroups = {};
      Object.keys(items).forEach(function (key) {
        var it = items[key];
        if (it.inflight && it.inflight.group) dispatchedGroups[it.inflight.group] = true;
        if (it.pending && it.pending.frozen && it.pending.group)
          dispatchedGroups[it.pending.group] = true;
      });
      dirty.sort(function (a, b2) {
        return (a.it.pending.seq || 0) - (b2.it.pending.seq || 0);
      });
      // Renumber only versions that would settle stale (at or
      // below the restored high-water): an action minted before
      // restoration with a version already above hw keeps its
      // version. Groups renumber whole or not at all: if any
      // member needs renumbering, every member renumbers.
      var groupNeedsRenumber = {};
      dirty.forEach(function (d) {
        var g = d.it.pending.group;
        if (!g || dispatchedGroups[g]) return;
        if (d.it.pending.ver <= (hwMap[d.key] || 0)) groupNeedsRenumber[g] = true;
      });
      // A member whose version space is exhausted can never
      // present again: its pending settles locally as invalid
      // and the item becomes future-owned. A group with an
      // exhausted member cannot present whole, so it dissolves:
      // siblings return to clean (server state governs) and the
      // standing intent is dropped.
      var exhaustedGroups = {};
      dirty.forEach(function (d) {
        var g = d.it.pending.group;
        if (g && dispatchedGroups[g]) return;
        var needs = g
          ? !!groupNeedsRenumber[g]
          : d.it.pending.ver <= (hwMap[d.key] || 0);
        if (needs && d.it.next_ver > MAX_VER && g) exhaustedGroups[g] = true;
      });
      dirty.forEach(function (d) {
        var g = d.it.pending.group;
        if (g && dispatchedGroups[g]) return;
        var needs = g
          ? !!groupNeedsRenumber[g]
          : d.it.pending.ver <= (hwMap[d.key] || 0);
        if (g && exhaustedGroups[g]) {
          if (d.it.next_ver > MAX_VER) {
            pushInvalid(b, {
              kind: d.key.slice(0, d.key.indexOf(":")),
              item_id: d.key.slice(d.key.indexOf(":") + 1),
              value: clone(d.it.pending.value), deleted: !!d.it.pending.deleted,
              reason: "invalid_ver", at_seq: d.it.pending.seq || 0,
              mutation_id: d.it.pending.mutation_id,
            });
            d.it.pending = null;
            d.it.state = "future";
          } else {
            d.it.pending = null;
            d.it.state = "clean";
          }
          if (b.meta.group_intents) delete b.meta.group_intents[g];
          return;
        }
        if (needs && d.it.next_ver > MAX_VER) {
          pushInvalid(b, {
            kind: d.key.slice(0, d.key.indexOf(":")),
            item_id: d.key.slice(d.key.indexOf(":") + 1),
            value: clone(d.it.pending.value), deleted: !!d.it.pending.deleted,
            reason: "invalid_ver", at_seq: d.it.pending.seq || 0,
            mutation_id: d.it.pending.mutation_id,
          });
          d.it.pending = null;
          d.it.state = "future";
          return;
        }
        if (needs) d.it.pending.ver = d.it.next_ver++;
        else if (d.it.next_ver <= d.it.pending.ver) d.it.next_ver = d.it.pending.ver + 1;
      });
      b.meta.counters_restored = true;
      b.meta.counters_origin = deviceId;
    }
    // Restoration liveness: a failed sign-in pull or high-water
    // fetch must leave a scheduled route back to an eligible
    // apply. One backoff-driven retry timer, re-guarded at fire
    // time by the sequence entry checks, replaces the old
    // arm-backoff-and-hope behavior that stranded queued work
    // after offline boot or a failed restoration.
    var seqRetryTimer = null;
    function scheduleSequenceRetry() {
      if (seqRetryTimer) return;
      seqRetryTimer = setTimeout(function () {
        seqRetryTimer = null;
        runSignInSequence("retry");
      }, Math.max(2000, backoffDelay()));
    }
    function runSignInSequence(reason) {
      if (isLocalMode() || !ready || seqRunning) return Promise.resolve(false);
      if (!binding || binding.uid === "guest" || binding.uid === "quarantine")
        return Promise.resolve(false);
      if (reconcileNeeded || installPending || rebindPending) return Promise.resolve(false);
      // A closed gate gets a probe, never a sequence pull: the
      // probe reopens the gate and runs the sequence. Only a
      // genuine sign-in may bypass the durable 30s throttle; a
      // restoration trigger (foreign counters on a dirty bucket)
      // can recur on every flush cycle and must stay throttled
      // instead of burning the daily budget in a burst.
      if (gateState === "closed") {
        probeGate(reason === "sign-in" ? "sign-in" : "sequence");
        return Promise.resolve(false);
      }
      if (seqRetryTimer) {
        clearTimeout(seqRetryTimer);
        seqRetryTimer = null;
      }
      seqRunning = true;
      var capRef = null;
      return withLock(function () {
        capRef = captureDispatchLocked();
        return capRef;
      }).then(function (cap) {
        if (!cap) {
          seqRunning = false;
          armBackoff();
          scheduleSequenceRetry();
          return false;
        }
        return fetchPullPages(null, cap.token).then(function (pullOut) {
          if (pullOut.authfault) {
            seqRunning = false;
            reconcileNeeded = true;
            setDetail("auth_fault");
            reloadAfterDrain();
            return false;
          }
          if (pullOut.notexposed) {
            gateState = "closed";
            debug.gateState = "closed";
            setDetail("rpc_not_exposed");
            seqRunning = false;
            scheduleProbeTimer(3600000);
            notifyUi();
            return false;
          }
          if (pullOut.disabled) {
            gateState = "closed";
            debug.gateState = "closed";
            setDetail("gate_closed");
            seqRunning = false;
            scheduleProbeTimer(86400000);
            notifyUi();
            return false;
          }
          if (pullOut.restart || pullOut.malformed) {
            seqRunning = false;
            setDetail("sequence_pull_restart");
            armBackoff();
            setTimeout(function () {
              runSignInSequence("retry");
            }, backoffDelay());
            return false;
          }
          if (!pullOut.ok) {
            seqRunning = false;
            setDetail(pullOut.detail || "sequence_pull_failed");
            armBackoff();
            scheduleSequenceRetry();
            return false;
          }
          return fetchHwPages(cap.token).then(function (hwOut) {
            if (hwOut.authfault) {
              seqRunning = false;
              reconcileNeeded = true;
              setDetail("auth_fault");
              reloadAfterDrain();
              return false;
            }
            if (hwOut.notexposed) {
              gateState = "closed";
              debug.gateState = "closed";
              setDetail("rpc_not_exposed");
              seqRunning = false;
              scheduleProbeTimer(3600000);
              notifyUi();
              return false;
            }
            if (hwOut.disabled) {
              gateState = "closed";
              debug.gateState = "closed";
              seqRunning = false;
              scheduleProbeTimer(86400000);
              notifyUi();
              return false;
            }
            if (!hwOut.ok) {
              seqRunning = false;
              setDetail(hwOut.detail || "sequence_hw_failed");
              armBackoff();
              scheduleSequenceRetry();
              return false;
            }
            return withLock(function (lock) {
              if (lock.stale) return false;
              var b = loadBucketFor(binding.uid);
              handleDeviceChange(b);
              mergePullRows(b, pullOut.rows, true);
              b.meta.cursor = clone(pullOut.cursor);
              b.meta.last_full = pullOut.serverNow || new Date(lastServerNow || Date.now()).toISOString();
              restoreCounters(b, hwOut.entries);
              b.meta.seq_generation = binding.generation;
              bucket = b;
              var ok = persistBucket();
              lastPullOk = ok;
              return ok;
            }).then(function (ok) {
              seqRunning = false;
              if (!ok) {
                armBackoff();
                scheduleSequenceRetry();
                return false;
              }
              gateState = "open";
              debug.gateState = "open";
              clearBackoff();
              settlementCycle = (bucket.meta.settlement_cycle || 0) + 1;
              bucket.meta.settlement_cycle = settlementCycle;
              persistBucket();
              notifyUi();
              // Counters just restored: an import accepted
              // during the sequence queued itself waiting for
              // this moment. Drain it here: the pull-success
              // drain already passed (counters were still
              // unrestored then) and no settlement may follow
              // (A5 r52: queued import stranded, no apply).
              if (bucket && bucket.meta.import_queued && !hasSentWork(bucket)) {
                var iq = bucket.meta.import_queued;
                bucket.meta.import_queued = null;
                persistBucket();
                runQueuedImport(iq);
              }
              if (importResumePending) {
                importResumePending = false;
                // Import recovery completes before the flush it
                // feeds is scheduled, so merged actions are part
                // of the same drain.
                return recoverImport().then(function () {
                  scheduleFlush();
                  return true;
                });
              }
              scheduleFlush();
              return true;
            });
          });
        });
      }).catch(function () {
        seqRunning = false;
        return false;
      });
    }

    /* ---------- refresh, install, sign-out, reconcile ---------- */
    function sessionFromAuth(d, email, provider) {
      var s = {
        mode: "email",
        email: email || (d.user && d.user.email) || "",
        user_id: d.user && d.user.id ? d.user.id : undefined,
        access_token: d.access_token,
        refresh_token: d.refresh_token || "",
        expires_at: d.expires_at
          ? Number(d.expires_at)
          : Math.floor(Date.now() / 1000) + (d.expires_in || 0),
      };
      if (provider) s.provider = provider;
      if (!s.user_id) delete s.user_id;
      return s;
    }
    function refreshSession(reason) {
      if (isLocalMode() || !ready || refreshInFlight) return Promise.resolve(false);
      if (!binding || binding.uid === "guest") return Promise.resolve(false);
      if (rebindPending) return Promise.resolve(false);
      // Disabled-mode traffic discipline: while the gate is
      // closed, only a reactive refresh after an observed 401
      // may run. Proactive and retry refreshes wait for the gate
      // to reopen; the next probe's 401 re-triggers reactively.
      if (gateState === "closed" && !/401/.test(String(reason || "")))
        return Promise.resolve(false);
      refreshInFlight = true;
      var captured = null;
      return withLock(function () {
        var rec = readSessionRec();
        var owner = readOwner();
        if (!rec || !owner || rec.uid !== binding.uid || rec.generation !== binding.generation)
          return null;
        captured = {
          uid: binding.uid, generation: binding.generation,
          refresh_token: rec.session.refresh_token,
          session: clone(rec.session),
        };
        return captured;
      }).then(function (cap) {
        if (!cap || !cap.refresh_token) {
          refreshInFlight = false;
          return false;
        }
        return supaCfg(function () {}).then(function (cfg) {
          if (!cfg) {
            refreshInFlight = false;
            return false;
          }
          return fetch(String(cfg.url).replace(/\/$/, "") + "/auth/v1/token?grant_type=refresh_token", {
            method: "POST",
            headers: { apikey: cfg.anonKey, "Content-Type": "application/json" },
            body: JSON.stringify({ refresh_token: cap.refresh_token }),
          }).then(async function (res) {
            var d = null;
            try {
              d = await res.json();
            } catch (_) {}
            refreshInFlight = false;
            if (res.ok && d && d.access_token) {
              var next = sessionFromAuth(
                {
                  access_token: d.access_token,
                  refresh_token: d.refresh_token || cap.refresh_token,
                  expires_in: d.expires_in,
                  user: d.user || { id: cap.uid, email: cap.session.email },
                },
                cap.session.email,
                cap.session.provider,
              );
              return withLock(function () {
                var owner = readOwner();
                if (!owner || owner.owner !== cap.uid || owner.generation !== cap.generation)
                  return { ok: false, stale: true };
                return transitionLocked(cap.uid, next, "ok");
              }).then(function (out) {
                if (out && out.ok) {
                  binding = { uid: cap.uid, generation: out.generation };
                  debug.binding = binding;
                  bucket = loadBucketFor(cap.uid);
                  syncStFromBucket();
                  scheduleRefreshTimer();
                  scheduleFlush();
                  notifyUi();
                  return true;
                }
                return false;
              });
            }
            if (res.status === 400 || res.status === 401 || res.status === 403) {
              return withLock(function () {
                var owner = readOwner();
                if (!owner || owner.owner !== cap.uid || owner.generation !== cap.generation)
                  return { ok: false, stale: true };
                return transitionLocked(cap.uid, cap.session, "expired");
              }).then(function (out) {
                if (out && out.ok) {
                  binding = { uid: cap.uid, generation: out.generation };
                  debug.binding = binding;
                  setDetail("session_expired");
                  notifyUi();
                }
                return false;
              });
            }
            setDetail("refresh_inconclusive");
            armBackoff();
            if (refreshTimer) clearTimeout(refreshTimer);
            refreshTimer = setTimeout(function () {
              refreshTimer = null;
              refreshSession("retry");
            }, Math.max(5000, backoffDueMono - nowMono()));
            return false;
          }).catch(function () {
            refreshInFlight = false;
            setDetail("refresh_inconclusive");
            armBackoff();
            if (refreshTimer) clearTimeout(refreshTimer);
            refreshTimer = setTimeout(function () {
              refreshTimer = null;
              refreshSession("retry");
            }, Math.max(5000, backoffDueMono - nowMono()));
            return false;
          });
        });
      }).catch(function () {
        refreshInFlight = false;
        return false;
      });
    }
    function installSession(cfg, d, email, provider, termsRec) {
      if (isLocalMode()) return Promise.resolve({ ok: false, local: true });
      if (!cfg || !d || !d.access_token) return Promise.resolve({ ok: false });
      var candidate = (d.user && d.user.id) || jwtSub(d.access_token);
      return verifySession(cfg, d.access_token, candidate).then(function (v) {
        if (v.state !== "verified") return { ok: false, verify: v.state };
        var session = sessionFromAuth(d, email || v.email, provider);
        session.user_id = v.uid;
        return runTransition(v.uid, session, "ok").then(function (out) {
          if (!out || !out.ok) return { ok: false, stage: out && out.stage };
          recordProfile(cfg, { user: { id: v.uid }, access_token: d.access_token }, session.email, termsRec);
          try {
            if (ctx.onSignedIn) ctx.onSignedIn(v.uid, session.email);
          } catch (_) {}
          return { ok: true, uid: v.uid, generation: out.generation, reload: true };
        });
      });
    }
    function signOut() {
      if (isLocalMode()) return Promise.resolve({ ok: false, local: true });
      return runTransition("guest", null, "ok").then(function (out) {
        return { ok: !!(out && out.ok), reload: !!(out && out.ok) };
      });
    }
    function resume() {
      if (isLocalMode() || !ready || !binding) return Promise.resolve(false);
      if (binding.uid === "guest") return Promise.resolve(false);
      scheduleRefreshTimer();
      var rec = readSessionRec();
      if (rec && rec.session && rec.session.expires_at && rec.session.expires_at * 1000 - Date.now() < 300000 && !authExpiredNow()) {
        return refreshSession("resume");
      }
      if (authExpiredNow()) {
        notifyUi();
        return Promise.resolve(false);
      }
      if (bucket && hasDirtyWork(bucket)) scheduleFlush(true);
      return Promise.resolve(true);
    }
    // Rebind completion shared by the boot promise and the
    // reconcile retry: after a transition commit, import
    // recovery for the new target completes before its
    // progress materializes (plan 4.1/8.2). rebindPending
    // blocks every writer from touching the target bucket
    // until recovery resolves; a failed recovery retries
    // with the guard held instead of materializing
    // unrecovered progress.
    function completeBootRebind() {
      var owner = readOwner();
      if (!owner) return;
      binding = { uid: owner.owner, generation: owner.generation };
      debug.binding = binding;
      rebindPending = true;
      var materialize = function () {
        recoverImport().then(function (res) {
          if (!res || !res.ok) {
            setDetail("rebind_recovery_retry");
            setTimeout(materialize, 2000);
            return;
          }
          bucket = loadBucketFor(owner.owner);
          handleDeviceChange(bucket);
          rebuildDisplay(bucket);
          bucket.saved_at = Date.now();
          writeVerified(bucketKeyFor(owner.owner), bucket);
          rebindPending = false;
          syncStFromBucket();
          scheduleRefreshTimer();
          if (intents.length) scheduleDrain();
          if (bucket && hasDirtyWork(bucket)) scheduleFlush();
          probeGate("boot-install");
          notifyUi();
          try {
            if (ctx.onBootRebind) ctx.onBootRebind(owner);
          } catch (_) {}
        }).catch(function () {
          setDetail("rebind_recovery_retry");
          setTimeout(materialize, 2000);
        });
      };
      materialize();
    }
    var reconcileRetryTimer = null;
    function scheduleReconcileRetry() {
      // An inconclusive verify (stalled auth fetch under load)
      // must not strand the tab on the old binding forever:
      // boot is the only reconcileExternal caller, so without
      // a retry the tab stays installPending until a manual
      // reload (A15 final15: binding stuck at A, mirror B).
      if (reconcileRetryTimer) return;
      reconcileRetryTimer = setTimeout(function () {
        reconcileRetryTimer = null;
        if (reconcileNeeded || installPending) {
          // A retry that completes the transition must run the
          // same rebind completion as the boot promise:
          // recover imports for the new target, materialize
          // its bucket, resume writers and refresh the UI.
          // Dropping the success left the previous account's
          // progress on screen under the new binding with
          // writers stopped (Codex re-review blocker).
          reconcileExternal().then(function (ok) {
            if (ok) completeBootRebind();
            else notifyUi();
          });
        }
      }, 15000);
    }
    function reconcileExternal() {
      if (isLocalMode() || !ready) return Promise.resolve(false);
      if (reconcileRetryTimer) {
        clearTimeout(reconcileRetryTimer);
        reconcileRetryTimer = null;
      }
      var mirror = readMirror();
      return supaCfg(function () {}).then(function (cfg) {
        if (!cfg) {
          installPending = true;
          scheduleReconcileRetry();
          return false;
        }
        if (!mirror.session) {
          if (mirror.corrupt) {
            preserveEvidence(K.acct, rawGet(K.acct), "mirror_corrupt");
          }
          if (binding && binding.uid !== "guest") {
            return runTransition("guest", null, "ok").then(function (out) {
              reconcileNeeded = false;
              installPending = false;
              return !!(out && out.ok);
            });
          }
          reconcileNeeded = false;
          installPending = false;
          return false;
        }
        var candidate = candidateUidOf(mirror.session);
        return verifySession(cfg, mirror.session.access_token, candidate).then(function (v) {
          if (v.state === "verified") {
            var session = clone(mirror.session);
            session.user_id = v.uid;
            // Normalize a numeric-string expiry from an older
            // build so the strict mirror binding compares numbers.
            if (session.expires_at != null && isFinite(Number(session.expires_at)))
              session.expires_at = Number(session.expires_at);
            if (!session.email && v.email) session.email = v.email;
            return runTransition(v.uid, session, "ok").then(function (out) {
              reconcileNeeded = false;
              installPending = false;
              return !!(out && out.ok);
            });
          }
          if (v.state === "rejected") {
            var owner = readOwner();
            var mirrorUid = candidate || v.uid || null;
            if (owner && owner.owner !== "guest" && mirrorUid === owner.owner) {
              var rec = readSessionRec();
              var keep = rec ? rec.session : clone(mirror.session);
              return runTransition(owner.owner, keep, "expired").then(function (out) {
                reconcileNeeded = false;
                installPending = false;
                return !!(out && out.ok);
              });
            }
            preserveEvidence(K.acct, rawGet(K.acct), "unverifiable_session");
            appendQuarantineEvidence({
              source: "unverifiable_session", observed_at: Date.now(),
              hash: hashText(String(rawGet(K.acct) || "")),
            });
            return runTransition("guest", null, "ok").then(function (out) {
              reconcileNeeded = false;
              installPending = false;
              return !!(out && out.ok);
            });
          }
          installPending = true;
          setDetail("verify_inconclusive");
          scheduleReconcileRetry();
          return false;
        });
      });
    }

    /* ---------- quarantine store ---------- */
    function loadQuarantine() {
      var r = loadVerified(K8.quarantine, function (o) {
        return isObj(o) && o.v === 1 && Array.isArray(o.entries);
      });
      return r.value || { v: 1, entries: [] };
    }
    function saveQuarantine(q) {
      return writeVerified(K8.quarantine, q);
    }
    function appendQuarantineEvidence(entry) {
      var q = loadQuarantine();
      entry.id = entry.id || uuid();
      q.entries.push(entry);
      while (q.entries.length > 50) {
        var idx = q.entries.findIndex(function (x) {
          return x.dismissed || x.imported;
        });
        if (idx < 0) idx = 0;
        q.entries.splice(idx, 1);
      }
      entry.saved = saveQuarantine(q);
      return entry;
    }

    /* ---------- legacy observation ---------- */
    var LEGACY_KINDS = ["fav", "prog", "done", "recent", "path", "days", "quiz", "watch"];
    function readLegacyRaw() {
      var raw = {};
      LEGACY_KINDS.forEach(function (kind) {
        raw[K[kind]] = rawGet(K[kind]);
      });
      return raw;
    }
    function parseLegacyValues(raw) {
      var items = {};
      var corrupt = [];
      var watchSec = 0;
      function parseKey(kind, fallback) {
        var text = raw[K[kind]];
        if (text == null) return fallback;
        var p = parseRaw(text);
        if (p.corrupt) {
          corrupt.push(K[kind]);
          return fallback;
        }
        return p.value == null ? fallback : p.value;
      }
      var fav = parseKey("fav", {});
      if (isObj(fav)) Object.keys(fav).forEach(function (id) {
        if (fav[id]) items[itemKey("fav", id)] = { value: { v: 3, on: true }, deleted: false, seq: 0 };
      });
      var prog = parseKey("prog", {});
      if (isObj(prog)) Object.keys(prog).forEach(function (id) {
        var sec = +prog[id] || 0;
        if (sec > 0) items[itemKey("prog", id)] = { value: { v: 3, sec: sec, epoch: 0 }, deleted: false, seq: 0 };
      });
      var done = parseKey("done", {});
      if (isObj(done)) Object.keys(done).forEach(function (id) {
        if (done[id]) items[itemKey("done", id)] = { value: { v: 3, on: true, epoch: 0 }, deleted: false, seq: 0 };
      });
      var recent = parseKey("recent", []);
      if (Array.isArray(recent)) recent.forEach(function (id, idx) {
        items[itemKey("recent", String(id))] = {
          value: { v: 3, seq: recent.length - idx }, deleted: false, seq: recent.length - idx,
        };
      });
      var path = parseKey("path", {});
      if (isObj(path)) Object.keys(path).forEach(function (step) {
        var on = !!path[step];
        items[itemKey("path", step)] = { value: { v: 3, on: on }, deleted: !on, seq: 0 };
      });
      var days = parseKey("days", {});
      if (isObj(days)) Object.keys(days).forEach(function (d) {
        if (days[d]) items[itemKey("days", d)] = { value: { v: 3, on: true }, deleted: false, seq: 0 };
      });
      var quiz = parseKey("quiz", {});
      if (isObj(quiz)) Object.keys(quiz).forEach(function (level) {
        var q = quiz[level];
        if (isObj(q)) items[itemKey("quiz", level)] = {
          value: { v: 3, score: q.score, total: q.total, pass: !!q.pass, at: q.at },
          deleted: false, seq: 0,
        };
      });
      var watch = parseKey("watch", 0);
      watchSec = +watch || 0;
      if (!(watchSec >= 0)) watchSec = 0;
      return { items: items, watch_sec: watchSec, corrupt: corrupt };
    }
    function legacyObserveLocked() {
      var raw = readLegacyRaw();
      var hash = hashText(stableStringify(raw));
      var snapRes = loadVerified(K8.legacySnapshot, function (o) {
        return isObj(o) && o.v === 1 && typeof o.hash === "string" && isObj(o.values);
      });
      var snap = snapRes.value || null;
      if (snap && snap.hash === hash) return { changed: false };
      var now = parseLegacyValues(raw);
      now.corrupt.forEach(function (key) {
        preserveEvidence(key, raw[key], "legacy_corrupt");
      });
      var before = snap ? parseLegacyValues(snap.values) : { items: {}, watch_sec: 0 };
      var diffItems = {};
      Object.keys(now.items).forEach(function (key) {
        if (!deepEqual(before.items[key], now.items[key])) diffItems[key] = clone(now.items[key]);
      });
      var corruptKinds = {};
      LEGACY_KINDS.forEach(function (k) {
        if (now.corrupt.indexOf(K[k]) >= 0) corruptKinds[k] = true;
      });
      Object.keys(before.items).forEach(function (key) {
        if (now.items[key]) return;
        var kind = key.slice(0, key.indexOf(":"));
        // Absence under a corrupt key is not an observed removal:
        // the key's items parse to empty, so diffing removals
        // would mint tombstone evidence from unreadable data.
        // The corrupt key itself is already recorded as evidence.
        if (corruptKinds[kind]) return;
        // Removed entries are evidence too (plan 8.1 diff is
        // added/changed/removed). Recent and quiz are never
        // tombstoned server-side, so their removals are recorded
        // with a removed flag: import records them as no-ops
        // instead of minting an invalid tombstone action.
        if (kind === "recent" || kind === "quiz") {
          diffItems[key] = {
            value: clone(before.items[key].value), deleted: true,
            removed: true, seq: 0,
          };
          return;
        }
        if (kind === "prog") {
          diffItems[key] = { value: { v: 3, sec: 0, cutoff: true, epoch: 0 }, deleted: true, seq: 0 };
        } else if (kind === "done") {
          diffItems[key] = { value: { v: 3, on: false, epoch: 0 }, deleted: true, seq: 0 };
        } else {
          diffItems[key] = { value: { v: 3, on: false }, deleted: true, seq: 0 };
        }
      });
      var watchDelta = now.watch_sec - (before.watch_sec || 0);
      var hasDiff = Object.keys(diffItems).length > 0 || watchDelta > 0 || now.corrupt.length > 0;
      if (hasDiff) {
        var qEntry = appendQuarantineEvidence({
          source: "legacy", observed_at: Date.now(), hash: hash,
          diff: { items: diffItems, watch_sec: watchDelta > 0 ? watchDelta : 0 },
          corrupt: now.corrupt, dismissed: false,
        });
        if (!qEntry.saved) return { changed: false, deferred: true };
      }
      writeVerified(K8.legacySnapshot, {
        v: 1, hash: hash, values: raw, watch_scalar: now.watch_sec,
      });
      return { changed: hasDiff };
    }
    function scheduleLegacyObserve() {
      if (legacyTimer) return;
      legacyTimer = setTimeout(function () {
        legacyTimer = null;
        withLock(function () {
          legacyObserveLocked();
        }).then(function () {
          notifyUi();
        }).catch(function () {});
      }, 500);
    }

    /* ---------- guest and legacy import ---------- */
    // Content-hash canonical form, shared by every site that
    // mints or verifies a source content_hash (guest source,
    // evidence source, journal recovery) so the three can
    // never drift apart. A recent item's content identity is
    // its membership and relative order, so recent seq values
    // normalize to rank positions (seq-descending); reopening
    // an already-recent lesson (markRecent seq bump, same set
    // and order) keeps the hash, while a new recent item or
    // an order change still changes it. Source items keep raw
    // seq for merge ordering; only the hash input is ranked.
    function canonicalHashItems(items) {
      var hashItems = {};
      var recentKeys = Object.keys(items).filter(function (k) {
        return k.slice(0, k.indexOf(":")) === "recent";
      }).sort(function (a, b2) {
        var sa = (items[a].value && items[a].value.seq) || 0;
        var sb = (items[b2].value && items[b2].value.seq) || 0;
        return sb - sa;
      });
      var recentRank = {};
      recentKeys.forEach(function (k, i) {
        recentRank[k] = i;
      });
      Object.keys(items).forEach(function (k) {
        var it = items[k];
        if (k in recentRank) {
          hashItems[k] = {
            value: { v: 3, seq: recentRank[k] },
            deleted: !!it.deleted,
          };
        } else {
          hashItems[k] = { value: clone(it.value), deleted: !!it.deleted };
        }
      });
      return hashItems;
    }
    function sourceContentHash(source) {
      return hashText(stableStringify({
        items: canonicalHashItems(source.items || {}),
        watch_sec: source.watch_sec, watch_hw: source.watch_hw,
      }));
    }
    // Diagnostic surface for the browser rig: lets tests mint
    // a journal through the same code the accept path uses.
    debug.guestSourceFrom = guestSourceFrom;
    debug.sourceContentHash = sourceContentHash;
    debug.uuid = uuid;
    function guestSourceFrom(b) {
      var items = {};
      var keys = Object.keys(b.meta.items).sort(function (a, b2) {
        return (b.meta.items[a].seq || 0) - (b.meta.items[b2].seq || 0);
      });
      keys.forEach(function (key) {
        var kind = key.slice(0, key.indexOf(":"));
        if (kind === "watch") return;
        var it = b.meta.items[key];
        var p = displayPayload(it);
        if (!p) return;
        items[key] = { value: clone(p.value), deleted: !!p.deleted, seq: it.seq || 0 };
      });
      var source = {
        items: items,
        watch_sec: b.watch.hw || 0,
        watch_hw: b.watch.hw || 0,
      };
      source.content_hash = sourceContentHash(source);
      return source;
    }
    function guestOffer() {
      if (!binding || binding.uid === "guest" || !bucket) return null;
      var guest = loadBucketFor("guest");
      var source = guestSourceFrom(guest);
      var has = Object.keys(source.items).length > 0 || source.watch_sec > 0;
      if (!has) return null;
      var declined = bucket.meta.import_declined;
      if (declined && declined.incarnation === guest.meta.incarnation && declined.content_hash === source.content_hash)
        return null;
      return { source: source, incarnation: guest.meta.incarnation };
    }
    function evidenceOffers() {
      var q = loadQuarantine();
      return q.entries.filter(function (e) {
        return e.source === "legacy" && !e.dismissed && !e.imported && e.diff &&
          (Object.keys(e.diff.items || {}).length > 0 || e.diff.watch_sec > 0);
      });
    }
    function importBlockedBySent(b) {
      return hasSentWork(b);
    }
    function runQueuedImport(q) {
      if (!q) return;
      if (q.kind === "evidence") acceptEvidenceImport(q.evidence_id);
      else acceptGuestImport();
    }
    function acceptGuestImport() {
      if (isLocalMode() || !binding || binding.uid === "guest" || importRunning)
        return Promise.resolve(false);
      return withLock(function () {
        var target = loadBucketFor(binding.uid);
        if (!target.meta.counters_restored) {
          target.meta.import_queued = { kind: "guest" };
          bucket = target;
          persistBucket();
          return { queued: true };
        }
        if (importBlockedBySent(target)) {
          target.meta.import_queued = { kind: "guest" };
          bucket = target;
          persistBucket();
          return { queued: true };
        }
        var guest = loadBucketFor("guest");
        var source = guestSourceFrom(guest);
        if (!Object.keys(source.items).length && !(source.watch_sec > 0)) return { empty: true };
        var journal = {
          v: 1, phase: "frozen", snapshot_uuid: uuid(),
          incarnation: guest.meta.incarnation, target_uid: binding.uid,
          source_kind: "guest", evidence_id: null,
          source: source, merged: {}, consumed: false,
        };
        if (!writeVerified(K8.importJournal, journal)) return { failed: true };
        return { journal: journal };
      }).then(function (out) {
        if (!out || out.queued || out.empty || out.failed) {
          notifyUi();
          return false;
        }
        return executeImport(out.journal);
      });
    }
    function acceptEvidenceImport(evidenceId) {
      if (isLocalMode() || !binding || binding.uid === "guest" || importRunning)
        return Promise.resolve(false);
      return withLock(function () {
        var target = loadBucketFor(binding.uid);
        if (!target.meta.counters_restored || importBlockedBySent(target)) {
          target.meta.import_queued = { kind: "evidence", evidence_id: evidenceId };
          bucket = target;
          persistBucket();
          return { queued: true };
        }
        var q = loadQuarantine();
        var entry = q.entries.find(function (e) {
          return e.id === evidenceId;
        });
        if (!entry || !entry.diff) return { empty: true };
        var source = {
          items: clone(entry.diff.items || {}),
          watch_sec: entry.diff.watch_sec || 0,
          watch_hw: entry.diff.watch_sec || 0,
        };
        source.content_hash = sourceContentHash(source);
        var journal = {
          v: 1, phase: "frozen", snapshot_uuid: uuid(),
          incarnation: 0, target_uid: binding.uid,
          source_kind: "legacy", evidence_id: evidenceId,
          source: source, merged: {}, consumed: false,
        };
        if (!writeVerified(K8.importJournal, journal)) return { failed: true };
        return { journal: journal };
      }).then(function (out) {
        if (!out || out.queued || out.empty || out.failed) {
          notifyUi();
          return false;
        }
        return executeImport(out.journal);
      });
    }
    // Runs inside the lock; returns true when the journal fully
    // merged and consumed. Split from executeImport so the boot
    // gate can complete import recovery inside its own critical
    // section, before progress materializes.
    function executeImportLocked(journal) {
      var target = loadBucketFor(journal.target_uid);
      var keys = Object.keys(journal.source.items).sort(function (a, b2) {
        return (journal.source.items[a].seq || 0) - (journal.source.items[b2].seq || 0);
      });
      for (var i = 0; i < keys.length; i++) {
        var key = keys[i];
        if (journal.merged[key]) continue;
        var kind = key.slice(0, key.indexOf(":"));
        var itemId = key.slice(key.indexOf(":") + 1);
        var rec = journal.source.items[key];
        var it = getItem(target, kind, itemId, true);
        var outcome = "action";
        if (rec.removed) {
          // Legacy removal evidence for a never-tombstoned kind:
          // recorded as merged with no server action.
          outcome = "noop";
        } else if (it.import_snapshot === journal.snapshot_uuid && (it.pending || it.inflight || it.srv)) {
          outcome = "action";
        } else if (kind === "prog" && target.bucket.done && target.bucket.done[itemId]) {
          outcome = "noop";
        } else if (it.srv && deepEqual(it.srv.value, rec.value) && it.srv.deleted === !!rec.deleted && !it.pending && !it.inflight) {
          outcome = "noop";
        } else if (it.next_ver > MAX_VER) {
          // Version space exhausted: the server row at the bound
          // governs; import records a no-op instead of minting
          // past MAX_VER.
          it.state = "future";
          outcome = "noop";
        } else {
          var seq = ++target.meta.seq;
          var ver = it.next_ver++;
          var value = clone(rec.value);
          if (kind === "recent") value = { v: 3, seq: seq };
          var action = {
            value: value, deleted: !!rec.deleted, ver: ver,
            mutation_id: uuid(), group: null, origin: deviceId, seq: seq,
          };
          if (it.state === "sent" || (it.pending && it.pending.frozen)) it.next = action;
          else {
            var oldGroup = it.pending && it.pending.group;
            if (oldGroup) dissolveGroup(target, oldGroup, kind, itemId);
            it.pending = action;
            it.state = "dirty";
          }
          it.seq = seq;
          it.import_snapshot = journal.snapshot_uuid;
        }
        journal.merged[key] = outcome;
        rebuildDisplay(target);
        target.saved_at = Date.now();
        if (!writeVerified(bucketKeyFor(journal.target_uid), target)) return false;
        if (!writeVerified(K8.importJournal, journal)) return false;
      }
      if (!journal.merged.__watch) {
        target.meta.watch_import_uuids = target.meta.watch_import_uuids || [];
        if (target.meta.watch_import_uuids.indexOf(journal.snapshot_uuid) < 0) {
          target.watch.hw += journal.source.watch_sec || 0;
          target.meta.watch_import_uuids.push(journal.snapshot_uuid);
        }
        journal.merged.__watch = "action";
        rebuildDisplay(target);
        target.saved_at = Date.now();
        if (!writeVerified(bucketKeyFor(journal.target_uid), target)) return false;
        if (!writeVerified(K8.importJournal, journal)) return false;
      }
      // Consume only the frozen revision.
      if (journal.source_kind === "guest") {
        var guest = loadBucketFor("guest");
        guest.meta.consumed_snapshots = guest.meta.consumed_snapshots || [];
        if (guest.meta.consumed_snapshots.indexOf(journal.snapshot_uuid) < 0) {
          Object.keys(journal.source.items).forEach(function (key) {
            var git = guest.meta.items[key];
            if (!git) return;
            var cur = displayPayload(git);
            var frozen = journal.source.items[key];
            if (cur && deepEqual(cur.value, frozen.value) && cur.deleted === !!frozen.deleted && (git.seq || 0) === (frozen.seq || 0)) {
              delete guest.meta.items[key];
            }
          });
          guest.watch.hw = Math.max(0, (guest.watch.hw || 0) - (journal.source.watch_sec || 0));
          guest.meta.consumed_snapshots.push(journal.snapshot_uuid);
          guest.meta.incarnation = (guest.meta.incarnation || 1) + 1;
          rebuildDisplay(guest);
          guest.saved_at = Date.now();
          if (!writeVerified(K8.guest, guest)) return false;
        }
      } else {
        var q = loadQuarantine();
        q.entries.forEach(function (e) {
          if (e.id === journal.evidence_id) e.imported = true;
        });
        if (!saveQuarantine(q)) return false;
      }
      target = loadBucketFor(journal.target_uid);
      target.meta.imported_snapshots = target.meta.imported_snapshots || [];
      if (target.meta.imported_snapshots.indexOf(journal.snapshot_uuid) < 0)
        target.meta.imported_snapshots.push(journal.snapshot_uuid);
      rebuildDisplay(target);
      target.saved_at = Date.now();
      if (!writeVerified(bucketKeyFor(journal.target_uid), target)) return false;
      journal.consumed = true;
      journal.phase = "consumed";
      if (!writeVerified(K8.importJournal, journal)) return false;
      if (!removeVerified(K8.importJournal)) return false;
      if (binding) {
        bucket = loadBucketFor(binding.uid);
        syncStFromBucket();
      }
      return true;
    }
    function executeImport(journal) {
      if (importRunning) return Promise.resolve(false);
      importRunning = true;
      return withLock(function () {
        return executeImportLocked(journal);
      }).then(function (ok) {
        importRunning = false;
        notifyUi();
        if (ok) scheduleFlush();
        return ok;
      }).catch(function () {
        importRunning = false;
        return false;
      });
    }
    // Runs inside the lock. Validates the import journal and
    // returns it when a merge may resume now; corrupt, consumed,
    // and hash-mismatched journals are resolved durably here so
    // no boot path exposes progress ahead of recovery.
    function recoverImportLocked() {
      var r = loadVerified(K8.importJournal, shapeImportJournal);
      if (r.absent) return null;
      if (r.corrupt) {
        removeVerified(K8.importJournal);
        return null;
      }
      var j = r.value;
      var expect = sourceContentHash(j.source);
      if (j.source.content_hash !== expect) {
        preserveEvidence(K8.importJournal, rawGet(K8.importJournal), "import_hash_mismatch");
        removeVerified(K8.importJournal);
        return null;
      }
      if (j.consumed) {
        removeVerified(K8.importJournal);
        return null;
      }
      if (!binding || binding.uid !== j.target_uid) return null;
      var target = loadBucketFor(j.target_uid);
      if (!target.meta.counters_restored) {
        importResumePending = true;
        return null;
      }
      return j;
    }
    // Resolves {ok:true} when recovery is complete (no journal,
    // journal resolved durably, merge deferred to the sequence
    // boundary, or merge consumed) and {ok:false} when a
    // resumable merge failed a durable write. Callers that
    // materialize progress must retry on ok:false instead of
    // exposing the target ahead of its import.
    function recoverImport() {
      return withLock(function () {
        return recoverImportLocked();
      }).then(function (j) {
        if (j) return executeImport(j).then(function (ok) { return { ok: !!ok }; });
        return { ok: true };
      });
    }
    function declineGuestImport() {
      if (!binding || binding.uid === "guest") return Promise.resolve(false);
      return withLock(function () {
        var guest = loadBucketFor("guest");
        var source = guestSourceFrom(guest);
        var target = loadBucketFor(binding.uid);
        target.meta.import_declined = {
          incarnation: guest.meta.incarnation, content_hash: source.content_hash,
        };
        bucket = target;
        return persistBucket();
      }).then(function (ok) {
        notifyUi();
        return ok;
      });
    }
    function dismissEvidence(evidenceId) {
      return withLock(function () {
        var q = loadQuarantine();
        q.entries.forEach(function (e) {
          if (e.id === evidenceId) e.dismissed = true;
        });
        return saveQuarantine(q);
      }).then(function (ok) {
        notifyUi();
        return ok;
      });
    }

    /* ---------- boot gate ---------- */
    function boot() {
      if (mode === "sync") {
        var bootMirror = readMirror();
        var bootSessRec = readSessionRec();
        if (bootMirror.session && !bootSessRec && !candidateUidOf(bootMirror.session)) {
          localFallback = true;
          debug.localFallback = true;
          ready = true;
          return Promise.resolve({ mode: "local", localFallback: true });
        }
      }
      if (isLocalMode()) {
        ready = true;
        return Promise.resolve({ mode: "local" });
      }
      ensureTab();
      var attempt = function () {
        return withLock(function () {
          ensureDevice();
          var rec = recoverJournalLocked();
          if (rec && rec.ok === false && rec.hold) return { hold: true };
          var owner = readOwner();
          if (!owner) {
            if (!writeOwner("guest", 1, "ok")) return { hold: true };
            owner = readOwner();
          }
          binding = { uid: owner.owner, generation: owner.generation };
          debug.binding = binding;
          var sessRec = readSessionRec();
          var mirror = readMirror();
          installPending = false;
          reconcileNeeded = false;
          if (owner.owner !== "guest" && owner.owner !== "quarantine") {
            if (!sessRec || sessRec.uid !== owner.owner || sessRec.generation !== owner.generation) {
              installPending = true;
            } else if (!mirrorMatches(sessRec)) {
              reconcileNeeded = true;
            }
          } else {
            if (mirror.session) installPending = true;
            else if (mirror.corrupt) reconcileNeeded = true;
          }
          legacyObserveLocked();
          // Import-journal recovery completes inside the gate,
          // before the authoritative bucket materializes and
          // before ready: corrupt and consumed journals resolve
          // durably, and a resumable merge finishes here when
          // counters are already restored. When restoration is
          // still owed, recovery defers the merge to the sign-in
          // sequence boundary (plan 8.2 phase 2 precondition).
          var importJournal = recoverImportLocked();
          if (importJournal && !executeImportLocked(importJournal)) return { hold: true };
          bucket = loadBucketFor(owner.owner);
          handleDeviceChange(bucket);
          rebuildDisplay(bucket);
          var needProbe = false;
          if (owner.owner !== "guest" && owner.owner !== "quarantine") {
            // Gate state is in-memory and resets to unknown on
            // every boot, so every account boot must probe:
            // gating the probe on a generation stamp left warm
            // boots unable to pull or flush until the 5-minute
            // periodic timer fired. probeGate's throttle and
            // durable per-day budget bound the traffic.
            bucket.meta = bucket.meta || {};
            bucket.meta.boot_probe_generation = owner.generation;
            needProbe = true;
          }
          bucket.saved_at = Date.now();
          writeVerified(bucketKeyFor(owner.owner), bucket);
          touchIndex(owner.owner);
          ready = true;
          syncStFromBucket();
          return {
            mode: "sync", uid: owner.owner, generation: owner.generation,
            authState: owner.auth_state || "ok",
            installPending: installPending, reconcileNeeded: reconcileNeeded,
            needProbe: needProbe,
          };
        }, 10000);
      };
      return attempt().then(function (out) {
        if (out && out.hold) return { mode: "sync", blocked: true, hold: true };
        installStorageListener();
        schedulePullTimer();
        scheduleRefreshTimer();
        if (bucket && hasDirtyWork(bucket)) scheduleFlush(true);
        if (out.installPending || out.reconcileNeeded) {
          reconcileExternal().then(function (ok) {
            if (ok) completeBootRebind();
            else notifyUi();
          });
        } else if (out.needProbe) {
          probeGate("boot-install");
        }
        return out;
      }).catch(function (e) {
        // Lock timeout: stay gated; the caller keeps the splash up
        // and retries. Progress UI never renders un-gated.
        return { mode: "sync", blocked: true, timeout: true };
      });
    }
    var storageListenerInstalled = false;
    function installStorageListener() {
      if (storageListenerInstalled || typeof window === "undefined") return;
      storageListenerInstalled = true;
      window.addEventListener("storage", function (e) {
        if (!e || !e.key) return;
        if (e.key === K8.owner) {
          var owner = readOwner();
          if (binding && owner && (owner.owner !== binding.uid || owner.generation !== binding.generation)) {
            stopWriters();
            reloadAfterDrain();
          }
          return;
        }
        if (e.key === K8.journal) {
          if (e.newValue) {
            stopWriters();
          } else if (writersStopped) {
            var o2 = readOwner();
            if (binding && o2 && o2.owner === binding.uid && o2.generation === binding.generation) {
              writersStopped = false;
              try {
                if (ctx.resumeWriters) ctx.resumeWriters();
              } catch (_) {}
            }
          }
          return;
        }
        if (e.key === K.acct) {
          if (reconcileTimer) return;
          reconcileTimer = setTimeout(function () {
            reconcileTimer = null;
            withLock(function () {
              var rec = readSessionRec();
              // Owner drift: another tab may have completed the
              // transition already, moving owner + session rec +
              // mirror together; mirror-vs-rec then matches and
              // only the owner-vs-binding comparison sees that
              // this tab is bound to a superseded generation
              // (A15: tab2 transitioned to B, main tab stayed A).
              var ownerNow = readOwner();
              if (binding && ownerNow && (ownerNow.owner !== binding.uid || ownerNow.generation !== binding.generation)) {
                reconcileNeeded = true;
                stopWriters();
                reloadAfterDrain();
              } else if (binding && binding.uid !== "guest" && !mirrorMatches(rec)) {
                reconcileNeeded = true;
                stopWriters();
                reloadAfterDrain();
              } else if (binding && binding.uid === "guest" && readMirror().session) {
                installPending = true;
                reloadAfterDrain();
              }
            }).catch(function () {});
          }, 200);
          return;
        }
        if (isSyncKey(e.key)) scheduleLegacyObserve();
      });
      document.addEventListener("visibilitychange", function () {
        if (document.hidden) {
          hiddenAtMono = nowMono();
          boundaryFlush();
        } else {
          onVisible();
        }
      });
      // Reconnect wake-up: an unknown or closed gate probes
      // (subject to the probe budget and throttle policy), an
      // open gate with restoration owed reruns the sign-in
      // sequence, and queued work flushes at the immediate
      // 2-second spacing floor instead of waiting out a backoff
      // armed while offline.
      window.addEventListener("online", function () {
        if (isLocalMode() || !ready || !binding || binding.uid === "guest" || binding.uid === "quarantine")
          return;
        if (reconcileNeeded || installPending) return;
        if (gateState !== "open") {
          probeGate("online");
          return;
        }
        if (bucket && (!bucket.meta.counters_restored || bucket.meta.counters_origin !== deviceId || bucket.meta.seq_generation !== binding.generation)) {
          runSignInSequence("online");
        } else if (bucket && hasDirtyWork(bucket)) {
          // Connectivity is back: the offline-armed backoff no
          // longer describes the route, so expedite to the
          // immediate spacing floor. A fresh failure re-arms it.
          clearBackoff();
          scheduleFlush(true);
        } else {
          pullAndMerge({ reason: "online" });
        }
      });
    }
    function onVisible() {
      if (isLocalMode() || !ready || !binding || binding.uid === "guest") return;
      var hiddenFor = hiddenAtMono ? nowMono() - hiddenAtMono : 0;
      hiddenAtMono = 0;
      scheduleRefreshTimer();
      if (gateState === "closed" || gateState === "unknown") {
        probeGate("visible");
        return;
      }
      if (hiddenFor >= 300000) pullAndMerge({ reason: "visible" });
      else if (bucket && reconciliationDue(bucket)) pullAndMerge({ reason: "visible-reconcile" });
      if (bucket && hasDirtyWork(bucket)) scheduleFlush();
    }
    function onHidden() {
      hiddenAtMono = nowMono();
      boundaryFlush();
    }

    /* ---------- status and account UI ---------- */
    var REASON_KEYS = {
      invalid_row_shape: "sy_reason_generic",
      invalid_deleted_type: "sy_reason_generic",
      invalid_kind: "sy_reason_generic",
      invalid_item_id: "sy_reason_generic",
      invalid_value_size: "sy_reason_value",
      invalid_payload_version: "sy_reason_version",
      invalid_ver: "sy_reason_version",
      invalid_mutation_id: "sy_reason_generic",
      invalid_origin: "sy_reason_generic",
      invalid_group: "sy_reason_group",
      invalid_group_noncontiguous: "sy_reason_group",
      invalid_group_membership: "sy_reason_group",
      invalid_group_member_alone: "sy_reason_group",
      invalid_group_quarantined: "sy_reason_group_review",
      group_repair_exhausted: "sy_reason_group_review",
      invalid_on: "sy_reason_value",
      invalid_deleted_combo: "sy_reason_value",
      invalid_prog_sec: "sy_reason_position",
      invalid_prog_epoch: "sy_reason_position",
      invalid_replay_type: "sy_reason_position",
      invalid_recent_seq: "sy_reason_generic",
      invalid_quiz_score: "sy_reason_quiz",
      invalid_quiz_total: "sy_reason_quiz",
      invalid_quiz_pass: "sy_reason_quiz",
      invalid_quiz_at: "sy_reason_quiz",
      invalid_watch_sec: "sy_reason_watch",
      invalid_watch_item_origin: "sy_reason_watch",
      invalid_done_epoch: "sy_reason_position",
      mutation_id_reuse: "sy_reason_generic",
      blocked_future: "sy_reason_future",
    };
    function reasonKey(reason) {
      return REASON_KEYS[reason] || "sy_reason_generic";
    }
    function itemLabel(kind, itemId) {
      try {
        if (ctx.lessonTitle) {
          var title = ctx.lessonTitle(kind, itemId);
          if (title) return title;
        }
      } catch (_) {}
      return itemId;
    }
    function syncStatus() {
      if (isLocalMode()) return { rank: 2, key: "sy_local_only", detail: "" };
      if (writeFailed) return { rank: 1, key: "sy_unsaved", detail: writeDetail };
      if (binding && binding.uid !== "guest" && authExpiredNow())
        return { rank: 3, key: "sy_expired", detail: gateDetail };
      if (reconcileNeeded || installPending)
        return { rank: 4, key: "sy_checking", detail: gateDetail };
      if (binding && binding.uid !== "guest") {
        if (guestOffer() || evidenceOffers().length)
          return { rank: 5, key: "sy_import_waiting", detail: "" };
      }
      if (bucket && bucket.invalid && bucket.invalid.length)
        return { rank: 6, key: "sy_invalid", detail: "" };
      if (bucket) {
        var items = bucket.meta.items;
        for (var k in items) {
          if (items[k].state === "future")
            return { rank: 7, key: "sy_future", detail: "" };
        }
      }
      if (gateState === "closed" && binding && binding.uid !== "guest")
        return { rank: 8, key: "sy_paused", detail: gateDetail };
      if (seqRunning || pullInFlight || flushInFlight || (bucket && hasDirtyWork(bucket)))
        return { rank: 9, key: "sy_syncing", detail: gateDetail };
      if (binding && binding.uid === "guest")
        return { rank: 10, key: "sy_guest_saved", detail: "" };
      if (lastPullOk && bucket && bucketIsClean(bucket))
        return { rank: 10, key: "sy_synced", detail: "" };
      return { rank: 9, key: "sy_syncing", detail: gateDetail };
    }
    function accountHtml() {
      var status = syncStatus();
      var html =
        '<section class="block sy-block" id="acSync">' +
        "<h2>" + esc(t("sy_title")) + "</h2>" +
        '<p class="sy-status" role="status" data-sy-rank="' + status.rank + '">' +
        esc(t(status.key)) + "</p>" +
        '<p class="muted">' + esc(t("sy_privacy")) + "</p>";
      if (!isLocalMode() && binding && binding.uid !== "guest") {
        if (guestOffer()) {
          html +=
            '<div class="sy-import"><p>' + esc(t("sy_import_offer")) + "</p>" +
            '<div class="acts"><button class="btn small" type="button" data-sy-import="guest">' +
            esc(t("sy_import_btn")) + '</button>' +
            '<button class="btn small" type="button" data-sy-decline="guest">' +
            esc(t("sy_not_now")) + "</button></div></div>";
        }
        evidenceOffers().forEach(function (e) {
          html +=
            '<div class="sy-import"><p>' + esc(t("sy_evidence_offer")) + "</p>" +
            '<div class="acts"><button class="btn small" type="button" data-sy-ev-import="' +
            esc(e.id) + '">' + esc(t("sy_import_btn")) + "</button>" +
            '<button class="btn small" type="button" data-sy-ev-dismiss="' +
            esc(e.id) + '">' + esc(t("sy_not_now")) + "</button></div></div>";
        });
        if (bucket && bucket.invalid && bucket.invalid.length) {
          html += '<div class="sy-invalid"><p>' + esc(t("sy_review_title")) + "</p><ul>";
          bucket.invalid.forEach(function (entry) {
            if (entry.group) {
              html +=
                "<li>" + esc(t("sy_review_group")) + " - " +
                esc(t(reasonKey(entry.reason))) + "</li>";
            } else {
              html +=
                "<li>" + esc(itemLabel(entry.kind, entry.item_id)) + " - " +
                esc(t(reasonKey(entry.reason))) + "</li>";
            }
          });
          html += "</ul><p class=\"muted\">" + esc(t("sy_review_hint")) + "</p></div>";
        }
      }
      html += "</section>";
      return html;
    }
    function handleAccountClick(e) {
      var imp = e.target.closest("[data-sy-import]");
      if (imp) {
        acceptGuestImport();
        return true;
      }
      var dec = e.target.closest("[data-sy-decline]");
      if (dec) {
        declineGuestImport();
        return true;
      }
      var evi = e.target.closest("[data-sy-ev-import]");
      if (evi) {
        acceptEvidenceImport(evi.dataset.syEvImport);
        return true;
      }
      var evd = e.target.closest("[data-sy-ev-dismiss]");
      if (evd) {
        dismissEvidence(evd.dataset.syEvDismiss);
        return true;
      }
      return false;
    }
    function acctSession() {
      if (isLocalMode()) return ctx.legacyAcctSession ? ctx.legacyAcctSession() : null;
      if (!binding || binding.uid === "guest") return null;
      var rec = readSessionRec();
      if (rec && rec.uid === binding.uid && rec.generation === binding.generation)
        return rec.session;
      return null;
    }
    function flushNow(keepalive) {
      return dispatchFlush(!!keepalive);
    }
    function pullNow(full) {
      return pullAndMerge({ full: !!full, reason: "manual" });
    }
    function isSync() {
      return !isLocalMode();
    }
    function isReady() {
      return ready;
    }
    function writersOff() {
      return writersStopped;
    }

    return {
      mode: mode,
      isSync: isSync,
      isReady: isReady,
      boot: boot,
      commitFav: commitFav,
      commitProg: commitProg,
      commitDone: commitDone,
      commitRecent: commitRecent,
      commitPath: commitPath,
      commitDay: commitDay,
      commitResetDays: commitResetDays,
      commitQuiz: commitQuiz,
      quizAll: quizAll,
      quizOf: quizOf,
      watchCredit: watchCredit,
      watchTotal: watchTotal,
      watchFlush: boundaryFlush,
      boundaryFlush: boundaryFlush,
      sessionEpochFor: sessionEpochFor,
      isReplayStart: isReplayStart,
      safetyNet: safetyNet,
      isSyncKey: isSyncKey,
      supaCfg: supaCfg,
      recordProfile: recordProfile,
      installSession: installSession,
      signOut: signOut,
      resume: resume,
      refreshSession: refreshSession,
      probeGate: probeGate,
      localFallback: function () {
        return localFallback;
      },
      flushNow: flushNow,
      pullNow: pullNow,
      runSignInSequence: runSignInSequence,
      status: syncStatus,
      accountHtml: accountHtml,
      handleAccountClick: handleAccountClick,
      acceptGuestImport: acceptGuestImport,
      acceptEvidenceImport: acceptEvidenceImport,
      declineGuestImport: declineGuestImport,
      dismissEvidence: dismissEvidence,
      acctSession: acctSession,
      onVisible: onVisible,
      onHidden: onHidden,
      writersOff: writersOff,
      debug: debug,
    };
  }

  return {
    create: create,
    K8: K8,
    LOCK_NAME: LOCK_NAME,
    _pure: {
      stableStringify: stableStringify,
      hashText: hashText,
      uuid: uuid,
      jwtSub: jwtSub,
      newBucket: newBucket,
      newItem: newItem,
      canonicalRow: canonicalRow,
      validatePayload: validatePayload,
      validatePulledRow: validatePulledRow,
      watchRegen: watchRegen,
      watchDisplayTotal: watchDisplayTotal,
    },
  };
})();

  /* ---------- Progress sync v8 wiring ---------- */
  SY = SyncV8.create({
    K,
    st,
    t: (k, vars) => t(k, vars),
    esc: (s) => esc(s),
    load,
    storeRaw: (k, v) => {
      try {
        localStorage.setItem(k, JSON.stringify(v));
      } catch (_) {}
    },
    stopWriters: () => {
      if (cur) cur.writersOff = true;
      stopYtPoll();
    },
    resumeWriters: () => {
      if (cur) cur.writersOff = false;
    },
    captureFinal: () => saveProgress(),
    reload: () => location.replace(location.pathname),
    onSyncUi: () => {
      // A pull merge or settlement can change what any view shows (a
      // favorite flipped on another device, a done mark, a resume
      // position), so re-render the current route from the freshly
      // synced st. keepStage preserves the lesson player and its
      // playback session; keepScroll/keepPage avoid scroll jumps and
      // intro replays. While the visitor is typing in a field, hold
      // the re-render: the display converges on the next navigation
      // or sync notification instead of stealing focus mid-keystroke.
      if (!booted) return;
      const ae = document.activeElement;
      if (
        ae &&
        (ae.tagName === "INPUT" ||
          ae.tagName === "TEXTAREA" ||
          ae.tagName === "SELECT" ||
          ae.isContentEditable)
      )
        return;
      render({ keepScroll: true, keepStage: true, keepPage: true });
    },
    onBootRebind: () => {
      paintAdminLink();
      render();
    },
    onSignedIn: () => {
      storeSession(K.entered, {
        mode: "email",
        at: new Date().toISOString(),
      });
      try {
        sessionStorage.setItem("archive-v8-verse", "1");
      } catch (_) {}
    },
    lessonTitle: (kind, id) => {
      const v = byId.get(id);
      if (v) return dTitle(v);
      if (kind === "quiz") return t("lv_" + id);
      if (kind === "days") return t("day_n", { n: nf(+id) });
      return id;
    },
    legacyAcctSession: () => {
      const a = load(K.acct, null);
      return a && a.mode === "email" && a.access_token ? a : null;
    },
  });

  /* ---------- Admin: the admin page is visible only to the owner's account.
     The check is a UI gate only: nothing privileged exists in the browser
     (anon key only), and admin edits land only as a committed data file. ---------- */
  // The stored email session, or null for a guest.
  function acctSession() {
    if (SY.isSync() && SY.isReady()) return SY.acctSession();
    const a = load(K.acct, null);
    return a && a.mode === "email" && a.access_token ? a : null;
  }
  function isAdminSession() {
    const a = load(K.acct, null);
    const list = (
      adminSettings().adminEmails || ["meroatschool@gmail.com", "sheikhmoustafakamel@gmail.com"]
    ).map((e) => String(e).toLowerCase());
    return !!(
      a &&
      a.mode === "email" &&
      a.access_token &&
      list.includes(String(a.email || "").toLowerCase())
    );
  }
  function adminSettings() {
    try {
      if (
        typeof ADMIN_OVERRIDES !== "undefined" &&
        ADMIN_OVERRIDES &&
        ADMIN_OVERRIDES.settings
      )
        return ADMIN_OVERRIDES.settings;
    } catch (_) {}
    return {};
  }
  function adminLiveEnabled() {
    return adminSettings().liveEnabled !== false;
  }
  function adminAnnouncement() {
    const a = String(adminSettings().announcement || "").trim();
    if (!a) return "";
    try {
      if (sessionStorage.getItem("archive-v5-ann") === "0") return "";
    } catch (_) {}
    return a;
  }
  /* ---------- Terms and Privacy agreement ----------
     Acceptance is kept on this device under K.terms, keyed by email,
     and written to the profiles row when the terms columns exist.
     Before the owner runs src/terms-acceptance.sql the server write
     falls back to the plain profile row and sign-up still works; the
     device record syncs at the next sign-in after the columns land.
     Existing accounts see a one-time bar on their next sign-in.
     Agreeing records acceptance. Choosing Not now gates only account
     features (the Account page); reading, watching, books and saved
     lessons stay open, and the Account page keeps an Agree path. */
  let supaCfgShared = null;
  let termsPulledFor = "";
  let termsPushedFor = "";
  function termsMap(k) {
    const m = load(k, {});
    return m && typeof m === "object" ? m : {};
  }
  function termsRec(email) {
    if (!email) return null;
    return termsMap(K.terms)[String(email).toLowerCase()] || null;
  }
  function termsAgreed(email) {
    const r = termsRec(email);
    return !!(r && r.version === TERMS_VERSION);
  }
  function termsDeclined(email) {
    if (!email) return false;
    const r = termsMap(K.termsNo)[String(email).toLowerCase()];
    return !!(r && r.version === TERMS_VERSION);
  }
  function recordTermsLocal(email, at) {
    if (!email) return null;
    const key = String(email).toLowerCase();
    const rec = { at: at || new Date().toISOString(), version: TERMS_VERSION };
    const m = termsMap(K.terms);
    m[key] = rec;
    store(K.terms, m);
    const n = termsMap(K.termsNo);
    if (n[key]) {
      delete n[key];
      store(K.termsNo, n);
    }
    return rec;
  }
  function declineTermsLocal(email) {
    if (!email) return;
    const m = termsMap(K.termsNo);
    m[String(email).toLowerCase()] = {
      at: new Date().toISOString(),
      version: TERMS_VERSION,
    };
    store(K.termsNo, m);
  }
  // Plain insert on purpose: the ON CONFLICT forms PostgREST
  // generates for resolution=merge-duplicates are denied by RLS
  // for non-admin users under the admin-only select policy
  // (proven on PostgreSQL 16; see the profiles trigger fix), so
  // an upsert could never write a regular user's row. A plain
  // insert succeeds when the row is missing and returns 409
  // when it exists. The database trigger
  // (on_auth_user_created_create_profile) is the primary writer;
  // this insert is the backup for a row the trigger missed. A
  // 409 on a body carrying Terms fields patches those fields
  // onto the existing row (the update-own policy from
  // terms-acceptance.sql allows it; before that SQL runs the
  // patch fails quietly and the device record syncs later).
  // Resolves true when the row is present with the requested
  // content (or present at all for a plain body), false when
  // the write failed and the caller should fall back.
  function postProfileRow(cfg, token, body) {
    const base = String(cfg.url).replace(/\/$/, "");
    const headers = {
      apikey: cfg.anonKey,
      Authorization: "Bearer " + token,
      "Content-Type": "application/json",
    };
    return fetch(base + "/rest/v1/profiles", {
      method: "POST",
      headers: { ...headers, Prefer: "return=minimal" },
      body: JSON.stringify(body),
    })
      .then((r) => {
        if (r.ok) return true;
        if (r.status !== 409) return false;
        if (body.terms_accepted_at == null && body.terms_version == null)
          return true;
        return fetch(
          base + "/rest/v1/profiles?id=eq." + encodeURIComponent(body.id),
          {
            method: "PATCH",
            headers: { ...headers, Prefer: "return=minimal" },
            body: JSON.stringify({
              terms_accepted_at: body.terms_accepted_at,
              terms_version: body.terms_version,
            }),
          },
        )
          .then((r2) => r2.ok)
          .catch(() => false);
      })
      .catch(() => false);
  }
  async function fetchUserId(cfg, a) {
    if (a && a.user_id) return a.user_id;
    try {
      const res = await fetch(
        String(cfg.url).replace(/\/$/, "") + "/auth/v1/user",
        {
          headers: {
            apikey: cfg.anonKey,
            Authorization: "Bearer " + a.access_token,
          },
        },
      );
      if (!res.ok) return "";
      const d = await res.json();
      return (d && d.id) || "";
    } catch (_) {
      return "";
    }
  }
  async function syncTermsToServer(email) {
    try {
      const a = acctSession();
      const rec = termsRec(email);
      if (!a || !rec || !supaCfgShared) return;
      const cfg = await supaCfgShared(() => {});
      if (!cfg) return;
      const uid = await fetchUserId(cfg, a);
      if (!uid) return;
      const full = {
        id: uid,
        email: email,
        terms_accepted_at: rec.at,
        terms_version: rec.version,
      };
      const ok = await postProfileRow(cfg, a.access_token, full);
      if (!ok)
        await postProfileRow(cfg, a.access_token, { id: uid, email: email });
    } catch (_) {}
  }
  async function pullTermsFromServer(email) {
    try {
      if (!email) return;
      if (termsAgreed(email)) {
        // The device record is the working store until the
        // server write lands (the sign-in reload can outrun the
        // best-effort profile write, and the terms columns may
        // land after the agreement): push it once per email so
        // the account record catches up.
        const key = String(email).toLowerCase();
        if (termsPushedFor !== key) {
          termsPushedFor = key;
          syncTermsToServer(email);
        }
        return;
      }
      const a = acctSession();
      // The first render runs before splash() shares the config
      // loader, so check for it before marking the pull as done.
      if (!a || !supaCfgShared) return;
      const key = String(email).toLowerCase();
      if (termsPulledFor === key) return;
      termsPulledFor = key;
      const cfg = await supaCfgShared(() => {});
      if (!cfg) {
        termsPulledFor = "";
        return;
      }
      const uid = await fetchUserId(cfg, a);
      if (!uid) {
        termsPulledFor = "";
        return;
      }
      const res = await fetch(
        String(cfg.url).replace(/\/$/, "") +
          "/rest/v1/profiles?id=eq." +
          encodeURIComponent(uid) +
          "&select=terms_accepted_at,terms_version",
        {
          headers: {
            apikey: cfg.anonKey,
            Authorization: "Bearer " + a.access_token,
          },
        },
      );
      if (!res.ok) return;
      const rows = await res.json();
      const row = Array.isArray(rows) ? rows[0] : null;
      if (row && row.terms_version === TERMS_VERSION) {
        recordTermsLocal(email, row.terms_accepted_at || undefined);
        paintTermsBar();
        if (route.name === "account") render({ keepScroll: true });
      }
    } catch (_) {}
  }
  function agreeTerms() {
    const a = acctSession();
    if (!a) return;
    recordTermsLocal(a.email);
    paintTermsBar();
    syncTermsToServer(a.email);
    render({ keepScroll: true });
  }
  function paintTermsBar() {
    const main = $("#main");
    if (!main) return;
    let bar = $("#termsBar");
    if (!bar) {
      bar = document.createElement("div");
      bar.id = "termsBar";
      bar.className = "terms-bar";
      main.parentNode.insertBefore(bar, main);
    }
    const a = acctSession();
    const show = !!(
      a &&
      !termsAgreed(a.email) &&
      !termsDeclined(a.email)
    );
    bar.hidden = !show;
    if (!show) {
      bar.innerHTML = "";
      return;
    }
    bar.innerHTML =
      `<p${L()}>${esc(t("tb_text"))}</p>` +
      `<span class="tb-acts"${L()}>` +
      `<a class="btn small" href="#/terms">${esc(t("tm_title"))}</a>` +
      `<a class="btn small" href="#/privacy">${esc(t("pv_title"))}</a>` +
      `<button class="btn small primary" type="button" data-tb="agree">${esc(t("tb_agree"))}</button>` +
      `<button class="btn small" type="button" data-tb="later">${esc(t("tb_later"))}</button></span>`;
    bar.onclick = (e) => {
      const b = e.target.closest("[data-tb]");
      if (!b) return;
      if (b.dataset.tb === "agree") agreeTerms();
      else {
        declineTermsLocal(a.email);
        paintTermsBar();
        if (route.name === "account") render({ keepScroll: true });
      }
    };
  }
  function paintAdminLink() {
    const nav = $("#nav");
    if (!nav) return;
    const old = $("#adminLink", nav);
    if (!isAdminSession()) {
      if (old) old.remove();
      return;
    }
    if (old) return;
    const a = document.createElement("a");
    a.id = "adminLink";
    a.href = "#/admin";
    a.dataset.r = "admin";
    a.textContent = st.lang === "en" ? "Admin" : "الإدارة";
    nav.appendChild(a);
  }
  function renderAdmin(arg, q) {
    if (typeof window.__adminRender === "function") {
      window.__adminRender(arg, q);
      return;
    }
    go("#/home");
  }

  /* ---------- Helpers ---------- */
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const ESC = {
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  };
  const esc = (s) =>
    String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ESC[c]);
  function t(k, vars) {
    let s = (S[st.lang] && S[st.lang][k]) || S.ar[k] || k;
    if (vars) for (const n in vars) s = s.split("{" + n + "}").join(vars[n]);
    return s;
  }
  // Translation in a named language, for panel content that follows the
  // transcript language rather than the site language: the "no text on the
  // web version" note must read Arabic once the Arabic tab is picked, even
  // while the site itself is in English.
  function tL(lang, k, vars) {
    let s = (S[lang] && S[lang][k]) || S.ar[k] || k;
    if (vars) for (const n in vars) s = s.split("{" + n + "}").join(vars[n]);
    return s;
  }
  const L = () =>
    st.lang === "en" ? ' lang="en" dir="ltr"' : ' lang="ar" dir="rtl"';
  const AR = ' lang="ar" dir="rtl"';
  // Display title (Nov 22, 2026 translation fix): in English mode prefer the
  // English title when one exists, otherwise fall back to Arabic. The lang/dir
  // follows the language actually shown, so a held (untranslated) title still
  // renders right-to-left.
  const dTitle = (o) => (st.lang === "en" && o.titleEn ? o.titleEn : o.title);
  const dLang = (o) => (st.lang === "en" && o.titleEn ? L() : AR);
  // Arabic subtitle under an English title on detail pages: the Arabic stays
  // visible so a bad translation is spotted, and Arabic readers keep their title.
  const arSub = (o) =>
    st.lang === "en" && o.titleEn && o.title !== o.titleEn
      ? `<p class="ar-sub"${AR}>${esc(o.title)}</p>`
      : "";
  const nf = (n) =>
    new Intl.NumberFormat(st.lang === "ar" ? "ar-EG" : "en").format(n);
  function dur(sec) {
    const s = Math.max(0, Math.floor(+sec || 0)),
      h = Math.floor(s / 3600),
      m = Math.floor((s % 3600) / 60),
      r = s % 60;
    const out = h
      ? h + ":" + String(m).padStart(2, "0") + ":" + String(r).padStart(2, "0")
      : m + ":" + String(r).padStart(2, "0");
    return st.lang === "ar"
      ? out.replace(/\d/g, (d) => String.fromCharCode(0x660 + +d))
      : out;
  }
  function hours(sec) {
    const h = Math.floor(sec / 3600),
      m = Math.floor((sec % 3600) / 60);
    return st.lang === "ar"
      ? (h ? nf(h) + " س " : "") + nf(m) + " د"
      : (h ? h + "h " : "") + String(m).padStart(h ? 2 : 1, "0") + "m";
  }
  function date(d) {
    if (!d) return "";
    const x = new Date(d + "T12:00:00");
    if (isNaN(x)) return d;
    return new Intl.DateTimeFormat(st.lang === "ar" ? "ar-EG" : "en-GB", {
      year: "numeric",
      month: "short",
      day: "numeric",
    }).format(x);
  }
  const icon = (id, cls) =>
    '<svg class="i' +
    (cls ? " " + cls : "") +
    '" aria-hidden="true"><use href="#' +
    id +
    '"/></svg>';
  const kh = (cls) =>
    '<svg class="kh' +
    (cls ? " " + cls : "") +
    '" aria-hidden="true"><use href="#khatam"/></svg>';
  // Counted nouns. Arabic follows the CLDR categories: one, two (dual), few (3 to 10: plural),
  // many (11 to 99: singular accusative), other (100, 101, 102...: singular). Zero uses "other".
  const PLURALS = {
    ar: {
      lesson: ["درس واحد", "درسان", "{n} دروس", "{n} درسًا", "{n} درس"],
      series: ["سلسلة واحدة", "سلسلتان", "{n} سلاسل", "{n} سلسلة", "{n} سلسلة"],
      result: ["نتيجة واحدة", "نتيجتان", "{n} نتائج", "{n} نتيجة", "{n} نتيجة"],
      minute: ["دقيقة واحدة", "دقيقتان", "{n} دقائق", "{n} دقيقة", "{n} دقيقة"],
      file: ["ملف واحد", "ملفان", "{n} ملفات", "{n} ملفًا", "{n} ملف"],
      page: ["صفحة واحدة", "صفحتان", "{n} صفحات", "{n} صفحة", "{n} صفحة"],
      book: ["كتاب واحد", "كتابان", "{n} كتب", "{n} كتابًا", "{n} كتاب"],
    },
    en: {
      lesson: ["1 lesson", "{n} lessons"],
      series: ["1 series", "{n} series"],
      result: ["1 result", "{n} results"],
      minute: ["1 min", "{n} min"],
      file: ["1 file", "{n} files"],
      page: ["1 page", "{n} pages"],
      book: ["1 book", "{n} books"],
    },
  };
  // The bare noun under a big numeral (stat rows, the first-lesson minutes badge).
  const WORDS = {
    ar: {
      lesson: ["درس", "درسان", "دروس", "درسًا", "درس"],
      series: ["سلسلة", "سلسلتان", "سلاسل", "سلسلة", "سلسلة"],
      minute: ["دقيقة", "دقيقتان", "دقائق", "دقيقة", "دقيقة"],
      hour: ["ساعة", "ساعتان", "ساعات", "ساعة", "ساعة"],
    },
    en: {
      lesson: ["lesson", "lessons"],
      series: ["series", "series"],
      minute: ["minute", "minutes"],
      hour: ["hour", "hours"],
    },
  };
  const PR = { ar: new Intl.PluralRules("ar"), en: new Intl.PluralRules("en") };
  const ORDER = { ar: ["one", "two", "few", "many", "other"], en: ["one", "other"] };
  const form = (table, k, n) => {
    const l = st.lang === "en" ? "en" : "ar",
      i = ORDER[l].indexOf(PR[l].select(n));
    return table[l][k][i < 0 ? ORDER[l].length - 1 : i];
  };
  const count = (k, n) => form(PLURALS, k, n).replace("{n}", nf(n));
  const word = (k, n) => form(WORDS, k, n);
  const lessonsN = (n) => count("lesson", n);
  const medal = (key) =>
    `<div class="medal" data-dl="${key}" aria-hidden="true">` + kh() + "</div>";
  const calm = () =>
    st.calm || matchMedia("(prefers-reduced-motion: reduce)").matches;

  // Arabic-aware search. Titles carry build-time search forms (camel_tools
  // rules 1-9, tools/search_normalize.py) in assets/search-forms.js, loaded
  // lazily on first search use. The query is canonicalized the same way
  // here, then matched token by token: every query token must appear inside
  // some title token, so skipped words, reordering and punctuation between
  // words still match. Until the forms asset arrives, pools fall back to
  // runtime canonicalization of the titles, so search never waits on it.
  function canon(s) {
    return String(s || "")
      .normalize("NFKC")
      .toLowerCase()
      .replace(
        /[\u064B-\u065F\u0670\u06D6-\u06DC\u06DF-\u06E4\u06E7\u06E8\u06EA-\u06ED\u08D3-\u08E1\u0640\u0674\uFE0F\u08E2]/g,
        "",
      )
      .replace(/[إأآٱ]/g, "ا")
      .replace(/ى/g, "ي")
      .replace(/ة/g, "ه")
      .replace(/ؤ/g, "و")
      .replace(/ئ/g, "ي")
      .replace(/ی/g, "ي")
      .replace(/ک/g, "ك")
      .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660))
      .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x6f0))
      .replace(/['’‘ʼ`]/g, "")
      .replace(/[^\p{L}\p{M}\p{N}]+/gu, " ")
      .replace(/\s+/g, " ")
      .trim();
  }
  const norm = canon;
  const hamzaDrop = (t) => t.replace(/ء/g, "").replace(/يي+/g, "ي");
  // One pool per item: the token set the matcher scans, plus the joined
  // canonical strings for whole-phrase ranking. Asset tokens and runtime
  // tokens are unioned, so an admin-renamed title stays findable by its
  // new spelling even before the next build refreshes the asset.
  function poolOf(form, runtimeText) {
    const runtime = canon(runtimeText);
    const toks = new Set(runtime ? runtime.split(" ") : []);
    let joined = runtime;
    if (form) {
      if (form[0]) form[0].split(" ").forEach((t) => t && toks.add(t));
      if (form[1]) form[1].split(" ").forEach((t) => t && toks.add(t));
      joined = (form[0] + " " + runtime).trim();
    }
    [...toks].forEach((t) => {
      const hd = hamzaDrop(t);
      if (hd && hd !== t) toks.add(hd);
    });
    return { tokens: [...toks], joined };
  }
  let vPool = new Map();
  let pPool = new Map();
  let bPool = new Map();
  let searchRepaint = null;
  function buildPools() {
    const F = window.SEARCH_FORMS || {};
    vPool = new Map(
      VIDEOS.map((v) => [
        v.id,
        poolOf((F.videos || {})[v.id], v.title + " " + v.titleEn),
      ]),
    );
    pPool = new Map(
      PLAYLISTS.map((p) => [
        p.id,
        poolOf(
          (F.series || {})[p.id],
          p.title +
            " " +
            p.titleEn +
            (p.id === IMAD_PL ? " العقيدة " + S.ar.imad + " " + S.en.imad : ""),
        ),
      ]),
    );
    bPool = new Map(
      BOOKS.map((b) => [
        b.id,
        poolOf(
          (F.books || {})[b.id],
          (b.ar || "") +
            " " +
            (b.en || "") +
            " " +
            (b.author_ar || "") +
            " " +
            (b.author_en || ""),
        ),
      ]),
    );
  }
  buildPools();
  // Token-AND match: every query token (or its hamza-drop variant) must
  // appear inside some title token. Returns 2 for a whole-phrase hit, 1
  // for a token hit, 0 for no hit.
  function searchScore(qTokens, phrase, pool) {
    if (!qTokens.length) return 1;
    if (!pool) return 0;
    if (phrase && pool.joined.includes(phrase)) return 2;
    const ok = qTokens.every((qt) => {
      const hd = hamzaDrop(qt);
      return pool.tokens.some(
        (tok) => tok.includes(qt) || (hd !== qt && tok.includes(hd)),
      );
    });
    return ok ? 1 : 0;
  }
  const qTokensOf = (qq) => (qq ? qq.split(" ").filter(Boolean) : []);
  const matchVideo = (v, qq, qTokens) =>
    searchScore(qTokens, qq, vPool.get(v.id)) > 0;
  const matchPlaylist = (p, qq, qTokens) =>
    searchScore(qTokens, qq, pPool.get(p.id)) > 0;
  const matchBook = (b, qq, qTokens) =>
    searchScore(qTokens, qq, bPool.get(b.id)) > 0;
  let formsPromise = null;
  function loadForms() {
    if (formsPromise) return formsPromise;
    const v =
      typeof SEARCH_FORMS_V !== "undefined" && SEARCH_FORMS_V
        ? SEARCH_FORMS_V
        : typeof CATALOG_VERSION !== "undefined"
          ? CATALOG_VERSION
          : "";
    const paths = [
      "Preview/assets/search-forms.js?v=" + v,
      "assets/search-forms.js?v=" + v,
    ];
    formsPromise = new Promise((resolve) => {
      const tryNext = (i) => {
        if (i >= paths.length) return resolve(false);
        const el = document.createElement("script");
        el.src = paths[i];
        el.onload = () => {
          buildPools();
          if (searchRepaint) searchRepaint();
          resolve(true);
        };
        el.onerror = () => {
          el.remove();
          tryNext(i + 1);
        };
        document.head.appendChild(el);
      };
      tryNext(0);
    });
    return formsPromise;
  }
  // A playlist's lessons are the items present in this catalogue; counts and times come from these.
  // Lesson numbers are the series order: the channel numbers its lessons
  // ("14 - 2 - …", "١٤-٢ - …", "Lesson 13 - …", "Chapter 131 …"), while the
  // catalog order is upload order, not lesson order. Numbered lessons sort
  // ascending (14-2 after 14-1); unnumbered ones keep their catalog order
  // at the end. Arabic-Indic digits are normalized first.
  const AR_DIGITS = "٠١٢٣٤٥٦٧٨٩";
  function seriesNum(v) {
    const s = (v.titleEn || v.title || "")
      .trim()
      .replace(/[٠-٩]/g, (d) => String(AR_DIGITS.indexOf(d)));
    let m = s.match(/^\s*(\d+)(?:\s*[-\u2013\u2014/.]\s*(\d+))?/);
    if (m) return [Number(m[1]), m[2] ? Number(m[2]) : 0];
    m = s.match(/^(?:Lesson|الدرس)\s+(\d+)(?:\s*[-\u2013\u2014/.]\s*(\d+))?/i);
    if (m) return [Number(m[1]), m[2] ? Number(m[2]) : 0];
    // An unnumbered introduction ("مقدمة", "Introduction …") opens the
    // series, ahead of lesson 1.
    if (/^(مقدمة|Introduction)\b/i.test(s)) return [0, 0];
    m = s.match(/(\d+)\s*[-\u2013\u2014]\s*(?:Chapter|Lesson|Part)/);
    if (m) return [Number(m[1]), 0];
    m = s.match(/(?:Chapter|Book)\s+(\d+)/);
    if (m) return [Number(m[1]), 0];
    return null;
  }
  function seriesCmp(a, b) {
    const na = seriesNum(a),
      nb = seriesNum(b);
    if (na && nb) {
      if (na[0] !== nb[0]) return na[0] - nb[0];
      if (na[1] !== nb[1]) return na[1] - nb[1];
      // Same number on several lessons (the channel numbers some lessons
      // twice, e.g. three "1"s in Tawhid): keep catalog order under that
      // number; the sort is stable, so returning 0 preserves the
      // playlist's own order. Never invent new numbers.
      return 0;
    }
    if (na) return -1;
    if (nb) return 1;
    return 0;
  }
  const plItems = new Map(
    PLAYLISTS.map((p) => {
      const items = p.items.map((it) => byId.get(it.id)).filter(Boolean);
      // An admin-set order wins over the lesson-number sort; every other
      // series renders in true series order.
      if (!adminOrdered.has(p.id)) items.sort(seriesCmp);
      return [p.id, items];
    }),
  );
  const plDur = new Map(
    PLAYLISTS.map((p) => [
      p.id,
      plItems.get(p.id).reduce((a, v) => a + (v.duration || 0), 0),
    ]),
  );
  const plCount = (id) => plItems.get(id).length;
  // "Earliest lesson" is the first lesson of the series in series order
  // (the lowest lesson number), not the oldest upload: the oldest upload
  // of a series can be a nasheed or an extra, not a lesson.
  function earliest(p) {
    const items = plItems.get(p.id) || [];
    return items[0] || null;
  }
  const notSheikh = (id) => id === IMAD_PL || id === GUEST_PL;
  const sheikhSeries = PLAYLISTS.filter((p) => !notSheikh(p.id));
  const looseVideos = VIDEOS.filter((v) => !v.playlistIds.length);
  const STATS = {
    videos: VIDEOS.length,
    series: PLAYLISTS.length,
    // Library-wide listening time: the catalog's own durations summed
    // over unique videos, rounded to whole hours. Computed at runtime
    // like every other count, so the sync keeps it current.
    hours: Math.round(VIDEOS.reduce((a, v) => a + (v.duration || 0), 0) / 3600),
  };
  const catCount = (c) =>
    VIDEOS.filter((v) => (v.categories || []).includes(c)).length;
  const CATS = {
    videos: catCount("videos"),
    streams: catCount("streams"),
    shorts: catCount("shorts"),
  };
  const scholarOfPl = (id) =>
    id === IMAD_PL
      ? t("imad")
      : id === GUEST_PL
        ? t("guests")
        : t("sheikh_short");
  const scholarOf = (v) => scholarOfPl(v.playlistIds.find(notSheikh) || "");
  const seriesOf = (v, ctx) =>
    plById.get(ctx && v.playlistIds.includes(ctx) ? ctx : v.playlistIds[0]);
  const isFav = (id) => !!st.fav[id];
  const progOf = (id) => +st.prog[id] || 0;
  const canResume = (v) =>
    progOf(v.id) > 5 &&
    !st.done[v.id] &&
    (!v.duration || progOf(v.id) < v.duration - 10);
  const hasText = (v) =>
    (v.subtitles || []).some(
      (s) =>
        s &&
        (s.lang === "ar" || s.lang === "en") &&
        (s.src || s.readSrc || HOSTED),
    );
  function seriesPct(p) {
    let n = 0;
    const items = plItems.get(p.id);
    for (const v of items) if (st.done[v.id] || progOf(v.id) > 5) n++;
    return items.length ? n / items.length : 0;
  }
  const lessonHref = (v, ctx, extra) =>
    "#/lesson/" +
    encodeURIComponent(v.id) +
    (ctx ? "?pl=" + encodeURIComponent(ctx) : "") +
    (extra ? (ctx ? "&" : "?") + extra : "");

  /* ---------- Motion helpers ---------- */
  // Weak devices get the same choreography with fewer dancers.
  const WEAK =
    (navigator.hardwareConcurrency || 8) <= 4 ||
    (navigator.deviceMemory || 8) <= 4;
  const capN = (n) => (WEAK ? n >> 1 : n);
  function onceKey(k) {
    // draw-ons run once per element per session
    try {
      const seen = JSON.parse(sessionStorage.getItem("archive-v4-drawn") || "[]");
      if (seen.includes(k)) return false;
      seen.push(k);
      sessionStorage.setItem("archive-v4-drawn", JSON.stringify(seen));
    } catch (_) {}
    return true;
  }
  // Entrances bind per element: only what scrolls into view ever animates, once.
  let enterIO = null;
  function enterEach(els, cap) {
    if (calm() || !window.IntersectionObserver || !els.length) return;
    if (!enterIO)
      enterIO = new IntersectionObserver(
        (es) => {
          let i = 0;
          es.filter((e) => e.isIntersecting)
            .sort(
              (a, b) =>
                a.boundingClientRect.top - b.boundingClientRect.top ||
                b.boundingClientRect.left - a.boundingClientRect.left,
            )
            .forEach((e) => {
              const el = e.target;
              enterIO.unobserve(el);
              if (el.dataset.revealed) return;
              el.classList.remove("pend");
              if (i < +el.dataset.ecap) {
                el.style.setProperty("--i", i++);
                el.classList.add("rise");
              }
            });
        },
        { threshold: 0.15 },
      );
    els.forEach((el) => {
      el.dataset.ecap = capN(cap == null ? 8 : cap);
      el.classList.add("pend");
      enterIO.observe(el);
    });
    // Safety net: content must never stay invisible because the entrance
    // observer did not fire (a static capture, a stalled scroll, an
    // element resting inside a sideways rail). Anything still pending
    // shortly after registration is revealed plainly, and the observer
    // skips it from then on.
    const batch = els.slice();
    setTimeout(
      () =>
        batch.forEach((el) => {
          if (el.classList.contains("pend")) {
            el.dataset.revealed = "1";
            el.classList.remove("pend");
          }
        }),
      1600,
    );
  }
  // "The Drawn Line": each divider's hairlines grow from the centre, then the medallion draws itself.
  // The draw is NOT spent once per session: an earlier version marked every
  // divider as seen the moment its view rendered (onceKey at filter time),
  // so on any later view the dividers rendered as plain static lines and
  // the scroll-into-view animation never played again. Each render's
  // dividers now draw when they scroll into view, every time. While the
  // opening page covers the screen the draw is held, so it is not spent
  // unseen behind it; enter() releases the ones already on screen.
  let lineIO = null;
  const splashUp = () => {
    const sp = $("#splash");
    return !!sp && !sp.hidden && !sp.classList.contains("gone");
  };
  function drawLines(root) {
    const els = $$(".medal[data-dl]", root).filter(
      (el) => !calm() && window.IntersectionObserver,
    );
    if (!els.length) return;
    if (!lineIO)
      lineIO = new IntersectionObserver(
        (es) =>
          es.forEach((e) => {
            if (!e.isIntersecting || splashUp()) return;
            lineIO.unobserve(e.target);
            e.target.classList.replace("pend", "drawing");
          }),
        { threshold: 0.6 },
      );
    els.forEach((el) => {
      el.classList.add("pend");
      lineIO.observe(el);
    });
  }
  // Called when the opening page closes: dividers already on screen were
  // held by the splash guard and get no new intersection event, so any
  // still-pending divider inside the viewport draws now.
  function drawVisibleLines() {
    $$(".medal.pend").forEach((el) => {
      const r = el.getBoundingClientRect();
      const visible = Math.min(r.bottom, innerHeight) - Math.max(r.top, 0);
      if (r.height > 0 && visible >= 0.6 * r.height) {
        if (lineIO) lineIO.unobserve(el);
        el.classList.replace("pend", "drawing");
      }
    });
  }
  // Section headings: eyebrow, then title, then the rule; the cards follow on their own observer.
  function enterSections(root) {
    enterEach($$(".sec-h", root), 99);
    enterEach($$(".rail > *", root), 8);
  }
  // FLIP: things that stay glide to their new place; newcomers fade and rise (stagger capped at 12)
  function flip(box, mutate, quiet) {
    const before = new Map();
    if (!calm())
      $$("[data-k]", box).forEach((el) =>
        before.set(el.dataset.k, el.getBoundingClientRect()),
      );
    mutate();
    if (calm()) return;
    let n = 0;
    const vh = innerHeight,
      later = [];
    $$("[data-k]", box).forEach((el) => {
      const a = before.get(el.dataset.k);
      const b = el.getBoundingClientRect();
      if (b.top > vh) return a || later.push(el);
      if (b.bottom < 0) return;
      if (a) {
        const dx = a.left - b.left,
          dy = a.top - b.top;
        if (dx || dy)
          el.animate(
            [
              { transform: `translate(${dx}px,${dy}px)` },
              { transform: "none" },
            ],
            { duration: 280, easing: "cubic-bezier(.4,0,.2,1)" },
          );
      } else if (!quiet && n < capN(10)) {
        el.style.setProperty("--i", n++);
        el.classList.add("rise");
      }
    });
    enterEach(later, quiet ? 0 : 8);
  }
  // Long lists render through the shared chunked renderer (render/
  // chunked-render.js, inlined by build.py): the first paint is capped and
  // the rest loads behind an accessible "Show more" button with a live
  // status. The 1,500-card soft cap (brief item 10) is the default cap.
  function mountList(box, list, card, cap = 1500, quiet = false) {
    if (box._stop) box._stop();
    let dispose = null;
    flip(box, () => {
      dispose = globalThis.renderChunked({
        container: box,
        items: list,
        renderCard: card,
        cap,
        labels: {
          more: t("more_cards"),
          none: t("chunk_none"),
          all: t("chunk_all"),
          counts: (shown, remaining) =>
            t("chunk_counts", {
              shown: nf(shown),
              remaining: nf(remaining),
            }),
        },
      });
    }, quiet);
    box._stop = () => {
      if (dispose) dispose();
      box._stop = null;
    };
  }
  function unpop(el) {
    if (calm() || !el) return;
    el.animate(
      [
        { transform: "scale(1)" },
        { transform: "scale(.85)" },
        { transform: "scale(1)" },
      ],
      { duration: 180, easing: "cubic-bezier(0,0,.2,1)" },
    );
  }
  function pop(el) {
    if (calm() || !el) return;
    el.animate(
      [
        { transform: "scale(1)" },
        { transform: "scale(1.22)" },
        { transform: "scale(1)" },
      ],
      { duration: 240, easing: "cubic-bezier(0,0,.2,1)" },
    );
    const r = el.getBoundingClientRect(),
      cx = r.left + r.width / 2,
      cy = r.top + r.height / 2;
    [0, 90, 180, 270].forEach((deg) => {
      const s = document.createElement("i");
      s.className = "spark";
      s.style.left = cx + "px";
      s.style.top = cy + "px";
      document.body.appendChild(s);
      const a = ((deg + 45) * Math.PI) / 180;
      s.animate(
        [
          {
            transform: "translate(0,0) rotate(45deg) scale(.4)",
            opacity: 0.95,
          },
          {
            transform: `translate(${Math.cos(a) * 16}px,${Math.sin(a) * 16}px) rotate(45deg) scale(.2)`,
            opacity: 0,
          },
        ],
        { duration: 360, easing: "cubic-bezier(0,0,.2,1)" },
      ).onfinish = () => s.remove();
    });
  }
  let toastTimer;
  function toast(msg) {
    const el = $("#toast");
    el.textContent = msg;
    el.setAttribute("lang", st.lang);
    el.setAttribute("dir", st.lang === "ar" ? "rtl" : "ltr");
    el.hidden = false;
    el.style.animation = "none";
    void el.offsetWidth;
    el.style.animation = "";
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (el.hidden = true), 2500);
  }

  /* ---------- Share (series, lessons, books) ---------- */
  // One helper serves every share control: the device share sheet where
  // the browser offers one (WhatsApp, messages, any installed app), and
  // a dialog with direct links plus a copyable URL everywhere else.
  // Shared links are clean deep links: a lesson link carries its series
  // context (?pl=) and nothing else, never resume/caption params.
  const shareObj = (kind, id) =>
    kind === "series"
      ? plById.get(id)
      : kind === "lesson"
        ? byId.get(id)
        : bookById.get(id);
  function shareData(kind, id, ctx) {
    const o = shareObj(kind, id);
    if (!o) return null;
    const base = location.href.split("#")[0];
    let url, title, tlang;
    if (kind === "series") {
      url = base + "#/playlist/" + encodeURIComponent(id);
      title = dTitle(o);
      tlang = st.lang === "en" && o.titleEn ? "en" : "ar";
    } else if (kind === "lesson") {
      const c = ctx && o.playlistIds.includes(ctx) ? ctx : "";
      url =
        base +
        "#/lesson/" +
        encodeURIComponent(id) +
        (c ? "?pl=" + encodeURIComponent(c) : "");
      title = dTitle(o);
      tlang = st.lang === "en" && o.titleEn ? "en" : "ar";
    } else {
      url = base + "#/book/" + encodeURIComponent(id);
      title = bookShown(o);
      tlang = bookShownEn(o) ? "en" : "ar";
    }
    return { title, text: t("share_text_" + kind, { title }), url, tlang };
  }
  const shareBtn = (kind, id, ctx, labeled) =>
    labeled
      ? `<button class="btn" type="button" data-share="${esc(kind)}" data-share-id="${esc(id)}" data-share-ctx="${esc(ctx || "")}">${icon("i-share")}${esc(t("share"))}</button>`
      : `<button class="icon-btn share-ic" type="button" data-share="${esc(kind)}" data-share-id="${esc(id)}" data-share-ctx="${esc(ctx || "")}" aria-label="${esc(t("share_" + kind))}" title="${esc(t("share_" + kind))}">${icon("i-share")}</button>`;
  function doShare(kind, id, ctx) {
    const data = shareData(kind, id, ctx);
    if (!data) return;
    // The share sheet must open inside the click gesture: no awaited
    // work before this call. A dismissed sheet (AbortError) is silent;
    // a missing API, an insecure context, a canShare refusal, or any
    // other failure opens the fallback dialog instead.
    const payload = { title: data.title, text: data.text, url: data.url };
    let can = false;
    try {
      can =
        !!navigator.share &&
        (!navigator.canShare || navigator.canShare(payload));
    } catch (_) {
      can = false;
    }
    if (!can) return openShareDlg(data);
    try {
      const p = navigator.share(payload);
      if (p && p.catch)
        p.catch((err) => {
          if (!err || err.name !== "AbortError") openShareDlg(data);
        });
    } catch (err) {
      if (!err || err.name !== "AbortError") openShareDlg(data);
    }
  }
  function copyShareUrl(input) {
    const done = () => toast(t("share_copied"));
    const manual = () => {
      input.focus();
      input.select();
      let ok = false;
      try {
        ok = document.execCommand("copy");
      } catch (_) {}
      toast(t(ok ? "share_copied" : "share_copy_fail"));
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      try {
        navigator.clipboard.writeText(input.value).then(done, manual);
      } catch (_) {
        manual();
      }
    } else manual();
  }
  function openShareDlg(data) {
    const dlg = $("#dlg");
    $("#dlgTitle").textContent = t("share");
    $("#dlgTitle").setAttribute("lang", st.lang);
    $("#dlgTitle").setAttribute("dir", st.lang === "ar" ? "rtl" : "ltr");
    $("#dlgClose").setAttribute("aria-label", t("close"));
    $("#dlgBody").setAttribute("lang", st.lang);
    $("#dlgBody").setAttribute("dir", st.lang === "ar" ? "rtl" : "ltr");
    const eu = encodeURIComponent(data.url),
      et = encodeURIComponent(data.text),
      eTitle = encodeURIComponent(data.title),
      both = encodeURIComponent(data.text + " " + data.url);
    // The body is rebuilt on every open, so the copy handler wired
    // below always sits on fresh nodes and never accumulates.
    $("#dlgBody").innerHTML =
      `<p lang="${esc(data.tlang)}" dir="${data.tlang === "en" ? "ltr" : "rtl"}" style="font-weight:500">${esc(data.title)}</p>` +
      `<div class="share-opts"${L()}>` +
      `<a class="btn small" href="https://wa.me/?text=${both}" target="_blank" rel="noopener">${esc(t("share_wa"))}</a>` +
      `<a class="btn small" href="https://t.me/share/url?url=${eu}&text=${et}" target="_blank" rel="noopener">${esc(t("share_tg"))}</a>` +
      `<a class="btn small" href="mailto:?subject=${eTitle}&body=${both}">${esc(t("share_email"))}</a>` +
      `<a class="btn small" href="sms:?&body=${both}">${esc(t("share_sms"))}</a>` +
      `<button class="btn small" type="button" id="shareCopy">${icon("i-share")}${esc(t("share_copy"))}</button>` +
      "</div>" +
      `<p class="muted" id="shareHint"${L()} style="margin-top:12px">${esc(t("share_hint"))}</p>` +
      `<input class="share-url" id="shareUrl" type="text" readonly dir="ltr" value="${esc(data.url)}" aria-label="${esc(t("share_copy"))}" aria-describedby="shareHint">`;
    const input = $("#shareUrl");
    $("#shareCopy").addEventListener("click", () => copyShareUrl(input));
    input.addEventListener("click", () => input.select());
    if (!dlg.open) dlg.showModal();
    $("#shareCopy").focus({ preventScroll: true });
  }

  /* ---------- Cards ---------- */
  function imgTag(src) {
    return src
      ? '<img src="' +
          esc(src) +
          '" alt="" loading="lazy" decoding="async" onerror="this.parentNode.classList.add(\'noimg\')">'
      : "";
  }
  const CHECK =
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.2 4.2L19 7" pathLength="100"/></svg>';
  function starBtn(id, cls) {
    const on = isFav(id);
    return `<button class="star-btn${cls ? " " + cls : ""}" type="button" data-fav="${esc(id)}" aria-pressed="${on}" aria-label="${esc(t(on ? "unsave" : "save"))}"><svg aria-hidden="true"><use href="#i-star"/></svg></button>`;
  }
  function lessonCard(v, ctx) {
    const p = seriesOf(v, ctx),
      pr = progOf(v.id),
      pct = st.done[v.id]
        ? 1
        : v.duration && pr
          ? Math.min(1, pr / v.duration)
          : 0;
    const href = lessonHref(v, ctx),
      res = canResume(v);
    return (
      `<article class="lcard" data-k="${esc(v.id)}"><div class="media">` +
      `<a class="thumb${v.thumbnail ? "" : " noimg"}" href="${href}" tabindex="-1" aria-hidden="true">${imgTag(v.thumbnail)}` +
      `<span class="chip">${esc(dur(v.duration))}</span>` +
      (st.done[v.id]
        ? `<span class="donek" title="${esc(t("marked_done"))}">${CHECK}</span>`
        : "") +
      (pct
        ? `<span class="prog"><i style="--p:${pct.toFixed(3)}"></i></span>`
        : "") +
      `</a>${starBtn(v.id)}</div>` +
      `<div class="lbody"><span class="eyebrow"${p ? dLang(p) : L()}>${esc(p ? dTitle(p) : t("no_series"))}</span>` +
      `<a class="ltitle" href="${href}"${dLang(v)}>${esc(dTitle(v))}</a>` +
      `<div class="lmeta"${L()}><span>${esc(scholarOf(v))}</span><span>${esc(t("published", { d: date(v.uploadDate) }))}</span></div>` +
      `<div class="lacts"${L()}><a class="btn primary" href="${res ? lessonHref(v, ctx, "resume=1") : href}">${icon(res ? "i-resume" : "i-play")}${esc(t(res ? "resume" : "play"))}</a>` +
      (hasText(v)
        ? `<button class="icon-btn" type="button" data-langs="${esc(v.id)}" aria-label="${esc(t("langs"))}" title="${esc(t("langs"))}">${icon("i-text")}</button>`
        : "") +
      shareBtn("lesson", v.id, p ? p.id : "", false) +
      "</div></div></article>"
    );
  }
  const lvlPill = (id) =>
    levelOf(id)
      ? `<span class="pill lvl">${esc(t("lv_" + levelOf(id)))}</span>`
      : "";
  function seriesCard(p, featured) {
    const href = "#/playlist/" + encodeURIComponent(p.id);
    return (
      `<article class="scard${featured ? " framed" : ""}" data-k="${esc(p.id)}">` +
      (featured
        ? `<span class="corner a">${kh()}</span><span class="corner b">${kh()}</span>`
        : "") +
      `<a class="arch" href="${href}" tabindex="-1" aria-hidden="true">${p.cover ? imgTag(p.cover) : `<span class="bkart"><span class="bkart-t">${esc(dTitle(p))}</span><span class="bkart-a">${esc(scholarOfPl(p.id))}</span></span>`}</a>` +
      `<div class="sbody"><span class="eyebrow"${L()}>${esc(lessonsN(plCount(p.id)))} · <span class="ltr">${esc(hours(plDur.get(p.id)))}</span></span>` +
      `<a class="stitle" href="${href}"${dLang(p)}>${esc(dTitle(p))}</a>` +
      `<div class="lmeta"${L()}><span>${esc(scholarOfPl(p.id))}</span>${lvlPill(p.id)}</div>` +
      `<div class="sbar"><i style="--p:${seriesPct(p).toFixed(3)}"></i></div>` +
      `<div class="lacts"${L()}><a class="btn" href="${href}">${esc(t("open_series"))}</a>${shareBtn("series", p.id, "", false)}</div>` +
      "</div></article>"
    );
  }
  // Empty states: the double-rule frame. Saved draws its medallion once; search wears a small divider.
  function emptyBox(msg, acts, kind) {
    const draw = kind === "saved" && !calm() && onceKey("empty-saved");
    return (
      `<div class="empty framed${kind ? " e-" + kind : ""}"${L()}><span class="corner a">${kh()}</span><span class="corner b">${kh()}</span>` +
      (kind === "saved"
        ? kh("em-kh" + (draw ? " drawing" : ""))
        : `<div class="medal sm" aria-hidden="true">${kh()}</div>`) +
      `<p>${msg}</p>` +
      (acts ? `<div class="acts">${acts}</div>` : "") +
      "</div>"
    );
  }
  const btnA = (href, label, primary) =>
    `<a class="btn small${primary ? " primary" : ""}" href="${href}">${esc(label)}</a>`;
  function secHead(title, opts) {
    const o = opts || {};
    return (
      `<div class="sec-h"><div>${o.eyebrow ? `<span class="sec-eyebrow"${L()}>${esc(o.eyebrow)}</span>` : ""}<h2${L()}>${esc(title)}</h2></div><span class="rule"></span>` +
      (o.more
        ? `<a class="more" href="${o.href}"${L()}>${esc(o.more)}</a>`
        : "") +
      (o.rail
        ? `<div class="rail-nav"><button class="icon-btn" type="button" data-rail="${o.rail}" data-dir="-1" aria-label="${esc(t("prev"))}">${icon("i-chev", "arrow back")}</button>` +
          `<button class="icon-btn" type="button" data-rail="${o.rail}" data-dir="1" aria-label="${esc(t("next"))}">${icon("i-chev")}</button></div>`
        : "") +
      "</div>" +
      (o.promise ? `<p class="sec-promise"${L()}>${esc(o.promise)}</p>` : "")
    );
  }
  // Sort: one quiet disclosure button; the choice is remembered per surface
  function sortMenu(id, opts, cur) {
    return (
      `<div class="sortd" id="${id}"><button type="button" aria-haspopup="true" aria-expanded="false"${L()}>${icon("i-sort")}<span>${esc(t("s_" + cur))}</span>${icon("i-down")}</button>` +
      `<ul role="menu" hidden${L()}><li role="none" class="menu-kh" aria-hidden="true">${kh()}</li>` +
      opts
        .map(
          (s) =>
            `<li><button type="button" role="menuitemradio" aria-checked="${s === cur}" data-sort="${s}">${esc(t("s_" + s))}${icon("i-check")}</button></li>`,
        )
        .join("") +
      "</ul></div>"
    );
  }
  function wireSort(id, onPick) {
    const box = $("#" + id),
      btn = $("button", box),
      ul = $("ul", box);
    btn.addEventListener("click", () => {
      ul.hidden = !ul.hidden;
      if (!ul.hidden && !calm() && onceKey("menu-" + id)) ul.classList.add("drawing");
      btn.setAttribute("aria-expanded", String(!ul.hidden));
      if (!ul.hidden) $('[aria-checked="true"]', ul).focus();
    });
    ul.addEventListener("click", (e) => {
      const b = e.target.closest("[data-sort]");
      if (b) onPick(b.dataset.sort);
    });
    box.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        ul.hidden = true;
        btn.setAttribute("aria-expanded", "false");
        btn.focus();
      }
    });
  }
  const pickSort = (surface, opts, q) => {
    const want = q.get("sort") || st.sort[surface];
    return opts.includes(want) ? want : opts[0];
  };
  const rememberSort = (surface, s) => {
    st.sort[surface] = s;
    store(K.sort, st.sort);
  };

  /* ---------- Router (View Transitions where available, a CSS rise otherwise) ---------- */
  let route = { name: "home", arg: "", q: new URLSearchParams() };
  function parse() {
    const h = location.hash.replace(/^#\/?/, "");
    const [path, qs] = h.split("?");
    const parts = (path || "home").split("/");
    return {
      name: parts[0] || "home",
      arg: decodeURIComponent(parts.slice(1).join("/")),
      q: new URLSearchParams(qs || ""),
    };
  }
  const VIEWS = {
    home: renderHome,
    library: renderLibrary,
    playlist: renderPlaylist,
    lesson: renderLesson,
    start: renderStart,
    saved: renderSaved,
    about: renderAbout,
    books: renderBooks,
    book: renderBook,
    admin: renderAdmin,
    account: renderAccount,
    terms: renderTerms,
    privacy: renderPrivacy,
  };
  const REDIRECT = { mission: "#/about/mission", sheikh: "#/about/sheikh" };
  function go(hash) {
    if (location.hash === hash) render();
    else location.hash = hash;
  }
  function render(opts) {
    const prev = route;
    route = parse();
    if (route.name === "main") {
      // "#main" is the skip-link target, not a view: land on Home and put
      // focus on the main content instead of teleporting the visitor.
      $("#main").focus();
      route = { name: "home", arg: "", q: new URLSearchParams() };
    }
    if (REDIRECT[route.name])
      return (
        history.replaceState(null, "", REDIRECT[route.name]),
        render(opts)
      );
    if (!VIEWS[route.name])
      route = { name: "home", arg: "", q: new URLSearchParams() };
    // Admin is a gated view: anyone who is not the admin lands on Home
    // and never sees the admin page, the same rule as the nav link.
    if (route.name === "admin" && !isAdminSession())
      route = { name: "home", arg: "", q: new URLSearchParams() };
    paintAdminLink();
    if (
      prev.name === "lesson" &&
      (route.name !== "lesson" || route.arg !== prev.arg)
    )
      leaveLesson();
    $$(".view").forEach((s) =>
      s.classList.toggle("on", s.id === "v-" + route.name),
    );
    $$("#nav a").forEach((a) => {
      const on =
        a.dataset.r === route.name ||
        (a.dataset.r === "library" &&
          ["playlist", "books", "book"].includes(route.name));
      a.classList.toggle("on", on);
      if (on) a.setAttribute("aria-current", "page");
      else a.removeAttribute("aria-current");
    });
    VIEWS[route.name](route.arg, route.q, opts || {});
    paintTermsBar();
    if (!(opts && opts.keepScroll)) window.scrollTo(0, 0);
  }
  let booted = false;
  function navigate() {
    const sameView = parse().name === route.name && parse().arg === route.arg;
    if (!booted || calm() || sameView) return render();
    if (document.startViewTransition)
      document.startViewTransition(() => render());
    else {
      render();
      const v = $(".view.on");
      v.classList.remove("enter");
      void v.offsetWidth;
      v.classList.add("enter");
    }
  }

  /* ---------- Home ---------- */
  const continueList = () =>
    st.recent
      .map((id) => byId.get(id))
      .filter((v) => v && canResume(v))
      .slice(0, 12);
  const DAYS = CURATION.days.map((d, i) => ({
    n: i + 1,
    k: PHASE[d.phase],
    lessons: d.ids.map((id) => byId.get(id)).filter(Boolean),
  }));
  DAYS.forEach(
    (d) => (d.sec = d.lessons.reduce((a, v) => a + (v.duration || 0), 0)),
  );
  const nextDay = () =>
    DAYS.find((d) => !st.days[d.n]) || DAYS[DAYS.length - 1];
  function dayCard(d, nextN) {
    const done = !!st.days[d.n];
    return (
      `<article class="dcard${d.n === nextN ? " next" : ""}" data-k="d${d.n}"><div class="dn"${L()}><b>${nf(d.n)}</b><span>${esc(t("p_" + d.k))}</span></div><ol>` +
      d.lessons
        .map(
          (v) =>
            `<li><a href="${lessonHref(v, seriesOf(v).id)}"${dLang(v)}>${esc(dTitle(v))}</a></li>`,
        )
        .join("") +
      `</ol><div class="dfoot"${L()}><span>${esc(count("minute", Math.round(d.sec / 60)))}</span>` +
      `<label class="tick"><input type="checkbox" data-day="${d.n}"${done ? " checked" : ""} aria-label="${esc(t("day_n", { n: nf(d.n) }) + ", " + t("done_tick"))}"><span class="box">${'<svg viewBox="0 0 24 24"><path d="M5 12.5l4.2 4.2L19 7" pathLength="100"/></svg>'}</span></label></div></article>`
    );
  }
  function firstBlock(level, withTabs, boxId = "firstBox") {
    const f = CURATION.first[level],
      v = byId.get(f.id);
    return (
      `<section class="first framed" id="${boxId}"><span class="corner a">${kh()}</span><span class="corner b">${kh()}</span>` +
      `<div class="min"><b>${nf(Math.round(v.duration / 60))}</b><span${L()}>${esc(word("minute", Math.round(v.duration / 60)))}</span></div><div>` +
      (withTabs
        ? `<div class="lvl-tabs" role="tablist"${L()}>` +
          ["beginner", "intermediate", "advanced"]
            .map(
              (l) =>
                `<button type="button" role="tab" aria-selected="${l === level}" data-level="${l}">${esc(t("lv_" + l))}</button>`,
            )
            .join("") +
          "</div>"
        : `<span class="eyebrow"${L()}>${esc(t("st_first_tag"))}</span>`) +
      `<h2${L()}>${esc(t("st_first_t"))}</h2>` +
      `<p class="ttl"${dLang(v)}>${esc(dTitle(v))} <span class="muted ltr">(${esc(dur(v.duration))})</span></p>` +
      `<p${dLang(plById.get(f.pl))} class="muted">${esc(dTitle(plById.get(f.pl)))}</p>` +
      `<p${L()}>${esc(t("st_first_p"))}</p>` +
      `<div class="acts"${L()}><a class="btn primary" href="${lessonHref(v, f.pl)}">${icon("i-play")}${esc(t("st_watch"))}</a>` +
      (withTabs
        ? ""
        : `<a class="btn" href="#/start">${esc(t("go_start"))}</a>`) +
      "</div></div></section>"
    );
  }
  function pillarCard(k, i) {
    const pls = PLAYLISTS.filter((p) => pillarOf(p.id) === k);
    const sec = pls.reduce((a, p) => a + plDur.get(p.id), 0);
    return (
      `<a class="pcard" href="#/library?pillar=${k}"><span class="n">${i ? nf(i) : ""}</span><span class="glyph" aria-hidden="true">${GLYPH[k]}</span>` +
      `<h3${L()}>${esc(t("p_" + k))}</h3><p${L()}>${esc(count("series", pls.length))} · <span class="ltr">${esc(hours(sec))}</span></p></a>`
    );
  }
  function renderHome(_, __, opts) {
    const cont = continueList();
    const feat = FEATURED.map((id) => plById.get(id)).filter(Boolean);
    const occ = PLAYLISTS.filter((p) => pillarOf(p.id) === "occasions");
    const nd = nextDay();
    const days = DAYS.slice(Math.max(0, nd.n - 1), nd.n + 7);
    let drawn = true;
    try {
      drawn = sessionStorage.getItem("archive-v3-hero") === "1";
      sessionStorage.setItem("archive-v3-hero", "1");
    } catch (_) {}
    const ann = adminAnnouncement();
    const liveBtn = adminLiveEnabled()
      ? `<a class="btn live" href="https://www.youtube.com/@dr.moustafakamel508/live" target="_blank" rel="noopener"><span class="live-dot" aria-hidden="true"></span>${esc(t("live_watch"))}</a>`
      : "";
    $("#v-home").innerHTML =
      (ann
        ? `<div class="admin-ann" role="status"><span>${esc(ann)}</span><button type="button" id="annHide" aria-label="${esc(t("hide"))}">×</button></div>`
        : "") +
      '<div class="hero"><span class="girih" aria-hidden="true"></span><span class="girih b" aria-hidden="true"></span><div class="hero-in">' +
      kh("hero-kh" + (drawn ? "" : " drawing")) +
      `<h1${L()}>${esc(t("hero_title"))}</h1><p class="promise"${L()}>${esc(t("hero_promise"))}</p>` +
      `<form class="search" role="search" id="heroSearch">${icon("i-search")}<input type="search" name="q" dir="auto" placeholder="${esc(t("search_ph"))}" aria-label="${esc(t("search_ph"))}">` +
      `<button class="btn primary small" type="submit"${L()}>${esc(t("search_go"))}</button></form>` +
      `<div class="hero-btns"${L()}><a class="btn primary" href="#/library">${esc(t("browse"))}</a><a class="btn" href="#/start">${esc(t("go_start"))}</a><a class="btn" href="#/account">${esc(t("ac_title"))}</a>${liveBtn}</div>` +
      '</div></div><div class="wrap">' +
      (load(K.rem, []).length
        ? '<section class="block" id="homeRem">' +
          secHead(t("rm_title"), { more: t("ac_title"), href: "#/account" }) +
          remList(false) +
          "</section>"
        : "") +
      (cont.length
        ? '<section class="block">' +
          secHead(t("r_continue"), {
            eyebrow: t("r_continue_e"),
            rail: cont.length > 4 ? "rc" : "",
          }) +
          '<div class="rail" id="rc">' +
          cont.map((v) => lessonCard(v)).join("") +
          "</div></section>"
        : '<section class="block">' +
          secHead(t("r_begin"), { eyebrow: t("r_begin_e") }) +
          // Home's first-lesson box is a second instance of the same block
          // (the Start page has its own), so it takes its own id: two
          // elements sharing id="firstBox" made the Start tabs replace the
          // hidden Home box instead of the visible one.
          firstBlock("beginner", false, "firstBoxHome") +
          "</section>") +
      medal("home-1") +
      '<section class="block">' +
      secHead(t("r_days"), {
        eyebrow: t("r_days_e"),
        more: t("see_days"),
        href: "#/start?at=days",
        rail: "rd",
        promise: t("r_days_p"),
      }) +
      '<div class="rail" id="rd">' +
      days.map((d) => dayCard(d, nd.n)).join("") +
      "</div>" +
      `<div class="days-slot">${daysEnd()}</div>` +
      "</section>" +
      medal("home-2") +
      '<section class="block">' +
      secHead(t("r_pillars"), {
        eyebrow: t("r_pillars_e"),
        more: t("see_all"),
        href: "#/library",
        promise: t("r_pillars_p"),
      }) +
      '<div class="rail r5" id="rp">' +
      PILLARS.map((k, i) => pillarCard(k, i + 1)).join("") +
      "</div></section>" +
      medal("home-3") +
      '<section class="block">' +
      secHead(t("r_featured"), {
        eyebrow: t("r_featured_e"),
        more: t("see_all"),
        href: "#/library",
        rail: "rf",
      }) +
      '<div class="rail" id="rf">' +
      feat.map((p) => seriesCard(p, true)).join("") +
      "</div></section>" +
      medal("home-4") +
      '<section class="block">' +
      secHead(t("p_occasions"), {
        eyebrow: t("r_occ_e"),
        more: t("see_all"),
        href: "#/library?pillar=occasions",
        rail: "ro",
        promise: t("r_occ_p"),
      }) +
      '<div class="rail" id="ro">' +
      occ.map((p) => seriesCard(p)).join("") +
      "</div></section></div>";
    $("#heroSearch").addEventListener("submit", (e) => {
      e.preventDefault();
      loadForms();
      const q = e.target.q.value.trim();
      go("#/library?scope=all" + (q ? "&q=" + encodeURIComponent(q) : ""));
    });
    const annBtn = $("#annHide");
    if (annBtn)
      annBtn.addEventListener("click", () => {
        try {
          sessionStorage.setItem("archive-v5-ann", "0");
        } catch (_) {}
        const n = $(".admin-ann");
        if (n) n.remove();
      });
    wireFirst();
    if (!opts.keepPage) enterSections($("#v-home"));
    drawLines($("#v-home"));
  }
  // The quiet terminus of the forty days: one line, one way to begin again. No badge.
  const daysEnd = () =>
    DAYS.every((d) => st.days[d.n])
      ? `<p class="days-end"${L()}><span>${esc(t("days_end"))}</span><button class="btn small" type="button" data-days-reset>${esc(t("days_again"))}</button></p>`
      : "";
  function wireFirst() {
    $$("[data-level]").forEach((b) =>
      b.addEventListener("click", () => {
        // The clicked tab's own box, not the first #firstBox in the
        // document: Home renders the same block, and a document-wide
        // lookup replaced the hidden Home box while Start looked dead.
        const box = b.closest("#firstBox, #firstBoxHome");
        if (!box) return;
        const level = b.dataset.level;
        // On Where to Start the tab switches the whole page (fix3): the
        // heading, the starter questions, the path steps and the forty
        // days all follow the level, not just the starter lesson.
        if (box.closest("#v-start")) {
          const y = window.scrollY;
          startLevel = level;
          renderStart(null, null, true);
          window.scrollTo(0, y);
          const nb = $(`#v-start [data-level="${level}"]`);
          if (nb) nb.focus();
          return;
        }
        box.outerHTML = firstBlock(level, true);
        wireFirst();
        const nb = $(`[data-level="${level}"]`);
        if (nb) nb.focus();
        // Animate the NEW box (the old one is detached after outerHTML).
        if (!calm()) {
          const fresh = nb ? nb.closest("#firstBox") : null;
          if (fresh)
            fresh.animate([{ opacity: 0.4 }, { opacity: 1 }], {
              duration: 250,
              easing: "cubic-bezier(0,0,.2,1)",
            });
        }
      }),
    );
  }

  /* ---------- Account: progress from this browser's own stores ---------- */
  // Starter questions, one quiz per level. Each question names site data
  // and its answer is read from that data at run time, so a question can
  // never disagree with the library. No question states a religious claim.
  const QUIZ = {
    beginner: [
      // "Tajweed" series pillar: src/content.json pillars
      { k: "pillar", id: "PLXKSrZvHoN9cmAY-O5kHl5JBsujbnpfIU", o: ["worship", "quran", "seerah", "character"] },
      // "The Beautiful Names of Allah" pillar: src/content.json pillars
      { k: "pillar", id: "PLXKSrZvHoN9dcyYB5Lj6Hqs3EmxTeVQco", o: ["quran", "character", "beliefs", "deeper"] },
      // number of plan days: src/content.json days (40, asserted in build.py)
      { k: "days", o: [20, 30, 40, 60] },
      // pillar of plan day 1: src/content.json days[0].phase
      { k: "day", n: 1, o: ["quran", "beliefs", "worship", "deeper"] },
      // "Zakat: Questions and Answers" pillar: src/content.json pillars
      { k: "pillar", id: "PLXKSrZvHoN9dUDuKuf8-f5XgcW_kWYg0F", o: ["seerah", "beliefs", "character", "worship"] },
    ],
    intermediate: [
      // "Fiqh of Worship" pillar: src/content.json pillars
      { k: "pillar", id: "PLXKSrZvHoN9fEH_7KlObTnFl6bosi6hhK", o: ["worship", "quran", "deeper", "seerah"] },
      // "The Prophetic Seerah" pillar: src/content.json pillars
      { k: "pillar", id: "PLXKSrZvHoN9emB4zgG2yhM0Z3LHPvAn1h", o: ["character", "seerah", "beliefs", "worship"] },
      // "Tafsir of the Noble Qur'an" level: src/content.json pillars
      { k: "level", id: "PLXKSrZvHoN9fz8szdMcBHFh9YGlhQKx7j", o: ["beginner", "intermediate", "advanced"] },
      // pillar of plan day 16: src/content.json days[15].phase
      { k: "day", n: 16, o: ["beliefs", "seerah", "worship", "character"] },
      // series of the first beginner lesson: src/content.json first.beginner.pl
      {
        k: "first",
        o: [
          "PLXKSrZvHoN9fEH_7KlObTnFl6bosi6hhK",
          "PLXKSrZvHoN9emB4zgG2yhM0Z3LHPvAn1h",
          "PLXKSrZvHoN9cmAY-O5kHl5JBsujbnpfIU",
          "PLXKSrZvHoN9eemz-i3_rzlVrOs5EiyPwc",
        ],
      },
    ],
    advanced: [
      // "Explanation of Sahih al-Bukhari" pillar: src/content.json pillars
      { k: "pillar", id: "PLXKSrZvHoN9cf7lGMyZjw0cndaCk004f0", o: ["quran", "deeper", "seerah", "worship"] },
      // "Explanation of Sahih al-Bukhari" level: src/content.json pillars
      { k: "level", id: "PLXKSrZvHoN9cf7lGMyZjw0cndaCk004f0", o: ["beginner", "intermediate", "advanced"] },
      // "Usul al-Fiqh" level: src/content.json pillars
      { k: "level", id: "PLXKSrZvHoN9cRVxTmvl6E_P0i3jwPdatw", o: ["beginner", "intermediate", "advanced"] },
      // pillar of plan day 38: src/content.json days[37].phase
      { k: "day", n: 38, o: ["character", "deeper", "worship", "quran"] },
      // "Purification of the Soul" pillar: src/content.json pillars
      { k: "pillar", id: "PLXKSrZvHoN9cw5DTXW18ezysEVTW9AFHX", o: ["beliefs", "worship", "character", "seerah"] },
    ],
  };
  const LEVELS = ["beginner", "intermediate", "advanced"];
  const quizAnswer = (q) =>
    q.k === "pillar"
      ? pillarOf(q.id)
      : q.k === "level"
        ? levelOf(q.id)
        : q.k === "day"
          ? DAYS[q.n - 1].k
          : q.k === "days"
            ? DAYS.length
            : CURATION.first.beginner.pl;
  const quizText = (q) =>
    q.id
      ? t("qz_q_" + q.k, { s: dTitle(plById.get(q.id)) })
      : t("qz_q_" + q.k, { n: nf(q.n) });
  const optLabel = (q, o) =>
    q.k === "pillar" || q.k === "day"
      ? t("p_" + o)
      : q.k === "level"
        ? t("lv_" + o)
        : q.k === "days"
          ? nf(o)
          : dTitle(plById.get(o));
  const pct = (x) => nf(Math.round(x * 100)) + (st.lang === "en" ? "%" : "٪");
  const weekday = (i) =>
    new Intl.DateTimeFormat(st.lang === "ar" ? "ar-EG" : "en-GB", {
      weekday: "long",
    }).format(new Date(2026, 10, 22 + +i)); // Nov 22, 2026 is a Sunday: 0 = Sunday, as Date.getDay()
  const remList = (del) => {
    const r = load(K.rem, []);
    if (!r.length)
      return del ? `<p class="muted"${L()}>${esc(t("rm_empty"))}</p>` : "";
    return (
      `<ul class="rm-list"${L()}>` +
      r
        .map(
          (x, i) =>
            `<li><b>${esc(weekday(x.day))}</b><span dir="auto">${esc(x.text)}</span>` +
            (del
              ? `<button class="btn small" type="button" data-rem-del="${i}">${esc(t("rm_del"))}</button>`
              : "") +
            "</li>",
        )
        .join("") +
      "</ul>"
    );
  };
  const doneIds = () => Object.keys(st.done).filter((id) => byId.has(id));
  const planDone = () => DAYS.every((d) => st.days[d.n]);
  function levelNow(n, qz) {
    if (n >= 30 && qz.intermediate && qz.intermediate.pass && planDone())
      return "advanced";
    if (n >= 10 && qz.beginner && qz.beginner.pass) return "intermediate";
    return "beginner";
  }
  function quizForm(l) {
    return (
      `<form class="qz" id="qzForm" data-level="${l}"${L()}>` +
      QUIZ[l]
        .map(
          (q, i) =>
            `<fieldset><legend>${nf(i + 1)}. ${esc(quizText(q))}</legend>` +
            q.o
              .map(
                (o) =>
                  `<label><input type="radio" name="q${i}" value="${esc(o)}"><span>${esc(optLabel(q, o))}</span></label>`,
              )
              .join("") +
            "</fieldset>",
        )
        .join("") +
      `<button class="btn primary small" type="submit">${esc(t("qz_submit"))}</button></form>`
    );
  }
  function gradeQuiz(form) {
    const l = form.dataset.level,
      qs = QUIZ[l];
    const wrong = qs.filter((q, i) => {
      const c = $(`input[name="q${i}"]:checked`, form);
      return !c || c.value !== String(quizAnswer(q));
    });
    const score = qs.length - wrong.length,
      pass = score / qs.length >= 0.7;
    const all = SY.quizAll();
    SY.commitQuiz(l, {
      score,
      total: qs.length,
      pass: pass || !!(all[l] && all[l].pass), // a later retry never takes a pass away
      at: new Date().toISOString().slice(0, 10),
    });
    renderAccount();
    $("#qzBox").innerHTML =
      `<div class="qz-res" role="status"${L()}><p><b>${esc(t(pass ? "qz_pass" : "qz_fail", { s: nf(score), t: nf(qs.length) }))}</b></p>` +
      (pass
        ? ""
        : "<ul>" +
          wrong
            .map(
              (q) =>
                `<li>${esc(quizText(q))}<br><span class="muted">${esc(t("qz_right", { a: optLabel(q, quizAnswer(q)) }))}</span></li>`,
            )
            .join("") +
          "</ul>") +
      `<button class="btn small" type="button" data-quiz="${l}">${esc(t("qz_retry"))}</button></div>`;
  }
  function renderAccount() {
    const box = $("#v-account");
    const head = (lede) =>
      '<div class="wrap" style="padding:40px 24px 50px">' +
      `<header class="page-h">${kh()}<h1${L()}>${esc(t("ac_title"))}</h1>${lede ? `<p${L()}>${esc(lede)}</p>` : ""}</header>`;
    if (!acctSession()) {
      box.innerHTML =
        head("") +
        emptyBox(esc(t("ac_guest")), btnA("?splash=1", t("lg_signin_btn"), true)) +
        (SY.probeGate("account"), SY.accountHtml()) +
        "</div>";
      box.onclick = (e) => {
        SY.handleAccountClick(e);
      };
      return;
    }
    const acctNow = acctSession();
    if (!termsAgreed(acctNow.email)) pullTermsFromServer(acctNow.email);
    if (termsDeclined(acctNow.email) && !termsAgreed(acctNow.email)) {
      // Declined the current Terms and Privacy: account features wait
      // for agreement. Reading, watching, books and saved lessons are
      // untouched, and agreeing here restores this page at once.
      box.innerHTML =
        head("") +
        `<section class="block" id="acTermsGate"><h2${L()}>${esc(t("ac_terms_t"))}</h2>` +
        `<p${L()}>${esc(t("ac_terms_p"))}</p>` +
        `<div class="acts"${L()}><a class="btn small" href="#/terms">${esc(t("tm_title"))}</a>` +
        `<a class="btn small" href="#/privacy">${esc(t("pv_title"))}</a>` +
        `<button class="btn small primary" type="button" id="acTermsAgree">${esc(t("tb_agree"))}</button></div></section></div>`;
      $("#acTermsAgree", box).addEventListener("click", agreeTerms);
      return;
    }
    const ids = doneIds(),
      n = ids.length,
      qz = SY.quizAll(),
      lvl = levelNow(n, qz),
      daysDone = DAYS.filter((d) => st.days[d.n]).length;
    const started = new Set();
    ids
      .concat(Object.keys(st.prog).filter((id) => st.prog[id] > 0))
      .forEach((id) => {
        const v = byId.get(id);
        if (v) v.playlistIds.forEach((p) => started.add(p));
      });
    const pillarRows = PILLARS.map((k) => {
      const vids = new Set();
      PLAYLISTS.filter((p) => pillarOf(p.id) === k).forEach((p) =>
        p.items.forEach((it) => byId.has(it.id) && vids.add(it.id)),
      );
      const x = vids.size ? [...vids].filter((id) => st.done[id]).length / vids.size : 0;
      return `<li data-pillar="${k}"><span>${esc(t("p_" + k))}</span><span class="muted">${pct(x)}</span><div class="bar"><i style="--p:${x.toFixed(3)}"></i></div></li>`;
    }).join("");
    box.innerHTML =
      head(t("ac_lede")) +
      `<div class="ac-stats" id="acStats">` +
      statsRow(
        [
          [hours(SY.watchTotal()), t("ac_hours")],
          [nf(n), t("ac_videos")],
          [nf(started.size), t("ac_series")],
          [t("ac_of", { d: nf(daysDone), t: nf(DAYS.length) }), t("ac_plan")],
          [pct(n / VIDEOS.length), t("ac_overall")],
        ].map(([a, b]) => [esc(a), b]),
      ) +
      `</div><p class="muted"${L()}>${esc(t("ac_hours_note"))}</p>` +
      (SY.probeGate("account"), SY.accountHtml()) +
      '<section class="block" id="acLevel">' +
      secHead(t("ac_level", { l: t("lv_" + lvl) })) +
      `<p${L()} id="acSummary">${esc(t("ac_summary", { v: nf(n), t: lessonsN(VIDEOS.length), d: nf(daysDone), n: nf(DAYS.length) }))}</p>` +
      `<p${L()} id="acNext">${esc(t("ac_next_" + lvl))}</p></section>` +
      '<section class="block">' +
      secHead(t("ac_pillars")) +
      `<ul class="ac-pillars"${L()}>${pillarRows}</ul></section>` +
      '<section class="block" id="acQuiz">' +
      secHead(t("qz_title")) +
      `<p class="muted"${L()}>${esc(t("qz_starter"))}</p><div class="acts"${L()}>` +
      LEVELS.map(
        (l) =>
          `<button class="btn small" type="button" data-quiz="${l}">${esc(t("qz_take", { l: t("lv_" + l) }))}</button>`,
      ).join("") +
      "</div>" +
      LEVELS.filter((l) => qz[l])
        .map(
          (l) =>
            `<p class="muted" data-qz-last="${l}"${L()}>${esc(t("qz_last", { l: t("lv_" + l), s: nf(qz[l].score), t: nf(qz[l].total), d: date(qz[l].at) }))}${qz[l].pass ? " ✓" : ""}</p>`,
        )
        .join("") +
      '<div id="qzBox"></div></section>' +
      '<section class="block" id="acRem">' +
      secHead(t("rm_title")) +
      `<p class="muted"${L()}>${esc(t("rm_note"))}</p>` +
      remList(true) +
      `<form class="rm-add" id="remForm"${L()}><label>${esc(t("rm_text"))}<input name="text" required maxlength="140" dir="auto"></label>` +
      `<label>${esc(t("rm_day"))}<select name="day">${[0, 1, 2, 3, 4, 5, 6].map((i) => `<option value="${i}">${esc(weekday(i))}</option>`).join("")}</select></label>` +
      `<button class="btn small" type="submit">${esc(t("rm_add"))}</button></form></section></div>`;
    // property handlers, so a re-render never stacks listeners
    box.onclick = (e) => {
      if (SY.handleAccountClick(e)) return;
      const q = e.target.closest("[data-quiz]");
      if (q) {
        $("#qzBox").innerHTML = quizForm(q.dataset.quiz);
        return;
      }
      const del = e.target.closest("[data-rem-del]");
      if (del) {
        const r = load(K.rem, []);
        r.splice(+del.dataset.remDel, 1);
        store(K.rem, r);
        renderAccount();
      }
    };
    box.onsubmit = (e) => {
      e.preventDefault();
      if (e.target.id === "qzForm") return gradeQuiz(e.target);
      const text = e.target.text.value.trim();
      if (!text) return;
      store(K.rem, load(K.rem, []).concat({ text, day: +e.target.day.value }));
      renderAccount();
    };
  }

  /* ---------- Library ---------- */
  const LIB_SCOPES = [
    "series",
    "all",
    "videos",
    "streams",
    "shorts",
    "loose",
    "progress",
    "saved",
  ];
  function sortVideos(list, sort) {
    const a = list.slice(),
      col = new Intl.Collator(st.lang === "en" ? "en" : "ar", { numeric: true, sensitivity: "base" });
    if (sort === "new")
      a.sort((x, y) => (y.uploadDate || "").localeCompare(x.uploadDate || ""));
    else if (sort === "old")
      a.sort((x, y) => (x.uploadDate || "").localeCompare(y.uploadDate || ""));
    else if (sort === "long")
      a.sort((x, y) => (y.duration || 0) - (x.duration || 0));
    else if (sort === "short")
      a.sort((x, y) => (x.duration || 0) - (y.duration || 0));
    else if (sort === "az") a.sort((x, y) => col.compare(dTitle(x), dTitle(y)));
    return a;
  }
  function libVideos(scope) {
    if (scope === "videos" || scope === "streams" || scope === "shorts")
      return VIDEOS.filter((v) => (v.categories || []).includes(scope));
    if (scope === "loose") return looseVideos;
    if (scope === "progress")
      // In progress means started but not finished: a watched lesson is
      // done, not in progress, so "Mark as watched" takes it out of this
      // list (a watched lesson with no position never belonged here).
      return st.recent
        .map((id) => byId.get(id))
        .filter((v) => v && canResume(v));
    if (scope === "saved")
      return Object.keys(st.fav)
        .map((id) => byId.get(id))
        .filter(Boolean);
    return VIDEOS;
  }
  const LABEL = {
    series: "lib_series",
    all: "lib_all",
    videos: "cat_videos",
    streams: "cat_streams",
    shorts: "cat_shorts",
    loose: "lib_loose",
    progress: "lib_prog",
    saved: "lib_saved",
  };
  function renderLibrary(_, q, opts) {
    // #/library?scope=books is the Books link's old address: the Books
    // view lives at #/books, so go there instead of falling back to the
    // series list.
    if (q.get("scope") === "books") return go("#/books");
    const scope = LIB_SCOPES.includes(q.get("scope"))
      ? q.get("scope")
      : "series";
    const pillar =
      PILLARS.includes(q.get("pillar")) || q.get("pillar") === "occasions"
        ? q.get("pillar")
        : "";
    const counts = {
      series: PLAYLISTS.length,
      all: VIDEOS.length,
      videos: CATS.videos,
      streams: CATS.streams,
      shorts: CATS.shorts,
      loose: looseVideos.length,
      progress: libVideos("progress").length,
      saved: libVideos("saved").length,
    };
    const isSeries = scope === "series";
    const surface = isSeries ? "series" : "lessons";
    const sorts = isSeries
      ? ["az", "catalog", "most", "new"]
      : ["new", "old", "long", "short", "az"];
    let sort = pickSort(surface, sorts, q);
    const keepInput =
      opts.keepPage && $("#libSearch input")
        ? $("#libSearch input").value
        : null;
    $("#v-library").innerHTML =
      '<div class="wrap lib">' +
      `<aside class="side" aria-label="${esc(t("lib_title"))}"><div class="side-h">${kh()}<span${L()}>${esc(t("lib_title"))}</span></div>` +
      LIB_SCOPES.map(
        (s) =>
          `<a href="#/library?scope=${s}"${s === scope ? ' class="on" aria-current="true"' : ""}><span${L()}>${esc(t(LABEL[s]))}</span><b>${nf(counts[s])}</b></a>`,
      ).join("") +
      `<a href="#/books" class="side-books"><span${L()}>${esc(t("bk_nav"))}</span><b>${nf(BOOKS.length)}</b></a>` +
      "</aside>" +
      '<div class="lib-main"><div id="libBanner"></div>' +
      `<div class="lib-bar"><form class="search" role="search" id="libSearch">${icon("i-search")}<input type="search" name="q" dir="auto" value="${esc(keepInput != null ? keepInput : q.get("q") || "")}" placeholder="${esc(t("search_ph"))}" aria-label="${esc(t("search_ph"))}"></form>` +
      sortMenu("libSort", sorts, sort) +
      "</div>" +
      (isSeries
        ? `<div class="chips" role="group"${L()}><a class="chipf${pillar ? "" : " on"}" href="#/library">${esc(t("all"))}</a>` +
          PILLARS.concat("occasions")
            .map(
              (k) =>
                `<a class="chipf${pillar === k ? " on" : ""}" href="#/library?pillar=${k}"><b aria-hidden="true">${GLYPH[k]}</b>${esc(t("p_" + k))}</a>`,
            )
            .join("") +
          "</div>"
        : "") +
      '<div id="libRes"></div></div></div>';
    const input = $("#libSearch input");
    const paint = (quiet) => {
      const qq = canon(input.value);
      const qTokens = qTokensOf(qq);
      if (qq) loadForms();
      const res = $("#libRes");
      if (isSeries) {
        let list = PLAYLISTS.filter(
          (p) =>
            (!qq || matchPlaylist(p, qq, qTokens)) &&
            (!pillar || pillarOf(p.id) === pillar),
        );
        const col = new Intl.Collator(st.lang === "en" ? "en" : "ar", {
          numeric: true,
          sensitivity: "base",
        });
        if (sort === "az")
          list = list.slice().sort((a, b) => col.compare(dTitle(a), dTitle(b)));
        if (sort === "most")
          list = list.slice().sort((a, b) => plCount(b.id) - plCount(a.id));
        if (sort === "new") {
          const last = (p) =>
            plItems
              .get(p.id)
              .reduce(
                (m, v) => ((v.uploadDate || "") > m ? v.uploadDate : m),
                "",
              );
          list = list.slice().sort((a, b) => last(b).localeCompare(last(a)));
        }
        const hits = qq
          ? VIDEOS.filter((v) => matchVideo(v, qq, qTokens)).length
          : 0;
        const lessonsHref =
          "#/library?scope=all&q=" + encodeURIComponent(input.value.trim());
        const head =
          `<div class="lib-h"><h1${L()}>${esc(qq ? t("search_h") : pillar ? t("p_" + pillar) : t("lib_series"))}</h1>${list.length ? `<span class="muted cnt"${L()}>${esc(count("result", list.length))}</span>` : ""}</div>` +
          (qq && hits && list.length
            ? `<p class="scope"${L()}>${esc(t("match_lessons", { n: nf(hits) }))} <a class="link" href="${lessonsHref}">${esc(t("show_lessons"))}</a></p>`
            : "");
        // default view: grouped by pillar in the classical order, occasions last
        const grouped = sort === "catalog" && !qq;
        const groups = grouped
          ? PILLARS.concat("occasions").filter((k) => !pillar || k === pillar)
          : [null];
        // Series cards render through the shared chunked renderer (item 10):
        // each pillar grid starts as an empty placeholder and is mounted
        // after the flip, sharing one first-paint budget of 100 cards.
        const groupData = groups
          .map((k) => ({
            k,
            ls: k ? list.filter((p) => pillarOf(p.id) === k) : list,
          }))
          .filter((g) => g.ls.length);
        // no series but matching lessons: say exactly that, and make the lessons the primary way on
        const body = !list.length
          ? hits
            ? emptyBox(
                esc(t("none_series")) +
                  "<br>" +
                  esc(t("match_lessons", { n: nf(hits) })),
                btnA(lessonsHref, t("show_lessons_btn"), true) +
                  btnA("#/library", t("browse")),
                "search",
              )
            : emptyBox(
                esc(t("nothing")),
                btnA(
                  "#/library" + (pillar ? "?pillar=" + pillar : ""),
                  t("clear"),
                  true,
                ) + btnA("#/library", t("browse")),
                "search",
              )
          : groupData
              .map((g) => {
                return (
                  '<section class="pgroup">' +
                  (g.k && !pillar
                    ? `<div class="pgroup-h"><span class="glyph" aria-hidden="true">${GLYPH[g.k]}</span><div><h2${L()}>${esc(t("p_" + g.k))}</h2><p${L()}>${esc(t("d_" + g.k))}</p></div><span class="rule"></span></div>`
                    : "") +
                  '<div class="grid"></div></section>'
                );
              })
              .join("");
        flip(res, () => (res.innerHTML = head + body), quiet);
        if (list.length) {
          let budget = 100;
          $$(".pgroup .grid", res).forEach((grid, gi) => {
            mountList(grid, groupData[gi].ls, (p) => seriesCard(p), budget, quiet);
            budget = Math.max(0, budget - grid.children.length);
          });
        }
      } else {
        const list = sortVideos(
          libVideos(scope).filter((v) => !qq || matchVideo(v, qq, qTokens)),
          sort,
        );
        if (!$(".grid", res))
          res.innerHTML =
            '<div class="lib-h"></div><div class="grid" id="libGrid"></div>';
        $(".lib-h", res).innerHTML =
          `<h1${L()}>${esc(qq ? t("search_h") : t(LABEL[scope]))}</h1><span class="muted cnt"${L()}>${esc(count("result", list.length))}</span>`;
        const grid = $("#libGrid");
        if (!list.length) {
          if (grid._stop) grid._stop();
          grid.innerHTML =
            '<div style="grid-column:1/-1">' +
            emptyBox(
              esc(t("nothing")),
              btnA("#/library?scope=" + scope, t("clear"), true) +
                btnA("#/library", t("browse")),
              "search",
            ) +
            "</div>";
        } else mountList(grid, list, (v) => lessonCard(v), 1500, quiet);
      }
    };
    searchRepaint = () => paint(true);
    paint();
    paintBanner();
    let timer;
    const commit = () => {
      paint();
      sync();
      if (calm()) return;
      $("#libSearch svg").animate(
        [{ transform: "scale(1)" }, { transform: "scale(1.15)" }, { transform: "scale(1)" }],
        { duration: 240, easing: "cubic-bezier(.4,0,.2,1)" },
      );
      const c = $("#libRes .cnt");
      if (c) c.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 300, easing: "cubic-bezier(0,0,.2,1)" });
    };
    const sync = () => {
      const p = new URLSearchParams({ scope });
      if (pillar) p.set("pillar", pillar);
      if (input.value.trim()) p.set("q", input.value.trim());
      if (q.get("sort")) p.set("sort", sort);
      history.replaceState(null, "", "#/library?" + p.toString());
      route.q = p;
    };
    // Feldman #7 + #10: typing repaints the list at once with no entrance
    // stagger; only the URL sync still waits 200ms.
    input.addEventListener("input", () => {
      loadForms();
      paint(true);
      clearTimeout(timer);
      timer = setTimeout(sync, 200);
    });
    $("#libSearch").addEventListener("submit", (e) => {
      e.preventDefault();
      clearTimeout(timer);
      commit();
    });
    const onSort = (s) => {
      rememberSort(surface, s);
      sort = s;
      $("#libSort").outerHTML = sortMenu("libSort", sorts, sort);
      wireSort("libSort", onSort);
      paint();
    };
    wireSort("libSort", onSort);
  }

  // A missing videos folder is said once, calmly, on the Library page; never lesson by lesson.
  function paintBanner() {
    const box = $("#libBanner");
    let hidden = false;
    try {
      hidden = sessionStorage.getItem("archive-v4-banner") === "0";
    } catch (_) {}
    if (!box || hidden || !status || status.videos_exists !== false)
      return box && (box.innerHTML = "");
    box.innerHTML =
      `<div class="banner"${L()}>${kh()}<div><b>${esc(t("nofolder_t"))}</b><p>${esc(t("nofolder_p"))}</p></div>` +
      `<button class="link" type="button" id="bannerHide">${esc(t("hide"))}</button></div>`;
    $("#bannerHide").addEventListener("click", () => {
      try {
        sessionStorage.setItem("archive-v4-banner", "0");
      } catch (_) {}
      box.innerHTML = "";
    });
  }

  /* ---------- Playlist ---------- */
  function renderPlaylist(id, q, opts) {
    const p = plById.get(id);
    if (!p) return go("#/library");
    const items = plItems.get(p.id);
    const firstResume = items.find((v) => canResume(v));
    // Feldman #9 (Hick): one series is read in teaching order, newest, or
    // oldest. Long/short/A-Z sorting inside a single series was the
    // rarely-used tail; the Library lessons surface keeps all five.
    const sorts = ["order", "new", "old"];
    let sort = pickSort("playlist", sorts, q);
    let inSeries = q.get("in") === "1";
    const first = earliest(p);
    $("#v-playlist").innerHTML =
      `<div class="wrap${opts.keepPage ? "" : " intro"}"><div class="pl-band" aria-hidden="true"></div>` +
      `<nav class="crumb"${L()}><a href="#/library">${esc(t("back_lib"))}</a>${icon("i-chev", "arrow fwd")}<span${dLang(p)}>${esc(dTitle(p))}</span></nav>` +
      `<header class="ph"><div class="cover framed scard" id="phCover"><span class="corner a">${kh()}</span><span class="corner b">${kh()}</span><span class="arch" style="view-transition-name:series-hero">${p.cover ? imgTag(p.cover) : `<span class="bkart"><span class="bkart-t">${esc(dTitle(p))}</span><span class="bkart-a">${esc(scholarOfPl(p.id))}</span></span>`}</span></div>` +
      `<div>${kh("ph-kh")}<span class="eyebrow"${L()}>${esc(notSheikh(p.id) ? scholarOfPl(p.id) : t("sheikh_full"))}</span><h1${dLang(p)}>${esc(dTitle(p))}</h1>${arSub(p)}` +
      `<div class="facts"${L()}><span class="pill">${esc(t("p_" + pillarOf(p.id)))}</span>${lvlPill(p.id)}<span class="pill">${esc(lessonsN(items.length))}</span><span class="pill">${esc(t("pl_hours", { h: hours(plDur.get(p.id)) }))}</span></div>` +
      `<div class="acts"${L()}>` +
      (firstResume
        ? `<a class="btn primary" href="${lessonHref(firstResume, p.id, "resume=1")}">${icon("i-resume")}${esc(t("pl_resume"))}</a>` +
          (first
            ? `<a class="btn" href="${lessonHref(first, p.id)}">${esc(t("pl_start"))}</a>`
            : "")
        : first
          ? `<a class="btn primary" href="${lessonHref(first, p.id)}">${icon("i-play")}${esc(t("pl_start"))}</a>`
          : "") +
      shareBtn("series", p.id, "", true) +
      "</div>" +
      `<div class="sbar" style="max-width:360px;margin-top:16px"><i style="--p:${seriesPct(p).toFixed(3)}"></i></div></div></header>` +
      `<div class="lib-bar"><form class="search" role="search" id="plSearch">${icon("i-search")}<input type="search" name="q" dir="auto" value="${esc(q.get("q") || "")}" placeholder="${esc(t("search_ph"))}" aria-label="${esc(t("search_ph"))}"></form>` +
      sortMenu("plSort", sorts, sort) +
      `</div><p class="scope" id="plScope"${L()}></p><div class="grid" id="plGrid"></div></div>`;
    const input = $("#plSearch input");
    const scopeLine = () => {
      $("#plScope").innerHTML =
        `<span>${esc(t(inSeries ? "scope_pl" : "scope_lib"))}</span><button class="link" type="button" id="plScopeBtn">${esc(t(inSeries ? "scope_to_lib" : "scope_to_pl"))}</button>`;
      $("#plScopeBtn").addEventListener("click", () => {
        inSeries = !inSeries;
        scopeLine();
        paint();
        input.focus();
      });
    };
    const paint = (quiet) => {
      const qq = inSeries ? canon(input.value) : "";
      const qTokens = qTokensOf(qq);
      if (qq) loadForms();
      const hit = items.filter((v) => !qq || matchVideo(v, qq, qTokens));
      const list = sort === "order" ? hit : sortVideos(hit, sort);
      const grid = $("#plGrid");
      if (list.length) mountList(grid, list, (v) => lessonCard(v, p.id), 1500, quiet);
      else {
        if (grid._stop) grid._stop();
        grid.innerHTML =
          '<div style="grid-column:1/-1">' +
          emptyBox(
            esc(t("nothing")),
            btnA(`#/playlist/${encodeURIComponent(p.id)}?in=1`, t("clear"), true) +
              btnA("#/library", t("browse")),
            "search",
          ) +
          "</div>";
      }
    };
    searchRepaint = () => paint(true);
    scopeLine();
    paint();
    // Feldman #7 + #10: typing repaints at once, no 200ms wait, no entrance stagger.
    input.addEventListener("input", () => {
      loadForms();
      if (!inSeries) return;
      paint(true);
    });
    $("#plSearch").addEventListener("submit", (e) => {
      e.preventDefault();
      const v = input.value.trim();
      if (inSeries) return paint();
      go("#/library?scope=all" + (v ? "&q=" + encodeURIComponent(v) : ""));
    });
    const onSort = (s) => {
      rememberSort("playlist", s);
      sort = s;
      $("#plSort").outerHTML = sortMenu("plSort", sorts, sort);
      wireSort("plSort", onSort);
      paint();
    };
    wireSort("plSort", onSort);
  }

  /* ---------- Captions and transcripts (fetched on demand, small persisted cache) ---------- */
  const capCache = new Map();
  function subFor(v, lang) {
    const subs = (v.subtitles || []).filter((s) => s && s.lang === lang);
    return subs.find((s) => !/-orig\./.test(s.src || "")) || subs[0] || null;
  }
  function parseVtt(raw) {
    const re =
      /^\s*((?:\d+:)?\d{2}:\d{2}\.\d{3})\s+-->\s+((?:\d+:)?\d{2}:\d{2}\.\d{3})/;
    const sec = (s) => s.split(":").reduce((a, x) => a * 60 + parseFloat(x), 0);
    const lines = String(raw || "")
        .replace(/^﻿/, "")
        .replace(/\r/g, "")
        .split("\n"),
      cues = [];
    for (let i = 0; i < lines.length; i++) {
      const m = lines[i].match(re);
      if (!m) continue;
      const txt = [];
      let j = i + 1;
      while (j < lines.length && lines[j].trim() && !re.test(lines[j]))
        txt.push(lines[j++]);
      const box = document.createElement("textarea");
      box.innerHTML = txt
        .join(" ")
        .replace(/<[^>]*>/g, " ")
        .replace(/\s+/g, " ")
        .trim();
      if (box.value) cues.push({ a: sec(m[1]), b: sec(m[2]), x: box.value });
      i = j - 1;
    }
    return cues;
  }
  async function getCaptions(src) {
    if (capCache.has(src)) return capCache.get(src);
    const r = await fetch(src);
    if (!r.ok) throw new Error(r.status);
    const cues = parseVtt(await r.text());
    capCache.set(src, cues);
    while (capCache.size > 4) capCache.delete(capCache.keys().next().value);
    return cues;
  }
  async function getText(src) {
    const cache = load(K.tx, { order: [], items: {} });
    if (cache.items[src] != null) {
      cache.order = [src].concat(cache.order.filter((x) => x !== src));
      store(K.tx, cache);
      return cache.items[src];
    }
    const r = await fetch(src);
    if (!r.ok) throw new Error(r.status);
    const txt = await r.text();
    if (txt.length < 250000) {
      // keep the persisted cache small: at most 6 texts
      cache.items[src] = txt;
      cache.order = [src].concat(cache.order.filter((x) => x !== src));
      while (cache.order.length > 6) delete cache.items[cache.order.pop()];
      store(K.tx, cache);
    }
    return txt;
  }
  // transcript lines: one per spoken cue, rolling duplicates from auto captions dropped
  function txLines(cues) {
    const out = [];
    for (const c of cues) {
      const prev = out[out.length - 1];
      if (prev && (prev.x === c.x || prev.x.endsWith(c.x))) {
        prev.b = c.b;
        continue;
      }
      out.push({ a: c.a, b: c.b, x: c.x });
    }
    return out;
  }
  function cueAt(cues, now) {
    let lo = 0,
      hi = cues.length - 1,
      best = -1;
    while (lo <= hi) {
      const m = (lo + hi) >> 1;
      if (cues[m].a <= now) {
        best = m;
        lo = m + 1;
      } else hi = m - 1;
    }
    return best;
  }

  /* ---------- Lesson / player ---------- */
  let cur = null; // { v, video, cues, capLang, lastSave, tx }
  // Current playback position, whichever player is active. The hosted
  // YouTube player is the only one that moves when HOSTED is true, so
  // progress was never saved there until this read from the IFrame API.
  function curTime() {
    if (!cur) return 0;
    if (cur.mode === "yt" && cur.yt && cur.yt.player) {
      try {
        return cur.yt.player.getCurrentTime() || 0;
      } catch (_) {
        return 0;
      }
    }
    return (cur.video && cur.video.currentTime) || 0;
  }
  function saveProgress() {
    if (!cur || SY.writersOff()) return;
    const tm = Math.floor(curTime() || 0);
    if (tm > 5) SY.commitProg(cur.v.id, tm, cur.epoch || 0, !!cur.replay);
  }
  function leaveLesson() {
    if (!cur) return;
    saveProgress();
    SY.boundaryFlush();
    stopYtPoll();
    try {
      cur.video.pause();
      cur.video.removeAttribute("src");
      cur.video.load();
    } catch (_) {}
    cur = null;
  }
  function markRecent(id) {
    SY.commitRecent(id);
  }
  function renderLesson(id, q, opts) {
    const v = byId.get(id);
    if (!v) return go("#/library?scope=all");
    const ctx =
      q.get("pl") && v.playlistIds.includes(q.get("pl"))
        ? q.get("pl")
        : v.playlistIds[0];
    const p = ctx ? plById.get(ctx) : null;
    const keep = opts.keepStage && cur && cur.v.id === id;
    if (!keep) {
      // the player frame draws itself once per session, then stays still for the whole lesson
      const drawFrame = !calm() && onceKey("player-frame");
      $("#v-lesson").innerHTML =
        `<div class="wrap ls${opts.keepPage ? "" : " intro"}"><div class="ls-main">` +
        `<div class="pframe${drawFrame ? " drawing" : ""}" id="pframe"><svg class="pf-line" aria-hidden="true"><rect pathLength="100" rx="17"/></svg><span class="corner a">${kh()}</span><span class="corner b">${kh()}</span>` +
        `<div class="stage" dir="ltr"><video id="vid" controls playsinline preload="metadata"></video><iframe id="ytFrame" title="${esc(t("pb_yt"))}" style="display:none" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowfullscreen></iframe><div class="cap" id="cap" hidden></div><div class="buf" id="buf" aria-hidden="true">${kh()}</div>` +
        `<div class="stage-empty" id="stageEmpty" role="alert">${kh("se-kh")}<div class="se-msg" id="stageMsg"></div></div></div></div>` +
        '<div class="notice" id="notice" role="status" hidden></div><div id="lsInfo"></div><div class="panel tx" id="txPanel" hidden></div></div><aside id="lsSide"></aside></div>';
      const video = $("#vid");
      const ytFrame = $("#ytFrame");
      cur = {
        v,
        video,
        ytFrame,
        cues: [],
        capLang: "",
        lastSave: 0,
        lastSaveMono: 0,
        epoch: SY.sessionEpochFor(v.id),
        replay: SY.isReplayStart(v.id),
        writersOff: false,
        tx: null,
        txLang: q.get("tx") || "",
        mode: "local",
        yt: null,
      };
      markRecent(v.id);
      const buf = $("#buf");
      video.addEventListener("waiting", () => buf.classList.add("on"));
      ["playing", "canplay", "pause", "error"].forEach((ev) =>
        video.addEventListener(ev, () => buf.classList.remove("on")),
      );
      // Deliberate-replay boundary: cur.replay/cur.epoch are captured
      // at render, which can precede bucket materialization/pull
      // learning a remote completion (keepStage re-renders preserve
      // cur). Capture them at the actual playback boundary: the
      // play event that starts a playback segment (first play, or
      // resume after pause/ended). A seek inside a playing segment
      // is not a boundary (the automatic resume seek must not
      // upgrade a session), and a completion arriving mid-segment
      // gets no new boundary, so its saves keep the
      // pre-completion epoch and stay fenced.
      const captureReplayBoundary = () => {
        if (!cur || cur.v.id !== v.id) return;
        cur.epoch = SY.sessionEpochFor(cur.v.id);
        cur.replay = SY.isReplayStart(cur.v.id);
      };
      video.addEventListener("play", () => {
        Rec.stop();
        if (!cur.playing) captureReplayBoundary();
        cur.playing = true;
      });
      video.addEventListener("timeupdate", () => {
        paintCap();
        syncTx();
        // Watch-time counter: media seconds actually played; a seek (a big jump) never counts.
        const dt = video.currentTime - (cur.lastT || 0);
        cur.lastT = video.currentTime;
        if (!SY.writersOff() && !video.paused && dt > 0 && dt < 2) SY.watchCredit(dt);
        const now = performance.now();
        if (now - (cur.lastSaveMono || 0) > 4000) {
          cur.lastSaveMono = now;
          cur.lastSave = now;
          saveProgress();
        }
      });
      video.addEventListener("seeked", () => {
        paintCap();
        syncTx(true);
      });
      video.addEventListener("pause", () => {
        cur.playing = false;
        saveProgress();
        SY.boundaryFlush();
      });
      video.addEventListener("ended", () => {
        cur.playing = false;
        setDone(v.id, true);
      });
      video.addEventListener("error", () => {
        // the dead player is never shown: the designed empty state takes the player's place at once
        $("#pframe").classList.add("err");
        probeError(v, p);
      });
      // Reopening a lesson resumes where the visitor left off; the saved
      // position is the resume, not a button to press first.
      const from = canResume(v) ? progOf(v.id) : 0;
      if (from > 5)
        video.addEventListener(
          "loadedmetadata",
          () => {
            if (!video.duration || from < video.duration - 2)
              video.currentTime = from;
          },
          { once: true },
        );
      const ytFirst = HOSTED || v.added;
      if (!ytFirst) video.src = v.media;
      const cc = q.get("cc");
      if (!ytFirst && (cc === "ar" || cc === "en")) setCaptions(cc);
      Rec.stop();
      if (ytFirst) setPlayMode("yt", from);
      else {
        cur.mode = "local";
        const pr = video.play();
        if (pr && pr.catch) pr.catch(() => {});
      }
    }
    const items = p ? plItems.get(p.id) : [];
    const idx = items.findIndex((x) => x.id === v.id);
    const prev = idx > 0 ? items[idx - 1] : null,
      next = idx >= 0 && idx < items.length - 1 ? items[idx + 1] : null;
    const lk = (x) => lessonHref(x, p && p.id);
    const capBtn = (lang) => {
      if (HOSTED) return "";
      const s = subFor(v, lang);
      return s && s.src
        ? `<button class="btn small" type="button" data-cap="${lang}" aria-pressed="${cur.capLang === lang}">${esc(t("cap_" + lang))}</button>`
        : "";
    };
    $("#lsInfo").innerHTML =
      `<h1${dLang(v)}>${esc(dTitle(v))}</h1>${arSub(v)}<div class="ls-meta"${L()}>` +
      (p
        ? `<a class="pill" href="#/playlist/${encodeURIComponent(p.id)}"${dLang(p)}>${esc(dTitle(p))}</a>`
        : `<span class="pill">${esc(t("no_series"))}</span>`) +
      `<span class="pill">${esc(scholarOf(v))}</span><span class="pill ltr">${esc(dur(v.duration))}</span><span class="pill">${esc(t("published", { d: date(v.uploadDate) }))}</span></div>` +
      `<div class="ls-acts"${L()}>${starBtn(v.id, "lg")}${doneBtn(v.id)}` +
      // No manual Resume button: reopening already resumes from the saved
      // position (see `from` above), so a button would only restate it.
      (HOSTED
        ? ""
        : `<button class="btn" type="button" data-mode="yt" aria-pressed="${cur.mode === "yt"}">${esc(t("pb_yt"))}</button>`) +
      (HOSTED
        ? ""
        : `<button class="btn" type="button" data-mode="hosted" aria-pressed="${cur.mode === "hosted"}">${esc(t("pb_hosted"))}</button>`) +
      `<button class="btn" type="button" id="lsFull">⛶ ${esc(t("pb_full"))}</button>` +
      shareBtn("lesson", v.id, p ? p.id : "", true) +
      (HOSTED
        ? `<span class="muted">${esc(t("pb_local_no"))}</span>`
        : `<button class="btn" type="button" data-mode="local" aria-pressed="${cur.mode === "local"}">${esc(t("pb_local"))}</button>`) +
      `<span id="capWrap">${capBtn("ar")}${capBtn("en")}</span>` +
      "</div>" +
      (prev || next
        ? `<div class="nextprev"${L()}>` +
          (prev
            ? `<a class="framed" href="${lk(prev)}">${corners()}${icon("i-chev", "arrow back")}<span class="t"><small>${esc(t("ls_prev"))}</small><span${dLang(prev)}>${esc(dTitle(prev))}</span></span></a>`
            : "") +
          (next
            ? `<a class="framed" href="${lk(next)}">${corners()}<span class="t"><small>${esc(t("ls_next"))}</small><span${dLang(next)}>${esc(dTitle(next))}</span></span>${icon("i-chev", "arrow fwd")}</a>`
            : "") +
          "</div>"
        : "");
    const fullBtn = $("#lsFull");
    if (fullBtn)
      fullBtn.addEventListener("click", () => {
        const el = $("#pframe");
        if (!el) return;
        if (document.fullscreenElement) document.exitFullscreen();
        else if (el.requestFullscreen) el.requestFullscreen();
        else if (el.webkitRequestFullscreen) el.webkitRequestFullscreen();
      });
    // series list: a window around the current lesson keeps very long series light
    const lo = Math.max(0, idx - 20),
      hi = Math.min(items.length, Math.max(idx, 0) + 40);
    $("#lsSide").innerHTML = p
      ? `<div class="panel"><h2${L()}>${esc(t("ls_series"))}</h2><div class="ulist">` +
        items
          .slice(lo, hi)
          .map(
            (x) =>
              `<a href="${lk(x)}"${x.id === v.id ? ' class="cur" aria-current="true"' : ""}>` +
              `<span class="thumb${x.thumbnail ? "" : " noimg"}">${imgTag(x.thumbnail)}</span><span class="tt"${dLang(x)}>${esc(dTitle(x))}</span></a>`,
          )
          .join("") +
        `</div><div style="margin-top:12px"${L()}><a class="btn small" href="#/playlist/${encodeURIComponent(p.id)}">${esc(t("ls_all_series"))}</a></div></div>`
      : "";
    const curRow = $("#lsSide .cur");
    if (curRow) curRow.parentNode.scrollTop = curRow.offsetTop - 80;
    const rb = $("#lsResume");
    if (rb)
      rb.addEventListener("click", () => {
        const at = progOf(v.id);
        if (cur.mode === "yt" && cur.yt && cur.yt.player) {
          try {
            cur.yt.player.seekTo(at, true);
            cur.yt.player.playVideo();
          } catch (_) {}
        } else {
          cur.video.currentTime = at;
          cur.video.play().catch(() => {});
        }
        rb.remove();
      });
    showTranscript(v, keep && cur.tx ? cur.tx.lang : cur.txLang);
  }
  const corners = () =>
    `<span class="corner a">${kh()}</span><span class="corner b">${kh()}</span>`;
  // Manual "mark as watched", for lessons finished elsewhere or closed near the end.
  const doneBtn = (id) =>
    `<button class="btn small watch" type="button" data-done="${esc(id)}" aria-pressed="${!!st.done[id]}"><span class="ck">${CHECK}</span><span>${esc(t(st.done[id] ? "marked_done" : "mark_done"))}</span></button>`;
  function setDone(id, on) {
    SY.commitDone(id, on, cur && cur.v.id === id ? cur.epoch : undefined);
    if (on) SY.boundaryFlush();
    $$('[data-done="' + CSS.escape(id) + '"]').forEach(
      (b) => (b.outerHTML = doneBtn(id)),
    );
    // Feldman #1 (pulse to confirm success): the button swaps its label
    // to "Marked as done" and pulses once, so the success lands as a
    // beat instead of a silent text swap. Calm mode keeps the label only.
    if (on && !calm())
      $$('[data-done="' + CSS.escape(id) + '"]').forEach((b) =>
        b.animate(
          [
            { transform: "scale(1)" },
            { transform: "scale(1.07)" },
            { transform: "scale(1)" },
          ],
          { duration: 300, easing: "cubic-bezier(0,0,.2,1)" },
        ),
      );
    const rb = $("#lsResume");
    if (on && rb) rb.remove();
  }
  function paintCap() {
    const box = $("#cap");
    if (!box || !cur || cur.mode === "yt") return;
    const now = cur.video.currentTime || 0;
    const i = cueAt(cur.cues, now);
    const c = i >= 0 ? cur.cues[i] : null;
    if (cur.capLang && c && now < c.b) {
      box.textContent = c.x;
      box.lang = cur.capLang;
      box.dir = cur.capLang === "ar" ? "rtl" : "ltr";
      box.hidden = false;
    } else box.hidden = true;
  }
  async function setCaptions(lang) {
    if (!cur) return;
    cur.capLang = cur.capLang === lang ? "" : lang;
    cur.cues = [];
    $$("[data-cap]").forEach((b) =>
      b.setAttribute("aria-pressed", String(b.dataset.cap === cur.capLang)),
    );
    paintCap();
    if (!cur.capLang) return;
    const s = subFor(cur.v, lang),
      want = cur.capLang,
      vid = cur.v.id;
    try {
      const cues = await getCaptions(s.src);
      if (cur && cur.v.id === vid && cur.capLang === want) {
        cur.cues = cues;
        paintCap();
      }
    } catch (_) {
      showNotice(`<p${L()}>${esc(t("cap_fail"))}</p>`);
    }
  }
  // The in-page text. Timed captions become tappable lines that follow the lesson; plain text otherwise.
  async function showTranscript(v, want) {
    const box = $("#txPanel");
    if (!box || !cur) return;
    const langs = ["ar", "en"].filter((l) => {
      const s = subFor(v, l);
      return s && (s.src || s.readSrc);
    });
    if (!langs.length) return (box.hidden = true);
    const lang = langs.includes(want)
      ? want
      : langs.includes(st.lang)
        ? st.lang
        : langs[0];
    const s = subFor(v, lang);
    box.hidden = false;
    box.innerHTML =
      `<div class="tx-orn" aria-hidden="true">${kh()}</div><div class="tx-h"${L()}><h2>${esc(t("tx_title"))}</h2>` +
      (langs.length > 1
        ? '<div class="tx-tabs">' +
          langs
            .map(
              (l) =>
                `<button class="btn small" type="button" data-tx="${l}" aria-pressed="${l === lang}">${esc(t("lang_" + l))}</button>`,
            )
            .join("") +
          "</div>"
        : "") +
      `</div><p class="tx-hint" id="txHint"${L()} hidden>${esc(t("tx_hint"))}</p>` +
      `<div class="tx-body" id="txBody" lang="${lang}" dir="${lang === "ar" ? "rtl" : "ltr"}"><span${L()}>${esc(t("tx_loading"))}</span></div>`;
    const vid = v.id;
    cur.tx = { lang, lines: [], idx: -1, quiet: 0 };
    const body = $("#txBody");
    const hush = () => cur && cur.tx && (cur.tx.quiet = Date.now());
    body.addEventListener("wheel", hush, { passive: true });
    body.addEventListener("touchmove", hush, { passive: true });
    body.addEventListener("pointerdown", hush, { passive: true });
    let lines = null;
    if (s.src) {
      try {
        lines = txLines(await getCaptions(s.src));
      } catch (_) {}
    }
    if (!cur || cur.v.id !== vid || cur.tx.lang !== lang) return;
    if (lines && lines.length) {
      cur.tx.lines = lines;
      body.innerHTML = lines
        .map(
          (c, i) =>
            `<button class="tx-line" type="button" data-cue="${i}"><span class="ts">${dur(c.a)}</span>${esc(c.x)}</button>`,
        )
        .join("") + '<i class="tx-bar" aria-hidden="true"></i>';
      $("#txHint").hidden = false;
      syncTx(true);
      return;
    }
    try {
      const txt = await getText(s.readSrc);
      if (cur && cur.v.id === vid && cur.tx.lang === lang && txt && txt.trim()) {
        body.classList.add("plain");
        body.textContent = txt;
        return;
      }
    } catch (_) {}
    // No text file ships with the hosted preview: say so plainly instead
    // of leaving an empty panel or hiding it. The installed app shows its
    // text; on the web version the subtitles in the YouTube player are the
    // read-along. The note follows the transcript language just picked,
    // not the site language. It also follows the caption state too
    // (fix4): it never tells the user to turn on subtitles when this
    // lesson has none, and says plainly when subtitles are already on.
    if (cur && cur.v.id === vid) {
      // fix5: remember that the fallback note is showing, so it can be
      // re-rendered if the caption state settles after the panel opens.
      cur.tx.failLang = lang;
      body.innerHTML = `<p lang="${lang}" dir="${lang === "ar" ? "rtl" : "ltr"}">${esc(tL(lang, cur.capState === "on" ? "tx_fail_cap" : cur.capState === "none" ? "tx_fail_nocap" : "tx_fail"))}</p>`;
    }
  }
  // fix5: the "Text of the lesson" note is rendered once from capState,
  // but the state can settle after the panel opens (detection runs for
  // seconds while the user reads). Re-render ONLY the fallback paragraph
  // when the state changes, so it never contradicts the player; timed
  // lines and plain text are never touched.
  function refreshTxFailNote() {
    if (!cur || !cur.tx || !cur.tx.failLang || cur.tx.lines.length) return;
    const box = $("#txPanel");
    const body = $("#txBody");
    if (!box || box.hidden || !body || body.classList.contains("plain"))
      return;
    const lang = cur.tx.failLang;
    body.innerHTML = `<p lang="${lang}" dir="${lang === "ar" ? "rtl" : "ltr"}">${esc(tL(lang, cur.capState === "on" ? "tx_fail_cap" : cur.capState === "none" ? "tx_fail_nocap" : "tx_fail"))}</p>`;
  }
  function syncTx(force) {
    if (!cur || cur.mode === "yt" || !cur.tx || !cur.tx.lines.length) return;
    const i = cueAt(cur.tx.lines, (cur.video.currentTime || 0) + 0.05);
    if (i === cur.tx.idx && !force) return;
    const body = $("#txBody");
    if (!body) return;
    const old = body.querySelector(".now");
    if (old) old.classList.remove("now");
    cur.tx.idx = i;
    if (i < 0) return;
    const el = body.children[i];
    el.classList.add("now");
    // "The Golden Thread": one gold edge bar glides from line to line (jumps under calm)
    const bar = $(".tx-bar", body);
    bar.style.transform = `translateY(${el.offsetTop}px)`;
    bar.style.height = el.offsetHeight + "px";
    if (!bar.classList.contains("on")) requestAnimationFrame(() => bar.classList.add("on"));
    if (Date.now() - cur.tx.quiet > 5000)
      body.scrollTo({
        top: el.offsetTop - body.clientHeight * 0.35,
        behavior: calm() ? "auto" : "smooth",
      });
  }
  function showError(html) {
    const m = $("#stageMsg");
    if (!m) return;
    $("#pframe").classList.add("err");
    m.innerHTML = html;
  }
  function showNotice(html) {
    const n = $("#notice");
    if (!n) return;
    n.innerHTML = html;
    n.hidden = false;
  }
  // fix5: the notice is tied strictly to capState - shown ONLY when the
  // state is confirmed "none", hidden when on or unknown. There was no
  // hide path at all before: once shown, it stayed for the whole lesson
  // view even if captions then turned on.
  function hideNotice() {
    const n = $("#notice");
    if (!n) return;
    n.hidden = true;
  }
  // On a playback error, ask the server whether the file exists before blaming the format.
  async function probeError(v, p) {
    if (!v.media) {
      showError(
        `<p${L()}><b>${esc(t("err_format"))}</b></p><div class="acts"${L()}><a class="btn small" href="${p ? "#/playlist/" + encodeURIComponent(p.id) : "#/library"}">${esc(t(p ? "back_series" : "back_lib"))}</a></div>`,
      );
      return;
    }
    let code = 0;
    try {
      code = (await fetch(v.media, { method: "HEAD", cache: "no-store" }))
        .status;
    } catch (_) {}
    if (!cur || cur.v.id !== v.id) return;
    if (code === 404) {
      let folder = null;
      try {
        folder = await (await fetch("__status", { cache: "no-store" })).json();
      } catch (_) {}
      let rel = v.media;
      try {
        rel = decodeURIComponent(v.media);
      } catch (_) {}
      showError(
        `<p${L()}><b>${esc(t("err_404"))}</b></p>` +
          `<div class="acts"${L()}><a class="btn small" href="${p ? "#/playlist/" + encodeURIComponent(p.id) : "#/library"}">${esc(t(p ? "back_series" : "back_lib"))}</a></div>` +
          `<details${L()}><summary>${esc(t("err_details"))}</summary><p style="margin-top:8px">${esc(t("err_where"))}</p><code>${esc(rel)}</code>` +
          (folder && folder.videos_exists === false
            ? `<p style="margin-top:8px">${esc(t("err_nofolder"))}</p>`
            : "") +
          "</details>",
      );
      const wrap = $("#lsInfo");
      const b = wrap && wrap.querySelector('[data-mode="local"]');
      if (b) {
        const s = document.createElement("span");
        s.className = "muted";
        s.textContent = t("pb_local_no");
        b.replaceWith(s);
      }
      // Item 3: a confirmed missing file keeps the calm error treatment;
      // YouTube becomes the primary ACTION (its button stays in the action
      // area), never an auto-switch. No auto-opening YouTube on local error.
    } else {
      showError(
        `<p${L()}><b>${esc(t("err_format"))}</b></p><div class="acts"${L()}><a class="btn small" href="${esc(v.media)}" target="_blank" rel="noopener">${esc(t("open_file"))}</a></div>`,
      );
    }
  }

  // Extract the 11-char YouTube ID from a media path (e.g. "[V1nx_qy87FM].mkv").
  function ytIdOf(p) {
    const raw = String(p || "");
    let s = "";
    try {
      s = decodeURIComponent(raw);
    } catch (_) {
      s = raw;
    }
    const m = s.match(/\[([A-Za-z0-9_-]{11})\]/);
    return m ? m[1] : "";
  }

  // Dual playback (items 3+13). Local first when the file exists; YouTube
  // plays inside the same tab. Activating YouTube pauses the local file,
  // saves its position, and stops the recitation.
  // YouTube IFrame API: loaded once, on demand, so the hosted player can
  // report its position. The script URL is allowlisted in the network
  // guard (YOUTUBE_IFRAME_API): it is only ever assigned to a dynamically
  // created <script> element, never fetched or embedded.
  let ytApiPromise = null;
  function loadYtApi() {
    if (window.YT && window.YT.Player) return Promise.resolve();
    if (ytApiPromise) return ytApiPromise;
    // The loader script (iframe_api) only defines YT={loading,loaded} and
    // injects www-widgetapi.js; its onload fires BEFORE YT.Player exists,
    // so resolving on onload made startYtPoll return early and no player
    // (and no progress poll) was ever created on the first lesson of a
    // session: progress only ever saved from the second lesson on, once
    // the cached promise resolved with YT.Player present. Resolve only
    // once YT.Player is really there.
    ytApiPromise = new Promise((resolve) => {
      let done = false;
      const finish = () => {
        if (!done) {
          done = true;
          resolve();
        }
      };
      const waitForPlayer = () => {
        if (window.YT && window.YT.Player) return finish();
        if (window.YT && typeof window.YT.ready === "function") {
          window.YT.ready(() => {
            if (window.YT && window.YT.Player) finish();
            else setTimeout(waitForPlayer, 200);
          });
          return;
        }
        setTimeout(waitForPlayer, 100);
      };
      window.onYouTubeIframeAPIReady = waitForPlayer;
      const s = document.createElement("script");
      s.src = "https://www.youtube.com/iframe_api";
      s.onload = waitForPlayer;
      s.onerror = finish;
      document.head.appendChild(s);
      setTimeout(finish, 10000);
    });
    return ytApiPromise;
  }
  function stopYtPoll() {
    if (!cur || !cur.yt) return;
    if (cur.yt.timer) clearInterval(cur.yt.timer);
    if (cur.yt.capTimer) clearInterval(cur.yt.capTimer);
    try {
      if (cur.yt.player) cur.yt.player.destroy();
    } catch (_) {}
    cur.yt = null;
  }
  function startYtPoll() {
    if (!cur) return;
    const lessonId = cur.v.id;
    if (cur) cur.capState = null; // per lesson: on / none / null (unknown)
    hideNotice(); // fix5: unknown state - no stale notice from any earlier view
    loadYtApi().then(() => {
      if (!cur || cur.v.id !== lessonId || cur.mode !== "yt") return;
      if (!window.YT || !window.YT.Player) return;
      stopYtPoll();
      // A new player has no previous state: a stale PLAYING
      // from an earlier player on this lesson must not
      // suppress the replay-boundary capture at this
      // player's first PLAYING transition.
      cur.ytPrevState = undefined;
      let player = null;
      // Captions on by default. Two paths, because the track list alone
      // is NOT reliable (fix4): on lesson VLKRl6DmzaU the list stayed
      // empty through 35s of real playback even though YouTube lists an
      // Arabic auto-generated track for it, so fix3 concluded "none"
      // and showed the notice wrongly. Path 1 (tracklist): pick the site
      // language first, else the first track. Path 2 (direct): set the
      // track by language code without consulting the list. The
      // documented setOption form, which works even when the list never
      // fills; a language with no track is a harmless no-op. The "no
      // captions" notice fires only when BOTH paths fail: the list stayed
      // empty for 8s of playback AND every candidate language was tried
      // directly twice with no track activating.
      let capDone = false;
      let capTries = 0;
      let capTimer = null;
      let capSawPlay = false;
      let capEmptyReads = 0;
      let capDirectTries = {};
      let capLastDirectTick = 0;
      const capActive = () => {
        try {
          const tr = player.getOption("captions", "track");
          return !!(tr && tr.languageCode);
        } catch (_) {
          return false;
        }
      };
      const stopCapTimer = () => {
        if (capTimer) {
          clearInterval(capTimer);
          capTimer = null;
        }
        if (cur && cur.yt) cur.yt.capTimer = null;
      };
      const pickCaptions = () => {
        if (!cur || cur.v.id !== lessonId || !player || capDone) return;
        try {
          if (player.loadModule) player.loadModule("captions");
          let tracks = [];
          try {
            tracks = player.getOption("captions", "tracklist") || [];
          } catch (_) {}
          if (!tracks.length) {
            capEmptyReads++;
            return;
          }
          capEmptyReads = 0;
          const track =
            tracks.find((tr) => tr.languageCode === st.lang) || tracks[0];
          if (track)
            player.setOption("captions", "track", {
              languageCode: track.languageCode,
            });
        } catch (_) {}
      };
      // fix4: try each candidate language directly, without the list.
      // Only counted once playback has started: the timed-text manifest
      // arrives after playback starts, so pre-playback tries would be
      // spent before a track could activate.
      const capDirectCandidates = () => {
        const langs = [st.lang, st.lang === "ar" ? "en" : "ar"];
        return [...new Set(langs)];
      };
      const tryDirectCaptions = () => {
        if (!cur || cur.v.id !== lessonId || !player || capDone) return;
        for (const lang of capDirectCandidates()) {
          if ((capDirectTries[lang] || 0) >= 2) continue;
          try {
            if (player.loadModule) player.loadModule("captions");
            player.setOption("captions", "track", { languageCode: lang });
          } catch (_) {}
          capDirectTries[lang] = (capDirectTries[lang] || 0) + 1;
          capLastDirectTick = capTries;
          if (capActive()) return;
        }
      };
      const capDirectExhausted = () =>
        capDirectCandidates().every(
          (lang) => (capDirectTries[lang] || 0) >= 2,
        ) && capTries - capLastDirectTick >= 2;
      const capTick = () => {
        if (!cur || cur.v.id !== lessonId || cur.mode !== "yt" || capDone) {
          stopCapTimer();
          return;
        }
        capTries++;
        pickCaptions();
        if (capActive()) {
          capDone = true;
          if (cur) cur.capState = "on";
          hideNotice(); // fix5: captions on - the notice must not show
          refreshTxFailNote();
          stopCapTimer();
          return;
        }
        if (capSawPlay) tryDirectCaptions();
        if (capActive()) {
          capDone = true;
          if (cur) cur.capState = "on";
          hideNotice(); // fix5: captions on - the notice must not show
          refreshTxFailNote();
          stopCapTimer();
          return;
        }
        if (capTries >= 30) {
          stopCapTimer();
          return;
        }
        if (capSawPlay && capEmptyReads >= 8 && capDirectExhausted()) {
          // Playback has run, the list stayed empty, and every language
          // was tried directly twice with nothing activating. That alone
          // does NOT prove "none" (fix5): the track list stays empty and
          // getOption reports no track even while captions render - the
          // embed's cc_load_policy turns them on by itself, which is
          // exactly what happened on VLKRl6DmzaU in real playback (notice
          // shown while Arabic captions were visibly on). The catalog is
          // the ground truth for whether this lesson has captions at all:
          // if it lists subtitle entries, the lesson HAS captions, so
          // never conclude "none" and never show the notice (fix6
          // concludes "on" instead: the embed turns captions on by
          // default, so after 8s of playback they are on). The
          // eight-second floor matters because timed text can take a few
          // seconds to arrive after playback starts; concluding earlier
          // would say "none" for a lesson that does have captions.
          capDone = true;
          stopCapTimer();
          const catalogHasSubs = (cur.v.subtitles || []).some(
            (s) => s && (s.src || s.readSrc || HOSTED),
          );
          // fix6: the catalog says this lesson HAS captions, the embed
          // turns them on by default (cc_load_policy=1), and playback
          // has run 8s with the direct tries made, so captions are on
          // even though getOption never reports a track. Conclude "on"
          // and refresh the note: leaving the state unknown kept the
          // "Text of the lesson" note on the generic wording forever,
          // even while Arabic captions were visibly on the frame.
          if (catalogHasSubs) {
            if (cur) cur.capState = "on";
            refreshTxFailNote();
            return;
          }
          if (cur) cur.capState = "none";
          showNotice(`<p${L()}>${esc(t("cap_fail"))}</p>`);
          refreshTxFailNote();
        }
      };
      const startCapTimer = () => {
        if (capTimer || capDone) return;
        capTimer = setInterval(capTick, 1000);
        if (cur && cur.yt) cur.yt.capTimer = capTimer;
      };
      try {
        player = new YT.Player(cur.ytFrame, {
          events: {
            onReady: () => {
              if (!cur || cur.v.id !== lessonId) return;
              pickCaptions();
              startCapTimer();
            },
            onApiChange: () => {
              if (!cur || cur.v.id !== lessonId) return;
              pickCaptions();
            },
            onStateChange: (e) => {
              if (!cur || cur.v.id !== lessonId) return;
              if (e.data === YT.PlayerState.PLAYING) {
                capSawPlay = true;
                pickCaptions();
                startCapTimer();
                // Capture the replay boundary at the actual
                // PLAYING transition, and only when playback
                // starts a segment (previous segment state
                // unstarted, ended, paused, or cued). BUFFERING
                // is not a segment state: a seek passes
                // PLAYING -> BUFFERING -> PLAYING and must not
                // recapture, while a deliberate resume passes
                // PAUSED -> BUFFERING -> PLAYING and must.
                // ytPrevState therefore tracks the last
                // non-BUFFERING state. The 4s poll must not
                // capture either, or a session that started
                // before a completion arrived would upgrade
                // on the first poll after it.
                const prev = cur.ytPrevState;
                if (prev === undefined || prev === -1 || prev === 0 || prev === 2 || prev === 5) {
                  cur.epoch = SY.sessionEpochFor(cur.v.id);
                  cur.replay = SY.isReplayStart(cur.v.id);
                }
              }
              if (e.data !== YT.PlayerState.BUFFERING) cur.ytPrevState = e.data;
              if (e.data === YT.PlayerState.PAUSED) {
                saveProgress();
                SY.boundaryFlush();
              }
              if (e.data === YT.PlayerState.ENDED) {
                saveProgress();
                setDone(cur.v.id, true);
              }
            },
          },
        });
      } catch (_) {
        return;
      }
      cur.yt = { player, timer: null, capTimer };
      cur.yt.timer = setInterval(() => {
        if (!cur || cur.v.id !== lessonId || cur.mode !== "yt") return;
        try {
          const playing = player.getPlayerState() === YT.PlayerState.PLAYING;
          // The replay boundary is captured in onStateChange
          // at the actual PLAYING transition; this poll only
          // saves progress and must never recapture the
          // epoch (a poll up to 4s late would upgrade a
          // session that started before a completion).
          if (playing) saveProgress();
        } catch (_) {}
      }, 4000);
    });
  }
  function setPlayMode(mode, startAt) {
    if (!cur) return;
    // Already in this mode: re-setting the embed URL only reloads the
    // player and loses the position, so the toggle is a no-op.
    if (cur.mode === mode) return;
    const video = cur.video;
    const frameEl = cur.ytFrame || $("#ytFrame");
    const capWrap = $("#capWrap");
    if (!video || !frameEl) return;
    saveProgress();
    stopYtPoll();
    cur.mode = mode;
    cur.epoch = SY.sessionEpochFor(cur.v.id);
    cur.replay = SY.isReplayStart(cur.v.id);
    if (mode === "yt") {
      video.pause();
      Rec.stop();
      const id = ytIdOf(cur.v.media) || cur.v.id;
      if (!id) {
        showNotice(`<p>${esc(t("pb_yt_no"))}</p>`);
        return;
      }
      $("#pframe").classList.remove("err");
      // Captions on by default in the site language, so read-along works
      // in the player even though the full text is not on the web version.
      const ytQuery =
        "?rel=0&autoplay=1&enablejsapi=1&cc_load_policy=1&cc_lang_pref=" +
        (st.lang === "ar" ? "ar" : "en") +
        "&origin=" +
        encodeURIComponent(location.origin) +
        (startAt > 5 ? "&start=" + Math.floor(startAt) : "");
      frameEl.src =
        "https://www.youtube-nocookie.com/embed/" +
        id +
        ytQuery; // network-guard: youtube-playback
      frameEl.style.display = "block";
      video.style.display = "none";
      if (capWrap) capWrap.style.display = "none";
      startYtPoll();
    } else if (mode === "hosted") {
      video.pause();
      Rec.stop();
      showNotice(`<p>${esc(t("pb_hosted_no"))}</p>`);
      if (capWrap) capWrap.style.display = "none";
    } else {
      frameEl.src = "";
      frameEl.style.display = "none";
      video.style.display = "";
      if (capWrap) capWrap.style.display = "";
      // A mode switch keeps the position: seek the local file to where
      // the YouTube player left off.
      if (startAt > 5) {
        const seek = () => {
          try {
            video.currentTime = startAt;
          } catch (_) {}
        };
        if (video.readyState > 0) seek();
        else video.addEventListener("loadedmetadata", seek, { once: true });
      }
      const pr = video.play();
      if (pr && pr.catch) pr.catch(() => {});
    }
    $$('[data-mode]').forEach((b) =>
      b.setAttribute("aria-pressed", String(b.dataset.mode === mode)),
    );
  }

  /* ---------- Languages & Text dialog (offered only when the lesson has them) ---------- */
  function openLangs(id) {
    const v = byId.get(id);
    if (!v) return;
    const dlg = $("#dlg");
    $("#dlgTitle").textContent = t("langs");
    $("#dlgTitle").setAttribute("lang", st.lang);
    $("#dlgTitle").setAttribute("dir", st.lang === "ar" ? "rtl" : "ltr");
    const rows = ["ar", "en"]
      .map((lang) => {
        const s = subFor(v, lang);
        if (!s || !(s.src || s.readSrc)) return "";
        return (
          `<div class="dlg-row"${L()}><b>${esc(t("lang_" + lang))}</b><div class="btns">` +
          (s.src
            ? `<a class="btn small" href="${lessonHref(v, "", "cc=" + lang)}">${esc(t("dlg_captions"))}</a>`
            : "") +
          `<a class="btn small" href="${lessonHref(v, "", "tx=" + lang)}">${icon("i-text")}${esc(t("dlg_read"))}</a></div></div>`
        );
      })
      .join("");
    $("#dlgBody").innerHTML =
      `<p${dLang(v)} style="font-weight:500">${esc(dTitle(v))}</p>` + rows;
    $$("a", dlg).forEach((a) => a.addEventListener("click", () => dlg.close()));
    if (!dlg.open) dlg.showModal();
  }

  /* ---------- Where to Start ---------- */
  // Where to Start is level-aware (fix3, Nov 26): the tabs used to swap
  // only the starter lesson while the heading and the sections below stayed
  // on beginner. The selected level now filters the whole page: heading,
  // starter questions, path steps and the forty days all follow the tab.
  // A step shows only its series at that level; a day shows only when one
  // of its lessons is at that level. Step numbers stay the original ones,
  // so the question cards still scroll to the right step.
  let startLevel = "beginner";
  const startDayHasLevel = (d, level) =>
    d.lessons.some((v) => {
      const p = seriesOf(v);
      return p && levelOf(p.id) === level;
    });
  function renderStart(_, q, keepLevel) {
    if (!keepLevel) startLevel = "beginner";
    const level = startLevel;
    const stepPl = (s) => s.pl.filter((id) => levelOf(id) === level);
    const stepTime = (s) =>
      stepPl(s).reduce((a, id) => a + (plDur.get(id) || 0), 0);
    const stepCount = (s) =>
      stepPl(s).reduce((a, id) => a + plCount(id), 0);
    const stepHasLevel = (s) =>
      s.pl.some((id) => levelOf(id) === level) ||
      (s.arabic && levelOf(s.arabic) === level);
    const shownSteps = PATH.map((s, i) => ({ s, i })).filter(({ s }) =>
      stepHasLevel(s),
    );
    const fDays = DAYS.filter((d) => startDayHasLevel(d, level));
    const doneDays = fDays.filter((d) => st.days[d.n]).length;
    const nd = nextDay();
    const qs = [
      ["a", 0],
      ["b", 3],
      ["c", 5],
    ].filter(([, si]) => stepHasLevel(PATH[si]));
    $("#v-start").innerHTML =
      '<div class="page">' +
      `<header class="page-h">${kh()}<span class="eyebrow"${L()}>${esc(t("st_kicker"))}</span><h1${L()}>${esc(t(level === "intermediate" ? "st_title_i" : level === "advanced" ? "st_title_a" : "st_title"))}</h1><p${L()}>${esc(t("st_lede"))}</p></header>` +
      firstBlock(level, true) +
      secHead(t("st_q_t"), { promise: t("st_q_p") }) +
      '<div class="cards3">' +
      qs
        .map(([k, si]) => {
          const s = PATH[si],
            f = plById.get(s.pl[0]);
          return (
            `<a class="card" href="#step-${si + 1}" data-step="${si + 1}"><span class="q" aria-hidden="true">${GLYPH[s.k]}</span><h3${L()}>${esc(t("q_" + k + "_t"))}</h3><p${L()}>${esc(t("q_" + k + "_p"))}</p>` +
            `<div class="foot"><span class="pill lvl" style="align-self:flex-start"${L()}>${esc(t("sort_from", { n: nf(si + 1) }))}</span>` +
            `<p${L()}>${esc(t("sort_first"))} <span${dLang(f)}>${esc(dTitle(f))}</span></p><p class="muted"${L()}>${esc(t("sort_time", { h: hours(stepTime(s)) }))}</p></div></a>`
          );
        })
        .join("") +
      "</div>" +
      medal("st-1") +
      secHead(
        shownSteps.length === PATH.length
          ? t("st_path_t")
          : shownSteps.length === 1
            ? t("st_path_1", { n: nf(1) })
            : t("st_path_n", { n: nf(shownSteps.length) }),
        { promise: t("st_path_p") },
      ) +
      '<ol class="steps">' +
      shownSteps.map(({ s, i }) => {
        const done = !!st.path[s.k];
        return (
          `<li class="step${done ? " done" : ""}" id="step-${i + 1}"><span class="num" aria-hidden="true">${kh()}<b>${nf(i + 1)}</b></span><div>` +
          `<h3${L()}>${esc(t("p_" + s.k))}</h3>` +
          `<div class="pills"${L()}>${[...new Set(stepPl(s).map(levelOf))].map((l) => `<span class="pill lvl">${esc(t("lv_" + l))}</span>`).join("")}</div>` +
          `<p${L()}>${esc(t("d_" + s.k))}</p>` +
          `<p${L()} style="margin-top:6px"><b>${esc(t("pre_label"))}</b> ${esc(t("pre_" + (i + 1)))}</p>` +
          `<ul class="sr-list"${L()}>` +
          stepPl(s)
            .map((id) => plById.get(id))
            .map(
              (p) =>
                `<li><a href="#/playlist/${encodeURIComponent(p.id)}"${dLang(p)}>${esc(dTitle(p))}</a><span class="m lv">${esc(t("lv_" + levelOf(p.id)))}</span><span class="m">${esc(lessonsN(plCount(p.id)))} · <span class="ltr">${esc(hours(plDur.get(p.id)))}</span></span></li>`,
            )
            .join("") +
          (s.arabic && levelOf(s.arabic) === level
            ? `<li class="sub"><span class="k">${esc(t("arabic_k"))}</span><span>${esc(t("arabic_v"))} <a href="#/playlist/${encodeURIComponent(s.arabic)}"${dLang(plById.get(s.arabic))}>${esc(dTitle(plById.get(s.arabic)))}</a></span></li>`
            : "") +
          `<li class="tot">${esc(t("step_total", { n: lessonsN(stepCount(s)), h: hours(stepTime(s)) }))}</li></ul></div>` +
          `<label class="tick"${L()}><input type="checkbox" data-tick="${s.k}"${done ? " checked" : ""}><span class="box"><svg viewBox="0 0 24 24"><path d="M5 12.5l4.2 4.2L19 7" pathLength="100"/></svg></span>${esc(t("done_tick"))}</label></li>`
        );
      }).join("") +
      "</ol>" +
      medal("st-2") +
      `<section id="days" class="block">` +
      secHead(t("r_days"), { eyebrow: t("r_days_e"), promise: t("r_days_p") }) +
      `<p class="muted" id="daysProg"${L()}>${esc(t("days_prog", { d: nf(doneDays), t: nf(fDays.length) }))}</p><div class="bar" style="max-width:420px;margin:6px 0 4px"><i id="daysBar" style="--p:${fDays.length ? (doneDays / fDays.length).toFixed(3) : 0}"></i></div>` +
      PILLARS.map((k) => {
        const days = fDays.filter((d) => d.k === k);
        if (!days.length) return "";
        return (
          `<div class="phase"><h3${L()}>${esc(t("p_" + k))}</h3><span class="rule"></span></div><div class="days">` +
          days.map((d) => dayCard(d, nd.n)).join("") +
          "</div>"
        );
      }).join("") +
      `<div class="days-slot">${daysEnd()}</div>` +
      "</section>" +
      '<div class="notes">' +
      ["skip", "rhythm", "stuck"]
        .map(
          (k) =>
            `<div class="note"><h3${L()}>${esc(t("st_" + k + "_t"))}</h3><p${L()}>${esc(t("st_" + k + "_p"))}</p></div>`,
        )
        .join("") +
      "</div></div>";
    $$("[data-tick]").forEach((c) =>
      c.addEventListener("change", () => {
        SY.commitPath(c.dataset.tick, c.checked);
        c.closest(".step").classList.toggle("done", c.checked);
      }),
    );
    $$("[data-step]").forEach((a) =>
      a.addEventListener("click", (e) => {
        e.preventDefault();
        $("#step-" + a.dataset.step).scrollIntoView({
          behavior: calm() ? "auto" : "smooth",
          block: "center",
        });
      }),
    );
    wireFirst();
    drawLines($("#v-start"));
    if (q && q.get("at") === "days")
      requestAnimationFrame(() =>
        $("#days").scrollIntoView({ block: "start" }),
      );
  }
  function onDayTick(c) {
    const n = +c.dataset.day;
    SY.commitDay(n, c.checked);
    const nd = nextDay().n;
    $$(".dcard").forEach((el) =>
      el.classList.toggle("next", el.dataset.k === "d" + nd),
    );
    if ($("#daysProg")) {
      // The progress line counts the days the Start page is showing for
      // its level, not all forty (fix3).
      const fD = DAYS.filter((d) => startDayHasLevel(d, startLevel));
      const doneF = fD.filter((d) => st.days[d.n]).length;
      $("#daysProg").textContent = t("days_prog", {
        d: nf(doneF),
        t: nf(fD.length),
      });
      $("#daysBar").style.setProperty(
        "--p",
        fD.length ? (doneF / fD.length).toFixed(3) : 0,
      );
    }
    $$(".days-slot").forEach((el) => (el.innerHTML = daysEnd()));
  }
  function resetDays() {
    SY.commitResetDays();
    const y = window.scrollY;
    render({ keepScroll: true, keepPage: true });
    window.scrollTo(0, y);
  }

  /* ---------- Saved ---------- */
  function renderSaved() {
    const list = Object.keys(st.fav)
      .map((id) => byId.get(id))
      .filter(Boolean);
    $("#v-saved").innerHTML =
      '<div class="wrap" style="padding:40px 24px 50px">' +
      `<header class="page-h">${kh()}<h1${L()}>${esc(t("sv_title"))}</h1><p${L()}>${esc(t("sv_lede"))}</p></header>` +
      (list.length
        ? '<div class="grid" id="svGrid"></div>'
        : emptyBox(esc(t("sv_empty")), btnA("#/library", t("browse"), true), "saved")) +
      "</div>";
    if (list.length) mountList($("#svGrid"), list, (v) => lessonCard(v));
  }

  /* ---------- Books (item 4): list, detail, native reader ---------- */
  // Book files live on R2 when the build sets an R2 base (see build.py
  // r2-books-base.txt), else in books/ beside the site; Read opens them in
  // the browser either way, and a part whose file is not there shows the
  // installed-app note on the hosted site instead of a dead button.
  const bookById = new Map(BOOKS.map((b) => [b.id, b]));
  // Book grouping (Dec 22, 2026 owner order): multi-part and multi-version
  // works collapse into one group card in the Books list. BOOK_GROUPS is
  // derived offline from the catalog's own work identity (identified_work /
  // part / language in the latest-wins mapping, cross-checked against the
  // Dec 4 dedupe clusters): the key is the real work, members are ordered
  // by part, then language edition (bilingual, Arabic, English). Language
  // editions and format versions of the same work+part are members of the
  // one group, never separate groups. Entries absent from BOOK_GROUPS are
  // single works and keep their normal card. Grouping is display-only:
  // every book keeps its own id, detail page, progress and admin state.
const BOOK_GROUPS = {"g2":{"a":"إضاءات من سورة الفاتحة","e":"Illuminations from Surah al-Fatiha (Dinner Reflections)","m":["b02","b37"]},"g5":{"a":"خطب الأخلاق","e":"Friday Sermons on Manners","m":["b162","b05","b163"]},"g6":{"a":"خطب الأسرة والتربية","e":"Friday Sermons on Family and Upbringing","m":["b72","b06","b165"]},"g7":{"a":"خطب الأنبياء","e":"Friday Sermons on the Prophets","m":["b100","b07","b166"]},"g8":{"a":"خطب أول العام","e":"Friday Sermons on the Beginning of the Year","m":["b156","b08","b157"]},"g10":{"a":"خطب تزكية النفوس","e":"Friday Sermons on Purification of the Soul","m":["b96","b10","b164"]},"g11":{"a":"خطب الحج","e":"Friday Sermons on Hajj","m":["b170","b11","b171"]},"g12":{"a":"خطب الحديث القدسي","e":"Sermons on the Qudsi Hadith: O My Servants, I Have Forbidden Injustice for Myself","m":["b93","b12","b186"]},"g13":{"a":"خطب الدعوة والإصلاح","e":"Friday Sermons on Da'wa and Reform","m":["b103","b13","b181"]},"g14":{"a":"خطب رجب","e":"Friday Sermons on Rajab","m":["b172","b14","b173"]},"g15":{"a":"خطب رمضان","e":"Friday Sermons on Ramadan","m":["b176","b15","b177"]},"g16":{"a":"خطب سبعة يظلهم الله","e":"Friday Sermons on the Seven Shaded by Allah","m":["b184","b16","b185"]},"g17":{"a":"خطب السيرة النبوية","e":"Friday Sermons on the Prophet's Biography","m":["b98","b17","b167"]},"g18":{"a":"خطب شعبان","e":"Friday Sermons on Sha'ban","m":["b174","b18","b175"]},"g19":{"a":"خطب الصحابة","e":"Friday Sermons on the Companions","m":["b101","b19","b168"]},"g20":{"a":"خطب العبادات","e":"Friday Sermons on Worship","m":["b160","b20","b161"]},"g21":{"a":"خطب قضايا الأمة","e":"Friday Sermons on Issues of the Ummah","m":["b102","b21","b182"]},"g22":{"a":"خطب المجتمع والمسلم في الغرب","e":"Friday Sermons on Society and the Muslim in the West","m":["b97","b22","b183"]},"g23":{"a":"خطب الموت والآخرة","e":"Friday Sermons on Death and the Hereafter","m":["b179","b23","b180"]},"g24":{"a":"خطب الهجرة","e":"Friday Sermons on the Hijra","m":["b99","b24","b169"]},"g25":{"a":"دروس أصول الفقه للمبتدئين","e":"Lessons in Usul al-Fiqh for Beginners","m":["b87","b25"]},"g26":{"a":"دروس مؤتمر MAS LA","e":"Lessons of the MAS LA Convention","m":["b89","b26","b178"]},"g27":{"a":"دروس من كتاب الفضيلة","e":"Lessons from the Book Al-Fadila","m":["b88","b27","b143"]},"g28":{"a":"فقه الزواج الميسر","e":"The Facilitated Fiqh of Marriage","m":["b28","b85","b86"]},"g30":{"a":"قصة موسى عليه السلام","e":"The Story of Moses","m":["b90","b30"]},"g33":{"a":"وقفات من السيرة النبوية","e":"Educational Reflections on the Seerah","m":["b33","b35","b73","b92"]},"g39":{"a":"شهر رمضان 2024","e":"Ramadan 2024","m":["b58","b39","b40"]},"g41":{"a":"القدوة الطيبة","e":"The Good Example","m":["b59","b41","b42"]},"g43":{"a":"المبشرون بالجنة من غير العشرة","e":"Those Given Glad Tidings of Paradise Besides the Ten","m":["b60","b43","b44"]},"g45":{"a":"من أخلاق النصر في جيل الصحابة","e":"The Ethics of Victory in the Generation of the Companions","m":["b63","b45","b46"]},"g47":{"a":"شرح شمائل المصطفى","e":"Explanation of the Prophet's Characteristics","m":["b57","b47","b48","b61","b49","b50"]},"g51":{"a":"خواطر التراويح 2025","e":"Taraweeh Reflections 2025","m":["b64","b51","b52"]},"g53":{"a":"الرسول يتحدث عن نفسه","e":"The Messenger Speaks About Himself","m":["b62","b53","b54"]},"g55":{"a":"رمضان كما عاشه رسول الله محمد","e":"Ramadan as the Messenger of Allah Lived It","m":["b65","b55","b56"]},"g69":{"a":"قصص الأنبياء","e":"Stories of the Prophets","m":["b69","b70","b29"]},"g95":{"a":"الخيانة الزوجية وسبل التعامل معها","e":"Marital Betrayal and Ways of Dealing with It","m":["b95","b200"]},"g106":{"a":"العزم والتوكل","e":"Resolve and Reliance","m":["b106","b107","b108"]},"g109":{"a":"قيادة تلهم... وفرق تنجز","e":"Leadership That Inspires... and Teams That Achieve","m":["b110","b109"]},"g111":{"a":"القيادة الملهمة والعمل الجماعي الناجح","e":"Inspiring Leadership, Successful Teamwork","m":["b111","b112"]},"g113":{"a":"التجويد: دروس في علم التجويد","e":"Tajwid","m":["b113","b114","b115","b116","b117","b118"]},"g119":{"a":"برنامج تيسير حفظ القرآن الكريم مع التجويد والمعاني","e":"Programme for Facilitating the Memorization of the Noble Qur'an","m":["b119","b120","b121","b122","b123","b124"]},"g125":{"a":"إعراب بعض سور القرآن الكريم","e":"I'rab - Grammatical Analysis of Some Surahs of the Noble Qur'an","m":["b125","b126","b127"]},"g128":{"a":"أسماء الله الحسنى","e":"The Names of Allah","m":["b128","b129","b130","b131","b132","b133"]},"g134":{"a":"الدعاء","e":"Du'a - Supplication","m":["b134","b135","b136"]},"g137":{"a":"معالم السنة النبوية الشريفة","e":"Landmarks of the Noble Prophetic Sunna","m":["b137","b138","b139"]},"g140":{"a":"شرح المنظومة البيقونية","e":"Commentary on al-Bayquniyya","m":["b140","b141","b142"]},"g144":{"a":"كيف عاملهم رسول الله ﷺ في البيت النبوي","e":"How the Prophet Treated Them","m":["b144","b145","b146","b147","b148","b149"]},"g150":{"a":"شرح كتاب موسوعة الفقه الإسلامي","e":"Commentary on Mawsu'at al-Fiqh al-Islami","m":["b150","b151","b152","b153","b154","b155"]},"g158":{"a":"خطب الإيمان والتوحيد والقدر","e":"Friday Sermons on Faith","m":["b158","b09","b159"]},"g187":{"a":"خطب الجمعة","e":"Friday Sermons","m":["b187","b188","b189"]},"g190":{"a":"القرآن هدى للناس","e":"The Quran: Guidance for Humanity","m":["b190","b191","b192"]},"g193":{"a":"رمضان 2022 1443هـ","e":"Ramadan 2022 1443H","m":["b193","b194","b195","b196","b197","b198"]},"g199":{"a":"خطب إضاءات من سورة الكهف","e":"Friday Sermons: Illuminations from Surah al-Kahf","m":["b199","b373"]},"g201":{"a":"صفة الصفوة للإمام ابن الجوزي (تحقيق وشرح)","e":"Sifat al-Safwa by Imam Ibn al-Jawzi","m":["b201","b202","b204","b203"]},"g205":{"a":"وقفات تربوية مع القرآن الكريم","e":"Educational Reflections with the Holy Qur'an","m":["b205","b206","b207","b208","b209","b210","b211","b212","b213","b214","b215","b216","b217","b218","b219","b220","b221","b222","b223","b224","b225","b226","b227","b228","b229","b230","b231","b232","b233","b234","b235","b236","b237","b238","b239","b240","b241","b242","b243","b244","b245","b246","b247","b248","b249","b250","b251","b252","b253","b254","b255","b256","b257","b258","b259","b260","b261","b262","b263","b264","b265","b266","b267","b268","b269","b270","b271","b272","b273","b274","b275","b276","b277","b278","b279","b280","b281","b282","b283","b284","b285","b286","b287","b288","b289","b290","b291"]},"g292":{"a":"وقفات تربوية مع جزء عم والفاتحة","e":"Educational Reflections on Juz' 'Amma and al-Fatiha","m":["b292","b293","b294","b295","b296","b297","b298","b299","b300","b301","b302","b303","b304","b305","b306","b307","b308","b309","b310","b311","b312","b313","b314","b315","b316","b317","b318","b319","b320","b321"]},"g322":{"a":"تفسير القرآن الكريم","e":"Tafsir of the Holy Qur'an","m":["b322","b323","b324","b325","b326","b327","b328","b329","b330","b331","b332","b333","b334","b335","b336","b337","b764","b765","b766","b767","b810","b768","b769","b770","b771","b772","b773","b774","b775","b811","b812","b813","b814","b815","b816","b817","b818","b819","b820","b821","b822","b823","b824","b826","b827"]},"g338":{"a":"إحياء علوم الدين للإمام أبي حامد محمد بن محمد الغزالي الطوسي (تحقيق وشرح)","e":"Ihya' 'Ulum al-Din by Imam Abu Hamid Muhammad ibn Muhammad al-Ghazali al-Tusi","m":["b338","b339","b378","b379","b340","b341","b342","b343","b344","b345","b346","b380","b381","b382","b383","b384","b385","b386","b347","b348","b349","b350","b351","b352","b353","b354","b355"]},"g356":{"a":"خلفاء الرسول لخالد محمد خالد (شرح)","e":"Khulafa' al-Rasul by Khaled Muhammad Khaled","m":["b356","b357","b358","b359","b360","b361","b362","b363","b364","b365"]},"g366":{"a":"رجال حول الرسول لخالد محمد خالد (شرح)","e":"Rijal Hawl al-Rasul by Khaled Muhammad Khaled","m":["b366","b395","b396","b397","b398","b399"]},"g367":{"a":"زاد المعاد في هدي خير العباد لابن قيم الجوزية (شرح)","e":"Zad al-Ma'ad fi Hady Khayr al-'Ibad by Ibn Qayyim al-Jawziyya","m":["b416","b417","b418","b419","b367","b368","b369","b370","b420","b421"]},"g371":{"a":"وقفات تربوية مع سورة الفاتحة","e":"Educational Reflections with Surah al-Fatiha","m":["b371","b372"]},"g374":{"a":"خطبة الجمعة: رجب والاستعداد لرمضان: شهر الزرع","e":"Friday Khutba: Rajab and Preparing for Ramadan: The Month of Planting","m":["b374","b375"]},"g376":{"a":"الأتقياء الأخفياء في زمن الشهرة","e":"The Hidden Righteous in the Age of Fame","m":["b376","b377"]},"g387":{"a":"الموافقات للإمام الشاطبي (شرح)","e":"Al-Muwafaqat by Imam al-Shatibi","m":["b387","b388","b389","b390","b391","b392","b393","b394"]},"g400":{"a":"موسوعة حياة الصحابيات لمحمد سعيد مبيض (شرح)","e":"Encyclopedia of the Lives of the Female Companions by Muhammad Sa'id Mubayyid","m":["b400","b401","b402","b403","b404","b405"]},"g406":{"a":"صور من حياة الصحابة للدكتور عبد الرحمن رأفت الباشا (شرح)","e":"Suwar min Hayat al-Sahaba: Pictures from the Lives of the Companions by Dr. Abd al-Rahman Ra'fat al-Basha","m":["b406","b407","b408","b409","b410","b411","b412","b413","b414","b415"]},"g71":{"a":"الفرقة بين الزوجين","e":"Separation Between Spouses","m":["b71","b74","b75","b76","b77","b78","b79","b80","b81","b82","b83","b84","b01"]},"g422":{"a":"شرح ألفية ابن مالك","e":"Sharh of Ibn Malik's Alfiyya","m":["b422","b423","b424","b425","b426","b427","b428","b429","b430","b431","b432","b433","b434","b435","b436","b437","b438","b439","b440","b441","b546","b442","b443","b444","b445","b446","b447","b448","b449","b450","b451","b452","b453","b454","b455","b456","b457","b458","b459","b460","b461","b462","b463","b464","b465","b466","b467","b468","b469","b470","b471","b472","b473","b474","b475","b476","b477","b478","b479","b480","b481","b482","b483","b484","b547","b548","b549","b550","b485","b486","b487","b488","b489","b490","b491","b492"]},"g493":{"a":"شرح الموطأ","e":"Sharh al-Muwatta'","m":["b493","b494","b495","b496","b497","b498","b499","b500","b501","b502","b503","b504","b505","b506","b507","b508","b509","b510","b511","b512","b513","b514","b515","b516","b517","b518","b519","b520","b521","b522","b523","b524"]},"g525":{"a":"شرح تحفة الأطفال","e":"Sharh of Tuhfat al-Atfal","m":["b525","b526","b527","b528"]},"g530":{"a":"منهج تربوي لتعليم الإسلام - المرحلة الأولى: التمهيدية - كتاب الدروس للمعلم، السنة الأولى","e":"A Formative Curriculum for Teaching Islam - Stage One: The Preparatory Stage - Teacher Lesson Book, Year One","m":["b530","b579"]},"g531":{"a":"منهج تربوي لتعليم الإسلام - المرحلة الثانية: الابتدائية - كتاب الدروس للمعلم، السنة الخامسة","e":"A Formative Curriculum for Teaching Islam - Stage Two: The Elementary Stage - Teacher Lesson Book, Year Five","m":["b531","b532"]},"g538":{"a":"منهج تربوي لتعليم الإسلام - المرحلة الثانية: الابتدائية - دليل الوالدين","e":"A Formative Curriculum for Teaching Islam - Stage Two: The Elementary Stage - Parents' Guide","m":["b538","b539"]},"g540":{"a":"منهج تربوي لتعليم الإسلام - المرحلة الثانية: الابتدائية - كتاب الحلقة","e":"A Formative Curriculum for Teaching Islam - Stage Two: The Elementary Stage - The Halaqa Book","m":["b540","b541"]},"g542":{"a":"صحبة النور… وحرية القلوب","e":"The Company of Light… and the Freedom of Hearts","m":["b542","b543"]},"g544":{"a":"حمزة بن عبد المطلب… أسد الله وسيد الشهداء","e":"Hamza ibn 'Abd al-Muttalib… The Lion of Allah and the Master of the Martyrs","m":["b544","b545"]},"g554":{"a":"منهج تربوي لتعليم الإسلام - المرحلة المبكرة - كتاب الحلقة","e":"A Formative Curriculum for Teaching Islam - The Early Stage - The Halaqa Book","m":["b554","b555"]},"g556":{"a":"منهج تربوي لتعليم الإسلام - المرحلة الأولى: التمهيدية - كتاب الحلقة","e":"A Formative Curriculum for Teaching Islam - Stage One: The Preparatory Stage - The Halaqa Book","m":["b556","b557"]},"g558":{"a":"منهج تربوي لتعليم الإسلام - المرحلة الثالثة: المتوسطة - كتاب الحلقة","e":"A Formative Curriculum for Teaching Islam - Stage Three: The Middle Stage - The Halaqa Book","m":["b558","b559"]},"g560":{"a":"منهج تربوي لتعليم الإسلام - المرحلة الرابعة: الثانوية - كتاب الحلقة","e":"A Formative Curriculum for Teaching Islam - Stage Four: The Secondary Stage - The Halaqa Book","m":["b560","b561"]},"g562":{"a":"منهج تربوي لتعليم الإسلام - المرحلة المبكرة - دليل الوالدين","e":"A Formative Curriculum for Teaching Islam - The Early Stage - Parents' Guide","m":["b562","b563"]},"g564":{"a":"منهج تربوي لتعليم الإسلام - المرحلة الأولى: التمهيدية - دليل الوالدين","e":"A Formative Curriculum for Teaching Islam - Stage One: The Preparatory Stage - Parents' Guide","m":["b564","b565"]},"g566":{"a":"منهج تربوي لتعليم الإسلام - المرحلة الثالثة: المتوسطة - دليل الوالدين والأسرة","e":"A Formative Curriculum for Teaching Islam - Stage Three: The Middle Stage - Parents' and Family Guide","m":["b566","b567"]},"g568":{"a":"منهج تربوي لتعليم الإسلام - المرحلة الرابعة: الثانوية - دليل الوالدين والأسرة","e":"A Formative Curriculum for Teaching Islam - Stage Four: The Secondary Stage - Parents' and Family Guide","m":["b568","b569"]},"g577":{"a":"منهج تربوي لتعليم الإسلام - المرحلة المبكرة - كتاب الدروس للمعلم، السنة الأولى","e":"A Formative Curriculum for Teaching Islam - The Early Stage - Teacher Lesson Book, Year One","m":["b577","b578"]},"g580":{"a":"منهج تربوي لتعليم الإسلام - المرحلة الثانية: الابتدائية - كتاب الدروس للمعلم، السنة الأولى","e":"A Formative Curriculum for Teaching Islam - Stage Two: The Elementary Stage - Teacher Lesson Book, Year One","m":["b580","b581"]},"g582":{"a":"منهج تربوي لتعليم الإسلام - المرحلة الثالثة: المتوسطة - كتاب الدروس للمعلم، السنة الأولى","e":"A Formative Curriculum for Teaching Islam - Stage Three: The Middle Stage - Teacher Lesson Book, Year One","m":["b582","b583"]},"g584":{"a":"منهج تربوي لتعليم الإسلام - المرحلة الرابعة: الثانوية - كتاب الدروس للمعلم، السنة الأولى","e":"A Formative Curriculum for Teaching Islam - Stage Four: The Secondary Stage - Teacher Lesson Book, Year One","m":["b584","b585"]},"g586":{"a":"منهج تربوي لتعليم الإسلام - المرحلة المبكرة - كتاب الدروس للمعلم، السنة الثانية","e":"A Formative Curriculum for Teaching Islam - The Early Stage - Teacher Lesson Book, Year Two","m":["b586","b587"]},"g588":{"a":"منهج تربوي لتعليم الإسلام - المرحلة الأولى: التمهيدية - كتاب الدروس للمعلم، السنة الثانية","e":"A Formative Curriculum for Teaching Islam - Stage One: The Preparatory Stage - Teacher Lesson Book, Year Two","m":["b588","b589"]},"g590":{"a":"منهج تربوي لتعليم الإسلام - المرحلة الثانية: الابتدائية - كتاب الدروس للمعلم، السنة الثانية","e":"A Formative Curriculum for Teaching Islam - Stage Two: The Elementary Stage - Teacher Lesson Book, Year Two","m":["b590","b591"]},"g592":{"a":"منهج تربوي لتعليم الإسلام - المرحلة الثالثة: المتوسطة - كتاب الدروس للمعلم، السنة الثانية","e":"A Formative Curriculum for Teaching Islam - Stage Three: The Middle Stage - Teacher Lesson Book, Year Two","m":["b592","b593"]},"g594":{"a":"منهج تربوي لتعليم الإسلام - المرحلة الرابعة: الثانوية - كتاب الدروس للمعلم، السنة الثانية","e":"A Formative Curriculum for Teaching Islam - Stage Four: The Secondary Stage - Teacher Lesson Book, Year Two","m":["b594","b595"]},"g596":{"a":"منهج تربوي لتعليم الإسلام - المرحلة الثانية: الابتدائية - كتاب الدروس للمعلم، السنة الثالثة","e":"A Formative Curriculum for Teaching Islam - Stage Two: The Elementary Stage - Teacher Lesson Book, Year Three","m":["b596","b597"]},"g598":{"a":"منهج تربوي لتعليم الإسلام - المرحلة الثالثة: المتوسطة - كتاب الدروس للمعلم، السنة الثالثة","e":"A Formative Curriculum for Teaching Islam - Stage Three: The Middle Stage - Teacher Lesson Book, Year Three","m":["b598","b599"]},"g600":{"a":"منهج تربوي لتعليم الإسلام - المرحلة الرابعة: الثانوية - كتاب الدروس للمعلم، السنة الثالثة","e":"A Formative Curriculum for Teaching Islam - Stage Four: The Secondary Stage - Teacher Lesson Book, Year Three","m":["b600","b601"]},"g602":{"a":"منهج تربوي لتعليم الإسلام - المرحلة الثانية: الابتدائية - كتاب الدروس للمعلم، السنة الرابعة","e":"A Formative Curriculum for Teaching Islam - Stage Two: The Elementary Stage - Teacher Lesson Book, Year Four","m":["b602","b603"]},"g604":{"a":"منهج تربوي لتعليم الإسلام - المرحلة الرابعة: الثانوية - كتاب الدروس للمعلم، السنة الرابعة","e":"A Formative Curriculum for Teaching Islam - Stage Four: The Secondary Stage - Teacher Lesson Book, Year Four","m":["b604","b605"]},"g606":{"a":"أباطيل وأسمار","e":"Abatil wa Asmar","m":["b606","b607","b608","b609"]},"g610":{"a":"الفرقان بين الحق والباطل","e":"Al-Furqan bayna al-Haqq wa-l-Batil","m":["b610","b611"]},"g612":{"a":"مختصر فتاوى شيخ الإسلام ابن تيمية","e":"An Abridgement of the Fatwas of Shaykh al-Islam Ibn Taymiyya","m":["b612","b613","b614","b615","b616","b617","b618","b619","b620","b621","b622","b623","b624","b625","b626","b627","b628","b629","b630","b631","b632","b633"]},"g634":{"a":"شرح العمدة","e":"Sharh al-'Umda","m":["b634","b635","b636","b637","b638","b639","b640","b641","b642","b643","b644"]},"g645":{"a":"الرد على المنطقيين","e":"Ar-Radd ala al-Mantiqiyyin","m":["b825","b645","b646","b647"]},"g648":{"a":"بغية المرتاد","e":"Bughyat al-Murtad","m":["b648","b649","b650","b651"]},"g652":{"a":"التسعينية","e":"At-Tis'iniyya","m":["b652","b653","b654","b655","b656","b657"]},"g658":{"a":"الصفدية","e":"As-Safadiyya","m":["b658","b659","b660","b661"]},"g662":{"a":"الرد على البكري","e":"Ar-Radd ala al-Bakri","m":["b662","b663"]},"g664":{"a":"الإيمان الأوسط","e":"Al-Iman al-Awsat","m":["b664","b665"]},"g666":{"a":"شرح حديث النزول","e":"Sharh Hadith an-Nuzul","m":["b666","b667"]},"g668":{"a":"مقدمة في أصول التفسير","e":"Muqaddima fi Usul at-Tafsir","m":["b668","b669"]},"g670":{"a":"الرد على الأخنائي","e":"Ar-Radd ala al-Akhna'i","m":["b670","b671"]},"g672":{"a":"القواعد النورانية الفقهية","e":"Al-Qawa'id an-Nuraniyya al-Fiqhiyya","m":["b672","b673","b674","b675"]},"g676":{"a":"المسائل الماردينية","e":"Al-Masa'il al-Maridiniyya","m":["b676","b677"]},"g679":{"a":"الوصية الكبرى","e":"Al-Wasiyya al-Kubra","m":["b679","b680"]},"g681":{"a":"الوصية الصغرى","e":"Al-Wasiyya as-Sughra","m":["b681","b682"]},"g683":{"a":"بيان تلبيس الجهمية","e":"Bayan Talbis al-Jahmiyya","m":["b790","b791","b792","b793","b794","b683","b795","b796","b797","b798","b799","b800","b801","b802","b803","b804"]},"g684":{"a":"منهاج السنة النبوية","e":"Minhaj as-Sunna an-Nabawiyya","m":["b684","b685","b686","b687","b784","b688","b689","b690","b691","b692","b693","b694","b695","b785","b786","b787"]},"g696":{"a":"الجواب الصحيح","e":"Al-Jawab as-Sahih","m":["b788","b789","b696","b697","b698","b699","b700","b701","b702","b703","b704"]},"g705":{"a":"درء تعارض العقل والنقل","e":"Dar' Ta'arud al-'Aql wa-n-Naql","m":["b705","b706","b707","b708","b709","b710","b711","b712","b713","b714","b715","b716","b717","b718","b719","b720","b721","b722","b723","b724"]},"g725":{"a":"القيامة الصغرى","e":"Al-Qiyama as-Sughra","m":["b806","b725"]},"g726":{"a":"القيامة الكبرى","e":"Al-Qiyama al-Kubra","m":["b726","b727"]},"g728":{"a":"الجنة والنار","e":"Al-Janna wa-n-Nar","m":["b728","b729"]},"g730":{"a":"القضاء والقدر","e":"Al-Qada' wa-l-Qadar","m":["b730","b731"]},"g732":{"a":"الرسل والرسالات","e":"Ar-Rusul wa-r-Risalat","m":["b732","b805"]},"g733":{"a":"العقيدة الواسطية","e":"Al-'Aqida al-Wasitiyya","m":["b733","b734"]},"g735":{"a":"العقيدة الطحاوية","e":"Al-Aqida al-Tahawiyya","m":["b735","b736"]},"g737":{"a":"العقيدة الحموية الكبرى","e":"Al-'Aqida al-Hamawiyya al-Kubra","m":["b737","b738"]},"g739":{"a":"شرح العقيدة الأصفهانية","e":"Sharh al-Aqida al-Asfahaniyya","m":["b739","b740"]},"g741":{"a":"التحفة العراقية","e":"Al-Tuhfa al-Iraqiyya","m":["b741","b742"]},"g743":{"a":"أمراض القلوب وشفاؤها","e":"Amrad al-Qulub wa-Shifa'uha","m":["b743","b744"]},"g745":{"a":"الحسنة والسيئة","e":"Al-Hasana wa-s-Sayyi'a","m":["b745","b746"]},"g747":{"a":"قاعدة جليلة في التوسل والوسيلة","e":"Qa'ida Jalila fi at-Tawassul wa-l-Wasila","m":["b747","b748"]},"g749":{"a":"قاعدة في المحبة","e":"Qa'ida fi al-Mahabba","m":["b749","b750"]},"g751":{"a":"العبودية","e":"Al-'Ubudiyya","m":["b751","b752"]},"g753":{"a":"الفرقان بين أولياء الرحمن وأولياء الشيطان","e":"Al-Furqan Between the Allies of the Most Merciful and the Allies of Satan","m":["b753","b754"]},"g755":{"a":"الاستقامة","e":"Al-Istiqama","m":["b755","b756","b757","b758"]},"g759":{"a":"الصارم المسلول على شاتم الرسول","e":"As-Sarim al-Maslul 'ala Shatim ar-Rasul","m":["b759","b807","b808","b809"]},"g760":{"a":"اقتضاء الصراط المستقيم","e":"Iqtida' al-Sirat al-Mustaqim","m":["b760","b761","b762","b763"]},"g776":{"a":"السيرة النبوية لابن هشام","e":"Al-Sirah al-Nabawiyyah by Ibn Hisham","m":["b776","b777","b778","b779","b780","b781","b782","b783"]}};
const BOOK_GROUP_OF = {};
Object.entries(BOOK_GROUPS).forEach(([g, x]) => x.m.forEach((id) => { BOOK_GROUP_OF[id] = g; }));
  const groupMembers = (g) => BOOK_GROUPS[g].m.map((id) => bookById.get(id)).filter(Boolean);
  const groupRep = (g) => {
    const x = BOOK_GROUPS[g];
    const first = groupMembers(g)[0];
    return { ...first, ar: x.a || first.ar, en: x.e, lang: "ar-en" };
  };
  const groupTitle = (g) => bookTitle(groupRep(g));
  const groupPages = (g) => groupMembers(g).reduce((s, b) => s + (b.pages || 0), 0);
  function bookGroupCard(g) {
    const members = groupMembers(g);
    const rep = groupRep(g);
    const href = "#/books?g=" + g;
    return (
      `<article class="scard bk-card bk-group" data-k="${g}">` +
      `<a class="arch" href="${href}" tabindex="-1" aria-hidden="true">${rep.cover ? imgTag(rep.cover) : bookCoverArt(rep)}</a>` +
      `<div class="sbody"><span class="eyebrow"${L()}>${esc(count("page", groupPages(g)))} · ${esc(count("book", members.length))}</span>` +
      `<a class="stitle" href="${href}">${groupTitle(g)}</a>` +
      `<div class="lmeta"${L()}><span>${esc(bookAuthor(rep))}</span>${bookCatPill(rep)}</div>` +
      `<div class="lacts"${L()}><a class="btn" href="${href}">${esc(t("bk_open_group"))}</a></div>` +
      "</div></article>"
    );
  }
  function renderBookGroup(g) {
    const members = groupMembers(g);
    const rep = groupRep(g);
    $("#v-books").innerHTML =
      '<div class="wrap" style="padding:40px 24px 50px">' +
      `<p${L()}><a class="btn small" href="#/books">${esc(t("bk_back"))}</a></p>` +
      `<header class="page-h bk-h"><h1>${groupTitle(g)}</h1>` +
      bookArSub(rep) +
      `<p${L()}>${esc(bookAuthor(rep))}</p>` +
      `<div class="facts"${L()}>${bookCatPill(rep)}<span class="pill">${esc(count("book", members.length))}</span><span class="pill">${esc(count("page", groupPages(g)))}</span></div></header>` +
      medal("bkg-" + g) +
      '<div class="grid" id="bkGrid"></div></div>';
    drawLines($("#v-books"));
    mountList($("#bkGrid"), members, bookCard, 1500);
  }
  // Book subjects (Dec 4, 2026 taxonomy): BOOK_CATS is emitted by build.py
  // from book-categories.json; every work carries one primary subject in
  // b.cat plus subject/form tags in b.tags. Labels follow the site
  // language, like the library pillar chips.
  const bookCatById = new Map(BOOK_CATS.map((c) => [c.id, c]));
  const bookCatLabel = (c) => (st.lang === "en" ? c.en : c.ar);
  const bookCatPill = (b) => {
    const c = bookCatById.get(b.cat);
    return c
      ? `<a class="pill bk-cat" href="#/books?cat=${c.id}"><span${L()}>${esc(bookCatLabel(c))}</span></a>`
      : "";
  };
  const bookSubPill = (b) => {
    const c = bookCatById.get(b.cat);
    const x = c && (c.subs || []).find((y) => y.id === b.sub);
    return x
      ? `<span class="pill bk-sub"><span${L()}>${esc(st.lang === "en" ? x.en : x.ar)}</span></span>`
      : "";
  };
  // Display title (Nov 24, 2026 bilingual fix): in English mode a book
  // shows its English title when one exists, so bilingual (ar-en) books
  // read in English like the series and videos do; otherwise Arabic.
  // Arabic mode is unchanged: a book shows the title in its own language,
  // so an English book keeps its English title there.
  const bookShown = (b) =>
    st.lang === "en"
      ? b.en || b.ar
      : b.lang === "en" && b.en
        ? b.en
        : b.ar;
  const bookShownEn = (b) =>
    st.lang === "en" ? !!b.en : b.lang === "en" && !!b.en;
  const bookTitle = (b) =>
    bookShownEn(b)
      ? `<span lang="en" dir="ltr">${esc(bookShown(b))}</span>`
      : `<span lang="ar" dir="rtl">${esc(bookShown(b))}</span>`;
  // Arabic subtitle under a displayed English title on the detail page,
  // matching the series pattern: the Arabic stays visible so a bad
  // translation is spotted. Shown whenever the title on display is
  // English, in either site language.
  const bookArSub = (b) =>
    bookShownEn(b) && b.ar && bookShown(b) !== b.ar
      ? `<p lang="ar" dir="rtl">${esc(b.ar)}</p>`
      : "";
  const bookAuthor = (b) =>
    st.lang === "en" ? b.author_en || "" : b.author_ar || "";
  const langPill = (b) =>
    `<span class="pill">${
      b.lang === "ar-en"
        ? '<span lang="ar">العربية</span> · <span lang="en" dir="ltr">English</span>'
        : b.lang === "en"
          ? '<span lang="en" dir="ltr">English</span>'
          : '<span lang="ar">العربية</span>'
    }</span>`;
  // Designed cover for books with no cover image: the Q&A cover in miniature
  // (assessment §3-§5) - dark green panel, double gold frame with corner
  // stars, gold Ruqaa title, cream author line. No personal credit is put
  // on any cover: the compiler credit line belongs to the Q&A volumes only,
  // and those have real covers, so this art never carries it.
  const bookCoverArt = (b) =>
    `<span class="bkart"><span class="bkart-c c-tl" aria-hidden="true">✦</span><span class="bkart-c c-tr" aria-hidden="true">✦</span><span class="bkart-c c-bl" aria-hidden="true">✦</span><span class="bkart-c c-br" aria-hidden="true">✦</span><span class="bkart-eyebrow"${L()}>${esc(t("bk_cover_lib"))}</span><span class="bkart-t">${bookTitle(b)}</span><span class="bkart-d" aria-hidden="true">✦ ✦ ✦</span><span class="bkart-a">${esc(bookAuthor(b))}</span></span>`;
  function bookCard(b) {
    const href = "#/book/" + b.id;
    return (
      `<article class="scard bk-card" data-k="${b.id}">` +
      `<a class="arch" href="${href}" tabindex="-1" aria-hidden="true">${b.cover ? imgTag(b.cover) : bookCoverArt(b)}</a>` +
      `<div class="sbody"><span class="eyebrow"${L()}>${esc(count("page", b.pages))}${b.parts.length > 1 ? " · " + esc(t("bk_parts")) + " " + nf(b.parts.length) : ""}</span>` +
      `<a class="stitle" href="${href}">${bookTitle(b)}</a>` +
      `<div class="lmeta"${L()}><span>${esc(bookAuthor(b))}</span>${langPill(b)}${bookCatPill(b)}</div>` +
      `<div class="lacts"${L()}><a class="btn" href="${href}">${esc(t("bk_details"))}</a></div>` +
      "</div></article>"
    );
  }
  function renderBooks(_, q) {
    const lang = ["ar", "en"].includes(q.get("lang")) ? q.get("lang") : "";
    // Group detail (Dec 22, 2026): #/books?g=<group> lists every part and
    // version of one work, in order; each card keeps its own book page.
    if (q.get("g") && BOOK_GROUPS[q.get("g")]) return renderBookGroup(q.get("g"));
    const catObj = BOOK_CATS.find((c) => c.id === q.get("cat"));
    const cat = catObj ? catObj.id : "";
    // Books list in alphabetical order, so the order is plain to see.
    const bcol = new Intl.Collator("ar", { numeric: true, sensitivity: "base" });
    // The English tab lists every book that has an English title (the
    // English books and the bilingual ar-en editions); the Arabic tab
    // lists the Arabic and bilingual editions. One Arabic work (b03, the
    // Q and A book) also carries an English title in the data, so it
    // appears on the English tab too. The subject filter (cat) combines
    // with the language filter; deep links look like
    // #/books?lang=en&cat=fiqh. An unknown cat falls back to all subjects.
    const inLang = (b) =>
      !lang || (lang === "en" ? !!b.en : b.lang === "ar" || b.lang === "ar-en");
    // Book search (camel_tools forms, same matcher as the library): the
    // query composes with the language and subject filters, and every
    // chip link carries it, so #/books?lang=en&cat=fiqh&q=... deep links
    // keep all three. Subject counts stay under the language filter.
    const href = (l, c, qq) => {
      const p = new URLSearchParams();
      if (l) p.set("lang", l);
      if (c) p.set("cat", c);
      if (qq) p.set("q", qq);
      const qs = p.toString();
      return "#/books" + (qs ? "?" + qs : "");
    };
    const chip = (k, label) =>
      `<a class="chipf${k === lang ? " on" : ""}" data-bk-lang="${k}" href="${href(k, cat, q.get("q") || "")}"${k === lang ? ' aria-current="true"' : ""}>${label}</a>`;
    // Subject counts are computed under the current language filter, so a
    // chip never promises books the language tab would hide.
    // Counts are per work (group), not per entry: a group counts once in
    // its subject when any of its versions passes the language filter.
    const allUnits = (() => {
      const seen = new Set();
      const units = [];
      BOOKS.forEach((b) => {
        const g = BOOK_GROUP_OF[b.id];
        if (g) {
          if (!seen.has(g)) { seen.add(g); units.push({ gid: g, members: groupMembers(g) }); }
        } else units.push({ gid: null, members: [b] });
      });
      return units;
    })();
    const catCount = (id) =>
      allUnits.filter((u) => u.members[0].cat === id && u.members.some(inLang)).length;
    const catChip = (id, label, n) =>
      `<a class="chipf${id === cat ? " on" : ""}" data-bk-cat="${id}" href="${href(lang, id, q.get("q") || "")}"${id === cat ? ' aria-current="true"' : ""}><span${L()}>${esc(label)}</span><span class="bk-n">${nf(n)}</span></a>`;
    $("#v-books").innerHTML =
      '<div class="wrap" style="padding:40px 24px 50px">' +
      `<header class="page-h">${kh()}<h1${L()}>${esc(t("bk_title"))}</h1><p${L()}>${esc(t("bk_lede"))}</p></header>` +
      `<div class="lib-bar"><form class="search" role="search" id="bkSearch">${icon("i-search")}<input type="search" name="q" dir="auto" value="${esc(q.get("q") || "")}" placeholder="${esc(t("search_ph"))}" aria-label="${esc(t("search_ph"))}"></form></div>` +
      `<div class="chips bk-chips" role="group" aria-label="${esc(t("bk_nav"))}">` +
      chip("", `<span${L()}>${esc(t("bk_all"))}</span>`) +
      chip("ar", '<span lang="ar">العربية</span>') +
      chip("en", '<span lang="en" dir="ltr">English</span>') +
      `</div><div class="chips bk-chips bk-cats" role="group" aria-label="${esc(t("bk_cat_all"))}">` +
      catChip("", t("bk_cat_all"), allUnits.filter((u) => u.members.some(inLang)).length) +
      BOOK_CATS.map((c) => catChip(c.id, bookCatLabel(c), catCount(c.id))).join("") +
      `</div><p class="muted cnt" id="bkCnt"${L()}></p>` +
      '<div id="bkResults"></div></div>';
    const input = $("#bkSearch input");
    const paint = (quiet) => {
      const qq = canon(input.value);
      const qTokens = qTokensOf(qq);
      if (qq) loadForms();
      const matched = BOOKS.filter(
        (b) => (!cat || b.cat === cat) && (!qq || matchBook(b, qq, qTokens)),
      ).sort((a, b) =>
        // Sort by the title actually shown on the card, so a translated book
        // sits with the other books in its own language, not beside its twin.
        bcol.compare(bookShown(a) || "", bookShown(b) || ""),
      );
      // Collapse the matched entries into works: a multi-part/version work
      // shows one group card (or, while searching, its matching parts), a
      // single work shows its normal card. A group is listed when any of
      // its versions passes the language filter.
      const units = [];
      const seenG = new Set();
      matched.forEach((b) => {
        const g = BOOK_GROUP_OF[b.id];
        if (g) {
          if (seenG.has(g)) return;
          seenG.add(g);
          const members = groupMembers(g).filter(
            (x) =>
              (!cat || x.cat === cat) &&
              (!qq || matchBook(x, qq, qTokens)) &&
              inLang(x),
          );
          if (members.length) units.push({ gid: g, members });
        } else if (inLang(b)) units.push({ gid: null, members: [b] });
      });
      const totalBooks = units.reduce((s, u) => s + u.members.length, 0);
      $("#bkCnt").textContent =
        t("bk_grp_line", { g: nf(units.length), b: nf(totalBooks) }) +
        (catObj ? " · " + bookCatLabel(catObj) : "");
      const box = $("#bkResults");
      const oldGrid = $("#bkGrid", box);
      if (oldGrid && oldGrid._stop) oldGrid._stop();
      if (!units.length) {
        box.innerHTML = emptyBox(
          esc(t("bk_none")),
          btnA("#/books", t("bk_show_all"), true),
          "books",
        );
      } else if (qq) {
        // Search lands on the work with the matching parts visible: each
        // group is a heading plus the cards of its matching parts/versions.
        box.innerHTML = units
          .map((u) =>
            u.gid
              ? `<h2 class="bk-gh">${groupTitle(u.gid)}<span class="muted"> · ${esc(count("book", u.members.length))}</span></h2><div class="grid">${u.members.map(bookCard).join("")}</div>`
              : `<div class="grid">${bookCard(u.members[0])}</div>`,
          )
          .join("");
      } else {
        box.innerHTML = '<div class="grid" id="bkGrid"></div>';
        mountList(
          $("#bkGrid", box),
          units,
          (u) => (u.gid ? bookGroupCard(u.gid) : bookCard(u.members[0])),
          1500,
          quiet,
        );
      }
    };
    searchRepaint = () => paint(true);
    paint();
    let timer;
    const sync = () => {
      const qq = input.value.trim();
      const p = new URLSearchParams();
      if (lang) p.set("lang", lang);
      if (cat) p.set("cat", cat);
      if (qq) p.set("q", qq);
      const qs = p.toString();
      history.replaceState(null, "", "#/books" + (qs ? "?" + qs : ""));
      route.q = p;
      // Keep every chip link carrying the live query.
      $$("[data-bk-lang]").forEach((a) => {
        a.href = href(a.dataset.bkLang, cat, qq);
      });
      $$("[data-bk-cat]").forEach((a) => {
        a.href = href(lang, a.dataset.bkCat, qq);
      });
    };
    input.addEventListener("input", () => {
      loadForms();
      paint(true);
      clearTimeout(timer);
      timer = setTimeout(sync, 200);
    });
    $("#bkSearch").addEventListener("submit", (e) => {
      e.preventDefault();
      clearTimeout(timer);
      paint();
      sync();
    });
  }
  function renderBook(id) {
    const b = bookById.get(id);
    if (!b) return go("#/books");
    const other = b.companion && bookById.get(b.companion);
    const isWord = b.format === "docx";
    const parts = b.parts
      .map((x, i) => {
        const label =
          b.parts.length > 1
            ? esc(t("bk_part", { n: nf(x.n || i + 1) })) + t("comma")
            : "";
        const acts =
          (isWord
            ? ""
            : `<a class="btn primary" href="${esc(x.file)}" target="_blank" rel="noopener">${esc(t("bk_read"))}</a>`) +
          `<a class="btn" href="${esc(x.file)}" download>${esc(t("bk_open"))}</a>`;
        return `<li class="bk-part" data-file="${esc(x.file)}"><span${L()}>${label}${esc(count("page", x.pages))}</span><span class="bk-acts"${L()}>${acts}</span></li>`;
      })
      .join("");
    $("#v-book").innerHTML =
      '<div class="wrap" style="padding:40px 24px 50px">' +
      `<p${L()}><a class="btn small" href="#/books">${esc(t("bk_back"))}</a></p>` +
      `<header class="page-h bk-h">` +
      (b.cover
        ? `<div class="bk-cover"><img src="${esc(b.cover)}" alt=""></div>`
        : `<div class="bk-cover bk-cover-css">${bookCoverArt(b)}</div>`) +
      `<h1>${bookTitle(b)}</h1>` +
      bookArSub(b) +
      `<p${L()}>${esc(bookAuthor(b))}</p>` +
      (b.blurb
        ? `<p${L()}>${esc(st.lang === "en" ? b.blurb.en : b.blurb.ar)}</p>`
        : "") +
      `<div class="facts"${L()}>${langPill(b)}<span class="pill">${esc(count("page", b.pages))}</span>${bookCatPill(b)}${bookSubPill(b)}</div>` +
      (b.tags && b.tags.length
        ? `<div class="facts bk-tags"${L()}>${b.tags.map((tg) => { const x = BOOK_TAGS.find((y) => y.id === tg); return x ? `<span class="pill bk-tag"><span${L()}>${esc(st.lang === "en" ? x.en : x.ar)}</span></span>` : ""; }).join("")}</div>`
        : "") +
      `<div class="acts bk-share">${shareBtn("book", b.id, "", true)}</div></header>` +
      medal("bk-" + b.id) +
      (isWord ? `<p class="muted bk-note"${L()}>${esc(t("bk_word"))}</p>` : "") +
      `<ul class="bk-parts">${parts}</ul>` +
      (b.src_ms
        ? `<p class="bk-note"${L()}><a class="btn small" href="${esc(b.src_ms.file)}" download>${esc(t("bk_src_ms"))} · ${esc(count("page", b.src_ms.pages))}</a></p>`
        : "") +
      (other
        ? `<p class="bk-note"${L()}><a class="btn small" href="#/book/${other.id}">${esc(t(other.lang === "en" ? "bk_other_en" : "bk_other_ar"))}</a></p>`
        : "") +
      (bookCatById.has(b.cat)
        ? `<p class="bk-note"${L()}><a class="btn small" href="#/books?cat=${b.cat}">${esc(t("bk_more_cat"))}</a></p>`
        : "") +
      "</div>";
    drawLines($("#v-book"));
    // Clear missing-file state: one same-origin HEAD per part, nothing remote.
    // A remote (R2) file is never HEAD-checked: a public bucket answers
    // without CORS, so the check would wrongly hide a file that is there.
    $$(".bk-part", $("#v-book")).forEach((li) => {
      if (/^https?:\/\//.test(li.dataset.file)) return;
      fetch(li.dataset.file, { method: "HEAD", cache: "no-store" })
        .then((r) => {
          // The share host answers missing files with HTTP 200 + a plain-text
          // "unauthorized" body, so r.ok alone is not proof the file is
          // there: a real book comes back as application/pdf (or a Word
          // document type), never as text/*.
          if (!r.ok) return false;
          const ct = (r.headers.get("content-type") || "").toLowerCase();
          return !ct.startsWith("text/");
        })
        .catch(() => false)
        .then((ok) => {
          if (ok || !li.isConnected) return;
          $(".bk-acts", li).innerHTML =
            `<span class="muted">${esc(t(HOSTED ? "bk_installed" : "bk_missing"))}</span>`;
        });
    });
  }

  /* ---------- Terms and Privacy pages ----------
     Text lives in the tm_ and pv_ wording keys so the approved words
     can be swapped in one place per language. Sections list their
     heading key, body key, optional bullet keys and optional closing
     paragraph key. */
  const LEGAL = {
    terms: {
      title: "tm_title",
      intro: "tm_intro",
      contactP: "tm_contact_p",
      other: "privacy",
      secs: [
        ["tm_1_t", "tm_1_p"],
        ["tm_2_t", "tm_2_p"],
        ["tm_3_t", "tm_3_p", ["tm_3_1", "tm_3_2", "tm_3_3", "tm_3_4"], "tm_3_end"],
        ["tm_4_t", "tm_4_p"],
        ["tm_5_t", "tm_5_p"],
        ["tm_6_t", "tm_6_p"],
        ["tm_7_t", "tm_7_p"],
      ],
    },
    privacy: {
      title: "pv_title",
      intro: "pv_intro",
      contactP: "pv_contact_p",
      other: "terms",
      secs: [
        ["pv_1_t", null, ["pv_1_1", "pv_1_2", "pv_1_3"], "pv_1_end"],
        ["pv_2_t", "pv_2_p"],
        ["pv_3_t", null, ["pv_3_1", "pv_3_2", "pv_3_3", "pv_3_4"], "pv_3_end"],
        ["pv_4_t", null, ["pv_4_1", "pv_4_2", "pv_4_3", "pv_4_4"], "pv_4_end"],
        ["pv_5_t", "pv_5_p"],
        ["pv_6_t", "pv_6_p"],
        ["pv_7_t", "pv_7_p"],
        ["pv_8_t", "pv_8_p"],
      ],
    },
  };
  function renderLegal(kind) {
    const spec = LEGAL[kind];
    const box = $("#v-" + kind);
    const a = acctSession();
    const needsAgree = !!(a && !termsAgreed(a.email));
    const secs = spec.secs
      .map((s) => {
        let h = `<h2>${esc(t(s[0]))}</h2>` + (s[1] ? `<p>${esc(t(s[1]))}</p>` : "");
        if (s[2])
          h +=
            "<ul>" +
            s[2].map((k) => `<li>${esc(t(k))}</li>`).join("") +
            "</ul>";
        if (s[3]) h += `<p>${esc(t(s[3]))}</p>`;
        return h;
      })
      .join("");
    box.innerHTML =
      '<div class="page">' +
      `<header class="page-h">${kh()}<h1${L()}>${esc(t(spec.title))}</h1>` +
      `<p class="legal-meta"${L()}>${esc(t("legal_updated"))} · ${esc(t("legal_ver", { v: TERMS_VERSION }))}</p></header>` +
      `<div class="prose"${L()}><p>${esc(t(spec.intro))}</p>` +
      secs +
      `<h2>${esc(t("legal_contact_t"))}</h2><p>${esc(t(spec.contactP))} <a href="mailto:${LEGAL_CONTACT}">${esc(LEGAL_CONTACT)}</a></p>` +
      (needsAgree
        ? `<div class="legal-agree"><h2>${esc(t("legal_agree_t"))}</h2><p>${esc(t("legal_agree_p"))}</p><button class="btn small primary" type="button" id="legalAgree">${esc(t("tb_agree"))}</button></div>`
        : "") +
      `<p>${esc(t("legal_see"))} <a href="#/${spec.other}">${esc(t(LEGAL[spec.other].title))}</a> · <a href="#/home">${esc(t("legal_home"))}</a></p></div></div>`;
    const btn = $("#legalAgree", box);
    if (btn) btn.addEventListener("click", agreeTerms);
  }
  function renderTerms() {
    renderLegal("terms");
  }
  function renderPrivacy() {
    renderLegal("privacy");
  }

  /* ---------- About hub: About the library, Mission, The Sheikh ---------- */
  let status = null;
  function statsRow(cells) {
    return (
      `<div class="stats"${L()}><span class="girih" aria-hidden="true"></span>` +
      cells
        .map(
          ([n, k]) =>
            `<div class="stat"><b>${n}</b><span>${esc(k)}</span></div>`,
        )
        .join("") +
      "</div>"
    );
  }
  function renderAbout(tab) {
    tab = tab === "mission" || tab === "sheikh" ? tab : "about";
    const tabs =
      `<nav class="tabs" role="tablist" id="abTabs"${L()}>` +
      ["about", "mission", "sheikh"]
        .map(
          (k) =>
            `<a role="tab" href="#/about${k === "about" ? "" : "/" + k}" aria-selected="${k === tab}">${esc(t("tab_" + k))}</a>`,
        )
        .join("") +
      '<span class="ink" aria-hidden="true"></span></nav>';
    let html = "";
    if (tab === "about") {
      html =
        `<header class="page-h">${kh()}<h1${L()}>${esc(t("ab_title"))}</h1><p${L()}>${esc(t("ab_lede"))}</p></header>` +
        statsRow([
          [nf(STATS.videos), word("lesson", STATS.videos)],
          [nf(STATS.hours), word("hour", STATS.hours)],
          [nf(STATS.series), word("series", STATS.series)],
        ]) +
        // Brief item 5: the hours total is verified from the catalog's
        // own durations (STATS.hours); years of publishing stays off
        // until verified with a source.
        `<div class="prose"${L()}>` +
        ["is", "why", "order", "src", "off", "credit"]
          .map(
            (k) =>
              `<h2>${esc(t("ab_" + k + "_t"))}</h2><p>${esc(t("ab_" + k + "_p"))}</p>` +
              (k === "is" ? `<p>${esc(t("ab_not_p"))}</p>` : ""),
          )
          .join("") +
        `<details id="abDetails"><summary>${esc(t("ab_details"))}</summary><div class="facts-l" id="abDet"></div></details>` +
        `<h2>${esc(t("ab_legal_t"))}</h2><p>${esc(t("ab_legal_p"))}</p>` +
        `<p><a class="btn small" href="#/terms">${esc(t("tm_title"))}</a> <a class="btn small" href="#/privacy">${esc(t("pv_title"))}</a></p></div>`;
    } else if (tab === "mission") {
      html =
        `<header class="page-h">${kh()}<h1${L()}>${esc(t("mi_title"))}</h1><p${L()}>${esc(t("mi_lede"))}</p></header>` +
        '<div class="cards3">' +
        [1, 2, 3]
          .map(
            (i) =>
              `<div class="card pillar">${kh()}<h3${L()}>${esc(t("p" + i + "_t"))}</h3><p${L()}>${esc(t("p" + i + "_p"))}</p></div>`,
          )
          .join("") +
        `</div><div class="prose"${L()}><h2>${esc(t("mi_how_t"))}</h2><ul>` +
        [1, 2, 3, 4].map((i) => `<li>${esc(t("mi_how_" + i))}</li>`).join("") +
        "</ul></div>";
    } else {
      html =
        `<header class="page-h"><div class="sheikh-photo"><img src="Preview/assets/img/sheikh-portrait.jpg" alt="${esc(t("sh_en"))}"></div>` +
        `<h1${AR}>فضيلة الشيخ الدكتور مصطفى كامل</h1><p lang="en" dir="ltr" style="font-family:var(--font-lat-head);font-size:20px">${esc(t("sh_en"))}</p>` +
        `<p class="role"${L()}>${esc(t("sh_role"))}</p></header>` +
        // One count source for every surface: the Sheikh tab shows the
        // whole library's totals, like About and the Library do. (The
        // Sheikh-only counts used to read 3,954 lessons / 69 series.)
        statsRow([
          [nf(STATS.videos), word("lesson", STATS.videos)],
          [nf(STATS.hours), word("hour", STATS.hours)],
          [nf(STATS.series), word("series", STATS.series)],
        ]) +
        `<div class="prose"${L()}><h2>${esc(t("sh_bio_t"))}</h2><p>${esc(t("sh_bio"))}</p>` +
        (BOOKS.length
          ? `<h2>${esc(t("bk_from_sheikh"))}</h2><p><a class="btn small" href="#/books">${esc(t("bk_title"))} · ${esc(count("book", BOOKS.length))}</a></p>`
          : "") +
        `<h2>${esc(t("sh_series_t"))}</h2>` +
        PILLARS.concat("occasions")
          .map((k) => {
            const ls = sheikhSeries.filter((p) => pillarOf(p.id) === k);
            return ls.length
              ? `<h3 class="idx-h">${esc(t("p_" + k))}</h3><ul class="idx">` +
                  ls
                    .map(
                      (p) =>
                        `<li><a href="#/playlist/${encodeURIComponent(p.id)}"${dLang(p)}>${esc(dTitle(p))}</a><span class="m">${esc(lessonsN(plCount(p.id)))} · <span class="ltr">${esc(hours(plDur.get(p.id)))}</span></span></li>`,
                    )
                    .join("") +
                  "</ul>"
              : "";
          })
          .join("") +
        "</div>";
    }
    $("#v-about").innerHTML = '<div class="page">' + tabs + html + "</div>";
    inkTabs();
    if (tab === "about") paintDetails();
  }
  function inkTabs() {
    const nav = $("#abTabs");
    if (!nav) return;
    const a = $('[aria-selected="true"]', nav),
      ink = $(".ink", nav);
    ink.style.transform = `translateX(${a.offsetLeft}px) scaleX(${a.offsetWidth})`;
  }
  function paintDetails() {
    const box = $("#abDet");
    if (!box) return;
    const folder = !status
      ? t("det_unknown")
      : status.videos_exists
        ? t("det_found", { n: count("file", status.videos_count) })
        : t("det_missing");
    const row = (k, v) =>
      `<div class="row" style="display:grid;grid-template-columns:200px 1fr;gap:14px;padding:10px 0;border-bottom:1px solid var(--line-soft)"><span class="muted">${esc(t(k))}</span><span>${v}</span></div>`;
    box.innerHTML =
      row("det_lessons", esc(nf(VIDEOS.length))) +
      row("det_folder", esc(folder)) +
      row(
        "det_edition",
        '<span class="ltr">v4 · ' + esc(CATALOG_VERSION) + "</span>",
      );
  }

  /* ---------- Recitation slot: silent by default, one audio manager ---------- */
  const Rec = (() => {
    const a = $("#recAudio");
    // Five reciters of the same verse (Ta Ha 20:114), in the owner's
    // order. Each fresh open selects the stored next reciter and stores
    // the one after it, so visits rotate Minshawi, Abdul Basit, Husary,
    // Mustafa, Hassan Saleh, then wrap. Recording sources: src/assets/RECITERS.md.
    const RECITERS = [
      {
        src: "Preview/assets/recitation-minshawi.mp3",
        ar: "محمد صديق المنشاوي",
        en: "Mohamed Siddiq El-Minshawi",
      },
      {
        src: "Preview/assets/recitation-abdulbasit.mp3",
        ar: "عبد الباسط عبد الصمد",
        en: "Abdul Basit Abdus-Samad",
      },
      {
        src: "Preview/assets/recitation-husary.mp3",
        ar: "محمود خليل الحصري",
        en: "Mahmoud Khalil Al-Husary",
      },
      {
        src: "Preview/assets/recitation-mustafa.mp3",
        ar: "مصطفى إسماعيل",
        en: "Mustafa Ismail",
      },
      {
        src: "Preview/assets/recitation-hassansaleh.mp3",
        ar: "حسن صالح",
        en: "Hassan Saleh",
      },
    ];
    const normIdx = (v) => {
      const n = Math.floor(+v);
      return Number.isFinite(n)
        ? ((n % RECITERS.length) + RECITERS.length) % RECITERS.length
        : 0;
    };
    // Selection happens once per document open, even when the opening is
    // skipped on a same-session reload. Denied storage keeps Minshawi.
    let sel = normIdx(load(K.reciter, 0));
    store(K.reciter, (sel + 1) % RECITERS.length);
    let consumed = false;
    const recName = () =>
      st.lang === "ar" ? RECITERS[sel].ar : RECITERS[sel].en;
    let avail = false,
      known = false,
      wanted = false,
      statusKey = "rec_none";
    // The recitation opens quiet (20%) so a shared link never starts
    // loud; the listener raises it with the slider, and that choice
    // persists under the v5 key. A stored value that is not a finite
    // number falls back to 0.2: assigning NaN or an out-of-range
    // number to a.volume throws and would kill the player.
    const vol0 = load(K.vol, 0.2);
    a.volume =
      typeof vol0 === "number" && vol0 >= 0 && vol0 <= 1 ? vol0 : 0.2;
    a.muted = !!load(K.mute, false);
    function ui() {
      // never offer what does not exist: the controls appear only when a recording is present
      $("#recCtl").hidden = !avail;
      // Feldman #3: only rewrite the icon when it actually changes, so
      // the CSS scale+blur crossfade runs on real swaps, not repaints.
      const playWant = icon(a.paused ? "i-play" : "i-pause");
      if ($("#recPlay").innerHTML !== playWant) $("#recPlay").innerHTML = playWant;
      $("#recPlay").setAttribute(
        "aria-label",
        t(a.paused ? "rec_play" : "rec_pause"),
      );
      $("#recReplay").setAttribute("aria-label", t("rec_replay"));
      const muteWant = icon(a.muted ? "i-mute" : "i-vol");
      if ($("#recMute").innerHTML !== muteWant) $("#recMute").innerHTML = muteWant;
      $("#recMute").setAttribute(
        "aria-label",
        t(a.muted ? "rec_unmute" : "rec_mute"),
      );
      $("#recVol").setAttribute("aria-label", t("rec_vol"));
      $("#recVol").value = a.volume;
      const s = $("#recStatus");
      s.textContent =
        avail && !a.paused
          ? t("rec_playing", { reciter: recName() })
          : statusKey === "rec_ready"
            ? t("rec_ready", { reciter: recName() })
            : t(statusKey);
      s.setAttribute("lang", st.lang);
      s.setAttribute("dir", st.lang === "ar" ? "rtl" : "ltr");
    }
    function play(fromStart) {
      // Enter pressed before the status answer arrived: play as soon as it does
      if (!known) wanted = true;
      if (!avail) return;
      if (cur && cur.video) cur.video.pause(); // never overlap lesson audio
      const want = RECITERS[sel].src;
      if (a.getAttribute("src") !== want) a.src = want;
      if (fromStart) a.currentTime = 0;
      const pr = a.play();
      if (pr && pr.catch)
        pr.catch(() => {
          statusKey = "rec_blocked";
          ui();
        });
    }
    function stop() {
      wanted = false;
      if (!a.paused) a.pause();
      try {
        a.currentTime = 0;
      } catch (_) {}
      ui();
    }
    function enterPlay() {
      consumed = true;
      play(true);
    }
    function advance() {
      const wasPlaying = !a.paused;
      sel = normIdx(load(K.reciter, sel + 1));
      store(K.reciter, (sel + 1) % RECITERS.length);
      if (wasPlaying) a.pause();
      a.src = RECITERS[sel].src;
      try {
        a.currentTime = 0;
      } catch (_) {}
      ui();
      if (wasPlaying) play(true);
    }
    function onSignIn() {
      // The opening-page sign-in consumes this document's selection
      // once; a later sign-in in an entered document rotates once.
      if (consumed) advance();
      else consumed = true;
    }
    function holdForReturn() {
      // Google sign-in leaves this document and returns as a new
      // open, which would select and store a second step for one
      // entry. Rewind the stored index so the returning document
      // selects this same reciter (review defect A3-1).
      store(K.reciter, sel);
    }
    a.addEventListener("play", ui);
    a.addEventListener("pause", ui);
    a.addEventListener("ended", ui);
    $("#recPlay").addEventListener("click", () =>
      a.paused ? play(false) : a.pause(),
    );
    $("#recReplay").addEventListener("click", () => play(true));
    $("#recMute").addEventListener("click", () => {
      a.muted = !a.muted;
      store(K.mute, a.muted);
      ui();
    });
    $("#recVol").addEventListener("input", (e) => {
      a.volume = +e.target.value;
      store(K.vol, a.volume);
    });
    // the server reports whether a licensed file is present, so a missing file never shows as an error
    fetch("__status", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        status = j;
        avail = !!(j && j.recitation);
        statusKey = avail ? "rec_ready" : "rec_none";
        ui();
        paintDetails();
      })
      .catch(() => {})
      .finally(() => {
        known = true;
        if (wanted && avail) play(true);
        wanted = false;
        ui();
        paintBanner();
      });
    return { play, stop, ui, enterPlay, onSignIn, holdForReturn };
  })();

  /* ---------- Chrome: language, theme, calm motion ---------- */
  function paintChrome() {
    const ar = st.lang === "ar";
    // Language hook for CSS: the document itself stays dir=rtl (the header
    // chrome is anchored and must not move on a language switch), so grids
    // that must flow with the site language read this instead (see the
    // :root[data-lang="en"] .grid rule in app.css.
    document.documentElement.dataset.lang = st.lang;
    $$("[data-t]").forEach((el) => {
      el.textContent = t(el.dataset.t);
      el.setAttribute("lang", st.lang);
      el.setAttribute("dir", ar ? "rtl" : "ltr");
    });
    const seg = $("#langSeg");
    seg.dataset.on = st.lang;
    $$("button", seg).forEach((b) =>
      b.setAttribute("aria-pressed", String(b.dataset.lang === st.lang)),
    );
    $("#themeBtn").setAttribute("aria-label", t("theme"));
    $("#nav").setAttribute("aria-label", ar ? "القائمة الرئيسية" : "Main");
    $("#swGrid").innerHTML = THEMES.map(
      (th) =>
        `<button class="sw" type="button" data-theme="${th}" data-th="${th}" aria-pressed="${th === st.theme}"><span class="pv" aria-hidden="true"><b></b><i></i></span><span${L()}>${esc(t("th_" + th))}</span></button>`,
    ).join("");
    $("#themePop").setAttribute("aria-label", t("theme"));
    $("#calmBox").checked = st.calm;
    $("#dlgClose").setAttribute("aria-label", t("close"));
    document.title = ar
      ? "مكتبة فضيلة الشيخ الدكتور مصطفى كامل"
      : "The Library of Sheikh Dr. Moustafa Kamel";
    Rec.ui();
  }
  function setLang(l) {
    if (l === st.lang) return;
    st.lang = l;
    store(K.lang, l);
    paintChrome();
    const y = window.scrollY;
    render({ keepScroll: true, keepStage: true, keepPage: true });
    window.scrollTo(0, y);
    // the content fades back in its new direction; the chrome never moves
    if (!calm())
      $("#main").animate([{ opacity: 0 }, { opacity: 1 }], {
        duration: 200,
        easing: "cubic-bezier(0,0,.2,1)",
      });
  }
  function setTheme(th) {
    const apply = () => {
      st.theme = th;
      store(K.theme, th);
      document.documentElement.dataset.theme = th;
      $$("#swGrid .sw").forEach((b) =>
        b.setAttribute("aria-pressed", String(b.dataset.th === th)),
      );
    };
    if (th === st.theme) return;
    if (!document.startViewTransition || calm()) return apply();
    const root = document.documentElement;
    root.classList.add("vt-theme");
    document
      .startViewTransition(apply)
      .finished.finally(() => root.classList.remove("vt-theme"));
  }
  function setCalm(on) {
    st.calm = on;
    store(K.calm, on);
    document.documentElement.classList.toggle("calm", on);
  }

  /* ---------- Global events ---------- */
  document.addEventListener("click", (e) => {
    if (e.target.closest("a.sr")) {
      e.preventDefault();
      $("#main").focus();
      return;
    }
    // Feldman #2 (expand the same element): a series card's cover morphs
    // into the series header cover. The click lands before the hash
    // change, so the name is on the old snapshot when navigate() opens
    // the View Transition; the header carries the same name. Calm mode
    // and browsers without View Transitions ignore the name entirely.
    const sc = e.target.closest('a.arch[href^="#/playlist/"]');
    if (sc) sc.style.viewTransitionName = "series-hero";
    const fav = e.target.closest("[data-fav]");
    if (fav) {
      const id = fav.dataset.fav;
      SY.commitFav(id, !st.fav[id]);
      $$('[data-fav="' + CSS.escape(id) + '"]').forEach((b) => {
        b.setAttribute("aria-pressed", String(!!st.fav[id]));
        b.setAttribute("aria-label", t(st.fav[id] ? "unsave" : "save"));
      });
      if (st.fav[id]) pop(fav);
      else unpop(fav);
      toast(t(st.fav[id] ? "toast_saved" : "toast_removed"));
      return;
    }
    const dn = e.target.closest("[data-done]");
    if (dn) return setDone(dn.dataset.done, !st.done[dn.dataset.done]);
    if (e.target.closest("[data-days-reset]")) return resetDays();
    const lg = e.target.closest("[data-langs]");
    if (lg) return openLangs(lg.dataset.langs);
    const sh = e.target.closest("[data-share]");
    if (sh)
      return doShare(sh.dataset.share, sh.dataset.shareId, sh.dataset.shareCtx);
    const cap = e.target.closest("[data-cap]");
    if (cap) return setCaptions(cap.dataset.cap);
    const md = e.target.closest("[data-mode]");
    if (md && cur) return setPlayMode(md.dataset.mode, progOf(cur.v.id));
    const tx = e.target.closest("[data-tx]");
    if (tx && cur) return showTranscript(cur.v, tx.dataset.tx);
    const cue = e.target.closest("[data-cue]");
    if (cue && cur && cur.tx) {
      const c = cur.tx.lines[+cue.dataset.cue];
      cur.tx.quiet = 0;
      if (!calm()) {
        cue.classList.remove("wash");
        void cue.offsetWidth;
        cue.classList.add("wash");
      }
      if (cur.mode !== "yt") {
        cur.video.currentTime = c.a + 0.01;
        const pr = cur.video.play();
        if (pr && pr.catch) pr.catch(() => {});
      }
      syncTx(true);
      return;
    }
    const rail = e.target.closest("[data-rail]");
    if (rail) {
      const r = $("#" + rail.dataset.rail);
      // the rail lives in the RTL chrome, so "next" scrolls toward the left
      if (r)
        r.scrollBy({
          left: -rail.dataset.dir * r.clientWidth * 0.9,
          behavior: calm() ? "auto" : "smooth",
        });
      return;
    }
    const sw = e.target.closest("[data-th]");
    if (sw) return setTheme(sw.dataset.th);
    const pop_ = $("#themePop");
    if (e.target.closest("#themeBtn")) {
      pop_.hidden = !pop_.hidden;
      $("#themeBtn").setAttribute("aria-expanded", String(!pop_.hidden));
    } else if (!e.target.closest("#themePop")) {
      pop_.hidden = true;
      $("#themeBtn").setAttribute("aria-expanded", "false");
    }
    if (!e.target.closest(".sortd"))
      $$(".sortd ul").forEach((u) => {
        u.hidden = true;
        u.previousElementSibling.setAttribute("aria-expanded", "false");
      });
  });
  // Feldman #4 (rubber band past the edge): a horizontal rail at its end
  // gives a small spring-back nudge when a trackpad keeps scrolling past
  // it, instead of stopping dead. Wheel only: touch devices already
  // rubber-band natively, and scroll-snap owns the rail's resting place.
  // The nudge is a transform, never a scroll move; calm mode skips it.
  document.addEventListener(
    "wheel",
    (e) => {
      if (
        calm() ||
        !e.target ||
        !e.target.closest ||
        Math.abs(e.deltaX) <= Math.abs(e.deltaY)
      )
        return;
      const rail = e.target.closest(".rail");
      if (!rail || rail._banding) return;
      const max = rail.scrollWidth - rail.clientWidth;
      if (max <= 0) return;
      const atStart = Math.abs(rail.scrollLeft) < 1;
      const atEnd = Math.abs(rail.scrollLeft) >= max - 1;
      if ((e.deltaX < 0 && !atStart) || (e.deltaX > 0 && !atEnd)) return;
      rail._banding = true;
      rail.animate(
        [
          { transform: "translateX(0)" },
          { transform: "translateX(" + (e.deltaX < 0 ? 8 : -8) + "px)" },
          { transform: "translateX(0)" },
        ],
        { duration: 320, easing: "cubic-bezier(.34,1.25,.5,1)" },
      ).onfinish = () => (rail._banding = false);
    },
    { passive: true },
  );
  document.addEventListener("change", (e) => {
    if (e.target.matches("[data-day]")) onDayTick(e.target);
  });
  $$("#langSeg button").forEach((b) =>
    b.addEventListener("click", () => setLang(b.dataset.lang)),
  );
  $("#calmBox").addEventListener("change", (e) => setCalm(e.target.checked));
  $("#dlgClose").addEventListener("click", () => $("#dlg").close());
  window.addEventListener("hashchange", navigate);
  // Press feedback mirror: :active alone is input-dependent (short
  // taps and synthetic touch may never engage it, and a touch press
  // can lag behind scroll determination). pointerdown marks the
  // pressed element instantly for mouse, touch and pen; the CSS
  // .pressed rules mirror the :active treatment. Keyboard presses
  // still use :active. Calm/reduced-motion CSS disables both.
  const PRESS_SEL = 'button,a,[role="button"],.lcard,.scard,.card,.bk-card';
  const clearPressed = () =>
    $$(".pressed").forEach((el) => el.classList.remove("pressed"));
  document.addEventListener(
    "pointerdown",
    (e) => {
      const el = e.target.closest && e.target.closest(PRESS_SEL);
      if (el && !el.disabled && el.getAttribute("aria-disabled") !== "true")
        el.classList.add("pressed");
    },
    { passive: true },
  );
  document.addEventListener("pointerup", clearPressed, { passive: true });
  document.addEventListener("pointercancel", clearPressed, { passive: true });
  window.addEventListener("blur", clearPressed);
  window.addEventListener("pagehide", () => {
    saveProgress();
    SY.boundaryFlush();
  });
  window.addEventListener("resize", inkTabs);

  /* ---------- Opening: The Illuminated Page ---------- */
  // An articulated bird, heading right: bean body with heavy chest, tucked head and beak wedge, forked tail;
  // each wing is an arm blade pivoting at the shoulder and a hand pivoting at the wrist, with four primary notches.
  const WING =
    '<path d="M-3,1 C-6,-6 -8,-13 -8,-20 L-1,-21 C0,-13 3,-6 5,0 Z"/>' +
    '<g transform="translate(-5 -20)"><g class="hand"><path d="M4,-1 C3,-15 -3,-32 -13,-48 L-14,-41 L-17.5,-40 L-16.5,-33 L-20,-32 L-18,-25 L-21.5,-24 L-17,-15 C-13,-8 -9,-3 -4,0 Z"/></g></g>';
  const birdSvg = () =>
    '<svg viewBox="-50 -78 82 132"><g class="bd">' +
    `<g transform="translate(6 -5) scale(.86)" opacity=".62"><g class="wf">${WING}</g></g>` +
    '<path d="M17,-1 C15,-5.5 9,-7 2,-6.4 C-6,-5.8 -12,-3.4 -17,-1.2 L-25,-4.6 L-21.6,.4 L-26,4.8 L-16.4,2.4 C-10,4.4 -3,5.8 4,5.2 C10.5,4.8 15,2.8 17,-1 Z"/>' +
    '<circle cx="17.6" cy="-3.2" r="3.8"/><path d="M20.6,-4.6 L26.4,-2.8 L20.8,-1.4 Z"/>' +
    `<g transform="translate(3 -4)"><g class="wn">${WING}</g></g></g></svg>`;
  const BIRDS = [
    // width, travel s, delay s, opacity, colour, flap s, bob s, height of path (fraction), drift, reduced-motion stop, glide
    [26, 46, -12, 0.55, "#3a2a55", 0.8, 5, 0.2, 40, "22%", false],
    [36, 36, -20, 0.8, "#24183a", 0.86, 4.2, 0.3, 60, "70%", false],
    [22, 54, -38, 0.45, "#4a3560", 0.74, 5.6, 0.13, 30, "48%", false],
    [66, 24, 2.3, 0.94, "#140d24", 0.62, 3.4, 0.36, 90, "84%", false], // the near bird crosses behind the arch
  ];
  function flightPath(b) {
    const w = innerWidth,
      h = innerHeight,
      y = h * b[7],
      a = b[8];
    return `path("M ${-120} ${y} C ${w * 0.3} ${y - a}, ${w * 0.62} ${y + a}, ${w + 120} ${y - a * 0.4}")`;
  }
  function splash() {
    const sp = $("#splash");
    // One-shot recovery credential from a password-reset email link.
    // It lives only in this closure: never stored as a login session
    // (no K.acct write) and dropped the moment the reset completes.
    let recoveryToken = "";
    // Share the config loader with the Terms sync helpers, which live
    // outside this closure. The function declaration is hoisted, so
    // this assignment also covers the splash-skipped early return.
    supaCfgShared = supaCfg;
    // A password-reset email lands here with #access_token=...&type=recovery.
    // checkRecoveryHash() reads the token, then clears it from the URL at
    // once so it never lingers in the address bar or history. A recovery
    // landing always shows the set-new-password form, even with ?splash=0.
    const isRecovery = checkRecoveryHash();
    // A Google sign-in return lands here with tokens or an error in the
    // hash. checkOAuthHash() reads it, cleans the tokens out of the URL
    // at once, and restores the saved route. It runs before the skip
    // return below, so a return that the pre-paint script could not
    // prove (no saved context, for example a new tab, or ?splash=0)
    // still completes here instead of reaching the router unparsed.
    const oauth = checkOAuthHash();
    // Show or skip was already decided before the first paint by the inline
    // script in body.html (fresh visit shows it, same-session reload skips).
    if (sp.hidden && !isRecovery && !oauth) {
      sp.hidden = true;
      resumeSession();
      // This skip path never runs enter(), so release any divider
      // already on screen here instead (same strict standard).
      drawVisibleLines();
      try {
        if (sessionStorage.getItem("archive-v8-verse") === "1") {
          sessionStorage.removeItem("archive-v8-verse");
          Rec.enterPlay();
        }
      } catch (_) {}
      return;
    }
    const sky = $("#sky");
    sky.innerHTML = BIRDS.map(
      (b) =>
        `<div class="bird${b[10] ? " glide" : ""}" style="--w:${b[0]}px;--d:${b[1]}s;--dl:${b[2]}s;--o:${b[3]};--c:${b[4]};--f:${b[5]}s;--b:${b[6]}s;--sx:${b[9]}"><div class="bob">${birdSvg()}</div></div>`,
    ).join("");
    const birds = $$(".bird", sky);
    const lay = () =>
      birds.forEach((el, i) => (el.style.offsetPath = flightPath(BIRDS[i])));
    lay();
    window.addEventListener("resize", lay);
    sp.hidden = false;
    document.body.style.overflow = "hidden";
    // While the opening covers the page, the header and footer are hidden
    // by CSS too; inert keeps them out of keyboard reach as well.
    ["header.top", "footer.foot-bar"].forEach((s) => {
      const el = document.querySelector(s);
      if (el) el.inert = true;
    });
    // P0: the entrance already started at first paint as CSS under the
    // parse-time .ready class (same sequence and timings). Adopt those
    // animations instead of restarting them: anims carries the CSS
    // animations so enter() can still finish them and the sheen and the
    // guest-button focus still wait for the entrance to complete. The
    // WAAPI set below stays only as the fallback for a document where
    // the parse-time guard did not run.
    const adopted = sp.classList.contains("ready");
    const anims = adopted
      ? sp
          .getAnimations({ subtree: true })
          .filter((a) =>
            ["spDraw", "spFade", "spRise14", "spRise8", "spArt", "spScrim"].includes(
              a.animationName,
            ),
          )
      : [];
    const A = (sel, kf, delay, duration, easing) => {
      $$(sel, sp).forEach((el) =>
        anims.push(
          el.animate(kf, {
            delay,
            duration,
            easing: easing || "cubic-bezier(.45,0,.2,1)",
            fill: "both",
          }),
        ),
      );
    };
    const draw = [{ strokeDashoffset: 100 }, { strokeDashoffset: 0 }];
    const fade = [{ opacity: 0 }, { opacity: 1 }];
    if (!calm() && !adopted) {
      // Birds start first, independent of the entrance sequence.
      birds.forEach((el) => el.classList.add("go"));
      A(
        ".art",
        [{ opacity: 0.55 }, { opacity: 1 }],
        0,
        900,
        "cubic-bezier(0,0,.2,1)",
      );
      A(".scrim", [{ opacity: 0.32 }, { opacity: 0 }], 1500, 700);
      A(".arch-l,.arch-r", draw, 300, 900);
      A(".arch-il,.arch-ir", draw, 460, 900);
      A(".base", draw, 300, 700);
      A(".sq1", draw, 1200, 400);
      A(".sq2", draw, 1400, 400);
      A(".ring", draw, 1300, 500);
      A(".dot", fade, 1700, 200);
      A(".fl-l,.fl-r", draw, 1250, 650);
      // the one allowed motion of the verse: a single fade and rise inside the finished frame
      A(
        "#spVerse",
        [
          { opacity: 0, transform: "translateY(14px)" },
          { opacity: 1, transform: "none" },
        ],
        1800,
        750,
        "cubic-bezier(0,0,.2,1)",
      );
      A("#spCite", fade, 2150, 400, "cubic-bezier(0,0,.2,1)");
      A("#spOrn", fade, 2200, 400, "cubic-bezier(0,0,.2,1)");
      A(
        "#spName",
        [
          { opacity: 0, transform: "translateY(8px)" },
          { opacity: 1, transform: "none" },
        ],
        2300,
        500,
        "cubic-bezier(0,0,.2,1)",
      );
      A("#spLang", fade, 2700, 350, "cubic-bezier(0,0,.2,1)");
      A(".sp-bf .d", draw, 2700, 500);
      A(".sp-lbl", fade, 2850, 350, "cubic-bezier(0,0,.2,1)");
      A(".sp-fade-late", fade, 2850, 350, "cubic-bezier(0,0,.2,1)");
      A(".sp-fill", fade, 3150, 250, "cubic-bezier(0,0,.2,1)");
      Promise.all(anims.map((a) => a.finished))
        .then(() => $(".sp-gold", sp).classList.add("sheen"))
        .catch(() => {});
    }
    if (adopted && !calm()) {
      birds.forEach((el) => el.classList.add("go"));
      Promise.all(anims.map((a) => a.finished))
        .then(() => $(".sp-gold", sp).classList.add("sheen"))
        .catch(() => {});
    }
    // Every entrance now holds its first frame (or, in calm mode, the page is
    // its final frame), so the contents can show without an early button.
    sp.classList.remove("pre");
    // Ask once, in the background, whether Google sign-in is on. The
    // button lives inside the hidden panel, so a slow answer changes
    // nothing the visitor sees until the panel opens.
    refreshGoogleBtn();
    // Language first: English / Arabic switches the opening and the whole site.
    const syncSplashLang = () => {
      sp.lang = st.lang;
      sp.dir = st.lang === "en" ? "ltr" : "rtl";
      $$("#spLang button").forEach((b) =>
        b.setAttribute("aria-pressed", String(b.dataset.lang === st.lang)),
      );
    };
    syncSplashLang();
    $$("#spLang button").forEach((b) =>
      b.addEventListener("click", () => {
        setLang(b.dataset.lang);
        syncSplashLang();
      }),
    );
    // Set once enter() has run. A Google sign-in that finishes after
    // the visitor already entered (Escape during the user lookup)
    // reads it and completes as a signed-in entry instead of entering
    // twice.
    let entered = false;
    const enter = (withVerse) => {
      entered = true;
      // Remember the entry for this session only: a same-session reload skips
      // the opening, a fresh visit shows it again.
      const a = acctSession();
      storeSession(K.entered, { mode: a ? "email" : "guest", at: new Date().toISOString() });
      if (a) resumeSession();
      // nobody waits on the choreography: jump to the final frame, then enter
      anims.forEach((a) => {
        try {
          a.finish();
        } catch (_) {}
      });
      sp.classList.add("gone");
      document.body.style.overflow = "";
      ["header.top", "footer.foot-bar"].forEach((s) => {
        const el = document.querySelector(s);
        if (el) el.inert = false;
      });
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", lay);
      setTimeout(
        () => {
          sp.hidden = true;
          sky.innerHTML = "";
          drawVisibleLines();
        },
        calm() ? 0 : 520,
      );
      // One more recheck, in case a late font load shifted the layout
      // after the first one: same strict visibility standard.
      setTimeout(() => drawVisibleLines(), 1500);
      if (withVerse) Rec.enterPlay();
      else Rec.stop();
      paintTermsBar();
      $("#main").focus({ preventScroll: true });
    };
    const onKey = (e) => {
      if (e.key === "Escape") enter(false);
    };
    document.addEventListener("keydown", onKey);
    $("#enterBtn").addEventListener("click", () => enter(true));
    // One main choice on the opening page, Continue as a guest, with a
    // small Create account link beside it. The link opens the panel in
    // sign-up mode, set fresh on every click, so the panel can never
    // reopen stuck in the other mode; the panel switch is the sign-in
    // path for returning readers.
    const setChoiceBtns = (hidden) => {
      $("#enterBtn").hidden = hidden;
      $("#spSide").hidden = hidden;
      $("#signupLink").hidden = hidden;
    };
    const openLgForm = (mode) => {
      setLgMode(mode);
      sp.classList.add("lg-open");
      setChoiceBtns(true);
      $("#lgForm").hidden = false;
      $("#lgEmail").focus({ preventScroll: true });
      refreshGoogleBtn();
    };
    $("#signupLink").addEventListener("click", () => openLgForm("signup"));
    $("#lgBack").addEventListener("click", () => {
      sp.classList.remove("lg-open");
      setChoiceBtns(false);
      $("#lgForm").hidden = true;
      $("#signupLink").focus({ preventScroll: true });
    });
    $("#lgTerms").addEventListener("change", syncLgSubmit);
    // Terms and Privacy links on the sign-up panel: leave the opening
    // (as guest, or keeping a stored session) and land on the page.
    $$(".lg-legal-link").forEach((a) =>
      a.addEventListener("click", (e) => {
        e.preventDefault();
        const h = a.getAttribute("href");
        enter(false);
        location.hash = h;
      }),
    );
    $("#lgSubmit").addEventListener("click", onLgSubmit);
    $("#lgGoogle").addEventListener("click", startGoogle);
    const lgEnter = (e) => {
      if (e.key === "Enter") onLgSubmit();
    };
    $("#lgEmail").addEventListener("keydown", lgEnter);
    $("#lgPass").addEventListener("keydown", lgEnter);
    $("#lgConfirm").addEventListener("keydown", lgEnter);
    $("#lgModeToggle").addEventListener("click", () =>
      setLgMode(lgMode === "signup" ? "signin" : "signup"),
    );
    $("#lgForgot").addEventListener("click", forgotPass);
    $("#lgResend").addEventListener("click", resendConfirm);
    // P0: replay taps queued before boot (guest, sign-up, language, Escape),
    // in order, now that every handler above is wired.
    window.__spAdopted = true;
    (window.__spQueue || []).splice(0).forEach((a) => {
      if (a === "guest") enter(true);
      else if (a === "escape") enter(false);
      else if (a === "signup") openLgForm("signup");
      else if (a.indexOf("lang:") === 0) {
        setLang(a.slice(5));
        syncSplashLang();
      }
    });
    // Password-reset landing (see the checkRecoveryHash call at the top
    // of splash()). Only a #access_token=...&type=recovery hash triggers
    // this; normal boot and guest/sign-in flows never reach it.
    function checkRecoveryHash() {
      let hash = "";
      try {
        hash = location.hash.slice(1);
      } catch (_) {}
      const p = new URLSearchParams(hash);
      if (p.get("type") !== "recovery" || !p.get("access_token"))
        return false;
      recoveryToken = p.get("access_token");
      try {
        history.replaceState(null, "", location.pathname + location.search);
      } catch (_) {}
      return true;
    }
    // A saved route counts only if it still looks like one of this
    // site's routes on read: a hash route with an optional argument
    // and query (a shared lesson link keeps its ?pl= context), never
    // a token hash. Anything else falls back to no saved route.
    function validReturnHash(h) {
      return (
        typeof h === "string" &&
        h.length <= 512 &&
        /^#\/[a-z0-9-]+([/?][^\s#]*)?$/i.test(h) &&
        h.indexOf("access_token") < 0 &&
        h.indexOf("refresh_token") < 0
      );
    }
    // Google sign-in landing (see the checkOAuthHash call at the top
    // of splash()). Success needs both tokens and is honoured even
    // without a saved context (a return opened in a new tab, or
    // session storage denied): the tokens are the credential, and
    // the route simply falls back to home. An error hash is honoured
    // only with a fresh saved context, so a stray or pasted error
    // link on a normal visit is ignored. A context older than ten
    // minutes is stale: its route and mode are not restored, so a
    // leftover from an abandoned attempt cannot hijack a later load.
    // Tokens leave the URL at once, the saved route is restored,
    // and render() runs again because replaceState fires no
    // hashchange. Returns null when this load is no Google return.
    function checkOAuthHash() {
      let hash = "";
      try {
        hash = location.hash.slice(1);
      } catch (_) {}
      if (!hash || location.hash.startsWith("#/")) return null;
      const p = new URLSearchParams(hash);
      if (p.get("type") === "recovery") return null;
      const saved = loadSession(K.oauthReturn, null);
      const at = p.get("access_token");
      const rt = p.get("refresh_token");
      const err = p.get("error");
      const savedAt = saved ? Date.parse(saved.at || "") : NaN;
      const fresh =
        !!saved &&
        Number.isFinite(savedAt) &&
        Date.now() - savedAt >= -60000 &&
        Date.now() - savedAt < 10 * 60 * 1000;
      if (!((at && rt) || (err && fresh))) return null;
      const savedHash =
        fresh && validReturnHash(saved.hash) ? saved.hash : "";
      const mode =
        fresh && saved.mode === "signup" ? "signup" : "signin";
      try {
        sessionStorage.removeItem(K.oauthReturn);
      } catch (_) {}
      try {
        history.replaceState(
          null,
          "",
          location.pathname + location.search + savedHash,
        );
      } catch (_) {}
      render();
      if (err) return { ok: false, error: err, mode };
      const expAt = Number(p.get("expires_at"));
      const expIn = Number(p.get("expires_in"));
      return {
        ok: true,
        access_token: at,
        refresh_token: rt,
        mode,
        expires_at:
          Number.isFinite(expAt) && expAt > 0
            ? expAt
            : Math.floor(Date.now() / 1000) +
              (Number.isFinite(expIn) ? expIn : 0),
      };
    }
    function lgResetShow(msgKey) {
      const n = $("#lgResetNotice");
      n.textContent = t(msgKey);
      n.hidden = false;
    }
    function showResetForm() {
      sp.classList.add("lg-open");
      setChoiceBtns(true);
      $("#lgForm").hidden = true;
      $("#lgResetForm").hidden = false;
      $("#lgNewPass").value = "";
      $("#lgNewConfirm").value = "";
      $("#lgResetNotice").hidden = true;
      $("#lgNewPass").focus({ preventScroll: true });
    }
    async function resetPass() {
      const pass = $("#lgNewPass").value;
      const conf = $("#lgNewConfirm").value;
      if (!pass) return;
      if (pass.length < 6) {
        lgResetShow("lg_short");
        $("#lgNewPass").focus({ preventScroll: true });
        return;
      }
      if (pass !== conf) {
        lgResetShow("lg_mismatch");
        $("#lgNewConfirm").value = "";
        $("#lgNewConfirm").focus({ preventScroll: true });
        return;
      }
      const cfg = await supaCfg(lgResetShow);
      if (!cfg) return;
      try {
        const res = await fetch(
          String(cfg.url).replace(/\/$/, "") + "/auth/v1/user",
          {
            method: "PUT",
            headers: {
              Authorization: "Bearer " + recoveryToken,
              apikey: cfg.anonKey,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({ password: pass }),
          },
        );
        if (res.ok) {
          // Recovery done: drop the one-shot token and return to the
          // sign-in form, where the new password works immediately.
          recoveryToken = "";
          $("#lgResetForm").hidden = true;
          setLgMode("signin");
          $("#lgForm").hidden = false;
          lgShow("lg_reset_done");
          $("#lgPass").value = "";
          $("#lgEmail").focus({ preventScroll: true });
          return;
        }
        lgResetShow("lg_reset_bad");
        $("#lgNewPass").value = "";
        $("#lgNewConfirm").value = "";
        $("#lgNewPass").focus({ preventScroll: true });
      } catch (_) {
        lgResetShow("lg_reset_bad");
      }
    }
    $("#lgResetSubmit").addEventListener("click", resetPass);
    const lgResetEnter = (e) => {
      if (e.key === "Enter") resetPass();
    };
    $("#lgNewPass").addEventListener("keydown", lgResetEnter);
    $("#lgNewConfirm").addEventListener("keydown", lgResetEnter);
    if (isRecovery) showResetForm();
    // Sign-up lives on the same form: one mode flag, the same inputs
    // plus a confirm-password field, and the same hand-rolled fetch
    // calls as sign-in (no Supabase JS SDK anywhere in the build).
    let lgMode = "signin";
    function lgShow(msgKey) {
      const n = $("#lgNotice");
      n.textContent = t(msgKey);
      n.hidden = false;
    }
    function lgHideNotice() {
      const n = $("#lgNotice");
      n.textContent = "";
      n.hidden = true;
      $("#lgResend").hidden = true;
    }
    function syncLgSubmit() {
      // Sign-up stays blocked until the agreement box is ticked.
      $("#lgSubmit").disabled = lgMode === "signup" && !$("#lgTerms").checked;
    }
    function setLgMode(mode) {
      lgMode = mode;
      const up = mode === "signup";
      const title = $("#lgTitle");
      title.dataset.t = up ? "lg_signup_title" : "lg_signin_title";
      title.textContent = t(title.dataset.t);
      $("#lgConfirmL").hidden = !up;
      $("#lgConfirm").hidden = !up;
      $("#lgTermsRow").hidden = !up;
      if (up) $("#lgTerms").checked = false;
      syncLgSubmit();
      $("#lgForgot").hidden = up;
      $("#lgPass").autocomplete = up ? "new-password" : "current-password";
      const submitLbl = $("#lgSubmit .sp-lbl");
      submitLbl.dataset.t = up ? "lg_create" : "lg_submit";
      submitLbl.textContent = t(submitLbl.dataset.t);
      const tog = $("#lgModeToggle");
      tog.dataset.t = up ? "lg_to_signin" : "lg_to_signup";
      tog.textContent = t(tog.dataset.t);
      lgHideNotice();
      if (up) $("#lgConfirm").value = "";
    }
    function onLgSubmit() {
      if (lgMode === "signup") signUpEmail();
      else signInEmail();
    }
    // Google return landing: checkOAuthHash() already cleaned the
    // URL and restored the saved route at the top of splash(). An
    // error return reopens the panel in the saved mode with a plain
    // message and stores nothing. A success return finishes in
    // finishGoogle() below; the entrance keeps playing meanwhile,
    // and enter() jumps it to the final frame on success.
    if (oauth && !oauth.ok) {
      openLgForm(oauth.mode);
      lgShow(
        oauth.error === "access_denied"
          ? "lg_google_cancel"
          : "lg_google_fail",
      );
    }
    if (oauth && oauth.ok) finishGoogle(oauth);
    // showFn lets the reset form report a missing config in its own
    // notice instead of the (hidden) sign-in notice; defaults to lgShow.
    // The settings file ships in the published build at
    // data:application/json;base64,eyJhbm9uS2V5IjoiZXlKaGJHY2lPaUpJVXpJMU5pSXNJblI1Y0NJNklrcFhWQ0o5LmV5SnBjM01pT2lKemRYQmhZbUZ6WlNJc0luSmxaaUk2SW1wb2VtVnFkbWgzZG1GdllYZG5ZMk4wYUdGeklpd2ljbTlzWlNJNkltRnViMjRpTENKcFlYUWlPakUzT1RVeU1qZ3lPRGtzSW1WNGNDSTZNakV4TURnd05ESTRPWDAuQURZckpiR2k3aGdXa1RTeURycXI0dWZ4QjMtVDZ0UDBoaEgySV9oZXZ0MCIsInVybCI6Imh0dHBzOi8vamh6ZWp2aHd2YW9hd2djY3RoYXMuc3VwYWJhc2UuY28ifQ== Load it from there first. The
    // Preview/assets/... path is kept only as a fallback for the
    // preview layout, where the page is served from inside a Preview
    // folder and the plain assets/ path does not resolve. A
    // candidate only counts if it parses as JSON with both fields:
    // a missing file can come back as an HTML fallback page, which
    // must not be mistaken for a valid config.
    // The config must point at the archive's OWN Supabase project,
    // never SLATE's project URL, tables, or keys.
    async function supaCfg(showFn) {
      if (SY.supaCfg) return SY.supaCfg(showFn || lgShow);
      const paths = [
        "data:application/json;base64,eyJhbm9uS2V5IjoiZXlKaGJHY2lPaUpJVXpJMU5pSXNJblI1Y0NJNklrcFhWQ0o5LmV5SnBjM01pT2lKemRYQmhZbUZ6WlNJc0luSmxaaUk2SW1wb2VtVnFkbWgzZG1GdllYZG5ZMk4wYUdGeklpd2ljbTlzWlNJNkltRnViMjRpTENKcFlYUWlPakUzT1RVeU1qZ3lPRGtzSW1WNGNDSTZNakV4TURnd05ESTRPWDAuQURZckpiR2k3aGdXa1RTeURycXI0dWZ4QjMtVDZ0UDBoaEgySV9oZXZ0MCIsInVybCI6Imh0dHBzOi8vamh6ZWp2aHd2YW9hd2djY3RoYXMuc3VwYWJhc2UuY28ifQ==",
        "Preview/assets/supabase-config.json",
      ];
      for (const path of paths) {
        try {
          const r = await fetch(path, { cache: "no-store" });
          if (!r.ok) continue;
          const cfg = await r.json();
          if (cfg && cfg.url && cfg.anonKey) return cfg;
        } catch (_) {}
      }
      (showFn || lgShow)("lg_noconfig");
      return null;
    }
    // The Google button shows only when Supabase says the provider
    // is on. One tiny settings GET, cached in this tab for five
    // minutes; the panel re-checks when the cache is older, and a
    // Google click always re-checks fresh before leaving, so the
    // visitor never leaves for a dead provider page. Any failure
    // means not enabled: the button stays hidden and email and
    // guest paths are untouched.
    async function googleEnabled(force) {
      const cached = loadSession(K.providers, null);
      if (
        !force &&
        cached &&
        Date.now() - cached.at < 5 * 60 * 1000
      )
        return !!cached.google;
      let on = false;
      try {
        const cfg = await supaCfg(() => {});
        if (cfg) {
          const res = await fetch(
            String(cfg.url).replace(/\/$/, "") + "/auth/v1/settings",
            { headers: { apikey: cfg.anonKey } },
          );
          if (res.ok) {
            const d = await res.json();
            on = !!(d && d.external && d.external.google === true);
          }
        }
      } catch (_) {}
      storeSession(K.providers, { google: on, at: Date.now() });
      return on;
    }
    function paintGoogleBtn(on) {
      $("#lgGoogle").hidden = !on;
      $("#lgOr").hidden = !on;
    }
    async function refreshGoogleBtn() {
      paintGoogleBtn(await googleEnabled(false));
    }
    // Admin Users list (see src/admin-profiles.sql): the anon key can
    // never list Auth users. The database trigger
    // (on_auth_user_created_create_profile) writes each profile row
    // at account creation; this plain insert is only a backup for a
    // row the trigger missed (see postProfileRow for why plain).
    // Best effort only: a failed write never blocks the sign-in,
    // and nothing here reads the list.
    function recordProfile(cfg, d, email, termsRec) {
      if (SY.recordProfile) return SY.recordProfile(cfg, d, email, termsRec);
      try {
        if (!d || !d.user || !d.user.id || !d.access_token) return;
        const plain = { id: d.user.id, email: email };
        if (!termsRec) {
          postProfileRow(cfg, d.access_token, plain);
          return;
        }
        // With an acceptance record, write it with the row. If the
        // terms columns do not exist yet the write fails and the plain
        // row is written instead, so sign-up works before the SQL runs.
        postProfileRow(cfg, d.access_token, {
          id: d.user.id,
          email: email,
          terms_accepted_at: termsRec.at,
          terms_version: termsRec.version,
        }).then((ok) => {
          if (!ok) postProfileRow(cfg, d.access_token, plain);
        });
      } catch (_) {}
    }
    async function signUpEmail() {
      const email = $("#lgEmail").value.trim();
      const pass = $("#lgPass").value;
      const conf = $("#lgConfirm").value;
      if (!email || !pass) return;
      if (pass.length < 6) {
        lgShow("lg_short");
        $("#lgPass").focus({ preventScroll: true });
        return;
      }
      if (pass !== conf) {
        lgShow("lg_mismatch");
        $("#lgConfirm").value = "";
        $("#lgConfirm").focus({ preventScroll: true });
        return;
      }
      if (!$("#lgTerms").checked) {
        lgShow("lg_terms_need");
        $("#lgTerms").focus({ preventScroll: true });
        return;
      }
      const cfg = await supaCfg();
      if (!cfg) return;
      try {
        const res = await fetch(
          String(cfg.url).replace(/\/$/, "") + "/auth/v1/signup",
          {
            method: "POST",
            headers: {
              apikey: cfg.anonKey,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              email,
              password: pass,
              emailRedirectTo: location.origin,
            }),
          },
        );
        if (res.ok) {
          const d = await res.json();
          // The account now exists and the box was ticked: record the
          // acceptance on this device first, then with the account.
          const termsRec = recordTermsLocal(email);
          if (d.access_token) {
            // Confirm-email is off: the sign-up already returned a
            // session, so log straight in exactly like sign-in does.
            const inst = await SY.installSession(cfg, d, email, undefined, termsRec);
            if (inst.ok) {
              Rec.onSignIn();
              location.replace(location.pathname);
              return;
            }
            if (!inst.local) {
              lgShow("lg_signup_fail");
              return;
            }
            store(K.acct, {
              mode: "email",
              email,
              user_id: (d.user && d.user.id) || "",
              access_token: d.access_token,
              refresh_token: d.refresh_token || "",
              expires_at: Math.floor(Date.now() / 1000) + (d.expires_in || 0),
            });
            recordProfile(cfg, d, email, termsRec);
            Rec.onSignIn();
            enter(true);
            return;
          }
          // Default "Confirm email" on: a user object and NO usable
          // session. Say so plainly, never the generic bad-login line.
          // The device acceptance record above syncs to the account at
          // the first sign-in.
          lgShow("lg_checkmail");
          $("#lgPass").value = "";
          $("#lgConfirm").value = "";
          return;
        }
        let d = {};
        try {
          d = await res.json();
        } catch (_) {}
        const msg = String(
          (d && (d.error_description || d.msg || d.message || d.error)) ||
            "",
        );
        if (/already registered|already exists/i.test(msg)) {
          lgShow("lg_registered");
        } else {
          lgShow("lg_signup_fail");
        }
        $("#lgPass").value = "";
        $("#lgConfirm").value = "";
        $("#lgPass").focus({ preventScroll: true });
      } catch (_) {
        lgShow("lg_signup_fail");
      }
    }
    async function resendConfirm() {
      const email = $("#lgEmail").value.trim();
      if (!email) return;
      const cfg = await supaCfg();
      if (!cfg) return;
      try {
        const res = await fetch(
          String(cfg.url).replace(/\/$/, "") + "/auth/v1/resend",
          {
            method: "POST",
            headers: {
              apikey: cfg.anonKey,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({ type: "signup", email }),
          },
        );
        if (res.ok) {
          lgShow("lg_resent");
          $("#lgResend").hidden = true;
        } else {
          lgShow("lg_bad");
        }
      } catch (_) {
        lgShow("lg_bad");
      }
    }
    async function forgotPass() {
      const email = $("#lgEmail").value.trim();
      if (!email) {
        lgShow("lg_need_email");
        $("#lgEmail").focus({ preventScroll: true });
        return;
      }
      const cfg = await supaCfg();
      if (!cfg) return;
      try {
        const res = await fetch(
          String(cfg.url).replace(/\/$/, "") + "/auth/v1/recover",
          {
            method: "POST",
            headers: {
              apikey: cfg.anonKey,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({ email, redirect_to: location.origin }),
          },
        );
        if (res.ok) {
          lgShow("lg_reset_sent");
          $("#lgResend").hidden = true;
        } else {
          lgShow("lg_bad");
        }
      } catch (_) {
        lgShow("lg_bad");
      }
    }
    async function signInEmail() {
      const email = $("#lgEmail").value.trim();
      const pass = $("#lgPass").value;
      if (!email || !pass) return;
      // Same loader as sign-up: data:application/json;base64,eyJhbm9uS2V5IjoiZXlKaGJHY2lPaUpJVXpJMU5pSXNJblI1Y0NJNklrcFhWQ0o5LmV5SnBjM01pT2lKemRYQmhZbUZ6WlNJc0luSmxaaUk2SW1wb2VtVnFkbWgzZG1GdllYZG5ZMk4wYUdGeklpd2ljbTlzWlNJNkltRnViMjRpTENKcFlYUWlPakUzT1RVeU1qZ3lPRGtzSW1WNGNDSTZNakV4TURnd05ESTRPWDAuQURZckpiR2k3aGdXa1RTeURycXI0dWZ4QjMtVDZ0UDBoaEgySV9oZXZ0MCIsInVybCI6Imh0dHBzOi8vamh6ZWp2aHd2YW9hd2djY3RoYXMuc3VwYWJhc2UuY28ifQ== first,
      // Preview/assets/supabase-config.json as fallback. supaCfg
      // shows the lg_noconfig notice itself when neither loads.
      const cfg = await supaCfg();
      if (!cfg) return;
      try {
        const res = await fetch(
          String(cfg.url).replace(/\/$/, "") +
            "/auth/v1/token?grant_type=password",
          {
            method: "POST",
            headers: {
              apikey: cfg.anonKey,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({ email, password: pass }),
          },
        );
        if (res.ok) {
          const d = await res.json();
          if (d.access_token) {
            const inst = await SY.installSession(cfg, d, email, undefined, termsRec(email));
            if (inst.ok) {
              Rec.onSignIn();
              location.replace(location.pathname);
              return;
            }
            if (!inst.local) {
              lgShow("lg_bad");
              return;
            }
            store(K.acct, {
              mode: "email",
              email,
              user_id: (d.user && d.user.id) || "",
              access_token: d.access_token,
              refresh_token: d.refresh_token || "",
              expires_at: Math.floor(Date.now() / 1000) + (d.expires_in || 0),
            });
            recordProfile(cfg, d, email, termsRec(email));
            pullTermsFromServer(email);
            Rec.onSignIn();
            enter(true);
            return;
          }
        } else {
          // An unconfirmed email is a different problem from a wrong
          // password: say so, and offer to resend the confirmation.
          let d = {};
          try {
            d = await res.json();
          } catch (_) {}
          const msg = String(
            (d && (d.error_description || d.msg || d.message || d.error)) ||
              "",
          );
          const code = String((d && (d.error_code || d.code)) || "");
          if (
            code === "email_not_confirmed" ||
            /email_not_confirmed/i.test(code + " " + msg) ||
            /email not confirmed/i.test(msg)
          ) {
            const n = $("#lgNotice");
            n.textContent = t("lg_unconfirmed");
            n.hidden = false;
            $("#lgResend").hidden = false;
            $("#lgPass").value = "";
            $("#lgPass").focus({ preventScroll: true });
            return;
          }
        }
      } catch (_) {}
      const n = $("#lgNotice");
      n.textContent = t("lg_bad");
      n.hidden = false;
      $("#lgPass").value = "";
      $("#lgPass").focus({ preventScroll: true });
    }
    // Google sign-in, start: re-check the provider fresh, save the
    // current route and panel mode for the return, then leave for
    // Supabase, which sends the visitor to Google. The redirect
    // target carries no hash: Supabase appends its own token hash,
    // and the saved route is restored on return. prompt asks Google
    // to show the account chooser, so signing out here and clicking
    // Google again never silently re-picks the same account.
    async function startGoogle() {
      // Creating an account with Google needs the same agreement as
      // the email form; returning-user sign-in stays ungated, and
      // the post-sign-in bar remains as backstop.
      if (lgMode === "signup" && !$("#lgTerms").checked) {
        lgShow("lg_terms_need");
        $("#lgTerms").focus({ preventScroll: true });
        return;
      }
      const cfg = await supaCfg();
      if (!cfg) return;
      if (!(await googleEnabled(true))) {
        paintGoogleBtn(false);
        lgShow("lg_google_off");
        return;
      }
      storeSession(K.oauthReturn, {
        hash: validReturnHash(location.hash) ? location.hash : "",
        mode: lgMode,
        at: new Date().toISOString(),
      });
      lgShow("lg_google_wait");
      $("#lgGoogle").disabled = true;
      Rec.holdForReturn();
      location.assign(
        String(cfg.url).replace(/\/$/, "") +
          "/auth/v1/authorize?provider=google&prompt=select_account&redirect_to=" +
          encodeURIComponent(location.origin + location.pathname),
      );
    }
    // Google sign-in, finish: the return hash carries tokens but no
    // user, so read the user first. A session without a known email
    // would break the account chip and the admin gate, so a failed
    // user read stores nothing and reopens the panel with a plain
    // message. On success the session is stored in the same shape
    // the email flow stores (mode email, plus inert provider
    // metadata), so the chip, the account page, silent refresh, and
    // the admin gate all work unchanged. The profile write stays
    // best effort inside recordProfile(): a duplicate row can fail
    // under the insert-only policy and must never break sign-in.
    async function finishGoogle(oauth) {
      const cfg = await supaCfg(() => {});
      let user = null;
      if (cfg) {
        try {
          const res = await fetch(
            String(cfg.url).replace(/\/$/, "") + "/auth/v1/user",
            {
              headers: {
                Authorization: "Bearer " + oauth.access_token,
                apikey: cfg.anonKey,
              },
            },
          );
          if (res.ok) user = await res.json();
        } catch (_) {}
      }
      if (!cfg || !user || !user.id || !user.email) {
        if (!entered) {
          openLgForm(oauth.mode);
          lgShow("lg_google_fail");
        }
        return;
      }
      const inst = await SY.installSession(
        cfg,
        {
          access_token: oauth.access_token,
          refresh_token: oauth.refresh_token,
          expires_at: oauth.expires_at,
          user,
        },
        user.email,
        "google",
      );
      if (inst.ok) {
        Rec.onSignIn();
        location.replace(location.pathname);
        return;
      }
      if (!inst.local) {
        if (!entered) {
          openLgForm(oauth.mode);
          lgShow("lg_google_fail");
        }
        return;
      }
      store(K.acct, {
        mode: "email",
        provider: "google",
        email: user.email,
        access_token: oauth.access_token,
        refresh_token: oauth.refresh_token,
        expires_at: oauth.expires_at,
      });
      recordProfile(
        cfg,
        { user, access_token: oauth.access_token },
        user.email,
      );
      Rec.onSignIn();
      if (entered) {
        // The visitor already entered while the lookup ran (Escape):
        // keep that entry, now as a signed-in one, and play the verse.
        storeSession(K.entered, {
          mode: "email",
          at: new Date().toISOString(),
        });
        resumeSession();
        Rec.enterPlay();
      } else {
        enter(true);
      }
    }
    // Sign-in persists across reloads: an expired access token is renewed
    // silently with the stored refresh token. A failed renewal continues as
    // a guest (the entered flag stays), and never shows a login error.
    async function resumeSession() {
      if (SY.isSync()) {
        await SY.resume();
        const a = SY.acctSession();
        if (a) showAcctChip(a.email);
        paintAdminLink();
        if (route.name === "admin" || route.name === "account") render();
        return;
      }
      const a = acctSession();
      if (!a) return;
      if (a.expires_at && a.expires_at * 1000 <= Date.now()) {
        let d = null;
        try {
          const cfg = a.refresh_token && (await supaCfg(() => {}));
          if (cfg) {
            const res = await fetch(
              String(cfg.url).replace(/\/$/, "") +
                "/auth/v1/token?grant_type=refresh_token",
              {
                method: "POST",
                headers: {
                  apikey: cfg.anonKey,
                  "Content-Type": "application/json",
                },
                body: JSON.stringify({ refresh_token: a.refresh_token }),
              },
            );
            if (res.ok) d = await res.json();
          }
        } catch (_) {}
        if (!d || !d.access_token) {
          store(K.acct, null);
          paintAdminLink();
          paintTermsBar();
          if (route.name === "admin" || route.name === "account") render();
          return;
        }
        store(K.acct, {
          mode: "email",
          ...(a.provider ? { provider: a.provider } : {}),
          email: a.email,
          user_id: a.user_id || "",
          access_token: d.access_token,
          refresh_token: d.refresh_token || a.refresh_token,
          expires_at: Math.floor(Date.now() / 1000) + (d.expires_in || 0),
        });
      }
      showAcctChip(a.email);
      paintTermsBar();
      // Boot renders the Account page before the config loader is
      // shared; pull again now that it exists.
      if (route.name === "account") pullTermsFromServer(a.email);
    }
    function showAcctChip(email) {
      const tools = $(".tools");
      if (!tools || $(".acct-chip", tools)) return;
      const chip = document.createElement("span");
      chip.className = "acct-chip";
      const who = document.createElement("span");
      who.textContent = t("lg_signedin", { email });
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "btn small";
      btn.textContent = t("lg_signout");
      btn.addEventListener("click", async () => {
        // Signing out brings the opening back at once.
        const out = await SY.signOut();
        if (!out.ok && !out.local) return;
        if (out.local) {
          try {
            localStorage.removeItem(K.acct);
          } catch (_) {}
        }
        try {
          sessionStorage.removeItem(K.entered);
        } catch (_) {}
        location.replace(location.pathname);
      });
      const acc = document.createElement("a");
      acc.className = "btn small";
      acc.href = "#/account";
      acc.textContent = t("ac_title");
      chip.append(who, acc, btn);
      tools.appendChild(chip);
    }
    // Focus the guest button, the main action, only once its entrance
    // has finished (at the first frame in calm mode), so its focus
    // ring never shows the button before the rest. Chrome can drop
    // focus() while the page is still loading, so retry on the next
    // frames until it takes, unless the visitor has already moved
    // focus somewhere (the panel email field, for one) or left the
    // opening.
    const focusGuest = (n) => {
      const b = $("#enterBtn"),
        a = document.activeElement;
      if (sp.classList.contains("gone") || b.hidden || (a && a !== document.body))
        return;
      b.focus({ preventScroll: true });
      if (document.activeElement !== b && n < 120)
        requestAnimationFrame(() => focusGuest(n + 1));
    };
    Promise.all(anims.map((a) => a.finished))
      .then(() => focusGuest(0))
      .catch(() => {});
  }

  /* ---------- Boot ---------- */
  (async function boot() {
    const qs = new URLSearchParams(location.search);
    if (THEMES.includes(qs.get("theme"))) st.theme = qs.get("theme");
    if (qs.get("lang") === "en" || qs.get("lang") === "ar")
      st.lang = qs.get("lang");
    if (qs.get("calm") === "1") st.calm = true;
    document.documentElement.dataset.theme = st.theme;
    document.documentElement.classList.toggle("calm", st.calm);
    paintChrome();
    const gate = await SY.boot();
    if (gate.blocked) {
      const sp = $("#splash");
      if (sp && !$("#syLoading", sp)) {
        const line = document.createElement("p");
        line.id = "syLoading";
        line.className = "sy-loading";
        line.textContent = t("sy_loading");
        sp.appendChild(line);
      }
      setTimeout(() => location.replace(location.pathname), 2000);
      return;
    }
    const loading = $("#syLoading");
    if (loading) loading.remove();
    render();
    booted = true;
    splash();
  })();
}
(function () {
  var tries = 0;
  var started = false;
  var start = function () {
    if (started) return;
    if (typeof DATA !== "undefined") { started = true; __archiveApp(); return; }
    if (++tries <= 300) setTimeout(start, 100);
  };
  document.addEventListener("archive-catalog", start);
  if (typeof DATA !== "undefined" || document.readyState !== "loading") start();
  else document.addEventListener("DOMContentLoaded", start, { once: true });
})();
