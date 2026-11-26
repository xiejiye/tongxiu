"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.hostedModelPresentation = hostedModelPresentation;
/** OfficeV3 model-catalog-api display fields; routing fields remain owned by its routing core. */
function hostedModelPresentation(payload, name) {
    const data = payload;
    const raw = data?.data?.categories
        ?.find(item => item.type === 'chat')
        ?.models?.find(item => item.name === name);
    const number = (value) => typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined;
    const text = (value) => (typeof value === 'string' ? value.trim() : '');
    const discounts = Array.isArray(raw?.billing_discounts)
        ? raw.billing_discounts.flatMap(value => {
            if (!value || typeof value !== 'object')
                return [];
            const item = value;
            const multiplier = number(item.multiplier);
            if (!text(item.name) || multiplier === undefined)
                return [];
            return [
                {
                    name: text(item.name),
                    multiplier,
                    active: item.active === true,
                    dailyStart: text(item.daily_start),
                    dailyEnd: text(item.daily_end),
                    startAt: text(item.start_at),
                    endAt: text(item.end_at),
                },
            ];
        })
        : [];
    return {
        billingDiscounts: discounts,
        pointsMultiplier: number(raw?.points_multiplier),
        displayDescription: typeof raw?.display_description === 'string' ? raw.display_description.trim() : '',
        visible: raw?.visible !== false,
        billingMultiplier: number(raw?.billing_multiplier),
        billingEffectiveMultiplier: number(raw?.billing_effective_multiplier),
        billingStatus: ['normal', 'discount', 'limited_free'].includes(String(raw?.billing_status))
            ? raw?.billing_status
            : undefined,
        billingStatusNote: typeof raw?.billing_status_note === 'string' ? raw.billing_status_note.trim() : '',
    };
}
//# sourceMappingURL=hostedModelPresentation.js.map