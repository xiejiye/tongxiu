"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.registerMobileRelayAppLifecycle = registerMobileRelayAppLifecycle;
function registerMobileRelayAppLifecycle(options) {
    let disposed = false;
    let blurTimer;
    const handleSuspend = () => options.manager.suspendMobileRelay();
    const handleResume = () => options.manager.resumeMobileRelay();
    const handleFocus = () => {
        if (blurTimer)
            clearTimeout(blurTimer);
        blurTimer = undefined;
        options.manager.setMobileRelayActivity('active');
    };
    const handleBlur = () => {
        if (blurTimer)
            clearTimeout(blurTimer);
        blurTimer = setTimeout(() => {
            blurTimer = undefined;
            if (!disposed && !options.hasFocusedWindow()) {
                options.manager.setMobileRelayActivity('idle');
            }
        }, 0);
    };
    options.powerMonitor.on('suspend', handleSuspend);
    options.powerMonitor.on('resume', handleResume);
    options.app.on('browser-window-focus', handleFocus);
    options.app.on('browser-window-blur', handleBlur);
    return () => {
        if (disposed)
            return;
        disposed = true;
        if (blurTimer)
            clearTimeout(blurTimer);
        blurTimer = undefined;
        options.powerMonitor.removeListener('suspend', handleSuspend);
        options.powerMonitor.removeListener('resume', handleResume);
        options.app.removeListener('browser-window-focus', handleFocus);
        options.app.removeListener('browser-window-blur', handleBlur);
    };
}
//# sourceMappingURL=mobileRelayAppLifecycle.js.map