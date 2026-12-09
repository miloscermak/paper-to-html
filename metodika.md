# Paper-to-html: interaktivní HTML sumarizace vědecké studie

Verze 1.0.0. Společná metodika Miloše Čermáka pro převod vědecké studie do jednoho soběstačného, plně offline klikacího HTML souboru pro vzdělané čtenáře mimo obor. Spojuje redakční minimalismus (styl Vědci zjistili) s vrstveným čtením, interaktivními daty a ověřitelnými citacemi z původního textu. Tento soubor je jediný udržovaný originál pravidel; konkrétní aplikace jej načítají nebo používají výslovně dodanou kopii. Konkrétní zadání uživatele má přednost před výchozími volbami.

## Kdy postup použít

- Uživatel pošle URL, PDF nebo plný text vědecké studie a chce z ní klikací nebo interaktivní HTML sumarizaci.
- Uživatel chce popularizační webovou verzi odborného článku či preprintu pro vzdělanou veřejnost mimo obor.
- Uživatel přímo zmíní paper-to-html.

Pro běžný popularizační článek o studii (text, ne web) slouží science-journalism, pro krátké shrnutí sumarizace.

## 1. Plný text a ověřená data

Než napíšeš první řádek HTML, získej plný text studie, ne jen abstrakt nebo úryvek z vyhledávače. Když načítání stránky skončí před výsledky nebo tabulkami, dočti zbývající části (Results, tabulky, Discussion, Limitations, přílohy). Každé číslo v HTML musí pocházet z primárního textu.

Když plný text dostupný není (paywall, jen abstrakt), zastav se a požádej uživatele o PDF. Z abstraktu stránku nestav.

Zkontroluj také:

- jestli studie nebyla stažena nebo opravena (retraction, erratum, correction),
- u preprintu, jestli mezitím nevyšla recenzovaná verze; pokud ano, pracuj s ní a uveď to.

Vytáhni tyto bloky:

- **Metadata:** přesný název, autoři, instituce, časopis nebo preprintový server, datum publikace, DOI a přímý odkaz, stav recenzního řízení.
- **Jádro a kontext:** hlavní zjištění ve dvou až třech větách a srovnání, co se vědělo před touto prací a co nového přináší.
- **Metodika:** tři až čtyři logické kroky (výběr vzorku, sběr dat, velikost vzorku N, analytická metoda, statistická spolehlivost, kontrolní skupina).
- **Klíčová data:** přesná čísla z tabulek a výsledků vhodná pro jeden až tři přehledné grafy (rozložení skóre, srovnání skupin, struktura vzorku). U každého si poznamenej, odkud je (tabulka, obrázek, oddíl).
- **Hlavní vzorce nebo závěry:** tři až pět témat, faktorů nebo kategorií s konkrétními příklady ze studie.
- **Skeptický filtr:** limity přiznané autory odděleně od poznámek zvenku (složení vzorku, korelace vs. kauzalita, financování, chybějící měření skutečného chování).
- **Dopady a otázky:** konkrétní přenos do praxe pro tři různé perspektivy a tři otevřené otázky.

## 2. Architektura a interaktivita (vrstvené čtení)

Každý interaktivní prvek musí buď zjednodušit odborný pojem, ukázat důkaz v datech, nebo změnit úhel pohledu. Samoúčelné widgety ne.

Výchozí struktura stránky:

- **Sticky horní lišta:** název projektu (Vědci zjistili, pokud uživatel neurčí jinak), tenký 2px ukazatel postupu čtení a kotvové odkazy na sekce.
- **Hlavička a KPI proužek:** srozumitelný redakční titulek, původní název studie v citačním boxu s odkazem, odznak typu publikace (Recenzovaná studie, Preprint) a tři až čtyři klikací KPI karty s nejdůležitějšími čísly, které po kliknutí skočí na příslušný graf.
- **01 Jádro a kontext:** úvod s klikacími podtrženými pojmy (vysvětlující box se otevře přímo pod odstavcem), tlačítky [citace] a dvousloupcovým boxem „Předtím a teď“.
- **02 Metodika:** klikací schéma o třech až čtyřech krocích s detailním panelem pod ním a rozbalovací částí „Pod kapotou“ pro náročnější čtenáře (kritéria, statistika, definice).
- **03 Data:** záložkový prohlížeč (dva až tři pohledy podle dat ve studii) s čistými CSS/SVG grafy, filtry skupin a klikacím inspektorem detailu.
- **04 Klíčová zjištění:** záložky jednotlivých závěrů s konkrétními příklady ze studie a praktickým signálem pro čtenáře.
- **05 Skeptický filtr:** filtrovatelný rozbalovací seznam pochyb rozdělený na „Přiznávají autoři“ a „Kontext zvenku“, se štítkem váhy (malá, střední, velká).
- **Redakční glosa:** vizuálně oddělený blok (šedé pozadí, silná černá linka vlevo), který s nadhledem zasadí studii do širšího obrazu. Žádná nová fakta, která nejsou ověřená.
- **06 Dopady a otázky:** přepínač tří perspektiv (například Pro běžného čtenáře, Pro obor a firmy, Pro společnost) a tři rozbalovací otázky k přemýšlení.
- **Patička:** úplná akademická citace a odkaz na originál.

Struktura je výchozí, ne povinná. Když studie nemá data na tři grafy (teoretická práce, kvalitativní studie, přehled), sekci zúž nebo vynech a ukaž jen to, co studie skutečně měřila. Dotvářet chybějící obsah, aby se šablona zaplnila, je horší než kratší stránka.

### Citace

- Tlačítko [citace] ukáže doslovný úryvek z originálu v původním jazyce, název oddílu (případně stranu nebo tabulku) a pod ním český překlad.
- Úryvky drž krátké, nejvýš dvě až tři věty. Smyslem je doložit tvrzení, ne přepsat studii.
- Úryvek nikdy neupravuj ani neskládej z více míst.

### Přístupnost

- Ovládací prvky jsou skutečná `<button>`, rozbalovací stav nese `aria-expanded`, záložky `role="tab"` a `aria-selected`.
- Vše jde ovládat klávesnicí, fokus je viditelný.
- Animace a plynulé posuny respektují `prefers-reduced-motion`.
- Grafy mají textový popis nebo tabulkovou alternativu pro čtečky.

## 3. Minimalistický redakční design (bez AI slopu)

Stránka má působit jako kvalitní tištěný magazín nebo redakční web, ne jako generický SaaS dashboard.

- **Jeden soubor, plně offline:** veškeré CSS a vanilla JS přímo v jednom .html souboru. Žádné CDN, externí fonty, knihovny (Tailwind, Chart.js, Google Fonts) ani obrázkové placeholdery. Jediné externí adresy jsou běžné odkazy na originál a zdroje.
- **Paleta:** čistě bílé pozadí (#ffffff), jemné šedé a teplé panely (#f7f8fa, #faf9f6), hluboký antracit pro text (#141414), tlumená šedá pro metadata (#5c6470), tenké linky (#e5e7eb) a jediná redakční modrá (#1d4ed8). Pro datovou sémantiku jen tlumené odstíny: červená #b91c1c, šedá #64748b, zelená #15803d.
- **Typografie:** systémové patkové písmo (Georgia, "Iowan Old Style", serif) pro titulky a text, bezpatkové pro navigaci a UI, monospace pro čísla, vzorky a štítky [citace].
- **Rozvržení:** úzký centrovaný sloupec (max-width: 780px), velkorysé bílé místo, plná responzivita bez vodorovného posouvání. Žádné fialové gradienty, stíny kolem každé karty ani emoji místo ikon.
- **Klid:** v jednom pohledu vždy jen jedna aktivní záložka nebo rozbalený detail.

## 4. Jazyk a tón

- Piš v jazyce uživatele, výchozí je čeština. Věcně, srozumitelně, bez akademických obezliček.
- Hlas a typografii určuje milos-voice, pokud je dostupný (pracovní a publicistický režim, u glosy publicistický). Žánr a strukturu určuje tento postup.
- Dlouhá pomlčka (—) nikdy, ani v HTML. Krátkou (–) jen střídmě. České uvozovky „…“.
- Odborné anglické citace zůstávají v originále uvnitř [citace], s překladem.

## 5. Kontrola a předání

Před předáním ověř:

1. **Čísla:** všechna data pro grafy a KPI drž v kódu na jednom místě (jeden datový objekt v JS) s poznámkou, ze které tabulky nebo oddílu pocházejí. Každé číslo, procento, citaci i limit porovnej s primárním textem. Nic nedoplňuj z paměti ani nedopočítávej bez uvedení.
2. **Chybějící čísla:** když studie neuvádí přesný rozpad, nedohaduj ho. Přiznej to v poznámce u grafu nebo ve Skeptickém filtru.
3. **Offline:** v souboru nesmí být žádné `src=` ani `@import` ani `url(` s adresou http(s). Ověř vyhledáním v textu souboru.
4. **Funkčnost:** pokud je k dispozici prohlížeč (třeba Playwright), otevři stránku, proklikej každé tlačítko, záložku, filtr a rozbalovací prvek a zkontroluj, že konzole nehlásí chyby. Totéž v šířce 375 px: žádné vodorovné posouvání.
5. **Typografie:** vyhledej v souboru „—“ a nahraď je; zkontroluj, že krátkých pomlček není příliš.

Výstup ulož jako `<zkratka-studie>.html` (malá písmena, bez diakritiky, například `ai-a-kreativita-2026.html`) do složky, kterou určí uživatel, jinak do výstupní složky aplikace, a předej mu ho. V Claudu ho lze na přání publikovat i jako artefakt s odkazem ke sdílení.

Když uživatel výstup schválí jako povedený vzor, ulož jeho kopii do `priklady/` ve složce této metodiky v AI-knihovně (`metodiky/paper-to-html/priklady/`). Ne automaticky po každé studii, jen když o tom uživatel rozhodne.

## Kontrolní seznam

- [ ] Pracováno z plného textu, ne z abstraktu; zkontrolována errata a recenzovaná verze.
- [ ] Každé číslo dohledatelné v datovém objektu s odkazem na tabulku nebo oddíl.
- [ ] Citace doslovné, krátké, s oddílem a překladem.
- [ ] Limity rozdělené na „Přiznávají autoři“ a „Kontext zvenku“.
- [ ] Žádná externí závislost; stránka funguje offline.
- [ ] Všechny ovládací prvky fungují, konzole bez chyb, mobil bez vodorovného posouvání.
- [ ] Žádná dlouhá pomlčka, krátkých málo.

## Použití v aplikacích

- **Claude:** skill `paper-to-html` (úplná kopie pravidel v `SKILL.md`). Nesynchronizuje se, po změně metodiky ho ručně vyměnit.
- **Jiné aplikace:** přiložit `metodika.md` a výslovně požádat o její použití, například: „Přečti přiloženou metodiku paper-to-html a podle ní převeď tuto studii do HTML: [URL nebo PDF].“ Asistent bez přístupu k webu potřebuje plný text jako přílohu.
