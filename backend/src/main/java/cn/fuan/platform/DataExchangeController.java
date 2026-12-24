package cn.fuan.platform;

import jakarta.servlet.http.HttpServletRequest;
import java.time.Year;
import java.time.ZoneId;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.*;

/** 仅供来源中心核对。对外交换保留接口，不启用传输、回执或对外授权。 */
@RestController
@RequestMapping("/api/v1/data-exchange")
public class DataExchangeController {
    private final JdbcTemplate db;
    public DataExchangeController(JdbcTemplate db) { this.db=db; }
    private static final int MIN_SUBJECTS=3;
    private static final List<String> DESTINATIONS=List.of("county","national");
    private static final List<String> DATASETS=List.of("trace","cost");
    private static final String TRACE="""
        SELECT count(DISTINCT l.seller_id) AS "subjectCount", count(*) AS "batchCount",
               sum(i.net_grams)::text AS "netGrams"
          FROM xq_buyer_intakes i
          JOIN xq_buyer_intake_links l ON (l.center_id,l.buyer_id,l.intake_id)=(i.center_id,i.buyer_id,i.id)
         WHERE i.center_id=? AND lower(i.crop)=lower(?) AND extract(year from i.received_at AT TIME ZONE 'Asia/Shanghai')=?
        """;
    private static final String COST="""
        SELECT count(DISTINCT p.subject_id) AS "subjectCount", sum(r.actual_area_mu)::text AS "actualAreaMu",
               sum(r.yield_kg)::text AS "yieldKg",sum(r.total_fen)::text AS "totalFen",sum(r.output_fen)::text AS "outputFen"
          FROM xq_cost_participants p
          JOIN LATERAL (SELECT * FROM xq_cost_reports WHERE center_id=p.center_id AND participant_id=p.id
             ORDER BY revision DESC LIMIT 1) r ON true
          JOIN LATERAL (SELECT action FROM xq_cost_events WHERE center_id=p.center_id AND participant_id=p.id AND report_id=r.id
             ORDER BY version DESC LIMIT 1) e ON true
         WHERE p.center_id=? AND lower(p.crop)=lower(?) AND p.survey_year=?
           AND p.status='confirmed' AND e.action='approved'
        """;
    private static AuthService.Actor manager(HttpServletRequest request) {
        var actor=AccessFilter.actor(request);
        if(!"center_admin".equals(actor.role())||!actor.admin())throw ApiError.forbidden();
        return actor;
    }
    private static void validate(String target,String dataset){
        if(!DESTINATIONS.contains(target)||!DATASETS.contains(dataset)) throw ApiError.missing();
    }
    @GetMapping("/routes")
    public Object routes(HttpServletRequest request){
        manager(request);
        return ApiSupport.envelope(Map.of("schema","xiangqiao.exchange.v1","targets",DESTINATIONS,"datasets",DATASETS,
            "scope","current_center","externalEnabled",false,"minimumSubjects",MIN_SUBJECTS),request);
    }
    @GetMapping("/{target}/{dataset}/preview")
    public Object preview(@PathVariable String target,@PathVariable String dataset,HttpServletRequest request) {
        var actor=manager(request);
        validate(target,dataset);
        var params=request.getParameterMap();
        if(!params.keySet().equals(Set.of("year","crop"))||params.values().stream().anyMatch(a->a.length!=1))
            throw ApiError.invalid("请只指定一个年度和一个品种");
        String raw=request.getParameter("year"),crop=request.getParameter("crop").strip();
        if(!raw.matches("[0-9]{4}")||!crop.matches("[\\p{IsHan}a-zA-Z0-9（）()·._ -]{1,40}")||crop.matches(".*[0-9]{7,}.*")||
                crop.matches("(?i).*xqq?1-.*"))throw ApiError.invalid("请核对年度或品种");
        int year=Integer.parseInt(raw);
        if(year<2000||year>Year.now(ZoneId.of("Asia/Shanghai")).getValue()+1)throw ApiError.invalid("请核对年度");
        var results=db.queryForMap(dataset.equals("trace")?TRACE:COST,actor.centerId(),crop,year);
        boolean hidden=((Number)results.get("subjectCount")).longValue()<MIN_SUBJECTS;
        Map<String,Object> out=new LinkedHashMap<>();
        out.put("schema","xiangqiao.exchange.v1");out.put("scope","current_center");
        out.put("countyCode",db.queryForObject("SELECT county_code FROM xq_centers WHERE id=?",String.class,actor.centerId()));
        out.put("target",target);out.put("dataset",dataset);out.put("year",year);out.put("crop",crop);
        out.put("externalEnabled",false);out.put("minimumSubjects",MIN_SUBJECTS);out.put("suppressed",hidden);
        out.put("aggregate",hidden?null:results);
        return ApiSupport.envelope(out,request);
    }
    @PostMapping("/{target}/{dataset}/submit")
    public Object submit(@PathVariable String target,@PathVariable String dataset,HttpServletRequest request){
        manager(request);validate(target,dataset);
        throw new ApiError(409,"XQ-EXCHANGE-DISABLED","尚未开通外部报送，未接收或发送数据");
    }
}
