"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.createBrowserInstallProgressReporter = createBrowserInstallProgressReporter;
/** Coalesce download chunks before logging, IPC and installation callbacks. */
function createBrowserInstallProgressReporter(publish) {
    let pending;
    let timer;
    return (progress) => {
        if (progress.stage !== 'downloading') {
            clearTimeout(timer);
            timer = undefined;
            pending = undefined;
            publish(progress);
            return;
        }
        pending = progress;
        if (timer)
            return;
        timer = setTimeout(() => {
            timer = undefined;
            const latest = pending;
            pending = undefined;
            if (!latest)
                return;
            // Playwright's own installer reports text; normalize it at the producer.
            const percent = latest.percent ?? Number(latest.line.match(/\b(\d{1,3})%/)?.[1]);
            publish(Number.isFinite(percent) && percent >= 0 && percent <= 100
                ? { ...latest, percent }
                : latest);
        }, 200);
        timer.unref?.();
    };
}
//# sourceMappingURL=browserInstallProgress.js.map