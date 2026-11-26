"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.deckExportResources = void 0;
exports.isControlledDeckHtmlContent = isControlledDeckHtmlContent;
exports.deckExportResources = {
    zh: {
        pptx: '导出 PPT',
        html: '另存 HTML',
        exporting: '正在导出…',
        pptxTitle: '导出为可编辑 PowerPoint 文件',
        htmlTitle: '保存编辑后的 HTML 副本',
        unavailable: '当前预览不支持导出，请重新打开演示文稿。',
        expired: '预览或源文件已变化，请重新打开后导出。',
        busy: '已有导出正在进行，请稍候。',
        'runtime-unavailable': 'PPT 导出组件不可用，请在设置中修复本地运行时。',
        exists: '目标文件已存在，请选择新的文件名。',
        'export-failed': '导出失败，请重试。',
        canceled: '已取消导出',
        timeout: '导出超时，请重试。',
        savedPptx: 'PPT 已导出',
        savedHtml: 'HTML 副本已保存；原文件未覆盖',
        dialogTitle: '导出演示文稿',
        save: '保存',
    },
    en: {
        pptx: 'Export PPT',
        html: 'Save HTML as',
        exporting: 'Exporting…',
        pptxTitle: 'Export an editable PowerPoint file',
        htmlTitle: 'Save a copy of the edited HTML',
        unavailable: 'Export is unavailable in this preview. Reopen the presentation.',
        expired: 'The preview or source file changed. Reopen it before exporting.',
        busy: 'An export is already in progress. Please wait.',
        'runtime-unavailable': 'PPT export components are unavailable. Repair the local runtime in Settings.',
        exists: 'The destination already exists. Choose a new filename.',
        'export-failed': 'Export failed. Try again.',
        canceled: 'Export canceled',
        timeout: 'Export timed out. Try again.',
        savedPptx: 'PPT exported',
        savedHtml: 'HTML copy saved; the original file was kept',
        dialogTitle: 'Export presentation',
        save: 'Save',
    },
    ja: {
        pptx: 'PPT を出力',
        html: 'HTML を別名で保存',
        exporting: '出力中…',
        pptxTitle: '編集可能な PowerPoint ファイルを出力',
        htmlTitle: '編集した HTML のコピーを保存',
        unavailable: 'このプレビューでは出力できません。プレゼンテーションを開き直してください。',
        expired: 'プレビューまたは元のファイルが変更されました。開き直してから出力してください。',
        busy: '出力が進行中です。しばらくお待ちください。',
        'runtime-unavailable': 'PPT 出力コンポーネントを利用できません。設定でローカルランタイムを修復してください。',
        exists: '保存先のファイルは既に存在します。別のファイル名を選択してください。',
        'export-failed': '出力に失敗しました。再試行してください。',
        canceled: '出力をキャンセルしました',
        timeout: '出力がタイムアウトしました。再試行してください。',
        savedPptx: 'PPT を出力しました',
        savedHtml: 'HTML のコピーを保存しました。元のファイルは保持されています',
        dialogTitle: 'プレゼンテーションを出力',
        save: '保存',
    },
};
function isControlledDeckHtmlContent(content) {
    const metaTags = content.match(/<meta\b[^>]*>/gi) || [];
    return (metaTags.some(tag => /\bname\s*=\s*["']generator["']/i.test(tag) &&
        /\bcontent\s*=\s*["']Box Agent controlled deck v1["']/i.test(tag)) && /\bid\s*=\s*["']deck-document["']/i.test(content));
}
//# sourceMappingURL=deck-export.js.map