import asyncio
import json
from playwright.async_api import async_playwright

async def debug_search(query="PlayStation 5", site="mercadolivre"):
    print(f"--- DEPURAÇÃO: {site.upper()} / {query} ---")
    async with async_playwright() as pw:
        browser = await pw.chromium.launch(headless=False)
        context = await browser.new_context(
            user_agent="Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36",
            locale="pt-BR"
        )
        page = await context.new_page()
        
        if site == "mercadolivre":
            url = f"https://lista.mercadolivre.com.br/{query.replace(' ', '-')}"
        elif site == "google":
            url = f"https://www.google.com/search?q={query}+preço&tbm=shop&hl=pt-BR"
        else:
            url = f"https://www.amazon.com.br/s?k={query.replace(' ', '+')}"
            
        print(f"Acessando: {url}")
        await page.goto(url, wait_until="domcontentloaded")
        await page.wait_for_timeout(3000)
        
        # Tirar screenshot para ver o que o Jarvis vê
        screenshot_path = f"debug_{site}.png"
        await page.screenshot(path=screenshot_path)
        print(f"Screenshot salva em: {screenshot_path}")
        
        # Testar seletores do Mercado Livre
        if site == "mercadolivre":
            items = await page.query_selector_all(".ui-search-layout__item")
            print(f"Itens encontrados (.ui-search-layout__item): {len(items)}")
            if items:
                title = await items[0].query_selector(".ui-search-item__title")
                price = await items[0].query_selector(".andes-money-amount__fraction")
                print(f"Primeiro Título: {await title.inner_text() if title else 'NÃO ENCONTRADO'}")
                print(f"Primeiro Preço: {await price.inner_text() if price else 'NÃO ENCONTRADO'}")
        
        # Salvar HTML completo para análise
        html = await page.content()
        with open(f"debug_{site}.html", "w", encoding="utf-8") as f:
            f.write(html)
            
        await asyncio.sleep(5)
        await browser.close()

if __name__ == "__main__":
    asyncio.run(debug_search("PlayStation 5", "google"))
