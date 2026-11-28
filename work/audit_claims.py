# -*- coding: utf-8 -*-
"""证据可辩护性审计 —— 评分矩阵里提到的每个脚本都必须真实存在

来自 demo-ready-repo-hardening skill: "every claim is defensible"
评委/评测读 score_matrix.md 时看到的每个证据文件名，
都必须能在仓库里找到——否则就是空口声明。
"""
import os,sys,re
if hasattr(sys.stdout,"reconfigure"): sys.stdout.reconfigure(encoding="utf-8",errors="replace")
ROOT=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
s=open(os.path.join(ROOT,"work","score_matrix.md"),encoding="utf-8").read()
refs=set(re.findall(r'\b([a-z][a-z0-9_]*(?:_test|_proof|_check|_audit)\.py)\b',s))
res=[]
print("="*62); print("证据可辩护性审计"); print("="*62)
print(f"评分矩阵引用 {len(refs)} 个验证脚本:")
for r in sorted(refs):
    p=os.path.join(ROOT,"work",r)
    ok=os.path.exists(p)
    res.append(ok)
    print(f"  {'OK' if ok else 'MISSING'} {r}")
# 全量清单里的脚本也要存在
runner=open(os.path.join(ROOT,"work","run_all_tests.py"),encoding="utf-8").read()
suites=re.findall(r'"(work/[a-z0-9_]+\.py)"',runner)
missing=[x for x in suites if not os.path.exists(os.path.join(ROOT,x))]
print(f"\n全量清单 {len(suites)} 套，缺失 {len(missing)}")
if missing: print("  缺失:",missing[:5])
ok=all(res) and not missing
print("="*62)
print(f"证据可辩护性：{len(suites)-len(missing)}/{len(suites)} 套件 · 脚本 {sum(res)}/{len(res)} 通过")
sys.exit(0 if ok else 1)
