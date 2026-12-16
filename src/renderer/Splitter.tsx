import { useState, type KeyboardEvent, type PointerEvent } from "react";

const STORAGE_PREFIX = "pane-width:";
/** Arrow keys move the splitter this far; with Shift, five times as far. */
const KEY_STEP = 10;

function savedWidth(name: string, min: number, max: number): number | null {
    try {
        const width = Number(localStorage.getItem(STORAGE_PREFIX + name));
        return width > 0 ? clamp(width, min, max) : null;
    } catch {
        return null;
    }
}

function saveWidth(name: string, width: number): void {
    try {
        localStorage.setItem(STORAGE_PREFIX + name, String(width));
    } catch {
        // Not worth bothering the user about.
    }
}

function clamp(value: number, min: number, max: number): number {
    return Math.round(Math.min(Math.max(value, min), max));
}

/**
 * The width of a pane that a `Splitter` resizes (#102), remembered under
 * `name` for next time.
 */
export function usePaneWidth(
    name: string,
    initial: number,
    min: number,
    max: number
): {
    width: number;
    setWidth: (width: number) => void;
    reset: () => void;
} {
    const [width, setState] = useState(
        () => savedWidth(name, min, max) ?? initial
    );
    const setWidth = (value: number) => {
        const next = clamp(value, min, max);
        setState(next);
        saveWidth(name, next);
    };
    return { width, setWidth, reset: () => setWidth(initial) };
}

/**
 * A vertical bar at the right edge of a pane: drag it, or focus it and use
 * the arrow keys, to make the pane wider or narrower; double-click it for
 * the pane's first width.
 */
export function Splitter({
    label,
    width,
    min,
    max,
    onResize,
    onReset
}: {
    /** What it resizes, e.g. "BOM list". */
    label: string;
    width: number;
    min: number;
    max: number;
    onResize: (width: number) => void;
    onReset: () => void;
}) {
    const [drag, setDrag] = useState<{ x: number; width: number } | null>(null);
    const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
        if (event.button !== 0) {
            return;
        }
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        setDrag({ x: event.clientX, width });
    };
    const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
        if (drag) {
            onResize(drag.width + event.clientX - drag.x);
        }
    };
    const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
        const step = event.shiftKey ? KEY_STEP * 5 : KEY_STEP;
        const next =
            event.key === "ArrowLeft"
                ? width - step
                : event.key === "ArrowRight"
                  ? width + step
                  : event.key === "Home"
                    ? min
                    : event.key === "End"
                      ? max
                      : null;
        if (next !== null) {
            event.preventDefault();
            onResize(next);
        }
    };
    return (
        <div
            className={drag ? "splitter dragging" : "splitter"}
            role="separator"
            aria-orientation="vertical"
            aria-label={`Resize ${label}`}
            aria-valuenow={width}
            aria-valuemin={min}
            aria-valuemax={max}
            tabIndex={0}
            title="Drag to resize; double-click for the first width"
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={() => setDrag(null)}
            onPointerCancel={() => setDrag(null)}
            onLostPointerCapture={() => setDrag(null)}
            onDoubleClick={onReset}
            onKeyDown={onKeyDown}
        />
    );
}
