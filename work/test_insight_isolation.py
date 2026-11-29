#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""精确测试：全新 cid 是否会得到旧 insight 数据"""
import asyncio
import httpx

async def main():
    print("=" * 60)
    print("测试全新会话的 insight/ready 响应")
    print("=" * 60)
    
    fresh_cid = f"test-insight-{int(asyncio.get_event_loop().time() * 1000)}"
    print(f"\n全新 cid: {fresh_cid}\n")
    
    async with httpx.AsyncClient(timeout=10) as client:
        # 1. 创建会话
        r = await client.get("http://127.0.0.1:8000/api/health",
                             headers={"X-Client-Id": fresh_cid})
        health = r.json()
        print(f"1. /api/health")
        print(f"   restored: {health.get('restored')}")
        print(f"   cards: {health.get('cards')}")
        
        # 2. 检查 real_favorites
        r = await client.get("http://127.0.0.1:8000/api/cards",
                             headers={"X-Client-Id": fresh_cid})
        cards = r.json()
        print(f"\n2. /api/cards")
        print(f"   cards数量: {len(cards.get('cards', []))}")
        
        # 3. 检查 insight/ready（这个是关键）
        r = await client.get("http://127.0.0.1:8000/api/insight/ready",
                             headers={"X-Client-Id": fresh_cid})
        insight = r.json()
        print(f"\n3. /api/insight/ready")
        print(f"   ready: {insight.get('ready')}")
        print(f"   count: {insight.get('count', 0)}")
        
        if insight.get('ready'):
            print(f"\n   !!! 错误：全新会话返回 ready=True !!!")
            print(f"   a: {insight.get('a', '')[:60]}")
            print(f"   b: {insight.get('b', '')[:60]}")
            return False
        else:
            print(f"\n   [OK] 全新会话正确返回 ready=False")
            return True

if __name__ == "__main__":
    success = asyncio.run(main())
    exit(0 if success else 1)
