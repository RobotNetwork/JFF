/* The keyboard shortcut table.
   Split out of app.js, lines 1835-1890. Load order matters: keep the
   <script> tag for this file where index.html puts it. */

/* ---------- Keyboard shortcuts ---------- */

/*
 * Every shortcut is Ctrl (Cmd on macOS) plus the chord below. Letters and
 * digits match the character the layout produces, so they follow the
 * keyboard; the shifted chords match the physical key instead, since
 * Ctrl+Shift+8 produces a different character on a different layout.
 *
 * The table is the reference for what the editor can do without a mouse, so
 * it covers every toolbar button, and undo and redo, which have no button.
 * checkCommandCoverage rejects a name here that the command table does not
 * know.
 */
const editingShortcuts = [
    { key: "b", cmd: "bold" },
    { key: "i", cmd: "italic" },
    { key: "u", cmd: "underline" },
    { key: "k", cmd: "link" },
    { key: "x", shift: true, cmd: "strikeThrough" },
    {
        code: "Digit7",
        key: "7",
        altKeys: ["&"],
        shift: true,
        cmd: "insertOrderedList",
    },
    {
        code: "Digit8",
        key: "8",
        altKeys: ["*"],
        shift: true,
        cmd: "insertUnorderedList",
    },
    {
        code: "Period",
        key: ".",
        altKeys: [">"],
        shift: true,
        cmd: "formatBlock",
        val: "blockquote",
    },
    { code: "Backquote", key: "`", cmd: "inlineCode" },
    {
        code: "Backquote",
        key: "`",
        altKeys: ["~"],
        shift: true,
        cmd: "codeBlock",
    },
    { code: "Backslash", key: "\\", cmd: "removeFormat" },
    /* Ctrl+Alt+1 through Ctrl+Alt+6, one per level in headingLevels order. */
    ...headingLevels.map((level, index) => ({
        code: `Digit${index + 1}`,
        key: String(index + 1),
        alt: true,
        cmd: "formatBlock",
        val: level,
    })),
    /*
     * Undo and redo are the one pair with no control of their own: the
     * keyboard is the only way to reach them, so they carry their own name
     * rather than borrowing one from a button.
     */
    { key: "z", cmd: "undo", label: "Undo" },
    { key: "y", cmd: "redo", label: "Redo" },
    { key: "z", shift: true, cmd: "redo", label: "Redo" },
    { code: "KeyC", key: "c", alt: true, cmd: "copyOutput" },
    { code: "KeyP", key: "p", alt: true, cmd: "preview" },
    { code: "Slash", key: "/", cmd: "help", label: "Keyboard shortcuts" },
];

function matchesShortcut(shortcut, event) {
    if (
        typeof event.getModifierState === "function" &&
        event.getModifierState("AltGraph")
    ) {
        return false;
    }

    const eventKey = (event.key || "").toLowerCase();
    const codeMatch = Boolean(shortcut.code && shortcut.code === event.code);
    const keyMatch = Boolean(
        shortcut.key &&
            (shortcut.key === eventKey ||
                (shortcut.altKeys && shortcut.altKeys.includes(eventKey))),
    );
    const chord = shortcut.code ? codeMatch || keyMatch : keyMatch;

    return (
        chord &&
        Boolean(shortcut.shift) === event.shiftKey &&
        Boolean(shortcut.alt) === event.altKey
    );
}
