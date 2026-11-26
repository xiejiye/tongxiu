"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.execAppFile = exports.spawnAppProcess = void 0;
exports.createWindowsProcessJob = createWindowsProcessJob;
const node_child_process_1 = require("node:child_process");
let nativeApi;
function loadApi() {
    if (process.platform !== 'win32' || !['x64', 'arm64'].includes(process.arch)) {
        throw new Error('Windows process jobs require Windows x64 or arm64');
    }
    if (!nativeApi) {
        // Lazy load: macOS/Linux never load this native dependency.
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const kernel = require('koffi').load('kernel32.dll');
        nativeApi = {
            CreateJobObjectW: kernel.func('void * __stdcall CreateJobObjectW(void *, str16)'),
            SetInformationJobObject: kernel.func('int __stdcall SetInformationJobObject(void *, int, void *, uint32)'),
            OpenProcess: kernel.func('void * __stdcall OpenProcess(uint32, int, uint32)'),
            AssignProcessToJobObject: kernel.func('int __stdcall AssignProcessToJobObject(void *, void *)'),
            QueryInformationJobObject: kernel.func('int __stdcall QueryInformationJobObject(void *, int, void *, uint32, void *)'),
            TerminateJobObject: kernel.func('int __stdcall TerminateJobObject(void *, uint32)'),
            CloseHandle: kernel.func('int __stdcall CloseHandle(void *)'),
            GetLastError: kernel.func('uint32 __stdcall GetLastError()'),
        };
    }
    return nativeApi;
}
const invalidHandle = (handle) => handle == null || handle === 0 || handle === 0n;
/** One non-inheritable Job handle per owned process group, held by Electron Main.
 * Closing Main (including a crash) closes the handle and kills all Job members.
 * The updater and unrelated processes are never assigned to this Job.
 */
function createWindowsProcessJob(api = loadApi()) {
    const fail = (operation) => Object.assign(new Error(`${operation} failed (Win32 ${api.GetLastError()})`), {
        code: 'BOX_AGENT_PROCESS_JOB_FAILED',
    });
    // Null security attributes make the handle non-inheritable. An unnamed Job
    // cannot be reopened by helpers. Membership does not give them a Job handle.
    const job = api.CreateJobObjectW(null, null);
    if (invalidHandle(job))
        throw fail('CreateJobObjectW');
    // JOBOBJECT_EXTENDED_LIMIT_INFORMATION: x64/arm64 size 144, LimitFlags offset 16.
    const limits = Buffer.alloc(144);
    // Keep kill-on-close armed; do not enable either BREAKAWAY flag.
    limits.writeUInt32LE(0x2000, 16); // JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
    if (!api.SetInformationJobObject(job, 9, limits, limits.length)) {
        const error = fail('SetInformationJobObject');
        api.CloseHandle(job);
        throw error;
    }
    let closed = false;
    const isEmpty = () => {
        if (closed)
            return true;
        // JOBOBJECT_BASIC_ACCOUNTING_INFORMATION.ActiveProcesses, not only the root PID.
        const accounting = Buffer.alloc(48);
        if (!api.QueryInformationJobObject(job, 1, accounting, accounting.length, null)) {
            throw fail('QueryInformationJobObject');
        }
        return accounting.readUInt32LE(40) === 0;
    };
    const close = () => {
        if (closed)
            return;
        if (!isEmpty())
            throw new Error('Cannot release a process job with live members');
        if (!api.CloseHandle(job))
            throw fail('CloseHandle');
        closed = true;
    };
    return {
        assign(pid) {
            if (closed || !Number.isSafeInteger(pid) || pid <= 0 || pid === process.pid) {
                throw new Error('Invalid Windows process job assignment');
            }
            const child = api.OpenProcess(0x101, 0, pid); // SET_QUOTA | TERMINATE
            if (invalidHandle(child))
                throw fail('OpenProcess');
            try {
                if (!api.AssignProcessToJobObject(job, child))
                    throw fail('AssignProcessToJobObject');
            }
            finally {
                api.CloseHandle(child);
            }
        },
        isEmpty,
        close,
        async terminateAndWait(timeoutMs = 2_000) {
            if (isEmpty()) {
                close();
                return true;
            }
            if (!api.TerminateJobObject(job, 1))
                throw fail('TerminateJobObject');
            const deadline = Date.now() + timeoutMs;
            while (!isEmpty()) {
                if (Date.now() >= deadline)
                    return false;
                await new Promise(resolve => setTimeout(resolve, 50));
            }
            close();
            return true;
        },
    };
}
let appJob;
/** Only for application-owned helpers. Main and the updater must stay outside
 * this Job so installer/relaunch children can survive Main's exit. Keep the
 * non-inheritable handle armed for Main's entire lifetime, including after a
 * helper root exits: its detached descendants may still be running.
 */
function launchAppProcess(launch) {
    if (process.platform !== 'win32')
        return launch();
    if (appJob === undefined) {
        try {
            appJob = createWindowsProcessJob();
        }
        catch (error) {
            // Job ownership supplements existing cleanup; it must not gate helpers.
            appJob = null;
            console.warn('[windows-process-job] unavailable; using existing process cleanup', error);
        }
    }
    const child = launch();
    // Node exposes the PID only after launch. Descendants created before this
    // assignment are not retroactively enrolled; this is not atomic containment.
    // ENOENT is delivered by ChildProcess's normal async error event.
    if (child.pid && appJob) {
        try {
            appJob.assign(child.pid);
            console.info('[windows-process-job] application helper assigned', { pid: child.pid });
        }
        catch (error) {
            // Keep this helper running and retain ownership of existing Job members.
            console.warn('[windows-process-job] helper assignment failed; using existing cleanup', {
                pid: child.pid,
                error,
            });
        }
    }
    return child;
}
exports.spawnAppProcess = ((...args) => launchAppProcess(() => (0, node_child_process_1.spawn)(...args)));
exports.execAppFile = ((...args) => launchAppProcess(() => (0, node_child_process_1.execFile)(...args)));
//# sourceMappingURL=windowsProcessJob.js.map