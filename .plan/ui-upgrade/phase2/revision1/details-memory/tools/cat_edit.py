"""One-off catalogue edit for the memory revision (kept for the record). Run from frontend/: python3 <this file>."""
import json, collections


def load(p):
    return json.load(open(p, encoding='utf-8', newline=''), object_pairs_hook=collections.OrderedDict)


def save(p, d):
    s = json.dumps(d, ensure_ascii=False, indent=2) + '\n'
    open(p, 'w', encoding='utf-8', newline='').write(s.replace('\n', '\r\n'))


PROD_REMOVE = ['scr.product-memory.toast.bulk', 'scr.product-memory.bulk.region', 'scr.product-memory.bulk.selected', 'scr.product-memory.bulk.removeStale', 'scr.product-memory.bulk.onlyStale', 'scr.product-memory.bulk.clear', 'scr.product-memory.bulk.selectStale', 'scr.product-memory.bulk.title', 'scr.product-memory.bulk.body', 'scr.product-memory.bulk.note', 'scr.product-memory.bulk.confirm']
GOV_REMOVE = ['scr.gov-memory.removeStale', 'scr.gov-memory.bulk.label', 'scr.gov-memory.bulk.selected', 'scr.gov-memory.bulk.remove', 'scr.gov-memory.remove.title', 'scr.gov-memory.remove.body', 'scr.gov-memory.remove.more', 'scr.gov-memory.remove.confirm', 'scr.gov-memory.toast.removed', 'scr.gov-memory.filter.loose']


def plural(base, one, many):
    return [(f'{base}_one', one), (f'{base}_two', many), (f'{base}_other', many)]


NEW = {
    'he': collections.OrderedDict(
        [('scr.memory-ui.filter.all', 'הכול'), ('scr.memory-ui.bulk.region', 'פעולות על הרשומות שנבחרו')]
        + plural('scr.memory-ui.bulk.selected', 'נבחרה רשומה אחת', 'נבחרו {count} רשומות')
        + plural('scr.memory-ui.bulk.remove', 'הסרת הרשומה שנבחרה', 'הסרת {count} רשומות שנבחרו')
        + [('scr.memory-ui.bulk.clear', 'ניקוי הבחירה'), ('scr.memory-ui.bulk.selectMatching', 'בחירת כל {count} הרשומות התואמות לסינון'), ('scr.memory-ui.bulk.allMatching', 'כל הרשומות התואמות לסינון נבחרו')]
        + plural('scr.memory-ui.confirm.title', 'להסיר רשומה אחת מהזיכרון?', 'להסיר {count} רשומות מהזיכרון?')
        + [('scr.memory-ui.confirm.summary', 'בבחירה: {parts}.'), ('scr.memory-ui.confirm.sep', ', ')]
        + plural('scr.memory-ui.confirm.part.stale', 'רשומה אחת לא עדכנית', '{count} לא עדכניות')
        + plural('scr.memory-ui.confirm.part.active', 'רשומה אחת פעילה', '{count} פעילות')
        + plural('scr.memory-ui.confirm.part.tempConsumed', 'רשומה אחת זמנית שנוצלה', '{count} זמניות שנוצלו')
        + [('scr.memory-ui.confirm.more', 'ועוד {count} רשומות')]
        + plural('scr.memory-ui.confirm.activeWarning', 'רשומה אחת מהן פעילה: הממצא שלה יופיע שוב כפעיל בדוח הבא, ללא ההחרגה וללא הסיבה שנשמרה, ויספר בציון הסיכון.', '{count} מהן פעילות: הממצאים שלהן יופיעו שוב כפעילים בדוח הבא, ללא ההחרגה וללא הסיבה שנשמרה, ויספרו בציון הסיכון.')
        + [('scr.memory-ui.confirm.lowRisk', 'הסיכון נמוך: הרשומות לא נראו בסריקה האחרונה או כבר נוצלו פעם אחת. אם ממצא תואם יחזור, הוא יופיע כפעיל.')]
        + plural('scr.memory-ui.confirm.confirm', 'הסרת הרשומה', 'הסרת {count} רשומות')
        + plural('scr.memory-ui.cleanup.text', 'רשומה אחת לא נראתה בסריקה האחרונה (לא עדכנית).', '{count} רשומות לא נראו בסריקה האחרונה (לא עדכניות).')
        + [('scr.memory-ui.cleanup.hint', 'אפשר לעבור עליהן ולהסיר את מה שכבר לא רלוונטי. דבר לא יוסר לפני אישור.'), ('scr.memory-ui.cleanup.review', 'בדיקת הרשומות הלא עדכניות'), ('scr.memory-ui.cleanup.dismiss', 'הסתרת ההצעה')]
        + plural('scr.memory-ui.toast.removed', 'הרשומה הוסרה', 'הוסרו {count} רשומות')
    ),
    'en': collections.OrderedDict(
        [('scr.memory-ui.filter.all', 'All'), ('scr.memory-ui.bulk.region', 'Actions on the selected entries')]
        + plural('scr.memory-ui.bulk.selected', '1 entry selected', '{count} entries selected')
        + plural('scr.memory-ui.bulk.remove', 'Remove 1 selected', 'Remove {count} selected')
        + [('scr.memory-ui.bulk.clear', 'Clear selection'), ('scr.memory-ui.bulk.selectMatching', 'Select all {count} matching the filter'), ('scr.memory-ui.bulk.allMatching', 'All entries matching the filter are selected')]
        + plural('scr.memory-ui.confirm.title', 'Remove 1 entry from memory?', 'Remove {count} entries from memory?')
        + [('scr.memory-ui.confirm.summary', 'In the selection: {parts}.'), ('scr.memory-ui.confirm.sep', ', ')]
        + plural('scr.memory-ui.confirm.part.stale', '1 stale', '{count} stale')
        + plural('scr.memory-ui.confirm.part.active', '1 active', '{count} active')
        + plural('scr.memory-ui.confirm.part.tempConsumed', '1 temporary-consumed', '{count} temporary-consumed')
        + [('scr.memory-ui.confirm.more', 'and {count} more entries')]
        + plural('scr.memory-ui.confirm.activeWarning', '1 of them is active: its finding will reappear as active in the next report, with no exclusion and no saved reason, and will count in the risk score.', '{count} of them are active: their findings will reappear as active in the next report, with no exclusion and no saved reason, and will count in the risk score.')
        + [('scr.memory-ui.confirm.lowRisk', 'Low risk: these entries were not seen in the last scan or were already used once. If a matching finding returns, it will appear as active.')]
        + plural('scr.memory-ui.confirm.confirm', 'Remove entry', 'Remove {count} entries')
        + plural('scr.memory-ui.cleanup.text', '1 entry was not seen in the last scan (stale).', '{count} entries were not seen in the last scan (stale).')
        + [('scr.memory-ui.cleanup.hint', 'Review them and remove what is no longer relevant. Nothing is removed before you confirm.'), ('scr.memory-ui.cleanup.review', 'Review stale entries'), ('scr.memory-ui.cleanup.dismiss', 'Dismiss the suggestion')]
        + plural('scr.memory-ui.toast.removed', 'Entry removed', '{count} entries removed')
    ),
}
GOV_CHANGE = {'he': {'scr.gov-memory.status.stale': 'לא עדכני', 'scr.gov-memory.status.tempConsumed': 'זמני נוצל'}, 'en': {'scr.gov-memory.status.tempConsumed': 'Temporary consumed'}}

for lang in ('he', 'en'):
    p = f'src/i18n/screens-products.{lang}.json'
    d = load(p)
    for k in PROD_REMOVE:
        d.pop(k, None)
    d.update(NEW[lang])
    save(p, d)
    p = f'src/i18n/screens-governance-admin.{lang}.json'
    d = load(p)
    for k in GOV_REMOVE:
        d.pop(k, None)
    d.update(GOV_CHANGE[lang])
    save(p, d)
print('ok')
