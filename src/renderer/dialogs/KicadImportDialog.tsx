import { useMemo, useState } from "react";
import { COMPONENT_TYPE_HEADER } from "../../shared/component-type";
import {
    importTable,
    suggestMapping,
    type ColumnTarget
} from "../../shared/csv-import";
import type { KicadProjectData } from "../../shared/ipc";
import { rememberMapping } from "../import/remembered-mappings";
import { loadImported } from "../commands";
import { ColumnMappingTable, useColumnMapping } from "./ColumnMapping";
import { Modal } from "./Modal";

const BASE_HEADERS = new Set(["Reference", "Value", "Qty", "Footprint"]);

interface KicadImportDialogProps {
    project: KicadProjectData;
    onClose: () => void;
}

export function KicadImportDialog({
    project,
    onClose
}: KicadImportDialogProps) {
    const [variantName, setVariantName] = useState(project.variants[0]!.name);
    const variant =
        project.variants.find(v => v.name === variantName) ??
        project.variants[0]!;
    const table = variant.table;

    // Fields the project's own BOM settings hide (Datasheet, Description…)
    // start as "Don't import", and so does the PCB's Component type (#104).
    const suggest = (headers: readonly string[]): ColumnTarget[] =>
        suggestMapping(headers).map((target, index) => {
            const header = headers[index]!;
            if (project.boardFile && header === COMPONENT_TYPE_HEADER) {
                return { kind: "ignore" };
            }
            return project.bomFields &&
                target.kind === "custom" &&
                !BASE_HEADERS.has(header) &&
                !project.bomFields.includes(header)
                ? { kind: "ignore" }
                : target;
        });
    const { mapping, setTarget, errors } = useColumnMapping(table, suggest);

    const preview = useMemo(
        () =>
            errors.length > 0
                ? null
                : importTable(table, mapping, {
                      kind: "kicad",
                      path: project.path
                  }),
        [errors.length, table, mapping, project.path]
    );

    const runImport = () => {
        const { project: imported } = importTable(table, mapping, {
            kind: "kicad",
            path: project.path,
            variant: variant.name,
            importedAt: new Date().toISOString()
        });
        rememberMapping(table.headers, mapping);
        loadImported(imported);
        onClose();
    };

    const warnings = [...project.warnings, ...variant.warnings];

    return (
        <Modal
            title={`Import ${project.name}`}
            name="kicad-import"
            size="large"
            onClose={onClose}
            footer={
                <>
                    <span className="modal-footer-info">
                        {preview &&
                            `${preview.project.rows.length} rows · ${variant.partCount} parts`}
                    </span>
                    <button type="button" onClick={onClose}>
                        Cancel
                    </button>
                    <button
                        type="button"
                        className="primary"
                        disabled={!preview}
                        onClick={runImport}
                    >
                        Import
                    </button>
                </>
            }
        >
            {project.variants.length > 1 && (
                <fieldset className="variant-choice">
                    <legend>Design variant</legend>
                    {project.variants.map(option => (
                        <label key={option.name}>
                            <input
                                type="radio"
                                name="variant"
                                checked={option.name === variant.name}
                                onChange={() => setVariantName(option.name)}
                            />
                            {option.name}{" "}
                            <span className="muted">
                                ({option.partCount} parts)
                            </span>
                        </label>
                    ))}
                </fieldset>
            )}
            <p className="muted">
                Symbols marked DNP or "Exclude from bill of materials" in this
                variant are left out.
            </p>
            {warnings.map(warning => (
                <p key={warning} className="warning">
                    {warning}
                </p>
            ))}
            <ColumnMappingTable
                table={table}
                mapping={mapping}
                columnLabel="KiCad field"
                onChange={setTarget}
            />
            {project.boardFile && (
                <p className="muted">
                    {COMPONENT_TYPE_HEADER} is the type of each part&apos;s
                    footprint on the PCB ({project.boardFile}): SMD, Through
                    hole or Other. Import it as <em>Custom column (text)</em> to
                    show the rows of one type with the Rows filter.
                </p>
            )}
            {errors.map(error => (
                <p key={error} className="field-error">
                    {error}
                </p>
            ))}
            {preview?.warnings.map(warning => (
                <p key={warning} className="warning">
                    {warning}
                </p>
            ))}
        </Modal>
    );
}
