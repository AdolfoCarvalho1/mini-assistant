import asyncio
from playwright.async_api import async_playwright

async def test_visible_browser():
    print("Iniciando teste de navegador visivel...")
    try:
        async with async_playwright() as pw:
            print("Lançando Chromium...")
            browser = await pw.chromium.launch(headless=False)
            print("Criando contexto...")
            context = await browser.new_context()
            print("Criando página...")
            page = await context.new_page()
            print("Navegador aberto! Acessando google.com.br...")
            await page.goto("https://www.google.com.br")
            print("Sucesso! O navegador deve estar visivel agora.")
            await asyncio.sleep(10) # Manter aberto por 10 segundos
            await browser.close()
            print("Teste concluido.")
    except Exception as e:
        print(f"Erro no teste: {e}")

if __name__ == "__main__":
    asyncio.run(test_visible_browser())
