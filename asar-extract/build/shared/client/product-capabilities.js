"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.cloudKnowledgeEnabled = exports.cloudAgentEnabled = void 0;
const enterprise_1 = require("./enterprise");
// 读取同一份已校验的构建快照，默认产品与旧客户配置继续保留原能力。
exports.cloudAgentEnabled = enterprise_1.enterprise.desktop?.capabilities?.cloudAgent !== false;
exports.cloudKnowledgeEnabled = enterprise_1.enterprise.desktop?.capabilities?.cloudKnowledge !== false;
//# sourceMappingURL=product-capabilities.js.map