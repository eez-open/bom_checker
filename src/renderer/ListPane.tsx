import { fileTitle } from "../shared/bom-list";
import { formatDateTime } from "../shared/collection";
import { MAX_LIST_DESCRIPTION, MAX_PER_DEVICE } from "../shared/bom-list-file";
import { checkHistory, openBomCosts, openUnify } from "./commands";
import {
    addBomsToList,
    chooseHistory,
    editListDescription,
    endDescriptionEdit,
    isListDirty,
    removeFromList,
    selectInList,
    setListQuantities
} from "./list-commands";
import { QuantityInput } from "./QuantityInput";
import { Splitter, usePaneWidth } from "./Splitter";
import { isDirty, useDocument } from "./store/document";
import { useUi } from "./store/ui";
import { COMBINED, useWorkspace } from "./store/workspace";

/** The list pane's width (#102): first, and the narrowest and widest it can
 *  be made. */
const PANE_WIDTH = 220;
const MIN_PANE_WIDTH = 160;
const MAX_PANE_WIDTH = 640;

function ListItem({
    id,
    name,
    title,
    unsaved,
    error,
    unifiedAt,
    perDevice
}: {
    id: string;
    name: string;
    title: string;
    unsaved: boolean;
    error: string | undefined;
    /** When Unify changed the BOM, which came from KiCad, and KiCad doesn't
     *  have the changes yet (#96). */
    unifiedAt?: string;
    /** How many of this BOM one device has (#39); none for the history. */
    perDevice?: number;
}) {
    const selected = useWorkspace(state => state.selected === id);
    return (
        <li className="list-row">
            <button
                type="button"
                className={selected ? "list-item selected" : "list-item"}
                aria-current={selected ? "true" : undefined}
                title={error ? `${title}\n${error}` : title}
                onClick={() => selectInList(id)}
            >
                <span className="list-item-name">{name}</span>
                {unsaved && (
                    <span
                        className="list-item-mark"
                        role="img"
                        aria-label="unsaved"
                        title="Unsaved changes"
                    />
                )}
                {unifiedAt && (
                    <span
                        className="list-item-unified"
                        title={`Unify part numbers changed this BOM ${formatDateTime(unifiedAt)}; the KiCad project doesn't have the changes yet. Update KiCad… writes them.`}
                    >
                        Unified
                    </span>
                )}
                {error && (
                    <span className="list-item-error" aria-label="can't read">
                        !
                    </span>
                )}
            </button>
            {perDevice !== undefined && (
                <span
                    className="list-item-count"
                    title="How many of this BOM one device has, for the Combined BOM"
                >
                    ×
                    <QuantityInput
                        key={perDevice}
                        value={perDevice}
                        max={MAX_PER_DEVICE}
                        label={`${name} per device`}
                        onApply={count =>
                            setListQuantities({ perDevice: [id, count] })
                        }
                    />
                </span>
            )}
        </li>
    );
}

/** The left side of a BOM list (#35): its BOMs, the Combined BOM and the
 *  history; the selected one is shown on the right. */
export function ListPane() {
    const list = useWorkspace(state => state.list);
    const selected = useWorkspace(state => state.selected);
    const documents = useWorkspace(state => state.documents);
    const errors = useWorkspace(state => state.errors);
    const message = useWorkspace(state => state.message);
    const listDirty = useWorkspace(isListDirty);
    const shownUnsaved = useDocument(
        state => state.open && !state.readOnly && isDirty(state)
    );
    const shownUnifiedAt = useDocument(state =>
        state.open && !state.readOnly
            ? state.project.source.unifiedAt
            : undefined
    );
    // Rows of the BOM shown to check against the history (#52).
    const checkable = useDocument(
        state => state.open && !state.readOnly && state.project.rows.length > 0
    );
    const selectedRows = useUi(state => state.selectedRowIds.length);
    const pane = usePaneWidth(
        "bom-list",
        PANE_WIDTH,
        MIN_PANE_WIDTH,
        MAX_PANE_WIDTH
    );
    if (!list) {
        return null;
    }
    const unsaved = (path: string) =>
        path === selected
            ? shownUnsaved
            : documents[path] !== undefined && isDirty(documents[path]);
    const unifiedAt = (path: string) =>
        path === selected
            ? shownUnifiedAt
            : documents[path]?.project.source.unifiedAt;
    const item = (path: string, perDevice?: number) => (
        <ListItem
            key={path}
            id={path}
            name={fileTitle(path)}
            title={path}
            unsaved={unsaved(path)}
            error={errors[path]}
            unifiedAt={unifiedAt(path)}
            perDevice={perDevice}
        />
    );
    const readable = list.boms.filter(path => !errors[path]).length;
    const canRemove = selected !== null && list.boms.includes(selected);

    return (
        <>
            <nav
                className="list-pane"
                aria-label="BOM list"
                style={{ width: pane.width }}
            >
                <h2 className="list-pane-title" title={list.filePath}>
                    {fileTitle(list.filePath)}
                    {listDirty && (
                        <span
                            className="list-item-mark"
                            role="img"
                            aria-label="unsaved"
                            title="Unsaved changes to the list: Save while Combined is shown, or Save All"
                        />
                    )}
                </h2>
                {/* General information about the list (#72); typing is one
                undo step of the list until the field is left (#77). */}
                <label className="list-description">
                    <span>Description</span>
                    <textarea
                        value={list.description}
                        rows={3}
                        maxLength={MAX_LIST_DESCRIPTION}
                        placeholder="What the BOMs are for, notes for ordering…"
                        onChange={event =>
                            editListDescription(event.target.value)
                        }
                        onBlur={endDescriptionEdit}
                    />
                </label>
                {message && (
                    <p className="list-pane-message" role="alert">
                        {message}
                    </p>
                )}
                <h3>BOMs</h3>
                {list.boms.length > 0 ? (
                    <ul className="list-items">
                        {list.boms.map(path =>
                            item(path, list.perDevice[path] ?? 1)
                        )}
                    </ul>
                ) : (
                    <p className="muted">No BOMs yet.</p>
                )}
                <div className="list-pane-actions">
                    <button type="button" onClick={() => void addBomsToList()}>
                        Add BOMs…
                    </button>
                    <button
                        type="button"
                        disabled={!canRemove}
                        title="Take the selected BOM off the list; its file stays"
                        onClick={() =>
                            canRemove && void removeFromList(selected)
                        }
                    >
                        Remove
                    </button>
                </div>
                <h3>All BOMs</h3>
                <ul className="list-items">
                    <ListItem
                        id={COMBINED}
                        name="Combined"
                        title="The rows of all BOMs, with the quantities of the same part numbers added up, for the number of devices"
                        unsaved={false}
                        error={undefined}
                    />
                </ul>
                <button
                    type="button"
                    className="primary"
                    disabled={readable === 0}
                    onClick={() => void openUnify()}
                >
                    Unify part numbers…
                </button>
                <button
                    type="button"
                    disabled={readable === 0}
                    title="What each BOM costs when they're ordered together"
                    onClick={openBomCosts}
                >
                    Cost by BOM…
                </button>
                <h3>History</h3>
                {list.history ? (
                    <ul className="list-items">{item(list.history)}</ul>
                ) : (
                    <p className="muted">No history BOM.</p>
                )}
                <button
                    type="button"
                    disabled={
                        !list.history ||
                        !checkable ||
                        selected === COMBINED ||
                        selected === list.history
                    }
                    title={
                        selectedRows > 0
                            ? `Look in the history for other part numbers of the ${selectedRows} selected ${selectedRows === 1 ? "row" : "rows"}, with their stock and prices`
                            : "Look in the history for other part numbers of the BOM's rows, with their stock and prices; select rows to check only those"
                    }
                    onClick={checkHistory}
                >
                    Check History…
                </button>
                <div className="list-pane-actions">
                    <button
                        type="button"
                        title="Use another BOM as the history of parts used before"
                        onClick={() => void chooseHistory()}
                    >
                        Choose…
                    </button>
                </div>
            </nav>
            <Splitter
                label="BOM list"
                width={pane.width}
                min={MIN_PANE_WIDTH}
                max={MAX_PANE_WIDTH}
                onResize={pane.setWidth}
                onReset={pane.reset}
            />
        </>
    );
}
