"""
Web Scraping Tool — Pesquisa de Preços e Informações na Web
============================================================
Usa Playwright (navegador headless) para buscar informações em sites reais.
"""

import json
import logging
import random
import asyncio
from playwright.async_api import async_playwright

async def _human_delay(min_ms=500, max_ms=1500):
    """Simula um delay humano aleatório."""
    await asyncio.sleep(random.uniform(min_ms, max_ms) / 1000.0)

async def _type_like_human(element, text):
    """Digita texto simulando a velocidade humana (tecla por tecla)."""
    for char in text:
        await element.type(char)
        await _human_delay(50, 150)

async def search_product_price(query: str, site: str = "google") -> str:
    """
    Pesquisa o preço de um produto na web usando um navegador headless.
    
    Args:
        query: Nome do produto a pesquisar
        site: Site para buscar ("google", "mercadolivre", "amazon")
    
    Returns:
        JSON com os resultados encontrados
    """
    results = []
    
    try:
        async with async_playwright() as pw:
            # Argumentos para evitar detecção
            browser = await pw.chromium.launch(
                headless=False,
                args=[
                    "--disable-blink-features=AutomationControlled",
                    "--no-sandbox"
                ]
            )
            
            context = await browser.new_context(
                user_agent="Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36",
                locale="pt-BR",
                viewport={"width": 1280, "height": 720}
            )
            
            # Script para remover o rastro do webdriver
            page = await context.new_page()
            await page.add_init_script("Object.defineProperty(navigator, 'webdriver', {get: () => undefined})")
            
            page.set_default_timeout(15000)
            
            if site == "mercadolivre":
                results = await _search_mercadolivre(page, query)
            elif site == "amazon":
                results = await _search_amazon(page, query)
            else:
                results = await _search_google_shopping(page, query)
            
            # await browser.close()  # Comentado para deixar a página aberta para verificação do usuário
            
    except Exception as e:
        logging.error(f"[SCRAPER] Erro: {e}")
        return json.dumps({
            "status": "error",
            "message": f"Erro ao pesquisar: {str(e)}",
            "results": []
        })
    
    return json.dumps({
        "status": "success",
        "query": query,
        "site": site,
        "results_count": len(results),
        "results": results[:5]  # Top 5 resultados
    }, ensure_ascii=False)


async def _search_google_shopping(page, query: str) -> list:
    """Pesquisa preços no Google Shopping."""
    url = "https://www.google.com.br/shopping"
    await page.goto(url, wait_until="domcontentloaded")
    await _human_delay(1000, 2000)
    
    # Simular digitação na barra de busca se estiver na home do shopping
    search_input = await page.query_selector("input[name='q']")
    if search_input:
        await _type_like_human(search_input, query)
        await _human_delay(500, 1000)
        await page.keyboard.press("Enter")
    else:
        # Fallback para busca direta se a home não carregar como esperado
        await page.goto(f"https://www.google.com/search?q={query}+preço&tbm=shop&hl=pt-BR", wait_until="domcontentloaded")

    await page.wait_for_timeout(3000)
    
    items = await page.query_selector_all(".sh-dgr__grid-result, .sh-dlr__list-result, [data-docid]")
    results = []
    
    for item in items[:5]:
        try:
            # Título: h3 ou classes comuns
            title_el = await item.query_selector("h3, .tAx7qc, .X9uO4d")
            # Preço: .a8Pemb ou qualquer coisa que contenha R$
            price_el = await item.query_selector(".a8Pemb, .OFF_S, .NrPIv")
            # Loja: .aULzUe ou similar
            store_el = await item.query_selector(".aULzUe, .I5Z97, .vP19C")
            
            title = await title_el.inner_text() if title_el else "Sem título"
            price = await price_el.inner_text() if price_el else "N/A"
            store = await store_el.inner_text() if store_el else "Google Shopping"
            
            # Se falhar miseravelmente, tenta pegar o texto todo do bloco
            if title == "Sem título" and price == "N/A":
                text = await item.inner_text()
                if "R$" in text:
                    lines = [l.strip() for l in text.split('\n') if l.strip()]
                    title = lines[0] if lines else "Produto"
                    price = next((l for l in lines if "R$" in l), "N/A")
            
            results.append({
                "title": title.strip(),
                "price": price.strip(),
                "store": store.strip()
            })
        except Exception:
            continue
    
    # Fallback: tentar pegar qualquer resultado se o seletor falhar
    if not results:
        all_text = await page.inner_text("body")
        # Extrair linhas que parecem ter preços
        import re
        price_lines = re.findall(r'R\$\s*[\d.,]+', all_text)
        if price_lines:
            results.append({
                "title": query,
                "price": price_lines[0] if price_lines else "N/A",
                "store": "Google Shopping",
                "note": f"Encontrados {len(price_lines)} preços na página"
            })
    
    return results


async def _search_mercadolivre(page, query: str) -> list:
    """Pesquisa preços no Mercado Livre."""
    await page.goto("https://www.mercadolivre.com.br", wait_until="domcontentloaded")
    await _human_delay(1000, 2000)
    
    search_input = await page.query_selector("input.nav-search-input")
    if search_input:
        await _type_like_human(search_input, query)
        await _human_delay(500, 1000)
        await page.keyboard.press("Enter")
    else:
        # Fallback direto
        await page.goto(f"https://lista.mercadolivre.com.br/{query.replace(' ', '-')}", wait_until="domcontentloaded")
    
    await page.wait_for_timeout(3000)
    
    items = await page.query_selector_all(".ui-search-layout__item, .poly-card")
    results = []
    
    for item in items[:5]:
        try:
            # Título: h2 ou classes conhecidas
            title_el = await item.query_selector("h2, .ui-search-item__title, .poly-component__title")
            # Preço: Tenta o container principal de preço
            price_container = await item.query_selector(".andes-money-amount, .poly-price__current")
            
            title = await title_el.inner_text() if title_el else ""
            price = "N/A"
            
            if price_container:
                price = await price_container.inner_text()
                # Limpar quebras de linha que o ML coloca entre R$ e valor
                price = price.replace('\n', ' ').strip()
            
            # Se o título estiver vazio, tenta o link
            if not title:
                link = await item.query_selector("a")
                title = await link.get_attribute("title") or await link.inner_text() if link else "Sem título"

            results.append({
                "title": title.strip(),
                "price": price,
                "store": "Mercado Livre"
            })
        except Exception:
            continue
    
    return results


async def _search_amazon(page, query: str) -> list:
    """Pesquisa preços na Amazon Brasil."""
    url = f"https://www.amazon.com.br/s?k={query.replace(' ', '+')}"
    await page.goto(url, wait_until="domcontentloaded")
    await page.wait_for_timeout(2000)
    
    items = await page.query_selector_all("[data-component-type='s-search-result']")
    results = []
    
    for item in items[:5]:
        try:
            title_el = await item.query_selector("h2 span")
            price_whole = await item.query_selector(".a-price-whole")
            price_frac = await item.query_selector(".a-price-fraction")
            
            title = await title_el.inner_text() if title_el else "Sem título"
            whole = await price_whole.inner_text() if price_whole else "0"
            frac = await price_frac.inner_text() if price_frac else "00"
            
            results.append({
                "title": title.strip(),
                "price": f"R$ {whole.strip().rstrip('.')},{frac}",
                "store": "Amazon BR"
            })
        except Exception:
            continue
    
    return results


async def browse_url(url: str) -> str:
    """
    Abre uma URL específica no navegador e retorna o conteúdo texto da página.
    Útil para quando o usuário quer ver o conteúdo de uma página específica.
    """
    try:
        async with async_playwright() as pw:
            browser = await pw.chromium.launch(headless=False)
            context = await browser.new_context(
                user_agent="Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
                locale="pt-BR"
            )
            page = await context.new_page()
            page.set_default_timeout(15000)
            
            await page.goto(url, wait_until="domcontentloaded")
            await page.wait_for_timeout(2000)
            
            title = await page.title()
            # Pegar texto principal (limitado a 2000 chars para não estourar contexto)
            body_text = await page.inner_text("body")
            body_text = body_text[:2000].strip()
            
            # await browser.close()  # Comentado para deixar a página aberta para verificação do usuário
            
            return json.dumps({
                "status": "success",
                "url": url,
                "title": title,
                "content": body_text
            }, ensure_ascii=False)
            
    except Exception as e:
        return json.dumps({
            "status": "error",
            "message": f"Erro ao acessar {url}: {str(e)}"
        })
