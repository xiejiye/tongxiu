"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.DEFAULT_PETS_DIR = exports.DESKTOP_PET_BUBBLE_HEIGHT = exports.DESKTOP_PET_FRAME_HEIGHT = exports.DESKTOP_PET_FRAME_WIDTH = void 0;
exports.initUserPetsDir = initUserPetsDir;
exports.getUserPetsDir = getUserPetsDir;
exports.resolveDefaultPetsDir = resolveDefaultPetsDir;
exports.scanDesktopPets = scanDesktopPets;
exports.getDesktopPetRouteUrl = getDesktopPetRouteUrl;
exports.getDefaultDesktopPetPosition = getDefaultDesktopPetPosition;
exports.clampDesktopPetPosition = clampDesktopPetPosition;
exports.hideDesktopPetWindow = hideDesktopPetWindow;
exports.getDesktopPetWindowBounds = getDesktopPetWindowBounds;
exports.getDesktopPetWindowSize = getDesktopPetWindowSize;
const fs = __importStar(require("fs"));
const path = __importStar(require("path"));
exports.DESKTOP_PET_FRAME_WIDTH = 192;
exports.DESKTOP_PET_FRAME_HEIGHT = 208;
/** 气泡区域预留高度 */
exports.DESKTOP_PET_BUBBLE_HEIGHT = 80;
/** 用户自定义宠物目录名 */
const CUSTOM_PETS_DIRNAME = 'custom-pets';
/** 用户自定义宠物目录下的使用说明 */
const USER_PETS_README = `=== 自定义桌面宠物指南 ===

将你的宠物文件夹放到这个目录下，然后在设置中点击"刷新列表"即可加载。

【目录结构】

  custom-pets/
  └── 你的宠物名/
      ├── pet.json            <- 配置文件（必须）
      └── spritesheet.webp    <- 精灵图（必须）

【pet.json 格式】

  {
    "id": "my-pet",
    "displayName": "我的宠物",
    "description": "一句话描述",
    "spritesheetPath": "spritesheet.webp"
  }

【精灵图规格】

  - 尺寸：1536 x 1872 像素
  - 格式：WebP / PNG（需支持透明）
  - 网格：8列 x 9行，每帧 192 x 208 像素
  - 背景：完全透明

【9行动作对照表】

  第0行  待机（idle）         - 安静的呼吸/眨眼
  第1行  向右拖拽             - 身体朝右移动
  第2行  向左拖拽             - 身体朝左移动（可镜像第1行）
  第3行  挥手                 - 打招呼
  第4行  跳跃                 - 开心蹦跳
  第5行  失败                 - 沮丧表情
  第6行  等待                 - 期待用户操作
  第7行  工作中               - 忙碌/打字/思考
  第8行  完成                 - 满意/点头

  每行从左到右排列动画帧，不足8帧的留透明即可。

【注意事项】

  - 角色在每帧内居中，脚底对齐
  - 所有行必须是同一个角色
  - 不要有文字、阴影、速度线等分离元素
  - 动画最后一帧要能衔接回第一帧（循环播放）
  - 文件大小建议控制在 3MB 以内

【快速获取宠物素材】

  访问 https://codex-pets.net 可以下载社区分享的宠物素材。
  下载后解压放到这个目录即可使用。

==============================
`;
/**
 * 用户自定义宠物目录路径（需要通过 initUserPetsDir 初始化）。
 * 位于：~/Library/Application Support/office-raccoon/custom-pets/
 */
let userPetsDir = null;
/**
 * 初始化用户自定义宠物目录。应在 app ready 后调用，传入 app.getPath('userData')。
 * 会自动创建目录（如果不存在）。
 */
function initUserPetsDir(userDataPath) {
    userPetsDir = path.join(userDataPath, CUSTOM_PETS_DIRNAME);
    if (!fs.existsSync(userPetsDir)) {
        fs.mkdirSync(userPetsDir, { recursive: true });
    }
    // 放入使用说明（不存在时写入，已存在则不覆盖）
    const readmePath = path.join(userPetsDir, 'README.txt');
    if (!fs.existsSync(readmePath)) {
        try {
            fs.writeFileSync(readmePath, USER_PETS_README, 'utf8');
        }
        catch {
            // 写入失败不影响功能
        }
    }
    return userPetsDir;
}
function getUserPetsDir() {
    return userPetsDir;
}
function resolveDefaultPetsDir() {
    // 打包后：resources/default-pets
    const resourcePetsDir = path.join(process.resourcesPath || '', 'default-pets');
    if (fs.existsSync(resourcePetsDir)) {
        return resourcePetsDir;
    }
    // 打包后 Next.js public 目录的实际位置
    const appPublicPetsDir = path.join(process.resourcesPath || '', 'app', 'public', 'default-pets');
    if (fs.existsSync(appPublicPetsDir)) {
        return appPublicPetsDir;
    }
    // 开发环境：public/default-pets（可提交到 git）
    const publicPetsDir = path.join(process.cwd(), 'public', 'default-pets');
    if (fs.existsSync(publicPetsDir)) {
        return publicPetsDir;
    }
    // 兼容旧路径
    return path.join(process.cwd(), 'build-resources', 'default-pets');
}
exports.DEFAULT_PETS_DIR = resolveDefaultPetsDir();
function isImageFile(fileName) {
    return /\.(png|webp|gif|jpe?g)$/i.test(fileName);
}
function safeReadManifest(manifestPath) {
    try {
        const raw = fs.readFileSync(manifestPath, 'utf8');
        const parsed = JSON.parse(raw);
        if (!parsed.id || !parsed.displayName)
            return null;
        return {
            id: parsed.id,
            displayName: parsed.displayName,
            description: parsed.description,
            kind: parsed.kind,
            spritesheetPath: parsed.spritesheetPath,
        };
    }
    catch {
        return null;
    }
}
function filePathToAssetUrl(filePath) {
    return `local-file://${encodeURI(filePath)}`;
}
function scanDesktopPets(petsDir = exports.DEFAULT_PETS_DIR) {
    const scannedIds = new Set();
    const allPets = [];
    // 扫描单个目录
    const scanDir = (dir) => {
        if (!fs.existsSync(dir))
            return;
        const entries = fs.readdirSync(dir, { withFileTypes: true }).filter(e => e.isDirectory());
        for (const entry of entries) {
            const directory = path.join(dir, entry.name);
            const manifest = safeReadManifest(path.join(directory, 'pet.json'));
            const assetName = manifest?.spritesheetPath ||
                fs
                    .readdirSync(directory)
                    .filter(isImageFile)
                    .sort((a, b) => a.localeCompare(b))[0];
            if (!assetName)
                continue;
            const assetPath = path.join(directory, assetName);
            if (!fs.existsSync(assetPath))
                continue;
            const id = manifest?.id || entry.name;
            // 用户自定义宠物优先（先扫描用户目录时），同 id 不重复添加
            if (scannedIds.has(id))
                continue;
            scannedIds.add(id);
            allPets.push({
                id,
                displayName: manifest?.displayName || id,
                description: manifest?.description,
                kind: manifest?.kind,
                spritesheetPath: manifest?.spritesheetPath || assetName,
                directory,
                assetPath,
                assetUrl: filePathToAssetUrl(assetPath),
            });
        }
    };
    // 先扫描用户自定义目录（优先级高，同 id 覆盖内置）
    if (userPetsDir) {
        scanDir(userPetsDir);
    }
    // 再扫描内置目录
    scanDir(petsDir);
    return allPets;
}
function getDesktopPetRouteUrl(localAppUrl) {
    const url = new URL(localAppUrl);
    const origin = url.origin === 'null' ? `${url.protocol}//${url.host}` : url.origin;
    return `${origin}/electron/desktop-pet/`;
}
function getDefaultDesktopPetPosition(workArea, windowSize = {
    width: exports.DESKTOP_PET_FRAME_WIDTH,
    height: exports.DESKTOP_PET_FRAME_HEIGHT,
}) {
    return {
        x: Math.round(workArea.x + workArea.width - windowSize.width - 32),
        y: Math.round(workArea.y + workArea.height - windowSize.height - 32),
    };
}
function clampDesktopPetPosition(position, workArea, windowSize = {
    width: exports.DESKTOP_PET_FRAME_WIDTH,
    height: exports.DESKTOP_PET_FRAME_HEIGHT,
}) {
    const minX = workArea.x;
    const minY = workArea.y;
    const maxX = Math.max(minX, workArea.x + workArea.width - windowSize.width);
    const maxY = Math.max(minY, workArea.y + workArea.height - windowSize.height);
    return {
        x: Math.min(Math.max(Math.round(position.x), minX), maxX),
        y: Math.min(Math.max(Math.round(position.y), minY), maxY),
    };
}
function hideDesktopPetWindow(window) {
    if (!window || window.isDestroyed())
        return;
    window.hide();
}
function getDesktopPetWindowBounds(position) {
    return {
        x: position.x,
        y: position.y,
        width: exports.DESKTOP_PET_FRAME_WIDTH,
        height: exports.DESKTOP_PET_FRAME_HEIGHT,
    };
}
function getDesktopPetWindowSize(scale) {
    return {
        width: Math.max(1, Math.round(exports.DESKTOP_PET_FRAME_WIDTH * scale)),
        height: Math.max(1, Math.round((exports.DESKTOP_PET_FRAME_HEIGHT + exports.DESKTOP_PET_BUBBLE_HEIGHT) * scale)),
    };
}
//# sourceMappingURL=desktopPet.js.map