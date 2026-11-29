#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""抓取 Playwright 的网络请求，追查旧消息来源"""
import asyncio
import json
from playwright.async_api import async_playwright

async def main():
    print("=" * 60)
    print("抓取网络请求，追查旧消息来源")
    print("=" * 60)
    
    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=True)
        context = await browser.new_context()
        
        # 注入 fresh cid
        fresh_cid = f"fresh-net-{int(asyncio.get_event_loop().time() * 1000)}"
        await context.add_init_script(f"""
            localStorage.setItem('tx_cid', '{fresh_cid}');
        """)
        
        page = await context.new_page()
        print(f"\n注入的 cid: {fresh_cid}\n")
        
        # 收集所有 API 请求和响应
        api_calls = []
        
        async def handle_response(response):
            if '/api/' in response.url:
                try:
                    body = await response.text()
                    api_calls.append({
                        'url': response.url,
                        'status': response.status,
                        'headers': dict(response.headers),
                        'body': body[:500] if len(body) > 500 else body
                    })
                except Exception:
                    pass
        
        page.on('response', handle_response)
        
        # 加载首页
        await page.goto("http://127.0.0.1:8000/")
        await page.wait_for_timeout(7000)
        
        # 输出所有 API 调用
        print(f"捕获到 {len(api_calls)} 个 API 调用:\n")
        for i, call in enumerate(api_calls, 1):
            print(f"{i}. {call['url'].split('127.0.0.1:8000')[-1]}")
            print(f"   状态: {call['status']}")
            cid_header = call['headers'].get('x-client-id', '')
            print(f"   X-Client-Id: {cid_header}")
            
            # 检查 insight/ready 响应
            if 'insight/ready' in call['url']:
                print(f"   响应体: {call['body']}")
                try:
                    data = json.loads(call['body'])
                    if data.get('ready'):
                        print(f"   !!! 警告：返回了 ready=True !!!")
                        print(f"       a: {data.get('a', '')[:40]}")
                        print(f"       b: {data.get('b', '')[:40]}")
                except Exception:
                    pass
            print()
        
        # 检查页面状态
        bubbles = await page.query_selector_all(".bubble")
        print(f"页面气泡数量: {len(bubbles)}\n")
        
        if len(bubbles) >= 3:
            print("前 3 个气泡:")
            for i, b in enumerate(bubbles[:3], 1):
                text = await b.inner_text()
                print(f"{i}. {text[:80].replace(chr(10), ' ')}...")
        
        await browser.close()

if __name__ == "__main__":
    asyncio.run(main())
