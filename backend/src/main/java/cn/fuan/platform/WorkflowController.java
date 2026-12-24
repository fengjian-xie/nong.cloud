package cn.fuan.platform;

import jakarta.servlet.http.HttpServletRequest;
import java.math.*;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.core.env.Environment;
import org.springframework.core.env.Profiles;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

/** Tenant-scoped software workflow. Acceptance is not payment or statutory certification. */
@RestController @RequestMapping("/api/v1")
public class WorkflowController {
 private final JdbcTemplate db;private final WriteService writes;private final PageQuery pages;
 private final boolean production;
 public WorkflowController(JdbcTemplate db,WriteService writes,PageQuery pages,Environment environment) {
  this.db=db;
  this.writes=writes;
  this.pages=pages;
  this.production=environment.acceptsProfiles(Profiles.of("production"));
 }
 private Object response(Object data,HttpServletRequest r){return ApiSupport.envelope(data,r);}
 private Object write(HttpServletRequest r,Map<String,Object> b,String action,java.util.function.Supplier<Object> op){return response(writes.write(r,b,action,op),r);}
 private Map<String,Object> first(List<Map<String,Object>> rows){if(rows.isEmpty())throw ApiError.missing();return rows.getFirst();}
 private void version(Map<String,Object> row,HttpServletRequest r){if(((Number)row.get("version")).intValue()!=WriteService.version(r))throw ApiError.conflict("对象版本已改变，请刷新后重试");}
 private long integer(Map<String,Object> b,String key,long min,long max){try{long n=new BigDecimal(String.valueOf(b.get(key))).longValueExact();if(n<min||n>max)throw new ArithmeticException();return n;}catch(Exception e){throw ApiError.invalid(key+"须为"+min+"–"+max+"的整数");}}
 private BigDecimal quantity(Map<String,Object> b){BigDecimal n=ApiSupport.positive(b,"quantityKg");if(n.scale()>3)throw ApiError.invalid("quantityKg最多3位小数，统一以千克计量");return n;}
 private boolean finance(AuthService.Actor a){return a.permissions().contains("finance.manage");}
 private boolean tradeAdmin(AuthService.Actor a){return a.permissions().contains("trade.manage");}
 private void trader(AuthService.Actor a){if(!tradeAdmin(a))a.require("trade.read");}
 private void member(AuthService.Actor a){if(db.queryForObject("SELECT count(*) FROM xq_memberships WHERE center_id=? AND identity_id=? AND status='active' AND expires_at>CURRENT_TIMESTAMP",Integer.class,a.centerId(),a.identityId())==0)throw ApiError.conflict("需先取得当前中心、主体与身份的有效会员资格；待付款不算会员已生效");}
 // Idempotency inserts hold an FK KEY SHARE on identity. NO KEY UPDATE serializes
 // membership/reservation checks without deadlocking simultaneous FK holders.
 private void lockIdentity(AuthService.Actor a){db.queryForObject("SELECT id FROM xq_identities WHERE id=? AND center_id=? FOR NO KEY UPDATE",String.class,a.identityId(),a.centerId());}
 @PostMapping("/admin/service-standards") public Object standard(@RequestBody Map<String,Object>b,HttpServletRequest r){AuthService.Actor a=AccessFilter.actor(r);a.require("center.manage");return write(r,b,"standard.publish",()->{db.queryForObject("SELECT id FROM xq_centers WHERE id=? FOR UPDATE",String.class,a.centerId());String operation=ApiSupport.text(b,"operation",80),id=ApiSupport.id();int revision=db.queryForObject("SELECT COALESCE(MAX(revision),0)+1 FROM xq_service_standards WHERE center_id=? AND operation=?",Integer.class,a.centerId(),operation);db.update("INSERT INTO xq_service_standards(id,center_id,operation,revision,criteria) VALUES(?,?,?,?,?)",id,a.centerId(),operation,revision,ApiSupport.text(b,"criteria",2000));return Map.of("id",id,"operation",operation,"revision",revision);});}

 @GetMapping("/membership-plans") public Object plans(HttpServletRequest r){AuthService.Actor a=AccessFilter.actor(r);boolean manager=a.permissions().contains("membership.manage");if(!manager)a.require("membership.read");return response(pages.fetch(r,"id,role_id AS role,name,fee_fen AS \"feeFen\",valid_days AS \"validDays\",created_at AS \"createdAt\"","FROM xq_membership_plans WHERE center_id=?"+(manager?"":" AND role_id=?"),"created_at DESC,id",manager?new Object[]{a.centerId()}:new Object[]{a.centerId(),a.role()}),r);}
 @PostMapping("/admin/membership-plans") public Object plan(@RequestBody Map<String,Object>b,HttpServletRequest r){AuthService.Actor a=AccessFilter.actor(r);a.require("membership.manage");return write(r,b,"membership.plan",()->{
  String role=ApiSupport.text(b,"role",40);if(db.queryForObject("SELECT count(*) FROM xq_roles WHERE id=? AND id NOT IN ('center_admin','support','content_admin')",Integer.class,role)==0)throw ApiError.invalid("会员方案只能用于业务身份");
  long fee=integer(b,"feeFen",0,99900);if(Set.of("farmer","cooperative").contains(role)&&fee!=0)throw ApiError.invalid("不能向种植户、合作社收取平台会员服务费");
  String id=ApiSupport.id();db.update("INSERT INTO xq_membership_plans(id,center_id,role_id,name,fee_fen,valid_days) VALUES(?,?,?,?,?,?)",id,a.centerId(),role,ApiSupport.text(b,"name",120),fee,integer(b,"validDays",1,3660));return Map.of("id",id,"feeFen",fee,"paymentConnected",false);
 });}
 @GetMapping("/memberships") public Object memberships(HttpServletRequest r){AuthService.Actor a=AccessFilter.actor(r);boolean manager=a.permissions().contains("membership.manage");if(!manager)a.require("membership.read");Map<String,Object> page=pages.fetch(r,"m.id,p.name,p.role_id AS role,m.identity_id AS \"identityId\",m.reason,m.review_note AS \"reviewNote\",m.fee_fen AS \"feeFen\",m.status,m.version,m.expires_at AS \"expiresAt\",m.created_at AS \"createdAt\",m.cancellation_note AS \"cancellationNote\",m.cancelled_at AS \"cancelledAt\",ac.person_id AS applicant_person,(m.expires_at IS NOT NULL AND m.expires_at<=CURRENT_TIMESTAMP) AS expired","FROM xq_memberships m JOIN xq_membership_plans p ON p.id=m.plan_id JOIN xq_accounts ac ON ac.id=m.applicant_id WHERE m.center_id=?"+(manager?"":" AND m.identity_id=?"),"m.created_at DESC,m.id",manager?new Object[]{a.centerId()}:new Object[]{a.centerId(),a.identityId()});
  for(Object item:(List<?>)page.get("items")){@SuppressWarnings("unchecked") Map<String,Object> row=(Map<String,Object>)item;boolean own=a.personId().equals(row.remove("applicant_person"));List<String> actions=new ArrayList<>();if(manager&&!own&&"pending".equals(row.get("status")))actions.addAll(List.of("approve","reject"));if(a.permissions().contains("membership.apply")&&a.identityId().equals(row.get("identityId"))&&Set.of("pending","awaiting_payment").contains(row.get("status")))actions.add("cancel");row.put("paymentStatus",((Number)row.get("feeFen")).longValue()==0?"not_required":"not_connected");row.put("availableActions",actions);}return response(page,r);
 }
 @PostMapping("/memberships") public Object applyMember(@RequestBody Map<String,Object>b,HttpServletRequest r){AuthService.Actor a=AccessFilter.actor(r);a.require("membership.apply");return write(r,b,"membership.apply",()->{
  lockIdentity(a);if(db.queryForObject("SELECT count(*) FROM xq_memberships WHERE identity_id=? AND (status IN ('pending','awaiting_payment') OR (status='active' AND expires_at>CURRENT_TIMESTAMP))",Integer.class,a.identityId())>0)throw ApiError.conflict("当前身份已有有效会员或进行中的申请");
  Map<String,Object> p=first(db.queryForList("SELECT id,fee_fen FROM xq_membership_plans WHERE id=? AND center_id=? AND role_id=?",ApiSupport.text(b,"planId",64),a.centerId(),a.role()));String id=ApiSupport.id();db.update("INSERT INTO xq_memberships(id,center_id,identity_id,applicant_id,plan_id,fee_fen,reason) VALUES(?,?,?,?,?,?,?)",id,a.centerId(),a.identityId(),a.accountId(),p.get("id"),p.get("fee_fen"),ApiSupport.text(b,"reason",2000));return Map.of("id",id,"status","pending","feeFen",p.get("fee_fen"),"version",1,"paymentConnected",false);
 });}
 @PostMapping("/memberships/{id}/cancel") public Object cancelMember(@PathVariable String id,@RequestBody Map<String,Object>b,HttpServletRequest r){AuthService.Actor a=AccessFilter.actor(r);a.require("membership.apply");return write(r,b,"membership.cancel",()->{
  // Same lock order as application creation; prevents concurrent replacement applications.
  lockIdentity(a);Map<String,Object> m=first(db.queryForList("SELECT status,version FROM xq_memberships WHERE id=? AND center_id=? AND identity_id=? AND applicant_id=? FOR UPDATE",id,a.centerId(),a.identityId(),a.accountId()));version(m,r);
  if(!Set.of("pending","awaiting_payment").contains(m.get("status")))throw ApiError.conflict("仅待审核或待付款的会员申请可撤回；已生效会员和退款须另行处理");
  db.update("UPDATE xq_memberships SET status='cancelled',cancellation_note=?,cancelled_at=CURRENT_TIMESTAMP,cancelled_by=?,version=version+1 WHERE id=?",ApiSupport.text(b,"note",2000),a.accountId(),id);
  return Map.of("id",id,"status","cancelled","version",WriteService.version(r)+1,"refundExecuted",false);
 });}
 @PostMapping("/admin/memberships/{id}/review") public Object reviewMember(@PathVariable String id,@RequestBody Map<String,Object>b,HttpServletRequest r){AuthService.Actor a=AccessFilter.actor(r);a.require("membership.manage");return write(r,b,"membership.review",()->{
  Map<String,Object> m=first(db.queryForList("SELECT m.*,p.valid_days,ac.person_id FROM xq_memberships m JOIN xq_membership_plans p ON p.id=m.plan_id JOIN xq_accounts ac ON ac.id=m.applicant_id WHERE m.center_id=? AND m.id=? FOR UPDATE OF m",a.centerId(),id));version(m,r);if(a.personId().equals(m.get("person_id")))throw ApiError.forbidden();if(!"pending".equals(m.get("status")))throw ApiError.conflict("会员申请已处理");boolean approved=ApiSupport.bool(b,"approved");String next=!approved?"rejected":((Number)m.get("fee_fen")).longValue()==0?"active":"awaiting_payment";
  db.update("UPDATE xq_memberships SET status=?,review_note=?,reviewer_id=?,expires_at=CASE WHEN ?='active' THEN CURRENT_TIMESTAMP+(? * INTERVAL '1 day') ELSE NULL END,version=version+1 WHERE id=?",next,ApiSupport.text(b,"reviewNote",2000),a.accountId(),next,m.get("valid_days"),id);return Map.of("id",id,"status",next,"version",WriteService.version(r)+1,"paymentConnected",false);
 });}

 private static final String TREE="WITH RECURSIVE tree AS (SELECT id FROM xq_centers WHERE id=? UNION ALL SELECT c.id FROM xq_centers c JOIN tree t ON c.parent_id=t.id) ";
 private void descendant(AuthService.Actor a,String id){if(db.queryForObject(TREE+"SELECT count(*) FROM tree WHERE id=?",Integer.class,a.centerId(),id)==0)throw ApiError.missing();}
 @GetMapping("/admin/centers") public Object centers(HttpServletRequest r){AuthService.Actor a=AccessFilter.actor(r);a.require("branches.manage");return response(db.queryForList(TREE+"SELECT c.id,c.name,c.county_code AS \"countyCode\",c.parent_id AS \"parentId\",c.status,c.version FROM xq_centers c JOIN tree t ON t.id=c.id ORDER BY c.id",a.centerId()),r);}
 @PostMapping("/admin/centers") public Object createCenter(@RequestBody Map<String,Object>b,HttpServletRequest r){AuthService.Actor a=AccessFilter.actor(r);a.require("branches.manage");return write(r,b,"center.create",()->{
  String county=ApiSupport.text(b,"countyCode",6);if(!county.matches("[0-9]{6}"))throw ApiError.invalid("countyCode须为6位行政区代码");String id=ApiSupport.id(),subject=ApiSupport.id(),identity=ApiSupport.id(),name=ApiSupport.text(b,"name",120);
  db.update("INSERT INTO xq_centers(id,name,county_code,parent_id) VALUES(?,?,?,?)",id,name,county,a.centerId());db.update("INSERT INTO xq_subjects(id,center_id,name,kind) VALUES(?,?,?,'center')",subject,id,name);db.update("INSERT INTO xq_identities(id,account_id,center_id,subject_id,role_id) VALUES(?,?,?,?,'center_admin')",identity,a.accountId(),id,subject);
  return Map.of("id",id,"name",name,"parentId",a.centerId(),"adminIdentityId",identity,"status","active","version",1,"legalRegistrationConfirmed",false);
 });}
 @PostMapping("/admin/centers/{id}/status") public Object centerStatus(@PathVariable String id,@RequestBody Map<String,Object>b,HttpServletRequest r){AuthService.Actor a=AccessFilter.actor(r);a.require("branches.manage");return write(r,b,"center.status",()->{descendant(a,id);if(id.equals(a.centerId()))throw ApiError.invalid("不能在当前中心停用自己；请切换直属上级管理身份");Map<String,Object> c=first(db.queryForList("SELECT version FROM xq_centers WHERE id=? FOR UPDATE",id));version(c,r);String next=ApiSupport.bool(b,"active")?"active":"suspended";db.update("UPDATE xq_centers SET status=?,version=version+1 WHERE id=?",next,id);return Map.of("id",id,"status",next,"version",WriteService.version(r)+1);});}

 private static final String BATCH="id,subject_id AS \"subjectId\",plot_id AS \"plotId\",product,grade,quantity_kg AS \"quantityKg\",reserved_kg AS \"reservedKg\",sold_kg AS \"soldKg\",(quantity_kg-reserved_kg-sold_kg) AS \"availableKg\",unit_price_fen_kg AS \"unitPriceFenKg\",version,created_at AS \"createdAt\"" + """
  ,(SELECT p.name FROM xq_plots p WHERE p.id=xq_stock_batches.plot_id AND p.center_id=xq_stock_batches.center_id) AS "plotName",
  (SELECT p.crop FROM xq_plots p WHERE p.id=xq_stock_batches.plot_id AND p.center_id=xq_stock_batches.center_id) AS crop,
  (SELECT s.name FROM xq_subjects s WHERE s.id=xq_stock_batches.subject_id AND s.center_id=xq_stock_batches.center_id) AS "sellerName"
  """;
 @GetMapping("/stock-batches") public Object batches(HttpServletRequest r){AuthService.Actor a=AccessFilter.actor(r);trader(a);boolean buyer=a.permissions().contains("trade.buy");if(buyer)member(a);return response(pages.fetch(r,BATCH,"FROM xq_stock_batches WHERE center_id=?"+(tradeAdmin(a)||buyer?"":" AND subject_id=?"),"created_at DESC,id",tradeAdmin(a)||buyer?new Object[]{a.centerId()}:new Object[]{a.centerId(),a.subjectId()}),r);}
 @PostMapping("/stock-batches") public Object createBatch(@RequestBody Map<String,Object>b,HttpServletRequest r){AuthService.Actor a=AccessFilter.actor(r);a.require("stock.write");return write(r,b,"stock.create",()->{
  String plot=ApiSupport.text(b,"plotId",64);Map<String,Object> p=first(db.queryForList("SELECT crop FROM xq_plots WHERE center_id=? AND subject_id=? AND id=? AND status='verified'",a.centerId(),a.subjectId(),plot));String id=ApiSupport.id();db.update("INSERT INTO xq_stock_batches(id,center_id,subject_id,plot_id,creator_id,product,grade,quantity_kg,unit_price_fen_kg) VALUES(?,?,?,?,?,?,?,?,?)",id,a.centerId(),a.subjectId(),plot,a.accountId(),p.get("crop"),ApiSupport.text(b,"grade",40),quantity(b),integer(b,"unitPriceFenKg",1,10000000));return db.queryForMap("SELECT "+BATCH+" FROM xq_stock_batches WHERE id=?",id);
 });}
 private static final String TRADE="o.id,o.batch_id AS \"batchId\",b.product,b.grade,b.subject_id AS \"sellerSubjectId\",o.buyer_subject_id AS \"buyerSubjectId\",o.quantity_kg AS \"quantityKg\",o.unit_price_fen_kg AS \"unitPriceFenKg\",o.amount_fen AS \"amountFen\",o.status,o.version,o.created_at AS \"createdAt\"";
 private String orderScope(AuthService.Actor a){return tradeAdmin(a)?"":" AND (o.buyer_subject_id=? OR b.subject_id=?)";}
 private Object[] orderArgs(AuthService.Actor a,String id){List<Object> v=new ArrayList<>();v.add(a.centerId());if(id!=null)v.add(id);if(!tradeAdmin(a)){v.add(a.subjectId());v.add(a.subjectId());}return v.toArray();}
 @GetMapping("/trade-orders") public Object trades(HttpServletRequest r){AuthService.Actor a=AccessFilter.actor(r);trader(a);Map<String,Object> page=pages.fetch(r,TRADE,"FROM xq_trade_orders o JOIN xq_stock_batches b ON b.id=o.batch_id WHERE o.center_id=?"+orderScope(a),"o.created_at DESC,o.id",orderArgs(a,null));for(Object item:(List<?>)page.get("items")){@SuppressWarnings("unchecked")Map<String,Object> row=(Map<String,Object>)item;row.put("paymentStatus","not_connected");row.put("qualityCertified",false);row.put("availableActions",actions(a,row));}return response(page,r);}
 private List<String> actions(AuthService.Actor a,Map<String,Object> row){List<String> v=new ArrayList<>();String status=String.valueOf(row.get("status"));boolean seller=a.permissions().contains("stock.write")&&a.subjectId().equals(row.get("sellerSubjectId")),buyer=a.permissions().contains("trade.buy")&&a.subjectId().equals(row.get("buyerSubjectId"));if(seller&&status.equals("reserved"))v.add("seller-confirm");if(seller&&status.equals("seller_confirmed"))v.add("dispatch");if(buyer&&status.equals("dispatched"))v.addAll(List.of("accept","dispute"));if((seller||buyer)&&Set.of("reserved","seller_confirmed").contains(status))v.add("cancel");return v;}
 @PostMapping("/trade-orders") public Object buy(@RequestBody Map<String,Object>b,HttpServletRequest r){AuthService.Actor a=AccessFilter.actor(r);a.require("trade.buy");return write(r,b,"trade.reserve",()->{
  lockIdentity(a);member(a);String batch=ApiSupport.text(b,"batchId",64);Map<String,Object> stock=first(db.queryForList("SELECT b.*,ac.person_id FROM xq_stock_batches b JOIN xq_accounts ac ON ac.id=b.creator_id WHERE b.id=? AND b.center_id=? FOR UPDATE OF b",batch,a.centerId()));version(stock,r);if(a.subjectId().equals(stock.get("subject_id"))||a.personId().equals(stock.get("person_id")))throw ApiError.forbidden();BigDecimal kg=quantity(b),available=((BigDecimal)stock.get("quantity_kg")).subtract((BigDecimal)stock.get("reserved_kg")).subtract((BigDecimal)stock.get("sold_kg"));if(available.compareTo(kg)<0)throw ApiError.conflict("可用库存不足");if(stock.get("unit_price_fen_kg")==null)throw ApiError.conflict("批次尚无有效报价");long price=((Number)stock.get("unit_price_fen_kg")).longValue(),amount=kg.multiply(BigDecimal.valueOf(price)).setScale(0,RoundingMode.HALF_UP).longValueExact();if(amount<1||amount>1000000000000L)throw ApiError.invalid("订单金额超出范围");String id=ApiSupport.id();db.update("UPDATE xq_stock_batches SET reserved_kg=reserved_kg+?,version=version+1 WHERE id=?",kg,batch);db.update("INSERT INTO xq_trade_orders(id,center_id,batch_id,buyer_subject_id,buyer_id,quantity_kg,unit_price_fen_kg,amount_fen) VALUES(?,?,?,?,?,?,?,?)",id,a.centerId(),batch,a.subjectId(),a.accountId(),kg,price,amount);return Map.of("id",id,"status","reserved","quantityKg",kg,"amountFen",amount,"version",1,"paymentStatus","not_connected");
 });}
 // 交付单以采购单为主记录，沿用原库存、状态版本和参与方权限。
 private static final String DELIVERY_COLUMNS=TRADE+"""
     ,b.plot_id AS "plotId",p.name AS "plotName",seller.name AS "sellerName",buyer.name AS "buyerName",
     pack.packing_spec AS "packingSpec",pack.package_count AS "packageCount",ship.carrier,ship.tracking_no AS "trackingNo",
     receipt.received_kg AS "receivedKg",
     COALESCE((SELECT jsonb_agg(jsonb_build_object('action',h.action,'note',h.note,'createdAt',h.created_at)
                        ORDER BY h.created_at,h.id)::text FROM xq_handover_events h
               WHERE h.center_id=o.center_id AND h.order_id=o.id),'[]') AS history
     """;
 private static final String DELIVERY_FROM="""
     FROM xq_trade_orders o
     JOIN xq_stock_batches b ON b.center_id=o.center_id AND b.id=o.batch_id
     JOIN xq_plots p ON p.center_id=b.center_id AND p.subject_id=b.subject_id AND p.id=b.plot_id
     JOIN xq_subjects seller ON seller.center_id=o.center_id AND seller.id=b.subject_id
     JOIN xq_subjects buyer ON buyer.center_id=o.center_id AND buyer.id=o.buyer_subject_id
     LEFT JOIN xq_delivery_details pack ON pack.order_id=o.id AND pack.action='seller-confirm'
     LEFT JOIN xq_delivery_details ship ON ship.order_id=o.id AND ship.action='dispatch'
     LEFT JOIN xq_delivery_details receipt ON receipt.order_id=o.id AND receipt.action IN ('accept','dispute')
     WHERE o.center_id=?
     """;

 // 工作台按批次去重，待收款明细按交付单分页。两处使用相同的卖方范围和欠款条件。
 private static final String OUTSTANDING="""
     o.status='accepted' AND (? OR b.subject_id=?)
     AND o.amount_fen>COALESCE((SELECT sum(rr.paid_fen) FROM xq_delivery_receipts rr
         WHERE rr.center_id=o.center_id AND rr.order_id=o.id),0)
     """;

 void deliveryCounts(AuthService.Actor actor,Map<String,Object> result) {
  boolean manager=tradeAdmin(actor);
  if(!manager && !actor.permissions().contains("trade.read")) return;
  boolean seller=actor.permissions().contains("stock.write");
  boolean buyer=actor.permissions().contains("trade.buy");
  if(!manager && !seller && !buyer) return;
  List<Object> args=new ArrayList<>();
  var columns=new ArrayList<String>();
  columns.add("count(*) FILTER (WHERE o.status='disputed') AS disputes");
  if(seller || buyer) {
   // 仅能取消的买方订单没有待办动作，卖方不计等待买方签收的订单。
   columns.add("""
       count(*) FILTER (WHERE
         (? AND b.subject_id=? AND o.status IN ('reserved','seller_confirmed')) OR
         (? AND o.buyer_subject_id=? AND o.status='dispatched'
             AND NOT EXISTS (SELECT 1 FROM xq_accounts seller_account
                 WHERE seller_account.id=b.creator_id AND seller_account.person_id=?))) AS delivery
       """);
   Collections.addAll(args,seller,actor.subjectId(),buyer,actor.subjectId(),actor.personId());
  }
  if(seller || manager) {
   // 同一批次可以被多笔采购单分拆，只要有签收未收清的订单就计一个批次。
   columns.add("count(DISTINCT o.batch_id) FILTER (WHERE "+OUTSTANDING+") AS receivables");
   Collections.addAll(args,manager,actor.subjectId());
  }
  Collections.addAll(args,orderArgs(actor,null));
  result.putAll(db.queryForMap("SELECT "+String.join(",",columns)+" "+DELIVERY_FROM+orderScope(actor),args.toArray()));
 }

 Map<String,Object> deliveryImpact(AuthService.Actor actor,int days) {
  actor.require("trade.manage");
  return db.queryForMap("""
      SELECT count(*) AS orders,
             count(*) FILTER (WHERE o.status='accepted') AS accepted,
             count(*) FILTER (WHERE o.status='disputed') AS disputed
      """+DELIVERY_FROM+"""
      AND o.created_at>=CURRENT_TIMESTAMP-?::integer*interval '24 hours'
      AND o.created_at<=CURRENT_TIMESTAMP
      """,actor.centerId(),days);
 }

 private Map<String,Object> delivery(AuthService.Actor actor,Map<String,Object> row) {
  row.put("history",writes.deserialize((String)row.get("history")));
  row.put("paymentStatus","not_connected");
  row.put("qualityCertified",false);
  row.put("availableActions",actions(actor,row));
  return row;
 }
 private Map<String,Object> findDelivery(AuthService.Actor actor,String id) {
  return delivery(actor,first(db.queryForList("SELECT "+DELIVERY_COLUMNS+DELIVERY_FROM+" AND o.id=?"+orderScope(actor),
          orderArgs(actor,id))));
 }

 @GetMapping("/deliveries")
 public Object deliveries(HttpServletRequest request) {
  AuthService.Actor actor=AccessFilter.actor(request);
  trader(actor);
  String[] values=request.getParameterValues("outstanding");
  if(values!=null && (values.length!=1 || !Set.of("true","false").contains(values[0])))
   throw ApiError.invalid("outstanding 只能传一次，取值为 true 或 false");
  boolean outstanding=values!=null && "true".equals(values[0]);
  if(outstanding && !tradeAdmin(actor)) actor.require("stock.write");
  String scope=outstanding?" AND "+OUTSTANDING:orderScope(actor);
  Object[] args=outstanding?new Object[]{actor.centerId(),tradeAdmin(actor),actor.subjectId()}:orderArgs(actor,null);
  var page=pages.fetch(request,DELIVERY_COLUMNS,DELIVERY_FROM+scope,"o.created_at DESC,o.id",args);
  for(Object value:(List<?>)page.get("items")) {
   @SuppressWarnings("unchecked") var row=(Map<String,Object>)value;
   delivery(actor,row);
  }
  return response(page,request);
 }

 @GetMapping("/deliveries/{id}")
 public Object oneDelivery(@PathVariable String id,HttpServletRequest request) {
  AuthService.Actor actor=AccessFilter.actor(request);
  trader(actor);
  return response(findDelivery(actor,id),request);
 }

 @PostMapping("/deliveries/{id}/{action}")
 @Transactional
 public Object changeDelivery(@PathVariable String id,@PathVariable String action,
                              @RequestBody Map<String,Object> body,HttpServletRequest request) {
  AuthService.Actor actor=AccessFilter.actor(request);
  trader(actor);
  writes.write(request,body,"delivery."+action,()->{
   advance(actor,id,action,body,request,true);
   return id;
  });
  return response(findDelivery(actor,id),request);
 }

 @PostMapping("/trade-orders/{id}/{action}")
 public Object tradeAction(@PathVariable String id,@PathVariable String action,
                           @RequestBody Map<String,Object> body,HttpServletRequest request) {
  AuthService.Actor actor=AccessFilter.actor(request);
  trader(actor);
  if(production) throw ApiError.conflict("请通过产地交付单办理备货、发运、签收或取消");
  return write(request,body,"trade."+action,()->advance(actor,id,action,body,request,false));
 }

 private Map<String,Object> advance(AuthService.Actor actor,String id,String action,Map<String,Object> body,
                                    HttpServletRequest request,boolean detailed) {
  if(!Set.of("seller-confirm","dispatch","accept","dispute","cancel").contains(action)) throw ApiError.missing();
  var order=first(db.queryForList("SELECT "+TRADE+"""
       ,b.plot_id,b.creator_id,ac.person_id AS seller_person,o.buyer_id
       FROM xq_trade_orders o JOIN xq_stock_batches b ON b.id=o.batch_id AND b.center_id=o.center_id
       JOIN xq_accounts ac ON ac.id=b.creator_id WHERE o.center_id=? AND o.id=?
       """+orderScope(actor)+" FOR UPDATE OF o",orderArgs(actor,id)));
  version(order,request);
  if(!actions(actor,order).contains(action)) throw ApiError.forbidden();
  if(Set.of("accept","dispute").contains(action) && actor.personId().equals(order.get("seller_person")))
   throw ApiError.forbidden();
  if(detailed && order.get("plot_id")==null) throw ApiError.conflict("批次未关联地块，不能办理产地交付");
  // 旧采购接口仍可完成旧流程，已进入结构化交付的订单不能绕过装运和验收校验。
  boolean structured=detailed || !db.queryForList("SELECT 1 FROM xq_delivery_details WHERE order_id=? LIMIT 1",id).isEmpty();
  String note=FieldVisitRules.text(body,"note",2000);
  String next=switch(action){
   case "seller-confirm" -> "seller_confirmed";
   case "dispatch" -> "dispatched";
   case "accept" -> "accepted";
   case "dispute" -> "disputed";
   default -> "cancelled";
  };
  String handover=ApiSupport.id();
  db.update("""
     INSERT INTO xq_handover_events(id,center_id,order_id,identity_id,actor_id,action,note)
     VALUES(?,?,?,?,?,?,?)
     """,handover,actor.centerId(),id,actor.identityId(),actor.accountId(),action,note);
  if(structured) recordDelivery(actor,id,handover,action,body,(BigDecimal)order.get("quantityKg"));
  if(Set.of("accept","cancel").contains(action)){
   int count=db.update("""
     UPDATE xq_stock_batches SET reserved_kg=reserved_kg-?,sold_kg=sold_kg+?,version=version+1
     WHERE id=? AND center_id=? AND reserved_kg>=?
     """,order.get("quantityKg"),action.equals("accept")?order.get("quantityKg"):BigDecimal.ZERO,
        order.get("batchId"),actor.centerId(),order.get("quantityKg"));
   if(count!=1) throw ApiError.conflict("批次锁定数量不足，请核对库存");
  }
  db.update("UPDATE xq_trade_orders SET status=?,version=version+1 WHERE id=?",next,id);
  return Map.of("id",id,"status",next,"version",WriteService.version(request)+1,
       "paymentStatus","not_connected","qualityCertified",false);
 }

 private void recordDelivery(AuthService.Actor actor,String id,String handover,String action,Map<String,Object> body,BigDecimal ordered) {
  String packing=null,carrier=null,tracking=null;
  Integer count=null;
  BigDecimal received=null;
  switch(action) {
   case "seller-confirm" -> {
    packing=FieldVisitRules.text(body,"packingSpec",160);
    count=PlotFenceGeometry.decimal(body.get("packageCount"),"件数","1","1000000",0).intValueExact();
   }
   case "dispatch" -> {
    carrier=FieldVisitRules.text(body,"carrier",120);
    tracking=FieldVisitRules.text(body,"trackingNo",128);
   }
   case "accept","dispute" -> {
    if(action.equals("accept") || body.get("receivedKg")!=null)
     received=PlotFenceGeometry.decimal(body.get("receivedKg"),"到货重量","0","1000000",3);
    if(action.equals("accept") && ordered.compareTo(received)!=0)
     throw ApiError.invalid("到货重量与订单不一致，请登记异常并核对");
   }
  }
  db.update("""
     INSERT INTO xq_delivery_details(center_id,order_id,handover_id,action,packing_spec,package_count,carrier,tracking_no,received_kg)
     VALUES(?,?,?,?,?,?,?,?,?)
     """,actor.centerId(),id,handover,action,packing,count,carrier,tracking,received);
 }
 @GetMapping("/trade-orders/{id}/handovers") public Object handovers(@PathVariable String id,HttpServletRequest r){AuthService.Actor a=AccessFilter.actor(r);trader(a);first(db.queryForList("SELECT o.id FROM xq_trade_orders o JOIN xq_stock_batches b ON b.id=o.batch_id WHERE o.center_id=? AND o.id=?"+orderScope(a),orderArgs(a,id)));return response(pages.fetch(r,"id,action,note,identity_id AS \"identityId\",created_at AS \"createdAt\"","FROM xq_handover_events WHERE center_id=? AND order_id=?","created_at,id",a.centerId(),id),r);}

 @GetMapping("/admin/merchants") public Object merchants(HttpServletRequest r){AuthService.Actor a=AccessFilter.actor(r);a.require("finance.manage");return response(db.queryForList("WITH RECURSIVE ancestors AS (SELECT id,parent_id FROM xq_centers WHERE id=? UNION ALL SELECT c.id,c.parent_id FROM xq_centers c JOIN ancestors p ON c.id=p.parent_id) SELECT m.id,m.center_id AS \"centerId\",m.display_name AS \"displayName\",m.sub_mchid AS \"subMchid\",m.status,m.version FROM xq_merchants m JOIN ancestors p ON p.id=m.center_id ORDER BY m.id",a.centerId()),r);}
 @PostMapping("/admin/merchants") public Object merchant(@RequestBody Map<String,Object>b,HttpServletRequest r){AuthService.Actor a=AccessFilter.actor(r);a.require("finance.manage");return write(r,b,"merchant.configure",()->{String mchid=ApiSupport.text(b,"subMchid",10);if(!mchid.matches("[0-9]{10}"))throw ApiError.invalid("商户号须为10位数字；此录入不代替支付侧核验");String id=ApiSupport.id();db.update("INSERT INTO xq_merchants(id,center_id,sub_mchid,display_name,status) VALUES(?,?,?,?,'pending')",id,a.centerId(),mchid,ApiSupport.text(b,"displayName",120));return Map.of("id",id,"status","pending","externalVerified",false,"version",1);});}
 @GetMapping("/admin/settlement-plans") public Object settlements(HttpServletRequest r){AuthService.Actor a=AccessFilter.actor(r);a.require("finance.manage");Map<String,Object> page=pages.fetch(r,"id,order_id AS \"orderId\",platform_merchant_id AS \"platformMerchantId\",center_merchant_id AS \"centerMerchantId\",platform_rate_bps AS \"platformRateBps\",source_amount_fen AS \"sourceAmountFen\",amount_fen AS \"amountFen\",platform_amount_fen AS \"platformAmountFen\",center_amount_fen AS \"centerAmountFen\",status,version,created_at AS \"createdAt\"","FROM xq_settlement_plans WHERE center_id=?","created_at DESC,id",a.centerId());for(Object item:(List<?>)page.get("items")){@SuppressWarnings("unchecked")Map<String,Object> row=(Map<String,Object>)item;row.put("paymentStatus","not_connected");row.put("externalExecuted",false);row.put("chargeSide","merchant");row.put("producerServiceFeeFen",0);}return response(page,r);}
 @PostMapping("/admin/settlement-plans") public Object settlement(@RequestBody Map<String,Object>b,HttpServletRequest r){AuthService.Actor a=AccessFilter.actor(r);a.require("finance.manage");return write(r,b,"settlement.plan",()->{
  String order=ApiSupport.text(b,"orderId",64);Map<String,Object> o=first(db.queryForList("SELECT amount_fen,status FROM xq_trade_orders WHERE id=? AND center_id=? FOR UPDATE",order,a.centerId()));if(!"accepted".equals(o.get("status")))throw ApiError.conflict("采购交接尚未独立验收，不能形成结算计划");String platform=ApiSupport.text(b,"platformMerchantId",64),center=ApiSupport.text(b,"centerMerchantId",64);
  first(db.queryForList("SELECT id FROM xq_merchants WHERE id=? AND center_id=?",center,a.centerId()));first(db.queryForList("WITH RECURSIVE ancestors AS (SELECT id,parent_id FROM xq_centers WHERE id=? UNION ALL SELECT c.id,c.parent_id FROM xq_centers c JOIN ancestors p ON c.id=p.parent_id) SELECT m.id FROM xq_merchants m JOIN ancestors p ON p.id=m.center_id WHERE m.id=?",a.centerId(),platform));if(platform.equals(center))throw ApiError.invalid("总部与中心不能使用同一个分账接收对象");long bps=integer(b,"platformRateBps",0,10000),source=((Number)o.get("amount_fen")).longValue(),amount=integer(b,"merchantServiceFeeFen",1,source),share=amount*bps/10000;String id=ApiSupport.id();db.update("INSERT INTO xq_settlement_plans(id,center_id,order_id,platform_merchant_id,center_merchant_id,platform_rate_bps,source_amount_fen,amount_fen,platform_amount_fen,center_amount_fen) VALUES(?,?,?,?,?,?,?,?,?,?)",id,a.centerId(),order,platform,center,bps,source,amount,share,amount-share);return Map.of("id",id,"amountFen",amount,"platformAmountFen",share,"centerAmountFen",amount-share,"status","blocked_external","externalExecuted",false,"paymentStatus","not_connected","version",1,"chargeSide","merchant");
 });}
 @PostMapping("/admin/settlement-plans/{id}/execute") public Object execute(@PathVariable String id,HttpServletRequest r){AuthService.Actor a=AccessFilter.actor(r);a.require("finance.manage");first(db.queryForList("SELECT id FROM xq_settlement_plans WHERE id=? AND center_id=?",id,a.centerId()));throw new ApiError(503,"XQ-PAYMENT-503","支付签名、通知验签、可分账余额、接收关系、退款回退及对账尚未实接；不能执行资金分账");}
}
