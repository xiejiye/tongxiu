#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""测试全新会话的 favorites-status 响应"""
import asyncio
import httpx

async def main():
    print("=" * 60)
    print("测试 favorites-status 是否返回旧数据")
    print("=" * 60)
    
    fresh_cid = f"fav-test-{int(asyncio.get_event_loop().time() * 1000)}"
    print(f"\n全新 cid: {fresh_cid}\n")
    
    async with httpx.AsyncClient(timeout=10) as client:
        # 1. 创建会话
        r = await client.get("http://127.0.0.1:8000/api/health",
                             headers={"X-Client-Id": fresh_cid})
        health = r.json()
        print(f"1. /api/health")
        print(f"   cards: {health.get('cards')}")
        
        # 2. 检查 favorites-status（关键！）
        r = await client.get("http://127.0.0.1:8000/api/zhihu/favorites-status",
                             headers={"X-Client-Id": fresh_cid})
        fav_status = r.json()
        print(f"\n2. /api/zhihu/favorites-status")
        print(f"   count: {fav_status.get('count', 0)}")
        print(f"   source: {fav_status.get('source', '')}")
        print(f"   has_real: {fav_status.get('has_real', False)}")
        
        if fav_status.get('count', 0) > 0:
            print(f"\n   !!! 错误：全新会话返回 count={fav_status.get('count')} !!!")
            print(f"   这会触发 primeInsightTeaser()")
            return False
        else:
            print(f"\n   [OK] 全新会话正确返回 count=0")
            return True

if __name__ == "__main__":
    success = asyncio.run(main())
    exit(0 if success else 1)
