# -*- coding: utf-8 -*-
# Catalogue source for scr.library.* : key -> (he, en)
P = 'scr.library.'
C = {}


def add(key, he, en):
    C[P + key] = (he, en)


def plural(key, he_one, he_two, he_other, en_one, en_other):
    add(key + '_one', he_one, en_one)
    add(key + '_two', he_two, en_other)
    add(key + '_other', he_other, en_other)


add('description', 'מצבי דוח שמורים וקבצים שנוצרו בייצוא, במקום אחד.', 'Saved report states and exported files in one place.')
add('viewerNote', 'מצב צפייה: העלאה ומחיקה זמינות לעורכים בלבד.', 'View-only: uploading and deleting are for editors.')
add('meta.states', '{count} מצבים שמורים', '{count} saved states')
add('meta.outputs', '{count} קבצי פלט', '{count} output files')
add('meta.size', '{size} בסך הכול', '{size} in total')

# retention (G9)
add('retention.title', 'קבצי פלט נמחקים אוטומטית', 'Output files are deleted automatically')
add('retention.body', 'קבצים בתיקיית הפלט נמחקים לאחר 30 יום. {next}. מצבים שמורים אינם נמחקים.', 'Files in the outputs folder are deleted after 30 days. {next}. Saved states are never deleted.')
plural('retention.nextIn', 'הקובץ הקרוב ביותר נמחק בעוד יום אחד', 'הקובץ הקרוב ביותר נמחק בעוד {count} ימים', 'הקובץ הקרוב ביותר נמחק בעוד {count} ימים', 'The next file is deleted in 1 day', 'The next file is deleted in {count} days')
add('retention.generic', 'קבצי פלט שייווצרו ייבדקו ויימחקו אוטומטית אחרי 30 יום. מצבים שמורים נשארים עד שתמחקו אותם.', 'Output files you generate are deleted automatically after 30 days. Saved states stay until you delete them.')
plural('daysLeft', 'נמחק מחר', 'נשארו {count} ימים', 'נשארו {count} ימים', '1 day left', '{count} days left')

# tabs, filters
add('tabs', 'סוגי קבצים', 'File kinds')
add('tab.outputs', 'קבצי פלט', 'Outputs')
add('tab.states', 'מצבים שמורים', 'Saved states')
add('search', 'חיפוש בספרייה', 'Search the library')
add('searchPlaceholder', 'שם קובץ או מוצר', 'File name or product')
add('typeFilter', 'סינון לפי סוג', 'Filter by type')
add('type.all', 'כל הסוגים', 'All types')
add('type.state', 'מצב שמור', 'Saved state')
add('type.json', 'JSON', 'JSON')
add('type.pdf', 'PDF', 'PDF')
add('type.zip', 'ZIP', 'ZIP')
add('type.html', 'HTML', 'HTML')
add('type.csv', 'CSV', 'CSV')
add('type.xlsx', 'XLSX', 'XLSX')
add('count', 'מוצגים {shown} מתוך {total}', 'Showing {shown} of {total}')
add('clearFilters', 'ניקוי סינון', 'Clear filters')
add('noMatchTitle', 'לא נמצאו קבצים', 'No files found')
add('noMatchHint', 'נסו חיפוש אחר או הסירו את סינון הסוג.', 'Try another search or remove the type filter.')
add('emptyOutputsTitle', 'אין קבצי פלט', 'No output files')
add('emptyOutputsHint', 'קובץ שתייצאו בשלב הייצוא יופיע כאן למשך 30 יום.', 'A file you export in the Export step shows here for 30 days.')
add('emptyStatesTitle', 'אין מצבים שמורים', 'No saved states')
add('emptyStatesHint', 'שמירה בשרת או העלאת קובץ JSON תוסיף מצב לכאן.', 'Saving to the server or uploading a JSON file adds a state here.')
add('emptyAll', 'הספרייה ריקה. העלו קובץ, או שמרו מצב מתוך שלב הייצוא.', 'The library is empty. Upload a file, or save a state from the Export step.')

# columns and rows
add('col.name', 'שם הקובץ', 'File name')
add('col.product', 'מוצר', 'Product')
add('col.date', 'תאריך', 'Date')
add('col.size', 'גודל', 'Size')
add('col.retention', 'זמן שנותר', 'Time left')
add('col.actions', 'פעולות', 'Actions')
add('select', 'בחירת {name}', 'Select {name}')
add('load', 'טעינה', 'Load')
add('loadAria', 'טעינת המצב {name}', 'Load the state {name}')
add('download', 'הורדה', 'Download')
add('downloadAria', 'הורדת {name}', 'Download {name}')
add('deleteAria', 'מחיקת {name}', 'Delete {name}')
add('downloading', 'מוריד את {name} (הדגמה)', 'Downloading {name} (mock)')

# actions
add('loadTitle', 'לטעון את המצב הזה?', 'Load this state?')
add('loadBody', 'המצב "{name}" יחליף את הדוח הנוכחי. טיוטה שלא נשמרה תאבד.', 'The state "{name}" replaces the current report. An unsaved draft is lost.')
add('loaded', 'המצב נטען: {name}', 'State loaded: {name}')
add('deleteTitle', 'למחוק את הקובץ?', 'Delete this file?')
add('deleteBody', 'הקובץ "{name}" יימחק מהשרת.', 'The file "{name}" is deleted from the server.')
add('deleteStateHint', 'מצב שמור לא ניתן לשחזור אחרי המחיקה.', 'A saved state cannot be recovered after deleting.')
add('deleteOutputHint', 'אפשר ליצור את הקובץ מחדש מהדוח בשלב הייצוא.', 'You can generate the file again from the report in the Export step.')
add('deleted', 'נמחק: {name}', 'Deleted: {name}')
add('bulk.label', 'פעולות על הנבחרים', 'Actions on the selection')
add('bulk.selected', '{count} נבחרו', '{count} selected')
add('bulk.delete', 'מחיקת הנבחרים', 'Delete selected')
add('bulk.clear', 'ביטול בחירה', 'Clear selection')
add('bulkDeleteTitle', 'למחוק {count} קבצים?', 'Delete {count} files?')
add('bulkDeleteBody', 'הקבצים הנבחרים יימחקו מהשרת ולא ניתן יהיה לשחזר מצבים שמורים שביניהם.', 'The selected files are deleted from the server; saved states among them cannot be recovered.')
add('bulkDeleteYes', 'מחיקת {count} קבצים', 'Delete {count} files')
add('bulkDeleted', '{count} קבצים נמחקו', '{count} files deleted')

# upload + side
add('upload.title', 'העלאת קובץ', 'Upload a file')
add('upload.subtitle', 'JSON של מצב דוח, או CSV של ממצאים לייבוא.', 'A report-state JSON, or a CSV of findings to import.')
add('upload.hint', 'JSON או CSV, עד 20MB', 'JSON or CSV, up to 20MB')
add('upload.rejected', 'הקובץ נדחה: סוג או גודל לא נתמכים.', 'File rejected: unsupported type or size.')
add('uploaded', '{count} קבצים הועלו', '{count} files uploaded')
add('keep.title', 'מה נשמר ולכמה זמן', 'What is kept and for how long')
add('keep.states', 'מצבים שמורים: ללא הגבלת זמן, עד שתמחקו.', 'Saved states: kept indefinitely until you delete them.')
add('keep.outputs', 'קבצי פלט (PDF, ZIP, HTML, CSV, XLSX): 30 יום מרגע היצירה.', 'Output files (PDF, ZIP, HTML, CSV, XLSX): 30 days from creation.')
add('keep.tip', 'להורדה מאוחרת יותר, הורידו את הקובץ לפני שהספירה מגיעה לשבעה ימים.', 'To keep a file longer, download it before the countdown reaches seven days.')
