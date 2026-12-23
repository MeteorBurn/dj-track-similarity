from pathlib import Path
import mimetypes,json
from playwright.sync_api import sync_playwright
root=Path('v2').resolve()
def serve(route):
 path=root/route.request.url.split('demo.test/')[1].split('?')[0]
 if path.is_file(): route.fulfill(path=str(path),content_type=mimetypes.guess_type(path)[0])
 else:route.abort()
with sync_playwright() as w:
 b=w.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox'])
 p=b.new_page(viewport={'width':1440,'height':980});errors=[];p.on('pageerror',lambda e:errors.append(str(e)))
 p.route("**/*",serve);p.set_default_timeout(3500)
 def snap(s):
  assert not errors,errors
  assert 'undefined' not in p.locator('body').inner_text()
  p.screenshot(path=str(root/'screenshots'/(s+'.png')))
  print(s,p.evaluate('[document.body.scrollWidth,...Array.from(document.querySelectorAll("section"),s=>s.scrollHeight-s.clientHeight)]'))
 def c(s):p.get_by_text(s,exact=True).first.click()
 def wait():p.wait_for_function('state!==2');p.wait_for_timeout(150)
 p.goto('http://demo.test/index.html');snap('01-set')
 c('Разобрать расчёт · 9 окон');snap('02-math');p.keyboard.press('Escape')
 with p.expect_download() as dl:c('JSON')
 dl.value.save_as(root/'example.json')
 print(json.loads((root/'example.json').read_text())['rows'][2])
 p.locator('#inspect').get_by_text('16 тактов',exact=True).click();c('Относительно трека');c('Пересобрать сет');wait();snap('03-relative')
 c('Слушать A → B подряд');p.wait_for_timeout(450);print('audio',p.evaluate('audio.currentTime'));assert p.evaluate('audio.currentTime>0')
 c('Трек');snap('04-track')
 c('＋ Условие');snap('05-rules');c('Добавить правило')
 c('Править точки');h=p.locator('.handle').nth(2);h.focus();h.press('ArrowDown');assert p.evaluate('custom!==null')
 c('Модели · пример');wait();snap('06-example')
 c('Начать заново');c('Удиви меня');wait();snap('07-result')
 for name in ['dsp','plan','models','fields','system']:
  p.goto('http://demo.test/'+name+'.html');snap(name)
 p.set_viewport_size({'width':390,'height':844});p.goto('http://demo.test/index.html');snap('mobile')
 assert not errors,errors
