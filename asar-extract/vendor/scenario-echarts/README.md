# Scenario preview chart assets

These standalone Apache ECharts 5 scripts support existing OfficeV3 scenario HTML.
They do not replace Lab's ECharts 6 package or Box-Agent's skills/runtime.

Downloaded unmodified from jsDelivr's npm mirror:

- https://cdn.jsdelivr.net/npm/echarts@5.5.0/dist/echarts.min.js
- https://cdn.jsdelivr.net/npm/echarts@5.5.1/dist/echarts.min.js
- https://cdn.jsdelivr.net/npm/echarts@5.6.0/dist/echarts.min.js

The legacy `echarts@5` URL resolves to 5.6.0 (verified by the CDN's `x-jsd-version`
response header); it is deliberately pinned here, not resolved at app runtime.
SHA-256 checks in `runtime/electron/main/client/scenarios/preview-scripts.ts` guard each file.
LICENSE and NOTICE are preserved from the 5.6.0 distribution. Each script also
retains its upstream license header. Preview-time network access is not needed.
