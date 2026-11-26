"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.webLoginResources = void 0;
exports.webLoginLanguage = webLoginLanguage;
const enterprise_1 = require("./enterprise");
exports.webLoginResources = {
    zh: {
        appName: `${(0, enterprise_1.enterpriseName)('zh')}客户端`,
        callbackTimeout: '等待浏览器登录结果超时，请重新发起登录。',
        compatibility: {
            action: '无法返回客户端？使用兼容登录',
            pending: '请在浏览器中完成兼容登录（5 分钟内有效）',
            cancel: '取消兼容登录',
            failed: '兼容登录未完成，请重试。',
            timeout: '兼容登录已超时，请重新发起。',
        },
        callback: {
            title: (0, enterprise_1.enterpriseName)('zh'),
            invalid: '登录回调无效，请从客户端重新发起',
            used: '此登录请求已处理',
            success: '登录成功',
            failed: '登录未完成，请从客户端重试',
            returnToApp: `请返回${(0, enterprise_1.enterpriseName)('zh')}客户端。可以关闭此页面。`,
        },
    },
    en: {
        appName: (0, enterprise_1.enterpriseName)('en'),
        callbackTimeout: 'Timed out waiting for the browser sign-in result. Start sign-in again.',
        compatibility: {
            action: 'Unable to return to the app? Use compatibility sign-in',
            pending: 'Complete compatibility sign-in in your browser within 5 minutes.',
            cancel: 'Cancel compatibility sign-in',
            failed: 'Compatibility sign-in did not complete. Try again.',
            timeout: 'Compatibility sign-in expired. Start again.',
        },
        callback: {
            title: (0, enterprise_1.enterpriseName)('en'),
            invalid: 'Invalid sign-in callback. Start again from the app.',
            used: 'This sign-in request has already been processed.',
            success: 'Signed in',
            failed: 'Sign-in did not complete. Try again from the app.',
            returnToApp: `Return to ${(0, enterprise_1.enterpriseName)('en')}. You can close this page.`,
        },
    },
    ja: {
        appName: (0, enterprise_1.enterpriseName)('ja'),
        callbackTimeout: 'ブラウザーのログイン結果の待機がタイムアウトしました。ログインをやり直してください。',
        compatibility: {
            action: 'アプリに戻れない場合は互換ログインを利用',
            pending: '5 分以内にブラウザーで互換ログインを完了してください。',
            cancel: '互換ログインをキャンセル',
            failed: '互換ログインが完了しませんでした。もう一度お試しください。',
            timeout: '互換ログインの有効期限が切れました。やり直してください。',
        },
        callback: {
            title: (0, enterprise_1.enterpriseName)('ja'),
            invalid: '無効なログインコールバックです。アプリからやり直してください。',
            used: 'このログインリクエストは処理済みです。',
            success: 'ログインしました',
            failed: 'ログインが完了しませんでした。アプリからやり直してください。',
            returnToApp: `${(0, enterprise_1.enterpriseName)('ja')} に戻ってください。このページは閉じて構いません。`,
        },
    },
};
function webLoginLanguage(language) {
    const locale = language?.toLowerCase() || 'zh';
    return locale.startsWith('zh') ? 'zh' : locale.startsWith('ja') ? 'ja' : 'en';
}
//# sourceMappingURL=web-login.js.map