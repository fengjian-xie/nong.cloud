package cn.fuan.platform;

import cn.fuan.platform.AuthService.Actor;
import jakarta.servlet.http.HttpServletRequest;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.*;
import static cn.fuan.platform.CountyAccess.*;

@RestController
@RequestMapping("/api/v1/county-services/tickets")
public class CountyRepairController {
    private final JdbcTemplate db;
    private final WriteService writes;
    private final PageQuery pages;
    public CountyRepairController(JdbcTemplate db,WriteService writes,PageQuery pages){
        this.db=db;this.writes=writes;this.pages=pages;
    }
    private static final String COLUMNS="""
        t.id,'repair' AS kind,t.title,t.detail,NULL::bigint AS "amountFen",s.name AS "subjectName",
        e.status,e.version,e.note,t.created_at AS "createdAt"
        """;
    private static final String SCOPE="""
        FROM xq_county_repairs t JOIN xq_subjects s ON (s.center_id,s.id)=(t.center_id,t.subject_id)
        JOIN LATERAL (
            SELECT status,version,note FROM xq_county_repair_events
            WHERE center_id=t.center_id AND repair_id=t.id ORDER BY version DESC LIMIT 1
        ) e ON true WHERE t.center_id=?
        """;
    private Map<String,Object> row(Actor a,String id){
        return db.queryForMap("SELECT "+COLUMNS+" "+SCOPE+" AND t.id=?",a.centerId(),id);
    }
    private void event(Actor a,String id,int version,String status,String note){
        db.update("""
            INSERT INTO xq_county_repair_events(center_id,repair_id,actor_id,version,status,note)
            VALUES(?,?,?,?,?,?)
            """,a.centerId(),id,a.identityId(),version,status,note);
    }
    @GetMapping
    public Object list(HttpServletRequest r){
        var a=reader(r);query(r,"kind","page","size");
        if(!"repair".equals(r.getParameter("kind")))throw ApiError.invalid("请指定设备维修类型");
        String where=SCOPE+(center(a)?"":" AND t.subject_id=?");
        Object[] args=center(a)?new Object[]{a.centerId()}:new Object[]{a.centerId(),a.subjectId()};
        return ApiSupport.envelope(pages.fetch(r,COLUMNS,where,"t.created_at DESC,t.id",args),r);
    }
    @PostMapping
    public Object create(@RequestBody Map<String,Object> b,HttpServletRequest r){
        var a=reader(r);
        if(center(a))throw ApiError.forbidden();
        fields(b,"kind","title","detail","amountFen");
        choice(b,"kind","repair");
        if(b.get("amountFen")!=null)throw ApiError.invalid("设备报修不接收金额");
        String title=choice(b,"title","喷雾器","定位器","灌溉设备","农机","植保无人机","冷链设备","其他设备");
        String detail=text(b,"detail",2,300);
        return ApiSupport.envelope(writes.write(r,b,"county.repair.create",()->{
            String id=ApiSupport.id();
            db.update("""
                INSERT INTO xq_county_repairs(id,center_id,actor_id,subject_id,title,detail)
                VALUES(?,?,?,?,?,?)
                """,id,a.centerId(),a.identityId(),a.subjectId(),title,detail);
            event(a,id,1,"submitted","");
            return row(a,id);
        }),r);
    }
    @PostMapping("/{id}/actions")
    public Object action(@PathVariable String id,@RequestBody Map<String,Object> b,HttpServletRequest r){
        var a=reader(r);fields(b,"action","note");
        String action=choice(b,"action","cancel","accept","complete","reject");
        if(action.equals("cancel")==center(a))throw ApiError.forbidden();
        String note=text(b,"note",action.equals("complete")||action.equals("reject")?1:0,200);
        return ApiSupport.envelope(writes.write(r,b,"county.repair."+action,()->{
            var rows=db.queryForList("""
                SELECT t.subject_id,ac.person_id FROM xq_county_repairs t JOIN xq_identities i
                ON (i.center_id,i.id)=(t.center_id,t.actor_id) JOIN xq_accounts ac ON ac.id=i.account_id
                WHERE t.center_id=? AND t.id=? FOR UPDATE OF t
                """,a.centerId(),id);
            if(rows.isEmpty())throw ApiError.missing();
            var owner=rows.getFirst();
            boolean mine=a.subjectId().equals(owner.get("subject_id"));
            if(!center(a)&&!mine)throw ApiError.missing();
            if(center(a)&&(mine||a.personId().equals(owner.get("person_id"))))throw ApiError.forbidden();
            var current=row(a,id);checkVersion(r,current.get("version"));
            String status=(String)current.get("status");
            if(!Set.of("submitted","accepted").contains(status))throw ApiError.conflict("此报修单已结束");
            String next=switch(action){
                case "accept" -> {
                    if(!status.equals("submitted"))throw ApiError.conflict("已受理");
                    yield "accepted";
                }
                case "complete" -> {
                    if(!status.equals("accepted"))throw ApiError.conflict("请先受理再登记维修完成");
                    yield "completed";
                }
                case "reject" -> "rejected";
                default -> "cancelled";
            };
            event(a,id,(Integer)current.get("version")+1,next,note);
            return row(a,id);
        }),r);
    }
}
