# Maturák

Česká webová aplikace pro organizaci jednoho maturitního plesu. Úkoly lze zobrazit na nástěnce, v seznamu nebo v kalendáři. Každý úkol může mít více řešitelů i skupin, plánovaný termín, deadline, prioritu a komentáře.

V úpravě úkolu může správce nastavit jednu **hlavní odpovědnou osobu** a samostatně další řešitele nebo skupiny. Odpovědná osoba má k úkolu stejný přístup jako přímý řešitel se stejnou rolí. V detailu úkolu může správce nebo řešitel s příslušným oprávněním přidávat, upravovat a odškrtávat položky **checklistu**. Průběh je vidět i na nástěnce a v seznamu, pokud má role povolené zobrazení checklistů. Dokončení checklistu nemění stav celého úkolu.

V **Skupiny → Upravit** může správce jednotlivým členům povolit **Může zadávat úkoly**. Role člena zároveň musí povolit příslušnou akci. Zadavatel může přiřazovat úkoly aktivním členům vybraných skupin. U nových úkolů se zobrazuje skutečný zadavatel z přihlášeného účtu. U dřívějších úkolů bez uloženého zadavatele se v detailu zobrazuje „Nezaznamenáno“.

## Kde co v kódu najít

| Soubor | Obsah |
| --- | --- |
| `server.mjs`, `config.mjs` | Spuštění aplikace, příkazy správce a nastavení serveru. |
| `api.mjs`, `http.mjs` | Adresy API, kontrola požadavků a předávání chyb. |
| `database.mjs` | Tabulky SQLite a doplnění nových sloupců do stávající databáze. |
| `accounts.mjs` | Přihlášení, relace a změny hesel. |
| `account-mail.mjs` | Předávání dočasných hesel přes poštovní server. |
| `workspace.mjs` | Členové, role, skupiny, úkoly a jejich oprávnění. |
| `budget.mjs` | Položky rozpočtu, limit výdajů a ukládání částek v haléřích. |
| `calendar.mjs` | Export iCalendar a soukromé odkazy pro odběr kalendáře. |
| `attachments.mjs`, `onedrive.mjs` | Přílohy, zálohy, připojení OneDrivu a komunikace s Microsoftem. |
| `demo.mjs` | Fiktivní data pro lokální ukázku. |
| `public/app.js` | Načítání dat, stav obrazovky, práce s úkoly a obsluha formulářů a tlačítek. |
| `public/pages.js`, `public/ui.js` | Šablony stránek, popisky a sdílené formulářové prvky. |
| `public/roles.js` | Rozhraní pro správu rolí, oprávnění a přiřazených členů. |
| `public/styles.css` | Vzhled jednotlivých částí a rozložení na mobilu. |

## Spuštění ukázky

V terminálu ve složce `web` spusťte s Node.js 24 nebo novějším:

```bash
node server.mjs --demo
```

Otevřete [lokální ukázku](http://127.0.0.1:3000) a klikněte na **Otevřít ukázku**. Ukázka používá fiktivní data a změny se po ukončení procesu zahodí.

## Vlastní prostor

```bash
node server.mjs --admin "Jméno Příjmení" "spravce@example.cz"
node server.mjs
```

První příkaz vypíše dočasné heslo správce. Na [lokální adrese](http://127.0.0.1:3000) se přihlaste jeho e-mailem a nastavte vlastní heslo. V sekci **Členové** můžete založit člena i bez přístupu. Jakmile má aktivní člen e-mail, tlačítko **Založit účet** vygeneruje dočasné heslo pro předání. Při prvním přihlášení si člen nastaví vlastní heslo. Další změny hesla provede z nabídky svého účtu.

- **Správce** spravuje členy, účty, skupiny, přiřazení a všechny úkoly. Dalšímu členovi může přidělit roli správce.
- **Člen** vidí úkoly přidělené přímo jemu nebo jeho skupinám. Může je komentovat a měnit jejich stav.

V sekci **Členové** správce obnoví heslo existujícímu účtu nebo ho zruší. Při obnově se vygeneruje jednorázově zobrazené dočasné heslo a zneplatní se všechna stará přihlášení. Zrušení účtu odebere přístup a zachová člena i historii. Vlastní heslo lze změnit přes **Můj účet → Změnit heslo**. Pokud správce zapomněl vlastní heslo a nemá dalšího správce, použije se ze zabezpečeného terminálu na serveru:

```bash
node server.mjs --reset-password spravce@example.cz
```

Příkaz musí používat stejnou cestu `MATURAK_DB` jako běžící aplikace. Vypíše dočasné heslo pro přihlášení.

### Odesílání dočasných hesel e-mailem

V **Členové → Hromadně odeslat hesla** vyber aktivní členy s vyplněnou adresou. Každý dostane vlastní e-mail. Obnova hesla existujícího účtu odhlásí člena. Nové heslo se nastaví po potvrzení zprávy poštovním serverem. Výsledek hlásí předání zprávy, skutečné doručení ověřuje až poštovní služba.

V nastavení prostředí produkčního webu nastav `MATURAK_SMTP_HOST` na hostname SMTP serveru účtu a `MATURAK_MAIL_FROM` na povolenou adresu odesílatele. Aplikace používá příkaz `curl` a SMTP přes TLS na portu 465. Na alwaysdata využívá odesílání z hostované aplikace bez přihlašovacích údajů k poště. Ukázkový režim již nastavení má a odeslání simuluje. [Nastavení e-mailu na alwaysdata](https://help.alwaysdata.com/en/docs/emails/use-an-email-address/)

Volba **Smazat člena** odstraní člena z adresáře, skupin a přiřazení úkolů. Zruší také jeho účet a aktivní přihlášení. Úkoly, komentáře a přílohy zůstanou v historii s původním autorstvím.

V sekci **Role** může správce změnit výchozí roli Člen nebo založit vlastní roli. Nastavuje přístup k přehledu, nástěnce a detailu úkolů, kalendáři, skupinám, adresáři a komentářům. Rozsah úkolů lze omezit na přiřazené nebo rozšířit na všechny. Kalendář může fungovat samostatně a v tom případě ukazuje názvy a data bez detailu. Adresář pro členy zobrazuje jména aktivních členů. Kontakty a správa účtů jsou dostupné správci. Jména řešitelů se zobrazují u dostupných úkolů a jména členů u dostupných skupin.

V editoru role může správce samostatně povolit zobrazení checklistů, komentářů a příloh. U přiřazených úkolů může povolit změnu stavu, úpravu checklistu, přidávání komentářů, nahrávání a odebírání vlastních příloh. Zadávání a úpravy vlastních zadaných úkolů mají vlastní přepínače a vyžadují oprávnění v dané skupině.

V sekci **Role** vyber roli ze seznamu a přepínej mezi kartami **Vzhled**, **Oprávnění** a **Členové**. Vzhled ukazuje dostupné části Maturáku, oprávnění lze vyhledávat a změny se ukládají společně. V kartě Členové lze vyhledat organizátora podle jména nebo e-mailu a přesunout ho do vybrané role. Každý člen má jednu přístupovou roli.

Při založení role lze vybrat šablonu Koordinátor, Pokladník, Běžný člen nebo Pozorovatel. Zapnutí podřízeného oprávnění zapne i nutné předpoklady. Vypnutí nadřazeného práva vypne závislá práva. Přepínače se také dají měnit po celých kategoriích.

Podrobné volby v editoru rolí jsou rozdělené do rozbalovacích sekcí. U přiřazených úkolů lze zvlášť zobrazit přímé a skupinové přiřazení. Zadavatelům lze samostatně povolit termíny, prioritu, odpovědnou osobu, změnu přiřazení nebo smazání vlastního zadání. Checklist rozlišuje odškrtávání, přidání, přejmenování a smazání. U příloh lze oddělit zobrazení v úkolu, kartu Soubory a stažení.

Správu údajů a členství ve skupinách lze delegovat v rámci rozsahu skupin. Člen s omezeným rozsahem může spravovat skupiny, jejichž je členem. Správa členství vyžaduje viditelný adresář. Správa účtů a rolí, práva zadavatelů v konkrétních skupinách a připojení OneDrivu jsou v rukou správce.

Roli přiřadí správce přes **Členové → Upravit → Přístupová role**. Rozšíření viditelnosti na všechny úkoly umožní u cizích úkolů čtení. Uložená oprávnění se používají od příštího požadavku na server. Při aktualizaci databáze zůstanou stávajícím rolím možnosti, které měly před rozšířením.

Vlastní roli může správce smazat v sekci **Role**. Pokud je přidělená členům, při potvrzení vybere náhradní členskou roli. Přiřazení se změní také neaktivním členům. Vestavěné role **Správce** a **Člen** jsou vždy dostupné.

Data se ukládají do souboru `data/maturak.sqlite`. Proměnná `MATURAK_DB` umožňuje použít jinou cestu. Kalendář pracuje s českými daty a zobrazuje plánovaný termín i deadline samostatně.

Přehledy v otevřené kartě kontrolují změny od ostatních členů každých 15 sekund a také při návratu do karty. Při aktualizaci zůstávají rozepsané formuláře otevřené.

Na nástěnce lze na dotykovém zařízení změnit stav tlačítkem na kartě úkolu. Každý detail má vlastní adresu pro sdílení s oprávněnými členy. Prohlížečové tlačítko Zpět vrací na předchozí obrazovku.

V **Nastavení plesu** může správce změnit název, místo, datum a barevný motiv. Datum se zobrazí v přehledu a v kalendáři. Volbu seznamu nebo nástěnky úkolů si aplikace pamatuje v prohlížeči podle účtu.

V kartě **Rozpočet** lze evidovat plánované a skutečné příjmy a výdaje v korunách, používat vlastní kategorie a nastavit limit výdajů. Dokud skutečnou částku neznáte, nechte pole prázdné. V **Rolích** lze samostatně povolit zobrazení, přidávání, úpravu a mazání položek nebo změnu limitu.

Platby lze filtrovat podle toho, zda čekají na zaplacení, nebo jsou zaplacené. Čekající platba může obsahovat už uhrazenou zálohu. Pokud zaplacená položka nemá vyplněnou skutečnou částku, doplní se plánovaná. Po aktualizaci se jako zaplacené označí dosavadní položky, jejichž skutečná částka dosahuje plánované částky.

Částka **Po úhradě čekajících výdajů** odečítá od skutečného salda neuhrazené části čekajících výdajů. Očekávané příjmy do této částky nevstupují.

Ve formulářích skupin a rolí je paleta dvanácti barev. Barva skupiny se používá u skupin a úkolů, barva role v kartách rolí a ve správcovském seznamu členů.

V **Kalendář → Export a odběr** stáhne oprávněný člen soubor `.ics` pro jednorázový import nebo vytvoří soukromý odkaz pro odběr v kalendářové aplikaci. Odběr vyžaduje veřejně dostupnou adresu Maturáku. Termíny se načítají podle aktuálních oprávnění člena. Nový odkaz nahradí předchozí a odběr lze kdykoli zrušit. Jak často aplikace odkaz kontroluje, určuje poskytovatel kalendáře.

## Přístup z internetu

Pro sdílený provoz přeneste složku `web` na server s Node.js 24 nebo novějším. Provozujte jednu instanci aplikace s trvalým úložištěm pro SQLite. Při prvním spuštění vytvořte správce stejným příkazem jako výše. Nastavte `MATURAK_ORIGIN` na přesnou veřejnou adresu aplikace a před Node.js spusťte HTTPS reverzní proxy na stejném serveru. Například na Linuxu:

```bash
MATURAK_ORIGIN=https://ples.example.cz node server.mjs
```

Příklad konfigurace Caddy pro doménu nasměrovanou na tento server:

```caddyfile
ples.example.cz {
    reverse_proxy 127.0.0.1:3000
}
```

V produkci spouštějte Node jako službu a pravidelně zálohujte databázi, například přes zálohovací rozhraní SQLite nebo po zastavení služby. Port Node.js lze nastavit proměnnou `PORT`. [Dokumentace k HTTPS reverzní proxy Caddy](https://caddyserver.com/docs/quick-starts/reverse-proxy)

Při aktualizaci přes SFTP nahraj všechny soubory `*.mjs` ze složky `web`, soubor `package.json` a obsah `public/` včetně modulů `pages.js` a `ui.js`. Databázi ponech ve složce `data/`. Pak server restartuj, aby načetl nové soubory.

## Přílohy na OneDrivu

Karta **Soubory** zobrazuje přílohy všech dostupných úkolů. Přílohu lze vyhledat podle názvu souboru nebo úkolu, stáhnout a otevřít její původní úkol.

V detailu úkolu může správce nebo řešitel s příslušným oprávněním nahrát přílohu do 10 MB. Stahování vyžaduje přístup k úkolu a zobrazení příloh. Odebrat přílohu může správce nebo její autor, pokud je stále řešitelem a má odebírání povolené. Při smazání úkolu nejdřív odeber jeho přílohy.

V ostrém provozu jsou soubory v aplikační složce připojeného OneDrivu. Server přenáší soubory mezi prohlížečem a OneDrivem a do SQLite ukládá metadata a šifrovaný obnovovací token. Ukázkový režim ukládá soubory do paměti.

1. V Microsoft Entra zaregistruj webovou aplikaci. Jako typ přesměrování zvol **Web** a zadej přesnou adresu serveru zakončenou `/api/onedrive/callback`, například `https://ples.example.cz/api/onedrive/callback`. Vyber typ účtu odpovídající tvému OneDrivu.
2. Vytvoř tajný klíč aplikace. Na serveru nastav jeho hodnotu jako `ONEDRIVE_CLIENT_SECRET`, identifikátor aplikace jako `ONEDRIVE_CLIENT_ID` a veřejnou adresu jako `MATURAK_ORIGIN`. Pro školní účet s aplikací vyhrazenou jedné organizaci nastav `ONEDRIVE_TENANT` na ID organizace. Pro osobní účet lze použít `consumers`.
3. V oprávněních Microsoft Graph nastav delegované oprávnění `Files.ReadWrite.AppFolder`. Pokud ho organizace pro školní účet nepovolí, lze po schválení použít delegované `Files.ReadWrite` a `ONEDRIVE_SCOPE=Files.ReadWrite`. Toto oprávnění Microsoftu je širší, aplikace však používá svoji aplikační složku. Škola může vyžadovat souhlas svého správce Microsoft 365.
4. Restartuj server. Jako správce Maturáku otevři **Úložiště → Připojit OneDrive** a přihlas se u Microsoftu pod účtem, jehož OneDrive chceš použít. Ostatní členové vlastní připojení nepotřebují. Pokud vyprší souhlas nebo změníš tajný klíč, použij **Znovu připojit OneDrive**.

[Aplikační složka OneDrive](https://learn.microsoft.com/graph/onedrive-sharepoint-appfolder) · [Autorizace webové aplikace v Microsoft Entra](https://learn.microsoft.com/entra/identity-platform/v2-oauth2-auth-code-flow)

## Automatická záloha na OneDrive

Po připojení OneDrivu aplikace automaticky uloží jednu zálohu SQLite za den (podle UTC). Zálohu zkusí při připojení OneDrivu, při startu serveru a pak každých pět minut, dokud za daný den neuspěje. Výsledek zapíše do logu serveru. Zálohy ve složce aplikace se jmenují `maturak-zaloha-0.sqlite` až `maturak-zaloha-6.sqlite` podle dne v týdnu (`0` je neděle). Další úspěšná záloha stejného dne v týdnu přepíše starší kopii.

Na alwaysdata nastav v **Advanced → Scheduled tasks** denní úlohu typu **URL** na veřejnou HTTPS adresu Maturáku, například v 03:00. Návštěva spustí server i v den, kdy web nikdo nepoužívá. Pro Node.js site použije aplikace adresu z proměnné `IP` a port z `PORT`. [Naplánované úlohy na alwaysdata](https://help.alwaysdata.com/en/docs/web-hosting/tasks/)

Záloha obsahuje účty, úkoly, komentáře a odkazy na přílohy. Samotné přílohy zůstávají na OneDrivu. Smazanou přílohu lze případně obnovit z koše OneDrivu. Zálohu nesdílej, protože obsahuje údaje o účtech.

Při obnově zastav web a stáhni požadovanou zálohu z OneDrivu. Původní databázi i případné soubory `-wal` a `-shm` přesuň stranou a ulož stažený soubor na cestu `MATURAK_DB` (výchozí `data/maturak.sqlite`). Po spuštění se uživatelé znovu přihlásí. Pokud vypršelo uložené připojení, správce znovu připojí stejný OneDrive.
