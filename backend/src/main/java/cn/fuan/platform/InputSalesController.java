package cn.fuan.platform;

import cn.fuan.platform.AuthService.Actor;
import jakarta.servlet.http.HttpServletRequest;
import java.math.BigDecimal;
import java.sql.Date;
import java.time.LocalDate;
import java.time.format.DateTimeParseException;
import java.util.*;
import java.util.regex.Pattern;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.*;

/** Store receipts only. These endpoints never initiate a payment, grant card access or write farm activities. */
@RestController
@RequestMapping("/api/v1/input-sales")
public class InputSalesController {
    private static final Set<String> PRODUCTS=Set.of("name","category","spec","unit","price","stock","barcode","batch","maker","expiresOn","art");
    private static final Set<String> ORDERS=Set.of("customer","cardToken","payment","note","items","expectedTotal");
    private static final Set<String> ART=Set.of("","pea","tomato","fert","bio","sea","urea","shears","gloves","pepper","spray","pack","drops");
    private static final Pattern UNSAFE=Pattern.compile("[\\p{Cc}\\p{Cf}]|(?i)xq1-");
    private static final String TODAY="(clock_timestamp() AT TIME ZONE 'Asia/Shanghai')::date";
    private static final String PRODUCT_COLUMNS="""
        id,name,category,spec,unit,(price_fen::numeric / 100)::numeric(12,2) AS price,
        stock,barcode,batch,maker,expires_on AS "expiresOn",art
        """;
    private static final String ORDER_COLUMNS="""
        o.id,o.shop_name AS "shopName",o.payment,o.created_at AS "createdAt",o.buyer_id IS NOT NULL AS "cardLinked",
        (o.total_fen::numeric / 100)::numeric(14,2) AS total,
        (SELECT json_agg(json_build_object(
             'productId',p.id,'name',p.name,'category',p.category,'spec',p.spec,'unit',p.unit,
             'price',(p.price_fen::numeric / 100)::numeric(12,2),'batch',p.batch,'quantity',l.quantity,
             'maker',p.maker,'barcode',p.barcode,'expiresOn',p.expires_on
         ) ORDER BY l.line_no)::text
         FROM xq_input_lines l JOIN xq_input_products p
              ON (p.center_id,p.shop_id,p.id)=(l.center_id,l.shop_id,l.product_id)
         WHERE (l.center_id,l.shop_id,l.order_id)=(o.center_id,o.shop_id,o.id)) AS items,
        """;

    private final JdbcTemplate db;
    private final WriteService writes;
    private final PageQuery pages;
    public InputSalesController(JdbcTemplate db,WriteService writes,PageQuery pages){
        this.db=db;
        this.writes=writes;
        this.pages=pages;
    }

    private static Actor seller(HttpServletRequest request) {
        Actor a=AccessFilter.actor(request);
        if(!a.role().equals("supplier")) throw ApiError.forbidden();
        return a;
    }
    private static String field(Map<String,Object> b,String key,int max,boolean required) {
        String text=required?ApiSupport.text(b,key,max):ApiSupport.optional(b,key,max);
        if(UNSAFE.matcher(text).find() || (required && text.isBlank())) throw ApiError.invalid("请核对字段格式，勿填写农事卡标识");
        return text;
    }
    private static int count(Object value) {
        return PlotFenceGeometry.decimal(value,"数量","1","1000000",0).intValueExact();
    }
    private static long money(Object value,String max) {
        BigDecimal yuan=PlotFenceGeometry.decimal(value,"金额","0.01",max,2);
        return yuan.movePointRight(2).longValueExact();
    }

    private static final Set<String> CATALOG_FIELDS=Set.of("barcode","name","category","spec","unit","price","maker");
    private static final Set<String> CATEGORIES=Set.of("肥料","农药","种子","农具","其他");
    private static final String CATALOG_COLUMNS="barcode,name,category,spec,unit,(price_fen::numeric / 100)::numeric(12,2) AS price,maker";
    private static final String BY_BARCODE=" WHERE center_id=? AND shop_id=? AND barcode=? ";

    /** Prefer the shop's explicitly imported entry. Never copy an old lot, stock count or expiry. */
    @GetMapping("/catalog")
    public Object lookup(HttpServletRequest r) {
        Actor a=seller(r);
        String barcode=field(Map.of("barcode",Objects.toString(r.getParameter("barcode"),"")),"barcode",64,true);
        var result=db.queryForList("SELECT * FROM ((SELECT "+CATALOG_COLUMNS+",1 AS priority FROM xq_input_catalog"+BY_BARCODE+"ORDER BY revision DESC LIMIT 1)"
                +" UNION ALL (SELECT "+CATALOG_COLUMNS+",2 AS priority FROM xq_input_products"+BY_BARCODE+"ORDER BY created_at DESC,id LIMIT 1)"
                +") AS candidates ORDER BY priority LIMIT 1",a.centerId(),a.subjectId(),barcode,a.centerId(),a.subjectId(),barcode);
        if(result.isEmpty()) return ApiSupport.envelope(Map.of("found",false),r);
        var product=result.getFirst();
        product.remove("priority");
        return ApiSupport.envelope(Map.of("found",true,"product",product),r);
    }

    @PostMapping("/catalog")
    public Object catalog(@RequestBody Map<String,Object> b,HttpServletRequest r) {
        Actor a=seller(r);
        if(!b.keySet().equals(Set.of("items")) || !(b.get("items") instanceof List<?> items)
                || items.isEmpty() || items.size()>500) throw ApiError.invalid("每次导入 1 至 500 条商品档案");
        String importId=ApiSupport.id();
        var rows=new ArrayList<Object[]>();
        var registered=new HashSet<String>();
        for(Object raw:items) {
            if(!(raw instanceof Map<?,?> item) || !CATALOG_FIELDS.containsAll(item.keySet()))
                throw ApiError.invalid("第 "+(rows.size()+1)+" 条档案须包含条码、品名、分类、规格、单位和厂家");
            @SuppressWarnings("unchecked") var row=(Map<String,Object>)item;
            String barcode=field(row,"barcode",64,true),category=field(row,"category",12,true);
            if(!registered.add(barcode)) throw ApiError.invalid("第 "+(rows.size()+1)+" 条档案条码重复");
            if(!CATEGORIES.contains(category)) throw ApiError.invalid("第 "+(rows.size()+1)+" 条档案商品分类无效");
            rows.add(new Object[]{a.centerId(),a.subjectId(),a.identityId(),importId,barcode,
                 field(row,"name",80,true),category,field(row,"spec",60,true),field(row,"unit",12,true),
                 row.get("price")==null?null:money(row.get("price"),"1000000"),field(row,"maker",100,true)});
        }
        return ApiSupport.envelope(writes.write(r,b,"input.catalog.import",()->{
            db.batchUpdate("""
                INSERT INTO xq_input_catalog(center_id,shop_id,actor_id,import_id,barcode,name,category,spec,unit,price_fen,maker)
                VALUES(?,?,?,?,?,?,?,?,?,?,?)
                """,rows);
            return Map.of("count",rows.size());
        }),r);
    }

    @GetMapping("/products")
    public Object products(HttpServletRequest r) {
        Actor a=seller(r);
        return ApiSupport.envelope(pages.fetch(r,PRODUCT_COLUMNS,
            "FROM xq_input_products WHERE center_id=? AND shop_id=?","created_at DESC,id",a.centerId(),a.subjectId()),r);
    }

    @PostMapping("/products")
    public Object receive(@RequestBody Map<String,Object> b,HttpServletRequest r) {
        Actor a=seller(r);
        if(!PRODUCTS.containsAll(b.keySet())) throw ApiError.invalid("入库字段不正确");
        String name=field(b,"name",80,true),category=field(b,"category",12,true),spec=field(b,"spec",60,true);
        String unit=field(b,"unit",12,true),barcode=field(b,"barcode",64,true),batch=field(b,"batch",60,true);
        String maker=field(b,"maker",100,true),art=field(b,"art",16,false),day=field(b,"expiresOn",10,false);
        if(!ART.contains(art) || !CATEGORIES.contains(category)) throw ApiError.invalid("请核对商品分类和图片");
        int stock=count(b.get("stock"));
        Long price=b.get("price")==null?null:money(b.get("price"),"1000000");
        Date expires;
        try { expires=day.isEmpty()?null:Date.valueOf(LocalDate.parse(day)); }
        catch(DateTimeParseException e){ throw ApiError.invalid("有效期请填写 YYYY-MM-DD"); }
        return ApiSupport.envelope(writes.write(r,b,"input.receive",()->{
            if(expires!=null && expires.before(db.queryForObject("SELECT "+TODAY,Date.class))) throw ApiError.invalid("商品已过期，请核对有效期");
            var rows=db.queryForList("""
                INSERT INTO xq_input_products AS p(id,center_id,shop_id,name,category,spec,unit,price_fen,stock,barcode,batch,maker,expires_on,art)
                VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)
                ON CONFLICT(center_id,shop_id,barcode,batch) DO UPDATE SET stock=p.stock+EXCLUDED.stock
                WHERE (p.name,p.category,p.spec,p.unit,p.price_fen,p.maker,p.expires_on) IS NOT DISTINCT FROM
                      (EXCLUDED.name,EXCLUDED.category,EXCLUDED.spec,EXCLUDED.unit,COALESCE(EXCLUDED.price_fen,p.price_fen),EXCLUDED.maker,EXCLUDED.expires_on)
                      AND p.stock+EXCLUDED.stock<=1000000
                RETURNING
                """+PRODUCT_COLUMNS,ApiSupport.id(),a.centerId(),a.subjectId(),name,category,spec,unit,price,stock,barcode,batch,maker,expires,art);
            if(rows.isEmpty()) throw ApiError.conflict("同条码和批号的商品资料不一致或库存超出上限，请核对");
            db.update("INSERT INTO xq_input_entries(id,center_id,shop_id,product_id,actor_id,quantity) VALUES(?,?,?,?,?,?)",
                 ApiSupport.id(),a.centerId(),a.subjectId(),rows.getFirst().get("id"),a.identityId(),stock);
            return rows.getFirst();
        }),r);
    }

    private record Scope(String columns,String from) {}
    private static Scope scope(Actor a) {
        String base=" FROM xq_input_orders o WHERE o.center_id=? AND ";
        if(a.role().equals("supplier")) return new Scope(ORDER_COLUMNS+"o.customer,o.note",base+"o.shop_id=?");
        if(FieldVisitRules.ownerRole(a)) return new Scope(ORDER_COLUMNS+"'' AS customer,'' AS note",base+"o.buyer_id=?");
        throw ApiError.forbidden();
    }
    private Map<String,Object> expand(Map<String,Object> row) {
        row.put("items",writes.deserialize((String)row.get("items")));
        return row;
    }
    private Map<String,Object> receipt(Actor a,String id) {
        Scope s=scope(a);
        var rows=db.queryForList("SELECT "+s.columns()+s.from()+" AND o.id=?",a.centerId(),a.subjectId(),id);
        if(rows.isEmpty()) throw ApiError.missing();
        return expand(rows.getFirst());
    }
    @GetMapping("/orders")
    public Object orders(HttpServletRequest r) {
        Actor a=AccessFilter.actor(r);
        Scope s=scope(a);
        var page=pages.fetch(r,s.columns(),s.from(),"o.created_at DESC,o.id",a.centerId(),a.subjectId());
        for(Object item:(List<?>)page.get("items")){
            @SuppressWarnings("unchecked") var row=(Map<String,Object>)item;
            expand(row);
        }
        return ApiSupport.envelope(page,r);
    }
    @GetMapping("/orders/{id}")
    public Object order(@PathVariable String id,HttpServletRequest r) {
        return ApiSupport.envelope(receipt(AccessFilter.actor(r),id),r);
    }

    private String buyer(Actor a,String token) {
        if(token.isEmpty()) return null;
        // Lock the card before reading its current tag. Tag rotation and loss also lock this row first.
        String digest=AuthService.hash(token);
        var rows=db.queryForList("""
            SELECT c.id,c.subject_id,c.binding_version FROM xq_cards c JOIN xq_card_tags t ON t.card_id=c.id
            WHERE c.center_id=? AND c.status='active' AND t.tag_digest=? FOR SHARE OF c
            """,a.centerId(),digest);
        if(!rows.isEmpty()) {
            var card=rows.getFirst();
            if(!db.queryForList("""
                SELECT 1 FROM xq_card_tags t WHERE t.card_id=? AND t.tag_digest=? AND t.binding_version=?
                AND EXISTS(SELECT 1 FROM xq_identities i JOIN xq_accounts ac ON ac.id=i.account_id
                    WHERE i.center_id=? AND i.subject_id=? AND i.role_id IN ('farmer','cooperative')
                    AND i.status='approved' AND ac.status='active')
                """,card.get("id"),digest,card.get("binding_version"),a.centerId(),card.get("subject_id")).isEmpty())
                return (String)card.get("subject_id");
        }
        throw ApiError.invalid("农事卡无法关联，请核实所属中心、卡片状态与绑定");
    }

    private static Map<String,Integer> lines(Object value) {
        if(!(value instanceof List<?> items) || items.isEmpty() || items.size()>100) throw ApiError.invalid("每笔销售须包含 1 至 100 个批次");
        Map<String,Integer> result=new LinkedHashMap<>();
        for(Object raw:items) {
            if(!(raw instanceof Map<?,?> item) || !item.keySet().equals(Set.of("productId","quantity"))
                    || !(item.get("productId") instanceof String id) || id.isBlank() || id.length()>64 || UNSAFE.matcher(id).find())
                throw ApiError.invalid("每行仅提交商品批次编号和数量");
            if(result.put(id,count(item.get("quantity")))!=null) throw ApiError.invalid("同批次商品请合并数量");
        }
        return result;
    }
    @PostMapping("/orders")
    public Object sell(@RequestBody Map<String,Object> b,HttpServletRequest r) {
        Actor a=seller(r);
        if(!ORDERS.containsAll(b.keySet())) throw ApiError.invalid("销售单字段不正确");
        String customer=field(b,"customer",40,false),note=field(b,"note",200,false),payment=field(b,"payment",8,true);
        String token=ApiSupport.optional(b,"cardToken",96);
        if(!token.isEmpty() && !token.matches("XQ1-[0-9a-f]{48}")) throw ApiError.invalid("请扫描有效农事卡");
        if(!Set.of("现金","微信","支付宝","银行卡","赊账").contains(payment)) throw ApiError.invalid("请选择记账方式");
        if(payment.equals("赊账") && (customer.isBlank() || customer.equals("散客")) && token.isEmpty()) throw ApiError.invalid("赊账须填写客户简称或关联农事卡");
        var items=lines(b.get("items"));
        Long expected=b.containsKey("expectedTotal")?money(b.get("expectedTotal"),"10000000000"):null;
        var payload=new HashMap<>(b);
        payload.put("cardToken",AuthService.hash(token));
        return ApiSupport.envelope(writes.write(r,payload,"input.sale",()->{
            String linked=buyer(a,token),orderId=ApiSupport.id();
            long sum=0;
            // Take all locks in stable order. A conflict aborts every stock change in this transaction.
            for(String id:new TreeSet<>(items.keySet())) {
                int n=items.get(id);
                var prices=db.queryForList("""
                    UPDATE xq_input_products SET stock=stock-?
                    WHERE center_id=? AND shop_id=? AND id=? AND stock>=? AND price_fen IS NOT NULL
                    AND (expires_on IS NULL OR expires_on>="""+TODAY+") RETURNING price_fen",Long.class,
                    n,a.centerId(),a.subjectId(),id,n);
                if(prices.isEmpty()) throw ApiError.conflict("未维护售价、库存不足、商品已过期或批次不可用，请刷新后核对");
                sum+=prices.getFirst()*n;
            }
            if(sum>1_000_000_000_000L) throw ApiError.invalid("单笔总金额超出上限");
            if(expected!=null && expected!=sum) throw ApiError.conflict("合计金额有变化，请刷新后重新确认");
            String shop=db.queryForObject("SELECT name FROM xq_subjects WHERE center_id=? AND id=?",String.class,a.centerId(),a.subjectId());
            db.update("""
                INSERT INTO xq_input_orders(id,center_id,shop_id,shop_name,actor_id,buyer_id,customer,payment,note,total_fen)
                VALUES(?,?,?,?,?,?,?,?,?,?)
                """,orderId,a.centerId(),a.subjectId(),shop,a.identityId(),linked,customer.isBlank()?"散客":customer,payment,note,sum);
            int pos=0;
            for(var line:items.entrySet()) db.update("""
                INSERT INTO xq_input_lines(center_id,shop_id,order_id,product_id,line_no,quantity) VALUES(?,?,?,?,?,?)
                """,a.centerId(),a.subjectId(),orderId,line.getKey(),++pos,line.getValue());
            return receipt(a,orderId);
        }),r);
    }
}
