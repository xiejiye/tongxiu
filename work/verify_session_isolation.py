#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""验证全新 cid 是否还会拿到旧会话数据"""
import asyncio
import json
import httpx
from playwright.async_api import async_playwright

async def test_fresh_cid_via_api():
    """直接调用 API，用全新 cid，看服务端返回什么"""
    fresh_cid = f"fresh-{int(asyncio.get_event_loop().time() * 1000)}"
    print(f"\n=== 测试 1: 全新 cid 直接调 API ===")
    print(f"cid: {fresh_cid}")
    
    async with httpx.AsyncClient(timeout=10) as client:
        # 1. /api/health
        r = await client.get("http://127.0.0.1:8000/api/health",
                             headers={"X-Client-Id": fresh_cid})
        health = r.json()
        print(f"\n/api/health 响应:")
        print(f"  restored: {health.get('restored')}")
        print(f"  cards: {health.get('cards')}")
        print(f"  xp: {health.get('xp')}, level: {health.get('level')}")
        
        # 2. /api/open
        r = await client.get("http://127.0.0.1:8000/api/open?persona=先生",
                             headers={"X-Client-Id": fresh_cid})
        open_resp = r.json()
        print(f"\n/api/open 响应:")
        print(f"  wake: {open_resp.get('wake', '')[:60]}...")
        print(f"  article.title: {open_resp.get('article', {}).get('title', '')}")
        
        # 3. /api/cards（看是否有旧数据）
        r = await client.get("http://127.0.0.1:8000/api/cards",
                             headers={"X-Client-Id": fresh_cid})
        cards_resp = r.json()
        print(f"\n/api/cards 响应:")
        print(f"  cards 数量: {len(cards_resp.get('cards', []))}")
        if cards_resp.get('cards'):
            print(f"  第一张卡: {cards_resp['cards'][0].get('skill', '')}")
    
    return fresh_cid

async def test_fresh_context_browser():
    """用 Playwright 全新 context，模拟真实场景"""
    print(f"\n\n=== 测试 2: Playwright 全新 context 加载首页 ===")
    
    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=True)
        # 全新 context = 全新 localStorage
        context = await browser.new_context()
        
        # 注入 fresh cid
        fresh_cid = f"fresh-{int(asyncio.get_event_loop().time() * 1000)}"
        await context.add_init_script(f"""
            localStorage.setItem('tx_cid', '{fresh_cid}');
        """)
        
        page = await context.new_page()
        print(f"注入的 cid: {fresh_cid}")
        
        # 加载首页
        await page.goto("http://127.0.0.1:8000/")
        await page.wait_for_timeout(7000)
        
        # 检查开场按钮
        opt_fav = await page.query_selector("#optFav")
        opt_hot = await page.query_selector("#optHot")
        print(f"\n开场按钮:")
        print(f"  #optFav 存在: {opt_fav is not None}")
        print(f"  #optHot 存在: {opt_hot is not None}")
        
        # 检查消息气泡数量
        bubbles = await page.query_selector_all(".bubble")
        print(f"\n消息气泡数量: {len(bubbles)}")
        
        # 检查是否有旧消息内容
        content = await page.content()
        has_old_msg = "你收藏的两篇" in content or "学生党无力支付" in content
        print(f"包含旧消息关键词: {has_old_msg}")
        
        if bubbles:
            print(f"\n前 3 个气泡内容:")
            for i, b in enumerate(bubbles[:3]):
                text = await b.inner_text()
                print(f"  {i+1}. {text[:60]}...")
        
        await browser.close()
        
        return {
            "cid": fresh_cid,
            "has_opt_fav": opt_fav is not None,
            "has_opt_hot": opt_hot is not None,
            "bubble_count": len(bubbles),
            "has_old_msg": has_old_msg,
        }

async def main():
    print("=" * 60)
    print("验证会话隔离修复效果")
    print("=" * 60)
    
    # 测试 1: 直接 API 调用
    await test_fresh_cid_via_api()
    
    # 测试 2: 浏览器全新 context
    result = await test_fresh_context_browser()
    
    print("\n" + "=" * 60)
    print("验证结果:")
    print("=" * 60)
    if result["has_opt_fav"] and result["has_opt_hot"]:
        print("[OK] 开场按钮正常出现")
    else:
        print("[FAIL] 开场按钮缺失")
    
    if result["bubble_count"] == 0:
        print("[OK] 全新会话无历史消息")
    else:
        print(f"[FAIL] 全新会话有 {result['bubble_count']} 条消息")
    
    if not result["has_old_msg"]:
        print("[OK] 无旧消息串号")
    else:
        print("[FAIL] 检测到旧消息串号")
    
    success = (result["has_opt_fav"] and result["has_opt_hot"] 
               and result["bubble_count"] == 0 
               and not result["has_old_msg"])
    
    if success:
        print("\n[SUCCESS] 修复成功：全新会话不再串历史")
    else:
        print("\n[FAILED] 仍存在问题，需要继续追查")
    
    return success

if __name__ == "__main__":
    success = asyncio.run(main())
    exit(0 if success else 1)
