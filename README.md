# Kišobran

Vremenska prognoza za telefon (PWA) sa jednim glavnim pitanjem: **da li će padati baš ovde?**
Adresa: https://tr1fa.github.io/Kisobran/

- Presuda u jednoj rečenici, naredna 2 sata na 10 minuta, 48 sati, 10 dana
- Osam nezavisnih modela jedan ispod drugog, da se vidi da li se slažu
- Radar sa animacijom i procena kretanja kiše
- Vetar, UV, vazduh, polen, pritisak, vidljivost, sunce; više sačuvanih mesta

## Kako se računa verovatnoća
Udeo modela koji daju padavine, susedni sati i količina ulaze u logističku regresiju (`core.js`).
Podešena je na osmatranjima sa aerodroma LYBE i LYNI, 1. 1 – 25. 12. 2026. (17.210 sati), sa unakrsnom
proverom po mesecima. Kiša po satu, najnovija prognoza (CSI, više je bolje):

| Izvor | CSI |
|---|---|
| **Kišobran, zajedno** | **0,56** |
| ICON-2I | 0,49 |
| ICON-EU | 0,48 |
| ARPEGE | 0,48 |
| ECMWF | 0,44 |
| GFS | 0,40 |

Ograničenja: podešeno za Srbiju; aerodrom nije isto što i svaka ulica; radar ne vidi najslabiju rosulju;
procena kretanja je najkorisnija za prvih 30 minuta.

## Obaveštenje pre kiše
Supabase funkcija `kisobran` na svakih 10 minuta radi istu računicu (`core.js`) za svaku prijavu i javlja kad kiša
stiže za 10–40 minuta. Čuva se samo adresa za obaveštenja i lokacija na oko 1 km; isključivanje briše oboje.
Posle svake izmene `core.js` pokrenuti i `py tools/server.py deploy`.

## Razvoj
Bez građenja i ključeva. Pri izdanju povećati `CACHE` u `sw.js`.
`py tools/test.py <folder za slike> [adresa]` · `py tools/make_icons.py`

Podaci: Open-Meteo (CC BY 4.0, nekomercijalno), RainViewer (lična upotreba), OpenStreetMap, BigDataCloud. Mapa: Leaflet (BSD-2).
