package cn.fuan.platform;

import cn.fuan.platform.AuthService.Actor;
import jakarta.servlet.http.HttpServletRequest;
import java.time.*;
import java.util.*;
import java.util.regex.Pattern;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.*;

/** Voluntary local cost survey. No use of receipts to infer application, and no public or government endpoint. */
@RestController
@RequestMapping("/api/v1/cost-survey")
public class CostSurveyController {
    private static final Set<String> REGISTRATION=Set.of("crop","town","areaMu","year");
    private static final String ASSIST_CONSENT="ASSIST_ANNUAL_LEDGER_V1";
    // A later recommendation or authority reference must never grant consent.
    private static final String ASSIST="""
        (p.status<>'withdrawn' AND EXISTS (
          SELECT 1 FROM xq_cost_events start_event
          WHERE (start_event.center_id,start_event.participant_id,start_event.version)=(p.center_id,p.id,1)
            AND start_event.actor_id=p.actor_id AND start_event.action='candidate'
            AND start_event.reference='%s'
        )) AS assist
        """.formatted(ASSIST_CONSENT);
    private static final String VIEWER=" CROSS JOIN (SELECT ?::varchar AS person_id) viewer ";
    private static final String SELF_ENTERED="""
        EXISTS(SELECT 1 FROM xq_identities actor JOIN xq_accounts account ON account.id=actor.account_id
               WHERE actor.center_id=r.center_id AND actor.id=r.actor_id AND account.person_id=viewer.person_id)
        """;
    private static final Set<String> REPORT=Set.of("actualAreaMu","seedFen","fertilizerFen","pesticideFen","otherInputsFen",
        "laborFen","rentFen","otherFen","yieldKg","outputFen");
    private static final Pattern UNSAFE=Pattern.compile("[\\p{Cc}\\p{Cf}]|(?i)xq1-");
    private static final String VALUES="""
        r.actual_area_mu AS "actualAreaMu",r.seed_fen AS "seedFen",r.fertilizer_fen AS "fertilizerFen",
        r.pesticide_fen AS "pesticideFen",r.other_inputs_fen AS "otherInputsFen",r.labor_fen AS "laborFen",
        r.rent_fen AS "rentFen",r.other_fen AS "otherFen",r.total_fen AS "totalFen",
        r.yield_kg AS "yieldKg",r.output_fen AS "outputFen"
        """;
    // Keep the submission reference for each revision even after an approval or return.
    private static final String REPORT_COLUMNS="""
        r.id,r.revision,e.action AS status,e.review_note AS "reviewNote",
        (e.evidence<>'') AS assisted,e.evidence,
        """+SELF_ENTERED+" AS \"selfEntered\","+VALUES;
    private static final String PARTICIPANT_COLUMNS="""
        p.id,s.name AS "subjectName",p.crop,p.town,p.area_mu AS "areaMu",p.survey_year AS year,
        p.status,p.reference,p.sample_code AS "sampleCode",p.version,
        %s,
        (SELECT row_to_json(details)::text FROM (SELECT
        """.formatted(ASSIST)+REPORT_COLUMNS+" ) details) AS report";
    private static final String EVENT="""
        JOIN LATERAL (
            SELECT action,review_note,
              coalesce((SELECT ev.reference FROM xq_cost_events ev
                WHERE (ev.center_id,ev.participant_id,ev.report_id)=(r.center_id,r.participant_id,r.id)
                AND ev.actor_id=r.actor_id AND ev.action='submitted' ORDER BY ev.version LIMIT 1),'') AS evidence
            FROM xq_cost_events
            WHERE center_id=r.center_id AND participant_id=r.participant_id AND report_id=r.id
            ORDER BY version DESC LIMIT 1
        ) e ON true
        """;
    private static final String LATEST="""
        LEFT JOIN LATERAL (
            SELECT * FROM xq_cost_reports
            WHERE center_id=p.center_id AND participant_id=p.id
            ORDER BY revision DESC LIMIT 1
        ) r ON true
        LEFT
        """+EVENT;
    private static final String PARTICIPANTS="""
        FROM xq_cost_participants p JOIN xq_subjects s ON (s.center_id,s.id)=(p.center_id,p.subject_id)
        """+LATEST+VIEWER+" WHERE p.center_id=?";
    private final JdbcTemplate db;
    private final WriteService writes;
    private final PageQuery pages;
    public CostSurveyController(JdbcTemplate db,WriteService writes,PageQuery pages){
        this.db=db;this.writes=writes;this.pages=pages;
    }
    private static boolean admin(Actor a){return a.role().equals("center_admin")&&a.admin();}
    private static Actor reader(HttpServletRequest request){
        Actor a=AccessFilter.actor(request);
        if(!admin(a)&&!FieldVisitRules.ownerRole(a))throw ApiError.forbidden();
        return a;
    }
    private static String text(Map<String,Object> b,String key,int length,boolean required){
        String v=required?ApiSupport.text(b,key,length):ApiSupport.optional(b,key,length);
        if(UNSAFE.matcher(v).find())throw ApiError.invalid(key+"不能含有特殊控制符或卡片标识");
        return v;
    }
    private static String crop(String raw){
        String v=raw.strip();
        if(!v.matches("[\\p{IsHan}a-zA-Z0-9（）()·._ -]{1,40}") || v.matches(".*[0-9]{7,}.*"))
            throw ApiError.invalid("请只填写作物或品种名称");
        return v;
    }
    private static int year(Object raw){
        int max=Year.now(ZoneId.of("Asia/Shanghai")).getValue()+1;
        if(!(raw instanceof Integer n)||n<2000||n>max)throw ApiError.invalid("调查年度超出可选范围");
        return n;
    }
    private static long fen(Map<String,Object> b,String key){
        Object v=b.get(key);
        if(!(v instanceof Long || v instanceof Integer) || ((Number)v).longValue()<0 || ((Number)v).longValue()>1_000_000_000_000L)
            throw ApiError.invalid(key+"须填写非负整数分");
        return ((Number)v).longValue();
    }
    private static String filters(HttpServletRequest request,boolean required,List<Object> args){
        String year=request.getParameter("year"),crop=request.getParameter("crop"),result="";
        if(required && (year==null||crop==null)) throw ApiError.invalid("请指定调查年度和品种");
        if(year!=null){
            if(!year.matches("[0-9]{4}"))throw ApiError.invalid("调查年度格式不正确");
            args.add(year(Integer.valueOf(year)));result+=" AND p.survey_year=?";
        }
        if(crop!=null){args.add(crop(crop));result+=" AND lower(p.crop)=lower(?)";}
        return result;
    }
    private Map<String,Object> expand(Map<String,Object> row){
        if(row.get("report") instanceof String json){
            @SuppressWarnings("unchecked") var report=(Map<String,Object>)writes.deserialize(json);
            row.put("report",report.get("id")==null?null:report);
        }
        return row;
    }
    private Map<String,Object> participant(Actor a,String id){
        return expand(db.queryForMap("SELECT "+PARTICIPANT_COLUMNS+" "+PARTICIPANTS+" AND p.id=?",a.personId(),a.centerId(),id));
    }
    private Map<String,Object> lock(Actor a,String id,HttpServletRequest request){
        int version=WriteService.version(request);
        var rows=db.queryForList("""
            SELECT p.subject_id,p.version,p.status,p.reference,p.sample_code,%s
            FROM xq_cost_participants p WHERE p.center_id=? AND p.id=? FOR UPDATE
            """.formatted(ASSIST),a.centerId(),id);
        if(rows.isEmpty())throw ApiError.missing();
        var row=rows.getFirst();
        if(!admin(a) && !a.subjectId().equals(row.get("subject_id")))throw ApiError.missing();
        if(admin(a) && (a.subjectId().equals(row.get("subject_id")) || Boolean.TRUE.equals(db.queryForObject("""
            SELECT EXISTS(SELECT 1 FROM xq_identities i JOIN xq_accounts ac ON ac.id=i.account_id
            WHERE i.center_id=? AND i.subject_id=? AND ac.person_id=? AND i.role_id IN ('farmer','cooperative'))
            """,Boolean.class,a.centerId(),row.get("subject_id"),a.personId())))) throw ApiError.forbidden();
        if(!Objects.equals(version,row.get("version")))throw ApiError.conflict("调查资料已更新，请刷新核对");
        if("withdrawn".equals(row.get("status")))throw ApiError.conflict("该主体已撤回");
        return row;
    }
    private void event(Actor a,String id,int version,String action,String reportId,String reference,String code,String note){
        db.update("""
            INSERT INTO xq_cost_events(center_id,participant_id,version,actor_id,action,report_id,reference,sample_code,review_note)
            VALUES(?,?,?,?,?,?,?,?,?)
            """,a.centerId(),id,version,a.identityId(),action,reportId,reference,code,note);
    }
    private Map<String,Object> reportEvent(Actor a,String id,String action,String reportId,String evidence,String note){
        int version=db.queryForObject("""
            UPDATE xq_cost_participants SET version=version+1 WHERE center_id=? AND id=? RETURNING version
            """,Integer.class,a.centerId(),id);
        event(a,id,version,action,reportId,evidence,"",note);
        return participant(a,id);
    }
    private Map<String,Object> latest(Actor a,String id){
        var rows=db.queryForList("SELECT r.id,r.revision,e.action,"+SELF_ENTERED+
            " AS self_entered FROM xq_cost_participants p "+LATEST+VIEWER+
            " WHERE p.center_id=? AND p.id=? AND r.id IS NOT NULL",a.personId(),a.centerId(),id);
        return rows.isEmpty()?null:rows.getFirst();
    }

    @GetMapping("/participants")
    public Object participants(HttpServletRequest request){
        Actor a=reader(request);
        List<Object> args=new ArrayList<>(List.of(a.personId(),a.centerId()));
        String where=PARTICIPANTS;
        if(!admin(a)){where+=" AND p.subject_id=?";args.add(a.subjectId());}
        where+=filters(request,false,args);
        var page=pages.fetch(request,PARTICIPANT_COLUMNS,where,"p.created_at DESC,p.id",args.toArray());
        for(Object raw:(List<?>)page.get("items")){
            @SuppressWarnings("unchecked") var row=(Map<String,Object>)raw;
            expand(row);
        }
        return ApiSupport.envelope(page,request);
    }
    @PostMapping("/participants")
    public Object register(@RequestBody Map<String,Object> b,HttpServletRequest request){
        Actor a=reader(request);
        if(!FieldVisitRules.ownerRole(a))throw ApiError.forbidden();
        var registrationFields=new HashSet<>(b.keySet());
        if(registrationFields.remove("assist") && !(b.get("assist") instanceof Boolean))
            throw ApiError.invalid("请明确选择是否授权中心代录");
        if(!REGISTRATION.equals(registrationFields))throw ApiError.invalid("请填写品种、乡镇、面积和年度");
        boolean assist=Boolean.TRUE.equals(b.get("assist"));
        String crop=crop(text(b,"crop",40,true)),town=text(b,"town",60,true);
        int year=year(b.get("year"));
        var area=PlotFenceGeometry.decimal(b.get("areaMu"),"登记面积","0.001","1000000000",3);
        return ApiSupport.envelope(writes.write(request,b,"cost.survey.register",()->{
            String id=ApiSupport.id();
            int count=db.update("""
                INSERT INTO xq_cost_participants(id,center_id,subject_id,actor_id,crop,town,area_mu,survey_year)
                VALUES(?,?,?,?,?,?,?,?) ON CONFLICT DO NOTHING
                """,id,a.centerId(),a.subjectId(),a.identityId(),crop,town,area,year);
            if(count!=1)throw ApiError.conflict("本主体已登记该年度和品种");
            event(a,id,1,"candidate",null,assist?ASSIST_CONSENT:"","","");
            return participant(a,id);
        }),request);
    }
    @PostMapping("/participants/{id}/status")
    public Object status(@PathVariable String id,@RequestBody Map<String,Object> b,HttpServletRequest request){
        Actor a=reader(request);
        if(!Set.of("status","reference","sampleCode").containsAll(b.keySet()))throw ApiError.invalid("登记状态字段不正确");
        String next=text(b,"status",20,true);
        boolean withdraw=next.equals("withdrawn"),confirm=next.equals("confirmed");
        if(!withdraw&&!confirm&&!next.equals("recommended"))throw ApiError.invalid("登记状态不受支持");
        if(withdraw?!FieldVisitRules.ownerRole(a):!admin(a))throw ApiError.forbidden();
        String reference=text(b,"reference",120,confirm),code=text(b,"sampleCode",48,confirm);
        if(confirm&&!code.matches("[A-Za-z0-9._-]{1,48}"))throw ApiError.invalid("请填写正式调查编码");
        if(!confirm&&!code.isEmpty())throw ApiError.invalid("仅确认时允许登记调查编码");
        return ApiSupport.envelope(writes.write(request,b,"cost.survey."+next,()->{
            var row=lock(a,id,request);
            if(!withdraw && !(confirm?"recommended":"candidate").equals(row.get("status")))
                throw ApiError.conflict("须先登记，再推荐，取得主管部门依据后确认");
            String ref=withdraw?(String)row.get("reference"):reference;
            String sample=withdraw?(String)row.get("sample_code"):code;
            int version=db.queryForObject("""
                UPDATE xq_cost_participants SET status=?,reference=?,sample_code=?,version=version+1
                WHERE center_id=? AND id=? RETURNING version
                """,Integer.class,next,ref,sample,a.centerId(),id);
            event(a,id,version,next,null,ref,sample,"");
            return participant(a,id);
        }),request);
    }
    @GetMapping("/participants/{id}/reports")
    public Object reports(@PathVariable String id,HttpServletRequest request){
        Actor a=reader(request);
        String scope=" FROM xq_cost_reports r "+EVENT+VIEWER+"""
            JOIN xq_cost_participants p ON (p.center_id,p.id)=(r.center_id,r.participant_id)
            WHERE r.center_id=? AND r.participant_id=?
            """;
        var args=new ArrayList<Object>(List.of(a.personId(),a.centerId(),id));
        if(!admin(a)){scope+=" AND p.subject_id=?";args.add(a.subjectId());}
        return ApiSupport.envelope(pages.fetch(request,REPORT_COLUMNS,scope,"r.revision DESC",args.toArray()),request);
    }
    @PostMapping("/participants/{id}/reports")
    public Object submit(@PathVariable String id,@RequestBody Map<String,Object> b,HttpServletRequest request){
        Actor a=reader(request);
        if(!FieldVisitRules.ownerRole(a))throw ApiError.forbidden();
        return submitVersion(a,id,b,request,false);
    }
    @PostMapping("/participants/{id}/assisted-reports")
    public Object assisted(@PathVariable String id,@RequestBody Map<String,Object> b,HttpServletRequest request){
        Actor a=reader(request);
        if(!admin(a))throw ApiError.forbidden();
        return submitVersion(a,id,b,request,true);
    }
    private static String evidence(Object value){
        if(!(value instanceof String s) || !s.matches("[A-Za-z0-9._-]{4,48}") || !s.matches(".*[A-Za-z0-9].*")
                || s.matches(".*[0-9]{7,}.*") || s.matches("(?i).*xqq?1-.*")
                || s.replaceAll("[._-]","").matches(".*1[3-9][0-9]{9}.*"))
            throw ApiError.invalid("请提供4至48位年度台账核对凭据编号，仅用英数字和 ._-，不含个人信息或卡片标识");
        return s;
    }
    private Object submitVersion(Actor a,String id,Map<String,Object> b,HttpServletRequest request,boolean assisted){
        var fields=new HashSet<>(b.keySet());
        if(assisted)fields.remove("evidence");
        if(!REPORT.equals(fields))throw ApiError.invalid("请完整填写本年度品种的实际投入、用工、地租、其他费用及产量产值");
        String evidence=assisted?evidence(b.get("evidence")):"";
        var area=PlotFenceGeometry.decimal(b.get("actualAreaMu"),"实际面积","0.001","1000000000",3);
        var kg=PlotFenceGeometry.decimal(b.get("yieldKg"),"实际产量","0","1000000000000",3);
        return ApiSupport.envelope(writes.write(request,b,assisted?"cost.survey.assist":"cost.survey.submit",()->{
            var current=lock(a,id,request);
            if(assisted&&!Boolean.TRUE.equals(current.get("assist")))throw ApiError.forbidden();
            if(!"confirmed".equals(current.get("status")))throw ApiError.conflict("确认调查资格后才能填报");
            var old=latest(a,id);
            if(old!=null && !"returned".equals(old.get("action")))throw ApiError.conflict("仅退回后允许提交修订版本");
            int revision=old==null?1:(Integer)old.get("revision")+1;
            String reportId=ApiSupport.id();
            db.update("""
                INSERT INTO xq_cost_reports(id,center_id,participant_id,actor_id,revision,actual_area_mu,seed_fen,
                    fertilizer_fen,pesticide_fen,other_inputs_fen,labor_fen,rent_fen,other_fen,yield_kg,output_fen)
                VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
                """,reportId,a.centerId(),id,a.identityId(),revision,area,fen(b,"seedFen"),fen(b,"fertilizerFen"),
                fen(b,"pesticideFen"),fen(b,"otherInputsFen"),fen(b,"laborFen"),fen(b,"rentFen"),fen(b,"otherFen"),kg,fen(b,"outputFen"));
            return reportEvent(a,id,"submitted",reportId,evidence,"");
        }),request);
    }
    @PostMapping("/participants/{id}/reports/{reportId}/review")
    public Object review(@PathVariable String id,@PathVariable String reportId,@RequestBody Map<String,Object> b,HttpServletRequest request){
        Actor a=reader(request);
        if(!admin(a))throw ApiError.forbidden();
        if(!Set.of("status","reviewNote").containsAll(b.keySet()))throw ApiError.invalid("审核字段不正确");
        String next=text(b,"status",20,true);
        if(!Set.of("approved","returned").contains(next))throw ApiError.invalid("请通过或退回");
        String note=text(b,"reviewNote",200,next.equals("returned"));
        return ApiSupport.envelope(writes.write(request,b,"cost.survey."+next,()->{
            var row=lock(a,id,request);
            var last=latest(a,id);
            if(!"confirmed".equals(row.get("status")) || last==null || !reportId.equals(last.get("id")))
                throw ApiError.conflict("只可审核已确认主体的最新填报");
            if(Boolean.TRUE.equals(last.get("self_entered")))throw ApiError.forbidden();
            if(!"submitted".equals(last.get("action")) && !(next.equals("returned")&&"approved".equals(last.get("action"))))
                throw ApiError.conflict("当前填报不能重复审核");
            return reportEvent(a,id,next,reportId,"",note);
        }),request);
    }
    @GetMapping("/export")
    public Object draft(HttpServletRequest request){
        Actor a=reader(request);
        if(!admin(a))throw ApiError.forbidden();
        List<Object> args=new ArrayList<>(List.of(a.centerId()));
        String where=" FROM xq_cost_participants p "+LATEST+
            " WHERE p.center_id=? AND p.status='confirmed' AND e.action='approved'"+filters(request,true,args);
        // Explicit allowlist for the internal draft. Never include identity, authority reference or free-text notes.
        var page=pages.fetch(request,"p.sample_code AS \"sampleCode\",p.survey_year AS year,p.crop,"+VALUES,
            where,"p.sample_code,p.id",args.toArray());
        return ApiSupport.envelope(page,request);
    }
}
