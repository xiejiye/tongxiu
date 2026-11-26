"use strict";
const { app, BrowserWindow, Menu, ipcMain, dialog, shell } = require('electron');
const log = require('electron-log');
const { py, saveFile, replaceDir } = require("../runtimes/utils");
const { basename, join, resolve } = require("path");
const { copyFileSync, existsSync, mkdirSync } = require("node:fs");
const { v4: uuidv4 } = require('uuid');
const os = require('os');
const path = require("path");
const { execFileSync, spawn } = require('child_process');
const fs = require("fs");
const MNT_DATA_DIR = '/mnt/data/';
// 在 file.js 中添加
ipcMain.handle('open-local-file', async (event, filePath, sessionId) => {
    try {
        // 处理 sandbox: 前缀
        if (filePath.startsWith('sandbox:')) {
            filePath = filePath.slice(8);
            const { replacedText } = replaceDir(MNT_DATA_DIR, filePath, sessionId);
            filePath = replacedText;
        }
        else {
            const { replacedText } = replaceDir(MNT_DATA_DIR, filePath, sessionId);
            filePath = replacedText;
        }
        // 检查文件是否存在
        if (!fs.existsSync(filePath)) {
            throw new Error(`File does not exist: ${filePath}`);
        }
        // 使用系统默认应用打开文件
        await shell.openPath(filePath);
        return { success: true };
    }
    catch (error) {
        console.error('Error opening local file:', error);
        return { success: false, error: error.message };
    }
});
module.exports = function initFile() {
    console.log('文件处理已初始化.');
};
//# sourceMappingURL=file.js.map