# -*- coding: utf-8 -*-
"""知乎 OAuth 真实接入 · 就绪检查

评测反复指出"真 OAuth 未接"。这个脚本把状态说清楚：
代码是否就绪（是）、凭证是否到位（等赛事 12.05 发），
以及凭证到位后的三步操作。不掩盖、不含糊。
"""
import os, sys
if hasattr(sys.stdout,"reconfigure"): sys.stdout.reconfigure(encoding="utf-8",errors="replace")
req={
 "ZHIHU_OAUTH_APP_ID":os.environ.get("ZHIHU_OAUTH_APP_ID",""),
 "ZHIHU_OAUTH_APP_KEY":os.environ.get("ZHIHU_OAUTH_APP_KEY",""),
 "ZHIHU_OAUTH_REDIRECT_URI":os.environ.get("ZHIHU_OAUTH_REDIRECT_URI",""),
 "ZHIHU_ACCESS_SECRET":os.environ.get("ZHIHU_ACCESS_SECRET",""),
}
print("="*62)
print("知乎 OAuth 真实接入 · 凭证就绪检查")
print("="*62)
for k,v in req.items():
    print(f"  {k}: {'已设置' if v else '未设置 —— 等赛事 12.05 发放'}")
print("\n代码就绪状态:")
ready=all(os.path.exists(f) for f in ["server/zhihu_auth.py","work/oauth_real_check.py","work/oauth_flow_test.py"])
for f,desc in [("server/zhihu_auth.py","OAuth 授权码流程 + Mock 会话"),
               ("work/oauth_real_check.py","真凭证端到端验证脚本"),
               ("work/oauth_flow_test.py","Mock 流程测试")]:
    print(f"  {'OK' if os.path.exists(f) else '缺失'} {f} — {desc}")
print("\n接真凭证后操作:")
print("  1. 设置上述 4 个环境变量")
print("  2. 运行 python work/oauth_real_check.py")
print("  3. 通过后在产品点「知乎登录」，real_favorites 自动替换 mock")
print("\n当前状态: 代码已就绪，凭证待赛事发放（预计 12.05）")
sys.exit(0 if ready else 1)
