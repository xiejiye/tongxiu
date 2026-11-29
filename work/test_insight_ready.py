#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""测试 /api/insight/ready 是否会给全新 cid 返回旧数据"""
import asyncio
import httpx

async def main():
    fresh_cid = f"fresh-test-{int(asyncio.get_event_loop().time() * 1000)}"
    print(f"测试 cid: {fresh_cid}\n")
    
    async with httpx.AsyncClient(timeout=10) as client:
        # 1. 先调用 /api/health 创建会话
        r = await client.get("http://127.0.0.1:8000/api/health",
                             headers={"X-Client-Id": fresh_cid})
        health = r.json()
        print(f"/api/health 响应:")
        print(f"  restored: {health.get('restored')}")
        print(f"  cards: {health.get('cards')}")
        
        # 2. 立即调用 /api/insight/ready（模拟前端 primeInsightTeaser）
        r = await client.get("http://127.0.0.1:8000/api/insight/ready",
                             headers={"X-Client-Id": fresh_cid})
        insight = r.json()
        print(f"\n/api/insight/ready 响应:")
        print(f"  ok: {insight.get('ok')}")
        print(f"  ready: {insight.get('ready')}")
        print(f"  count: {insight.get('count', 0)}")
        
        if insight.get('ready'):
            print(f"\n!!! 警告：全新会话返回了 ready=True !!!")
            print(f"  a: {insight.get('a', '')[:60]}")
            print(f"  b: {insight.get('b', '')[:60]}")
            print(f"  shared_question: {insight.get('shared_question', '')[:60]}")
            return False
        else:
            print(f"\n✓ 正确：全新会话返回 ready=False")
            return True

if __name__ == "__main__":
    success = asyncio.run(main())
    exit(0 if success else 1)
