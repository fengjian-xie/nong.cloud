package cn.fuan.platform;

import cn.fuan.platform.AuthService.Actor;
import jakarta.servlet.http.HttpServletRequest;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import static cn.fuan.platform.CountyAccess.*;

/** Tenant-scoped named partner inbox and a read-only ledger history. No disbursements, scoring or payment calls. */
@RestController
@RequestMapping("/api/v1/county-services")
public class FinanceDeskController {
    private final JdbcTemplate db;
    private final WriteService writes;
    private final PageQuery pages;
    public FinanceDeskController(JdbcTemplate db,WriteService writes,PageQuery pages){
        this.db=db;this.writes=writes;this.pages=pages;
    }
    private static final String ACTIVE="""
        FROM xq_finance_partners p JOIN xq_identities i ON (i.center_id,i.id)=(p.center_id,p.identity_id)
        JOIN xq_accounts a ON a.id=i.account_id
        WHERE p.center_id=? AND p.enabled AND p.starts_at<=CURRENT_TIMESTAMP AND p.ends_at>CURRENT_TIMESTAMP
          AND i.status='approved' AND a.status='active'
          AND i.role_id IN ('farmer','cooperative','buyer','supplier','machine','team','protection','warehouse','processor')
        """;
    private static final String COLUMNS="""
        f.id,p.id AS "partnerId",p.name AS "partnerName",f.subject_name AS "subjectName",f.title,f.detail,
        f.amount_fen AS "amountFen",f.created_at AS "createdAt",e.status,e.version,e.note
        """;
    private static final String INBOX="""
        FROM xq_finance_requests f JOIN xq_finance_partners p ON (p.center_id,p.id)=(f.center_id,f.partner_id)
        JOIN LATERAL(SELECT * FROM xq_finance_events x WHERE x.center_id=f.center_id AND x.request_id=f.id
        ORDER BY version DESC LIMIT 1) e ON true WHERE f.center_id=?
        """;
    private static long amount(Map<String,Object>b){
        Object v=b.get("amountFen");
        if(!(v instanceof Integer || v instanceof Long)||((Number)v).longValue()<1||((Number)v).longValue()>100000000000L)
            throw ApiError.invalid("金额须为有效的正整数分");
        return ((Number)v).longValue();
    }
    private String recipient(Actor a){
        var ids=db.queryForList("SELECT p.id "+ACTIVE+" AND p.identity_id=?",String.class,a.centerId(),a.identityId());
        if(!ids.isEmpty())return ids.getFirst();
        if(Boolean.TRUE.equals(db.queryForObject("SELECT EXISTS(SELECT 1 FROM xq_finance_partners WHERE center_id=? AND identity_id=?)",
            Boolean.class,a.centerId(),a.identityId())))throw ApiError.forbidden();
        return null;
    }
    @GetMapping("/partners")
    public Object partners(HttpServletRequest r){
        Actor a=reader(r);query(r);
        return ApiSupport.envelope(Map.of("partner",recipient(a)!=null,"items",
            db.queryForList("SELECT p.id,p.name "+ACTIVE+" AND i.subject_id<>? AND a.person_id<>? ORDER BY p.name,p.id",
            a.centerId(),a.subjectId(),a.personId())),r);
    }
    @GetMapping("/finance")
    public Object inbox(HttpServletRequest r){
        Actor a=reader(r);query(r,"page","size");
        String id=recipient(a),scope="";
        var args=new ArrayList<Object>();args.add(a.centerId());
        if(id!=null){
            scope=" AND p.id=? AND e.status<>'cancelled' AND p.enabled AND p.ends_at>CURRENT_TIMESTAMP";
            args.add(id);
        }else if(!center(a)){scope=" AND f.subject_id=?";args.add(a.subjectId());}
        return ApiSupport.envelope(pages.fetch(r,COLUMNS,INBOX+scope,"f.created_at DESC,f.id",args.toArray()),r);
    }
    @PostMapping("/finance")
    public Object submit(HttpServletRequest r,@RequestBody Map<String,Object>b){
        Actor a=reader(r);query(r);
        if(center(a)||recipient(a)!=null)throw ApiError.forbidden();
        fields(b,"partnerId","title","detail","amountFen","consent");
        if(!Boolean.TRUE.equals(b.get("consent")))throw ApiError.invalid("须单独同意向所选机构提供本次申请资料");
        if(!(b.get("partnerId") instanceof String pid)||pid.isBlank()||pid.length()>64)throw ApiError.invalid("请指定一家合作机构");
        var title=text(b,"title",2,60);var detail=text(b,"detail",2,300);long fen=amount(b);
        return ApiSupport.envelope(writes.write(r,b,"finance.introduction",()->{
            var allowed=db.queryForList("SELECT p.id "+ACTIVE+" AND p.id=? AND i.subject_id<>? AND a.person_id<>?",
                 a.centerId(),pid,a.subjectId(),a.personId());
            if(allowed.isEmpty())throw ApiError.conflict("该机构当前未开通对接，请刷新合作机构名录");
            String id=ApiSupport.id();
            db.update("""
                INSERT INTO xq_finance_requests(id,center_id,actor_id,subject_id,subject_name,partner_id,title,detail,amount_fen,consent,consent_scope)
                SELECT ?,?,?,s.id,s.name,?,?,?,?,true,'named-partner-introduction-v1' FROM xq_subjects s WHERE s.center_id=? AND s.id=?
                """,id,a.centerId(),a.identityId(),pid,title,detail,fen,a.centerId(),a.subjectId());
            return event(a,id,1,"submitted","");
        }),r);
    }
    private Map<String,Object> event(Actor a,String id,int version,String status,String note){
        db.update("INSERT INTO xq_finance_events(center_id,request_id,actor_id,version,status,note) VALUES(?,?,?,?,?,?)",
            a.centerId(),id,a.identityId(),version,status,note);
        return db.queryForMap("SELECT "+COLUMNS+INBOX+" AND f.id=?",a.centerId(),id);
    }
    private void lockIntroduction(Actor a,String id){
        if(db.queryForList("SELECT id FROM xq_finance_requests WHERE center_id=? AND id=? FOR UPDATE",a.centerId(),id).isEmpty())
            throw ApiError.missing();
    }
    @PostMapping("/finance/{id}/actions")
    public Object reply(HttpServletRequest r,@PathVariable String id,@RequestBody Map<String,Object>b){
        Actor a=reader(r);query(r);fields(b,"action","note");
        String pid=recipient(a),action=choice(b,"action","accept","complete","reject","cancel");
        if(center(a)||(pid==null)!=action.equals("cancel"))throw ApiError.forbidden();
        String note=text(b,"note",Set.of("reject","complete").contains(action)?1:0,200);
        if(pid!=null&&db.queryForList("SELECT f.id "+INBOX+" AND f.id=? AND p.id=? AND e.status<>'cancelled'",a.centerId(),id,pid).isEmpty())
            throw ApiError.missing();
        return ApiSupport.envelope(writes.write(r,b,"finance."+action,()->{
            lockIntroduction(a,id);
            var row=db.queryForMap("SELECT f.subject_id,f.partner_id,e.status,e.version "+INBOX+" AND f.id=?",a.centerId(),id);
            if(pid==null?!a.subjectId().equals(row.get("subject_id")):
                (!pid.equals(row.get("partner_id"))||!pid.equals(recipient(a))))throw ApiError.missing();
            checkVersion(r,row.get("version"));
            String old=(String)row.get("status");
            if(!Set.of("submitted","accepted").contains(old)||action.equals("accept")&&!old.equals("submitted")||
                action.equals("complete")&&!old.equals("accepted"))throw ApiError.conflict("对接状态已变化，请刷新");
            String next=switch(action){case "accept"->"accepted";case "complete"->"completed";case "reject"->"rejected";default->"cancelled";};
            return event(a,id,1+(int)row.get("version"),next,note);
        }),r);
    }
    private static Actor bookkeeper(HttpServletRequest r){
        var a=manager(r);a.require("finance.manage");return a;
    }
    private static final String MONEY="""
        m.id,m.direction,m.category,m.counterparty,m.reference,m.memo,m.amount_fen AS "amountFen",m.request_id AS "requestId",
        m.business_date AS "businessDate",e.version,e.actual AS "recordedFen",
        CASE WHEN e.voided THEN 'void' WHEN NOT e.confirmed THEN 'forecast' WHEN e.actual=m.amount_fen THEN 'settled'
            WHEN e.actual>0 THEN 'partial' ELSE 'confirmed' END AS status
        """;
    private static final String BOOK="""
        FROM xq_money_entries m JOIN LATERAL (
            SELECT max(x.version) AS version,sum(x.amount_fen)::bigint AS actual,bool_or(x.action='void') AS voided,
            bool_or(x.action='confirm') AS confirmed
            FROM xq_money_events x WHERE x.center_id=m.center_id AND x.entry_id=m.id
        ) e ON true WHERE m.center_id=?
        """;
    // Historical entries and their evidence remain available. There is no manual posting endpoint.
    @GetMapping("/ledger")
    @Transactional(readOnly=true,isolation=Isolation.REPEATABLE_READ)
    public Object ledger(HttpServletRequest r){
        Actor a=bookkeeper(r);query(r,"page","size","year");
        String year=r.getParameter("year");
        if(year==null||!year.matches("20[0-9]{2}"))throw ApiError.invalid("请指定台账年度");
        int selected=Integer.parseInt(year);
        var page=new LinkedHashMap<>(pages.fetch(r,MONEY,BOOK+" AND EXTRACT(YEAR FROM m.business_date)=?",
            "m.business_date DESC,m.created_at DESC,m.id",a.centerId(),selected));
        // A completed introduction is an operational count only, independent of every ledger amount.
        Long completed=db.queryForObject("""
            SELECT count(DISTINCT request_id) FROM xq_finance_events
            WHERE center_id=? AND status='completed'
              AND posted_at>=make_timestamptz(?,1,1,0,0,0,'Asia/Shanghai')
              AND posted_at<make_timestamptz(?,1,1,0,0,0,'Asia/Shanghai')
            """,Long.class,a.centerId(),selected,selected+1);
        page.put("completedIntroductions",completed);
        return ApiSupport.envelope(page,r);
    }
    @GetMapping("/ledger/{id}/events")
    public Object history(HttpServletRequest r,@PathVariable String id){
        var a=bookkeeper(r);query(r,"page","size");
        return ApiSupport.envelope(pages.fetch(r,
            "version,action,amount_fen AS \"amountFen\",reference,event_date AS \"eventDate\",reversed_version AS \"reversedVersion\",created_at AS \"createdAt\"",
            "FROM xq_money_events WHERE center_id=? AND entry_id=?","version DESC",a.centerId(),id),r);
    }
}
