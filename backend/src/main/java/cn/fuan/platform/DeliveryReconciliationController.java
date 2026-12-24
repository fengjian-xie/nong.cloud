package cn.fuan.platform;

import jakarta.servlet.http.HttpServletRequest;
import java.util.*;
import java.math.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.*;

@RestController @RequestMapping("/api/v1/deliveries/{id}/receipts")
public class DeliveryReconciliationController {
    private final JdbcTemplate db; private final WriteService writes;
    public DeliveryReconciliationController(JdbcTemplate db,WriteService writes){this.db=db;this.writes=writes;}
    private Map<String,Object> summary(AuthService.Actor a,String id,boolean edit){
        var rows=db.queryForList("""
            SELECT o.id,o.status,o.quantity_kg AS "shippedKg",o.unit_price_fen_kg AS "priceFen",o.amount_fen AS "amountFen",
              b.subject_id AS seller, b.id AS "batchId",b.grade, b.quantity_kg AS "initialKg",
              b.reserved_kg AS "reservedKg", b.sold_kg AS "soldKg",
              (SELECT d.received_kg FROM xq_delivery_details d WHERE d.order_id=o.id AND d.action IN ('accept','dispute') ORDER BY d.received_kg NULLS LAST LIMIT 1) AS "receivedKg"
            FROM xq_trade_orders o JOIN xq_stock_batches b ON o.batch_id=b.id AND o.center_id=b.center_id
            WHERE o.id=? AND o.center_id=?
            """+(edit?" FOR UPDATE OF o":""),id,a.centerId());
        if(rows.isEmpty())throw ApiError.missing();
        var row=rows.getFirst();
        boolean owner=a.subjectId().equals(row.remove("seller"))&&a.permissions().contains("stock.write");
        if(!owner&&(edit||!a.permissions().contains("trade.manage")))throw ApiError.missing();
        var paid=db.queryForList("SELECT seq,reference,paid_fen AS \"paidFen\",created_at AS \"createdAt\" FROM xq_delivery_receipts WHERE order_id=? AND center_id=? ORDER BY seq",id,a.centerId());
        long total=paid.stream().mapToLong(r->((Number)r.get("paidFen")).longValue()).sum();
        boolean accepted="accepted".equals(row.get("status"));
        row.put("canRecord",owner&&accepted);row.put("paidFen",total);row.put("receipts",paid);row.put("version",paid.size()+1);
        row.put("remainingFen",accepted?((Number)row.get("amountFen")).longValue()-total:null);
        return row;
    }
    @GetMapping public Object get(@PathVariable String id,HttpServletRequest r){
        return ApiSupport.envelope(summary(AccessFilter.actor(r),id,false),r);
    }
    @PostMapping public Object add(@PathVariable String id,@RequestBody Map<String,Object> body,HttpServletRequest r){
        var a=AccessFilter.actor(r);
        var result=writes.write(r,body,"delivery.receipt",()->{
            var state=summary(a,id,true);
            if(!Boolean.TRUE.equals(state.get("canRecord")))throw ApiError.conflict("签收确认后再登记回款，异常单需先核对");
            int version=WriteService.version(r);
            if(!Objects.equals(state.get("version"),version))throw ApiError.conflict("对账已更新，请刷新");
            long amount;
            try{amount=new BigDecimal(String.valueOf(body.get("paidFen"))).longValueExact();}
            catch(Exception e){throw ApiError.invalid("回款需精确到分");}
            if(amount<=0||amount>((Number)state.get("remainingFen")).longValue())throw ApiError.invalid("请核对本次金额及待收余额");
            String ref=ApiSupport.text(body,"reference",100);
            int n=db.update("INSERT INTO xq_delivery_receipts(id,center_id,order_id,seq,paid_fen,reference,actor_id) VALUES(?,?,?,?,?,?,?) ON CONFLICT DO NOTHING",
                ApiSupport.id(),a.centerId(),id,version,amount,ref,a.accountId());
            if(n!=1)throw ApiError.conflict("此对账凭据已登记，不能重复入账");
            return Map.of("version",version+1);
        });
        return ApiSupport.envelope(result,r);
    }
}
