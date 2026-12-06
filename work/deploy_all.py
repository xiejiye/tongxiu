# -*- coding: utf-8 -*-
"""一键部署：把当前工作区推到线上（SCF 函数 + CloudBase 静态托管）。

用法（在项目根目录执行）：
    python work/deploy_all.py              # 后端 + 前端
    python work/deploy_all.py --backend    # 只后端
    python work/deploy_all.py --web        # 只前端
    python work/deploy_all.py --web-index  # 只传 index.html（改前端最常用）

凭证：work/secrets/tencent.json（已 gitignore）
    { "secretId", "secretKey", "region", "functionName", "namespace" }

为什么做这个脚本：
    SCF 控制台在浏览器后台时，Chrome 不派发事件给页面（React 下拉不展开、
    按钮不可点），无法自动化。改走腾讯云 API 后完全绕开浏览器：
      · 后端 → scf.UpdateFunctionCode（base64 zip，上限 50MB）
      · 前端 → cos.put_object（静态托管底层就是 COS 桶）
"""
from __future__ import annotations

import argparse
import base64
import json
import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SECRETS = ROOT / "work" / "secrets" / "tencent.json"

# 静态托管桶（ap-shanghai，非 guangzhou）
COS_BUCKET = "2680-static-unconscious-barnacle-d0a0b6a8693-1551525248"
COS_REGION = "ap-shanghai"
COS_PREFIX = "tongxiu-web"   # URL 路径 /tongxiu-web/


def load_cfg() -> dict:
    if not SECRETS.exists():
        sys.exit(f"[ERROR] 缺少凭证文件：{SECRETS}\n"
                 f"        内容格式：{{\"secretId\":\"...\",\"secretKey\":\"...\","
                 f"\"region\":\"ap-guangzhou\",\"functionName\":\"tongxiu-demo\","
                 f"\"namespace\":\"default\"}}")
    return json.loads(SECRETS.read_text(encoding="utf-8"))


def deploy_backend(cfg: dict) -> bool:
    """上传 cog-scf.zip 到 SCF 函数（UpdateFunctionCode）。"""
    zip_path = ROOT / "cog-scf.zip"
    if not zip_path.exists():
        print("[backend] 先打包：python build_zip.py")
        return False

    from tencentcloud.common import credential
    from tencentcloud.scf.v20180416 import scf_client, models

    cred = credential.Credential(cfg["secretId"], cfg["secretKey"])
    cli = scf_client.ScfClient(cred, cfg.get("region", "ap-guangzhou"))

    zb = zip_path.read_bytes()
    b64 = base64.b64encode(zb).decode()
    mb = len(b64) / 1048576
    print(f"[backend] zip {len(zb)/1048576:.1f} MB → base64 {mb:.1f} MB")
    if mb > 50:
        print("[backend] 超过 API 上限 50MB，改用 COS 中转（未实现）")
        return False

    req = models.UpdateFunctionCodeRequest()
    req.FunctionName = cfg.get("functionName", "tongxiu-demo")
    req.Namespace = cfg.get("namespace", "default")
    req.ZipFile = b64
    req.Publish = "false"
    try:
        resp = cli.UpdateFunctionCode(req)
        print(f"[backend] OK  RequestId={resp.RequestId}")
        return True
    except Exception as e:
        print(f"[backend] FAIL {type(e).__name__}: {str(e)[:400]}")
        return False


def deploy_web(cfg: dict, only_index: bool = False) -> bool:
    """把 web/ 上传到 CloudBase 静态托管桶。

    only_index=True 时只传 index.html（改前端文案最常用，秒级完成）。
    """
    from qcloud_cos import CosConfig, CosS3Client

    c = CosConfig(Region=COS_REGION, SecretId=cfg["secretId"], SecretKey=cfg["secretKey"])
    cli = CosS3Client(c)

    web_dir = ROOT / "web"
    if not web_dir.exists():
        print("[web] 找不到 web/ 目录")
        return False

    if only_index:
        files = [web_dir / "index.html"]
    else:
        files = [p for p in web_dir.rglob("*") if p.is_file()]
    print(f"[web] 待上传 {len(files)} 个文件")

    ok = 0
    fail = 0
    for p in files:
        rel = p.relative_to(web_dir).as_posix()
        key = f"{COS_PREFIX}/{rel}"
        ext = p.suffix.lower()
        ctype = {
            ".html": "text/html; charset=utf-8",
            ".js": "application/javascript; charset=utf-8",
            ".css": "text/css; charset=utf-8",
            ".json": "application/json; charset=utf-8",
            ".svg": "image/svg+xml",
            ".jpg": "image/jpeg",
            ".jpeg": "image/jpeg",
            ".png": "image/png",
            ".webp": "image/webp",
        }.get(ext)
        try:
            kwargs = dict(Bucket=COS_BUCKET, Body=p.read_bytes(), Key=key,
                          CacheControl="no-cache, max-age=0" if ext in (".html", ".js", ".css") else "max-age=3600")
            if ctype:
                kwargs["ContentType"] = ctype
            cli.put_object(**kwargs)
            ok += 1
            print(f"  [OK] {key} ({p.stat().st_size} B)")
        except Exception as e:
            fail += 1
            print(f"  [FAIL] {key}: {type(e).__name__} {str(e)[:120]}")
    print(f"[web] 完成：成功 {ok}，失败 {fail}")
    return fail == 0


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--backend", action="store_true", help="只部署 SCF 函数")
    ap.add_argument("--web", action="store_true", help="只部署静态托管（全部文件）")
    ap.add_argument("--web-index", action="store_true", help="只传 index.html")
    args = ap.parse_args()

    cfg = load_cfg()
    do_all = not (args.backend or args.web or args.web_index)

    results = {}
    if do_all or args.backend:
        results["backend"] = deploy_backend(cfg)
    if do_all or args.web:
        results["web"] = deploy_web(cfg, only_index=False)
    if args.web_index:
        results["web-index"] = deploy_web(cfg, only_index=True)

    print("\n=== 结果 ===")
    for k, v in results.items():
        print(f"  {k}: {'OK' if v else 'FAIL'}")
    return 0 if all(results.values()) else 1


if __name__ == "__main__":
    raise SystemExit(main())
