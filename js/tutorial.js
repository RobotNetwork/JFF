/* On-demand walkthrough dialog opened from Settings.
   Load order matters: keep the <script> tag for this file after dialogs.js
   (closeOnBackdrop). */

/* ---------- Tutorial ---------- */

const tutorialSteps = [
    ...tutorialDialog.querySelectorAll(".tutorial-step"),
];

let tutorialIndex = 0;

/*
 * Steps are switched with the hidden attribute rather than rebuilt, so the
 * screenshots are decoded once and the scroll position of one step does not
 * follow the next. Back is hidden at the start: the first screen offers only
 * the way forward, and it appears once there is something to go back to.
 */
function showTutorialStep(index) {
    tutorialIndex = Math.max(0, Math.min(index, tutorialSteps.length - 1));

    tutorialSteps.forEach((step, stepIndex) => {
        step.hidden = stepIndex !== tutorialIndex;
    });

    tutorialBack.hidden = tutorialIndex === 0;
    tutorialNext.textContent =
        tutorialIndex === tutorialSteps.length - 1 ? "Done" : "Next";
    if (tutorialCounter) {
        tutorialCounter.textContent = `${tutorialIndex + 1} / ${tutorialSteps.length}`;
    }
    tutorialBody.scrollTop = 0;
}

/*
 * showModal throws on a dialog that is already open, so reopening from the
 * Settings panel while the walkthrough is up only brings it forward.
 */
function openTutorial() {
    showTutorialStep(0);

    if (!tutorialDialog.open) tutorialDialog.showModal();
}

let openedTutorialFromSettings = false;

tutorialDialog.addEventListener("close", () => {
    if (openedTutorialFromSettings) {
        openedTutorialFromSettings = false;
        settingsBtn.focus();
    }
});

tutorialClose.addEventListener("click", () => {
    tutorialDialog.close();
});

tutorialBack.addEventListener("click", () => {
    showTutorialStep(tutorialIndex - 1);
});

tutorialNext.addEventListener("click", () => {
    if (tutorialIndex === tutorialSteps.length - 1) {
        tutorialDialog.close();
        return;
    }

    showTutorialStep(tutorialIndex + 1);
});

/*
 * The arrow keys move between steps while the dialog has focus. Text inputs
 * are skipped so they keep their own arrow behaviour even though no step has
 * one today.
 */
tutorialDialog.addEventListener("keydown", (event) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    if (event.target.matches("input, textarea, select")) return;

    event.preventDefault();

    showTutorialStep(
        tutorialIndex + (event.key === "ArrowRight" ? 1 : -1),
    );
});

tutorialOpenBtn.addEventListener("click", () => {
    openedTutorialFromSettings = true;

    if (settingsDialog.open) settingsDialog.close();

    openTutorial();
});

closeOnBackdrop(tutorialDialog, () => tutorialDialog.close());
