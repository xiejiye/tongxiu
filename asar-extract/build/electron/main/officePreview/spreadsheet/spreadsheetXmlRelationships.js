"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.normalizeRelationshipXml = normalizeRelationshipXml;
exports.parseSpreadsheetRelationships = parseSpreadsheetRelationships;
const spreadsheetXmlNamespaceNormalizer_1 = require("./spreadsheetXmlNamespaceNormalizer");
function normalizeRelationshipXml(xml) {
    return (0, spreadsheetXmlNamespaceNormalizer_1.normalizeSpreadsheetMlNamespaceText)(xml, {
        namespaceUris: spreadsheetXmlNamespaceNormalizer_1.PACKAGE_RELATIONSHIP_NAMESPACE_URIS,
        maskForeignNamespaceElements: true,
    });
}
function parseSpreadsheetRelationships(xml) {
    const normalized = normalizeRelationshipXml(xml);
    const ids = new Set();
    return [...normalized.matchAll(/<Relationship(?=[\s/>])[^>]*>/g)].flatMap(match => {
        const attribute = (name) => (0, spreadsheetXmlNamespaceNormalizer_1.readXmlAttribute)(match[0], name);
        const id = attribute('Id');
        const target = attribute('Target');
        const type = attribute('Type');
        if (!id || !target || !type || attribute('TargetMode') === 'External')
            return [];
        if (ids.has(id))
            throw new Error('Duplicate workbook relationship ID');
        ids.add(id);
        return [{ id, target, type }];
    });
}
//# sourceMappingURL=spreadsheetXmlRelationships.js.map