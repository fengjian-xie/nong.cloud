package cn.fuan.platform;

import cn.fuan.platform.AuthService.Actor;
import jakarta.servlet.http.HttpServletRequest;
import java.sql.Timestamp;
import java.text.Normalizer;
import java.time.Duration;
import java.util.*;
import java.util.regex.Pattern;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

/** 供求信息只在当前中心共享，不连接库存、地块、订单或账号联系方式。 */
@RestController
@RequestMapping("/api/v1/supply-listings")
public class SupplyListingController {
    private final JdbcTemplate db;
    private final WriteService writes;
    private final PageQuery pages;
    private static final Set<String> FIELDS=Set.of("kind","product","grade","quantityKg","unitPriceFenKg","expiresAt","contact");
    private static final Pattern PRIVATE=Pattern.compile(
            "电话|联系|手机|微信|邮箱|地址|身份|证件|坐标|地块|经度|纬度|农事卡|门牌|住址|村[0-9]|[路街巷弄][0-9]|[0-9]号[楼室门]|https?[:：]|www[.]|[0-9]{7}",Pattern.CASE_INSENSITIVE);

    public SupplyListingController(JdbcTemplate db,WriteService writes,PageQuery pages) {
        this.db=db;
        this.writes=writes;
        this.pages=pages;
    }

    private static boolean manager(Actor a) {
        return a.admin() && a.permissions().contains("trade.manage");
    }

    private static String allowedKind(Actor a) {
        if(!a.permissions().contains("trade.read")) return null;
        if(FieldVisitRules.ownerRole(a) && a.permissions().contains("stock.write")) return "supply";
        if(a.role().equals("buyer") && a.permissions().contains("trade.buy")) return "demand";
        return null;
    }

    private static Actor reader(HttpServletRequest request) {
        Actor actor=AccessFilter.actor(request);
        if(allowedKind(actor)==null && !manager(actor)) throw ApiError.forbidden();
        return actor;
    }

    private static String kind(String value) {
        if(!"supply".equals(value) && !"demand".equals(value)) throw ApiError.invalid("请指定供应或求购");
        return value;
    }

    private static String label(Map<String,Object> body,String key) {
        String raw=FieldVisitRules.text(body,key,40);
        String text=Normalizer.normalize(raw,Normalizer.Form.NFKC);
        if(!text.matches("[\\p{IsHan}A-Za-z0-9 /+._%()~·–—,、:×*≥≤-]{1,40}") || !text.matches(".*[\\p{IsHan}A-Za-z0-9].*")
                || PRIVATE.matcher(text).find() || text.replaceAll("[^0-9]","").length()>=10)
            throw ApiError.invalid("品名和等级仅填写产品规格，请勿填写联系方式、地块或地址");
        return raw;
    }

    private static String contact(Map<String,Object> body) {
        String value=Normalizer.normalize(ApiSupport.optional(body,"contact",80),Normalizer.Form.NFKC).trim();
        if(value.isBlank()) return null;
        if(!value.matches("[A-Za-z0-9 +._@()-]{1,80}") || !value.matches(".*[A-Za-z0-9].*"))
            throw ApiError.invalid("公开联络方式仅填电话、微信号或邮箱，可留空");
        return value;
    }

    private static final String ACTIVE="""
        (w.listing_id IS NULL AND l.expires_at>CURRENT_TIMESTAMP AND i.status='approved' AND a.status='active')
        """;
    private static final String COLUMNS="""
        l.id,l.kind,l.product,l.grade,l.quantity_kg AS "quantityKg",l.unit_price_fen_kg AS "unitPriceFenKg",
        l.created_at AS "createdAt",l.expires_at AS "expiresAt",
        CASE WHEN w.listing_id IS NULL THEN 1 ELSE 2 END AS version,
        CASE WHEN w.listing_id IS NOT NULL THEN 'withdrawn'
             WHEN l.expires_at<=CURRENT_TIMESTAMP THEN 'expired' ELSE 'active' END AS status,
        l.publisher_identity_id
        """;
    private static final String FROM="""
        FROM xq_supply_listings l
        JOIN xq_identities i ON i.id=l.publisher_identity_id AND i.center_id=l.center_id
        JOIN xq_accounts a ON a.id=i.account_id
        LEFT JOIN xq_supply_withdrawals w ON w.listing_id=l.id AND w.center_id=l.center_id
        LEFT JOIN xq_supply_contacts c ON c.listing_id=l.id AND
        """+ACTIVE+" WHERE l.center_id=?";
    private static final String PROJECTION=COLUMNS+",c.contact";

    private Map<String,Object> project(Actor actor,Map<String,Object> row) {
        boolean mine=actor.identityId().equals(row.remove("publisher_identity_id"));
        row.put("mine",mine);
        row.put("availableActions","active".equals(row.get("status")) && (mine || manager(actor))
                ?List.of("withdraw"):List.of());
        return row;
    }

    @GetMapping
    public Object list(HttpServletRequest request) {
        Actor actor=reader(request);
        String mine=request.getParameter("mine"),kind=request.getParameter("kind");
        if(mine!=null && !Set.of("true","false").contains(mine)) throw ApiError.invalid("mine 须为 true 或 false");
        List<Object> args=new ArrayList<>();
        args.add(actor.centerId());
        String scope=FROM;
        if("true".equals(mine)) {
            scope+=" AND l.publisher_identity_id=?";
            args.add(actor.identityId());
        } else scope+=" AND "+ACTIVE;
        if(kind!=null && !kind.isEmpty()) {
            scope+=" AND l.kind=?";
            args.add(kind(kind));
        }
        var page=pages.fetch(request,PROJECTION,scope,"l.created_at DESC,l.id",args.toArray());
        for(Object item:(List<?>)page.get("items")) {
            @SuppressWarnings("unchecked") var row=(Map<String,Object>)item;
            project(actor,row);
        }
        return ApiSupport.envelope(page,request);
    }

    private Map<String,Object> receipt(Actor actor,String id) {
        var rows=db.queryForList("SELECT "+PROJECTION+" "+FROM+" AND l.id=? AND (l.publisher_identity_id=? OR ?)",
                actor.centerId(),id,actor.identityId(),manager(actor));
        if(rows.isEmpty()) throw ApiError.missing();
        return project(actor,rows.getFirst());
    }

    @PostMapping
    @Transactional
    public Object publish(@RequestBody Map<String,Object> body,HttpServletRequest request) {
        Actor actor=reader(request);
        String kind=kind(ApiSupport.text(body,"kind",12));
        if(!kind.equals(allowedKind(actor))) throw ApiError.forbidden();
        if(!FIELDS.containsAll(body.keySet())) throw ApiError.invalid("供销公告只能提交产品、规格、数量、单价、有效期和自愿公开的联络方式");
        String id=(String)writes.write(request,body,"supply."+kind,()->{
            String product=label(body,"product"),grade=label(body,"grade"),contact=contact(body);
            var quantity=PlotFenceGeometry.decimal(body.get("quantityKg"),"数量","0.001","1000000",3);
            Long price=body.get("unitPriceFenKg")==null?null:PlotFenceGeometry.decimal(
                    body.get("unitPriceFenKg"),"单价","1","10000000",0).longValueExact();
            var end=ApiSupport.instant(body,"expiresAt");
            var now=db.queryForObject("SELECT clock_timestamp()",Timestamp.class).toInstant();
            if(!end.isAfter(now) || end.isAfter(now.plus(Duration.ofDays(90))))
                throw ApiError.invalid("到期时间应晚于当前时间且不超过90天");
            String key=ApiSupport.id();
            db.update("""
                INSERT INTO xq_supply_listings(id,center_id,publisher_identity_id,kind,product,grade,
                    quantity_kg,unit_price_fen_kg,expires_at,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)
                """,key,actor.centerId(),actor.identityId(),kind,product,grade,quantity,price,
                    Timestamp.from(end),Timestamp.from(now));
            if(contact!=null) db.update("INSERT INTO xq_supply_contacts(listing_id,contact) VALUES(?,?)",key,contact);
            return key;
        });
        return ApiSupport.envelope(receipt(actor,id),request);
    }

    @PostMapping("/{id}/withdraw")
    @Transactional
    public Object withdraw(@PathVariable String id,@RequestBody Map<String,Object> body,HttpServletRequest request) {
        Actor actor=reader(request);
        if(!body.isEmpty()) throw ApiError.invalid("下架无需附加资料");
        int expected=WriteService.version(request);
        writes.write(request,body,"supply.withdraw",()->{
            if(db.queryForList("""
                SELECT 1 FROM xq_supply_listings WHERE center_id=? AND id=?
                    AND (publisher_identity_id=? OR ?) FOR UPDATE
                """,actor.centerId(),id,actor.identityId(),manager(actor)).isEmpty()) throw ApiError.missing();
            var row=receipt(actor,id);
            if(!Objects.equals(row.get("version"),expected) || !"active".equals(row.get("status")))
                throw ApiError.conflict("此供销信息已更新、下架或到期，请刷新");
            db.update("INSERT INTO xq_supply_withdrawals(center_id,listing_id,actor_identity_id) VALUES(?,?,?)",
                    actor.centerId(),id,actor.identityId());
            db.update("DELETE FROM xq_supply_contacts WHERE listing_id=?",id);
            return id;
        });
        return ApiSupport.envelope(receipt(actor,id),request);
    }
}
