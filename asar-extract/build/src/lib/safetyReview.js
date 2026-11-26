"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.SAFETY_FAILED_MESSAGE = exports.SAFETY_REJECTED_MESSAGE = void 0;
exports.getSafetyErrorMessage = getSafetyErrorMessage;
exports.SAFETY_REJECTED_MESSAGE = '内容不符合平台要求，请检查后重试';
exports.SAFETY_FAILED_MESSAGE = '内容检测失败，请稍后重试';
// 后端错误码对应的客户端提示。
const SAFETY_ERROR_MESSAGES = {
    100000: '内容格式不正确，请检查后重试',
    100002: '内容不能为空，请检查后重试',
    100031: '内容过长，请缩短后重试',
    100043: '内容检测已取消，请重试',
    200001: '请先登录后再试',
    200002: '登录状态异常，请重新登录',
    200003: '登录状态已失效，请重新登录',
    200103: '请求过于频繁，请稍后重试',
    200202: '当前账号无权限使用内容检测',
    200512: '访客暂不支持内容检测，请登录后重试',
    999999: exports.SAFETY_FAILED_MESSAGE,
};
function getSafetyErrorMessage(code) {
    return (code && SAFETY_ERROR_MESSAGES[code]) || exports.SAFETY_FAILED_MESSAGE;
}
//# sourceMappingURL=safetyReview.js.map