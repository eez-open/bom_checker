# Changelog

All notable changes to this project are documented in this file. The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

## [0.16.1] - 2026-12-17

### Added

- **Component type** (#104): Import KiCad… offers a *Component type* field, the type of each part's footprint on the project's PCB (`<project>.kicad_pcb`): *SMD*, *Through hole* or *Other*, as KiCad's footprint properties have it. It starts as *Don't import*; imported as *Custom column (text)*, it's a **Component type** column. Sync KiCad… offers to add the column, unticked, and brings in types changed on the PCB once the BOM has it. Parts not on the PCB yet have no type, with a warning.
- The **Rows** filter shows the *SMD*, *Through hole* or *Other* rows of a BOM with a Component type column, also before supplier data is collected.

## [0.16.0] - 2026-12-16

### Added

- **Approved alternatives** (#97): a BOM can have an **Alternatives** column, next to Value, with manufacturer part numbers that may be bought instead of the row's own part, separated by commas. **Columns…** adds it under *Approved alternatives*. The Value and the suppliers' part numbers never change for them, in the BOM or in KiCad.
    - In a KiCad project, alternatives are the fields *Alternative1*, *Alternative2* and so on. Import KiCad… and Sync KiCad… read them into the Alternatives column (Sync offers the column under *New columns*), and Update KiCad… writes them back, one part number per field, emptying fields no longer needed. Parts with different alternatives get rows of their own.
    - Importing a CSV file maps *Alternatives* and *Alternative1*, *Alternative2*… columns to it.
    - **Collect…** looks up each alternative at every supplier of the BOM. Hover over an Alternatives cell for what each supplier has of each.
    - **Best price:** by default, an alternative is bought only when no supplier has the whole quantity of the row's own part; **Settings → General → Approved alternatives** can buy one whenever it costs less instead. The Best price group then has an **Alternative** column naming the alternative bought, and exports get *Alternatives*, *Best_Alternative* and *Best_Part number*, the supplier's part number of what is bought.
    - A BOM list's Combined BOM keeps the alternatives that all of a merged row's rows have.
- **Farnell** as a supplier, through element14's Product Search API, for Farnell, Newark and element14 (Settings → Suppliers → Farnell: API key, and the **Store** of your country, whose currency the prices are in). With the **Customer ID** and **Secret key** of a Farnell account, requests are signed and return the account's contract prices. The Farnell column takes Farnell or Newark order codes and manufacturer part numbers; Ctrl+6 shows or hides it in the View menu, and Arrow's inventory sources move to Ctrl+7 to Ctrl+9. Built from element14's documentation; not yet tried with a real key (#101).
- **All of DigiKey's sites and currencies** in DigiKey's settings, and **Settings → General → Currency**, EUR by default: the currency that totals and the best price are in, and that typed prices of suppliers without an API count as. Prices aren't converted, so set each supplier's currency to the same one; prices in another currency are left out of totals, as before (#93).
- **Check for Updates…** in the Help menu and in the About box asks GitHub whether a newer version has been released, and offers to open its page (#92).
- **Keep all part numbers as is** in Unify part numbers, at the top of a component with several suppliers, chooses *Keep as is* for all of them at once (#94).
- **Unified BOMs are marked** (#96): a BOM imported from KiCad that Unify changed is marked *Unified* in the BOM list, and a note above its table says when, with a link to Update KiCad…, until Update KiCad… or Sync KiCad… is done on it.

### Changed

- The BOM list can be made wider or narrower: drag the edge between the list and the BOM, or focus it and use the arrow keys; double-click it for the first width. The app remembers the width (#102).
- Unify part numbers lists the BOMs a component is used in one per line, the BOM's name larger and in the accent colour, so it's clear which BOMs will change (#95).
- BOM files are now **format 10** (unified BOMs and approved alternatives): earlier versions can't open BOMs saved by this one. A text column of your own named *Farnell*, *Newark* or *element14* becomes Farnell's part-number column, and columns named *Alternative1*, *Alternative2*… become the Alternatives column.

### Fixed

- **Import KiCad…** and **Sync KiCad…** made duplicate rows when some parts of a KiCad row had no part number for a supplier and others had one, e.g. capacitors added later without the Arrow numbers of the others. Such parts now stay in the row of the parts that have one, unless they fit two rows that differ in a part number (#98).
- The window stayed empty when the app was started with a lower-case drive letter in its path, e.g. from some terminals.
- Arrow's product links and the link to its developer site in Settings didn't open.

## [0.15.0] - 2026-11-17

### Added

- **Cheaper price breaks** (#86): the app checks whether ordering more, up to a price break, costs less in total, e.g. 10 resistors at 0.02 instead of 5 at 0.10, for quantities the supplier has in stock. Such Order Qty cells are blue, with the numbers in their tooltip and an ⓘ icon that opens the dialog below at that row; the Best price header gets a button such as *3 cheaper* and the status bar a link. Nothing changes until you confirm it: **Tools → Cheaper Price Breaks…** lists the rows with what they cost as needed and up to the price break, the supplier for each and what it saves; tick the rows to order so. Their order quantities, prices, best price and totals are then for the larger quantity, also in the charts and exports, and their Order Qty cells are green. Untick a row, or press Ctrl+Z, to order only what's needed again. In a list's Combined BOM, the dialog works on the combined quantities and marks the rows of the BOMs they come from. The choice is saved with the BOM, so BOM files are now format 9: earlier versions can't open BOMs saved by this one.

### Fixed

- Unify part numbers offered different components as one, e.g. *100n*, *10n* and *1n* capacitors, when their rows shared a part number of one supplier, and suggested one part number for all of them. Components that share a part number are now one only when no other supplier's part numbers tell them apart. Otherwise the shared number is reported as a likely mistake: each component is listed with the Values and BOMs that have the same number, and you choose the right part number for its rows, from those used before or typed in; nothing is suggested for it (#90).
- View menu with **Suppliers as Tabs**: suppliers that aren't in the table, e.g. Arrow inventory sources that aren't set up, were marked as chosen next to the tab that is shown. Only the shown tab is marked now.

## [0.14.0] - 2026-11-11

### Added

- **Unit prices in the cost charts** (#76): *Most expensive parts* has each row's price of one piece at its best price, and *Cost by BOM* what one of each BOM costs, in the table and the picture. With a build quantity, the summary also says what one unit or device costs.
- **LCSC's last connection** (#82): LCSC disables API access that isn't used for 180 days, so the app remembers when LCSC last answered, collecting or testing the connection. LCSC's settings show when that was and how many days are left, and when fewer than 30 are left, the app warns when it starts. Removing LCSC's key stops the warning.
- **API address** in LCSC's settings: LCSC answers only calls from the IP addresses registered for the account, so its requests can now go through a relay on a server with a fixed address, e.g. an Apache reverse proxy (the user guide shows one). Empty connects to LCSC directly, as before (#83).
- **Description** for BOM lists: a box under the list's name for general information about the list, saved with the list. Lists are now format 3: earlier versions can't open lists saved by this one (#72).

### Changed

- **BOM lists are saved when you choose, like BOMs** (#77): the list's own changes (BOMs added or removed, the × of each BOM, the number of devices, the history BOM, the description) are no longer saved at once. The list's name has the unsaved mark until the list is saved, and closing asks. While Combined is shown, **Save** (Ctrl+S) saves the list and its changed BOMs, **Undo** and **Redo** (Ctrl+Z, Ctrl+Y) undo and redo the list's changes, and **File → Save List As…** saves the list under another name, naming the same BOM files. **File → Save All** saves the list too.
- **Best price when no supplier has enough stock** (#74): the Supplier column names the supplier with the most in stock instead of *None in stock*, e.g. *DigiKey (Partial: 44)* in amber, with Order Qty, Unit price and Total price for what it has. *None in stock* is left for rows that no supplier has any of, and *No best price* is shown when suppliers have stock but can't sell it at a price in EUR yet, e.g. less than their MOQ, or an item is still to be chosen. The Best price header, the status bar and the charts of the most expensive parts and the cost by BOM say how many rows are priced for only part of their quantity and how many are left out. The Rows filter gets *Best price: Partial*; *Best price: None in stock* is now *Best price: None*. Exports write the supplier the same way, and *Not available anywhere* also has the rows that no supplier has enough stock for.
- Exports of part numbers only (*Basic data only*) write `-` for an Arrow inventory source that didn't find the part, instead of the part number Collect put in its column, so the file still shows which sources have it (#73).
- A part number typed in one Arrow column counts for all of Arrow's inventory sources: Collect looks it up for a source whose cell is empty and puts it in the cell afterwards, found or not. The Value is looked up only for rows without any Arrow part number.

### Fixed

- *Mouser prices are in unknown*: a part Mouser found without prices counted as prices in another currency, since Mouser names the currency only with its prices. It doesn't any more. When Mouser's prices are in another currency, the message now says that Mouser uses the currency of the account the API key belongs to, instead of pointing to Settings, which have no currency for Mouser (#84).
- LCSC: the app called `ips.lcsc.com` instead of `api.lcsc.com`, the production address in LCSC's documentation, and asked for `returnInformation=all`, which LCSC refuses (it wants `All`). Both were found when trying a real key (#83).
- Arrow found nothing: the app read the parts where Arrow's documentation puts them, not where Arrow's list search answers with them. When a packaging has no prices (e.g. *Call For Quote*), one with prices is shown first.
- Settings → General: the help under the Numbers choices and the Troubleshooting checkbox had no space above it, and the longer Arrow names in Preferred suppliers took two lines.

## [0.13.0] - 2026-11-07

### Added

- **Arrow** as a supplier, through Arrow's Pricing & Availability API (Settings → Suppliers → Arrow: login and API key). Arrow keeps stock in inventory sources; each one chosen under **Inventory sources** (Arrow Europe, North America, Asia, Verical) is a supplier of its own, e.g. **Arrow (EUROPE)**, with its own part-number column, stock, prices and place in the best price, so several can be compared. **Part numbers per request** is 100 by default (up to 1000). Arrow's terms allow keeping its data for 48 hours, so older Arrow data is removed when the app starts and when a BOM is opened or saved. Built from Arrow's documentation; not yet tried with a real key (#62).
- **Copying cells:** Ctrl+C copies the selected cell's text, and the status bar says what was copied. In a BOM list's Combined BOM, text can be selected with the mouse, and Value and part-number cells show a copy button while the pointer is over them (#63).
- **Update KiCad…** can write Values too: tick **Value** in the dialog. It isn't ticked at first, since a Value also goes to the PCB; the app remembers the choice. An empty Value leaves KiCad's (#69).
- **Sync KiCad…** sorts the rows by Reference afterwards, so parts added in KiCad are where their references put them, not at the end; untick **Sort the rows by Reference** to keep the order (#67).
- File dialogs open in the folder last used for their kind of file, also after a restart: BOMs and lists, CSV files, KiCad projects, and exports (#59).

### Changed

- The prices, stock and MOQ typed for suppliers without an API are kept on the computer with the collected supplier data, not in the BOM file; the file keeps their part numbers and One-time ticks. BOMs saved with such prices open with unsaved changes; saving removes the prices from the file. A BOM moved or renamed outside the app finds its data again by an id in the file. BOM files are now format 8: earlier versions can't open BOMs saved by this one (#68).
- **Check History…** is the new name of *Check Selected Rows Against the History…* (#52).
- The Linux package's title and description in software centres: "BOM checker with multi-vendor API integration" (#70).
- View menu: Ctrl+1 to Ctrl+4 stay DigiKey, Mouser, TME and LCSC, Ctrl+5 Best price; Ctrl+6 to Ctrl+9 are Arrow's inventory sources.

### Fixed

- The blue corner of a Unit price cell with price breaks showed small marks at the cell's edges when it wasn't selected (#65).

## [0.12.0] - 2026-11-03

### Added

- Excel (.xlsx) and LibreOffice (.ods) exports are formatted for reading and printing, as in the template attached to #50: the header row bold and centred on orange, the rows alternately white and blue gray, Row and Qty centred, the template's column widths, rows of 0.45 cm (long reference lists wrap), A4 landscape at 83 % with all columns in the print range, and the file name and page number at the top of each page (#50).
- Price breaks for suppliers without an API: up to four unit prices, the one from 1 and lower ones from larger quantities. The price of the largest break the order quantity reaches applies, as for the other suppliers: 1.10 from 1, 1.00 from 25, 0.80 from 100 and 0.65 from 300 make 5 pieces cost 5.50 and 500 cost 325.00. Double-click the Unit price cell, or start typing in it, to type them (#51).
- One-time items for suppliers without an API, e.g. a stencil or tooling: their Qty isn't multiplied by Build qty, nor, in a list's Combined BOM, by how many of the BOM a device has (#53).
- Check rows against a BOM list's history (Check N selected rows… under History, or Tools → Check Selected Rows Against the History…): the other part numbers the history has for the rows' components, e.g. ones that were out of stock when another was chosen. Collect… gets their stock and prices, the cheapest in stock is suggested, and Apply changes the BOM; Ctrl+Z undoes it (#52).
- Cost by BOM (in a BOM list, or View → Cost by BOM…): a ring chart and a table of what each BOM costs when the list's BOMs are ordered together, with the colours of the most expensive parts; more than 10 BOMs are grouped as Other (#54).
- Sync KiCad… offers to join rows that hold parts of one KiCad row and are the same component, as happens after KiCad renumbers parts (Annotate Schematic) (#55).
- A reference can be in one row only: one that another row has can't be typed in, and the status bar says which row has it. Rows that share a reference anyway, e.g. imported, are red. Reference and Qty are amber when Qty isn't the number of references, e.g. KK1, KK2, KK3 with Qty 2 (#58).

### Changed

- In a BOM list, the search stays when another BOM is shown (#60).
- BOM files are now format 7, for price breaks and one-time items. Earlier versions can't open BOMs saved by this one.

## [0.11.0] - 2026-10-29

### Added

- The Best price header turns red with a warning sign when rows have no supplier with enough stock, which the best-price total leaves out; its tooltip says how many. The chart of the most expensive parts, and its picture, say so too (#49).

### Changed

- Settings → General → Numbers has its options one per line (#47).

### Fixed

- A list's Combined BOM left out the suppliers without an API, so their prices weren't in the best price. It now has them with what was typed for them; a supplier with the same name in several BOMs is one supplier (#48).
- DigiKey didn't find parts that it lists under another form of their number, e.g. Molex 22-01-3037 and 08-50-0114 as 0022013037 and 0008500114. When DigiKey doesn't find a part number, the app now runs its keyword search, a second request. A manufacturer part number that differs only in dashes, other punctuation or leading zeros now counts as the same at every supplier; when none matches, the products the search found are offered to choose from.
- With "Write supplier API responses to the log file" on, the log held DigiKey's and TME's access tokens. They're now left out.

## [0.10.0] - 2026-10-28

### Added

- Numbers are shown as in the system's regional settings, e.g. 1.234,56; Settings → General → Numbers can choose a decimal point or a decimal comma instead. CSV exports follow it, with ";" between the values for a decimal comma. Numbers can be typed in cells with "." or "," (#37).
- Build qty for a list's Combined BOM, and how many of each BOM one device has (× next to it in the list), e.g. 25 devices with 2 of a module order the module's parts for 50. Unify uses the same quantities; the BOMs' own Build qty counts only when they're shown alone (#39). Lists are now format 2; earlier versions can't open lists saved by this one.
- **Forget data…** (toolbar, or Tools → Forget Supplier Data of Selected Rows…) removes the data collected for the selected rows, from every supplier (#40).
- **Tabs** (at the right of the bar above the table, or View → Suppliers as Tabs): each supplier, and Best price, on a tab of its own, with the BOM's columns and your own columns at the right (#41).
- Exports with supplier data (the suppliers' data columns or Best price) first say that the suppliers' API terms don't allow passing it on, and ask for the password of the supplier settings to confirm (#44).

### Changed

- The Total row and the status bar no longer add up the quantities of different parts (#42).
- Collect… and Export… are disabled while the BOM has no rows (#38).

### Fixed

- Look up the Value where a part number is missing skipped part numbers without letters, as many connectors have, e.g. Molex 22-01-3037 or Würth 61300311121. Values of digits, with or without dashes, are now looked up when they have at least 7 digits.

## [0.9.0] - 2026-10-28

### Changed

- Supplier data (stock, prices, descriptions and the rest collected from the suppliers' APIs) is no longer saved in `.eezbom` files. It's kept on your computer, in the app's data folder, so BOM files can be published, e.g. on GitHub: the suppliers' API terms don't allow passing their data on. Whoever opens a published BOM collects the data with their own credentials.
  - BOMs saved by 0.8.0 or earlier still have the data in the file. They open with unsaved changes; save them to remove it.
  - A BOM moved or renamed outside the app has to be collected again.
  - Earlier versions can't open BOMs saved by this one (file format 6).
- BOMs of a list with unsaved changes are marked with a larger, orange dot.

### Fixed

- Showing a list's Combined BOM marked BOMs as changed when another BOM had newer data for their part numbers. Now only data collected in Combined goes to the BOMs.
- Hovering the selected item of a BOM list showed its white text on light gray. It now stays blue, a little darker.

## [0.8.0] - 2026-10-28

### Added

- BOM lists (File → New BOM List…, `.eezbom-list`) for several BOMs ordered together, such as the modules of one device (#35):
    - The list's BOMs on the left and the selected one on the right, where everything works as for a single BOM. BOMs keep unsaved changes and undo while another is shown; File → Save All saves them all.
    - **Combined**: the rows of all BOMs, with rows of the same part numbers merged and quantities added up, and a Source BOM column; it can be collected and exported.
    - **Unify part numbers**: the components (same Value and Footprint) whose rows have different part numbers or Values, with every part number used for them, also earlier ones from the history, and stock and prices for the quantity of all rows. Choose one per supplier or type another; Apply saves the changed BOMs after a backup.
    - A **history BOM** remembers every component and part-number combination used in the list's BOMs.
- Most expensive parts: a colour for each of the 10 slices, numbered by rank; **Copy picture** and **Save as PNG…** for the chart with its legend; and a **Top 10** button in the Best price header (#28).

### Changed

- No absolute paths in the files the app writes (#34): a BOM keeps the path of its CSV file or KiCad project relative to its own folder, exports show it relative to the BOM, and backup folders list their files relative to themselves. BOMs saved by older versions get relative paths when saved again.

## [0.7.0] - 2026-10-27

### Added

- Most expensive parts (status bar, or View → Most Expensive Parts…): a ring chart of the 10 rows that cost the most at their best price, with the rest as Other, and a table with their totals and shares of the best price total (#28).
- Collect only the selected rows: with rows selected in the table, Collect… offers "Only the selected rows", chosen by default (#17).
- Checkboxes above the table show and hide the columns of each supplier, including suppliers without an API, and Best price, without going to the View menu (#5).
- Undo and Redo buttons on the toolbar, next to Save (#24).
- DigiKey keeps stock per packaging: when another packaging of the same product has stock (e.g. a box when cut tape is out of stock), the Availability and part-number tooltips show its part number, stock and MOQ.
- With "Look up the Value where a part number is missing" off, Collect… says for each supplier how many rows without a part number have a Value it could look up (#18).

### Changed

- Change password moved from Settings → Suppliers to Settings → General (#22).

### Fixed

- The Delete button counted rows selected in the BOM that was open before (#23).
- Looking up the Value didn't fill in an empty cell when the Value had been looked up in an earlier run (#18).
- "Only part numbers without data" now also tries again part numbers that got an error last time.

## [0.6.0] - 2026-10-27

### Added

- Suppliers without an API (Columns… → Suppliers without an API), for parts no API supplier has, such as a display from a specialist shop or an enclosure: type the part number, unit price, stock and MOQ in the table. Order quantity, total and availability are calculated, and they take part in the best price, the Total row, the Rows filter and exports (#20).
- Search the table (Ctrl+F, Edit → Find…) for text in any column (#29), and filter the rows by the supplier with the best price, or the parts no supplier can deliver (#25). While filtered, the Total row adds up the shown rows.
- With a build quantity above 1, total prices show the price per unit in parentheses, e.g. 62.50 (2.50): in the Total price columns, the Total row, the status bar and the export's Info sheet (#27).
- Qty can be a decimal, for parts used in fractions of their unit, e.g. 0.004 m of tape from 5 m rolls; order quantities are still whole packages (#19). BOM files are now format 5, which also holds the suppliers without an API.

### Changed

- The Row column shows each row's place in the BOM, also when the table is sorted or filtered.

## [0.5.0] - 2026-10-27

### Added

- Sync KiCad… (the toolbar's Import KiCad… for a BOM imported from KiCad) lists what changed in the KiCad project since the import: added and removed parts, changed values and part numbers, new supplier columns. Ticked changes are brought into the BOM; rows and columns added in the BOM, and values changed only in the BOM, are kept (#30). BOM files are now format 4, which remembers KiCad's values for this; older files open as before.
- When several supplier items match a part number, the Availability cell is a list to choose the item from, with each item's packaging, stock, MOQ and price; the chosen item's part number goes into the cell (#15).
- Export: the *Basic data only* preset and a *Part numbers only* option, for Row, Reference, Value, Qty, Footprint and the suppliers' part numbers without their data (#21).

### Changed

- The Value column stays in view with Row and Reference when scrolling to the supplier columns (#26).

## [0.4.0] - 2026-10-26

### Added

- Update KiCad… writes the part numbers back into the KiCad project the BOM was imported from (#11). Only rows whose references match a row of KiCad's BOM exactly are written; a preview lists every change and the rows left out. The project's files are backed up to bom-checker-backups first, and the dialog can restore them.

## [0.3.0] - 2026-10-26

### Added

- Look up the Value where a part number is missing (option in Collect…): for rows with an empty part-number cell, the Value is searched as a manufacturer part number. One match fills in the supplier's part number; several leave the Value to choose the item from. Generic values such as 100n or 10k are skipped.
- LCSC as a fourth supplier, through LCSC's official API (free, after LCSC approves an application; calls must come from a registered IP address). The LCSC column takes LCSC numbers (C2040) or manufacturer part numbers; LCSC columns in CSV files and KiCad projects are now imported as LCSC part numbers instead of a custom column. The user guide explains how to get the key and secret.

## [0.2.0] - 2026-10-26

### Added

- A start page: Open BOM…, drop a file (.eezbom, .kicad_pro or .csv) on the window, or pick one of the 10 most recent documents. The same list is in File → Open Recent; File → Close (Ctrl+W) goes back to the start page.
- Build quantity (Build qty on the toolbar): multiplies every row's Qty for order quantities, prices, availability, the best price and exports, e.g. 25 boards. A Total Qty column shows the result. Saved with the BOM (file format 3; older files open with 1).
- When each supplier's data was last collected, in its column group header and in Collect…. Dates in tooltips and on the export's Info sheet use the same form, e.g. 2026-10-26 17:45.
- Hide or show all columns of a supplier, or the Best price columns, from the View menu (Ctrl+1 to Ctrl+4). The status bar lists hidden groups, with Show all.
- A Total row at the top of the table: the sum of each supplier's Total price column, of the Best price totals and of Qty.
- Show and copy buttons next to each API credential in Settings → Suppliers. The section is protected by the password, so saved values can be shown there.

### Changed

- Clearer help for TME credentials, in Settings and in the user guide: where the Token (private key) and App secret are found on developers.tme.eu.
- The main window opens with the size, position and maximized state it had last time (on a screen that is still connected).
- Dialogs grow with the window and their content, and can be resized from the bottom-right corner; each dialog remembers its size.

### Fixed

- Column widths you set are kept when columns are added, e.g. after collecting data.
- The Rows list in Export cut off its longest choice.

## [0.1.0] - 2026-10-26

First release.

### Added

- User guide (docs/user-guide.md; Help → User Guide).
- Linux packages include the icon in all standard sizes and are linked to their menu entry.
- Export to Excel (.xlsx), LibreOffice (.ods) or CSV (File → Export…, Ctrl+E). Choose the suppliers' columns, the Best price columns and custom columns, and which rows: all, rows with a supplier's part number, rows where a supplier has the best price, or rows no supplier can deliver. Built-in presets such as "All Mouser data" and "Best price from Mouser"; your own combinations can be saved as presets. Column names follow the scope (e.g. `Mouser_Stock Qty`); numbers are written as numbers. xlsx and ods files get an Info sheet with the source, filter, collection dates and totals. CSV is UTF-8 with a byte order mark.
- Import a BOM straight from a KiCad 10 project (Import KiCad…, Ctrl+K): choose the design variant; symbols that are DNP or excluded from the BOM in that variant are left out, including through their sheets; variant field overrides (e.g. other part numbers) are applied. Rows are grouped like KiCad's Symbol Fields Table, by the project's group-by fields, without merging different supplier part numbers. Fields the project's BOM hides start as "Don't import". KiCad 9 and older files are refused with an explanation.
- Importing again (KiCad or CSV) keeps the supplier data already collected for part numbers that are still in the BOM.
- Saving an imported BOM suggests the source's name, with the KiCad variant ("Board (Basic).eezbom").
- Calculated columns per supplier: Manufacturer, Stock Qty, MOQ, Order Qty (raised to the MOQ and rounded up to the order multiple), Unit price (the price break for the order quantity), Total price, Availability (in stock, partial, out of stock, not orderable), Status and RoHS. Each supplier's columns form a group that can be collapsed.
- Best price: the cheapest total among suppliers with the whole order quantity in stock; equal totals go to the preferred supplier (Settings → General). The status bar shows the best-price total of the BOM.
- Lifecycle status colours: amber for new, NRND, last time buy and special order; red for obsolete and not orderable.
- Choose the item when a part number matches several supplier items (e.g. packagings); the cell gets that item's part number.
- Prices are compared in EUR only. A banner explains when a supplier returned another currency.
- Collect supplier data (Collect… in the toolbar, Tools → Collect Supplier Data…) from DigiKey (Product Information API v4), Mouser (Search API) and TME (API v2), all suppliers in parallel. Requests are spaced out to stay within each supplier's per-minute and per-day limits; daily counts are kept across projects and restarts. Shows progress and can be cancelled. A run stopped by a daily limit, rejected credentials or Cancel can be continued where it stopped.
- Summary after collecting: duration, found / not found / several matches / errors, and how many parts have enough stock for the BOM quantity.
- Part-number cells show whether the part was found; the tooltip has the collected details (manufacturer, stock, MOQ, price breaks, status, RoHS). A manufacturer part number in a supplier column is recognised.
- Settings: Test connection for each supplier; option to write supplier API responses to the log file.
- Project files (format 2) store the collected data. Files from earlier versions open unchanged.
- Settings (Tools → Settings…, Ctrl+,). General: preferred supplier order. Suppliers: API credentials, site and currency options, and request limits for DigiKey, Mouser and TME.
- Supplier credentials are stored encrypted (scrypt + AES-256-GCM) with a password, which is asked every time supplier settings are opened. The password can be changed; if it's forgotten, the stored credentials can be deleted to start over. Tools → Lock Credentials forgets the unlocked credentials until the password is entered again.
- Create a BOM from scratch: add and delete rows, edit cells, add DigiKey, Mouser and TME part-number columns and custom text or number columns.
- Undo and redo for every BOM edit.
- Save and open BOMs as `.eezbom` project files. The app asks to save unsaved changes before closing, starting a new BOM or opening another one.
- Import CSV files, such as KiCad's Symbol Fields Table export. Columns are mapped in a dialog with suggestions; the text encoding is detected and the mapping is remembered for the next import.
- Part-number cells listing alternatives ("A or B") are highlighted.
- Application menu, toolbar and app icon.
- Application skeleton: Electron app with a sandboxed renderer, typed IPC, logging and a BOM table.
- Windows installer (NSIS) and Linux packages (AppImage, .deb), built and smoke-tested in CI.
- Lint, type check, unit tests (Vitest) and end-to-end tests (Playwright).
