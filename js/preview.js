/* Preview dialog and journal timestamp.
   Split out of app.js, lines 3855-3910. Load order matters: keep the
   <script> tag for this file where index.html puts it. */

/* ---------- Preview mirror ---------- */

/*
 * split() keeps the captured [code] regions at odd indices. Matching is
 * case-insensitive to align with ServiceNow's [code] parser.
 */
const codeRegion = /(\[code\][\s\S]*?\[\/code\])/i;

/*
 * The preview's content, built from the serialized markup rather than from the
 * editor a second time: the entry is what ServiceNow will hold, and a preview
 * taken from anywhere else could agree with the editor while disagreeing with
 * the field.
 *
 * The [code] delimiters come off, since ServiceNow reads them rather than
 * showing them, and what they held is the HTML it renders. Everywhere else the
 * markup is kept as it is and each newline becomes the line break the captured
 * page shows: ServiceNow stores the entry and renders it, so a newline between
 * two blocks is a <br> on screen.
 */
const mirrorAllowedTags = new Set([
    "b",
    "em",
    "strike",
    "u",
    "code",
    "pre",
    "blockquote",
    "a",
    "ul",
    "ol",
    "li",
    "p",
    "br",
    ...headingLevels,
]);

function sanitizeMirrorFragment(root) {
    for (const element of [...root.querySelectorAll("*")]) {
        const tag = element.tagName.toLowerCase();

        if (!mirrorAllowedTags.has(tag)) {
            element.remove();
            continue;
        }

        for (const attribute of [...element.attributes]) {
            const isAllowedHref =
                tag === "a" &&
                attribute.name.toLowerCase() === "href" &&
                normalizeHref(attribute.value) !== "";

            if (!isAllowedHref) {
                element.removeAttribute(attribute.name);
            }
        }

        if (tag === "a") {
            if (!element.hasAttribute("href")) {
                element.replaceWith(...element.childNodes);
            } else {
                element.target = "_blank";
                element.rel = "noopener noreferrer";
            }
        }
    }
}

/*
 * Prose with its newlines rendered as line breaks. Plain text outside [code]
 * is rendered literally by ServiceNow, so it is built directly from Text nodes
 * and <br> elements without parsing HTML.
 */
function linesToBreaks(text) {
    const lines = document.createDocumentFragment();

    text.split("\n").forEach((line, index) => {
        if (index > 0) lines.append(document.createElement("br"));
        if (line) lines.append(document.createTextNode(line));
    });

    return lines;
}

function mirrorNodes(body) {
    const fragment = document.createDocumentFragment();

    body.split(codeRegion).forEach((part, index) => {
        if (part === "") return;

        if (index % 2 === 0) {
            fragment.append(linesToBreaks(part));
            return;
        }

        const region = document.createElement("template");

        region.innerHTML = part.slice(codeOpen.length, -codeClose.length);
        sanitizeMirrorFragment(region.content);

        fragment.append(region.content);
    });

    return fragment;
}

function renderMirror(body) {
    mirror.replaceChildren(mirrorNodes(body));
    mirror.classList.toggle("is-empty", body === "");
    previewRaw.textContent = body;
}

/* ---------- Preview dialog ---------- */

/*
 * The journal timestamp: local date and time with a space separator, as the
 * captured instance renders it (2026-10-16 16:17:40).
 */
function formatJournalTime(date) {
    const pad = (n) => String(n).padStart(2, "0");

    return (
        `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ` +
        `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
    );
}

let previewMode = "work_notes";

function setPreviewMode(mode) {
    if (mode !== "work_notes" && mode !== "comments" && mode !== "raw") {
        mode = "work_notes";
    }

    previewMode = mode;
    previewBox.dataset.mode = mode;

    const isRaw = mode === "raw";

    journalEntry.hidden = isRaw;
    journalAccent.hidden = isRaw;
    previewRaw.hidden = !isRaw;

    if (mode === "work_notes") {
        journalField.textContent = "Work notes";
    } else if (mode === "comments") {
        journalField.textContent = "Additional comments";
    }

    for (const tab of previewTabs.querySelectorAll(".preview-tab")) {
        const selected = tab.dataset.mode === mode;

        tab.setAttribute("aria-selected", selected ? "true" : "false");
        tab.tabIndex = selected ? 0 : -1;

        if (selected && tab.id) {
            mirrorBody.setAttribute("aria-labelledby", tab.id);
        }
    }

    mirrorBody.scrollTop = 0;
}

function refreshPreviewContent() {
    renderMirror(serializedBody());
    setPreviewMode(previewMode);

    const now = new Date();
    journalTime.dateTime = now.toISOString();
    journalTime.textContent = formatJournalTime(now);
}

function closePreview() {
    if (previewDialog.open) {
        previewDialog.close();
    }
}

function openPreviewDialog() {
    if (previewDialog.open) return;

    /* Nothing to show: the preview does not open over an empty entry. */
    if (editorIsEmpty()) {
        showNotice("Nothing to preview yet.");
        return;
    }

    refreshPreviewContent();

    previewOpen = true;
    previewDialog.showModal();
    mirrorBody.scrollTop = 0;
}

function togglePreviewDialog() {
    if (previewDialog.open) {
        closePreview();
    } else {
        openPreviewDialog();
    }
}

previewTabs.addEventListener("click", (event) => {
    const tab = event.target.closest(".preview-tab");

    if (!tab) return;

    setPreviewMode(tab.dataset.mode);
});

previewTabs.addEventListener("keydown", (event) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;

    const current = event.target.closest(".preview-tab");

    if (!current) return;

    const tabs = [...previewTabs.querySelectorAll(".preview-tab")];
    const index = tabs.indexOf(current);

    if (index === -1) return;

    let nextIndex;

    if (event.key === "ArrowRight") {
        nextIndex = (index + 1) % tabs.length;
    } else if (event.key === "ArrowLeft") {
        nextIndex = (index - 1 + tabs.length) % tabs.length;
    } else if (event.key === "Home") {
        nextIndex = 0;
    } else if (event.key === "End") {
        nextIndex = tabs.length - 1;
    } else {
        return;
    }

    event.preventDefault();

    const nextTab = tabs[nextIndex];

    setPreviewMode(nextTab.dataset.mode);
    nextTab.focus();
});

previewCopy.addEventListener("click", () => {
    copyOutput();
});

previewClose.addEventListener("click", () => {
    closePreview();
});

closeOnBackdrop(previewDialog, () => {
    previewDialog.close();
});

previewDialog.addEventListener("close", () => {
    previewOpen = false;
});
