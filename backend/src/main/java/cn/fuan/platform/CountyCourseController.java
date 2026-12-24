package cn.fuan.platform;

import cn.fuan.platform.AuthService.Actor;
import jakarta.servlet.http.HttpServletRequest;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.*;
import static cn.fuan.platform.CountyAccess.*;

@RestController
@RequestMapping("/api/v1/county-services/courses")
public class CountyCourseController {
    private final JdbcTemplate db;
    private final WriteService writes;
    private final PageQuery pages;
    public CountyCourseController(JdbcTemplate db,WriteService writes,PageQuery pages){
        this.db=db;this.writes=writes;this.pages=pages;
    }
    private static final String REGISTRATIONS="""
        SELECT DISTINCT ON (subject_id) subject_id,registration_id,action,actor_id
        FROM xq_county_course_events
        WHERE center_id=c.center_id AND course_id=c.id AND subject_id IS NOT NULL
        ORDER BY subject_id,version DESC
        """;
    private static final String COLUMNS="""
        c.id,c.title,c.location,c.starts_at AS "startsAt",c.capacity,state.version,state.status,
        reg.enrolled,reg.attended,reg.mine
        """;
    private static final String SCOPE="""
        FROM xq_county_courses c JOIN LATERAL (
            SELECT version,CASE WHEN action='closed' THEN 'closed' ELSE 'open' END AS status
            FROM xq_county_course_events WHERE center_id=c.center_id AND course_id=c.id ORDER BY version DESC LIMIT 1
        ) state ON true JOIN LATERAL (
            SELECT count(*) AS enrolled,count(*) FILTER(WHERE action='attended') AS attended,
                   max(action) FILTER(WHERE subject_id=?) AS mine FROM (
        """+REGISTRATIONS+"""
            ) latest WHERE action IN ('enrolled','attended')
        ) reg ON true WHERE c.center_id=?
        """;
    private static final String ROSTER=" FROM xq_county_courses c JOIN LATERAL ("+REGISTRATIONS+"""
        ) r ON r.action IN ('enrolled','attended')
        JOIN xq_subjects s ON (s.center_id,s.id)=(c.center_id,r.subject_id)
        WHERE c.center_id=? AND c.id=?
        """;
    private static String viewer(Actor a){return center(a)?null:a.subjectId();}
    private Map<String,Object> row(Actor a,String id){
        return db.queryForMap("SELECT "+COLUMNS+" "+SCOPE+" AND c.id=?",viewer(a),a.centerId(),id);
    }
    private void event(Actor a,String id,int version,String action,String subject,String registration){
        db.update("""
            INSERT INTO xq_county_course_events(center_id,course_id,version,actor_id,action,subject_id,registration_id)
            VALUES(?,?,?,?,?,?,?)
            """,a.centerId(),id,version,a.identityId(),action,subject,registration);
    }
    @GetMapping
    public Object list(HttpServletRequest r){
        var a=reader(r);query(r,"page","size");
        return ApiSupport.envelope(pages.fetch(r,COLUMNS,SCOPE,"c.starts_at DESC,c.id",viewer(a),a.centerId()),r);
    }
    @GetMapping("/{id}/roster")
    public Object roster(@PathVariable String id,HttpServletRequest r){
        var a=manager(r);query(r,"page","size");
        if(db.queryForList("SELECT 1 FROM xq_county_courses WHERE center_id=? AND id=?",a.centerId(),id).isEmpty())throw ApiError.missing();
        return ApiSupport.envelope(pages.fetch(r,"r.registration_id AS id,s.name AS \"subjectName\",r.action AS status",
            ROSTER,"s.name,r.registration_id",a.centerId(),id),r);
    }
    @PostMapping
    public Object create(@RequestBody Map<String,Object> b,HttpServletRequest r){
        var a=manager(r);fields(b,"title","location","startsAt","capacity");
        String title=text(b,"title",2,60),location=text(b,"location",2,60);
        Instant time=ApiSupport.instant(b,"startsAt");
        if(!(b.get("capacity") instanceof Integer cap)||cap<1||cap>1000)throw ApiError.invalid("课程容量须为1至1000的整数");
        return ApiSupport.envelope(writes.write(r,b,"county.course.create",()->{
            if(!time.isAfter(Instant.now())||!time.isBefore(Instant.parse("+10000-01-01T00:00:00Z")))
                throw ApiError.invalid("请选择未来的开课时间");
            String id=ApiSupport.id();
            db.update("INSERT INTO xq_county_courses(id,center_id,actor_id,title,location,starts_at,capacity) VALUES(?,?,?,?,?,?,?)",
                id,a.centerId(),a.identityId(),title,location,Timestamp.from(time),cap);
            event(a,id,1,"open",null,null);
            return row(a,id);
        }),r);
    }
    @PostMapping("/{id}/actions")
    public Object action(@PathVariable String id,@RequestBody Map<String,Object> b,HttpServletRequest r){
        var a=reader(r);
        String action=choice(b,"action","join","leave","attend","close");
        boolean attend=action.equals("attend"),manage=attend||action.equals("close");
        if(manage!=center(a))throw ApiError.forbidden();
        if(attend)fields(b,"action","registrationId");else fields(b,"action");
        String registration=attend?ApiSupport.text(b,"registrationId",64):null;
        return ApiSupport.envelope(writes.write(r,b,"county.course."+action,()->{
            // Lock before reading registration state and capacity so different applicants cannot fill one seat twice.
            if(db.queryForList("SELECT 1 FROM xq_county_courses WHERE center_id=? AND id=? FOR UPDATE",a.centerId(),id).isEmpty())
                throw ApiError.missing();
            var current=row(a,id);
            checkVersion(r,current.get("version"));
            if(!current.get("status").equals("open"))throw ApiError.conflict("培训已结课");
            boolean started=!((Timestamp)current.get("startsAt")).toInstant().isAfter(Instant.now());
            if(manage!=started)throw ApiError.conflict(started?"开课后不能报名或取消报名":"尚未开课");
            int version=(Integer)current.get("version")+1;
            switch(action){
                case "join" -> {
                    if(current.get("mine")!=null)throw ApiError.conflict("本主体已报名");
                    if(((Number)current.get("enrolled")).intValue()>=(Integer)current.get("capacity"))throw ApiError.conflict("培训名额已满");
                    event(a,id,version,"enrolled",a.subjectId(),ApiSupport.id());
                }
                case "leave" -> {
                    if(!"enrolled".equals(current.get("mine")))throw ApiError.conflict("尚未报名");
                    String reg=db.queryForObject("SELECT r.registration_id "+ROSTER+" AND r.subject_id=?",String.class,a.centerId(),id,a.subjectId());
                    event(a,id,version,"left",a.subjectId(),reg);
                }
                case "attend" -> {
                    var items=db.queryForList("SELECT r.subject_id,r.action,r.actor_id "+ROSTER+" AND r.registration_id=?",a.centerId(),id,registration);
                    if(items.isEmpty())throw ApiError.missing();
                    var item=items.getFirst();
                    if(!"enrolled".equals(item.get("action")))throw ApiError.conflict("已登记出席");
                    if(a.subjectId().equals(item.get("subject_id"))||Boolean.TRUE.equals(db.queryForObject("""
                        SELECT EXISTS(SELECT 1 FROM xq_identities i JOIN xq_accounts ac ON ac.id=i.account_id
                            WHERE i.center_id=? AND i.id=? AND ac.person_id=?)
                        """,Boolean.class,a.centerId(),item.get("actor_id"),a.personId())))throw ApiError.forbidden();
                    event(a,id,version,"attended",(String)item.get("subject_id"),registration);
                }
                case "close" -> event(a,id,version,"closed",null,null);
            }
            return row(a,id);
        }),r);
    }
}
