# Publikt fyndunderlag 2027 (Mellan ås och å)

Detta är ett manuellt granskat publiceringsformat för `docs/data/finds.json`; **ingen import, synk eller åtkomst till privata register är implementerad**. Filen innehåller endast manuellt godkända publika fynd; tomt vänteläge (`status: "not-imported"`) används när ett sådant underlag saknas. Årslistan underhålls separat.

## Sekretessgrind före publicering

1. I det privata, auktoritativa underlaget fastställs projektbehörighet, faktiskt första verifierade fynd per taxon, kronologin och vilka uppgifter som får visas offentligt. Vänta vid osäkerhet. Exportera inte råregistret.
2. Först därefter skrivs endast manuellt godkända publika rader i `finds.json`. Om ett fynd inte får offentliggöras: utelämna hela raden. Om fyndets existens får anges men positionen inte får visas: `publicMapPoint: null`, `positionApproved: false`, `municipality: ""`, `zones: []`, **ingen locality eller annan platsuppgift**. Om även tid/art kan röja en skyddsvärd lokal: utelämna hela raden. Råkoordinater, kommentarer, privata käll-ID:n, EXIF och andra privata fält får aldrig följa med. Firefox/Chrome-filter är inte sekretessskydd: råfilen är offentligt åtkomlig.
3. **Generell lokal för trädgårdsobservationer i Kvidinge:** när ägaren har bekräftat att fyndet är lämpligt att visa på generell nivå, använd alltid tätortens redan märkta centrum `publicMapPoint: [446,576]`, `municipality: "Åstorp"`, `locality: "Kvidinge (generell lokalmarkering)"`; härled inte delområde från den förskjutna platsen. Punkten kommer från den publika kartortsreferensen Kvidinge i det befintliga fältkartunderlaget via dokumenterad affine registrering, inte från en privat adress. Denna generalisering gäller inte skyddsvärda fynd; för dessa gäller punkt 2.
4. `yearFirst` är ett uttryckligt, manuellt, auktoritativt beslut om det **faktiska första verifierade fyndet i projektåret**. Ingen kod beräknar det genom att sortera den publika listan. Ett senare fynd är alltid `false` även om det tidigare faktiska årskrysset är helt utelämnat eller har `publicMapPoint:null`; aldrig främja ett senare fynd. Om första fyndet inte kan fastställas, vänta med publiceringen. En publikt tillåten rad utan kartpunkt kan vara första fyndet, men ingen årskrysspunkt visas.
5. Kör `node tools/validate-public-finds.mjs` på exakt kandidat. Den avvisar okända fält, icke-verifierade/icke-publika rader, ogodkända kartpunkter, dubbletter, inkonsekventa årskryss/datum, platsmetadata för utelämnade punkter och fel projektversion. Detta är en **strukturell kontroll**, inte ett bevis för att en position verkligen är säker eller att den privata kronologin är komplett. Separat mänsklig sak- och integritetsgranskning krävs före varje publicering. Inga syntetiska testfynd i `docs/`.

## Schema

Rot: `schemaVersion:1`, `year:2027`, `boundaryVersion:"MASA-2027-FYRA-V1.0"`, `status:"not-imported"` (endast tom lista) eller `"ready"`, `finds:[]`.

Varje manuellt godkänd rad: `id` (opakt lokalt publikt ID, ej privat referens), `taxonId` (sträng med Dyntaxa-ID), `name` (svenskt artnamn), `date` (YYYY-MM-DD, endast publikt godkänt datum), `order` (unik positiv heltalsordning bland **publika rader**, stigande faktisk observationstid, inte importtid; vid lika datum avgör verifierad privat kronologi, utan att avslöja privata poster), `yearFirst` (boolean), `verified:true`, `visibility:"public"`, `positionApproved` (boolean), `publicMapPoint` (två publikt godkända kartpixlars intervall eller null), `municipality` (Åstorp/Bjuv/Klippan/Svalöv eller tom sträng), `zones` (unik lista ur as/a/overgang), valfri godkänd `locality` (endast om punkt är godkänd). Inga övriga fält. Den strikta tillåtelselistan är en skyddsnivå, inte en automatisk klassificering av känslighet.

## Kartregistrering

Den namnsatta kartan topografi-2027.webp är en bearbetning av Lantmäteriets Kartutskrift (© Lantmäteriet, CC BY 4.0), utskuren längs MASA-2027-FYRA-V1.0 och färgsatt per delområde. Den namnlösa kartan behåller tidigare underlag. Båda är nordorienterade med samma 1800×1919 bildkoordinater. `publicMapPoint` anges **redan i bildens SVG-viewBox**, x åt höger, y nedåt. Ingen GPS-konvertering körs i webbläsaren. Originalrenderarens exakta affine registrering för godkända EPSG:3006-koordinater (E,N):

- E min 370989.99999999994 → x 0.8699149417880108; E max 401370.19526585686 → x 1799.130085058212.
- N min 6200169.999999996 → y 1919; N max 6232589.999999999 → y 0.
- linjär interpolation till kartpixel inom den faktiska axelytan (liten horisontell marginal p.g.a. equal aspect). Kartans mitt → (900,959.5). Projektversionen får inte bytas utan ny registreringskontroll.

Kartans projicerade rutnät har registrerats med 1919 / 32420 pixlar per meter och 0,869915 pixlars vänstermarginal. Kartbilderna ligger lokalt på webbplatsen.

## Visningsregler
Startsidan är en enkel, namnsatt översikt. Bara godkända kartpunkter för faktiskt första verifierade fynd per art visas; synliga årskryss inom tre kalenderdagar räknat från senaste publicerade kryssdatumet ringmarkeras och pulserar. Ingen kartlagerkontroll eller interaktiv artlista där. Fyndsidan innehåller samtliga verifierade publika poster som matchar filtren, med orter/platser, årskryss och övriga fynd påslagna som standard. Kartlagren styr bara kartans godkända punkter; resultatlistan visar alla matchande publika poster och anger om positionen inte visas. Artlistan sammanfattar filtrerade arter och synliga/filtrerade fyndantal, med interaktiva markeringar. Minskad rörelse lämnar en stilla ring på båda kartorna.

Fyndsidan samlar exakt sammanfallande godkända kartpixlar till en lokalpunkt. Punktens radie ökar med antalet visbara fyndposter (inte individer), med tak för att bevara läsbarheten. Fynden är fortfarande separata rader i listan. Spotlight på ett fynd ringmarkerar dess lokalpunkt, inte andra platser. Valet Följ fyndet med zoom är av som standard och visar vid påslag ett ungefär 13 km brett kartutsnitt kring en **godkänd visbar** lokalpunkt; vid dold position, avstängt kartlager eller avmarkerat zoomval återgår kartan till översikt. Bild och SVG omvandlas tillsammans, markörernas storlek kompenseras, och minskad rörelse stänger av zoomövergången.
