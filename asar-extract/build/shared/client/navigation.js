"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.desktopHomeHref = exports.desktopNavigation = void 0;
exports.desktopHref = desktopHref;
exports.desktopEntryOrder = desktopEntryOrder;
exports.isDesktopRouteDisabled = isDesktopRouteDisabled;
const enterprise_1 = require("./enterprise");
/** 页面地址、菜单标识及子路由规则集中维护；组合查询会同时校验对应页面。 */
const entryRoutes = {
    home: { href: '/local-agent/', menuId: 'new-task', aliases: ['/home'] },
    plan: { href: '/plan/' },
    analysis: { href: '/analysis/' },
    documents: { href: '/workspace/', descendants: true },
    knowledge: { href: '/assets/', descendants: true },
    externalData: { href: '/local-agent/?source=third-party', menuId: 'third-party' },
    skills: { href: '/local-agent/?capability=skills' },
    experts: { href: '/local-agent/?capability=experts' },
    teams: { href: '/local-agent/?capability=teams' },
    connectors: { href: '/local-agent/?capability=connectors' },
    schedules: { href: '/schedule/', menuId: 'schedule' },
    collaboration: { href: '/team-pilot/', menuId: 'team-workspace' },
};
exports.desktopNavigation = enterprise_1.enterprise.desktop?.navigation;
const defaultEntry = exports.desktopNavigation?.default ?? 'home';
const defaultHref = entryRoutes[defaultEntry].href;
exports.desktopHomeHref = defaultEntry === 'home' && enterprise_1.enterprise.desktop?.defaultMode === 'cloud'
    ? `${defaultHref}?workbench=cloud`
    : defaultHref;
const routes = Object.entries(entryRoutes).map(([id, route]) => {
    const [pathname, search] = route.href.split('?');
    return { ...route, id, path: pathname.replace(/\/$/, ''), query: new URLSearchParams(search) };
});
const localTaskPath = entryRoutes.home.href.replace(/\/$/, '');
const queryRoutes = routes.filter(route => route.query.size > 0);
const pageRoutes = routes.filter(route => route.query.size === 0);
const menuEntries = new Map(routes.map(route => [route.menuId ?? route.id, route.id]));
const entryOrder = new Map(exports.desktopNavigation?.items.map((id, index) => [id, index]));
function desktopHref(id) {
    return entryRoutes[id].href;
}
/** 侧栏保留现有分组，按配置中首个子入口的位置排列分组。 */
function desktopEntryOrder(id) {
    if (!exports.desktopNavigation)
        return 0;
    const entry = menuEntries.get(id);
    return entry ? (entryOrder.get(entry) ?? -1) : -1;
}
/** 只限制业务入口，历史会话和 PPT 等后续流程继续遵守原有权限。 */
function isDesktopRouteDisabled(pathname, search = '') {
    if (!exports.desktopNavigation)
        return false;
    const path = pathname.replace(/\/$/, '');
    const params = new URLSearchParams(search);
    const matched = queryRoutes.filter(route => route.path === path && [...route.query].every(([key, value]) => params.get(key) === value));
    if (matched.length)
        return matched.some(route => !entryOrder.has(route.id));
    // 本地任务页承接技能、专家和外部数据等后续流程，不随首页菜单隐藏。
    if (path === localTaskPath && params.get('workbench') !== 'cloud')
        return false;
    const entry = pageRoutes.find(route => route.path === path ||
        route.aliases?.includes(path) ||
        (route.descendants && path.startsWith(`${route.path}/`)));
    return Boolean(entry && !entryOrder.has(entry.id));
}
//# sourceMappingURL=navigation.js.map