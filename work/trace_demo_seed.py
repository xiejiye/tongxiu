#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""捕获 demo/seed 被调用的完整上下文"""
import asyncio
import json
from playwright.async_api import async_playwright

async def main():
    print("=" * 60)
    print("追踪 demo/seed 调用栈")
    print("=" * 60)
    
    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=False)  # 显示浏览器窗口
        context = await browser.new_context()
        
        # 注入 fresh cid
        fresh_cid = f"trace-{int(asyncio.get_event_loop().time() * 1000)}"
        
        # 注入拦截脚本，捕获 fetch 调用栈
        await context.add_init_script(f"""
            localStorage.setItem('tx_cid', '{fresh_cid}');
            
            const originalFetch = window.fetch;
            window.fetch = function(...args) {{
                const url = args[0];
                if (url && url.includes('/api/demo/seed')) {{
                    console.error('=== DEMO/SEED CALLED ===');
                    console.error('URL:', url);
                    console.error('Stack trace:');
                    console.error(new Error().stack);
                    console.error('=====================');
                }}
                return originalFetch.apply(this, args);
            }};
        """)
        
        page = await context.new_page()
        
        # 收集控制台日志
        logs = []
        def handle_console(msg):
            logs.append(msg.text)
            print(f"[CONSOLE] {msg.text}")
        
        page.on('console', handle_console)
        
        print(f"\n注入的 cid: {fresh_cid}\n")
        print("正在加载页面...\n")
        
        # 加载首页
        await page.goto("http://127.0.0.1:8000/")
        await page.wait_for_timeout(10000)
        
        print("\n捕获到的调用栈：")
        for log in logs:
            print(log)
        
        await browser.close()

if __name__ == "__main__":
    asyncio.run(main())
