# Publikt fyndunderlag 2027 (Mellan ås och å)

Detta är ett manuellt granskat publiceringsformat för `docs/data/finds.json`; **ingen import, synk eller åtkomst till privata register är implementerad**. Filen i denna releasekandidat är avsiktligt tom (`status: "not-imported"`). Årslistans befintliga separat underhållna statistik ändras inte.

## Sekretessgrind före publicering

1. I det privata, auktoritativa underlaget fastställs projektbehörighet, faktiskt första verifierade fynd per taxon, kronologin och vilka uppgifter som får visas offentligt. Vänta vid osäkerhet. Exportera inte råregistret.
2. Först därefter skrivs endast manuellt godkända publika rader i `finds.json`. Om ett fynd inte får offentliggöras: utelämna hela raden. Om fyndets existens får anges men positionen inte får visas: `publicMapPoint: null`, `positionApproved: false`, `municipality: ""`, `zones: []`, **ingen locality eller annan platsuppgift**. Om även tid/art kan röja en skyddsvärd lokal: utelämna hela raden. Råkoordinater, kommentarer, privata käll-ID:n, EXIF och andra privata fält får aldrig följa med. Firefox/Chrome-filter är inte sekretessskydd: råfilen är offentligt åtkomlig.
3. `yearFirst` är ett uttryckligt, manuellt, auktoritativt beslut om det **faktiska första verifierade fyndet i projektåret**. Ingen kod beräknar det genom att sortera den publika listan. Ett senare fynd är alltid `false` även om det tidigare faktiska årskrysset är helt utelämnat eller har `publicMapPoint:null`; aldrig främja ett senare fynd. Om första fyndet inte kan fastställas, vänta med publiceringen. En publikt tillåten rad utan kartpunkt kan vara första fyndet, men ingen årskrysspunkt visas.
4. Kör `node tools/validate-public-finds.mjs` på exakt kandidat. Den avvisar okända fält, icke-verifierade/icke-publika rader, ogodkända kartpunkter, dubbletter, inkonsekventa årskryss/datum, platsmetadata för utelämnade punkter och fel projektversion. Detta är en **strukturell kontroll**, inte ett bevis för att en position verkligen är säker eller att den privata kronologin är komplett. Separat mänsklig sak- och integritetsgranskning krävs före varje publicering. Inga syntetiska testfynd i `docs/`.

## Schema

Rot: `schemaVersion:1`, `year:2027`, `boundaryVersion:"MASA-2027-FYRA-V1.0"`, `status:"not-imported"` (endast tom lista) eller `"ready"`, `finds:[]`.

Varje manuellt godkänd rad: `id` (opakt lokalt publikt ID, ej privat referens), `taxonId` (sträng med Dyntaxa-ID), `name` (svenskt artnamn), `date` (YYYY-MM-DD, endast publikt godkänt datum), `order` (unik positiv heltalsordning bland **publika rader**, stigande faktisk observationstid, inte importtid; vid lika datum avgör verifierad privat kronologi, utan att avslöja privata poster), `yearFirst` (boolean), `verified:true`, `visibility:"public"`, `positionApproved` (boolean), `publicMapPoint` (två publikt godkända kartpixlars intervall eller null), `municipality` (Åstorp/Bjuv/Klippan/Svalöv eller tom sträng), `zones` (unik lista ur as/a/overgang), valfri godkänd `locality` (endast om punkt är godkänd). Inga övriga fält. Den strikta tillåtelselistan är en skyddsnivå, inte en automatisk klassificering av känslighet.

## Kartregistrering

Båda kartbilderna är 1800×1919 px, från samma ursprungliga EPSG:3006-renderare med identiskt utsnitt, gräns, terräng, vattendrag, vägar och skalstock/kompass. Endast samtliga orts-, plats- och landskapsnamn med deras annoteringar och platsmarkörer slås av. `publicMapPoint` anges **redan i bildens SVG-viewBox**, x åt höger, y nedåt. Ingen GPS-konvertering körs i webbläsaren. Originalrenderarens exakta affine registrering för godkända EPSG:3006-koordinater (E,N):

- E min 370989.99999999994 → x 0.8699149417880108; E max 401370.19526585686 → x 1799.130085058212.
- N min 6200169.999999996 → y 1919; N max 6232589.999999999 → y 0.
- linjär interpolation till kartpixel inom den faktiska axelytan (liten horisontell marginal p.g.a. equal aspect). Kartans mitt → (900,959.5). Projektversionen får inte bytas utan ny registreringskontroll.

Inga nya externa anrop eller kartdetaljer. Kartkrediterna ligger kvar i båda vyerna. Källrenderarens namnsatta output reproducerades byteidentiskt mot den tidigare publicerade kartan. Den namnlösa varianten genererades från samma lager genom att inte rita orter, geografiska textetiketter och besöksplatser.

## Visningsregler
Startsidan är en enkel, namnsatt översikt. Bara godkända kartpunkter för faktiskt första verifierade fynd per art visas; senaste synliga årskrysset ringmarkeras och pulserar kort. Ingen kartlagerkontroll eller interaktiv artlista där. Fyndsidan innehåller samtliga verifierade publika poster som matchar filtren, med orter/platser, årskryss och övriga fynd påslagna som standard. Kartlagren styr bara kartans godkända punkter; resultatlistan visar alla matchande publika poster och anger om positionen inte visas. Artlistan sammanfattar filtrerade arter och synliga/filtrerade fyndantal, med interaktiva markeringar. Minskad rörelse lämnar en stilla ring på båda kartorna.
