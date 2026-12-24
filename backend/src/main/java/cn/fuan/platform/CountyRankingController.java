package cn.fuan.platform;

import jakarta.servlet.http.HttpServletRequest;
import java.sql.Timestamp;
import java.time.*;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import static cn.fuan.platform.CountyAccess.*;

/** Aggregate verified events only. Never use names, contact information, applications or free text as board labels. */
@RestController
@RequestMapping("/api/v1/county-services/rankings")
public class CountyRankingController {
    private final JdbcTemplate db;
    public CountyRankingController(JdbcTemplate db){this.db=db;}
    private static final ZoneId CHINA=ZoneId.of("Asia/Shanghai");
    private static final String TOP=" GROUP BY 1 ORDER BY 2 DESC,1 LIMIT 10";
    private static final String PRODUCE="""
        SELECT CASE WHEN t.crop IN (
            '葡萄','巨峰葡萄','阳光玫瑰','茶叶','茶树','白茶','红茶','绿茶','水稻','稻谷','玉米','小麦',
            '大豆','甘薯','马铃薯','花生','油菜','蔬菜','水果','苹果','香蕉','猕猴桃','蓝莓','草莓','西瓜',
            '柑橘','柑桔','柚子','蜜柚','脐橙','桃','梨','李子','枇杷','杨梅','龙眼','荔枝','百香果','火龙果',
            '食用菌','香菇','银耳','竹笋','黄瓜','辣椒','番茄','西红柿','白菜','萝卜','花菜','姜','大蒜')
            THEN t.crop ELSE '其他作物' END AS label,sum(t.net_grams)::numeric * 0.001 AS value
        FROM xq_buyer_intakes t JOIN xq_buyer_intake_links l
             ON (l.center_id,l.buyer_id,l.intake_id)=(t.center_id,t.buyer_id,t.id)
        WHERE t.center_id=? AND t.received_at>=? AND t.received_at<?
        """+TOP;
    private static final String TRAINING="""
        SELECT CASE WHEN c.title IN ('安全用药','农机安全','农机操作','农机维修','设备维修','农事培训',
                 '田间管理','果树修剪','葡萄修剪','葡萄种植','葡萄栽培','病虫害防治','绿色防控',
                 '测土配方施肥','水肥管理','茶园管理','茶叶加工','农产品电商','农产品质量安全',
                 '农产品溯源','农产品追溯','农事记录','成本调查','安全生产','农事卡使用','植保无人机操作')
                 THEN c.title ELSE '其他培训' END AS label,count(*) AS value
        FROM xq_county_course_events e JOIN xq_county_courses c ON (c.center_id,c.id)=(e.center_id,e.course_id)
        WHERE e.center_id=? AND e.action='attended' AND e.occurred_at>=? AND e.occurred_at<?
        """+TOP;
    private static final String REPAIR="""
        SELECT r.title AS label,count(*) AS value
        FROM xq_county_repair_events e JOIN xq_county_repairs r ON (r.center_id,r.id)=(e.center_id,e.repair_id)
        WHERE e.center_id=? AND e.status='completed' AND e.occurred_at>=? AND e.occurred_at<?
        """+TOP;
    // Legacy orders lack a completion time. Only a matching, committed acceptance response is evidence;
    // never use an order's creation date or its planned date. New acceptances have a dedicated event.
    private static final String SERVICES="""
        SELECT CASE WHEN s.operation IN ('耕地','机耕','耕整地','旋耕','翻耕','整地','播种','育苗','插秧',
                 '移栽','施肥','追肥','除草','灌溉','浇水','打药','喷药','施药','病虫害防治','统防统治',
                 '植保','飞防','无人机飞防','无人机植保','植保飞防','修剪','果树修剪','葡萄修剪','疏果',
                 '套袋','采摘','采收','收割','机收','烘干','分拣','包装','运输','冷链运输','土壤检测')
                 THEN s.operation ELSE '其他农服' END AS label,count(*) AS value
        FROM xq_work_orders w JOIN xq_service_requests s ON (s.center_id,s.id)=(w.center_id,w.request_id)
        LEFT JOIN xq_county_work_acceptances event ON (event.center_id,event.order_id)=(w.center_id,w.id)
        JOIN LATERAL (
            SELECT coalesce(event.accepted_at,(
                SELECT min(i.created_at) FROM xq_idempotency i JOIN xq_identities a ON a.id=i.identity_id
                WHERE i.account_id=w.accepted_by AND a.center_id=w.center_id AND a.subject_id=s.subject_id
                  AND i.created_at>=w.created_at
                  AND i.response LIKE '%"accepted"%'
                  AND (CASE WHEN i.response IS JSON OBJECT THEN i.response::jsonb ELSE NULL END)
                      @> jsonb_build_object('id',w.id,'status','accepted','version',w.version,'qualityCertified',false)
            )) AS accepted_at
        ) observed ON true
        WHERE w.center_id=? AND w.status='accepted' AND observed.accepted_at>=? AND observed.accepted_at<?
        """+TOP;
    private Map<String,Object> board(String kind,String statement,String center,Timestamp start,Timestamp end){
        return Map.of("kind",kind,"rows",db.queryForList(statement,center,start,end));
    }
    @GetMapping
    @Transactional(readOnly=true,isolation=Isolation.REPEATABLE_READ)
    public Object rankings(HttpServletRequest request){
        String center=reader(request).centerId();
        query(request,"year");
        String raw=request.getParameter("year");
        if(raw==null||!raw.matches("[0-9]{4}"))throw ApiError.invalid("请指定年度");
        int year=Integer.parseInt(raw);
        if(year<2000||year>Year.now(CHINA).getValue())throw ApiError.invalid("年度超出范围");
        var jan=LocalDate.of(year,1,1);
        Timestamp start=Timestamp.from(jan.atStartOfDay(CHINA).toInstant());
        Timestamp end=Timestamp.from(jan.plusYears(1).atStartOfDay(CHINA).toInstant());
        return ApiSupport.envelope(Map.of("year",year,"boards",List.of(
           board("produce",PRODUCE,center,start,end),board("training",TRAINING,center,start,end),
           board("repair",REPAIR,center,start,end),board("services",SERVICES,center,start,end))),request);
    }
}
