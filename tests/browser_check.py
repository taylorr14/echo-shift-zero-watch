from pathlib import Path
from playwright.sync_api import sync_playwright
import json
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from functools import partial
from threading import Thread
r=Path(__file__).resolve().parents[1]
errors=[]; results={}
server=ThreadingHTTPServer(("127.0.0.1",0),partial(SimpleHTTPRequestHandler,directory=str(r)))
Thread(target=server.serve_forever,daemon=True).start()
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path='/usr/bin/chromium',headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
    page=browser.new_page(viewport={'width':1440,'height':1000},reduced_motion='no-preference')
    page.on('pageerror',lambda e: errors.append(str(e)))
    page.goto(f'http://127.0.0.1:{server.server_port}/index.html');page.wait_for_timeout(200)
    assert page.locator('#menuScreen').is_visible(); results['menu']=True
    page.screenshot(path=str(r/'submission/local_menu.png'))
    page.locator('#settingsButton').click()
    page.locator('input[value="on"]').check()
    page.locator('#modalClose').click()
    page.wait_for_timeout(100)
    before=page.locator('#heroCanvas').evaluate('(c)=>c.toDataURL()');page.wait_for_timeout(350)
    after=page.locator('#heroCanvas').evaluate('(c)=>c.toDataURL()');assert before==after;results['reduced_motion_stable_canvas']=True
    page.reload();page.wait_for_timeout(100);page.locator('#settingsButton').click();assert page.locator('input[value="on"]').is_checked();results['reload_persistence']=True
    page.locator('input[value="off"]').check();page.locator('#modalClose').click();page.wait_for_timeout(100)
    before=page.locator('#heroCanvas').evaluate('(c)=>c.toDataURL()');page.wait_for_timeout(350);assert before!=page.locator('#heroCanvas').evaluate('(c)=>c.toDataURL()');results['animation_restored']=True
    page.locator('#continueButton').click()
    if page.locator('#overlay').is_visible():page.locator('#modalClose').click()
    page.locator('#pauseButton').click();assert page.locator('#pauseMotion').is_visible();page.locator('#pauseMotion').click();assert page.locator('#pauseMotion').get_attribute('aria-checked')=='true';results['pause_toggle']=True
    page.screenshot(path=str(r/'submission/local_pause.png'))
    page.locator('#modalClose').click();page.locator('#board').focus()
    page.keyboard.press('ArrowUp');page.wait_for_timeout(260);page.keyboard.press('Space');page.wait_for_timeout(100)
    assert page.locator('.echo-slot.filled').count()==1;results['echo_creation']=True
    page.locator('#pauseButton').click();page.locator('#pauseMotion').click();assert page.locator('#pauseMotion').get_attribute('aria-checked')=='false';results['toggle_back']=True
    browser.close()
assert not errors,errors
report={'scope':'Local unmodified export, Chromium headless; not a direct check of public WebSim access','results':results,'page_errors':errors,'passed':sum(results.values())}
(r/'submission/browser-verification.json').write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n')
print(report)
