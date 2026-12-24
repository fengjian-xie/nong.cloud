// Produce a network-only dependency graph. Keep common API validation and
// request logic identical to the development client. Fail if a section moves.
function between(source,from,to){
 const start=source.indexOf(from)
 const end=to?source.indexOf(to,start+from.length):source.length
 if(start<0||end<0||end<=start)throw Error('生产模块模板不匹配，请核对 '+from+' / '+to)
 return source.slice(start,end)
}
function connection(source,origin) {
 return [
  "const config=Object.freeze({apiBase:"+JSON.stringify(origin+'/api/v1')+"})",
  "const SESSION='xiangqiao-wechat-v1:'+config.apiBase",
  "let generation=0",
  between(source,'function key()', 'async function login('),
  between(source,'async function wechatLogin()', 'module.exports ='),
  "module.exports={config,context,request,wechatLogin,refresh,switchIdentity,logout,key,pageRows,listPath}"
 ].join('\n').replaceAll('||!enabled()','')
}
function field(source) {
 const part=(a,b)=>between(source,a,b)
 return [
  part('const session =','function validateDevice('),
  part('async function rules(ctx)'," return ctx.mode==='demo'")+" return get(ctx,endpoint+'/rules')\n}",
  part('async function saveRule(', ' const owner=demoOwners.find(')+'}',
  part('const trackerDefault=', 'const trackerStorage='),
  part('const trackerPattern=', 'function demoTrackerPlot('),
  part('async function trackerCards(', 'async function trackers(').replace(/^ if\(ctx\.mode==='demo'\).*$/m,''),
  part('async function trackers(', ' demoTrackerPlot(ctx,plotId)')+'}',
  part('async function saveTracker(', ' demoTrackerPlot(ctx,plotId)')+'}',
  part('async function get(ctx,path)', 'async function list(ctx)'),
  "async function list(ctx){requireActor(ctx);return paged(ctx,endpoint)}",
  "async function detail(ctx,id){return get(ctx,endpoint+'/'+encodeURIComponent(id))}",
  part('async function choices(ctx,kind)'," return kind==='plots' ? demoPlots")+'}',
  part('async function write(ctx,row,action,body,key)'," if (action==='device')"),
  " if(!row || !row.actions.includes(action) || !['voice','resolve','consent','assign','reopen'].includes(action))throw error('当前身份无权处理这条记录。',403)",
  part(" if (action==='resolve'||action==='voice') validateResult", " if (ctx.mode==='demo') return demoWrite"),
  " const path=endpoint+'/'+encodeURIComponent(row.id)+'/'+action",
  part(" const options={method:'POST',body,key:key||api.key()", 'module.exports=').replace("if (action!=='device') options.version","options.version"),
  "module.exports={trackers,trackerCards,trackerDefault,saveTracker,canReadFence,canWriteFence,canDelegate,rules,saveRule,route,labels,sources,scope,canUse,canSubmit,completed,exception,needsAttention,summary,display,stamp,list,detail,choices,write,open}"
 ].join('\n').replaceAll("ctx.mode==='demo' || ",'').replaceAll("if(ctx.mode!=='demo'){",'{')
 .replaceAll("if (ctx.mode!=='demo') return",'return').replaceAll("if(ctx.mode!=='demo')return",'return')
}
function fence(source){
 return [
  between(source,"const session=","function inside("),
  between(source,"const path=id=>", "async function read("),
  "async function read(ctx,id){return request(ctx,id,'',{})}",
  between(source,'async function save(ctx,id,body,version,requestId)',' const old=await read(ctx,id)').replace("if(ctx.mode!=='demo'){",'{')+'}',
  "module.exports={read,save,measure,validatePoint,system,origin}"
 ].join('\n')
}
module.exports={connection,field,fence,between}
