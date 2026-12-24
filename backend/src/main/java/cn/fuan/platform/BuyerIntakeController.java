package cn.fuan.platform;

import cn.fuan.platform.AuthService.Actor;
import jakarta.servlet.http.HttpServletRequest;
import java.math.BigDecimal;
import java.sql.Timestamp;
import java.time.*;
import java.time.format.DateTimeParseException;
import java.util.*;
import java.util.regex.Pattern;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

/** Origin intake. A linked handover is not a harvest report, stock movement, payment or provincial submission. */
@RestController
@RequestMapping("/api/v1/intakes")
public class BuyerIntakeController {
    private static final Set<String> FIELDS=Set.of("orderNo","crop","variety","grade","netGrams",
        "unitPriceFenKg","receivedAt","harvestDate","provinceCode");
    private static final String REGION="(?:1[1-5]|2[1-3]|3[1-7]|4[1-6]|5[0-4]|6[1-5])";
    private static final Pattern UNSAFE=Pattern.compile("[\\p{Cc}\\p{Cf}]|(?i)xqq?1-|://");
    private static final String COLUMNS="""
        t.id,t.order_no AS "orderNo",t.crop,t.variety,t.grade,t.net_grams AS "netGrams",
        t.unit_price_fen_kg AS "unitPriceFenKg",t.amount_fen AS "amountFen",t.received_at AS "receivedAt",
        t.harvest_date AS "harvestDate",t.province_code AS "provinceCode",t.buyer_name AS "buyerName",
        CASE WHEN l.intake_id IS NULL THEN 1 ELSE 2 END AS version,
        CASE WHEN l.intake_id IS NULL THEN 'pending' ELSE 'linked' END AS status,
        l.plot_name AS "plotName",l.activity_id AS "activityId"
        """;
    private static final String FROM="""
        FROM xq_buyer_intakes t LEFT JOIN xq_buyer_intake_links l
            ON (l.center_id,l.buyer_id,l.intake_id)=(t.center_id,t.buyer_id,t.id)
        WHERE t.center_id=?
        """;
    private final JdbcTemplate db;
    private final WriteService writes;
    private final PageQuery pages;
    public BuyerIntakeController(JdbcTemplate db,WriteService writes,PageQuery pages){
        this.db=db;this.writes=writes;this.pages=pages;
    }
    private static Actor buyer(HttpServletRequest request){
        Actor a=AccessFilter.actor(request);
        if(!a.role().equals("buyer"))throw ApiError.forbidden();
        return a;
    }
    private static String scope(Actor a){
        if(a.role().equals("buyer"))return " AND t.buyer_id=?";
        if(FieldVisitRules.ownerRole(a))return " AND l.seller_id=?";
        throw ApiError.forbidden();
    }
    private static String text(Map<String,Object> b,String key,int limit){
        String v=ApiSupport.text(b,key,limit);
        if(v.isBlank() || UNSAFE.matcher(v).find())throw ApiError.invalid("请核对"+key+"内容");
        return v;
    }
    private static int positive(Map<String,Object> b,String key,int min,int max){
        if(!(b.get(key) instanceof Integer value) || value<min || value>max)throw ApiError.invalid(key+"须为指定范围内的整数");
        return value;
    }
    private static java.sql.Date harvest(Map<String,Object> b,Instant received){
        if(b.get("harvestDate")==null)return null;
        String raw=text(b,"harvestDate",10);
        try{
            LocalDate day=LocalDate.parse(raw);
            if(day.getYear()<1 || day.isAfter(received.atZone(ZoneId.of("Asia/Shanghai")).toLocalDate()))
                throw ApiError.invalid("采收日期不能晚于交售日期");
            return java.sql.Date.valueOf(day);
        }catch(DateTimeParseException e){throw ApiError.invalid("采收日期须为 YYYY-MM-DD 或留空");}
    }
    private void province(Actor a,String province){
        if(!province.matches(REGION))throw ApiError.invalid("请选择有效的省级区划");
        String county=db.queryForObject("SELECT county_code FROM xq_centers WHERE id=?",String.class,a.centerId());
        if(county!=null && county.matches(REGION+"[0-9]{4}") && !county.startsWith(province))
            throw ApiError.invalid("所选省份与当前县域中心不一致");
    }
    private Map<String,Object> row(Actor a,String id){
        return db.queryForMap("SELECT "+COLUMNS+" "+FROM+scope(a)+" AND t.id=?",a.centerId(),a.subjectId(),id);
    }

    @GetMapping
    public Object list(HttpServletRequest request){
        Actor a=AccessFilter.actor(request);
        var result=pages.fetch(request,COLUMNS,FROM+scope(a),"t.received_at DESC,t.id",a.centerId(),a.subjectId());
        return ApiSupport.envelope(result,request);
    }
    @PostMapping
    public Object create(@RequestBody Map<String,Object> b,HttpServletRequest request){
        Actor a=buyer(request);
        if(!FIELDS.containsAll(b.keySet()))throw ApiError.invalid("收购单含不支持的字段");
        String order=text(b,"orderNo",80),crop=text(b,"crop",80),variety=text(b,"variety",80),
            grade=text(b,"grade",40),region=text(b,"provinceCode",2);
        if(!order.matches("[\\p{IsHan}A-Za-z0-9._:/-]{1,80}"))throw ApiError.invalid("请核对收购批号");
        int grams=positive(b,"netGrams",1,1_000_000_000);
        Integer price=b.get("unitPriceFenKg")==null?null:positive(b,"unitPriceFenKg",0,10_000_000);
        Instant received=ApiSupport.instant(b,"receivedAt");
        if(received.isAfter(Instant.now().plusSeconds(300)) || received.isBefore(Instant.parse("0001-01-01T00:00:00Z")))
            throw ApiError.invalid("交售时间超出允许范围");
        var harvested=harvest(b,received);
        return ApiSupport.envelope(writes.write(request,b,"buyer.intake.create",()->{
            province(a,region);
            String id=ApiSupport.id();
            int count=db.update("""
                INSERT INTO xq_buyer_intakes(id,center_id,buyer_id,actor_id,buyer_name,order_no,crop,variety,grade,
                    net_grams,unit_price_fen_kg,received_at,harvest_date,province_code)
                SELECT ?,s.center_id,s.id,?,s.name,?,?,?,?,?,?,?,?,?
                FROM xq_subjects s WHERE s.center_id=? AND s.id=?
                ON CONFLICT(center_id,buyer_id,order_no) DO NOTHING
                """,id,a.identityId(),order,crop,variety,grade,grams,price,Timestamp.from(received),harvested,region,
                a.centerId(),a.subjectId());
            if(count!=1)throw ApiError.conflict("本收购主体已登记该批号，请核对原单");
            return row(a,id);
        }),request);
    }

    private record Locator(String digest,boolean printed){}
    private static Locator locator(Map<String,Object> b,boolean link){
        Set<String> keys=link?Set.of("cardToken","consent","plotId"):Set.of("cardToken","consent");
        if(!keys.equals(b.keySet()) || !Boolean.TRUE.equals(b.get("consent")))
            throw ApiError.invalid("请先告知供货主体并取得本次核对授权");
        if(!(b.get("cardToken") instanceof String token) || !token.matches("XQQ?1-[0-9a-f]{48}"))
            throw ApiError.invalid("请读取有效农事卡");
        return new Locator(AuthService.hash(token),token.startsWith("XQQ1-"));
    }
    private Map<String,Object> pending(Actor a,String id,HttpServletRequest request){
        int version=WriteService.version(request);
        // Lock the parent first, then re-read the immutable link under the next statement snapshot.
        var found=db.queryForList("""
            SELECT order_no,crop,variety,grade,net_grams,received_at,province_code
            FROM xq_buyer_intakes WHERE center_id=? AND buyer_id=? AND id=? FOR UPDATE
            """,a.centerId(),a.subjectId(),id);
        if(found.isEmpty())throw ApiError.missing();
        if(version!=1 || !db.queryForList("SELECT 1 FROM xq_buyer_intake_links WHERE center_id=? AND intake_id=?",
                a.centerId(),id).isEmpty())throw ApiError.conflict("收购单已关联或版本已变化，请刷新核对");
        var intake=found.getFirst();
        province(a,(String)intake.get("province_code"));
        return intake;
    }
    private Map<String,Object> card(Actor a,Locator locator){
        var card=CardQrController.lockCard(db,a.centerId(),locator.digest(),locator.printed());
        String owner=(String)card.get("subject_id");
        if(owner.equals(a.subjectId()))throw ApiError.forbidden();
        var people=db.queryForList("""
            SELECT ac.person_id,i.status='approved' AND ac.status='active' AS eligible
            FROM xq_identities i JOIN xq_accounts ac ON ac.id=i.account_id
            WHERE i.center_id=? AND i.subject_id=? AND i.role_id IN ('farmer','cooperative')
            """,a.centerId(),owner);
        if(people.stream().anyMatch(p->a.personId().equals(p.get("person_id"))))throw ApiError.forbidden();
        if(people.stream().noneMatch(p->Boolean.TRUE.equals(p.get("eligible"))))throw ApiError.invalid("农事卡主体不可用");
        return card;
    }

    @Transactional
    @PostMapping("/{id}/match")
    public Object match(@PathVariable String id,@RequestBody Map<String,Object> b,HttpServletRequest request){
        Actor a=buyer(request);
        var token=locator(b,false);
        // Cache an audit acknowledgement only. A retry must revalidate the card, consent, plot and intake.
        writes.write(request,Map.of("digest",token.digest(),"consent",true),"buyer.intake.match",()->Map.of("checked",true));
        var intake=pending(a,id,request);
        var card=card(a,token);
        var plots=db.queryForList("""
            SELECT id,name,crop FROM xq_plots WHERE center_id=? AND subject_id=? AND status='verified'
            AND crop=? ORDER BY name,id
            """,a.centerId(),card.get("subject_id"),intake.get("crop"));
        return ApiSupport.envelope(Map.of("plots",plots),request);
    }

    @PostMapping("/{id}/link")
    public Object link(@PathVariable String id,@RequestBody Map<String,Object> b,HttpServletRequest request){
        Actor a=buyer(request);
        var token=locator(b,true);
        String plotId=text(b,"plotId",64);
        var safe=Map.of("digest",token.digest(),"consent",true,"plotId",plotId);
        return ApiSupport.envelope(writes.write(request,safe,"buyer.intake.link",()->{
            var order=pending(a,id,request);
            var card=card(a,token);
            String seller=(String)card.get("subject_id");
            var plots=db.queryForList("""
                SELECT p.name,p.address,s.name AS seller FROM xq_plots p
                JOIN xq_subjects s ON (s.center_id,s.id)=(p.center_id,p.subject_id)
                WHERE p.center_id=? AND p.subject_id=? AND p.status='verified' AND p.crop=? AND p.id=?
                FOR SHARE OF p,s
                """,a.centerId(),seller,order.get("crop"),plotId);
            if(plots.size()!=1)throw ApiError.invalid("请核对已核验的供货地块与作物");
            var plot=plots.getFirst();
            String kg=BigDecimal.valueOf(((Number)order.get("net_grams")).longValue(),3).stripTrailingZeros().toPlainString();
            String note="收购批号 "+order.get("order_no")+"，作物 "+order.get("crop")+"，品种 "+order.get("variety")
                    +"，等级 "+order.get("grade")+"，净重 "+kg+" 千克。";
            String activity=ApiSupport.id();
            db.update("""
                INSERT INTO xq_activities(id,center_id,plot_id,actor_id,operation,occurred_at,source,client_seq,note)
                VALUES(?,?,?,?,'产地交售',?,'service',?,?)
                """,activity,a.centerId(),plotId,a.accountId(),order.get("received_at"),"buyer-intake:"+id,note);
            db.update("""
                INSERT INTO xq_buyer_intake_links(center_id,intake_id,buyer_id,actor_id,seller_id,seller_name,
                    plot_id,plot_name,origin,card_id,binding_version,channel,consent,activity_id)
                VALUES(?,?,?,?,?,?,?,?,?,?,?,?,true,?)
                """,a.centerId(),id,a.subjectId(),a.identityId(),seller,plot.get("seller"),plotId,plot.get("name"),
                plot.get("address"),card.get("id"),card.get("binding_version"),token.printed()?"qr":"nfc",activity);
            return row(a,id);
        }),request);
    }

    @GetMapping("/{id}/activity")
    public Object activity(@PathVariable String id,HttpServletRequest request){
        Actor a=AccessFilter.actor(request);
        if(!FieldVisitRules.ownerRole(a))throw ApiError.forbidden();
        a.require("records.read");
        var rows=db.queryForList("""
            SELECT f.id,f.plot_id AS "plotId",l.plot_name AS "plotName",f.operation,f.occurred_at AS "occurredAt",
                f.source,f.note,f.created_at AS "createdAt"
            FROM xq_buyer_intake_links l
            JOIN xq_activities f ON (f.center_id,f.plot_id,f.id)=(l.center_id,l.plot_id,l.activity_id)
            WHERE l.center_id=? AND l.seller_id=? AND l.intake_id=?
            """,a.centerId(),a.subjectId(),id);
        if(rows.size()!=1)throw ApiError.missing();
        return ApiSupport.envelope(rows.getFirst(),request);
    }

    @GetMapping("/{id}/draft")
    public Object draft(@PathVariable String id,HttpServletRequest request){
        Actor a=AccessFilter.actor(request);
        var rows=db.queryForList("SELECT "+COLUMNS+",l.origin,l.seller_name AS seller "+FROM+scope(a)
            +" AND t.id=? AND l.intake_id IS NOT NULL",a.centerId(),a.subjectId(),id);
        if(rows.isEmpty())throw ApiError.missing();
        var intake=rows.getFirst();
        String origin=(String)intake.remove("origin"),seller=(String)intake.remove("seller");
        var missing=new ArrayList<String>();
        if(intake.get("harvestDate")==null)missing.add("采收日期");
        if(origin.isBlank())missing.add("产地地址");
        return ApiSupport.envelope(Map.of("status","draft","intake",intake,"origin",origin,"sellerName",seller,
            "provinceCode",intake.get("provinceCode"),"missing",missing),request);
    }
}
