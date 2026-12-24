package cn.fuan.platform;

import cn.fuan.platform.AuthService.Actor;
import jakarta.servlet.http.HttpServletRequest;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.*;
import java.util.regex.Pattern;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.*;

/** Purchase evidence only. Never writes stock, money or farm-use records. */
@RestController
@RequestMapping("/api/v1/input-sync")
public class PurchaseSyncController {
    private static final Set<String> RECEIPT=Set.of("memberRef","shopId","shopName","orderNo","completedAt","revision","status","items","grossFen","returnedFen","netFen");
    private static final Set<String> LINE=Set.of("lineId","barcode","name","spec","unit","quantity","returnedQuantity","batch","maker","unitPriceFen","amountFen","returnedFen");
    private static final Pattern CODE=Pattern.compile("[A-Za-z0-9_.:/-]*");
    private static final Pattern UNSAFE=Pattern.compile("[\\p{Cc}\\p{Cf}]|(?i)xqq?1-");
    private static final String ACTIVE_OWNER="""
        EXISTS (SELECT 1 FROM xq_identities i JOIN xq_accounts ac ON ac.id=i.account_id
            WHERE i.center_id=? AND i.subject_id=? AND i.role_id IN ('farmer','cooperative')
            AND i.status='approved' AND ac.status='active')
        """;
    // Authorization is re-checked on every read. An alias issued later never inherits old receipts.
    private static final String VIEW="""
        FROM xq_input_sync_receipts r
        LEFT JOIN xq_input_sync_links l ON (l.center_id,l.shop_id,l.order_no)=(r.center_id,r.shop_id,r.order_no)
            AND l.revoked_at IS NULL
        LEFT JOIN xq_input_member_grants g ON (g.center_id,g.shop_id,g.id,g.buyer_id)=(l.center_id,l.shop_id,l.grant_id,l.buyer_id)
            AND g.revoked_at IS NULL AND g.valid_from<=CURRENT_TIMESTAMP AND g.valid_until>CURRENT_TIMESTAMP
            AND g.valid_from<=r.completed_at AND g.valid_until>r.completed_at
        WHERE r.center_id=? AND NOT EXISTS (
            SELECT 1 FROM xq_input_sync_receipts n
            WHERE (n.center_id,n.shop_id,n.order_no)=(r.center_id,r.shop_id,r.order_no) AND n.revision>r.revision)
        """;
    private static final String LINKED="(l.card_id IS NOT NULL OR g.id IS NOT NULL)";
    private static final String COLUMNS="r.receipt::text AS receipt,"+LINKED+" AS linked";
    private final JdbcTemplate db;
    private final WriteService writes;
    private final PageQuery pages;
    public PurchaseSyncController(JdbcTemplate db,WriteService writes,PageQuery pages){
        this.db=db;this.writes=writes;this.pages=pages;
    }

    private static Actor store(HttpServletRequest r){
        Actor a=AccessFilter.actor(r);
        if(!a.role().equals("supplier")) throw ApiError.forbidden();
        return a;
    }
    private static String text(Map<?,?> body,String key,int max,boolean required,boolean code){
        if(!(body.get(key) instanceof String value) || value.length()>max || !value.equals(value.strip())
                || (required && value.isBlank()) || UNSAFE.matcher(value).find() || (code && !CODE.matcher(value).matches()))
            throw ApiError.invalid(key+"格式不正确");
        return value;
    }
    private static int number(Map<?,?> b,String key,int min,int max){
        if(!(b.get(key) instanceof Integer value) || value<min || value>max) throw ApiError.invalid(key+"须为指定范围内的整数");
        return value;
    }
    // Missing amounts stay unknown. A discounted line may differ from unit price times quantity.
    private static Long amount(Map<String,Object> row,String key){
        row.putIfAbsent(key,null);
        Object n=row.get(key);
        if(n==null)return null;
        if(!(n instanceof Integer || n instanceof Long) || ((Number)n).longValue()<0 || ((Number)n).longValue()>1_000_000_000_000L)
            throw ApiError.invalid(key+"须为非负整数分或空值");
        return ((Number)n).longValue();
    }
    private static void validateRefund(Long original,Long refund,int qty,int back){
        if(refund!=null && ((back==0 && refund!=0) ||
                (original!=null && (refund>original || (back==qty && !refund.equals(original))))))
            throw ApiError.invalid("退货金额与原单或退货数量不一致");
    }
    private static void lines(Map<String,Object> body,String status){
        if(!(body.get("items") instanceof List<?> rows) || rows.isEmpty() || rows.size()>100) throw ApiError.invalid("须有 1 至 100 条明细");
        Set<String> ids=new HashSet<>();
        int total=0,returned=0;
        long sum=0,refundSum=0;
        boolean complete=true,refundComplete=true;
        for(Object value:rows){
            if(!(value instanceof Map<?,?> raw) || !LINE.containsAll(raw.keySet())) throw ApiError.invalid("购货明细字段不正确");
            @SuppressWarnings("unchecked") var line=(Map<String,Object>)raw;
            if(!ids.add(text(line,"lineId",64,true,true))) throw ApiError.invalid("行号重复");
            text(line,"barcode",64,false,true);text(line,"name",80,true,false);text(line,"spec",60,false,false);
            text(line,"unit",12,true,false);text(line,"batch",60,false,false);text(line,"maker",100,false,false);
            int qty=number(line,"quantity",1,1_000_000),back=number(line,"returnedQuantity",0,qty);
            total+=qty;returned+=back;
            amount(line,"unitPriceFen");
            Long original=amount(line,"amountFen"),refund=amount(line,"returnedFen");
            validateRefund(original,refund,qty,back);
            if(original==null)complete=false;else sum+=original;
            if(refund==null)refundComplete=false;else refundSum+=refund;
        }
        boolean valid=switch(status){
            case "completed","voided" -> returned==0;
            case "partially_returned" -> returned>0 && returned<total;
            case "returned" -> returned==total;
            default -> false;
        };
        if(!valid) throw ApiError.invalid("退货数量与小票状态不一致");
        Long gross=amount(body,"grossFen"),refund=amount(body,"returnedFen"),net=amount(body,"netFen");
        validateRefund(gross,refund,total,returned);
        if((gross!=null && (sum>gross || (complete && sum!=gross))) ||
           (refund!=null && (refundSum>refund || (refundComplete && refundSum!=refund))) ||
           (net!=null && (switch(status){
               case "returned","voided" -> net!=0;
               case "completed" -> gross!=null && !gross.equals(net);
               default -> gross!=null && (net>gross || (refund!=null && net!=gross-refund));
           }))) throw ApiError.invalid("小票汇总与原单明细或退货金额不符");
    }
    @SuppressWarnings("unchecked")
    private Map<String,Object> decoded(Object raw){
        return (Map<String,Object>)writes.deserialize((String)raw);
    }
    private Map<String,Object> response(Map<String,Object> row){
        var data=decoded(row.get("receipt"));
        data.put("linked",row.get("linked"));
        return data;
    }
    @GetMapping("/receipts")
    public Object list(HttpServletRequest r){
        Actor a=AccessFilter.actor(r);
        String scope;
        if(a.role().equals("supplier")) scope=" AND r.shop_id=?";
        else if(FieldVisitRules.ownerRole(a)) scope=" AND l.buyer_id=? AND "+LINKED;
        else throw ApiError.forbidden();
        var args=new ArrayList<Object>(List.of(a.centerId(),a.subjectId()));
        String order=r.getParameter("orderNo");
        if(order!=null){
            scope+=" AND r.order_no=?";
            args.add(text(Map.of("orderNo",order),"orderNo",80,true,true));
        }
        var page=pages.fetch(r,COLUMNS,VIEW+scope,"r.completed_at DESC,r.shop_id,r.order_no",args.toArray());
        for(Object raw:(List<?>)page.get("items")){
            @SuppressWarnings("unchecked") var row=(Map<String,Object>)raw;
            var data=response(row);
            row.clear();row.putAll(data);
        }
        return ApiSupport.envelope(page,r);
    }

    // Serialize first creation, later revisions and contactless linking even when no row exists yet.
    private Map<String,Object> lock(Actor a,String order){
        db.query("SELECT pg_advisory_xact_lock(hashtextextended(?,0))",
            rs->{},writes.serialize(List.of(a.centerId(),a.subjectId(),order)));
        var existing=db.queryForList("""
            SELECT revision,receipt::text AS receipt,source_digest FROM xq_input_sync_receipts
            WHERE center_id=? AND shop_id=? AND order_no=? ORDER BY revision DESC LIMIT 1
            """,a.centerId(),a.subjectId(),order);
        return existing.isEmpty()?null:existing.getFirst();
    }
    private static List<Map<?,?>> items(Map<String,Object> receipt){
        var result=new ArrayList<Map<?,?>>();
        for(Object raw:(List<?>)receipt.get("items"))result.add((Map<?,?>)raw);
        return result;
    }
    // Compare immutable details by line id; returns may only advance, never rewrite a sale.
    private String digest(Map<String,Object> receipt,String member){
        var source=new TreeMap<String,Object>(receipt);
        source.remove("revision");source.remove("status");source.remove("returnedFen");source.remove("netFen");source.remove("shopName");
        source.put("memberDigest",member);
        var immutable=new TreeMap<String,Object>();
        for(Map<?,?> row:items(receipt)){
            var line=new HashMap<>(row);line.remove("returnedQuantity");line.remove("returnedFen");
            immutable.put((String)row.get("lineId"),line);
        }
        source.put("items",immutable);
        return AuthService.hash(writes.serialize(source));
    }
    private static boolean decreased(Map<?,?> previous,Map<?,?> current){
        return previous.get("returnedFen") instanceof Number a && current.get("returnedFen") instanceof Number b
            && a.longValue()>b.longValue();
    }
    private static void checkReturn(Map<String,Object> previous,Map<String,Object> current){
        if(!previous.get("status").equals(current.get("status")) && Set.of("returned","voided").contains(previous.get("status")))
            throw ApiError.conflict("已全退或作废的小票不能恢复");
        if(decreased(previous,current))throw ApiError.conflict("退货金额不能回退");
        var counts=new HashMap<Object,Integer>();
        var before=new HashMap<Object,Map<?,?>>();
        for(var item:items(previous)){
            counts.put(item.get("lineId"),(Integer)item.get("returnedQuantity"));
            before.put(item.get("lineId"),item);
        }
        for(var item:items(current)){
            if(decreased(before.get(item.get("lineId")),item))throw ApiError.conflict("行退货金额不能回退");
            if((Integer)item.get("returnedQuantity")<counts.get(item.get("lineId"))) throw ApiError.conflict("退货数量不能回退");
        }
    }
    private boolean activeBuyer(Actor a,Object buyer){
        return Boolean.TRUE.equals(db.queryForObject("SELECT "+ACTIVE_OWNER,Boolean.class,a.centerId(),buyer));
    }
    private void match(Actor a,String order,int revision,String digest,Instant at){
        if(digest.isEmpty())return;
        var verified=db.queryForList("""
            SELECT id,buyer_id FROM xq_input_member_grants
            WHERE center_id=? AND shop_id=? AND member_digest=? AND revoked_at IS NULL
                AND verified_at<=CURRENT_TIMESTAMP AND valid_from<=CURRENT_TIMESTAMP AND valid_until>CURRENT_TIMESTAMP
                AND valid_from<=? AND valid_until>?
            """,a.centerId(),a.subjectId(),digest,Timestamp.from(at),Timestamp.from(at));
        if(verified.size()!=1 || !activeBuyer(a,verified.getFirst().get("buyer_id")))return;
        var grant=verified.getFirst();
        db.update("""
            INSERT INTO xq_input_sync_links(center_id,shop_id,order_no,revision,actor_id,buyer_id,grant_id)
            VALUES(?,?,?,?,?,?,?)
            """,a.centerId(),a.subjectId(),order,revision,a.identityId(),grant.get("buyer_id"),grant.get("id"));
    }

    @PostMapping("/receipts")
    public Object sync(@RequestBody Map<String,Object> body,HttpServletRequest r){
        Actor a=store(r);
        if(!RECEIPT.containsAll(body.keySet())) throw ApiError.invalid("购货凭据包含不支持的字段");
        if(body.containsKey("shopId") && !a.subjectId().equals(body.get("shopId"))) throw ApiError.forbidden();
        if(body.containsKey("shopName")) text(body,"shopName",120,true,false);
        String order=text(body,"orderNo",80,true,true),member=text(body,"memberRef",64,false,true);
        int revision=number(body,"revision",1,Integer.MAX_VALUE);
        String status=text(body,"status",24,true,false);
        lines(body,status);
        Instant at=ApiSupport.instant(body,"completedAt");
        if(at.isAfter(Instant.now().plusSeconds(300)) || at.isBefore(Instant.parse("0001-01-01T00:00:00Z")))
            throw ApiError.invalid("小票时间不正确");
        String alias=member.isEmpty()?"":AuthService.hash(a.centerId()+"|"+a.subjectId()+"|"+member);
        var data=new LinkedHashMap<>(body);
        data.remove("memberRef");
        data.put("shopId",a.subjectId());
        data.put("shopName",db.queryForObject("SELECT name FROM xq_subjects WHERE center_id=? AND id=?",String.class,a.centerId(),a.subjectId()));
        data.put("completedAt",at.toString());
        String fingerprint=digest(data,alias);
        var request=new LinkedHashMap<>(body);
        request.put("memberRef",alias);
        writes.write(r,request,"input.sync.receipt",()->{
            var older=lock(a,order);
            if(older!=null){
                int version=(Integer)older.get("revision");
                if(version>revision)return Map.of("applied",false);
                var previous=decoded(older.get("receipt"));
                data.put("shopName",previous.get("shopName"));
                if(!fingerprint.equals(older.get("source_digest")) || (version==revision && !previous.equals(data)))
                    throw ApiError.conflict("原单明细或同版本内容冲突，请核对原始小票");
                if(version==revision)return Map.of("applied",false);
                checkReturn(previous,data);
            }
            db.update("""
                INSERT INTO xq_input_sync_receipts(center_id,shop_id,order_no,revision,completed_at,actor_id,source_digest,receipt)
                VALUES(?,?,?,?,?,?,?,?::jsonb)
                """,a.centerId(),a.subjectId(),order,revision,Timestamp.from(at),a.identityId(),fingerprint,writes.serialize(data));
            if(older==null)match(a,order,revision,alias,at);
            return Map.of("applied",true);
        });
        var live=db.queryForMap("SELECT "+COLUMNS+" "+VIEW+" AND r.shop_id=? AND r.order_no=?",a.centerId(),a.subjectId(),order);
        return ApiSupport.envelope(response(live),r);
    }

    @PostMapping("/link")
    public Object link(@RequestBody Map<String,Object> body,HttpServletRequest r){
        Actor a=store(r);
        if(!body.keySet().equals(Set.of("orderNo","revision","cardToken"))) throw ApiError.invalid("关联字段不正确");
        String order=text(body,"orderNo",80,true,true);
        int revision=number(body,"revision",1,Integer.MAX_VALUE);
        if(!(body.get("cardToken") instanceof String token) || !token.matches("XQQ?1-[0-9a-f]{48}"))
            throw ApiError.invalid("请读取有效农事卡");
        boolean printed=token.startsWith("XQQ1-");
        String tag=AuthService.hash(token);
        return ApiSupport.envelope(writes.write(r,Map.of("orderNo",order,"revision",revision,"digest",tag),printed?"input.sync.link.qr":"input.sync.link",()->{
            var receipt=lock(a,order);
            if(receipt==null)throw ApiError.missing();
            if((Integer)receipt.get("revision")!=revision) throw ApiError.conflict("小票已更新，请刷新核对");
            if(Set.of("returned","voided").contains(decoded(receipt.get("receipt")).get("status")))
                throw ApiError.conflict("全退或作废的小票无法关联");
            if(!db.queryForList("SELECT 1 FROM xq_input_sync_links WHERE center_id=? AND shop_id=? AND order_no=?",
                    a.centerId(),a.subjectId(),order).isEmpty())throw ApiError.conflict("小票已有归属记录，不能重新关联");
            var card=CardQrController.lockCard(db,a.centerId(),tag,printed);
            if(!activeBuyer(a,card.get("subject_id")))throw ApiError.invalid("农事卡主体已失效");
            db.update("""
                INSERT INTO xq_input_sync_links(center_id,shop_id,order_no,revision,actor_id,buyer_id,card_id,card_binding_version)
                VALUES(?,?,?,?,?,?,?,?)
                """,a.centerId(),a.subjectId(),order,revision,a.identityId(),card.get("subject_id"),card.get("id"),card.get("binding_version"));
            return Map.of("linked",true);
        }),r);
    }
}
