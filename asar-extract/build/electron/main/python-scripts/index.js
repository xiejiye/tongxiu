/* -----------------------------------------------------------------------------
| Copyright (c) Jupyter Development Team.
| Distributed under the terms of the Modified BSD License.
|----------------------------------------------------------------------------*/
'use strict';
const services = require('@jupyterlab/services');
// Start a new session.
const options = {
    path: 'foo.ipynb',
    type: 'notebook',
    name: 'foo.ipynb',
    kernel: {
        name: 'python3'
    }
};
/* eslint-disable no-console */
console.log('Starting session…');
const kernelManager = new services.KernelManager();
const sessionManager = new services.SessionManager({ kernelManager });
let session;
sessionManager
    .startNew(options)
    .then(function (s) {
    // Rename the session.
    session = s;
    return session.setPath('bar.ipynb');
})
    .then(function () {
    console.log('Session renamed to', session.path);
    // Execute and handle replies on the kernel.
    const future = session.kernel.requestExecute({
        code: '' +
            '# 被测试的代码\n' +
            'def add(a, b):\n' +
            '    """返回两个数字的和"""\n' +
            '    return a + b\n' +
            'add(4, 2)' // 返回结果
    });
    // 监听输出
    future.onIOPub = function (msg) {
        if (msg.header.msg_type === 'execute_result') {
            console.log('Execution result:', msg.content.data['text/plain']);
        }
        else if (msg.header.msg_type === 'stream') {
            console.log('Stream output:', msg.content.text);
        }
    };
    // future.onReply = function (reply) {
    //     console.log('Got execute reply', reply);
    //     // 检查输出是否在 reply.content 中
    //     if (reply.content.status === 'ok') {
    //         console.log('Execution count:', reply.content.execution_count);
    //         console.log('Output:', reply.content.payload['text/plain']);
    //     } else {
    //         console.error('Error:', reply.content.ename, reply.content.evalue);
    //     }
    // };
    return future.done;
})
    .then(function () {
    console.log('Future is fulfilled');
    // Shut down the session.
    return session.shutdown();
})
    .then(function () {
    console.log('Session shut down');
    process.exit(0);
})
    .catch(function (err) {
    console.error(err);
    process.exit(1);
});
//# sourceMappingURL=index.js.map