# Medicine name lists

`brands.txt` and `generics.txt` are built by `build_list.py` from the Indian Medicine Dataset
(https://github.com/junioralive/Indian-Medicine-Dataset, MIT licence, 253,973 products, fetched 12 Dec 2026 at
commit 7c06a889dc94). Only names are kept: each product's brand name (first word, and first two words) and the names
of its ingredients. No prices, makers or pack sizes.

Used by `server/medicines.js` to notice a medicine name that was probably misheard or misread. It never changes a
name; it only flags one for the doctor or the person to confirm. A name missing from this list is not proof it is
wrong: the list is large but not complete.
