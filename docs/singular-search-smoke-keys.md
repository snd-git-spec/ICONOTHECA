# Singular-search smoke keys

Use **one theme** selected, result count **24** (or **48**), **all sources**. After pipeline or `MUST_MATCH` changes, spot-check these representative niche keys:

1. `diaspora` — African Diaspora & Vodou  
2. `polynesian` — Polynesian & Pacific  
3. `aboriginal` — Aboriginal & Pacific Islander  
4. `amazonian` — Amazonian & Tropical Forest  
5. `west_african` — West African Art  
6. `ethnographic_illustration` — Ethnographic Illustration  
7. `alchemy` — Alchemy (historical themes)  
8. `manuscripts` — Manuscripts  
9. `mandaean` — Mandaean  
10. `yazidi` — Yazidi  
11. `calima` — Calima (strict bucket guard)  
12. `bactrian` — Bactrian (strict guard)  
13. `nabataean` — Nabataean  
14. `processional_arts` — Processional arts  
15. `etching_revival` — Etching revival  
16. `animals_in_art` — Animals (RECURRING FORMS; bestiary, natural history, equestrian mix)

**Pass:** grid fills close to requested count (allowing dedup), multiple sources in ticker or `FINAL` log.  
**Fail:** empty or &lt; 8 images with no obvious API outage — investigate `MUST_MATCH`, allowlists, and `bucketAdd` for that key.
