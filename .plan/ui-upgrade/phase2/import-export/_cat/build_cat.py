# -*- coding: utf-8 -*-
import glob, importlib.util, json, os, sys
here = os.path.dirname(os.path.abspath(__file__))
out_dir = os.path.abspath(os.path.join(here, '..', '..', '..', '..', '..', 'frontend', 'src', 'i18n'))
merged = {}
for path in sorted(glob.glob(os.path.join(here, 'cat_*.py'))):
    spec = importlib.util.spec_from_file_location(os.path.basename(path)[:-3], path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    for k, v in mod.C.items():
        if k in merged:
            sys.exit('duplicate key ' + k)
        merged[k] = v
he = {k: v[0] for k, v in merged.items()}
en = {k: v[1] for k, v in merged.items()}
for lang, data in (('he', he), ('en', en)):
    target = os.path.join(out_dir, 'screens-import-export.%s.json' % lang)
    tmp = target + '.tmp'
    with open(tmp, 'w', encoding='utf-8', newline='\n') as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
        f.write('\n')
    os.replace(tmp, target)
print(len(merged), 'keys')
