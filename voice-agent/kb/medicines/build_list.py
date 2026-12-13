# Builds the medicine name lists from the open Indian Medicine Dataset (github.com/junioralive/Indian-Medicine-Dataset,
# MIT licence, 253,973 products). Only names are kept: brand names and the names of what they contain.
#   python3 -I kb/medicines/build_list.py <path to indian_medicine_data.csv>
import csv, re, sys, os
src = sys.argv[1]; out = os.path.dirname(os.path.abspath(__file__))
FORMS = {'tablet','tablets','tab','capsule','capsules','cap','syrup','suspension','injection','inj','drops','drop','cream','gel','ointment','lotion','solution','powder','sachet','spray','inhaler','respules','rotacaps','oral','eye','ear','nasal','soap','shampoo','kit','infusion','granules','liquid','paste','expectorant','linctus','dt','sr','xr','er','cr','mr','od','ds','md','forte','plus','junior','kid','kids','paediatric','pediatric','dry','for','mouth','wash','face','skin','dusting','vaginal','pessary','suppository','strip','new','mg','ml','mcg','gm','iu'}
from collections import Counter
brands, generics = Counter(), set()
with open(src, newline='', encoding='utf-8') as f:
    for row in csv.DictReader(f):
        words = re.sub(r'[^a-z0-9 ]+', ' ', row['name'].lower()).split()
        core = []
        for w in words:
            if re.fullmatch(r'\d+(\.\d+)?[a-z]*', w) or w in FORMS: break
            core.append(w)
        if core and len(core[0]) >= 3:
            brands[core[0]] += 1
            if len(core) > 1: brands[' '.join(core[:2])] += 1
        for c in (row.get('short_composition1') or '', row.get('short_composition2') or ''):
            g = re.sub(r'\(.*?\)', ' ', c.lower()); g = re.sub(r'[^a-z ]+', ' ', g).strip()
            if 3 <= len(g) <= 40: generics.add(re.sub(r'\s+', ' ', g))
# each line: name, a tab, and how many products carry it (a rough measure of how common the name is)
open(os.path.join(out, 'brands.txt'), 'w').write('\n'.join(f'{b}\t{n}' for b, n in sorted(brands.items())) + '\n')
open(os.path.join(out, 'generics.txt'), 'w').write('\n'.join(sorted(generics)) + '\n')
print(len(brands), 'brand names,', len(generics), 'ingredient names')
