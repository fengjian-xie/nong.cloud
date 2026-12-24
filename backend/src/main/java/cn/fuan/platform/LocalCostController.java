package cn.fuan.platform;

import jakarta.servlet.http.HttpServletRequest;
import java.time.Year;
import java.time.ZoneId;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

/** 仅供本中心内部复核。样本、交售与市级统计互不替代，不生成对外报送或资格认定。 */
@RestController
@RequestMapping("/api/v1/local-cost")
public class LocalCostController {
    private final JdbcTemplate db;
    public LocalCostController(JdbcTemplate db){this.db=db;}
    private static final String COST="""
        SELECT count(*) AS "approvedCount",sum(r.actual_area_mu) AS "actualAreaMu",sum(r.yield_kg) AS "yieldKg",
               sum(r.total_fen)::text AS "totalFen",sum(r.output_fen)::text AS "outputFen"
          FROM xq_cost_participants p
          JOIN LATERAL (SELECT * FROM xq_cost_reports WHERE center_id=p.center_id AND participant_id=p.id
               ORDER BY revision DESC LIMIT 1) r ON true
          JOIN LATERAL (SELECT action FROM xq_cost_events WHERE center_id=p.center_id AND participant_id=p.id AND report_id=r.id
               ORDER BY version DESC LIMIT 1) e ON true
         WHERE p.center_id=? AND p.survey_year=? AND lower(p.crop)=lower(?) AND p.status='confirmed' AND e.action='approved'
        """;
    private static final String SALES="""
        SELECT count(*) AS "deliveryCount",count(DISTINCT l.seller_id) AS "sellerCount",
               sum(t.net_grams)::text AS "deliveryGrams",
               (sum(t.net_grams) FILTER (WHERE t.amount_fen IS NOT NULL))::text AS "pricedGrams",
               sum(t.amount_fen)::text AS "deliveryFen"
          FROM xq_buyer_intakes t JOIN xq_buyer_intake_links l
            ON (l.center_id,l.buyer_id,l.intake_id)=(t.center_id,t.buyer_id,t.id)
         WHERE t.center_id=? AND extract(year from t.received_at AT TIME ZONE 'Asia/Shanghai')=?
           AND (lower(t.crop)=lower(?) OR lower(t.variety)=lower(?))
        """;
    // 只核对是否有凭据。购入的品种、金额、用途和原单均不向中心展示。
    private static final String RESERVE="""
        SELECT s.name AS "subjectName",p.town,p.area_mu AS "areaMu",p.status,
          CASE WHEN EXISTS (SELECT 1 FROM xq_identities i WHERE i.center_id=p.center_id AND i.subject_id=p.subject_id
                           AND i.role_id='cooperative' AND i.status='approved') THEN 'cooperative' ELSE 'farmer' END AS kind,
          EXISTS (SELECT 1 FROM xq_buyer_intake_links l JOIN xq_buyer_intakes t
                ON (l.center_id,l.buyer_id,l.intake_id)=(t.center_id,t.buyer_id,t.id)
                WHERE l.center_id=p.center_id AND l.seller_id=p.subject_id AND
                extract(year from t.received_at AT TIME ZONE 'Asia/Shanghai')=p.survey_year
                AND (lower(t.crop)=lower(p.crop) OR lower(t.variety)=lower(p.crop))) AS "hasDelivery",
          EXISTS (SELECT 1 FROM xq_input_sync_links l JOIN xq_input_sync_receipts r
                ON (r.center_id,r.shop_id,r.order_no)=(l.center_id,l.shop_id,l.order_no)
                LEFT JOIN xq_input_member_grants g ON (g.center_id,g.shop_id,g.id,g.buyer_id)=(l.center_id,l.shop_id,l.grant_id,l.buyer_id)
                AND g.revoked_at IS NULL AND g.valid_from<=CURRENT_TIMESTAMP AND g.valid_until>CURRENT_TIMESTAMP
                AND g.valid_from<=r.completed_at AND g.valid_until>r.completed_at
                WHERE l.center_id=p.center_id AND l.buyer_id=p.subject_id AND l.revoked_at IS NULL
                AND (l.card_id IS NOT NULL OR g.id IS NOT NULL)
                AND extract(year from r.completed_at AT TIME ZONE 'Asia/Shanghai')=p.survey_year
                AND r.receipt->>'status' IN ('completed','partially_returned')
                AND NOT EXISTS (SELECT 1 FROM xq_input_sync_receipts n
                 WHERE (n.center_id,n.shop_id,n.order_no)=(r.center_id,r.shop_id,r.order_no) AND n.revision>r.revision)) AS "hasInputs"
          FROM xq_cost_participants p JOIN xq_subjects s ON (p.center_id,p.subject_id)=(s.center_id,s.id)
         WHERE p.center_id=? AND p.survey_year=? AND lower(p.crop)=lower(?) AND p.status IN ('candidate','recommended','confirmed')
          AND EXISTS(SELECT 1 FROM xq_identities i JOIN xq_accounts a ON a.id=i.account_id
           WHERE i.center_id=p.center_id AND i.subject_id=p.subject_id AND i.status='approved'
           AND i.role_id IN ('farmer','cooperative') AND a.status='active')
         ORDER BY p.town,p.area_mu,p.id
        """;
    @GetMapping
    @Transactional(readOnly=true,isolation=Isolation.REPEATABLE_READ)
    public Object overview(HttpServletRequest request){
        var actor=AccessFilter.actor(request);
        if(!actor.role().equals("center_admin")||!actor.admin())throw ApiError.forbidden();
        var params=request.getParameterMap();
        if(!params.keySet().equals(Set.of("year","crop"))||params.values().stream().anyMatch(a->a.length!=1))
            throw ApiError.invalid("请指定一个年度和一个品种");
        String raw=request.getParameter("year"),crop=request.getParameter("crop").strip();
        if(!raw.matches("[0-9]{4}")||!crop.matches("[\\p{IsHan}a-zA-Z0-9（）()·._ -]{1,40}")||crop.matches(".*[0-9]{7,}.*")||
                crop.matches("(?i).*xqq?1-.*"))throw ApiError.invalid("请核对年度或品种");
        int year=Integer.parseInt(raw);
        if(year<2000||year>Year.now(ZoneId.of("Asia/Shanghai")).getValue()+1)throw ApiError.invalid("请核对年度");
        var center=actor.centerId();
        var data=new LinkedHashMap<String,Object>(db.queryForMap("SELECT county_code AS \"countyCode\",name AS \"centerName\" FROM xq_centers WHERE id=?",center));
        var years=new ArrayList<Map<String,Object>>();
        for(int y=year-2;y<=year;y++){
            var row=new LinkedHashMap<String,Object>(db.queryForMap(COST,center,y,crop));
            row.putAll(db.queryForMap(SALES,center,y,crop,crop));row.put("year",y);years.add(row);
        }
        data.put("year",year);data.put("crop",crop);data.put("years",years);
        data.put("reserve",db.queryForList(RESERVE,center,year,crop));
        return ApiSupport.envelope(data,request);
    }
}
