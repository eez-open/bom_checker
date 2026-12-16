import {
    AllCommunityModule,
    ModuleRegistry,
    themeQuartz,
    type CellEditRequestEvent,
    type CellKeyDownEvent,
    type EditableCallbackParams,
    type GridApi,
    type GridReadyEvent,
    type IRowNode,
    type SelectionChangedEvent
} from "ag-grid-community";
import { AgGridReact } from "ag-grid-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { lastCollectedAt } from "../../shared/collection";
import type {
    BomRow,
    ColumnKey,
    Project,
    SupplierId
} from "../../shared/model";
import {
    bomTotals,
    manualTotal,
    matchesRowView,
    supplierTotal
} from "../../shared/pricing";
import {
    createRow,
    manualSuppliersWithPrices,
    suppliersWithData
} from "../../shared/project-ops";
import type { Numbers } from "../../shared/numbers";
import { duplicateReferences } from "../../shared/references";
import { usePricing } from "../store/settings";
import type { TableGroup } from "../store/ui";
import { copyToClipboard } from "../commands";
import { buildColumns, TOTALS_ROW_ID } from "./columns";
import type { TableContext, TableTotals } from "./PartNumberCell";

// AG Grid is used only inside this folder (see "BOM checker architecture.md").

ModuleRegistry.registerModules([AllCommunityModule]);

const theme = themeQuartz.withParams({
    fontSize: 13,
    spacing: 6,
    headerFontWeight: 600
});

const ROW_SELECTION = {
    mode: "multiRow",
    checkboxes: true,
    headerCheckbox: true,
    enableClickSelection: false
} as const;

const SELECTION_COLUMN = { pinned: "left" } as const;

const DEFAULT_COLUMN = {
    // The pinned Total row isn't a BOM row.
    editable: (params: EditableCallbackParams<BomRow>) =>
        !params.node.rowPinned,
    resizable: true,
    sortable: true
};

const READ_ONLY_COLUMN = { ...DEFAULT_COLUMN, editable: false };

interface BomTableProps {
    project: Project;
    /** Preferred supplier order, for best price ties. */
    preference: readonly SupplierId[];
    /** How numbers look (#37). */
    numbers: Numbers;
    hiddenColumns: readonly TableGroup[];
    onCellEdit: (rowId: string, key: ColumnKey, value: unknown) => void;
    onSelectionChange: (rowIds: string[]) => void;
    /** A newly added row whose Reference cell should start editing. */
    editRowId: string | null;
    onEditStarted: () => void;
    /** Text to search the rows for. */
    search: string;
    /** Rows filter (see `matchesRowView`). */
    rowView: string;
    /** Rows shown with the filters on; null when nothing is filtered. */
    onShownRows: (rows: number | null) => void;
    /** No cell can be edited, e.g. in a list's Combined BOM. */
    readOnly?: boolean;
    /** Why the value being edited can't be entered (#58), or null. */
    onEditError?: (message: string | null) => void;
}

function EmptyTable() {
    return (
        <div className="empty-table">
            No components yet. Add rows by hand, import a CSV file or open a
            KiCad project.
        </div>
    );
}

export function BomTable({
    project,
    preference,
    numbers,
    hiddenColumns,
    onCellEdit,
    onSelectionChange,
    editRowId,
    onEditStarted,
    search,
    rowView,
    onShownRows,
    readOnly = false,
    onEditError
}: BomTableProps) {
    const apiRef = useRef<GridApi<BomRow> | null>(null);
    // Prices are calculated in it (#93): everything is again when it changes.
    const pricing = usePricing();
    // Cells read collected data and the supplier preference through the
    // grid context, which stays the same object; changes are shown by
    // refreshing the cells.
    const collected = useRef(project.collected);
    const preferenceRef = useRef(preference);
    const buildQuantity = useRef(project.buildQuantity);
    const numbersRef = useRef(numbers);
    // With filters on, the Total row adds up the shown rows only.
    const [shownIds, setShownIds] = useState<ReadonlySet<string> | null>(null);
    const shown = useMemo(
        () =>
            shownIds
                ? {
                      ...project,
                      rows: project.rows.filter(row => shownIds.has(row.id))
                  }
                : project,
        [project, shownIds]
    );
    const totals = useMemo<TableTotals>(
        () => ({
            rows: shown.rows.length,
            suppliers: Object.fromEntries(
                shown.suppliers.map(s => [s, supplierTotal(shown, s)])
            ),
            manual: Object.fromEntries(
                shown.manualSuppliers.map(s => [s.id, manualTotal(shown, s)])
            ),
            best: bomTotals(shown, preference)
        }),
        // bomTotals and the others use the currency and when to buy
        // approved alternatives (#97).
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [shown, preference, pricing]
    );
    const totalsRef = useRef(totals);
    const rows = useRef(project.rows);
    const readOnlyRef = useRef(readOnly);
    useEffect(() => {
        readOnlyRef.current = readOnly;
    }, [readOnly]);
    // References another row has too (#58).
    const duplicates = useMemo(
        () => duplicateReferences(project.rows),
        [project.rows]
    );
    const duplicatesRef = useRef(duplicates);
    const editError = useRef<string | null>(null);
    const onEditErrorRef = useRef(onEditError);
    useEffect(() => {
        onEditErrorRef.current = onEditError;
    }, [onEditError]);
    const reportEditError = useCallback((message: string | null) => {
        if (editError.current !== message) {
            editError.current = message;
            // Not while the grid renders the editor.
            queueMicrotask(() => onEditErrorRef.current?.(message));
        }
    }, []);
    const context = useMemo<TableContext>(
        () => ({
            getCollected: () => collected.current,
            getPreference: () => preferenceRef.current,
            getBuildQuantity: () => buildQuantity.current,
            getTotals: () => totalsRef.current,
            getNumbers: () => numbersRef.current,
            getRows: () => rows.current,
            getReferenceProblems: () => duplicatesRef.current,
            onEditError: reportEditError,
            isReadOnly: () => readOnlyRef.current
        }),
        [reportEditError]
    );

    // An edit in one row can make another row's reference a duplicate, or
    // stop it being one: those rows' Reference cells are refreshed too.
    const duplicatesKey = JSON.stringify([...duplicates]);
    useEffect(() => {
        rows.current = project.rows;
        duplicatesRef.current = duplicates;
    }, [project.rows, duplicates]);
    useEffect(() => {
        apiRef.current?.refreshCells({ columns: ["reference"], force: true });
    }, [duplicatesKey]);

    useEffect(() => {
        collected.current = project.collected;
        preferenceRef.current = preference;
        buildQuantity.current = project.buildQuantity;
        numbersRef.current = numbers;
        apiRef.current?.refreshCells({ force: true });
    }, [
        project.collected,
        preference,
        project.buildQuantity,
        numbers,
        pricing
    ]);

    // With a build quantity, totals show the price per unit as well: make
    // the Total price columns wide enough for it.
    const autoSizeTotals = useCallback(() => {
        const api = apiRef.current;
        if (!api || buildQuantity.current <= 1) {
            return;
        }
        const totals = (api.getColumns() ?? [])
            .map(column => column.getColId())
            .filter(id => id.endsWith("totalPrice"));
        api.autoSizeColumns(totals);
    }, []);

    // The Best price header warns of rows without enough stock (#49,
    // #74), and tells of rows that cost less at a price break (#86).
    const stockWarning = useRef(
        `${totals.best.partial}/${totals.best.uncovered}/${totals.best.cheaper}/${totals.best.saving}`
    );
    useEffect(() => {
        totalsRef.current = totals;
        const api = apiRef.current;
        const totalsRow = api?.getPinnedTopRow(0);
        if (api && totalsRow) {
            api.refreshCells({ rowNodes: [totalsRow], force: true });
        }
        const warning = `${totals.best.partial}/${totals.best.uncovered}/${totals.best.cheaper}/${totals.best.saving}`;
        if (api && stockWarning.current !== warning) {
            stockWarning.current = warning;
            api.refreshHeader();
        }
    }, [totals]);

    // Suppliers with collected data get the calculated columns.
    const withData = suppliersWithData(project).join(",");
    const hidden = hiddenColumns.join(",");
    // Whether the Best price columns show depends on typed-in prices too.
    const manualPriced = manualSuppliersWithPrices(project)
        .map(s => s.id)
        .join(",");
    const collectedAt = project.suppliers
        .map(s => lastCollectedAt(project.collected, s))
        .join(",");

    const { columnDefs, keys } = useMemo(
        () =>
            buildColumns(
                project,
                withData ? (withData.split(",") as SupplierId[]) : [],
                new Set(hidden.split(",") as TableGroup[]),
                readOnly
            ),
        // Columns change only when suppliers, custom columns, the
        // suppliers with data, their collection times, the build quantity
        // (Total Qty), the hidden groups or the pricing settings (headers)
        // do.
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [
            project.suppliers,
            project.customColumns,
            withData,
            collectedAt,
            project.buildQuantity,
            project.manualSuppliers,
            manualPriced,
            hidden,
            readOnly,
            pricing
        ]
    );

    // Shown once there are prices to add up. Quantities of different parts
    // aren't added up (#42).
    const totalLabel = shownIds ? "Total of shown rows" : "Total";
    const pinnedRows = useMemo(
        () =>
            withData || manualPriced
                ? [
                      {
                          ...createRow({ reference: totalLabel }),
                          id: TOTALS_ROW_ID
                      }
                  ]
                : [],
        [withData, manualPriced, totalLabel]
    );

    const filtered = search.trim() !== "" || rowView !== "all";
    // The rows filter reads the BOM through a ref, so its callbacks stay
    // the same: filtering again on every edit would stop cell editing.
    const view = useRef({ project, preference, rowView });
    const isExternalFilterPresent = useCallback(
        () => view.current.rowView !== "all",
        []
    );
    const doesExternalFilterPass = useCallback((node: IRowNode<BomRow>) => {
        const {
            project: bom,
            preference: order,
            rowView: filter
        } = view.current;
        return !node.data || matchesRowView(node.data, bom, order, filter);
    }, []);
    useEffect(() => {
        const wasFiltering = view.current.rowView !== "all";
        view.current = { project, preference, rowView };
        if (wasFiltering || rowView !== "all") {
            apiRef.current?.onFilterChanged();
        }
    }, [project, preference, rowView, pricing]);

    /** Which rows the filters let through, for the Total row and the
     *  count above the table. */
    const updateShown = useCallback(() => {
        const api = apiRef.current;
        if (!api || !filtered) {
            setShownIds(current => (current ? null : current));
            onShownRows(null);
            return;
        }
        const ids = new Set<string>();
        api.forEachNodeAfterFilter(node => {
            if (node.data) {
                ids.add(node.data.id);
            }
        });
        setShownIds(current =>
            current &&
            current.size === ids.size &&
            [...ids].every(id => current.has(id))
                ? current
                : ids
        );
        onShownRows(ids.size);
    }, [filtered, onShownRows]);
    useEffect(updateShown, [updateShown]);

    // Also when columns are added, e.g. after collecting.
    useEffect(() => {
        requestAnimationFrame(autoSizeTotals);
    }, [project.buildQuantity, columnDefs, autoSizeTotals]);

    const startPendingEdit = useCallback(() => {
        const api = apiRef.current;
        const node = editRowId ? api?.getRowNode(editRowId) : undefined;
        if (!api || node?.rowIndex == null) {
            return;
        }
        api.ensureIndexVisible(node.rowIndex);
        api.setFocusedCell(node.rowIndex, "reference");
        api.startEditingCell({ rowIndex: node.rowIndex, colKey: "reference" });
        onEditStarted();
    }, [editRowId, onEditStarted]);

    return (
        <AgGridReact<BomRow>
            theme={theme}
            rowData={project.rows}
            columnDefs={columnDefs}
            defaultColDef={readOnly ? READ_ONLY_COLUMN : DEFAULT_COLUMN}
            getRowId={params => params.data.id}
            // Filtering swaps rows at once, without sliding them.
            animateRows={false}
            quickFilterText={search}
            isExternalFilterPresent={isExternalFilterPresent}
            doesExternalFilterPass={doesExternalFilterPass}
            onModelUpdated={updateShown}
            pinnedTopRowData={pinnedRows}
            getRowClass={params =>
                params.node.rowPinned ? "totals-row" : undefined
            }
            rowSelection={ROW_SELECTION}
            selectionColumnDef={SELECTION_COLUMN}
            readOnlyEdit
            // A reference another row has can't be entered (#58).
            invalidEditValueMode="block"
            singleClickEdit={false}
            stopEditingWhenCellsLoseFocus
            tooltipShowDelay={300}
            suppressColumnVirtualisation
            context={context}
            noRowsOverlayComponent={EmptyTable}
            onGridReady={(event: GridReadyEvent<BomRow>) =>
                (apiRef.current = event.api)
            }
            onRowDataUpdated={startPendingEdit}
            onFirstDataRendered={autoSizeTotals}
            onCellEditingStopped={() => reportEditError(null)}
            // Ctrl+C copies the focused cell's text (#63); selected text is
            // left to the browser.
            onCellKeyDown={(event: CellKeyDownEvent<BomRow>) => {
                const key = event.event;
                if (
                    !(key instanceof KeyboardEvent) ||
                    !(key.ctrlKey || key.metaKey) ||
                    key.shiftKey ||
                    key.altKey ||
                    key.key.toLowerCase() !== "c" ||
                    event.api.getEditingCells().length > 0 ||
                    window.getSelection()?.toString()
                ) {
                    return;
                }
                const text = event.api.getCellValue({
                    rowNode: event.node,
                    colKey: event.column,
                    useFormatter: true
                });
                if (text !== null && text !== undefined && text !== "") {
                    void copyToClipboard(String(text));
                }
            }}
            // In views that can't be edited, text can be selected (#63).
            enableCellTextSelection={readOnly}
            ensureDomOrder={readOnly}
            onCellEditRequest={(event: CellEditRequestEvent<BomRow>) => {
                const key = keys.get(event.column.getColId());
                if (key && event.data) {
                    onCellEdit(event.data.id, key, event.newValue);
                }
            }}
            onSelectionChanged={(event: SelectionChangedEvent<BomRow>) =>
                onSelectionChange(
                    event.api.getSelectedRows().map(row => row.id)
                )
            }
        />
    );
}
