import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { startApp } from "./harness.mjs";

let app;

before(async () => {
    app = await startApp();
});

after(async () => {
    if (!app) return;
    assert.deepEqual(app.pageErrors, [], "Expected no uncaught page errors");
    await app.close();
});

describe("Keyboard shortcuts, toolbar commands, and editing", () => {
    it("verifies every toolbar button and shortcut maps to a known command", async () => {
        await app.evaluate(() => checkCommandCoverage());
    });

    it("matches keyboard shortcuts and ignores AltGraph", async () => {
        const res = await app.evaluate(() => {
            const makeEvent = (init) => ({
                key: "",
                code: "",
                shiftKey: false,
                altKey: false,
                getModifierState: (mod) => Boolean(init.altGraph && mod === "AltGraph"),
                ...init,
            });

            const bold = editingShortcuts.find((s) => s.cmd === "bold");
            const h2 = editingShortcuts.find(
                (s) => s.cmd === "formatBlock" && s.val === "h2",
            );
            const ul = editingShortcuts.find((s) => s.cmd === "insertUnorderedList");

            return {
                boldMatch: matchesShortcut(bold, makeEvent({ key: "B" })),
                boldShiftNo: matchesShortcut(bold, makeEvent({ key: "b", shiftKey: true })),
                altGraphNo: matchesShortcut(
                    h2,
                    makeEvent({ code: "Digit2", altKey: true, altGraph: true }),
                ),
                h2Match: matchesShortcut(h2, makeEvent({ code: "Digit2", altKey: true })),
                ulMatch: matchesShortcut(ul, makeEvent({ code: "Digit8", shiftKey: true })),
            };
        });

        assert.deepEqual(res, {
            boldMatch: true,
            boldShiftNo: false,
            altGraphNo: false,
            h2Match: true,
            ulMatch: true,
        });
    });

    it("applies bold, italic, underline, and strikethrough via keyboard shortcuts", async () => {
        await app.resetEditor("<p>hello</p>");

        const body = await app.evaluate(() => {
            const p = editor.querySelector("p");
            const range = document.createRange();
            range.selectNodeContents(p);
            const sel = window.getSelection();
            sel.removeAllRanges();
            sel.addRange(range);

            const press = (init) =>
                editor.dispatchEvent(
                    new KeyboardEvent("keydown", {
                        bubbles: true,
                        cancelable: true,
                        ctrlKey: true,
                        ...init,
                    }),
                );

            press({ key: "b" });
            press({ key: "i" });
            press({ key: "u" });
            press({ key: "x", shiftKey: true });

            return serializedBody();
        });

        assert.match(body, /^\[code\].*hello.*\[\/code\]$/);
        assert.ok(body.includes("<b>"));
        assert.ok(body.includes("<em>"));
        assert.ok(body.includes("<u>"));
        assert.ok(body.includes("<strike>"));
    });

    it("toggles headings and blockquotes on and off via shortcuts", async () => {
        await app.resetEditor("<p>Section</p>");

        const res = await app.evaluate(() => {
            const press = (init) =>
                editor.dispatchEvent(
                    new KeyboardEvent("keydown", {
                        bubbles: true,
                        cancelable: true,
                        ctrlKey: true,
                        ...init,
                    }),
                );

            placeCaretAtEnd(editor.querySelector("p"));
            press({ code: "Digit2", altKey: true });
            const afterH2 = serializedBody();

            press({ code: "Digit2", altKey: true });
            const afterH2Off = serializedBody();

            press({ code: "Period", shiftKey: true });
            const afterQuote = serializedBody();

            press({ code: "Period", shiftKey: true });
            const afterQuoteOff = serializedBody();

            return { afterH2, afterH2Off, afterQuote, afterQuoteOff };
        });

        assert.equal(res.afterH2, "[code]<h2>Section</h2>[/code]");
        assert.equal(res.afterH2Off, "Section");
        assert.equal(res.afterQuote, "[code]<blockquote>Section</blockquote>[/code]");
        assert.equal(res.afterQuoteOff, "Section");
    });

    it("toggles inline code on a selection, refuses cross-block selection, and removes it on second press", async () => {
        await app.resetEditor("<p>run build now</p>");

        const res = await app.evaluate(() => {
            const text = editor.querySelector("p").firstChild;
            const range = document.createRange();
            range.setStart(text, 4);
            range.setEnd(text, 9);
            const sel = window.getSelection();
            sel.removeAllRanges();
            sel.addRange(range);

            const press = () =>
                editor.dispatchEvent(
                    new KeyboardEvent("keydown", {
                        bubbles: true,
                        cancelable: true,
                        ctrlKey: true,
                        code: "Backquote",
                    }),
                );

            press();
            const wrapped = serializedBody();
            const active = commands.inlineCode.isActive(null, getSelectedElement());

            press();
            const unwrapped = serializedBody();

            return { wrapped, active, unwrapped };
        });

        assert.equal(res.wrapped, "run [code]<b><code>build</code></b>[/code] now");
        assert.equal(res.active, true);
        assert.equal(res.unwrapped, "run build now");
    });

    it("builds a single code block across multiple paragraphs and toggles it back to paragraphs", async () => {
        await app.resetEditor("<p>line 1</p><p>line 2</p>");

        const res = await app.evaluate(() => {
            const ps = editor.querySelectorAll("p");
            const range = document.createRange();
            range.setStart(ps[0].firstChild, 0);
            range.setEnd(ps[1].firstChild, 6);
            const sel = window.getSelection();
            sel.removeAllRanges();
            sel.addRange(range);

            const pressCodeBlock = () =>
                editor.dispatchEvent(
                    new KeyboardEvent("keydown", {
                        bubbles: true,
                        cancelable: true,
                        ctrlKey: true,
                        shiftKey: true,
                        code: "Backquote",
                    }),
                );

            pressCodeBlock();
            const inPre = serializedBody();
            const preCount = editor.querySelectorAll("pre").length;

            pressCodeBlock();
            const afterToggle = serializedBody();

            return { inPre, preCount, afterToggle };
        });

        assert.equal(res.preCount, 1);
        assert.equal(res.inPre, "[code]<pre><code>line 1\nline 2</code></pre>[/code]");
        assert.equal(res.afterToggle, "line 1\nline 2");
    });

    it("preserves inline code on ranged Clear formatting while stripping bold/italic", async () => {
        await app.resetEditor("<p><b>bold</b> <code>keep</code> <i>ital</i></p>");

        const body = await app.evaluate(() => {
            const p = editor.querySelector("p");
            const range = document.createRange();
            range.selectNodeContents(p);
            const sel = window.getSelection();
            sel.removeAllRanges();
            sel.addRange(range);

            editor.dispatchEvent(
                new KeyboardEvent("keydown", {
                    bubbles: true,
                    cancelable: true,
                    ctrlKey: true,
                    code: "Backslash",
                }),
            );

            return serializedBody();
        });

        assert.equal(body, "bold [code]<b><code>keep</code></b>[/code] ital");
    });

    it("blocks inserting a link when selection touches a <pre> block", async () => {
        await app.resetEditor("<pre>const url = 1;</pre>");

        const dialogOpened = await app.evaluate(() => {
            const pre = editor.querySelector("pre");
            const range = document.createRange();
            range.selectNodeContents(pre);
            const sel = window.getSelection();
            sel.removeAllRanges();
            sel.addRange(range);

            applyCommand("link");
            return linkDialog.open;
        });

        assert.equal(dialogOpened, false);
    });

    it("supports custom undo and redo via Ctrl+Z and Ctrl+Y", async () => {
        await app.resetEditor("<p>start</p>");

        const res = await app.evaluate(() => {
            const p = editor.querySelector("p");
            const range = document.createRange();
            range.selectNodeContents(p);
            const sel = window.getSelection();
            sel.removeAllRanges();
            sel.addRange(range);

            const press = (init) =>
                editor.dispatchEvent(
                    new KeyboardEvent("keydown", {
                        bubbles: true,
                        cancelable: true,
                        ctrlKey: true,
                        ...init,
                    }),
                );

            press({ key: "b" });
            const bolded = serializedBody();

            press({ key: "z" });
            const undone = serializedBody();

            press({ key: "y" });
            const redone = serializedBody();

            return { bolded, undone, redone };
        });

        assert.equal(res.bolded, "[code]<b>start</b>[/code]");
        assert.equal(res.undone, "start");
        assert.equal(res.redone, "[code]<b>start</b>[/code]");
    });

    it("runs toolbar buttons via mousedown delegation and updates aria-pressed state", async () => {
        await app.resetEditor("<p>toolbar</p>");

        const res = await app.evaluate(() => {
            const p = editor.querySelector("p");
            const range = document.createRange();
            range.selectNodeContents(p);
            const sel = window.getSelection();
            sel.removeAllRanges();
            sel.addRange(range);

            const boldBtn = toolbar.querySelector('button[data-cmd="bold"]');
            boldBtn.dispatchEvent(
                new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 0 }),
            );
            updateToolbarState();

            return {
                body: serializedBody(),
                pressed: boldBtn.getAttribute("aria-pressed"),
            };
        });

        assert.equal(res.body, "[code]<b>toolbar</b>[/code]");
        assert.equal(res.pressed, "true");
    });

    it("converts typed Markdown markers on both <p> and bare editor lines", async () => {
        await app.resetEditor("## Title");

        const headingBody = await app.evaluate(() => {
            const text = editor.firstChild;
            const range = document.createRange();
            range.setStart(text, 3);
            range.collapse(true);
            const sel = window.getSelection();
            sel.removeAllRanges();
            sel.addRange(range);

            editor.dispatchEvent(
                new InputEvent("input", {
                    bubbles: true,
                    inputType: "insertText",
                    data: " ",
                }),
            );

            return serializedBody();
        });

        assert.equal(headingBody, "[code]<h2>Title</h2>[/code]");

        await app.resetEditor("<p>- item</p>");

        const listBody = await app.evaluate(() => {
            const text = editor.querySelector("p").firstChild;
            const range = document.createRange();
            range.setStart(text, 2);
            range.collapse(true);
            const sel = window.getSelection();
            sel.removeAllRanges();
            sel.addRange(range);

            editor.dispatchEvent(
                new InputEvent("input", {
                    bubbles: true,
                    inputType: "insertText",
                    data: " ",
                }),
            );

            return serializedBody();
        });

        assert.equal(listBody, "[code]<ul><li>item</li></ul>[/code]");
    });

    it("converts typed backtick pairs into inline code", async () => {
        await app.resetEditor("<p>run `cmd`</p>");

        const body = await app.evaluate(() => {
            const text = editor.querySelector("p").firstChild;
            const range = document.createRange();
            range.setStart(text, text.data.length);
            range.collapse(true);
            const sel = window.getSelection();
            sel.removeAllRanges();
            sel.addRange(range);

            editor.dispatchEvent(
                new InputEvent("input", {
                    bubbles: true,
                    inputType: "insertText",
                    data: "`",
                }),
            );

            return serializedBody();
        });

        assert.equal(body, "run [code]<b><code>cmd</code></b>[/code]");
    });

    it("nests and outdents list items with Tab and Shift+Tab", async () => {
        await app.resetEditor("<ul><li>One</li><li>Two</li></ul>");

        const res = await app.evaluate(() => {
            const second = editor.querySelectorAll("li")[1];
            placeCaretAtEnd(second);

            editor.dispatchEvent(
                new KeyboardEvent("keydown", {
                    bubbles: true,
                    cancelable: true,
                    key: "Tab",
                }),
            );
            const nested = serializedBody();

            editor.dispatchEvent(
                new KeyboardEvent("keydown", {
                    bubbles: true,
                    cancelable: true,
                    key: "Tab",
                    shiftKey: true,
                }),
            );
            const outdented = serializedBody();

            return { nested, outdented };
        });

        assert.equal(
            res.nested,
            "[code]<ul><li>One<ul><li>Two</li></ul></li></ul>[/code]",
        );
        assert.equal(
            res.outdented,
            "[code]<ul><li>One</li><li>Two</li></ul>[/code]",
        );
    });

    it("exits <pre> on Enter at an empty trailing line and steps out of inline <code> with ArrowRight", async () => {
        await app.resetEditor("<pre>code line\n</pre>");

        const preExit = await app.evaluate(() => {
            const pre = editor.querySelector("pre");
            placeCaretAtEnd(pre);

            editor.dispatchEvent(
                new KeyboardEvent("keydown", {
                    bubbles: true,
                    cancelable: true,
                    key: "Enter",
                }),
            );

            return {
                hasP: Boolean(editor.querySelector("p")),
                preText: editor.querySelector("pre")?.textContent,
                inP: Boolean(getSelectedElement()?.closest("p")),
            };
        });

        assert.deepEqual(preExit, {
            hasP: true,
            preText: "code line",
            inP: true,
        });

        await app.resetEditor("<p><code>fn</code></p>");

        const arrowExit = await app.evaluate(() => {
            const code = editor.querySelector("code");
            placeCaretAtEnd(code);

            editor.dispatchEvent(
                new KeyboardEvent("keydown", {
                    bubbles: true,
                    cancelable: true,
                    key: "ArrowRight",
                }),
            );

            return {
                stillInCode: Boolean(getSelectedElement()?.closest("code")),
            };
        });

        assert.equal(arrowExit.stillInCode, false);
    });

    it("handles paste: URL over selection links text, paste in <pre> inserts plain text, Markdown paste converts", async () => {
        await app.resetEditor("<p>click here</p>");

        const linked = await app.evaluate(() => {
            const text = editor.querySelector("p").firstChild;
            const range = document.createRange();
            range.setStart(text, 6);
            range.setEnd(text, 10);
            const sel = window.getSelection();
            sel.removeAllRanges();
            sel.addRange(range);

            const dt = new DataTransfer();
            dt.setData("text/plain", "https://example.com");
            editor.dispatchEvent(
                new ClipboardEvent("paste", {
                    bubbles: true,
                    cancelable: true,
                    clipboardData: dt,
                }),
            );

            return serializedBody();
        });

        assert.equal(linked, 'click [code]<a href="https://example.com">here</a>[/code]');

        await app.resetEditor("<pre>x = </pre>");

        const prePasted = await app.evaluate(() => {
            placeCaretAtEnd(editor.querySelector("pre"));
            const dt = new DataTransfer();
            dt.setData("text/plain", "<b>1</b>");
            dt.setData("text/html", "<b>1</b>");
            insertClipboard(dt);
            return serializedBody();
        });

        assert.equal(prePasted, "[code]<pre><code>x = &lt;b&gt;1&lt;/b&gt;</code></pre>[/code]");

        await app.resetEditor("");

        const mdPasted = await app.evaluate(() => {
            placeCaret(editor);
            const dt = new DataTransfer();
            dt.setData("text/plain", "# Title\n- one\n- two");
            insertClipboard(dt);
            return serializedBody();
        });

        assert.equal(
            mdPasted,
            "[code]<h1>Title</h1>[/code]\n[code]<ul><li>one</li><li>two</li></ul>[/code]",
        );
    });

    it("toggles modal preview with Ctrl+Alt+P (by code or key) and toggles settings with Ctrl+/", async () => {
        await app.resetEditor("<p>Preview body</p>");

        const res = await app.evaluate(() => {
            const pressOn = (target, init) =>
                target.dispatchEvent(
                    new KeyboardEvent("keydown", {
                        bubbles: true,
                        cancelable: true,
                        ctrlKey: true,
                        ...init,
                    }),
                );

            editor.focus();
            pressOn(editor, { code: "KeyP", altKey: true });
            const openedByCode = previewDialog.open;

            pressOn(document.body, { key: "p", altKey: true });
            const closedByKey = !previewDialog.open;

            pressOn(editor, { key: "p", altKey: true });
            const openedByKey = previewDialog.open;
            previewDialog.close();

            pressOn(editor, { key: "/" });
            const settingsOpened = settingsDialog.open;

            pressOn(document.body, { key: "/" });
            const settingsClosed = !settingsDialog.open;

            return {
                openedByCode,
                closedByKey,
                openedByKey,
                settingsOpened,
                settingsClosed,
            };
        });

        assert.deepEqual(res, {
            openedByCode: true,
            closedByKey: true,
            openedByKey: true,
            settingsOpened: true,
            settingsClosed: true,
        });
    });

    it("toggles word and character count in settings and persists to localStorage", async () => {
        await app.resetEditor("<p>one two three</p>");

        const res = await app.evaluate(() => {
            const initiallyVisible = !editorMeta.hidden && editorMeta.textContent.includes("3 words");

            showWordCountInput.checked = false;
            showWordCountInput.dispatchEvent(new Event("change"));

            const hiddenAfterOff = editorMeta.hidden;
            const storedOff = window.localStorage.getItem(storageKeys.showWordCount);

            restoreShowWordCount();
            const stillHiddenAfterRestore = editorMeta.hidden;

            showWordCountInput.checked = true;
            showWordCountInput.dispatchEvent(new Event("change"));

            const visibleAgain = !editorMeta.hidden && editorMeta.textContent.includes("3 words");

            return {
                initiallyVisible,
                hiddenAfterOff,
                storedOff,
                stillHiddenAfterRestore,
                visibleAgain,
            };
        });

        assert.deepEqual(res, {
            initiallyVisible: true,
            hiddenAfterOff: true,
            storedOff: "false",
            stillHiddenAfterRestore: true,
            visibleAgain: true,
        });
    });

    it("allows narrowing the editor below 840px down to the minimum bound", async () => {
        const res = await app.evaluate(() => {
            const clampedSmall = clampMainWidth(200);
            const clampedMid = clampMainWidth(500);
            persistEditorWidth(500);
            const stored = window.localStorage.getItem(storageKeys.editorWidth);
            resetEditorWidth();
            const clearedAfterReset = window.localStorage.getItem(storageKeys.editorWidth);

            return { clampedSmall, clampedMid, stored, clearedAfterReset };
        });

        assert.deepEqual(res, {
            clampedSmall: 360,
            clampedMid: 500,
            stored: "500",
            clearedAfterReset: null,
        });
    });

    it("keeps saved messages slide-in panel open while interacting with the editor", async () => {
        await app.resetEditor("<p>draft</p>");

        const res = await app.evaluate(() => {
            setSavedMenuOpen(true);
            const openClass = document.body.classList.contains("saved-drawer-open");

            editor.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }));
            const stillOpenAfterEditorClick = !savedMenu.hidden;

            setSavedMenuOpen(false);
            const closedClass = !document.body.classList.contains("saved-drawer-open");

            return { openClass, stillOpenAfterEditorClick, closedClass };
        });

        assert.deepEqual(res, {
            openClass: true,
            stillOpenAfterEditorClick: true,
            closedClass: true,
        });
    });

    it("exits bulleted lists on Enter for empty, nested, and pasted-paragraph items", async () => {
        await app.resetEditor("<ul><li>One</li><li><p><br></p></li></ul>");

        const topExit = await app.evaluate(() => {
            const emptyP = editor.querySelector("li p");
            placeCaret(emptyP);

            editor.dispatchEvent(
                new KeyboardEvent("keydown", {
                    bubbles: true,
                    cancelable: true,
                    key: "Enter",
                }),
            );

            return {
                html: editor.innerHTML,
                inList: Boolean(getSelectedElement()?.closest("li")),
                inP: Boolean(getSelectedElement()?.closest("p")),
            };
        });

        assert.equal(topExit.html, "<ul><li>One</li></ul><p><br></p>");
        assert.equal(topExit.inList, false);
        assert.equal(topExit.inP, true);

        await app.resetEditor("<ul><li>Parent<ul><li>\u200b</li></ul></li></ul>");

        const nestedExit = await app.evaluate(() => {
            const nestedLi = editor.querySelector("ul ul li");
            placeCaretAtEnd(nestedLi);

            const pressEnter = () =>
                editor.dispatchEvent(
                    new KeyboardEvent("keydown", {
                        bubbles: true,
                        cancelable: true,
                        key: "Enter",
                    }),
                );

            pressEnter();
            const afterFirst = editor.querySelectorAll("ul").length;
            const stillInLi = Boolean(getSelectedElement()?.closest("li"));

            pressEnter();
            const afterSecondInLi = Boolean(getSelectedElement()?.closest("li"));
            const body = serializedBody();

            return { afterFirst, stillInLi, afterSecondInLi, body };
        });

        assert.deepEqual(nestedExit, {
            afterFirst: 1,
            stillInLi: true,
            afterSecondInLi: false,
            body: "[code]<ul><li>Parent</li></ul>[/code]",
        });
    });

    it("removes bullets via Backspace at start of item and Shift+Tab on top-level item", async () => {
        await app.resetEditor("<ul><li>First</li><li>Middle</li><li>Last</li></ul>");

        const afterBackspace = await app.evaluate(() => {
            const middle = editor.querySelectorAll("li")[1];
            placeCaret(middle);

            editor.dispatchEvent(
                new KeyboardEvent("keydown", {
                    bubbles: true,
                    cancelable: true,
                    key: "Backspace",
                }),
            );

            return {
                html: editor.innerHTML,
                inList: Boolean(getSelectedElement()?.closest("li")),
            };
        });

        assert.equal(
            afterBackspace.html,
            "<ul><li>First</li></ul><p>Middle</p><ul><li>Last</li></ul>",
        );
        assert.equal(afterBackspace.inList, false);

        await app.resetEditor("<ul><li>Solo</li></ul>");

        const afterShiftTab = await app.evaluate(() => {
            placeCaretAtEnd(editor.querySelector("li"));

            editor.dispatchEvent(
                new KeyboardEvent("keydown", {
                    bubbles: true,
                    cancelable: true,
                    key: "Tab",
                    shiftKey: true,
                }),
            );

            return {
                html: editor.innerHTML,
                inList: Boolean(getSelectedElement()?.closest("li")),
            };
        });

        assert.equal(afterShiftTab.html, "<p>Solo</p>");
        assert.equal(afterShiftTab.inList, false);
    });

    it("toggles bullets cleanly on br-separated lines, nested items, and mixed selections", async () => {
        await app.resetEditor("one<br>two<br>three");

        const brToggle = await app.evaluate(() => {
            const twoNode = [...editor.childNodes].find(
                (n) => n.nodeType === Node.TEXT_NODE && n.data === "two",
            );
            const range = document.createRange();
            range.setStart(twoNode, 1);
            range.collapse(true);
            const sel = window.getSelection();
            sel.removeAllRanges();
            sel.addRange(range);

            applyCommand("insertUnorderedList");
            const added = serializedBody();
            const activeAfterAdd = commands.insertUnorderedList.isActive(
                null,
                getSelectedElement(),
            );

            applyCommand("insertUnorderedList");
            const removed = serializedBody();
            const activeAfterRemove = commands.insertUnorderedList.isActive(
                null,
                getSelectedElement(),
            );

            return { added, activeAfterAdd, removed, activeAfterRemove };
        });

        assert.deepEqual(brToggle, {
            added: "one\n[code]<ul><li>two</li></ul>[/code]\nthree",
            activeAfterAdd: true,
            removed: "one\ntwo\nthree",
            activeAfterRemove: false,
        });

        await app.resetEditor("<ul><li>Parent<ul><li>Child</li></ul></li></ul>");

        const nestedToggle = await app.evaluate(() => {
            const child = editor.querySelector("ul ul li");
            placeCaretAtEnd(child);

            applyCommand("insertUnorderedList");

            return {
                html: editor.innerHTML,
                active: commands.insertUnorderedList.isActive(
                    null,
                    getSelectedElement(),
                ),
            };
        });

        assert.equal(nestedToggle.html, "<ul><li>Parent</li></ul><p>Child</p>");
        assert.equal(nestedToggle.active, false);

        await app.resetEditor("<p>Intro</p><ul><li>One</li></ul>");

        const mixedToggle = await app.evaluate(() => {
            const range = document.createRange();
            range.setStart(editor.querySelector("p").firstChild, 0);
            range.setEnd(editor.querySelector("li").firstChild, 3);
            const sel = window.getSelection();
            sel.removeAllRanges();
            sel.addRange(range);

            applyCommand("insertUnorderedList");

            return serializedBody();
        });

        assert.equal(mixedToggle, "[code]<ul><li>Intro</li><li>One</li></ul>[/code]");
    });

    it("converts typed list markers with nbsp before existing text and merges with adjacent lists", async () => {
        await app.resetEditor("<ul><li>First</li></ul><p>-\u00a0Second</p>");

        const body = await app.evaluate(() => {
            const text = editor.querySelector("p").firstChild;
            const range = document.createRange();
            range.setStart(text, 2);
            range.collapse(true);
            const sel = window.getSelection();
            sel.removeAllRanges();
            sel.addRange(range);

            editor.dispatchEvent(
                new InputEvent("input", {
                    bubbles: true,
                    inputType: "insertText",
                    data: "\u00a0",
                }),
            );

            return serializedBody();
        });

        assert.equal(body, "[code]<ul><li>First</li><li>Second</li></ul>[/code]");
    });

    it("keeps pasted paragraphs at zero vertical margin matching editor divs", async () => {
        await app.resetEditor("<p>OneNote line 1</p><p>OneNote line 2</p><div>Typed line</div>");

        const margins = await app.evaluate(() => {
            const pStyle = getComputedStyle(editor.querySelector("p"));
            const divStyle = getComputedStyle(editor.querySelector("div"));

            return {
                pTop: pStyle.marginTop,
                pBottom: pStyle.marginBottom,
                divTop: divStyle.marginTop,
                divBottom: divStyle.marginBottom,
            };
        });

        assert.deepEqual(margins, {
            pTop: "0px",
            pBottom: "0px",
            divTop: "0px",
            divBottom: "0px",
        });
    });
});
