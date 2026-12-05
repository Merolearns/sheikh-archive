#!/usr/bin/env python3
"""Build book-categories.json from the audit classification.tsv (Dec 4, 2026).

Audit wins: 12 primary categories, per-work subcategory + tags + confidence
come verbatim from classification.tsv. This script only adds stable ids and
Arabic display labels for subcategories/tags (the audit gives Arabic names
for the 12 primaries; subcategory/tag Arabic labels are translations of the
audit's English labels, recorded here for review). Asserts the audit counts.
"""
import csv, json, pathlib, re, collections

HERE = pathlib.Path(__file__).parent
ROWS = list(csv.DictReader(open(HERE / "classification.tsv", encoding="utf-8"), delimiter="\t"))

CATS = [
    ("quran", "Qur'an & Tafsir", "القرآن والتفسير",
     "Works whose subject is the Qur'an itself: surah-by-surah reflections, memorization programme, recitation science, grammatical analysis, and Qur'an virtues."),
    ("hadith", "Hadith & Sunna", "الحديث والسنة",
     "Hadith collections and sciences: the Qudsi hadith sermons, Shamail commentary, the Messenger Speaks narrations, Sunna landmarks, and the Bayquniyya hadith-science poem."),
    ("aqidah", "Aqidah & Iman", "العقيدة والإيمان",
     "Creed and faith: the Names of Allah, faith sermons, and the Tawhid/Iman parts of the Mawsu'at commentary (classified by content; the series title names the fiqh encyclopedia it comments on)."),
    ("fiqh", "Fiqh & Usul al-Fiqh", "الفقه وأصول الفقه",
     "Legal works: the PhD on marital separation and its chapter editions, facilitated marriage fiqh, zakat Q&A, usul lessons, and the AMJA marital-problems paper."),
    ("seerah", "Seerah & the Prophet ﷺ", "السيرة النبوية",
     "The Prophet life and example: seerah sermons and reflections, how he treated people, the Good Example, battles, lineage, and Hijra sermons."),
    ("prophets", "Prophets, Companions & History", "الأنبياء والصحابة",
     "Prophets stories (including Moses), Companions sermons, those given glad tidings of Paradise, and the ethics of victory in the Companions generation."),
    ("family", "Family & Marriage", "الأسرة والزواج",
     "Family life as subject: family and upbringing sermons and the marital-betrayal counsel book. Marriage law sits in Fiqh with a Family tag."),
    ("worship", "Worship & Sacred Seasons", "العبادات والمواسم",
     "Worship and the sacred calendar: Ramadan books and sermons, Taraweeh, Hajj, Rajab, Sha'ban, general worship sermons, and beginning-of-year sermons."),
    ("tazkiya", "Tazkiya, Manners & Spirituality", "التزكية والأخلاق",
     "Purification, character, supplication, reliance, the means of divine success, and lessons from al-Manfaluti Al-Fadila."),
    ("dawa", "Da'wa, Society & the Ummah", "الدعوة والمجتمع",
     "Da'wa and reform sermons, Ummah issues, society and the Muslim in the West, the MAS LA convention lessons and leadership talks, and the general Friday sermons (contents verified: Ummah, Aqsa, Egypt, Muslim in the West, death)."),
    ("death", "Death & the Hereafter", "الموت والآخرة",
     "Death and afterlife sermons and the seven-shaded hadith sermons."),
    ("qa", "Q&A & Reference", "الأسئلة والمراجع",
     "The compiled question-and-answer reference (807 questions in 15 chapters). Subject Q&A such as Zakat sits in its subject category with a Q&A tag."),
]
CAT_BY_EN = {en: cid for cid, en, ar, d in CATS}
EXPECTED = {"quran": 24, "hadith": 18, "aqidah": 15, "fiqh": 20, "seerah": 21,
            "prophets": 17, "family": 5, "worship": 33, "tazkiya": 16,
            "dawa": 19, "death": 6, "qa": 1}

SUB_AR = {
    "Ramadan": "رمضان",
    "Marriage & divorce law": "فقه الزواج والطلاق",
    "Prophetic conduct & example": "أخلاق النبي ﷺ وقدوته",
    "Surah reflections": "خواطر السور",
    "Stories of the Prophets": "قصص الأنبياء",
    "Seerah sermons & reflections": "خطب السيرة وخواطرها",
    "MAS LA & leadership": "مؤتمر MAS LA والقيادة",
    "Rajab & Sha'ban": "رجب وشعبان",
    "Issues of the Ummah": "قضايا الأمة",
    "Glad tidings & victory ethics": "المبشرون وأخلاق النصر",
    "Shamail (Prophet's characteristics)": "شمائل النبي ﷺ",
    "Tajwid": "التجويد",
    "Qur'an memorization": "حفظ القرآن",
    "Names & Attributes of Allah": "أسماء الله وصفاته",
    "Creed commentaries": "شروح العقيدة",
    "Manners": "الأخلاق",
    "Family & upbringing sermons": "خطب الأسرة والتربية",
    "New year & occasions": "أول العام والمناسبات",
    "Faith & Tawhid": "الإيمان والتوحيد",
    "Purification of the soul": "تزكية النفوس",
    "Hajj": "الحج",
    "Qudsi hadith": "الحديث القدسي",
    "Da'wa & reform": "الدعوة والإصلاح",
    "Seven shaded by Allah": "سبعة يظلهم الله",
    "Companions": "الصحابة",
    "Worship sermons": "خطب العبادات",
    "Muslim in the West": "المسلم في الغرب",
    "Death & the Hereafter sermons": "خطب الموت والآخرة",
    "Hijra": "الهجرة",
    "Adab literature lessons": "دروس الأدب (الفضيلة)",
    "Prophetic narrations": "أحاديث النبي ﷺ عن نفسه",
    "Resolve & reliance": "العزم والتوكل",
    "I'rab & Qur'anic language": "إعراب القرآن ولغته",
    "Du'a": "الدعاء",
    "Sunna landmarks": "معالم السنة",
    "Hadith sciences": "علوم الحديث",
    "Usul al-Fiqh": "أصول الفقه",
    "Marital problems & counsel": "مشكلات الحياة الزوجية",
    "Fatwa Q&A (807 questions)": "أسئلة وفتاوى (٨٠٧ مسائل)",
    "Family fiqh research": "بحوث فقه الأسرة",
    "Virtues of the Qur'an": "فضائل القرآن",
    "Zakat": "الزكاة",
    "Battles (ghazawat)": "الغزوات",
    "Lineage": "النسب",
    "Means of tawfiq": "أسباب التوفيق",
}

# audit tag text -> (id, Arabic label)
TAG_MAP = {
    "Friday sermons": ("khutab", "خطب الجمعة"),
    "Family": ("family", "الأسرة"),
    "Seerah": ("seerah", "السيرة"),
    "PhD chapters": ("phd-chapters", "فصول رسالة الدكتوراه"),
    "society": ("society", "المجتمع"),
    "parts": ("parts", "أجزاء"),
    "levels 1-2": ("levels-1-2", "المستويان الأول والثاني"),
    "Juz an-Naba": ("juz-naba", "جزء النبأ"),
    "Juz al-Mulk": ("juz-mulk", "جزء الملك"),
    "tajwid": ("tajwid", "التجويد"),
    "meanings": ("meanings", "المعاني"),
    "parts 1-2": ("parts-1-2", "الجزآن الأول والثاني"),
    "household": ("household", "البيت النبوي"),
    "commentary on al-Munajjid": ("munajjid", "شرح على كتاب المنجد"),
    "Mawsu'at al-Fiqh commentary": ("mawsuat", "شرح موسوعة الفقه الإسلامي"),
    "Tawhid": ("tawhid", "التوحيد"),
    "tawhid": ("tawhid", "التوحيد"),
    "Iman": ("iman", "الإيمان"),
    "Ramadan 2022 / 1443H": ("ramadan-2022", "رمضان ٢٠٢٢ / ١٤٤٣هـ"),
    "mixed lessons, stories, fiqh, sermons": ("mixed", "دروس وقصص وفقه وخطب"),
    "Fiqh": ("fiqh", "الفقه"),
    "educational reflections": ("edu-reflections", "وقفات تربوية"),
    "al-Fatiha": ("fatiha", "سورة الفاتحة"),
    "parenting": ("parenting", "التربية"),
    "Muharram": ("muharram", "محرم"),
    "Ashura": ("ashura", "عاشوراء"),
    "qadar": ("qadar", "القدر"),
    "Hadith": ("hadith", "الحديث"),
    "lessons": ("lessons", "دروس"),
    "History": ("history", "التاريخ"),
    "convention collection": ("convention", "دروس المؤتمر"),
    "3 lessons": ("three-lessons", "ثلاثة دروس"),
    "al-Manfaluti Al-Fadila commentary": ("fadila", "شرح الفضيلة للمنفلوطي"),
    "towards a happy Muslim family": ("happy-family", "نحو أسرة مسلمة سعيدة"),
    "complete book": ("complete", "الكتاب الكامل"),
    "Ramadan 2024 / 1445H": ("ramadan-2024", "رمضان ٢٠٢٤ / ١٤٤٥هـ"),
    "following the Prophet example and character": ("example", "الاقتداء بالنبي ﷺ وأخلاقه"),
    "Paradise": ("paradise", "الجنة"),
    "Companions generation": ("companions-gen", "جيل الصحابة"),
    "Taraweeh reflections 2025": ("taraweeh-2025", "خواطر التراويح ٢٠٢٥"),
    "Makki period": ("makki", "الفترة المكية"),
    "MAS LA Lecture One": ("masla-one", "محاضرة MAS LA الأولى"),
    "grammar": ("grammar", "النحو والإعراب"),
    "supplication": ("dua", "الدعاء"),
    "commentary": ("commentary", "شرح"),
    "Bayquniyya poem": ("bayquniyya", "المنظومة البيقونية"),
    "general Friday sermons": ("general-khutab", "خطب جمعة عامة"),
    "Aqsa": ("aqsa", "الأقصى"),
    "Egypt": ("egypt", "مصر"),
    "death": ("death", "الموت"),
    "al-Kahf 18:27": ("kahf-1827", "الكهف ١٨:٢٧"),
    "single Friday sermon": ("single-khutba", "خطبة جمعة واحدة"),
    "dinner reflections": ("dinner", "خواطر العشاء"),
    "beginners": ("beginners", "للمبتدئين"),
    "four madhhabs compared": ("madhhabs", "مقارنة المذاهب الأربعة"),
    "Moses": ("moses", "موسى عليه السلام"),
    "al-Kahf": ("kahf", "سورة الكهف"),
    "marital betrayal": ("betrayal", "الخيانة الزوجية"),
    "prevention": ("prevention", "الوقاية"),
    "treatment": ("treatment", "العلاج"),
    "Lecture Two full lesson": ("lecture2-full", "المحاضرة الثانية: الدرس الكامل"),
    "Lecture Two talk script": ("lecture2-script", "المحاضرة الثانية: نص الكلمة"),
    "PhD dissertation": ("phd", "رسالة دكتوراه"),
    "15 chapters": ("chapters-15", "١٥ بابًا"),
    "compiled by Amr Mahmoud": ("compiled-amr", "جمع وإعداد عمرو محمود"),
    "AMJA paper": ("amja", "بحث مجمع فقهاء الشريعة"),
    "Friday sermon text": ("khutba-text", "نص خطبة جمعة"),
    "al-Ikhlas": ("ikhlas", "سورة الإخلاص"),
    "al-Falaq": ("falaq", "سورة الفلق"),
    "an-Nas": ("nas", "سورة الناس"),
    "Q&A": ("qa", "أسئلة وأجوبة"),
    "Badr": ("badr", "بدر"),
    "Uhud": ("uhud", "أحد"),
    "Hamra al-Asad": ("hamra", "حمراء الأسد"),
    "Rabi al-Awwal lessons": ("rabi", "دروس ربيع الأول"),
    "35 channel lessons": ("channel-35", "٣٥ درسًا من القناة"),
}

def slug(s):
    s = s.lower().replace("'", "").replace("’", "")
    s = re.sub(r"[^a-z0-9]+", "-", s).strip("-")
    return s

def main():
    assert len(ROWS) == 195, len(ROWS)
    assignments = {}
    sub_seen = {}  # (cat_id, sub_en) -> sub_id
    tag_seen = {}  # tag_id -> (en, ar)
    work_counts = collections.Counter()
    conf_counts = collections.Counter()
    for r in ROWS:
        cid = CAT_BY_EN[r["primary_category"]]
        assert r["primary_category_ar"] == dict((c[0], c[2]) for c in CATS)[cid], r
        sub_en = r["subcategory"].strip()
        assert sub_en in SUB_AR, f"untranslated subcategory {sub_en!r}"
        sub_id = slug(sub_en)
        sub_seen[(cid, sub_en)] = sub_id
        tags = []
        for t in r["tags"].split(";"):
            t = t.strip()
            if not t:
                continue
            assert t in TAG_MAP, f"unmapped audit tag {t!r}"
            tid, tar = TAG_MAP[t]
            # canonical English label: first-seen audit spelling, title-cased only for Tawhid dup
            en = "Tawhid" if tid == "tawhid" else t
            tag_seen[tid] = (en, tar)
            if tid not in tags:
                tags.append(tid)
        work_counts[cid] += 1
        conf_counts[r["confidence"]] += 1
        for bid in [b.strip() for b in r["book_ids"].split(",")]:
            assert bid not in assignments, bid
            assignments[bid] = {
                "primary": cid,
                "subcategory": sub_id,
                "tags": tags,
                "confidence": r["confidence"],
                "work": r["id"],
            }
    assert dict(work_counts) == EXPECTED, (dict(work_counts), EXPECTED)
    assert conf_counts == {"high": 156, "medium": 33, "low": 6}, conf_counts
    assert len(assignments) == 198, len(assignments)

    cats_out = []
    for cid, en, ar, definition in CATS:
        subs = [{"id": sid, "en": sen, "ar": SUB_AR[sen]}
                for (c, sen), sid in sorted(sub_seen.items()) if c == cid]
        # keep audit taxonomy subcategory order as in taxonomy.md listing order:
        cats_out.append({"id": cid, "en": en, "ar": ar, "definition_en": definition,
                         "works": EXPECTED[cid], "subcategories": subs})
    tags_out = [{"id": tid, "en": en, "ar": ar} for tid, (en, ar) in sorted(tag_seen.items())]
    data = {
        "generated": "2026-12-04",
        "source": "audit classification.tsv (195 works); Arabic subcategory/tag labels translated from the audit English labels in build_categories.py",
        "rule": "one primary category per work (audit taxonomy, 12 primaries); subcategory + tags carry form/secondary subjects; all language editions and parts of a work share the primary",
        "categories": cats_out,
        "tags": tags_out,
        "assignments": assignments,
        "held": {
            "book-38": {"status": "held: authorship unconfirmed", "provisional_primary": "dawa"},
            "book-66": {"status": "held: authorship unconfirmed", "provisional_primary": "dawa"},
        },
    }
    out = HERE / "book-categories.json"
    out.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"wrote {out}: 12 categories, {len(tags_out)} tags, {len(assignments)} assignments")
    print("works:", dict(work_counts))
    print("confidence:", dict(conf_counts))

if __name__ == "__main__":
    main()
