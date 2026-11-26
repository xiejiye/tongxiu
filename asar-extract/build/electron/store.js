"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const electron_settings_1 = __importDefault(require("electron-settings"));
/**
 * 创建一个基于 electron-settings 的存储系统
 * @returns {Promise<CustomStore>} 存储对象
 */
async function createStore() {
    try {
        // 创建一个简单的存储对象
        const store = {
            // 获取数据
            get: (key) => {
                try {
                    return electron_settings_1.default.getSync(key);
                }
                catch (error) {
                    console.error('读取存储数据失败:', error);
                    return undefined;
                }
            },
            // 设置数据
            set: async (key, value) => {
                try {
                    await electron_settings_1.default.set(key, value);
                }
                catch (error) {
                    console.error('保存数据失败:', error);
                    throw error;
                }
            },
            // 删除数据
            delete: async (key) => {
                try {
                    await electron_settings_1.default.unset(key);
                }
                catch (error) {
                    console.error('删除数据失败:', error);
                    throw error;
                }
            },
            // 清空存储
            clear: async () => {
                try {
                    await electron_settings_1.default.unsetSync();
                }
                catch (error) {
                    console.error('清空存储失败:', error);
                    throw error;
                }
            }
        };
        return store;
    }
    catch (error) {
        console.error('创建存储失败:', error);
        throw error;
    }
}
exports.default = createStore;
//# sourceMappingURL=store.js.map