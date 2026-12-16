import { baseCurrency } from "../shared/currency";
import { useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import type { AppInfo, ColumnGroup } from "../shared/ipc";
import type { SupplierId } from "../shared/model";
import { priceBreaksText } from "../shared/line-text";
import { bomTotals, foreignCurrencies } from "../shared/pricing";
import {
    manualSuppliersWithPrices,
    setCell,
    suppliersWithData
} from "../shared/project-ops";
import { fileTitle } from "../shared/bom-list";
import { formatDateTime } from "../shared/collection";
import { isCurrencyCode } from "../shared/currency";
import { SUPPLIER_SETTINGS } from "../shared/supplier-config";
import { SUPPLIERS, accountOf } from "../shared/suppliers";
import {
    closeDialog,
    isTextEditing,
    openCostChart,
    openPriceBreaks,
    openPath,
    openSettings,
    redo,
    runMenuCommand,
    showAllColumns,
    undo,
    updateKicad
} from "./commands";
import { ChooseItemDialog } from "./dialogs/ChooseItemDialog";
import { ColumnsDialog } from "./dialogs/ColumnsDialog";
import { CollectDialog } from "./dialogs/CollectDialog";
import { CsvImportDialog } from "./dialogs/CsvImportDialog";
import { BomCostChartDialog, CostChartDialog } from "./dialogs/CostChartDialog";
import { PriceBreaksDialog } from "./dialogs/PriceBreaksDialog";
import { ExportDialog } from "./dialogs/ExportDialog";
import { KicadImportDialog } from "./dialogs/KicadImportDialog";
import { KicadSyncDialog } from "./dialogs/KicadSyncDialog";
import { KicadUpdateDialog } from "./dialogs/KicadUpdateDialog";
import { UnifyDialog } from "./dialogs/UnifyDialog";
import { SettingsDialog } from "./settings/SettingsDialog";
import { StartPage } from "./StartPage";
import { FilterBar, rowViews, TableTabs, tableGroups } from "./FilterBar";
import { addBomsToList, isListDirty, removeFromList } from "./list-commands";
import { ListPane } from "./ListPane";
import { documentName, isDirty, useDocument } from "./store/document";
import {
    loadAppSettings,
    useAppSettings,
    usePricing,
    useNumbers
} from "./store/settings";
import { shownTab, useUi, type TableGroup } from "./store/ui";
import { COMBINED, useWorkspace } from "./store/workspace";
import { BomTable } from "./table/BomTable";
import { Toolbar } from "./Toolbar";

function count(n: number, noun: string): string {
    return `${n} ${noun}${n === 1 ? "" : "s"}`;
}

function hasFiles(event: DragEvent): boolean {
    return event.dataTransfer.types.includes("Files");
}

const onShownRows = (rows: number | null) =>
    useUi.setState({ shownRows: rows });

const onEditError = (message: string | null) =>
    useUi.setState({ editError: message });

/**
 * Prices of a supplier that the totals leave out, since they aren't in the
 * base currency, and what to do about it (#84). Mouser has no Currency
 * setting: it uses its account's currency.
 */
function CurrencyBanner({
    supplier,
    currencies
}: {
    supplier: SupplierId;
    /** "" for prices whose currency the supplier didn't name. */
    currencies: string[];
}) {
    const { name } = SUPPLIERS[supplier];
    const named = currencies.filter(Boolean);
    const unnamed = named.length < currencies.length;
    const settable = SUPPLIER_SETTINGS[accountOf(supplier)].fields.some(
        field => field.key === "currency"
    );
    const what =
        named.length === 0
            ? `${name} didn't say which currency its prices are in.`
            : `${name} prices are in ${named.join(", ")}${unnamed ? ", and some don't name a currency" : ""}.`;
    return (
        <div className="banner" role="alert">
            {what} Totals and the best price are only calculated in{" "}
            {baseCurrency()}, so these prices are left out.
            {named.length > 0 &&
                (settable ? (
                    <>
                        {" "}
                        If {name} can return {baseCurrency()}, set it in{" "}
                        <button
                            type="button"
                            className="link"
                            onClick={openSettings}
                        >
                            Settings
                        </button>{" "}
                        and collect again.
                    </>
                ) : (
                    ` ${name} returns prices in the currency of the ${name} account that the API key belongs to.`
                ))}
            {named.length === 1 &&
                isCurrencyCode(named[0]) &&
                ` To have totals in ${named[0]} instead, choose it in Settings → General → Currency.`}
        </div>
    );
}

/**
 * Unify part numbers changed the BOM shown, which came from KiCad, and
 * KiCad doesn't have the changes yet (#96). Until Update KiCad… or Sync
 * KiCad….
 */
function UnifiedBanner({ unifiedAt }: { unifiedAt: string }) {
    return (
        <div className="banner unified" role="status">
            Unify part numbers changed this BOM {formatDateTime(unifiedAt)}, and
            the KiCad project doesn&apos;t have the changes yet.{" "}
            <button type="button" className="link" onClick={updateKicad}>
                Update KiCad…
            </button>{" "}
            writes them into the schematic. This note stays until Update KiCad…
            or Sync KiCad… is done.
        </div>
    );
}

/** The right side of a list (#35) when it shows no BOM. */
function ListPlaceholder() {
    const selected = useWorkspace(state => state.selected);
    const error = useWorkspace(state =>
        state.selected ? state.errors[state.selected] : undefined
    );
    const hasBoms = useWorkspace(state => (state.list?.boms.length ?? 0) > 0);
    if (selected && error) {
        return (
            <div className="list-placeholder">
                <p className="field-error">
                    Can&apos;t read {fileTitle(selected)}: {error}
                </p>
                <p className="muted">{selected}</p>
                <button
                    type="button"
                    onClick={() => void removeFromList(selected)}
                >
                    Remove from the list
                </button>
            </div>
        );
    }
    return (
        <div className="list-placeholder">
            <p>
                {hasBoms
                    ? "Select a BOM on the left."
                    : "Add the BOMs whose part numbers should match, e.g. the modules of one device."}
            </p>
            <button
                type="button"
                className="primary"
                onClick={() => void addBomsToList()}
            >
                Add BOMs…
            </button>
        </div>
    );
}

export function App() {
    const open = useDocument(state => state.open);
    const project = useDocument(state => state.project);
    const readOnly = useDocument(state => state.readOnly);
    const name = useDocument(state => documentName(state.filePath));
    const shownDirty = useDocument(state => !state.readOnly && isDirty(state));
    const list = useWorkspace(state => state.list);
    const combined = useWorkspace(state => state.selected === COMBINED);
    // A list has unsaved changes when any of its BOMs has, or it has
    // itself (#77). BOMs taken off it are kept for Undo, but don't count.
    const waitingDirty = useWorkspace(
        state =>
            state.list !== null &&
            [
                ...state.list.boms,
                ...(state.list.history ? [state.list.history] : [])
            ].some(path => {
                const document = state.documents[path];
                return document !== undefined && isDirty(document);
            })
    );
    const listDirty = useWorkspace(isListDirty);
    const dirty = (open && shownDirty) || waitingDirty || listDirty;
    const pricing = usePricing();
    const preference = useAppSettings(
        state => state.settings.general.supplierOrder
    );
    const numbers = useNumbers();
    const editRowId = useUi(state => state.editRowId);
    const dialog = useUi(state => state.dialog);
    const hiddenColumns = useUi(state => state.hiddenColumns);
    const search = useUi(state => state.search);
    const shownRows = useUi(state => state.shownRows);
    const editError = useUi(state => state.editError);
    const notice = useUi(state => state.notice);
    // A filter for a supplier without data any more shows all rows.
    const chosenView = useUi(state => state.rowView);
    const rowView = rowViews(project).some(([value]) => value === chosenView)
        ? chosenView
        : "all";
    const [info, setInfo] = useState<AppInfo>();
    // dragenter and dragleave also fire for every child element.
    const [dragging, setDragging] = useState(false);
    const dragDepth = useRef(0);

    const totals = useMemo(
        () => bomTotals(project, preference),
        // bomTotals uses the currency (#93) and when to buy approved
        // alternatives (#97).
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [project, preference, pricing]
    );
    const foreign = useMemo(
        () => foreignCurrencies(project),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [project, pricing]
    );
    const withData = suppliersWithData(project);
    const priced = withData.length + manualSuppliersWithPrices(project).length;
    const hasData = priced > 0;
    const groups = tableGroups(project);
    // With tabs (#41), the groups of the other tabs are hidden.
    const tableLayout = useUi(state => state.tableLayout);
    const chosenTab = useUi(state => state.tableTab);
    const tabs = tableLayout === "tabs" && groups.length > 0;
    const tab = shownTab(groups, chosenTab);
    const shownHidden: TableGroup[] = tabs
        ? groups.map(group => group.id).filter(id => id !== tab)
        : hiddenColumns;
    const hidden = tabs
        ? []
        : groups.filter(group => hiddenColumns.includes(group.id));
    // The View menu has the groups of suppliers with an API and Best price.
    const availableKey = groups
        .map(group => group.id)
        .filter(id => !id.startsWith("manual:"))
        .join(",");
    const fromKicad = project.source.kind === "kicad" && !!project.source.path;
    const hasRows = project.rows.length > 0;

    useEffect(() => {
        loadAppSettings();
        window.api.app
            .getInfo()
            .then(setInfo)
            .catch((error: unknown) =>
                console.error("Failed to get app info", error)
            );
    }, []);

    useEffect(() => window.api.onMenuCommand(runMenuCommand), []);
    useEffect(() => window.api.onOpenRecent(path => void openPath(path)), []);

    useEffect(() => {
        // Ctrl+Z / Ctrl+Y undo BOM edits; inside text fields the browser's
        // own undo applies (see Edit menu in main/menu.ts).
        const onKeyDown = (event: KeyboardEvent) => {
            if (!(event.ctrlKey || event.metaKey) || isTextEditing()) {
                return;
            }
            const key = event.key.toLowerCase();
            if (key === "z" && !event.shiftKey) {
                event.preventDefault();
                undo();
            } else if (key === "y" || (key === "z" && event.shiftKey)) {
                event.preventDefault();
                redo();
            }
        };
        document.addEventListener("keydown", onKeyDown);
        return () => document.removeEventListener("keydown", onKeyDown);
    }, []);

    useEffect(() => {
        window.api.window.setMenuState({
            documentOpen: open,
            listOpen: list !== null,
            listShown: list !== null && (combined || !open),
            editable: open && !readOnly,
            hasRows: open && hasRows,
            fromKicad: open && fromKicad,
            availableColumns:
                open && availableKey
                    ? (availableKey.split(",") as ColumnGroup[])
                    : [],
            hiddenColumns: shownHidden.filter(
                (group): group is ColumnGroup => !group.startsWith("manual:")
            ),
            tabs: tableLayout === "tabs"
        });
        // shownHidden follows from the others.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [
        open,
        list,
        combined,
        readOnly,
        hasRows,
        fromKicad,
        availableKey,
        hiddenColumns,
        tableLayout,
        tab
    ]);

    const listName = list ? fileTitle(list.filePath) : null;
    useEffect(() => {
        const shown = combined ? "Combined" : open ? name : null;
        const title = listName
            ? [listName, shown].filter(Boolean).join(" · ")
            : open
              ? name
              : null;
        document.title = title
            ? `${dirty ? "*" : ""}${title} - EEZ BOM checker`
            : "EEZ BOM checker";
        window.api.window.setDocumentState({
            name: listName ?? name,
            dirty
        });
    }, [open, name, dirty, listName, combined]);

    const onDrop = (event: DragEvent) => {
        if (!hasFiles(event)) {
            return;
        }
        event.preventDefault();
        dragDepth.current = 0;
        setDragging(false);
        const file = event.dataTransfer.files[0];
        const path = file ? window.api.app.pathForFile(file) : "";
        if (path && !useUi.getState().dialog) {
            void openPath(path);
        }
    };

    return (
        <div
            className="app"
            onDragEnter={event => {
                if (hasFiles(event)) {
                    dragDepth.current++;
                    setDragging(true);
                }
            }}
            onDragLeave={event => {
                if (hasFiles(event) && --dragDepth.current <= 0) {
                    dragDepth.current = 0;
                    setDragging(false);
                }
            }}
            onDragOver={event => {
                if (hasFiles(event)) {
                    event.preventDefault();
                    event.dataTransfer.dropEffect = "copy";
                }
            }}
            onDrop={onDrop}
        >
            <Toolbar />
            {!open && !list && (
                <main className="app-start">
                    <StartPage dragging={dragging} />
                </main>
            )}
            {(list || open) && (
                <div className="workspace">
                    {list && <ListPane />}
                    <div className="workspace-main">
                        {list && !open && <ListPlaceholder />}
                        {open &&
                            !readOnly &&
                            project.source.kind === "kicad" &&
                            project.source.unifiedAt && (
                                <UnifiedBanner
                                    unifiedAt={project.source.unifiedAt}
                                />
                            )}
                        {open &&
                            Object.entries(foreign).map(
                                ([supplier, currencies]) => (
                                    <CurrencyBanner
                                        key={supplier}
                                        supplier={supplier as SupplierId}
                                        currencies={currencies}
                                    />
                                )
                            )}
                        {open && (
                            <FilterBar project={project} rows={shownRows} />
                        )}
                        {open && tabs && <TableTabs project={project} />}
                        {open && (
                            <main className="app-table">
                                <BomTable
                                    project={project}
                                    preference={preference}
                                    numbers={numbers}
                                    hiddenColumns={shownHidden}
                                    editRowId={editRowId}
                                    onEditStarted={() =>
                                        useUi.setState({ editRowId: null })
                                    }
                                    onCellEdit={(rowId, key, value) =>
                                        useDocument
                                            .getState()
                                            .edit(p =>
                                                setCell(p, rowId, key, value)
                                            )
                                    }
                                    onSelectionChange={ids =>
                                        useUi.setState({ selectedRowIds: ids })
                                    }
                                    search={search}
                                    rowView={rowView}
                                    onShownRows={onShownRows}
                                    readOnly={readOnly}
                                    onEditError={onEditError}
                                />
                            </main>
                        )}
                    </div>
                </div>
            )}
            <footer className="status-bar">
                {open && editError && (
                    <span className="field-error" role="alert">
                        {editError}
                    </span>
                )}
                {open && !editError && notice && (
                    <span role="status">{notice}</span>
                )}
                <span hidden={open && (!!editError || !!notice)}>
                    {open && (
                        <span data-testid="bom-summary">
                            {count(project.rows.length, "row")}
                        </span>
                    )}
                    {open && hidden.length > 0 && (
                        <span data-testid="hidden-columns">
                            {" "}
                            · Hidden:{" "}
                            {hidden.map(group => group.name).join(", ")}{" "}
                            <button
                                type="button"
                                className="link"
                                onClick={showAllColumns}
                            >
                                Show all
                            </button>
                        </span>
                    )}
                </span>
                {open && hasData && (
                    <span>
                        <span data-testid="bom-total">
                            Best price total: {numbers.money(totals.total)}{" "}
                            {baseCurrency()}
                            {project.buildQuantity > 1 &&
                                ` (${numbers.money(totals.total / project.buildQuantity)} ${baseCurrency()} per unit)`}
                            {totals.partial > 0 &&
                                ` · ${count(totals.partial, "row")} only partly in stock`}
                            {totals.uncovered > 0 &&
                                ` · ${count(totals.uncovered, "row")} that no supplier can deliver`}
                        </span>{" "}
                        ·{" "}
                        <button
                            type="button"
                            className="link"
                            onClick={openCostChart}
                        >
                            Most expensive parts
                        </button>
                        {totals.cheaper > 0 && (
                            <>
                                {" "}
                                ·{" "}
                                <button
                                    type="button"
                                    className="link"
                                    title={priceBreaksText(totals, numbers)}
                                    onClick={() => openPriceBreaks()}
                                >
                                    {count(
                                        totals.cheaper,
                                        "cheaper price break"
                                    )}
                                </button>
                            </>
                        )}
                    </span>
                )}
                <span data-testid="app-version">
                    {info ? `v${info.version}` : ""}
                </span>
            </footer>
            {dialog?.kind === "columns" && (
                <ColumnsDialog onClose={closeDialog} />
            )}
            {dialog?.kind === "csv-import" && (
                <CsvImportDialog file={dialog.file} onClose={closeDialog} />
            )}
            {dialog?.kind === "kicad-import" && (
                <KicadImportDialog
                    project={dialog.project}
                    onClose={closeDialog}
                />
            )}
            {dialog?.kind === "export" && (
                <ExportDialog onClose={closeDialog} />
            )}
            {dialog?.kind === "cost-chart" && (
                <CostChartDialog onClose={closeDialog} />
            )}
            {dialog?.kind === "bom-costs" && (
                <BomCostChartDialog onClose={closeDialog} />
            )}
            {dialog?.kind === "price-breaks" && (
                <PriceBreaksDialog rowId={dialog.rowId} onClose={closeDialog} />
            )}
            {dialog?.kind === "unify" && <UnifyDialog onClose={closeDialog} />}
            {dialog?.kind === "check-history" && (
                <UnifyDialog
                    mode={{ kind: "history", rowIds: dialog.rowIds }}
                    onClose={closeDialog}
                />
            )}
            {dialog?.kind === "kicad-update" && (
                <KicadUpdateDialog onClose={closeDialog} />
            )}
            {dialog?.kind === "kicad-sync" && (
                <KicadSyncDialog onClose={closeDialog} />
            )}
            {dialog?.kind === "collect" && (
                <CollectDialog onClose={closeDialog} />
            )}
            {dialog?.kind === "choose-item" && (
                <ChooseItemDialog
                    supplier={dialog.supplier}
                    partNumberKey={dialog.key}
                    onClose={closeDialog}
                />
            )}
            {dialog?.kind === "settings" && (
                <SettingsDialog onClose={closeDialog} />
            )}
        </div>
    );
}
