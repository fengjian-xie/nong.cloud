const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path')
const runtime=fs.readFileSync(path.join(__dirname,'../preview/runtime.js'),'utf8')
const evaluate=(code,scope)=>new Function('scope','with(scope){return ('+code+')}')(scope)
const declaration=runtime.split('\n').find(line=>line.includes('function value(text,scope)'))
const value=new Function('evaluate',declaration+';return value')(evaluate)
test('浏览器演示可在子目录部署，不请求工作台根目录资源',()=>{const html=fs.readFileSync(path.join(__dirname,'../preview/index.html'),'utf8');assert.doesNotMatch(html,/(?:src|href)="\/preview\//);assert.match(runtime,/new URL\('source-bundle\.json', previewRoot\)/);assert.match(runtime,/assetUrl\(val\)/);assert.match(runtime,/img\.src=assetUrl/);assert.equal(new URL('../','https://work.nong.cloud/miniapp-preview/preview/runtime.js').pathname,'/miniapp-preview/')})
test('农场批次履历按钮与下方搜索框保留24rpx上下留白',()=>{const wxml=fs.readFileSync(path.join(__dirname,'../pages/farm/farm.wxml'),'utf8'),wxss=fs.readFileSync(path.join(__dirname,'../pages/farm/farm.wxss'),'utf8');assert.match(wxml,/class="secondary passport-entry"[^>]*bindtap="productPassport"/);assert.match(wxss,/\.passport-entry\s*\{\s*margin-bottom:\s*24rpx;/)})
test('角色预览不再调用原生select，与PC身份菜单共用浮层CSS',()=>{const html=fs.readFileSync(path.join(__dirname,'../preview/index.html'),'utf8');assert.match(html,/choice-menu\.css/);assert.match(html,/choice-menu\.js/);assert.match(html,/id="role-preview"[^>]*role="combobox"/);assert.doesNotMatch(html,/<select[^>]*id="role-preview"/);assert.match(runtime,/roleChooser\.update/);assert.doesNotMatch(runtime,/chooser\.onchange/);const css=fs.readFileSync(path.join(__dirname,'../preview/choice-menu.css'),'utf8');assert.match(css,/\.xq-choice\.open \.xq-choice-trigger::after/);assert.match(css,/\.xq-choice-panel/);assert.match(css,/prefers-reduced-motion/)})
test('预览多字段插值不会将两个模板表达式误当作一个JS表达式',()=>{assert.equal(value('{{a}} / {{b}}',{a:'福安',b:'葡萄'}),'福安 / 葡萄');assert.deepEqual(value('{{list}}',{list:[1,2]}),[1,2]);assert.equal(value("{{ok ? 'active' : ''}}",{ok:true}),'active')})
test('原生有效的scroll-x显式赋值兼容XML预览解析',()=>{for(const page of ['farm','message']){const wxml=fs.readFileSync(path.join(__dirname,'../pages/'+page+'/'+page+'.wxml'),'utf8');assert.ok(wxml.includes('scroll-x="{{true}}"'));assert.doesNotMatch(wxml,/scroll-x\s+class=/)}})
test('品牌图标使用原生与HTML都可匹配的尺寸类，不按160px原图显示',()=>{const cssLine=runtime.split('\n').find(line=>line.includes('function css(text)'));const css=new Function(cssLine+';return css')();const native=fs.readFileSync(path.join(__dirname,'../app.wxss'),'utf8');assert.match(css(native),/#screen \.brand-icon \{[^}]*width: calc\(64 \* var\(--rpx\)\)/);for(const page of ['login','me']){const wxml=fs.readFileSync(path.join(__dirname,'../pages/'+page+'/'+page+'.wxml'),'utf8');assert.match(wxml,/<image class="brand-icon" mode="aspectFit" src="\/assets\/vi-mark.png"/)}assert.doesNotMatch(native,/\.brand image/)})

test('首页横标使用专用图形与尺寸', () => {
 const cssLine = runtime.split('\n').find(line=>line.includes('function css(text)'))
 const css = new Function(cssLine+';return css')()
 const index = path.join(__dirname, '../pages/index/index')
 assert.match(fs.readFileSync(index+'.wxml','utf8'), /<image class="field-logo" mode="aspectFit" src="\/assets\/mobile.png"/)
 assert.match(css(fs.readFileSync(index+'.wxss','utf8')), /#screen \.mast \.field-logo\s*\{[^}]*width:\s*calc\(290 \* var\(--rpx\)\)/)
})

test('首页和我的农事卡的正反面切换使用同一组卡面与等比展示方式', () => {
 for (const page of ['index','cards']) {
  const source = fs.readFileSync(path.join(__dirname, '../pages/'+page+'/'+page+'.wxml'), 'utf8')
  const control = source.match(/<button [^>]+bindtap="flipCard"[^>]*>[\s\S]*?<\/button>/)[0]
  assert.match(control, /mode="aspectFit"/)
  const src = control.match(/src="([^"]+)"/)[1]
  assert.equal(value(src, {cardBack:false}), '/assets/farm-card-front.png')
  assert.equal(value(src, {cardBack:true}), '/assets/farm-card-back.png')
  assert.doesNotMatch(source, /\/assets\/card\.jpg/)
 }
})
