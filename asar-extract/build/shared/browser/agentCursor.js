"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.agentCursorScript = agentCursorScript;
/** Serialized into the page by both transports; keep all implementation inside this function. */
function agentCursorScript(point, active, capture) {
    const scope = window;
    if (!scope.__raccoonAgentCursor) {
        let controlled;
        let lastPoint;
        let host;
        let timer;
        const captures = new Set();
        const syncVisibility = () => {
            if (captures.size)
                host?.style.setProperty('visibility', 'hidden', 'important');
            else
                host?.style.removeProperty('visibility');
        };
        const clear = () => {
            if (timer)
                clearTimeout(timer);
            host?.remove();
            host = undefined;
        };
        window.addEventListener('pagehide', () => {
            captures.clear();
            clear();
        });
        window.addEventListener('scroll', () => {
            if (controlled !== true)
                clear();
        }, true);
        window.addEventListener('resize', () => {
            if (controlled === true)
                scope.__raccoonAgentCursor?.(lastPoint ?? null, true);
            else
                clear();
        });
        scope.__raccoonAgentCursor = (point, active, capture) => {
            if (capture) {
                if (capture.hidden)
                    captures.add(capture.id);
                else
                    captures.delete(capture.id);
                syncVisibility();
                return;
            }
            if (active !== undefined)
                controlled = active;
            if (controlled === false) {
                clear();
                return;
            }
            if (!point && controlled === true)
                point = lastPoint ?? { x: 24, y: 24 };
            if (!point)
                return;
            if (!Number.isFinite(point.x) || !Number.isFinite(point.y))
                return;
            lastPoint = { ...point, pressed: false };
            const moving = host?.isConnected === true;
            if (!host?.isConnected) {
                host = document.createElement('div');
                host.setAttribute('data-raccoon-agent-cursor', '');
                host.setAttribute('aria-hidden', 'true');
                host.style.cssText =
                    'all:initial!important;position:fixed!important;left:0!important;top:0!important;width:0!important;height:0!important;pointer-events:none!important;z-index:2147483647!important;';
                const root = host.attachShadow({ mode: 'closed' });
                root.innerHTML = `<style>
          :host { pointer-events:none!important }
          /* Center the glow on the arrow body without moving its click hotspot. */
          div { position:absolute;left:-9px;top:-8px;width:36px;height:36px;border-radius:50%;background:radial-gradient(circle,rgba(139,112,235,.38),rgba(139,112,235,0) 72%);pointer-events:none }
          svg { position:absolute;left:-3px;top:-3px;width:25px;height:29px;filter:drop-shadow(0 2px 3px #0008);pointer-events:none }
          :host([data-pressed]) div { box-shadow:0 0 0 2px #a78bfa88;transform:scale(.8) }
          @media (forced-colors:active) { svg path { fill:CanvasText;stroke:Canvas } }
        </style><div></div><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 25 29"><path d="M4 3 L20 13 L12 15 L8 23 Z" fill="#76717f" stroke="white" stroke-width="1.8" stroke-linejoin="round"/></svg>`;
                document.documentElement.appendChild(host);
            }
            syncVisibility();
            // Animate only the visual marker, never delay or interpolate real browser input.
            host.style.setProperty('transition', moving && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
                ? 'left 140ms ease-out, top 140ms ease-out'
                : 'none', 'important');
            host.style.setProperty('left', `${Math.max(0, Math.min(window.innerWidth - 1, point.x))}px`, 'important');
            host.style.setProperty('top', `${Math.max(0, Math.min(window.innerHeight - 1, point.y))}px`, 'important');
            host.toggleAttribute('data-pressed', !!point.pressed);
            if (timer)
                clearTimeout(timer);
            // Keep the last Agent position visible while it waits for the next action.
            // Only click emphasis expires. The host owns the control lifetime.
            timer = setTimeout(() => host?.removeAttribute('data-pressed'), 240);
        };
    }
    scope.__raccoonAgentCursor(point, active, capture);
}
//# sourceMappingURL=agentCursor.js.map